'use strict';

const HEADER_KEY = 'ikemaker.airHeaderSize.v1';
const utilityStrip = require('./utility_strip');
const statusRow = require('./viewer_status_row');
const ANIMATION_ICONS = {
  'New animation': '<path fill="#ffd163" stroke="#8f6316" d="m12 2 2.5 6.7 7 .3-5.5 4.5 1.9 6.8-5.9-4-5.9 4 1.9-6.8L2.5 9l7-.3z"/>',
  'Delete animations': '<path fill="none" stroke="#f4777e" stroke-width="3.3" stroke-linecap="round" d="m6 6 12 12m0-12L6 18"/>',
  'Duplicate animation': '<rect x="7" y="3" width="13" height="15" rx="1" fill="#58a8c4" stroke="#39667c"/><rect x="3" y="7" width="13" height="14" rx="1" fill="#b7e4f4" stroke="#39667c"/><path stroke="#39667c" d="M6 11h7m-7 4h7m-7 3h5"/>',
  'Edit AIR source': '<path fill="#e3eefa" stroke="#687f95" d="M4 3h10l3 3v15H4z"/><path stroke="#8294a9" d="M7 8h6m-6 3h6m-6 3h4"/><path fill="#ffd163" stroke="#8f6316" d="m11 16 8-9 3 2-8 9-4 2z"/>',
  'Play / Pause': '<path class="air-animation-play" fill="#70baff" stroke="#3974a5" d="M6 3v18l15-9z"/><path class="air-animation-pause" fill="#70baff" stroke="#3974a5" d="M6 4h4v16H6zm8 0h4v16h-4z"/>',
  Stop: '<rect x="5" y="5" width="14" height="14" rx="1.2" fill="#f4777e" stroke="#9c404c"/>'
};
const HEADER_SIZES = Object.freeze(['compact', 'hidden']);
// Pictograms adapted from the IKeMaker AIR inspector study. Keep the live
// buttons and their accessible names; the art only replaces the icon-mode glyph.
const CONTACT_SHAPES = {
  add: '<rect x="3" y="5" width="15" height="14" rx="1.5"/><path d="M10 8v8m-4-4h8"/>',
  clear: '<rect x="3" y="5" width="15" height="14" rx="1.5"/><path d="M6 12h8"/>',
  eye: '<path d="M2 12q8-12 17 0-9 11-17 0z"/><circle cx="10" cy="12" r="2.4"/>',
  search: '<circle cx="9" cy="9" r="6"/><path d="m14 14 6 6"/>',
  cross: '<path d="M11 2v5m0 9v5M2 11h5m9 0h5"/><circle cx="11" cy="11" r="6"/>',
  trash: '<path d="M4 7h14M8 7V4h6v3m-9 1 1 12h10l1-12m-8 2v7m4-7v7"/>',
  default: '<path d="M4 4h12v16H4zM8 4v7l3-2 2 2V4"/>',
  frame: '<rect x="3" y="4" width="16" height="15" rx="1.5"/><path d="M6 7h2m4 0h3"/>',
  film: '<rect x="2" y="4" width="19" height="15" rx="1.5"/><path d="M6 4v15m11-15v15M2 9h4m-4 5h4m11-5h4m-4 5h4"/>',
  swap: '<path d="M3 8h14l-4-4m7 12H6l4 4"/>',
  stack: '<rect x="6" y="4" width="13" height="12" rx="1.5"/><path d="M3 8v11h13"/>',
  push: '<rect x="6" y="4" width="11" height="15" rx="1.5"/><path d="M1 12h7l-3-3m17 3h-7l3 3"/>',
  dummy: '<circle cx="11" cy="5" r="3"/><path d="M11 8v8m-8-5h16m-8 5-5 5m5-5 5 5"/>',
  brush: '<path d="m7 13 9-11 4 3-9 11zM7 14c-5 0-2 5-6 7 2 2 6 1 9-5"/>'
};
const CONTACT_BADGES = {
  one: 'M17 16l2-2v7m-2 0h4', two: 'M16 16q1-4 4-2 2 2-1 4l-3 3h6',
  prev: 'M22 18h-8l4-4m-4 4 4 4',
  pencil: 'm14 20 6-7 2 2-6 7-3 1z', link: 'm14 19 4-4m0 5 3-3',
  pin: 'm16 13 6 2-3 3-1 4-2-4-2-1z'
};
const CONTACT_ICONS = {
  quickAddClsn1: ['add', 'one'], quickAddClsn2: ['add', 'two'],
  quickDeleteClsn: ['trash'], airCompactCoordinates: ['cross'], airCompactCollisionInspect: ['search'],
  quickToggleClsn1: ['eye', 'one'], quickToggleClsn2: ['eye', 'two'],
  quickDefaultClsn1: ['default', 'one'], quickDefaultClsn2: ['default', 'two'],
  quickClearClsn1: ['clear', 'one'], quickClearClsn2: ['clear', 'two'],
  quickShowPush: ['push'], quickDummy: ['dummy'],
  quickDeleteFrameClsn: ['frame', 'pencil'], quickDeleteActionClsn: ['film', 'pencil'],
  quickSwitchClsnType: ['swap'], quickSwitchClsnDefault: ['default', 'prev'],
  quickCopyPreviousClsn: ['stack', 'prev'], quickReuseClsn: ['stack', 'link'],
  copyPinnedCollisions: ['stack', 'pin'], reviewCollisionCleanup: ['brush']
};
let storage;
let headerState = { size: 'compact', revision: 0 };
let headerUpdates = Promise.resolve();
const headerPanels = new Set();

function supports(model) {
  return model.sourceKind !== 'stage' && !model.transfer && !model.uiOwner;
}

function configureHeader(globalState) {
  storage = globalState;
  const saved = storage?.get?.(HEADER_KEY);
  headerState = { size: HEADER_SIZES.includes(saved) ? saved : 'compact', revision: 0 };
}

async function handleHeaderMessage(message, panel) {
  if (!['airHeaderSizeReady', 'airHeaderSizeChange'].includes(message?.type)) return false;
  if (!panel?.webview) return true;
  const post = (target, error) => target.webview.postMessage({ type: 'airHeaderSizeState', ...headerState, error });
  if (message.type === 'airHeaderSizeReady') {
    if (!headerPanels.has(panel)) {
      headerPanels.add(panel);
      panel.onDidDispose?.(() => headerPanels.delete(panel));
    }
    await post(panel);
    return true;
  }
  if (!headerPanels.has(panel) || !HEADER_SIZES.includes(message.size)) return true;
  headerUpdates = headerUpdates.catch(() => {}).then(async () => {
    if (!headerPanels.has(panel)) return;
    if (headerState.size === message.size) {
      await post(panel);
      return;
    }
    try {
      if (!storage) throw new Error('AIR header preferences are unavailable');
      await storage.update(HEADER_KEY, message.size);
    } catch (_) {
      await post(panel, 'The AIR header size could not be saved.');
      return;
    }
    headerState = { size: message.size, revision: headerState.revision + 1 };
    await Promise.allSettled([...headerPanels].map(target => post(target)));
  });
  await headerUpdates;
  return true;
}

