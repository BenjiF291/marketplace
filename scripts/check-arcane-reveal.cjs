const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(root, '.ui-tools')] }));
const { cards } = require('../data/card-statistics.json');
const { initial, dominant } = require('../opening-glows');

async function main() {
  const output = path.resolve(process.argv[2] ?? path.join(root, 'output', 'arcane-reveal'));
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
      (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined)
  });
  try {
    for (const [label, tier, width, height] of [['desktop', 'Lightling', 1280, 900], ['mobile', 'Ultra', 390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      const card = cards.find(card => card.tier === tier);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('http://arcane.test/**', route => {
        const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
        if (pathname === '/') return route.fulfill({ contentType: 'text/html',
          body: '<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#283541"></body>' });
        if (pathname === '/card-display-names') return route.fulfill({ json: [card] });
        return route.fulfill({ path: path.join(root, 'public', pathname) });
      });
      await page.goto('http://arcane.test/');
      await page.evaluate(() => { window.API_URL = 'http://arcane.test'; });
      for (const file of ['style.css', 'reward-opening.css']) await page.addStyleTag({ url: file });
      for (const file of ['currency-format.js', 'card-display-names.js', 'stable-animals.js', 'reward-card-art.js', 'reward-opening.js']) {
        await page.addScriptTag({ url: file });
      }
      await page.evaluate(async () => {
        await CardDisplayNames.load();
        window.openings = 0;
        window.closedPacks = [];
      });
      const openingGlow = dominant(initial(), [{ kind: 'card', id: card.filename }],
        new Map([[card.id, { name: card.tier }]]));
      const open = (click = true) => page.evaluate(({ id, imageUrl, daily, openingGlow, click }) => {
        const opening = RewardOpening.play({ name: daily ? 'Daily Pack' : 'Moonlit Archive Pack', daily, admin: true,
          appearance: { base: '#362754', accent: '#7565a8', trim: '#eedbaf' },
          open: async () => {
            window.openings++;
            return { openingGlow, rewards: [{ kind: 'card', id, imageUrl }, { kind: 'footy', amount: 15 }] };
          },
          onClose: completed => window.closedPacks.push(completed)
        });
        const pack = opening.querySelector('button.reward-opening-pack');
        if (click) {
          pack.click();
          pack.click();
        }
      }, { id: card.id, imageUrl: card.imageUrl, daily: label === 'mobile', openingGlow, click });
      const opening = page.locator('.reward-opening[open]');
      await open(false);
      const packNode = opening.locator('button.reward-opening-pack');
      await packNode.evaluate(pack => {
        for (const animation of pack.getAnimations()) {
          animation.pause();
          animation.currentTime = 2200;
        }
      });
      await page.screenshot({ path: path.join(output, label + '-before-click.png') });
      const handoff = await packNode.evaluate(async pack => {
        const dialog = pack.closest('dialog');
        const samples = [];
        let openingAt;
        const begin = performance.now();
        const sample = now => {
          if (dialog.dataset.phase === 'opening') openingAt ??= now;
          const { opacity, visibility, display } = getComputedStyle(pack);
          const { x, y, width, height } = pack.getBoundingClientRect();
          samples.push({ time: now - begin, phase: dialog.dataset.phase, opacity: Number(opacity),
            visible: pack.isConnected && !pack.hidden && visibility === 'visible' && display !== 'none',
            x, y, width, height });
        };
        sample(begin);
        pack.click();
        for (;;) {
          const now = await new Promise(requestAnimationFrame);
          sample(now);
          if (now - (openingAt ?? Infinity) >= 1000 || now - begin > 5000) break;
        }
        return samples;
      });
      const transition = handoff.findIndex(frame => frame.phase === 'opening');
      await fs.writeFile(path.join(output, label + '-first-second.json'), JSON.stringify(handoff, null, 2));
      assert.ok(transition > 0 && handoff.length - transition >= 3 &&
        handoff.at(-1).time - handoff[transition].time >= 1000,
        'Sampled the first second of real opening frames: ' + JSON.stringify({ transition, frames: handoff.length, last: handoff.at(-1) }));
      assert.ok(handoff.every(frame => frame.visible && frame.opacity >= .999), 'Wrapper stayed visible on every frame');
      for (const key of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(handoff[transition][key] - handoff[transition - 1][key]) < 2, 'No opening jump in ' + key);
      }
      await opening.evaluate(node => node.close());
      await page.locator('.reward-opening').waitFor({ state: 'detached' });
      await page.evaluate(() => { window.openings = 0; window.closedPacks = []; });
      const untilPhase = async phase => {
        for (let i = 0; i < 60 && (await opening.getAttribute('data-phase')) !== phase; i++) {
          await page.clock.runFor(50);
        }
        assert.equal(await opening.getAttribute('data-phase'), phase);
      };
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:00:10Z'));
      await open(false);
      await packNode.evaluate(pack => {
        for (const animation of pack.getAnimations()) {
          animation.pause();
          animation.currentTime = 2200;
        }
        pack.click();
        pack.click();
      });
      await untilPhase('opening');
      const stage = opening.locator('.reward-opening-stage');
      const centred = async () => {
        const bounds = await stage.boundingBox();
        assert.ok(bounds.width > 0 && bounds.height > 0);
        assert.ok(Math.abs(bounds.x + bounds.width / 2 - width / 2) < 1);
        assert.ok(Math.abs(bounds.y + bounds.height / 2 - height / 2) < 1);
      };
      await centred();
      assert.equal(await opening.locator('.reward-opening-status').count(), 0);
      assert.equal(await opening.locator('.reward-opening-progress').isVisible(), false);
      const firstSecond = await packNode.evaluate(pack => {
        const animation = pack.getAnimations().find(entry => entry.animationName === 'arcane-pack');
        animation.pause();
        return Array.from({ length: 61 }, (_, frame) => {
          animation.currentTime = frame * (1000 / 60);
          return Number(getComputedStyle(pack).opacity);
        });
      });
      assert.ok(firstSecond.every(opacity => opacity === 1), 'The pack stays opaque through all 61 sampled animation frames');
      assert.equal(await opening.getAttribute('data-reveal-tier'), tier === 'Ultra' ? 'ultra' : 'lightning');
      assert.equal(await opening.locator('.arcane-gather').count(), 16);
      assert.equal(await opening.locator('.arcane-release').count(), 34);
      const css = (selector, property) => opening.locator(selector).first().evaluate((node, key) =>
        getComputedStyle(node)[key], property);
      const frames = [];
      for (const seconds of [0, 0.1, 0.25, 0.5, 1, 1.3, 2.2, 3.2, 4.5]) {
        await opening.evaluate((node, time) => {
          for (const animation of node.getAnimations({ subtree: true })) {
            animation.pause();
            animation.currentTime = time;
          }
        }, seconds * 1000);
        frames.push({
          pack: Number(await css('.reward-opening-pack', 'opacity')),
          ring: Number(await css('.arcane-ring', 'opacity')),
          light: Number(await css('.arcane-light', 'opacity')),
          beam: Number(await css('.arcane-beam', 'opacity')),
          card: Number(await css('.reward-opening-stack', 'opacity'))
        });
        await page.screenshot({ path: path.join(output, label + '-' + seconds + 's.png') });
      }
      assert.ok(frames.slice(0, 5).every(frame => frame.pack === 1 && frame.card === 0));
      assert.ok(frames[5].ring > 0 && frames[5].light > frames[3].light);
      assert.ok(frames[6].beam > .3 && frames[6].card === 0);
      await opening.evaluate(node => {
        for (const animation of node.getAnimations({ subtree: true })) animation.currentTime = 2430;
      });
      assert.ok(Number(await css('.reward-opening-pack', 'opacity')) < 1);
      assert.match(await css('.reward-opening-pack', 'filter'), /blur/);
      assert.ok(Number(await css('.arcane-release', 'opacity')) > 0);
      await page.screenshot({ path: path.join(output, label + '-2.43s-dissolve.png') });
      assert.equal(frames[7].pack, 0);
      assert.ok(frames[7].card > 0 && frames[8].card === 1);
      assert.ok(frames[8].ring < frames[5].ring);
      assert.equal(await css('.reward-opening-stack', 'filter'), 'none');
      assert.ok(Number(await css('.arcane-ring', 'zIndex')) < Number(await css('.reward-opening-pack', 'zIndex')));
      await opening.evaluate(node => node.click());
      assert.equal(await page.evaluate(() => window.openings), 1);
      await page.clock.runFor(5200);
      assert.equal(await opening.getAttribute('data-phase'), 'cards');
      await centred();
      assert.equal(await opening.locator('.reward-arcane').count(), 0);
      assert.equal(await opening.locator('.reward-opening-progress').textContent(), '1 / 2');
      assert.equal(await opening.locator('.reward-pack-card').first().getAttribute('data-kind'), 'card');
      await opening.evaluate(node => node.click());
      await page.clock.runFor(350);
      assert.equal(await opening.locator('.reward-opening-progress').textContent(), '2 / 2');
      assert.equal(await opening.locator('.reward-pack-card').first().getAttribute('data-kind'), 'footy');
      await opening.evaluate(node => node.click());
      await page.clock.runFor(800);
      assert.equal(await opening.count(), 0);

      await open();
      await untilPhase('opening');
      await opening.evaluate(node => node.close());
      await page.clock.runFor(5500);
      await page.locator('.reward-opening').waitFor({ state: 'detached' });
      assert.equal(await opening.count(), 0);
      assert.equal(await page.locator('.reward-arcane').count(), 0);
      assert.equal(await page.evaluate(() => window.openings), 2);
      assert.deepEqual(await page.evaluate(() => window.closedPacks), [true, false]);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open();
      await untilPhase('cards');
      assert.equal(await opening.locator('.reward-arcane').count(), 0);
      assert.equal(await opening.locator('.reward-opening-progress').textContent(), '1 / 2');
      await opening.evaluate(node => node.close());
      await page.locator('.reward-opening').waitFor({ state: 'detached' });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.evaluate(({ daily, id, imageUrl, openingGlow }) => {
        RewardOpening.play({ name: daily ? 'Daily Pack' : 'Inventory Pack', daily,
          result: { openingGlow, rewards: [
            { kind: 'brawlToken', id: 'rill-species', amount: 3, tokenProgress: { before: 4, after: 7, target: 10, owned: true } },
            { kind: 'card', id, imageUrl }, { kind: 'footy', amount: 15 },
            { kind: 'gem', id: 'bronze', amount: 2 }, { kind: 'footy', amount: 1 }
          ] }
        });
      }, { daily: label === 'mobile', id: card.id, imageUrl: card.imageUrl, openingGlow });
      await untilPhase('opening');
      await page.clock.runFor(5200);
      const stack = opening.locator('.reward-opening-stack');
      assert.equal(await stack.locator('.reward-pack-card:not([hidden])').count(), 3);
      assert.equal(await stack.locator('article[data-kind=card] img').evaluate(img => img.complete && img.naturalWidth > 0), true);
      await opening.evaluate(node => {
        node.click();
        node.click();
        node.querySelector('.reward-card-departing .reward-token-fill')
          .dispatchEvent(new AnimationEvent('animationend', { bubbles: true, animationName: 'reward-token-gain' }));
      });
      assert.equal(await opening.locator('.reward-opening-progress').textContent(), '2 / 5');
      assert.equal(await stack.locator('.reward-card-departing').count(), 1);
      assert.equal(await stack.locator('.reward-pack-card:not([hidden])').count(), 4);
      await stack.locator('.reward-card-departing').evaluate(card => {
        const animation = card.getAnimations().find(item => item.animationName === 'reward-card-eject');
        animation.pause();
        animation.currentTime = 140;
      });
      await page.screenshot({ path: path.join(output, label + '-card-handoff.png') });
      await stack.locator('.reward-card-departing').evaluate(card =>
        card.getAnimations().find(item => item.animationName === 'reward-card-eject').finish());
      await stack.locator('.reward-card-departing').waitFor({ state: 'detached' });
      assert.equal(await stack.locator('.reward-pack-card:not([hidden])').count(), 3);
      assert.equal(await stack.locator('.reward-pack-card[aria-hidden=false]').getAttribute('data-kind'), 'card');
      assert.deepEqual(errors, []);
      await page.close();
      console.log(label + ' Arcane Reveal, rarity, interruption, and rewards passed');
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
