'use strict';
function mapDivider(body, preview, bridge, installDivider) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  let cur = null, pending = null, disposed = false, busy = false;
  const GAP = 8, THICK = 6;
  function read() {
    if (disposed || !body.isConnected || !preview.isConnected) return null;
    if (preview.hasAttribute('data-pane-folded')) return null;
    const cs = getComputedStyle(preview), r = preview.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || !r.width || !r.height) return null;
    const zone = preview.dataset.paneZone || 'left';
    const axis = body.classList.contains('pw-map-narrow') ? 'y' : (zone === 'left' || zone === 'right' ? 'x' : 'y');
    const edge = zone === 'left' || zone === 'top' ? 'end' : 'start';
    const bs = getComputedStyle(body);
    const avail = Math.round(body.clientWidth - (parseFloat(bs.paddingLeft) || 0) - (parseFloat(bs.paddingRight) || 0) - GAP);
    const min = axis === 'x' ? 180 : 100;
    const max = Math.max(min, axis === 'x' ? avail - 240 : 640);
    const initial = axis === 'x' ? clamp(avail / 2, min, max) : 320;
    const saved = (bridge.getState() || {}).pwMapSize || {};
    const size = Number.isFinite(saved[axis]) ? clamp(saved[axis], min, max) : initial;
    return { axis, edge, size:pending!=null && cur?.axis===axis ? clamp(pending,min,max) : size, min, max, initial };
  }
  function place() {
    if (!el) return;
    if (!cur) { el.style.display = 'none'; return; }
    const br = body.getBoundingClientRect(), pr = preview.getBoundingClientRect(), bs = getComputedStyle(body);
    const ox = pr.left - br.left - (parseFloat(bs.borderLeftWidth) || 0) + body.scrollLeft;
    const oy = pr.top - br.top - (parseFloat(bs.borderTopWidth) || 0) + body.scrollTop;
    const off = (GAP - THICK) / 2;
    el.style.display = ''; el.style.position = 'absolute'; el.style.margin = '0';
    if (cur.axis === 'x') {
      el.style.width = THICK + 'px'; el.style.height = body.clientHeight + 'px';
      el.style.top = body.scrollTop + 'px';
      el.style.left = (cur.edge === 'end' ? ox + pr.width + off : ox - GAP + off) + 'px';
    } else {
      el.style.height = THICK + 'px'; el.style.width = body.clientWidth + 'px';
      el.style.left = body.scrollLeft + 'px';
      el.style.top = (cur.edge === 'end' ? oy + pr.height + off : oy - GAP + off) + 'px';
    }
  }
  function refresh() {
    if (disposed) return;
    const r = read();

    cur = r;
    const s = body.style;
    if (!cur) { s.removeProperty('--map-width'); s.removeProperty('--map-height'); }
    else if (cur.axis === 'x') { s.setProperty('--map-width', cur.size + 'px'); s.removeProperty('--map-height'); }
    else { s.setProperty('--map-height', cur.size + 'px'); s.removeProperty('--map-width'); }
    place();
    if (!busy) { busy = true; try { sync(); } finally { busy = false; } }
  }
  function change(size, phase) {
    if (phase === 'cancel') pending=null;
    if (disposed || !cur) return;
    if (phase === 'cancel') { pending = null; refresh(); return; }
    const v = clamp(Number.isFinite(size) ? size : cur.size, cur.min, cur.max);
    if (phase === 'commit') {
      pending = null;
      const st = bridge.getState() || {};
      bridge.setState({ ...st, pwMapSize: { ...(st.pwMapSize || {}), [cur.axis]: v } });
    } else pending = v;
    refresh();
  }
  const sync = installDivider(body, 'pwMapSplit', 'mapping preview', read, change);
  const el = body.querySelector('[data-pane-divider="pwMapSplit"]');
  if (el) { el.style.gridArea = ''; el.style.position = 'absolute'; }

  function reset() {
    const st = { ...(bridge.getState() || {}) };
    delete st.pwMapSize;
    bridge.setState(st);
    pending = null; refresh();
  }
  function dispose() {
    disposed = true; cur = null; pending = null;
    sync();
    if (el) el.remove();
    body.style.removeProperty('--map-width'); body.style.removeProperty('--map-height');
  }
  refresh();
  return { refresh, dispose, reset, el };
}
module.exports = { mapDivider };
