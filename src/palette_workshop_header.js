'use strict';

const { mountCompactFileActions } = require('./air_character_shell');
const destinations = require('./air_destination_strip');
const fileIcons = require('./viewer_file_icons');

const SIZES = ['compact', 'hidden'];

function fileGraphic(artwork, caption) {
  return `<svg viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true" focusable="false">${artwork}</svg><span data-palette-file-caption>${caption}</span>`;
}

const REVIEW_BUTTON = `<button type="button" data-palette-file-control data-palette-workshop-review-save aria-label="Review and save palette draft…" disabled>${fileGraphic(fileIcons.save, 'Review &amp; Save')}</button>`;

function html() {
  return `<div id="paletteWorkshopTop" class="palette-workshop-top">
    <strong>IKeMaker</strong><span class="palette-workshop-authority" data-palette-header-authority></span>
    <div data-palette-header-entities role="group" aria-label="Project entities"></div>
    <button type="button" data-palette-file-control data-palette-workshop-new aria-label="New palette draft" title="Start a separate retained palette draft">${fileGraphic(fileIcons.new, 'New')}</button>
    <button type="button" data-palette-file-control data-palette-workshop-open aria-label="Open entity in Palette Workshop" title="Open the chosen character’s exact SFF in Palette Workshop">${fileGraphic(fileIcons.open, 'Open entity')}</button>
    <button type="button" data-palette-file-control data-palette-workshop-restore aria-label="Restore closed tab in Palette Workshop" title="Choose a closed character tab and open its assigned SFF in Palette Workshop">${fileGraphic(fileIcons.restore, 'Restore tab')}</button>
    <div class="palette-workshop-header-options">
      <label data-palette-header-button-labels>Buttons</label>
      <label>Header <select aria-label="Palette Workshop header size">${SIZES.map(size =>
        '<option value="' + size + '">' + size[0].toUpperCase() + size.slice(1) + '</option>').join('')}</select></label>
      <button type="button" data-palette-header-reveal aria-controls="paletteWorkshopLaunch" aria-expanded="false" hidden>Menus and tools</button>
    </div>
  </div>`;
}

