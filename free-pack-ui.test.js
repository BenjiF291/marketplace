const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const rules=require('./free-pack');
function harness(){
 const ids=new Map(),nodes=[];
 class Node{constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.dataset={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.listeners={};this.className='';this.style={setProperty:(k,v)=>{this.style[k]=v;}};this.isConnected=true;this.classList={add:name=>this.className+=' '+name};nodes.push(this);}
 focus(){}getContext(){return null;}getBoundingClientRect(){return {width:100,height:140};}getAttribute(key){return this.attributes[key]??this[key]??null;}add(option){this.append(option);}set innerHTML(value){this._html=value;this.children=[];for(const cls of ['reward-wrapper-name','reward-wrapper-face','reward-wrapper-brand','reward-wrapper-caption'])if(value.includes('class="'+cls+'"')){const node=new Node('span');node.className=cls;(cls==='reward-wrapper-face'?this:this.querySelector('.reward-wrapper-face')||this).append(node);}}get innerHTML(){return this._html;}
 set id(value){this._id=value;ids.set(value,this);}get id(){return this._id;}setAttribute(k,v){this.attributes[k]=v;}removeAttribute(k){delete this.attributes[k];}append(...children){for(const c of children){if(c.parentNode)c.parentNode.children=c.parentNode.children.filter(n=>n!==c);c.parentNode=this;this.children.push(c);}}replaceChildren(...children){this.children=[];this.append(...children);}remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.isConnected=false;}addEventListener(name,fn){(this.listeners[name]??=[]).push(fn);}removeEventListener(name,fn){this.listeners[name]=(this.listeners[name]||[]).filter(callback=>callback!==fn);}showModal(){this.open=true;}close(){this.open=false;for(const fn of this.listeners.close||[])fn();}click(){if(!this.disabled)return this.onclick?.({target:this,stopPropagation(){}});}
 matches(selector){return selector.split(',').some(part=>part.startsWith('.')?this.className.split(' ').includes(part.slice(1)):part==='button:not(:disabled)'?this.tag==='button'&&!this.disabled:this.tag===part);}
 querySelector(selector){return this.querySelectorAll(selector)[0]||null;}querySelectorAll(selector){return this.children.flatMap(c=>[...(c.matches(selector)?[c]:[]),...c.querySelectorAll(selector)]);}}
 Node.prototype.getAnimations=()=>[];
 const body=new Node('body'),storage=new Map(),config=rules.defaults(),catalog={animal:require('./public/stable-animals').animals,gem:[{id:'bronze',name:'Ruby'},{id:'rare-bronze',name:'Garnet'}],boost:[{id:'skip',name:'Skip'},{id:'leap',name:'Leap'}],card:[{id:'Bronze_jan.png',name:'Jan'},{id:'Gold_lotte.png',name:'Lotje'}]};let saved,claims=0;
 const timers=new Map();let timerId=0;
 // These tests cover reward handling; the browser suite runs the visual timeline.
 const context={CurrencyFormat:require('./public/currency-format'),console,structuredClone,setTimeout:(fn)=>{const id=++timerId;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),matchMedia:()=>({matches:true}),Date,Math,Number,Object,Array,JSON,crypto:{randomUUID:()=> 'preview-claim'},currentUserId:'u',API_URL:'',resourceHeaders:()=>({}),loadUsers(){},loadInventory(){},setInterval:()=>1,clearInterval(){},
 localStorage:{getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)},Event:class{},window:{addEventListener(){},dispatchEvent(){}},
 document:{body,hidden:false,createElement:tag=>new Node(tag),createElementNS:(ns,tag)=>new Node(tag),getElementById:id=>ids.get(id),querySelector:selector=>selector==='#villageMap[open]'?{}:body.querySelector(selector)},
 Option:function(text,value){const n=new Node('option');n.textContent=text;n.value=value;return n;},
 fetch:async(url,options)=>{let data;if(url==='/free-pack')data={config,serverNow:Date.now(),nextAt:0,canClaim:true,canEdit:true};else if(url==='/free-pack/claim'){claims++;data={requestId:'preview-claim',name:config.name,nextAt:Date.now()+25200000,rewards:rules.draw(config,()=>0).map(r=>({...r,label:rules.label(r,catalog)}))};}else if(options.method==='PUT'){saved=JSON.parse(options.body);data={config:saved};}else data={config,catalog};return {ok:true,json:async()=>data};}};
 Object.assign(context,{AbortController,DOMException,devicePixelRatio:1,requestAnimationFrame:fn=>queueMicrotask(fn),cancelAnimationFrame(){},
  Image:class { set src(value){queueMicrotask(()=>this.onload?.());} decode(){return Promise.resolve();} }});
 context.CardDisplayNames=context.window.CardDisplayNames=require('./public/card-display-names');
 context.window.StableAnimals=require('./public/stable-animals');vm.createContext(context);vm.runInContext(fs.readFileSync('public/reward-card-art.js','utf8'),context);context.RewardCardArt=context.window.RewardCardArt;vm.runInContext(fs.readFileSync('public/reward-opening.js','utf8'),context);vm.runInContext(fs.readFileSync('public/reward-gallery.js','utf8'),context);vm.runInContext(fs.readFileSync('public/free-pack.js','utf8'),context);vm.runInContext(fs.readFileSync('public/island-tools.js','utf8'),context);
 return {context,body,Node,ids,timers,flush(){const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn());},get claims(){return claims;},get saved(){return saved;}};
}
test('toolbar includes BEN-BAL and the player guide, retracts accessibly, and forwards arrange and profile actions',async()=>{
 const h=harness();const launcher=new h.Node('button');launcher.textContent='Creature book';const bar=h.context.window.IslandTools.wrap(launcher);h.body.append(bar);
 const actions=bar.querySelector('.island-tool-actions');assert.equal(actions.children.length,8);assert.equal(actions.children[2].attributes['aria-label'],'BEN-BAL');assert.equal(actions.children[6].attributes['aria-label'],'Player guide');
 const toggle=bar.querySelector('.island-tools-toggle');assert.equal(actions.hidden,true);assert.equal(toggle.attributes['aria-expanded'],'false');toggle.click();assert.equal(actions.hidden,false);toggle.click();assert.equal(actions.hidden,true);toggle.click();assert.equal(actions.hidden,false);
 h.context.window.IslandTools.setPackReady(true);const packBadge=actions.querySelector('.island-pack-seal'),closedBadge=toggle.querySelector('.island-pack-seal');assert.equal(packBadge.hidden,false);assert.equal(closedBadge.hidden,true);toggle.click();assert.equal(closedBadge.hidden,false);assert.equal(closedBadge.textContent,'1');h.context.window.IslandTools.setAchievementCount(4);assert.equal(closedBadge.textContent,'5');h.context.window.IslandTools.setAchievementCount(0);h.context.window.IslandTools.setPackReady(false);assert.equal(packBadge.hidden,true);assert.equal(closedBadge.hidden,true);toggle.click();
 let arranged=0,profile=0;const source=new h.Node('button');source.id='arrangeVillageButton';source.onclick=()=>arranged++;h.context.PlayerProfile={open:()=>profile++};
 await actions.children[3].click();actions.children[4].click();assert.equal(arranged,1);assert.equal(profile,1);
 const select=new h.Node('select');select.id='villageBuildingFinder';let changed=0;select.onchange=()=>changed++;h.context.window.IslandTools.attachBuildingFinder(select);const finder=bar.querySelector('.island-building-finder');assert.equal(finder.hidden,false);assert.equal(select.parentNode,finder);select.onchange();assert.equal(changed,1);h.context.window.IslandTools.attachBuildingFinder(select);assert.equal(finder.querySelectorAll('select').length,1);
});
test('player can claim and reveal five rewards, and an admin can edit all card option rows',async()=>{
 const h=harness();await h.context.window.FreePack.open();let opening=h.body.querySelector('.reward-opening');assert.equal(opening.open,true);assert.equal(h.claims,0);
 await opening.querySelector('.reward-opening-details').click();const box=h.body.querySelector('.free-pack-dialog');assert.equal(box.open,true);assert.equal(box.querySelector('.free-pack-claim').disabled,false);
 await box.querySelector('.free-pack-edit').click();const editor=h.body.querySelector('.free-pack-editor');assert.equal(editor.querySelectorAll('fieldset').length,5);assert.equal(editor.querySelectorAll('.free-pack-option').length,21);
 const animalRow=editor.querySelectorAll('.free-pack-option').at(-1),selectors=animalRow.querySelectorAll('select');selectors[0].value='animal';selectors[0].onchange();assert.equal(selectors[1].children.length,require('./public/stable-animals').animals.length);selectors[1].value='tharos';
 const name=editor.querySelector('input');name.value='Edited daily pack';await editor.querySelector('form').onsubmit({preventDefault(){}});assert.equal(h.saved.name,'Edited daily pack');assert.equal(h.saved.cards.length,5);assert.equal(h.saved.cards[4].options[0].kind,'animal');assert.equal(h.saved.cards[4].options[0].id,'tharos');
 await box.querySelector('.free-pack-claim').click();opening=h.body.querySelector('.reward-opening');await opening.querySelector('.reward-opening-pack').click();assert.equal(h.claims,1);h.flush();assert.equal(opening.querySelectorAll('.reward-pack-card').length,5);assert.ok(opening.querySelectorAll('.reward-card-amount').every(n=>/^\d+(?:\.\d{2})?$/.test(n.textContent)));assert.equal(opening.querySelector('.reward-card-group'),null);
 for(let i=0;i<5;i++){opening.onclick({target:opening});if(i<4){const next=opening.querySelectorAll('.reward-pack-card')[1];assert.equal(next.dataset.depth,'0');assert.equal(next.attributes['aria-hidden'],'false');}opening.onclick({target:opening});assert.equal(h.timers.size,1);h.flush();assert.equal(opening.querySelectorAll('.reward-pack-card').length,4-i);}
 assert.equal(opening.open,false);assert.equal(h.claims,1);

});

