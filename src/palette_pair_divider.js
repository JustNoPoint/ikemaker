'use strict';
function pairDivider(grid, els, bridge, installDivider) {
  const [banks, preview] = els;
  const owned = new Set();
  let axis = 'x', edge = 'end', temp = null, sync = () => {};
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sep = () => grid.querySelector('[data-pane-divider="pwPairSplit"]');
  const saved = () => (bridge.getState()?.pwPairSize || {})[axis];

  function read() {
    if (!grid.dataset.bankZone) return null;
    const b = banks.getBoundingClientRect(), p = preview.getBoundingClientRect();
    if (!b.width || !b.height || !p.width || !p.height) return null;
    if (banks.hasAttribute('data-pane-closed') || preview.hasAttribute('data-pane-closed')) return null;
    const st = grid.dataset.bankStack, z = st || grid.dataset.bankZone;
    axis = st === 'top' || st === 'bottom' ? 'y' : 'x';
    edge = z === 'left' || z === 'top' ? 'end' : 'start';
    return {
      axis, edge,
      size: Math.round(axis === 'x' ? b.width : b.height),
      min: axis === 'x' ? 40 : 56,
      max: axis === 'x' ? grid.clientWidth - 120 : 415,
      initial: axis === 'x' ? (parseInt(getComputedStyle(grid).getPropertyValue('--pw-grid'), 10) || 160) + 244 : 220
    };
  }

  function vars(v) {
    for (const k of owned) if (!(k in v)) grid.style.removeProperty(k);
    owned.clear();
    for (const k in v) { grid.style.setProperty(k, v[k]); owned.add(k); }
  }

  function clear() {
    temp = null;
    vars({});
    const s = sep(); if (s) s.style.display = 'none';
  }

  function refresh() {
    const r = read(), s = sep();
    if (!r) { clear(); sync(); return; }
    const preferred=temp ?? saved();
    const size=clamp(Math.round(Number.isFinite(preferred)?preferred:r.initial),r.min,r.max);
    vars(r.axis === 'x'
      ? { '--banks-width': size + 'px' }
      : { '--banks-height': size + 'px', '--proof-height': (535 - size) + 'px' });
    if (s) {
      const g = grid.getBoundingClientRect(), b = banks.getBoundingClientRect();
      const off = r.edge === 'end' ? 3 : -3;
      const pos = (r.axis === 'x'
        ? (r.edge === 'end' ? b.right - g.left : b.left - g.left)
        : (r.edge === 'end' ? b.bottom - g.top : b.top - g.top)) + off;
      s.style.display = '';
      s.style.position = 'absolute';
      s.style.gridArea = '';
      s.style.width=r.axis==='x'?'6px':'auto';
      s.style.height=r.axis==='y'?'6px':'auto';
      s.style.margin = '0';
      if (r.axis === 'x') {
        s.style.left = pos + 'px'; s.style.right = 'auto';
        s.style.top = '0'; s.style.bottom = '0';
        s.style.transform = 'translateX(-50%)';
      } else {
        s.style.top = pos + 'px'; s.style.bottom = 'auto';
        s.style.left = '0'; s.style.right = '0';
        s.style.transform = 'translateY(-50%)';
      }
    }
    sync();
  }

  function change(size, phase) {
    if (phase === 'commit') {
      const st = bridge.getState()||{};
      bridge.setState({ ...st, pwPairSize: { ...(st.pwPairSize || {}), [axis]: size } });
      temp = null;
    } else temp = phase === 'cancel' ? null : size;
    refresh();
  }

  function reset() {
    temp = null;
    const st = {...bridge.getState()};
    delete st.pwPairSize;
    bridge.setState(st);
    refresh();
  }

  sync = installDivider(grid, 'pwPairSplit', 'banks and preview', read, change);
  return { refresh, reset, clear };
}
module.exports={pairDivider};
