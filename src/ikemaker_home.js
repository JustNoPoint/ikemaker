'use strict';

// Home: Continue on the left, everything that can be opened or created in the middle with Quick access under it, and what
// the chosen entry needs on the right. It runs registered commands; it writes no project file.
const fs = require('fs');
const path = require('path');
const setup = require('./workspace_setup');
const catalog = require('./home_catalog');
const recent = require('./home_recent');
const { escapeHtml } = require('./font_lab_model');
const ENGINE = 'ikemen.engineTarget.choose', FOCUS = 'ikemen.workspaceSetup.change', PIN = 'ikemen.workspaceSetup.pin';
const RESTORE = 'ikemen.media.loadSession', HELP = 'ikemen.help.open';
const STARTUP = 'openHomeOnStartup';
let api, home, homeGeneration = 0, homeAction = null, shownRecent = new Map();
const MAX_TOOLS = 2000;

function tools() { return setup.pinnableTools().slice(0, MAX_TOOLS); }
function quickAccess() {
  const known = new Map(tools().map(tool => [tool.command, tool.label]));
  const pins = setup.current().pins.filter(command => known.has(command));
  const byCommand = command => catalog.ENTRIES.find(entry => entry.open === command && !entry.openArgs || entry.create === command);
  if (pins.length) return pins.map(command => ({ run: 'tool:' + command, name: known.get(command), icon: byCommand(command)?.icon || 'tools' }));
  return catalog.QUICK.map(id => catalog.ENTRIES.find(entry => entry.id === id))
    .map(entry => ({ run: (entry.main || 'open') + ':' + entry.id, name: entry.short || entry.name, icon: entry.icon }));
}
function drafts() {
  try {
    return require('./palette_workspace_controller').paletteWorkspaceController().scratchService.list()
      .filter(item => item.dirty).map(item => ({ id: 'draft:' + item.draftId, name: item.name, detail: 'Palette · not saved', icon: 'mEdit', action: 'Resume' }));
  } catch (_) { return []; }
}
function where(row) {
  const at = row.reference, pair = (a, b) => at && at[a] !== undefined ? ' · ' + at[a] + (b && at[b] !== undefined ? ',' + at[b] : '') : '';
  if (row.kind === 'air') return pair('action') || (at?.group !== undefined ? ' · action ' + at.group : '');
  return ['sff', 'snd'].includes(row.kind) ? pair('group', 'number') : '';
}
function continueRows() {
  shownRecent = new Map();
  const files = recent.list().map((row, index) => {
    const id = 'recent:' + index, [icon, label] = catalog.KINDS[row.kind], missing = !fs.existsSync(row.file);
    shownRecent.set(id, row);
    return { id, name: path.basename(row.file), title: row.file, icon, missing,
      detail: missing ? label + ' · file not found' : label + where(row), action: missing ? 'Remove' : row.kind === 'image_session' ? 'Resume' : 'Open' };
  });
  return [...drafts(), ...files];
}
function state() {
  let engine = {};
  try { engine = require('./project_engine_target').describe(api); } catch (_) { /* Home stays usable when project metadata cannot be read. */ }
  return { type: 'homeState', generation: homeGeneration, recent: continueRows(), quick: quickAccess(), engine, focus: setup.summary(),
    startup: api.workspace.getConfiguration('ikemenZss').get(STARTUP, true) !== false, folder: Boolean(api.workspace.workspaceFolders?.length) };
}