const HEADER_STYLE = `
.air-character-header { flex: none; min-width: 0; }
.air-header-recovery {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 8px;
  border-bottom: 1px solid var(--vscode-panel-border);
  background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background));
}
.air-header-recovery>strong { flex: none; font-size: 14px; }
.air-header-options { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
.air-header-options>label { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.air-header-recovery select { min-height: 26px; padding: 2px 4px; max-width: 100%; }
/* Compact entity row: Open… and Header size would otherwise fall back to the browser font at its own size. */
body[data-air-header-size="compact"] .air-header-recovery :is([data-entity-open], #airHeaderSize) { min-height: 26px; font-family: var(--vscode-font-family); font-size: 11px; }
.air-header-entities { flex: 1 1 170px; min-width: 0; }
.air-header-entities .ikemaker-entity-header { flex-wrap: nowrap; gap: 4px; align-items: center; }
.air-header-entities .ikemaker-entity-strip { display: flex; flex: 0 1 auto; border: 0; padding: 0; background: transparent; }
.air-header-entities .ikemaker-entity-tabs { max-width: 100%; }
.air-header-entities .air-entity-tab-item {
  display: flex; align-items: center; flex: 0 0 auto; max-width: min(180px,100%);
  height: 26px; border: 1px solid var(--vscode-panel-border); border-radius: 3px;
  background: var(--vscode-tab-inactiveBackground, var(--vscode-editor-background));
}
.air-header-entities .air-entity-tab-item:has([aria-selected="true"]) {
  border-color: var(--vscode-focusBorder);
  background: var(--vscode-tab-activeBackground, var(--vscode-editor-background));
}
.air-header-entities .air-entity-tab-item .ikemaker-entity-tab {
  flex: 1 1 auto; min-width: 0; max-width: none; height: 24px; border: 0; padding: 2px 6px;
  outline: 0; background: transparent; white-space: nowrap;
}
.air-header-entities .ikemaker-entity-tab[data-dirty="true"] { padding-inline-end: 17px; }
.air-header-entities .ikemaker-entity-tab[data-dirty="true"]::after { position: absolute; inset-inline-end: 5px; }
.air-header-entities [data-air-entity-close] {
  flex: none; min-width: 22px; height: 24px; padding: 0 3px; border: 0;
  background: transparent; font-size: 16px; line-height: 1;
}
.air-header-entities [data-air-entity-close]:hover { background: var(--vscode-toolbar-hoverBackground); }
.air-entity-file-actions { flex: none; }
.air-entity-file-actions summary {
  display: flex; align-items: center; gap: 5px; min-height: 26px; padding: 2px 6px;
  cursor: pointer; white-space: nowrap; border: 1px solid var(--vscode-panel-border); border-radius: 3px;
  color: var(--vscode-input-foreground); background: var(--vscode-input-background);
}
.air-entity-file-actions summary::-webkit-details-marker { display: none; }
.air-entity-file-actions summary::after {
  content: ''; width: 5px; height: 5px; margin: 0 2px 3px 1px;
  border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(45deg);
}
.air-entity-file-actions:not([open])>.air-entity-file-panel { display: none; }
.air-entity-file-panel {
  position: fixed; z-index: 10040; width: min(286px, calc(100vw - 16px)); max-height: calc(100vh - 64px);
  overflow: auto; display: grid; gap: 5px; padding: 7px; border: 1px solid var(--vscode-menu-border,var(--vscode-panel-border));
  border-radius: 3px; color: var(--vscode-menu-foreground); background: var(--vscode-menu-background,var(--vscode-editor-background));
  box-shadow: 0 4px 12px var(--vscode-widget-shadow, #0005);
}
.air-entity-file-panel>button { width: 100%; text-align: left; }
.air-entity-file-panel>.ikemaker-entity-restore, .air-entity-file-panel>input { width: 100%; min-width: 0; max-width: none; }
.air-entity-scroll-controls { display: flex; align-items: center; gap: 5px; }
.air-entity-scroll-controls>input { flex: 1; min-width: 0; }
.air-header-recovery #airHeaderStatus { flex: 1 0 100%; }
.air-header-recovery #airHeaderStatus:empty { display: none; }
.air-header-tools[hidden], .air-header-recovery [hidden] { display: none!important; }
`;
const STYLE = HEADER_STYLE + `
html[data-ikemen-mode="player"] body[data-air-character-shell] .air-header-tools .launch-controls { display: flex!important; }
/* The non-modal AIR text dialog must stay above the shell toolbar layer (z-index 10010) so its controls remain reachable. */
body[data-air-character-shell] > #airTextDialog[open] { z-index: 10020!important; }
@media(max-width:620px) {
  .air-header-options { flex: 1 0 100%; justify-content: flex-end; }
}
@media(max-width:350px) {
  .air-header-entities { flex-basis: 100%; }
}
@media(forced-colors:active) {
  .air-header-entities .air-entity-tab-item:has([aria-selected="true"]) { border-color: Highlight; }
}
.air-header-tools .viewer-dropdown-toolbar[data-air-menu-bar],
.air-header-tools .launch-controls>.viewer-destination-strip {
  justify-content: flex-start;
  margin-inline-start: 0;
}
.air-header-tools .viewer-icon-toolbar>.viewer-icon-row,
.air-header-tools .ikemaker-universal-toolbar>.ikemaker-universal-toolbar__group {
  min-width: 0;
  max-width: 100%;
  flex-wrap: wrap!important;
}
.air-header-tools .viewer-icon-toolbar [data-toolbar-icon-action="shared.special.reset-layout"] { display: none!important; }
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] {
  align-items:center; gap:3px 4px; padding:3px 4px;
  border-block:1px solid var(--vscode-panel-border);
  background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
  font:12px var(--vscode-font-family,"Segoe UI",sans-serif);
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-label] {
  display:block; padding-inline:3px; color:var(--vscode-descriptionForeground,var(--vscode-foreground));
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] .viewer-icon-row button {
  border:1px solid var(--vscode-contrastBorder,var(--vscode-input-border,var(--vscode-panel-border)))!important;
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] .viewer-icon-spacer {
  width:5px; flex-basis:5px; margin-inline-start:1px;
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] [data-toolbar-icon-action="shared.special.reset-layout"] {
  display:inline-grid!important;
}
html:not([data-ikm-action-labels="icons"]) body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] .viewer-icon-row button {
  width:auto!important; max-width:none!important; padding-inline:5px!important;
  font:inherit; white-space:nowrap;
}
html:not([data-ikm-action-labels="icons"]) body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-caption] { display:inline; }
html:not([data-ikm-action-labels="icons"]) body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] .viewer-icon-row button>span[aria-hidden] { display:none; }
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] .ikm-icon-text { display:none!important; }
@media(forced-colors:active) {
  body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] .viewer-icon-row button { border-color:ButtonText!important; }
  body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-caption] { display:inline; }
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-disclosures] {
  display:flex; flex-wrap:wrap; gap:3px;
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] :is(summary,[data-air-toolbar-more]) {
  min-height:27px; padding:4px; border:1px solid transparent;
  color:inherit; background:transparent; font:inherit; white-space:nowrap; cursor:pointer;
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] :is(summary,[data-air-toolbar-more])::before { content:"› "; }
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] :is(details[open]>summary,[aria-expanded="true"][data-air-toolbar-more])::before { content:"⌄ "; }
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] [data-air-toolbar-more] { margin-inline-start:auto; }
.air-header-tools [data-air-viewer-disclosures] .viewer-dropdown > div {
  position:fixed; width:max-content; min-width:min(220px,calc(100vw - 16px)); max-width:calc(100vw - 16px);
}
body[data-air-header-size="compact"] .air-header-tools [data-air-viewer-toolbar] :is(summary,[data-air-toolbar-more]):hover,
.air-header-tools [data-air-viewer-toolbar] :is(details[open]>summary,[aria-expanded="true"][data-air-toolbar-more]) {
  background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground));
}
.air-header-tools .viewer-dropdown-toolbar [data-air-toolbar-more] {
  flex: none; min-width: 27px; min-height: 27px; padding: 0 5px; font-size: 16px;
  border: 1px solid var(--vscode-button-border,var(--vscode-panel-border));
  background: var(--vscode-button-secondaryBackground,var(--vscode-input-background));
  color: var(--vscode-button-secondaryForeground,var(--vscode-foreground));
}
.air-header-tools .viewer-dropdown-toolbar [data-air-toolbar-more][aria-expanded="true"] {
  border-color: var(--vscode-focusBorder);
  background: var(--vscode-list-activeSelectionBackground,var(--vscode-input-background));
}
.air-header-tools .air-toolbar-utilities { flex-wrap: wrap; }
.air-header-tools .air-toolbar-utilities>label { display: inline-flex; align-items: center; gap: 4px; }
@media(max-width:620px) {
  .air-header-tools [data-air-menu-bar]>:is(.viewer-action-search-button,.viewer-right-browser-button) {
    width: 28px; min-width: 28px; padding-inline: 0!important; margin-inline-end: 0;
  }
  .air-header-tools [data-air-menu-bar]>:is(.viewer-action-search-button,.viewer-right-browser-button)>[data-ikm-action-label] { display: none; }
  .air-header-tools [data-air-menu-bar]>:is(.viewer-action-search-button,.viewer-right-browser-button)::before {
    content: attr(data-ikm-action-icon); content: attr(data-ikm-action-icon) / "";
    font-family: "Segoe UI Symbol","Noto Sans Symbols 2",sans-serif;
  }
}
body[data-air-character-shell] .air-source-band {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-width: 0;
  padding: 4px 8px;
  border-bottom: 1px solid var(--vscode-panel-border);
  background: var(--vscode-sideBar-background,var(--vscode-editor-background));
  font-size: 12px;
}
.air-source-binding { display: contents; }
.air-source-binding>div { display: flex; align-items: center; min-width: 0; max-width: 100%; gap: 4px; }
.air-source-binding dt { color: var(--vscode-descriptionForeground); }
.air-source-binding dd { min-width: 0; margin: 0; white-space: nowrap; }
.air-source-binding .air-source-sff { overflow: hidden; text-overflow: ellipsis; max-width: 185px; }
.air-source-binding #title { display: block; max-width: min(215px,100%); margin: 0; overflow: hidden; text-overflow: ellipsis; }
.air-source-binding dd:has(#connectedAirHost[data-current-air]) #title { display: none; }
.air-source-binding #chooseAirCharacterOwner, .air-source-owner-label { display: block; max-width: min(210px,100%); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.air-source-owner-label[hidden] { display: none; }
.air-source-band>.air-shell-disclosure { min-width: 0; }
.air-source-band>.air-shell-disclosure[open] { flex: 1 1 100%; }
.air-source-band .air-shell-group-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.air-source-band #connectedAirHost { display: flex!important; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; border: 0; padding: 0; }
.air-source-band #connectedAirHost>b { display: none; }
.air-source-band #connectedAirHost .edit-buttons { display: flex!important; align-items: center; flex-wrap: nowrap; min-width: 0; max-width: 100%; margin: 0; }
.air-source-band #connectedAirHost select { width: clamp(155px,24vw,215px); min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.air-source-band #connectedAirHost button { flex: none; min-inline-size: 23px; padding-inline: 3px; }
.air-source-band #connectedAirHost button[data-ikm-action-icon]::before { content: attr(data-ikm-action-icon) / ""; }
.air-source-band #connectedAirHost button [data-ikm-action-label] { display: none; }
.air-source-band #connectedAirHost [role=status], .air-source-band #airSaveStatus { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
.air-source-band #connectedAirHost:empty, .air-source-band #airSaveStatus:empty, .air-source-band .air-character-context:has(>button[hidden]) { display: none!important; }
.air-source-band .air-shell-group-controls :is(button,select) { max-width: 100%; }
.air-source-browser-tools {
  display:none; flex:none; align-items:center; gap:5px; margin-inline-start:auto;
}
body:is([data-air-header-size="compact"],[data-air-header-size="hidden"]) .air-source-browser-tools { display:flex; }
body:is([data-air-header-size="compact"],[data-air-header-size="hidden"]):has(.air-source-browser-tools)
  .air-header-tools [data-air-menu-bar]>.viewer-right-browser-button { display:none!important; }
body[data-air-character-shell] .air-source-band .air-source-browser-tools>button {
  min-height:25px; padding:3px 6px; white-space:nowrap; font:inherit;
  border:1px solid var(--vscode-input-border,var(--vscode-panel-border))!important;
  background:var(--vscode-input-background)!important;
}
body[data-air-character-shell] .air-source-band .air-source-browser-tools>button[aria-disabled="true"] {
  color:var(--vscode-disabledForeground,var(--vscode-descriptionForeground))!important;
}
body[data-air-character-shell] .air-source-band .air-source-browser-tools>button:hover:not([aria-disabled="true"]) {
  background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))!important;
}
.air-source-browser-notice { display:none; flex:1 0 100%; overflow-wrap:anywhere; }
body:is([data-air-header-size="compact"],[data-air-header-size="hidden"]) .air-source-browser-notice:not(:empty) { display:block; }
html[data-ikm-action-labels="icons"] body[data-air-character-shell] .air-source-browser-tools button[data-ikm-action-icon]::before { content:none!important; }
html[data-ikm-action-labels="icons"] body[data-air-character-shell] .air-source-browser-tools button[data-ikm-action-icon]>[data-ikm-action-label] { display:inline!important; }
@media(max-width:620px) {
  html[data-ikm-action-labels="icons"] body[data-air-character-shell] .air-source-browser-tools button[data-ikm-action-icon]::before { content:attr(data-ikm-action-icon) / ""!important; }
  html[data-ikm-action-labels="icons"] body[data-air-character-shell] .air-source-browser-tools button[data-ikm-action-icon]>[data-ikm-action-label] { display:none!important; }
}
@media(forced-colors:active) {
  body[data-air-character-shell] .air-source-band .air-source-browser-tools>button { border-color:ButtonText!important; }
  body[data-air-character-shell] .air-source-band .air-source-browser-tools>button[aria-disabled="true"] { color:GrayText!important; border-color:GrayText!important; }
}
body[data-air-character-shell] .workspace {
  position:relative;
  --air-rail-width: clamp(205px,22vw,265px);
  display: grid!important;
  grid-template-columns: minmax(0,var(--air-sized-width,min(var(--viewer-left-width,var(--air-rail-width)),48%))) minmax(0,1fr)!important;
  grid-template-rows: minmax(0,1fr)!important;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
body[data-air-character-shell] .workspace:not([data-air-docks]):has(>.left[data-layout-hidden]) { grid-template-columns: minmax(0,1fr)!important; }
body[data-air-character-shell] .workspace>.left[data-layout-hidden] { display: none!important; }
body[data-air-character-shell] .workspace>.left:not([data-layout-hidden]) {
  grid-area: 1/1!important;
  min-width: 0!important;
  min-height: 0;
  max-height: none!important;
  overflow: auto!important;
  padding: 5px 6px;
  background: var(--vscode-sideBar-background,var(--vscode-editor-background));
}
body[data-air-character-shell] .workspace>.center { grid-area: 1/2!important; min-width: 0; min-height: 0; }
/* Keep the utility row with the center even when timeline placement is beside the preview.
   The rails and tool dock grips retain their full original height. */
body[data-air-character-shell] .workspace:has(>#ikmUtilityStrip) { grid-template-rows: minmax(0,1fr) auto!important; }
body[data-air-character-shell] .workspace:has(>#ikmUtilityStrip)>:is(.left,[data-air-dock],[data-air-dock-grip]) { grid-row: 1 / span 2!important; }
body[data-air-character-shell] .workspace>#ikmUtilityStrip { grid-area: 2/2!important; }
body[data-air-character-shell] .workspace:not([data-air-docks]):has(>.left[data-layout-hidden])>#ikmUtilityStrip { grid-column: 1!important; }
body[data-air-character-shell] .workspace[data-air-docks]>#ikmUtilityStrip { grid-column: 6!important; }
body[data-air-character-shell] .workspace[data-air-docks] {
  display: grid!important;
  grid-template-columns: var(--air-dock-left,0px) var(--air-dock-grip-left,0px) minmax(0,var(--air-sized-width,min(var(--viewer-left-width,var(--air-rail-width)),48%))) var(--air-dock-right,0px) var(--air-dock-grip-right,0px) minmax(0,1fr)!important;
}
body[data-air-character-shell] .workspace[data-air-docks]>.left:not([data-layout-hidden]) { grid-area: 1/3!important; }
body[data-air-character-shell] .workspace[data-air-docks]>.center { grid-area: 1/6!important; }
.workspace>[data-air-dock] {
  min-width: 0; min-height: 0; box-sizing: border-box; padding: 5px 6px;
  overflow: auto; background: var(--vscode-sideBar-background,var(--vscode-editor-background));
  border-inline-end: 1px solid var(--vscode-panel-border);
}
.workspace>[data-air-dock="left"] { grid-area: 1/1; }
.workspace>[data-air-dock="right"] { grid-area: 1/4; }
.workspace>[data-air-dock-grip] {
  cursor: col-resize; touch-action: none; background: var(--vscode-panel-border);
}
.workspace>[data-air-dock-grip][data-width-error] { background: var(--vscode-errorForeground); }
.workspace>[data-air-dock-grip="left"] { grid-area: 1/2; }
.workspace>[data-air-dock-grip="right"] { grid-area: 1/5; }
.workspace>[data-air-dock-grip]:is(:hover,:focus-visible,[data-dragging]) {
  background: var(--vscode-focusBorder); outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px;
}
.workspace>:is([data-air-dock],[data-air-dock-grip])[hidden] { display: none!important; }
.air-shell-place-row { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 5px; padding: 1px 2px 3px; font-size: 11px; }
.air-shell-place-row select { max-width: 100%; }
.air-shell-place-row [role="status"]:empty { display: none; }
.air-shell-group-grip {
  display: inline-grid; place-items: center; flex: 0 0 24px; height: 24px;
  border: 1px solid var(--vscode-panel-border); box-sizing: border-box;
  color: var(--vscode-descriptionForeground,var(--vscode-foreground));
  font: 16px/1 "Segoe UI Symbol",sans-serif; cursor: grab; touch-action: none; user-select: none;
}
.air-shell-group-grip:is(:hover,[data-dragging]) { color: var(--vscode-foreground); border-color: var(--vscode-focusBorder); }
.air-shell-group-grip[data-dragging] { cursor: grabbing; }
.air-shell-group-target {
  position: fixed; pointer-events: none; z-index: 12; overflow: hidden; box-sizing: border-box;
  border: 2px solid var(--vscode-focusBorder,#0078d4);
}
.air-shell-group-target>span {
  position: absolute; inset: auto 2px 2px auto; padding: 1px 3px; border-radius: 2px;
  background: color-mix(in srgb,var(--vscode-editor-background,#1f1f1f) 84%,transparent);
  color: var(--vscode-foreground); font-size: 11px; font-weight: 600;
}
#timelineEditor>.air-shell-place-origin { grid-column: 1/-1; }
.air-shell-place-origin {
  width: 100%; text-align: start; font-size: 11px; padding: 3px 4px;
  background: transparent; color: var(--vscode-textLink-foreground,var(--vscode-foreground));
}
.air-shell-place-origin:focus-visible, .air-shell-place-row select:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
[data-air-dock] :is(input,select) { min-width: 0; max-width: 100%; }
[data-air-dock] [data-air-group-editor] .air-shell-group-controls label { font-size: 10px; min-width: 0; }
[data-air-dock] [data-air-group-editor] .air-shell-group-controls input { display: block; width: 100%; margin-top: 2px; }
[data-air-dock] [data-air-group-editor] .air-shell-group-controls .timeline-actions { display: flex; gap: 4px; flex-wrap: wrap; }
[data-air-dock] [data-air-group-editor] input[type=number]::-webkit-inner-spin-button,
[data-air-dock] [data-air-group-editor] input[type=number]::-webkit-outer-spin-button { opacity: 1; }
body[data-air-character-shell][data-air-timing-mode="tick"] .workspace>.center { overflow-y: auto!important; }
body[data-air-character-shell] .workspace>.center[data-air-lower] { overflow: auto!important; }
body[data-air-character-shell] .workspace>.center[data-air-lower]>[data-air-lower-preview] {
  flex: 1 1 0!important; min-height: 160px!important; min-width: 0;
}
body[data-air-character-shell] .workspace>.center:is([data-air-lower="left"],[data-air-lower="right"]) {
  flex-direction: row!important; overflow: hidden!important;
}
.air-lower-region {
  display: grid; grid-template-rows: 10px minmax(0,1fr); flex: 0 0 auto; min-width: 0; min-height: 0;
  height: var(--air-lower-size,auto); max-height: max(96px,calc(100% - 160px)); background: var(--vscode-editor-background);
}
[data-air-lower="right"]>.air-lower-region, [data-air-lower="left"]>.air-lower-region {
  flex-basis: min(var(--air-lower-size),calc(100% - 360px)); height: auto; max-height: none; grid-template-rows: minmax(0,1fr);
  grid-template-columns: 10px minmax(0,1fr);
}
[data-air-lower="left"]>.air-lower-region { grid-template-columns: minmax(0,1fr) 10px; }
[data-air-lower="above"]>.air-lower-region{grid-template-rows:minmax(0,1fr) 10px}
.air-lower-region>[hidden]{display:none!important}
.air-lower-region[data-timing-closed="true"]{display:flex;flex:0 0 26px!important;align-items:stretch;height:auto}
.air-lower-region[data-timing-closed="true"]>button{min-width:0;min-height:0;overflow:hidden;white-space:nowrap}
:is([data-air-lower=left],[data-air-lower=right])>.air-lower-region[data-timing-closed="true"]>button{writing-mode:vertical-rl;width:26px}
.air-lower-bar button{padding:1px;min-width:22px;height:22px}
[data-pane-divider="airSplit"],[data-pane-divider="layerSplit"]{z-index:6;cursor:col-resize;background:transparent}
[data-pane-divider="airSplit"][data-axis=y]{cursor:row-resize}
[data-pane-divider="airSplit"]:is(:hover,:focus-visible){background:var(--vscode-focusBorder,Highlight);outline-offset:-2px}
[data-pane-divider="layerSplit"]{flex:0 0 6px;background:var(--vscode-panel-border,GrayText)}
[data-pane-divider="layerSplit"][hidden]{display:none!important}
[data-pane-divider="layerSplit"][data-axis=y]{cursor:row-resize}
[data-pane-divider="layerSplit"]:is(:hover,:focus-visible){background:var(--vscode-focusBorder,Highlight);outline-offset:-2px}
.air-primary-grip{padding:0 2px!important;min-width:18px;flex:none;vertical-align:middle}
.air-primary-grip,.air-lower-bar [data-pane-move]{cursor:grab;touch-action:none}
.timing-drop-targets{place-items:center;pointer-events:none}
.timing-drop-targets [data-pane-drop]{pointer-events:auto;min-width:50px;padding:6px;border:1px solid var(--vscode-focusBorder,Highlight);background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-foreground,CanvasText)}
.timing-drop-targets [data-pane-target]{outline:2px solid var(--vscode-focusBorder,Highlight)}
.air-lower-content { overflow: auto; min-width: 0; min-height: 0; }
.air-lower-media { height: 126px; min-width: 0; }
.air-traditional-ruler:not([hidden]) {
  display: grid; grid-template-columns: auto minmax(0,1fr); align-items: end; gap: 6px;
  min-width: 0; padding: 2px 8px 3px; border-top: 1px solid var(--vscode-panel-border);
  font-size: 11px; font-variant-numeric: tabular-nums;
}
.air-traditional-current { white-space: nowrap; }
.air-traditional-scale { display: flex; align-items: end; gap: 3px; min-width: 0; }
.air-duration-plot { flex: 1 1 0; min-width: 0; }
.air-duration-labels, .air-duration-track { position: relative; min-width: 0; }
.air-duration-labels { height: 12px; color: var(--vscode-descriptionForeground); font-size: 10px; }
.air-duration-labels>span { position: absolute; top: 0; transform: translateX(-50%); white-space: nowrap; }
.air-duration-labels>span:first-child { transform: none; }
.air-duration-labels>span:last-child:not(:first-child) { transform: translateX(-100%); }
.air-duration-track { height: 12px; background: var(--vscode-sideBar-background,var(--vscode-editor-background)); }
.air-duration-element {
  position: absolute; inset-block: 0;
  background: color-mix(in srgb,#c2a661 28%,var(--vscode-editor-background,#252526));
  box-shadow: inset 1px 0 var(--vscode-panel-border,#65605a);
}
.air-duration-element:nth-child(even) { background: color-mix(in srgb,#c2a661 38%,var(--vscode-editor-background,#252526)); }
.air-duration-element[data-zero] { background: var(--vscode-descriptionForeground,#aaa); z-index: 1; }
.air-duration-element[data-zero]::after, .air-duration-element[data-current]::after {
  content: ""; position: absolute; inset-block: 0; left: 0; width: 1px; background: currentColor;
}
.air-duration-element[data-zero]:last-child::after { left: auto; right: 0; }
.air-duration-element[data-current], .air-duration-hold[data-current] {
  background: #bd9e52; color: #1c170b; z-index: 2;
}
.air-duration-element[data-current]::after { width: 2px; background: #ffe1a1; }
.air-duration-hold:not([hidden]) {
  display: block; min-width: 38px; min-height: 12px; padding-inline: 3px;
  background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-input-background));
  text-align: center; font-size: 10px; line-height: 12px;
}
.air-duration-hold[data-current]:not([hidden]) { background: #bd9e52; }
@media (forced-colors: active) {
  .air-duration-element, .air-duration-hold { border: 1px solid CanvasText; }
  .air-duration-element[data-current], .air-duration-hold[data-current] {
    forced-color-adjust: none; background: Highlight; border-color: HighlightText; color: HighlightText;
  }
}
.air-lower-bar { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; }
.air-lower-bar label { display: inline-flex; align-items: center; gap: 5px; min-width: 0; font-size: 12px; }
.air-lower-bar select { min-width: 0; padding: 2px 4px; }
.air-lower-bar [role="status"]:empty { display: none; }
#airLowerInfo #strip { min-height: 126px; }
#airLowerSplitter {
  display: grid; place-items: center; cursor: row-resize; min-width: 0; min-height: 0; touch-action: none;
  background: var(--vscode-sideBar-background,var(--vscode-editor-background)); color: var(--vscode-descriptionForeground);
}
#airLowerSplitter::after { content: ""; width: 30px; height: 2px; border-radius: 1px; background: currentColor; pointer-events: none; }
#airLowerSplitter[aria-orientation="vertical"] { cursor: col-resize; }
#airLowerSplitter[aria-orientation="vertical"]::after { width: 2px; height: 30px; }
#airLowerSplitter:hover, #airLowerSplitter:focus-visible { color: var(--vscode-focusBorder); }
#airLowerSplitter:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: -2px; }
.air-shell-preview-column {
  display: flex; flex: 1 1 0; flex-direction: column; min-width: 0; min-height: 0;
}
.air-shell-canvas-header {
  display: flex; flex-wrap: wrap; align-items: center; gap: 3px 7px;
  flex: 0 0 auto; min-width: 0; padding: 2px 4px;
  color: var(--vscode-foreground); background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
  border-bottom: 1px solid var(--vscode-panel-border); font-size: 11px;
}
.air-shell-canvas-identity {
  display: flex; flex: 1 1 180px; align-items: center; justify-content: space-between; gap: 6px; min-width: 0;
}
.air-shell-canvas-identity>span {
  min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.air-shell-canvas-file {
  max-width: 48%; padding: 1px 4px; border: 1px solid var(--vscode-panel-border);
  background: var(--vscode-editor-background);
}
.air-shell-canvas-action { text-align: end; }
.air-shell-canvas-commands {
  display: flex; flex: 0 1 auto; flex-wrap: wrap; align-items: center; gap: 3px;
  min-width: 0; max-width: 100%;
}
html body[data-air-character-shell] .air-shell-canvas-commands>button {
  position: static; display: inline-flex!important; align-items: center; flex: 0 1 auto;
  width: auto!important; min-width: 0!important; max-width: 100%!important;
  min-height: 22px; padding: 1px 5px; font-size: 11px; white-space: normal;
}
html body[data-air-character-shell] .air-shell-canvas-commands>#openCanvasActions::before { content: none!important; }
html body[data-air-character-shell] .air-shell-canvas-commands>#openCanvasActions [data-ikm-action-label] {
  display: inline!important; position: static!important; width: auto!important; height: auto!important;
  overflow: visible!important; clip: auto!important; clip-path: none!important; white-space: normal!important;
}
body[data-air-character-shell] #canvasActionOverlay:has(>#canvasCollisionControls:not([hidden])) {
  bottom: 6px; grid-template-rows: auto minmax(0,1fr); align-items: start;
}
body[data-air-character-shell] #canvasActionOverlay>#canvasCollisionControls {
  max-height: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; scroll-padding-block: 4px;
}
body[data-air-character-shell] .workspace:not([data-air-docks]):has(>.left[data-layout-hidden])>.center { grid-column: 1!important; }
body[data-air-character-shell] .workspace>.left>[data-air-shell-visible] { display: block!important; }
body[data-air-character-shell] .workspace>.left>#timelineEditor { padding: 3px 2px; gap: 4px 5px; }
.air-shell-rail-heading {
  margin: 1px 2px 3px; padding: 2px 4px; border: 1px solid var(--vscode-panel-border, #555);
  background: var(--vscode-editorGroupHeader-tabsBackground, transparent);
  font-size: 12px; font-weight: 600; text-align: center;
}
#airCompactActionTools svg[data-air-animation-icon] { display: none; pointer-events: none; }
html[data-ikm-action-labels="icons"] body[data-air-character-shell] #airCompactActionTools>button[data-air-animation-icon]:not([hidden]) {
  width: 25px!important; min-width: 25px!important; max-width: 25px!important; height: 23px!important;
  background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-editor-background))!important;
  border: 1px solid var(--vscode-panel-border, #555)!important;
}
html[data-ikm-action-labels="icons"] body[data-air-character-shell] #airCompactActionTools>button[data-air-animation-icon]:not([hidden]):hover {
  background: var(--vscode-toolbar-hoverBackground, var(--vscode-input-background))!important;
}
html[data-ikm-action-labels="icons"] #airCompactActionTools>button[data-air-animation-icon]::before { content: none!important; }
html[data-ikm-action-labels="icons"] #airCompactActionTools svg[data-air-animation-icon] { display: block; }
#airCompactActionTools button:not([data-air-animation-playing]) .air-animation-pause,
#airCompactActionTools button[data-air-animation-playing] .air-animation-play { display: none; }
html:not([data-ikm-action-labels="icons"]) body[data-air-character-shell] #airCompactActionTools {
  display: grid; grid-template-columns: repeat(3,minmax(0,1fr));
}
html:not([data-ikm-action-labels="icons"]) body[data-air-character-shell] #airCompactActionTools>button {
  min-width: 0; padding-inline: 3px; font-size: 12px;
  white-space: normal; overflow-wrap: anywhere;
}
html:not([data-ikm-action-labels="icons"]) body[data-air-character-shell] #airCompactActionTools>button[aria-label="Play / Pause"] {
  padding-inline: 2px; font-size: 11px;
}
body[data-air-character-shell] #airCompactActionTools>:is(#airPreviewRateControl,#airPreviewOptions) {
  grid-column: 1/-1; flex: 1 1 100%;
}
body[data-air-character-shell] #compactActionNavigation { order: 1; }
body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation) {
  display: grid; grid-template-columns: auto minmax(60px,1fr) auto; align-items: center; gap: 1px 5px;
}
body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>input {
  appearance: none; min-width: 0; width: 100%; margin: 0; height: 20px; padding: 0; border: 0; background: transparent;
}
body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>input::-webkit-slider-runnable-track {
  height: 5px; border-radius: 2px; background: var(--vscode-scrollbarSlider-background, #7f7f7f70);
}
body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>input::-webkit-slider-thumb {
  appearance: none; width: 10px; height: 13px; margin-top: -4px; border-radius: 2px;
  background: var(--vscode-focusBorder, #007acc);
}
body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>button {
  min-height: 21px; padding: 1px 5px; font-size: 11px;
}
.air-shell-navigation-caption, .air-shell-range-count {
  grid-row: 2; font-size: 11px; white-space: nowrap;
}
.air-shell-range-count { grid-column: 2/-1; justify-self: end; font-variant-numeric: tabular-nums; }
@media (forced-colors: active) {
  body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>input { appearance: auto; }
  body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>input::-webkit-slider-runnable-track { background: GrayText; }
  body[data-air-character-shell] :is(#compactActionNavigation,#compactFrameNavigation)>input::-webkit-slider-thumb { background: Highlight; }
}
.air-shell-disclosure { margin: 0; min-width: 0; border-bottom: 1px solid var(--vscode-panel-border); }
:is(.air-shell-disclosure,:where(#airPreviewOptions))>summary { display: block; padding: 4px 2px; list-style: none; cursor: pointer; font-size: 12px; }
:is(.air-shell-disclosure,:where(#airPreviewOptions))>summary::-webkit-details-marker { display: none; }
:is(.air-shell-disclosure,:where(#airPreviewOptions))>summary::before {
  content: ''; display: inline-block; width: 5px; height: 5px; box-sizing: content-box; margin: 0 7px 2px 2px;
  border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); opacity: .85;
}
:is(.air-shell-disclosure,:where(#airPreviewOptions))[open]>summary::before { transform: rotate(45deg); }
:is(.air-shell-disclosure,:where(#airPreviewOptions))>summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.air-shell-disclosure>.air-shell-group-controls { min-width: 0; padding: 3px 2px 6px; }
.air-shell-rail-group .air-shell-group-controls :is(input,select,button) { max-width: 100%; }
.air-shell-rail-group .air-shell-group-controls>label { min-width: 0; }
.air-shell-rail-group .air-shell-group-controls>label:has(input[type="range"]) { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
.air-shell-control-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
#timelineEditor>.air-shell-disclosure { grid-column: 1/-1; }
#timelineEditor>#airOnionDepth { display: grid; grid-column: 1/-1; order: 6; min-width: 0; gap: 3px; }
#airOnionDepth .air-onion-depth-side { display: grid; grid-template-columns: 3em minmax(0,1fr) 4em; align-items: center; gap: 4px; }
#timelineEditor #airOnionDepth input { min-width: 0; width: 100%; margin: 0; box-sizing: border-box; }
#onionRetainedDepths { font-size: 11px; }
#airOnionDepth #onionTickStatus:empty { position: absolute; }
#timelineEditor>.air-shell-disclosure .timeline-actions { display: flex; flex-wrap: wrap; }
#timelineEditor>#compactCollisionTools.air-shell-contact {
  display: grid; grid-column: 1/-1; order: 8; min-width: 0; gap: 2px; margin: 0;
}
.air-shell-contact-core {
  display: grid; gap: 3px; min-width: 0; border-top: 1px solid var(--vscode-panel-border); padding-top: 3px;
}
.air-shell-contact-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 1px 6px; }
.air-shell-contact-title { margin: 0; font-size: 12px; font-weight: 600; }
#compactCollisionCount { font-size: 10px; }
.air-shell-contact-extra #compactCollisionProvenance { overflow-wrap: anywhere; font-size: 11px; }
.air-shell-contact-row { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; }
.air-shell-contact-group { min-width: 0; border-top: 1px solid var(--vscode-panel-border); padding-top: 2px; }
.air-shell-contact-caption { margin: 0 0 2px; font-size: 10px; font-weight: 600; }
html[data-ikm-action-labels="icons"] .air-shell-contact-group {
  display: grid; grid-template-columns: minmax(0,65px) minmax(0,1fr); align-items: center; gap: 3px;
}
html[data-ikm-action-labels="icons"] .air-shell-contact-caption { margin: 0; }
.air-shell-contact-group:not(:has(button:not([hidden]))) { display: none; }
:is(.air-shell-contact-core,.air-shell-contact-extra) .air-shell-contact-row button[data-air-contact-icon] {
  min-height: 22px; max-width: 100%; padding: 1px 4px; font-size: 11px;
}
#airCompactCoordinates[aria-pressed="true"]:not([aria-disabled="true"]) {
  box-shadow: inset 0 0 0 2px var(--vscode-focusBorder,#4daafc);
}
#compactCollisionTools #airCompactCoordinates[aria-disabled="true"] {
  color: var(--vscode-disabledForeground,var(--vscode-descriptionForeground)); cursor: default;
}
#airCompactCoordinates[aria-disabled="true"]>:is(.air-shell-contact-svg,[data-ikm-action-label]) { opacity: .55; }
.air-shell-contact-extra>summary { padding-block: 2px; }
.air-shell-contact-extra>.air-shell-group-controls { display: grid; gap: 4px; padding: 2px 0 4px; }
.air-shell-contact-svg { display: none; width: 19px; height: 19px; pointer-events: none; }
html[data-ikm-action-labels="icons"] body[data-air-character-shell] button[data-air-contact-icon][data-ikm-action-icon][aria-label]::before { content: none; }
html[data-ikm-action-labels="icons"] body[data-air-character-shell] button[data-air-contact-icon]:not([hidden])>.air-shell-contact-svg { display: block; }
body[data-air-character-shell] button[data-air-contact-icon][hidden] { display: none!important; }
body[data-air-character-shell] button[data-air-contact-icon]:disabled>.air-shell-contact-svg { opacity: .55; }
html[data-ikm-action-labels="icons"] body[data-air-character-shell] :is(#compactCollisionTools,.air-shell-contact-extra) .air-shell-contact-row button[data-air-contact-icon]:not([hidden]) {
  box-sizing: border-box; width: calc(26px * var(--ikemaker-control-scale,1))!important;
  min-width: calc(26px * var(--ikemaker-control-scale,1))!important;
  max-width: calc(26px * var(--ikemaker-control-scale,1))!important;
  height: calc(23px * var(--ikemaker-control-scale,1))!important; padding: 0!important;
  display: inline-grid; place-items: center;
}
#timelineEditor>.air-shell-frame-properties {
  grid-column: 1/-1; display: grid; grid-template-columns: repeat(6,minmax(0,1fr)); align-items: start;
  column-gap: 5px; row-gap: 4px; min-width: 0;
}
.air-shell-frame-properties>:is(label,.air-transform-group) { grid-column: span 3; min-width: 0; }
.air-shell-frame-properties>.air-transform-group { display: block; order: 0; margin: 0; padding: 0; border: 0; }
.air-shell-frame-properties>.air-transform-group>legend {
  position: absolute; clip-path: inset(50%); overflow: hidden; white-space: nowrap;
  width: 1px; height: 1px; padding: 0;
}
.air-shell-frame-properties>.air-transform-group:is([data-transform="offset"],[data-transform="blend"]),
.air-shell-frame-properties>:is(.timeline-check,.timeline-interpolation,.air-shell-frame-batch) { grid-column: 1/-1; }
.air-shell-frame-properties>.air-transform-group[data-transform="scale"] { grid-column: span 4; }
.air-shell-frame-properties>.air-transform-group[data-transform="angle"] { grid-column: span 2; }
.air-shell-frame-properties .air-transform-fields { gap: 5px; }
.air-shell-frame-properties [data-transform]:is([data-transform="time"],[data-transform="flip"],[data-transform="angle"]) .air-transform-fields {
  grid-template-columns: minmax(0,1fr);
}
.air-shell-frame-properties .air-transform-group[data-transform="blend"] .air-transform-fields {
  grid-template-columns: minmax(0,1.85fr) repeat(2,minmax(0,1fr));
}
.air-shell-frame-properties [data-transform="blend"]:has(#timelineTransparency option:is([value="custom-sub"],[value="custom-subadd"],[value="raw"]):checked) .air-transform-fields {
  grid-template-columns: repeat(2,minmax(0,1fr));
}
.air-shell-frame-properties [data-transform="blend"]:has(#timelineTransparency option:is([value="custom-sub"],[value="custom-subadd"],[value="raw"]):checked) .air-transform-field:first-child {
  grid-column: 1/-1;
}
#timelineEditor .air-shell-frame-properties :is(input[type="number"],select) {
  box-sizing: border-box; display: block; min-width: 0; width: 100%; min-height: 22px;
  margin-top: 1px; padding: 1px 3px; font-size: 12px;
}
.air-shell-frame-properties .air-transform-input { display: block; }
html[data-ikm-action-labels] #timelineEditor .air-shell-frame-properties .air-transform-input:has(button) {
  display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 2px 4px;
}
#timelineEditor .air-shell-frame-properties .air-transform-input:has(button)>input { grid-column: 1/-1; grid-row: 1; }
html[data-ikm-action-labels] #timelineEditor .air-shell-frame-properties .air-transform-input>button[data-ikm-action-icon] {
  width: 100%!important; min-width: 0!important; max-width: 100%!important;
  grid-column: auto; grid-row: 2;
  min-height: 19px!important; height: 19px!important; padding: 0 2px!important; font-size: 11px;
}
.air-shell-frame-properties #timelineBlendRaw { overflow-wrap: anywhere; font-size: 11px; }
#timelineEditor .air-shell-frame-properties .timeline-check { margin: 1px 0; }
#timelineEditor .air-shell-frame-properties .timeline-interpolation {
  box-sizing: border-box; min-width: 0; margin: 0; padding: 2px 0; border: 0;
  display: flex; gap: 2px 7px; flex-wrap: wrap;
}
.air-shell-frame-properties .timeline-interpolation label { gap: 3px; }
.air-shell-frame-properties :is(.air-shell-frame-batch,.air-shell-batch-options) { border: 0; }
.air-shell-frame-properties :is(.air-shell-frame-batch,.air-shell-batch-options)>summary { padding: 1px 2px; font-size: 11px; }
.air-shell-frame-properties :is(.air-shell-frame-batch,.air-shell-batch-options)>.air-shell-group-controls { padding: 2px 0; }
.air-shell-frame-batch .air-transform-following {
  display: grid; grid-template-columns: minmax(0,1fr);
}
.air-shell-frame-batch .air-transform-following>select { min-width: 0; width: 100%; }
body[data-air-character-shell] .collision-context-title>button { width: auto; min-width: 28px; padding: 2px 5px; white-space: nowrap; }

body[data-air-character-shell] .workspace>.left[data-pane-closed],
body[data-air-character-shell] .air-shell-preview-column[data-pane-closed],
.workspace>.left[data-layout-hidden]~[data-pane-reopen="airRail"],
.workspace [data-pane-reopen][hidden]{display:none!important}
.workspace [data-pane-collapse]{min-width:18px;padding:0 2px;vertical-align:middle}
.workspace [data-pane-reopen]{min-width:0;min-height:0;overflow:auto;display:flex;gap:4px;align-items:center;justify-content:safe center}
.workspace [data-pane-reopen]:focus-visible,.workspace [data-pane-collapse]:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
.workspace>[data-pane-reopen="airRail"]{grid-area:1/1/-1/2;align-self:stretch;justify-self:stretch}
.workspace[data-air-docks]>[data-pane-reopen="airRail"]{grid-column:3}
@media(min-width:641px){
  .workspace:is([data-air-rail-side=left],[data-air-rail-side=right])>[data-pane-reopen="airRail"]{writing-mode:vertical-rl}
}
.air-preview-layer-split>[data-pane-reopen="airPreview"]{flex:1 1 auto}
.air-preview-layer-split>[data-air-layer-reopen][hidden]{display:none!important}
.air-preview-layer-split>[data-air-layer-reopen]:not([hidden]){
  flex:0 1 auto;min-width:0;min-height:0;padding:1px 4px;white-space:nowrap;overflow:auto
}
.air-preview-layer-split>[data-air-layer-reopen]:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
.center:is([data-air-lower=left],[data-air-lower=right])>.air-preview-layer-split:has(>[data-air-layer-reopen]:not([hidden])){
  flex-direction:column
}
.center:is([data-air-lower=left],[data-air-lower=right]) [data-air-layer-reopen]{writing-mode:vertical-rl}
body[data-air-character-shell] .workspace>.center[data-air-lower]>[data-air-lower-preview]:has(>.air-shell-preview-column[data-pane-closed]):has(>#layerPanel[hidden]){
  flex:0 0 26px!important;min-height:0!important
}
.center:is([data-air-lower=left],[data-air-lower=right])>.air-preview-layer-split:has(>#layerPanel[hidden])>[data-pane-reopen="airPreview"]{writing-mode:vertical-rl}
.center:has(.air-shell-preview-column[data-pane-closed]):has(#layerPanel[hidden])>.air-lower-region:not([data-timing-closed=true]){
  flex:1 1 auto!important;max-height:none;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)
}
.center:has(.air-shell-preview-column[data-pane-closed]):has(#layerPanel[hidden]) #airLowerSplitter{display:none}
@media(max-width:640px) {
  .workspace>[data-pane-reopen="airRail"]{order:1;flex:0 0 26px}
  .workspace[data-air-rail-side=top]>[data-pane-reopen="airRail"]{order:-1}
  body[data-air-character-shell] .workspace[data-air-rail-side="top"]>.left:not([data-layout-hidden]) { order:-1!important;max-height:40vh!important;overflow:auto!important; }
  body[data-air-character-shell] .workspace { display: flex!important; flex-direction: column; overflow: auto; }
  body[data-air-character-shell] .workspace>.center { order: 0!important; flex: 0 0 clamp(255px,54vh,475px)!important; min-height: 255px!important; }
  body[data-air-character-shell] .workspace>#ikmUtilityStrip { order: 0!important; }
  body[data-air-character-shell][data-air-timing-mode="tick"] .workspace>.center { flex-basis: clamp(350px,64vh,560px)!important; min-height: 350px!important; }
  body[data-air-character-shell] .workspace>.left:not([data-layout-hidden]) { order: 1!important; flex: none!important; max-height: none!important; overflow: visible!important; }
}
`;

