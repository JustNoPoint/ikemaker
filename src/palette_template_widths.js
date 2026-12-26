'use strict';

const styles = `
.pw-template-desk.pw-template-desk{position:relative}
.pw-template-desk.pw-template-desk[style*="--pw-tw-contact"]{grid-template-columns:var(--pw-tw-contact) minmax(0,1fr)}
.pw-template-desk.pw-template-desk[style*="--pw-tw-contact"]>div.contact:not([data-pane-closed]){width:var(--pw-tw-contact);min-width:var(--pw-tw-contact);max-width:var(--pw-tw-contact)}
.pw-template-desk.pw-template-desk[style*="--pw-tw-palette"] [data-template-canvas] .template-canvas-workspace:not(:has([data-pane-closed])){grid-template-columns:minmax(0,1fr) var(--pw-tw-palette)}
.pw-template-desk.pw-template-desk[style*="--pw-tw-palette"] .template-canvas-palette-panel:not([data-pane-closed]){width:var(--pw-tw-palette);max-width:var(--pw-tw-palette)}
.pw-template-desk>[data-pane-divider]{grid-area:auto!important;position:absolute!important;z-index:6;width:5px;margin:0;padding:0;border:0;background:linear-gradient(90deg,transparent 2px,var(--vscode-panel-border,#808080) 2px 3px,transparent 3px);cursor:col-resize;touch-action:none}
.pw-template-desk>[data-pane-divider]:hover{background:rgba(127,127,127,.25)}
.pw-template-desk>[data-pane-divider]:focus-visible{outline:2px solid #4c8dff;outline-offset:-1px;border-radius:2px}
.pw-template-desk>[data-pane-divider][hidden]{display:none!important}
`;

