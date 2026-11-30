const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { effects, wheelBonus, discounted, round } = require('./amulet-utils');
function harness(seed, randomInt) {
  let records = structuredClone(seed);
  const handlers = {};
  const app = { get: (url, fn) => handlers[url] = fn, post: (url, fn) => handlers[url] = fn };
  const ref = key => ({ key, id: key.split('/').pop(), get: async () => snap(key) });
  const snap = key => ({ exists: !!records[key], id: key.split('/').pop(), ref: ref(key), data: () => structuredClone(records[key]) });
  function query(name, filters = []) {
    return { name, filters, doc: id => ref(`${name}/${id || 'new-item'}`),
      get: async () => ({ docs: Object.keys(records).filter(key => key.startsWith(name + '/') &&
        filters.every(([field, value]) => records[key][field] === value)).map(snap) }),
      where: (field, op, value) => query(name, [...filters, [field, value]]), orderBy: () => query(name, filters) };
  }
  const db = { collection: query, runTransaction: async fn => {
    const writes = [];
    const get = async target => {
      assert.equal(writes.length, 0, 'transaction reads precede writes');
      if (target.key) return snap(target.key);
      const docs = Object.keys(records).filter(key => key.startsWith(target.name + '/') && target.filters.every(([field, value]) => records[key][field] === value)).map(snap);
      return { docs, empty: !docs.length };
    };
    const result = await fn({ get, getAll: (...refs) => Promise.all(refs.map(get)),
      update: (ref, value) => writes.push(() => records[ref.key] = { ...records[ref.key], ...value }),
      set: (ref, value) => writes.push(() => records[ref.key] = value), delete: ref => writes.push(() => delete records[ref.key]) });
    writes.forEach(write => write()); return result;
  } };
  require('./amulet-routes')(app, db, async () => []);
  const source = fs.readFileSync('server.js', 'utf8');
  const start = source.indexOf("app.post('/buy',"); const end = source.indexOf('/* ------------------ HISTORY', start);
  const brawlAuth = { authenticate: async req => req.header('X-User-Id') };
  vm.runInNewContext(source.slice(start, end), { app, db, require, brawlAuth, console: { error() {} }, amuletEffects: effects, discounted, roundFooty: round, ...require('./marketplace-utils') });
  for (const route of ['/spin-wheel', '/buy-vip', '/gem-converter', '/open-pack', '/sell-tier-card']) {
    const index = source.indexOf(`app.post('${route}',`);
    const code = source.slice(index, source.indexOf('\n});', index) + 5);
    vm.runInNewContext(code, { app, db, require, brawlAuth, path: require('node:path'), findTierForCard: async () => ({ sellPrice: 5 }),
      console: { error() {} }, amuletEffects: effects, wheelBonus, discounted, roundFooty: round, rubyShop:require('./ruby-shop'), crypto: {randomInt:randomInt||require('node:crypto').randomInt}, ...require('./gem-utils') });
  }
  const invoke = async (url, body, user = 'buyer', action) => {
    let status = 200, payload;
    const res = { status(code) { status = code; return this; }, send(value) { payload = value; }, json(value) { payload = value; } };
    await handlers[url]({ body, authenticatedUserId: user, header: () => user, params: { action } }, res);
    return { status, payload };
  };
  return { invoke, data: () => records };
}
function seed(currency = 'bronze') {
  return { 'users/buyer': { balance: 100, gems: { bronze: 20 } }, 'users/seller': { balance: 50, gems: { bronze: 2 } },
    'items/card': { sellerId: 'seller', sold: false, price: 7, currency, currencyName: 'Ruby' } };
}
test('trading and selling an upgraded card preserves the roll and releases variant ownership', async () => {
  const data = seed('footy');
  const upgrade = { baseCardId: 'Bronze_emma.png', variantId: 'Bronze_emma.png~epic', level: 'epic',
    baseStats: { pow: 60 }, effectiveStats: { pow: 63 }, bonuses: { pow: 5 } };
  data['items/old'] = { buyerId: 'seller', sold: true, listedForSale: true, imageUrl: '/images/Bronze_emma.png', upgrade };
  Object.assign(data['items/card'], { itemType: 'card', sourceItemId: 'old', imageUrl: '/images/Bronze_emma.png', upgrade });
  data['cardUpgrades/old'] = { ...upgrade, ownerId: 'seller' };
  const h = harness(data);
  assert.equal((await h.invoke('/buy', { itemId: 'card', buyerId: 'buyer' })).status, 200);
  assert.equal(h.data()['cardUpgrades/old'], undefined);
  assert.equal(h.data()['items/old'], undefined);
  assert.deepEqual({ ...h.data()['cardUpgrades/card'] }, { ...upgrade, ownerId: 'buyer' });
  assert.equal((await h.invoke('/sell-tier-card', { itemId: 'card' })).status, 200);
  assert.equal(h.data()['cardUpgrades/card'], undefined);
  assert.equal(h.data()['items/card'], undefined);
});
test('gem purchase debits and credits matching gems, leaves Footy unchanged, rejects second purchase', async () => {
  const h = harness(seed());
  const result = await h.invoke('/buy', { itemId: 'card', buyerId: 'buyer' });
  assert.equal(result.status, 200);
  assert.equal(h.data()['users/buyer'].gems.bronze, 13); assert.equal(h.data()['users/seller'].gems.bronze, 9);
  assert.equal(h.data()['users/buyer'].balance, 100); assert.equal(h.data()['users/seller'].balance, 50);
  assert.equal((await h.invoke('/buy', { itemId: 'card', buyerId: 'buyer' })).status, 400);
});
test('insufficient gems and mismatched requester do not mutate balances or item', async () => {
  const data = seed(); data['users/buyer'].gems.bronze = 1;
  const h = harness(data);
  assert.equal((await h.invoke('/buy', { itemId: 'card', buyerId: 'buyer' })).status, 400);
  assert.deepEqual(h.data(), data);
  assert.equal((await h.invoke('/buy', { itemId: 'card', buyerId: 'buyer' }, 'intruder')).status, 403);
});
test('market amulet discounts Footy host purchases while preserving seller payment; gems never discounted', async () => {
  for (const currency of ['footy', 'bronze']) {
    const data = seed(currency); data['users/seller'].isAdmin = true;
    data['users/buyer'].amuletSlots = [{ power: 'market', value: 5 }];
    const h = harness(data); assert.equal((await h.invoke('/buy', { itemId: 'card', buyerId: 'buyer' })).status, 200);
    if (currency === 'footy') { assert.equal(h.data()['users/buyer'].balance, 93.35); assert.equal(h.data()['users/seller'].balance, 57); }
    else assert.equal(h.data()['users/buyer'].gems.bronze, 13);
  }
});
test('Footy grants require admin and reject invalid quantities without mutations', async () => {
  const h = harness(seed());
  const body = { userId: 'buyer', kind: 'footy', quantity: 50 };
  assert.equal((await h.invoke('/admin/grant-resource', body)).status, 403);
  assert.equal(h.data()['users/buyer'].balance, 100);
  const data = seed(); data['users/seller'].isAdmin = true;
  const admin = harness(data);
  assert.equal((await admin.invoke('/admin/grant-resource', body, 'seller')).status, 200);
  assert.equal(admin.data()['users/buyer'].balance, 150);
  assert.equal((await admin.invoke('/admin/grant-resource', { ...body, quantity: -1 }, 'seller')).status, 400);
});

