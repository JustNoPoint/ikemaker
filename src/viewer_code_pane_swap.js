'use strict';

// Live standalone Text Editor only: the Outline / Project pane and the Reference pane trade sides around the editor.
// The chosen side is kept with the open and closed panes of this tab (codePanes in the page state). The panes themselves
// are moved in the page, so reading and Tab order follow the screen; the editor between them is never touched.
const style = `
@media not all and (max-width:900px) {
  .code-panes[data-panes-swapped] { grid-template-columns:clamp(175px,19vw,260px) minmax(0,1fr) clamp(158px,17vw,230px); }
  .code-panes[data-panes-swapped][data-outline-closed] { grid-template-columns:clamp(175px,19vw,260px) minmax(0,1fr); }
  .code-panes[data-panes-swapped][data-reference-closed] { grid-template-columns:minmax(0,1fr) clamp(158px,17vw,230px); }
  .code-panes[data-panes-swapped][data-outline-closed][data-reference-closed] { grid-template-columns:minmax(0,1fr); }
  .code-pane[data-pane-target=swap] { position:relative; }
}
@media(max-width:900px) {
  .code-panes[data-panes-swapped]>#codeOutline { inset-inline:auto 0; }
  .code-panes[data-panes-swapped]>#codeReference { inset-inline:0 auto; }
}
.code-pane[data-pane-target=swap]::after { content:""; position:absolute; inset:0; z-index:80; pointer-events:none; box-sizing:border-box;
  border:2px solid var(--vscode-focusBorder,Highlight); background:var(--vscode-list-dropBackground,rgba(127,127,127,.3)); }
.code-pane-title { flex:none; display:flex; align-items:center; min-height:20px; cursor:grab; touch-action:none; user-select:none;
  background:var(--vscode-sideBarSectionHeader-background,var(--vscode-editorGroupHeader-tabsBackground));
  border-bottom:1px solid var(--vscode-panel-border); }
/* The heading has no box of its own, so both titles look alike whatever theme paints the Reference heading. */
.code-pane-title>span { flex:1; min-width:0; margin-inline-end:20px; text-align:center; font-size:12px; font-weight:600; line-height:16px;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.code-pane-title h2 { display:contents; font:inherit; }
.code-pane-title>button { flex:none; width:20px!important; min-width:0!important; height:20px!important; min-height:0!important; padding:0!important; border-color:transparent; background:none; color:inherit; cursor:grab;
  display:inline-flex; align-items:center; justify-content:center; }
.code-pane-title>button>svg { flex:none; display:block!important; width:12px!important; height:12px!important; }
.code-pane-title>button:focus-visible,.code-pane-swap>button:focus-visible { outline:2px solid var(--vscode-focusBorder,Highlight); outline-offset:-2px; }
html[data-ikm-pane-headers=off] .code-pane-title { display:none; }
.code-pane-swap { display:inline-flex; gap:3px; }
.code-pane-swap>button { display:inline-flex; align-items:center; gap:4px; min-height:24px; }
.code-pane-swap>button[hidden] { display:none; }
/* Without titles the shared Arrange button does this; only the spoken status stays here, taking no room. */
html[data-ikm-pane-headers=off] .code-pane-swap { position:absolute; }
html[data-ikm-pane-headers=off] .code-pane-swap>button { display:none; }
/* Room for the Pane headers switch in this page's main header; the choice keeps its spoken name. */
@media(max-width:900px) {
  body[data-viewer-code] .air-header-options { column-gap:4px; }
  body[data-viewer-code] label[data-air-header-button-labels] { font-size:0!important; }
  body[data-viewer-code] label[data-air-header-button-labels]>select { font-size:12px; }
}
html[data-ikm-action-labels=icons] .code-pane-swap>button>span { display:none; }
@media(max-width:900px) { .code-pane-swap>button>span { display:none; } }
.code-pane-swap [role=status] { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
`;

// A closed tab takes its page state with it. So the swapped side is also remembered in this workspace, as nothing but a
// digest of the exact Character DEF, code file and opened range; no path, text or draft is stored. Only a tab with no
// pane state of its own reads it, after the user has opened that same choice again.
const MEMORY = 'ikemaker.viewerCode.swappedPanes.v1';
const sideMessage = 'viewerPaneSides';
function createSideMemory(state, binding) {
  if (!state?.get || !state.update || !binding.range) return null;
  const path = require('node:path');
  const canonical = file => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
  // Taken once, from what was opened, so later typing in the tab cannot move it to another choice.
  const key = require('node:crypto').createHash('sha256').update(JSON.stringify([canonical(binding.defPath),
    canonical(binding.filename), binding.range.start, binding.range.end])).digest('hex');
  const stored = () => { const list = state.get(MEMORY); return Array.isArray(list) ? list.filter(item => typeof item === 'string') : []; };
  return {
    swapped: () => stored().includes(key),
    remember(on) {
      const rest = stored().filter(item => item !== key);
      const next = on ? [...rest, key].slice(-100) : rest;
      return state.update(MEMORY, next.length ? next : undefined);
    }
  };
}