function styles() {
  return `
header>#paletteWorkshopTop{display:flex!important;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0;padding:4px 6px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background))}
.palette-workshop-top>strong{flex:none;font-size:13px}
.palette-workshop-authority{flex:0 1 auto;min-width:0;max-width:min(250px,70vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--vscode-descriptionForeground)}
.palette-workshop-header-options{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-left:auto;min-width:0}
.palette-workshop-header-options label{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.palette-workshop-top :is(select,button){min-height:24px;font:inherit;font-size:11px;padding:1px 5px;color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border));border-radius:3px}
.palette-workshop-top select{padding:2px 4px;max-width:100%}
#paletteWorkshopTop [data-palette-file-control]{display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;min-height:26px;flex:none}
#paletteWorkshopTop [data-palette-file-control]>svg{display:none;pointer-events:none;width:19px;height:19px;flex:0 0 19px}
html[data-ikm-action-labels="icons"] #paletteWorkshopTop [data-palette-file-control]:not(#ikm-a):not(#ikm-b){width:26px!important;min-width:26px!important;height:26px!important;padding:0!important}
html[data-ikm-action-labels="icons"] #paletteWorkshopTop [data-palette-file-control]>svg{display:block}
html[data-ikm-action-labels="icons"] #paletteWorkshopTop [data-palette-file-caption]{display:none!important}
@media(forced-colors:active){
  html[data-ikm-action-labels="icons"] #paletteWorkshopTop [data-palette-file-control]:not(#ikm-a):not(#ikm-b){width:auto!important;padding:1px 5px!important}
  html[data-ikm-action-labels="icons"] #paletteWorkshopTop [data-palette-file-control]>svg{display:none}
  html[data-ikm-action-labels="icons"] #paletteWorkshopTop [data-palette-file-caption]{display:inline!important}
}
.palette-workshop-top [hidden],#paletteWorkshopLaunch[hidden]{display:none!important}
[data-palette-header-entities]{flex:1 1 145px;min-width:0}
[data-palette-header-entities]:not(:has([data-entity-open]:not(:disabled),[data-ikemaker-entity-strip]:not([hidden]),[data-entity-restore]:not(:disabled))) .air-entity-file-actions{display:none}
[data-palette-header-entities] .air-entity-file-actions[data-embedded-palette-save]{display:block}
[data-palette-header-entities] .ikemaker-entity-header{flex-wrap:nowrap;align-items:center;gap:4px}
[data-palette-header-entities] .ikemaker-entity-strip{display:flex;flex:0 1 auto;padding:0;border:0;background:transparent}
/* A short row shows its last commands behind header_overflow.js's chevron, so they never run under the display choices. Loaded tabs give way first, to a usable width. */
[data-palette-header-entities] .ikemaker-entity-header.ikm-fit>.ikemaker-entity-strip{flex-shrink:1;min-width:90px}
/* The opened row clips at its edge, so focus rings are drawn inside the buttons there. */
[data-palette-header-entities] .ikemaker-entity-header.ikm-expanded :is(button,summary):focus-visible{outline-offset:-2px!important}
[data-palette-header-entities] .air-entity-tab-item{display:flex;align-items:center;flex:0 0 auto;max-width:min(160px,100%)}
[data-palette-header-entities] .ikemaker-entity-tabs{max-width:100%}
[data-palette-header-entities] .ikemaker-entity-tab{flex:1 1 auto;min-width:0;max-width:none;white-space:nowrap}
[data-palette-header-entities] [data-air-entity-close]{flex:0 0 auto}
[data-palette-header-entities] [data-air-entity-close]{padding:0 4px;font-size:15px}
.palette-workshop-top .air-entity-file-actions{margin:0;border:0;flex:none}
.palette-workshop-top .air-entity-file-actions summary{min-height:26px;padding:3px 5px;display:flex;align-items:center;white-space:nowrap;cursor:pointer;border:1px solid var(--vscode-panel-border);background:var(--vscode-input-background)}
.palette-workshop-top .air-entity-file-actions summary::after{content:'▾';margin-left:5px}
.palette-workshop-top .air-entity-file-actions:not([open])>.air-entity-file-panel{display:none}
.palette-workshop-top .air-entity-file-panel{position:fixed;z-index:10040;width:min(272px,calc(100vw - 16px));overflow:auto;display:grid;gap:5px;padding:7px;border:1px solid var(--vscode-panel-border);background:var(--vscode-menu-background,var(--vscode-editor-background))}
.palette-workshop-top .air-entity-file-panel>*{min-width:0;max-width:100%}
.palette-workshop-top .air-entity-scroll-controls{display:flex;gap:4px}
.palette-workshop-top .air-entity-scroll-controls input{flex:1;min-width:0}
[data-palette-launch]>:is([data-palette-menu-bar],.viewer-destination-strip){background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background))}
[data-palette-menu-bar]>.viewer-dropdown>summary[data-ikm-action-icon]::before{content:none!important}
[data-palette-menu-bar]>.viewer-dropdown>summary>[data-ikm-action-label]{display:inline!important}
/* The page's section styles box every details and embolden every summary; this menu row stays flat like other viewers. */
[data-palette-menu-bar]>.viewer-dropdown{margin:0;border:0}
[data-palette-menu-bar]>.viewer-dropdown>summary{font-weight:400}
[data-palette-menu-bar]>button:is([data-palette-toolbar-more],[data-toolbar-search]){min-height:24px;padding:2px 6px;font-size:11px}
[data-palette-launch] .ikm-toolbar-bar{position:static;background:none}
[data-palette-launch] button.viewer-destination[data-header-context-options]:enabled:not([aria-disabled=true]){
  position:relative;border:1px solid var(--vscode-contrastBorder,var(--vscode-input-border,var(--vscode-panel-border)))!important
}
[data-palette-launch] .viewer-destination[data-header-context-options]:not([aria-disabled=true])::after{
  content:"";position:absolute;inset-inline-end:2px;inset-block-end:2px;width:4px;height:4px;
  border-inline-end:1px solid currentColor;border-block-end:1px solid currentColor;pointer-events:none
}
.palette-workshop-top :is(button,summary):hover:not(:disabled){background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))}
@media(forced-colors:active){.palette-workshop-top :is(button,summary,select){border-color:ButtonText}.palette-workshop-top :focus-visible{outline-color:Highlight!important}}
body[data-palette-header-size="expanded"] .palette-workshop-top{padding-block:6px}
@media(max-width:760px){[data-palette-header-entities]{flex-basis:100%}
[data-palette-header-entities] .ikemaker-entity-header{flex-wrap:wrap}
[data-palette-header-entities] .ikemaker-entity-strip{flex:1 1 100%}}
`;
}