test('spin amulet adds a fixed bonus after VIP multiplier, and cooldown still applies', async () => {
  const data = seed();
  data['users/buyer'].vipUntil = new Date(Date.now() + 86400000).toISOString();
  data['users/buyer'].amuletSlots = [{ power: 'wheel', value: 2 }];
  const h = harness(data);
  const result = await h.invoke('/spin-wheel', { userId: 'buyer' });
  assert.equal(result.status, 200);
  assert.equal(result.payload.amount, result.payload.baseReward * 2 + 2);
  assert.equal(h.data()['users/buyer'].balance, 100 + result.payload.amount);
  assert.notEqual((await h.invoke('/spin-wheel', { userId: 'buyer' })).status, 200);
});
test('VIP amulets discount the actual debit and extend duration', async () => {
  const data = seed(); data['users/buyer'].balance = 300;
  data['users/buyer'].amuletSlotCount = 2;
  data['users/buyer'].amuletSlots = [{ power: 'vip', value: 10 }, { power: 'vipdays', value: 2 }];
  const h = harness(data); const start = Date.now();
  const result = await h.invoke('/buy-vip', {});
  assert.equal(result.status, 200); assert.equal(h.data()['users/buyer'].balance, 30);
  assert.ok(new Date(result.payload.vipUntil).getTime() >= start + 32 * 86400000);
});
test('converter amulet discount changes actual Footy cost without changing gem output', async () => {
  const data = seed();
  data['ascendTiers/bronze'] = { name: 'Bronze', order: 0, sellPrice: 25, cards: ['bronze.png'] };
  data['items/owned'] = { buyerId: 'buyer', sold: true, itemType: 'card', imageUrl: '/images/bronze.png' };
  data['users/buyer'].amuletSlots = [{ power: 'converter', value: 10 }];
  const h = harness(data);
  const result = await h.invoke('/gem-converter', { tierId: 'bronze', itemIds: ['owned'] });
  assert.equal(result.status, 200); assert.equal(result.payload.cost, 22.5);
  assert.equal(h.data()['users/buyer'].balance, 77.5); assert.equal(h.data()['users/buyer'].gems.bronze, 23);
  assert.equal(h.data()['items/owned'], undefined);
});
test('admin can grant an amulet, player can equip it, and early removal is rejected', async () => {
  const data = seed(); data['users/seller'].isAdmin = true;
  data['ascendTiers/bronze'] = { name: 'Bronze', order: 0 };
  const h = harness(data);
  assert.equal((await h.invoke('/admin/grant-resource', { userId: 'buyer', kind: 'amulet', quantity: 1, amuletId: 'bronze:v2:0:fortune' }, 'seller')).status, 200);
  assert.equal((await h.invoke('/amulets/:action', { slot: 0, amuletId: 'bronze:v2:0:fortune' }, 'buyer', 'equip')).status, 200);
  assert.equal(h.data()['users/buyer'].amulets['bronze:v2:0:fortune'], 0);
  assert.equal((await h.invoke('/amulets/:action', { slot: 0 }, 'buyer', 'remove')).status, 400);
});

