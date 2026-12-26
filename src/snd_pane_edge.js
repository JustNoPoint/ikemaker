'use strict';
function soundEdge(id, rects, narrow) {
  // Only rail/tools may own a divider; preview never does.
  if (id !== 'rail' && id !== 'tools') return null;
  if (!rects) return null;

  var GAP = 8;   // max layout gap still considered "shared"
  var MIN = 20;  // minimum perpendicular overlap

  // Normalize a pane; closed/collapsed/degenerate panes are not neighbors.
  function norm(r) {
    if (!r || r.collapsed) return null;
    var l = r.left, t = r.top, ri = r.right, b = r.bottom;
    if (typeof l !== 'number') l = (typeof ri === 'number' && typeof r.width === 'number') ? ri - r.width : NaN;
    if (typeof ri !== 'number') ri = (typeof l === 'number' && typeof r.width === 'number') ? l + r.width : NaN;
    if (typeof t !== 'number') t = (typeof b === 'number' && typeof r.height === 'number') ? b - r.height : NaN;
    if (typeof b !== 'number') b = (typeof t === 'number' && typeof r.height === 'number') ? t + r.height : NaN;
    if (!(ri > l && b > t)) return null;
    return { left: l, top: t, right: ri, bottom: b };
  }

  var S = norm(rects[id]);
  if (!S) return null; // id closed or absent

  var peers = ['preview', id === 'rail' ? 'tools' : 'rail'];
  var best = null;

  // Ranking: adjacent preview first, then longest overlap,
  // then (narrow stacks) y-axis, then tightest gap.
  function consider(c) {
    if (!best) { best = c; return; }
    var cp = c.peer === 'preview' ? 1 : 0;
    var bp = best.peer === 'preview' ? 1 : 0;
    if (cp !== bp) { if (cp > bp) best = c; return; }
    if (c.span !== best.span) { if (c.span > best.span) best = c; return; }
    if (narrow) {
      var cy = c.axis === 'y' ? 1 : 0;
      var by = best.axis === 'y' ? 1 : 0;
      if (cy !== by) { if (cy > by) best = c; return; }
    }
    if (c.gap < best.gap) best = c;
  }

  for (var i = 0; i < peers.length; i++) {
    var pid = peers[i];
    var P = norm(rects[pid]);
    if (!P) continue; // neighbor closed/absent

    // Vertical shared edge (axis 'x'); overlap measured along y.
    var y0 = Math.max(S.top, P.top);
    var ys = Math.min(S.bottom, P.bottom) - y0;
    if (ys >= MIN) {
      var g = P.left - S.right; // peer to our right -> our end edge
      if (g >= 0 && g <= GAP) {
        consider({ axis: 'x', edge: 'end', start: y0, span: ys, at: (S.right + P.left) / 2, peer: pid, gap: g });
      }
      g = S.left - P.right; // peer to our left -> our start edge
      if (g >= 0 && g <= GAP) {
        consider({ axis: 'x', edge: 'start', start: y0, span: ys, at: (P.right + S.left) / 2, peer: pid, gap: g });
      }
    }

    // Horizontal shared edge (axis 'y'); overlap measured along x.
    // Handles narrow vertical stacks and rail/tools sitting in one row
    // above/below preview: each keeps its own start/span (distinct controls)
    // even though both share the same boundary coordinate `at`.
    var x0 = Math.max(S.left, P.left);
    var xs = Math.min(S.right, P.right) - x0;
    if (xs >= MIN) {
      var gy = P.top - S.bottom; // peer below -> our end (bottom) edge
      if (gy >= 0 && gy <= GAP) {
        consider({ axis: 'y', edge: 'end', start: x0, span: xs, at: (S.bottom + P.top) / 2, peer: pid, gap: gy });
      }
      gy = S.top - P.bottom; // peer above -> our start (top) edge
      if (gy >= 0 && gy <= GAP) {
        consider({ axis: 'y', edge: 'start', start: x0, span: xs, at: (P.bottom + S.top) / 2, peer: pid, gap: gy });
      }
    }
  }

  if (!best) return null; // no expanded, adjacent neighbor

  // rail<->tools (preview closed): expose a single divider, owned by the
  // leading pane (the one whose shared edge is its end edge). The trailing
  // pane returns null so the divider is never duplicated.
  if (best.peer !== 'preview' && best.edge === 'start') return null;

  return {
    axis: best.axis,
    edge: best.edge,
    start: best.start,
    span: best.span,
    at: best.at,
    peer: best.peer
  };
}
module.exports={soundEdge};
