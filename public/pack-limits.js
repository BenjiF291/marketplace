(function () {
  const MAX_PACK_CARDS = 2000;
  const limits = { MAX_PACK_CARDS,
    PACK_CARD_LIMIT_MESSAGE: `Choose up to ${MAX_PACK_CARDS.toLocaleString('en-US')} cards for a pack.` };
  if (typeof module !== 'undefined' && module.exports) module.exports = limits;
  else window.PackLimits = limits;
})();
