'use strict';

// Undo and Redo at the start of the viewer header, in the same place on every screen. The pair has no history of its own:
// it presses the Undo or Redo of the screen it is on, so each screen, owner and draft keeps its separate history and a
// screen with nothing to undo shows disabled buttons. Small color, depth and drawing previews keep their own local buttons.
const path = require('node:path');

const ASSETS = new Set(['sff', 'air', 'snd']);
const states = new WeakMap(), documents = new WeakMap(), bound = new Map();
let listening = null;

const keyOf = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
const send = panel => { try { return panel.webview.postMessage({ type: 'ikmEditHistoryState', ...(states.get(panel) || { undo: false, redo: false }) }); } catch (_) { return false; } };

// SFF and SND Viewers keep their saved changes in the host and say here what is left.
function publish(panel, history) {
  if (!panel?.webview) return false;
  const next = { undo: Boolean(history?.undo?.length), redo: Boolean(history?.redo?.length) }, last = states.get(panel);
  states.set(panel, next);
  return last && last.undo === next.undo && last.redo === next.redo ? true : send(panel);
}

// An AIR Viewer edits its open text document, whose Undo belongs to VS Code. VS Code does not tell how much is left, so
// this follows the document: a text equal to the first one seen has no Undo left, one equal to the newest has no Redo left.
function follow(document) {
  const text = document.getText();
  let row = documents.get(document);
  if (!row) { row = { first: document.isDirty ? null : text, newest: null, undo: document.isDirty === true, redo: false }; documents.set(document, row); }
  else if (row.last !== text) { row.undo = text !== row.first; row.redo = false; row.newest = text; } // changed while no page was following it
  row.last = text;
  return row;
}
function changed(vscode, event) {
  if (!event.contentChanges?.length) return;
  const filename = event.document?.fileName, panels = filename && bound.get(keyOf(filename));
  if (!panels) return;
  let row = documents.get(event.document);
  if (!row) { row = { first: null, newest: null, undo: true, redo: false }; documents.set(event.document, row); }
  const text = row.last = event.document.getText(), kinds = vscode.TextDocumentChangeReason || { Undo: 1, Redo: 2 };
  if (event.reason === kinds.Undo) { row.undo = text !== row.first; row.redo = true; }
  else if (event.reason === kinds.Redo) { row.undo = true; row.redo = text !== row.newest; }
  else { row.undo = true; row.redo = false; row.newest = text; }
  for (const panel of panels) publish(panel, { undo: row.undo ? [1] : [], redo: row.redo ? [1] : [] });
}
function followDocument(vscode, panel, filename) {
  if (!vscode.workspace?.onDidChangeTextDocument) return;
  const key = filename ? keyOf(filename) : '';
  for (const [other, panels] of bound) if (other !== key && panels.delete(panel) && !panels.size) bound.delete(other);
  if (!key) { publish(panel, null); return; }
  if (!bound.has(key)) bound.set(key, new Set());
  const panels = bound.get(key);
  if (!panels.has(panel)) {
    panels.add(panel);
    panel.onDidDispose?.(() => { for (const [name, set] of bound) if (set.delete(panel) && !set.size) bound.delete(name); });
  }
  if (!listening) listening = [vscode.workspace.onDidChangeTextDocument(event => changed(vscode, event)),
    vscode.workspace.onDidOpenTextDocument?.(document => { if (document.fileName && bound.has(keyOf(document.fileName))) follow(document); })];
  const open = (vscode.workspace.textDocuments || []).find(document => !document.isClosed && document.fileName && keyOf(document.fileName) === key);
  const row = open && follow(open);
  publish(panel, { undo: row?.undo ? [1] : [], redo: row?.redo ? [1] : [] });
}

// Roster and Menu & Modes also edit text documents. Their page asks which history its Undo and Redo reach right now.
function serveDocument(vscode, panel, current) {
  const listener = panel.webview.onDidReceiveMessage(message => {
    if (message?.type !== 'ikmEditHistoryDocument') return;
    followDocument(vscode, panel, current()?.fileName);
    send(panel);
  });
  panel.onDidDispose?.(() => listener?.dispose?.());
}

const arrow = turn => '<svg class="ikm-edit-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"' + (turn ? ' style="transform:scaleX(-1)"' : '') + '><path d="M6.5 2.5 3 6l3.5 3.5M3.5 6h5.75a3.75 3.75 0 0 1 0 7.5H6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function html(surface = '') {
  const button = (direction, label) => `<button type="button" data-ikm-edit="${direction}" data-ikm-action-icon="" aria-label="${label}" title="Nothing to ${direction} on this screen" tabindex="-1" disabled>${arrow(direction === 'redo')}<span data-ikm-action-label>${label}</span></button>`;
  return `<span class="ikm-edit-history" data-ikm-edit-history${ASSETS.has(surface) ? ' data-asset' : ''} role="group" aria-label="Undo and Redo on this screen">${button('undo', 'Undo')}${button('redo', 'Redo')}</span>`;
}

function style() {
  const button = '.ikm-edit-history.ikm-edit-history.ikm-edit-history>button';
  return '.ikm-edit-history{display:inline-flex;flex:0 0 auto;align-items:center;gap:1px;margin-right:4px}' +
    button + '{display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;width:auto;min-width:24px;min-height:24px;margin:0;padding:1px 5px;font:inherit;white-space:nowrap;cursor:pointer;color:inherit;background:transparent;border:1px solid transparent}' +
    button + ':hover:not(:disabled){background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground));border-color:var(--vscode-panel-border,transparent)}' +
    button + ':disabled{cursor:default;opacity:.5}.ikm-edit-arrow{display:block;flex:none;width:15px;height:15px}.ikm-edit-in-header{display:none!important}' +
    '@media(max-width:900px){' + button + '>[data-ikm-action-label]{display:none}}@media(forced-colors:active){' + button + ':not(:disabled){border-color:ButtonText}}';
}