function mount(doc, api, installPaneMove, remembered) {
  const layout = doc.querySelector('.code-panes'), center = layout?.querySelector(':scope > .code-pane-center');
  const row = doc.querySelector('.code-context-row');
  const panes = { codeOutline: doc.getElementById('codeOutline'), codeReference: doc.getElementById('codeReference') };
  if (!center || !row || !panes.codeOutline || !panes.codeReference) return;
  const root = doc.documentElement;
  const names = { codeOutline: 'Outline / Project', codeReference: 'Reference' };
  const other = id => id === 'codeOutline' ? 'codeReference' : 'codeOutline';
  const swapped = () => layout.hasAttribute('data-panes-swapped');

  const headers = {}, make = (tag, props) => Object.assign(doc.createElement(tag), props);
  for (const [id, pane] of Object.entries(panes)) {
    const header = make('div', { className: 'code-pane-title' }), grip = make('button', { type: 'button', title: 'Move ' + names[id] });
    const heading = doc.getElementById('codeReferenceTitle');
    header.dataset.paneId = id;
    header.dataset.paneLabel = names[id];
    grip.dataset.paneMove = id;
    grip.setAttribute('aria-label', grip.title);
    grip.setAttribute('aria-haspopup', 'dialog');
    grip.innerHTML = '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v14M1 8h14M5 4l3-3 3 3M5 12l3 3 3-3M4 5L1 8l3 3M12 5l3 3-3 3" stroke="currentColor" fill="none"/></svg>';
    const title = make('span', {});
    title.append(id === 'codeReference' && heading ? heading : make('h2', { textContent: names[id] }));
    header.append(grip, title);
    pane.prepend(header);
    headers[id] = header;
  }

  // In reach while the pane titles are shown, also when only one pane is open. Without titles, Arrange takes over.
  const tools = make('span', { className: 'code-pane-swap' });
  const tool = (id, label, title, path) => {
    const button = make('button', { type: 'button', id, title: label + ': ' + title });
    button.setAttribute('aria-label', label);
    button.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path stroke="currentColor" fill="none" stroke-width="1.5" d="' + path + '"/></svg>';
    button.append(make('span', { textContent: label }));
    return button;
  };
  const swapButton = tool('codeSwapPanes', 'Swap panes', 'Outline / Project and Reference trade sides', 'M2 5H13 M10 2L13 5L10 8 M14 11H3 M6 8L3 11L6 14');
  const resetButton = tool('codeResetPanes', 'Reset pane sides', 'Outline / Project on the left, Reference on the right', 'M3 2V7H8 M3.500 6.500A5.500 5.500 0 1 1 3 10');
  const status = make('span', {});
  status.setAttribute('role', 'status');
  tools.append(swapButton, resetButton, status);
  row.append(tools);

  // Moving a node can drop its focus and scroll positions where the browser cannot move it in place.
  function place(pane, before) {
    if (pane.nextSibling === before) return;
    const active = doc.activeElement, held = pane.contains(active) ? active : null;
    const scrolls = [pane, ...pane.querySelectorAll('*')].filter(node => node.scrollTop || node.scrollLeft).map(node => [node, node.scrollTop, node.scrollLeft]);
    if (typeof layout.moveBefore === 'function') layout.moveBefore(pane, before);
    else layout.insertBefore(pane, before);
    if (held && doc.activeElement !== held) held.focus({ preventScroll: true });
    for (const [node, top, left] of scrolls) { node.scrollTop = top; node.scrollLeft = left; }
  }
  function apply(on) {
    layout.toggleAttribute('data-panes-swapped', on);
    place(on ? panes.codeReference : panes.codeOutline, center);
    place(on ? panes.codeOutline : panes.codeReference, center.nextSibling);
    if (!on && doc.activeElement === resetButton) swapButton.focus({ preventScroll: true });
    resetButton.hidden = !on;
  }
  function set(on) {
    if (doc.body.inert || on === swapped()) return;
    apply(on);
    const state = api.getState(), codePanes = { ...state?.codePanes };
    if (on) codePanes.swapped = true; else delete codePanes.swapped;
    api.setState({ ...state, codePanes });
    api.postMessage({ type: 'viewerPaneSides', swapped: on });
    status.textContent = names[on ? 'codeReference' : 'codeOutline'] + ' is now on the left, ' + names[on ? 'codeOutline' : 'codeReference'] + ' on the right.';
  }
  swapButton.onclick = () => set(!swapped());
  resetButton.onclick = () => set(false);

  const shown = id => !panes[id].hidden && panes[id].getClientRects().length > 0;
  const situation = () => JSON.stringify([swapped(), shown('codeOutline'), shown('codeReference'), innerWidth, innerHeight,
    root.dataset.ikmPaneHeaders, doc.body.inert, doc.hidden]);
  const headerAt = target => Object.keys(headers).find(id => headers[id].contains(target));
  let grab = null;
  const swap = {
    handle(target) {
      const id = headerAt(target);
      if (!id) return null;
      grab = { id, situation: situation() };
      return { id, el: target.closest('[data-pane-move]') || headers[id] };
    },
    over(x, y) {
      if (!grab || grab.situation !== situation() || doc.body.inert || doc.hidden || !shown('codeOutline') || !shown('codeReference')) return null;
      const peer = panes[other(grab.id)];
      return peer.contains(doc.elementFromPoint(x, y)) ? peer : null;
    },
    commit() { grab = null; set(!swapped()); }
  };
  // Pressing a title, its grip or the row buttons leaves focus and selection where the user is working.
  for (const node of [...Object.values(headers), tools]) node.addEventListener('mousedown', event => { if (event.button === 0) event.preventDefault(); });
  const side = id => (id === 'codeOutline') === swapped() ? 'right' : 'left';
  const moves = installPaneMove(layout, () => ({
    panes: Object.keys(panes).map(id => ({ id, zone: side(id) })),
    relative: { codeOutline: 'the code editor', codeReference: 'the code editor' }
  }), action => {
    if (!panes[action.id] || !['left', 'right'].includes(action.zone)) return false;
    set((action.id === 'codeOutline') === (action.zone === 'right'));
  }, null, () => set(false), null, ['left', 'right'], swap);
  // The shared Pane headers switch and Arrange menu (toolbar_access) act on this host. This page only says what can
  // change right now; each entry uses the existing swap, Reset or named pane button.
  const toggles = { codeOutline: doc.getElementById('codeOutlineToggle'), codeReference: doc.getElementById('codeReferenceToggle') };
  const arrange = () => doc.querySelector('[data-ikm-pane-arrange]');
  let offered = null;
  layout.ikemakerPaneArrange = () => {
    const now = offered = situation();
    if (doc.body.inert) return { groups: [], reset: null };
    const fresh = run => () => { if (situation() === now) run(); };
    const groups = [['Swap', [[names.codeOutline + ' with ' + names.codeReference, fresh(() => set(!swapped()))]]], ['Close', []], ['Open', []]];
    for (const id of Object.keys(panes)) {
      if (toggles[id] && !toggles[id].disabled) groups[shown(id) ? 1 : 2][1].push([names[id], fresh(() => toggles[id].click())]);
    }
    return { groups: groups.filter(group => group[1].length), reset: swapped() ? fresh(() => set(false)) : null };
  };
  layout.dataset.paneHeaderHost = 'text';
  // An open Arrange menu describes the panes as they were; drop it when they change.
  const recheck = () => {
    if (offered === null || situation() === offered) return;
    offered = null;
    const held = doc.activeElement?.closest('[data-pane-arrange-dialog]');
    doc.dispatchEvent(new CustomEvent('ikmPaneArrangeClose'));
    if (held && !held.isConnected) arrange()?.focus({ preventScroll: true });
  };
  const watch = new MutationObserver(recheck);
  for (const node of [layout, doc.body, ...Object.values(panes)]) watch.observe(node, { attributes: true, attributeFilter: ['hidden', 'inert', 'data-panes-swapped'] });
  addEventListener('resize', recheck);
  // The switch can also change from another viewer: a control that goes away hands its focus to the one that replaces it.
  doc.addEventListener('ikmPresentationChanged', () => {
    const off = root.dataset.ikmPaneHeaders === 'off', active = doc.activeElement;
    const held = active && (off ? [tools, ...Object.values(headers), ...layout.querySelectorAll(':scope>[role=dialog]')].some(node => node.contains(active)) : active === arrange());
    if (off) moves.closeMenu();
    if (held && !doc.activeElement?.getClientRects().length || held && doc.activeElement === doc.body) (off ? arrange() : swapButton)?.focus({ preventScroll: true });
  });
  // The tab's own state wins, a Reset included.
  const held = api.getState()?.codePanes;
  apply(held ? held.swapped === true : remembered === true);
  if (!held && remembered === true) api.setState({ ...api.getState(), codePanes: { swapped: true } });
}

function clientScript(remembered) {
  return ';(' + mount.toString() + ')(document,vscode,(' + require('./viewer_pane_move').installPaneMove.toString() + '),' +
    (remembered === true) + ');';
}

module.exports = { style, mount, clientScript, createSideMemory, sideMessage };