test('Stable renders owned animals and opens their book information, then returns to the island',async()=>{
 const h=harness();h.context.window.companion3D={setYaw(){}};let shown,returned=0;h.context.window.CreatureBook={openCreature:id=>shown=id};
 h.context.fetch=async()=>({ok:true,json:async()=>({total:2,animals:[{id:'tharos',name:'Tharos',species:'Veyrin',poster:'assets/creatures/tharos-poster.png',count:2}]})});
 vm.runInContext(fs.readFileSync('public/stable.js','utf8'),h.context);await h.context.window.Stable.open(()=>returned++);
 const box=h.body.querySelector('.stable-dialog');assert.equal(box.open,true);assert.equal(box.querySelector('.stable-total').textContent,'2 residents \u00b7 1 species');assert.equal(box.querySelectorAll('.stable-animal').length,1);
 assert.equal(box.querySelectorAll('.stable-resident').length,2);box.querySelector('.stable-info').click();assert.equal(shown,'tharos');box.querySelector('.stable-header').querySelector('button').click();assert.equal(returned,1);assert.equal(box.open,false);
});

test('opening retries failed requests, supports reduced motion, and keeps collection bonuses as separate cards',async()=>{
 const h=harness();h.context.matchMedia=()=>({matches:true});let attempts=0,done;
 const opening=h.context.window.RewardOpening.play({name:'Test pack',open:async()=>{if(++attempts===1)throw Error('Offline');return {cardId:'Bronze_jan.png',packBonus:5,rubyBonus:2};},onClose:completed=>done=completed});
 await opening.querySelector('.reward-opening-pack').click();assert.equal(opening.dataset.phase,'ready');assert.ok(opening.querySelector('.reward-opening-status').textContent.includes('Offline'));
 await opening.querySelector('.reward-opening-pack').click();h.flush();assert.equal(opening.querySelectorAll('.reward-pack-card').length,3);
 for(let i=0;i<3;i++){opening.onclick({target:opening});h.flush();}assert.equal(done,true);assert.equal(attempts,2);assert.equal(h.timers.size,0);
});

