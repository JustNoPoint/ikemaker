'use strict';

const style = `
body[data-sff-browser-chrome] > .sff-browser-chrome {
  display:flex; flex-wrap:wrap; gap:3px 6px; align-items:center; padding:3px 5px;
  overflow:visible; background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
}
.sff-browser-caption {display:flex; align-items:baseline; gap:5px; flex:1 1 160px; min-width:0}
.sff-browser-caption > * {min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.sff-browser-caption strong {margin:0; flex:0 1 auto}
.sff-browser-caption [data-sff-owner] {font-size:11px; opacity:.9}
.sff-browser-window-actions {display:flex; flex-wrap:wrap; gap:3px; align-items:center}
.sff-browser-chrome :is(button,select,summary),body[data-sff-browser-chrome] > .tabs button {min-height:22px; padding:2px 5px; font-size:11px}
.sff-browser-chrome summary {cursor:pointer; border:1px solid var(--vscode-input-border,var(--vscode-panel-border)); white-space:nowrap}
.sff-browser-options[open] {flex:1 1 100%}
.sff-browser-option-controls {display:flex; flex-wrap:wrap; gap:4px 8px; align-items:center; padding-top:3px; max-height:min(36vh,150px); overflow:auto}
.sff-browser-option-controls label {display:inline-flex; gap:3px; align-items:center; font-size:11px}
.sff-browser-option-controls input {margin:0}
.sff-browser-option-controls #historyStatus {flex:1 1 100%}

.sff-browser-section {display:inline-flex; align-items:center; gap:4px; font-size:11px; min-width:0}
.sff-browser-section select {min-width:0}
.sff-browser-legacy {flex:1 1 100%; min-width:0}
.sff-browser-legacy > .tabs {padding:2px 0; gap:3px; flex-wrap:nowrap; overflow-x:auto; scrollbar-width:thin}
.sff-browser-legacy > .tabs button {flex:none; padding:2px 5px; font-size:11px; white-space:nowrap; outline-offset:-2px}
body[data-sff-browser-chrome] > #browserBody.sff-browser-single {grid-template-columns:minmax(0,1fr); grid-auto-rows:auto}
#browserBody.sff-browser-single > [hidden] {display:none}
#browserBody.sff-browser-single.sprites-only > #sprites,
#browserBody.sff-browser-single.groups-only > #groups {min-height:0; padding:4px 5px}
.sff-browser-list-tools {display:flex; align-items:center; flex-wrap:wrap; gap:3px 5px; margin-bottom:4px}
.sff-browser-list-tools > input {flex:1 1 8rem; min-width:0}
.sff-browser-list-tools label {display:inline-flex; align-items:center; gap:4px; font-size:11px}
.sff-browser-list-tools :is(input,select,button,summary) {padding:2px 4px; font-size:11px; min-height:22px}
.sff-browser-list-tools summary {padding:2px 5px; cursor:pointer; border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}
.sff-browser-list-tools details[open] {flex:1 1 100%}
.sff-browser-list-tools details > div {display:flex; align-items:center; flex-wrap:wrap; gap:3px; padding-top:3px}
.sff-browser-list-note {font-size:11px; flex:1 1 100%}
#workspaceMode:has(>.sff-browser-archive-actions)>h2 {margin:3px 0 5px;font-size:15px}
#workspaceMode:has(>.sff-browser-archive-actions)>p.muted {margin:3px 0 6px}
.sff-browser-archive-actions {display:grid; grid-template-columns:minmax(0,1fr); gap:7px}
.sff-browser-archive-actions fieldset {display:grid; gap:3px; min-width:0; padding:4px; border:1px solid var(--vscode-panel-border)}
.sff-browser-archive-actions button {padding:3px 6px; text-align:left}
@media(min-width:620px){.sff-browser-archive-actions {grid-template-columns:repeat(2,minmax(0,1fr))}}
.sff-browser-single :is(#groups,#sprites) .item {padding:3px 5px; margin-bottom:2px}

body[data-sff-browser-chrome] > #status {flex:none; padding:2px 5px; font-size:11px}
body[data-sff-browser-chrome] > #status:empty {display:none}
body[data-sff-browser-scroll-header] {overflow-y:auto}
body[data-sff-browser-scroll-header] > #browserBody {flex:none; overflow:visible; grid-auto-rows:auto}
body[data-sff-browser-scroll-header] > #browserBody > .pane {overflow:visible}
`;