test('buying a linked card awards only the purchased inventory record', async () => {
  const data = seed(); data['items/card'].imageUrl = '/images/bronze.png';
  data['battleCards/linked'] = { linkedCardImage: 'bronze.png' };
  const h = harness(data);
  assert.equal((await h.invoke('/buy', {itemId:'card',buyerId:'buyer'})).status,200);
  assert.equal(Object.keys(h.data()).filter(key => key.startsWith('items/')).length,1);
});
test('retrying a grouped listing cannot buy another stock item', async () => {
  const data = seed(); data['items/card'].listingGroupId = 'g';
  data['items/second'] = {...data['items/card']}; data['marketListingGroups/g'] = {purchaseCounts:{}};
  const h = harness(data);
  assert.equal((await h.invoke('/buy',{itemId:'card',buyerId:'buyer'})).status,200);
  assert.equal((await h.invoke('/buy',{itemId:'card',buyerId:'buyer'})).status,400);
  assert.equal(h.data()['items/second'].sold,false);
  assert.equal(h.data()['users/buyer'].gems.bronze,13);
});
test('opening a pack consumes it once and creates only one normal card', async () => {
  const data = seed(); delete data['items/card'];
  data['items/pack'] = {itemType:'pack',packId:'p',buyerId:'buyer',sold:true,sellerId:'seller'};
  data['packs/p'] = {cardIds:['bronze.png']};
  const h = harness(data);
  assert.equal((await h.invoke('/open-pack',{itemId:'pack'})).status,200);
  assert.equal((await h.invoke('/open-pack',{itemId:'pack'})).status,400);
  const cards = Object.entries(h.data()).filter(([key])=>key.startsWith('items/'));
  assert.equal(cards.length,1); assert.equal(cards[0][1].itemType,'card');
});

