const { gemIdentity } = require('./gem-utils');
const SLOT_PRICES = [0, 50, 150, 500, 1000];
const LOCK_MS = 5 * 24 * 60 * 60 * 1000;
const POWERS = [
  ['wheel', 'Fortune Dial', 3, 1, 120, 'extra Footy per wheel spin'],
  ['converter', 'Crystal Furnace', 5, 1.5, 75, '% off converter Footy costs'],
  ['salvage', 'Reclaimer', 5, 2, 150, '% extra Footy when selling cards to their tier'],
  ['pack', 'Unsealer', 10, 5, 600, 'Footy each time you open a Pack Shop pack, including the free Daily Pack'],
  ['vip', 'Royal Seal', 5, 1.5, 60, '% off VIP purchases'],
  ['market', 'Bargainer', 2, 1, 40, '% off Footy purchases from the host (seller still receives full payment)'],
  ['ascend', 'Rising Star', 10, 5, 800, 'Footy per successful ascension'],
  ['battle', 'Victor Crest', 5, 2, 150, '% extra Footy on a battle win (maximum 500 Footy)'],
  ['gemshop', 'Artisan Seal', 4, 1, 50, '% off amulet gem prices (rounded up)'],
  ['vipdays', 'Timekeeper', 1, 0.5, 30, 'extra days with each VIP purchase']
];
const EXTRA_POWERS = [
  ['pigment','Prism Brush',1,.15,40,'extra dye per gem crafted into dye'],
  ['packgem','Hidden Geode',10,1,100,'% chance of one Ruby when opening a Pack Shop pack, including the free Daily Pack'],
  ['wheelstreak','Third Chime',6,1,180,'extra Footy on every third wheel spin'],
  ['fullbatch','Perfect Furnace',1,0,10,'extra gem when converting exactly three cards'],
  ['trophybonus','Laurel Heart',1,0,15,'extra trophies per ranked win']
];
const EXCLUSIVES = [
 {id:'road:trailblazer',name:'Trailblazer Chime',power:'wheelstreak',value:9,description:'+9 Footy on every third wheel spin',milestone:100},
 {id:'road:chromatic',name:'Chromatic Compass',power:'pigment',value:2,description:'+2 dye per gem crafted into dye',milestone:500},
 {id:'road:champion',name:"Champion's Laurel",power:'trophybonus',value:3,description:'+3 trophies per ranked win',milestone:1750},
 {id:'road:forge',name:'Eternal Furnace',power:'fullbatch',value:2,description:'+2 gems when converting exactly three cards',milestone:3000}
].map(entry=>({...entry,gemKey:'trophy-road',gemName:'Trophy road',tierName:'Trophy exclusive',exclusive:true,price:0}));
const NEW_POWERS=[
 ['dailycooldown','Discovery Hourglass',8,0,40,'% shorter daily-pack cooldown'],
 ['shopcooldown','Merchant Hourglass',8,0,40,'% shorter pack-shop purchase cooldowns'],
 ['packshop','Pack Patron',4,0,30,'% off pack-shop prices (strongest applicable discount only)'],
 ['packtokens','Token Cache',1,0,5,'extra creature tokens per token reward card opened in a pack'],
 ['boostpower','Temporal Lens',10,0,50,'% extra time removed by each Skip or Leap']
];
// Keep saved item IDs stable while replacing three repeated designs per tier.
const EXTRA_DESIGNS=[
 [['Discovery Hourglass',{dailycooldown:8}],['Market Satchel',{packshop:3,pack:4}],['Pigment Pouch',{packtokens:1,pigment:1}],['Lucky Sundial',{boostpower:6,wheel:2}]],
 [['Dawn Courier',{dailycooldown:6,wheelstreak:5}],['Merchant Hourglass',{shopcooldown:8,packshop:4}],['Scavenger Locket',{salvage:9,packgem:8}],['Apprentice Pendulum',{boostpower:7,converter:4}]],
 [['First Light Charm',{dailycooldown:7,pack:7}],['Travellers Bargain',{packshop:5},'novip'],['Token Cache',{packtokens:1,pack:3}],['Emergency Reserve',{wheel:5,boostpower:8},'lowfunds']],
 [['Geode Almanac',{dailycooldown:6,packgem:12}],['Dyers Market Seal',{shopcooldown:6,pigment:1}],['Ascenders Keepsake',{ascend:18,packtokens:1}],['Temporal Lens',{boostpower:10}]],
 [['Discovery Hourglass',{dailycooldown:8}],['Festival Ledger',{shopcooldown:7,wheelstreak:8}],['Royal Expedition',{packtokens:2},'vip'],['Kilnkeepers Watch',{boostpower:8,fullbatch:1}]],
 [['Colourwheel Compass',{dailycooldown:7,pigment:1},'diverse'],['Merchant Hourglass',{shopcooldown:8,packshop:4}],['Salvagers Bounty',{salvage:14,ascend:12}],['Patient Jeweller',{boostpower:9,gemshop:5}]],
 [['Royal Dawn',{dailycooldown:10,vipdays:1}],['Wayfarers Charter',{shopcooldown:10,market:3}],['Token Cache',{packtokens:1,pack:3}],['Lean Times Lantern',{boostpower:12,pack:12},'lowfunds']],
 [['Stormglass Beacon',{dailycooldown:8,wheel:4}],['Lightning Bazaar',{shopcooldown:9,packshop:3}],['Chromatic Cache',{packtokens:1,pigment:1},'diverse'],['Temporal Lens',{boostpower:10}]],
 [['Discovery Hourglass',{dailycooldown:8}],['Sovereigns Writ',{packshop:6,vipdays:1}],['Summit Reliquary',{packtokens:2,packgem:15}],['Fivefold Orrery',{boostpower:15,fullbatch:1},'full']]
];
const EXTRA_KEYS=['discovery-clock','merchant-clock','token-cache','temporal-lens'];
function extraDesigns(rank){return EXTRA_DESIGNS[rank%EXTRA_DESIGNS.length].map(([name,bonuses,condition],i)=>[EXTRA_KEYS[i],...(rank<EXTRA_DESIGNS.length?[name,bonuses,condition]:[`${name} of the Beyond`,{...bonuses,ascend:rank+5},condition])]);}
const LEGACY_POWERS=[...POWERS,...EXTRA_POWERS];
const ALL_POWERS=[...LEGACY_POWERS,...NEW_POWERS];
const { SETS, CONDITIONS, active } = require('./amulet-designs');
function designs(rank) {
  if(SETS[rank])return [...SETS[rank],...extraDesigns(rank)];
  // Special tiers use mixed roles rather than rescaled standard-tier items.
  return Array.from({length:5},(_,i)=>{
    const a=LEGACY_POWERS[(rank+i*3)%LEGACY_POWERS.length],b=LEGACY_POWERS[(rank*2+i*3+1)%LEGACY_POWERS.length];
    return [`special-${i}`,`${a[1]} & ${b[1]}`,{[a[0]]:a[2],[b[0]]:b[2]},['diverse',null,'rubystash','vip','full'][i]];
  }).concat(extraDesigns(rank));
}
// Gentle rarity scaling; Ruby stays unchanged and rare tiers retain an advantage.
const RARITY_POWER=[1,1.15,1.3,1.5,1.7,1.9,2.1,2.3,2.5,2.6,2.7,2.8,2.9,3];
function designFields(design,rank=0) {
 const [key,name,base,condition]=design;
 const multiplier=RARITY_POWER[Math.max(0,Math.min(RARITY_POWER.length-1,rank))];
 const bonuses=Object.fromEntries(Object.entries(base).map(([power,value])=>[power,Math.min(ALL_POWERS.find(rule=>rule[0]===power)[4],Math.round(value*multiplier))]));
 const description=Object.entries(bonuses).map(([power,value])=>`${value} ${ALL_POWERS.find(rule=>rule[0]===power)[5]}`).join('; ');
 return {name,bonuses,condition:condition||null,power:Object.keys(bonuses)[0],value:Object.values(bonuses)[0],description:(condition?CONDITIONS[condition]+': ':'')+description};
}
function rebalanceAmulet(slot) {
 if(!slot)return null;
 const exclusive=EXCLUSIVES.find(entry=>entry.id===slot.id);if(exclusive)return {...slot,...exclusive};
 const match=String(slot.id||'').match(/:v2:(\d+):([^:]+)$/);
 if(!match)return slot.id?null:slot;
 const design=designs(Number(match[1])).find(entry=>entry[0]===match[2]);
 return design?{...slot,...designFields(design,Number(match[1])),price:22+Math.min(4,designs(Number(match[1])).indexOf(design))*5}:null;
}
function catalog(tiers) {
 return tiers.flatMap((tier,index)=>{
  const gem=gemIdentity(tier);
  return designs(index).map((design,offset)=>({id:`${tier.id}:v2:${index}:${design[0]}`,...gem,tierRank:index,...designFields(design,index),price:22+Math.min(4,offset)*5}));
 }).concat(EXCLUSIVES);
}
function cleanAmulets(user,entries) {
 const valid=new Set(entries.map(entry=>entry.id));
 return {amulets:Object.fromEntries(Object.entries(user.amulets||{}).filter(([id])=>valid.has(id))),
  amuletSlots:(user.amuletSlots||[]).map(slot=>slot&&valid.has(slot.id)?rebalanceAmulet(slot):null)};
}
function effects(user) {
 const result={};
 const slots=(user.amuletSlots||[]).slice(0,Math.max(1,Math.min(5,user.amuletSlotCount||1))).map(rebalanceAmulet).filter(Boolean);
 for(const slot of slots){
  if(!active(slot.condition,user,slots))continue;
  for(const [power,value] of Object.entries(slot.bonuses||{[slot.power]:slot.value})){
   const rule=ALL_POWERS.find(rule=>rule[0]===power);
   if(rule){
    const amount=Math.max(0,Math.min(slot.id==='road:forge'?2:rule[4],Number(value)||0));
    result[power]=Math.max(result[power]||0,amount);
   }
  }
 }
 return result;
}
const wheelBonus = (buffs, spinCount) => Math.max(buffs.wheel || 0, spinCount % 3 === 0 ? buffs.wheelstreak || 0 : 0);
function effectDescriptions(buffs) {
 const descriptions=ALL_POWERS.filter(([power])=>buffs[power]>0&&power!=='wheelstreak')
  .map(([power,,,,,description])=>`${buffs[power]}${description.startsWith('%')?'':' '}${description}`);
 if(buffs.wheelstreak>0)descriptions.push(`${wheelBonus(buffs,3)} extra Footy total on every third wheel spin`);
 return descriptions;
}
const round = require('./public/currency-format').footy;
const discounted = (price, percent) => round(price * (1 - (percent || 0) / 100));
function changeAmulets(user, action, body, entries, now = Date.now()) {
  user={...user,...cleanAmulets(user,entries)};
  const owned = { ...(user.amulets || {}) };
  const slots = Array.from({ length: 5 }, (_, index) => (user.amuletSlots || [])[index] || null);
  const count = Math.max(1, Math.min(5, Number(user.amuletSlotCount) || 1));
  const buffs = effects(user);
  if (action === 'buy') {
    const entry = entries.find(entry => entry.id === body.amuletId);
    if (!entry) throw new Error('Amulet not found');
    if(entry.exclusive)throw new Error('This amulet is only earned on the trophy road');
    const price = Math.ceil(entry.price * (1 - (buffs.gemshop || 0) / 100));
    const gems = require('./gem-wallet').wallet(user.gems);
    if ((gems[entry.gemKey] || 0) < price) throw new Error(`Not enough ${entry.gemName}`);
    gems[entry.gemKey] -= price;
    owned[entry.id] = (owned[entry.id] || 0) + 1;
    return { amulets: owned, gems };
  }
  if (action === 'unlock') {
    if (body.expectedCount !== count) throw new Error('Slots changed. Refresh and try again.');
    if (count >= 5) throw new Error('All five slots are unlocked');
    const price = SLOT_PRICES[count];
    if ((user.balance || 0) < price) throw new Error('Not enough Footy');
    return { amuletSlotCount: count + 1, balance: round(user.balance - price) };
  }
  const index = body.slot;
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new Error('Invalid slot');
  if (action === 'equip') {
    const entry = entries.find(entry => entry.id === body.amuletId);
    if (slots[index]) throw new Error('Remove the current amulet first');
    if (!entry || !(owned[entry.id] > 0)) throw new Error('Amulet not in your inventory');
    owned[entry.id] -= 1;
    slots[index] = { ...entry, equippedAt: now, removableAt: now + LOCK_MS };
  } else if (action === 'remove') {
    const slot = slots[index];
    if (!slot) throw new Error('Slot is empty');
    if (user.isAdmin !== true && now < slot.removableAt) throw new Error('This amulet must stay equipped for five days');
    owned[slot.id] = (owned[slot.id] || 0) + 1;
    slots[index] = null;
  } else throw new Error('Unknown amulet action');
  return { amulets: owned, amuletSlots: slots };
}
module.exports = { EXCLUSIVES, catalog, cleanAmulets, effects, wheelBonus, effectDescriptions, discounted, round, changeAmulets, rebalanceAmulet, SLOT_PRICES, LOCK_MS };
