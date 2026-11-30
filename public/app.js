const formatCurrency = (value,currency='footy') => CurrencyFormat.format(value,currency);
// Check if user is logged in
const userId = localStorage.getItem('userId');
const username = localStorage.getItem('username');

if (!userId) {
  window.location.href = 'login.html';
}

let currentUserId = userId;

// Determine API URL based on environment
const API_URL = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  ? 'http://localhost:3000'
  : 'https://marketplace-aw8b.onrender.com';

let isServerOnline = true;
let currentView = 'marketplace';
let spinCountdownInterval = null;
let vipCountdownInterval = null;
let isSpinning = false;
let wheelRotation = 0;
const wheelSegments = [8, 10, 12, 16, 20, 24];
let selectedItemForListing = null; // Track selected item for listing
let currentUserIsAdmin = false;
let availableCardImages = [];
let linkedBattleCardImages = new Set();
let savedPacks = [];
let inventorySellMode = false;
let selectedBattleCards = new Set();
let battleReady = false;
let battleMatchId = null;
let battleMatch = null;
let battleInventoryCache = [];
let battleMatchPoll = null;
let battleDeckSavePending = false;
let battleSelectedPlacementCard = null;
let battleClockInterval = null;
let savedBattleDecks = [];

function clampBattleToothCount(value) {
  const numeric = Number(value) || 0;
  return Math.min(99, Math.max(0, Math.trunc(numeric)));
}

function buildBattleCardMarkup(card, { small = false } = {}) {
  const name = String(card?.name || 'Card preview');
  const power = typeof PracticeEngine !== 'undefined' ? PracticeEngine.ability(card) : '';
  const descriptions = {fighter:'Fighter: captured cards break after the opponent turn.',mini:'Mini: dodges losing comparisons only when placed.','low-pointer':'Low Pointer: each victor loses 1 on all four sides.',genius:'Genius: wins ties, except against another Genius.'};
  const powerDescription = card?.breakAfterOpponentOf ? 'Breaks after the opponent turn.' : descriptions[power] || (typeof PracticeEngine !== 'undefined' ? PracticeEngine.MIRROR_POWERS[power.replace('mirror-','')]?.description : '') || '';
  const special = typeof PracticeEngine !== 'undefined' && !card?.neutralStarter && PracticeEngine.isSpecial(card);
  const badge = special ? (PracticeEngine.MIRROR_POWERS[power.replace('mirror-','')]?.name || (PracticeEngine.isMirror(card)?'Mirror':power.replace('-',' '))) : '';
  const average = Number(card?.averageScore ?? 0);
  const top = clampBattleToothCount(card?.top ?? 0);
  const right = clampBattleToothCount(card?.right ?? 0);
  const bottom = clampBattleToothCount(card?.bottom ?? 0);
  const left = clampBattleToothCount(card?.left ?? 0);

  const makeTeeth = (count, side) => {
    const teeth = [];
    for (let i = 0; i < Math.min(10,count); i += 1) {
      teeth.push(`<span class="battle-tooth battle-tooth-${side}"></span>`);
    }
    return teeth.join('');
  };

  const tierColors = card?.tierColors || {};
  const color = /^#[0-9a-fA-F]{6}$/.test(String(tierColors.backgroundColor || card?.color || '')) ? (tierColors.backgroundColor || card.color) : '#eeeeee';
  const nameColor = /^#[0-9a-fA-F]{6}$/.test(String(tierColors.nameColor || '')) ? tierColors.nameColor : '#d9b936';
  const scoreColor = /^#[0-9a-fA-F]{6}$/.test(String(tierColors.scoreColor || '')) ? tierColors.scoreColor : '#0a7385';

  return `
    <div title="${powerDescription}" class="battle-card-display ${small ? 'battle-card-display-small' : ''}" style="--battle-card-color: ${color}; --battle-card-name-color: ${nameColor}; --battle-card-score-color: ${scoreColor}">
      <span class="battle-side-number battle-side-number-top">${top}</span>
      <div class="battle-teeth battle-teeth-top">${makeTeeth(top, 'top')}</div>

      <span class="battle-side-number battle-side-number-right">${right}</span>
      <div class="battle-teeth battle-teeth-right">${makeTeeth(right, 'right')}</div>

      <span class="battle-side-number battle-side-number-bottom">${bottom}</span>
      <div class="battle-teeth battle-teeth-bottom">${makeTeeth(bottom, 'bottom')}</div>

      <span class="battle-side-number battle-side-number-left">${left}</span>
      <div class="battle-teeth battle-teeth-left">${makeTeeth(left, 'left')}</div>

      <div class="battle-card-inner">
        ${special ? `<span class="battle-special-badge">&#10022; ${badge}</span>` : ''}
        <div class="battle-card-average">${Number.isFinite(average) ? average : 0}</div>
        <div class="battle-card-name">${name}</div>
      </div>
    </div>
  `;
}

function updateBattleCardPreview() {
  const preview = document.getElementById('battleCardVisualPreview');
  if (!preview) return;

  const card = {
    name: document.getElementById('battleCardName')?.value || 'Card preview',
    averageScore: Number(document.getElementById('battleCardAverageScore')?.value || 0),
    top: document.getElementById('battleCardTop')?.value || 0,
    right: document.getElementById('battleCardRight')?.value || 0,
    bottom: document.getElementById('battleCardBottom')?.value || 0,
    left: document.getElementById('battleCardLeft')?.value || 0,
    color: document.getElementById('battleCardColor')?.value || '#eeeeee'
  };

  preview.innerHTML = buildBattleCardMarkup(card, { small: false });
}

function bindBattleCardPreviewInputs() {
  const ids = ['battleCardName', 'battleCardAverageScore', 'battleCardTop', 'battleCardRight', 'battleCardBottom', 'battleCardLeft', 'battleCardColor'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', updateBattleCardPreview);
      el.addEventListener('change', updateBattleCardPreview);
    }
  });
}

async function createBattleCard() {
  if (!currentUserIsAdmin) {
    alert('Only admins can create battle cards.');
    return;
  }

  const payload = {
    name: document.getElementById('battleCardName').value,
    averageScore: document.getElementById('battleCardAverageScore').value,
    top: document.getElementById('battleCardTop').value,
    right: document.getElementById('battleCardRight').value,
    bottom: document.getElementById('battleCardBottom').value,
    left: document.getElementById('battleCardLeft').value,
    color: document.getElementById('battleCardColor').value,
    familyName: document.getElementById('battleFamilyName')?.value || '',
    mirrorPower: document.getElementById('battleMirrorPower')?.value || null,
    linkedCardImage: document.getElementById('battleLinkedCardSelect').value
  };

  try {
    const res = await fetch(`${API_URL}/admin/battle-cards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': currentUserId
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg || 'Could not create battle card');
    }

    const result = await res.json();
    alert(`Battle card created: ${result.card.name}`);
    document.getElementById('battleCardName').value = '';
    document.getElementById('battleCardAverageScore').value = '';
    document.getElementById('battleCardTop').value = '0';
    document.getElementById('battleCardRight').value = '0';
    document.getElementById('battleCardBottom').value = '0';
    document.getElementById('battleCardLeft').value = '0';
    document.getElementById('battleCardColor').value = '#eeeeee';
    document.getElementById('battleMirrorPower').value='';document.getElementById('battleFamilyName').value='';
    if (document.getElementById('battleLinkedCardSelect')) document.getElementById('battleLinkedCardSelect').value = '';
    updateBattleCardPreview();
    loadBattleCards();
    loadBattleInventory();
  } catch (error) {
    console.error('Battle card creation failed:', error);
    alert(error.message || 'Battle card creation failed');
  }
}

async function deleteBattleCard(cardId) {
  if (!cardId) return;
  const confirmed = window.confirm('Delete this battle card?');
  if (!confirmed) return;

  try {
    const res = await fetch(`${API_URL}/admin/battle-cards/${cardId}`, {
      method: 'DELETE',
      headers: { 'X-User-Id': currentUserId }
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg || 'Delete failed');
    }
    loadBattleCards();
    loadBattleInventory();
  } catch (error) {
    console.error('Delete battle card error:', error);
    alert(error.message || 'Could not delete battle card');
  }
}

async function loadBattleCards() {
  try {
    const res = await fetch(`${API_URL}/battle-cards`);
    if (!res.ok) return;
    const cards = await res.json();
    const list = document.getElementById('battleCardList');
    if (!list) return;
    list.innerHTML = '';

    // Track which normal cards are already linked to a battle card
    linkedBattleCardImages = new Set(
      (Array.isArray(cards) ? cards : [])
        .map(card => card.linkedCardImage)
        .filter(Boolean)
    );
    populateBattleLinkedCardSelect();

    if (!Array.isArray(cards) || cards.length === 0) {
      list.innerHTML = '<li>No battle cards created yet.</li>';
      return;
    }

    cards.forEach(card => {
      const item = document.createElement('li');
      item.className = 'battle-card-item';

      const visualWrap = document.createElement('div');
      visualWrap.innerHTML = buildBattleCardMarkup(card, { small: true });

      const meta = document.createElement('div');
      meta.className = 'battle-card-meta';
      meta.innerHTML = `
        <strong>${card.name}</strong><br>
        <small>Linked: ${card.linkedCardImage || 'Unassigned'}</small><br>
        <small>Top ${card.top} / Right ${card.right} / Bottom ${card.bottom} / Left ${card.left}</small>
      `;

      const actionWrap = document.createElement('div');
      actionWrap.className = 'battle-card-item-actions';
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn btn-danger';
      deleteBtn.textContent = 'Delete';
      deleteBtn.onclick = () => deleteBattleCard(card.id);
      actionWrap.appendChild(deleteBtn);
      if(PracticeEngine.isMirror(card)) {
        const select=document.createElement('select');select.className='input-field';select.setAttribute('aria-label',`Mirror power for ${card.name}`);
        select.innerHTML='<option value="">Choose Mirror power</option>';
        Object.entries(PracticeEngine.MIRROR_POWERS).forEach(([value,power],i)=>{const option=new Option(`${i+1}. ${power.name}`,value);select.add(option);});
        select.value=card.mirrorPower||'';
        const description=document.createElement('small');description.textContent=PracticeEngine.MIRROR_POWERS[select.value]?.description||'No power assigned yet.';
        select.onchange=async()=>{
          if(!select.value)return;select.disabled=true;
          try {const res=await fetch(`${API_URL}/admin/battle-cards/${card.id}/power`,{method:'PUT',headers:{'Content-Type':'application/json','X-User-Id':currentUserId},body:JSON.stringify({mirrorPower:select.value})});if(!res.ok)throw new Error(await res.text());description.textContent=PracticeEngine.MIRROR_POWERS[select.value].description;card.mirrorPower=select.value;visualWrap.innerHTML=buildBattleCardMarkup(card,{small:true});loadBattleInventory();}
          catch(error){alert(error.message);select.value=card.mirrorPower||'';}finally{select.disabled=false;}
        };
        actionWrap.prepend(select,description);
      }


      const family=document.createElement('input');family.className='input-field';family.placeholder='Family name (for Family ties)';family.value=card.familyName||'';family.maxLength=80;family.setAttribute('aria-label',`Family name for ${card.name}`);
      const saveFamily=document.createElement('button');saveFamily.className='btn';saveFamily.textContent='Save family name';saveFamily.onclick=async()=>{
        saveFamily.disabled=true;try {const res=await fetch(`${API_URL}/admin/battle-cards/${card.id}/power`,{method:'PUT',headers:{'Content-Type':'application/json','X-User-Id':currentUserId},body:JSON.stringify({familyName:family.value})});if(!res.ok)throw new Error(await res.text());card.familyName=family.value;saveFamily.textContent='Saved';}catch(error){alert(error.message);}finally{saveFamily.disabled=false;}
      };actionWrap.append(family,saveFamily);
      item.appendChild(visualWrap);
      item.appendChild(meta);
      item.appendChild(actionWrap);
      list.appendChild(item);
    });
  } catch (error) {
    console.error('Error loading battle cards:', error);
  }
}

function logout() {
  localStorage.removeItem('userId');
  localStorage.removeItem('sessionToken');
  localStorage.removeItem('username');
  window.location.href = 'login.html';
}

function showSection(section) {
  document.getElementById('amuletSection').style.display = 'none';
  document.getElementById('amuletTab').classList.remove('active');
  if (section === 'amulets') {
    showSection('inventory');
    document.getElementById('inventorySection').style.display = 'none';
    document.getElementById('inventoryTab').classList.remove('active');
    document.getElementById('amuletSection').style.display = 'block';
    document.getElementById('amuletTab').classList.add('active');
    currentView = 'amulets';
    loadAmulets();
    return;
  }

  currentView = section;

  const marketplaceSection = document.getElementById('marketplaceSection');
  const inventorySection = document.getElementById('inventorySection');
  const historySection = document.getElementById('historySection');
  const spinSection = document.getElementById('spinSection');
  const marketTab = document.getElementById('marketTab');
  const inventoryTab = document.getElementById('inventoryTab');
  const historyTab = document.getElementById('historyTab');
  const spinTab = document.getElementById('spinTab');
  const vipTab = document.getElementById('vipTab');
  const battleTab = document.getElementById('battleTab');
  const battleManagerTab = document.getElementById('battleManagerTab');
  const vipSection = document.getElementById('vipSection');
  const battleGameSection = document.getElementById('battleGameSection');
  const battleSection = document.getElementById('battleSection');

  if (section === 'inventory') {
    clearSpinCountdown();

    // Hide other dashboard cards so Inventory becomes the sole focus
    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');

    if (userSection) userSection.style.display = 'none';
    if (transferSection) transferSection.style.display = 'none';
    if (sellSection) sellSection.style.display = 'none';
    if (adminCard) adminCard.style.display = 'none';

    marketplaceSection.style.display = 'none';
    spinSection.style.display = 'none';
    if (historySection) historySection.style.display = 'none';
    inventorySection.style.display = 'block';
    if (vipSection) vipSection.style.display = 'none';
    if (battleGameSection) battleGameSection.style.display = 'none';
    if (battleSection) battleSection.style.display = 'none';

    // Mark tab active state
    marketTab.classList.remove('active');
    inventoryTab.classList.add('active');
    if (historyTab) historyTab.classList.remove('active');
    spinTab.classList.remove('active');
    if (vipTab) vipTab.classList.remove('active');
    if (battleTab) battleTab.classList.remove('active');
    if (battleManagerTab) battleManagerTab.classList.remove('active');

    // Ensure inventory scrolls into view on mobile
    inventorySection.scrollIntoView({ behavior: 'smooth' });

    loadInventory();
  } else if (section === 'history') {
    clearSpinCountdown();
    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');
    if (userSection) userSection.style.display = 'none';
    if (transferSection) transferSection.style.display = 'none';
    if (sellSection) sellSection.style.display = 'none';
    if (adminCard) adminCard.style.display = 'none';

    marketplaceSection.style.display = 'none';
    inventorySection.style.display = 'none';
    if (historySection) historySection.style.display = 'block';
    spinSection.style.display = 'none';
    if (vipSection) vipSection.style.display = 'none';
    if (battleGameSection) battleGameSection.style.display = 'none';
    if (battleSection) battleSection.style.display = 'none';

    marketTab.classList.remove('active');
    inventoryTab.classList.remove('active');
    if (historyTab) historyTab.classList.add('active');
    spinTab.classList.remove('active');
    if (vipTab) vipTab.classList.remove('active');
    if (battleTab) battleTab.classList.remove('active');
    if (battleManagerTab) battleManagerTab.classList.remove('active');

    if (historySection) historySection.scrollIntoView({ behavior: 'smooth' });
    loadHistory();
  } else if (section === 'spin') {
    // Focused view like Inventory: hide other dashboard cards so Spin is sole focus
    clearSpinCountdown();
    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');
    if (userSection) userSection.style.display = 'none';
    if (transferSection) transferSection.style.display = 'none';
    if (sellSection) sellSection.style.display = 'none';
    if (adminCard) adminCard.style.display = 'none';

    marketplaceSection.style.display = 'none';
    inventorySection.style.display = 'none';
    if (historySection) historySection.style.display = 'none';
    spinSection.style.display = 'block';
    if (vipSection) vipSection.style.display = 'none';
    if (battleGameSection) battleGameSection.style.display = 'none';
    if (battleSection) battleSection.style.display = 'none';

    marketTab.classList.remove('active');
    inventoryTab.classList.remove('active');
    if (historyTab) historyTab.classList.remove('active');
    spinTab.classList.add('active');
    if (vipTab) vipTab.classList.remove('active');
    if (battleTab) battleTab.classList.remove('active');
    if (battleManagerTab) battleManagerTab.classList.remove('active');

    // Ensure spin section scrolls into view on mobile
    spinSection.scrollIntoView({ behavior: 'smooth' });

    loadSpinInfo();
  } else if (section === 'vip') {
    // Focused view: hide other dashboard cards so VIP is sole focus
    clearSpinCountdown();
    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');
    if (userSection) userSection.style.display = 'none';
    if (transferSection) transferSection.style.display = 'none';
    if (sellSection) sellSection.style.display = 'none';
    if (adminCard) adminCard.style.display = 'none';

    marketplaceSection.style.display = 'none';
    inventorySection.style.display = 'none';
    if (historySection) historySection.style.display = 'none';
    spinSection.style.display = 'none';
    if (vipSection) vipSection.style.display = 'block';
    if (battleGameSection) battleGameSection.style.display = 'none';
    if (battleSection) battleSection.style.display = 'none';

    marketTab.classList.remove('active');
    inventoryTab.classList.remove('active');
    if (historyTab) historyTab.classList.remove('active');
    spinTab.classList.remove('active');
    if (vipTab) vipTab.classList.add('active');
    if (battleTab) battleTab.classList.remove('active');
    if (battleManagerTab) battleManagerTab.classList.remove('active');

    // Ensure vip section scrolls into view on mobile
    if (vipSection) vipSection.scrollIntoView({ behavior: 'smooth' });

    loadVipInfo();
  } else if (section === 'battle') {
    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');
    if (userSection) userSection.style.display = 'none';
    if (transferSection) transferSection.style.display = 'none';
    if (sellSection) sellSection.style.display = 'none';
    if (adminCard) adminCard.style.display = 'none';

    marketplaceSection.style.display = 'none';
    inventorySection.style.display = 'none';
    if (historySection) historySection.style.display = 'none';
    spinSection.style.display = 'none';
    if (vipSection) vipSection.style.display = 'none';
    if (battleGameSection) battleGameSection.style.display = 'block';
    if (battleSection) battleSection.style.display = 'none';

    marketTab.classList.remove('active');
    inventoryTab.classList.remove('active');
    if (historyTab) historyTab.classList.remove('active');
    spinTab.classList.remove('active');
    if (vipTab) vipTab.classList.remove('active');
    if (battleTab) battleTab.classList.add('active');
    if (battleManagerTab) battleManagerTab.classList.remove('active');

    loadBattleInventory();
    loadBattleOpponents();
    loadSavedBattleDecks();
    findBattleInvitation();
  } else if (section === 'battle-manager') {
    if (!currentUserIsAdmin) {
      alert('Only admins can access BCM.');
      return;
    }

    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');
    if (userSection) userSection.style.display = 'none';
    if (transferSection) transferSection.style.display = 'none';
    if (sellSection) sellSection.style.display = 'none';
    if (adminCard) adminCard.style.display = 'none';

    marketplaceSection.style.display = 'none';
    inventorySection.style.display = 'none';
    if (historySection) historySection.style.display = 'none';
    spinSection.style.display = 'none';
    if (vipSection) vipSection.style.display = 'none';
    if (battleGameSection) battleGameSection.style.display = 'none';
    if (battleSection) battleSection.style.display = 'block';

    marketTab.classList.remove('active');
    inventoryTab.classList.remove('active');
    if (historyTab) historyTab.classList.remove('active');
    spinTab.classList.remove('active');
    if (vipTab) vipTab.classList.remove('active');
    if (battleTab) battleTab.classList.remove('active');
    if (battleManagerTab) battleManagerTab.classList.add('active');

    loadBattleCards();
  } else {
    clearSpinCountdown();
    // Restore dashboard cards that Inventory hid
    const userSection = document.querySelector('.user-section');
    const transferSection = document.querySelector('.transfer-section');
    const sellSection = document.querySelector('.sell-section');
    const adminCard = document.getElementById('adminSection');
    if (userSection) userSection.style.display = '';
    if (transferSection) transferSection.style.display = '';
    if (sellSection) sellSection.style.display = '';
    if (adminCard) adminCard.style.display = currentUserIsAdmin ? 'block' : 'none';

    marketplaceSection.style.display = 'block';
    inventorySection.style.display = 'none';
    if (historySection) historySection.style.display = 'none';
    spinSection.style.display = 'none';
    if (vipSection) vipSection.style.display = 'none';
    if (battleGameSection) battleGameSection.style.display = 'none';
    if (battleSection) battleSection.style.display = 'none';
    marketTab.classList.add('active');
    inventoryTab.classList.remove('active');
    if (historyTab) historyTab.classList.remove('active');
    spinTab.classList.remove('active');
    if (vipTab) vipTab.classList.remove('active');
    if (battleTab) battleTab.classList.remove('active');
    if (battleManagerTab) battleManagerTab.classList.remove('active');
  }
}