function templateWidths(doc, install, prefs) {
  const win = doc.defaultView;
  const GAP = 5, CANVAS_MIN = 280;
  const MIN = { contact: 32, palette: 32 };
  const PROP = { contact: '--pw-tw-contact', palette: '--pw-tw-palette' };
  const ID = { contact: 'pw-template-contact', palette: 'pw-template-palette' };
  const mem = { contact: null, palette: null };   // committed intent, survives desk swaps
  let cur = null, savedCanvas = CANVAS_MIN, held = null;

  const initial = prefs?.read();
  if (initial) {
    mem.contact = initial.contact; mem.palette = initial.palette; savedCanvas = initial.canvasFloor;
    prefs.onReset(() => {
      held = null; savedCanvas = CANVAS_MIN;
      mem.contact = mem.palette = null;
      cur?.refresh();
    });
  }
  const narrow = () => (win ? win.innerWidth : 1024) <= 800;
  const def = k => k === 'contact' ? (narrow() ? 166 : 196) : (narrow() ? 196 : 320);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  const shown = el => !!el && !el.hasAttribute('data-pane-closed') && el.getClientRects().length > 0;

  function project(desk) {
    if (cur && cur.desk === desk) { cur.refresh(); return cur.api; }
    if (cur) cur.dispose();
    cur = setup(desk);
    cur.refresh();
    return cur.api;
  }

  function setup(desk) {
    const preview = { contact: null, palette: null };
    let parts = {}, raf = 0, dead = false, roTargets = [];
    let companion = null;
    const eff = k => {
      const other = companion || held;
      if (other && other.key === k && other.width === desk.offsetWidth) return other.size;
      return preview[k] ?? mem[k] ?? def(k);
    };

    const resolve = () => {
      const contact = desk.querySelector('div.contact');
      const canvas = desk.querySelector('[data-template-canvas]');
      const ws = canvas ? canvas.querySelector('.template-canvas-workspace') : null;
      parts = {
        contact, canvas, ws,
        palette: ws ? ws.querySelector('.template-canvas-palette-panel') : null,
        divL: desk.querySelector('[data-pane-divider="' + ID.contact + '"]'),
        divR: desk.querySelector('[data-pane-divider="' + ID.palette + '"]')
      };
    };

    // geometry budget: desk width minus gaps, scrollbar, 280px canvas reserve
    function align() {
      const { contact, ws, palette } = parts;
      if (!contact || !ws) return;
      const side = desk.dataset.contactSide;
      const reversed = desk.dataset.swatchSide === 'left';
      const board = ws.querySelector('[data-template-drawer=canvas]');
      const middle = side === 'middle' && win.innerWidth > 560 &&
        [contact,board,palette].every(n => n && !n.hasAttribute('data-pane-closed'));
      const parent = middle ? ws : desk;
      if (middle) contact.style.removeProperty('grid-row');
      if (contact.parentElement !== parent) {
        const top = contact.scrollTop, left = contact.scrollLeft;
        if (parent.moveBefore && contact.isConnected) parent.moveBefore(contact,null);
        else parent.appendChild(contact);
        contact.scrollTop = top; contact.scrollLeft = left;
      }
      const right = side === 'right' || (side === 'middle' &&
        (board?.hasAttribute('data-pane-closed') ? reversed : !reversed));
      desk.toggleAttribute('data-middle-gallery',middle);
      desk.toggleAttribute('data-right-gallery',right && !middle);
    }
    function edge(k) {
      if (k === 'palette') return desk.dataset.swatchSide === 'left' ? 'end' : 'start';
      if (desk.hasAttribute('data-middle-gallery')) return desk.dataset.swatchSide === 'left' ? 'end' : 'start';
      return desk.hasAttribute('data-right-gallery') ? 'start' : 'end';
    }
    function budget() {
      const c = parts.canvas;
      const sb = c ? Math.max(0, c.offsetWidth - c.clientWidth) : 0;
      const W = Math.round(desk.getBoundingClientRect().width);
      const lo = shown(parts.contact), ro = shown(parts.palette) && shown(parts.ws?.querySelector('[data-template-drawer=canvas]'));
      const chrome = sb + (lo ? GAP : 0) + (ro ? GAP : 0);
      const capacity = W - chrome;
      const dragging = preview.contact != null || preview.palette != null;
      const reserve = (win.innerWidth <= 560 ? W : dragging ? 32 : savedCanvas) + chrome;
      return { W, sb, lo, ro, reserve, capacity };
    }

    function limits() {
      const b = budget();
      const room = b.W - b.reserve;
      const preferredRight = b.ro ? clamp(eff('palette'), MIN.palette, Math.max(MIN.palette, room - (b.lo ? Math.min(eff('contact'),144) : 0))) : 0;
      const maxL = room - preferredRight;
      const enL = b.lo && maxL >= MIN.contact;
      const usedL = enL ? clamp(eff('contact'), MIN.contact, maxL) : (b.lo ? def('contact') : 0);
      const maxR = b.W - b.reserve - usedL;
      const enR = b.ro && maxR >= MIN.palette;
      const usedR = enR ? clamp(eff('palette'), MIN.palette, maxR) : (b.ro ? def('palette') : 0);
      return { b, maxL, enL, maxR, enR, usedL, usedR };
    }

    function read(k) {
      const L = limits();
      const open = k === 'contact' ? L.b.lo : L.b.ro;
      const en = k === 'contact' ? L.enL : L.enR;
      if (!open || !en) return null; // hidden or too narrow -> divider disabled
      const max = L.b.capacity - 32 - (k === 'contact' ? L.usedR : L.usedL);
      return {
        axis: 'x', edge: edge(k),
        min: MIN[k], max: Math.round(max),
        size: k === 'contact' ? L.usedL : L.usedR, initial: def(k)
      };
    }

    function change(k, px, phase) {
      px = Math.round(px);
      if (!companion && phase !== 'cancel') {
        const L = limits();
        const size = k === 'contact' ? L.usedR : L.usedL;
        if (size) companion = {key:k === 'contact' ? 'palette' : 'contact', width:desk.offsetWidth, size};
      }
      if (phase === 'preview') preview[k] = px;
      else if (phase === 'commit') {
        const L = limits();
        savedCanvas = clamp(L.b.capacity - px - (k === 'contact' ? L.usedR : L.usedL),32,CANVAS_MIN);
        preview[k] = null;
        mem[k] = px;
        prefs?.patch({[k]:px,canvasFloor:savedCanvas});
        held = companion;
      }
      else preview[k] = null; // cancel discards preview only
      if (phase !== 'preview') companion = null;
      refresh();
    }

    const setProp = (k, px) => {
      const v = px == null ? '' : px + 'px';
      if (desk.style.getPropertyValue(PROP[k]) !== v) {
        if (px == null) desk.style.removeProperty(PROP[k]);
        else desk.style.setProperty(PROP[k], v);
      }
    };

    function place() {
      const dr = desk.getBoundingClientRect();
      const c = parts.canvas;
      const bottom = c ? c.getBoundingClientRect().top + c.clientHeight - dr.top : Infinity;
      const put = (el, ref, x, gapSide) => {
        if (!el || !ref || el.hidden) return;
        const r = ref.getBoundingClientRect();
        const left = Math.round(gapSide === 'end' ? r.right - dr.left : r.left - dr.left - GAP);
        const top = Math.round(Math.max(r.top, c?.getBoundingClientRect().top || r.top) - dr.top);
        const h = Math.max(0, Math.round(Math.min(r.bottom - dr.top, bottom) - top));
        const s = el.style;
        if (s.left !== left + 'px') s.left = left + 'px';
        if (s.top !== top + 'px') s.top = top + 'px';
        if (s.height !== h + 'px') s.height = h + 'px';
      };
      put(parts.divL, parts.contact, 0, edge('contact'));       // contact row gutter only
      put(parts.divR, parts.palette, 0, edge('palette'));           // workspace gutter, clear of scrollbars
    }

    function retarget() {
      const want = [desk, parts.contact, parts.canvas, parts.ws, parts.palette].filter(Boolean);
      if (want.length === roTargets.length && want.every((n, i) => n === roTargets[i])) return;
      ro.disconnect();
      roTargets = want;
      want.forEach(n => ro.observe(n));
    }

    function refresh() {
      if (dead) return;
      if (!desk.isConnected) { dispose(); return; }
      resolve();
      align();
      const L = limits();
      setProp('contact', L.enL ? clamp(eff('contact'), MIN.contact, L.maxL) : null);
      setProp('palette', L.enR ? clamp(eff('palette'), MIN.palette, L.maxR) : null);
      syncL(); syncR();
      place();
      retarget();
    }

    const schedule = () => {
      if (dead || raf) return;
      raf = win.requestAnimationFrame(() => { raf = 0; refresh(); });
    };

    const ro = new win.ResizeObserver(schedule);
    const mo = new win.MutationObserver(muts => {
      for (const m of muts) {
        if (m.target.nodeType === 1 && m.target.hasAttribute('data-pane-divider')) continue;
        const nodes = [...m.addedNodes, ...m.removedNodes];
        if (m.type === 'childList' && nodes.length && nodes.every(n =>
          n.nodeType === 1 && (n.hasAttribute('data-pane-divider') || n.querySelector('[data-pane-divider]')))) continue;
        schedule(); return;
      }
    });
    mo.observe(desk, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-pane-closed'] });
    win.addEventListener('resize', schedule);
    desk.addEventListener('scroll', track, true);
    function track(e) { if(e.target === parts.canvas) schedule(); }

    resolve();
    const syncL = install(desk, ID.contact, 'thumbnails', () => read('contact'), (px, ph) => change('contact', px, ph));
    const syncR = install(desk, ID.palette, 'swatches', () => read('palette'), (px, ph) => change('palette', px, ph));

    function dispose() {
      dead = true;
      if (raf) win.cancelAnimationFrame(raf);
      ro.disconnect(); mo.disconnect();
      win.removeEventListener('resize', schedule);
      desk.removeEventListener('scroll', track, true);
      setProp('contact', null); setProp('palette', null);
      [parts.divL, parts.divR].forEach(el => el && el.remove());
      if (cur && cur.desk === desk) cur = null;
    }

    return { desk, refresh, dispose, api: { sync: refresh, destroy: dispose } };
  }

  return project;
}

module.exports = { templateWidths, styles };
