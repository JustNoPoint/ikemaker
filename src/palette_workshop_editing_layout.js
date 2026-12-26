'use strict';

// Editing pairs the compact bank grids with their existing color and save controls.
const GRID_SIZES = Object.freeze([160, 200, 256, 320]);

function styles() {
  const on = 'body[data-palette-route="editing"]:not([data-palette-group="management"])';
  return `.pw-cell,.pw-list-head{display:none}.pw-grid-size[hidden]{display:none}
${on} .palette-desk{grid-template-columns:minmax(180px,220px) minmax(0,1fr)!important;gap:6px;align-items:start}
${on} .palette-desk>details>summary{padding:4px 6px}
${on} .pw-list-head{display:grid;grid-template-columns:48px 48px minmax(0,1fr);gap:4px;padding:2px 6px;font-weight:600;border-bottom:1px solid var(--vscode-panel-border)}
${on} .embedded-palette-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
${on} #embeddedPaletteFilter{flex:1 1 120px;min-width:0}
${on} #embeddedPaletteGroup{flex:0 0 auto;width:auto;max-width:100%}
${on} :is(.embedded-palette-tools,.pw-marks,.palette-animation-controls,.sprite-editor-bar,.sprite-color-row,.bank-toolbar,.bank-actions)>button{
  flex:0 0 auto;width:auto;max-width:100%;padding:3px 6px;min-height:25px
}
${on} .live-preview :is(.nav-row,.sprite-editor-bar){display:flex;flex-wrap:wrap;align-items:center;gap:4px}
${on} .live-preview .nav-row{justify-content:flex-start}
/* One width for the steppers, whatever their labels say, so the sliders stay under the pointer. */
${on} .live-preview>.pw-nav-under{width:336px;max-width:100%}
${on} .live-preview .nav-row>button[data-ikm-action-icon]{
  flex:0 0 auto;width:auto;min-width:28px;min-height:25px;white-space:nowrap
}
${on} .live-preview .pw-nav-under{align-self:stretch;min-width:0;padding-inline:4px}
${on} .live-preview :is(.nav-row,.sprite-editor-bar)>input[type=range]{flex:0 1 clamp(65px,18vw,145px);min-width:55px}
.pw-unselected-colors{display:inline-block;box-sizing:border-box;max-width:100%;min-width:0;margin:0;border:0}
.pw-unselected-colors>summary{box-sizing:border-box;cursor:pointer;padding:3px 6px;border:1px solid var(--vscode-panel-border);border-radius:3px;line-height:17px;min-height:25px;background:var(--vscode-button-secondaryBackground,var(--vscode-editor-background));color:var(--vscode-button-secondaryForeground,var(--vscode-foreground))}
.pw-unselected-colors>summary[data-active=true]{border-color:var(--vscode-focusBorder);font-weight:600}
.pw-unselected-colors>div{padding:4px 6px;display:flex;flex-wrap:wrap;gap:4px 10px}
.pw-unselected-colors label{display:inline-flex;align-items:center;gap:4px;max-width:100%}
${on} .embedded-palette-list{display:block;max-height:340px;overflow:auto}
${on} .embedded-palette-row{display:grid;grid-template-columns:48px 48px minmax(0,1fr);gap:4px;width:100%;min-height:0;padding:3px 6px;margin:0;text-align:left;align-items:center}
${on} .embedded-palette-row>:not(.pw-cell){display:none}
${on} .pw-cell{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${on} :is(#embeddedPaletteTitle,#embeddedPaletteTable){display:none!important}
${on} #embeddedPaletteSprite{display:none}
${on} .live-layout.dual-bank-live{grid-template-columns:calc(var(--pw-grid,160px) + 250px) minmax(260px,1fr);gap:8px}
${on} .bank-editor{grid-template-columns:calc(var(--pw-grid,160px) + 6px) minmax(0,1fr);gap:5px 8px;align-content:start}
${on} .bank-editor>*{grid-column:1/-1;min-width:0}
${on} .bank-editor>.bank-actions-primary{grid-row:1}
${on} .bank-editor>.bank-toolbar{grid-row:2}
${on} .bank-editor>.bank-pair{grid-column:1;grid-row:3;align-content:start}
${on} .bank-editor>.pw-edit-bank-side{grid-column:2;grid-row:3;align-self:start;display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
${on} .pw-edit-bank-side>.bank-color-editor{display:flex;flex-direction:column;gap:6px}
${on} .bank-editor>.bank-working-color-actions{display:none}
${on} .bank-editor .bank-card{padding:2px;overflow:visible}
${on} .bank-editor .bank-card-content{display:block}
${on} .bank-editor .bank-grid{width:var(--pw-grid,160px);max-width:none;display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:0;grid-template-rows:repeat(16,minmax(0,1fr));height:var(--pw-grid,160px)}
${on} .bank-editor .bank-grid>button{width:100%;min-width:0;min-height:0!important;height:auto;aspect-ratio:1;padding:0;margin:0;font-size:0;line-height:0;box-shadow:inset 0 0 0 .5px var(--vscode-panel-border,#888)}
${on} :is(.bank-remap-slot,.bank-remap-help,#bankPlacement){display:none!important}
${on} .bank-b-options label,${on} .bank-b-options .muted{display:none}
${on} .bank-b-options{margin-top:3px;gap:3px}
${on} .bank-b-save{display:flex;flex-direction:column;align-items:stretch}
${on} .bank-b-save input{box-sizing:border-box}
${on} .bank-picker{padding:0}
${on} .bank-fields{width:100%}
body:is([data-palette-route="layout"],[data-palette-group="management"]) .embedded-palette-row{display:grid;grid-template-columns:34px 34px minmax(0,1fr);gap:4px;width:100%;min-height:0;padding:3px 4px;margin:0;text-align:left}
body:is([data-palette-route="layout"],[data-palette-group="management"]) .embedded-palette-row>:not(.pw-cell){display:none}
body:is([data-palette-route="layout"],[data-palette-group="management"]) .pw-cell{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
body[data-palette-group="management"] #sections{display:grid;grid-template-columns:220px minmax(0,1fr);grid-auto-flow:row dense;gap:0 8px;align-items:start}
body[data-palette-group="management"] #sections>*{grid-column:1/-1;min-width:0}
body[data-palette-group="management"] #sections>.palette-desk{grid-column:1}
body[data-palette-group="management"] #sections>.management-area{grid-column:2}
body[data-palette-group="management"] .embedded-palette-detail{display:none}
body[data-palette-group="management"] .embedded-palette-layout{grid-template-columns:minmax(0,1fr)}
@media(max-width:900px){body[data-palette-group="management"] #sections>:is(.palette-desk,.management-area){grid-column:1/-1}${on} .palette-desk,${on} .live-layout.dual-bank-live{grid-template-columns:minmax(0,1fr)!important}${on} .dual-bank-live>:is(.live-preview,.live-controls){grid-column:1;position:static}}`;
}