test('configured VIP sale charges members only, supports gems and ignores buyer-supplied discounts',async()=>{
 for(const currency of ['footy','bronze'])for(const active of [false,true]) {
  const data=seed(currency);data['users/seller'].isAdmin=true;data['items/card'].price=10;data['items/card'].vipDiscountPercent=25;
  data['users/buyer'].vipUntil=new Date(Date.now()+(active?86400000:-86400000)).toISOString();
  const h=harness(data),result=await h.invoke('/buy',{itemId:'card',buyerId:'buyer',vipDiscountPercent:99});
  assert.equal(result.status,200);assert.equal(result.payload.purchasePrice,active?(currency==='footy'?7.5:8):10);assert.equal(result.payload.discountApplied,active);
 }
});
test('VIP discounts are opt-in and admin-only; stale displayed prices cannot charge more',async()=>{
 for(const admin of [false,true]) {
  const data=seed('footy');data['users/buyer'].vipUntil=new Date(Date.now()+86400000).toISOString();data['users/seller'].isAdmin=admin;
  if(!admin)data['items/card'].vipDiscountPercent=50;
  const h=harness(data),result=await h.invoke('/buy',{itemId:'card',buyerId:'buyer'});assert.equal(result.payload.purchasePrice,7);
 }
 const h=harness(seed('footy'));const result=await h.invoke('/buy',{itemId:'card',buyerId:'buyer',expectedPrice:5});assert.equal(result.status,400);assert.equal(h.data()['items/card'].sold,false);assert.equal(h.data()['users/buyer'].balance,100);
});

test('VIP converter rolls exactly one 20-percent bonus per batch, stacks full-batch effects, and cannot replay consumed cards',async()=>{
 for(const [roll,active,expected] of [[19,true,1],[20,true,0],[0,false,0]]) {
  const data=seed();data['users/buyer'].balance=200;data['users/buyer'].vipUntil=new Date(Date.now()+(active?86400000:-86400000)).toISOString();
  data['users/buyer'].amuletSlots=[{id:'road:forge',power:'fullbatch',value:2}];
  data['ascendTiers/bronze']={name:'Bronze',order:0,sellPrice:25,cards:['bronze.png']};
  const ids=['one','two','three'];ids.forEach(id=>data[`items/${id}`]={buyerId:'buyer',sold:true,itemType:'card',imageUrl:'/images/bronze.png'});
  const h=harness(data,()=>roll),result=await h.invoke('/gem-converter',{tierId:'bronze',itemIds:ids});
  assert.equal(result.status,200);assert.equal(result.payload.vipBonus,expected);assert.equal(result.payload.amuletBonus,2);assert.equal(result.payload.reward,14+expected);
  assert.equal((await h.invoke('/gem-converter',{tierId:'bronze',itemIds:ids})).status,400);
 }
});
test('wheel permits a spin after seven hours and uses the strongest eligible Footy bonus',async()=>{
 const data=seed();data['users/buyer'].lastSpin=new Date(Date.now()-7*3600000-1000).toISOString();data['users/buyer'].wheelSpinCount=2;data['users/buyer'].amuletSlotCount=2;data['users/buyer'].amuletSlots=[{id:'road:trailblazer',power:'wheelstreak',value:9},{power:'wheel',value:5}];
 const h=harness(data),result=await h.invoke('/spin-wheel',{userId:'buyer'});assert.equal(result.status,200);assert.equal(result.payload.amount,result.payload.baseReward+9);assert.equal(h.data()['users/buyer'].wheelSpinCount,3);
 assert.ok(new Date(result.payload.nextSpinAt).getTime()-Date.now()<=7*3600000);assert.equal((await h.invoke('/spin-wheel',{userId:'buyer'})).status,400);
});
test('Hidden Geode awards one Ruby on a successful Pack Shop roll',async()=>{
 const data=seed();data['users/buyer'].amuletSlots=[{power:'packgem',value:10}];
 data['packs/p']={cardIds:['bronze.png']};data['items/p']={itemType:'pack',packId:'p',buyerId:'buyer',sold:true,source:'pack-shop'};
 const h=harness(data,()=>0),result=await h.invoke('/open-pack',{itemId:'p'});assert.equal(result.status,200);assert.equal(result.payload.rubyBonus,1);assert.equal(h.data()['users/buyer'].gems.bronze,21);
});

