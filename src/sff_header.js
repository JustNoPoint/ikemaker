'use strict';

const path = require('node:path');
const { mountCompactFileActions } = require('./air_character_shell');
const { html: workspaceBar, MIRRORED_SLOTS } = require('./air_destination_strip');
const { placementSlots, attributes } = require('./header_context_options');
const viewerRow = require('./sff_viewer_row');
const sourceBand = require('./sff_source_band');

const FILE_SHORTCUTS = [
    ['new', 'New', '+'], ['close', 'Close', '×'], ['open', 'Open', '↗'], ['save', 'Save SFF', '▣'],
    ['recovery', 'Recovery / History', '↺'], ['backup', 'Backup', '↥'],
    ['training', 'Training', '◎'], ['restart', 'Restart IKEMEN', '⟳'], ['save-as', 'Save As', '⎘'], ['auto-save', 'Auto Save', '↻']
];

function destinationRowHtml() {
  const extra = '<div class="viewer-destination-group" data-sff-destination-group="extras" role="group" aria-label="File and launch">' +
      FILE_SHORTCUTS.map(([slot, title, icon]) => {
        const placeable = placementSlots.includes(slot), setup = slot === 'training';
        const context = placeable || setup ? attributes(slot) : '';
        return `<button type="button" class="viewer-destination" data-destination="sff-${slot}" data-destination-slot="${slot}" data-destination-title="${title}" data-destination-placeable="${placeable}" data-ikm-action-icon=""${context}${setup ? ' data-destination-training-setup aria-haspopup="menu" aria-expanded="false"' : ''} aria-label="${title}"><span class="sff-destination-glyph" aria-hidden="true">${icon}</span><span class="viewer-destination-name" data-ikm-action-label>${title}</span></button>`;
      }).join('') + '</div>';
  return workspaceBar('sff', extra);
}

function compactEntityLabels(entities) {
  const itemFolder = item => item.kind === 'character' && item.ownerFile ? path.dirname(item.ownerFile) : '';
  const fold = value => value.toLocaleLowerCase('en-US');
  const counts = new Map(), folderCounts = new Map();
  for (const item of entities) {
    const label = fold(item.label), folder = itemFolder(item);
    counts.set(label, (counts.get(label) || 0) + 1);
    if (folder) {
      const key = process.platform === 'win32' ? fold(folder) : folder;
      folderCounts.set(key, (folderCounts.get(key) || 0) + 1);
    }
  }
  const compact = item => {
    const folder = itemFolder(item);
    if (!folder || folderCounts.get(process.platform === 'win32' ? fold(folder) : folder) < 2) return false;
    const root = fold(path.basename(folder)), label = fold(item.label);
    return label === root || counts.get(label) > 1 ||
      (label.startsWith(root + ' \u2014 ') && label.endsWith(' \u00b7 ' + fold(path.basename(item.ownerFile))));
  };
  const used = new Set(entities.filter(item => !compact(item)).map(item => fold(item.label)));
  return entities.map(item => {
    if (!compact(item)) return item;
    const filename = path.basename(item.ownerFile), stem = path.basename(filename, path.extname(filename));
    let label = used.has(fold(stem)) ? filename : stem;
    let duplicate = 2;
    while (used.has(fold(label))) label = filename + ' (' + duplicate++ + ')';
    used.add(fold(label));
    return { ...item, label };
  });
}

