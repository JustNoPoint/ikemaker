'use strict';

// Color Separation side placement: pixel tools | Master and Scratch | pixel
// preview with Remappen pairs | palette list above CS masks and layers.
// Controls stay inside their owners; only CSS places them. The one node that
// moves is the Remappen dock, between its two existing mounts.
function styles() {
  const on = 'body[data-palette-route="cs"]';
  const edit = on + ' [data-section="live-edit"]';
  return `${on}{--pw-cs-right:180px}
${on} .palette-desk{grid-template-columns:minmax(0,1fr) var(--pw-cs-right)!important;gap:0;align-items:start}
${on} .palette-desk>[data-section="live-edit"]{grid-column:1/-1;grid-row:1;min-width:0}
${on} .palette-desk>[data-section="embedded"]{grid-column:2;grid-row:1;z-index:1;height:auto;max-height:min(340px,45vh);overflow:auto;background:var(--vscode-editor-background)}
${on} .embedded-palette-detail,${on} #openPaletteCatalog{display:none}
${on} .embedded-palette-layout{grid-template-columns:minmax(0,1fr)}
${on} .embedded-palette-row{display:grid;grid-template-columns:34px 34px minmax(0,1fr);gap:4px;width:100%;min-height:0;padding:3px 4px;margin:0;text-align:left}
${on} .embedded-palette-row>:not(.pw-cell){display:none}
${on} .embedded-palette-row>.pw-cell{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${edit} .live-layout.dual-bank-live{grid-template-columns:calc(var(--pw-grid,160px) + 240px) minmax(0,1fr);gap:8px;align-items:start}
${edit} .bank-editor{grid-template-columns:232px calc(var(--pw-grid,160px) + 4px);gap:4px 6px;align-content:start;overflow:visible}
${edit} .bank-editor>*{grid-column:1/-1;min-width:0}
${edit} :is(.bank-pair,.bank-card,.bank-card-content){display:contents}
${edit} .bank-editor>.bank-actions-primary{grid-row:1}
${edit} .bank-editor>.bank-toolbar{grid-row:2}
${edit} #bankImageToolsSlot{grid-column:1;grid-row:3/span 5;align-content:start;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:3px}
${edit} #bankImageToolsSlot>b{grid-column:1/-1}
${edit} #bankImageToolsSlot>button{min-width:0;padding:4px 0;text-align:center}
/* Text fallback can occur in both label modes. Pure graphic toolbars retain six columns. */
${on} #sections#sections [data-section="live-edit"] #bankImageToolsSlot:has(> button[data-tool][data-ikm-art="text"]) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* Tools: two equal columns, full wrapping labels, centered, no ellipsis */
${on} #sections#sections [data-section="live-edit"] #bankImageToolsSlot:has(> button[data-tool][data-ikm-art="text"]) > button[data-tool] {
  grid-column: auto;
  width: auto !important;
  min-width: 0 !important;
  max-width: 100% !important;
  height: auto !important;
  white-space: normal !important;
  overflow-wrap: anywhere;
  word-break: normal;
  text-overflow: clip !important;
  text-align: center;
  justify-content: center;
}

/* Label pseudo-element: allow long names to wrap, stay centered */
${on} #sections#sections [data-section="live-edit"] #bankImageToolsSlot:has(> button[data-tool][data-ikm-art="text"]) > button[data-tool]::before {
  white-space: normal !important;
  overflow-wrap: anywhere;
  text-overflow: clip !important;
  text-align: center;
  max-width: 100%;
  min-width: 0;
}

/* Heading + all non-tool controls keep full-row span in the 2-column grid */
${on} #sections#sections [data-section="live-edit"] #bankImageToolsSlot:has(> button[data-tool][data-ikm-art="text"]) > :not(button[data-tool]) {
  grid-column: 1 / -1;
}
${edit} .bank-editor>.bank-color-editor{grid-column:1;grid-row:8/span 3;display:flex;flex-direction:column;gap:6px;align-self:start}
${edit} [data-bank-card="A"] h4{grid-column:2;grid-row:3}
${edit} [data-bank-card="A"] .bank-grid{grid-column:2;grid-row:4}
${edit} .bank-remap-help{grid-column:2;grid-row:5}
${edit} [data-bank-card="B"] h4{grid-column:2;grid-row:6}
${edit} [data-bank-card="B"] .bank-grid{grid-column:2;grid-row:7}
${edit} .bank-b-options{grid-column:2;grid-row:8}
${edit} .bank-b-save{grid-column:2;grid-row:9}
${edit} :is(#bankRemapPrimarySlot){display:none}
${edit} .bank-remap-help{font-size:11px;margin:0;padding:0;border:0}
${edit} .bank-b-options .muted{flex-basis:auto}
${edit} .bank-grid{width:var(--pw-grid,160px);display:grid;grid-template-columns:repeat(16,minmax(0,1fr));grid-template-rows:repeat(16,minmax(0,1fr));height:var(--pw-grid,160px);gap:0}
${edit} .bank-grid>button{width:100%;min-width:0;min-height:0!important;height:auto;aspect-ratio:1;padding:0;margin:0;font-size:0;line-height:0;box-shadow:inset 0 0 0 .5px var(--vscode-panel-border,#888)}
${edit} .bank-b-options{display:flex;flex-direction:column;align-items:flex-start}
${edit} .bank-b-save{display:flex;flex-direction:column;align-items:stretch}
${edit} .dual-bank-live>.live-preview{position:static}
${edit} #spriteEditorMount{display:flex;flex-direction:column}
${edit} .sprite-editor{display:block}
${edit} .sprite-stage-shell{display:grid;grid-template-columns:minmax(0,1fr) var(--pw-cs-right);column-gap:8px;align-content:start}
${edit} .sprite-stage-shell>*{grid-column:1;min-width:0}
${edit} .sprite-stage-shell>[data-editor-section="masks"]{grid-column:2;grid-row:1/span 6;margin-top:var(--pw-cs-offset,0px);align-self:start}
${edit} .sprite-stage-shell>[data-editor-section="layers"]{grid-column:2;grid-row:1/span 12;margin-top:var(--pw-cs-layers,0px);align-self:start}
${edit} .sprite-stage-shell>:is([data-editor-section="masks"],[data-editor-section="layers"]){margin-left:0}
${on} .palette-desk>[data-section="live-edit"]>.body{padding-left:0;padding-right:0}
${edit} #spriteRemapPrimaryHome{display:block!important;visibility:visible;width:auto;height:auto;position:static;overflow:auto;order:2;max-width:calc(100% - var(--pw-cs-right) - 8px)}
${edit} .pw-cs-proxies{grid-column:1/-1;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:3px;margin-top:4px}
${edit} .pw-cs-proxies>*{min-width:0}
${edit} .pw-cs-proxies>:is(label,button,[data-pw-cs-proxy="brush"]){grid-column:1/-1}
${edit} .pw-cs-proxies label{display:flex;gap:4px;align-items:center}
${edit} .pw-cs-proxies [data-pw-cs-proxy="brush"]{flex:1;min-width:0}
${edit} .pw-cs-proxies [data-pw-cs-proxy="brush-number"]{width:52px}
${edit} .pw-cs-proxies>:is([data-pw-cs-proxy="undo"],[data-pw-cs-proxy="redo"]){grid-column:span 3}
${on} .live-preview:not(.sprite-viewer-expanded) :is(#spriteBrush,#spriteBrushNumber,#spriteContiguous,#spriteUndo,#spriteRedo,#spriteReview,label:has(>#spriteBrush),label:has(>#spriteContiguous)){display:none!important}
@media(max-width:900px){${on} .palette-desk{grid-template-columns:minmax(0,1fr)!important}${on} .palette-desk>[data-section]{grid-column:1;grid-row:auto}${edit} .live-layout.dual-bank-live{grid-template-columns:minmax(0,1fr)}${edit} .dual-bank-live>.live-preview{grid-column:1}${edit} .sprite-stage-shell{grid-template-columns:minmax(0,1fr)}${edit} .sprite-stage-shell>[data-editor-section]{grid-column:1;grid-row:auto;margin-top:0}${edit} #spriteRemapPrimaryHome{max-width:100%}}`;
}