function install(model, pinned, savePin) {
  const byId = id => document.getElementById(id);
  const header = document.querySelector('header.bar');
  const options = byId('sffBrowserStripOptions');
  const tablist = header?.nextElementSibling;
  if (!header || !options || !tablist) return;

  const caption = document.createElement('div');
  caption.className = 'sff-browser-caption';
  const heading = header.querySelector('strong');
  heading.textContent = 'Sprite explorer';
  const archive = document.createElement('span');
  archive.textContent = model.title;
  archive.title = model.filename;
  caption.append(heading, archive);
  if (model.characterDefLabel) {
    const owner = document.createElement('span');
    owner.dataset.sffOwner = '';
    owner.textContent = 'DEF: ' + model.characterDefLabel;
    owner.title = model.characterDefPath;
    caption.append(owner);
  }

  const windows = document.createElement('div');
  windows.className = 'sff-browser-window-actions';
  windows.append(byId('original'), byId('windowMode'), byId('closeBrowser'));

  const pinLabel = document.createElement('label');
  const pin = document.createElement('input');
  pin.type = 'checkbox';
  pin.id = 'sffBrowserPinHeader';
  pin.checked = pinned;
  pinLabel.append(pin, 'Keep header visible while scrolling');
  const controls = document.createElement('div');
  controls.className = 'sff-browser-option-controls';
  controls.append(pinLabel, options.querySelector('label'), byId('sffBrowserStripStatus'),
    byId('browserUndo'), byId('browserRedo'), ...header.querySelectorAll('select'), byId('historyStatus'));
  const tabsByValue = new Map([...tablist.querySelectorAll('button[data-tab]')].map(tab => [tab.dataset.tab, tab]));
  const section = document.createElement('label');
  section.className = 'sff-browser-section';
  const picker = document.createElement('select');
  picker.id = 'sffBrowserSection';
  for (const name of ['palettes','sprites','groups','layers','references','review','archiveBatch','groupsSprites','details','combined','display','animations','palfx']) {
    const tab = tabsByValue.get(name);
    if (tab) picker.add(new Option(tab.textContent.trim(), name));
  }
  section.append('Section', picker);
  picker.onchange = () => tabsByValue.get(picker.value)?.click();
  const legacyTabs = document.createElement('details'), legacySummary = document.createElement('summary');
  legacyTabs.className = 'sff-browser-legacy';
  legacySummary.textContent = 'Section tabs';
  tablist.after(byId('status'));
  legacyTabs.append(legacySummary, tablist);
  controls.append(legacyTabs);
  options.append(controls);
  options.classList.add('sff-browser-options');
  header.classList.add('sff-browser-chrome');
  header.replaceChildren(header.querySelector('[data-ikm-history]'), caption, windows, section, options);

  document.body.dataset.sffBrowserChrome = '';
  const apply = () => document.body.toggleAttribute('data-sff-browser-scroll-header', !pin.checked);
  pin.addEventListener('change', () => {
    apply();
    savePin(pin.checked);
  });
  apply();

  return { sync(tab) { picker.value = tab; heading.textContent = picker.selectedOptions[0]?.textContent || 'SFF Browser'; } };
}

function mountList(pane, view, expanded, groups, selectedGroup, chooseGroup) {
  if (!pane || !view) return;
  const sprites = view === 'sprites';
  const row = document.createElement('div');
  row.className = 'sff-browser-list-tools';
  const quick = pane.querySelector(sprites ? '#spriteFilter' : '#groupFilter');
  const status = pane.querySelector(sprites ? '#spriteStatus' : '#groupStatus');
  if (sprites) {
    const label = document.createElement('label'), picker = document.createElement('select');
    picker.id = 'sffBrowserSpriteGroup';
    for (const group of groups) picker.add(new Option(group, group));
    picker.value = selectedGroup;
    picker.disabled = !groups.length;
    picker.onchange = () => chooseGroup(Number(picker.value));
    label.append('Group', picker);
    row.append(label);
  }
  row.append(quick);
  const disclosure = document.createElement('details'), summary = document.createElement('summary');
  disclosure.dataset.sffListOptions = '';
  disclosure.open = expanded;
  const filters = pane.querySelector('.filters'), tools = pane.querySelector('.list-tools');
  const active = sprites ? [...filters.querySelectorAll('select')].filter(field => field.value !== 'all').length : 0;
  summary.textContent = sprites ? 'Filters & actions' + (active ? ' (' + active + ' active)' : '') : 'Group actions';
  disclosure.append(summary, ...(sprites ? [filters] : []), tools);
  status.classList.add('sff-browser-list-note');
  row.append(disclosure, status);
  pane.querySelector('.pane-title').replaceWith(row);
  if (!sprites) filters.remove();
}

const clientScript = () => '(' + install.toString() + ')(model,browserHeaderPinned,pinned=>{browserHeaderPinned=pinned;persist()})';
const listScript = () => '(' + mountList.toString() + ')';
module.exports = { style, clientScript, listScript };