const STYLE = `
.sff-entity-bar, .sff-archive-bar {
  flex: none; display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center;
  min-width: 0; padding: 4px 6px; border-bottom: 1px solid var(--vscode-panel-border);
  background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
}
.sff-entity-bar>strong { font-size: 13px; }
[data-sff-header-entities] { flex: 1 1 170px; min-width: 0; }
[data-sff-header-entities] .ikemaker-entity-header { flex-wrap: nowrap; align-items: center; gap: 4px; }
[data-sff-header-entities] .ikemaker-entity-strip { display: flex; flex: 0 1 auto; border: 0; padding: 0; background: transparent; }
[data-sff-header-entities] .ikemaker-entity-tabs { max-width: 100%; }
.sff-entity-bar button, .sff-entity-bar select, .sff-entity-bar summary, .sff-archive-bar button {
  font: inherit; font-size: 11px; min-height: 24px; padding: 1px 5px; border-radius: 3px;
}
.sff-entity-bar :is(button,select,summary) {
  border: 1px solid var(--vscode-panel-border); color: var(--vscode-input-foreground);
  background: var(--vscode-input-background);
}
.sff-entity-bar :is(button,summary):hover { background: var(--vscode-toolbar-hoverBackground); }
.sff-entity-bar .air-entity-tab-item {
  display: flex; align-items: center; flex: 0 0 auto; max-width: min(180px,100%);
  height: 25px; border: 1px solid var(--vscode-panel-border); border-radius: 3px;
  background: var(--vscode-tab-inactiveBackground,var(--vscode-editor-background));
}
.sff-entity-bar .air-entity-tab-item:has([aria-selected="true"]) { border-color: var(--vscode-focusBorder); }
.sff-entity-bar .ikemaker-entity-tab { flex: 1 1 auto; min-width: 0; max-width: none; white-space: nowrap; }
.sff-entity-bar .air-entity-tab-item button { outline-offset: -1px; border: 0; background: transparent; }
.sff-entity-bar [data-air-entity-close] { flex: none; min-inline-size: 22px; padding-inline: 5px; font-size: 15px; }
.sff-entity-bar .air-entity-file-actions { flex: none; }
.sff-entity-bar .air-entity-file-actions summary { white-space: nowrap; display: list-item; cursor: pointer; line-height: 21px; }
.sff-entity-bar .air-entity-file-panel {
  position: fixed; z-index: 10060; width: min(286px,calc(100vw - 16px)); box-sizing: border-box;
  display: grid; gap: 5px; padding: 7px; overflow: auto; border: 1px solid var(--vscode-panel-border);
  background: var(--vscode-menu-background,var(--vscode-editor-background)); box-shadow: 0 4px 12px #0005;
}
.sff-entity-bar details:not([open])>.air-entity-file-panel { display: none; }
.sff-entity-bar .air-entity-file-panel :is(input,button,select) { min-width: 0; margin: 0; max-width: 100%; }
.sff-entity-bar .air-entity-scroll-controls { display: flex; align-items: center; gap: 4px; }
.sff-entity-bar .air-entity-scroll-controls>input { flex: 1; }
[data-sff-header-button-labels] { display: inline-flex; gap: 4px; align-items: center; font-size: 11px; }
.sff-header-options { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.sff-header-options>label { display: inline-flex; gap: 4px; align-items: center; font-size: 11px; white-space: nowrap; }
#sffLaunchHeader[hidden], .sff-entity-bar [hidden] { display: none!important; }
[data-sff-menu-bar] { background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)); }
[data-sff-menu-bar]>details>summary[data-ikm-action-icon]::before { content: none!important; }
[data-sff-menu-bar]>details>summary [data-ikm-action-label] { display: inline!important; }
[data-sff-menu-bar]>button:is([data-sff-toolbar-more],[data-toolbar-search]) { min-height: 24px; padding: 2px 6px; font-size: 11px; }
[data-sff-launch] .ikm-toolbar-bar { position: static; background: none; }
.launch-controls[data-sff-launch]>.viewer-destination-strip { background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)); }
[data-sff-launch] button.viewer-destination[data-header-context-options]:enabled:not([aria-disabled="true"]) {
  position: relative; border: 1px solid var(--vscode-contrastBorder,var(--vscode-input-border,var(--vscode-panel-border)))!important;
}
[data-sff-launch] .viewer-destination[data-header-context-options]:not([aria-disabled="true"])::after {
  content: ""; position: absolute; inset-inline-end: 2px; inset-block-end: 2px; width: 4px; height: 4px;
  border-inline-end: 1px solid currentColor; border-block-end: 1px solid currentColor; pointer-events: none;
}
html:not([data-ikm-action-labels="icons"]) [data-sff-launch] .sff-destination-glyph { display: none; }
[data-sff-viewer-toolbar], [data-sff-viewer-icons], [data-sff-viewer-disclosures] {
  display: flex; flex-wrap: wrap; min-width: 0; max-width: 100%; gap: 3px; align-items: center;
}
[data-sff-viewer-toolbar] {
  padding: 2px 4px; border-block: 1px solid var(--vscode-panel-border);
  background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
  color: var(--vscode-foreground); font: 12px var(--vscode-font-family,"Segoe UI",sans-serif);
}
[data-sff-viewer-label] { padding-inline: 2px; color: var(--vscode-descriptionForeground); }
[data-sff-viewer-icons]>button, [data-sff-viewer-disclosures] summary, [data-sff-viewer-toolbar]>[data-sff-toolbar-more] {
  box-sizing: border-box; min-height: 26px; min-width: 26px; padding: 1px 4px; margin: 0; font: inherit;
  color: var(--vscode-input-foreground,var(--vscode-foreground)); background: var(--vscode-input-background);
  border: 1px solid var(--vscode-input-border,var(--vscode-contrastBorder,var(--vscode-panel-border)));
  border-radius: 2px; cursor: pointer; white-space: nowrap;
}
[data-sff-viewer-icons]>button {
  display: inline-flex; align-items: center; justify-content: center; padding: 0 4px!important;
  border: 1px solid var(--vscode-input-border,var(--vscode-contrastBorder,var(--vscode-panel-border)))!important;
}
html[data-ikm-action-labels="icons"] [data-sff-viewer-icons]>button { padding-inline: 2px!important; }
[data-sff-viewer-toolbar]>[data-sff-toolbar-more] { padding: 1px 5px!important; }
[data-sff-viewer-icons]>button:hover, [data-sff-viewer-toolbar] :is(summary,[data-sff-toolbar-more]):hover {
  background: var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground));
}
[data-sff-viewer-icons]>button[aria-disabled="true"] { opacity: .52; cursor: not-allowed; }
[data-sff-viewer-icons]>button[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder); outline-offset: -2px; }
[data-sff-viewer-icons] svg { width: 19px; height: 19px; pointer-events: none; }
[data-sff-viewer-icons] .ikm-icon-text, html[data-ikm-action-labels="icons"] [data-sff-viewer-caption],
html:not([data-ikm-action-labels="icons"]) [data-sff-viewer-icons] svg { display: none!important; }
[data-sff-viewer-toolbar]>[data-sff-toolbar-more] { margin-inline-start: auto; }
[data-sff-viewer-disclosures] summary { display: inline-flex; align-items: center; }
[data-sff-viewer-disclosures] summary::before { content: "›"; margin-inline-end: 4px; }
[data-sff-viewer-disclosures] details[open]>summary::before { content: "⌄"; }
[data-sff-viewer-disclosures] .viewer-dropdown>div {
  position: fixed; width: max-content; min-width: min(220px,calc(100vw - 16px));
  max-width: calc(100vw - 16px); overflow: auto;
}
[data-sff-launch]:has([data-sff-viewer-toolbar]) .viewer-icon-toolbar [data-toolbar-icon-action]:is(
  [data-toolbar-icon-action="sff.element.undoAsset"], [data-toolbar-icon-action="sff.element.redoAsset"],
  [data-toolbar-icon-action="shared.special.reset-layout"]) { display: none!important; }
@media (forced-colors:active) {
  [data-sff-viewer-icons]>button, [data-sff-viewer-disclosures] summary, [data-sff-viewer-toolbar]>[data-sff-toolbar-more] { border-color: ButtonText!important; }
}
body:is([data-sff-header-size="compact"],[data-sff-header-size="hidden"]) [data-sff-destination-group="extras"],
body:is([data-sff-header-size="standard"],[data-sff-header-size="expanded"]) [data-sff-extra-mirror] { display: none!important; }
.sff-archive-bar { font-size: 11px; }
.sff-archive-link { display: inline-flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 0; max-width: 100%; }
.sff-archive-link :is(strong,button), .sff-archive-bar #chooseCharacterOwner {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.sff-archive-bar button {
  max-width: 100%; color: var(--vscode-input-foreground,var(--vscode-foreground)); background: var(--vscode-input-background);
  border: 1px solid var(--vscode-input-border,var(--vscode-contrastBorder,var(--vscode-panel-border)));
}
.sff-archive-bar button:hover:not([aria-disabled="true"]) { background: var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground)); }
.sff-archive-bar button[aria-disabled="true"] { opacity: .64; cursor: not-allowed; }
.sff-archive-bar button[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder); outline-offset: -2px; }
.sff-archive-bar :is([data-sff-owner-status],[data-sff-source-status]):empty, .sff-archive-bar [hidden] { display: none; }
.sff-archive-bar :is([data-sff-owner-status],[data-sff-source-status]) {
  color: var(--vscode-descriptionForeground); flex: 1 1 300px; overflow-wrap: anywhere;
}
.sff-archive-browser-tools { margin-inline-start: auto; display: inline-flex; gap: 4px; flex-wrap: wrap; max-width: 100%; }
.sff-archive-browser-tools svg { width: 15px; height: 15px; vertical-align: middle; pointer-events: none; }
html:not([data-ikm-action-labels="icons"]) .sff-archive-browser-tools svg { display: none; }
html[data-ikm-action-labels="icons"] .sff-archive-browser-tools [data-sff-source-caption] { display: none; }
@media (forced-colors:active) { .sff-archive-bar button { border-color:ButtonText; } }
@media (max-width: 560px) {
  .sff-header-options { flex: 1 0 100%; justify-content: flex-end; }
  [data-sff-header-entities] { flex: 1 1 0; }
  [data-sff-header-entities] .ikemaker-entity-strip:has(.air-entity-tab-item:nth-child(2):last-child) { flex: 1 1 0; }
  .sff-entity-bar .ikemaker-entity-tabs:has(>.air-entity-tab-item:nth-child(2):last-child) { flex: 1 1 0; }
  .sff-entity-bar .ikemaker-entity-tabs:has(>.air-entity-tab-item:nth-child(2):last-child)>.air-entity-tab-item {
    max-width: calc((100% - 3px)/2);
  }
}
`;

