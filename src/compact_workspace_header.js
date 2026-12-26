'use strict';

// The compact viewer header (entity row, menus with Undo and Redo, workspace shortcuts) for a workspace page that has no
// asset header of its own. It arranges the shared header's own controls; their messages and handlers stay the same.
const chrome = require('./air_character_shell');
const strip = require('./air_destination_strip');
const header = require('./shared_workspace_header');

// Shortcuts that press a control of the shared header. The others need the owner checks of an asset viewer.
const DESTINATIONS = Object.freeze(strip.DESTINATIONS.filter(item => item.slot).map(item => item.id));

const html = (surface, model, options = {}) => header.html(surface, model, { ...options, includeSpecialistIcons: false,
  toolbarExtra: strip.html(surface, '', { destinations: DESTINATIONS, primaryOnly: true }) });

const scoped = 'body[data-compact-workspace]';
const style = `${chrome.HEADER_STYLE}
${scoped} { padding:0; }
${scoped} .air-header-recovery :is(button,select) { font:inherit;color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border)); }
${scoped} .air-header-options { font-size:12px; }
${scoped}[data-air-header-size="expanded"] .air-header-recovery { padding-block:8px; }
${scoped} .air-header-entities :is(.ikemaker-entity-strip,.ikemaker-entity-tabs),${scoped} .air-entity-tab-item { min-width:0; }
${scoped} .air-entity-tab-item button:first-child { overflow:hidden;text-overflow:ellipsis; }
${scoped} .air-header-tools .viewer-dropdown-toolbar { background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)); }
${scoped} [data-air-menu-bar]>details>summary[data-ikm-action-icon]::before { content:none!important; }
${scoped} [data-air-menu-bar]>details>summary [data-ikm-action-label] { display:inline!important; }
${scoped} .air-header-tools .ikm-toolbar-bar { position:static; }
${scoped} .viewer-toolbar-context { display:none; }
@media(max-width:620px) { ${scoped} .air-header-options { flex:1 1 auto; } }
@media(forced-colors:active) { ${scoped} .air-header-recovery :is(button,select,summary) { background:Canvas;color:CanvasText;border-color:ButtonText; } }
`;

const mountScript = scope => `document.body.dataset.compactWorkspace='';
{const headerPart=(${chrome.mountHeader.toString()})(document,${JSON.stringify(chrome.HEADER_SIZES)},vscode.getState()?.headerSize||'compact',{toolbar:'.shared-workspace-header>.launch-controls',scope:${JSON.stringify(scope)}}),launch=document.querySelector('.shared-workspace-header .launch-controls'),menu=launch.querySelector('.viewer-dropdown-toolbar');
menu.dataset.airMenuBar='';launch.prepend(menu);menu.after(launch.querySelector('[data-destination-strip]'));
for(const node of launch.querySelectorAll('[data-universal-slot]'))if(${JSON.stringify(strip.MIRRORED_SLOTS)}.includes(node.dataset.universalSlot))node.dataset.destinationMirrored='true';
headerPart.select.addEventListener('change',()=>{const headerSize=headerPart.select.value;headerPart.applySize(headerSize);vscode.setState({...vscode.getState(),headerSize});});}
`;
const afterScript = scope => `(${chrome.mountCompactFileActions.toString()})(document,{scope:${JSON.stringify(scope)},createId:null});${strip.clientScript()}`;
const clientScript = scope => mountScript(scope) + header.clientScript() + afterScript(scope);

module.exports = { DESTINATIONS, html, style, clientScript };