test('reward interaction waits for card arrival but continues during decorative effects',async()=>{
 const h=harness();
 h.context.matchMedia=()=>({matches:false});
 h.context.getComputedStyle=()=>({opacity:'1',transform:'none',translate:'none'});
 const entrance=Promise.withResolvers(),decoration=Promise.withResolvers();
 h.Node.prototype.getAnimations=function(){
  if(this.className==='reward-opening-stack')return [{animationName:'arcane-card',finished:entrance.promise}];
  if(this.className==='arcane-ring')return [{finished:decoration.promise}];
  return [];
 };
 let opens=0;
 const dialog=h.context.window.RewardOpening.play({open:async()=>{
  opens++;return {cardId:'Bronze_jan.png',packBonus:5,rubyBonus:2};
 }});
 await dialog.querySelector('.reward-opening-pack').click();
 const tap=()=>dialog.onclick({target:dialog});
 tap();
 assert.equal(dialog.dataset.phase,'opening');
 assert.equal(dialog.querySelector('.reward-opening-progress').textContent,'');
 entrance.resolve();
 await entrance.promise;
 assert.equal(dialog.dataset.phase,'cards');
 assert.equal(dialog.querySelector('.reward-opening-progress').textContent,'1 / 3');
 tap();tap();
 assert.equal(dialog.querySelector('.reward-opening-progress').textContent,'2 / 3');
 assert.ok(dialog.querySelector('.reward-arcane'));
 decoration.resolve();
 await new Promise(setImmediate);
 assert.equal(dialog.querySelector('.reward-arcane'),null);
 h.flush();
 tap();h.flush();
 tap();h.flush();
 assert.equal(dialog.open,false);
 assert.equal(opens,1);
 assert.equal(h.timers.size,0);
});

