const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(root, '.ui-tools')] }));

async function main() {
  const output = path.join(root, 'output', 'ascension-fusion');
  await fs.mkdir(output, { recursive: true });
  const index = await fs.readFile(path.join(root, 'public/index.html'), 'utf8');
  const modal = index.match(/<dialog id="ascendModal"[\s\S]*?<\/dialog>/)[0];
  const source = await fs.readFile(path.join(root, 'public/app.js'), 'utf8');
  const picker = source.slice(source.indexOf('async function openAscendMenu()'), source.indexOf('/* ------------------ INIT'));
  const artwork = '/images/Bronze_emma.png';
  const tiers = [{ name: 'Bronze', cards: ['Bronze_emma.png'] }, { name: 'Silver', packs: ['silver-pack'] }];
  const appearance = { base: '#284958', accent: '#74baca', trim: '#edecfa' };
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
      (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined)
  });
  try {
    for (const [label, width, height, reducedMotion] of [
      ['mobile', 390, 844], ['landscape', 844, 390], ['tablet', 768, 1024], ['desktop', 1280, 900], ['reduced', 390, 844, 'reduce']
    ]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
      const requests = [];
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('http://fusion.test/**', route => {
        const name = new URL(route.request().url()).pathname;
        if (name === '/') return route.fulfill({ contentType: 'text/html', body:
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><button onclick="openAscendMenu()">Ascend</button>' + modal });
        if (name === '/inventory') return route.fulfill({ json: [5, 15, 25, 80].map((effectiveness, i) =>
          ({ id: 'copy-' + i, effectiveness, imageUrl: artwork + '?instance=' + i })) });
        if (name === '/ascend-tier-config') return route.fulfill({ json: tiers });
        if (name === '/ascend') {
          requests.push(route.request().postDataJSON());
          if (requests.length === 1) return route.fulfill({ status: 400, body: 'Copies are no longer available.' });
          return route.fulfill({ json: { success: true, packName: 'Moonlit Silver Pack', appearance } });
        }
        return route.fulfill({ path: path.join(root, 'public', name) });
      });
      await page.goto('http://fusion.test/');
      for (const file of ['style.css', 'reward-opening.css', 'ascension-fusion.css']) await page.addStyleTag({ url: file });
      for (const file of ['reward-opening.js', 'ascension-fusion.js']) await page.addScriptTag({ url: file });
      await page.evaluate(() => {
        window.API_URL = location.origin;
        window.currentUserId = 'fixture';
        window.CardDisplayNames = { load: async () => {}, name: () => 'Emma', item: () => 'Emma' };
        window.refreshes = 0;
        window.loadInventory = () => { window.refreshes++; };
      });
      await page.addScriptTag({ content: picker });
      await page.getByRole('button', { name: 'Ascend', exact: true }).click();
      await page.getByRole('button', { name: /Emma.*4 copies/ }).click();
      const tiles = page.locator('.ascend-option[aria-pressed]');
      assert.equal(await tiles.count(), 4);
      assert.equal(await tiles.locator('strong').count(), 0);
      assert.equal(await tiles.locator('progress').count(), 4);
      assert.ok(await page.locator('#ascendModal').evaluate(node => node.scrollWidth <= node.clientWidth));
      for (const value of [5, 15, 25]) await tiles.getByText('Upgrade Effectiveness ' + value + '%', { exact: true }).click();
      const submit = page.getByRole('button', { name: 'Spend 3 copies and ascend' });
      await submit.click();
      await page.getByText('Copies are no longer available.', { exact: true }).waitFor();
      assert.equal(await page.locator('.ascension-fusion').count(), 0);
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:00:10Z'));
      await submit.evaluate(button => { button.click(); button.click(); });
      const show = page.locator('.ascension-fusion[open]');
      await show.waitFor();
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[1].itemIds, ['copy-0', 'copy-1', 'copy-2']);
      assert.equal(await page.evaluate(() => window.refreshes), 1);

      const at = time => show.evaluate((node, time) => {
        for (const animation of node.getAnimations({ subtree: true })) {
          animation.pause();
          animation.currentTime = time;
        }
      }, time);
      const pack = show.locator('.ascension-fusion-pack');
      assert.equal(await pack.locator('.pack-design-title').textContent(), 'Moonlit Silver Pack');
      assert.equal(await pack.locator('.pack-design-preview').evaluate(node =>
        node.style.getPropertyValue('--wrapper-base')), appearance.base);
      if (reducedMotion) {
        assert.equal(await show.getAttribute('data-motion'), 'reduced');
        assert.equal(await show.locator('.ascension-fusion-art').count(), 0);
        await page.clock.runFor(500);
      } else {
        await at(900);
        const cards = show.locator('.ascension-fusion-art');
        const formation = await cards.evaluateAll(images => images.map(img => {
          const { x, y, right, bottom, width, height } = img.getBoundingClientRect();
          return { bounds: [x, y, right, bottom], centre: [x + width / 2, y + height / 2], src: img.getAttribute('src'),
            decoded: img.complete && img.naturalWidth > 0 };
        }));
        assert.deepEqual(formation.map(card => card.src), [0, 1, 2].map(i => 'http://fusion.test' + artwork + '?instance=' + i));
        assert.ok(formation.every(({ bounds, decoded }) => decoded && bounds[0] >= 0 && bounds[1] >= 0 &&
          bounds[2] <= width && bounds[3] <= height));
        assert.ok(formation[0].centre[1] < formation[1].centre[1] && formation[1].centre[0] < formation[2].centre[0]);
        await page.screenshot({ path: path.join(output, label + '-formation.png') });
        await at(2110);
        const converged = await cards.evaluateAll(images => images.map(img => {
          const { x, y, width, height } = img.getBoundingClientRect();
          return [x + width / 2, y + height / 2];
        }));
        assert.ok(converged.every(([x, y]) => Math.abs(x - width / 2) < 1 && Math.abs(y - height / 2) < 1));
        await at(2710);
        assert.ok(await show.locator('.ascension-fusion-sphere').evaluate(node => +getComputedStyle(node).opacity > .7));
        if (label === 'mobile') await page.screenshot({ path: path.join(output, 'mobile-fusion.png') });
        await at(4201);
        assert.equal(await pack.evaluate(node => +getComputedStyle(node).opacity), 1);
        const bounds = await pack.boundingBox();
        assert.ok(Math.abs(bounds.x + bounds.width / 2 - width / 2) < 1 &&
          Math.abs(bounds.y + bounds.height / 2 - height / 2) < 1);
        const caption = show.getByText('ASCENSION COMPLETE', { exact: true });
        assert.equal(await caption.evaluate(node => +getComputedStyle(node).opacity), 1);
        await page.screenshot({ path: path.join(output, label + '-pack.png') });
        await at(5400);
        assert.equal(await caption.evaluate(node => +getComputedStyle(node).opacity), 1);
        await at(5800);
        const opacity = await show.evaluate(node => +getComputedStyle(node).opacity);
        assert.ok(opacity > .25 && opacity < .75);
        assert.equal(await pack.evaluate(node => +getComputedStyle(node).opacity), 1);
        assert.equal(await page.getByText('Received Moonlit Silver Pack.', { exact: true }).isVisible(), true);
        if (label === 'mobile') await page.screenshot({ path: path.join(output, 'mobile-result-transition.png') });
        if (label === 'landscape') await show.evaluate(node => node.close());
        else await show.evaluate(node => node.getAnimations().find(animation => animation.animationName === 'fusion-scene').finish());
      }
      await show.waitFor({ state: 'detached' });
      await page.getByText('Received Moonlit Silver Pack.', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.refreshes), 1);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(label + ' ascension selection, fusion/result and failure handling passed');
    }
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
