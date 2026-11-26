/* Sprint 2026-11-15 / Sprint 9 E9: top-of-page offer view tracking.
   Reads dynamic data-s2-product, data-s2-price, data-s2-name at fire time (after any isChinese() swap).
   offer_view fires once per page, only after a real scroll, pointer, touch or key input, and only when the block
   is at least half visible. cta_click is sent by the inline onclick; begin_checkout by site.js on the buy link.
   All events go through window.elTrack, so GA stays on the production host only. */
(function () {
  var box = document.querySelector('[data-s2-offer]');
  if (!box) { return; }
  var sent = false, acted = false, seen = false;
  function fire(reason) {
    if (sent || !acted || !seen || !window.elTrack) { return; }
    sent = true;
    var productId = box.getAttribute('data-s2-product') || 'fye-v1';
    var productName = box.getAttribute('data-s2-name') || (productId === 'el_cefr_report' ? 'CEFR Level Report + 4-Week English Study Plan' : 'Fix Your English workbook');
    var price = parseFloat(box.getAttribute('data-s2-price'));
    if (!isFinite(price)) { price = productId === 'el_cefr_report' ? 4.99 : 6.99; }
    window.elTrack('offer_view', { site: 'englishlearner.org', product: productId, offer_id: box.getAttribute('data-s2-offer'),
      price: price, value: price, currency: 'USD', items: [{ item_id: productId, item_name: productName, price: price, quantity: 1 }],
      placement: 'top', interaction: reason });
  }
  function act(e) {
    acted = true;
    fire(e.type);
    if (sent) { ['scroll', 'pointerdown', 'touchstart', 'keydown'].forEach(function (t) { window.removeEventListener(t, act, true); }); }
  }
  ['scroll', 'pointerdown', 'touchstart', 'keydown'].forEach(function (t) { window.addEventListener(t, act, { capture: true, passive: true }); });
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.intersectionRatio >= 0.5) { seen = true; fire('visible'); } }); }, { threshold: [0.5] }).observe(box);
  } else { seen = true; }
})();