function clientScript() {
  return `
function labelPalettePanelButton(button, icon, label, tooltip = label, visibleLabel = label) {
  if (!button) return;
  let caption = button.querySelector('[data-ikm-action-label]');
  if (!caption) {
    caption = document.createElement('span');
    caption.dataset.ikmActionLabel = '';
    button.replaceChildren(caption);
  }
  caption.textContent = visibleLabel;
  button.dataset.ikmActionIcon = icon;
  button.setAttribute('aria-label', label);
  button.title = tooltip;
}
function labelPalettePreviewNavigation() {
  const nav = sections.querySelector('[data-body="live-edit"]');
  for (const [id, icon, label] of [
    ['spriteBack','◀','Previous physical sprite'], ['spriteNext','▶','Next physical sprite'],
    ['paletteBack','◀','Previous embedded palette'], ['paletteNext','▶','Next embedded palette'],
    ['indexBack','◀','Previous color index'], ['indexNext','▶','Next color index']
  ]) {
    const button = nav?.querySelector('#' + id);
    labelPalettePanelButton(button, icon, label, button?.title || label, icon==='◀'?'Previous':'Next');
  }
}
const editingNavigationRender=renderLive;
renderLive=(...args)=>{const result=editingNavigationRender(...args);labelPalettePreviewNavigation();return result};
const paletteGridSizes=${JSON.stringify(GRID_SIZES)};
function placePaletteGridSize(){
  const bar=sections.querySelector(':scope > .route-bar');if(!bar)return;
  let label=bar.querySelector('.pw-grid-size');
  if(!label){label=document.createElement('label');label.className='pw-grid-size';const caption=document.createElement('span');caption.className='pw-caption';caption.textContent='Grid size';const select=document.createElement('select');select.id='paletteGridSize';select.setAttribute('aria-label','Grid size');select.title='Grid size';label.append(caption);
    for(const size of paletteGridSizes){const option=document.createElement('option');option.value=String(size);option.textContent=size+' px';select.append(option)}
    const retained=vscode.getState()?.paletteGridSize;
    const hostSize=paletteGridSizes.includes(data.paletteGridSize)?data.paletteGridSize:null;
    select.value=String(paletteGridSizes.includes(retained)?retained:hostSize??paletteGridSizes[0]);
    select.onchange=()=>{
      const size=Number(select.value);if(!paletteGridSizes.includes(size))return;
      vscode.setState({...vscode.getState(),paletteGridSize:size});
      document.body.style.setProperty('--pw-grid',size+'px');
      if(hostSize!==null)vscode.postMessage({type:'paletteGridSizeChanged',size});
    };
    label.append(select);bar.querySelector('.pw-right').prepend(label);document.body.style.setProperty('--pw-grid',select.value+'px')}
  label.hidden=!['editing','layout','cs'].includes(paletteRoute);
  paletteToolbarStop(bar);
}
function placePaletteListHead(){
  // The heading goes directly above the list's layout wrapper, so that is the place to look: one heading, never a second.
  const list=sections.querySelector('#embeddedPaletteList'),layout=list?.parentElement;if(!list||!layout)return;
  const host=layout.parentElement,existing=[...(host?.querySelectorAll('.pw-list-head')||[])],keep=layout.previousElementSibling?.classList.contains('pw-list-head')?layout.previousElementSibling:null;
  for(const extra of existing)if(extra!==keep)extra.remove();
  if(keep)return;
  const head=document.createElement('div');head.className='pw-list-head';head.setAttribute('aria-hidden','true');
  for(const text of ['Group','Index','Name']){const cell=document.createElement('span');cell.textContent=text;head.append(cell)}
  layout.before(head);
}
const editingBankHomes=new WeakMap();
function placeEditingBankSide(bank,editing){
  const side=bank.querySelector(':scope > .pw-edit-bank-side');
  if(!editing&&side){
    for(const {node,parent,next} of editingBankHomes.get(side).slice().reverse())parent.insertBefore(node,next?.parentNode===parent?next:null);
    side.remove();
  }
  if(!editing||side)return;
  const nodes=[
    bank.querySelector(':scope > .bank-color-editor'),
    ...['#undoBank','#redoBank','#undoBankB','#redoBankB'].map(id=>bank.querySelector(id)),
    bank.querySelector(':scope > [aria-label="Swatch selection tools"]'),
    bank.querySelector('[data-bank-card="B"] .bank-b-save')
  ];
  if(nodes.some(node=>!node))return;
  const column=document.createElement('div');
  column.className='pw-edit-bank-side';
  editingBankHomes.set(column,nodes.map(node=>({node,parent:node.parentNode,next:node.nextSibling})));
  // Undo for each bank sits right under the color editor.
  const undo=document.createElement('div');undo.className='pw-edit-undo';undo.append(...nodes.slice(1,5));column.append(nodes[0],undo,...nodes.slice(5));
  bank.append(column);
}
// Keep the original DOM order outside Editing, including in Palette Management.
function placeEditingBankOrder(){
  const bank=sections.querySelector('[data-section="live-edit"] .bank-editor');if(!bank)return;
  const initial=[...bank.children];
  if(initial.every(child=>child.dataset.pwOrder===undefined))initial.forEach((child,at)=>{child.dataset.pwOrder=String(at)});
  const editing=paletteRoute==='editing'&&document.body.dataset.paletteGroup!=='management';
  placeEditingBankSide(bank,editing);
  const kids=[...bank.children];
  const original=child=>child.dataset.pwOrder===undefined?1000:Number(child.dataset.pwOrder);
  const rank=child=>!editing?original(child):child.classList.contains('bank-actions-primary')?0:child.classList.contains('bank-toolbar')?1:child.classList.contains('bank-pair')?2:child.classList.contains('pw-edit-bank-side')?3:10+original(child);
  const wanted=[...kids].sort((a,b)=>rank(a)-rank(b));
  if(wanted.some((child,at)=>child!==kids[at]))bank.append(...wanted);
}
new MutationObserver(placeEditingBankOrder).observe(sections,{childList:true,subtree:true});
const gridSizePlaceRoute=placePaletteRoute;
placePaletteRoute=()=>{gridSizePlaceRoute();placePaletteGridSize();placePaletteListHead();placeEditingBankOrder()};
const listHeadRender=renderEmbeddedPalettes;
renderEmbeddedPalettes=(...args)=>{
  const result=listHeadRender(...args);
  placePaletteListHead();
  labelPalettePanelButton(sections.querySelector('#openPaletteCatalog'),'▤','Open full list & thumbnails…',
    'Open full list & thumbnails…','List & thumbnails…');
  return result;
};
`;
}

module.exports = { GRID_SIZES, styles, clientScript };
