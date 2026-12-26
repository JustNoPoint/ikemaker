'use strict';

// The installation list on the Match Setup screen: add, name, choose for Run, run once.
const path = require('node:path');
const store = require('./run_installations');

const TYPE = 'runInstallation', STATE = 'runInstallationState';
const ACTIONS = ['list', 'folder', 'program', 'save', 'run', 'choose', 'rename', 'accept', 'remove'];

function state(owner) {
  const saved = store.read();
  owner.knownInstallations = store.known(owner.root, owner.configuredEngine);
  return {
    type: STATE, chosen: saved.defaultId, game: owner.root || '',
    items: saved.items.map(item => ({ id: item.id, name: item.name, folder: path.dirname(item.executable), file: path.basename(item.executable), ...store.check(item) })),
    known: owner.knownInstallations.map((row, index) => ({ id: 'known:' + index, name: row.name, folder: path.dirname(row.executable), file: path.basename(row.executable) }))
  };
}
// Without a status the page keeps the message it shows.
const post = (owner, status, error = false, top = false) => owner.disposed ? undefined : owner.panel.webview.postMessage({ ...state(owner), ...(status === undefined ? {} : { status, error }), ...(top ? { top } : {}) });

function valid(message) {
  return Boolean(message) && message.type === TYPE && Object.keys(message).sort().join('|') === 'action|id|type' && ACTIONS.includes(message.action) && typeof message.id === 'string' && message.id.length <= 80;
}
async function askName(vscode, value, id = '') {
  const name = await vscode.window.showInputBox({ title: id ? 'Rename installation' : 'Name this installation', value, prompt: 'For example Stable, Nightly or the name of a project.',
    ignoreFocusOut: true, validateInput: text => store.nameProblem(store.read(), text, id) || undefined });
  return name === undefined ? '' : name.trim();
}
async function pick(vscode, owner, folder) {
  const picked = await vscode.window.showOpenDialog({ title: folder ? 'Choose an IKEMEN installation folder' : 'Choose an IKEMEN executable', canSelectFiles: !folder, canSelectFolders: folder, canSelectMany: false,
    ...(owner.root ? { defaultUri: vscode.Uri.file(owner.root) } : {}), ...(folder ? {} : { filters: { 'IKEMEN executable': ['exe'] } }), openLabel: folder ? 'Use this folder' : 'Use this program' });
  if (!picked?.[0]) return '';
  if (picked[0].scheme !== 'file') throw Error('Choose a folder or program on this computer.');
  if (!folder) return picked[0].fsPath;
  const found = store.programs(picked[0].fsPath);
  if (!found.length) throw Error('No IKEMEN program was found in ' + picked[0].fsPath + '. Choose the folder that holds the program and its external/script folder.');
  if (found.length === 1) return found[0];
  const choice = await vscode.window.showQuickPick(found.map(file => ({ label: path.basename(file), description: path.dirname(file), file })), { title: 'Which program starts this installation?', ignoreFocusOut: true });
  return choice?.file || '';
}
async function act(owner, message, services) {
  const { vscode, run } = services, { action, id } = message, same = 'Nothing was changed.';
  if (['folder', 'program', 'save'].includes(action)) {
    const known = action === 'save' ? owner.knownInstallations?.[Number(id.replace('known:', ''))] : null;
    if (action === 'save' && !known) throw Error('That installation is no longer listed.');
    const executable = known?.executable || await pick(vscode, owner, action === 'folder');
    if (!executable) return same;
    store.fresh(executable);
    const name = await askName(vscode, store.freeName(store.read(), known?.name || path.basename(path.dirname(executable))));
    if (!name) return same;
    const item = await store.add(name, executable);
    return item.name + ' was saved.' + (store.read().defaultId ? '' : ' Choose it for Run if Run should start it.');
  }
  const item = store.read().items.find(row => row.id === id);
  if (!item) throw Error('That installation is no longer in the list.');
  if (action === 'run') { await run(item); return item.name + ' was started. The choice for Run stays as it is.'; }
  if (action === 'choose') { await store.choose(id); return 'Run now starts ' + item.name + '.'; }
  if (action === 'accept') { await store.accept(id); return 'The changed program of ' + item.name + ' was accepted.'; }
  if (action === 'remove') { await store.remove(id); return item.name + ' was removed from the list. Its files were not touched.'; }
  const name = await askName(vscode, item.name, id);
  if (!name || name === item.name) return same;
  await store.rename(id, name);
  return item.name + ' is now called ' + name + '.';
}
async function handle(owner, message, services) {
  if (message?.type !== TYPE) return false;
  if (!valid(message) || owner.disposed) return true;
  if (message.action === 'list') { await post(owner); return true; }
  try { await post(owner, await act(owner, message, services)); }
  catch (error) { await post(owner, error.message || String(error), true); }
  return true;
}

