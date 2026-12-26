'use strict';

// Project/Files view of the Text Editor Viewer's left pane: the text files the chosen Character DEF assigns.
// The page only ever names a row number; the host keeps the paths and proves the assignment again before opening.
const fs = require('node:fs');
const path = require('node:path');
const { resolveAssigned } = require('./related_work');
const { parseDef, sections, unquote } = require('./def_model');
const { assignedPath } = require('./character_dependency_model');

const requestType = 'viewerCodeOpenAssigned';
const mediaRequestType = 'viewerCodeOpenAssignedMedia';
const { readSource } = require('./viewer_code_host');
const { MAX_PATCH_BYTES } = require('./reviewed_workspace_patch_writer');

function isTextFile(filename) {
  try {
    return !readSource(filename, MAX_PATCH_BYTES, 'The assigned text file').text.includes('\0');
  } catch (_) {
    return false;
  }
}
const groups = ['Definition', 'States', 'Commands', 'Constants', 'Animation', 'Other'];
const identity = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);

function realFile(filename) {
  try { return fs.statSync(filename).isFile() ? fs.realpathSync(filename) : ''; }
  catch (_) { return ''; }
}

function assignedFiles(defPath, defText) {
  const assets = resolveAssigned(defPath, defText);
  const all = sections(parseDef(defText, defPath), 'files'), entries = all[0]?.entries || [];
  const role = key => /^st(?:common|\d*)$/i.test(key) ? 'States' : /^cmd$/i.test(key) ? 'Commands' :
    /^cns$/i.test(key) ? 'Constants' : /^(?:anim|air)$/i.test(key) ? 'Animation' : 'Other';
  const rows = new Map();
  function add(filename, group, label, problem) {
    if (!filename) return;
    const key = identity(filename), row = rows.get(key);
    if (row) {
      if (!row.labels.includes(label)) row.labels.push(label);
      row.problem ||= problem;
    } else rows.set(key, { filename: path.resolve(filename), group, labels: [label], problem });
  }
  add(defPath, 'Definition', 'DEF', '');
  const values = new Map();
  for (const entry of entries) {
    const key = String(entry.key || '').trim().toLowerCase();
    values.set(key, (values.get(key) || new Set()).add(unquote(String(entry.value || '').trim())));
  }
  for (const entry of entries) {
    const key = String(entry.key || '').trim().toLowerCase();
    if (!key || !unquote(String(entry.value || '').trim())) continue;
    const filename = assignedPath(defPath, entry.value, key);
    add(filename, role(key), key, all.length > 1 || values.get(key).size > 1 ?
      'The DEF assigns ' + key + ' more than once, so it is ambiguous.' : '');
  }
  // The project service's own answer must agree; a file it does not assign is never offered.
  const service = new Set([defPath, ...assets.code, assets.air, assets.commands, assets.constants, assets.movelist]
    .filter(Boolean).map(identity));
  return [...rows.values()].filter(row => service.has(identity(row.filename)) && isTextFile(row.filename))
    .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group))
    .map((row, id) => ({ id, ...row, real: realFile(row.filename) }));
}

function rows(files, defPath, current) {
  return files.map(file => ({ id: file.id, group: file.group, labels: file.labels.join(', '),
    name: path.basename(file.filename),
    path: (path.relative(path.dirname(defPath), file.filename) || path.basename(file.filename)).replace(/\\/g, '/'),
    current: identity(file.filename) === identity(current),
    problem: file.problem || (file.real ? '' : 'This assigned file is missing.') }));
}

// `verify` throws unless this Viewer is still active and its DEF is unchanged and saved.
async function open(vscode, files, id, readDef, verify, openText) {
  const chosen = files[id];
  const prove = () => {
    verify();
    const now = assignedFiles(files[0].filename, readDef()).find(file => identity(file.filename) === identity(chosen.filename));
    if (!chosen.real || chosen.problem || !now || now.problem || now.real !== chosen.real ||
        now.labels.join() !== chosen.labels.join()) {
      throw Error('That assignment is missing, ambiguous or has changed. Reopen the Text Editor Viewer from the Character DEF.');
    }
  };
  if (!chosen) throw Error('That file is not listed for this Character DEF.');
  prove();
  if (openText) return openText(chosen.filename, prove);
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(chosen.filename));
  prove();
  if (!document.fileName || document.isClosed || identity(document.fileName) !== identity(chosen.filename)) {
    throw Error('The exact native text document is unavailable.');
  }
  await vscode.window.showTextDocument(document, { preview: false });
}