async function loadBattleInventory() {
  const list = document.getElementById('battleInventoryItems');
  if (!list) return;

  list.innerHTML = '<li>Loading battle cards...</li>';

  try {
    const res = await fetch(`${API_URL}/battle-inventory`, {
      headers: { 'X-User-Id': currentUserId }
    });
    if (!res.ok) throw new Error('Could not load battle inventory');
    const battleItems = await res.json();
    battleInventoryCache = Array.isArray(battleItems) ? battleItems : [];
    if (typeof rememberPracticeCards === 'function') {
      rememberPracticeCards(battleInventoryCache);
      if (document.getElementById('practiceBattle')?.open) loadPracticeSetup();
    }

    if (battleItems.length === 0) {
      list.innerHTML = '<li>No battle cards in your inventory.</li>';
      return;
    }

    renderBattleInventory();
  } catch (error) {
    console.error('Error loading battle inventory:', error);
    list.innerHTML = '<li>Could not load battle cards.</li>';
  }
}

function renderBattleInventory() {
  const list = document.getElementById('battleInventoryItems');
  if (!list) return;
  list.innerHTML = '';
  battleInventoryCache.forEach(item => {
      const li = document.createElement('li');
      li.className = 'battle-inventory-entry';
      li.classList.toggle('is-selected', selectedBattleCards.has(item.battleCardId));
      li.innerHTML = `<button type="button" class="battle-card-select" aria-pressed="${selectedBattleCards.has(item.battleCardId)}">
        <div class="battle-inventory-visual">${buildBattleCardMarkup(item, { small: true })}</div>
        <span><strong>${item.name || 'Battle card'}</strong><small>Score: ${Number(item.averageScore || 0)}</small></span>
      </button>`;
      li.querySelector('button').onclick = () => {
        if (battleMatch && battleMatch.status === 'setup' && battleReady) return;
        if (selectedBattleCards.has(item.battleCardId)) selectedBattleCards.delete(item.battleCardId);
        else if (selectedBattleCards.size < 6) {
          if(!PracticeEngine.validSpecials([...battleInventoryCache.filter(card=>selectedBattleCards.has(card.battleCardId)),item]))return alert('Only one special card is allowed per deck.');
          selectedBattleCards.add(item.battleCardId);
        }
        else return;
        updateBattleBudget();
        renderBattleInventory();
        saveBattleDeck();
      };
      list.appendChild(li);
  });
}

function updateBattleBudget() {
  const limit = Number(battleMatch?.averageLimit || 0);
  const totalBudget = limit * 6 + PracticeEngine.budgetBonus(battleInventoryCache.filter(card=>selectedBattleCards.has(card.battleCardId)));
  const currentDeckIds = selectedBattleCards;
  const used = battleInventoryCache
    .filter(item => currentDeckIds.has(item.battleCardId))
    .reduce((sum, item) => sum + Number(item.averageScore || 0), 0);
  const remaining = totalBudget - used;
  const points = document.getElementById('battlePointsRemaining');
  const deckStatus = document.getElementById('battleDeckStatus');
  const readyButton = document.getElementById('battleReadyButton');
  if (points) points.textContent = String(remaining);
  if (deckStatus) deckStatus.textContent = selectedBattleCards.size === 6
    ? (remaining >= 0 ? 'Deck is valid. You can Ready.' : 'Deck is above the allowed average.')
    : `Choose ${6 - selectedBattleCards.size} more card${selectedBattleCards.size === 5 ? '' : 's'}.`;
  if (readyButton) readyButton.disabled = selectedBattleCards.size !== 6 || remaining < 0 || !battleMatchId || battleReady;
}

async function loadBattleOpponents() {
  const select = document.getElementById('battleOpponentSelect');
  if (!select) return;
  try {
    const response = await fetch(`${API_URL}/users`, { headers: { 'X-User-Id': currentUserId } });
    if (!response.ok) throw new Error('Could not load players');
    const users = await response.json();
    select.innerHTML = '<option value="">Choose a player</option>';
    users.filter(user => user.id !== currentUserId).forEach(user => {
      const option = document.createElement('option');
      option.value = user.id;
      option.textContent = user.username;
      select.appendChild(option);
    });
  } catch (error) {
    console.error('Battle opponents error:', error);
    select.innerHTML = '<option value="">Players unavailable</option>';
  }
}

async function inviteBattlePlayer() {
  const opponentId = document.getElementById('battleOpponentSelect')?.value;
  const averageLimit = Number(document.getElementById('battleAverageLimit')?.value);
  const prize = Number(document.getElementById('battlePrize')?.value || 0);
  const timeControlSeconds = Number(document.getElementById('battleTimeControl')?.value || 90);
  if (!opponentId) return alert('Choose a player to invite.');
  if (!Number.isInteger(averageLimit) || averageLimit < 1 || averageLimit > 99) return alert('Enter an average value from 1 to 99.');
  if (!Number.isInteger(prize) || prize < 0) return alert('Enter a valid prize.');
  if (!Number.isInteger(timeControlSeconds) || timeControlSeconds < 15 || timeControlSeconds > 3600) return alert('Time control must be between 15 and 3600 seconds.');
  try {
    const response = await fetch(`${API_URL}/battle-matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({ opponentId, averageLimit, prize, timeControlSeconds })
    });
    if (!response.ok) throw new Error(await response.text());
    battleMatch = await response.json();
    battleMatchId = battleMatch.id;
    prepareBattleDeck();
    startBattleMatchPolling();
  } catch (error) {
    alert(error.message || 'Could not invite player');
  }
}

window.openHallSkystones=async function(matchId){
  if(battleMatchId&&battleMatchId!==matchId&&battleMatch?.status==='board')throw Error('Finish your current Skystones game first.');
  const response=await fetch(`${API_URL}/battle-matches/${encodeURIComponent(matchId)}`,{headers:resourceHeaders()});
  if(!response.ok)throw Error(await response.text());
  battleMatch=await response.json();battleMatchId=battleMatch.id;
  if(!footyStudio.enabled)footyStudio.setMode(true);footyStudio.navigate('battle');
  document.getElementById('battleGameSection').dataset.studioBattle='duel';
  document.querySelector('[data-ui-control="duel"]')?.click();
  await loadBattleInventory();prepareBattleDeck();startBattleMatchPolling();
};

async function findBattleInvitation() {
  if (battleMatchId) return;
  try {
    const response = await fetch(`${API_URL}/battle-matches`, { headers: { 'X-User-Id': currentUserId } });
    if (!response.ok) return;
    const matches = await response.json();
    if (matches[0]) {
      battleMatch = matches[0];
      battleMatchId = battleMatch.id;
      prepareBattleDeck();
      await loadBattleInventory();
      startBattleMatchPolling();
    }
  } catch (error) {
    console.error('Battle invitation error:', error);
  }
}

function prepareBattleDeck({ syncSelection = true } = {}) {
  document.getElementById('battleMatchLobby').hidden = true;
  document.getElementById('battleSetupPanel').hidden = false;
  document.getElementById('battleMatchStatus').textContent = `Match average limit: ${battleMatch.averageLimit}. Agreed prize: ${battleMatch.prize || 0} Footy. Build a six-card deck.`;
  if (['board', 'finished'].includes(battleMatch.status)) {
    document.getElementById('battleSetupPanel').hidden = true;
    document.getElementById('battleDeckPanel').hidden = true;
    document.getElementById('battleBoardPanel').hidden = false;
    const playerColor = battleMatch.colors?.[currentUserId];
    if (playerColor) document.getElementById('battlePlayerColor').value = playerColor;
    renderBattleBoard();
    return;
  }
  document.getElementById('battleDeckPanel').hidden = false;
  if (syncSelection) {
    selectedBattleCards = new Set(battleMatch.decks?.[currentUserId] || []);
    renderBattleInventory();
  }
  battleReady = battleMatch.ready?.[currentUserId] === true;
  const readyButton = document.getElementById('battleReadyButton');
  if (readyButton) readyButton.textContent = battleReady ? 'Ready' : 'Ready';
  updateBattleBudget();
}

async function cancelBattleMatch() {
  if (!battleMatchId) return;
  try {
    const response = await fetch(`${API_URL}/battle-matches/${battleMatchId}/cancel`, {
      method: 'POST',
      headers: { 'X-User-Id': currentUserId }
    });
    if (!response.ok) throw new Error(await response.text());
    stopBattleClockTicking();
    if (battleMatchPoll) clearInterval(battleMatchPoll);
    battleMatchPoll = null;
    battleMatchId = null;
    battleMatch = null;
    selectedBattleCards = new Set();
    battleReady = false;
    document.getElementById('battleMatchLobby').hidden = false;
    document.getElementById('battleSetupPanel').hidden = true;
    document.getElementById('battleBoardPanel').hidden = true;
    document.getElementById('battleReadyStatus').textContent = '';
    loadBattleInventory();
  } catch (error) {
    alert(error.message || 'Could not cancel match');
  }
}

let battleDeckSaveTask = null;
let battleDeckRevision = 0;
async function saveBattleDeck() {
  if (!battleMatchId || selectedBattleCards.size > 6 || battleMatch?.status !== 'setup') return false;
  battleDeckRevision += 1;
  if (battleDeckSaveTask) return battleDeckSaveTask;
  const matchId = battleMatchId;
  battleDeckSavePending = true;
  battleDeckSaveTask = (async () => {
    try {
      let revision;
      do {
        revision = battleDeckRevision;
        const response = await fetch(`${API_URL}/battle-matches/${matchId}/deck`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
          body: JSON.stringify({ cardIds: [...selectedBattleCards], color: document.getElementById('battlePlayerColor')?.value || '#2878d0' })
        });
        if (!response.ok) throw new Error(await response.text());
        const saved = await response.json();
        if (matchId !== battleMatchId) return false;
        if (revision === battleDeckRevision) battleMatch = saved;
      } while (revision !== battleDeckRevision);
      updateBattleBudget();
      return true;
    } catch (error) {
      alert(error.message || 'Could not save deck');
      return false;
    } finally {
      battleDeckSavePending = false;
      battleDeckSaveTask = null;
    }
  })();
  return battleDeckSaveTask;
}

/* ------------------ SAVED BATTLE DECKS ------------------ */
async function loadSavedBattleDecks() {
  try {
    const res = await fetch(`${API_URL}/battle-decks`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error(await res.text());
    savedBattleDecks = await res.json();
    const select = document.getElementById('battleSavedDeckSelect');
    if (!select) return;
    select.innerHTML = '<option value="">Select a saved deck…</option>';
    savedBattleDecks.forEach(deck => {
      const option = document.createElement('option');
      option.value = deck.id;
      option.textContent = deck.name;
      select.appendChild(option);
    });
  } catch (error) {
    console.error('Error loading saved battle decks:', error);
    const select = document.getElementById('battleSavedDeckSelect');
    if (select) select.innerHTML = '<option value="">Could not load saved decks. Reopen Battle to retry.</option>';
  }
}

async function saveCurrentBattleDeck() {
  const nameInput = document.getElementById('battleDeckName');
  const name = nameInput && nameInput.value.trim();
  if (!name) return alert('Enter a deck name first.');
  if (selectedBattleCards.size !== 6) return alert('Select exactly six cards before saving.');
  try {
    const res = await fetch(`${API_URL}/battle-decks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({
        name,
        cardIds: [...selectedBattleCards],
        color: document.getElementById('battlePlayerColor')?.value || '#2878d0'
      })
    });
    if (!res.ok) return alert(await res.text());
    alert('Deck saved!');
    nameInput.value = '';
    await loadSavedBattleDecks();
  } catch (error) {
    console.error('Error saving battle deck:', error);
    alert('Could not save deck.');
  }
}

async function loadSavedBattleDeck() {
  const select = document.getElementById('battleSavedDeckSelect');
  const deckId = select && select.value;
  if (!deckId) return alert('Select a saved deck first.');
  const deck = savedBattleDecks.find(d => d.id === deckId);
  if (!deck) return alert('Deck not found.');
  if (battleMatch && (battleMatch.status !== 'setup' || battleReady)) return alert('Deck changes are closed for this match.');
  await loadBattleInventory();
  const owned = new Set(battleInventoryCache.map(card => card.battleCardId));
  if (deck.cardIds.some(id => !owned.has(id))) return alert('This saved deck contains cards you no longer own.');
  if(!PracticeEngine.validSpecials(battleInventoryCache.filter(card=>deck.cardIds.includes(card.battleCardId))))return alert('This saved deck has more than one special card. Choose a deck with at most one.');
  selectedBattleCards = new Set(deck.cardIds);
  const colorInput = document.getElementById('battlePlayerColor');
  const opponent = battleMatch?.participantIds.find(id => id !== currentUserId);
  if (colorInput && deck.color && deck.color !== battleMatch?.colors?.[opponent]) colorInput.value = deck.color;
  updateBattleBudget();
  renderBattleInventory();
  saveBattleDeck();
}

async function deleteSavedBattleDeck() {
  const select = document.getElementById('battleSavedDeckSelect');
  const deckId = select && select.value;
  if (!deckId) return alert('Select a saved deck first.');
  const confirmed = window.confirm('Delete this saved deck?');
  if (!confirmed) return;
  try {
    const res = await fetch(`${API_URL}/battle-decks/${deckId}`, {
      method: 'DELETE',
      headers: { 'X-User-Id': currentUserId }
    });
    if (!res.ok) return alert(await res.text());
    alert('Deck deleted.');
    await loadSavedBattleDecks();
  } catch (error) {
    console.error('Error deleting battle deck:', error);
    alert('Could not delete deck.');
  }
}

function formatClockTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

let battleClockOffset = 0;
let battleTimeoutRefresh = false;
function updateBattleClocks() {
  if (!battleMatch || !battleMatch.clocks) return;
  const meEl = document.getElementById('battleClockMyTime');
  const oppEl = document.getElementById('battleClockOpponentTime');
  const meClockEl = document.getElementById('battleClockMe');
  const oppClockEl = document.getElementById('battleClockOpponent');
  if (!meEl || !oppEl || !meClockEl || !oppClockEl) return;

  const myId = currentUserId;
  const opponentId = battleMatch.participantIds.find(id => id !== myId);
  const myClock = Number(battleMatch.clocks[myId]) || 0;
  const oppClock = Number(battleMatch.clocks[opponentId]) || 0;

  let myDisplay = myClock;
  let oppDisplay = oppClock;
  if (battleMatch.status === 'board' && battleMatch.turnPlayerId === myId && battleMatch.turnStartedAt) {
    const elapsed = Math.max(0, Date.now() + battleClockOffset - new Date(battleMatch.turnStartedAt).getTime());
    myDisplay = Math.max(0, myClock - elapsed);
  } else if (battleMatch.status === 'board' && battleMatch.turnPlayerId === opponentId && battleMatch.turnStartedAt) {
    const elapsed = Math.max(0, Date.now() + battleClockOffset - new Date(battleMatch.turnStartedAt).getTime());
    oppDisplay = Math.max(0, oppClock - elapsed);
  }

  if (battleMatch.status === 'board' && ((battleMatch.turnPlayerId === myId && myDisplay <= 0) || (battleMatch.turnPlayerId === opponentId && oppDisplay <= 0)) && !battleTimeoutRefresh) {
    battleTimeoutRefresh = true;
    loadBattleMatch().finally(() => { setTimeout(() => { battleTimeoutRefresh = false; }, 500); });
  }
  meEl.textContent = formatClockTime(myDisplay);
  oppEl.textContent = formatClockTime(oppDisplay);
  meClockEl.classList.toggle('is-active', battleMatch.turnPlayerId === myId && battleMatch.status === 'board');
  oppClockEl.classList.toggle('is-active', battleMatch.turnPlayerId === opponentId && battleMatch.status === 'board');
}

function startBattleClockTicking() {
  if (battleClockInterval) clearInterval(battleClockInterval);
  updateBattleClocks();
  battleClockInterval = setInterval(updateBattleClocks, 250);
}

function stopBattleClockTicking() {
  if (battleClockInterval) {
    clearInterval(battleClockInterval);
    battleClockInterval = null;
  }
}

