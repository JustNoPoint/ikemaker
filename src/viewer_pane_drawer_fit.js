'use strict';
function resolvePaneDrawerFit(fit, items, width) {
  const pref = fit.preference;
  const zone = pref.zone;
  const list = items || [];
  const drawer = list.find(p => p.id === 'drawer');
  const di = list.indexOf(drawer);
  const collapsed = drawer ? drawer.collapsed : pref.collapsed;
  const peers = list.filter(p => p.id !== 'drawer' && p.zone === zone && !p.collapsed);
  const narrow = width < 620;
  const row = zone === 'top' || zone === 'bottom';
  const side = zone === 'left' || zone === 'right';
  const axis = narrow || row || (side && peers.length > 0) ? 'y' : 'x';
  const stacked = axis === 'y' && !row;
  const size = collapsed ? 28
    : fit.axis === axis && !stacked ? fit.size
    : (pref[axis === 'x' ? 'width' : 'height'] ?? fit.size);
  let resizeZone;
  if (narrow || row) resizeZone = zone === 'top' ? 'top' : 'bottom';
  else if (stacked) {
    const exp = list.filter(p => p.zone === zone && !p.collapsed);
    resizeZone = exp[0] && exp[0].id === 'drawer' && peers.length > 0 ? 'top' : 'bottom';
  } else if (side) resizeZone = zone;
  else resizeZone = list.some((p, i) => i > di && p.id !== 'drawer' && p.zone === zone && !p.collapsed) ? 'left' : 'right';
  return { ...fit, axis, size, stacked, resizeZone };
}
module.exports={resolvePaneDrawerFit};
