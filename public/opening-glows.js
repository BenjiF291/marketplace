(() => {
  const panel = document.getElementById('openingGlowAdmin');
  const body = panel.querySelector('.admin-panel-body');
  let data, pending, updateRewardLabel;
  const kinds = { card: 'Collection card', footy: 'Footy', gem: 'Gem', animal: 'Creature', brawlToken: 'Brawl token',
    upgradeShard: 'Upgrade Shard', upgradeCore: 'Upgrader Core', upgradeToken: 'Upgrader token',
    cardXpPotion: 'XP potion', rubyItem: 'Ruby Shop item', boost: 'Time boost', amulet: 'Amulet', pack: 'Pack' };
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function button(text, callback) {
    const element = node('button', text, 'btn btn-secondary');
    element.type = 'button';
    element.onclick = callback;
    return element;
  }
  function field(text, control) {
    const label = node('label', text);
    label.append(control);
    return label;
  }
  async function request(payload) {
    const result = await fetch(API_URL + '/admin/opening-glows', { headers: resourceHeaders(),
      ...(payload ? { method: 'PUT', body: JSON.stringify(payload) } : {}) });
    const response = await result.json();
    if (!result.ok) throw Error(response.error || 'Could not load opening glows.');
    return response;
  }
  function load(refresh = false) {
    if (data && !refresh) return Promise.resolve(data);
    pending ??= Promise.all([request(), window.CardDisplayNames?.load()]).then(([result]) => {
      data = result;
      updateTierRows();
      return data;
    }).finally(() => { pending = null; });
    return pending;
  }
  async function save(payload) {
    data.config = (await request(payload)).config;
    updateTierRows();
    updateRewardLabel?.();
    return data.config;
  }
  const template = id => data.config.templates[id];
  function swatch(chip, glow) {
    chip.style.background = `linear-gradient(120deg, ${glow.primary}, ${glow.secondary})`;
  }
  const labelFor = reward => reward.kind === 'card'
    ? window.CardDisplayNames?.name(reward.id, reward.name) ?? reward.name : reward.name;

  function updateTierRows() {
    if (!data) return;
    for (const row of document.querySelectorAll('[data-opening-glow-tier]')) {
      const tier = data.tiers.find(tier => tier.id === row.dataset.openingGlowTier);
      const glow = template(data.config.tierAssignments[row.dataset.openingGlowTier] || tier?.inherited || 'default');
      row.querySelector('.opening-glow-chip').title = glow.name;
      swatch(row.querySelector('.opening-glow-chip'), glow);
      row.querySelector('strong').textContent = 'Opening Glow · ' + glow.name;
    }
  }
  function mountTier(container, tier) {
    const row = node('div', undefined, 'opening-glow-actions');
    row.dataset.openingGlowTier = tier.id;
    row.append(node('strong', 'Opening Glow'), node('span', undefined, 'opening-glow-chip'),
      button('Change glow', () => assign('tier', tier.id, tier.name)));
    container.append(row);
    load().then(updateTierRows).catch(() => {
      row.querySelector('strong').textContent = 'Opening Glow unavailable';
    });
  }
  function templateOptions(select, empty) {
    select.replaceChildren(new Option(empty, ''));
    for (const glow of Object.values(data.config.templates).sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name))) {
      select.add(new Option(glow.name, glow.id));
    }
  }
  async function assign(action, key, name, kind) {
    const dialog = node('dialog', undefined, 'opening-glow-dialog');
    const title = node('h3', 'Opening Glow');
    const status = node('p', 'Loading…');
    status.setAttribute('role', 'status');
    dialog.setAttribute('aria-label', 'Opening Glow');
    dialog.append(title, status, button('Close', () => dialog.close()));
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    try {
      await load();
      if (!dialog.open) return;
      const reward = action === 'reward' ? data.rewards.find(entry => entry.kind === kind && entry.id === key) : null;
      if (action === 'reward' && !reward) throw Error('Choose an individual awarded reward. Random pools inherit the glow of the reward drawn.');
      const tier = action === 'tier' ? data.tiers.find(entry => entry.id === key) : null;
      const current = action === 'tier' ? data.config.tierAssignments[key] : data.config.rewardAssignments[reward.key];
      const select = node('select');
      const chip = node('span', undefined, 'opening-glow-chip');
      const inherited = tier ? template(tier.inherited).name : null;
      templateOptions(select, inherited ? 'Inherit ' + inherited : 'Inherit default');
      select.value = current || '';
      const repaint = () => {
        const glow = template(select.value || tier?.inherited || 'default');
        chip.hidden = !select.value && !tier;
        swatch(chip, glow);
      };
      select.onchange = repaint;
      repaint();
      const submit = button('Save glow', async () => {
        submit.disabled = true;
        try {
          await save({ action, key, kind, id: select.value || null });
          status.textContent = 'Opening Glow saved.';
        } catch (error) { status.textContent = error.message; }
        finally { submit.disabled = false; }
      });
      status.textContent = '';
      title.textContent = 'Opening Glow · ' + (reward ? labelFor(reward) : name);
      dialog.insertBefore(field('Glow template', select), status);
      dialog.insertBefore(chip, status);
      dialog.insertBefore(submit, status);
    } catch (error) { status.textContent = error.message; }
  }

  function render(selected) {
    body.replaceChildren();
    const fields = node('div', undefined, 'opening-glow-grid');
    const select = node('select');
    templateOptions(select, 'New glow template');
    const name = node('input');
    name.maxLength = 60;
    const primary = node('input'), secondary = node('input'), intensity = node('input'), priority = node('input');
    primary.type = secondary.type = 'color';
    intensity.type = priority.type = 'number';
    intensity.min = priority.min = 0;
    intensity.max = priority.max = 100;
    const status = node('p');
    status.setAttribute('role', 'status');
    const actions = node('div', undefined, 'opening-glow-actions');
    const chip = node('span', undefined, 'opening-glow-chip');
    const sample = node('div', undefined, 'opening-glow-sample');
    sample.setAttribute('aria-label', 'Live opening glow preview');
    sample.append(window.RewardOpening.cover('Sample pack'));
    const values = () => ({ id: select.value, name: name.value, primary: primary.value, secondary: secondary.value,
      intensity: intensity.valueAsNumber, priority: priority.valueAsNumber });
    const repaint = () => {
      const glow = values();
      swatch(chip, glow);
      sample.style.setProperty('--sample-primary', glow.primary);
      sample.style.setProperty('--sample-secondary', glow.secondary);
      sample.style.setProperty('--sample-strength', (glow.intensity || 0) / 100);
    };
    const loadFields = () => {
      const glow = template(select.value) || { name: '', primary: '#fff4df', secondary: '#c9c6ff', intensity: 75, priority: 0 };
      for (const [input, key] of [[name, 'name'], [primary, 'primary'], [secondary, 'secondary'], [intensity, 'intensity'], [priority, 'priority']]) {
        input.value = glow[key];
      }
      duplicate.disabled = remove.disabled = !select.value;
      status.textContent = '';
      repaint();
    };
    const change = async payload => {
      const previous = Object.keys(data.config.templates);
      for (const control of actions.querySelectorAll('button')) control.disabled = true;
      try {
        const config = await save(payload);
        const added = Object.keys(config.templates).find(id => !previous.includes(id));
        render(added || (payload.action === 'delete' ? '' : payload.id));
        body.querySelector('[role="status"]').textContent = 'Glow templates saved.';
      } catch (error) {
        for (const control of actions.querySelectorAll('button')) control.disabled = false;
        duplicate.disabled = remove.disabled = !select.value;
        status.textContent = error.message;
      }
    };
    const duplicate = button('Duplicate', () => change({ action: 'duplicate', id: select.value }));
    const remove = button('Delete unused template', () => {
      if (window.confirm('Delete this glow template?')) change({ action: 'delete', id: select.value });
    });
    actions.append(chip, button('Save template', () => change({ action: 'save', ...values() })), duplicate, remove,
      button('Preview opening', () => {
        const glow = values();
        if (!Number.isInteger(glow.intensity) || glow.intensity < 0 || glow.intensity > 100) {
          status.textContent = 'Enter a whole intensity from 0 to 100.';
          return;
        }
        window.RewardOpening.play({ name: glow.name.trim() || 'Glow preview', preview: true, admin: true,
          result: { openingGlow: glow, rewards: [{ kind: 'footy', amount: 1 }] } });
      }));
    select.value = selected || '';
    select.onchange = loadFields;
    primary.oninput = secondary.oninput = intensity.oninput = repaint;
    fields.append(field('Glow template', select), field('Name', name), field('Primary colour', primary),
      field('Secondary colour', secondary), field('Intensity %', intensity), field('Priority', priority));
    body.append(fields, sample, actions, status, node('h3', 'Reward glow assignments'));
    loadFields();

    const type = node('select'), search = node('input'), item = node('select');
    search.type = 'search';
    for (const kind of new Set(data.rewards.map(reward => reward.kind))) type.add(new Option(kinds[kind] || kind, kind));
    const changeReward = button('Change Opening Glow', () => {
      const reward = data.rewards.find(entry => entry.key === item.value);
      if (reward) assign('reward', reward.id, undefined, reward.kind);
    });
    const current = node('p');
    const updateReward = () => {
      const reward = data.rewards.find(entry => entry.key === item.value);
      const assigned = reward && data.config.rewardAssignments[reward.key];
      current.textContent = reward ? 'Opening Glow · ' + (assigned ? template(assigned).name : 'Inherit default') : 'No matching rewards.';
    };
    const populate = () => {
      const text = search.value.trim().toLowerCase();
      const choices = data.rewards.filter(reward => reward.kind === type.value &&
        (labelFor(reward).toLowerCase().includes(text) || reward.id.toLowerCase().includes(text)));
      item.replaceChildren(...choices.map(reward => new Option(labelFor(reward), reward.key)));
      changeReward.disabled = !choices.length;
      updateReward();
    };
    type.onchange = search.oninput = populate;
    item.onchange = updateReward;
    const filters = node('div', undefined, 'opening-glow-grid');
    filters.append(field('Reward type', type), field('Search rewards', search), field('Reward definition', item));
    body.append(filters, current, changeReward);
    updateRewardLabel = updateReward;
    populate();
  }

  panel.addEventListener('toggle', async () => {
    if (!panel.open) return;
    body.textContent = 'Loading glow templates…';
    try { await load(true); if (panel.open) render('default'); }
    catch (error) { body.textContent = error.message; }
  });
  window.OpeningGlows = { mountTier, assignReward: (kind, id) => assign('reward', id, undefined, kind) };
})();