function renderBattleBoard() {
  const board = document.getElementById('battleBoard');
  const hand = document.getElementById('battleHand');
  const turnStatus = document.getElementById('battleTurnStatus');
  if (!board || !hand || !battleMatch) return;
  updateBattleClocks();
  if (battleMatch.status === 'board') startBattleClockTicking();
  else stopBattleClockTicking();
  const isMyTurn = battleMatch.turnPlayerId === currentUserId;
  const starterName = battleMatch.participants?.[battleMatch.starterId]?.username || 'player';
  if (battleMatch.status === 'finished') {
    const result = battleMatch.winnerId ? `${battleMatch.participants?.[battleMatch.winnerId]?.username || 'A player'} wins the battle!` : 'The battle is a draw.';
    turnStatus.textContent = result + (battleMatch.endReason === 'timeout' ? ' Time ran out.' : '');
    const resultEl = document.getElementById('battleResult');
    if (resultEl) {
      resultEl.textContent = battleMatch.winnerId === currentUserId
        ? `You won: ${battleMatch.paidPrize ?? battleMatch.prize ?? 0} Footy`
        : battleMatch.winnerId ? 'You lost.' : 'Draw: no prize was awarded.';
    }
  } else {
    turnStatus.textContent = isMyTurn
      ? 'Your turn. Select a card, then click an empty space.'
      : `${battleMatch.participants?.[battleMatch.turnPlayerId]?.username || 'The other player'} is choosing a card. ${starterName} started.`;
    const resultEl = document.getElementById('battleResult');
    if (resultEl) resultEl.textContent = '';
  }
  board.innerHTML = '';
  const cells = Array.isArray(battleMatch.board) ? battleMatch.board : Array(16).fill(null);
  cells.forEach((entry, index) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'battle-board-cell';
    const selected=battleInventoryCache.find(card=>card.battleCardId===battleSelectedPlacementCard);
    const interrupt=selected&&PracticeEngine.ability(selected)==='mirror-interrupt'&&!battleMatch.interruptsUsed?.[currentUserId]&&Date.now()-new Date(battleMatch.turnStartedAt)>=15000;
    cell.disabled = battleMatch.status !== 'board' || (!isMyTurn&&!interrupt) || !selected || !PracticeEngine.placementOptions(cells,selected).some(options=>PracticeEngine.canPlace(cells,selected,index,options));
    if (entry) {
      cell.innerHTML = `<div class="battle-board-card">${buildBattleCardMarkup(entry, { small: true })}</div>`;
      cell.style.setProperty('--battle-card-color', entry.color || '#eeeeee');
    } else {
      cell.textContent = '＋';

    }
    cell.onclick = () => placeBattleCard(index);
    board.appendChild(cell);
  });

  animateBattleBoard(board,cells,battleMatch.id);
  const playedIds = new Set(cells.filter(entry => entry && (entry.playedBy || entry.ownerId) === currentUserId).map(entry => entry.cardId));
  (battleMatch.playedCards || []).filter(entry => entry.playerId === currentUserId).forEach(entry => playedIds.add(entry.cardId));
  const myDeck = new Set(battleMatch.decks?.[currentUserId] || []);
  hand.innerHTML = '';
  battleInventoryCache.filter(card => myDeck.has(card.battleCardId) && !playedIds.has(card.battleCardId)).forEach(card => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `battle-hand-card ${battleSelectedPlacementCard === card.battleCardId ? 'is-active' : ''}`;
    button.innerHTML = buildBattleCardMarkup(card, { small: true });
    button.onclick = () => {
      battleSelectedPlacementCard = battleSelectedPlacementCard === card.battleCardId ? null : card.battleCardId;
      renderBattleBoard();
    };
    hand.appendChild(button);
  });
}

async function placeBattleCard(position) {
  if (!battleMatchId || !battleSelectedPlacementCard || battleMatch.status !== 'board') return;
  try {
    const card=battleInventoryCache.find(card=>card.battleCardId===battleSelectedPlacementCard);
    const options=await chooseBattleOptions(battleMatch.board,card);if(!options)return;
    const response = await fetch(`${API_URL}/battle-matches/${battleMatchId}/place`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({ cardId: battleSelectedPlacementCard, position, options })
    });
    if (!response.ok) throw new Error(await response.text());
    battleMatch = await response.json();
    battleSelectedPlacementCard = null;
    renderBattleBoard();
  } catch (error) {
    alert(error.message || 'Could not place card');
  }
}

function startBattleMatchPolling() {
  if (battleMatchPoll) clearInterval(battleMatchPoll);
  let nextPollAt = 0;
  battleMatchPoll = setInterval(() => {
    if (document.hidden || !battleMatchId || battleMatch?.status === 'finished' || Date.now() < nextPollAt) return;
    const delay = battleMatch?.status === 'board' ? 2000 : 5000;
    nextPollAt = Date.now() + delay;
    loadBattleMatch();
  }, 500);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && battleMatchPoll && battleMatchId && battleMatch?.status !== 'finished') loadBattleMatch();
});
let battleMatchLoading = false;
async function loadBattleMatch() {
  if (!battleMatchId || battleMatchLoading || document.hidden) return;
  battleMatchLoading = true;
  const matchId = battleMatchId;
  const revision = battleDeckRevision;
  const savingAtStart = battleDeckSavePending;
  try {
    const response = await fetch(`${API_URL}/battle-matches/${battleMatchId}`, { headers: { 'X-User-Id': currentUserId } });
    if (!response.ok) return;
    const latest = await response.json();
    if (matchId !== battleMatchId || savingAtStart || battleDeckSavePending || revision !== battleDeckRevision) return;
    battleMatch = latest;
    battleClockOffset = Number(latest.serverNow || Date.now()) - Date.now();
    if (!battleDeckSavePending) selectedBattleCards = new Set(battleMatch.decks?.[currentUserId] || []);
    battleReady = battleMatch.ready?.[currentUserId] === true;
    prepareBattleDeck({ syncSelection: !battleDeckSavePending });
    if (battleMatch.status === 'finished') {
      stopBattleClockTicking();
      if (battleMatchPoll) clearInterval(battleMatchPoll);
    }
  } catch (error) {
    console.error('Battle match polling error:', error);
  } finally {
    battleMatchLoading = false;
  }
}

async function toggleBattleReady() {
  if (!battleMatchId || battleReady) return;
  try {
    if (!(await saveBattleDeck())) return;
    const response = await fetch(`${API_URL}/battle-matches/${battleMatchId}/ready`, {
      method: 'POST',
      headers: { 'X-User-Id': currentUserId }
    });
    if (!response.ok) throw new Error(await response.text());
    battleMatch = await response.json();
    battleReady = true;
    updateBattleBudget();
    prepareBattleDeck();
    if (battleMatch.status === 'board') startBattleClockTicking();
    document.getElementById('battleReadyStatus').textContent = battleMatch.status === 'board'
      ? 'Both players are ready. The board is next.'
      : 'You are ready. Waiting for the other player.';
  } catch (error) {
    alert(error.message || 'Could not ready the match');
  }
}

/** Handle VIP tab display */
async function showVIP() {
  showSection('vip');
  await loadVipInfo();
}