const STYLE = `
*{box-sizing:border-box}[hidden]{display:none!important}
html,body{height:100%}body{margin:0;display:flex;flex-direction:column;overflow:hidden;font:13px var(--vscode-font-family,Segoe UI,sans-serif);color:var(--vscode-foreground);background:var(--vscode-editor-background)}
body>.shared-workspace-header{flex:0 0 auto}
.home button,.home input{font:inherit;color:inherit}.home button{cursor:pointer}.home button:disabled{cursor:default;opacity:.55}
.home :focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}
.home{flex:1;min-height:0;display:flex;flex-direction:column;gap:4px;padding:4px;--line:var(--vscode-panel-border,var(--vscode-widget-border,#8886))}
.home .mut{color:var(--vscode-descriptionForeground)}
.home .b{padding:3px 9px;border:1px solid var(--vscode-button-border,var(--line));border-radius:2px;background:var(--vscode-button-secondaryBackground,transparent);color:var(--vscode-button-secondaryForeground,inherit);white-space:nowrap}
.home .b:hover:not(:disabled){background:var(--vscode-button-secondaryHoverBackground,var(--vscode-list-hoverBackground))}
.home .b.pri{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
.home .b.pri:hover:not(:disabled){background:var(--vscode-button-hoverBackground,var(--vscode-button-background))}
.home .plain{border:0;background:none;padding:0;text-align:left}
.home svg{width:18px;height:18px;flex:0 0 auto}
.bar{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.bar input[type=search]{flex:1 1 240px;max-width:520px;padding:4px 7px;border:1px solid var(--vscode-input-border,var(--line));background:var(--vscode-input-background);color:var(--vscode-input-foreground)}
.bar label{display:flex;gap:4px;align-items:center}.bar .status{flex:1 1 120px;min-width:0;overflow-wrap:anywhere}
.zones{flex:1;min-height:0;display:grid;gap:4px;grid-template-columns:minmax(200px,290px) minmax(0,1fr) minmax(210px,310px);grid-template-rows:minmax(0,1fr)}
.col{display:flex;flex-direction:column;gap:4px;min-height:0;min-width:0}
.pane{display:flex;flex-direction:column;min-height:0;border:1px solid var(--line)}.pane.fill{flex:1 1 0}
.ph{display:flex;gap:6px;align-items:center;min-height:26px;padding:2px 8px;margin:0;font-size:13px;border-bottom:1px solid var(--line);background:var(--vscode-sideBarSectionHeader-background,var(--vscode-sideBar-background))}
.ph b,.ph h2{font-size:13px;font-weight:600;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ph .mut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ph .grow{flex:1}
.body{flex:1;min-height:0;overflow:auto}
.foot{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-top:1px solid var(--line)}.foot .grow{flex:1}
.rec{display:flex;align-items:center;border-bottom:1px solid var(--line)}.home .rec>button{display:flex;flex:1;min-width:0;gap:9px;align-items:center;padding:4px 8px}
.rec>button:hover,.en:hover,.tile:hover{background:var(--vscode-list-hoverBackground)}
.rec .t{flex:1;min-width:0}.rec b,.rec small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rec b{font-weight:600}
.cats{columns:2;column-gap:0;column-rule:1px solid var(--line)}.cats section{break-inside:avoid}
.cats h3{margin:0;padding:4px 8px;font-size:12.5px;font-weight:400;color:var(--vscode-descriptionForeground);background:var(--vscode-sideBar-background,transparent);border-bottom:1px solid var(--line)}
.en{display:flex;gap:6px;align-items:center;min-height:28px;padding:2px 6px 2px 8px;border-bottom:1px solid var(--line)}
.en .nm{display:flex;flex:1;min-width:0;gap:9px;align-items:center;align-self:stretch}.en .nm span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.en.cur{background:var(--vscode-list-inactiveSelectionBackground,var(--vscode-list-hoverBackground));box-shadow:inset 3px 0 0 var(--vscode-focusBorder)}
.sub{padding:5px 9px;color:var(--vscode-descriptionForeground);border-bottom:1px solid var(--line)}.need{padding:5px 9px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.quick .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));max-height:190px;overflow:auto;padding:4px}
.home .tile{display:flex;flex-direction:column;align-items:center;gap:5px;min-height:62px;padding:8px 4px;border:0;background:none;text-align:center;overflow-wrap:anywhere}.tile svg{width:22px;height:22px}
.kv{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;padding:7px 9px}.kv b{overflow-wrap:anywhere;font-weight:600}.empty{padding:14px 9px}
@media(max-width:1180px){.cats{columns:1}}
@media(max-height:760px){.quick .tiles{max-height:74px}}
@media(max-width:820px){.home{overflow:auto}.zones{flex:0 0 auto;grid-template-columns:minmax(0,1fr);grid-template-rows:none}.zones .center{order:-1}.pane.fill{flex:0 0 auto}.pane.fill>.body{max-height:none}.recent>.body{max-height:240px}}
`;

