(() => {
  function element(tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  async function play(resultDialog, artwork, result) {
    if (!resultDialog.open || artwork.length !== 3 || !window.RewardOpening?.cover) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dialog = element('dialog', 'ascension-fusion');
    dialog.dataset.motion = reduced ? 'reduced' : 'full';
    dialog.setAttribute('aria-label', 'Ascension complete');
    dialog.tabIndex = -1;
    const stage = element('div', 'ascension-fusion-stage');
    const sphere = element('span', 'ascension-fusion-sphere');
    const pulse = element('span', 'ascension-fusion-pulse');
    sphere.setAttribute('aria-hidden', 'true');
    pulse.setAttribute('aria-hidden', 'true');
    stage.append(sphere, pulse);

    if (!reduced) {
      const images = artwork.map((source, index) => {
        const card = element('div', 'ascension-fusion-card');
        card.dataset.position = String(index);
        const image = element('img', 'ascension-fusion-art');
        image.alt = '';
        image.src = source;
        card.append(image);
        stage.append(card);
        return image;
      });
      let timeout;
      try {
        const ready = await Promise.race([
          Promise.all(images.map(image => image.decode())).then(() => true, () => false),
          new Promise(resolve => { timeout = setTimeout(() => resolve(false), 550); })
        ]);
        if (!ready || !resultDialog.open) return;
      } finally { clearTimeout(timeout); }
    }

    const reward = element('div', 'ascension-fusion-pack');
    reward.append(window.RewardOpening.cover(result.packName,
      result.appearance || { base: result.packColor, accent: result.packColor }));
    const completion = element('p', 'ascension-fusion-complete');
    completion.textContent = 'ASCENSION COMPLETE';
    stage.append(reward, completion);
    dialog.append(stage);
    document.body.append(dialog);
    const close = () => { if (dialog.open) dialog.close(); };
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      resultDialog.removeEventListener('close', close);
      dialog.remove();
    };
    dialog.addEventListener('close', cleanup, { once: true });
    resultDialog.addEventListener('close', close, { once: true });
    try {
      dialog.showModal();
      dialog.focus();
      if (reduced) {
        timer = setTimeout(close, 450);
      } else {
        const scene = dialog.getAnimations().find(animation => animation.animationName === 'fusion-scene');
        if (scene) scene.finished.then(close, close);
        else close();
      }
    } catch (error) {
      cleanup();
      throw error;
    }
  }
  window.AscensionFusion = { play };
})();
