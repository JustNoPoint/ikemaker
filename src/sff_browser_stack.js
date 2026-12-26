'use strict';

// The Sprite Browser's panes when they stand one above the other (a narrow Browser, as in the right sidebar): Groups and
// Sprites, and in "All 3" also Details. Each has a header with Move and Collapse, and a divider between neighbours sets
// their heights. The controls are the viewers'
// shared pane divider, pane recovery and pane move. The arrangement is part of the Browser's retained state.
const NARROW = '(max-width:720px)', MIN = 60;

function normalizeStack(value) {
  const input = value && typeof value === 'object' ? value : {}, all = input.all && typeof input.all === 'object' ? input.all : {};
  const px = height => Number.isFinite(Number(height)) && Number(height) > 0 ? Math.round(Math.min(4000, Math.max(MIN, Number(height)))) : null;
  const three = ['groups', 'sprites', 'details'], order = Array.isArray(all.order) ? all.order.filter((id, at, list) => three.includes(id) && list.indexOf(id) === at) : [];
  return { top: input.top === 'sprites' ? 'sprites' : 'groups', height: px(input.height),
    closed: { groups: input.closed?.groups === true, sprites: input.closed?.sprites === true },
    all: { order: order.concat(three.filter(id => !order.includes(id))),
      heights: Object.fromEntries(three.map(id => [id, px(all.heights?.[id])])), closed: Object.fromEntries(three.map(id => [id, all.closed?.[id] === true])) } };
}

