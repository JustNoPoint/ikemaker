'use strict';
function galleryMemory(doc) {
  const MAX = 32, scrolls = new Map(), KINDS = ['primary', 'reference'];
  const nodes = { primary: null, reference: null }, hosts = { primary: null, reference: null };
  const keys = { primary: null, reference: null };
  let inv = null, arm = null, pointer = false;
  const ok = m => !!(m && m.inventoryHash != null && Array.isArray(m.images) && m.images.length);
  const keyOf = (k, m) => inv + '|' + k + '|' + m.page + '|' + m.images.map(i => i && i.imageId).join(',');
  function put(key, t, l) {
    if (!key) return;
    scrolls.delete(key); scrolls.set(key, { t, l });
    while (scrolls.size > MAX) scrolls.delete(scrolls.keys().next().value);
  }
  function get(key) {
    const v = key && scrolls.get(key);
    if (v) { scrolls.delete(key); scrolls.set(key, v); }
    return v;
  }
  function snapshot(k) {
    const n = nodes[k];
    if (n && n.isConnected && !n.hasAttribute('data-pane-closed') && keys[k]) put(keys[k], n.scrollTop, n.scrollLeft);
  }
  function forget() { for (const k of KINDS) { nodes[k] = null; hosts[k] = null; keys[k] = null; } }
  function clear() { scrolls.clear(); forget(); inv = null; arm = null; }
  function see(m) { if (m && m.inventoryHash != null && m.inventoryHash !== inv) { clear(); inv = m.inventoryHash; } }

  function pager() { return hosts.primary?.querySelector('.contact-pager-above'); }
  function restore(k) {
    if (!arm || k !== 'primary') return;
    const target = arm;
    arm = null;
    if (doc.activeElement && doc.activeElement !== doc.body) return;
    const bar = pager();
    const button = Array.from(bar?.querySelectorAll('button[data-page]') || [])
      .find(b => !b.disabled && b.dataset.page === target.page);
    (button || bar?.querySelector('select[data-page-select]:enabled'))?.focus({ preventScroll:true });
  }
  function bind(k, host, grid, m) {
    if (!ok(m) || !grid || !grid.isConnected || !host || !host.isConnected) return;
    snapshot(k);
    hosts[k] = host; nodes[k] = grid; keys[k] = keyOf(k, m);
    const v = get(keys[k]);
    if (v) { grid.scrollTop = v.t; grid.scrollLeft = v.l; }
    restore(k);
  }
  function attach(desk, m) {
    see(m);
    if (!desk || !desk.isConnected) return;
    bind('primary', desk, desk.querySelector('.contact'), m);
  }
  function reference(grid, m) { see(m); bind('reference', grid, grid, m); }
  function depart() { for (const k of KINDS) snapshot(k); forget(); }
  doc.addEventListener('scroll', e => {
    for (const k of KINDS) {
      const n = nodes[k];
      if (n && e.target === n && n.isConnected && !n.hasAttribute('data-pane-closed') && keys[k]) put(keys[k], n.scrollTop, n.scrollLeft);
    }
  }, true);
  doc.addEventListener('pointerdown', () => { pointer = true; arm = null; }, true);
  doc.addEventListener('keydown', () => { pointer = false; }, true);

  function remember(e) {
    const ctl = e.target.closest?.('button[data-page], select[data-page-select]');
    arm = ctl && pager()?.contains(ctl) && !pointer ? { page: ctl.dataset.page } : null;
  }
  doc.addEventListener('focusin', remember, true);
  doc.addEventListener('keydown', remember, true);
  return { attach, reference, depart, clear, snapshot };
}
module.exports = { galleryMemory };
