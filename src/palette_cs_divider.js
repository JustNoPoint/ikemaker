module.exports = { csDivider };

function csDivider(grid, tools, preview, bridge, installDivider) {
  const GAP = 6;
  const VARS = ['--cs-tools-width', '--cs-tools-height', '--cs-preview-height'];
  let disposed = false, temp = null;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const state = () => bridge.getState() || {};
  const setVar = (n, v) => { if (grid.style.getPropertyValue(n) !== v) grid.style.setProperty(n, v); };
  const delVar = n => { if (grid.style.getPropertyValue(n) !== '') grid.style.removeProperty(n); };
  const clearVars = () => VARS.forEach(delVar);

  const geom = () => {
    if (disposed || !grid.isConnected || !tools.isConnected || !preview.isConnected || !grid.getClientRects().length) return null;
    if (tools.hasAttribute('data-pane-closed') || preview.classList.contains('sprite-viewer-expanded')) return null;
    const cs = getComputedStyle(grid);
    const wide = matchMedia('(min-width:901px)').matches;
    const side = grid.dataset.csTools;
    const horiz = wide && (side === 'left' || side === 'right');
    const edge = side === 'right' || side === 'bottom' ? 'start' : 'end';
    let key, min, max, initial, available = 0;
    if (horiz) {
      key = 'x'; min = 130; // A right-side palette list can widen the masks column independently.
      const maskWidth = parseFloat(cs.getPropertyValue('--pw-cs-right')) || 180;
      max = grid.clientWidth - Math.ceil(Math.max(180,maskWidth)) - 236;
      initial = Math.round((parseFloat(cs.getPropertyValue('--pw-grid')) || 160) + 202);
    } else {
      key = wide ? 'y' : 'narrow';
      available = wide ? Math.floor(parseFloat(cs.getPropertyValue('--cs-fit-height'))) - GAP : Math.max(400, innerHeight - 100);
      if (!Number.isFinite(available)) return null;
      min = 62; max = available - 78; initial = Math.round(available / 2);
    }
    if (max < min) return null;
    const saved = (state().pwCsSizes || {})[key];
    const base = temp != null ? temp : Number.isFinite(saved) ? saved : initial;
    return { axis: horiz ? 'x' : 'y', edge, size: Math.round(clamp(base, min, max)), min, max, initial, key, available };
  };
  const read = () => {
    const g = geom();
    return g && { axis: g.axis, edge: g.edge, size: g.size, min: g.min, max: g.max, initial: g.initial };
  };

  const sync = installDivider(grid, 'pwCsSplit', 'tools and canvas', read, change);
  const el = grid.querySelector('[data-pane-divider="pwCsSplit"]');

  el.style.gridArea='';
  el.style.position='absolute';
  function refresh() {
    if (disposed) return;
    const g = geom();
    if (!g) { clearVars(); sync && sync(); return; }
    if (g.axis === 'x') {
      setVar('--cs-tools-width', g.size + 'px');
      delVar('--cs-tools-height'); delVar('--cs-preview-height');
    } else {
      setVar('--cs-tools-height', g.size + 'px');
      setVar('--cs-preview-height', g.available - g.size + 'px');
      delVar('--cs-tools-width');
    }
    if (el) {
      const gr = grid.getBoundingClientRect(), tr = tools.getBoundingClientRect();
      const ox = grid.scrollLeft - grid.clientLeft - gr.left;
      const oy = grid.scrollTop - grid.clientTop - gr.top;
      if (g.axis === 'x') {
        el.style.left = (g.edge === 'end' ? tr.right : tr.left - GAP) + ox + 'px';
        el.style.top = grid.scrollTop + 'px';
        el.style.width = GAP + 'px';
        el.style.height = grid.clientHeight + 'px';
      } else {
        el.style.top = (g.edge === 'end' ? tr.bottom : tr.top - GAP) + oy + 'px';
        el.style.left = grid.scrollLeft + 'px';
        el.style.height = GAP + 'px';
        el.style.width = grid.clientWidth + 'px';
      }
    }
    sync && sync();
  }

  function change(size, phase) {
    if (disposed) return;
    if (phase === 'cancel') { temp = null; refresh(); return; }
    if (!Number.isFinite(size)) return;
    const g = geom();
    if (!g) { temp = null; refresh(); return; }
    const s = Math.round(clamp(size, g.min, g.max));
    if (phase === 'commit') {
      temp = null;
      const st = state();
      if ((st.pwCsSizes || {})[g.key] !== s) bridge.setState({ ...st, pwCsSizes: { ...st.pwCsSizes, [g.key]: s } });
    } else temp = s;
    refresh();
  }

  function reset() {
    if (disposed) return;
    temp = null;
    const st = state();
    if (st.pwCsSizes && Object.keys(st.pwCsSizes).length) bridge.setState({ ...st, pwCsSizes: {} });
    refresh();
  }

  function dispose() {
    if (disposed) return;
    disposed = true; temp = null;
    window.removeEventListener('resize',refresh);
    ro.disconnect(); mo.disconnect();
    sync && sync();
    if (el) el.remove();
    clearVars();
  }

  window.addEventListener('resize',refresh);
  const ro = new ResizeObserver(() => refresh());
  [grid, tools, preview, grid.closest('.palette-desk')?.querySelector(':scope > [data-section=embedded]')].filter(Boolean).forEach(n => ro.observe(n));
  const mo = new MutationObserver(() => refresh());
  mo.observe(grid, { attributes: true, attributeFilter: ['data-cs-tools', 'style', 'class'] });
  mo.observe(tools, { attributes: true, attributeFilter: ['data-pane-closed'] });
  mo.observe(preview, { attributes: true, attributeFilter: ['class'] });

  refresh();
  return { refresh, reset, dispose, el };
}