function client(vscode, model) {
  const $ = id => document.getElementById(id), saved = vscode.getState?.() || {};
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  const picture = name => { const box = document.createElement('template'); box.innerHTML = model.icons[name] || ''; const svg = box.content.firstElementChild; svg?.setAttribute('aria-hidden', 'true'); return svg || document.createTextNode(''); };
  const entries = model.categories.flatMap(category => category.entries);
  let current = entries.find(entry => entry.id === saved.entry) || entries.find(entry => entry.id === 'character'), find = saved.find || '', state = null, busy = false;
  const keep = change => vscode.setState?.({ ...vscode.getState?.(), ...change });
  const say = text => { $('homeStatus').textContent = text; };
  function run(id) { if (busy) return; setBusy(true, 'Working…'); vscode.postMessage({ type: 'homeRun', generation: model.generation, id }); }
  function setBusy(value, text = '') { busy = value; for (const button of document.querySelectorAll('.home [data-run]')) button.disabled = busy; say(text); }
  const action = (label, id, title, className = 'b') => { const button = make('button', className, label); button.type = 'button'; button.dataset.run = id; button.title = title; button.disabled = busy; return button; };
  const plain = button => { button.dataset.viewerColorSwatch = 'true'; return button; }; // the shared header leaves its color tones off these
  const main = entry => (entry.main || 'open') + ':' + entry.id;

  function detail() {
    $('detailName').textContent = current.name; $('detailWhere').textContent = current.where === current.name ? '' : current.where;
    const body = $('detailBody'), foot = $('detailFoot'); body.replaceChildren(); foot.replaceChildren();
    if (current.note) body.append(make('div', 'need', current.note));
    body.append(make('div', 'sub', 'Needs'));
    if (!current.needs.length) body.append(make('div', 'need mut', 'Nothing. It works on its own.'));
    for (const text of current.needs) body.append(make('div', 'need', text));
    if (current.needs.length) body.append(make('div', 'need mut', 'Found for you. You are asked only if one is missing or several fit.'));
    if (current.also.length) { body.append(make('div', 'sub', 'Works together with')); for (const text of current.also) body.append(make('div', 'need', text)); }
    if (current.create) foot.append(action(current.createLabel, 'create:' + current.id, current.createLabel + ' ' + current.name, current.main === 'create' ? 'b pri' : 'b'));
    foot.append(make('span', 'grow'), action(current.openLabel, 'open:' + current.id, current.openLabel + ' ' + current.name, current.main === 'create' ? 'b' : 'b pri'));
  }
  function pick(entry, focus) {
    current = entry; keep({ entry: entry.id });
    for (const row of document.querySelectorAll('.en[data-entry]')) { const on = row.dataset.entry === entry.id; row.classList.toggle('cur', on); const name = row.querySelector('.nm'); name.setAttribute('aria-pressed', String(on)); name.tabIndex = on ? 0 : -1; if (on && focus) name.focus(); }
    detail();
  }
  function categories() {
    const box = $('categories'), text = find.trim().toLowerCase(), words = text.split(/\s+/).filter(Boolean), hit = value => words.every(word => value.toLowerCase().includes(word));
    box.replaceChildren(); let count = 0;
    for (const category of model.categories) {
      const rows = category.entries.filter(entry => hit([entry.name, entry.where, ...entry.needs].join(' ')));
      if (!rows.length) continue;
      const section = make('section'); section.append(make('h3', '', category.name)); count += rows.length;
      for (const entry of rows) {
        const row = make('div', 'en'), name = make('button', 'nm plain'); row.dataset.entry = entry.id; name.type = 'button'; plain(name).append(picture(entry.icon), make('span', '', entry.name)); name.title = entry.name + ' · opens in ' + entry.where;
        name.onclick = () => pick(entry); name.ondblclick = () => run(main(entry)); row.append(name);
        if (entry.create) row.append(action(entry.createLabel, 'create:' + entry.id, entry.createLabel + ' ' + entry.name));
        row.append(action(entry.openLabel, 'open:' + entry.id, entry.openLabel + ' ' + entry.name)); section.append(row);
      }
      box.append(section);
    }
    if (words.length) {
      const known = new Set(entries.flatMap(entry => [entry.open, entry.create])), found = model.tools.filter(tool => !known.has(tool.command) && hit(tool.label)).slice(0, 40);
      const more = (title, rows) => { const section = make('section'); section.append(make('h3', '', title)); for (const [label, id, text] of rows) { const row = make('div', 'en'); row.append(make('span', 'nm', label), action(text, id, text + ' ' + label)); section.append(row); } box.append(section); };
      const files = (state?.recent || []).filter(row => !row.missing && hit(row.name + ' ' + row.detail));
      if (files.length) more('Recent files', files.map(row => [row.name + ' · ' + row.detail, row.id, row.action]));
      if (found.length) more('Other tools', found.map(tool => [tool.label, 'tool:' + tool.command, 'Open…']));
      if (state?.folder) more('Project files', [['Find “' + find.trim() + '” in the open folder', 'find:' + find.trim(), 'Find…']]);
      count += files.length + found.length;
      if (!count) box.prepend(make('div', 'empty', 'Nothing matches. Try a file type such as SFF, or a task such as stage.'));
      say(count ? count + (count === 1 ? ' match' : ' matches') : 'No matches');
    }
    pick(current);
    if (!box.querySelector('.nm[tabindex="0"]')) { const first = box.querySelector('button.nm'); if (first) first.tabIndex = 0; }
  }
  function show(next) {
    state = next;
    const list = $('recentList'), focused = document.activeElement?.dataset?.run; list.replaceChildren();
    if (!state.recent.length) list.append(make('div', 'empty mut', 'Files that you open appear here.'));
    for (const row of state.recent) {
      const line = make('div', 'rec'), button = action('', (row.missing ? 'forget:' : '') + row.id, row.missing ? 'Remove ' + row.name + ' from this list. The file is not touched.' : row.action + ' ' + (row.title || row.name), 'plain'); plain(button);
      const text = make('span', 't'); text.append(make('b', '', row.name), make('small', 'mut', row.detail)); button.append(picture(row.icon), text, make('span', 'mut', row.action)); line.append(button); list.append(line);
    }
    const quick = $('quickTiles'); quick.replaceChildren();
    for (const tool of state.quick) { const tile = action('', tool.run, tool.name, 'tile'); plain(tile).append(picture(tool.icon), make('span', '', tool.name)); quick.append(tile); }
    const engine = state.engine || {}, target = engine.target || (engine.project ? 'Not chosen' : engine.several ? 'Choose a project' : 'No game folder open');
    $('engineButton').textContent = 'Test with: ' + target; $('engine').textContent = target; $('project').textContent = engine.project || ''; $('focus').textContent = state.focus;
    $('startup').checked = state.startup;
    if (find) categories();
    if (focused) [...document.querySelectorAll('.home [data-run]')].find(button => button.dataset.run === focused)?.focus();
  }
  $('categories').addEventListener('keydown', event => {
    const name = event.target.closest?.('button.nm'); if (!name || !['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(event.key)) return;
    event.preventDefault(); const all = [...$('categories').querySelectorAll('button.nm')], at = all.indexOf(name);
    if (event.key === 'Enter') return run(main(entries.find(entry => entry.id === name.parentElement.dataset.entry)));
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : Math.max(0, Math.min(all.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)));
    pick(entries.find(entry => entry.id === all[next].parentElement.dataset.entry), true);
  });
  document.addEventListener('click', event => { const button = event.target.closest?.('.home [data-run]'); if (button && !button.disabled) run(button.dataset.run); });
  $('find').value = find;
  $('find').addEventListener('input', () => { find = $('find').value; keep({ find }); if (!find.trim()) say(''); categories(); });
  $('find').addEventListener('keydown', event => { if (event.key === 'Escape' && find) { event.stopPropagation(); find = $('find').value = ''; keep({ find }); say(''); categories(); } else if (event.key === 'ArrowDown') { event.preventDefault(); $('categories').querySelector('button.nm')?.focus(); } });
  $('startup').addEventListener('change', () => vscode.postMessage({ type: 'homeStartup', generation: model.generation, value: $('startup').checked }));
  function quickOpen(open) { $('quickTiles').hidden = !open; $('quickToggle').setAttribute('aria-expanded', String(open)); $('quickToggle').textContent = (open ? '▾' : '▸') + ' Quick access'; }
  $('quickToggle').onclick = () => { const open = $('quickTiles').hidden; quickOpen(open); keep({ quick: open }); };
  quickOpen(saved.quick !== false);
  addEventListener('message', event => {
    const data = event.data; if (data?.generation !== model.generation) return;
    if (data.type === 'homeState') show(data);
    if (data.type === 'homeBusy') setBusy(Boolean(data.busy), data.status || '');
    if (data.type === 'homeLanding') {
      if (find) { find = $('find').value = ''; keep({ find }); categories(); }
      const entry = entries.find(item => item.id === data.entry);
      if (entry) { pick(entry); document.querySelector('.en.cur')?.scrollIntoView({ block: 'nearest' }); $('detailFoot').querySelector('.pri')?.focus(); }
      say(data.reason);
    }
  });
  categories();
  vscode.postMessage({ type: 'homeReady', generation: model.generation });
}

function homeMarkup(generation = homeGeneration) {
  const header = require('./shared_workspace_header').html('home', require('./viewer_toolbar').legacyUniversalModel('home', { includeLayout: false }));
  const model = { generation: Number(generation), icons: catalog.ICONS, categories: catalog.CATEGORIES.map(category => ({ name: category.name, entries: category.entries.map(({ openArgs, ...entry }) => entry) })), tools: tools() };
  const button = (id, label, title) => `<button type="button" class="b" data-run="${id}" title="${escapeHtml(title)}">${label}</button>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>IKEMaker Home</title><style>${STYLE}</style></head><body>${header}<main class="home" aria-label="IKEMaker Home">
<div class="bar"><input id="find" type="search" placeholder="Search files, tools and tasks" aria-label="Search files, tools and tasks"><span id="homeStatus" class="status mut" role="status" aria-live="polite"></span>
<button type="button" class="b" id="engineButton" data-run="engine" title="Choose the engine build for this project. Nothing is installed or updated.">Test with…</button>
<label title="Home opens by itself only when VS Code starts with nothing open. It never covers a file."><input type="checkbox" id="startup">Show at startup</label></div>
<div class="zones"><div class="col left"><section class="pane fill recent" aria-labelledby="recentTitle"><div class="ph"><h2 id="recentTitle">Continue</h2></div><div class="body" id="recentList"></div><div class="foot">${button('restore', 'Restore workspace…', 'Open the files of a saved IKeMaker workspace')}</div></section>
<section class="pane" aria-labelledby="projectTitle"><div class="ph"><h2 id="projectTitle">Project</h2><span class="mut" id="project"></span></div><div class="kv"><span class="mut">Engine</span><b id="engine"></b><span class="mut">Focus</span><span id="focus"></span></div><div class="foot">${button('engine', 'Choose engine…', 'Choose the engine build for this project')}${button('focus', 'Focus &amp; team…', 'Choose the work you do most and whether you work in a team')}</div></section></div>
<div class="col center"><section class="pane fill" aria-labelledby="startTitle"><div class="ph"><h2 id="startTitle">Open or create</h2></div><div class="body"><div class="cats" id="categories"></div></div></section>
<section class="pane quick" aria-label="Quick access"><div class="ph"><button type="button" class="plain" id="quickToggle" data-viewer-color-swatch="true" aria-expanded="true" aria-controls="quickTiles"></button><span class="grow"></span>${button('pin', 'Customize…', 'Choose the tools shown here')}</div><div class="tiles" id="quickTiles"></div></section></div>
<div class="col right"><section class="pane fill" aria-label="Chosen entry"><div class="ph"><h2 id="detailName"></h2><span class="mut" id="detailWhere"></span></div><div class="body" id="detailBody"></div><div class="foot" id="detailFoot"></div></section></div></div></main>
<script>const vscode=acquireVsCodeApi();(${client.toString()})(vscode,${JSON.stringify(model).replace(/</g, '\\u003c')});${require('./shared_workspace_header').clientScript()}</script></body></html>`;
}
function homeHtml(generation = homeGeneration) { return require('./webview_policy').protect(homeMarkup(generation)); }

async function openRecent(row) {
  const uri = api.Uri.file(row.file);
  if (row.kind === 'image_session') return api.commands.executeCommand('ikemen.palette.resumeImageSession', uri);
  if (row.kind === 'palette') return api.commands.executeCommand('ikemen.palette.openWorkspace', uri);
  const sessions = require('./viewer_sessions'), kind = sessions.HISTORY_KINDS[row.kind];
  if (row.reference && ['sff', 'air', 'snd'].includes(row.kind)) {
    const reference = row.kind === 'air' && row.reference.group === undefined ? { ...row.reference, group: row.reference.action } : row.reference;
    if (await require('./viewer_navigation').openPresetPoint({ filename: row.file, kind, reference }, api.ViewColumn.Active, panel => panel.reveal(undefined, false))) return true;
  }
  return api.commands.executeCommand(sessions.COMMANDS[row.kind], uri);
}
// The page sends only names that Home itself put on the page.
function work(id) {
  const text = String(id || ''), split = text.indexOf(':'), kind = split < 0 ? text : text.slice(0, split), value = split < 0 ? '' : text.slice(split + 1);
  const command = (name, ...args) => () => api.commands.executeCommand(name, ...args);
  const fixed = { engine: ENGINE, focus: FOCUS, pin: PIN, restore: RESTORE, help: HELP };
  if (split < 0) return Object.hasOwn(fixed, text) ? command(fixed[text]) : null;
  if (kind === 'open' || kind === 'create') {
    const entry = catalog.ENTRIES.find(item => item.id === value);
    return entry?.[kind] ? command(entry[kind], ...(kind === 'open' && entry.openArgs || [])) : null;
  }
  if (kind === 'tool') return tools().some(tool => tool.command === value) ? command(value) : null;
  if (kind === 'draft') return drafts().some(item => item.id === text) ? () => require('./palette_workspace_controller').paletteWorkspaceController().openScratchWorkspace(null, { draftId: value }) : null;
  if (kind === 'recent' && shownRecent.has(text)) { const row = shownRecent.get(text); return () => openRecent(row); }
  if (kind === 'forget' && shownRecent.has(value)) { const row = shownRecent.get(value); return async () => recent.forget(row.file, row.kind); }
  if (kind === 'find' && value && value.length <= 200) return command('workbench.action.quickOpen', value);
  return null;
}
async function receive(panel, message) {
  const generation = homeGeneration, post = value => home === panel ? panel.webview.postMessage(value) : false;
  if (message?.generation !== generation) return;
  if (message.type === 'homeReady') { await post(state()); await land(panel); if (homeAction) await post({ type: 'homeBusy', generation, busy: true, status: 'Working…' }); return; }
  if (message.type === 'homeStartup') {
    try { await api.workspace.getConfiguration('ikemenZss').update(STARTUP, message.value === true, api.ConfigurationTarget.Global); }
    catch (error) { await post({ type: 'homeBusy', generation, busy: false, status: 'The startup choice could not be saved: ' + error.message }); }
    return post(state());
  }
  if (message.type !== 'homeRun') return;
  const action = homeAction ? null : work(message.id);
  if (!action) return post({ type: 'homeBusy', generation, busy: Boolean(homeAction), status: homeAction ? 'Wait for the current action to finish.' : 'That entry is no longer available.' });
  const token = homeAction = {};
  let status = '';
  try { await action(); }
  catch (error) { status = error.message; await api.window.showWarningMessage('Home could not finish that action: ' + error.message); }
  finally {
    if (homeAction === token) homeAction = null;
    if (home === panel) { await panel.webview.postMessage({ type: 'homeBusy', generation: homeGeneration, busy: false, status }); await panel.webview.postMessage(state()); }
  }
}
// A header button without a file opens Home at its entry and says why.
let landing = null;
async function land(panel) {
  if (!landing || home !== panel) return;
  const { entry, reason } = landing;
  landing = null;
  await panel.webview.postMessage({ type: 'homeLanding', generation: homeGeneration, entry, reason });
}
function showHome(options) {
  landing = typeof options?.entry === 'string' ? { entry: options.entry, reason: String(options.reason || '').slice(0, 400) } : null;
  if (home) { home.reveal(); void land(home); return home; }
  home = api.window.createWebviewPanel('ikemenHome', 'IKEMaker Home', api.ViewColumn.Active, { enableScripts: true });
  const panel = home; homeGeneration++;
  panel.webview.html = homeHtml(homeGeneration);
  require('./shared_workspace_header').attachObserver(panel, 'transient.home');
  panel.onDidDispose(() => { if (home === panel) home = null; });
  panel.webview.onDidReceiveMessage(async message => {
    if (home !== panel) return;
    if (message?.type === 'ikemaker.header.landing') { require('./header_landing').receive(panel, message); return; }
    const shared = require('./shared_workspace_header'), universal = require('./universal_toolbar_webview').MESSAGE_TYPE;
    if (message?.type === universal) {
      const slot = require('./viewer_toolbar').legacyUniversalModel('home').slots.find(item => item.id === message.slotId);
      if (slot?.enabled) await require('./launch_controls').handleLaunchMessage(message, undefined, 'home', panel);
      return;
    }
    if (shared.isSharedMessage(message) || message?.type === 'ikemenBrowserShortcut') { await shared.handle(message, { panel, disposed: home !== panel }, 'home'); return; }
    await receive(panel, message);
  });
  return panel;
}

// Home opens by itself only when nothing else is there: no tab except VS Code's own Welcome page, no unsaved work, no viewer,
// and only after the first questions of startup are answered.
function windowIsEmpty() {
  if (home || require('./viewer_group').trackedPanels().length) return false;
  if (api.workspace.textDocuments.some(document => document.isDirty) || api.workspace.notebookDocuments?.some(document => document.isDirty)) return false;
  if (api.window.activeTextEditor || api.window.visibleTextEditors.length || api.window.activeNotebookEditor || api.debug?.activeDebugSession) return false;
  const tabs = api.window.tabGroups.all.flatMap(group => group.tabs || []);
  return tabs.every(tab => !tab.isDirty && tab.input === undefined && /^welcome$/i.test(String(tab.label || '')));
}
const wanted = () => api.workspace.getConfiguration('ikemenZss').get(STARTUP, true) !== false;
async function startup(work, delay = 1800) {
  if (!wanted() || !windowIsEmpty()) return false;
  // Anything the person opens while startup runs means the window is in use.
  let used = false;
  const watch = [api.window.tabGroups.onDidChangeTabs?.(event => { if ((event.opened || []).some(tab => tab.input !== undefined)) used = true; }), api.window.onDidChangeActiveTextEditor(editor => { if (editor) used = true; })];
  try {
    const started = Date.now();
    await Promise.resolve(work).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, Math.max(300, delay - (Date.now() - started))));
    if (used || !wanted() || !windowIsEmpty()) return false;
    showHome();
    return true;
  } finally { for (const item of watch) item?.dispose?.(); }
}

function register(vscode, context) {
  api = vscode;
  recent.configure(context);
  const refresh = () => { if (home && home.visible !== false) void home.webview.postMessage(state()); };
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.openHome', showHome), setup.onDidChange(refresh), recent.onDidChange(refresh),
    vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('ikemenZss.' + STARTUP)) refresh(); }), { dispose: () => void recent.save() });
}
module.exports = { register, homeHtml, startup };
