'use strict';
function soundInnerEdge(rects, narrow) {
  if (narrow) return null;
  const { rail, tools, preview } = rects ?? {};
  if (!rail || !tools || !preview) return null;

  const GAP = 6; // max seam gap (px)
  const MIN = 20; // min shared-edge overlap (px)
  const snug = (g) => g >= 0 && g <= GAP;

  const axes = [
    { axis: 'x', lo: 'left', hi: 'right', plo: 'top', phi: 'bottom' },
    { axis: 'y', lo: 'top', hi: 'bottom', plo: 'left', phi: 'right' },
  ];

  for (const { axis, lo, hi, plo, phi } of axes) {
    // Leading pane comes first along this axis.
    const [a, b, id, peer] =
      rail[lo] <= tools[lo]
        ? [rail, tools, 'rail', 'tools']
        : [tools, rail, 'tools', 'rail'];

    const gap = b[lo] - a[hi];
    const start = Math.max(a[plo], b[plo]);
    const span = Math.min(a[phi], b[phi]) - start;
    if (!snug(gap) || span < MIN) continue;

    // Internal edge only: both panes must also touch the same preview side
    // (stacked left/right of it, or side by side above/below it).
    const sameSide = (pLo, pHi) =>
      snug(preview[pLo] - a[pHi]) && snug(preview[pLo] - b[pHi]);
    if (!sameSide(plo, phi) &&
        !(snug(a[plo]-preview[phi]) && snug(b[plo]-preview[phi]))) continue;

    return { axis, edge: 'end', id, peer, start, span, at: (a[hi] + b[lo]) / 2 };
  }
  return null;
}
module.exports={soundInnerEdge};