function installStack({ saved, persist, narrow, normalize }, installPaneDivider, installPaneRecovery, installPaneMove) {
  const body = document.getElementById('browserBody'), MIN = 60;
  const label = { groups: 'Groups', sprites: 'Sprites', details: 'Details' }, ids = ['groups', 'sprites', 'details'], places = ['top', 'middle', 'bottom'];
  const panes = {}, heads = {}, media = window.matchMedia(narrow), syncDividers = [], zones = ['top', 'bottom'];
  for (const id of ids) panes[id] = document.getElementById(id);
  const after = panes.details.nextSibling;
  let state = normalize(saved().stack), active = false, three = false, tab = '', syncRecovery, preview = null;
  const save = () => { saved().stack = state; persist(); };
  for (const id of ids) {
    const head = heads[id] = document.createElement('div'), grip = document.createElement('button'), text = document.createElement('strong');
    head.className = 'sff-stack-head'; head.hidden = true;
    grip.type = 'button'; grip.dataset.paneMove = id; grip.title = 'Move ' + label[id]; grip.setAttribute('aria-label', 'Move ' + label[id]);
    grip.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="currentColor"><path d="M5 2h2v2H5zM9 2h2v2H9zM5 7h2v2H5zM9 7h2v2H9zM5 12h2v2H5zM9 12h2v2H9z"/></svg>';
    text.textContent = label[id]; head.append(grip, text); body.insertBefore(head, panes[id]);
  }
  const order = () => three ? state.all.order : state.top === 'sprites' ? ['sprites', 'groups'] : ['groups', 'sprites'];
  const shut = () => three ? state.all.closed : state.closed;
  const closed = id => active && order().includes(id) && shut()[id];
  const open = () => order().filter(id => !shut()[id]);
  const stored = id => preview && id in preview ? preview[id] : three ? state.all.heights[id] : id === state.top ? state.height : null;
  function arrange() {
    const shown = open(), wanted = [];
    for (const id of order()) {
      wanted.push(heads[id], panes[id]);
      const reopen = body.querySelector(':scope>[data-pane-reopen="' + id + '"]'); if (reopen) wanted.push(reopen);
      const at = shown.indexOf(id);
      if (at >= 0 && at < 2) { const divider = body.querySelector(':scope>[data-pane-divider="' + ['stack', 'stack2'][at] + '"]'); if (divider) wanted.push(divider); }
    }
    if (!three) wanted.push(panes.details);
    const nodes = [...body.children].filter(node => wanted.includes(node));
    if (nodes.every((node, at) => node === wanted[at])) return;
    const scrolls = ids.map(id => [panes[id], panes[id].scrollTop]), focus = document.activeElement;
    for (const node of wanted) body.insertBefore(node, after);
    for (const [node, top] of scrolls) node.scrollTop = top;
    if (focus !== document.activeElement && wanted.some(node => node.contains(focus))) focus.focus({ preventScroll: true });
  }
  // Every open pane but the last may have a set height; the last one takes what is left.
  function size() {
    const shown = open();
    for (const id of ids) {
      const at = shown.indexOf(id), height = at >= 0 && at < shown.length - 1 ? stored(id) : null;
      panes[id].style.flex = !active || !order().includes(id) ? '' : height ? '0 1 ' + height + 'px' : '1 1 0px';
    }
  }
  function apply() {
    body.classList.toggle('sff-stack', active);
    zones.splice(0, zones.length, ...(three ? places : ['top', 'bottom']));
    for (const id of ids) {
      const pane = panes[id], at = active ? order().indexOf(id) : -1;
      if (at >= 0) { pane.dataset.paneId = id; pane.dataset.paneLabel = label[id]; pane.dataset.paneZone = zones[at]; }
      else { delete pane.dataset.paneId; delete pane.dataset.paneZone; }
      heads[id].hidden = at < 0 || shut()[id];
    }
    if (active) arrange();
    else for (const id of ids) body.insertBefore(panes[id], after);
    size(); syncRecovery?.(); for (const sync of syncDividers) sync();
    const shown = open();
    body.querySelectorAll(':scope>[data-pane-divider^=stack]').forEach(divider => {
      const at = divider.dataset.paneDivider === 'stack' ? 0 : 1;
      if (shown[at + 1]) divider.setAttribute('aria-label', 'Resize ' + label[shown[at]] + ' and ' + label[shown[at + 1]]);
    });
  }
  syncRecovery = installPaneRecovery(body, ids.map(id => ({ id, label: label[id], node: panes[id], heading: heads[id] })), closed, (id, value) => {
    shut()[id] = value; save(); apply();
    // The header is beside its pane, not inside it: focus follows the control that replaces the one just used.
    (value ? body.querySelector(':scope>[data-pane-reopen="' + id + '"]') : heads[id].querySelector('[data-pane-collapse]'))?.focus({ preventScroll: true });
  });
  // A divider moves the line between two neighbouring open panes.
  const pair = at => active ? open().slice(at, at + 2) : [];
  for (const at of [0, 1]) syncDividers.push(installPaneDivider(body, ['stack', 'stack2'][at], 'the panes above and below', () => {
    const [upper, lower] = pair(at);
    if (!lower) return null;
    const both = panes[upper].offsetHeight + panes[lower].offsetHeight, max = Math.max(MIN, both - MIN);
    return { axis: 'y', edge: 'end', size: Math.min(max, panes[upper].offsetHeight), min: MIN, max, initial: Math.round(both / 2) };
  }, (value, phase) => {
    const [upper, lower] = pair(at), shown = open();
    if (!lower) return;
    const before = shown.map(id => [id, stored(id) || panes[id].offsetHeight]);
    preview = null;
    if (phase === 'cancel') { size(); for (const sync of syncDividers) sync(); return; }
    const next = Object.fromEntries(before.slice(0, -1));
    const both = panes[upper].offsetHeight + panes[lower].offsetHeight;
    next[upper] = value; if (lower !== shown[shown.length - 1]) next[lower] = Math.max(MIN, both - value);
    if (phase === 'preview') preview = next;
    else if (three) { Object.assign(state.all.heights, next); save(); }
    else { state.height = value; save(); }
    size(); if (phase !== 'preview') for (const sync of syncDividers) sync();
  }));
  installPaneMove(body, () => ({ panes: active ? order().map((id, at) => ({ id, zone: zones[at] })) : [], relative: three ? undefined : { groups: label.sprites, sprites: label.groups } }), action => {
    // A drop on another pane exchanges the two; the menu puts the pane in the chosen place.
    if (!three) state.top = action.peer ? (action.peer === state.top ? action.id : state.top === 'groups' ? 'sprites' : 'groups') : action.zone === 'top' ? action.id : action.id === 'groups' ? 'sprites' : 'groups';
    else {
      const next = state.all.order.slice(), from = next.indexOf(action.id);
      if (action.peer) { const to = next.indexOf(action.peer); [next[from], next[to]] = [next[to], next[from]]; }
      else { next.splice(from, 1); next.splice(places.indexOf(action.zone), 0, action.id); }
      state.all.order = next;
    }
    save(); apply();
  }, undefined, () => { const fresh = normalize(null); if (three) state.all = fresh.all; else Object.assign(state, { top: fresh.top, height: fresh.height, closed: fresh.closed }); save(); apply(); }, undefined, zones);
  // With three panes the menu offers the three places.
  body.addEventListener('click', event => {
    const select = three && event.target.closest?.('[data-pane-move]') && body.querySelector(':scope>[role=dialog] select');
    if (!select) return;
    select.replaceChildren(...places.map(place => new Option(place[0].toUpperCase() + place.slice(1), 'end:' + place)));
    select.value = 'end:' + places[order().indexOf(event.target.closest('[data-pane-move]').dataset.paneMove)];
  });
  // In the sidebar the frame can reach below what is on screen, and the move choice is placed against the frame.
  // It is brought back into the part that can be seen.
  body.addEventListener('click', event => {
    const pop = event.target.closest?.('[data-pane-move]') && body.querySelector(':scope>[role=dialog]');
    if (!pop || typeof IntersectionObserver !== 'function') return;
    new IntersectionObserver((entries, observer) => {
      observer.disconnect();
      const seen = entries[0].intersectionRect;
      if (!pop.isConnected || !seen.height) return;
      const low = seen.bottom - pop.offsetHeight - 4, box = pop.getBoundingClientRect(), host = window.frameElement;
      let top = Math.max(seen.top + 4, Math.min(parseFloat(pop.style.top), low));
      // The sidebar's header stays over the frame while it scrolls; below the frame's visible foot nothing covers it.
      if (host) { const frame = host.getBoundingClientRect(); if (host.ownerDocument.elementFromPoint(frame.left + box.left + box.width / 2, frame.top + top + 2) !== host) top = low; }
      pop.style.top = Math.max(4, top) + 'px';
    }).observe(document.documentElement);
  });
  const sync = next => { if (next !== undefined) tab = next; three = tab === 'combined'; active = (tab === 'groupsSprites' || three) && media.matches; preview = null; apply(); };
  media.addEventListener('change', () => sync());
  return { sync };
}

