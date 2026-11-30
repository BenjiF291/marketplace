'use strict';

const { randomUUID } = require('node:crypto');
const { cardId, createCardReader, imageFilenames } = require('./card-data');
const { normalize } = require('./public/reward-card-art');

const presets = [
  ['default', 'Soft White', '#fff4df', '#c9c6ff', 0],
  ['bronze', 'Copper', '#f5af78', '#c77a56', 10],
  ['silver', 'Silver', '#e3f0ff', '#a9c1ed', 20],
  ['gold', 'Golden Yellow', '#ffcf63', '#e29b32', 30],
  ['platinum', 'Ice Blue', '#94ddff', '#71a0fa', 40],
  ['lightning', 'Electric Purple', '#c99bff', '#7f65ff', 50],
  ['ultra', 'Gold / Violet', '#ffdf85', '#b479ff', 60]
];
const tierKey = name => String(name ?? '').trim().toLowerCase().replace(/\blightling$/, 'lightning');
const presetFor = name => tierKey(name).replace(/^rare /, '');
const tierRank = name => {
  const rank = presets.findIndex(([id]) => id === presetFor(name));
  return rank <= 0 ? 0 : rank * 2 + Number(tierKey(name).startsWith('rare '));
};
const rewardKey = (kind, id) => JSON.stringify([kind, kind === 'card' ? cardId(id) : id]);
const colour = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
function initial(now = Date.now()) {
  return {
    templates: Object.fromEntries(presets.map(([id, name, primary, secondary, priority]) =>
      [id, { id, name, primary, secondary, priority, intensity: 75, createdAt: now, updatedAt: now }])),
    tierAssignments: {}, rewardAssignments: {}
  };
}
const own = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;
function tierTemplate(config, tier) {
  return own(config.tierAssignments, tier?.id) || own(config.templates, presetFor(tier?.name))?.id || 'default';
}
function dominant(config, rewards, cardTiers = new Map()) {
  let best;
  for (const { kind, id = '' } of rewards) {
    const key = rewardKey(kind, id);
    const tier = kind === 'card' ? cardTiers.get(cardId(id)) : null;
    const override = own(config.rewardAssignments, key);
    const template = own(config.templates, override) || own(config.templates, tierTemplate(config, tier)) || config.templates.default;
    const rank = tier ? tierRank(tier.name) || 1 : 0;
    if (!best || template.priority > best.template.priority ||
        (template.priority === best.template.priority && (rank > best.rank || (rank === best.rank && key < best.key)))) {
      best = { template, rank, key };
    }
  }
  const { id, primary, secondary, intensity, priority } = best?.template ?? config.templates.default;
  return { id, primary, secondary, intensity, priority, rank: best?.rank ?? 0, key: best?.key ?? '' };
}
function fields(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 60 || !colour(body.primary) || !colour(body.secondary) ||
      ![body.intensity, body.priority].every(value => Number.isInteger(value) && value >= 0 && value <= 100)) {
    throw Error('Enter a name, two hex colours, and a whole intensity and priority from 0 to 100.');
  }
  return { name, primary: body.primary.toLowerCase(), secondary: body.secondary.toLowerCase(),
    intensity: body.intensity, priority: body.priority };
}
function apply(config, body, tiers, rewards, now = Date.now()) {
  if (body.id != null && typeof body.id !== 'string') throw Error('Select an existing glow template.');
  const template = own(config.templates, body.id);
  if (body.action === 'save' || body.action === 'duplicate') {
    if ((body.id || body.action === 'duplicate') && !template) throw Error('Glow template not found.');
    const entry = body.action === 'duplicate' ? {
      name: template.name.slice(0, 53) + ' (copy)', primary: template.primary, secondary: template.secondary,
      intensity: template.intensity, priority: template.priority
    } : fields(body);
    const id = body.action === 'save' && template ? template.id : randomUUID();
    config.templates[id] = { ...entry, id, createdAt: own(config.templates, id)?.createdAt ?? now, updatedAt: now };
  } else if (body.action === 'delete') {
    if (!template) throw Error('Glow template not found.');
    if (presets.some(([id]) => id === body.id) || [config.tierAssignments, config.rewardAssignments]
      .some(assignments => Object.values(assignments).includes(body.id))) {
      throw Error('This glow is in use. Reassign its tiers and rewards first. Built-in presets can be edited.');
    }
    delete config.templates[body.id];
  } else if (body.action === 'tier' || body.action === 'reward') {
    const isTier = body.action === 'tier';
    const list = isTier ? config.tierAssignments : config.rewardAssignments;
    const key = isTier ? body.key : (typeof body.kind === 'string' && typeof body.key === 'string' ? rewardKey(body.kind, body.key) : '');
    if (!(isTier ? tiers.some(tier => tier.id === key) : rewards.has(key))) throw Error('Select an existing tier or reward.');
    if (body.id !== null && !template) throw Error('Select an existing glow template.');
    if (template) list[key] = template.id;
    else delete list[key];
  } else throw Error('Unknown glow action.');
  if (Object.keys(config.templates).length > 100 || Buffer.byteLength(JSON.stringify(config)) > 700000) {
    throw Error('The glow catalogue is full.');
  }
  return config;
}

