'use strict';
function paneGrid(panes, width, height, minimum) {
  const W = Math.max(1, Math.round(width)), H = Math.max(1, Math.round(height));
  const PW = minimum?.width ?? 280, PH = minimum?.height ?? 230; // preview minimums
  const sum = a => a.reduce((s, v) => s + v, 0);
  const isPrev = p => p.id === 'preview' && !p.collapsed;
  const P = panes.map(p => ({
    id: p.id, zone: p.zone, collapsed:p.collapsed,
    w: Math.max(1, Math.round(p.width ?? (p.zone === 'center' ? 320 : 240))),
    h: Math.max(1, Math.round(p.height ?? (p.zone === 'top' || p.zone === 'bottom' ? 160 : 200)))
  }));
  const dw = p => isPrev(p) ? Math.max(p.w, PW) : p.w;
  const dh = p => isPrev(p) ? Math.max(p.h, PH) : p.h;
  const fw = p => isPrev(p) ? PW : Math.min(dw(p), p.id==='drawer'?160:40);
  const fh = p => isPrev(p) ? PH : Math.min(dh(p), p.id==='drawer'?(p.w<150?170:100):28);
  // A drawer with an explicit size must not consume the spare space just
  // because it was moved before its flexible neighbor.
  const abs = list => {
    for (const use of [isPrev, p=>!p.collapsed && p.id!=='drawer' && p.id!=='strip',
                       p=>!p.collapsed && p.id!=='drawer', p=>!p.collapsed]) {
      const i=list.findIndex(use);
      if(i>=0)return i;
    }
    return 0;
  };

  // Fit desired sizes into space: slack to absorber, else shrink toward floors, else overflow at floors.
  function fit(des, flo, space, ai) {
    const n = des.length; if (!n) return [];
    const D = sum(des), F = sum(flo);
    let out;
    if (space >= D) { out = des.slice(); out[ai] += space - D; }
    else if (space >= F) { const t = (space - F) / (D - F || 1); out = des.map((d, i) => flo[i] + (d - flo[i]) * t); }
    else out = flo.slice();
    const target = space >= F ? space : F;
    const base = out.map(Math.floor);
    let rem = target - sum(base);
    const order = out.map((v, i) => [v - base[i], i]).sort((a, b) => b[0] - a[0]).map(e => e[1]);
    for (let k = 0; rem > 0; k = (k + 1) % n) { base[order[k]]++; rem--; }
    return base;
  }

  // Narrow: single vertical stack, top panes first, then preview, then the rest in user order.
  if (W < 620) {
    const top = P.filter(p => p.zone === 'top');
    const rest = P.filter(p => p.zone !== 'top');
    const pi = rest.findIndex(isPrev);
    const seq = [...top, ...(pi >= 0 ? [rest[pi], ...rest.slice(0, pi), ...rest.slice(pi + 1)] : rest)];
    const colW = Math.max(W, seq.some(isPrev) ? PW : 0);
    return {
      columns: colW + 'px',
      rows: seq.map(p => dh(p) + 'px').join(' '),
      areas: seq.map(p => `"${p.id}"`).join(' ')
    };
  }

  const by = z => P.filter(p => p.zone === z);
  const top = by('top'), bottom = by('bottom'), left = by('left'), center = by('center'), right = by('right');
  const mid = [...left, ...center, ...right];

  // Middle columns: left stack | center peers | right stack.
  const cols = [];
  if (left.length) cols.push({ ps: left, d: Math.max(...left.map(dw)), f: Math.max(...left.map(fw)) });
  center.forEach(p => cols.push({ ps: [p], d: dw(p), f: fw(p) }));
  if (right.length) cols.push({ ps: right, d: Math.max(...right.map(dw)), f: Math.max(...right.map(fw)) });
  let widths = [], middleW = 0, aiMid = 0;
  if (cols.length) {
    aiMid = cols.findIndex(c => c.ps.some(isPrev)); if (aiMid < 0) aiMid = Math.max(0,cols.findIndex(c=>c.ps.some(p=>!p.collapsed)));
    widths = fit(cols.map(c => c.d), cols.map(c => c.f), W, aiMid);
    middleW = sum(widths);
  }
  const GW = Math.max(W, middleW, sum(top.map(fw)), sum(bottom.map(fw)));
  if (cols.length && middleW < GW) { widths[aiMid] += GW - middleW; middleW = GW; }
  const topW = fit(top.map(dw), top.map(fw), GW, abs(top));
  const botW = fit(bottom.map(dw), bottom.map(fw), GW, abs(bottom));

  // Vertical bands: top row | middle | bottom row; middle absorbs slack (preview).
  const bands = [];
  if (top.length) bands.push({ d: Math.max(...top.map(dh)), f: Math.max(...top.map(fh)) });
  if (mid.length) {
    const ld = sum(left.map(dh)), rd = sum(right.map(dh)), lf = sum(left.map(fh)), rf = sum(right.map(fh));
    const cd = Math.max(0, ...center.map(dh)), cf = Math.max(0, ...center.map(fh));
    bands.push({ d: Math.max(ld, rd, cd, 1), f: Math.max(lf, rf, cf) });
  }
  if (bottom.length) bands.push({ d: Math.max(...bottom.map(dh)), f: Math.max(...bottom.map(fh)) });
  const active = group => group.some(p=>!p.collapsed);
  const aiV = minimum && top.some(isPrev) ? 0 : minimum && bottom.some(isPrev) ? bands.length-1 :
    active(mid) ? (top.length ? 1 : 0) : active(top) ? 0 : bands.length - 1;
  const hv = fit(bands.map(b => b.d), bands.map(b => b.f), H, aiV);
  let k = 0;
  const topH = top.length ? hv[k++] : 0;
  const midH = mid.length ? hv[k++] : 0;
  const botH = bottom.length ? hv[k++] : 0;
  const leftH = fit(left.map(dh), left.map(fh), midH, abs(left));
  const rightH = fit(right.map(dh), right.map(fh), midH, abs(right));

  // Integer pixel rectangles.
  const rects = [];
  let x = 0, y = topH;
  top.forEach((p, i) => { rects.push({ id: p.id, x0: x, y0: 0, x1: x + topW[i], y1: topH }); x += topW[i]; });
  left.forEach((p, i) => { rects.push({ id: p.id, x0: 0, y0: y, x1: widths[0], y1: y + leftH[i] }); y += leftH[i]; });
  let cx = left.length ? widths[0] : 0;
  center.forEach((p, i) => {
    const w = widths[(left.length ? 1 : 0) + i];
    rects.push({ id: p.id, x0: cx, y0: topH, x1: cx + w, y1: topH + midH }); cx += w;
  });
  y = topH;
  const rx = GW - (right.length ? widths[widths.length - 1] : 0);
  right.forEach((p, i) => { rects.push({ id: p.id, x0: rx, y0: y, x1: GW, y1: y + rightH[i] }); y += rightH[i]; });
  x = 0; const yBot = topH + midH;
  bottom.forEach((p, i) => { rects.push({ id: p.id, x0: x, y0: yBot, x1: x + botW[i], y1: yBot + botH }); x += botW[i]; });

  // Sorted unique cuts -> tracks + area matrix (exact tiling, no gaps/overlaps).
  const cuts = (vals, max) => [...new Set([0, max, ...vals])].sort((a, b) => a - b);
  const xs = cuts(rects.flatMap(r => [r.x0, r.x1]), GW);
  const ys = cuts(rects.flatMap(r => [r.y0, r.y1]), topH + midH + botH);
  const tracks = cs => cs.slice(1).map((v, i) => (v - cs[i]) + 'px').join(' ');
  const areas = [];
  for (let j = 0; j < ys.length - 1; j++) {
    const row = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2, my = (ys[j] + ys[j + 1]) / 2;
      const r = rects.find(r => mx >= r.x0 && mx < r.x1 && my >= r.y0 && my < r.y1);
      row.push(r ? r.id : '.');
    }
    areas.push('"' + row.join(' ') + '"');
  }
  return { columns: tracks(xs), rows: tracks(ys), areas: areas.join(' ') };
}
module.exports={paneGrid};