const STYLE = `
#installations{border:1px solid var(--vscode-panel-border);margin:0 0 8px}
#installations h2{font-size:12px;margin:0}#installations .ri-head{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;padding:4px 8px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-sideBarSectionHeader-background,var(--vscode-sideBar-background))}
#installations .ri-head span{flex:1}#installations .ri-row{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;padding:4px 8px;border-bottom:1px solid var(--vscode-panel-border)}
#installations .ri-name{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}#installations .ri-name small{display:block;color:var(--vscode-descriptionForeground)}
#installations .ri-bad{color:var(--vscode-errorForeground)}#installations label{display:flex;gap:4px;align-items:center}#installations input[type=radio]{min-height:0;margin:0}
#installations .ri-note{padding:4px 8px;color:var(--vscode-descriptionForeground)}#installations .ri-status{padding:4px 8px;min-height:25px}
#installations .ri-sub{padding:3px 8px;color:var(--vscode-descriptionForeground);border-bottom:1px solid var(--vscode-panel-border)}
body.no-game>:not(#installations):not(.shared-workspace-header):not(.launch-controls):not([data-viewer-archive]):not(.ikm-sr-only){display:none!important}`;

function html() {
  return `<section id="installations" aria-labelledby="installationsTitle"><div class="ri-head"><h2 id="installationsTitle">IKEMEN installations</h2><span></span><button type="button" data-install="folder">Add folder…</button><button type="button" data-install="program">Add program…</button></div>
<div id="installationRows"></div><div class="ri-status" id="installationStatus" role="status" aria-live="polite"></div>
<div class="ri-note" id="installationNote"></div></section>`;
}
function client(vscode, model) {
  const rows = document.getElementById('installationRows'), status = document.getElementById('installationStatus');
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  const send = (action, id = '') => vscode.postMessage({ type: 'runInstallation', action, id });
  const button = (label, action, id, name, disabled) => { const node = make('button', '', label); node.type = 'button'; node.dataset.install = action; node.dataset.id = id; node.setAttribute('aria-label', label.replace('…', '') + ' ' + name); node.disabled = Boolean(disabled); return node; };
  const row = item => { const node = make('div', 'ri-row'), text = make('div', 'ri-name'); node.dataset.row = item.id; text.append(make('b', '', item.name), make('small', '', item.folder + ' · ' + item.file)); if (item.reason) text.append(make('small', 'ri-bad', item.reason)); node.append(text); return node; };
  function show(state) {
    const focus = document.activeElement?.dataset, back = focus?.install && [focus.install, focus.id];
    rows.replaceChildren();
    if (!state.items.length) rows.append(make('div', 'ri-note', 'No installation is saved yet. Add the folder of your IKEMEN game or its program.'));
    for (const item of state.items) {
      const node = row(item), label = make('label'), radio = make('input');
      radio.type = 'radio'; radio.name = 'runTarget'; radio.checked = item.id === state.chosen; radio.disabled = !item.ok && !radio.checked; radio.dataset.install = 'choose'; radio.dataset.id = item.id; radio.setAttribute('aria-label', 'Run starts ' + item.name);
      label.append(radio, 'Use for Run');
      node.append(label, button('Run this once', 'run', item.id, item.name, !item.ok));
      if (item.changed) node.append(button('Accept change', 'accept', item.id, item.name));
      node.append(button('Rename…', 'rename', item.id, item.name), button('Remove', 'remove', item.id, item.name));
      rows.append(node);
    }
    if (state.known.length) { rows.append(make('div', 'ri-sub', 'Found on this computer, not saved')); for (const item of state.known) { const node = row(item); node.append(button('Save…', 'save', item.id, item.name)); rows.append(node); } }
    document.getElementById('installationNote').textContent = 'Run in every header starts the installation chosen here. ' + (state.game ? 'Quick VS and Training below use the engine of ' + state.game + '.' : 'For Quick VS and Training setup, open a file of a game first.');
    if ('status' in state) { status.textContent = state.status; status.classList.toggle('ri-bad', state.error === true); }
    if (state.top) document.getElementById('installations').scrollIntoView({ block: 'nearest' });
    if (back) document.querySelector('#installations [data-install="' + back[0] + '"][data-id="' + back[1] + '"]')?.focus();
  }
  document.getElementById('installations').addEventListener('click', event => {
    const node = event.target.closest('[data-install]');
    if (!node || node.disabled) return;
    // The dot moves only after the choice was saved.
    if (node.dataset.install === 'choose') event.preventDefault();
    send(node.dataset.install, node.dataset.id || '');
  });
  addEventListener('message', event => { if (event.data?.type === 'runInstallationState') show(event.data); });
  show(model);
  // A page that is shown again may be older than the list.
  send('list');
}
function script(model) { return '(' + client.toString() + ')(vscode,' + JSON.stringify(model).replace(/</g, '\\u003c') + ');'; }

module.exports = { TYPE, STATE, STYLE, html, script, state, post, handle };
