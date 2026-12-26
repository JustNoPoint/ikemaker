'use strict';
function soundStripEdge(rects, narrow, zone) {
  const s = rects && rects.strip;
  if (!s) return null;
  const MIN = 20, GAP = 2;

  const mk = (axis, edge, peer, gap, start, span, at) =>
    gap >= 0 && gap <= GAP && span >= MIN
      ? { gap, res: { axis, edge, start, span, at, peer } }
      : null;

  // horizontal boundary (axis y); d=1 peer below strip, d=-1 peer above
  const y = (id, d) => {
    const r = rects[id];
    if (!r) return null;
    const start = Math.max(s.left, r.left), span = Math.min(s.right, r.right) - start;
    return mk('y', d > 0 ? 'end' : 'start', id,
      d > 0 ? r.top - s.bottom : s.top - r.bottom, start, span,
      d > 0 ? (s.bottom + r.top) / 2 : (s.top + r.bottom) / 2);
  };
  // vertical boundary (axis x); d=1 peer right of strip, d=-1 peer left
  const x = (id, d) => {
    const r = rects[id];
    if (!r) return null;
    const start = Math.max(s.top, r.top), span = Math.min(s.bottom, r.bottom) - start;
    return mk('x', d > 0 ? 'end' : 'start', id,
      d > 0 ? r.left - s.right : s.left - r.right, start, span,
      d > 0 ? (s.right + r.left) / 2 : (s.left + r.right) / 2);
  };
  // [priority, candidate]: lower priority wins, then smallest gap (ties keep first)
  const pick = list => {
    let b = null;
    for (const [p, c] of list)
      if (c && (!b || p < b.p || (p === b.p && c.gap < b.gap)))
        b = { p, gap: c.gap, res: c.res };
    return b ? b.res : null;
  };

  if (narrow) // The stack scrolls, so the final row owns its bottom edge too.
    return {axis:'y',edge:'end',start:s.left,span:s.width,at:s.bottom-3,peer:'strip'};

  if (zone === 'top' || zone === 'bottom') {
    const d = zone === 'top' ? 1 : -1; // face the middle, prefer preview
    return pick([[0, y('preview', d)], [1, y('rail', d)], [1, y('tools', d)]]);
  }
  if (zone === 'left' || zone === 'right') // prefer axis y vs stacked rail/tools, else axis x vs preview
    return pick([[0, y('rail', 1)], [0, y('rail', -1)], [0, y('tools', 1)], [0, y('tools', -1)],
      [1, x('preview', zone === 'left' ? 1 : -1)]]);

  // center (wide): axis x, prefer preview
  return pick([[0, x('preview', 1)], [0, x('preview', -1)],
    [1, x('rail', 1)], [1, x('rail', -1)], [1, x('tools', 1)], [1, x('tools', -1)]]);
}
module.exports={soundStripEdge};