function installFileActions(doc, menu) {
  if (!menu) return;
  const { panel, summary, control, dismiss } = menu;
  const save = control('Save Project'), copy = control('Save As…'), auto = control('Auto Save');
  save.title = 'Save pending axes and sprite names for this SFF';
  copy.title = 'Copy this SFF and its pending axes. Project files and name metadata stay with the original.';
  save.setAttribute('aria-keyshortcuts', 'Control+S Meta+S');
  copy.setAttribute('aria-keyshortcuts', 'Control+Shift+S Meta+Shift+S');
  auto.setAttribute('aria-pressed', 'false');
  auto.disabled = true;
  const request = action => {
    if (summary.parentElement.open) dismiss();
    doc.dispatchEvent(new CustomEvent('ikemakerSffFileAction', { detail: action }));
  };
  for (const [button, action] of [[save, 'save'], [copy, 'copy'], [auto, 'autoSave']]) {
    button.dataset.sffFileAction = action;
    button.onclick = () => request(action);
  }
  doc.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey ||
        event.ctrlKey === event.metaKey || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) request(event.shiftKey ? 'copy' : 'save');
  }, true);
  const pending = doc.createElement('span');
  pending.dataset.sffFilePending = '';
  pending.setAttribute('role', 'status');
  pending.hidden = true;
  summary.append(pending);
  panel.prepend(save, copy, auto);
  doc.addEventListener('ikemakerSffPendingFileEdits', event => {
    pending.textContent = event.detail ? ' · Pending' : '';
    pending.hidden = !event.detail;
  });
  doc.defaultView.addEventListener('message', ({data}) => {
    if (data?.type !== 'ikemenSavePolicy') return;
    auto.disabled = false;
    auto.setAttribute('aria-pressed', String(data.enabled === true));
    auto.textContent = 'Auto Save: ' + (data.enabled === true ? 'On' : 'Off');
  });
}