test('combined openings preserve receipt order while mounting only the visible reward fan',async()=>{
 const h=harness();
 const rewards=Array.from({length:8},(_,i)=>({kind:'footy',amount:i+1,...(i===1?{source:'amulet'}:{})}));
 let completed;
 const dialog=h.context.window.RewardOpening.play({
  combined:true,
  open:async setStatus=>{setStatus('Opening packs… 2 / 2');return {rewards};},
  onClose:value=>completed=value
 });
 await dialog.querySelector('.reward-opening-pack').click();
 for(let i=0;i<rewards.length;i++){
  const cards=dialog.querySelectorAll('.reward-pack-card');
  assert.equal(cards.length,Math.min(3,rewards.length-i));
  assert.equal(cards[0].querySelector('.reward-card-amount').textContent,String(i+1));
  dialog.onclick({target:dialog});
  h.flush();
 }
 assert.equal(completed,true);
 assert.equal(h.timers.size,0);
});

test('themed collection packs use the shared opening and preserve completion callbacks',async()=>{
 const h=harness();vm.runInContext(fs.readFileSync('public/pack-cinema.js','utf8'),h.context);let completed;
 assert.equal(h.context.window.playSpecialPackOpening({packName:'Aurora pack'},'aurora',{open:async()=>({cardId:'Bronze_jan.png'}),onClose:done=>completed=done}),true);
 const opening=h.body.querySelector('.reward-opening');assert.equal(opening.dataset.theme,'aurora');await opening.querySelector('.reward-opening-pack').click();h.flush();opening.onclick({target:opening});h.flush();assert.equal(completed,true);
});

test('admin gallery shows every reward in category order and supports full-size navigation without claiming',async()=>{
 const h=harness();await h.context.window.FreePack.open();const opening=h.body.querySelector('.reward-opening');await opening.querySelector('.reward-opening-preview').click();
 const gallery=h.body.querySelector('.reward-gallery');assert.equal(gallery.open,true);assert.equal(h.claims,0);
 const sections=gallery.querySelectorAll('.reward-gallery-section');assert.deepEqual(sections.map(s=>s.querySelector('h3').textContent),['Gem currencies (2)','Footy (1)','Time boosts (2)',`Animals (${require('./public/stable-animals').animals.length})`,'Collection cards (2)']);assert.equal(gallery.querySelectorAll('.reward-pack-card').length,7+require('./public/stable-animals').animals.length);
 assert.equal(gallery.querySelector('.reward-card-name').textContent,'Garnet');assert.ok(gallery.querySelectorAll('.reward-card-amount').every(n=>['1','1.00'].includes(n.textContent)));
 gallery.querySelector('.reward-gallery-tile').querySelector('button').click();const viewer=h.body.querySelector('.reward-card-inspector');assert.equal(viewer.querySelector('h2').textContent,'Garnet');assert.equal(viewer.querySelector('.reward-inspector-prev').disabled,true);
 viewer.querySelector('.reward-inspector-next').click();assert.equal(viewer.querySelector('h2').textContent,'Ruby');viewer.querySelector('.reward-inspector-prev').click();assert.equal(viewer.querySelector('h2').textContent,'Garnet');
 const search=gallery.querySelector('.reward-gallery-search');search.value='tharos';search.oninput();assert.equal(gallery.querySelectorAll('.reward-gallery-tile').filter(n=>!n.hidden).length,1);assert.equal(h.claims,0);assert.equal(h.timers.size,0);
});

test('creature reward cards have a rarity ribbon in the shared renderer, other rewards do not',()=>{
 const h=harness();for(const rarity of ['common','rare','epic','legendary','unique']){
  const card=h.context.window.RewardOpening.card({kind:'animal',id:'tharos',amount:1,rarity});assert.equal(card.dataset.rarity,rarity);assert.equal(card.querySelector('.reward-card-rarity-ribbon').attributes['aria-label'],rarity+' rarity');
 }
 const pet=h.context.window.RewardOpening.card({kind:'rubyItem',id:'pet:fox',amount:1,rarity:'rare'});assert.equal(pet.dataset.rarity,'rare');
 const neutral=h.context.window.RewardOpening.card({kind:'animal',id:'talren',amount:1});assert.equal(neutral.dataset.rarity,'unassigned');
 assert.equal(h.context.window.RewardOpening.card({kind:'gem',id:'bronze',amount:5}).querySelector('.reward-card-rarity-ribbon'),null);
 const groups=h.context.RewardCardArt.samples({animal:[{id:'tharos',name:'Tharos',rarity:'unique'}]});assert.equal(groups.find(g=>g.kind==='animal').rewards[0].rarity,'unique');
});