function mountHeader(doc, sizes, initialSize, settings = {}) {
  const toolbar = doc.querySelector(settings.toolbar || '.toolbar');
  if (!toolbar) return null;
  const chrome = doc.createElement('header');
  chrome.className = 'air-character-header';
  chrome.innerHTML = '<div class="air-header-recovery"><strong>IKeMaker</strong><div class="air-header-entities" data-air-header-entities></div><div class="air-header-options"><label data-air-header-button-labels>Buttons</label><label>Header <select aria-label="AIR header size" id="airHeaderSize"></select></label><button type="button" data-air-menu-toggle aria-controls="airHeaderTools" aria-expanded="false" hidden>Menus and tools</button></div><span role="status" class="muted" id="airHeaderStatus"></span></div><div class="air-header-tools" id="airHeaderTools"></div>';
  const menus = chrome.querySelector('.air-header-tools');
  const menuToggle = chrome.querySelector('[data-air-menu-toggle]');
  const select = chrome.querySelector('#airHeaderSize');
  const status = chrome.querySelector('#airHeaderStatus');
  if (settings.scope) select.setAttribute('aria-label', settings.scope + ' header size');
  for (const size of sizes) {
    const option = doc.createElement('option');
    option.value = size;
    option.textContent = size[0].toUpperCase() + size.slice(1);
    select.append(option);
  }
  const entities = toolbar.querySelector('.ikemaker-entity-header');
  if (entities) chrome.querySelector('[data-air-header-entities]').append(entities);
  toolbar.before(chrome);
  menus.append(toolbar);

  function showMenus(visible) {
    menus.hidden = !visible;
    menuToggle.setAttribute('aria-expanded', String(visible));
  }
  menuToggle.addEventListener('click', () => showMenus(menus.hidden));
  function applySize(size) {
    if (!sizes.includes(size)) return;
    select.value = size;
    if (doc.body.dataset.airHeaderSize === size) return;
    if (size === 'hidden' && menus.contains(doc.activeElement)) select.focus();
    doc.body.dataset.airHeaderSize = size;
    menuToggle.hidden = size !== 'hidden';
    showMenus(size !== 'hidden');
    doc.dispatchEvent(new Event('ikemakerAirHeaderSize'));
  }
  applySize(sizes.includes(initialSize) ? initialSize : 'compact');
  return { select, status, applySize, sizes };
}

