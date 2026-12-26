'use strict';
function installAirRailDivider(root, rail, installDivider, resize) {
  const THICKNESS = 6;
  const stacked = window.matchMedia('(max-width: 640px)');

  function placement() {
    switch (root.dataset.airRailSide) {
      case 'left':   return { axis: 'x', edge: 'end' };
      case 'right':  return { axis: 'x', edge: 'start' };
      case 'top':    return { axis: 'y', edge: 'end' };
      case 'bottom': return { axis: 'y', edge: 'start' };
      default:       return null;
    }
  }

  function measure() {
    const place = placement();
    if (!place) return null;
    if (rail.hasAttribute('data-layout-hidden') || rail.hasAttribute('data-pane-closed')) return null;
    if (!root.clientWidth || stacked.matches) return null;

    const railRect = rail.getBoundingClientRect();
    if (!railRect || (railRect.width === 0 && railRect.height === 0)) return null;
    const rootRect = root.getBoundingClientRect();

    let min, max, current, initial;
    if (place.axis === 'x') {
      const center = root.querySelector(':scope > .center');
      const centerWidth = center ? center.getBoundingClientRect().width : 0;
      min = 32;
      max = railRect.width + centerWidth - 32;
      current = railRect.width;
      initial = 245;
    } else {
      min = 32;
      max = root.clientHeight - (root.querySelector('#ikmUtilityStrip')?.offsetHeight || 0) - 32;
      current = railRect.height;
      initial = 230;
    }

    max = Math.round(max);
    if (max < min) return null;
    const clamp = (v) => Math.min(max, Math.max(min, Math.round(v)));

    return {
      axis: place.axis,
      edge: place.edge,
      min,
      max,
      size: clamp(current),
      initial: clamp(initial),
      railRect,
      rootRect
    };
  }

  function read() {
    const m = measure();
    if (!m) return null;
    return { axis: m.axis, edge: m.edge, min: m.min, max: m.max, size: m.size, initial: m.initial };
  }

  function change(size, phase) {
    const place = placement();
    if (place) resize(place.axis, size, phase);
  }

  const sync = installDivider(root, 'airSplit', 'animation editor', read, change);

  return function refresh() {
    const divider = root.querySelector(':scope > div[data-pane-divider="airSplit"]');
    if (!divider) return;

    divider.style.gridArea = '';

    const m = measure();
    if (!m) {
      divider.hidden = true;
      sync();
      return;
    }

    const { railRect, rootRect } = m;
    const offsetX = root.scrollLeft - root.clientLeft - rootRect.left;
    const offsetY = root.scrollTop - root.clientTop - rootRect.top;
    const half = THICKNESS / 2;
    const side = root.dataset.airRailSide;

    divider.style.position = 'absolute';
    if (m.axis === 'x') {
      const edgeX = side === 'left' ? railRect.right : railRect.left;
      divider.style.left = Math.round(edgeX + offsetX - half) + 'px';
      divider.style.top = Math.round(railRect.top + offsetY) + 'px';
      divider.style.width = THICKNESS + 'px';
      divider.style.height = Math.round(railRect.height) + 'px';
    } else {
      const edgeY = side === 'top' ? railRect.bottom : railRect.top;
      divider.style.left = Math.round(railRect.left + offsetX) + 'px';
      divider.style.top = Math.round(edgeY + offsetY - half) + 'px';
      divider.style.width = Math.round(railRect.width) + 'px';
      divider.style.height = THICKNESS + 'px';
    }

    divider.hidden = false;
    sync();
  };
}
module.exports={installAirRailDivider};