test('compass choices persist across retries and award only the selected card once',async()=>{
 const data=seed();data['packs/p']={cardIds:['a.png','b.png','c.png','d.png']};data['ascendTiers/bronze']={name:'Bronze',order:0,packs:['p']};
 data['items/pack']={itemType:'pack',packId:'p',buyerId:'buyer',sellerId:'seller',sold:true};data['users/buyer'].rubyItems={'compass:common':2};
 const h=harness(data);const first=await h.invoke('/open-pack',{itemId:'pack',compass:'compass:common'});assert.equal(first.status,200);assert.equal(first.payload.choices.length,3);
 const again=await h.invoke('/open-pack',{itemId:'pack',compass:'compass:common'});assert.deepEqual(again.payload.choices,first.payload.choices);assert.equal(h.data()['users/buyer'].rubyItems['compass:common'],1);
 const chosen=first.payload.choices[0];const result=await h.invoke('/open-pack',{itemId:'pack',choice:chosen});assert.equal(result.payload.cardId,chosen);assert.equal(h.data()['items/pack'],undefined);
 assert.equal((await h.invoke('/open-pack',{itemId:'pack',choice:chosen})).status,400);
});
test('converter fuel consumes once on success and survives insufficient funds',async()=>{
 const data=seed();data['ascendTiers/bronze']={name:'Bronze',order:0,sellPrice:25,cards:['bronze.png']};data['items/owned']={buyerId:'buyer',sold:true,itemType:'card',imageUrl:'/images/bronze.png'};
 Object.assign(data['users/buyer'],{rubyItems:{fuel:1},rubyFuelArmed:true});const h=harness(data);
 const result=await h.invoke('/gem-converter',{tierId:'bronze',itemIds:['owned']});assert.equal(result.status,200);assert.equal(result.payload.cost,12.5);assert.equal(h.data()['users/buyer'].rubyItems.fuel,0);assert.equal(h.data()['users/buyer'].rubyFuelArmed,false);
 data['users/buyer'].balance=0;const failed=harness(data);assert.equal((await failed.invoke('/gem-converter',{tierId:'bronze',itemIds:['owned']})).status,400);assert.equal(failed.data()['users/buyer'].rubyItems.fuel,1);
});

test('Ruby shop grants remain in the admin hub and reject non-admins',async()=>{
 const data=seed();data['users/seller'].isAdmin=true;const h=harness(data);
 assert.equal((await h.invoke('/admin/grant-resource',{userId:'buyer',kind:'ruby-item',rubyItemId:'compass:rare',quantity:2},'buyer')).status,403);
 assert.equal((await h.invoke('/admin/grant-resource',{userId:'buyer',kind:'ruby-item',rubyItemId:'compass:rare',quantity:2},'seller')).status,200);
 assert.equal(h.data()['users/buyer'].rubyItems['compass:rare'],2);
});

test('admin gameplay XP is committed once alongside a real spin',async()=>{const data=seed();data['users/buyer'].isAdmin=true;const h=harness(data);assert.equal((await h.invoke('/spin-wheel',{userId:'buyer'})).status,200);assert.equal(h.data()['users/buyer'].townHallXP,3);await h.invoke('/spin-wheel',{userId:'buyer'});assert.equal(h.data()['users/buyer'].townHallXP,3);});

