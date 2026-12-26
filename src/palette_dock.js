'use strict';
/*
 * Workshop panes that can stand left, right, in the center or below it, on their own or stacked, each with its slim header.
 * Panes are placed by measured rectangles only: no control leaves its owner, so scroll, focus, selection and drafts stay as they are.
 * One arrangement per task is kept (pwDock.<task> in the Workshop layout preferences).
 * paletteDock() runs in the webview and must stay self-contained.
 *
 * cfg: { route, panes: [{ id, title, find(desk), flow, fold: { get(node), set(node, closed) } }], zones: { left, center, right, bottom },
 *        wide: { id: px or () => px }, a side is as wide as its widest pane until someone resizes it, low: px, height of the row below the center, tall: { id: px } in one column, across: the center's panes stand side by side, rest: the center pane that takes the remaining width,
 *        shut(id): closed until the person chooses otherwise, tray: { title, ids }: panes that can also move, close and open together,
 *        host(desk): the element the panes stand in when it is not the desk, origin(host): { x, y, gap } where they start in it, ready(desk): false while another view has the page,
 *        before(desk), after(desk, place), leave(desk), names(desk) }
 *        fixed: { id: node => px } panes in a column that take what their content needs until someone resizes them, keep: the one of them that gives way last,
 * A pane with flow is the one that holds others inside it: it stays in the page's flow so that they can stand elsewhere.
 */