function install(doc, bridge, sizes, context, mountFileActions, stripHtml, mirroredSlots, reviewButtonHtml) {
  const top = doc.querySelector('.palette-workshop-top');
  const launch = top?.parentElement.querySelector(':scope > .launch-controls');
  const entity = launch?.querySelector('.ikemaker-entity-header');
  const menu = launch?.querySelector('.viewer-dropdown-toolbar');
  if (!entity || !menu) return;
  launch.dataset.paletteLaunch = '';
  menu.dataset.paletteMenuBar = '';
  const commonMenus = ['Project', 'Edit', 'View'].map(name => menu.querySelector('[data-toolbar-menu="' + name + '"]'));
  menu.prepend(...[menu.querySelector('[data-ikm-edit-history]'), menu.querySelector('[data-ikm-history]'), ...commonMenus].filter(Boolean));
  launch.prepend(menu);
  menu.insertAdjacentHTML('afterend', stripHtml);
  for (const original of launch.querySelectorAll('[data-universal-slot]')) {
    if (mirroredSlots.includes(original.dataset.universalSlot)) original.dataset.destinationMirrored = 'true';
  }
  const entityHost = top.querySelector('[data-palette-header-entities]');
  entityHost.append(entity);
  const openWorkshop = top.querySelector('[data-palette-workshop-open]');
  const newDraft = top.querySelector('[data-palette-workshop-new]');
  const restoreWorkshop = top.querySelector('[data-palette-workshop-restore]');
  entity.append(newDraft, openWorkshop, restoreWorkshop);
  entityHost.title = 'Project entity navigation. This Palette Workshop keeps its current file.';
  // Wait for the shared entity client to listen on the original controls.
  queueMicrotask(() => {
    const file = mountFileActions(doc, { scope: 'Project entity', entityHost: '[data-palette-header-entities]', createId: null, openInFileActions: true });
    if (!file || context.kind!=='existing-sff') return;
    const save = doc.getElementById('paletteSaveOwner');
    if (!save) return;
    restoreWorkshop.insertAdjacentHTML('afterend', reviewButtonHtml);
    const directSave = entity.querySelector('[data-palette-workshop-review-save]');
    file.summary.parentElement.dataset.embeddedPaletteSave = '';
    save.textContent = 'Review and save palette draft…';
    save.setAttribute('aria-label',save.textContent);
    save.setAttribute('aria-keyshortcuts','Control+S Meta+S');
    save.hidden = false;
    const availability = doc.createElement('small');
    availability.setAttribute('role','status');
    const syncAvailability = () => {
      availability.hidden = !save.disabled;
      if (availability.textContent!==save.title) availability.textContent=save.title;
      directSave.disabled = save.disabled;
      directSave.title = save.title || 'Review the retained colors for the exact selected embedded palette.';
    };
    const explanation = doc.createElement('small');
    explanation.textContent = 'Save As and Auto Save are unavailable for embedded palettes. Use Export Palette for a separate file.';
    file.panel.prepend(save,availability,explanation);
    doc.addEventListener('ikemaker-toolbar-state-changed',syncAvailability);
    syncAvailability();
    directSave.onclick = () => { if (!directSave.disabled) save.click(); };
    save.addEventListener('click',()=>{ if (file.summary.parentElement.open) file.dismiss(); });
    doc.addEventListener('keydown',event=>{
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
          event.ctrlKey===event.metaKey || event.key.toLowerCase()!=='s' || doc.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (save.disabled) {
        if (!file.summary.parentElement.open) file.summary.click();
        file.summary.focus();
      } else save.click();
    },true);
  });
  openWorkshop.onclick = () => bridge.postMessage({ type: 'paletteWorkshopOpenEntity' });
  newDraft.onclick = () => bridge.postMessage({ type: 'paletteWorkshopNewDraft' });
  restoreWorkshop.onclick = () => bridge.postMessage({ type: 'paletteWorkshopRestoreEntity' });

  const caption = top.querySelector('[data-palette-header-authority]');
  const updateCaption = context => {
    const kind = context.kind === 'existing-sff' ? 'SFF' :
      context.kind === 'scratch' ? 'Palette draft' : 'Source';
    const name = context.name || String(context.filename || '').split(/[\\/]/).pop();
    caption.textContent = name ? kind + ' · ' + name : kind;
    caption.title = context.filename || caption.textContent;
  };
  updateCaption(context);
  if (context.kind === 'scratch') {
    doc.defaultView.addEventListener('message', ({ data }) => {
      if (data?.type !== 'paletteScratchState' || !data.state?.document) return;
      updateCaption({ kind: 'scratch', name: data.state.document.name, filename: data.state.destination?.filename });
    });
  }

  launch.id = 'paletteWorkshopLaunch';
  const size = top.querySelector('select[aria-label="Palette Workshop header size"]');
  const reveal = top.querySelector('[data-palette-header-reveal]');
  const show = visible => {
    if (!visible) {
      if (launch.contains(doc.activeElement)) size.focus();
      for (const menu of launch.querySelectorAll('.viewer-dropdown[open]')) menu.open = false;
    }
    launch.hidden = !visible;
    reveal.setAttribute('aria-expanded', String(visible && size.value === 'hidden'));
    doc.dispatchEvent(new Event('ikemakerPaletteHeaderSize'));
  };
  const setSize = value => {
    size.value = sizes.includes(value) ? value : 'compact';
    doc.body.dataset.paletteHeaderSize = size.value;
    reveal.hidden = size.value !== 'hidden';
    show(size.value !== 'hidden');
  };
  setSize(bridge.getState()?.paletteHeaderSize);
  size.addEventListener('change', () => {
    setSize(size.value);
    bridge.setState({ ...bridge.getState(), paletteHeaderSize: size.value });
  });
  reveal.addEventListener('click', () => show(launch.hidden));
}