function client(bridge) {
  'use strict';
  const group = document.querySelector('[data-ikm-edit-history]');
  if (!group || group.ikmBound) return;
  group.ikmBound = true;
  const asset = group.hasAttribute('data-asset'), buttons = { undo: group.querySelector('[data-ikm-edit="undo"]'), redo: group.querySelector('[data-ikm-edit="redo"]') };
  // [undo id, redo id, only on this page, stays where it is]. The first pair whose place is on screen is the one of this view.
  const pairs = [['draftCmdUndo', 'draftCmdRedo', '#draftEditor[data-code-range]'], ['visualWorkspaceUndo', 'visualWorkspaceRedo', '', true], ['paletteUndoOwner', 'paletteRedoOwner', '', true],
    ['undo', 'redo', '[data-workspace-kind="select_def"]'], ['menuModesUndo', 'menuModesRedo'], ['undoMovelistVisual', 'redoMovelistVisual'], ['undoTimeline', 'redoTimeline']];
  let state = { undo: false, redo: false }, shown = null, timer = 0, asking = 0;
  // Pages whose own Undo and Redo go to a VS Code document: these buttons cannot know by themselves whether anything is left.
  const own = (document.querySelector('[data-workspace-kind="select_def"]') ? ['undo', 'redo'] : ['menuModesUndo', 'menuModesRedo']).map(id => document.getElementById(id));
  const hosted = !asset && own.every(Boolean);
  const ask = () => { if (hosted && !asking) asking = setTimeout(() => { asking = 0; bridge.postMessage({ type: 'ikmEditHistoryDocument' }); }, 60); };
  const onScreen = node => Boolean(node && node.getClientRects().length);
  const find = () => {
    // Images & Templates edits one draft of swatch groups and table places. Only that draft's history counts there, never
    // the saved palette archive's. Its own buttons stay beside the groups.
    const undoGroups = document.querySelector('[data-undo-groups]'), redoGroups = document.querySelector('[data-redo-groups]');
    const groups = undoGroups && redoGroups && onScreen(undoGroups.parentElement);
    if (groups || document.body.dataset.paletteRoute === 'images') return undoGroups && redoGroups ? { undo: undoGroups, redo: redoGroups, stays: true } : null;
    for (const [first, second, page, stays] of pairs) {
      const undo = document.getElementById(first), redo = document.getElementById(second);
      if (undo && redo && (!page || document.querySelector(page)) && (stays || onScreen(undo.parentElement))) return { undo, redo, stays };
    }
    return null;
  };
  const place = pair => {
    const next = pair && !pair.stays && onScreen(group) ? [pair.undo, pair.redo] : [];
    for (const node of shown || []) if (!next.includes(node)) node.classList.remove('ikm-edit-in-header');
    for (const node of next) if (!node.classList.contains('ikm-edit-in-header')) node.classList.add('ikm-edit-in-header');
    shown = next;
  };
  const sync = () => {
    timer = 0;
    const pair = asset ? null : find(), focused = document.activeElement;
    place(pair);
    let changed = false;
    for (const direction of ['undo', 'redo']) {
      const button = buttons[direction], source = pair?.[direction];
      const on = asset ? state[direction] : Boolean(source) && !source.disabled && source.getAttribute('aria-disabled') !== 'true';
      const title = on ? source?.title || (direction === 'undo' ? 'Undo the last change on this screen' : 'Redo the last undone change on this screen') : 'Nothing to ' + direction + ' on this screen';
      if (button.disabled === on) { button.disabled = !on; changed = true; }
      if (button.title !== title) button.title = title;
    }
    if (focused && Object.values(buttons).includes(focused) && focused.disabled) {
      // A slow operation can temporarily disable both history buttons.
      const next = Object.values(buttons).find(button => !button.disabled);
      const toolbar = group.closest('.viewer-dropdown-toolbar');
      const fallback = toolbar?.querySelector(':scope>details.viewer-dropdown>summary, :scope>button:not(:disabled)');
      (next || fallback)?.focus();
    }
    if (changed) document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'));
  };
  const later = () => { if (!timer) timer = setTimeout(sync, 40); };
  for (const [direction, button] of Object.entries(buttons)) button.addEventListener('click', event => {
    event.stopPropagation();
    if (!asset) { find()?.[direction].click(); return later(); }
    if (globalThis.ikemenSffRequestHistory) globalThis.ikemenSffRequestHistory(direction); else bridge.postMessage({ type: 'viewerAssetHistory', direction });
  });
  addEventListener('message', event => { if (event.data?.type === 'ikmEditHistoryState') { state = { undo: event.data.undo === true, redo: event.data.redo === true }; if (hosted) { own[0].disabled = !state.undo; own[1].disabled = !state.redo; } sync(); } else ask(); });
  if (hosted) { for (const button of own) button.disabled = true; ask(); }
  if (asset) bridge.postMessage({ type: 'viewerHistory', direction: 'edit' });
  else {
    new MutationObserver(later).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'title', 'hidden', 'class', 'open', 'data-palette-route'] });
    if (globalThis.ResizeObserver) new ResizeObserver(later).observe(group);
    addEventListener('resize', later);
  }
  sync();
}
const clientScript = ({ vscodeVariable = 'vscode' } = {}) => '(' + client.toString() + ')(' + vscodeVariable + ');';

module.exports = { publish, send, followDocument, serveDocument, html, style, clientScript };
