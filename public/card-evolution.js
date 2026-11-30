/* Presentation only. All target values come from the settled upgrade receipt. */
(() => {
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  function play(result, onClose) {
    const { evolution, card, upgrade } = result;
    if (!evolution?.before?.stats || !evolution?.after?.stats) return false;
    const { before, after, tier, collectible } = evolution;
    const renderer = window.BenBalCard;
    const overall = renderer.originalOverall(upgrade, before.level === 'normal' ? before.overall : null);
    const definition = { ...card, tier, collectible, overall };
    const dialog = node('dialog', 'card-evolution');
    dialog.dataset.upgrade = after.level;
    dialog.setAttribute('aria-label', 'Card evolution');
    const stage = node('div', 'card-evolution-stage');
    const display = node('div', 'card-evolution-display');
    const aura = node('span', 'card-evolution-aura');
    const pulse = node('span', 'card-evolution-pulse');
    const image = node('img');
    image.alt = card.name;
    image.src = card.imageUrl;
    const stats = { ...before.stats };
    let redraw, artworkReady, loadTimer;
    const artwork = new Promise(resolve => { artworkReady = resolve; });
    const face = renderer.collectibleFace(image, {
      ...upgrade, level: before.level, effectiveStats: stats
    }, definition, update => {
      redraw = update;
      redraw(stats, overall);
      artworkReady();
    });
    display.append(aura, pulse, face);

    function statPanel(state) {
      const source = renderer.cardFace({ ...definition, ...state });
      const panel = source.querySelector('.ben-bal-stats');
      if (panel) return panel;
      const raw = node('div', 'ben-bal-stats');
      for (let index = 0; index < renderer.statKeys.length; index += 2) {
        const group = node('div', 'ben-bal-stat');
        for (const key of renderer.statKeys.slice(index, index + 2)) {
          const row = node('div', 'ben-bal-secondary');
          row.dataset.stat = key;
          row.append(node('strong', '', state.stats[key]), node('span', '', key.toUpperCase()));
          group.append(row);
        }
        raw.append(group);
      }
      return raw;
    }

    const panel = statPanel(before);
    const statsBox = node('section', 'card-evolution-stats');
    statsBox.setAttribute('aria-label', before.benBal ? 'Ben-Bal stats' : 'Card stats');
    statsBox.append(panel);
    stage.append(display, statsBox);
    const finish = node('div', 'card-evolution-finish');
    finish.hidden = true;
    const next = node('button', 'btn btn-primary', 'Continue');
    next.type = 'button';
    next.onclick = () => dialog.close();
    finish.append(node('strong', '', 'UPGRADE COMPLETE'), next);
    dialog.append(stage, finish);
    const groups = [...panel.children].map(group => [...group.querySelectorAll('[data-stat]')].map(row => {
      const key = row.dataset.stat;
      const value = row.querySelector('strong');
      const change = after.stats[key] - before.stats[key];
      const bonus = node('span', 'card-evolution-bonus', change ? (change > 0 ? '+' : '') + change : '');
      bonus.setAttribute('aria-hidden', 'true');
      row.append(bonus);
      return { key, value, bonus, change };
    }));

    const animations = new Set();
    let closed = false, frame, cancelCount;
    const animate = (element, frames, duration, easing = 'ease-in-out') => {
      const animation = element.animate(frames, { duration, easing });
      animations.add(animation);
      return animation.finished.catch(() => {}).finally(() => animations.delete(animation));
    };
    function count(group) {
      return new Promise(resolve => {
        const start = performance.now();
        cancelCount = resolve;
        const tick = now => {
          const progress = Math.min(1, (now - start) / 350);
          let changed = false;
          for (const { key, value, change } of group) {
            const number = before.stats[key] + Math.round(change * progress);
            if (number === stats[key]) continue;
            stats[key] = number;
            value.textContent = number;
            changed = true;
          }
          if (changed) redraw?.(stats, overall);
          if (progress === 1) { cancelCount = null; resolve(); }
          else frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      });
    }

    function setFinalStats() {
      Object.assign(stats, after.stats);
      redraw?.(stats, overall);
      statsBox.replaceChildren(statPanel(after));
    }
    function stamp() {
      const badge = renderer.upgradeStamp(after.level);
      face.querySelector('.upgraded-card-badge')?.remove();
      face.dataset.upgrade = after.level;
      face.append(badge);
      return badge;
    }
    function complete() {
      dialog.dataset.phase = 'complete';
      finish.hidden = false;
      next.focus({ preventScroll: true });
    }

    async function run() {
      await Promise.race([artwork, new Promise(resolve => { loadTimer = setTimeout(resolve, 1200); })]);
      clearTimeout(loadTimer);
      if (closed) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setFinalStats();
        stamp();
        complete();
        return;
      }
      dialog.dataset.phase = 'arrival';
      await animate(stage, [
        { opacity: 0, transform: 'translateY(20px) scale(.85)' },
        { opacity: 1, transform: 'none' }
      ], 1000, 'ease-out');
      if (closed) return;
      dialog.dataset.phase = 'bonuses';
      const bonuses = groups.flat().filter(entry => entry.change);
      bonuses.forEach(({ bonus }) => { bonus.style.opacity = '1'; });
      await Promise.all([
        animate(stage, [{ opacity: 1 }, { opacity: 1 }], 1000),
        ...bonuses.map(({ bonus }) => animate(bonus, [
          { opacity: 0, transform: 'translateY(8px) scale(.85)' },
          { opacity: 1, transform: 'scale(1.12)', offset: .48 },
          { opacity: 1, transform: 'none' }
        ], 500, 'ease-out'))
      ]);
      for (const [index, group] of groups.entries()) {
        if (closed) return;
        dialog.dataset.phase = 'merge-' + index;
        const changed = group.filter(entry => entry.change);
        await Promise.all([
          animate(stage, [{ opacity: 1 }, { opacity: 1 }], 230),
          ...changed.map(({ bonus, value }) => {
            const from = bonus.getBoundingClientRect();
            const to = value.getBoundingClientRect();
            const dx = to.left + (to.width - from.width) / 2 - from.left;
            bonus.style.opacity = '0';
            return animate(bonus, [
              { opacity: 1, transform: 'none' },
              { opacity: 1, transform: `translateX(${dx}px)`, offset: .85 },
              { opacity: 0, transform: `translateX(${dx}px) scale(.8)` }
            ], 230);
          })
        ]);
        if (closed) return;
        await Promise.all([
          count(group),
          ...changed.map(({ value }) => animate(value, [
            { color: '#bfffbc', textShadow: '0 0 12px #63ff7a', scale: '1.1' },
            { color: '#79ef91', textShadow: '0 0 5px #63ff7a', scale: '1.04', offset: .65 },
            { color: 'inherit', textShadow: 'none', scale: '1' }
          ], 430, 'ease-out'))
        ]);
        if (!changed.length) await animate(stage, [{ opacity: 1 }, { opacity: 1 }], 80);
      }
      if (closed) return;
      setFinalStats();
      dialog.dataset.phase = 'transformation';
      await Promise.all([
        animate(face, [{ scale: '1' }, { scale: '1.06' }, { scale: '1' }], 1400),
        animate(pulse, [{ opacity: 0, scale: '.7' }, { opacity: .8 }, { opacity: 0, scale: '1.26' }], 1400)
      ]);
      if (closed) return;
      dialog.dataset.phase = 'stamp';
      await animate(stamp(), [
        { opacity: 0, translate: '0 -25px', scale: '1.24' },
        { opacity: 1, translate: '0 0', scale: '.95', offset: .5 },
        { opacity: 1, translate: '0 0', scale: '1.05', offset: .7 },
        { opacity: 1, translate: '0 0', scale: '1' }
      ], 900, 'ease-out');
      if (closed) return;
      complete();
      animate(finish, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], 1200, 'ease-out');
    }

    dialog.addEventListener('close', () => {
      closed = true;
      artworkReady();
      clearTimeout(loadTimer);
      cancelAnimationFrame(frame);
      cancelCount?.();
      animations.forEach(animation => animation.cancel());
      dialog.remove();
      onClose();
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    run().catch(() => {
      if (closed) return;
      setFinalStats();
      stamp();
      complete();
    });
    return true;
  }
  window.CardEvolution = { play };
})();