const style = `
#codeSideTabs { display:flex; border-bottom:1px solid var(--vscode-panel-border);
  background:var(--vscode-sideBarSectionHeader-background,var(--vscode-editorGroupHeader-tabsBackground)); }
#codeSideTabs button { flex:1; min-width:0; font:inherit; font-size:12px; background:none; border:0; border-bottom:2px solid transparent;
  color:var(--vscode-sideBarTitle-foreground,var(--vscode-foreground)); }
#codeSideTabs button[aria-selected="true"] { font-weight:600; border-bottom-color:var(--vscode-focusBorder); }
#codeOutline [role="tabpanel"][hidden] { display:none!important; }
#codeFiles h3 { margin:6px 0 2px; font-size:11px; text-transform:uppercase; color:var(--vscode-descriptionForeground,var(--vscode-foreground)); }
#codeFiles ul { list-style:none; margin:0; padding:0; display:grid; gap:2px; }
#codeFiles button { width:100%; text-align:start; font:inherit; line-height:1.25; padding:3px 4px; background:none; border-color:transparent;
  color:var(--vscode-sideBar-foreground,var(--vscode-foreground)); overflow-wrap:anywhere; }
#codeFiles button:hover { background:var(--vscode-list-hoverBackground); }
#codeFiles button[aria-current] { background:var(--vscode-list-activeSelectionBackground,var(--vscode-toolbar-hoverBackground));
  color:var(--vscode-list-activeSelectionForeground,var(--vscode-foreground)); border-color:var(--vscode-focusBorder); }
#codeFiles button[aria-disabled="true"] { color:var(--vscode-disabledForeground,GrayText); }
#codeFiles small { display:block; opacity:.8; }
@media(forced-colors:active) { #codeFiles button[aria-current],#codeSideTabs button[aria-selected="true"] { border-color:Highlight; } }
`;

function liveRows(files, media) {
  const format = { air: 'Animation Viewer', sff: 'Sprite Viewer', snd: 'Sound Viewer' };
  return files.map(row => {
    const caption = row.name + (row.group === 'Animation' ? ' · Text' : '') + (row.current ? ' (current)' : '');
    const detail = row.labels + ' · ' + row.path;
    return { ...row, kind:'text', domKey:'file', caption, accessibleName:caption+', '+detail,
      label:row.labels, relative:row.path, detail, tooltip:'Open '+row.path+' in Text Editor Viewer',
      group:row.group==='Definition' ? 'definition' : ['States','Constants'].includes(row.group) ? 'states' : 'files' };
  }).concat((media?.rows || []).filter(row => Object.hasOwn(format,row.kind)).map(row => {
    const caption = row.name + ' · ' + format[row.kind], detail = row.label + ' · ' + row.relative;
    return {...row, domKey:'media', group:'files', caption, accessibleName:caption+', '+detail, detail,
      tooltip:'Open '+row.relative+' in '+format[row.kind]};
  }));
}

function liveStyle() {
  return require('./viewer_project_explorer').style('codeFiles','codeSideTabs') + `
#codeOutline[data-project-style]>.code-pane-body{flex:1 1 auto;min-height:0}
#codeOutline[data-project-style] #codeSideTabs{flex:none;border-bottom:1px solid var(--vscode-panel-border);margin-top:auto}
#codeOutline[data-project-style] #codeSideTabs button{border-bottom:0;border-top:2px solid transparent}
#codeOutline[data-project-style] #codeSideTabs button[aria-selected=true]{border-top-color:var(--vscode-focusBorder)}
#codeOutline[data-project-style] #codeFiles{color:var(--vscode-sideBar-foreground);background:var(--vscode-sideBar-background);font-size:11px;padding:3px;border:1px solid var(--vscode-panel-border)}
#codeOutline[data-project-style] #codeFiles ul{display:block}
#codeOutline[data-project-style] #codeFiles button{align-items:flex-start}
#codeOutline[data-project-style] #codeFiles small{opacity:1}
@media(forced-colors:active){#codeOutline[data-project-style] #codeSideTabs button[aria-selected=true]{border-top-color:Highlight}}
`;
}