const style = () => `
.sff-stack-head,#browserBody>[data-pane-reopen],#browserBody>[data-pane-divider]{display:none}
#browserBody.sff-stack.sff-stack{display:flex;flex-direction:column;overflow:auto;min-height:0}
body[data-sff-browser-scroll-header]>#browserBody.sff-stack.sff-stack{flex:none;height:max(360px,calc(100vh - 8px))}
#browserBody.sff-stack.sff-stack>.pane{min-height:40px;overflow:auto}
#browserBody.sff-stack.sff-stack>.pane[hidden],#browserBody.sff-stack.sff-stack>.pane[data-pane-closed]{display:none}
#browserBody.sff-stack>.sff-stack-head:not([hidden]){flex:none;display:flex;align-items:center;gap:4px;padding:1px 4px;border-top:1px solid var(--vscode-panel-border);background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background))}
.sff-stack-head strong{margin-right:auto}
.sff-stack-head button{display:inline-flex;align-items:center;justify-content:center;width:24px;min-width:24px;height:22px;min-height:22px;margin:0;padding:0}
.sff-stack-head button[data-pane-move]{cursor:grab;touch-action:none}
#browserBody.sff-stack>[data-pane-reopen]:not([hidden]){flex:none;display:flex;align-items:center;justify-content:space-between;width:100%;margin:0;padding:3px 8px}
#browserBody.sff-stack>[data-pane-divider]:not([hidden]){flex:none;display:block;height:6px;cursor:row-resize;background:var(--vscode-panel-border,GrayText)}
#browserBody.sff-stack>[data-pane-divider]:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight)}
/* The width buttons belong to the side-by-side columns, and the header already names the pane. */
#browserBody.sff-stack #groups .pane-title{display:none}
#browserBody.sff-stack>#details[data-pane-id]:not([hidden]):not([data-pane-closed]){display:block}
#browserBody [data-pane-target]{outline:2px dashed var(--vscode-focusBorder,Highlight);outline-offset:-2px}
`;
const clientScript = () => `(${installStack.toString()})({saved:()=>saved,persist:()=>persist(),narrow:${JSON.stringify(NARROW)},normalize:(()=>{const MIN=${MIN};return ${normalizeStack.toString()}})()},(${require('./viewer_pane_divider').installPaneDivider.toString()}),(${require('./viewer_pane_recovery').installPaneRecovery.toString()}),(${require('./viewer_pane_move').installPaneMove.toString()}))`;

module.exports = { normalizeStack, style, clientScript };