test('creature cards use tightly fitted SVG frames while collection cards keep their original images',()=>{
 const h=harness();const card=h.context.window.RewardOpening.card({kind:'animal',id:'tharos',amount:1,rarity:'unique'});const picture=card.querySelector('.reward-card-picture'),svg=picture.querySelector('svg');assert.equal(svg.attributes.viewBox,'174 148 479 400');assert.equal(svg.attributes.preserveAspectRatio,'xMidYMid meet');assert.equal(svg.querySelector('image').attributes.width,768);assert.equal(card.querySelector('.reward-card-amount').textContent,'1');assert.equal(card.querySelector('.reward-card-name').textContent,'Tharos');
 const collection=h.context.window.RewardOpening.card({kind:'card',id:'Bronze_jan.png',amount:1});assert.ok(collection.querySelector('.reward-card-picture').querySelector('img'));
});

test('admin editor adds, duplicates and removes reward cards',async()=>{
 const h=harness();await h.context.window.FreePack.open();await h.body.querySelector('.reward-opening-details').click();await h.body.querySelector('.free-pack-edit').click();
 const editor=h.body.querySelector('.free-pack-editor'),find=text=>editor.querySelectorAll('button').find(b=>b.textContent===text);
 find('Add reward card').click();assert.equal(editor.querySelectorAll('fieldset').length,6);
 find('Duplicate card').click();assert.equal(editor.querySelectorAll('fieldset').length,7);
 find('Remove card').click();assert.equal(editor.querySelectorAll('fieldset').length,6);
 await editor.querySelector('form').onsubmit({preventDefault(){}});assert.equal(h.saved.cards.length,6);
});

test('daily and regular pack editors save the displayed card order without dropping edits',async()=>{
 for(const daily of [true,false]){
  const h=harness();let applied;
  if(daily){await h.context.window.FreePack.open();await h.body.querySelector('.reward-opening-details').click();await h.body.querySelector('.free-pack-edit').click();}
  else await h.context.window.FreePack.editRewards(['First','Second','Third'].map(title=>({title,options:[{kind:'footy',id:'',min:1,max:1,chance:100}]})),cards=>{applied=cards;});
  const editor=h.body.querySelector('.free-pack-editor'),list=editor.querySelector('.free-pack-card-list'),cards=list.querySelectorAll('fieldset'),move=(card,label)=>card.querySelectorAll('button').find(b=>b.textContent===label);
  cards.forEach((card,i)=>{card.querySelector('input').value='Card '+i;});
  assert.equal(move(cards[0],'Move up').disabled,true);assert.equal(move(cards.at(-1),'Move down').disabled,true);
  move(cards[1],'Move up').click();assert.equal(list.querySelectorAll('fieldset')[0],cards[1]);
  move(cards[0],'Move down').click();assert.equal(list.querySelectorAll('fieldset')[2],cards[0]);
  assert.equal(list.querySelectorAll('legend')[0].textContent,'Reward card 1');
  await editor.querySelector('form').onsubmit({preventDefault(){}});
  const saved=daily?h.saved.cards:applied;assert.deepEqual(Array.from(saved.slice(0,3),card=>card.title),['Card 1','Card 2','Card 0']);assert.equal(saved.length,cards.length);assert.ok(saved.every(card=>card.options.length>0));
 }
});

test('daily seal stays separate from regular pack design and reward editing',async()=>{
 const h=harness();await h.context.window.FreePack.open();const daily=h.body.querySelector('.reward-opening');assert.equal(daily.querySelector('.reward-daily-seal').src,'assets/rewards/daily-sun-seal.svg');assert.equal(daily.querySelector('.reward-opening-pack').className.includes('reward-opening-pack-designed'),false);assert.equal(daily.querySelector('.reward-wrapper-brand'),null);assert.equal(daily.querySelector('.reward-wrapper-caption'),null);
 await daily.querySelector('.reward-opening-details').click();await h.body.querySelector('.free-pack-edit').click();assert.equal(h.body.querySelector('.free-pack-editor').querySelectorAll('input').some(n=>n.type==='color'),false);
 let selected;await h.context.window.FreePack.editRewards([],cards=>{selected=cards;});const editors=h.body.querySelectorAll('.free-pack-editor'),editor=editors[editors.length-1];await editor.querySelector('form').onsubmit({preventDefault(){}});assert.equal(selected.length,1);assert.equal(h.saved,undefined);
 const preview=h.context.window.RewardOpening.cover('Bronze',{base:'#a56030'});assert.equal(preview.querySelector('.pack-design-title').textContent,'Bronze');assert.equal(preview.style['--wrapper-base'],'#a56030');
});

