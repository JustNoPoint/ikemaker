'use strict';

const styles = `
@media (min-width: 901px) {
  body[data-palette-route=cs] #sections#sections .palette-desk > details[data-section=live-edit][open] > .body > .dual-bank-live > .live-controls,
  body[data-palette-route=cs] #sections#sections .palette-desk > details[data-section=live-edit][open] > .body > .dual-bank-live > .live-preview:not(.sprite-viewer-expanded):not(:has(.sprite-viewer-expanded)) {
    height: var(--cs-fit-height, var(--pw-column,auto)) !important;
    max-height: var(--cs-fit-height, var(--pw-column,auto)) !important;
    min-height: 0 !important;
    box-sizing: border-box !important;
    overflow-y: auto !important;
  }
  body[data-palette-route=cs] #sections#sections .palette-desk > details[data-section=live-edit].cs-fit-scroll {
    overflow-y: auto !important;
  }
}`;

function csFit(doc) {
  const win = doc.defaultView;
  const mq = win.matchMedia('(min-width: 901px)');
  const CLS = 'cs-fit-scroll';
  let live = null, grid = null, raf = 0, lastH = -1, lastS = false, listening = false;

  const schedule = () => {
    if (live && !raf) raf = win.requestAnimationFrame(() => { raf = 0; fit(); });
  };
  const ro = new win.ResizeObserver(schedule);
  const mo = new win.MutationObserver(schedule);

  function reset() {
    if (grid) grid.style.removeProperty('--cs-fit-height');
    if (live) live.classList.remove(CLS);
    lastH = -1; lastS = false;
  }

  function fit() {
    if (!live || !grid || !live.isConnected || !grid.isConnected) return;
    if (!live.open || !mq.matches || !live.getClientRects().length || !grid.getClientRects().length) return reset();
    const avail = Math.floor(live.getBoundingClientRect().bottom - grid.getBoundingClientRect().top - live.scrollTop - 2);
    const scroll = avail < 150;
    if (scroll !== lastS) { live.classList.toggle(CLS, scroll); lastS = scroll; }
    const h = Math.max(150, avail);
    if (Math.abs(h - lastH) > 2) { grid.style.setProperty('--cs-fit-height', h + 'px'); lastH = h; }
  }

  function bind(l, g) {
    reset();
    live = l; grid = g;
    mo.disconnect(); ro.disconnect();
    mo.observe(l, { attributes: true, attributeFilter: ['open'] });
    ro.observe(l);
    const summary = l.querySelector(':scope > summary');
    if (summary) ro.observe(summary);
    for (let s = g.previousElementSibling; s; s = s.previousElementSibling) ro.observe(s);
    if (!listening) { win.addEventListener('resize', schedule, { passive: true }); listening = true; }
    schedule();
  }

  function unbind() {
    if (raf) { win.cancelAnimationFrame(raf); raf = 0; }
    mo.disconnect(); ro.disconnect();
    reset();
    live = grid = null;
    if (listening) { win.removeEventListener('resize', schedule); listening = false; }
  }

  function project(desk, active) {
    if (!active || !desk || desk.isConnected === false) return unbind();
    const l = desk.querySelector(':scope > details[data-section=live-edit]');
    const g = l && l.querySelector(':scope > .body > .dual-bank-live');
    if (!l || !g) return unbind();
    if (l !== live || g !== grid) bind(l, g); else schedule();
  }

  return { project };
}

module.exports = { csFit, styles };