function paletteDock(doc, bridge, paneHead, cfg) {
  const win = doc.defaultView, HEAD = 22, RAIL = 24, GAP = 6, ZONES = ['left', 'center', 'right', 'bottom'];
  const SAY = { left: 'Left side', center: 'Center', right: 'Right side', bottom: 'Below the center' };
  const known = new Map(cfg.panes.map(pane => [pane.id, pane])), heads = new Map(), bars = new Map(), texts = {}, kept = {};
  let tray = null, desk = null, inner = null, live = [], saved = null, last = null, drag = null, swallow = false, menu = null, raf = 0;

  // ---- arrangement
  const defaults = id => { for (const zone of ZONES) { const at = (cfg.zones[zone] || []).indexOf(id); if (at >= 0) return { zone, order: at + 1 }; } return { zone: 'bottom', order: 9 }; };
  function load() {
    if (saved) return saved;
    let stored = {};
    try { stored = (bridge.getState()?.pwDock || {})[cfg.route] || {}; } catch {}
    return saved = { size: { ...stored.size }, panes: Object.fromEntries(cfg.panes.map(({ id }) => [id, { ...defaults(id), ...(stored.panes?.[id] || {}) }])) };
  }
  function store() {
    const state = bridge.getState() || {};
    bridge.setState({ ...state, pwDock: { ...state.pwDock, [cfg.route]: { size: { ...saved.size }, panes: structuredClone(saved.panes) } } });
  }
  const nodeOf = id => live.find(item => item.id === id)?.node || null;
  const closed = id => { const { fold } = known.get(id), node = nodeOf(id); return fold && node ? fold.get(node) : load().panes[id].closed ?? Boolean(cfg.shut?.(id)); };
  const there = () => live.map(item => item.id);
  const inZone = zone => there().filter(id => load().panes[id].zone === zone).sort((a, b) => saved.panes[a].order - saved.panes[b].order);
  const renumber = (zone, ids) => ids.forEach((id, at) => { saved.panes[id].zone = zone; saved.panes[id].order = at + 1; });
  // The center never stays empty: what stood where the pane went comes in for it.
  function fillCenter(zone, moved) {
    if (inZone('center').length) return;
    for (const from of [zone, 'bottom', 'right', 'left']) {
      const id = inZone(from).find(item => item !== moved);
      if (id) { renumber('center', [id]); renumber(from, inZone(from)); return; }
    }
    renumber('center', [moved]);
  }
  // The tray: the tools that also act together. Its bar stands above its first tool, in the zone that holds most of them.
  const trayIds = () => (cfg.tray?.ids || []).filter(id => nodeOf(id));
  const trayZone = () => { const ids = trayIds(), count = zone => ids.filter(id => saved.panes[id].zone === zone).length; return ids.length ? ZONES.reduce((best, zone) => count(zone) > count(best) ? zone : best, saved.panes[ids[0]].zone) : null; };
  // All closed in one place: the bar alone remains, with a way back to each.
  const trayShut = () => { const ids = trayIds(); return ids.length > 0 && ids.every(id => closed(id) && saved.panes[id].zone === saved.panes[ids[0]].zone); };
  function moveTray(zone) {
    load();
    const ids = trayIds().sort((a, b) => ZONES.indexOf(saved.panes[a].zone) - ZONES.indexOf(saved.panes[b].zone) || saved.panes[a].order - saved.panes[b].order), from = new Set(ids.map(id => saved.panes[id].zone));
    renumber(zone, [...inZone(zone).filter(id => !ids.includes(id)), ...ids]);
    for (const side of from) if (side !== zone) renumber(side, inZone(side));
    for (const id of ids) delete saved.panes[id].grow;
    for (const side of [...from, zone]) if (side !== 'bottom') delete saved.size[side];
    fillCenter(zone, ids[0]);
    done();
  }
  function closeTray(value) { load(); for (const id of trayIds()) saved.panes[id].closed = value; done(); }
  function move(id, zone, peer, side) {
    load();
    const from = saved.panes[id].zone, ids = inZone(zone).filter(item => item !== id), at = peer ? ids.indexOf(peer) + (side === 'after' ? 1 : 0) : ids.length;
    ids.splice(at, 0, id);
    renumber(zone, ids);
    if (from !== zone) { renumber(from, inZone(from)); delete saved.panes[id].grow; }
    fillCenter(zone, id);
    if (from !== zone) { for (const side of [from, zone]) if (side !== 'bottom') delete saved.size[side]; }
    done();
  }
  function swap(a, b) {
    load();
    const one = saved.panes[a], two = saved.panes[b], keep = [one.zone, one.order, one.grow];
    Object.assign(one, { zone: two.zone, order: two.order, grow: two.grow }); Object.assign(two, { zone: keep[0], order: keep[1], grow: keep[2] });
    for (const pane of [one, two]) if (!pane.grow) delete pane.grow;
    if (one.zone !== two.zone) { const { left, right } = saved.size; delete saved.size.left; delete saved.size.right; if (one.zone !== 'left' && two.zone !== 'left' && left) saved.size.left = left; if (one.zone !== 'right' && two.zone !== 'right' && right) saved.size.right = right; }
    done();
  }
  function setClosed(id, value) {
    load();
    const { fold } = known.get(id), node = nodeOf(id), inside = node?.contains(doc.activeElement) || tray?.contains(doc.activeElement) || heads.get(id)?.head.contains(doc.activeElement);
    if (fold && node) fold.set(node, value);
    else if (value || cfg.shut) saved.panes[id].closed = value; else delete saved.panes[id].closed;
    done();
    const part = heads.get(id);
    if (!inside || !part) return;
    const to = value ? part.reopen : part.collapse, open = !value && [...node.querySelectorAll('button,input,select,textarea,summary,[tabindex="0"]')].find(item => !item.disabled && item.getClientRects().length);
    // The header may be gone: closed tools are named on their bar, and with headers off an open pane has none.
    (to.isConnected && !part.head.hidden ? to : value ? tray?.querySelector('[data-dock-reopen=' + id + ']') : open)?.focus({ preventScroll: true });
  }
  function done() { store(); place(); }
  function reset() {
    load(); saved = { size: {}, panes: Object.fromEntries(cfg.panes.map(({ id }) => [id, defaults(id)])) };
    for (const { id, node } of live) known.get(id).fold?.set(node, false);
    done();
  }

  // The pane a divider works against: the next open one, across any collapsed panes between them.
  const openAfter = (ids, at) => ids.slice(at + 1).find(id => !closed(id));
  // Height a side column leaves empty below its panes, as someone set it. A short column gives it back, never its panes.
  const spareOf = (zone, ids, h) => Math.max(0, Math.min(saved.size['free-' + zone] || 0, h - ids.filter(closed).length * HEAD - (ids.length - 1) * GAP - ids.filter(id => !closed(id)).length * 60));
  // ---- rectangles
  const off = () => doc.documentElement.dataset.ikmPaneHeaders === 'off';
  const narrow = () => win.innerWidth <= 900;
  const natural = id => (typeof cfg.wide[id] === 'function' ? cfg.wide[id]() : cfg.wide[id]) || 210;
  // Panes that ask for their content's height. They give way together when the column is short.
  let wants = {};
  function needs() { const out = {}; for (const { id, node } of live) if (cfg.fixed?.[id] && node.isConnected && !closed(id)) out[id] = cfg.fixed[id](node) + (off() ? 0 : HEAD); return out; }
  function split(ids, room, own, stacked) {
    const open = ids.filter(id => !closed(id)), free = Math.max(0, room - (ids.length - open.length) * HEAD - (ids.length - 1) * GAP);
    if (own && open.length > 1 && open.includes(cfg.rest) && !open.some(id => saved.panes[id].grow)) {
      const others = open.filter(id => id !== cfg.rest), want = others.reduce((sum, id) => sum + natural(id), 0), part = Math.min(1, free * .62 / want), sizes = Object.fromEntries(others.map(id => [id, Math.floor(natural(id) * part)]));
      return { ...sizes, [cfg.rest]: free - Object.values(sizes).reduce((sum, size) => sum + size, 0) };
    }
    const set = stacked && cfg.fixed ? open.filter(id => wants[id] && !saved.panes[id].grow) : [];
    if (set.length) {
      const others = open.filter(id => !set.includes(id)), spare = Math.max(0, free - others.length * 120), sizes = {}, sum = list => list.reduce((all, id) => all + wants[id], 0);
      const safe = set.includes(cfg.keep) && set.length > 1 ? Math.min(wants[cfg.keep], Math.floor(spare * .62)) : 0, part = list => Math.min(1, (spare - safe) / Math.max(1, sum(list)));
      const rest = safe ? set.filter(id => id !== cfg.keep) : set, by = part(rest);
      for (const id of rest) sizes[id] = Math.floor(wants[id] * by);
      if (safe) sizes[cfg.keep] = Math.min(wants[cfg.keep], spare - rest.reduce((all, id) => all + sizes[id], 0));
      const over = free - Object.values(sizes).reduce((all, size) => all + size, 0);
      if (!others.length) { sizes[open.at(-1)] += over; return sizes; }
      const weight = id => saved.panes[id].grow || cfg.share?.[id] || 1, all = others.reduce((total, id) => total + weight(id), 0);
      let left = over;
      others.forEach((id, at) => { sizes[id] = at === others.length - 1 ? left : Math.round(over * weight(id) / all); left -= sizes[id]; });
      return sizes;
    }
    const grow = id => saved.panes[id].grow || (open.reduce((sum, item) => sum + (saved.panes[item].grow || 0), 0) / Math.max(1, open.filter(item => saved.panes[item].grow).length) || cfg.share?.[id] || 1);
    const all = open.reduce((sum, id) => sum + grow(id), 0) || 1, out = {};
    let left = free;
    open.forEach((id, at) => { out[id] = at === open.length - 1 ? left : Math.min(left, Math.max(Math.min(60, free / open.length), Math.round(free * grow(id) / all))); left -= out[id]; });
    return out;
  }
  function column(ids, x, y, w, h, rail, plan, zone) {
    const mine = !rail && plan.tray.zone === zone ? ids.filter(id => trayIds().includes(id)) : [];
    if (mine.length && plan.tray.shut) { ids = ids.filter(id => !mine.includes(id)); skip(mine, plan, zone); h -= HEAD + GAP; plan.tray.at = { x, y: y + h + GAP, w, h: HEAD }; }
    else if (mine.length && plan.tray.bar) h -= HEAD;
    const side = !rail && (zone === 'left' || zone === 'right') && ids.some(id => !closed(id)), empty = side ? spareOf(zone, ids, h) : 0;
    const sizes = rail ? null : split(ids, h - empty, false, true);
    let top = y;
    ids.forEach((id, at) => {
      if (id === mine[0] && plan.tray.bar) { plan.tray.at = { x, y: top, w, h: HEAD }; top += HEAD; }
      const shut = closed(id), tall = rail ? Math.floor((h - (ids.length - 1) * GAP) / ids.length) : shut ? HEAD : sizes[id];
      plan.at[id] = { x, y: top, w, h: tall, shut, rail, zone };
      top += tall;
      const next = rail || shut ? null : openAfter(ids, at);
      if (next) plan.bars.push({ key: zone + id, axis: 'y', x, y: top, len: w, pair: [id, next], zone });
      else if (side && !shut) plan.bars.push({ key: zone + 'end', axis: 'y', x, y: at < ids.length - 1 || empty ? top : top - GAP, len: w, end: zone, last: id, now: empty });
      top += GAP;
    });
  }
  function skip(ids, plan, zone) { for (const id of ids) plan.at[id] = { x: 0, y: 0, w: 0, h: 0, shut: true, gone: true, zone }; }
  function row(ids, x, y, w, h, plan, zone = 'bottom') {
    const mine = plan.tray.zone === zone ? ids.filter(id => trayIds().includes(id)) : [];
    if (mine.length && plan.tray.shut) { skip(mine, plan, zone); ids = ids.filter(id => !mine.includes(id)); plan.tray.at = { x, y: y + h - HEAD, w, h: HEAD }; h -= HEAD + GAP; if (!ids.length) return; }
    else if (mine.length && plan.tray.bar) { plan.tray.at = { x, y, w, h: HEAD }; y += HEAD; h -= HEAD; }
    const shut = ids.filter(closed);
    if (shut.length === ids.length) { const each = Math.floor((w - (ids.length - 1) * GAP) / ids.length); ids.forEach((id, at) => { plan.at[id] = { x: x + at * (each + GAP), y, w: each, h: HEAD, shut: true, zone }; }); return; }
    const sizes = split(ids, w - shut.length * (RAIL - HEAD), zone === 'center');
    let left = x;
    ids.forEach((id, at) => {
      const shutNow = closed(id), wide = shutNow ? RAIL : sizes[id];
      plan.at[id] = { x: left, y, w: wide, h, shut: shutNow, rail: shutNow, zone };
      left += wide;
      const next = shutNow ? null : openAfter(ids, at);
      if (next) plan.bars.push({ key: zone + id, axis: 'x', x: left, y, len: h, pair: [id, next], zone });
      left += GAP;
    });
  }
  const trayPlan = () => { const zone = trayZone(), shut = trayShut(); return { zone, shut, bar: Boolean(zone) && (shut || !off()) }; };
  function wide(W, H) {
    const plan = { at: {}, bars: [], h: H, tray: trayPlan() }, z = Object.fromEntries(ZONES.map(zone => [zone, inZone(zone)]));
    const every = zone => z[zone].every(closed), want = side => !z[side].length ? 0 : every(side) ? RAIL : Math.max(140, saved.size[side] || Math.max(...z[side].filter(id => !closed(id)).map(natural)));
    let left = want('left'), right = want('right');
    const spare = W - 260 - GAP * 2, flex = (every('left') ? 0 : left) + (every('right') ? 0 : right), fixed = left + right - flex;
    if (flex && flex > spare - fixed) { const part = Math.max(0, spare - fixed) / flex; if (!every('left')) left = Math.max(110, Math.floor(left * part)); if (!every('right')) right = Math.max(110, Math.floor(right * part)); }
    const x = left ? left + GAP : 0, w = W - x - (right ? right + GAP : 0);
    if (z.left.length) { column(z.left, 0, 0, left, H, every('left'), plan, 'left'); if (!every('left')) plan.bars.push({ key: 'left', axis: 'x', x: left, y: 0, len: H, size: 'left', sign: 1, now: left }); }
    if (z.right.length) { column(z.right, W - right, 0, right, H, every('right'), plan, 'right'); if (!every('right')) plan.bars.push({ key: 'right', axis: 'x', x: W - right - GAP, y: 0, len: H, size: 'right', sign: -1, now: right }); }
    let low = 0;
    const lone = z.bottom.filter(id => !(plan.tray.shut && trayIds().includes(id))), barLow = plan.tray.zone === 'bottom' && plan.tray.bar ? HEAD : 0, shutLow = every('bottom'), shutMid = every('center');
    if (z.bottom.length) low = shutLow ? barLow + (lone.length ? HEAD + (barLow && plan.tray.shut ? GAP : 0) : 0) : shutMid ? H - (cfg.across ? 1 : z.center.length) * (HEAD + GAP) : Math.max(80, Math.min(H - 260, saved.size.bottom || Math.min(cfg.low, Math.round(H * .36)) + barLow));
    const mid = H - (low ? low + GAP : 0);
    if (cfg.across) row(z.center, x, 0, w, mid, plan, 'center'); else column(z.center, x, 0, w, mid, false, plan, 'center');
    if (low) { row(z.bottom, x, H - low, w, low, plan); if (!shutLow && !shutMid) plan.bars.push({ key: 'bottom', axis: 'y', x, y: H - low - GAP, len: w, size: 'bottom', sign: -1, now: low }); }
    return plan;
  }
  // Without room beside each other the panes stand in one column and the page scrolls.
  function tower(W) {
    const plan = { at: {}, bars: [], h: 0, tray: trayPlan() }, mine = trayIds();
    for (const zone of ZONES) for (const id of inZone(zone)) {
      if (plan.tray.bar && !plan.tray.at && mine.includes(id) && zone === plan.tray.zone) { plan.tray.at = { x: 0, y: plan.h, w: W, h: HEAD }; plan.h += HEAD + (plan.tray.shut ? GAP : 0); }
      if (plan.tray.shut && mine.includes(id)) { skip([id], plan, zone); continue; }
      const shut = closed(id), h = shut ? HEAD : saved.panes[id].tall || cfg.tall[id] || 300;
      plan.at[id] = { x: 0, y: plan.h, w: W, h, shut, zone };
      plan.h += h;
      if (!shut) plan.bars.push({ key: 'tall' + id, axis: 'y', x: 0, y: plan.h, len: W, tall: id, sign: 1, now: h });
      plan.h += GAP;
    }
    return plan;
  }

  // ---- drawing
  const put = (node, name, value) => { if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value); };
  let start = { x: 0, y: 0, gap: 0 };
  function box(node, at, y, h, flow) { put(node, '--dk-x', at.x + (flow ? 0 : start.x) + 'px'); put(node, '--dk-y', at.y + y + (flow ? start.gap : start.y) + 'px'); put(node, '--dk-w', at.w + 'px'); put(node, '--dk-h', Math.max(0, h) + 'px'); }
  function header(id) {
    let part = heads.get(id);
    if (part) return part;
    const { title } = known.get(id), make = (kind, label, html) => {
      const node = doc.createElement('button');
      node.type = 'button'; node.dataset[kind] = id; node.title = label; node.setAttribute('aria-label', label); node.innerHTML = html;
      return node;
    };
    const collapse = make('dockCollapse', 'Collapse ' + title, '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    const reopen = make('dockReopen', 'Reopen ' + title, '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span></span>');
    reopen.querySelector('span').textContent = title;
    part = { ...paneHead(doc, { id, title, kind: 'dockMenu', move: make('dockGrip', 'Move ' + title, ''), collapse, reopen }), collapse, reopen };
    part.head.dataset.dockPart = '';
    heads.set(id, part);
    if (texts[id]) part.show(texts[id]);
    return part;
  }
  function drawTray(state) {
    if (!state.at) { tray?.remove(); return; }
    if (!tray) {
      tray = doc.createElement('div');
      tray.className = 'pw-head pw-tray'; tray.dataset.dockPart = ''; tray.dataset.dockTray = ''; tray.setAttribute('role', 'group'); tray.setAttribute('aria-label', cfg.tray.title);
      const name = doc.createElement('b'), moveAll = doc.createElement('button'), all = doc.createElement('button'), list = doc.createElement('span');
      name.textContent = cfg.tray.title; list.className = 'pw-tray-list';
      moveAll.type = all.type = 'button'; moveAll.textContent = 'Move all'; moveAll.dataset.dockTrayMenu = ''; moveAll.setAttribute('aria-haspopup', 'menu'); all.dataset.dockTrayAll = '';
      tray.append(name, moveAll, all, list);
    }
    const all = tray.querySelector('[data-dock-tray-all]'), list = tray.lastChild, open = trayIds().some(id => !closed(id));
    all.textContent = open ? 'Collapse all' : 'Open all'; all.setAttribute('aria-expanded', String(open));
    const want = state.shut ? trayIds() : [];
    if ([...list.children].map(node => node.dataset.dockReopen).join() !== want.join()) list.replaceChildren(...want.map(id => {
      const node = doc.createElement('button');
      node.type = 'button'; node.dataset.dockReopen = id; node.textContent = known.get(id).title; node.title = 'Open ' + known.get(id).title;
      return node;
    }));
    box(tray, state.at, 0, HEAD);
    if (!tray.isConnected) desk.append(tray);
  }
  function divider(bar) {
    let node = bars.get(bar.key);
    if (!node) {
      node = doc.createElement('div');
      node.className = 'pw-dock-bar'; node.dataset.dockPart = ''; node.dataset.dockBar = bar.key;
      node.tabIndex = 0; node.setAttribute('role', 'separator'); node.setAttribute('aria-label', 'Resize panes');
      bars.set(bar.key, node);
    }
    node.dataset.axis = bar.axis;
    const title = id => known.get(id).title, at = last?.at[bar.pair?.[0] || bar.last || bar.tall], label = bar.pair ? 'Resize ' + title(bar.pair[0]) + ' and ' + title(bar.pair[1]) : bar.last || bar.tall ? 'Resize ' + title(bar.last || bar.tall) : 'Resize panes';
    if (node.getAttribute('aria-label') !== label) node.setAttribute('aria-label', node.title = label);
    node.setAttribute('aria-valuenow', Math.round(at ? bar.axis === 'x' ? at.w : at.h : bar.now)); node.setAttribute('aria-valuetext', node.getAttribute('aria-valuenow') + ' pixels');
    node.setAttribute('aria-orientation', bar.axis === 'x' ? 'vertical' : 'horizontal');
    box(node, bar.axis === 'x' ? { x: bar.x, y: bar.y, w: GAP } : { x: bar.x, y: bar.y, w: bar.len }, 0, bar.axis === 'x' ? bar.len : GAP);
    if (!node.isConnected) desk.append(node);
  }
  function place(again) {
    if (!desk) return;
    load();
    if (cfg.fixed) wants = needs();
    const small = narrow(), top = desk.getBoundingClientRect().top + win.scrollY;
    start = cfg.origin?.(desk) || start;
    desk.toggleAttribute('data-dock-tower', small);
    const W = Math.floor(desk.clientWidth) - start.x * 2, plan = small ? tower(W) : wide(W, Math.max(300, Math.floor(win.innerHeight - top - start.y - 28 - (doc.getElementById('ikmUtilityStrip')?.offsetHeight || 0))));
    last = plan;
    put(desk, '--dk-desk', plan.h + start.y + 'px');
    const bare = off();
    // Where each pane is scrolled to survives a place in which it needs no scrolling.
    for (const { id, node } of live) if (node.scrollHeight > node.clientHeight + 1 && node.clientHeight) kept[id] = node.scrollTop;
    for (const { id, node } of live) {
      const at = plan.at[id], part = header(id), bareNow = bare && !at.shut;
      part.head.toggleAttribute('data-head-closed', at.shut);
      part.head.toggleAttribute('data-head-rail', Boolean(at.rail));
      part.collapse.hidden = at.shut; part.reopen.hidden = !at.shut; part.head.hidden = bareNow || Boolean(at.gone);
      box(part.head, at, 0, at.shut ? at.h : HEAD);
      if (!part.head.isConnected) desk.append(part.head);
      node.classList.add('pw-docked');
      node.dataset.dockPane = id;
      node.toggleAttribute('data-dock-flow', Boolean(known.get(id).flow));
      node.toggleAttribute('data-dock-closed', at.shut);
      if (node.tagName === 'DETAILS' && !known.get(id).fold && !node.open) node.open = true;
      box(node, at, bareNow ? 0 : HEAD, at.shut ? 0 : at.h - (bareNow ? 0 : HEAD), known.get(id).flow);
    }
    for (const [id, part] of heads) if (!plan.at[id]) part.head.remove();
    drawTray(plan.tray);
    const used = new Set(plan.bars.map(bar => bar.key));
    plan.bars.forEach(divider);
    for (const [key, node] of bars) if (!used.has(key)) node.remove();
    cfg.after?.(inner || desk, plan);
    // Content wraps differently at its new width, so what it needs is asked once more.
    if (cfg.fixed && again !== true) { const now = needs(); if (Object.keys(now).some(id => Math.abs(now[id] - (wants[id] || 0)) > 2)) { place(true); return; } }
    for (const { id, node } of live) if (kept[id] && node.scrollTop !== kept[id]) node.scrollTop = kept[id];
  }
  const later = () => { if (!raf) raf = win.requestAnimationFrame(() => { raf = 0; place(); }); };
  const watch = new win.ResizeObserver(later);

  // ---- resizing
  function resizeBy(key, delta, from) {
    const bar = from || last?.bars.find(item => item.key === key);
    if (!bar) return;
    load();
    if (bar.size) saved.size[bar.size] = Math.round(Math.max(bar.size === 'bottom' ? 80 : 140, bar.now + bar.sign * delta));
    else if (bar.end) { const plan = from ? from.plan : last, room = inZone(bar.end).filter(id => !closed(id) && !plan.at[id].gone).reduce((sum, id) => sum + plan.at[id].h - 60, 0), free = Math.round(Math.max(0, Math.min(bar.now + room, bar.now - delta))); if (free) saved.size['free-' + bar.end] = free; else delete saved.size['free-' + bar.end]; }
    else if (bar.tall) saved.panes[bar.tall].tall = Math.round(Math.max(120, bar.now + delta));
    else {
      const side = bar.axis === 'x' ? 'w' : 'h', plan = from ? from.plan : last, [a, b] = bar.pair, sum = plan.at[a][side] + plan.at[b][side];
      for (const id of inZone(bar.zone)) if (!closed(id)) saved.panes[id].grow = Math.max(1, Math.round(plan.at[id][side]));
      const first = Math.round(Math.max(60, Math.min(sum - 60, plan.at[a][side] + delta)));
      saved.panes[a].grow = first; saved.panes[b].grow = Math.max(1, Math.round(sum - first));
    }
  }

  // ---- dragging a header
  let mark = null;
  function target(x, y, id) {
    if (!last || !desk) return null;
    const base = desk.getBoundingClientRect(), px = x - base.left - start.x, py = y - base.top - start.y;
    const group = id === null, mine = group ? trayIds() : [id];
    const hit = there().find(item => { const at = last.at[item]; return !mine.includes(item) && px >= at.x && px < at.x + at.w && py >= at.y && py < at.y + at.h; });
    if (!hit) return null;
    const at = last.at[hit], fx = (px - at.x) / at.w, fy = (py - at.y) / at.h, part = (dx, dy, dw, dh) => ({ x: at.x + at.w * dx, y: at.y + at.h * dy, w: at.w * dw, h: at.h * dh });
    const full = part(0, 0, 1, 1), title = known.get(hit).title, to = zone => group ? moveTray(zone) : move(id, zone);
    if (group && at.zone !== 'center') return { text: SAY[at.zone], at: full, run: () => to(at.zone) };
    if (!at.shut && !narrow()) {
      const row = inZone('center');
      if (at.zone === 'center' && !(cfg.across && (fx < .18 && hit !== row[0] || fx > .82 && hit !== row.at(-1)))) {
        if (fx < .18) return { text: SAY.left, at: part(0, 0, .18, 1), run: () => to('left') };
        if (fx > .82) return { text: SAY.right, at: part(.82, 0, .18, 1), run: () => to('right') };
        if (fy > .78) return { text: SAY.bottom, at: part(0, .78, 1, .22), run: () => to('bottom') };
      } else {
        const side = at.zone === 'bottom' || cfg.across && at.zone === 'center', f = side ? fx : fy;
        if (f < .22) return { text: (side ? 'Left of ' : 'Above ') + title, at: side ? part(0, 0, .22, 1) : part(0, 0, 1, .22), run: () => move(id, at.zone, hit, 'before') };
        if (f > .78) return { text: (side ? 'Right of ' : 'Below ') + title, at: side ? part(.78, 0, .22, 1) : part(0, .78, 1, .22), run: () => move(id, at.zone, hit, 'after') };
      }
    }
    if (group) return { text: SAY.center, at: full, run: () => to('center') };
    return { text: 'Swap with ' + title, at: full, run: () => swap(id, hit) };
  }
  function showMark(goal) {
    if (!goal) { mark?.remove(); mark = null; return; }
    if (!mark) { mark = doc.createElement('div'); mark.className = 'pw-dock-mark'; mark.dataset.dockPart = ''; mark.append(doc.createElement('span')); }
    mark.firstChild.textContent = goal.text;
    box(mark, goal.at, 0, goal.at.h);
    if (!mark.isConnected) desk.append(mark);
  }
  function endDrag() { showMark(null); desk?.removeAttribute('data-dock-dragging'); drag = null; }
  function onDown(event) {
    swallow = false;
    if (!desk || event.button !== 0 || drag) return;
    const bar = event.target.closest?.('[data-dock-bar]');
    if (bar && desk.contains(bar)) {
      const from = last.bars.find(item => item.key === bar.dataset.dockBar);
      if (!from) return;
      drag = { bar, from: { ...from, plan: last }, x: event.clientX, y: event.clientY, id: event.pointerId, undo: structuredClone(saved) };
      bar.setPointerCapture(event.pointerId); event.preventDefault();
      return;
    }
    const head = event.target.closest?.('.pw-head[data-dock-part]');
    if (!head || !desk.contains(head) || head.hasAttribute('data-head-closed')) return;
    const whole = 'dockTray' in head.dataset;
    const control = event.target.closest('button');
    if (control && !control.dataset.dockGrip) return;
    drag = { head, pane: whole ? null : head.dataset.headFor, x: event.clientX, y: event.clientY, id: event.pointerId };
  }
  function onMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (drag.bar) { resizeBy(null, drag.from.axis === 'x' ? dx : dy, drag.from); place(); return; }
    if (!drag.active) {
      if (dx * dx + dy * dy < 36) return;
      drag.active = true; closeMenu(); desk.setAttribute('data-dock-dragging', '');
      try { drag.head.setPointerCapture(event.pointerId); } catch {}
    }
    event.preventDefault();
    drag.goal = target(event.clientX, event.clientY, drag.pane);
    showMark(drag.goal);
  }
  function onUp(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const { bar, active, goal, head } = drag;
    endDrag();
    if (bar) { store(); return; }
    if (active) { swallow = true; if (goal && head.isConnected) goal.run(); }
  }
  function onCancel(event) {
    if (!drag || event && event.pointerId !== undefined && event.pointerId !== drag.id) return;
    const { undo, active } = drag;
    endDrag();
    if (undo) { saved = undo; place(); }
    if (active) swallow = true;
  }
  function onKey(event) {
    if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
    const bar = event.target.closest?.('[data-dock-bar]');
    if (!bar || !desk?.contains(bar)) return;
    const step = { x: { ArrowLeft: -16, ArrowRight: 16 }, y: { ArrowUp: -16, ArrowDown: 16 } }[bar.dataset.axis][event.key];
    if (!step) return;
    event.preventDefault(); resizeBy(bar.dataset.dockBar, step); done();
  }

  // ---- Move or swap menu
  function choices(id) {
    if (id === null) { load(); return [...ZONES.filter(zone => trayIds().some(item => saved.panes[item].zone !== zone)).map(zone => [SAY[zone], () => moveTray(zone)]), ['Reset pane positions', reset]]; }
    const at = load().panes[id], zone = at.zone, mates = inZone(zone), here = mates.indexOf(id), list = [];
    for (const to of ZONES) if (to !== zone) list.push([SAY[to], () => move(id, to)]);
    const side = (zone === 'bottom' || cfg.across && zone === 'center') && !narrow();
    if (here > 0) list.push([side ? 'Further left' : 'Further up', () => move(id, zone, mates[here - 1], 'before')]);
    if (here < mates.length - 1) list.push([side ? 'Further right' : 'Further down', () => move(id, zone, mates[here + 1], 'after')]);
    for (const other of there()) if (other !== id && !closed(other)) list.push(['Swap with ' + known.get(other).title, () => swap(id, other)]);
    for (const other of there()) if (closed(other)) list.push(['Reopen ' + known.get(other).title, () => setClosed(other, false)]);
    list.push(['Reset pane positions', reset]);
    return list;
  }
  function closeMenu(focus) {
    if (!menu) return;
    const { node, from } = menu;
    menu = null; node.remove();
    if (focus && from.isConnected) from.focus({ preventScroll: true });
  }
  function openMenu(from, id) {
    if (menu?.from === from) { closeMenu(true); return; }
    closeMenu();
    const node = doc.createElement('div');
    node.className = 'pw-dock-menu'; node.setAttribute('role', 'menu'); node.setAttribute('aria-label', id === null ? 'Move ' + cfg.tray.title : 'Move or swap ' + known.get(id).title);
    for (const [text, run] of choices(id)) {
      const item = doc.createElement('button');
      item.type = 'button'; item.setAttribute('role', 'menuitem'); item.textContent = text;
      item.addEventListener('click', () => { closeMenu(true); run(); });
      node.append(item);
    }
    node.addEventListener('keydown', event => {
      const items = [...node.children], at = items.indexOf(doc.activeElement), to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
      else if (to !== undefined) { event.preventDefault(); items[(to + items.length) % items.length].focus(); }
    });
    doc.body.append(node);
    const r = from.getBoundingClientRect(), w = node.offsetWidth, h = node.offsetHeight;
    node.style.left = Math.max(8, Math.min(r.right - w, win.innerWidth - w - 8)) + 'px';
    node.style.top = Math.max(8, r.bottom + h + 12 > win.innerHeight ? Math.min(r.top - h - 4, win.innerHeight - h - 8) : r.bottom + 4) + 'px';
    menu = { node, from };
    node.firstChild.focus();
  }
  function onClick(event) {
    if (!desk?.contains(event.target)) return;
    if (swallow && event.detail) { swallow = false; if (event.target.closest('.pw-head')) { event.preventDefault(); event.stopPropagation(); } return; }
    const button = event.target.closest('button');
    if (!button || !desk.contains(button)) return;
    const { dockCollapse, dockReopen, dockMenu, dockGrip } = button.dataset;
    if ('dockTrayMenu' in button.dataset) openMenu(button, null);
    else if ('dockTrayAll' in button.dataset) closeTray(trayIds().some(id => !closed(id)));
    else if (dockCollapse) setClosed(dockCollapse, true);
    else if (dockReopen) setClosed(dockReopen, false);
    else if (dockMenu || dockGrip) openMenu(button, dockMenu || dockGrip);
  }
  doc.addEventListener('pointerdown', event => { if (menu && !menu.node.contains(event.target) && !menu.from.contains(event.target)) closeMenu(); }, true);
  doc.addEventListener('pointerdown', onDown);
  doc.addEventListener('mousedown', event => { if (drag?.head) event.preventDefault(); });
  doc.addEventListener('pointermove', onMove);
  doc.addEventListener('pointerup', onUp);
  doc.addEventListener('pointercancel', onCancel);
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('ikmPresentationChanged', () => { if (desk) place(); });
  // Another control asks for a pane by name.
  doc.addEventListener('ikmDockShow', event => { if (!desk || !nodeOf(event.detail)) return; if (closed(event.detail)) setClosed(event.detail, false); event.preventDefault(); heads.get(event.detail)?.collapse.focus({ preventScroll: true }); });
  win.addEventListener('blur', () => { if (drag) onCancel(); });
  win.addEventListener('resize', later);

  // ---- life
  function clear(node) {
    node.classList.remove('pw-docked');
    for (const name of ['data-dock-pane', 'data-dock-closed', 'data-dock-flow']) node.removeAttribute(name);
    for (const name of ['--dk-x', '--dk-y', '--dk-w', '--dk-h']) node.style.removeProperty(name);
  }
  function leave() {
    if (!desk) return;
    if (drag) endDrag();
    closeMenu(); watch.disconnect();
    if (raf) { win.cancelAnimationFrame(raf); raf = 0; }
    live.forEach(item => clear(item.node));
    heads.forEach(part => part.head.remove()); tray?.remove(); bars.forEach(node => node.remove());
    desk.removeAttribute('data-dock'); desk.removeAttribute('data-dock-tower'); desk.style.removeProperty('--dk-desk');
    cfg.leave?.(inner);
    desk = inner = null; live = []; last = null;
  }
  function project(next) {
    if (!next || cfg.ready && !cfg.ready(next)) { leave(); return; }
    const host = cfg.host?.(next) || next;
    if (desk && (desk !== host || inner !== next)) leave();
    cfg.before?.(next);
    const now = cfg.panes.map(pane => ({ id: pane.id, node: pane.find(next) })).filter(item => item.node);
    if (!now.length) { leave(); return; }
    for (const item of live) if (!now.some(other => other.node === item.node)) clear(item.node);
    if (desk !== host) { desk = host; inner = next; desk.dataset.dock = cfg.route; watch.observe(desk); }
    live = now;
    place(); names();
  }
  function names() {
    if (!desk || !cfg.names) return;
    for (const [id, text] of Object.entries(cfg.names(inner) || {})) { texts[id] = text || ''; heads.get(id)?.show(texts[id]); }
  }
  // For the shared Arrange menu.
  function arrange() {
    const ids = there(), open = ids.filter(id => !closed(id)), title = id => known.get(id).title, swaps = [], moves = [];
    open.forEach((a, at) => open.slice(at + 1).forEach(b => swaps.push([title(a) + ' with ' + title(b), () => swap(a, b)])));
    for (const id of open) for (const zone of ZONES) if (zone !== saved.panes[id].zone) moves.push([title(id) + ': ' + SAY[zone].toLowerCase(), () => move(id, zone)]);
    const shuts = open.map(id => [title(id), () => setClosed(id, true)]);
    if (trayIds().length) {
      for (const [label, run] of choices(null).slice(0, -1)) moves.push([cfg.tray.title + ': ' + label.toLowerCase(), run]);
      if (trayIds().some(id => !closed(id))) shuts.push(['All ' + cfg.tray.title.toLowerCase(), () => closeTray(true)]);
    }
    return [['Swap', swaps], ['Move', moves], ['Close', shuts], ['Open', ids.filter(closed).map(id => [title(id), () => setClosed(id, false)])]];
  }
  const signature = () => desk ? JSON.stringify([load(), there().map(id => [id, closed(id)])]) : '';
  return { project, names, place: later, reset, arrange, signature, active: () => Boolean(desk) };
}

