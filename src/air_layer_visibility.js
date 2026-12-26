'use strict';
function installLayerVisibility(panel, launcher, save) {
  if (typeof window === 'undefined' || !panel || !launcher) return function () {};

  // Idempotent: never double-wire the same panel.
  const cache = installLayerVisibility._cache ||
    (installLayerVisibility._cache = new WeakMap());
  if (cache.has(panel)) return cache.get(panel);

  const persist = typeof save === 'function' ? save : function () {};
  let restoring = false;        // sync guard: suppress save during programmatic restore

  // The existing onclick handlers own visibility, redraw, and local focus.
  function capture() {
    if (!restoring) persist({layerOpen: !panel.hidden});
  }
  launcher.addEventListener('click',capture);
  panel.firstElementChild?.addEventListener('click',capture);

  // Authoritative restore: route through launcher.click(), suppress save and
  // focus recovery, steal no focus. Caller owns request ordering.
  function update(layout) {
    const open = !!(layout && layout.layerOpen);
    if (open === !panel.hidden) return; // already in state: no click, no save
    restoring = true;
    const hadFocus = !open && panel.contains(document.activeElement);
    try {
      launcher.click();
    } finally {
      restoring = false;
      if (hadFocus && panel.hidden) queueMicrotask(()=>{
        if (!panel.hidden || !(document.activeElement===document.body || panel.contains(document.activeElement))) return;
        const target=launcher.getClientRects().length ? launcher : panel.parentElement.querySelector('[data-air-layer-reopen]');
        if (target?.getClientRects().length) target.focus({preventScroll:true});
      });
    }
  }

  cache.set(panel, update);
  return update;
}
module.exports={installLayerVisibility};