function mountCompactFileActions(doc, settings = {}) {
  const { scope = 'AIR', entityHost = '[data-air-header-entities]', menuSelector = '[data-air-menu-bar]', createId = 'command.air.createNew', openInFileActions = false, singleEntity = false } = settings;
  const header = doc.querySelector(entityHost + ' .ikemaker-entity-header');
  if (!header) return;
  const openEntity = header.querySelector('[data-entity-open]');
  openEntity.textContent = openInFileActions ? 'Open project entity…' : 'Open…';
  if (openInFileActions) openEntity.setAttribute('aria-label', 'Open project entity');
  const details = doc.createElement('details');
  details.className = 'air-entity-file-actions';
  const summary = doc.createElement('summary');
  summary.textContent = 'File actions';
  const panel = doc.createElement('div');
  panel.className = 'air-entity-file-panel';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', scope + ' file actions');
  const control = text => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = text;
    return button;
  };
  const create = createId ? control('New ' + scope + '…') : null;
  const closeEntity = control('Close active entity');
  const previous = header.querySelector('[data-entity-previous]');
  previous.textContent = 'Previous entity';
  const search = header.querySelector('[data-entity-search]');
  const restore = header.querySelector('[data-entity-restore]');
  const scrolling = doc.createElement('div');
  scrolling.className = 'air-entity-scroll-controls';
  scrolling.setAttribute('role', 'group');
  scrolling.setAttribute('aria-label', 'Browse entity tabs');
  scrolling.append(header.querySelector('[data-entity-scroll="-1"]'), header.querySelector('[data-entity-slider]'),
    header.querySelector('[data-entity-scroll="1"]'));
  if (openInFileActions) panel.append(openEntity);
  if (create) panel.append(create);
  panel.append(closeEntity);
  if (!singleEntity) panel.append(restore, previous, search, scrolling);
  else { restore.hidden = true; previous.hidden = true; search.hidden = true; }
  details.append(summary, panel);
  header.append(details);

  const newRoute = () => doc.querySelector(menuSelector + ' [data-toolbar-action-id="' + createId + '"]');
  const closeRoute = () => header.querySelector('[aria-selected="true"].ikemaker-entity-tab')
    ?.parentElement.querySelector('[data-air-entity-close]');
  function refreshActions() {
    if (create) {
      const target = newRoute();
      create.disabled = !target || target.disabled || target.getAttribute('aria-disabled') === 'true';
      create.title = create.disabled ? target?.title || 'New ' + scope + ' is unavailable in the current viewer.' : 'Create a new ' + scope + ' file';
    }
    closeEntity.disabled = !closeRoute();
  }
  function position() {
    if (!details.open) return;
    const anchor = summary.getBoundingClientRect();
    const viewport = doc.defaultView;
    const top = Math.round(anchor.bottom + 3);
    panel.style.top = top + 'px';
    panel.style.left = Math.round(Math.max(8, Math.min(anchor.left, viewport.innerWidth - panel.offsetWidth - 8))) + 'px';
    panel.style.maxHeight = Math.max(48, viewport.innerHeight - top - 8) + 'px';
  }
  function dismiss() {
    details.open = false;
    summary.focus();
  }
  // Capture the choice before the existing entity handler resets the select.
  let committedRestore;
  restore.addEventListener('change', event => {
    committedRestore = details.open && restore.value ? event : null;
  }, { capture: true });
  restore.addEventListener('change', event => {
    if (event !== committedRestore || !details.open) return;
    if (details.contains(doc.activeElement)) dismiss();
    else details.open = false;
  });
  create?.addEventListener('click', () => {
    refreshActions();
    if (!create.disabled) {
      dismiss();
      newRoute()?.click();
    }
  });
  closeEntity.onclick = () => {
    const close = closeRoute();
    if (!close) return;
    dismiss();
    close.click();
  };
  details.addEventListener('toggle', () => {
    if (!details.open) return;
    refreshActions();
    position();
  });
  details.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !details.open) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });
  details.addEventListener('focusout', event => {
    if (event.relatedTarget && !details.contains(event.relatedTarget)) details.open = false;
  });
  doc.addEventListener('pointerdown', event => {
    if (details.open && !details.contains(event.target)) details.open = false;
  });
  doc.defaultView.addEventListener('resize', position);
  doc.defaultView.addEventListener('message', ({ data }) => {
    if (details.open && ['ikemakerEntityHeaderState', 'viewerToolbarActionState'].includes(data?.type)) refreshActions();
  });
  return { panel, summary, control, dismiss };
}

function mountAirFileSaves(doc, file, requestAutoSave, notice) {
  if (!file) return;
  const save = doc.getElementById('saveAir'), copy = doc.getElementById('saveAirAs');
  const auto = file.control('Auto Save');
  save.textContent = 'Save Project (current AIR)';
  copy.textContent = 'Save As… (AIR copy)';
  save.setAttribute('aria-label',save.textContent);
  copy.setAttribute('aria-label',copy.textContent);
  save.setAttribute('aria-keyshortcuts','Control+S Meta+S');
  copy.setAttribute('aria-keyshortcuts','Control+Shift+S Meta+Shift+S');
  copy.title = 'Copy the current AIR document as UTF-8. The Viewer keeps its current file.';
  auto.disabled = true;
  auto.title = 'Use the existing Asset Auto Save policy for the current AIR.';
  const dismiss = () => { if (file.summary.parentElement.open) file.dismiss(); };
  for (const item of [save,copy,auto]) item.addEventListener('click',dismiss);
  auto.onclick = requestAutoSave;
  doc.defaultView.addEventListener('message',({data})=>{
    if (data?.type!=='ikemenSavePolicy' || typeof data.enabled!=='boolean') return;
    auto.disabled=false;
    auto.textContent='Auto Save: '+(data.enabled?'On':'Off');
    auto.setAttribute('aria-pressed',String(data.enabled));
  });
  file.panel.prepend(save,copy,auto);
  doc.addEventListener('keydown',event=>{
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey===event.metaKey ||
        event.key.toLowerCase()!=='s' || doc.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const action = event.shiftKey ? copy : save;
    if (action.disabled) notice(action.title);
    else action.click();
  },true);
}

function connectHeader(doc, bridge, header) {
  if (!header) return;
  const { select, status, applySize, sizes } = header;
  let revision = -1;
  select.addEventListener('change', () => {
    const size = select.value;
    if (!sizes.includes(size)) return;
    status.textContent = '';
    applySize(size);
    bridge.postMessage({ type: 'airHeaderSizeChange', size });
  });
  doc.defaultView.addEventListener('message', event => {
    const message = event.data;
    if (message?.type !== 'airHeaderSizeState' || !Number.isSafeInteger(message.revision) || message.revision < revision || !sizes.includes(message.size)) return;
    revision = message.revision;
    applySize(message.size);
    status.textContent = typeof message.error === 'string' ? message.error : '';
  });
  bridge.postMessage({ type: 'airHeaderSizeReady' });
}

function keepEntityTabVisibleOnLayout(doc) {
  const view = doc.defaultView;
  let frame = view.requestAnimationFrame(() => {
    frame = null;
    const list = doc.querySelector('[data-air-header-entities] [data-entity-tabs]');
    if (!list) return;
    const lifetime = new view.AbortController();
    const refresh = () => {
      if (frame !== null) return;
      frame = view.requestAnimationFrame(() => {
        frame = null;
        if (!list.clientWidth) return;
        const focused = doc.activeElement?.closest('.air-entity-tab-item');
        const tab = list.contains(focused) ? focused : list.querySelector('[aria-selected="true"]')?.parentElement;
        if (!tab) return;
        const left = list.getBoundingClientRect().left + list.clientLeft;
        const right = left + list.clientWidth;
        const bounds = tab.getBoundingClientRect();
        if (bounds.left < left) list.scrollLeft += bounds.left - left;
        else if (bounds.right > right) list.scrollLeft += bounds.right - right;
      });
    };
    let width = list.clientWidth;
    const observer = new view.ResizeObserver(() => {
      if (list.clientWidth === width) return;
      width = list.clientWidth;
      refresh();
    });
    observer.observe(list);
    doc.addEventListener('ikemakerAirHeaderSize', refresh, { signal: lifetime.signal });
    let labels = doc.documentElement.dataset.ikmActionLabels;
    doc.addEventListener('ikmPresentationChanged', event => {
      if (labels === event.detail.actionLabels) return;
      labels = event.detail.actionLabels;
      refresh();
    }, { signal: lifetime.signal });
    view.addEventListener('pagehide', () => {
      observer.disconnect();
      lifetime.abort();
      if (frame !== null) view.cancelAnimationFrame(frame);
    }, { once: true });
    refresh();
  });
}