test('pack shop displays free and paid packs and tabbed odds without buying',async()=>{
 const h=harness(),config=rules.defaults(),paid={id:'bronze',name:'Bronze',price:15,currency:'footy',cards:[{title:'Collection card',options:[{kind:'card',id:'Bronze_jan.png',min:1,max:1,chance:100}]},{title:'Rubies',options:[{kind:'gem',id:'bronze',min:5,max:15,chance:100}]}]};let buys=0;
 h.context.fetch=async(url,options)=>{if(url==='/pack-shop')return {ok:true,json:async()=>({serverNow:Date.now(),canEdit:false,catalog:{gem:[{id:'bronze',name:'Ruby'}],card:[{id:'Bronze_jan.png',name:'Jan'}]},daily:{id:'daily',daily:true,name:config.name,cards:config.cards,enabled:true,nextAt:0},packs:[paid]})};buys++;throw Error('Unexpected purchase');};
 vm.runInContext(fs.readFileSync('public/pack-shop.js','utf8'),h.context);await h.context.window.PackShop.open();const shop=h.body.querySelector('.pack-shop-dialog');assert.equal(shop.querySelectorAll('.pack-shop-tile').length,2);assert.equal(shop.querySelectorAll('.pack-shop-buy')[0].textContent,'Free');assert.equal(shop.querySelectorAll('.pack-shop-buy')[1].textContent,'15.00 Footy');assert.equal(shop.querySelector('.reward-daily-seal').src,'assets/rewards/daily-sun-seal.svg');
 shop.querySelectorAll('.pack-shop-info')[1].click();const odds=h.body.querySelector('.pack-odds-dialog');assert.equal(odds.querySelectorAll('.pack-odds-tabs')[0].children.length,2);assert.equal(odds.querySelector('.pack-odds-percent').textContent,'100.00%');odds.querySelector('.pack-odds-tabs').children[1].click();assert.equal(odds.querySelector('.reward-card-amount').textContent,'5\u201315');assert.equal(odds.querySelector('.reward-card-name').textContent,'Ruby');assert.equal(buys,0);assert.equal(h.claims,0);
 odds.close();config.cards[4].options=[{kind:'gem',id:'bronze',min:1,max:1,chance:90},{kind:'gem',id:'bronze',min:2,max:2,chance:1},{kind:'gem',id:'bronze',min:3,max:3,chance:9}];
 shop.querySelectorAll('.pack-shop-info')[0].click();const dailyOdds=h.body.querySelector('.pack-odds-dialog');assert.equal(dailyOdds.querySelector('.pack-odds-tabs').children[4].attributes['aria-selected'],'true');assert.deepEqual(dailyOdds.querySelectorAll('.pack-odds-percent').map(n=>n.textContent),['1.00%','9.00%','90.00%']);assert.deepEqual(config.cards[4].options.map(o=>o.chance),[90,1,9]);
});

test('pack shop explains a missing backend route without displaying raw HTML',async()=>{
 const h=harness();h.context.fetch=async()=>({ok:false,status:404,text:async()=>'<html><pre>Cannot GET /pack-shop</pre></html>'});vm.runInContext(fs.readFileSync('public/pack-shop.js','utf8'),h.context);await h.context.window.PackShop.open();const shop=h.body.querySelector('.pack-shop-dialog'),message=shop.querySelector('.pack-shop-status').textContent;assert.ok(message.includes('The pack shop is not available on this server yet.'));assert.equal(message.includes('<html>'),false);assert.ok(shop.querySelectorAll('button').some(b=>b.textContent==='Retry'));
});

test('daily and paid odds previews start on the true final card for any card count',async()=>{
 const h=harness(),cards=n=>Array.from({length:n},(_,i)=>({title:'Reward '+(i+1),options:[{kind:'footy',id:'',min:i+1,max:i+1,chance:100}]}));
 h.context.fetch=async()=>({ok:true,json:async()=>({serverNow:Date.now(),canEdit:false,catalog:{gem:[]},daily:{daily:true,id:'daily',name:'Daily',enabled:true,nextAt:0,cards:cards(7)},packs:[{id:'paid',name:'Paid',price:10,currency:'footy',cards:cards(3)}]})});
 vm.runInContext(fs.readFileSync('public/pack-shop.js','utf8'),h.context);await h.context.window.PackShop.open();const buttons=h.body.querySelectorAll('.pack-shop-info');
 for(const [index,last] of [[0,7],[1,3]]){buttons[index].click();const dialog=h.body.querySelector('.pack-odds-dialog'),tabs=dialog.querySelector('.pack-odds-tabs').children;assert.equal(tabs[last-1].attributes['aria-selected'],'true');assert.equal(dialog.querySelector('.pack-odds-strip').querySelector('.reward-card-amount').textContent,String(last));dialog.close();}
});

