function drawerGrid(fit, left, narrow, rail) {
  const z = String((fit.preference || {}).zone || '').toLowerCase(), x = fit.axis === 'x'
  const d = fit.size + 'px', r = (rail > 0 ? Math.round(rail) : 276) + 'px', f = 'minmax(0,1fr)'
  const q = (n) => '"' + n.join(' ') + '"', T = []
  if (x) {
    const s = !left ? (z === 'right' ? 2 : 1) : z === 'left' ? 0 : z === 'center' ? 1 : 2
    if (left && s > 0) T.push([r, 'rail'])
    if (s === 2) T.push([f, 'preview'], [d, 'drawer'])
    else { T.push([d, 'drawer']); if (left && !s) T.push([r, 'rail']); T.push([f, 'preview']) }
    return { columns: T.map((t) => t[0]).join(' '), rows: f, areas: q(T.map((t) => t[1])) }
  }
  const pv = narrow ? 'minmax(210px,1fr)' : 'minmax(230px,1fr)', n = narrow ? 1 : left ? 2 : 1
  const fill = (a) => Array(n).fill(a), top = z === 'top' || z === 'start'
  const head = top ? [[d, fill('drawer')]] : []
  const tail = top ? [] : [[d, fill('drawer')]]
  const mid = narrow
    ? (left ? [[pv, fill('preview')], ['minmax(270px, 60vh)', fill('rail')]] : [[pv, fill('preview')]])
    : [[pv, left ? ['rail', 'preview'] : fill('preview')]]
  const R = head.concat(mid, tail)
  const columns = narrow ? f : left ? r + ' ' + f : f
  return { columns: columns, rows: R.map((t) => t[0]).join(' '), areas: R.map((t) => q(t[1])).join(' ') }
}
module.exports={drawerGrid};