function formatDate(value) {
  if (!value) return 'Unknown date';
  const date = parseTimestamp(value);
  if (!date || Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString();
}

function parseTimestamp(value) {
  if (!value) return null;
  if (typeof value === 'string') return new Date(value);
  if (value._seconds) return new Date(value._seconds * 1000);
  if (value.seconds) return new Date(value.seconds * 1000);
  return new Date(value);
}

function formatCountdown(milliseconds) {
  if (milliseconds <= 0) return '00:00:00';
  const totalSeconds = Math.floor(milliseconds / 1000);
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

function renderHistoryMessage(list, message) {
  list.innerHTML = '';
  const item = document.createElement('li');
  item.className = 'history-empty';
  item.textContent = message;
  list.appendChild(item);
}

function addHistoryEntry(list, description, occurredAt) {
  const item = document.createElement('li');
  const text = document.createElement('span');
  const date = document.createElement('time');
  text.textContent = description;
  date.textContent = formatDate(occurredAt);
  item.append(text, date);
  list.appendChild(item);
}

async function loadHistory() {
  const transferList = document.getElementById('transferHistory');
  const itemList = document.getElementById('itemHistory');
  if (!transferList || !itemList) return;

  renderHistoryMessage(transferList, 'Loading transactions...');
  renderHistoryMessage(itemList, 'Loading item history...');

  try {
    const res = await fetch(`${API_URL}/history`, {
      headers: { 'X-User-Id': currentUserId }
    });
    if (!res.ok) throw new Error('Could not load history');
    const history = await res.json();
    await CardDisplayNames.load();

    transferList.innerHTML = '';
    if (history.transfers.length === 0) {
      renderHistoryMessage(transferList, 'No Footy transactions yet.');
    } else {
      history.transfers.forEach(transaction => {
        const description = `From ${transaction.from} to ${transaction.to}: ${formatCurrency(transaction.amount)} Footy`;
        addHistoryEntry(transferList, description, transaction.occurredAt);
      });
    }

    itemList.innerHTML = '';
    if (history.itemTrades.length === 0) {
      renderHistoryMessage(itemList, 'No item purchases or sales yet.');
    } else {
      history.itemTrades.forEach(trade => {
        const description = trade.direction === 'bought'
          ? `Bought ${CardDisplayNames.item({ ...trade, name: trade.itemName })} from ${trade.counterparty} for ${formatCurrency(trade.amount,trade.currencyName||'footy')} ${trade.currencyName || 'Footy'}`
          : `Sold ${CardDisplayNames.item({ ...trade, name: trade.itemName })} to ${trade.counterparty} for ${formatCurrency(trade.amount,trade.currencyName||'footy')} ${trade.currencyName || 'Footy'}`;
        addHistoryEntry(itemList, description, trade.occurredAt);
      });
    }
  } catch (error) {
    console.error('Error loading history:', error);
    renderHistoryMessage(transferList, 'Could not load transaction history.');
    renderHistoryMessage(itemList, 'Could not load item history.');
  }
}

function clearSpinCountdown() {
  if (spinCountdownInterval) {
    clearInterval(spinCountdownInterval);
    spinCountdownInterval = null;
  }
}

function clearVipCountdown() {
  if (vipCountdownInterval) {
    clearInterval(vipCountdownInterval);
    vipCountdownInterval = null;
  }
}

function normalizeWheelRotation() {
  wheelRotation = wheelRotation % 360;
  const wheel = document.getElementById('spinWheel');
  if (wheel) {
    wheel.style.transition = 'none';
    wheel.style.transform = `rotate(${wheelRotation}deg)`;
  }
}

function getWheelIndexForReward(amount) {
  return wheelSegments.findIndex(value => value === amount);
}

async function loadSpinInfo() {
  const statusEl = document.getElementById('spinStatus');
  const resultEl = document.getElementById('spinResult');
  let user = null;
  resultEl.textContent = '';

  try {
    const res = await fetch(`${API_URL}/users?userId=${encodeURIComponent(currentUserId)}`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error('Failed to retrieve user info');

    const users = await res.json();
    user = users.find(u => u.id === currentUserId);

    if (!user) {
      statusEl.textContent = 'Unable to find user info.';
      return;
    }

    const spinButton = document.getElementById('spinButton');
    const countdownEl = document.getElementById('spinCountdown');
    clearSpinCountdown();
    countdownEl.textContent = '';

    if (user.lastSpin) {
      const lastSpinDate = parseTimestamp(user.lastSpin);
      const nextSpin = new Date(lastSpinDate.getTime() + 7 * 60 * 60 * 1000);
      const now = new Date();

      if (nextSpin > now) {
        statusEl.textContent = 'Next spin available in:';
        spinButton.disabled = true;

        const updateCountdown = () => {
          const remaining = nextSpin.getTime() - new Date().getTime();
          if (remaining <= 0) {
            clearSpinCountdown();
            statusEl.textContent = 'You can spin the wheel now!';
            countdownEl.textContent = '';
            spinButton.disabled = false;
            return;
          }
          countdownEl.textContent = formatCountdown(remaining);
        };

        updateCountdown();
        spinCountdownInterval = setInterval(updateCountdown, 1000);
        return;
      }
    }

    statusEl.textContent = 'You can spin the wheel now!';
    spinButton.disabled = false;
  } catch (error) {
    console.error('Error loading spin info:', error);
    statusEl.textContent = 'Could not load spin status.';
    const spinButton = document.getElementById('spinButton');
    if (spinButton) spinButton.disabled = true;
  }

  // Show VIP note if active
  const vipUntil = user?.vipUntil ? parseTimestamp(user.vipUntil) : null;
  const vipNoteEl = document.getElementById('spinVipNote');
  if (vipNoteEl) {
    if (vipUntil && vipUntil.getTime() > new Date().getTime()) {
      vipNoteEl.textContent = `VIP active — wheel reward doubled until ${vipUntil.toLocaleString()}`;
    } else {
      vipNoteEl.textContent = '';
    }
  }
}

function showWheelPrize(data) {
 const center=document.querySelector('.wheel-center');if(!center)return;
 const prize=Number(data.spinReward??data.baseReward??data.amount)||0,bonus=Number(data.bonusFooty)||0;
 center.replaceChildren();center.classList.add('has-prize');
 const label=document.createElement('small');label.textContent=data.vipMultiplier===2?'VIP x2':'YOU WON';
 const line=document.createElement('span');line.className='wheel-prize-line';const main=document.createElement('strong');main.textContent=formatCurrency(prize);line.append(main);
 if(bonus>0){const extra=document.createElement('span');extra.className='wheel-prize-bonus';extra.textContent=' + '+formatCurrency(bonus);extra.title='Extra Footy from spin bonuses';line.append(extra);}
 const currency=document.createElement('small');currency.textContent='FOOTY';center.append(label,line,currency);center.setAttribute('aria-label',`${prize} Footy${data.vipMultiplier===2?' (VIP doubled)':''}${bonus>0?` plus ${bonus} bonus Footy`:''}`);
}
async function spinWheel() {
  if (isSpinning) return;
  isSpinning = true;
  const spinButton = document.getElementById('spinButton');
  if (spinButton) spinButton.disabled = true;
  const resultEl = document.getElementById('spinResult');
  resultEl.textContent = '';
  const center=document.querySelector('.wheel-center');if(center){center.classList.remove('has-prize');center.textContent='...';}

  try {
    const res = await fetch(`${API_URL}/spin-wheel`, {
      method: 'POST',
      headers: resourceHeaders(),
      body: JSON.stringify({ userId: currentUserId })
    });

    const data = await res.json();

    if (!res.ok) {
      resultEl.textContent = data.message || data.error || 'Could not spin the wheel';
      document.getElementById('spinButton').disabled = false;
      isSpinning = false;
      return;
    }

    const amount = data.amount;
    let targetIndex = getWheelIndexForReward(data.baseReward ?? amount);
    if (targetIndex < 0) {
      targetIndex = Math.floor(Math.random() * wheelSegments.length);
    }
    const spins = 6;
    const degreesPerSegment = 360 / wheelSegments.length;
    // Each slice starts at the 3 o'clock position; the pointer is at 12 o'clock.
    const pointerAngle = 270;
    const targetRotation = spins * 360 + (pointerAngle - (targetIndex * degreesPerSegment));
    wheelRotation += targetRotation;

    const wheel = document.getElementById('spinWheel');
    if (wheel) {
      wheel.style.transition = 'transform 4s cubic-bezier(0.33, 1, 0.68, 1)';
      wheel.style.transform = `rotate(${wheelRotation}deg)`;
    }

    let finished = false;
    const fallback = setTimeout(onEnd, 4500);
    function onEnd(event) {
      if (event && (event.target !== wheel || event.propertyName !== 'transform')) return;
      if (finished) return;
      finished = true;
      clearTimeout(fallback);
      wheel?.removeEventListener('transitionend', onEnd);
      normalizeWheelRotation();
      showWheelPrize(data);
      resultEl.textContent = `You won ${formatCurrency(amount)} Footy. Your balance is now ${formatCurrency(data.balance)} Footy.`;
      document.getElementById('spinButton').disabled = false;
      isSpinning = false;
      loadUsers();
      loadInventory();
      loadSpinInfo();
    }
    wheel?.addEventListener('transitionend', onEnd);
  } catch (error) {
    console.error('Spin error:', error);
    resultEl.textContent = 'Could not spin the wheel. Try again later.';
    const spinButton = document.getElementById('spinButton');
    if (spinButton) spinButton.disabled = false;
    isSpinning = false;
  }
}

/* ------------------ VIP ------------------ */
function clearVipCountdown() {
  if (vipCountdownInterval) {
    clearInterval(vipCountdownInterval);
    vipCountdownInterval = null;
  }
}

async function loadVipInfo() {
  loadAmuletVipPrice();
  const statusText = document.getElementById('vipStatusText');
  const countdownEl = document.getElementById('vipCountdown');
  const buyBtn = document.getElementById('buyVipButton');

  statusText.textContent = '';
  countdownEl.textContent = '';

  try {
    const res = await fetch(`${API_URL}/users?userId=${encodeURIComponent(currentUserId)}`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error('Failed to retrieve user info');
    const users = await res.json();
    const user = users.find(u => u.id === currentUserId);

    if (!user) {
      statusText.textContent = 'User not found';
      buyBtn.disabled = true;
      return;
    }

    const vipUntil = user.vipUntil ? parseTimestamp(user.vipUntil) : null;
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;

    if (vipUntil && vipUntil.getTime() > new Date().getTime()) {
      const update = () => {
        const remaining = vipUntil.getTime() - new Date().getTime();
        if (remaining <= 0) {
          clearVipCountdown();
          statusText.textContent = 'You are not a VIP';
          countdownEl.textContent = '';
          document.getElementById('vipDaysLeft').textContent = '0';
          document.getElementById('vipHoursLeft').textContent = '0';
          buyBtn.textContent = 'Buy VIP';
          buyBtn.disabled = false;
          return;
        }

        const days = Math.floor(remaining / (24 * 60 * 60 * 1000));
        const hours = Math.floor((remaining % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
        document.getElementById('vipDaysLeft').textContent = days;
        document.getElementById('vipHoursLeft').textContent = hours;
        countdownEl.textContent = formatCountdown(remaining);

        const canRenew = remaining <= ONE_DAY_MS;
        buyBtn.disabled = !canRenew;
        buyBtn.textContent = canRenew ? 'Extend VIP (30 days)' : 'Renew available when 1 day remains';
        statusText.textContent = `You are a VIP until ${vipUntil.toLocaleString()}`;
      };

      clearVipCountdown();
      update();
      vipCountdownInterval = setInterval(update, 1000);
    } else {
      statusText.textContent = 'You are not a VIP';
      buyBtn.textContent = 'Buy VIP';
      countdownEl.textContent = '';
      document.getElementById('vipDaysLeft').textContent = '0';
      document.getElementById('vipHoursLeft').textContent = '0';
      buyBtn.disabled = false;
    }
  } catch (error) {
    console.error('Error loading VIP info:', error);
    statusText.textContent = 'Could not load VIP status';
    if (buyBtn) buyBtn.disabled = true;
  }
}

async function buyVip() {
  const buyBtn = document.getElementById('buyVipButton');
  buyBtn.disabled = true;
  try {
    const res = await fetch(`${API_URL}/buy-vip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId }
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg || 'Could not purchase VIP');
      buyBtn.disabled = false;
      return;
    }

    const data = await res.json();
    alert(`✅ VIP active until ${new Date(data.vipUntil).toLocaleString()}`);
    updateBalance();
    loadUsers();
    loadVipInfo();
  } catch (error) {
    console.error('Buy VIP error:', error);
    alert('Could not purchase VIP right now');
    buyBtn.disabled = false;
  }
}

// Check if server is online on page load
async function checkServerStatus() {
  try {
    const res = await fetch(`${API_URL}/items`, { method: 'GET' });
    isServerOnline = res.ok;
  } catch (error) {
    console.error('Status check failed:', error);
    isServerOnline = false;
  }
}

function showMarketClosed(message = 'The marketplace server is currently offline. Please try again later.') {
  const marketSection = document.getElementById('marketplaceSection');
  if (marketSection) {
    marketSection.innerHTML = `
      <h2>🛍️ Marketplace</h2>
      <div style="padding: 20px; background: #ffebee; border-radius: 8px; color: #c62828; text-align: center;">
        <h3>🔒 Market is Closed</h3>
        <p>${message}</p>
      </div>
    `;
  }
}

function showTransferError() {
  const allButtons = document.querySelectorAll('button');
  allButtons.forEach(btn => {
    if (btn.textContent === 'Send Transfer') {
      btn.disabled = true;
    }
  });
}

async function loadPlannedMarketplaceListings() {
  if (!currentUserIsAdmin) return;
  try {
    const res = await fetch(`${API_URL}/admin/market-listings/planned`, {
      headers: { 'X-User-Id': currentUserId }
    });
    if (!res.ok) return;
    const listings = await res.json();
    const list = document.getElementById('plannedMarketplaceListings');
    if (!list) return;
    list.innerHTML = '';

    if (!Array.isArray(listings) || listings.length === 0) {
      list.innerHTML = '<li>No planned listings or notices.</li>';
      return;
    }

    listings.forEach(entry => {
      const item = document.createElement('li');
      const scheduledText = entry.scheduledAt ? new Date(entry.scheduledAt).toLocaleString() : 'No scheduled time';
      const expiresText = entry.expiresAt ? ` · expires ${new Date(entry.expiresAt).toLocaleString()}` : '';
      item.textContent = `${entry.itemType.toUpperCase()} · ${entry.productName || entry.productId} · ${entry.status} · ${scheduledText}${expiresText}`;
      if(entry.vipDiscountPercent)item.append(document.createTextNode(` | VIP ${entry.vipDiscountPercent}% off`));
      if (['scheduled', 'published', 'expired'].includes(entry.status)) {
        const dismiss = entry.status !== 'scheduled';
        const deleteButton = document.createElement('button');
        deleteButton.className = dismiss ? 'btn btn-primary' : 'btn btn-danger';
        deleteButton.textContent = dismiss ? 'Dismiss' : 'Delete planned listing';
        deleteButton.style.marginLeft = '12px';
        deleteButton.onclick = async () => {
          deleteButton.disabled = true;
          try {
            const response = await fetch(`${API_URL}/admin/market-listings/planned/${encodeURIComponent(entry.id)}${dismiss ? '/dismiss' : ''}`, {
              method: dismiss ? 'POST' : 'DELETE', headers: { 'X-User-Id': currentUserId }
            });
            if (!response.ok) throw new Error(await response.text());
            await loadPlannedMarketplaceListings();
          } catch (error) {
            alert(error.message || 'Could not remove this entry');
            deleteButton.disabled = false;
          }
        };
        item.appendChild(deleteButton);
      }
      list.appendChild(item);
    });
  } catch (error) {
    console.error('Error loading planned marketplace listings:', error);
  }
}

/* ------------------ LOAD USERS ------------------ */
async function loadUsers() {
  // Display current logged in user
  document.getElementById('currentUsername').textContent = `👤 ${username}`;

  try {
    const res = await fetch(`${API_URL}/users`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error('Server offline');
    const users = await res.json();
    const user = users.find(u => u.id === currentUserId);
    if (user) document.getElementById('balance').textContent = `Balance: ${formatCurrency(user.balance)} Footy`;

    currentUserIsAdmin = !!(user && user.isAdmin === true);
    window.dispatchEvent(new Event('footy-role-changed'));
    const adminSection = document.getElementById('adminSection');
    if (adminSection) {
      adminSection.style.display = currentUserIsAdmin ? 'block' : 'none';
    }

    const battleTab = document.getElementById('battleTab');
    const battleManagerTab = document.getElementById('battleManagerTab');
    if (battleTab) battleTab.style.display = 'inline-flex';
    if (battleManagerTab) battleManagerTab.style.display = currentUserIsAdmin ? 'inline-flex' : 'none';

    if (currentUserIsAdmin) {
      bindBattleCardPreviewInputs();
      updateBattleCardPreview();
      populateGrantControls(users);
      populateAdminAccountViewer(users);
      loadCardOptions();
      loadPacks();
      loadAscendTierConfig();
      loadPlannedMarketplaceListings();
      loadBattleCards();
    }

    populateTransferRecipients(users);

    // Update current user display with the applicable role badges.
    const currentUsernameEl = document.getElementById('currentUsername');
    if (currentUsernameEl) {
      const vipUntil = user && user.vipUntil ? parseTimestamp(user.vipUntil) : null;
      const isVip = vipUntil && vipUntil.getTime() > Date.now();
      currentUsernameEl.innerHTML = `👤 ${username}${currentUserIsAdmin ? ' <span class="admin-badge">ADMIN</span>' : ''}${isVip ? ' <span class="vip-badge">VIP</span>' : ''}`;
    }
  } catch (error) {
    console.error('Error loading user role:', error);
  }

}

/* ------------------ BALANCE ------------------ */
async function updateBalance() {
  if (!isServerOnline) return;
  
  try {
    const res = await fetch(`${API_URL}/users?userId=${encodeURIComponent(currentUserId)}`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error('Server offline');
    const users = await res.json();

    const user = users.find(u => u.id === currentUserId); // Direct string comparison

    const balanceEl = document.getElementById('balance');

    if (!user) {
      balanceEl.textContent = "User not found";
      return;
    }

    balanceEl.textContent = `Balance: ${formatCurrency(user.balance)} Footy`;
  } catch (error) {
    console.error('Error updating balance:', error);
    isServerOnline = false;
    const balanceEl = document.getElementById('balance');
    if (balanceEl) {
      balanceEl.textContent = "Balance unavailable";
    }
  }
}

function populateGrantControls(users) {
  const userSelect = document.getElementById('grantUserSelect');
  const packUserSelect = document.getElementById('grantPackUserSelect');
  if (!userSelect || !packUserSelect) return;

  [userSelect, packUserSelect].forEach(select => { select.innerHTML = ''; });
  [userSelect, packUserSelect].forEach(select => {
    const allOption = document.createElement('option');
    allOption.value = '__all__';
    allOption.textContent = 'All users';
    select.appendChild(allOption);
  });
  users.forEach(user => {
    [userSelect, packUserSelect].forEach(select => {
      const option = document.createElement('option');
      option.value = user.username;
      option.textContent = user.username + (user.isAdmin ? ' (admin)' : '');
      select.appendChild(option);
    });
  });
}

function populateTransferRecipients(users) {
  const recipientSelect = document.getElementById('toId');
  if (!recipientSelect) return;

  const selectedUsername = recipientSelect.value;
  recipientSelect.innerHTML = '<option value="" disabled>Select a user</option>';

  users
    .filter(user => user.id !== currentUserId)
    .sort((a, b) => a.username.localeCompare(b.username))
    .forEach(user => {
      const option = document.createElement('option');
      option.value = user.username;
      option.textContent = user.username;
      recipientSelect.appendChild(option);
    });

  if ([...recipientSelect.options].some(option => option.value === selectedUsername)) {
    recipientSelect.value = selectedUsername;
  }
}

function populateAdminAccountViewer(users) {
  const accountSelect = document.getElementById('adminAccountSelect');
  if (!accountSelect) return;

  const selectedUserId = accountSelect.value;
  accountSelect.innerHTML = '<option value="" disabled>Select a user</option>';

  users
    .slice()
    .sort((a, b) => a.username.localeCompare(b.username))
    .forEach(user => {
      const option = document.createElement('option');
      option.value = user.id;
      option.textContent = user.username;
      accountSelect.appendChild(option);
    });

  if ([...accountSelect.options].some(option => option.value === selectedUserId)) {
    accountSelect.value = selectedUserId;
  }
}

function formatAdminDate(value) {
  if (!value) return 'Never logged in';
  const date = parseTimestamp(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

async function viewAdminAccount() {
  if (!currentUserIsAdmin) return;

  const accountSelect = document.getElementById('adminAccountSelect');
  const details = document.getElementById('adminAccountDetails');
  const inventoryList = document.getElementById('adminAccountInventory');
  const selectedUserId = accountSelect && accountSelect.value;
  if (!selectedUserId || !details || !inventoryList) return;

  details.hidden = false;
  document.getElementById('adminAccountBalance').textContent = 'Loading...';
  document.getElementById('adminAccountLastOnline').textContent = 'Loading...';
  document.getElementById('adminAccountVip').textContent = 'Loading...';
  inventoryList.textContent = 'Loading inventory...';

  try {
    const usersResponse = await fetch(`${API_URL}/users?userId=${encodeURIComponent(selectedUserId)}`, { headers: { 'X-User-Id': currentUserId } });
    if (!usersResponse.ok) throw new Error('Could not load account');
    const users = await usersResponse.json();
    const account = users.find(user => user.id === selectedUserId);
    if (!account) throw new Error('Account not found');

    const vipUntil = account.vipUntil ? parseTimestamp(account.vipUntil) : null;
    const hasVip = vipUntil && vipUntil.getTime() > Date.now();
    document.getElementById('adminAccountBalance').textContent = `${formatCurrency(account.balance || 0)} Footy`;
    document.getElementById('adminAccountLastOnline').textContent = formatAdminDate(account.lastOnline);
    document.getElementById('adminAccountVip').textContent = hasVip ? `Active until ${vipUntil.toLocaleString()}` : 'Not VIP';

    const inventoryResponse = await fetch(`${API_URL}/inventory?buyerId=${encodeURIComponent(selectedUserId)}`, {
      headers: { 'X-User-Id': currentUserId }
    });
    if (!inventoryResponse.ok) throw new Error('Could not load inventory');
    const inventory = await inventoryResponse.json();
    await CardDisplayNames.load();

    inventoryList.innerHTML = '';
    if (inventory.length === 0) {
      inventoryList.textContent = 'Inventory empty';
      return;
    }

    inventory.forEach(item => {
      const itemElement = document.createElement('li');
      itemElement.textContent = CardDisplayNames.item(item) || 'Unnamed item';
      inventoryList.appendChild(itemElement);
    });
  } catch (error) {
    console.error('Error loading admin account:', error);
    inventoryList.textContent = 'Could not load account details.';
  }
}

async function loadCardOptions() {
  try {
    const res = await fetch(`${API_URL}/card-images`);
    if (!res.ok) throw new Error('Could not load card list');
    availableCardImages = await res.json();
    await CardDisplayNames.load();

    const cardSelect = document.getElementById('grantCardSelect');
    if (cardSelect) {
      cardSelect.innerHTML = '';
      availableCardImages.forEach(filename => {
        const option = document.createElement('option');
        option.value = filename;
        option.textContent = CardDisplayNames.name(filename);
        cardSelect.appendChild(option);
      });
    }

    populateBattleLinkedCardSelect();

    populateDirectListingProducts();
    updateGrantCardPreview();
    updateBattleCardPreview();
  } catch (error) {
    console.error('Error loading card images:', error);
  }
}

function populateBattleLinkedCardSelect() {
  const battleLinkedCardSelect = document.getElementById('battleLinkedCardSelect');
  if (!battleLinkedCardSelect) return;

  battleLinkedCardSelect.innerHTML = '<option value="">Select a normal card</option>';
  availableCardImages.forEach(filename => {
    // Skip normal cards that are already linked to a battle card
    if (linkedBattleCardImages.has(filename)) return;
    const option = document.createElement('option');
    option.value = filename;
    option.textContent = CardDisplayNames.name(filename);
    battleLinkedCardSelect.appendChild(option);
  });
}

function createAdminCardOption(filename) {
  const name = CardDisplayNames.name(filename);
  const label = document.createElement('label');
  label.className = 'pack-card-option';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.value = filename;
  checkbox.setAttribute('aria-label', `Include ${name}`);
  const image = document.createElement('img');
  image.src = `/images/${encodeURIComponent(filename)}`;
  image.alt = name;
  image.draggable = false;
  const caption = document.createElement('span');
  caption.textContent = name;
  label.append(checkbox, image, caption);
  return { label, checkbox, image, name };
}

async function assignTierCards(tierId, values) {
  const headers = { 'Content-Type': 'application/json', 'X-User-Id': currentUserId };
  const post = body => fetch(`${API_URL}/ascend-tier-assignment`, {
    method: 'POST', headers, body: JSON.stringify({ tierId, type: 'card', action: 'add', ...body })
  });
  const describeError = (status, message) => {
    if (status === 401 || status === 403) return 'You no longer have permission to edit this tier.';
    if (status === 404) return 'This tier is no longer available.';
    if (status === 400 && message === 'Invalid value') return 'The server rejected the selected card identifier.';
    if (status === 400 && message.startsWith('Invalid ')) return message + '.';
    return 'The server could not confirm the assignment. Refresh the tier before retrying.';
  };
  const response = await post({ values });
  if (response.ok) {
    const { added, alreadyAssigned, unavailable } = await response.json();
    if (![added, alreadyAssigned, unavailable].every(Array.isArray)) {
      throw new Error('The server returned an unexpected assignment result. Refresh the tier before retrying.');
    }
    const confirmed = new Set([...added, ...alreadyAssigned]);
    return {
      added, alreadyAssigned,
      failed: values.filter(id => !confirmed.has(id)).map(id => ({
        id, reason: unavailable.includes(id) ? 'Card is no longer in the catalogue.' : 'Assignment was not confirmed.'
      }))
    };
  }
  const message = (await response.text()).trim();
  // The single-value handler rejects a missing value before writing anything.
  if (response.status !== 400 || message !== 'Invalid value') {
    throw new Error(describeError(response.status, message));
  }

  const tiers = await fetch(`${API_URL}/ascend-tier-config`, { headers });
  if (!tiers.ok) throw new Error('Could not check the current tier membership. Try again.');
  const tier = (await tiers.json()).find(entry => entry.id === tierId);
  if (!tier) throw new Error('This tier is no longer available.');
  const members = new Set(tier.cards || []);
  const added = [], alreadyAssigned = [], failed = [];
  let blocked;
  // The older route replaces the membership array, so writes from this batch must run in order.
  for (const id of values) {
    if (members.has(id)) {
      alreadyAssigned.push(id);
      continue;
    }
    if (blocked) {
      failed.push({ id, reason: blocked });
      continue;
    }
    try {
      const result = await post({ value: id });
      if (!result.ok) {
        const reason = describeError(result.status, (await result.text()).trim());
        if ([401, 403, 404].includes(result.status)) blocked = reason;
        failed.push({ id, reason });
        continue;
      }
      const saved = await result.json();
      if (!saved.success || !saved.cards?.includes(id)) throw new Error('Assignment was not confirmed');
      added.push(id);
    } catch {
      failed.push({ id, reason: 'The server did not confirm this assignment.' });
    }
  }
  return { added, alreadyAssigned, failed };
}

async function openTierCardPicker(tier) {
  return openAdminCardPicker({
    title: `Add cards to ${tier.name}`,
    destination: 'Tier',
    members: new Set(tier.cards || []),
    savingMessage: 'Saving assignments…',
    async onConfirm(values, markAssigned) {
      const { added, alreadyAssigned, failed } = await assignTierCards(tier.id, values);
      const names = ids => ids.map(id => CardDisplayNames.name(id)).join(', ');
      const result = [`${added.length} ${added.length === 1 ? 'card' : 'cards'} added to ${tier.name}.`];
      if (alreadyAssigned.length) result.push(`Already in this tier: ${names(alreadyAssigned)}.`);
      if (failed.length) {
        if (added.length) result.push(`Added: ${names(added)}.`);
        result.push(...failed.map(({ id, reason }) => `${CardDisplayNames.name(id)}: ${reason}`));
        const assigned = new Set([...added, ...alreadyAssigned]);
        markAssigned(assigned);
        if (assigned.size && !await loadAscendTierConfig()) result.push('Refresh the page to reload the tier.');
        return { message: result.join(' ') };
      }
      if (!await loadAscendTierConfig()) result.push('Refresh the page to reload the tier.');
      return { afterClose() {
        const buttons = document.querySelectorAll('#ascendTierConfig [data-tier-add-cards]');
        const trigger = [...buttons].find(button => button.dataset.tierAddCards === tier.id);
        const notification = trigger?.closest('.ascend-tier-card').querySelector('[data-tier-card-status]') ||
          document.getElementById('tierCardAssignmentStatus');
        notification.textContent = result.join(' ');
        trigger?.focus();
      } };
    }
  });
}

async function openAdminCardPicker({
  title, destination, onConfirm, initial = [], members = new Set(), allowEmpty = false, savingMessage = '',
  maxSelection = Infinity
}) {
  const dialog = document.getElementById('adminCardPicker');
  if (dialog.open) return;
  const search = dialog.querySelector('input[type="search"]');
  const rarity = dialog.querySelector('select[aria-label="Rarity"]');
  const grid = dialog.querySelector('.pack-card-picker');
  const counter = dialog.querySelector('output');
  const status = dialog.querySelector('[role="status"]');
  const selectAll = dialog.querySelector('[data-select-visible]');
  const clear = dialog.querySelector('[data-clear-selection]');
  const cancel = dialog.querySelector('[data-cancel]');
  const save = dialog.querySelector('[data-save]');
  const selected = new Set(initial);
  const session = new AbortController();
  let entries = [];
  let visible = [];
  let saving = false;
  let loaded = false;

  function markAssigned(assigned) {
    for (const entry of entries) {
      if (!assigned.has(entry.checkbox.value)) continue;
      selected.delete(entry.checkbox.value);
      entry.checkbox.checked = false;
      markTierMember(entry);
    }
  }

  function updateSelection() {
    const count = selected.size;
    const bounded = Number.isFinite(maxSelection);
    const label = bounded ? count.toLocaleString('en-US') : String(count);
    const limit = bounded ? ' / ' + maxSelection.toLocaleString('en-US') : '';
    counter.textContent = `${label}${limit} ${count === 1 && !limit ? 'card' : 'cards'} selected`;
    save.textContent = `Add ${label} ${count === 1 ? 'Card' : 'Cards'} to ${destination}`;
    save.disabled = saving || !loaded || count > maxSelection || (!allowEmpty && !count);
    clear.disabled = saving || !loaded || !count;
    selectAll.disabled = saving || !visible.some(entry => !entry.checkbox.disabled && !entry.checkbox.checked);
  }

  function selectionChanged(reachedLimit = false) {
    const message = Number.isFinite(maxSelection) ? PackLimits.PACK_CARD_LIMIT_MESSAGE : '';
    if (reachedLimit || selected.size > maxSelection) status.textContent = message;
    else if (status.textContent === message) status.textContent = '';
    updateSelection();
  }

  function filterCards() {
    cancelAreaSelection();
    const query = search.value.trim().toLocaleLowerCase();
    visible = entries.filter(entry => {
      const matches = entry.searchName.includes(query) && (!rarity.value || entry.rarity === rarity.value);
      if (entry.label.hidden === matches) entry.label.hidden = !matches;
      return matches;
    });
    grid.scrollTop = 0;
    updateSelection();
  }

  dialog.querySelector('h2').textContent = title;
  search.value = '';
  rarity.replaceChildren(new Option('All rarities', ''));
  rarity.disabled = true;
  grid.replaceChildren();
  const cancelAreaSelection = window.bindCardAreaSelection(grid, () => visible, selected, selectionChanged, session.signal, maxSelection);
  status.textContent = 'Loading card catalogue…';
  updateSelection();
  search.oninput = filterCards;
  rarity.onchange = filterCards;
  selectAll.onclick = () => {
    cancelAreaSelection();
    let capped = false;
    for (const { checkbox } of visible) {
      if (checkbox.disabled || checkbox.checked) continue;
      if (selected.size >= maxSelection) { capped = true; break; }
      checkbox.checked = true;
      selected.add(checkbox.value);
    }
    selectionChanged(capped);
  };
  clear.onclick = () => {
    cancelAreaSelection();
    selected.clear();
    for (const { checkbox } of entries) checkbox.checked = false;
    selectionChanged();
  };
  function closePicker() {
    session.abort();
    dialog.close();
  }
  cancel.onclick = closePicker;
  dialog.oncancel = event => {
    if (saving) event.preventDefault();
    else session.abort();
  };
  dialog.onclose = () => { if (!dialog.open) session.abort(); };
  save.onclick = async () => {
    cancelAreaSelection();
    if (save.disabled) return;
    saving = true;
    cancel.disabled = grid.inert = true;
    updateSelection();
    status.textContent = savingMessage;
    try {
      const result = await onConfirm([...selected], markAssigned);
      if (result?.message) {
        status.textContent = result.message;
        return;
      }
      closePicker();
      result?.afterClose?.();
    } catch (error) {
      status.textContent = error instanceof TypeError
        ? 'Could not confirm assignments with the server. Refresh the tier before retrying.'
        : error.message || 'Could not save assignments. Try again.';
    } finally {
      saving = false;
      cancel.disabled = grid.inert = false;
      updateSelection();
    }
  };
  dialog.showModal();
  try {
    const [response] = await Promise.all([
      fetch(`${API_URL}/card-images`, { signal: session.signal }), CardDisplayNames.load()
    ]);
    if (!response.ok) throw new Error('Could not load the card catalogue.');
    const files = await response.json();
    if (session.signal.aborted || !dialog.open) return;
    const catalogue = new Set(files);
    entries = [...new Set([...catalogue, ...initial])].map(filename => {
      const entry = createAdminCardOption(filename);
      entry.searchName = entry.name.toLocaleLowerCase();
      entry.rarity = CardDisplayNames.rarity(filename);
      entry.image.loading = 'lazy';
      entry.checkbox.checked = selected.has(filename);
      if (!catalogue.has(filename)) {
        entry.image.remove();
        const note = document.createElement('span');
        note.textContent = 'Unavailable in catalogue';
        entry.label.append(note);
      }
      if (members.has(filename)) markTierMember(entry);
      entry.checkbox.onchange = () => {
        if (entry.checkbox.checked && !selected.has(filename) && selected.size >= maxSelection) {
          entry.checkbox.checked = false;
          selectionChanged(true);
          return;
        }
        if (entry.checkbox.checked) selected.add(filename);
        else selected.delete(filename);
        selectionChanged();
      };
      return entry;
    });
    const rarities = [...new Set(entries.map(entry => entry.rarity).filter(Boolean))].sort();
    rarity.append(...rarities.map(name => new Option(name, name)));
    rarity.disabled = !rarities.length;
    grid.replaceChildren(...entries.map(entry => entry.label));
    loaded = true;
    status.textContent = selected.size > maxSelection ? PackLimits.PACK_CARD_LIMIT_MESSAGE :
      entries.length ? '' : 'No cards are available.';
    filterCards();
  } catch {
    if (!session.signal.aborted && dialog.open) status.textContent = 'Could not load the card catalogue. Reopen to try again.';
  }
}

function markTierMember({ label, checkbox }) {
  checkbox.disabled = true;
  const note = document.createElement('span');
  note.textContent = 'Already in this tier';
  label.append(note);
}

async function loadPacks() {
  if (!currentUserIsAdmin) return;
  try {
    const res = await fetch(`${API_URL}/packs`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error(await res.text());
    savedPacks = await res.json();

    const select = document.getElementById('grantPackSelect');
    const editorSelect = document.getElementById('packEditorSelect');
    const list = document.getElementById('savedPacks');
    if (!select || !editorSelect || !list) return;
    select.innerHTML = '';
    editorSelect.innerHTML = '<option value="">Create a new pack</option>';
    list.innerHTML = '';
    if (savedPacks.length === 0) {
      const option = document.createElement('option');
      option.textContent = 'No saved packs yet';
      option.value = '';
      select.appendChild(option);
      return;
    }
    savedPacks.forEach(pack => {
      const option = document.createElement('option');
      option.value = pack.id;
      option.textContent = `${pack.name} (${pack.cardIds.length} cards)`;
      select.appendChild(option);

      if (currentUserIsAdmin) {
        const editorOption = document.createElement('option');
        editorOption.value = pack.id;
        editorOption.textContent = `${pack.name} (${pack.cardIds.length} cards)`;
        editorSelect.appendChild(editorOption);
      }

      const item = document.createElement('li');
      item.textContent = `${pack.name}: ${pack.cardIds.length} possible card${pack.cardIds.length === 1 ? '' : 's'}`;
      list.appendChild(item);
    });
    updatePackBuilderPreview();
    populateDirectListingProducts();
  } catch (error) {
    console.error('Error loading packs:', error);
  }
}

function populateDirectListingProducts() {
  const typeSelect = document.getElementById('marketListingType');
  const productSelect = document.getElementById('marketListingProduct');
  if (!typeSelect || !productSelect) return;
  const type = typeSelect.value;
  productSelect.innerHTML = '';
  const products = type === 'card'
    ? availableCardImages.map(filename => ({ id: filename, label: CardDisplayNames.name(filename) }))
    : savedPacks.map(pack => ({ id: pack.id, label: `${pack.name} (${pack.cardIds.length} cards)` }));
  if (products.length === 0) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = type === 'card' ? 'No cards available' : 'No saved packs available';
    productSelect.appendChild(option);
    return;
  }
  products.forEach(product => {
    const option = document.createElement('option');
    option.value = product.id;
    option.textContent = product.label;
    productSelect.appendChild(option);
  });
}

async function createDirectMarketplaceListing() {
  const itemType = document.getElementById('marketListingType').value;
  const productId = document.getElementById('marketListingProduct').value;
  const price = Number(document.getElementById('marketListingPrice').value);
  const vipDiscountPercent=Number(document.getElementById('marketListingVipDiscount').value);
  if(!Number.isInteger(vipDiscountPercent)||vipDiscountPercent<0||vipDiscountPercent>99)return alert('VIP discount must be a whole percentage from 0 to 99');
  const quantity = Number(document.getElementById('marketListingQuantity').value);
  const perUserLimit = Number(document.getElementById('marketListingPerUserLimit').value);
  const scheduledAt = document.getElementById('marketListingScheduledAt').value;
  const expiresAt = document.getElementById('marketListingExpiresAt').value;

  if (!productId || !price || !Number.isInteger(quantity) || quantity < 1 || !Number.isInteger(perUserLimit) || perUserLimit < 0 || perUserLimit > quantity) {
    return alert('Choose an item and enter a valid price, stock amount, and per-user maximum');
  }

  if (scheduledAt && expiresAt && new Date(expiresAt).getTime() <= new Date(scheduledAt).getTime()) {
    return alert('Expiration time must be after the scheduled start time.');
  }

  try {
    const res = await fetch(`${API_URL}/admin/market-listings`, {
      method: 'POST',
      headers: resourceHeaders(),
      body: JSON.stringify({ itemType, productId, price, vipDiscountPercent, currency: document.getElementById('marketListingCurrency').value, quantity, perUserLimit, scheduledAt: scheduledAt || null, expiresAt: expiresAt || null })
    });
    if (!res.ok) return alert(await res.text());
    document.getElementById('marketListingPrice').value = '';
    document.getElementById('marketListingVipDiscount').value='0';
    document.getElementById('marketListingQuantity').value = '1';
    document.getElementById('marketListingPerUserLimit').value = '0';
    document.getElementById('marketListingScheduledAt').value = '';
    document.getElementById('marketListingExpiresAt').value = '';
    const result = await res.json();
    alert(result.scheduled ? 'Marketplace listing scheduled' : 'Marketplace listing posted');
    loadItems();
    loadPlannedMarketplaceListings();
  } catch (error) {
    console.error('Error creating marketplace listing:', error);
    alert('Could not post marketplace listing');
  }
}

let builderRewardCards=[];
let builderCardIds = [];
function setBuilderCardIds(ids) {
  builderCardIds = [...new Set(ids)];
  const count = builderCardIds.length;
  document.getElementById('packCardSelectionCount').textContent =
    `${count.toLocaleString('en-US')} / ${PackLimits.MAX_PACK_CARDS.toLocaleString('en-US')} cards selected`;
}

function openPackCardPicker() {
  return openAdminCardPicker({
    title: 'Select cards for this pack',
    destination: 'Pack',
    initial: builderCardIds,
    allowEmpty: true,
    maxSelection: PackLimits.MAX_PACK_CARDS,
    onConfirm(ids) {
      if (ids.length > PackLimits.MAX_PACK_CARDS) {
        return { message: PackLimits.PACK_CARD_LIMIT_MESSAGE };
      }
      setBuilderCardIds(ids);
    }
  });
}
function updatePackBuilderPreview(){const box=document.getElementById('packBuilderPreview');if(box&&window.RewardOpening)box.replaceChildren(window.RewardOpening.cover(document.getElementById('packName').value,{base:document.getElementById('packColor').value,accent:document.getElementById('packAccent').value,trim:document.getElementById('packTrim').value}));const status=document.getElementById('packRewardSummary');if(status)status.textContent=builderRewardCards.length+' extra reward cards per opening';}
async function editBuilderRewards(){try{await window.FreePack.editRewards(builderRewardCards,cards=>{builderRewardCards=cards;updatePackBuilderPreview();},builderCardIds);}catch(error){alert(error.message);}}
function clearBuilderRewards(){builderRewardCards=[];updatePackBuilderPreview();}
function loadPackForEditing() {
  const packId = document.getElementById('packEditorSelect').value;
  const nameInput = document.getElementById('packName');
  const colorInput = document.getElementById('packColor');
  const saveButton = document.getElementById('savePackButton');
  const pack = savedPacks.find(candidate => candidate.id === packId);

  setBuilderCardIds(pack?.cardIds || []);
  nameInput.value = pack ? pack.name : '';
  colorInput.value = pack ? (pack.color || '#667eea') : '#667eea';
  document.getElementById('packAccent').value=pack?.appearance?.accent||colorInput.value;
  document.getElementById('packTrim').value=pack?.appearance?.trim||'#ffe1a0';
  colorInput.value=pack?.appearance?.base||colorInput.value;
  document.getElementById('packShopEnabled').checked=pack?.shop?.enabled===true;
  document.getElementById('packShopPrice').value=pack?.shop?.price||10;
  document.getElementById('packShopCurrency').value=pack?.shop?.currency||'footy';
  const cooldown=pack?.shop?.cooldownMinutes||0;document.getElementById('packShopCooldownHours').value=Math.floor(cooldown/60);document.getElementById('packShopCooldownMinutes').value=cooldown%60;
  builderRewardCards=structuredClone(pack?.rewardCards||[]);updatePackBuilderPreview();
  saveButton.textContent = pack ? 'Save Pack Changes' : 'Save New Pack';
}

async function savePack() {
  const nameInput = document.getElementById('packName');
  const color = document.getElementById('packColor').value;
  const cardIds = builderCardIds;
  const packId = document.getElementById('packEditorSelect').value;
  const name = nameInput && nameInput.value.trim();
  if (!name) return alert('Enter a pack name');
  if (cardIds.length > PackLimits.MAX_PACK_CARDS) return alert(PackLimits.PACK_CARD_LIMIT_MESSAGE);
  if (!cardIds.length&&!builderRewardCards.length) return alert('Add at least one collection card or extra reward.');
  const cooldownHours=Number(document.getElementById('packShopCooldownHours').value),cooldownMinutes=Number(document.getElementById('packShopCooldownMinutes').value);
  if(!Number.isSafeInteger(cooldownHours)||cooldownHours<0||!Number.isSafeInteger(cooldownMinutes)||cooldownMinutes<0||cooldownMinutes>59||cooldownHours*60+cooldownMinutes>525600)return alert('Enter whole cooldown hours and 0-59 additional minutes, up to 365 days.');

  try {
    const res = await fetch(packId ? `${API_URL}/packs/${encodeURIComponent(packId)}` : `${API_URL}/packs`, {
      method: packId ? 'PUT' : 'POST',
      headers: resourceHeaders(),
      body: JSON.stringify({ name, cardIds, color, appearance:{base:color,accent:document.getElementById('packAccent').value,trim:document.getElementById('packTrim').value},rewardCards:builderRewardCards,shop:{enabled:document.getElementById('packShopEnabled').checked,price:Number(document.getElementById('packShopPrice').value),currency:document.getElementById('packShopCurrency').value,cooldownMinutes:cooldownHours*60+cooldownMinutes} })
    });
    if (!res.ok) return alert(await res.text());
    await loadPacks();
    document.getElementById('packEditorSelect').value = packId || '';
    loadPackForEditing();
    alert(packId ? 'Pack updated' : 'Pack saved');
  } catch (error) {
    console.error('Error saving pack:', error);
    alert('Could not save pack');
  }
}

async function loadAscendTierConfig() {
  if (!currentUserIsAdmin) return;
  try {
    const res = await fetch(`${API_URL}/ascend-tier-config`, { headers: { 'X-User-Id': currentUserId } });
    if (!res.ok) throw new Error(await res.text());
    const tiers = await res.json();
    await CardDisplayNames.load();
    const container = document.getElementById('ascendTierConfig');
    if (!container) return;
    container.innerHTML = '';

    if (!Array.isArray(tiers) || tiers.length === 0) {
      container.innerHTML = '<p class="pack-help">No ascend tiers created yet.</p>';
      return true;
    }

    tiers.sort((a, b) => Number(a.order) - Number(b.order));

    tiers.forEach(tier => {
      const card = document.createElement('div');
      card.className = 'ascend-tier-card';

      const header = document.createElement('div');
      header.className = 'ascend-tier-header';
      const title = document.createElement('strong');
      title.textContent = `${tier.name}${Number(tier.sellPrice) > 0 ? ` · Sell ${tier.sellPrice} Footy` : ' · No sell price'}`;

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn btn-danger';
      deleteBtn.textContent = 'Delete tier';
      deleteBtn.onclick = async () => {
        const confirmDelete = window.confirm(`Delete the ${tier.name} tier?`);
        if (!confirmDelete) return;
        const delRes = await fetch(`${API_URL}/ascend-tier-config/${encodeURIComponent(tier.id)}`, {
          method: 'DELETE',
          headers: { 'X-User-Id': currentUserId }
        });
        if (!delRes.ok) return alert(await delRes.text());
        loadAscendTierConfig();
      };
      header.append(title, deleteBtn);

      const layout = document.createElement('div');
      layout.className = 'ascend-tier-layout';

      const cardColumn = document.createElement('div');
      const cardCount = document.createElement('strong');
      cardCount.textContent = `Cards (${new Set(tier.cards || []).size})`;
      cardColumn.append(cardCount);
      const cardList = document.createElement('ul');
      cardList.className = 'ascend-tier-list';
      (tier.cards || []).forEach(fileName => {
        const item = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = CardDisplayNames.name(fileName);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.onclick = async () => {
          const res = await fetch(`${API_URL}/ascend-tier-assignment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
            body: JSON.stringify({ tierId: tier.id, type: 'card', value: fileName, action: 'remove' })
          });
          if (!res.ok) return alert(await res.text());
          loadAscendTierConfig();
        };
        item.append(label, remove);
        cardList.appendChild(item);
      });
      if ((tier.cards || []).length === 0) {
        const empty = document.createElement('li');
        empty.textContent = 'No cards assigned';
        cardList.appendChild(empty);
      }

      const packColumn = document.createElement('div');
      packColumn.innerHTML = '<strong>Packs</strong>';
      const packList = document.createElement('ul');
      packList.className = 'ascend-tier-list';
      const packIds = Array.isArray(tier.packs) ? tier.packs : [];
      packIds.forEach(packId => {
        const pack = savedPacks.find(entry => entry.id === packId);
        const item = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = pack ? pack.name : packId;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.onclick = async () => {
          const res = await fetch(`${API_URL}/ascend-tier-assignment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
            body: JSON.stringify({ tierId: tier.id, type: 'pack', value: packId, action: 'remove' })
          });
          if (!res.ok) return alert(await res.text());
          loadAscendTierConfig();
        };
        item.append(label, remove);
        packList.appendChild(item);
      });
      if (packIds.length === 0) {
        const empty = document.createElement('li');
        empty.textContent = 'No packs assigned';
        packList.appendChild(empty);
      }

      cardColumn.appendChild(cardList);
      packColumn.appendChild(packList);

      const priceRow = document.createElement('div');
      priceRow.className = 'ascend-tier-actions';
      const priceInput = document.createElement('input');
      priceInput.type = 'number';
      priceInput.min = '0';
      priceInput.step = '1';
      priceInput.value = Number(tier.sellPrice) || 0;
      priceInput.placeholder = 'Sell price';
      const savePriceBtn = document.createElement('button');
      savePriceBtn.className = 'btn btn-primary';
      savePriceBtn.textContent = 'Save sell price';
      savePriceBtn.onclick = async () => {
        const sellPrice = Number(priceInput.value);
        if (!Number.isFinite(sellPrice) || sellPrice < 0) return alert('Enter a valid non-negative sell price');
        const res = await fetch(`${API_URL}/ascend-tier-config/${encodeURIComponent(tier.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
          body: JSON.stringify({ name: tier.name, order: Number(tier.order), sellPrice })
        });
        if (!res.ok) return alert(await res.text());
        loadAscendTierConfig();
      };
      priceRow.append(priceInput, savePriceBtn);

      const colorRow = document.createElement('div');
      colorRow.className = 'ascend-tier-colors';
      const tierColorFields = [
        ['backgroundColor', 'Background'],
        ['nameColor', 'Name text'],
        ['scoreColor', 'Score text']
      ];
      const tierColorInputs = {};
      tierColorFields.forEach(([key, labelText]) => {
        const label = document.createElement('label');
        label.className = 'tier-color-field';
        label.textContent = labelText;
        const input = document.createElement('input');
        input.type = 'color';
        input.value = tier[key] || '#eeeeee';
        input.setAttribute('aria-label', `${tier.name} ${labelText} color`);
        tierColorInputs[key] = input;
        label.appendChild(input);
        colorRow.appendChild(label);
      });
      const saveColorsBtn = document.createElement('button');
      saveColorsBtn.className = 'btn btn-primary';
      saveColorsBtn.textContent = 'Save tier colors';
      saveColorsBtn.onclick = async () => {
        const res = await fetch(`${API_URL}/ascend-tier-config/${encodeURIComponent(tier.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
          body: JSON.stringify({
            name: tier.name,
            order: Number(tier.order),
            sellPrice: Number(tier.sellPrice) || 0,
            backgroundColor: tierColorInputs.backgroundColor.value,
            nameColor: tierColorInputs.nameColor.value,
            scoreColor: tierColorInputs.scoreColor.value
          })
        });
        if (!res.ok) return alert(await res.text());
        loadAscendTierConfig();
      };
      colorRow.appendChild(saveColorsBtn);

      const actions = document.createElement('div');
      actions.className = 'ascend-tier-actions';
      const addCardBtn = document.createElement('button');
      addCardBtn.type = 'button';
      addCardBtn.className = 'btn btn-primary';
      addCardBtn.textContent = 'Add Card';
      addCardBtn.dataset.tierAddCards = tier.id;
      addCardBtn.onclick = () => openTierCardPicker(tier);

      const packSelect = document.createElement('select');
      packSelect.innerHTML = '<option value="">Add pack…</option>';
      savedPacks.forEach(pack => {
        const option = document.createElement('option');
        option.value = pack.id;
        option.textContent = pack.name;
        packSelect.appendChild(option);
      });
      const addPackBtn = document.createElement('button');
      addPackBtn.className = 'btn btn-primary';
      addPackBtn.textContent = 'Add pack';
      addPackBtn.onclick = async () => {
        if (!packSelect.value) return alert('Choose a pack');
        const res = await fetch(`${API_URL}/ascend-tier-assignment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
          body: JSON.stringify({ tierId: tier.id, type: 'pack', value: packSelect.value, action: 'add' })
        });
        if (!res.ok) return alert(await res.text());
        loadAscendTierConfig();
      };

      actions.append(addCardBtn, packSelect, addPackBtn);
      const cardStatus = document.createElement('p');
      cardStatus.dataset.tierCardStatus = '';
      cardStatus.setAttribute('role', 'status');
      card.append(header, priceRow, colorRow, layout, actions, cardStatus);
      window.OpeningGlows?.mountTier(actions, tier);
      layout.append(cardColumn, packColumn);
      container.appendChild(card);
    });
    return true;
  } catch (error) {
    console.error('Error loading ascend tier config:', error);
    const container = document.getElementById('ascendTierConfig');
    if (container) container.innerHTML = '<p class="pack-help">Could not load ascend tiers.</p>';
  }
}

async function createAscendTier() {
  const name = document.getElementById('newAscendTierName').value.trim();
  const order = Number(document.getElementById('newAscendTierOrder').value);
  const sellPrice = Number(document.getElementById('newAscendTierSellPrice').value);
  if (!name) return alert('Enter a tier name');
  try {
    const res = await fetch(`${API_URL}/ascend-tier-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({ name, order, sellPrice: Number.isFinite(sellPrice) ? sellPrice : 0 })
    });
    if (!res.ok) return alert(await res.text());
    document.getElementById('newAscendTierName').value = '';
    document.getElementById('newAscendTierOrder').value = String((Number(document.getElementById('newAscendTierOrder').value) || 0) + 1);
    document.getElementById('newAscendTierSellPrice').value = '0';
    loadAscendTierConfig();
  } catch (error) {
    console.error('Error creating ascend tier:', error);
    alert('Could not create tier');
  }
}

async function grantPackToUser() {
  const packId = document.getElementById('grantPackSelect').value;
  const username = document.getElementById('grantPackUserSelect').value;
  const quantity = Number(document.getElementById('grantPackQuantity').value);
  if (!packId || !username || !Number.isInteger(quantity) || quantity < 1) return alert('Select a pack, user, and valid quantity');

  try {
    const res = await fetch(`${API_URL}/grant-pack`, {
      method: 'POST',
      headers: resourceHeaders(),
      body: JSON.stringify({ packId, username, quantity })
    });
    if (!res.ok) return alert(await res.text());
    alert(`Granted ${quantity} pack(s) to ${username === '__all__' ? 'all users' : username}`);
    if (username === '__all__' || username === localStorage.getItem('username')) loadInventory();
  } catch (error) {
    console.error('Error granting pack:', error);
    alert('Could not grant pack');
  }
}

let packOpeningBusy=false,inventoryPacks=[];
let inventoryPackTiers=[],inventoryPackState='loading';
let inventoryPackNotice='';
const inventoryPackDesigns=new Map();

function updatePackOpenAll(){
 const button=document.getElementById('inventoryOpenAll');
 if(button){button.disabled=packOpeningBusy||!inventoryPacks.length;button.textContent=`Open all packs (${inventoryPacks.length})`;}
 document.querySelectorAll('#inventoryPackGrid button').forEach(button=>{button.disabled=packOpeningBusy;});
}

function showInventoryPacks(show){
 const section=document.getElementById('inventorySection');
 const panel=document.getElementById('inventoryPackPanel');
 section.dataset.inventoryView=show?'packs':'collection';
 panel.hidden=!show;
 if(show)renderInventoryPacks();
}

function inventoryPackStacks(packs,tiers){
 const ranks=new Map();
 for(const tier of tiers){
  if(!Number.isFinite(tier.order))continue;
  for(const id of new Set(tier.packs||[])){
   ranks.set(id,ranks.has(id)?null:tier.order);
  }
 }
 const stacks=new Map();
 for(const item of packs){
  const key=item.packId
   ? JSON.stringify([item.packId,item.pendingPackChoices||null,item.upgradePack===true,item.source==='ben-bal-daily'])
   : JSON.stringify([null,item.id]);
  if(!stacks.has(key))stacks.set(key,{key,item,ids:[],imageUrl:null,rank:ranks.get(item.packId)??-Infinity});
  const stack=stacks.get(key);
  stack.ids.push(item.id);
  stack.imageUrl||=item.imageUrl;
 }
 return [...stacks.values()].sort((a,b)=>(b.rank-a.rank)||String(a.item.name||'').localeCompare(b.item.name||'')||a.key.localeCompare(b.key));
}

function loadInventoryPackDesign(id){
 if(!id)return Promise.resolve(null);
 if(!inventoryPackDesigns.has(id)){
  const design=fetch(API_URL+'/pack-design/'+encodeURIComponent(id))
   .then(response=>response.ok?response.json():null)
   .catch(()=>null)
   .then(value=>{if(!value)inventoryPackDesigns.delete(id);return value;});
  inventoryPackDesigns.set(id,design);
 }
 return inventoryPackDesigns.get(id);
}

function renderInventoryPacks(){
 const panel=document.getElementById('inventoryPackPanel');
 if(!panel||panel.hidden)return;
 const grid=document.getElementById('inventoryPackGrid');
 const status=document.getElementById('inventoryPackStatus');
 const stacks=inventoryPackStacks(inventoryPacks,inventoryPackTiers);
 status.textContent=inventoryPackNotice||(stacks.length?'':{
  loading:'Loading your packs…',
  loaded:'No unopened packs in your inventory.',
  error:'Could not load your packs. Please try again later.'
 }[inventoryPackState]);
 grid.replaceChildren(...stacks.map(({item,ids,imageUrl})=>{
  const tile=document.createElement('article');
  tile.className='inventory-pack-tile';
  const art=document.createElement('div');
  art.className='inventory-pack-art';
  art.setAttribute('aria-hidden','true');
  const name=document.createElement('h3');
  name.textContent=item.name||'Pack';
  const quantity=document.createElement('span');
  quantity.className='inventory-pack-quantity';
  quantity.textContent=`Owned: ${ids.length}`;
  const actions=document.createElement('div');
  actions.className='inventory-pack-actions';
  for(const [label,open] of [
   ['Open One',()=>openPack(item.id)],
   ['Open All',()=>openPackQueue(ids,null,null,true)]
  ]){
   const button=document.createElement('button');
   button.type='button';
   button.className='btn btn-success';
   button.textContent=label;
   button.setAttribute('aria-label',`${label} — ${name.textContent}`);
   button.disabled=packOpeningBusy;
   button.onclick=open;
   actions.append(button);
  }
  const cover=design=>item.packId==='ben-bal-daily-pack'
   ? window.RewardOpening.dailyCover(name.textContent)
   : window.RewardOpening.cover(name.textContent,design?.appearance||{base:design?.color||item.packColor,accent:design?.color||item.packColor});
  function showImage(url,onError){
   const image=document.createElement('img');
   image.alt='';
   image.loading='lazy';
   image.onerror=onError;
   image.src=url;
   art.replaceChildren(image);
  }
  const showDesign=()=>loadInventoryPackDesign(item.packId).then(design=>{
   if(!art.isConnected)return;
   if(design?.imageUrl&&design.imageUrl!==imageUrl)showImage(design.imageUrl,()=>art.replaceChildren(cover(design)));
   else art.replaceChildren(cover(design));
  });
  art.append(cover());
  if(imageUrl)showImage(imageUrl,showDesign);
  else showDesign();
  tile.append(art,name,quantity,actions);
  return tile;
 }));
}
async function openPack(itemId,compass=null,pack=null){return openPackQueue([itemId],compass,pack);}
async function openAllPacks(){return openPackQueue(inventoryPacks.map(p=>p.id));}
async function openPackQueue(ids,compass=null,pack=null,combine=false){
 if(packOpeningBusy||!ids.length)return;packOpeningBusy=true;updatePackOpenAll();
 inventoryPackNotice='';
 const combinedOpening=combine&&ids.length>1;
 const openedIds=new Set();
 function updateOpenedPacks(){
  inventoryPacks=inventoryPacks.filter(item=>!openedIds.has(item.id));
  updatePackOpenAll();
  renderInventoryPacks();
 }
 const request=async(itemId,body)=>{
  const res=await fetch(`${API_URL}/open-pack`,{method:'POST',headers:resourceHeaders(),body:JSON.stringify({itemId,...body})});
  if(!res.ok)throw Error(await res.text());
  const result=await res.json();
  if(result.success){
   openedIds.add(itemId);
   if(!combinedOpening)updateOpenedPacks();
  }
  return result;
 };
 const choose=async(itemId,choices)=>{
  const choice=await window.chooseRubyPackCard(choices);
  return choice===undefined?null:request(itemId,{choice});
 };
 async function reveal(itemId,flow){
  const item=pack||inventoryPacks.find(p=>p.id===itemId)||{};
  let design={};if(item.packId){try{const response=await fetch(API_URL+'/pack-design/'+encodeURIComponent(item.packId));if(response.ok)design=await response.json();}catch{}}
  return new Promise(resolve=>{
   if(!window.playSpecialPackOpening({packName:design.name||item.name||'Pack',appearance:design.appearance,packColor:design.color||item.packColor},document.body.dataset.rubyOpening,{...flow,onClose:resolve}))resolve(false);
  });
 }
 try{
  if(combinedOpening){
   let combined;
   await reveal(ids[0],{combined:true,autoStart:true,open:async setStatus=>{
    if(combined)return combined;
    const rewards=[],finalRewards=[];
    let opened=0,openingGlow;
    for(const itemId of ids){
     setStatus(`Opening packs… ${opened} / ${ids.length}`);
     try{
      let result=await request(itemId,{});
      if(result.choices)result=await choose(itemId,result.choices);
      if(!result)break;
      if(!result.success)throw Error('The pack opening could not be confirmed.');
      opened++;
      const packRewards=RewardCardArt.normalize(result);
      for(let i=0;i<packRewards.length-1;i++)rewards.push(packRewards[i]);
      if(packRewards.length)finalRewards.push(packRewards[packRewards.length-1]);
      const glow=result.openingGlow;
      if(glow&&(!openingGlow||glow.priority>openingGlow.priority||
       (glow.priority===openingGlow.priority&&(glow.rank>openingGlow.rank||
        (glow.rank===openingGlow.rank&&glow.key<openingGlow.key)))))openingGlow=glow;
     }catch(error){
      if(!opened)throw error;
      inventoryPackNotice=`Opened ${opened} of ${ids.length} packs. Opening stopped: ${error.message}`;
      break;
     }
    }
    if(opened<ids.length&&!inventoryPackNotice)inventoryPackNotice=`Opened ${opened} of ${ids.length} packs. Opening cancelled.`;
    updateOpenedPacks();
    if(!opened)return null;
    combined={rewards:rewards.concat(finalRewards),openingGlow};
    return combined;
   }});
   return;
  }
  for(const itemId of ids){
   const completed=await reveal(itemId,{
    autoStart:ids.length>1&&itemId!==ids[0],
    open:()=>request(itemId,compass?{compass}:{}),
    choose:choices=>choose(itemId,choices)
   });
   if(!completed)break;
  }
 }finally{
  try{await Promise.all([loadInventory(),updateBalance()]);window.refreshRubyItems?.();}
  finally{packOpeningBusy=false;updatePackOpenAll();}
 }
}

async function showPackOpeningAnimation(result) {
  if(window.playSpecialPackOpening?.(result,document.body.dataset.rubyOpening))return;
  const overlay = document.getElementById('packOpeningOverlay');
  const pack = document.getElementById('openingPack');
  const card = document.getElementById('openedCardImage');
  const name = document.getElementById('openedCardName');
  if (!overlay || !pack || !card || !name) return;

  overlay.hidden = false;
  pack.className = 'opening-pack';
  card.className = 'opened-card-image';
  name.className = 'opened-card-name';
  card.src = result.imageUrl;
  await CardDisplayNames.load();
  const displayName = CardDisplayNames.name(result.imageUrl || result.cardId);
  card.alt = displayName;
  name.textContent = `${result.packBonus ? `+${result.packBonus} Footy / ` : ''}${result.rubyBonus ? `+${result.rubyBonus} Ruby / ` : ""}${displayName} — click to continue`;
  pack.style.setProperty('--pack-color', result.packColor || '#667eea');

  requestAnimationFrame(() => {
    pack.classList.add('is-opening');
  });
  window.setTimeout(() => {
    pack.classList.add('is-gone');
    card.classList.add('is-revealed');
    name.classList.add('is-revealed');
  }, 750);
}

function dismissPackOpening() {
  document.getElementById('packOpeningOverlay').hidden = true;
}

function updateGrantCardPreview() {
  const cardSelect = document.getElementById('grantCardSelect');
  const preview = document.getElementById('grantCardPreview');
  const previewImage = document.getElementById('grantCardPreviewImage');
  const previewText = document.getElementById('grantCardPreviewText');

  if (!cardSelect || !preview || !previewImage || !previewText) return;

  const selected = cardSelect.value;
  if (!selected) {
    preview.style.display = 'none';
    return;
  }

  preview.style.display = 'flex';
  previewImage.src = `/images/${selected}`;
  previewText.textContent = `Selected card: ${selected}`;
}

async function grantItemToUser() {
  const userSelect = document.getElementById('grantUserSelect');
  const cardSelect = document.getElementById('grantCardSelect');
  const quantityInput = document.getElementById('grantQuantity');

  if (!userSelect || !cardSelect || !quantityInput) return;

  const username = userSelect.value;
  const cardId = cardSelect.value;
  const quantity = Number(quantityInput.value);

  if (!username) {
    alert('Select a user');
    return;
  }

  if (!cardId) {
    alert('Select a card');
    return;
  }

  if (!quantity || quantity <= 0) {
    alert('Enter a valid quantity');
    return;
  }

  try {
    const res = await fetch(`${API_URL}/grant-item`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': currentUserId
      },
      body: JSON.stringify({ username, cardId, quantity })
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg);
      return;
    }

    const data = await res.json();
    alert(`Granted ${data.granted} card(s) to ${username === '__all__' ? 'all users' : username}`);
    if (username === '__all__' || username === localStorage.getItem('username')) loadInventory();
  } catch (error) {
    console.error('Grant item error:', error);
    alert('Unable to grant cards right now');
  }
}

/* ------------------ TRANSFER ------------------ */
async function transfer() {
  if (!isServerOnline) {
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    return;
  }
  
  const toUsername = document.getElementById('toId').value.trim();
  const amount = Number(document.getElementById('amount').value);

  if (!toUsername || !amount) {
    alert("Select a user and enter a valid amount");
    return;
  }

  try {
    const res = await fetch(`${API_URL}/transfer`, {
      method: 'POST',
      headers: resourceHeaders(),
      body: JSON.stringify({
        toUsername: toUsername,
        amount: amount
      })
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg);
    } else {
      alert("✅ Transfer complete!");
    }

    updateBalance();
  } catch (error) {
    console.error('Transfer error:', error);
    isServerOnline = false;
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    showMarketClosed();
  }
}

/* ------------------ MARKETPLACE ------------------ */
const pendingPurchases = new Set();
function dailyPackToday() {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
function renderDailyPackFeature(items) {
  window.dailyMarketplaceItems = items;
  const host=document.getElementById('dailyPackFeature');
  if(!host)return;
  host.replaceChildren();
  const item=items.find(item=>item.dailyPackDate===dailyPackToday()&&!item.sold);
  const heading=document.createElement('h2');heading.textContent="Today's daily pack";
  host.append(heading);
  if(!item){const empty=document.createElement('p');empty.textContent="Today's pack is sold out or not available yet. A new daily pick arrives each day.";host.append(empty);return;}
  const art=document.createElement('div');art.className='opening-pack marketplace-pack-icon';art.textContent='PACK';art.setAttribute('aria-hidden','true');
  art.style.setProperty('--pack-color',/^#[0-9a-f]{6}$/i.test(item.packColor||'')?item.packColor:'#667eea');
  const name=document.createElement('h3');name.textContent=item.name;
  const detail=document.createElement('p');detail.textContent=`${formatCurrency(item.payablePrice ?? item.price,item.currency||'footy')} ${item.currencyName||'Footy'} - ${item.stock} left${item.expiresAt?' - Available until '+new Date(item.expiresAt).toLocaleString():''}`;
  const button=document.createElement('button');button.className='btn btn-primary';button.dataset.uiNav='marketplace';button.textContent='View daily pack in marketplace';
  button.addEventListener('click',()=>requestAnimationFrame(()=>{
    const row=document.querySelector('[data-todays-pack]');if(row){row.scrollIntoView({behavior:'smooth',block:'center'});row.focus({preventScroll:true});}
  }));
  host.append(art,name,detail,button);
}

async function loadItems() {
  if (!isServerOnline) return;
  
  try {
    const res = await fetch(`${API_URL}/items`, {headers:{'X-User-Id':currentUserId}});
    if (!res.ok) throw new Error('Server offline');
    const items = await res.json();
    await CardDisplayNames.load();

    const list = document.getElementById('items');
    list.innerHTML = "";

    renderDailyPackFeature(items);
    items.sort((a,b)=>Number(b.dailyPackDate===dailyPackToday())-Number(a.dailyPackDate===dailyPackToday()));
    items.forEach(item => {
      if (item.sold) return;

      const li = document.createElement('li');
      if(item.dailyPackDate){
        const today=item.dailyPackDate===dailyPackToday();
        li.classList.add('daily-pack-listing');
        if(today){li.dataset.todaysPack='true';li.tabIndex=-1;}
        const badge=document.createElement('strong');badge.className='daily-pack-badge';
        badge.textContent=today?"TODAY'S DAILY PACK":`Daily pick - ${item.dailyPackDate}`;
        li.append(badge);
      }

      if (item.itemType === 'pack') {
        const packIcon = document.createElement('div');
        packIcon.className = 'opening-pack marketplace-pack-icon';
        packIcon.textContent = 'PACK';
        packIcon.setAttribute('aria-hidden', 'true');
        packIcon.style.setProperty('--pack-color', /^#[0-9a-f]{6}$/i.test(item.packColor || '') ? item.packColor : '#667eea');
        li.appendChild(packIcon);
      } else if (item.imageUrl) {
        const image = document.createElement('img');
        image.className = 'item-image';
        image.src = item.imageUrl;
        image.alt = CardDisplayNames.item(item);
        decorateUpgrade(image, item);
        li.appendChild(window.BenBalCard?.collectibleFace(image, item.upgrade) ?? image);
      }

      const itemInfo = document.createElement('span');
      itemInfo.className = 'item-info';
      const displayName = upgradeCardName(item);
      itemInfo.textContent = item.limitOnePerUser ? `${displayName} (one per user)` : displayName;

      const itemPrice = document.createElement('span');
      itemPrice.className = 'item-price';
      itemPrice.textContent = `${formatCurrency(item.price,item.currency||'footy')} ${item.currencyName || 'Footy'}${item.stock > 1 ? ` · ${item.stock} left` : ''}${item.perUserLimit ? ` · max ${item.perUserLimit}/user` : ''}`;

      if(item.vipDiscountPercent>0) {
        const deal=document.createElement('span');deal.className='market-vip-deal';
        deal.textContent=`VIP ${item.vipDiscountPercent}% off: ${formatCurrency(item.vipPrice,item.currency||'footy')} ${item.currencyName||'Footy'}${item.vipDiscountApplied?' - applied to your purchase':' - with active VIP'}`;
        itemPrice.prepend(document.createTextNode('Regular price: '));itemPrice.append(document.createElement('br'),deal);
      }
      if(Number.isFinite(item.payablePrice)&&item.payablePrice<item.price){
        const payable=document.createElement('strong');payable.className='market-payable';payable.textContent=`You pay ${formatCurrency(item.payablePrice,item.currency||'footy')} ${item.currencyName||'Footy'}`;itemPrice.append(document.createElement('br'),payable);
      }
      const isOwner = String(item.sellerId) === String(currentUserId);

      const btn = document.createElement('button');

      if (isOwner) {
        btn.textContent = "Delete";
        btn.className = "btn btn-danger";

        btn.onclick = async () => {
          try {
            const res = await fetch(`${API_URL}/delete-item`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
              body: JSON.stringify({
                itemId: item.id,
                userId: currentUserId
              })
            });

            if (!res.ok) {
              const msg = await res.text();
              alert(msg);
            } else {
              alert("✅ Item deleted!");
            }

            loadItems();
          } catch (error) {
            console.error('Delete error:', error);
            alert("🔒 Market is closed. The marketplace server is currently offline.");
            isServerOnline = false;
            showMarketClosed();
          }
        };

      } else {
        btn.textContent = "Buy";
        btn.className = "btn btn-success";

        btn.onclick = async () => {
          if (pendingPurchases.has(item.id)) return;
          pendingPurchases.add(item.id);
          btn.disabled = true;
          try {
            const res = await fetch(`${API_URL}/buy`, {
              method: 'POST',
              headers: resourceHeaders(),
              body: JSON.stringify({
                itemId: item.id,
                buyerId: currentUserId,
                expectedPrice: item.payablePrice
              })
            });

            if (!res.ok) {
              const msg = await res.text();
              alert(msg);
            } else {
              alert("✅ Purchase successful!");
            }

            loadItems();
            loadInventory();
            updateBalance();
          } catch (error) {
            console.error('Buy error:', error);
            alert("🔒 Market is closed. The marketplace server is currently offline.");
            isServerOnline = false;
            showMarketClosed();
          } finally {
            pendingPurchases.delete(item.id);
            btn.disabled = false;
          }
        };
      }

      li.appendChild(itemInfo);
      li.appendChild(itemPrice);
      li.appendChild(btn);
      list.appendChild(li);
    });
  } catch (error) {
    console.error('Error loading items:', error);
    isServerOnline = false;
    showMarketClosed('Could not load marketplace items. Please refresh or try again later.');
  }
}

/* ------------------ ADD ITEM (Original for direct listings) ------------------ */
async function addItem() {
  if (!isServerOnline) {
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    return;
  }
  
  const name = document.getElementById('itemName').value.trim();
  const price = Number(document.getElementById('itemPrice').value);

  if (!name || !price) {
    alert("Enter valid item name and price");
    return;
  }

  try {
    const res = await fetch(`${API_URL}/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name,
        price,
        sellerId: currentUserId
      })
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg);
    } else {
      alert("✅ Item listed!");
      document.getElementById('itemName').value = '';
      document.getElementById('itemPrice').value = '';
    }

    loadItems();
  } catch (error) {
    console.error('Add item error:', error);
    isServerOnline = false;
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    showMarketClosed();
  }
}

