'use strict';
function applyAirPrimaryGrid(root, railSide, rowHeight) {
  if (!root) return 'left';
  const SIDES = ['left', 'right', 'top', 'bottom'];
  let side = SIDES.includes(railSide) ? railSide : 'left';
  const q = (s) => root.querySelector(':scope > ' + s);
  const left = q('.left'), center = q('.center'), util = q('#ikmUtilityStrip');
  const dockL = q('[data-air-dock="left"]'), dockR = q('[data-air-dock="right"]');
  const gripL = q('[data-air-dock-grip="left"]'), gripR = q('[data-air-dock-grip="right"]');
  const reopen=q('[data-pane-reopen="airRail"]');
  const closed=left?.hasAttribute('data-pane-closed');
  const managed = [reopen,left, center, util, dockL, gripL, gripR, dockR];

  // Narrow workspace: stack a requested right rail below; left keeps the legacy layout.
  const width = root.clientWidth || root.getBoundingClientRect().width;
  if (width <= 640 && side === 'right') side = 'bottom';
  const hidden = !!left && left.hasAttribute('data-layout-hidden'); // hiding itself stays in existing CSS

  if (root.dataset.airRailSide !== side) root.dataset.airRailSide = side;

  // Touch only the properties this helper owns; compare first to avoid observer loops.
  const drop = (el, prop) => { if (el && el.style.getPropertyValue(prop)) el.style.removeProperty(prop); };
  const set = (el, prop, val) => {
    if (el && (el.style.getPropertyValue(prop) !== val || el.style.getPropertyPriority(prop) !== 'important'))
      el.style.setProperty(prop, val, 'important');
  };

  if (side === 'left' || hidden) {
    if (!root.hasAttribute('data-air-primary-grid')) return side;
    root.removeAttribute('data-air-primary-grid');
    // Legacy stylesheet owns the left/hidden layout (rail hidden, track omitted, docks included).
    drop(root, 'grid-template-columns');
    drop(root, 'grid-template-rows');
    for (const el of managed) drop(el, 'grid-area');
    return side;
  }

  if (!root.hasAttribute("data-air-primary-grid")) root.setAttribute("data-air-primary-grid","");
  const docks = root.hasAttribute('data-air-docks');
  const fill = 'minmax(0px, 1fr)';
  const railW = 'var(--air-sized-width,min(var(--viewer-left-width, var(--air-rail-width)), 48%))';
  const railRow = closed ? '26px' : rowHeight ? 'min('+rowHeight+'px, max(32px, 100% - 32px - '+(util?.offsetHeight||0)+'px))' : 'min(230px, 40%)';
  const stageRow = rowHeight ? 'minmax(32px, 1fr)' : 'minmax(160px, 1fr)';

  const cols = [];
  if (docks) cols.push('var(--air-dock-left, 0px)', 'var(--air-dock-grip-left, 0px)');
  const cMain = cols.length + 1;
  let rows, areaRail, areaCenter, areaUtil, cRail = cMain;
  if (side === 'right') {
    cols.push(fill, railW);
    cRail = cMain + 1;
    rows = ['minmax(0px, 1fr)', 'auto']; // utility row sits directly below center only
    areaCenter = `1 / ${cMain} / 2 / ${cMain + 1}`;
    areaRail = `1 / ${cRail} / -1 / ${cRail + 1}`; // rail spans all rows
    areaUtil = `2 / ${cMain} / 3 / ${cMain + 1}`;
  } else {
    cols.push(fill);
    const top = side === 'top';
    rows = top ? [railRow, stageRow, 'auto']
               : [stageRow, 'auto', railRow];
    const rRail = top ? 1 : 3, rCenter = top ? 2 : 1, rUtil = top ? 3 : 2;
    areaRail = `${rRail} / ${cMain} / ${rRail + 1} / ${cMain + 1}`;
    areaCenter = `${rCenter} / ${cMain} / ${rCenter + 1} / ${cMain + 1}`;
    areaUtil = `${rUtil} / ${cMain} / ${rUtil + 1} / ${cMain + 1}`;
  }
  if (docks) cols.push('var(--air-dock-grip-right, 0px)', 'var(--air-dock-right, 0px)');

  set(root, 'grid-template-columns', cols.join(' '));
  set(root, 'grid-template-rows', rows.join(' '));
  set(center, 'grid-area', areaCenter);
  set(left, 'grid-area', areaRail);
  set(reopen, 'grid-area', areaRail);
  set(util, 'grid-area', areaUtil);

  // Docks outermost, grips inward; both span every row. Clear stale areas when inactive.
  const span = (el, col) => {
    if (docks) set(el, 'grid-area', `1 / ${col} / -1 / ${col + 1}`);
    else drop(el, 'grid-area');
  };
  span(dockL, 1);
  span(gripL, 2);
  span(gripR, cRail + 1);
  span(dockR, cRail + 2);
  return side;
}
module.exports={applyAirPrimaryGrid};