function clientScript() {
  return `
// Color Separation keeps the Remappen pairs under the pixel preview; the other
// routes keep them in their usual slot beside Bank A.
function placeRemapDock(){
  const dock=document.querySelector('#spriteRemapPrimaryDock');if(!dock)return;
  const home=sections.querySelector('#spriteRemapPrimaryHome'),slot=sections.querySelector('#bankRemapPrimarySlot');
  const target=paletteRoute==='cs'?home:slot;
  if(!target||dock.parentElement===target)return;
  target.prepend(dock);
  if(paletteRoute==='cs'){const section=sections.querySelector('[data-body="live-edit"] [data-editor-section="masks"]');if(section)section.open=true}
}
const csPlaceRoute=placePaletteRoute;
// Brush size, contiguous fill, Undo, Redo and Review get proxies in the tool column; the originals stay owned by the sprite editor and are
// only hidden by CSS while a proxy replaces them (not in the expanded viewer, not outside CS). User input on a proxy is forwarded to the
// original; programmatic changes of the originals reach the proxies through instance wrappers of value/checked/disabled (removed on teardown).
let csProxy=null;
function csProxyTeardown(){
  if(!csProxy)return;
  for(const[node,prop]of csProxy.wrapped)delete node[prop];
  csProxy.box.remove();csProxy=null;
}
function csProxySync(){
  if(!csProxy)return;
  const{o,p}=csProxy;
  if(p.brush.value!==o.brush.value)p.brush.value=o.brush.value;
  if(p.number.value!==o.number.value)p.number.value=o.number.value;
  if(p.contiguous.checked!==o.contiguous.checked)p.contiguous.checked=o.contiguous.checked;
  for(const key of['undo','redo','review'])if(p[key].disabled!==o[key].disabled)p[key].disabled=o[key].disabled;
}
function csProxyBuild(slot,o){
  const box=document.createElement('div');box.className='pw-cs-proxies';
  const make=(tag,kind,props)=>{const node=document.createElement(tag);node.dataset.pwCsProxy=kind;Object.assign(node,props);return node};
  const p={brush:make('input','brush',{type:'range',min:'1',max:'64'}),number:make('input','brush-number',{type:'number',min:'1',max:'64'}),contiguous:make('input','contiguous',{type:'checkbox'}),undo:make('button','undo',{textContent:'Undo'}),redo:make('button','redo',{textContent:'Redo'}),review:make('button','review',{textContent:o.review.textContent})};
  p.brush.setAttribute('aria-label','Tool size');p.contiguous.setAttribute('aria-label','Contiguous fill / wand');p.number.setAttribute('aria-label','Tool size (number)');
  const sizeRow=document.createElement('label');sizeRow.append('Tool size ',p.brush);
  const contiguousRow=document.createElement('label');contiguousRow.append(p.contiguous,' Contiguous fill / wand');
  p.undo.title=o.undo.title||'Undo';p.redo.title=o.redo.title||'Redo';
  box.append(sizeRow,p.number,contiguousRow,p.undo,p.redo,p.review);
  const forward=(from,key,event)=>{const target=csProxy?.o[key];if(!target)return;if(from.type==='checkbox')target.checked=from.checked;else target.value=from.value;target.dispatchEvent(new Event(event,{bubbles:true}))};
  p.brush.oninput=()=>forward(p.brush,'brush','input');
  p.number.onchange=()=>forward(p.number,'number','change');
  p.contiguous.onchange=()=>forward(p.contiguous,'contiguous','change');
  for(const key of['undo','redo','review'])p[key].onclick=()=>csProxy?.o[key].click();
  const wrapped=[];
  const watch=(node,prop,proto)=>{const native=Object.getOwnPropertyDescriptor(proto,prop);Object.defineProperty(node,prop,{configurable:true,get(){return native.get.call(this)},set(value){native.set.call(this,value);csProxySync()}});wrapped.push([node,prop])};
  watch(o.brush,'value',HTMLInputElement.prototype);watch(o.number,'value',HTMLInputElement.prototype);watch(o.contiguous,'checked',HTMLInputElement.prototype);
  for(const key of['undo','redo','review'])watch(o[key],'disabled',HTMLButtonElement.prototype);
  slot.append(box);
  csProxy={box,o,p,wrapped};csProxySync();
}
function placeCsProxies(){
  const slot=paletteRoute==='cs'?sections.querySelector('#bankImageToolsSlot'):null;
  const mount=slot?sections.querySelector('#spriteEditorMount'):null;
  const o=mount&&{brush:mount.querySelector('#spriteBrush'),number:mount.querySelector('#spriteBrushNumber'),contiguous:mount.querySelector('#spriteContiguous'),undo:mount.querySelector('#spriteUndo'),redo:mount.querySelector('#spriteRedo'),review:mount.querySelector('#spriteReview')};
  const ready=o&&Object.values(o).every(Boolean);
  if(csProxy&&(!ready||csProxy.box.parentElement!==slot||Object.keys(o).some(key=>o[key]!==csProxy.o[key])))csProxyTeardown();
  if(ready&&!csProxy){
    csProxyBuild(slot,o);
    if(typeof focusPendingSffPaintLayer==='function')focusPendingSffPaintLayer();
  }
}
placePaletteRoute=()=>{csPlaceRoute();placeRemapDock();placeCsProxies()};
new MutationObserver(()=>{if(paletteRoute==='cs')placeRemapDock();placeCsProxies()}).observe(sections,{childList:true,subtree:true});
`;
}

module.exports = { styles, clientScript };
