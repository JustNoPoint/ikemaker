'use strict';

// Saved-design fit for a 1024 x 768 usable page: compact full-height columns
// that scroll on their own, with grids and picker first. Applied last.
function styles() {
  const wide = '@media(min-width:901px){';
  const route = id => 'body[data-palette-route="' + id + '"]';
  const editing = route('editing') + ':not([data-palette-group="management"])';
  const layout = route('layout'), cs = route('cs'), managing = 'body[data-palette-group="management"]';
  const task = 'body:is([data-palette-route="editing"],[data-palette-route="layout"],[data-palette-route="cs"])';
  const workshop = 'body[data-palette-route]';
  const panel = workshop + ' #sections';
  const dropdown = panel + ' select';
  const field = panel + ' :is(textarea,input:not([type=date],[type=file],[type=range],[type=color],[type=checkbox],[type=radio],[type=button],[type=submit],[type=reset]))';
  const column = 'height:var(--pw-column);overflow:auto;min-height:0;scrollbar-gutter:stable';
  return `
/* Use the webview's VS Code theme for native controls even when the system uses a different scheme. */
${workshop}:is(.vscode-dark,.vscode-high-contrast):not(.vscode-high-contrast-light) #sections{color-scheme:dark}
${workshop}:is(.vscode-light,.vscode-high-contrast-light) #sections{color-scheme:light}
${dropdown},${field}{
  box-sizing:border-box;min-width:0;max-width:100%;
  color:var(--vscode-input-foreground,var(--vscode-foreground,CanvasText));
  background:var(--vscode-input-background,var(--vscode-editor-background,Canvas));
  border:1px solid var(--vscode-input-border,var(--vscode-panel-border,GrayText))
}
${dropdown},${dropdown} :is(option,optgroup){
  color:var(--vscode-dropdown-foreground,var(--vscode-input-foreground,var(--vscode-foreground,CanvasText)));
  background:var(--vscode-dropdown-background,var(--vscode-input-background,var(--vscode-editor-background,Canvas)))
}
${dropdown}{border-color:var(--vscode-dropdown-border,var(--vscode-input-border,var(--vscode-panel-border,GrayText)))}
${dropdown}:disabled,${field}:disabled{color:var(--vscode-disabledForeground,var(--vscode-descriptionForeground))}
${dropdown}:hover:not(:disabled),${field}:hover:not(:disabled){
  border-color:var(--vscode-focusBorder,var(--vscode-input-border,var(--vscode-panel-border,GrayText)))
}
${task} #sections .dual-bank-live>.live-preview{background:var(--vscode-editor-background)}
@media(forced-colors:active){
  ${dropdown},${field}{border-color:ButtonText}
  ${panel} :where(button,select,input,textarea,summary):focus-visible{outline-color:Highlight!important}
}
${task}{--pw-column:calc(100vh - 78px);font-size:12px}
${task} #sections :is(button,select,input){font-size:12px}
${task} #sections button{padding:2px 6px;min-height:22px}
${task} .route-bar{margin-bottom:3px;padding:2px 0}
${task} .route-links{margin:2px 0}
${task} .palette-desk>details>summary{padding:2px 4px;font-size:12px}
${task} .palette-desk>details>.body{padding:2px 4px}
${task} .embedded-palette-tools{display:flex;flex-wrap:wrap;gap:3px}
${task} #embeddedPaletteFilter{width:100%}
${task} #embeddedPaletteStatus{margin:2px 0}
${task} .pw-nav-under .nav-row{gap:3px;margin:1px 0}
/* Leave a row of clearance above the fixed status strip on keyboard focus. */
${editing} .dual-bank-live>.live-preview:not([data-catalog-shown]) :is(.pw-nav-under,#spriteEditorMount) :is(button,input,summary,select){scroll-margin-bottom:42px}
${editing} .dual-bank-live>.live-controls :is(button[data-bank="A"],button[data-bank="B"]){scroll-margin-bottom:42px}
${cs} .live-preview>.pw-nav-under{justify-self:stretch;box-sizing:border-box;min-width:0;padding-inline:4px}
${cs} .pw-nav-under .nav-row{display:flex;flex-wrap:wrap;align-items:center}
${cs} .pw-nav-under .nav-row>button{flex:none;width:auto;min-width:28px;white-space:nowrap}
${cs} .pw-nav-under .nav-row>input[type=range]{flex:0 1 clamp(55px,15vw,125px);min-width:55px}
${cs} .pw-nav-under .nav-row>span{min-width:0;max-width:100%;overflow-wrap:anywhere}

${task} .bank-fields{gap:1px 4px}
${task} .bank-fields input{min-height:0;height:20px;padding:0 2px}
/* A/B hold and compare ride beside the sprite only while Editing; every other route keeps them in the tools row. */
.live-ab-dock{display:none}
${editing} .live-ab-dock{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;align-self:start;position:relative;scroll-margin-top:6px}
${editing} .live-ab-dock>.live-ab-hint{flex:0 0 auto;font-weight:600}
${editing} .live-ab-dock>:is(.quick-icon,button,select){flex:0 0 auto}
${editing} .live-ab-dock>.muted{flex:1 1 8rem;min-width:0}
${editing} .live-ab-dock>.muted:empty{display:none}
${editing} .live-preview:has(>.palette-ab-comparison){position:relative;overflow-anchor:none}
${editing} .live-preview.ab-held-sprite> :not(.palette-ab-comparison){pointer-events:none}
/* Preserve the proof hint's occupied space while the comparison temporarily suppresses it. */
${editing} .ab-held-sprite>.muted[role="status"][hidden]{display:block!important;visibility:hidden}
${editing} .ab-held-sprite #spriteViewport canvas{visibility:hidden}
${editing} .palette-desk>[data-section="embedded"] :is(.body,.palette-associated-sprites,#paletteReturnOrigin,.embedded-palette-detail,.embedded-palette-layout){box-sizing:border-box;min-width:0;max-width:100%;overflow-wrap:anywhere}
${editing} .palette-desk>[data-section="embedded"] .palette-associated-sprites>*{min-width:0;max-width:100%}
${editing} .ab-held-sprite>.palette-ab-comparison{position:absolute;left:var(--ab-x);top:var(--ab-y);width:var(--ab-w);height:var(--ab-h);padding:0;z-index:1}
${editing} .ab-held-sprite>.palette-ab-comparison>:not(img){display:none}
${editing} .ab-held-sprite>.palette-ab-comparison img{width:100%;height:100%;max-height:none;margin:0}
${editing} .dual-bank-live>.live-ab-dock:empty{display:none}
@media(min-width:740px) and (max-width:900px){
${editing} .palette-desk{display:grid;grid-template-columns:180px minmax(0,1fr)!important;column-gap:6px;align-content:start}
${editing} .palette-desk>details{min-width:0;max-width:100%}
${editing} .palette-desk>[data-section="embedded"]{grid-column:1;grid-row:1;align-self:start;box-sizing:border-box;max-height:max(220px,calc(100vh - 240px));min-height:0;overflow:auto;scrollbar-gutter:stable}
${editing} .palette-desk>[data-section="live-edit"]{grid-column:2;grid-row:1;min-width:0;height:auto;overflow:visible;scrollbar-gutter:auto}
}
@media(max-width:900px){
${editing} .live-layout.dual-bank-live{display:grid;grid-template-columns:minmax(0,1fr);height:auto;min-height:0}
${editing} .dual-bank-live:has(>.live-ab-dock)>.live-preview{grid-column:1;grid-row:2;min-height:0;max-height:max(240px,calc(100vh - 76px));overflow:auto}
${editing} .dual-bank-live>.live-ab-dock{grid-column:1;grid-row:1}
${editing} .dual-bank-live:has(>.live-ab-dock)>.live-controls{grid-column:1;grid-row:3}
}
${wide}
${editing} .palette-desk{grid-template-columns:180px minmax(0,1fr)!important}
${editing} .palette-desk>details,${editing} .dual-bank-live>.live-controls,${editing} .dual-bank-live>.live-preview{${column}}
${editing} .palette-desk>[data-section="live-edit"]{height:auto;overflow:visible;scrollbar-gutter:auto}
${editing} .palette-desk>[data-section="embedded"]{height:max(280px,var(--desk-fit,calc(100vh - 210px)));box-sizing:border-box}
${editing} .dual-bank-live>:is(.live-controls,.live-preview){border:1px solid var(--vscode-panel-border);border-top:0}
${editing} .palette-desk>[data-section="embedded"] :is(input,select,button){max-width:100%;box-sizing:border-box}
${editing} .bank-editor{overflow:visible}
/* Size the adjacent working columns together. The review rows below remain in document flow. */
${editing} .palette-desk>[data-section="live-edit"] .live-layout.dual-bank-live{height:max(290px,calc(var(--desk-fit,calc(100vh - 210px)) - 36px));min-height:0}
${editing} .live-layout.dual-bank-live{overflow-anchor:none;grid-template-columns:calc(var(--pw-grid,160px) + 244px) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);gap:6px}
${editing} .dual-bank-live>.live-preview{position:static}
${editing} .bank-editor{grid-template-columns:calc(var(--pw-grid,160px) + 6px) minmax(0,1fr);gap:3px 6px}
/* The bank strip spans the grids and the adjacent Editing controls. */
${editing} .bank-editor>.bank-actions-primary{grid-row:1}
${editing} .bank-editor>.bank-toolbar{grid-row:2}
/* Docked row is col2 row1, preview col2 row2, Editing controls span both: nothing overlaps the fixed toolbar rows above. */
${editing} .dual-bank-live>.live-controls{grid-column:1;grid-row:1/span 2;height:100%;box-sizing:border-box}
${editing} .dual-bank-live>.live-ab-dock{grid-column:2;grid-row:1}
${editing} .dual-bank-live>.live-preview{grid-column:2;grid-row:2;height:100%;box-sizing:border-box}
${editing} .dual-bank-live:not(:has(>.live-ab-dock))>.live-preview{grid-row:1/span 2}
${editing} .bank-editor>.bank-pair{grid-row:3}
${editing} .bank-sv{width:calc(100% - 28px);height:110px}
${editing} .bank-hue{height:110px}
${editing} .bank-picker{width:100%}
${editing} .bank-compare{display:flex;gap:8px;height:auto}
${editing} #spriteViewport{height:calc(var(--pw-column) - 190px);min-height:240px}
/* The existing AIR animation preview, moved under the sprite editor in Editing: compact, in the column's own scroll. */
${editing} .pw-air-slot{margin-top:8px;padding-top:4px;border-top:1px solid var(--vscode-panel-border)}
${editing} .pw-air-slot h3{margin:2px 0;font-size:12px}
${editing} .pw-air-slot .palette-animation-layout{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:start}
${editing} .pw-air-slot .palette-animation-stage img{display:block;max-width:160px;max-height:200px;image-rendering:pixelated}
${editing} .pw-air-slot .palette-animation-controls{min-width:0}
${editing} .pw-air-slot .palette-animation-controls select{max-width:100%}
${layout} #sections{grid-template-columns:calc(180px + var(--pw-grid,160px) + 40px) minmax(0,1fr)}
/* Palette list | table area (master candidate above Scratch) scroll on their own; the list stays in view. */
${layout} #sections>.palette-desk{grid-template-columns:180px minmax(0,1fr)!important;align-content:start;height:var(--pw-column);overflow:auto;scrollbar-gutter:stable}
${layout} .palette-desk>[data-section="embedded"]{grid-column:1;grid-row:1/span 2;align-self:start;position:sticky;top:0;height:var(--pw-column);overflow:auto;min-height:0;scrollbar-gutter:stable}
${layout} .palette-desk>[data-section="live-edit"]{height:auto;overflow:visible}
${layout} #sections>.workflow-panel{${column}}
${layout} [data-body="topology-layout"]{grid-template-columns:minmax(0,250px) minmax(0,1fr);gap:0 6px}
${layout} [data-body="topology-layout"]>.layout-compare{position:sticky;top:0;align-self:start}
${layout} .layout-compare canvas{display:block;max-width:100%;max-height:220px;width:auto;height:220px}
${layout} [data-body="topology-layout"] fieldset{min-width:0;margin:3px 0;padding:3px}
${layout} .bank-actions-primary{display:none}
/* One shared right column (list, masks, layers). The tool and preview columns keep their own scrollers; the list is kept level with the preview scroll by the route script, so masks never slide under it. */
${cs} .palette-desk{grid-template-columns:minmax(0,1fr) calc(var(--pw-cs-right,180px) + var(--pw-cs-sb,0px))!important;overflow:clip}
${cs} .palette-desk>[data-section="embedded"]{grid-column:2;margin-right:var(--pw-cs-sb,0px)}
${cs} .palette-desk>[data-section="live-edit"]{height:var(--pw-column);overflow:hidden}
${cs} [data-section="live-edit"] .live-layout.dual-bank-live{grid-template-columns:calc(var(--pw-grid,160px) + 202px) minmax(0,1fr);gap:6px}
${cs} [data-section="live-edit"] .bank-editor{grid-template-columns:186px calc(var(--pw-grid,160px) + 4px)}
${cs} .dual-bank-live>.live-controls,${cs} .dual-bank-live>.live-preview{${column}}
${cs} [data-section="live-edit"] #bankImageToolsSlot{grid-row:1/span 5}
${cs} [data-section="live-edit"] .bank-editor>.bank-color-editor{grid-row:6/span 4}
${cs} [data-section="live-edit"] [data-bank-card="A"] h4{grid-row:1}
${cs} [data-section="live-edit"] [data-bank-card="A"] .bank-grid{grid-row:2}
${cs} [data-section="live-edit"] .bank-remap-help{grid-row:3}
${cs} [data-section="live-edit"] [data-bank-card="B"] h4{grid-row:4}
${cs} [data-section="live-edit"] [data-bank-card="B"] .bank-grid{grid-row:5}
${cs} [data-section="live-edit"] .bank-b-options{grid-row:6}
${cs} [data-section="live-edit"] .bank-b-save{grid-row:7}
${cs} [data-section="live-edit"] .bank-editor>:is(.bank-actions-primary,.bank-toolbar){grid-row:auto}
${cs} .bank-sv{width:150px;height:100px}
${cs} .bank-hue{height:100px}
${cs} .sprite-stage-shell{grid-template-columns:minmax(0,1fr) var(--pw-cs-right,180px);column-gap:6px}
${cs} #spriteViewport{height:340px}
${cs} .sprite-stage-shell>[data-editor-section="masks"]{margin-top:var(--pw-cs-offset,0px)}
${cs} #spriteRemapPrimaryHome{max-width:calc(100% - var(--pw-cs-right,180px) - 6px)}
${managing} #sections{grid-template-columns:220px minmax(0,1fr)}
${managing} .palette-desk>details,${managing} .management-area{${column}}
${managing} .route-links{display:none}
}
.management-heading{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between}.management-heading h3{margin:2px 0}`;
}