async function updateItemImage() {
  const itemId = document.getElementById('adminItemId').value.trim();
  const imageUrl = document.getElementById('adminImageUrl').value.trim();

  if (!itemId) {
    alert('Enter the item ID');
    return;
  }

  try {
    const res = await fetch(`${API_URL}/items/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': currentUserId
      },
      body: JSON.stringify({ itemId, imageUrl })
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg);
    } else {
      alert('✅ Image updated');
      document.getElementById('adminImageUrl').value = '';
      document.getElementById('adminItemId').value = '';
      loadItems();
      loadInventory();
    }
  } catch (error) {
    console.error('Admin update image error:', error);
    alert('Could not update image');
  }
}

async function clearItemImage() {
  const itemId = document.getElementById('adminItemId').value.trim();

  if (!itemId) {
    alert('Enter the item ID');
    return;
  }

  try {
    const res = await fetch(`${API_URL}/items/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': currentUserId
      },
      body: JSON.stringify({ itemId, imageUrl: '' })
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg);
    } else {
      alert('✅ Image removed');
      document.getElementById('adminImageUrl').value = '';
      document.getElementById('adminItemId').value = '';
      loadItems();
      loadInventory();
    }
  } catch (error) {
    console.error('Admin clear image error:', error);
    alert('Could not remove image');
  }
}

