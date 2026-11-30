const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const express = require('express');
const { register, initial, dominant, rewardKey, apply } = require('./opening-glows');

test('the highest awarded priority wins, and tier and stable ID break ties', () => {
  const config = initial(1234);
  assert.deepEqual(Object.values(config.templates).map(glow => glow.priority), [0, 10, 20, 30, 40, 50, 60]);
  const bronze = { kind: 'card', id: 'Bronze_example.png' };
  const ultra = { kind: 'card', id: 'Ultra_example.png' };
  const creature = { kind: 'animal', id: 'dragon' };
  const footy = { kind: 'footy', amount: 5 };
  const tiers = new Map([[bronze.id, { id: 'low', name: 'Rare Bronze' }], [ultra.id, { id: 'high', name: 'Ultra' }]]);
  assert.equal(dominant(config, [footy]).id, 'default');
  assert.equal(dominant(config, [bronze], tiers).id, 'bronze');
  assert.equal(dominant(config, [footy, bronze, ultra], tiers).id, 'ultra');
  config.tierAssignments.low = 'ultra';
  config.tierAssignments.high = 'bronze';
  config.templates.bronze.priority = 60;
  assert.equal(dominant(config, [bronze, ultra], tiers).id, 'bronze');
  config.rewardAssignments[rewardKey('animal', 'dragon')] = 'gold';
  config.templates.gold.priority = 70;
  assert.equal(dominant(config, [bronze, creature, ultra], tiers).id, 'gold');
  assert.equal(dominant(config, [creature, footy], tiers).id, 'gold');
  config.rewardAssignments[rewardKey('footy', '')] = 'silver';
  config.templates.silver.priority = 70;
  assert.equal(dominant(config, [footy, creature]).id, 'gold');
  assert.equal(dominant(config, [creature, footy]).id, 'gold');
});

test('template lifecycle preserves IDs and protects references', () => {
  const data = initial(1);
  const tiers = [{ id: 't', name: 'Copper' }];
  const items = new Set([rewardKey('card', 'card.png')]);
  const change = (body, now = 2) => apply(data, body, tiers, items, now);
  assert.throws(() => change({ action: 'save', name: 'Invalid', primary: 'red', secondary: '#ffaa33', priority: 100, intensity: 0 }));
  change({ action: 'duplicate', id: 'gold' });
  const custom = Object.values(data.templates).find(glow => glow.name.endsWith('(copy)'));
  change({ ...custom, action: 'save', primary: '#abcdef', priority: 90 }, 3);
  assert.deepEqual([data.templates[custom.id].createdAt, data.templates[custom.id].updatedAt], [2, 3]);
  change({ action: 'tier', key: 't', id: custom.id });
  change({ action: 'reward', kind: 'card', key: 'card.png', id: custom.id });
  assert.throws(() => change({ action: 'reward', kind: 'card', key: 'nonexistent', id: custom.id }), /existing tier or reward/);
  assert.throws(() => change({ action: 'delete', id: custom.id }), /in use/);
  change({ action: 'tier', key: 't', id: null });
  assert.throws(() => change({ action: 'delete', id: custom.id }), /in use/);
  change({ action: 'reward', kind: 'card', key: 'card.png', id: null });
  change({ action: 'delete', id: custom.id });
  assert.equal(data.templates[custom.id], undefined);
});

test('the admin API persists edits and only decorates the settled receipt', async t => {
  const { cards } = require('./data/card-statistics.json');
  const bronze = cards.find(card => card.tier === 'Bronze');
  const ultra = cards.find(card => card.tier === 'Ultra');
  const tiers = [{ id: 'assigned', name: 'Bronze', cards: [bronze.filename] }];
  const docs = new Map([['users/admin', { isAdmin: true }], ['users/player', { isAdmin: false }]]);
  const db = {
    collection(collection) {
      return { doc: id => {
        const key = collection + '/' + id;
        return { key, get: async () => ({ data: () => structuredClone(docs.get(key)) }) };
      }, get: async () => ({ docs: [] }) };
    },
    runTransaction: callback => callback({ get: ref => ref.get(), set: (ref, value) => docs.set(ref.key, structuredClone(value)) })
  };
  const app = express();
  app.use(express.json());
  const authenticate = req => {
    const id = req.header('X-Test-Account');
    if (!id) throw Error('No session.');
    return id;
  };
  const service = register(app, db, authenticate, __dirname, async () => tiers);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/admin/opening-glows';
  const request = (account, payload) => fetch(url, {
    headers: { 'X-Test-Account': account, 'Content-Type': 'application/json' },
    ...(payload ? { method: 'PUT', body: JSON.stringify(payload) } : {})
  });
  assert.equal((await request('', {})).status, 401);
  assert.equal((await request('player', { action: 'delete', id: 'ultra' })).status, 403);
  const first = await (await request('admin')).json();
  assert.equal(first.tiers[0].inherited, 'bronze');
  assert.equal(Object.keys(docs.get('gameSettings/openingGlows').templates).length, 7);
  const put = async payload => {
    const response = await request('admin', payload);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).config;
  };
  const config = await put({ action: 'save', name: 'Creature violet', primary: '#9333ea',
    secondary: '#c084fc', intensity: 80, priority: 70 });
  const custom = Object.values(config.templates).find(glow => glow.priority === 70);
  await put({ action: 'reward', kind: 'animal', key: 'dragon', id: custom.id });
  await put({ action: 'tier', key: 'assigned', id: 'silver' });
  assert.equal((await service.decorate({ cardId: bronze.filename })).openingGlow.id, 'silver');
  const receipt = { rewards: [{ kind: 'footy', amount: 10 }, { kind: 'card', id: bronze.filename },
    { kind: 'animal', id: 'dragon' }, { kind: 'card', id: ultra.filename }] };
  const before = structuredClone(receipt);
  const resolved = await service.decorate(receipt);
  assert.equal(resolved.openingGlow.id, custom.id);
  assert.deepEqual(resolved.rewards, before.rewards);
  assert.deepEqual(receipt, before);
  assert.equal((await service.decorate({ extraRewards: [receipt.rewards[2]] })).openingGlow.primary, '#9333ea');
  await put({ action: 'save', ...custom, primary: '#7888ff' });
  assert.equal((await service.decorate(receipt)).openingGlow.primary, '#7888ff');
  assert.equal(resolved.openingGlow.primary, '#9333ea');
  await put({ action: 'reward', kind: 'animal', key: 'dragon', id: null });
  assert.equal((await service.decorate(receipt)).openingGlow.id, 'ultra');
  await put({ action: 'reward', kind: 'card', key: bronze.filename, id: custom.id });
  assert.equal((await service.decorate(receipt)).openingGlow.id, custom.id);
});