function attachShell(doc, getModel, bridge, contactArt, groupOrder, dockWidth, mountGroups, animationIcons) {
  const byId = id => doc.getElementById(id);
  const toolbar = doc.querySelector('.toolbar');
  const rail = doc.querySelector('.workspace>.left');
  const editor = byId('timelineEditor');
  const ownerControl = doc.querySelector('.air-character-context');
  const airTitle = byId('title');
  if (!toolbar || !rail || !editor || !ownerControl || !airTitle) return;
  const coordinatePanel = byId('canvasCollisionControls');
  const coordinateFields = ['canvasBoxX1', 'canvasBoxY1', 'canvasBoxX2', 'canvasBoxY2'].map(byId);
  let wheelScroll;
  coordinatePanel?.addEventListener('wheel', event => {
    const field = doc.activeElement;
    const mode = event.deltaMode;
    const deltaY = event.deltaY;
    if (!event.cancelable || !deltaY || !coordinateFields.includes(field) ||
        (event.target !== field && coordinatePanel.scrollHeight <= coordinatePanel.clientHeight)) {
      wheelScroll = undefined;
      return;
    }
    // Number inputs can step on wheel, including Ctrl/Meta wheel in Chromium.
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      wheelScroll = undefined;
      return;
    }
    let line = 1;
    if (mode === 1) {
      const style = doc.defaultView.getComputedStyle(coordinatePanel);
      line = Number.parseFloat(style.lineHeight) || 1.2 * Number.parseFloat(style.fontSize);
    }
    const current = coordinatePanel.scrollTop;
    const remainder = wheelScroll?.field === field && wheelScroll.actual === current ? wheelScroll.remainder : 0;
    const delta = deltaY * (mode === 2 ? coordinatePanel.clientHeight : line);
    const target = Math.max(0, Math.min(current + remainder + delta, coordinatePanel.scrollHeight - coordinatePanel.clientHeight));
    coordinatePanel.scrollTo({
      left: coordinatePanel.scrollLeft + event.deltaX * (mode === 2 ? coordinatePanel.clientWidth : line),
      top: target,
      behavior: 'instant'
    });
    // Preserve subpixel wheel movement when scrollTop is rounded by Chromium.
    const actual = coordinatePanel.scrollTop;
    wheelScroll = { field, actual, remainder: target - actual };
  }, { passive: false });
  const groups = new Map();
  let activeBinding = '';

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function disclosure(parent, id, label, nodes, className = '') {
    const group = element('details', `air-shell-disclosure ${className}`.trim());
    const controls = element('div', 'air-shell-group-controls');
    group.append(element('summary', '', label), controls);
    controls.append(...nodes);
    parent.append(group);
    groups.set(id, group);
    group.dataset.airShellGroup = id;
    group.addEventListener('toggle', saveDisclosures);
    return group;
  }

  function savedDisclosures(state) {
    return Array.isArray(state.airShellDisclosures)
      ? state.airShellDisclosures.filter(record => typeof record?.binding === 'string' && Array.isArray(record.open))
      : [];
  }

  function saveDisclosures() {
    if (!activeBinding) return;
    const open = [...groups].filter(([, group]) => group.open).map(([id]) => id);
    const state = bridge.getState() || {};
    const records = savedDisclosures(state);
    const previous = records.find(record => record.binding === activeBinding)?.open || [];
    if (JSON.stringify(previous) === JSON.stringify(open)) return;
    const next = records.filter(record => record.binding !== activeBinding);
    if (open.length) next.push({ binding: activeBinding, open });
    bridge.setState({ ...state, airShellDisclosures: next.slice(-12) });
  }

  function directControl(id) {
    let node = byId(id);
    while (node && node.parentElement !== toolbar) node = node.parentElement;
    return node;
  }

  const sourceBand = element('section', 'air-source-band');
  sourceBand.setAttribute('aria-label', 'AIR source and owner');
  const binding = element('dl', 'air-source-binding');
  sourceBand.append(binding);
  function sourceLabel(name, content) {
    const row = element('div');
    const value = element('dd');
    if (content) value.append(content);
    row.append(element('dt', '', name), value);
    binding.append(row);
    return value;
  }
  const airValue = sourceLabel('AIR', airTitle);
  const connectedAir = byId('connectedAirHost');
  if (connectedAir) airValue.append(connectedAir);
  const sffValue = sourceLabel('SFF');
  sffValue.className = 'air-source-sff';
  const ownerText = element('span', 'air-source-owner-label');
  const ownerValue = sourceLabel('DEF', ownerText);
  ownerValue.append(ownerControl);
  const ownerChoice = ownerControl.querySelector('#chooseAirCharacterOwner');
  const saveStatus = byId('airSaveStatus');
  if (saveStatus) {
    saveStatus.setAttribute('role', 'status');
    sourceBand.append(saveStatus);
  }
  const sourceOptions = disclosure(sourceBand, 'sources', 'Source options', [byId('openSff')].filter(Boolean));
  sourceOptions.id = 'airSourceOptions';
  const view = doc.defaultView;
  if (typeof view.ikemakerAirDestinationOption === 'function') {
    const tools = element('div', 'air-source-browser-tools');
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'AIR Browser tools');
    const notice = element('span', 'air-source-browser-notice muted');
    notice.setAttribute('role', 'status');
    const loading = 'Wait for the current AIR Viewer to finish loading.';
    let draftNotice = false;
    const buttons = [
      ['right', 'Right sidebar', '◫', 'Toggle the Browser beside this AIR Viewer'],
      ['floating', 'Float browser', '↗', 'Open the AIR Actions Browser in a separate window']
    ].map(([option, label, icon, title]) => {
      const button = element('button');
      button.type = 'button';
      button.dataset.airSourceBrowser = option;
      button.dataset.ikmActionIcon = icon;
      button.setAttribute('aria-label', label);
      const caption = element('span', '', label);
      caption.dataset.ikmActionLabel = '';
      button.append(caption);
      if (option === 'floating') {
        const glyph = element('span', '', ' ' + icon);
        glyph.setAttribute('aria-hidden', 'true');
        caption.append(glyph);
      }
      const destination = () => view.ikemakerAirDestinationOption(option);
      const sync = () => {
        const route = destination();
        const reason = route?.reason ?? loading;
        button.setAttribute('aria-disabled', reason ? 'true' : 'false');
        button.title = reason || title;
        if (reason) button.setAttribute('aria-description', reason);
        else button.removeAttribute('aria-description');
        return route?.draftBlocked === true;
      };
      button.onclick = () => {
        const route = destination();
        notice.textContent = route ? route.run() || '' : loading;
        draftNotice = Boolean(notice.textContent && route?.draftBlocked);
        syncTools();
      };
      button.addEventListener('focus', sync);
      tools.append(button);
      return sync;
    });
    const syncTools = () => {
      const blockedByDraft = buttons.map(sync => sync()).some(Boolean);
      if (draftNotice && !blockedByDraft) {
        notice.textContent = '';
        draftNotice = false;
      }
    };
    syncTools();
    doc.addEventListener('input', syncTools);
    doc.addEventListener('change', syncTools);
    doc.addEventListener('ikemakerAirFrameDraftCleared', syncTools);
    view.addEventListener('message', ({ data }) => {
      if (['airViewerRendererChallenge', 'model'].includes(data?.type)) {
        notice.textContent = '';
        draftNotice = false;
      }
      if (['airViewerRendererChallenge', 'model', 'actionMutationApplied', 'frameEditApplied', 'editCancelled'].includes(data?.type)) syncTools();
    });
    sourceBand.append(tools, notice);
  }
  (toolbar.closest('.air-character-header') || toolbar).after(sourceBand);

  const basename = filename => String(filename || '').split(/[\\/]/).at(-1);
  function updateBinding() {
    const model = getModel();
    const ownerPath = model.sessionActiveOwnerDef || model.connectedAirBinding?.definitionPath || '';
    const binding = JSON.stringify([model.airPath || '', ownerPath]);
    if (binding !== activeBinding) {
      saveDisclosures();
      activeBinding = binding;
      const saved = savedDisclosures(bridge.getState() || {}).find(record => record.binding === binding);
      for (const [id, group] of groups) group.open = saved?.open.includes(id) || false;
    }
    airValue.title = model.airPath || '';
    sffValue.textContent = basename(model.sffPath) || 'Unbound';
    sffValue.title = model.sffPath || 'This AIR has no bound sprite archive';
    const ownerLabel = model.activeOwnerLabel && model.activeOwnerLabel !== 'Choose'
      ? model.activeOwnerLabel : basename(ownerPath) || 'Choose owner';
    ownerText.textContent = ownerLabel;
    ownerText.hidden = Boolean(ownerChoice && !ownerChoice.hidden);
    if (ownerChoice) {
      ownerChoice.textContent = ownerLabel;
      ownerChoice.setAttribute('aria-label', `Choose character DEF owner · ${ownerLabel}`);
    }
    ownerValue.title = ownerPath || 'Choose the character DEF that owns this AIR';
  }

  const actionList = disclosure(rail, 'animations', 'Find and mark animations', [...rail.children].filter(node => node !== editor), 'air-shell-rail-group');
  actionList.dataset.airShellVisible = '';
  const heading = element('h2', 'air-shell-rail-heading', 'Animations');
  heading.dataset.airShellVisible = '';
  rail.prepend(heading);
  editor.after(actionList);

  const actionCaptions = {
    'New animation': 'New', 'Delete animations': 'Delete', 'Duplicate animation': 'Duplicate',
    'Edit AIR source': 'Source', 'Play / Pause': 'Play/Pause'
  };
  const actionTools = byId('airCompactActionTools');
  const playPause = actionTools?.querySelector('[aria-label="Play / Pause"]');
  for (const button of actionTools?.querySelectorAll(':scope>button[data-air-proxy]') || []) {
    const name = button.getAttribute('aria-label');
    const caption = actionCaptions[name];
    const label = button.querySelector('[data-ikm-action-label]');
    if (caption && label) label.textContent = caption;
    const icon = animationIcons?.[name];
    if (!icon) continue;
    button.dataset.airAnimationIcon = '';
    button.insertAdjacentHTML('afterbegin', '<svg data-air-animation-icon viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">' + icon + '</svg>');
  }
  const actionNavigation = byId('compactActionNavigation');
  if (actionTools && actionNavigation) actionTools.after(actionNavigation);
  for (const [id, label] of [['compactActionNavigation', 'Action'], ['compactFrameNavigation', 'Frame']]) {
    const row = byId(id);
    if (!row) continue;
    const caption = element('span', 'air-shell-navigation-caption', label);
    caption.setAttribute('aria-hidden', 'true');
    row.prepend(caption);
    const [previous, next] = row.querySelectorAll(':scope>button [data-ikm-action-label]');
    if (previous) previous.textContent = 'Prev';
    if (next) next.textContent = 'Next';
  }

  const frameProperties = element('div', 'air-shell-frame-properties');
  const transforms = new Map(Array.from(editor.querySelectorAll('.air-transform-group[data-transform]'),
    group => [group.dataset.transform, group]));
  const propertyNodes = [
    byId('timelineGroup')?.closest('label'), byId('timelineIndex')?.closest('label'),
    ...['offset', 'time', 'flip', 'blend'].map(key => transforms.get(key)),
    byId('timelineLoopStart')?.closest('label'), transforms.get('scale'), transforms.get('angle'),
    byId('timelineInterpolateBlend')?.closest('fieldset')
  ];
  if (propertyNodes.every(Boolean)) {
    propertyNodes[0].before(frameProperties);
    frameProperties.append(...propertyNodes);
    const captions = [
      ['timelineX', 'X offset'], ['timelineY', 'Y offset'], ['timelineTime', 'Time (ticks)'],
      ['timelineTransparency', 'Blend'], ['timelineBlendDest', 'Dest.'],
      ['timelineScaleX', 'X scale'], ['timelineScaleY', 'Y scale'], ['timelineAngle', 'Angle']
    ];
    for (const [id, caption] of captions) {
      const label = byId(id)?.closest('.air-transform-field');
      if (label?.firstChild?.nodeType === doc.defaultView.Node.TEXT_NODE) label.firstChild.textContent = caption;
    }
    const authored = byId('timelineBlendRaw');
    if (authored) transforms.get('blend').querySelector('.air-transform-fields')?.after(authored);

    const batchItems = [];
    for (const [key, group] of transforms) {
      const tools = group.querySelector(':scope>.air-transform-following');
      if (!tools) continue;
      const property = group.querySelector('legend')?.textContent || key;
      const options = disclosure(frameProperties, 'batch-' + key, property, [tools], 'air-shell-batch-options');
      options.querySelector('summary').setAttribute('aria-label', 'Batch ' + property + ' tools for following elements');
      batchItems.push(options);
    }
    disclosure(frameProperties, 'batch-frame-properties', 'Batch to following frames', batchItems, 'air-shell-frame-batch');
  }
  for (const direction of ['Left', 'Right', 'Up', 'Down']) {
    const button = byId('airOffset' + direction);
    const label = button?.querySelector('[data-ikm-action-label]');
    if (label) label.textContent = direction;
  }
  for (const id of ['timelineX', 'timelineY']) {
    const input = byId(id);
    if (input?.parentElement?.classList.contains('air-transform-input')) input.parentElement.prepend(input);
  }

  const onionDepth = byId('airOnionDepth');
  if (onionDepth) editor.append(onionDepth);
  const onion = ['compactOnion', 'pinCurrentOnion', 'onionPinnedAction', 'onionPinnedFrame', 'onionPinnedTick']
    .map(id => byId(id)).filter(Boolean).map(node => node.closest('.tick-onion-control') || node);
  const onionOptions = disclosure(editor, 'onion', 'Onion skin', onion);
  onionOptions.style.order = '7';
  onionOptions.lastElementChild.classList.add('air-shell-control-row');

  function presentAction(button, glyph, label, help) {
    button.dataset.ikmActionIcon = glyph;
    if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', label);
    if (!button.title) button.title = help || label;
    const caption = element('span', '', label);
    caption.dataset.ikmActionLabel = '';
    button.replaceChildren(caption);
    return caption;
  }

  for (const [id, label] of [
    ['timelineRevert', 'Revert frame'], ['timelineAdd', 'Add frame'], ['timelineDuplicate', 'Duplicate frame'],
    ['timelineMoveEarlier', 'Move earlier'], ['timelineMoveLater', 'Move later'],
    ['timelineDelete', 'Delete frame'], ['timelineOpenSource', 'Open frame source']
  ]) {
    const button = byId(id);
    if (button) presentAction(button, button.textContent.trim(), label);
  }

  function syncEnabledPlaybackTitle(button, previousLabel, nextLabel) {
    // Availability restores this cache. Read the cache while disabled so its reason remains visible.
    const currentTitle = button.disabled ? button.dataset.enabledTitle : button.title;
    const enabledTitle = !currentTitle || currentTitle === previousLabel ? nextLabel : currentTitle;
    button.dataset.enabledTitle = enabledTitle;
    if (!button.disabled && button.title !== enabledTitle) button.title = enabledTitle;
  }
  const livePlaybackCaptions = new Map();
  for (const [id, glyph] of [
    ['play', '▶'], ['onion', '◉'], ['fit', '⤢'], ['actual', '1:1'], ['axis', '⊕'], ['axisLayer', '⇅'], ['grid', '▦']
  ]) {
    const button = byId(id);
    if (!button) continue;
    const caption = presentAction(button, glyph, button.textContent.trim());
    if (['play', 'onion', 'axisLayer'].includes(id)) {
      syncEnabledPlaybackTitle(button, caption.textContent, caption.textContent);
      livePlaybackCaptions.set(button, caption);
    }
  }
  const playbackObserver = new doc.defaultView.MutationObserver(records => {
    for (const { target:button } of records) {
      const caption = livePlaybackCaptions.get(button);
      if (!caption || caption.parentElement === button) continue;
      const nextLabel = button.textContent.trim();
      syncEnabledPlaybackTitle(button, caption.textContent, nextLabel);
      button.setAttribute('aria-label', nextLabel);
      if (button.id === 'play') {
        const isPlaying = nextLabel === 'Pause';
        button.dataset.ikmActionIcon = isPlaying ? 'Ⅱ' : '▶';
        playPause?.toggleAttribute('data-air-animation-playing', isPlaying);
      }
      if (button.id === 'onion') button.dataset.ikmActionIcon = '◉' + (/[12]$/.exec(nextLabel)?.[0] || '');
      if (button.id === 'axisLayer') button.dataset.ikmActionIcon = nextLabel === 'Axis: Behind' ? '↓' : '↑';
      caption.textContent = nextLabel;
      button.replaceChildren(caption);
    }
  });
  for (const button of livePlaybackCaptions.keys()) playbackObserver.observe(button, { childList: true });

  function moveRailActions(actions) {
    const nodes = [];
    for (const [id, glyph, help] of actions) {
      const button = byId(id);
      if (!button) continue;
      const row = button.parentElement;
      presentAction(button, glyph, button.textContent.trim(), help);
      nodes.push(button);
      button.remove();
      if (row?.classList.contains('timeline-actions') && !row.childElementCount) row.remove();
    }
    if (!nodes.length) return [];
    const row = element('div', 'air-shell-control-row');
    row.append(...nodes);
    return [row];
  }

  const frameActions = moveRailActions([
    ['reviewSuggestedNames', '✎', 'Review suggested names for the current AIR actions'],
    ['copyAirFrames', '⧉', 'Copy selected AIR frames and their effective collision boxes'],
    ['pasteAirFrames', '▣', 'Review pasting copied frames after the current frame'],
    ['editActionIdentity', '#', 'Edit the current action number and comment']
  ]);
  const collisionActions = moveRailActions([
    ['copyPinnedCollisions', '⌑', 'Review collision boxes from the pinned onion frame'],
    ['reviewCollisionCleanup', '◇', 'Review collision box cleanup for selected AIR actions']
  ]);
  const exportActions = moveRailActions([
    ['exportAnimatedAir', '⇩', 'Preview and export the current action as animated GIF or WebP']
  ]);
  const contact = byId('compactCollisionTools');
  if (contact?.parentElement === editor) {
    const core = element('div', 'air-shell-contact-core');
    const actions = element('div', 'air-shell-contact-row');
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', 'Contact box actions');
    const inspect = byId('inspectCollisions');
    if (inspect) {
      // Keep the canonical button in the Browser Inspector inventory.
      const opener = element('button');
      opener.id = 'airCompactCollisionInspect';
      opener.type = 'button';
      presentAction(opener, '⌕', 'Inspect collisions', inspect.title);
      const syncInspect = () => {
        opener.disabled = inspect.disabled;
        opener.hidden = inspect.hidden;
        opener.title = inspect.title;
      };
      syncInspect();
      new doc.defaultView.MutationObserver(syncInspect).observe(inspect,
        { attributes: true, attributeFilter: ['disabled', 'hidden', 'title'] });
      opener.addEventListener('click', () => {
        if (!inspect.disabled && !inspect.hidden) inspect.click();
      });
      actions.append(opener);
    }
    actions.prepend(...['quickAddClsn1', 'quickAddClsn2', 'quickDeleteClsn'].map(byId).filter(Boolean));
    const coordinateCommand = byId('collisionContextCoordinates');
    if (coordinateCommand) {
      const coordinates = element('button');
      coordinates.id = 'airCompactCoordinates';
      coordinates.type = 'button';
      coordinates.setAttribute('aria-label', 'Show selected box coordinate panel on canvas');
      presentAction(coordinates, '⌖', 'Coordinates');
      const syncCoordinates = () => {
        const tickMode = doc.body.dataset.airTimingMode === 'tick';
        coordinates.setAttribute('aria-disabled', String(tickMode));
        coordinates.setAttribute('aria-pressed', String(tickMode || Boolean(bridge.getState()?.showCollisionCoordinatePanel)));
        coordinates.title = tickMode ? 'Shown automatically for per-tick collision edits' :
          'Show or hide the coordinate panel. Select a box on the canvas to use it.';
        if (tickMode) coordinates.setAttribute('aria-description', coordinates.title);
        else coordinates.removeAttribute('aria-description');
      };
      const observer = new doc.defaultView.MutationObserver(syncCoordinates);
      observer.observe(doc.body, { attributes: true, attributeFilter: ['data-air-timing-mode'] });
      observer.observe(coordinateCommand, { childList: true });
      coordinates.addEventListener('click', () => {
        if (doc.body.dataset.airTimingMode === 'tick') return;
        coordinateCommand.click();
        syncCoordinates();
      });
      syncCoordinates();
      actions.insertBefore(coordinates, actions.querySelector('#airCompactCollisionInspect'));
    }
    contact.querySelector(':scope>b')?.remove();
    const heading = element('div', 'air-shell-contact-heading');
    heading.append(element('h3', 'air-shell-contact-title', 'Collision boxes'));
    const count = byId('compactCollisionCount');
    if (count) heading.append(count);
    core.append(heading, actions);

    const provenance = byId('compactCollisionProvenance');
    if (provenance) {
      provenance.title = 'Parsed AIR collision box counts for the current element. Unapplied drafts and runtime changes are excluded.';
      provenance.remove();
    }
    const sections = [];
    for (const [name, specs] of [
      ['Display & runtime', [['quickToggleClsn1', 'Clsn1'], ['quickToggleClsn2', 'Clsn2'], ['quickShowPush'], ['quickDummy']]],
      ['Defaults & ownership', [['quickDefaultClsn1', 'Default 1'], ['quickDefaultClsn2', 'Default 2'], ['quickSwitchClsnDefault', 'Ownership']]],
      ['Edit boxes', [['quickDeleteFrameClsn', 'Frame tools'], ['quickDeleteActionClsn', 'Action tools'], ['quickSwitchClsnType'],
        ['quickClearClsn1'], ['quickClearClsn2']]],
      ['Reuse & review', [['quickCopyPreviousClsn', 'Copy previous'], ['quickReuseClsn'], ['copyPinnedCollisions'], ['reviewCollisionCleanup', 'Cleanup…']]]
    ]) {
      const section = element('div', 'air-shell-contact-group');
      section.setAttribute('role', 'group');
      section.setAttribute('aria-label', name);
      const row = element('div', 'air-shell-contact-row');
      for (const [id, caption] of specs) {
        const button = byId(id) || collisionActions[0]?.querySelector('#' + id);
        if (!button) continue;
        if (caption) {
          const label = button.querySelector('[data-ikm-action-label]');
          if (label) label.textContent = caption;
        }
        row.append(button);
      }
      section.append(element('div', 'air-shell-contact-caption', name), row);
      sections.push(section);
    }
    const remaining = [...contact.children, ...collisionActions.flatMap(row => [...row.children])];
    if (remaining.length) {
      const extras = element('div', 'air-shell-contact-row');
      extras.append(...remaining);
      sections.push(extras);
    }
    if (provenance) sections.push(provenance);
    contact.classList.add('air-shell-contact');
    contact.append(core);
    disclosure(contact, 'collisions', 'More collision tools', sections, 'air-shell-contact-extra');
    editor.append(contact);

    for (const [id, [shape, badge]] of Object.entries(contactArt.icons)) {
      const button = byId(id);
      if (!button) continue;
      const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      icon.classList.add('air-shell-contact-svg');
      icon.innerHTML = '<g stroke="currentColor" stroke-width="1.7" fill="currentColor" fill-opacity=".12" stroke-linejoin="round" stroke-linecap="round">' +
        contactArt.shapes[shape] + '</g>';
      if (badge) {
        const path = contactArt.badges[badge];
        icon.innerHTML += '<path d="' + path + '" fill="none" stroke="var(--vscode-editor-background,#19232a)" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="' + path + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
      }
      button.dataset.airContactIcon = '';
      button.prepend(icon);
    }
  }
  for (const [id, label, control, extras] of [
    ['frame-edits', 'Frame edit tools', 'compactFrameTools', frameActions],
    ['code', 'Code connections', 'compactReferenceTools', []]
  ]) {
    const node = byId(control);
    if (node?.parentElement === editor) {
      const group = disclosure(editor, id, label, [node, ...extras]);
      group.style.order = '8';
    }
  }

  function toolbarGroup(id, label, ids, extras = []) {
    const nodes = [...new Set(ids.map(directControl).filter(Boolean)), ...extras];
    if (!nodes.length) return;
    const group = disclosure(rail, id, label, nodes, 'air-shell-rail-group');
    group.dataset.airShellVisible = '';
    group.lastElementChild.classList.add('air-shell-control-row');
  }

  toolbarGroup('playback', 'Playback and display', ['previousAction', 'nextAction', 'play', 'prev', 'next', 'onion', 'fit', 'actual', 'zoom', 'axis', 'axisLayer', 'grid', 'proofBackground', 'proofColor']);
  toolbarGroup('palette', 'Preview palette and export', ['followSpritePalette', 'palette', 'saveAirPalette', 'saveAirGroupPalette', 'clearAirGroupPalette', 'palFx', 'exportPreview', 'exportActionSequence', 'shaderWorkshop'], exportActions);
  toolbarGroup('review', 'File and review tools', ['saveAir', 'saveAirAs', 'airText', 'airSource', 'gifToAir', 'actionLog', 'openAirTransfer', 'experience', 'sync']);
  mountGroups(doc, rail, editor, groups, groupOrder, bridge, dockWidth, getModel);
  updateBinding();
  doc.defaultView.addEventListener('message', event => {
    if (event.data?.type === 'model') updateBinding();
  });
}