/* ------------------ LISTING MODAL FUNCTIONS ------------------ */
async function openListingModal() {
  if (!isServerOnline) {
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    return;
  }

  const modal = document.getElementById('listingModal');
  modal.style.display = 'flex';

  try {
    const res = await fetch(`${API_URL}/inventory`, {
      headers: {
        'X-User-Id': currentUserId
      }
    });
    
    if (!res.ok) throw new Error('Server offline');

    const inventoryItems = await res.json();
    await CardDisplayNames.load();
    const list = document.getElementById('inventoryForListing');
    list.innerHTML = '';

    if (inventoryItems.length === 0) {
      list.innerHTML = `<li style="background:#fff4e8; border-left-color:#ffb74d;">Inventory empty</li>`;
      return;
    }

    inventoryItems.forEach(item => {
      const li = document.createElement('li');
      li.style.cursor = 'pointer';
      li.onclick = () => selectItemForListing(item, li);

      if (item.imageUrl) {
        const image = document.createElement('img');
        image.className = 'item-image';
        image.src = item.imageUrl;
        image.alt = CardDisplayNames.item(item);
        decorateUpgrade(image, item);
        li.appendChild(window.BenBalCard?.collectibleFace(image, item.upgrade) ?? image);
      }

      const itemInfo = document.createElement('span');
      itemInfo.className = 'item-info';
      itemInfo.textContent = CardDisplayNames.item(item);

      const details = document.createElement('span');
      details.className = 'item-price';
      details.textContent = `Purchased ${formatDate(item.purchasedAt)}`;

      li.appendChild(itemInfo);
      li.appendChild(details);
      list.appendChild(li);
    });
  } catch (error) {
    console.error('Error loading inventory for listing:', error);
    alert('Error loading inventory');
  }
}