function mount(files, groups, type, renderTree, art, mediaType, mediaBinding) {
  const pane = document.getElementById('codeOutline');
  const tabs = [...pane.querySelectorAll('[role="tab"]')];
  const list = document.getElementById('codeFiles');
  let buttons = [];
  if (renderTree) {
    buttons = renderTree(list,{rows:files},art,row=>vscode.postMessage(row.domKey==='media' ?
      {type:mediaType,binding:mediaBinding,id:row.id} : {type,id:row.id}));
    buttons.forEach(button=>{button.tabIndex=-1;});
  } else for (const group of groups) {
    const members = files.filter(file => file.group === group);
    if (!members.length) continue;
    const title = document.createElement('h3'), items = document.createElement('ul');
    title.textContent = group;
    items.setAttribute('aria-label', group);
    for (const file of members) {
      const item = document.createElement('li'), button = document.createElement('button');
      const name = document.createElement('span'), detail = document.createElement('small');
      button.type = 'button';
      button.dataset.file = file.id;
      name.textContent = file.name + (file.current ? ' (current)' : '');
      detail.textContent = file.labels + ' · ' + file.path;
      button.title = file.problem || 'Open ' + file.path + ' in VS Code';
      if (file.current) button.setAttribute('aria-current', 'page');
      if (file.problem) { button.setAttribute('aria-disabled', 'true'); detail.textContent += ' · ' + file.problem; }
      button.tabIndex = -1;
      button.onclick = () => { if (!file.problem) vscode.postMessage({ type, id: file.id }); };
      button.append(name, detail);
      item.append(button);
      items.append(item);
      buttons.push(button);
    }
    list.append(title, items);
  }
  const home = buttons.find(button => button.hasAttribute('aria-current')) || buttons[0];
  if (home) home.tabIndex = 0;
  const visibleButtons = () => renderTree ? buttons.filter(button=>!button.closest('details:not([open])') && button.getClientRects().length) : buttons;
  const syncRoving = () => {
    if (!renderTree) return;
    const visible=visibleButtons(), current=buttons.find(button=>button.tabIndex===0);
    if (!visible.length || visible.includes(current)) return;
    if (current) current.tabIndex=-1;
    (visible.find(button=>button.hasAttribute('aria-current')) || visible[0]).tabIndex=0;
  };
  function select(tab, focus) {
    for (const item of tabs) {
      const on = item === tab;
      item.setAttribute('aria-selected', String(on));
      item.tabIndex = on ? 0 : -1;
      document.getElementById(item.getAttribute('aria-controls')).hidden = !on;
    }
    syncRoving();
    vscode.setState({ ...vscode.getState(), codeSideTab: tab.id });
    if (focus) tab.focus();
  }
  tabs.forEach((tab, index) => {
    tab.onclick = () => select(tab, false);
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
        (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      select(tabs[next], true);
    });
  });
  list.addEventListener('keydown', event => {
    const available = visibleButtons(), at = available.indexOf(event.target);
    if (at < 0 || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 :
      Math.max(0, Math.min(available.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)));
    if (renderTree) buttons.forEach(button=>{button.tabIndex=-1;});
    else available[at].tabIndex = -1;
    available[next].tabIndex = 0;
    available[next].focus();
  });
  if (renderTree) {
    list.addEventListener('toggle',syncRoving,true);
    list.addEventListener('focusin',event=>{
      if (buttons.includes(event.target)) buttons.forEach(button=>{button.tabIndex=button===event.target ? 0 : -1;});
    });
  }
  document.addEventListener('viewerCodeRestoreFocus', ({ detail }) => { if (detail === 'codeOutlineQuery') select(tabs[0], false); });
  select(tabs.find(tab => tab.id === vscode.getState()?.codeSideTab) || tabs[0], false);
}

function clientScript(model, media, live = false) {
  const rows = live ? liveRows(model,media) : model;
  const project = live ? require('./viewer_project_explorer') : null;
  return '(' + mount.toString() + ')(' + JSON.stringify(rows).replace(/</g, '\\u003c') + ',' + JSON.stringify(groups) + ',' +
    JSON.stringify(requestType) + (live ? ',' + project.renderTree.toString() + ',' + JSON.stringify(project.TREE_ART) + ',' +
      JSON.stringify(mediaRequestType) + ',' + JSON.stringify(media?.binding || '') : '') + ');';
}

module.exports = { assignedFiles, rows, open, style, liveStyle, clientScript, requestType, mediaRequestType };