function clientScript(context) {
  const serialized = JSON.stringify(context).replace(/</g, '\\u003c');
  const slots = destinations.MIRRORED_SLOTS.concat(['new', 'open']);
  return '(' + install.toString() + ')(document,vscode,' + JSON.stringify(SIZES) + ',' + serialized + ',' +
    mountCompactFileActions.toString() + ',' + JSON.stringify(destinations.html('palettes')) + ',' + JSON.stringify(slots) + ',' + JSON.stringify(REVIEW_BUTTON) + ');' +
    require('./palette_workshop_destinations').clientScript() + destinations.clientScript() +
    (context.kind === 'existing-sff' ? require('./viewer_project_explorer').clientScript(null,{
      rail:'#sections>.palette-desk>details[data-section="embedded"]', required:'data-section',
      guard:'palette', label:'Palette list sidebar view',
      message:require('./palette_workshop_destinations').PROJECT,
      projectionEvent:require('./palette_workshop_destinations').PROJECT_EVENT,
      startOnProjection:true,
      availableSelector:'body:is([data-palette-route="editing"]:not([data-palette-group="management"]),[data-palette-route="layout"]) #sections>.palette-desk>details[data-section="embedded"][open]:not([hidden])'
    }) : '');
}

module.exports = { html, styles, clientScript };