test('paid shop cooldown shows hours/minutes and unlocks after expiry',async()=>{
 const h=harness();let now=1700000000000;h.context.Date={now:()=>now};const nextAt=now+150*60000;
 h.context.fetch=async()=>({ok:true,json:async()=>({serverNow:now,canEdit:false,catalog:{gem:[]},daily:{daily:true,id:'daily',name:'Daily',enabled:true,nextAt:0,cards:[]},packs:[{id:'paid',name:'Silver',price:10,currency:'footy',nextAt,cooldownMinutes:150,cards:[]},{id:'other',name:'Bronze',price:5,currency:'footy',cards:[]}]})});
 vm.runInContext(fs.readFileSync('public/pack-shop.js','utf8'),h.context);await h.context.window.PackShop.open();
 let buttons=h.body.querySelectorAll('.pack-shop-buy');assert.equal(buttons[1].disabled,true);assert.equal(buttons[1].textContent,'Unlocks in 2h 30m');assert.equal(buttons[2].disabled,false);
 now=nextAt;await h.context.window.PackShop.open();buttons=h.body.querySelectorAll('.pack-shop-buy');assert.equal(buttons[1].disabled,false);assert.equal(buttons[1].textContent,'10.00 Footy');
});

test('daily pack refreshes wallets and island resources only after the last reveal or an early close',async()=>{
 const h=harness();let wallets=0,inventory=0,events=0;h.context.loadUsers=()=>wallets++;h.context.loadInventory=()=>inventory++;h.context.window.dispatchEvent=()=>events++;
 await h.context.window.FreePack.open();const opening=h.body.querySelector('.reward-opening');await opening.querySelector('.reward-opening-pack').click();h.flush();assert.equal(h.claims,1);assert.equal(wallets,0);assert.equal(inventory,0);assert.equal(events,0);
 for(let i=0;i<4;i++){opening.onclick({target:opening});h.flush();assert.equal(wallets,0);assert.equal(events,0);}
 opening.onclick({target:opening});h.flush();assert.equal(wallets,1);assert.equal(inventory,1);assert.equal(events,1);
 await h.context.window.FreePack.open();const second=h.body.querySelector('.reward-opening');await second.querySelector('.reward-opening-pack').click();h.flush();assert.equal(wallets,1);second.querySelector('.reward-opening-close').click();assert.equal(wallets,2);assert.equal(events,2);
});

test('admin can save extra rewards and copy a preset into another pack draft',async()=>{
 const h=harness(),originalFetch=h.context.fetch;let presets=[],applied;
 h.context.fetch=async(url,options)=>{if(url==='/admin/pack-reward-presets'){if(options.method==='POST'){const body=JSON.parse(options.body),preset={id:'preset-one',name:body.name,cards:body.cards};presets.push(preset);return {ok:true,json:async()=>({preset})};}return {ok:true,json:async()=>({presets})};}return originalFetch(url,options);};
 await h.context.window.FreePack.editRewards([],cards=>{applied=cards;});const editor=h.body.querySelector('.free-pack-editor'),library=editor.querySelector('.pack-reward-presets'),find=text=>editor.querySelectorAll('button').find(b=>b.textContent===text);
 library.querySelector('input').value='Small ruby bonus';await find('Save current rewards as preset').click();assert.equal(presets.length,1);assert.equal(presets[0].name,'Small ruby bonus');
 find('Add reward card').click();assert.equal(editor.querySelectorAll('fieldset').length,2);find('Replace rewards with preset').click();assert.equal(editor.querySelectorAll('fieldset').length,1);
 find('Add preset cards').click();assert.equal(editor.querySelectorAll('fieldset').length,2);await editor.querySelector('form').onsubmit({preventDefault(){}});assert.equal(applied.length,2);assert.equal(applied[0].options[0].max,5);assert.equal(presets[0].cards.length,1);assert.equal(h.saved,undefined);
});

