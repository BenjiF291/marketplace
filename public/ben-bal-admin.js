(() => {
  const panel = document.getElementById('benBalAdmin');
  const form = panel.querySelector('form');
  const fields = panel.querySelector('.ben-bal-admin-fields');
  const submit = form.querySelector('button');
  const status = form.querySelector('[role="status"]');
  let controls = [];
  let busy = false;

  async function request(options) {
    const response = await fetch(API_URL + '/ben-bal/admin/leagues', { ...options, headers: resourceHeaders() });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Could not load league settings.');
    return data;
  }

  function field(container, text, input) {
    const label = document.createElement('label');
    label.append(text, input);
    container.append(label);
  }

  async function load() {
    if (!panel.open || busy) return;
    busy = true;
    submit.disabled = true;
    status.textContent = 'Loading league settings…';
    try {
      const { config, packs, leagues } = await request();
      fields.replaceChildren();
      controls = leagues.map(name => {
        const row = document.createElement('fieldset');
        const heading = document.createElement('legend');
        heading.textContent = name;
        row.append(heading);
        const pack = document.createElement('select');
        pack.add(new Option('No reward pack', ''));
        for (const entry of packs) pack.add(new Option(entry.name, entry.id));
        pack.value = packs.some(entry => entry.id === config[name]?.packId) ? config[name].packId : '';
        const preview = document.createElement('img');
        preview.alt = '';
        pack.onchange = () => {
          const image = packs.find(entry => entry.id === pack.value)?.imageUrl;
          preview.hidden = !image;
          if (image) preview.src = API_URL + image;
        };
        pack.onchange();
        field(row, 'Reward pack', pack);
        row.append(preview);
        const range = ['Minimum Overall', 'Maximum Overall'].map((label, index) => {
          const input = document.createElement('input');
          input.type = 'number';
          input.min = 0;
          input.max = 100;
          input.value = config[name]?.range?.[index ? 'max' : 'min'] ?? '';
          field(row, label, input);
          return input;
        });
        fields.append(row);
        return { name, pack, range };
      });
      status.textContent = '';
      submit.disabled = false;
    } catch (error) {
      status.textContent = error.message;
    } finally { busy = false; }
  }
  panel.addEventListener('toggle', load);
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    submit.disabled = true;
    try {
      const config = Object.fromEntries(controls.map(({ name, pack, range: [min, max] }) => {
        if (Boolean(min.value) !== Boolean(max.value)) throw Error(name + ': Enter both Overall limits or leave both blank.');
        return [name, { packId: pack.value || null, range: min.value ? { min: min.valueAsNumber, max: max.valueAsNumber } : null }];
      }));
      await request({ method: 'PUT', body: JSON.stringify(config) });
      status.textContent = 'League settings saved.';
    } catch (error) { status.textContent = error.message; }
    finally { busy = submit.disabled = false; }
  };
})();

(() => {
  const panel = document.getElementById('benBalAdminCatalogue');
  const filter = panel.querySelector('select');
  const status = panel.querySelector('[role="status"]');
  const results = panel.querySelector('.ben-bal-admin-catalogue');
  const { roles, positions, backgrounds, cardFace } = BenBalCard;
  const tierOrder = Object.keys(backgrounds);
  let groups;
  let loading = false;

  function heading(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }

  function render() {
    results.replaceChildren();
    let count = 0;
    for (const [tier, cards] of groups) {
      if (filter.value && filter.value !== tier) continue;
      count += cards.length;
      const section = document.createElement('section');
      section.append(heading('h3', tier + ' (' + cards.length + ')'));
      for (const role of roles) {
        const matches = cards.filter(card => card.benBal.naturalPosition === role);
        if (!matches.length) continue;
        const grid = document.createElement('div');
        grid.className = 'ben-bal-cards';
        for (const card of matches) {
          const entry = document.createElement('article');
          entry.className = 'ben-bal-entry';
          entry.append(cardFace(card));
          grid.append(entry);
        }
        section.append(heading('h4', positions[role] + ' (' + matches.length + ')'), grid);
      }
      results.append(section);
    }
    status.textContent = count ? count + (count === 1 ? ' card' : ' cards') : 'No playable Ben-Bal cards found.';
  }

  filter.addEventListener('change', render);
  panel.addEventListener('toggle', async () => {
    if (!panel.open || groups || loading) return;
    loading = true;
    status.textContent = 'Loading Ben-Bal cards…';
    try {
      const response = await fetch(API_URL + '/ben-bal/admin/catalogue', { headers: resourceHeaders() });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      const byTier = new Map();
      for (const card of data.cards) {
        const tier = card.tier ?? 'Unassigned';
        if (!byTier.has(tier)) byTier.set(tier, []);
        byTier.get(tier).push(card);
      }
      const tiers = [...tierOrder.filter(tier => byTier.has(tier)),
        ...[...byTier.keys()].filter(tier => !tierOrder.includes(tier)).sort()];
      groups = new Map(tiers.map(tier => [tier, byTier.get(tier)]));
      for (const tier of tiers) filter.add(new Option(tier === 'Lightling' ? 'Lightning' : tier, tier));
      filter.value = tiers[0] ?? '';
      filter.disabled = tiers.length === 0;
      render();
    } catch (error) {
      status.textContent = (error.message || 'Could not load the catalogue.') + ' Close and reopen to retry.';
    } finally {
      loading = false;
    }
  });
})();