const styles = `
#sections#sections#sections>.palette-desk[data-dock]{display:block!important;position:relative!important;height:var(--dk-desk,600px)!important;min-height:0!important;max-height:none!important;overflow:hidden!important;padding:0!important}
#sections#sections#sections>.palette-desk[data-dock]:not([data-dock-tower]){margin-bottom:-10px!important}
#sections#sections#sections>.palette-desk[data-dock]>:not([data-section=live-edit],.pw-docked,[data-dock-part]){display:none!important}
#sections#sections#sections>.palette-desk[data-dock]>[data-section=live-edit]{display:block!important;position:static!important;height:auto!important;margin:0!important;padding:0!important;border:0!important;overflow:visible!important;transform:none!important;background:none!important}
#sections#sections#sections>.palette-desk[data-dock]>[data-section=live-edit]>summary{display:none!important}
#sections#sections#sections>.palette-desk[data-dock]>[data-section=live-edit]>.body{position:static!important;padding:0!important;margin:0!important;border:0!important;min-height:0!important;height:auto!important}
#sections#sections#sections>.palette-desk[data-dock] .live-layout.dual-bank-live{display:block!important;position:static!important;height:auto!important;min-height:0!important;padding:0!important;margin:0!important}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-docked:not(.sprite-viewer-expanded,.sprite-viewer-expanded *),:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-docked,:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>[data-dock-part]{
  position:absolute!important;left:var(--dk-x)!important;top:var(--dk-y)!important;right:auto!important;bottom:auto!important;width:var(--dk-w)!important;height:var(--dk-h)!important;
  min-width:0!important;max-width:none!important;min-height:0!important;max-height:none!important;margin:0!important;box-sizing:border-box!important;transform:none!important
}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-docked:not(.sprite-viewer-expanded,.sprite-viewer-expanded *){overflow:auto!important;visibility:visible;border:1px solid var(--vscode-panel-border,GrayText)!important;border-top:0!important;padding:3px!important;background:var(--vscode-editor-background,Canvas);z-index:1}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-docked[data-dock-flow]:not(.sprite-viewer-expanded){position:static!important;margin:var(--dk-y) 0 0 var(--dk-x)!important}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-docked[data-dock-closed]:not([data-dock-flow],.sprite-viewer-expanded *){display:none!important}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-docked[data-dock-closed][data-dock-flow]:not(.sprite-viewer-expanded){visibility:hidden!important;border:0!important;padding:0!important}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-head{z-index:3}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-head[hidden]{display:none!important}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] details.pw-docked>summary{display:none!important}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-dock-bar{z-index:4;cursor:col-resize;touch-action:none;background:transparent}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-dock-bar[data-axis=y]{cursor:row-resize}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-dock-bar:is(:hover,:focus-visible){background:var(--vscode-sash-hoverBorder,var(--vscode-focusBorder,Highlight));outline:none}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-dock-mark{z-index:6;display:flex;align-items:center;justify-content:center;pointer-events:none;border:2px solid var(--vscode-focusBorder,Highlight);background:color-mix(in srgb,var(--vscode-focusBorder,Highlight) 18%,transparent)}
.pw-dock-mark>span{padding:3px 8px;background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-foreground,CanvasText);border:1px solid var(--vscode-focusBorder,Highlight);text-align:center}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-tray{gap:4px}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-tray>button,.pw-tray-list>button{width:auto!important;padding:0 6px!important;font-size:12px}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock]>.pw-tray>.pw-tray-list{display:flex;gap:2px;min-width:0;overflow:hidden;margin-inline-start:6px}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-tray-list>button{flex:0 1 auto;min-width:40px;height:19px;min-height:19px;margin:0;border:0;border-inline-start:1px solid var(--vscode-panel-border,GrayText);color:inherit;background:none;box-shadow:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:is(#sections#sections#sections>.palette-desk,#sections#sections#sections)[data-dock] .pw-tray-list>button:hover{background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))}
[data-dock-dragging]{user-select:none;cursor:grabbing}
.pw-dock-menu{position:fixed;z-index:2147483647;display:flex;flex-direction:column;min-width:170px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;padding:4px;box-sizing:border-box;font-size:12px;background:var(--vscode-menu-background,var(--vscode-editorWidget-background,Canvas));color:var(--vscode-menu-foreground,var(--vscode-foreground,CanvasText));border:1px solid var(--vscode-menu-border,var(--vscode-focusBorder,Highlight));box-shadow:0 4px 16px rgba(0,0,0,.3)}
.pw-dock-menu>button{display:block;min-height:22px;margin:0;padding:3px 10px;border:0;text-align:left;color:inherit;background:none;font:inherit;white-space:nowrap}
.pw-dock-menu>button:is(:hover,:focus-visible){color:var(--vscode-menu-selectionForeground,var(--vscode-list-activeSelectionForeground,HighlightText));background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground,Highlight));outline:1px solid var(--vscode-contrastActiveBorder,transparent)}
`;

module.exports = { paletteDock, styles };