function clientScript() {
  return `
// The sprite, palette and index steppers sit under the preview on task routes.
function placePreviewSteppers(){
  const live=sections.querySelector('[data-body="live-edit"]');if(!live?.querySelector)return;
  const preview=live.querySelector('.live-preview'),controls=live.querySelector('.live-controls');if(!preview||!controls)return;
  if(paletteRoute!=='editing'&&paletteRoute!=='cs')return;
  const rows=[...controls.querySelectorAll(':scope > .nav-row')];if(!rows.length)return;
  let box=preview.querySelector(':scope > .pw-nav-under');
  if(!box){box=document.createElement('div');box.className='pw-nav-under';(preview.querySelector(':scope > [data-sprite-proof-hint]')||preview.querySelector('#spriteEditorMount'))?.before(box)}
  box.append(...rows);
}
const fitPlaceRoute=placePaletteRoute;
// Editing shows the AIR animation preview (the existing section with its existing handlers) under the sprite editor in the
// preview column, so the list stays for palette selection. The list render appends a fresh section every time: it replaces the
// moved copy, so ids never repeat. Other routes and Palette Management keep it in the list.
// The editor can rebuild the preview column, dropping the slot: the section is kept by reference and re-attached, never recreated.
let airKept=null;
function placeAirPreview(){
  const host=sections.querySelector('[data-body="embedded"]'),preview=sections.querySelector('[data-section="live-edit"] .live-preview');
  const wanted=!!preview&&paletteRoute==='editing'&&document.body.dataset.paletteGroup!=='management';
  const slot=preview?.querySelector(':scope > .pw-air-slot')||null,moved=slot?.querySelector(':scope > .palette-animation-preview')||null;
  let fresh=host?.querySelector(':scope > .palette-animation-preview')||null;
  const current=document.querySelector('.palette-animation-preview');
  if(current)airKept=current;
  else if(airKept&&host&&!host.querySelector(':scope > .blocked')&&host.querySelector('.embedded-palette-tools'))fresh=airKept;
  else if(!host||host.querySelector(':scope > .blocked'))airKept=null;
  if(wanted){
    if(fresh){const target=slot||Object.assign(document.createElement('div'),{className:'pw-air-slot'});if(!slot)preview.append(target);if(!target.contains(fresh))target.replaceChildren(fresh)}
    else if(moved&&host?.querySelector(':scope > .blocked'))slot.replaceChildren();
    return;
  }
  if(moved){if(host&&!fresh)host.append(moved);else moved.remove()}
  for(const stale of document.querySelectorAll('.pw-air-slot'))if(!stale.children.length)stale.remove();
}
const airRender=renderPaletteAnimationPreview;
renderPaletteAnimationPreview=(host,selected)=>{airRender(host,selected);placeAirPreview()};
placePaletteRoute=()=>{fitPlaceRoute();placePreviewSteppers();placeAirPreview()};
new MutationObserver(()=>{placePreviewSteppers();placeAirPreview()}).observe(sections,{childList:true,subtree:true});
`;
}

module.exports = { styles, clientScript };