function mountLowerInfo(doc, bridge, durationRuler, installTimingControls, moveGrip) {
  const view = doc.defaultView;
  const center = doc.querySelector('.workspace>.center');
  const stage = doc.getElementById('stage');
  const preview = stage?.closest('.air-preview-layer-split') || stage;
  // Preserve the existing visual order of the controls in Below.
  const members = ['pushPoseBar', 'strip', 'airTickWindow'].map(id => doc.getElementById(id));
  if (!center || preview?.parentElement !== center || !members.every(node => node?.parentElement === center)) return;
  preview.dataset.airLowerPreview = '';
  const panel = doc.createElement('section');
  panel.className = 'air-lower-region';
  panel.setAttribute('aria-label', 'Timeline and sprites');
  panel.innerHTML = '<div id="airLowerSplitter" role="separator" tabindex="0" aria-label="Resize timeline and sprites" aria-controls="airLowerInfo"></div>' +
    '<div class="air-lower-content" id="airLowerInfo"><div class="air-lower-bar"><label>Timeline and sprites <select id="airLowerPlacement" aria-describedby="airLowerStatus"><option value="below">Below</option><option value="above">Above</option><option value="left">Left</option><option value="right">Right</option></select></label><span id="airLowerStatus" class="muted" role="status"></span></div></div>';
  center.append(panel);
  const content = panel.querySelector('#airLowerInfo'), splitter = panel.querySelector('#airLowerSplitter');
  const placement = panel.querySelector('#airLowerPlacement'), status = panel.querySelector('#airLowerStatus');
  const strip = members[1];
  const scrollers = [content, strip, doc.getElementById('airTickScaleScroll'), doc.getElementById('layerPanel')].filter(Boolean);
  const focused = doc.activeElement;
  const focusedMember = members.find(member => member.contains(focused));
  const selection = focusedMember && Number.isInteger(focused.selectionStart) ?
    [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
  for (const node of members) {
    if (typeof content.moveBefore === 'function') content.moveBefore(node, null);
    else content.append(node);
  }
  members[0].prepend(content.querySelector('.air-lower-bar'));
  if (durationRuler) {
    // Keep the prior thumbnail well's height in the layout. Its existing outer
    // scroller exposes the rest of the cards when the lower pane is shallow.
    const media = doc.createElement('div');
    media.className = 'air-lower-media';
    strip.before(media);
    media.append(durationRuler, strip);
  }
  if (focusedMember && doc.activeElement !== focused) {
    focused.focus({ preventScroll: true });
    if (selection) focused.setSelectionRange(...selection);
  }

  const limits = { below: 96, side: 280, stageWidth: 360, stageHeight: 160, maximum: 900 };
  const mode = () => doc.querySelector('[data-toolbar-surface]')?.dataset.mode;
  let current = { place: 'below' }, confirmed = current, drag, failure = false, stripWidth;
  const timingSync=installTimingControls(center,panel,placement,splitter,content,moveGrip,save);
  const lateral=place=>place==='left'||place==='right';
  const effective = () => lateral(current.place) && center.clientWidth < limits.stageWidth + limits.side ? 'below' : current.place;
  function dimensions(place) {
    const side = lateral(place), min = side ? limits.side : limits.below;
    return {
      side, min, key: side ? 'sideSize' : 'belowSize',
      max: Math.max(min, Math.min(limits.maximum, side ? center.clientWidth - limits.stageWidth : center.clientHeight - limits.stageHeight))
    };
  }
  const clamp = (value, { min, max }) => Math.max(min, Math.min(max, Math.round(value)));
  const panelSize = side => side ? panel.offsetWidth : panel.offsetHeight;

  function order(parent, first, second) {
    if (first.nextElementSibling === second) return false;
    // Only move the sibling that does not hold focus (including text selection or pointer capture).
    const moveFirst = second.contains(doc.activeElement);
    const node = moveFirst ? first : second, anchor = moveFirst ? second : first.nextElementSibling;
    if (typeof parent.moveBefore === 'function') parent.moveBefore(node, anchor);
    else {
      const scroll = scrollers.filter(area => node.contains(area)).map(area => [area, area.scrollLeft, area.scrollTop]);
      parent.insertBefore(node, anchor);
      for (const [area, left, top] of scroll) {
        area.scrollLeft = left;
        area.scrollTop = top;
      }
    }
    return true;
  }
  function separatorValue() {
    const place = effective(), bounds = dimensions(place);
    const value = clamp(panelSize(bounds.side), bounds);
    splitter.setAttribute('aria-orientation', bounds.side ? 'vertical' : 'horizontal');
    splitter.setAttribute('aria-valuemin', String(bounds.min));
    splitter.setAttribute('aria-valuemax', String(bounds.max));
    splitter.setAttribute('aria-valuenow', String(value));
    splitter.setAttribute('aria-valuetext', value + ' pixels');
  }
  function selectedSpriteOffset(width) {
    const selected = width && strip.querySelector('[aria-current="true"]');
    if (!selected) return null;
    const left = strip.getBoundingClientRect().left + strip.clientLeft;
    const card = selected.getBoundingClientRect();
    return card.left < left ? card.left - left : Math.max(0, card.right - left - width);
  }
  function keepSelectedSpriteVisible(width, keepAfterMove) {
    if (width === stripWidth && !keepAfterMove) return;
    stripWidth = width;
    const offset = selectedSpriteOffset(width);
    if (offset) strip.scrollLeft += offset;
  }
  function render() {
    const place = effective(), bounds = dimensions(place);
    const size = drag?.place === place ? drag.preview : current[bounds.key] ?? (bounds.side ? 306 : null);
    const selectedWasVisible = center.dataset.airLower !== place && selectedSpriteOffset(strip.clientWidth) === 0;
    center.dataset.airLower = place;
    const first=place==='left'||place==='above';
    const movedPane = first ? order(center, panel, preview) : order(center, preview, panel);
    const movedSplitter = first ? order(panel, content, splitter) : order(panel, splitter, content);
    panel.style.setProperty('--air-lower-size', size === null ? 'auto' : size + 'px');
    placement.value = current.place;
    timingSync(current.collapsed);
    const explanation = failure ? 'Timeline layout could not be saved.' :
      place !== current.place ? 'Shown below until there is room beside the preview.' : '';
    if (status.textContent !== explanation) status.textContent = explanation;
    keepSelectedSpriteVisible(strip.clientWidth, selectedWasVisible && (movedPane || movedSplitter));
    separatorValue();
  }
  function save(change) {
    failure = false;
    current = { ...current, ...change };
    render();
    bridge.postMessage({ type: 'viewerLayoutSave', surface: 'air', mode: mode(), airLower: change });
  }
  function finishDrag(saveSize) {
    if (!drag) return;
    const held = drag;
    drag = undefined;
    if (splitter.hasPointerCapture(held.id)) splitter.releasePointerCapture(held.id);
    if (saveSize && held.preview !== held.initial) save({ [dimensions(held.place).key]: held.preview });
    else render();
  }
  placement.addEventListener('change', () => save({ place: placement.value }));
  splitter.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finishDrag(false);
      return;
    }
    if (drag) return;
    const place = effective(), bounds = dimensions(place);
    const increase = place === 'left' ? 'ArrowRight' : place === 'right' ? 'ArrowLeft' : place==='above'?'ArrowDown':'ArrowUp';
    const decrease = place === 'left' ? 'ArrowLeft' : place === 'right' ? 'ArrowRight' : place==='above'?'ArrowUp':'ArrowDown';
    const value = panelSize(bounds.side);
    const next = event.key === 'Home' ? bounds.min : event.key === 'End' ? bounds.max :
      event.key === increase ? value + 16 : event.key === decrease ? value - 16 : null;
    if (next === null) return;
    event.preventDefault();
    const size = clamp(next, bounds);
    if (size !== value) save({ [bounds.key]: size });
  });
  splitter.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    const place = effective(), bounds = dimensions(place);
    const initial = clamp(panelSize(bounds.side), bounds);
    splitter.focus({ preventScroll: true });
    splitter.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, place, initial, preview: initial, start: bounds.side ? event.clientX : event.clientY };
    event.preventDefault();
  });
  splitter.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const bounds = dimensions(drag.place);
    const point = bounds.side ? event.clientX : event.clientY;
    drag.preview = clamp(drag.initial + (point - drag.start) * (drag.place === 'left'||drag.place==='above' ? 1 : -1), bounds);
    render();
  });
  splitter.addEventListener('pointerup', event => {
    if (event.pointerId === drag?.id) finishDrag(true);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) splitter.addEventListener(type, event => {
    if (event.pointerId === drag?.id) finishDrag(false);
  });
  view.addEventListener('message', ({ data }) => {
    if (data?.mode && data.mode !== mode()) return;
    if (data?.type === 'viewerLayoutState' && data.surface === 'air') {
      confirmed = data.current?.airLower || { place: 'below' };
      current = confirmed;
      failure = false;
    } else if (data?.type === 'viewerLayoutError' && data.airLower) {
      current = confirmed;
      failure = true;
    } else return;
    if (drag) finishDrag(false);
    else render();
  });
  const centerObserver = new view.ResizeObserver(() => {
    if (drag && drag.place !== effective()) finishDrag(false);
    else render();
  });
  centerObserver.observe(center);
  const panelObserver = new view.ResizeObserver(separatorValue);
  panelObserver.observe(panel);
  render();
}