function mount(doc, mountFileActions, mountSaveActions, destinationHtml, viewerHtml, mirroredSlots) {
  const launch = doc.querySelector('header>.launch-controls');
  const entity = launch?.querySelector('.ikemaker-entity-header');
  const owner = doc.getElementById('chooseCharacterOwner');
  if (!entity || !owner) return;
  const header = launch.parentElement;
  const top = doc.createElement('div');
  top.className = 'sff-entity-bar';
  top.innerHTML = '<strong>IKeMaker</strong><div data-sff-header-entities></div><div class="sff-header-options"><label data-sff-header-button-labels>Buttons</label><label>Header <select aria-label="SFF header size"><option value="compact">Compact</option><option value="hidden">Hidden</option></select></label><button type="button" data-sff-header-reveal aria-controls="sffLaunchHeader" aria-expanded="false" hidden>Menus and tools</button></div>';
  top.querySelector('[data-sff-header-entities]').append(entity);
  header.before(top);
  const tabs=entity.querySelector('[data-entity-tabs]');
  if(tabs&&doc.defaultView.ResizeObserver)new doc.defaultView.ResizeObserver(()=>{
    const focused=doc.activeElement?.closest('.air-entity-tab-item');
    const row=tabs.contains(focused)?focused:tabs.querySelector('[aria-selected="true"]')?.parentElement;
    if(!row||!tabs.clientWidth)return;
    const bounds=tabs.getBoundingClientRect(), item=row.getBoundingClientRect();
    if(item.left<bounds.left)tabs.scrollLeft+=item.left-bounds.left;
    else if(item.right>bounds.left+tabs.clientWidth)tabs.scrollLeft+=item.right-bounds.left-tabs.clientWidth;
  }).observe(tabs);
  header.classList.add('sff-compact-launch-host');
  header.id = 'sffLaunchHeader';
  launch.dataset.sffLaunch = '';
  const menu = launch.querySelector('.viewer-dropdown-toolbar');
  menu.dataset.sffMenuBar = '';
  const spritesMenu = menu.querySelector('[data-toolbar-menu="Sprites"]');
  menu.querySelector('[data-toolbar-menu="Palettes"]').after(spritesMenu);
  const imageTools = menu.querySelector('[data-toolbar-menu="Image tools"]');
  if(imageTools)spritesMenu.after(imageTools);
  launch.prepend(menu);
  menu.insertAdjacentHTML('afterend', destinationHtml);
  launch.querySelector('[data-destination-strip]').insertAdjacentHTML('afterend', viewerHtml);
  const extras = [...launch.querySelectorAll('[data-sff-destination-group="extras"] [data-destination-slot]')].map(button => button.dataset.destinationSlot);
  for (const original of launch.querySelectorAll('[data-universal-slot]')) {
    if (mirroredSlots.includes(original.dataset.universalSlot)) original.dataset.destinationMirrored = 'true';
    if (extras.includes(original.dataset.universalSlot)) original.dataset.sffExtraMirror = '';
  }
  // Let the entity header bind its original controls before moving them into File actions.
  queueMicrotask(() => mountSaveActions(doc, mountFileActions(doc, { scope: 'SFF', entityHost: '[data-sff-header-entities]',
    menuSelector: '.viewer-dropdown-toolbar', createId: 'command.sff.createNew' })));

  const source = doc.createElement('div');
  source.className = 'sff-archive-bar';
  source.setAttribute('role', 'region');
  source.setAttribute('aria-label', 'SFF archive and character owner');
  source.innerHTML = '<span class="sff-archive-link"><strong></strong><span aria-hidden="true">↔</span><button type="button" data-sff-source-air>AIR unavailable</button></span>' +
    '<span class="sff-archive-browser-tools"><button type="button" data-sff-source-right aria-controls="right1" aria-pressed="false" aria-label="Right sidebar" title="Toggle the SFF Inspector sidebar">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="1"/><path d="M15 4v16"/></svg><span data-sff-source-caption>Right sidebar</span></button>' +
    '<button type="button" data-sff-source-float aria-label="Float Browser" title="Open the exact Sprite Browser in a floating window">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 5H5v15h15v-6M14 4h6v6M20 4l-9 9"/></svg><span data-sff-source-caption>Float Browser</span></button></span>';
  const filename = source.querySelector('strong');
  filename.textContent = header.querySelector(':scope>div>.title')?.textContent || '';
  filename.title = filename.textContent;
  const status = doc.createElement('span');
  status.dataset.sffOwnerStatus = '';
  status.setAttribute('role', 'status');
  status.id = 'sffOwnerStatus';
  owner.setAttribute('aria-describedby', status.id);
  const revert = doc.createElement('button');
  revert.type = 'button';
  revert.className = 'tool';
  revert.dataset.sffOwnerRevert = '';
  revert.textContent = 'Reload / Discard Pending…';
  revert.hidden = true;
  const formerOwnerRow = owner.parentElement;
  source.querySelector('.sff-archive-browser-tools').before(owner);
  source.append(status, revert);
  if (!formerOwnerRow.hasChildNodes()) formerOwnerRow.remove();
  header.after(source);

  const size = top.querySelector('select[aria-label="SFF header size"]');
  const reveal = top.querySelector('[data-sff-header-reveal]');
  function show(visible) {
    if (!visible) {
      if (header.contains(doc.activeElement)) size.focus();
      for (const dropdown of header.querySelectorAll('.viewer-dropdown[open]')) dropdown.open = false;
    }
    header.hidden = !visible;
    reveal.setAttribute('aria-expanded', String(visible && size.value === 'hidden'));
    doc.dispatchEvent(new Event('ikemakerSffHeaderSize'));
  }
  function setSize(value) {
    size.value = Array.from(size.options).some(option => option.value === value) ? value : 'compact';
    doc.body.dataset.sffHeaderSize = size.value;
    reveal.hidden = size.value !== 'hidden';
    show(size.value !== 'hidden');
  }
  reveal.addEventListener('click', () => show(header.hidden));
  return { connect(bridge) {
    setSize(bridge.getState()?.sffHeaderSize);
    size.addEventListener('change', () => {
      setSize(size.value);
      bridge.setState({ ...bridge.getState(), sffHeaderSize: size.value });
    });
  } };
}