test('completed market purchases award buyer and seller XP once; repeated owners receive no extra trade XP',async()=>{const data=seed();data['users/buyer'].isAdmin=true;data['users/seller'].isAdmin=true;const h=harness(data);assert.equal((await h.invoke('/buy',{itemId:'card',buyerId:'buyer'})).status,200);assert.equal(h.data()['users/buyer'].townHallXP,2);assert.equal(h.data()['users/seller'].townHallXP,3);await h.invoke('/buy',{itemId:'card',buyerId:'buyer'});assert.equal(h.data()['users/buyer'].townHallXP,2);const repeated=seed();repeated['users/buyer'].isAdmin=true;repeated['users/seller'].isAdmin=true;repeated['items/card'].hallBuyers=['buyer'];repeated['items/card'].hallSellers=['seller'];const again=harness(repeated);assert.equal((await again.invoke('/buy',{itemId:'card',buyerId:'buyer'})).status,200);assert.equal(again.data()['users/buyer'].townHallXP,undefined);assert.equal(again.data()['users/seller'].townHallXP,undefined);});

test('one-per-player purchase remains locked after consuming or selling the purchased item',async()=>{const initial=seed();initial['items/card']={...initial['items/card'],limitOnePerUser:true,imageUrl:'/images/limited.png'};const h=harness(initial);assert.equal((await h.invoke('/buy',{itemId:'card',buyerId:'buyer'})).status,200);assert.deepEqual(Array.from(h.data()['users/buyer'].marketPurchaseKeys),['card:limited.png']);delete h.data()['items/card'];h.data()['items/another']={...initial['items/card']};const second=await h.invoke('/buy',{itemId:'another',buyerId:'buyer'});assert.equal(second.status,400);assert.match(second.payload,/only buy.*once/);});
test('legacy fractional gem listing and wallets use whole actual transaction amounts',async()=>{const initial=seed();initial['items/card'].price=1.8;initial['users/buyer'].gems.bronze=20.2;initial['users/seller'].gems.bronze=2.1;const h=harness(initial);const result=await h.invoke('/buy',{itemId:'card',buyerId:'buyer',expectedPrice:2});assert.equal(result.status,200);assert.equal(h.data()['users/buyer'].gems.bronze,19);assert.equal(h.data()['users/seller'].gems.bronze,5);});


test('admin food grants use the feeding inventory and reject invalid grants', async()=>{
 const data=seed();data['users/seller'].isAdmin=true;data['users/buyer'].rubyItems={food:2,other:7};const h=harness(data);
 const grant=(rubyItemId,quantity=3,actor='seller')=>h.invoke('/admin/grant-resource',{userId:'buyer',kind:'ruby-item',rubyItemId,quantity},actor);
 assert.equal((await grant('food',3,'buyer')).status,403);
 for(const id of ['food','food:trail','food:feast']){assert.equal((await grant(id)).status,200);assert.equal(require('./creature-growth').foods(h.data()['users/buyer']).find(f=>f.id===id).owned,id==='food'?5:3);}
 assert.equal(h.data()['users/buyer'].rubyItems.other,7);
 for(const quantity of [0,-1,1.5])assert.equal((await grant('food',quantity)).status,400);
 assert.equal((await grant('food:invalid')).status,400);
 assert.equal(h.data()['users/buyer'].rubyItems.food,5);
});

test('an unconfigured Ben-Bal Daily Pack remains in inventory after an open attempt', async () => {
  const daily = require('./ben-bal-rewards');
  const data = seed();
  data['items/daily'] = {
    name: 'Daily Pack', itemType: 'pack', packId: daily.packId, source: daily.source,
    buyerId: 'buyer', sold: true, listedForSale: false
  };
  const h = harness(data);
  const missing = await h.invoke('/open-pack', { itemId: 'daily' });
  assert.deepEqual(missing, { status: 400, payload: daily.unconfigured });
  assert.deepEqual(h.data(), data);
  data['packs/' + daily.definitionId()] = { name: 'Daily Pack', cardIds: [], rewardCards: [] };
  const empty = harness(data);
  assert.deepEqual(await empty.invoke('/open-pack', { itemId: 'daily' }), missing);
  assert.deepEqual(empty.data(), data);
});