function register(app, db, authenticate, project, getTiers) {
  const ref = db.collection('gameSettings').doc('openingGlows');
  const readCard = createCardReader(project);
  const read = async () => (await ref.get()).data() ?? initial();
  async function resolve(result) {
    const rewards = normalize(result);
    const config = await read();
    const ids = [...new Set(rewards.filter(reward => reward.kind === 'card').map(reward => reward.id))];
    const cardTiers = new Map();
    if (ids.length) {
      const [tiers, filenames] = await Promise.all([getTiers(), imageFilenames(project)]);
      const assigned = new Map();
      for (const tier of tiers) {
        for (const filename of tier.cards || []) {
          const identity = cardId(filename);
          if (!assigned.has(identity)) assigned.set(identity, tier);
        }
      }
      await Promise.all(ids.map(async id => {
        const identity = cardId(id);
        const actual = assigned.get(identity);
        if (actual) cardTiers.set(identity, actual);
        else {
          const card = await readCard(id, filenames);
          if (card) cardTiers.set(identity, tiers.find(tier => tierKey(tier.name) === tierKey(card.tier)) || { name: card.tier });
        }
      }));
    }
    return { ...result, openingGlow: dominant(config, rewards, cardTiers) };
  }
  async function decorate(result) {
    let timeout;
    try {
      // A cosmetic read must never prevent delivery of already settled rewards.
      return await Promise.race([resolve(result), new Promise(done => {
        timeout = setTimeout(() => done(result), 2000);
      })]);
    } catch {
      return result;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function admin(req, res, work) {
    let owner;
    try { owner = await authenticate(req); }
    catch { return res.status(401).json({ error: 'Please log in again.' }); }
    try {
      if ((await db.collection('users').doc(owner).get()).data()?.isAdmin !== true) {
        return res.status(403).json({ error: 'Administrator access is required.' });
      }
      return res.json(await work());
    } catch (error) { return res.status(400).json({ error: error.message }); }
  }
  async function rewardCatalogue() {
    const catalogue = await require('./free-pack-routes').catalog(db, { includeRandomCards: false });
    const rewards = [];
    for (const [kind, entries] of Object.entries({ ...catalogue, footy: [{ id: '', name: 'Footy' }] })) {
      for (const entry of entries) {
        if (!entry.members) rewards.push({ kind, id: entry.id, name: entry.name, key: rewardKey(kind, entry.id) });
      }
    }
    return rewards;
  }
  app.get('/admin/opening-glows', (req, res) => admin(req, res, async () => {
    const [tiers, rewards, config] = await Promise.all([getTiers(), rewardCatalogue(), db.runTransaction(async tx => {
      const saved = (await tx.get(ref)).data();
      if (saved) return saved;
      const config = initial();
      tx.set(ref, config);
      return config;
    })]);
    const defaults = { templates: config.templates, tierAssignments: {} };
    return { config, tiers: tiers.map(tier => ({ id: tier.id, name: tier.name, inherited: tierTemplate(defaults, tier) })), rewards };
  }));
  app.put('/admin/opening-glows', (req, res) => admin(req, res, async () => {
    const body = req.body || {};
    const [tiers, rewards] = await Promise.all([body.action === 'tier' ? getTiers() : [],
      body.action === 'reward' ? rewardCatalogue() : []]);
    return db.runTransaction(async tx => {
      const config = apply((await tx.get(ref)).data() ?? initial(), body, tiers, new Set(rewards.map(reward => reward.key)));
      tx.set(ref, config);
      return { config };
    });
  }));
  return { decorate };
}

module.exports = { register, initial, dominant, apply, rewardKey, tierTemplate };
