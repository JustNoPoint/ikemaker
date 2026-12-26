'use strict';
function masterDivider(desk, master, live, list, bridge, installDivider) {
  const VAR = '--master-size';
  let disposed = false, dragging = false, size = 0, saved = 0, key = 'side', el = null;

  const vis = n => !!n && n.isConnected && !n.hidden && !n.hasAttribute('data-pw-folded') && n.offsetHeight > 0;
  const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)));
  const state = () => bridge.getState() || {};

  const read = () => {
    if (disposed || !vis(master) || !live.open || !live.getClientRects().length) return null;
    const p = desk.dataset.listPlacement;
    const stacked = p === 'top' || p === 'bottom';
    const budget = desk.clientHeight - (stacked ? (list ? list.offsetHeight : 0) + 12 : 6);
    const min = 62, max = budget - 80;
    if (max < min) return null;
    key = stacked ? 'stacked' : 'side';
    const initial = clamp(budget / 2, min, max);
    const pref = (state().pwMasterSize || {})[key];
    const want = clamp(Number.isFinite(pref) ? pref : initial, min, max);
    if (!dragging) size = saved = want;
    return { axis: 'y', edge: desk.hasAttribute('data-master-below') ? 'start' : 'end', size: dragging ? clamp(size, min, max) : want, min, max, initial };
  };

  const refresh = () => {
    const r = read();
    if (r) {
      el.hidden=false;
      size = r.size;
      desk.style.setProperty(VAR, size + 'px');
      if (el) {
        const d = desk.getBoundingClientRect(), m = master.getBoundingClientRect();
        el.style.top = (desk.hasAttribute('data-master-below') ? m.top - 6 : m.bottom) - d.top + desk.scrollTop - desk.clientTop + 'px';
        el.style.left = m.left - d.left + desk.scrollLeft - desk.clientLeft + 'px';
        el.style.width = m.width + 'px';
        el.style.height = '6px';
      }
    } else desk.style.removeProperty(VAR);
    sync();
  };

  const change = (v, phase) => {
    if (disposed) return;
    if (phase === 'cancel') { dragging = false; size = saved; refresh(); return; }
    const r = read();
    if (!r) { dragging = false; refresh(); return; }
    size = clamp(v, r.min, r.max);
    if (phase === 'commit' || phase === 'end') {
      dragging = false; saved = size;
      const s = { ...state() };
      s.pwMasterSize = { ...(s.pwMasterSize || {}), [key]: size };
      bridge.setState(s);
    } else dragging = true;
    refresh();
  };

  const sync = installDivider(desk, 'pwMasterSplit', 'master candidate and Scratch', read, change);
  el = desk.querySelector('div[data-pane-divider="pwMasterSplit"]');

  el.style.gridArea='';
  el.style.position='absolute';
  const reset = () => {
    const s = { ...state() };
    delete s.pwMasterSize;
    bridge.setState(s);
    dragging = false; size = saved = 0;
    refresh();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true; dragging = false;
    sync();
    desk.style.removeProperty(VAR);
    if (el) { el.remove(); el = null; }
  };

  refresh();
  return { refresh, dispose, reset, el };
}
module.exports={masterDivider};
