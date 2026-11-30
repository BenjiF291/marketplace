const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(root, '.ui-tools')] }));
const { initial, apply, rewardKey } = require('../opening-glows');

async function main() {
  const output = path.join(root, 'output', 'opening-glows');
  await fs.mkdir(output, { recursive: true });
  const html = await fs.readFile(path.join(root, 'public', 'index.html'), 'utf8');
  const panel = html.match(/<details id="openingGlowAdmin"[\s\S]*?<\/details>/)[0];
  const tiers = [{ id: 'bronze-tier', name: 'Bronze', inherited: 'bronze' }];
  const rewards = [{ kind: 'footy', id: '', name: 'Footy', key: rewardKey('footy', '') }];
  const config = initial();
  const writes = [];
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
      (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined)
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
    const requests = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('http://glows.test/**', route => {
      const name = new URL(route.request().url()).pathname;
      requests.push(name);
      if (name === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><main>' + panel +
        '<section id="tier"><h2>Ascend Tier Setup</h2></section></main>' });
      if (name === '/admin/opening-glows') {
        if (route.request().method() === 'PUT') {
          const command = route.request().postDataJSON();
          writes.push(command.action);
          try {
            return route.fulfill({ json: { config: apply(config, command, tiers, new Set(rewards.map(reward => reward.key))) } });
          } catch (error) { return route.fulfill({ status: 400, json: { error: error.message } }); }
        }
        return route.fulfill({ json: { config, tiers, rewards } });
      }
      if (name === '/card-display-names') return route.fulfill({ json: [] });
      return route.fulfill({ path: path.join(root, 'public', name) });
    });
    await page.goto('http://glows.test/');
    await page.evaluate(() => {
      window.API_URL = 'http://glows.test';
      window.resourceHeaders = () => ({ 'Content-Type': 'application/json' });
    });
    for (const file of ['style.css', 'opening-glows.css', 'reward-opening.css']) await page.addStyleTag({ url: file });
    for (const file of ['currency-format.js', 'card-display-names.js', 'reward-card-art.js', 'reward-opening.js', 'opening-glows.js']) {
      await page.addScriptTag({ url: file });
    }
    await page.evaluate(tier => OpeningGlows.mountTier(document.getElementById('tier'), tier), tiers[0]);
    await page.locator('#tier').getByText('Opening Glow · Copper').waitFor();
    await page.getByText('Glow Manager', { exact: true }).click();
    const manager = page.locator('#openingGlowAdmin');
    await manager.getByLabel('Glow template').selectOption('');
    await manager.getByLabel('Name', { exact: true }).fill('Amethyst');
    await manager.getByLabel('Primary colour').fill('#9333ea');
    await manager.getByLabel('Secondary colour').fill('#c084fc');
    await manager.getByLabel('Intensity %').fill('80');
    await manager.getByLabel('Priority').fill('85');
    await manager.getByRole('button', { name: 'Save template' }).click();
    await manager.getByText('Glow templates saved.').waitFor();
    const custom = Object.values(config.templates).find(glow => glow.name === 'Amethyst');
    assert.equal(await manager.getByLabel('Glow template').inputValue(), custom.id);
    await page.locator('#tier').getByRole('button', { name: 'Change glow' }).click();
    const dialog = page.getByRole('dialog', { name: 'Opening Glow', exact: true });
    await dialog.getByLabel('Glow template').selectOption(custom.id);
    await dialog.getByRole('button', { name: 'Save glow' }).click();
    await dialog.getByText('Opening Glow saved.').waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.locator('#tier').getByText('Opening Glow · Amethyst').waitFor();
    await manager.getByRole('button', { name: 'Change Opening Glow' }).click();
    await dialog.getByLabel('Glow template').selectOption(custom.id);
    await dialog.getByRole('button', { name: 'Save glow' }).click();
    await dialog.getByText('Opening Glow saved.').waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await manager.getByText('Opening Glow · Amethyst').waitFor();
    await page.screenshot({ path: path.join(output, 'manager.png') });
    await manager.getByRole('button', { name: 'Preview opening' }).click();
    const preview = page.locator('.reward-opening[data-phase=opening]');
    await preview.waitFor();
    const style = await preview.evaluate(node => ['--arcane-accent', '--arcane-second', '--arcane-strength']
      .map(key => getComputedStyle(node).getPropertyValue(key).trim()));
    assert.deepEqual(style, ['#9333ea', '#c084fc', '0.8']);
    await preview.evaluate(node => {
      for (const animation of node.getAnimations({ subtree: true })) {
        animation.pause();
        animation.currentTime = 2380;
      }
    });
    await page.screenshot({ path: path.join(output, 'amethyst-preview.png') });
    const cards = page.locator('.reward-opening[data-phase=cards]');
    await cards.waitFor();
    assert.equal(await cards.locator('.reward-pack-card').count(), 1);
    assert.equal(await cards.locator('.reward-pack-card').getAttribute('data-kind'), 'footy');
    assert.deepEqual(writes, ['save', 'tier', 'reward']);
    assert.ok(!requests.some(name => /\/open-pack|\/free-pack\/claim/.test(name)));
    assert.deepEqual(errors, []);
    console.log('Glow Manager controls, tier and reward assignment, saved preview colours, and mock pack safety passed.');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
