const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

async function main() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.GCLOUD_PROJECT;
  assert.match(host ?? '', /^127\.0\.0\.1:\d+$/);
  assert.match(project ?? '', /^demo-[a-z0-9-]+$/);
  const port = process.env.PORT || '34343';
  assert.match(port, /^\d+$/);
  const { db, admin } = require('../firebase-server');
  const origin = 'http://127.0.0.1:' + port;
  const documents = 'http://' + host + '/v1/projects/' + project + '/databases/(default)/documents/';
  const server = spawn(process.execPath, ['server.js'], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: port,
      FIRESTORE_EMULATOR_HOST: host, GCLOUD_PROJECT: project, DOTENV_CONFIG_PATH: '.emulator-no-env' },
    stdio: ['ignore', 'ignore', 'inherit']
  });
  const exited = once(server, 'exit');
  try {
    let ready = false;
    for (let i = 0; i < 50 && server.exitCode === null; i++) {
      if (await fetch(origin + '/health', { signal: AbortSignal.timeout(500) }).then(response => response.ok, () => false)) {
        ready = true;
        break;
      }
      await delay(200);
    }
    assert.ok(ready, 'Marketplace did not start on the local emulator');
    assert.equal((await db.collection('users').get()).empty, true, 'Startup created an account');
    const post = (path, body, headers = {}) => fetch(origin + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
    });
    const createAccount = async () => {
      const username = 'release-smoke-' + randomUUID();
      const password = randomUUID();
      const signup = await post('/signup', { username, password });
      assert.equal(signup.status, 200);
      const signedUp = await signup.json();
      const login = await post('/login', { username, password });
      assert.equal(login.status, 200);
      const account = await login.json();
      assert.equal(account.id, signedUp.id);
      return account;
    };
    const account = await createAccount();
    assert.equal(account.isAdmin, false);
    const item = db.collection('items').doc();
    await item.set({ buyerId: account.id, sold: true, itemType: 'card', imageUrl: '/images/Bronze_emma.png' });

    const patch = { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { balance: { integerValue: '1' }, isAdmin: { booleanValue: true },
        buyerId: { stringValue: account.id } } }) };
    for (const path of ['users/' + account.id, 'items/' + item.id, 'items/untrusted-card',
      'cardUpgrades/' + item.id, 'cardEffectiveness/' + item.id, 'cardFavourites/' + account.id,
      'upgradeWallets/' + account.id, 'benBalMatches/untrusted-match', 'loginSessions/untrusted-session']) {
      assert.equal((await fetch(documents + path)).status, 403, 'Direct Firestore read: ' + path.split('/')[0]);
      assert.equal((await fetch(documents + path, patch)).status, 403, 'Direct Firestore write: ' + path.split('/')[0]);
    }
    assert.equal((await fetch(documents + 'items/' + item.id, { method: 'DELETE' })).status, 403);
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + account.sessionToken, 'X-User-Id': account.id };
    const inventory = await fetch(origin + '/inventory', { headers });
    assert.equal(inventory.status, 200);
    assert.ok((await inventory.json()).some(entry => entry.id === item.id));
    const favourite = await fetch(origin + '/upgraders/favourites', {
      method: 'POST', headers, body: JSON.stringify({ slot: 0, itemId: item.id })
    });
    assert.equal(favourite.status, 200);
    assert.equal((await favourite.json()).slots[0], item.id);
    assert.equal((await db.collection('users').doc(account.id).get()).data().isAdmin, false);
    const recipient = await createAccount();
    const operator = await createAccount();
    const authenticated = actor => ({ Authorization: 'Bearer ' + actor.sessionToken, 'X-User-Id': actor.id });
    await db.collection('users').doc(account.id).update({ balance: 25 });
    await db.collection('users').doc(recipient.id).update({ balance: 8 });
    await db.collection('users').doc(operator.id).update({ isAdmin: true });
    const transfer = { toUsername: recipient.username, amount: 5 };
    const grant = { username: account.username, cardId: 'Bronze_emma.png', quantity: 1 };
    assert.equal((await post('/transfer', { ...transfer, fromId: account.id })).status, 401);
    assert.equal((await post('/transfer', { ...transfer, fromId: operator.id }, headers)).status, 403);
    assert.equal((await post('/transfer', { ...transfer, amount: -5 }, headers)).status, 400);
    assert.equal((await post('/transfer', { ...transfer, amount: 26 }, headers)).status, 400);
    assert.equal((await post('/transfer', transfer, headers)).status, 200);
    assert.equal((await db.collection('users').doc(account.id).get()).data().balance, 20);
    assert.equal((await db.collection('users').doc(recipient.id).get()).data().balance, 13);
    assert.equal((await post('/grant-item', grant, { 'X-User-Id': operator.id })).status, 401);
    assert.equal((await post('/grant-item', grant, { ...headers, 'X-User-Id': operator.id })).status, 401);
    assert.equal((await post('/grant-item', grant, headers)).status, 403);
    assert.equal((await post('/admin/grant-resource', {}, headers)).status, 403);
    assert.equal((await fetch(origin + '/amulets', { headers: { 'X-User-Id': account.id } })).status, 401);
    assert.equal((await fetch(origin + '/packs', { headers })).status, 403);
    assert.equal((await fetch(origin + '/inventory?buyerId=' + account.id, { headers: authenticated(recipient) })).status, 403);
    assert.equal((await post('/items', { sellerId: account.id, sourceItemId: item.id, name: 'Card', price: 1 },
      authenticated(recipient))).status, 403);
    assert.equal((await post('/upgraders/favourites', { slot: 0, itemId: item.id }, authenticated(recipient))).status, 400);
    assert.equal((await post('/upgraders/apply', { requestId: randomUUID(), itemId: item.id, token: 'epic:bronze',
      points: 20, effectiveness: 100 }, headers)).status, 400);
    assert.equal((await db.collection('cardUpgrades').doc(item.id).get()).exists, false);
    const directory = await (await fetch(origin + '/users?userId=' + recipient.id, { headers })).json();
    assert.equal(directory[0].balance, undefined);
    assert.equal(directory[0].isAdmin, undefined);
    assert.equal((await post('/grant-item', grant, authenticated(operator))).status, 200);
    assert.equal((await db.collection('items').where('buyerId', '==', account.id).get()).size, 2);
    const eventPack = db.collection('packs').doc();
    await eventPack.set({ name: 'Emulator Victory Pack', cardIds: ['Bronze_emma.png'], color: '#ad8535' });
    await db.collection('benBalSettings').doc('leagues').set({ Bronze: { packId: eventPack.id, range: null } });
    const definition = (type, rewards, filters = {}) => ({
      operation: 'activate', name: 'Emulator ' + type, objectives: [{ type, mode: 'repeat', target: 1, rewards, filters }]
    });
    const win = definition('WIN_BEN_BAL_MATCH', [{ kind: 'pack', id: eventPack.id, amount: 1 }]);
    assert.equal((await post('/admin/events', win, headers)).status, 403);
    const firstEvent = await post('/admin/events', win, authenticated(operator));
    assert.equal(firstEvent.status, 200, await firstEvent.clone().text());
    const secondEvent = await post('/admin/events', definition('WIN_BEN_BAL_MATCH', [{ kind: 'footy', amount: 7 }]),
      authenticated(operator));
    assert.equal(secondEvent.status, 200, await secondEvent.clone().text());
    const openingEvent = await post('/admin/events', definition('OPEN_PACK',
      [{ kind: 'upgradeShard', id: 'shard:bronze', amount: 2 }], { pack: eventPack.id }), authenticated(operator));
    assert.equal(openingEvent.status, 200, await openingEvent.clone().text());
    const { applyMove } = require('../ben-bal-rewards');
    const { prepareCard, slots } = require('../public/ben-bal-match-engine');
    const pairs = { attack: { primary: 'pow', secondary: 'ama' }, dribble: { primary: 'size', secondary: 'rang' },
      defence: { primary: 'loy', secondary: 'acu' }, naturalPosition: 'attack' };
    const team = (prefix, value) => slots.map(({ slot, role }) => prepareCard({
      id: prefix + slot, overall: value, benBal: pairs,
      stats: Object.fromEntries(['pow', 'ama', 'size', 'rang', 'loy', 'acu'].map(key => [key, value]))
    }, slot, role));
    const state = { userId: account.id, league: 'Bronze', player: team('p', 95), robot: team('r', 20),
      startedAt: Date.now(), moves: [], seed: 'emulator-event' };
    for (let round = 1; round <= 10; round++) state.moves.push(applyMove(state, {
      round, cardId: state.player[round - 1].card.id, action: round % 2 ? 'attack' : null
    }).move);
    const match = db.collection('benBalMatches').doc();
    await match.set(state);
    const last = { round: 11, cardId: state.player[10].card.id, action: 'attack' };
    const settled = await post('/ben-bal/matches/' + match.id + '/round', last, headers);
    assert.equal(settled.status, 200, await settled.clone().text());
    assert.equal((await settled.json()).reward.awarded, true);
    assert.equal((await post('/ben-bal/matches/' + match.id + '/round', last, headers)).status, 200);
    const matchDifficulty = require('../ben-bal-difficulty').ref(db, account.id, 'Bronze');
    assert.deepEqual((await matchDifficulty.get()).data(), { power: 50, recent: ['player'] });
    const eventInventory = () => db.collection('items').where('buyerId', '==', account.id).where('source', '==', 'event').get();
    async function waitFor(check) {
      for (let i = 0; i < 80; i++) {
        const result = await check();
        if (result) return result;
        await delay(350);
      }
      throw Error('Event reward worker did not finish.');
    }
    const bonus = await waitFor(async () => (await eventInventory()).docs[0]);
    await waitFor(async () => (await db.collection('users').doc(account.id).get()).data().balance === 27);
    assert.equal((await eventInventory()).size, 1);
    const packBuyer = db.collection('users').doc(account.id);
    await packBuyer.update({ amuletSlots: [{ bonuses: { pack: 12, packgem: 100 } }], gems: { bronze: 3 } });
    const glowUrl = origin + '/admin/opening-glows';
    const putGlow = (body, token) => fetch(glowUrl, { method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...token }, body: JSON.stringify(body) });
    const operatorHeaders = authenticated(operator);
    const glowData = await (await fetch(glowUrl, { headers: operatorHeaders })).json();
    assert.equal(glowData.config.templates.ultra.priority, 60);
    const glowDefinition = { action: 'save', name: 'Emulator Footy Glow', primary: '#ee88ff',
      secondary: '#442299', priority: 90, intensity: 80 };
    assert.equal((await putGlow(glowDefinition, headers)).status, 403);
    const savedGlow = await putGlow(glowDefinition, operatorHeaders);
    assert.equal(savedGlow.status, 200, await savedGlow.clone().text());
    const glowId = Object.values((await savedGlow.json()).config.templates).find(glow => glow.priority === 90).id;
    assert.equal((await putGlow({ action: 'reward', kind: 'footy', key: '', id: glowId }, operatorHeaders)).status, 200);
    await eventPack.delete();
    const opened = await post('/open-pack', { itemId: bonus.id }, headers);
    assert.equal(opened.status, 200, await opened.clone().text());
    const eventReward = await opened.json();
    assert.equal(eventReward.cardId, 'Bronze_emma.png');
    assert.equal(eventReward.openingGlow.id, 'bronze');
    assert.equal(eventReward.packBonus, 0);
    assert.equal(eventReward.rubyBonus, 0);
    await waitFor(async () => (await db.collection('upgradeWallets').doc(account.id).get()).data()?.counts['shard:bronze'] === 2);
    const notifications = await (await fetch(origin + '/events/receipts', { headers })).json();
    assert.equal(notifications.receipts.length, 3);
    const packAppearance = { base: '#294755', accent: '#74baca', trim: '#edecfa' };
    await eventPack.set({ name: 'Emulator Victory Pack', cardIds: ['Bronze_emma.png'], appearance: packAppearance,
      shop: { enabled: true, price: 2, currency: 'footy' } });
    const matchPacks = await db.collection('items').where('benBalMatchId', '==', match.id).get();
    assert.equal(matchPacks.size, 1);
    const matchOpening = await post('/open-pack', { itemId: matchPacks.docs[0].id, source: 'pack-shop' }, headers);
    assert.equal(matchOpening.status, 200, await matchOpening.clone().text());
    const matchReward = await matchOpening.json();
    assert.equal(matchReward.cardId, 'Bronze_emma.png');
    assert.equal(matchReward.packBonus, 0);
    assert.equal(matchReward.rubyBonus, 0);
    const purchase = await post('/pack-shop/buy', { packId: eventPack.id, price: 2,
      currency: 'footy', requestId: randomUUID() }, headers);
    assert.equal(purchase.status, 200, await purchase.clone().text());
    const shopOpening = await post('/open-pack', { itemId: (await purchase.json()).itemId }, headers);
    assert.equal(shopOpening.status, 200, await shopOpening.clone().text());
    const shopReward = await shopOpening.json();
    assert.equal(shopReward.packBonus, 12);
    assert.equal(shopReward.rubyBonus, 1);
    assert.equal(shopReward.openingGlow.id, glowId);
    const packWallet = (await packBuyer.get()).data();
    assert.equal(packWallet.balance, 37);
    assert.equal(packWallet.gems.bronze, 4);
    const dailyConfig = require('../free-pack').defaults();
    dailyConfig.cards[4].options = [{ kind: 'footy', id: '', min: 2, max: 2, chance: 100 }];
    await db.collection('gameSettings').doc('freePack').set(dailyConfig);
    const dailyClaim = { requestId: randomUUID() };
    const claim = await post('/free-pack/claim', dailyClaim, headers);
    assert.equal(claim.status, 200, await claim.clone().text());
    const dailyReward = await claim.json();
    assert.equal(dailyReward.openingGlow.id, glowId);
    assert.ok(dailyReward.rewards.every(reward => reward.kind !== 'card'));
    assert.equal((await packBuyer.get()).data().freePackReceipt.openingGlow, undefined);
    const repeatClaim = await post('/free-pack/claim', dailyClaim, headers);
    assert.deepEqual((await repeatClaim.json()).rewards, dailyReward.rewards);
    const capped = await post('/admin/events', { ...definition('SELL_ITEM', [{ kind: 'footy', amount: 3 }]),
      limits: { global: 1 } }, authenticated(operator));
    assert.equal(capped.status, 200);
    const { id: cappedId } = await capped.json();
    const { createEngine } = require('../event-manager');
    const engine = createEngine(db, process.cwd());
    await Promise.all([account, recipient].map(actor => db.runTransaction(async tx =>
      engine.record(tx, actor.id, 'emulator-cap-' + actor.id, ['SELL_ITEM']))));
    const counts = await waitFor(async () => {
      const snapshot = await db.collection('fishyEventStats').doc(cappedId).get();
      return snapshot.data()?.actions === 2 && snapshot.data();
    });
    assert.equal(counts.rewarded, 1);
    const tiers = (await db.collection('ascendTiers').orderBy('order').limit(2).get()).docs;
    await tiers[0].ref.update({ cards: ['Bronze_emma.png'] });
    await tiers[1].ref.update({ packs: [eventPack.id] });
    const copies = await Promise.all([5, 15, 25, 80].map(async value => {
      const copy = db.collection('items').doc();
      await copy.set({ buyerId: account.id, sold: true, itemType: 'card', imageUrl: '/images/Bronze_emma.png' });
      await db.collection('cardEffectiveness').doc(copy.id).set({ ownerId: account.id, value });
      return copy;
    }));
    const other = db.collection('items').doc();
    await other.set({ buyerId: recipient.id, sold: true, itemType: 'card', imageUrl: '/images/Bronze_emma.png' });
    const ascendInventory = await (await fetch(origin + '/inventory?ascension=1', { headers })).json();
    assert.deepEqual(copies.map(copy => ascendInventory.find(item => item.id === copy.id).effectiveness), [5, 15, 25, 80]);
    const ascend = ids => post('/ascend', { cardKey: 'Bronze_emma.png', itemIds: ids }, headers);
    const selected = copies.slice(0, 3).map(copy => copy.id);
    assert.equal((await ascend([selected[0], selected[0], selected[2]])).status, 400);
    assert.equal((await ascend([selected[0], selected[1], other.id])).status, 400);
    const ascended = await Promise.all([ascend(selected), ascend(selected)]);
    assert.deepEqual(ascended.map(response => response.status).sort(), [200, 400]);
    const ascensionReceipt = await ascended.find(response => response.ok).json();
    assert.equal(ascensionReceipt.packName, 'Emulator Victory Pack');
    assert.deepEqual(ascensionReceipt.appearance, packAppearance);
    assert.deepEqual((await db.getAll(...copies)).map(snapshot => snapshot.exists), [false, false, false, true]);
    assert.equal((await db.collection('cardEffectiveness').doc(copies[3].id).get()).data().value, 80);
    assert.equal((await other.get()).exists, true);
    console.log('Ascension spent only the three selected instances and preserved the unselected copy and its effectiveness.');
    console.log('Event emulator passed simultaneous verified match rewards, retry safety, ordinary daily rewards, pack snapshots, notifications, and concurrent global caps.');
    console.log('Emulator passed startup, login, transfers, admin grants, inventory, Favourite Cards, and direct-access denial.');
  } finally {
    server.kill();
    await Promise.allSettled([exited, admin.app().delete()]);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
