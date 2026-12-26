'use strict';
function bindListDivider(desk, list, bridge, installDivider) {
  const VARS = { x: '--list-width', y: '--list-height' };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let preview = null, busy = false, disposed = false;

  const route = () => document.body.dataset.paletteRoute || '';
  const state = () => (bridge && bridge.getState && bridge.getState()) || {};
  const pref = (r, axis) => {
    const row = (state().pwListSizes || {})[r];
    const v = row && row[axis];
    return typeof v === 'number' && isFinite(v) ? v : null;
  };
  const zone = () => {
    switch (list.dataset.paneZone) {
      case 'left':   return { axis: 'x', edge: 'end' };
      case 'right':  return { axis: 'x', edge: 'start' };
      case 'top':    return { axis: 'y', edge: 'end' };
      case 'bottom': return { axis: 'y', edge: 'start' };
      default:       return null;
    }
  };

  function read() {
    const r = route();
    if (document.body.dataset.paletteGroup==='management' || !list.getClientRects().length || list.hidden || !list.open || desk.hidden) return null;
    if (r !== 'editing' && r !== 'layout' && r !== 'cs') return null; // excludes management
    const g = zone();
    if (!g) return null;
    if (g.axis === 'x' && !window.matchMedia('(min-width:901px)').matches) return null;
    const rect = list.getBoundingClientRect();
    const min = g.axis === 'x' ? 40 : 56;
    const max = g.axis === 'x'
      ? desk.clientWidth - (r === 'layout' ? 155 : 570)
      : Math.floor(0.45 * desk.clientHeight);
    return {
      axis: g.axis, edge: g.edge,
      size: Math.round(g.axis === 'x' ? rect.width : rect.height),
      min, max: Math.max(min, max),
      initial: g.axis === 'x' ? 180 : 155
    };
  }

  const setVar = (name, px) => {
    const next = px == null ? '' : px + 'px';
    if (desk.style.getPropertyValue(name) !== next) {
      if (next) desk.style.setProperty(name, next);
      else desk.style.removeProperty(name);
    }
  };

  function refresh() {
    if (busy || disposed) return;
    busy = true; // guard against observer/sync re-entry
    try {
      const info = read();
      const el = desk.querySelector('[data-pane-divider="palListSplit"]');
      if (!info) {
        preview = null;
        setVar(VARS.x, null);
        setVar(VARS.y, null);
        if (el) el.style.display = 'none';
      } else {
        const want = preview != null ? preview : pref(route(), info.axis);
        const size = clamp(want != null ? want : info.initial, info.min, info.max);
        setVar(VARS.x, info.axis === 'x' ? size : null);
        setVar(VARS.y, info.axis === 'y' ? size : null);
        if (el) {
          // measure after projection so the edge reflects the projected size
          const dr = desk.getBoundingClientRect(), lr = list.getBoundingClientRect();
          const ox = desk.scrollLeft - desk.clientLeft - dr.left;
          const oy = desk.scrollTop - desk.clientTop - dr.top;
          el.style.display = '';
          el.style.position = 'absolute';
          el.style.gridArea = '';
          el.style.margin = '0';
          if (info.axis === 'x') {
            el.style.width = '6px';
            el.style.height = lr.height + 'px';
            el.style.left = ((info.edge === 'end' ? lr.right : lr.left) + ox - 3) + 'px';
            el.style.top = (lr.top + oy) + 'px';
          } else {
            el.style.height = '6px';
            el.style.width = lr.width + 'px';
            el.style.top = ((info.edge === 'end' ? lr.bottom : lr.top) + oy - 3) + 'px';
            el.style.left = (lr.left + ox) + 'px';
          }
        }
      }
      sync();
    } finally { busy = false; }
  }

  function change(size, phase) {
    const info = read();
    if (!info) { preview = null; refresh(); return; }
    const n = Number(size);
    const v = clamp(Math.round(isFinite(n) ? n : info.size), info.min, info.max);
    if (phase === 'cancel') {
      preview = null;
    } else {
      preview = v;
      if (phase === 'commit') {
        const r = route(), st = state();
        const sizes = { ...(st.pwListSizes || {}) };
        sizes[r] = { ...(sizes[r] || {}), [info.axis]: v };
        bridge.setState({ ...st, pwListSizes: sizes });
        preview = null;
      }
    }
    refresh(); // projection only; resize clamping never auto-commits
  }

  function reset() {
    const r = route(), st = state();
    const sizes = { ...(st.pwListSizes || {}) };
    delete sizes[r];
    bridge.setState({ ...st, pwListSizes: sizes });
    preview = null;
    refresh();
  }

  function dispose() {
    disposed = true;
    const el = desk.querySelector('[data-pane-divider="palListSplit"]');
    if (el) el.remove();
    setVar(VARS.x, null);
    setVar(VARS.y, null);
    preview = null;
  }

  const sync = installDivider(desk, 'palListSplit', 'palette list', read, change);
  refresh();
  return { refresh, reset, dispose };
}
module.exports={bindListDivider};
