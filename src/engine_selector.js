'use strict';

// The engine build of the open project, shown and changed in every main header. The choice is stored in the project
// registry by project_engine_target; this file only shows it and passes a choice on.
const PREFIX = 'engine.target', STATE = 'ikemakerEngineState', OTHER = 'choose';
const panels = new Map();
let api = null, context = null;

function html() {
  return '<label class="ikm-engine-selector" data-engine-selector title="IKEMEN build of this project"><span>Engine</span>' +
    '<select data-engine-select aria-label="IKEMEN build of this project" disabled><option value="">…</option></select></label>';
}
function style() {
  return '.ikm-engine-selector{display:inline-flex;align-items:center;gap:4px;min-width:0;margin-left:auto;white-space:nowrap;font-size:12px}' +
    '.ikm-engine-selector>span{color:var(--vscode-descriptionForeground)}' +
    '.ikm-engine-selector>select{min-width:0;max-width:190px;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border));text-overflow:ellipsis}';
}
function client(bridge, names) {
  const select = document.querySelector?.('[data-engine-select]'), label = select?.closest?.('[data-engine-selector]');
  if (!select || !label || select.dataset.bound) return;
  select.dataset.bound = 'true';
  // The menu row is on every header; the action row can be folded away.
  document.querySelector('.viewer-dropdown-toolbar')?.append(label);
  let current = '';
  const send = value => bridge.postMessage({ type: 'viewerToolbarAction', actionId: names.PREFIX + (value ? ':' + value : '') });
  addEventListener('message', event => {
    const m = event.data;
    if (m?.type !== names.STATE) return;
    current = m.value;
    select.replaceChildren(...m.choices.map(row => {
      const option = document.createElement('option');
      option.value = row.value; option.textContent = row.label; option.title = row.detail || '';
      return option;
    }));
    select.value = m.value;
    select.disabled = m.available !== true;
    label.title = m.detail;
  });
  // The list shows the saved build until a new one is confirmed.
  select.addEventListener('change', () => { const value = select.value; select.value = current; if (value !== current) send(value); });
  send('');
}
const clientScript = bridge => `(${client.toString()})(${bridge},${JSON.stringify({ PREFIX, STATE })});`;

function sourceOf(panel) {
  const seed = panels.get(panel);
  try { return String((typeof seed === 'function' ? seed() : seed) || ''); } catch (_) { return ''; }
}
async function publish(panel) {
  if (!api || !panels.has(panel)) return;
  const state = require('./project_engine_target').selectorState(api, context, sourceOf(panel));
  try { await panel.webview.postMessage({ type: STATE, ...state }); } catch (_) { /* A closed page needs no state. */ }
}
const publishAll = () => Promise.all([...panels.keys()].map(publish));

// The page can change its file later; a function gives the file it shows at that moment.
function track(panel, seed) {
  if (!panel?.webview) return;
  const known = panels.has(panel);
  if (!known || typeof panels.get(panel) !== 'function' || typeof seed === 'function') panels.set(panel, seed);
  if (known) return;
  const view = panel.onDidChangeViewState?.(() => { if (panel.visible !== false) void publish(panel); });
  panel.onDidDispose?.(() => { view?.dispose?.(); panels.delete(panel); });
}
async function handle(message, seed, panel) {
  const id = message?.type === 'viewerToolbarAction' && Object.keys(message).length === 2 && typeof message.actionId === 'string' ? message.actionId : '';
  if (id !== PREFIX && !id.startsWith(PREFIX + ':')) return false;
  if (!panel?.webview || !api) return true;
  track(panel, seed);
  const value = id.slice(PREFIX.length + 1), source = sourceOf(panel);
  if (value) await api.commands.executeCommand(require('./project_engine_target').COMMAND, source ? api.Uri.file(source) : undefined, ...(value === OTHER ? [] : [{ buildId: value }]));
  await publish(panel);
  return true;
}
function register(vscode, extensionContext) {
  api = vscode; context = extensionContext;
  const refresh = () => { void publishAll(); };
  for (const item of [require('./project_registry_events').onDidChangeProjectRegistry(refresh), require('./engine_capability_events').onDidChangeEngineCapabilities(refresh),
    vscode.workspace.onDidChangeWorkspaceFolders?.(refresh), vscode.workspace.onDidGrantWorkspaceTrust?.(refresh), vscode.window.onDidChangeActiveTextEditor?.(refresh)])
    if (item) extensionContext.subscriptions.push(item);
}
module.exports = { PREFIX, STATE, OTHER, html, style, clientScript, track, handle, publishAll, register };