// The SFF side of the shared switcher: it reads and drives the existing Section selector and sidebar toggle.
function bindSectionSwitcher(doc, mountSwitcher) {
  const rail = doc.getElementById('right1'), select = doc.getElementById('sffInspectorSection');
  const anchor = doc.querySelector('.sff-archive-bar [data-sff-source-right]');
  if (!rail || !select || !anchor) return;
  const usable = node => !node.disabled && !node.hidden;
  mountSwitcher(doc, {
    sections: () => [...select.options].filter(usable).map(option => ({ id: option.value, name: option.textContent.trim() })),
    current: () => select.value,
    activate: id => { select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); },
    isOpen: () => !rail.classList.contains('hidden'),
    open: () => globalThis.ikemenToggleSffInspector?.(),
    watch(refresh) {
      // Other routes set the selector in code, which raises no event; the section tabs they update do change.
      const observer = new MutationObserver(refresh);
      observer.observe(rail, { attributeFilter: ['class'] });
      observer.observe(rail.querySelector('.sff-inspector-header') || rail, { subtree: true, childList: true, attributeFilter: ['aria-selected', 'disabled', 'hidden'] });
      select.addEventListener('change', refresh);
    }
  }, anchor);
}

function install(page, nonce, projection) {
  const row = viewerRow.html(require('./viewer_toolbar').menuDefinitions('sff'));
  const destinations = require('./sff_workspace_destinations');
  const state = JSON.stringify({ binding: projection?.binding || '', source: projection?.source || null }).replace(/</g, '\\u003c');
  const switcher = require('./right_section_switcher');
  const end = page.lastIndexOf('</body>');
  if (end >= 0) page = page.slice(0, end) + `<script nonce="${nonce}">(${bindSectionSwitcher.toString()})(document,(${switcher.client.toString()}));</script>` + page.slice(end);
  return page.replace('</head>', `<style nonce="${nonce}">${STYLE}${switcher.style()}</style></head>`)
    .replace(`<script nonce="${nonce}">const vscode=acquireVsCodeApi();`,
      `<script nonce="${nonce}">const vscode=acquireVsCodeApi();(${mount.toString()})(document, (${mountCompactFileActions.toString()}), (${installFileActions.toString()}),${JSON.stringify(destinationRowHtml())},${JSON.stringify(row)},${JSON.stringify(MIRRORED_SLOTS)})?.connect(vscode);${destinations.clientScript(projection)}(${viewerRow.client.toString()})(document);(${sourceBand.client.toString()})(document,vscode,${state},${JSON.stringify(destinations.SOURCE_READY)},${JSON.stringify(destinations.SOURCE_STATE)},${JSON.stringify(destinations.WAIT)});`);
}

module.exports = { install, compactEntityLabels };