function closeListingModal() {
  const modal = document.getElementById('listingModal');
  modal.style.display = 'none';
}

function selectItemForListing(item, liElement) {
  selectedItemForListing = item;

  // Update selected visual feedback
  const allItems = document.getElementById('inventoryForListing').querySelectorAll('li');
  allItems.forEach(li => li.classList.remove('selected'));
  liElement.classList.add('selected');

  // Show selected item in the form
  const display = document.getElementById('selectedItemDisplay');
  const nameElement = document.getElementById('selectedItemName');
  display.style.display = 'block';
  nameElement.textContent = CardDisplayNames.item(item);

  // Close the modal
  closeListingModal();
  
  // Focus on price input
  setTimeout(() => {
    document.getElementById('itemPrice').focus();
  }, 100);
}

async function listSelectedItem() {
  if (!isServerOnline) {
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    return;
  }

  if (!selectedItemForListing) {
    alert('Please select an item from your inventory');
    return;
  }

  const price = Number(document.getElementById('itemPrice').value);

  if (!price || price <= 0) {
    alert('Enter a valid price');
    return;
  }

  try {
    const res = await fetch(`${API_URL}/items`, {
      method: 'POST',
      headers: resourceHeaders(),
      body: JSON.stringify({
        currency: document.getElementById('itemCurrency').value,
        name: selectedItemForListing.name,
        price,
        sellerId: currentUserId,
        sourceItemId: selectedItemForListing.id,
        imageUrl: selectedItemForListing.imageUrl || null
      })
    });

    if (!res.ok) {
      const msg = await res.text();
      alert(msg);
    } else {
      alert("✅ Item listed!");
      document.getElementById('itemPrice').value = '';
      if (document.getElementById('limitOnePerUser')) document.getElementById('limitOnePerUser').checked = false;
      document.getElementById('selectedItemDisplay').style.display = 'none';
      selectedItemForListing = null;
    }

    loadItems();
  } catch (error) {
    console.error('Add item error:', error);
    isServerOnline = false;
    alert("🔒 Market is closed. The marketplace server is currently offline. Please try again later.");
    showMarketClosed();
  }
}

/* ------------------ INVENTORY ------------------ */
let inventoryHideDuplicates = false;
let inventoryCountMode = 'total', inventoryCounterItems = null, inventoryCardCatalog = null, inventoryCatalogAt = 0, inventoryCatalogPending = null;
try { inventoryHideDuplicates = localStorage.getItem(`inventory-hide-duplicates:${currentUserId}`) === 'true'; } catch {}
try { if (localStorage.getItem(`inventory-count-mode:${currentUserId}`) === 'collection') inventoryCountMode = 'collection'; } catch {}
function inventoryCardIdentity(item) {
  if (item.itemType && item.itemType !== 'card') return '';
  if (item.upgrade?.variantId) return item.upgrade.variantId;
  let filename = '';
  try { filename = item.imageUrl ? decodeURIComponent(new URL(item.imageUrl, location.href).pathname.split('/').pop()) : ''; } catch {}
  return filename || String(item.cardId || item.name || '').trim();
}
function renderInventoryCardCount() {
  const output = document.getElementById('inventoryCardCount'), select = document.getElementById('inventoryCountMode');
  if (!output) return;
  if (select) select.value = inventoryCountMode;
  const identity = inventoryCountMode === 'collection' ? CardIdentity.ownedBaseId : inventoryCardIdentity;
  const cards = inventoryCounterItems?.map(identity).filter(Boolean);
  output.textContent = !cards ? '\u2014' : inventoryCountMode === 'total' ? String(cards.length) : `${new Set(cards).size} / ${inventoryCardCatalog ? inventoryCardCatalog.size : '\u2014'}`;
  output.title = inventoryCountMode === 'total' ? 'Owned cards, including duplicates. Packs are excluded.' : 'Unique owned cards / all collectible cards. Search and Hide duplicates do not change this count.';
}
async function refreshInventoryCardCount() {
  renderInventoryCardCount();
  if (inventoryCountMode !== 'collection' || inventoryCardCatalog && Date.now() - inventoryCatalogAt < 60000) return;
  try {
    if (!inventoryCatalogPending) inventoryCatalogPending = fetch(`${API_URL}/card-images`).then(async response => {
      if (!response.ok) throw Error('Could not load collectible card catalog.');
      const files = await response.json();
      if (!Array.isArray(files)) throw Error('Invalid card catalog.');
      inventoryCardCatalog = new Set(files.map(file => CardIdentity.ownedBaseId({ imageUrl: file })).filter(Boolean));
      inventoryCatalogAt = Date.now();
    }).finally(() => { inventoryCatalogPending = null; });
    await inventoryCatalogPending;
  } catch { /* Keep the owned count visible; an unavailable catalog shows a dash. */ }
  renderInventoryCardCount();
}
function changeInventoryCountMode(mode) {
  inventoryCountMode = mode === 'collection' ? 'collection' : 'total';
  try { localStorage.setItem(`inventory-count-mode:${currentUserId}`, inventoryCountMode); } catch {}
  refreshInventoryCardCount();
}
function applyInventoryDuplicates() {
  const seen = new Set();
  document.querySelectorAll('#inventoryItems > li').forEach(row => {
    const key = row.dataset.inventoryCardKey;
    row.hidden = !!(inventoryHideDuplicates && key && seen.has(key));
    if (key) seen.add(key);
  });
  const button = document.getElementById('inventoryDuplicatesToggle');
  if (button) {
    button.textContent = inventoryHideDuplicates ? 'Show duplicates' : 'Hide duplicates';
    button.setAttribute('aria-pressed', String(inventoryHideDuplicates));
  }
  // Reapply the existing search count after changing visibility, without a fetch.
  document.getElementById('studioFilter-inventoryItems')?.dispatchEvent(new Event('input'));
}
function toggleInventoryDuplicates() {
  inventoryHideDuplicates = !inventoryHideDuplicates;
  try { localStorage.setItem(`inventory-hide-duplicates:${currentUserId}`, String(inventoryHideDuplicates)); } catch {}
  applyInventoryDuplicates();
}
function updateInventorySellModeButton() {
  const sellModeButton = document.getElementById('inventorySellModeToggle');
  if (!sellModeButton) return;
  sellModeButton.textContent = `Sell Mode: ${inventorySellMode ? 'On' : 'Off'}`;
  sellModeButton.classList.toggle('btn-warning', !inventorySellMode);
  sellModeButton.classList.toggle('btn-success', inventorySellMode);
}

function toggleInventorySellMode() {
  inventorySellMode = !inventorySellMode;
  updateInventorySellModeButton();
  loadInventory();
}

async function loadInventory() {
  if (!isServerOnline) return;

  try {
    const [inventoryRes, tiersRes] = await Promise.all([
      fetch(`${API_URL}/inventory`, {
        headers: { 'X-User-Id': currentUserId }
      }),
      fetch(`${API_URL}/ascend-tier-config`, {
        headers: { 'X-User-Id': currentUserId }
      })
    ]);
    if (!inventoryRes.ok) throw new Error('Server offline');
    if (!tiersRes.ok) throw new Error('Could not load tier prices');

    const inventoryItems = await inventoryRes.json();
    await CardDisplayNames.load();
    const tiers = await tiersRes.json();
    inventoryCounterItems = inventoryItems;
    window.UpgraderWorkshop?.refresh();
    refreshInventoryCardCount();
    inventoryPacks=inventoryItems.filter(item=>item.itemType==='pack'&&!item.listedForSale);
    inventoryPackTiers=Array.isArray(tiers)?tiers:[];
    inventoryPackState='loaded';
    updatePackOpenAll();
    renderInventoryPacks();
    const sellPriceByCard = {};

    (Array.isArray(tiers) ? tiers : []).forEach(tier => {
      (tier.cards || []).forEach(fileName => {
        const normalized = String(fileName).split('/').pop();
        const price = Number(tier.sellPrice);
        if (normalized && Number.isFinite(price) && price > 0) {
          sellPriceByCard[normalized] = price;
        }
      });
    });

    const list = document.getElementById('inventoryItems');
    list.innerHTML = '';

    const collectionItems=inventoryItems.filter(item=>item.itemType!=='pack');
    if (collectionItems.length === 0) {
      list.innerHTML = `<li style="background:#fff4e8; border-left-color:#ffb74d;">Inventory empty</li>`;
      updateInventorySellModeButton();
      return;
    }

    collectionItems.forEach(item => {
      const li = document.createElement('li');
      li.dataset.inventoryCardKey = inventoryCardIdentity(item);
      if (item.imageUrl) {
        const image = document.createElement('img');
        image.className = 'item-image';
        image.src = item.imageUrl;
        image.alt = CardDisplayNames.item(item) || 'Inventory item';
        decorateUpgrade(image, item);
        li.appendChild(window.BenBalCard?.collectibleFace(image, item.upgrade) ?? image);
      } else {
        // Fallback: small placeholder box to keep layout consistent
        const placeholder = document.createElement('div');
        placeholder.style.width = '100px';
        placeholder.style.height = '100px';
        placeholder.style.background = '#f0f0f0';
        placeholder.style.borderRadius = '8px';
        li.appendChild(placeholder);
      }

      const cardKey = item.imageUrl ? item.imageUrl.split('/').pop() : '';
      const sellPrice = cardKey ? Number(sellPriceByCard[cardKey]) : 0;
      if (inventorySellMode && sellPrice > 0) {
        const sellButton = document.createElement('button');
        sellButton.className = 'btn btn-warning';
        sellButton.textContent = `Sell: ${sellPrice}`;
        sellButton.onclick = async () => {
          const confirmed = window.confirm(`Sell this card back to its tier for ${sellPrice} Footy?`);
          if (!confirmed) return;
          try {
            const res = await fetch(`${API_URL}/sell-tier-card`, {
              method: 'POST',
              headers: resourceHeaders(),
              body: JSON.stringify({ itemId: item.id })
            });
            if (!res.ok) return alert(await res.text());
            const result = await res.json();
            alert(`✅ Sold for ${result.amount} Footy`);
            loadInventory();
            updateBalance();
          } catch (error) {
            console.error('Sell card error:', error);
            alert('Could not sell this card right now.');
          }
        };
        li.appendChild(sellButton);
      }

      list.appendChild(li);
    });

    applyInventoryDuplicates();
    updateInventorySellModeButton();
  } catch (error) {
    console.error('Error loading inventory:', error);
    inventoryPackState='error';
    renderInventoryPacks();
    const list = document.getElementById('inventoryItems');
    list.innerHTML = `
      <li style="background:#fff4e8; border-left-color:#ffb74d;">
        Could not load inventory right now. Please switch back to Marketplace or try again later.
      </li>
    `;
    updateInventorySellModeButton();
  }
}

function upgradeCardName(item) {
  const name = CardDisplayNames.item(item) || 'Collection card';
  return item.upgrade ? name + (item.upgrade.level === 'epic' ? ' — Epic' : ' — Legendary') : name;
}

function decorateUpgrade(image, item) {
  if (!item.upgrade) return;
  image.alt = upgradeCardName(item);
  image.dataset.upgrade = item.upgrade.level;
  image.upgrade = item.upgrade;
}

function getCardKeyFromItem(item) {
  if (!item) return '';
  if (item.imageUrl) {
    const basename = item.imageUrl.split('/').pop();
    return basename || '';
  }
  return String(item.name || '').trim();
}

function getCardGroupKey(item) {
  const fileName = getCardKeyFromItem(item);
  if (!fileName) return '';

  if (typeof window !== 'undefined' && window.AscendUtils && typeof window.AscendUtils.canonicalizeCardKey === 'function') {
    const canonical = window.AscendUtils.canonicalizeCardKey(fileName);
    if (canonical) return canonical;
  }

  return fileName;
}

