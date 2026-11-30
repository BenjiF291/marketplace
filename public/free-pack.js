(() => {
 const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls||'';if(text!==undefined)n.textContent=text;return n;};
 const pendingKey=()=>`free-pack-pending:${currentUserId}`;
 let dialog,state,receipt,opening=false;
 async function request(url,method='GET',body){const response=await fetch(API_URL+url,{method,headers:resourceHeaders(),...(body?{body:JSON.stringify(body)}:{})});if(!response.ok)throw Error(await response.text());return response.json();}
 function button(text,fn){const b=el('button','free-pack-button',text);b.type='button';b.onclick=fn;return b;}
 function remaining(){if(state?.canEdit)return 0;return Math.max(0,(state?.nextAt||0)-(Date.now()+(state?.offset||0)));}
 function tick(){const status=dialog?.querySelector('.free-pack-countdown'),left=remaining(),hours=Math.floor(left/3600000),minutes=Math.floor(left%3600000/60000),seconds=Math.floor(left%60000/1000);if(status)status.textContent=state?.canEdit?'Admin testing: unlimited free packs.':left?`Next pack in ${hours}h ${minutes}m ${seconds}s`:'Your free pack is ready.';const claim=dialog?.querySelector('.free-pack-claim');if(claim&&!claim.dataset.busy)claim.disabled=!state?.config.enabled||left>0;window.IslandTools?.setPackReady(!!state?.config.enabled&&!left);const launch=document.getElementById('freePackLauncher');if(launch){launch.dataset.ready=String(!!state?.config.enabled&&!left);launch.title=left?`Pack shop: daily pack ready in ${hours}h ${minutes}m`:'Pack shop: free daily pack ready';}}
 function refreshClaimedRewards(){window.dispatchEvent(new Event('free-pack-claimed'));loadUsers();loadInventory();load().catch(()=>{});}
 function reveal(result){receipt=result;dialog?.close();return window.RewardOpening.play({name:result.name,daily:true,admin:state?.canEdit===true,appearance:result.appearance,result,onClose:refreshClaimedRewards,onDetails:details,onPreview:state?.canEdit?previewCards:null});}
 function startOpening(){dialog?.close();let claimed=false;return window.RewardOpening.play({name:state.config.name,daily:true,admin:state.canEdit===true,appearance:state.config.appearance,open:async()=>{const result=await claimRewards();claimed=true;return result;},onClose:()=>{if(claimed)refreshClaimedRewards();},onDetails:details,onPreview:state.canEdit?previewCards:null});}
 async function open(){if(opening||document.querySelector('.reward-opening[open]'))return;opening=true;try{const data=await load();if(data.canClaim&&data.config.enabled)startOpening();else await details();}catch{await details();}finally{opening=false;}}
 async function load(){const data=await request('/free-pack');state={...data,offset:data.serverNow-Date.now()};if(dialog?.open){await window.CardDisplayNames?.load();if(!dialog.open)return;dialog.querySelector('h2').textContent=data.config.name;dialog.querySelector('.free-pack-edit').hidden=!data.canEdit;dialog.querySelector('.free-pack-preview').hidden=!data.canEdit;dialog.querySelector('.free-pack-description').textContent=`${data.config.cards.length} reward cards, free every ${data.config.cooldownHours} hours.`;renderOdds();if(!data.config.enabled)dialog.querySelector('.free-pack-message').textContent='This pack is currently paused.';const pending=localStorage.getItem(pendingKey());if(data.lastClaim&&data.lastClaim.requestId===pending){localStorage.removeItem(pendingKey());reveal(data.lastClaim);}}
  tick();return data;
 }
 function renderOdds(){const box=dialog.querySelector('.free-pack-odds');box.replaceChildren();box.append(el('summary','','View reward chances'));state.config.cards.forEach((card,i)=>{const section=el('section');section.append(el('h3','',`Card ${i+1}: ${card.title}`));card.options.forEach(o=>section.append(el('p','',`${CurrencyFormat.percent(o.chance)} - ${o.min===o.max?o.min:o.min+'-'+o.max} ${o.kind==='footy'?'Footy':o.kind==='card'?CardDisplayNames.name(o.id):(o.kind==='brawlToken'&&o.id.startsWith('rarity:')?o.id.slice(7)+' (random creature)':null)||(o.kind==='rubyItem'&&o.id.startsWith('rarity:clothing:')?o.id.slice(16)+' clothing (random item)':null)||(o.kind==='randomCardByTier'?state.randomCardByTier?.find(pool=>pool.id===o.id)?.name||'Random card by tier':null)||(window.StableAnimals?.animals.find(a=>a.id===o.id)?.name)||({bronze:'Rubies','rare-bronze':'Garnet',skip:'Skip',leap:'Leap'})[o.id]||o.id}${o.kind==='brawlToken'?' Brawl tokens':''}`)));box.append(section);});}
 async function claimRewards(){let requestId=localStorage.getItem(pendingKey());if(!requestId){requestId=crypto.randomUUID();localStorage.setItem(pendingKey(),requestId);}
  const result=await request('/free-pack/claim','POST',{requestId});localStorage.removeItem(pendingKey());state.nextAt=result.nextAt;receipt=result;tick();return result;
 }
 function claim(){return startOpening();}
 async function details(){receipt=null;if(!dialog){dialog=el('dialog','free-pack-dialog');dialog.setAttribute('aria-label','Free daily pack');const header=el('header');header.append(el('h2','','Daily pack'),button('Close',()=>dialog.close()));const edit=button('Edit pack',editPack);edit.classList.add('free-pack-edit');edit.hidden=true;const preview=button('Preview all reward cards',previewCards);preview.classList.add('free-pack-preview');preview.hidden=true;const claimButton=button('Claim free pack',claim);claimButton.classList.add('free-pack-claim');claimButton.disabled=true;
   dialog.append(header,el('p','free-pack-description'),el('p','free-pack-countdown'),el('p','free-pack-message'),claimButton,edit,preview,el('div','free-pack-rewards'),el('details','free-pack-odds'));dialog.querySelector('.free-pack-message').setAttribute('role','status');document.body.append(dialog);}
  dialog.querySelector('.free-pack-rewards').replaceChildren();dialog.querySelector('.free-pack-claim').hidden=false;dialog.querySelector('.free-pack-message').textContent='Loading...';if(!dialog.open)dialog.showModal();
  try{const data=await load();dialog.querySelector('.free-pack-message').textContent=data.config.enabled?'':'This pack is currently paused.';if(data.lastClaim&&!data.canClaim&&!receipt){const area=dialog.querySelector('.free-pack-rewards');area.append(button('View your last rewards',()=>reveal(data.lastClaim)));}}catch(error){dialog.querySelector('.free-pack-message').textContent=error.message;}
 }
 async function previewCards(){try{const {catalog}=await request('/admin/free-pack');await window.CardDisplayNames?.load();window.RewardGallery.open(catalog);}catch(error){await details();dialog.querySelector('.free-pack-message').textContent=error.message;}}
 async function editPack(){const message=dialog.querySelector('.free-pack-message');message.textContent='Loading editor...';try{const {config,catalog}=await request('/admin/free-pack');await window.CardDisplayNames?.load();message.textContent='';editor(config,catalog);}catch(error){message.textContent=error.message;}}
 function editor(config,catalog,onSave,collectionCard){
  catalog ??= {};
  const box=el('dialog','free-pack-editor');box.setAttribute('aria-label',onSave?'Edit pack rewards':'Edit daily pack');const form=el('form');form.append(el('h2','',onSave?'Pack rewards':'Daily pack editor'),el('p','','Add up to 30 cards. Each card draws one reward from its options. Chances per card must total 100%. Changes apply to future claims.'));
  const input=(value,type='text')=>{const n=el('input');n.type=type;n.value=value;if(type==='number'){n.min='0';n.step='any';}return n;};
  const field=(label,control)=>{const l=el('label','',label);l.append(control);return l;};
  const name=input(config.name),cooldown=input(config.cooldownHours,'number'),enabled=input('','checkbox');enabled.checked=config.enabled;
  if(!onSave)form.append(field('Pack name',name),field('Hours between claims',cooldown),field('Pack enabled',enabled));
  const kinds={brawlToken:'Brawl token',animal:'Animal',gem:'Gem currency',footy:'Footy',boost:'Time boost',rubyItem:'Shop item',amulet:'Amulet',pack:'Collection pack',card:'Specific Card',randomCardByTier:'Random Card by Tier',upgradeShard:'Upgrade Shard',upgradeCore:'Upgrader Core',upgradeToken:'Upgrader Token',cardXpPotion:'Card XP Potion'};
  const readCards=[];
  let savePreset;
  if(onSave){
   const library=el('section','pack-reward-presets'),presetName=input(''),select=el('select'),presetStatus=el('p');let presets=[];
   presetName.placeholder='Example: Small ruby rewards';presetName.maxLength=80;select.setAttribute('aria-label','Saved reward preset');presetStatus.setAttribute('role','status');
   async function loadPresets(){const result=await request('/admin/pack-reward-presets');presets=result.presets||[];select.replaceChildren(new Option('Choose a saved preset',''));presets.forEach(p=>select.append(new Option(`${p.name} (${p.cards.length} cards)`,p.id)));}
   savePreset=async cards=>{presetStatus.textContent='Saving preset…';try{const result=await request('/admin/pack-reward-presets','POST',{name:presetName.value.trim()||cards[0]?.title,cards});await loadPresets();select.value=result.preset.id;presetStatus.textContent='Preset saved. You can reuse it on any pack.';}catch(error){presetStatus.textContent=error.message;}};
   function usePreset(replace){const preset=presets.find(p=>p.id===select.value);if(!preset){presetStatus.textContent='Choose a saved preset first.';return;}if((replace?0:readCards.length)+preset.cards.length>30){presetStatus.textContent='A pack can have at most 30 extra reward cards.';return;}if(replace){readCards.length=0;cardList.replaceChildren();}preset.cards.forEach(card=>addCard(structuredClone(card)));presetStatus.textContent='Preset copied. Apply rewards to the builder, then save the pack.';}
   library.append(el('h3','','Saved extra rewards'),el('p','','Save all rewards below, or save an individual card. Loading a preset copies its settings; other packs stay unchanged.'),field('Preset name',presetName),button('Save current rewards as preset',()=>savePreset(readCards.map(read=>read()))),field('Saved presets',select),button('Add preset cards',()=>usePreset(false)),button('Replace rewards with preset',()=>usePreset(true)),button('Refresh presets',()=>loadPresets().catch(error=>{presetStatus.textContent=error.message;})),presetStatus);form.append(library);
   loadPresets().catch(error=>{presetStatus.textContent=error.message;});
  }
  const cardList=el('div','free-pack-card-list');form.append(cardList);
  function addCard(card){if(readCards.length>=30)return;const section=el('fieldset');section.append(el('legend','',`Reward card ${readCards.length+1}`));const title=input(card.title);section.append(field('Card title',title));const rows=el('div','free-pack-option-list'),total=el('p','free-pack-total');const entries=[];
   const sum=()=>{total.textContent=`Total chance: ${CurrencyFormat.percent(entries.reduce((n,r)=>n+Number(r.chance.value),0))}`;};
   function add(option={kind:'gem',id:'bronze',min:1,max:1,chance:0}){const row=el('div','free-pack-option');const kind=el('select');Object.entries(kinds).forEach(([id,label])=>kind.append(new Option(label,id)));kind.value=option.kind;const id=el('select'),min=input(option.min,'number'),max=input(option.max,'number'),chance=input(option.chance,'number');
    const search=input('');search.placeholder='Find an item…';
    const preview=el('p','random-card-pool-preview');
    preview.setAttribute('role','status');
    function previewPool(){
     preview.hidden=kind.value!=='randomCardByTier';
     if(preview.hidden)return;
     const pool=catalog.randomCardByTier?.find(entry=>entry.id===id.value);
     preview.textContent=!pool?'Random-card categories are unavailable.':
      pool.count?(`${pool.count} eligible ${pool.count===1?'card':'cards'}. Every eligible card has an equal chance.`):
       'No eligible cards currently exist in this reward category.';
    }
    function items(selected) {
     const type=kind.value,term=search.value.trim().toLowerCase();
     const choices=type==='footy'?[{id:'',name:'Footy'}]:(window.UpgraderCatalog?.rewards[type] ?? catalog[type] ?? []);
     const shown=choices.filter(item=>item.id===selected || item.name.toLowerCase().includes(term) || item.id.toLowerCase().includes(term));
     id.replaceChildren();
     if(type==='randomCardByTier'){
      for(const tier of [...new Set(shown.map(entry=>entry.tier))]){
       const group=el('optgroup');group.label=tier;
       shown.filter(item=>item.tier===tier).forEach(item=>group.append(new Option(item.name,item.id)));
       id.append(group);
      }
     }else if(type==='upgradeToken'){
      for(const level of ['epic','legendary']){
       const group=el('optgroup');group.label=level==='epic'?'Epic':'Legendary';
       shown.filter(item=>item.level===level).forEach(item=>group.append(new Option(item.name,item.id)));
       if(group.children.length)id.append(group);
      }
     }else shown.forEach(item=>id.append(new Option(type==='card'?CardDisplayNames.name(item.id,item.name):item.name,item.id)));
     if(!shown.length)id.add(new Option('No items available',''));
     if(shown.some(item=>item.id===selected))id.value=selected;
     id.disabled=type==='footy'||!shown.length;
     previewPool();
    }
    items(option.id);
    search.oninput=()=>items(id.value);
    id.onchange=previewPool;
    kind.onchange=()=>{search.value='';items();};
    chance.oninput=sum;
    const entry={row,kind,id,min,max,chance};entries.push(entry);const remove=button('Remove',()=>{entries.splice(entries.indexOf(entry),1);row.remove();sum();});row.append(field('Reward type',kind),field('Search items',search),field('Item',id),field('Minimum',min),field('Maximum',max),field('Chance %',chance),remove,preview);
    if (window.OpeningGlows) row.append(button('Opening Glow', () => window.OpeningGlows.assignReward(kind.value, id.value)));
    rows.append(row);sum();
   }
   const read=()=>({title:title.value,options:entries.map(r=>({kind:r.kind.value,id:r.id.value,min:Number(r.min.value),max:Number(r.max.value),chance:Number(r.chance.value)}))});
   const order=el('div','free-pack-card-order');
   function move(offset){const from=readCards.indexOf(read),to=from+offset;if(from<0||to<0||to>=readCards.length)return;readCards.splice(from,1);readCards.splice(to,0,read);readCards.forEach(entry=>cardList.append(entry.section));renumber();(offset<0?read.up:read.down).focus();}
   read.section=section;read.up=button('Move up',()=>move(-1));read.down=button('Move down',()=>move(1));order.append(read.up,read.down);section.append(order);
   card.options.forEach(add);section.append(rows,button('Add reward option',()=>{if(entries.length<100)add();}),button('Equalize chances',()=>{entries.forEach((r,i)=>{r.chance.value=i===entries.length-1?100-(entries.length-1)*Math.floor(10000/entries.length)/100:Math.floor(10000/entries.length)/100;});sum();}),total,button('Duplicate card',()=>addCard(read())),button('Remove card',()=>{if(readCards.length<=1)return;readCards.splice(readCards.indexOf(read),1);section.remove();renumber();}));cardList.append(section);
   readCards.push(read);renumber();
   if(onSave)section.append(button('Save card as preset',()=>savePreset([read()])));
  }
  function renumber(){readCards.forEach((read,i)=>{read.section.querySelector('legend').textContent=`Reward card ${i+1}`;read.up.disabled=i===0;read.down.disabled=i===readCards.length-1;read.up.setAttribute('aria-label',`Move reward card ${i+1} up`);read.down.setAttribute('aria-label',`Move reward card ${i+1} down`);});}
  config.cards.forEach(addCard);form.append(button('Add reward card',()=>addCard({title:'Extra reward',options:[{kind:'gem',id:'bronze',min:1,max:5,chance:100}]})));
  if(onSave&&collectionCard){const main=el('section','pack-main-card');main.append(el('h3','','Final card - collection pool'),el('p','','This is the final card configured in the picker above. Copy it to create an editable extra reward card. Change the original using the collection-card picker.'));const choices=el('div','pack-main-card-options');collectionCard.options.forEach(option=>{const item=el('div','pack-main-card-item'),frame=el('div','pack-main-card-art');frame.append(window.RewardOpening.card({...option,amount:1}));item.append(frame,el('span','',CurrencyFormat.percent(option.chance)));choices.append(item);});main.append(choices,button('Copy final card to extra rewards',()=>addCard(structuredClone(collectionCard))));form.append(main);}
  const status=el('p');status.setAttribute('role','status');const save=el('button','free-pack-button',onSave?'Apply rewards to builder':'Save pack');save.type='submit';if(onSave)form.append(el('p','','Apply your changes here, then Save Pack Changes in the Pack Builder to publish them.'));form.append(status,button('Cancel',()=>box.close()),save);box.append(form);document.body.append(box);box.addEventListener('close',()=>box.remove(),{once:true});box.showModal();
  form.onsubmit=async event=>{event.preventDefault();save.disabled=true;status.textContent='Saving…';try{if(onSave){await onSave(readCards.map(read=>read()));box.close();return;}await request('/admin/free-pack','PUT',{name:name.value,cooldownHours:Number(cooldown.value),enabled:enabled.checked,cards:readCards.map(read=>read())});box.close();await load();}catch(error){status.textContent=error.message;}finally{save.disabled=false;}};
 }
 window.FreePack={open,details,editRewards:async(cards,onSave,collectionIds=[])=>{const {catalog}=await request('/admin/free-pack');await window.CardDisplayNames?.load();editor({name:'Pack rewards',cards:cards.length?cards:[{title:'Extra reward',options:[{kind:'gem',id:'bronze',min:1,max:5,chance:100}]}]},catalog,onSave,collectionIds.length?{title:'Collection card',options:collectionIds.map(id=>({kind:'card',id,min:1,max:1,chance:100/collectionIds.length}))}:null);}};window.addEventListener('island-ready',()=>load().catch(()=>{}));window.addEventListener('focus',()=>load().catch(()=>{}));window.addEventListener('pack-timers-changed',()=>load().catch(()=>{}));
 setInterval(()=>{if(!document.hidden)tick();},1000);
 setInterval(()=>{if(!document.hidden)load().catch(()=>{});},300000);
})();