test('regular openings reveal extras before the main card and render the awarded pack design',async()=>{
 const h=harness(),art=h.context.RewardCardArt,extra={kind:'pack',id:'bronze',packName:'Bronze',appearance:{base:'#854322',accent:'#b77b44',trim:'#ffd599'},amount:1};
 const result={cardId:'Gold_lotte.png',extraRewards:[{kind:'footy',amount:10},extra],packBonus:2,rubyBonus:1};const rewards=art.normalize(result);assert.equal(rewards.length,5);assert.equal(rewards[4].kind,'card');assert.equal(rewards[4].id,'Gold_lotte.png');assert.equal(rewards[0].kind,'footy');assert.equal(art.normalize({rewards}).at(-1).id,'Gold_lotte.png');
 const card=h.context.window.RewardOpening.card(extra);assert.equal(card.querySelector('.pack-design-title').textContent,'Bronze');assert.equal(card.querySelector('.pack-design-preview').style['--wrapper-base'],'#854322');
 const opening=h.context.window.RewardOpening.play({name:'Bronze',open:async()=>result});assert.equal(opening.querySelector('.reward-opening-next').hidden,true);await opening.querySelector('.reward-opening-pack').click();h.flush();assert.equal(opening.querySelector('.reward-opening-next').hidden,false);assert.equal(opening.querySelector('.reward-card-name').textContent,'Footy');
});

test('stable roster switches individual models and rotates the active animal',async()=>{
 const h=harness();let yaw;h.context.window.companion3D={setYaw:(host,value)=>yaw=value};
 h.context.fetch=async()=>({ok:true,json:async()=>({total:2,animals:[{id:'tharos',name:'Tharos',species:'Veyrin',poster:'a.png',count:1},{id:'brugar',name:'Brakk',species:'Brugar',poster:'b.png',count:1}]})});
 vm.runInContext(fs.readFileSync('public/stable.js','utf8'),h.context);await h.context.window.Stable.open(()=>{});const stable=h.body.querySelector('.stable-dialog');assert.equal(stable.querySelectorAll('.stable-model').length,1);assert.equal(stable.querySelector('.stable-model').dataset.species,'brugar');
 const model=stable.querySelector('.stable-model');model.onpointerdown({button:0,clientX:10});model.onpointermove({clientX:110});model.onpointerup();assert.equal(yaw,65*Math.PI/180);model.onpointermove({clientX:210});assert.equal(yaw,65*Math.PI/180);stable.querySelectorAll('.stable-resident')[1].click();assert.equal(stable.querySelector('.stable-model').dataset.species,'tharos');assert.equal(stable.querySelector('.stable-position').textContent,'2 / 2');stable.querySelectorAll('.stable-resident')[1].click();assert.equal(stable.querySelector('.stable-model').dataset.species,'tharos');stable.querySelector('.stable-header').querySelector('button').click();assert.equal(stable.querySelector('.stable-model'),null);
});

test('regular reward editor shows the final collection pool and copies it as an editable extra',async()=>{
 const h=harness();let applied;await h.context.window.FreePack.editRewards([],cards=>applied=cards,['Bronze_jan.png','Gold_lotte.png']);const editor=h.body.querySelector('.free-pack-editor');assert.equal(editor.querySelector('.pack-main-card').querySelectorAll('.reward-pack-card').length,2);
 editor.querySelectorAll('button').find(b=>b.textContent==='Copy final card to extra rewards').click();const slots=editor.querySelectorAll('fieldset');assert.equal(slots.length,2);const rows=slots[1].querySelectorAll('.free-pack-option');assert.equal(rows.length,2);rows[0].querySelectorAll('input').at(-1).value='25';rows[1].querySelectorAll('input').at(-1).value='75';await editor.querySelector('form').onsubmit({preventDefault(){}});assert.equal(applied[1].options[0].chance,25);assert.equal(applied[1].options[1].chance,75);assert.equal(applied[1].options[1].id,'Gold_lotte.png');
});

test('packed creature token card shows portrait and authoritative updated balance',()=>{
 const h=harness();const card=h.context.window.RewardOpening.card({kind:'brawlToken',id:'rill-species',amount:3,tokenProgress:{before:4,after:7,target:10}});
 assert.equal(card.querySelector('.reward-token-balance').textContent,'7 tokens');
 assert.equal(card.querySelector('.reward-token-type').textContent,'+3 BRAWL TOKENS');
 assert.equal(card.querySelector('.reward-token-fill').style.width,'70%');
 assert.equal(card.querySelector('.reward-token-bar').attributes['aria-valuenow'],'7');
 assert.ok(card.querySelector('.reward-card-picture').children.length);
 const preview=h.context.window.RewardOpening.card({kind:'brawlToken',id:'rill-species',amount:3});assert.equal(preview.querySelector('.reward-token-bar').textContent,'+3 tokens');
});