async function openAscendMenu() {
  const modal = document.getElementById('ascendModal');
  if (modal.open) return;
  const list = document.getElementById('ascendOptions');
  const help = document.getElementById('ascendHelp');
  const status = document.getElementById('ascendStatus');
  const back = document.getElementById('ascendBack');
  const submit = document.getElementById('ascendSpend');
  list.replaceChildren();
  help.textContent = 'Loading your cards…';
  status.textContent = '';
  back.hidden = submit.hidden = true;
  modal.showModal();
  const loadingMessage = document.createElement('span');
  list.append(loadingMessage);

  try {
    const [inventoryRes, tiersRes] = await Promise.all([
      fetch(API_URL + '/inventory?ascension=1', { headers: { 'X-User-Id': currentUserId } }),
      fetch(API_URL + '/ascend-tier-config', { headers: { 'X-User-Id': currentUserId } }),
      CardDisplayNames.load()
    ]);
    if (!inventoryRes.ok || !tiersRes.ok) throw Error('Could not load your Ascension cards.');
    const [inventory, tiers] = await Promise.all([inventoryRes.json(), tiersRes.json()]);
    if (!modal.open || !loadingMessage.isConnected) return;

    const groups = new Map();
    for (const item of inventory) {
      if (!Number.isFinite(item.effectiveness)) continue;
      const key = decodeURIComponent(new URL(item.imageUrl, location.origin).pathname.split('/').pop());
      const copies = groups.get(key) || [];
      copies.push(item);
      groups.set(key, copies);
    }

    function showCards() {
      list.replaceChildren();
      help.textContent = 'Choose a card, then select which three copies to spend for a pack from the next tier.';
      status.textContent = '';
      back.hidden = submit.hidden = true;
      for (const [key, copies] of groups) {
        const tierIndex = tiers.findIndex(tier => (tier.cards || []).includes(key));
        const nextTier = tierIndex >= 0 && tiers[tierIndex + 1];
        if (copies.length < 3 || !nextTier?.packs?.length) continue;
        const name = CardDisplayNames.name(key, CardDisplayNames.item(copies[0]));
        const tile = ascendCardTile(copies[0], name, copies.length + ' copies · ' + nextTier.name + ' pack');
        tile.onclick = () => showCopies(key, name, copies, nextTier.name);
        list.append(tile);
      }
      if (!list.childElementCount) help.textContent = 'You need three available Normal copies of one card with a next-tier pack.';
      list.querySelector('button')?.focus();
    }

    function showCopies(key, name, copies, nextTier) {
      list.replaceChildren();
      help.textContent = name + ' · Choose three copies to spend for a ' + nextTier + ' pack. Unselected copies keep their Upgrade Effectiveness.';
      status.textContent = '';
      back.hidden = submit.hidden = false;
      back.disabled = false;
      submit.disabled = true;
      submit.textContent = 'Spend 3 copies and ascend';
      back.onclick = showCards;
      const selected = new Set();
      const tiles = new Map();
      const ordered = [...copies].sort((a, b) => a.effectiveness - b.effectiveness || a.id.localeCompare(b.id));
      ordered.forEach(item => {
        const tile = ascendCardTile(item, null, 'Upgrade Effectiveness ' + item.effectiveness + '%');
        const bar = document.createElement('progress');
        bar.max = 100;
        bar.value = item.effectiveness;
        bar.setAttribute('aria-hidden', 'true');
        tile.append(bar);
        tile.setAttribute('aria-pressed', 'false');
        tile.onclick = () => {
          if (selected.has(item.id)) selected.delete(item.id);
          else if (selected.size < 3) selected.add(item.id);
          updateSelection();
        };
        tiles.set(item.id, tile);
        list.append(tile);
      });

      function updateSelection() {
        for (const [id, tile] of tiles) {
          const spending = selected.has(id);
          tile.setAttribute('aria-pressed', String(spending));
          tile.disabled = selected.size === 3 && !spending;
        }
        status.textContent = selected.size === 3
          ? '3 copies to spend · ' + (copies.length - selected.size) + ' to keep'
          : selected.size + ' of 3 selected to spend';
        submit.disabled = selected.size !== 3;
      }

      updateSelection();
      submit.onclick = async () => {
        if (modal.dataset.saving || selected.size !== 3) return;
        const itemIds = [...selected];
        const artwork = itemIds.map(id => tiles.get(id).querySelector('img').src);
        modal.dataset.saving = 'true';
        back.disabled = submit.disabled = true;
        for (const tile of tiles.values()) tile.disabled = true;
        status.textContent = 'Ascending…';
        try {
          const res = await fetch(API_URL + '/ascend', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
            body: JSON.stringify({ cardKey: key, itemIds })
          });
          if (!res.ok) throw Error(await res.text() || 'Could not ascend these copies.');
          const result = await res.json();
          list.replaceChildren();
          help.textContent = 'Received ' + result.packName + '.';
          status.textContent = '';
          back.hidden = submit.hidden = true;
          modal.querySelector('.ascend-modal-header button')?.focus();
          loadInventory();
          window.AscensionFusion?.play(modal, artwork, result).catch(() => {});
        } catch (error) {
          back.disabled = false;
          updateSelection();
          status.textContent = error.message;
        } finally {
          delete modal.dataset.saving;
        }
      };
      list.querySelector('button')?.focus();
    }

    showCards();
  } catch (error) {
    if (!loadingMessage.isConnected) return;
    list.replaceChildren();
    help.textContent = error.message;
  }
}

function ascendCardTile(item, title, description) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'ascend-option';
  const image = document.createElement('img');
  image.src = item.imageUrl;
  image.alt = '';
  image.loading = 'lazy';
  tile.append(image);
  if (title) {
    const heading = document.createElement('strong');
    heading.textContent = title;
    tile.append(heading);
  }
  const details = document.createElement('span');
  details.textContent = description;
  tile.append(details);
  return tile;
}

function closeAscendModal() {
  const modal = document.getElementById('ascendModal');
  if (!modal.dataset.saving) modal.close();
}

/* ------------------ INIT ------------------ */
checkServerStatus();
loadUsers();
loadItems();
// Inventory loads only when the tab is selected, to avoid closing the market from inventory fetch issues

let gemConverterData = null;
let gemInventory = [];
let gemSelection = new Set();
let gemBusy = false;
let gemLoading = false;

let adminGemGrantBusy = false;
async function loadAdminGemOptions() {
  const button = document.getElementById('adminGrantGemButton');
  const select = document.getElementById('adminGrantGem');
  button.disabled = true;
  try {
    const response = await fetch(`${API_URL}/gem-converter`, { headers: { 'X-User-Id': currentUserId } });
    if (!response.ok) throw new Error(await response.text());
    const data = await response.json();
    select.replaceChildren();
    for (const recipe of data.recipes) {
      const option = document.createElement('option');
      option.value = recipe.tierId;
      option.textContent = `${recipe.gemName} - ${recipe.tierName}`;
      select.appendChild(option);
    }
    button.disabled = adminGemGrantBusy || !data.recipes.length;
  } catch (error) {
    document.getElementById('adminGrantGemStatus').textContent = error.message;
  }
}

async function grantGemsToPlayer() {
  if (adminGemGrantBusy) return;
  const userSelect = document.getElementById('grantResourceUser');
  const userId = userSelect.value;
  const playerName = userSelect.selectedOptions[0]?.textContent || 'player';
  const tierId = document.getElementById('adminGrantGem').value;
  const quantity = Number(document.getElementById('adminGrantGemQuantity').value);
  const status = document.getElementById('adminGrantGemStatus');
  if (!userId || !tierId || !Number.isSafeInteger(quantity) || quantity <= 0) {
    status.textContent = 'Choose a player, gem and positive whole quantity.';
    return;
  }
  adminGemGrantBusy = true;
  document.getElementById('adminGrantGemButton').disabled = true;
  status.textContent = 'Granting gems...';
  try {
    const response = await fetch(`${API_URL}/grant-gems`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({ userId, tierId, quantity })
    });
    if (!response.ok) throw new Error(await response.text());
    const result = await response.json();
    status.textContent = `Granted ${result.quantity} ${result.gemName} to ${playerName}. New total: ${result.total}.`;
    if (userId === currentUserId && document.getElementById('gemConverter').open) await loadGemConverter();
  } catch (error) {
    status.textContent = error.message || 'Could not grant gems';
  } finally {
    adminGemGrantBusy = false;
    document.getElementById('adminGrantGemButton').disabled = false;
  }
}

function gemIcon(key) {
  const colors = { bronze: '#ef4266', 'rare-bronze': '#ab3457', silver: '#adcdea', 'rare-silver': '#71e3d1', gold: '#ffbe35', 'rare-gold': '#28cb8d', platinum: '#4487ff', lightning: '#bb75ff', ultra: '#d2f6ff' };
  const icon = document.createElement('span');
  icon.className = 'gem-icon';
  icon.style.setProperty('--gem-color', window.GemColors.color(key));
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<svg viewBox="0 0 64 64" fill="none"><path d="M18 7h28l13 19-27 33L5 26Z" fill="currentColor"/><path d="m18 7 6 19H5Zm28 0-6 19h19Z" fill="#fff" opacity=".35"/><path d="M18 7h28L32 26Z" fill="#fff" opacity=".65"/><path d="M5 26h19l8 33Z" fill="#000" opacity=".2"/><path d="M24 26h16l-8 33Z" fill="#fff" opacity=".25"/><path d="m46 7 13 19-27 33 8-33Z" fill="#000" opacity=".1"/><path d="M18 7h28l13 19-27 33L5 26Z" stroke="#fff" stroke-opacity=".5" stroke-width="1.5"/></svg>';
  return icon;
}

async function loadGemConverter() {
  if (gemBusy || gemLoading) return;
  gemLoading = true;
  document.getElementById('gemStart').disabled = true;
  document.getElementById('gemUpgrade').disabled = true;
  document.getElementById('gemRecipe').disabled = true;
  const status = document.getElementById('gemStatus');
  status.textContent = 'Loading converter...';
  try {
    const responses = await Promise.all([
      fetch(`${API_URL}/gem-converter`, { headers: { 'X-User-Id': currentUserId } }),
      fetch(`${API_URL}/inventory`, { headers: { 'X-User-Id': currentUserId } })
    ]);
    for (const response of responses) if (!response.ok) throw new Error(await response.text());
    [gemConverterData, gemInventory] = await Promise.all(responses.map(response => response.json()));
    gemInventory = gemInventory.filter(item => !item.upgrade);
    const select = document.getElementById('gemRecipe');
    const previous = select.value;
    select.replaceChildren();
    for (const recipe of gemConverterData.recipes) {
      if (!recipe.unlocked) continue;
      const option = document.createElement('option');
      option.value = recipe.tierId;
      option.textContent = `${recipe.gemName} - ${recipe.tierName}${recipe.unlocked ? '' : ' (Locked)'}${recipe.costs ? '' : ' (Unavailable)'}`;
      option.disabled = !recipe.unlocked || !recipe.costs;
      select.appendChild(option);
    }
    const available = gemConverterData.recipes.filter(recipe => recipe.unlocked && recipe.costs);
    select.value = available.find(recipe => recipe.tierId === previous)?.tierId || available[0]?.tierId || '';
    renderGemWallet();
    status.textContent = available.length ? '' : 'No unlocked tiers have sell prices configured yet.';
    gemLoading = false;
    selectGemRecipe();
  } catch (error) {
    gemConverterData = null;
    document.getElementById('gemCards').replaceChildren();
    status.textContent = error.message || 'Could not load converter';
  } finally {
    gemLoading = false;
  }
}

function renderGemWallet() {
  const wallet = document.getElementById('gemBalances');
  wallet.replaceChildren();
  const recipes = gemConverterData.recipes.filter(recipe => recipe.unlocked || Number(gemConverterData.gems[recipe.gemKey]) > 0);
  for (const recipe of recipes) {
    const tile = document.createElement('div');
    tile.className = `gem-balance-tile${recipe.unlocked ? '' : ' is-locked'}`;
    const count = document.createElement('strong');
    count.textContent = Number(gemConverterData.gems[recipe.gemKey] || 0).toLocaleString(undefined,{maximumFractionDigits:0});
    const name = document.createElement('span');
    name.textContent = recipe.gemName;
    const state = document.createElement('small');
    state.textContent = recipe.unlocked ? recipe.tierName : 'Converter locked';
    tile.append(gemIcon(recipe.gemKey), count, name, state);
    wallet.appendChild(tile);
  }
}

function renderGemUpgrade() {
  const upgrade = gemConverterData?.nextUpgrade;
  document.getElementById('gemLevel').textContent = `Level ${(gemConverterData?.level || 0) + 1}`;
  const button = document.getElementById('gemUpgrade');
  const available = upgrade ? Number(gemConverterData.gems[upgrade.payment.gemKey] || 0) : 0;
  document.getElementById('gemUpgradeInfo').textContent = upgrade
    ? `Unlock ${upgrade.unlockAll ? 'all remaining gem tiers' : `${upgrade.tierName} / ${upgrade.gemName}`}. Adds +1 Ruby to two- and three-card Ruby conversions. Costs 50 ${upgrade.payment.gemName} (you have ${available}).`
    : 'Maximum level reached. All gem tiers unlocked.';
  button.textContent = upgrade ? `Upgrade - 50 ${upgrade.payment.gemName}` : 'Fully upgraded';
  button.disabled = gemBusy || gemLoading || !upgrade || available < 50;
}

function selectGemRecipe() {
  gemSelection.clear();
  renderGemCards();
}

function renderGemCards() {
  const recipe = gemConverterData?.recipes.find(entry => entry.tierId === document.getElementById('gemRecipe').value);
  const container = document.getElementById('gemCards');
  container.replaceChildren();
  const eligible = recipe?.unlocked && recipe.costs ? gemInventory.filter(item => (!item.itemType || item.itemType === 'card') &&
    !item.listedForSale && recipe.cards.some(card => String(card).split(/[\\/]/).pop() === getCardKeyFromItem(item))) : [];
  for (const item of eligible) {
    const label = document.createElement('label');
    label.className = 'gem-card';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = gemSelection.has(item.id);
    checkbox.disabled = gemBusy || gemLoading || (!checkbox.checked && gemSelection.size >= 3);
    checkbox.onchange = () => {
      if (checkbox.checked) gemSelection.add(item.id);
      else gemSelection.delete(item.id);
      renderGemCards();
    };
    label.appendChild(checkbox);
    if (item.imageUrl) {
      const img = document.createElement('img');
      img.src = item.imageUrl;
      img.alt = CardDisplayNames.item(item) || 'Card';
      label.appendChild(img);
    }
    const name = document.createElement('span');
    name.textContent = CardDisplayNames.item(item) || 'Card';
    label.appendChild(name);
    container.appendChild(label);
  }
  if (!eligible.length) container.textContent = 'No available cards for this gem.';
  const count = gemSelection.size;
  const cost = count && recipe?.costs ? recipe.costs[count - 1] : 0;
  document.getElementById('gemQuote').textContent = `${count}/3 cards loaded / ${count ? (recipe?.rewards?.[count-1] ?? [0,3,7,12][count]) : 0} gems / ${formatCurrency(cost)} Footy (balance: ${gemConverterData?.balance || 0})`;
  document.getElementById('gemStart').disabled = gemBusy || gemLoading || !count || !recipe?.unlocked || !recipe?.costs || cost > gemConverterData.balance;
  document.getElementById('gemStart').textContent = gemBusy ? 'Working...' : `Start converter - ${formatCurrency(cost)} Footy`;
  document.getElementById('gemRecipe').disabled = gemBusy || gemLoading;
  renderGemUpgrade();
  const slots = document.getElementById('gemSlots');
  slots.replaceChildren();
  const selected = [...gemSelection];
  for (let i = 0; i < 3; i++) {
    const slot = document.createElement('div');
    slot.className = 'gem-slot';
    const item = gemInventory.find(card => card.id === selected[i]);
    if (item?.imageUrl) {
      const img = document.createElement('img');
      img.src = item.imageUrl;
      img.alt = CardDisplayNames.item(item) || 'Loaded card';
      slot.appendChild(img);
    } else slot.textContent = item ? 'Card' : '+';
    slots.appendChild(slot);
  }
  if (!gemBusy) {
    document.getElementById('gemMachineOutput').replaceChildren(gemIcon(recipe?.gemKey));
    document.getElementById('gemMachineLabel').textContent = count ? `Ready to create ${[0, 3, 7, 12][count]} ${recipe.gemName} gems` : 'Load cards to power the converter';
  }
}

async function startGemConverter() {
  if (gemBusy || gemLoading || !gemSelection.size) return;
  const tierId = document.getElementById('gemRecipe').value;
  const itemIds = [...gemSelection];
  gemBusy = true;
  renderGemCards();
  const machine = document.getElementById('gemMachine');
  machine.classList.add('is-converting');
  document.getElementById('gemMachineLabel').textContent = 'Converting cards into gems...';
  document.getElementById('gemStatus').textContent = '';
  const startedAt = Date.now();
  let message;
  try {
    const response = await fetch(`${API_URL}/gem-converter`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({ tierId, itemIds })
    });
    if (!response.ok) throw new Error(await response.text());
    const result = await response.json();
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 1400 - (Date.now() - startedAt))));
    machine.classList.remove('is-converting');
    machine.classList.add('is-complete');
    document.getElementById('gemMachineLabel').textContent = `+${result.reward} ${result.gemName}!`;
    await new Promise(resolve => setTimeout(resolve, 900));
    message = `Created ${result.reward} ${result.gemName} gems for ${formatCurrency(result.cost)} Footy. ${itemIds.length} cards consumed.${result.vipBonus ? " VIP bonus: +1 gem!" : ""}${result.amuletBonus ? ` Amulet bonus: +${result.amuletBonus} gems!` : ""}`;
  } catch (error) {
    message = error.message || 'Conversion could not be confirmed. Refresh your inventory before trying again.';
  } finally {
    machine.classList.remove('is-converting', 'is-complete');
    gemBusy = false;
    gemSelection.clear();
    await Promise.all([loadGemConverter(), loadInventory(), updateBalance()]);
    document.getElementById('gemStatus').textContent = message;
  }
}

async function upgradeGemConverter() {
  if (gemBusy || gemLoading || !gemConverterData?.nextUpgrade) return;
  const upgrade = gemConverterData.nextUpgrade;
  gemBusy = true;
  renderGemCards();
  document.getElementById('gemStatus').textContent = 'Upgrading converter...';
  let message;
  try {
    const response = await fetch(`${API_URL}/gem-converter/upgrade`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': currentUserId },
      body: JSON.stringify({ tierId: upgrade.tierId })
    });
    if (!response.ok) throw new Error(await response.text());
    message = upgrade.unlockAll ? 'All remaining gem tiers unlocked!' : `${upgrade.gemName} unlocked! Your converter can now use ${upgrade.tierName} cards.`;
  } catch (error) {
    message = error.message || 'Could not upgrade converter';
  } finally {
    gemBusy = false;
    await loadGemConverter();
    document.getElementById('gemStatus').textContent = message;
  }
}

let adminTokenGrantBusy=false;
async function loadAdminBrawlTokenOptions(){
 const button=document.getElementById('adminGrantTokenButton'),select=document.getElementById('adminGrantToken');button.disabled=true;
 try{const r=await fetch(`${API_URL}/api/brawl/admin/tokens`,{headers:resourceHeaders()});if(!r.ok)throw Error(await r.text());const data=await r.json();select.replaceChildren();for(const species of data.species){const option=document.createElement('option');option.value=species.id;option.textContent=species.name;select.append(option);}button.disabled=adminTokenGrantBusy||!select.options.length;}
 catch(e){document.getElementById('adminGrantTokenStatus').textContent=e.message;}
}
async function grantBrawlTokensToPlayer(){
 if(adminTokenGrantBusy)return;
 const player=document.getElementById('grantResourceUser'),species=document.getElementById('adminGrantToken').value,quantity=Number(document.getElementById('adminGrantTokenQuantity').value),status=document.getElementById('adminGrantTokenStatus'),button=document.getElementById('adminGrantTokenButton');
 if(!player.value||!species||!Number.isSafeInteger(quantity)||quantity<=0){status.textContent='Choose a player, token type and positive whole quantity.';return;}
 adminTokenGrantBusy=true;button.disabled=true;status.textContent='Granting tokens...';
 try{const r=await fetch(`${API_URL}/api/brawl/admin/tokens`,{method:'POST',headers:resourceHeaders(),body:JSON.stringify({userId:player.value,species,quantity})});if(!r.ok)throw Error(await r.text());const result=await r.json();status.textContent=`Granted ${result.quantity} ${result.species} tokens to ${player.selectedOptions[0].textContent}. New total: ${result.total}.`;}
 catch(e){status.textContent=e.message||'Could not grant tokens.';}finally{adminTokenGrantBusy=false;button.disabled=false;}
}