function mountGroupPlacement(doc, rail, editor, groups, groupOrder, bridge, widths, getModel) {
  const view = doc.defaultView;
  const workspace = rail.parentElement;
  const center = workspace.querySelector(':scope>.center');
  if (!center) return;
  const minimumPreview = 420, sideTimelineReserve = 280, gripWidth = 6;
  const sides = ['left', 'right'];
  const placeNames = { inline: 'Inline', left: 'Left', right: 'Right' };
  const docks = Object.fromEntries(sides.map(side => {
    const dock = doc.createElement('section');
    dock.hidden = true;
    dock.id = 'air-tool-dock-' + side;
    dock.dataset.airDock = side;
    dock.setAttribute('aria-label', placeNames[side] + ' tool groups');
    workspace.insertBefore(dock, side === 'left' ? rail : center);
    return [side, dock];
  }));
  const toolbar = doc.querySelector('[data-toolbar-surface]');
  const mode = () => toolbar?.dataset.mode;
  const grips = Object.fromEntries(sides.map(side => {
    const grip = doc.createElement('div');
    grip.dataset.airDockGrip = side;
    grip.hidden = true;
    grip.tabIndex = 0;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', 'Resize ' + placeNames[side] + ' tool column');
    grip.setAttribute('aria-controls', docks[side].id);
    grip.setAttribute('aria-valuemin', widths.min);
    grip.title = placeNames[side] + ' tool column width. Use arrows, Home, End, or Enter for the default width.';
    docks[side].after(grip);
    return [side, grip];
  }));
  const pending = new Map();
  const pendingWidths = new Map();
  let confirmed = {}, lowerReserve = 0, requested = 0, currentMode = mode();
  let confirmedWidths = {}, effectiveWidths = {}, drag, groupDrag, lastFit, lastBinding = binding();
  const displayedWidths = {};
  const items = [];
  const choice = id => pending.get(id)?.place || confirmed[id] || 'inline';
  const widthPref = side => pendingWidths.has(side) ? pendingWidths.get(side).width : confirmedWidths[side];
  const widthChoice = side => widthPref(side) ?? widths.default;

  function binding() {
    const model = getModel();
    return JSON.stringify([model.airPath, model.sourceReturnContext,
      model.sessionActiveOwnerDef || model.connectedAirBinding?.definitionPath]);
  }

  function fit(budget, available) {
    const fitted = {};
    let remaining = budget;
    for (const side of available) {
      const reserve = (available.size - Object.keys(fitted).length - 1) * widths.min;
      const wanted = drag?.side === side ? drag.width : widthChoice(side);
      fitted[side] = Math.min(wanted, remaining - reserve);
      remaining -= fitted[side];
    }
    return fitted;
  }

  function stopResize() {
    if (!drag) return;
    const { side, pointer } = drag;
    drag = undefined;
    const grip = grips[side];
    delete grip.dataset.dragging;
    if (grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer);
  }

  function stopGroupDrag() {
    if (!groupDrag) return;
    const { grip, pointer, marker } = groupDrag;
    groupDrag = undefined;
    marker?.remove();
    delete grip.dataset.dragging;
    if (grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer);
  }

  function groupTarget(x, y) {
    const hit = doc.elementFromPoint(x, y);
    if (hit?.closest('dialog,[role="dialog"],[role="menu"],[popover]')) return;
    const region = [docks.left, docks.right, rail, center].find(node => node.contains(hit));
    if (!region) return;
    const rect = region.getBoundingClientRect();
    const bounds = workspace.getBoundingClientRect();
    let place = region.dataset.airDock, start = rect.left, end = rect.right;
    if (region === rail) {
      const edge = Math.min(rect.right, start + 48);
      if (docks.left.hidden && x < edge) { place = 'left'; end = edge; }
      else { place = 'inline'; if (docks.left.hidden) start = edge; }
    }
    if (region === center && docks.right.hidden) {
      place = 'right';
      end = Math.min(rect.right, start + 120);
    }
    const left = Math.max(0, bounds.left, start), right = Math.min(view.innerWidth, bounds.right, end);
    const top = Math.max(0, bounds.top, rect.top), bottom = Math.min(view.innerHeight, bounds.bottom, rect.bottom);
    if (place && x >= left && x < right && y >= top && y < bottom) {
      return { place, left, top, width: right - left, height: bottom - top };
    }
  }

  function paintGroupTarget() {
    if (!groupDrag?.marker) return;
    const { x, y, marker } = groupDrag;
    const target = groupTarget(x, y);
    marker.hidden = !target;
    if (!target) return;
    for (const key of ['left', 'top', 'width', 'height']) marker.style[key] = target[key] + 'px';
    const label = placeNames[target.place];
    if (marker.firstElementChild.textContent !== label) marker.firstElementChild.textContent = label;
  }

  function placeGroup(item, place, reveal = false) {
    const { id } = item, request = ++requested;
    pending.set(id, { place, request });
    item.failed = false;
    render();
    if (reveal) item.select.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    bridge.postMessage({ type: 'viewerLayoutSave', surface: 'air', mode: mode(), airGroups: { [id]: place }, airGroupsRequest: request });
  }

  function bindGroupGrip(item, grip) {
    const { group, id } = item;
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || drag || groupDrag || !group.open ||
          rail.hasAttribute('data-layout-hidden') || currentMode !== mode()) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      groupDrag = { item, grip, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
        choice: choice(id), parent: group.parentElement, timing: doc.body.dataset.airTimingMode };
    });
    const owns = event => groupDrag?.grip === grip && groupDrag.pointer === event.pointerId;
    grip.addEventListener('pointermove', event => {
      if (!owns(event)) return;
      const { clientX: x, clientY: y } = event;
      if (!groupDrag.marker) {
        if (Math.hypot(x - groupDrag.startX, y - groupDrag.startY) < 6) return;
        const marker = doc.createElement('div');
        marker.className = 'air-shell-group-target';
        marker.setAttribute('role', 'status');
        marker.hidden = true;
        marker.append(doc.createElement('span'));
        doc.body.append(marker);
        groupDrag.marker = marker;
        grip.dataset.dragging = '';
      }
      groupDrag.x = x;
      groupDrag.y = y;
      paintGroupTarget();
    });
    grip.addEventListener('pointerup', event => {
      if (!owns(event)) return;
      const { marker, parent, timing, choice: initialChoice } = groupDrag;
      const valid = marker && group.open && group.parentElement === parent && currentMode === mode() &&
        timing === doc.body.dataset.airTimingMode && lastBinding === binding() &&
        initialChoice === choice(id) && !rail.hasAttribute('data-layout-hidden');
      const fits = valid && dockFit().available.has(initialChoice);
      const target = valid && (fits ? docks[initialChoice] : item.home.parentNode) === parent &&
        groupTarget(event.clientX, event.clientY);
      stopGroupDrag();
      if (target && target.place !== initialChoice) placeGroup(item, target.place);
    });
    for (const type of ['pointercancel', 'lostpointercapture']) grip.addEventListener(type, event => {
      if (owns(event)) stopGroupDrag();
    });
    group.addEventListener('toggle', () => {
      if (!group.open && groupDrag?.grip === grip) stopGroupDrag();
    });
  }

  function saveWidth(side, width) {
    if (width === (widthPref(side) ?? null)) { render(); return; }
    const request = ++requested;
    pendingWidths.set(side, { width, request });
    grips[side].removeAttribute('data-width-error');
    render();
    bridge.postMessage({ type: 'viewerLayoutSave', surface: 'air', mode: mode(), airDockWidths: { [side]: width }, airDockRequest: request });
  }

  function move(item, parent, before) {
    const active = doc.activeElement;
    const focused = item.group.contains(active);
    const atomic = typeof parent.moveBefore === 'function';
    // Removing a focused editor field can invoke its change/blur edit route.
    if (item.waitForFocusExit) return false;
    if (focused && active !== item.select && active.matches('input, select, textarea, [contenteditable]') &&
        (!atomic || parent === item.home.parentNode && rail.hasAttribute('data-layout-hidden'))) {
      item.waitForFocusExit = true;
      return false;
    }
    if (atomic) parent.moveBefore(item.group, before);
    else {
      const scroll = [item.group, ...item.group.querySelectorAll('*')]
        .filter(node => node.scrollTop || node.scrollLeft)
        .map(node => [node, node.scrollLeft, node.scrollTop]);
      parent.insertBefore(item.group, before);
      if (focused) {
        active.focus({ preventScroll: true });
        active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      for (const [node, left, top] of scroll) {
        node.scrollLeft = left;
        node.scrollTop = top;
      }
    }
    return true;
  }

  function dockFit() {
    const gap = parseFloat(view.getComputedStyle(workspace).columnGap) || 0;
    const stacked = ['top','bottom'].includes(workspace.dataset.airRailSide);
    const manuallySized = !stacked && workspace.style.getPropertyValue('--air-sized-width');
    const reserved = manuallySized ? 32 : minimumPreview + lowerReserve;
    const space = Math.floor(workspace.clientWidth - (stacked ? 0 : rail.hasAttribute('data-pane-closed') ? 26 : rail.getBoundingClientRect().width) - reserved - gap * 5);
    const fits = rail.hasAttribute('data-layout-hidden') || view.innerWidth <= 640 ? 0 : Math.floor(space / (widths.min + gripWidth));
    const available = new Set();
    for (const side of ['right', 'left']) {
      if (available.size < fits && items.some(item => choice(item.id) === side)) available.add(side);
    }
    return { available, budget: space - available.size * gripWidth };
  }

  function render() {
    const { available, budget } = dockFit(), scrollAnchors = [];
    const fitKey = JSON.stringify([budget, ...available]);
    if (drag && lastFit !== fitKey) stopResize();
    lastFit = fitKey;
    const fitted = fit(budget, available);
    for (const side of available) docks[side].hidden = false;
    for (const item of items) {
      const { id, group, home, stub, select, status } = item;
      const preferred = choice(id);
      const desired = available.has(preferred) ? preferred : 'inline';
      const previous = group.parentElement?.dataset.airDock || 'inline';
      if (groupDrag?.item === item && (rail.hasAttribute('data-layout-hidden') || !group.open ||
          groupDrag.choice !== preferred || desired !== previous)) stopGroupDrag();
      let effective = previous;
      if (desired === previous) item.waitForFocusExit = false;
      else {
        const parent = docks[desired] || home.parentNode;
        const next = desired === 'inline' ? home : items.slice(item.index + 1).find(entry => entry.group.parentNode === parent)?.group || null;
        const from = docks[previous] || rail;
        const controls = group.lastElementChild;
        const box = controls.getBoundingClientRect();
        const inset = from.getBoundingClientRect().top + from.clientTop - box.top;
        const scrolledIntoGroup = !group.contains(doc.activeElement) &&
          from.scrollTop > 0 && inset > 0 && inset < box.height;
        if (move(item, parent, next)) {
          effective = desired;
          // A long group such as the action list scrolls with its column.
          if (scrolledIntoGroup) {
            scrollAnchors.push([controls, docks[desired] || rail, inset]);
          }
        }
      }
      if (effective === 'inline') {
        if (doc.activeElement === stub) group.firstElementChild.focus({ preventScroll: true });
        stub.remove();
      } else {
        const description = item.label + ' — in ' + placeNames[effective] + ' column';
        if (stub.textContent !== description) stub.textContent = description;
        if (!stub.isConnected) home.before(stub);
      }
      if (select.value !== preferred) select.value = preferred;
      const explanation = item.failed ? 'Group placement could not be saved.' :
        effective !== desired ? 'Placement updates when you leave this field.' :
        desired !== preferred ? 'Shown inline until there is room.' : '';
      if (status.textContent !== explanation) status.textContent = explanation;
    }
    let docked = false;
    for (const side of sides) {
      const dock = docks[side];
      const grip = grips[side];
      dock.hidden = !dock.children.length;
      // A deferred group can keep its original dock until focus safely leaves it.
      const actual = dock.hidden ? 0 : fitted[side] ?? displayedWidths[side] ?? widths.default;
      if (actual) displayedWidths[side] = actual;
      else delete displayedWidths[side];
      grip.hidden = dock.hidden || !available.has(side);
      workspace.style.setProperty('--air-dock-' + side, actual + 'px');
      workspace.style.setProperty('--air-dock-grip-' + side, (grip.hidden ? 0 : gripWidth) + 'px');
      if (!grip.hidden) {
        const otherWidth = side === 'left' && available.has('right') ? fitted.right : (available.size - 1) * widths.min;
        const max = Math.min(widths.max, budget - otherWidth);
        const preferred = drag?.side === side ? drag.width : widthChoice(side);
        const failure = grip.hasAttribute('data-width-error') ? '. Width could not be saved' : '';
        grip.setAttribute('aria-valuenow', actual);
        grip.setAttribute('aria-valuemax', max);
        grip.setAttribute('aria-valuetext', actual + ' pixels' +
          (actual === preferred ? '' : ' (' + preferred + ' preferred)') + failure);
      }
      docked ||= !dock.hidden;
    }
    effectiveWidths = fitted;
    workspace.toggleAttribute('data-air-docks', docked);
    for (const [controls, target, inset] of scrollAnchors) {
      target.scrollTop += controls.getBoundingClientRect().top - target.getBoundingClientRect().top - target.clientTop + inset;
    }
    paintGroupTarget();
  }

  for (const side of sides) {
    const grip = grips[side];
    const limit = width => Math.max(widths.min, Math.min(Number(grip.getAttribute('aria-valuemax')), width));
    grip.addEventListener('keydown', event => {
      const current = effectiveWidths[side];
      if (!current || drag || event.altKey || event.ctrlKey || event.metaKey) return;
      const targets = { ArrowLeft: limit(current - 16), ArrowRight: limit(current + 16),
        Home: widths.min, End: limit(widths.max), Enter: null };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const next = targets[event.key];
      if (event.key === 'Enter') saveWidth(side, null);
      else if (next !== current) saveWidth(side, next);
    });
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag || groupDrag || !effectiveWidths[side]) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      drag = { side, pointer: event.pointerId, start: event.clientX, width: effectiveWidths[side],
        original: effectiveWidths[side], timing: doc.body.dataset.airTimingMode };
      grip.dataset.dragging = '';
    });
    const owns = event => drag?.side === side && drag.pointer === event.pointerId;
    grip.addEventListener('pointermove', event => {
      if (!owns(event)) return;
      drag.width = limit(drag.original + Math.round(event.clientX - drag.start));
      render();
    });
    grip.addEventListener('pointerup', event => {
      if (!owns(event)) return;
      const { original, width } = drag;
      stopResize();
      if (width !== original) saveWidth(side, width);
      else render();
    });
    for (const type of ['pointercancel', 'lostpointercapture']) grip.addEventListener(type, event => {
      if (owns(event)) { stopResize(); render(); }
    });
  }
  view.addEventListener('keydown', event => {
    if ((!drag && !groupDrag) || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stopResize();
    stopGroupDrag();
    render();
  }, true);
  view.addEventListener('blur', () => {
    stopGroupDrag();
    if (drag) { stopResize(); render(); }
  });

  for (const id of groupOrder) {
    const group = groups.get(id);
    if (!group) continue;
    const summary = group.firstElementChild, label = summary.textContent;
    group.dataset.airGroup = id;
    if (group.parentElement === editor || id === 'collisions') group.dataset.airGroupEditor = '';
    const home = doc.createComment('AIR group ' + id);
    group.after(home);
    const stub = doc.createElement('button');
    stub.type = 'button';
    stub.className = 'air-shell-place-origin';
    stub.dataset.airShellVisible = '';
    stub.dataset.airGroupOrigin = id;
    stub.style.order = group.style.order;
    stub.onclick = () => {
      group.open = true;
      summary.focus();
      summary.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const row = doc.createElement('div'), select = doc.createElement('select'), status = doc.createElement('span');
    row.className = 'air-shell-place-row';
    const field = doc.createElement('label');
    field.textContent = 'Placement ';
    select.dataset.airGroupPlace = id;
    select.setAttribute('aria-label', 'Place ' + label);
    status.id = 'air-group-placement-' + id;
    status.setAttribute('role', 'status');
    select.setAttribute('aria-describedby', status.id);
    for (const [value, text] of Object.entries(placeNames)) {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = text;
      select.append(option);
    }
    field.append(select);
    const grip = doc.createElement('span');
    grip.className = 'air-shell-group-grip';
    grip.dataset.airGroupGrip = id;
    grip.setAttribute('aria-hidden', 'true');
    grip.title = 'Drag ' + label + ' to a tool column or the sidebar. Use Placement with the keyboard.';
    grip.textContent = '⠿';
    row.append(grip, field, status);
    summary.after(row);
    const item = { id, group, label, home, stub, select, status, index: items.length, failed: false, waitForFocusExit: false };
    items.push(item);
    bindGroupGrip(item, grip);
    select.onchange = () => {
      item.waitForFocusExit = false;
      placeGroup(item, select.value, true);
    };
    group.addEventListener('focusout', event => {
      if (!item.waitForFocusExit || group.contains(event.relatedTarget)) return;
      // During real Tab and pointer input, focusout can run before the next focusin.
      view.setTimeout(() => {
        if (group.contains(doc.activeElement)) return;
        item.waitForFocusExit = false;
        render();
      }, 0);
    });
  }

  view.addEventListener('message', ({ data }) => {
    if (data?.type === 'model' || data?.type === 'connectedAirBinding') {
      const nextBinding = binding();
      if (nextBinding !== lastBinding) {
        lastBinding = nextBinding;
        stopGroupDrag();
        if (drag) { stopResize(); render(); }
      }
    }
    if (data?.mode && data.mode !== mode()) return;
    const state = data?.type === 'viewerLayoutState' && data.surface === 'air';
    const error = data?.type === 'viewerLayoutError' && data.airGroupSave;
    const widthError = data?.type === 'viewerLayoutError' && data.airDockSave;
    if (!state && !error && !widthError) return;
    if (state && currentMode !== mode()) {
      pending.clear();
      pendingWidths.clear();
      stopResize();
      stopGroupDrag();
      currentMode = mode();
      for (const item of items) item.failed = false;
    }
    for (const item of items) {
      if (pending.get(item.id)?.request === data.airGroupsRequest && data.airGroupsRequest !== undefined) {
        pending.delete(item.id);
        item.failed = Boolean(error);
      }
    }
    if (state && data.airDockReset) {
      stopResize();
      stopGroupDrag();
    }
    for (const side of sides) {
      const local = pendingWidths.get(side);
      const matches = local && local.request === data.airDockRequest;
      const next = data.current?.airDockWidths?.[side];
      const confirmedChange = state && next !== confirmedWidths[side];
      if (drag?.side === side && confirmedChange && !local) stopResize();
      if (matches) pendingWidths.delete(side);
      if (matches || !local && (confirmedChange || state && data.airDockReset)) {
        grips[side].toggleAttribute('data-width-error', Boolean(widthError && matches));
      }
    }
    if (state) {
      const next = data.current?.airGroups || {};
      for (const item of items) {
        if (!pending.has(item.id) && (data.saved || confirmed[item.id] !== next[item.id])) item.failed = false;
      }
      confirmed = next;
      confirmedWidths = data.current?.airDockWidths || {};
      const lower = data.current?.airLower;
      lowerReserve = ['left','right'].includes(lower?.place) ?
        (lower.collapsed ? 26 : sideTimelineReserve) : 0;
    }
    render();
  });
  const contextObserver = new view.MutationObserver(() => {
    if (groupDrag && (currentMode !== mode() || groupDrag.timing !== doc.body.dataset.airTimingMode)) stopGroupDrag();
    if (drag && (currentMode !== mode() || drag.timing !== doc.body.dataset.airTimingMode)) {
      stopResize();
      render();
    }
  });
  if (toolbar) contextObserver.observe(toolbar, { attributeFilter: ['data-mode'] });
  contextObserver.observe(doc.body, { attributeFilter: ['data-air-timing-mode'] });
  const observer = new view.ResizeObserver(render);
  observer.observe(workspace);
  observer.observe(rail);
  render();
}

function mountTraditionalRuler(doc, readAction, readFrame, duration) {
  const root = doc.createElement('div');
  root.className = 'air-traditional-ruler';
  root.dataset.airTraditionalTiming = '';
  root.setAttribute('role', 'img');
  root.innerHTML = '<span class="air-traditional-current"></span><div class="air-traditional-scale" aria-hidden="true">' +
    '<div class="air-duration-plot"><div class="air-duration-labels"></div><div class="air-duration-track"></div></div>' +
    '<span class="air-duration-hold" hidden>Hold</span></div>';
  const current = root.querySelector('.air-traditional-current'), labels = root.querySelector('.air-duration-labels');
  const track = root.querySelector('.air-duration-track'), hold = root.querySelector('.air-duration-hold');
  const format = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
  let lastAction, previousFrame = -1, durations = [], total = 0, ticksWidth = -1;
  let markers = [];
  const ticksLabel = ticks => ticks + (ticks === 1 ? ' tick' : ' ticks');

  function labelTicks() {
    const width = track.clientWidth;
    if (width === ticksWidth) return;
    ticksWidth = width;
    labels.replaceChildren();
    if (!width || !Number.isFinite(total)) return;
    const slots = Math.max(2, Math.min(6, Math.floor(width / 48)));
    const target = Math.max(1, total / (slots - 1));
    const base = 10 ** Math.floor(Math.log10(target));
    const stride = base * [1, 2, 5, 10].find(step => base * step >= target);
    const ticks = [0];
    for (let tick = stride; tick < total - stride / 2 && ticks.length < slots; tick += stride) ticks.push(tick);
    if (total > 0) ticks.push(total);
    for (const tick of ticks) {
      const mark = doc.createElement('span');
      mark.style.left = (total ? 100 * (tick / total) : 0) + '%';
      mark.textContent = Number.isSafeInteger(tick) && tick < 10000 ? String(tick) : format.format(tick);
      mark.title = ticksLabel(tick);
      labels.append(mark);
    }
  }

  function sync() {
    const action = readAction(), frame = readFrame();
    const frames = action?.frames || [];
    root.hidden = !frames.length;
    if (lastAction !== action) {
      lastAction = action;
      previousFrame = -1;
      durations = frames.map((item, index) => duration(item, index, frames.length));
      total = durations.reduce((sum, ticks) => Number.isFinite(ticks) ? sum + ticks : sum, 0);
      const scale = Number.isFinite(total) ? (total || 1) : durations.reduce((max, ticks) =>
        Number.isFinite(ticks) ? Math.max(max, ticks) : max, 1);
      const units = durations.map(ticks => Number.isFinite(ticks) ? ticks / scale : 0);
      const extent = units.reduce((sum, weight) => sum + weight, 0) || 1;
      let position = 0;
      track.replaceChildren();
      hold.hidden = durations.at(-1) !== Infinity;
      hold.removeAttribute('data-current');
      markers = units.map((weight, index) => {
        const ticks = durations[index];
        if (ticks === Infinity) {
          hold.title = 'Frame ' + (index + 1) + ' · holds indefinitely';
          return hold;
        }
        const item = doc.createElement('span');
        item.className = 'air-duration-element';
        item.style.left = 100 * (position / extent) + '%';
        item.style.width = 100 * (weight / extent) + '%';
        item.toggleAttribute('data-zero', ticks === 0);
        item.title = 'Frame ' + (index + 1) + ' · ' + ticksLabel(ticks);
        position += weight;
        track.append(item);
        return item;
      });
      ticksWidth = -1;
      labelTicks();
    }
    if (frame !== previousFrame && markers[frame]) {
      markers[previousFrame]?.removeAttribute('data-current');
      markers[frame].setAttribute('data-current', '');
      previousFrame = frame;
      const frameLabel = 'Frame ' + (frame + 1), ticks = durations[frame];
      const totalLabel = Number.isFinite(total) ? ticksLabel(total) : 'duration exceeds the numeric range';
      const selected = ticks === Infinity ? 'holds indefinitely' : ticksLabel(ticks);
      current.textContent = frameLabel;
      current.title = frameLabel + ' · ' + selected;
      root.setAttribute('aria-label', 'Traditional duration ruler. ' + frameLabel + ' of ' + frames.length +
        ', ' + selected + '. ' + totalLabel + (hold.hidden ? ' total.' : ' before the final hold.'));
    }
  }
  sync();
  new doc.defaultView.ResizeObserver(labelTicks).observe(track);
  return { root, sync };
}

function mountCanvasHeader(doc, readModel, readAction) {
  const stage = doc.getElementById('stage');
  if (!stage?.parentElement?.classList.contains('air-preview-layer-split')) return;
  const buttons = [doc.getElementById('airInspectorJump'), doc.getElementById('openCanvasActions'),
    stage.querySelector('[data-preview-layers-launcher]')].filter(Boolean);
  const column = doc.createElement('div');
  column.className = 'air-shell-preview-column';
  const header = doc.createElement('header');
  header.className = 'air-shell-canvas-header';
  const identity = doc.createElement('div');
  identity.className = 'air-shell-canvas-identity';
  const filename = doc.createElement('span');
  filename.className = 'air-shell-canvas-file';
  const selection = doc.createElement('span');
  selection.className = 'air-shell-canvas-action';
  identity.append(filename, selection);
  const commands = doc.createElement('div');
  commands.className = 'air-shell-canvas-commands';
  commands.setAttribute('role', 'group');
  commands.setAttribute('aria-label', 'Canvas commands');
  for (const button of buttons) {
    // The existing launchers set overlay-specific inline styles at installation.
    for (const property of ['position', 'left', 'right', 'top', 'z-index', 'width', 'max-width',
      'min-height', 'padding', 'font-size', 'flex']) button.style.removeProperty(property);
    commands.append(button);
  }
  header.append(identity, commands);
  stage.before(column);
  column.append(header, stage);

  function sync() {
    const currentModel = readModel(), currentAction = readAction();
    const path = currentModel.airPath || currentModel.title || '';
    filename.textContent = path.split(/[\\/]/).at(-1) || 'AIR';
    filename.title = path;
    const number = currentAction ? 'Action ' + currentAction.number : 'No action selected';
    const name = currentAction?.authoredName || currentAction?.name;
    selection.textContent = name && name !== number ? number + ' · ' + name : number;
    selection.title = selection.textContent;
  }
  sync();
  return sync;
}

function install(page, model, nonce) {
  if (!supports(model)) return page;
  return page.replace(/<body\b([^>]*)>/i, '<body$1 data-air-character-shell>')
    .replace(/(<div class="timeline-actions" id="compact(Action|Frame)Navigation">)/g,
      (_, row, kind) => row + '<span class="air-shell-range-count" data-air-rail-count="' + kind.toLowerCase() + '" aria-hidden="true"></span>')
    .replace('<span id="compactCollisionProvenance"', '<small id="compactCollisionCount" class="muted"></small><span id="compactCollisionProvenance"')
    // The existing Collision queries and properties panel (#rulesPanel) never had a rail tab, so its controls were unreachable.
    .replace('tabindex="-1">Layers</button></div>', 'tabindex="-1">Layers</button><button class="tab" data-panel="rulesPanel" role="tab" aria-selected="false" tabindex="-1" title="Collision queries and properties">Queries</button></div>')
    // Readable names for the queries selects (the Inspector otherwise shows raw IDs or concatenated option text).
    .replace('<select id="bridgeKind">', '<select id="bridgeKind" aria-label="Native feature">')
    .replace('<select id="bridgeGroup">', '<select id="bridgeGroup" aria-label="Own box">')
    .replace('<select id="bridgeTarget">', '<select id="bridgeTarget" aria-label="Target box">')
    .replace('<select id="bridgeRequire">', '<select id="bridgeRequire" aria-label="Required target group">')
    .replace('<select id="bridgeEdge">', '<select id="bridgeEdge" aria-label="Edge">')
    .replace('<select id="bridgeTeam">', '<select id="bridgeTeam" aria-label="Affected team">')
    .replace('</head>', `<style nonce="${nonce}">${STYLE}${utilityStrip.styles()}${statusRow.styles()}${require('./preview_guides').styles()}${require('./air_extra_cross').styles()}[data-air-viewer-toolbar] [data-direct-view-action][aria-pressed="true"]{outline:1px solid var(--vscode-focusBorder);outline-offset:-2px}${model.projectExplorer?require('./viewer_project_explorer').style():''}</style></head>`)
    .replace(`<script nonce="${nonce}">`, `${statusRow.html({guides:true})}${require('./preview_guides').html({air:true})}${require('./air_extra_cross').html()}<script nonce="${nonce}">const airShellHeader=(${mountHeader.toString()})(document,${JSON.stringify(HEADER_SIZES)},${JSON.stringify(headerState.size)});`)
    .replace('</script></body>', `(${attachShell.toString()})(document,()=>model,vscode,${JSON.stringify({
      icons: CONTACT_ICONS, shapes: CONTACT_SHAPES, badges: CONTACT_BADGES
    })},${JSON.stringify(require('./viewer_layout').AIR_GROUPS)},${JSON.stringify(require('./viewer_layout').AIR_DOCK_WIDTH)},${mountGroupPlacement.toString()},${JSON.stringify(ANIMATION_ICONS)});${model.projectExplorer ? require('./viewer_project_explorer').clientScript(model.projectExplorer, {
      rail: '.workspace>.left', required: '', guard: 'air', label: 'Animation sidebar view', message: 'airProjectExplorerOpen', focusMessage: 'airProjectExplorerFocus'
    }) : ''}const syncAirCanvasHeader=(${mountCanvasHeader.toString()})(document,()=>model,()=>action);
      if(syncAirCanvasHeader){
        const renderActionsBeforeCanvasHeader=renderActions;
        renderActions=(...args)=>{const result=renderActionsBeforeCanvasHeader(...args);syncAirCanvasHeader();return result};
      }
      const traditionalRuler=(${mountTraditionalRuler.toString()})(document,()=>action,()=>frameIndex,airPlayback.duration);
      (${mountLowerInfo.toString()})(document,vscode,traditionalRuler.root,${require('./air_timing_controls').installTimingControls.toString()},${require('./viewer_pane_move').installPaneMove.toString()});
      document.querySelector('.workspace>.center')?.insertAdjacentHTML('afterend',${JSON.stringify(utilityStrip.html())});
      (${require('./air_primary_panes').installAirPrimaryPanes.toString()})(document,vscode,${require('./air_primary_grid').applyAirPrimaryGrid.toString()},${require('./viewer_pane_move').installPaneMove.toString()},${require('./air_rail_divider').installAirRailDivider.toString()},${require('./viewer_pane_divider').installPaneDivider.toString()},${require('./air_recovery').installAirRecovery.toString()},${require('./viewer_pane_recovery').installPaneRecovery.toString()},${require('./air_layer_geometry').installLayerGeometry.toString()},${require('./air_layer_visibility').installLayerVisibility.toString()});
      (${require('./air_layer_recovery').installLayerRecovery.toString()})(document.querySelector('.workspace'));
      ${utilityStrip.clientScript()}
      const airStatusTicks=${require('./air_tick_selection').clientScript()};
      let statusIndexedAction=null,statusTickIndex=null;
      const airStatus=(${statusRow.install.toString()})(canvas,()=>{
        if(statusIndexedAction!==action){
          statusIndexedAction=action;statusTickIndex=null;
          try { if(action) statusTickIndex=airStatusTicks.buildTickIndex(action); } catch (_) { /* Invalid timing has no authoritative tick. */ }
        }
        const frame=action?.frames[frameIndex];
        const rendered=lastRenderedAirTiming;
        const tick=statusTickIndex&&frame&&rendered?.action===action&&rendered.frameIndex===frameIndex?airStatusTicks.displayedActionTick(statusTickIndex,frameIndex,rendered.elapsed):null;
        const identity=action?'Action '+action.number+(frame?' · Element '+(frameIndex+1)+(tick!==null?' · Action tick '+tick:frame.rawTime===-1&&frameIndex===action.frames.length-1?' · Hold (−1)':' · No finite tick'):' · No element'):'No action';
        const owner=model.sessionActiveOwnerDef||'';
        return {camera:{x:panX,y:panY,zoom},version:'',versionTitle:'',identity,context:owner.split(/[\\\\/]/).at(-1),contextTitle:owner?'Bound owner: '+owner:'',guides:previewGuides?.state()};
      },${statusRow.worldPosition.toString()});
      const drawBeforeAirStatus=draw;
      draw=(...args)=>{const result=drawBeforeAirStatus(...args);airStatus?.update();return result};
      const scheduleBeforeAirStatus=schedule;
      schedule=(...args)=>{const result=scheduleBeforeAirStatus(...args);airStatus?.update();return result};
      const renderStripBeforeTraditionalRuler=renderStrip;
      renderStrip=(...args)=>{const result=renderStripBeforeTraditionalRuler(...args);traditionalRuler.sync();return result};
      const airFileActions=(${mountCompactFileActions.toString()})(document);
      (${mountAirFileSaves.toString()})(document,airFileActions,()=>requestAirFileAction('airToggleFileAutoSave'),message=>renderAirSaveState(model.sourceState,message));
      (${require('./air_panel_states').mount.toString()})(document,{browserState:${JSON.stringify(require('./viewer_browser_state').MESSAGE_TYPE)}});
      (${connectHeader.toString()})(document,vscode,airShellHeader);(${keepEntityTabVisibleOnLayout.toString()})(document);</script></body>`);
}

module.exports = { ANIMATION_ICONS, CONTACT_ICONS, CONTACT_SHAPES, CONTACT_BADGES, supports, attachShell, configureHeader, handleHeaderMessage, install, mountCompactFileActions, mountHeader, HEADER_SIZES, HEADER_STYLE };
