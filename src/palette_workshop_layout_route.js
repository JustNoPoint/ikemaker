'use strict';

// Palette Layout: list | Current and Scratch | slot arrangement | Current and
// Candidate comparison. The candidate is the retained migration draft; output
// and adoption stay with the existing reviewed migration controls.

// What the draft mapping does to one indexed sprite plane.
function layoutImpact(oldToNew, plane) {
  const used = new Set(plane);
  let movedSlots = 0, movedPixels = 0, unmappedPixels = 0;
  const movedUsed = [];
  for (let index = 0; index < oldToNew.length; index++) {
    if (Number.isInteger(oldToNew[index]) && oldToNew[index] !== index) movedSlots++;
  }
  for (const value of plane) {
    if (!Number.isInteger(oldToNew[value])) unmappedPixels++;
    else if (oldToNew[value] !== value) movedPixels++;
  }
  for (const index of used) if (Number.isInteger(oldToNew[index]) && oldToNew[index] !== index) movedUsed.push(index);
  return { movedSlots, movedPixels, unmappedPixels, usedIndexes: used.size, movedUsed: movedUsed.sort((a, b) => a - b) };
}

function styles() {
  const on = 'body[data-palette-route="layout"]';
  // The shared Icons / Named button rule (icons_flat.js) sets a height and padding that make these small cells wider and taller than
  // their column, so each covered its neighbors. A color cell is no toolbar button: it is exactly as large as its place in the grid.
  const cells = 'html:not(#ikm-a):not(#ikm-b):not(#ikm-c) ' + on + ' .layout-master-dock :is(.topology-grid,.dual-palette-grid)';
  return `${require('./palette_workshop_index_drag').styles()}
.layout-compare canvas{image-rendering:pixelated;width:100%;max-width:260px;height:auto;background:repeating-conic-gradient(#8884 0 25%,transparent 0 50%) 0 0/12px 12px}.layout-compare figure{margin:0 0 6px}.layout-compare{min-width:0}.layout-focus{display:flex;flex-wrap:wrap;gap:2px 12px;margin:2px 0 4px}.layout-focus label{display:flex;gap:4px;align-items:center}.layout-focus p{flex-basis:100%;margin:0}.layout-pending{flex-basis:100%;margin:2px 0;border-left:3px solid var(--vscode-editorWarning-foreground,#c90);padding:2px 6px}
${on} #sections{display:grid;grid-template-columns:minmax(360px,420px) minmax(0,1fr);gap:0 8px;align-items:start}
${on} #sections>*{grid-column:1/-1;min-width:0}
${on} #sections{grid-auto-flow:row dense}
${on} #sections>.palette-desk{grid-column:1;grid-template-columns:minmax(160px,190px) minmax(0,1fr)!important;gap:6px;align-items:start}
${on} #sections>.workflow-panel{grid-column:2}
${on} .palette-desk .dual-bank-live{grid-template-columns:minmax(0,1fr)}
${on} .palette-desk :is(.live-preview,.live-controls>:not(.bank-editor),#groupedPaletteVariations,.bank-color-editor,.bank-working-color-actions,.bank-remap-slot,.bank-remap-help,#bankImageToolsSlot,.embedded-palette-detail){display:none!important}
${on} .palette-desk .bank-editor~*,${on} .palette-desk .live-layout~*{display:none!important}
${on} .palette-desk .bank-card-content{display:block}
${on} .palette-desk .bank-editor>.bank-pair{order:-1}
${on} [data-body="topology-layout"]>.family-status:first-child{grid-row:1}
${on} [data-body="topology-layout"]>#layoutGrid{grid-row:2}
${on} [data-body="topology-layout"] .topology-grid{grid-template-columns:repeat(16,minmax(0,1fr));gap:0;max-width:calc(var(--pw-grid,160px)*1.6)}
${on} [data-body="topology-layout"] .topology-grid>button{min-width:0;min-height:0!important;width:100%;aspect-ratio:1;padding:0;margin:0}
${on} .palette-desk .bank-grid{width:var(--pw-grid,160px);max-width:100%;display:grid;grid-template-columns:repeat(16,minmax(0,1fr));grid-template-rows:repeat(16,minmax(0,1fr));height:var(--pw-grid,160px);gap:0}
${on} .palette-desk .bank-grid>button{width:100%;min-width:0;min-height:0!important;height:auto;aspect-ratio:1;padding:0;margin:0;font-size:0;line-height:0;box-shadow:inset 0 0 0 .5px var(--vscode-panel-border,#888)}
${on} .palette-desk .bank-b-save{display:flex;flex-direction:column;align-items:stretch}
${on} .palette-desk .embedded-palette-layout{grid-template-columns:minmax(0,1fr)}
${on} [data-body="topology-layout"]{display:grid;grid-template-columns:minmax(0,1fr) minmax(180px,280px);gap:0 8px;align-content:start}
${on} [data-body="topology-layout"]>*{grid-column:1;min-width:0}
${on} [data-body="topology-layout"]>.layout-compare{grid-column:2;grid-row:1/span 12}
.layout-master-dock[hidden]{display:none}.layout-master-dock h4{margin:2px 0}
${on} .palette-desk>.layout-master-dock{grid-column:2;grid-row:1;min-width:0;padding:2px 4px;background:var(--vscode-sideBar-background)}
${on} .palette-desk>[data-section="live-edit"]{grid-column:2;grid-row:2}
${on} .layout-master-dock .topology-grid{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:0;width:var(--pw-grid,160px);max-width:100%}
${on} .layout-master-dock :is(.topology-grid,.dual-palette-grid)>button{min-width:0;min-height:0!important;width:100%;aspect-ratio:1;padding:0;margin:0}
${on} .layout-master-dock .dual-palette-layout{grid-template-columns:minmax(0,1fr);gap:4px;margin:2px 0}
${on} .layout-master-dock .dual-palette-panel{padding:2px 4px}
${on} .layout-master-dock .dual-palette-grid{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:0;width:var(--pw-grid,160px);max-width:100%}
${cells}{width:round(down,min(var(--pw-grid,160px),100%),16px)}
${cells}>button{box-sizing:border-box;min-width:0!important;min-height:0!important;padding:0!important}
${cells}>button.locked::after{inset:0;display:grid;place-items:center;font-size:clamp(5.5px,calc(var(--pw-grid,160px)/28),12px)}
${on} .layout-master-dock .dual-palette-next{justify-content:flex-start;margin-top:2px}
@media(max-width:1000px){${on} #sections>:is(.palette-desk,.workflow-panel){grid-column:1/-1}${on} [data-body="topology-layout"]{grid-template-columns:minmax(0,1fr)}${on} [data-body="topology-layout"]>.layout-compare{grid-column:1;grid-row:auto}}`;
}

function clientScript() {
  return `
const paletteLayoutImpact=${layoutImpact.toString().replace(/^function layoutImpact/, 'function')};
function drawLayoutPlane(canvas,plane,width,height,color,focus){
  canvas.width=width;canvas.height=height;const context=canvas.getContext('2d'),image=context.createImageData(width,height);
  // Preview only, same rule as the sprite editor: with a selection, a pixel whose SOURCE index is not selected is darkened or lightened.
  const mode=focus&&focus.selected.size?focus.mode:'',shade=mode==='dim'?0.22:1,lift=mode==='lighten'?0.62:0;
  for(let at=0;at<width*height;at++){
    const index=plane[at],rgba=index?color(index):null;if(!rgba)continue;
    if(mode&&!focus.selected.has(index)){for(let channel=0;channel<3;channel++)image.data[at*4+channel]=Math.round(rgba[channel]*shade+(255-rgba[channel])*lift);image.data[at*4+3]=rgba[3]}
    else image.data.set(rgba,at*4);
  }
  context.putImageData(image,0,0);
}
function renderLayoutCompare(){
  const host=sections.querySelector('[data-body="topology-layout"]');if(!host)return;
  host.querySelector(':scope > .layout-compare')?.remove();
  const snapshot=migration?.snapshot;
  // Shared button tones would hide the candidate colors in the master grid.
  host.querySelectorAll('#layoutGrid button').forEach((cell,at)=>{const rgba=snapshot?.plan?.slots?.[at]?.rgba;if(rgba)cell.style.setProperty('background','rgba('+rgba.slice(0,3).concat(rgba[3]/255).join(',')+')','important')});
  const box=document.createElement('section');box.className='layout-compare';box.setAttribute('aria-label','Current and candidate comparison');
  const say=text=>{const line=document.createElement('p');line.className='muted';line.textContent=text;box.append(line);return line};
  const heading=document.createElement('h4');heading.textContent='Sprite-index mapping';box.append(heading);host.append(box);
  const sprite=live?.sprite,width=Number(sprite?.width)||0,height=Number(sprite?.height)||0;
  if(!snapshot)return say('Start a layout to compare the current sprite with the candidate.');
  if(snapshot.authority?.kind==='standalone-indexed-png-family')return say('This layout uses an indexed PNG family. Review its copies with Create reviewed copies.');
  if(!live?.indexPlane||!width||!height)return say('Select an indexed sprite to compare it with the candidate.');
  const plane=Uint8Array.from(atob(live.indexPlane),char=>char.charCodeAt(0));
  if(plane.length!==width*height)return say('This sprite has no matching indexed pixel data to compare.');
  const oldToNew=snapshot.mapping?.oldToNew||[],slots=snapshot.plan?.slots||[],current=live.colors||[];
  const pictures=[['Current',index=>current[index]],['Candidate',index=>Number.isInteger(oldToNew[index])?slots[oldToNew[index]]?.rgba:[255,0,255,255]]];
  // Darken / Lighten unselected: the existing Palette Editing toggles (shared state, mutually exclusive, preview only) reached from Layout.
  // The selection is the layout grid's selected source indexes, so the same sprite pixels stay bright in Current and in Candidate.
  const chosen=new Set((session.migration?.selectedSourceIndexes||[]).map(Number)),drawn=[];
  const focusMode=()=>{try{return dualBankUi.focusSelection?'dim':dualBankUi.lightenSelection?'lighten':''}catch{return ''}};
  const controls=document.createElement('div');controls.className='layout-focus';
  const toggles=[['focusSelectedColors','Darken unselected sprite colors','Darken every sprite color except the selected master-layout slots. This changes only the preview.'],['lightenSelectedColors','Lighten unselected sprite colors','Lighten every sprite color except the selected master-layout slots. This changes only the preview.']];
  const status=document.createElement('p');status.className='muted';status.setAttribute('role','status');status.dataset.layoutFocusStatus='true';
  const inputs=toggles.map(([id,text,title])=>{const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.dataset.layoutFocus=id;label.title=title;label.append(input,' '+text);controls.append(label);return[id,input]});
  const paint=()=>{
    const mode=focusMode();
    for(const[id,input]of inputs)input.checked=mode===(id==='focusSelectedColors'?'dim':'lighten');
    for(const[canvas,color]of drawn)drawLayoutPlane(canvas,plane,width,height,color,{selected:chosen,mode});
    status.textContent=!mode?'':chosen.size?'Preview only: '+chosen.size+' selected slot(s) keep their color; other sprite colors are '+(mode==='dim'?'darkened':'lightened')+'.':'Select slots in the master layout to highlight them; nothing is shaded until then.';
  };
  for(const[id,input]of inputs)input.onchange=()=>{const existing=document.getElementById(id);if(existing){if(existing.checked!==input.checked)existing.click()}else{try{dualBankUi.focusSelection=id==='focusSelectedColors'&&input.checked;dualBankUi.lightenSelection=id==='lightenSelectedColors'&&input.checked}catch{}}paint()};
  controls.append(status);box.append(controls);
  for(const[label,color]of pictures){const figure=document.createElement('figure'),caption=document.createElement('figcaption'),canvas=document.createElement('canvas');caption.textContent=label;canvas.dataset.layoutPicture=label.toLowerCase();canvas.setAttribute('aria-label',label+' sprite '+sprite.group+','+sprite.number);drawn.push([canvas,color]);figure.append(caption,canvas);box.append(figure)}
  paint();
  const impact=paletteLayoutImpact(oldToNew,plane);
  say('Sprite '+sprite.group+','+sprite.number+': '+impact.movedSlots+' slot(s) move; '+impact.movedUsed.length+' of '+impact.usedIndexes+' used index(es) change number across '+impact.movedPixels+' pixel(s).').dataset.layoutImpact='true';
  if(impact.unmappedPixels)say(impact.unmappedPixels+' pixel(s) use an index with no destination (shown magenta).').className='blocked';
  say('This preview covers the selected sprite only. The reviewed output step checks every affected sprite.');
  const actions=document.createElement('div');actions.className='actions';
  const output=host.querySelector('#layoutOutput');
  if(output){const review=document.createElement('button');review.type='button';review.dataset.layoutReview='true';review.textContent='Review affected sprites…';review.onclick=()=>output.click();review.disabled=output.disabled;review.title=output.title;actions.append(review);const checkpoint=host.querySelector('#layoutCheckpoint');if(output.disabled&&checkpoint){const save=document.createElement('button');save.type='button';save.dataset.layoutSave='true';save.textContent='Save reviewed layout';save.onclick=()=>checkpoint.click();actions.append(save)}}
  const back=document.createElement('button');back.type='button';back.textContent='Return to Palette Editing';back.onclick=()=>setPaletteRoute('editing');actions.append(back);box.append(actions);
}
function paletteLayoutPending(){
  // The first render happens before the bank editor state is declared.
  let map;try{map=dualBankUi?.bankBIndexMap}catch{}
  const parts=[],bank=Array.isArray(map)?map.filter((value,index)=>value!==index).length:0;
  const draft=(migration?.snapshot?.mapping?.oldToNew||[]).filter((value,index)=>Number.isInteger(value)&&value!==index).length;
  if(draft)parts.push('index layout draft moves '+draft+' slot(s)');
  if(bank)parts.push('Bank B keeps '+bank+' rearranged connection(s), so Save and Overwrite stay blocked');
  return parts.join('; ');
}
function placeLayoutPending(){
  const links=sections.querySelector(':scope > .route-links');if(!links)return;
  links.querySelector('.layout-pending')?.remove();
  const text=paletteRoute==='editing'?paletteLayoutPending():'';if(!text)return;
  const notice=document.createElement('p');notice.className='layout-pending';notice.setAttribute('role','status');notice.textContent='Pending: '+text+'. ';
  const open=document.createElement('button');open.type='button';open.textContent='Open the Layout review';open.onclick=()=>setPaletteRoute('layout');notice.append(open);links.append(notice);links.hidden=false;
}
const comparedTopology=renderTopologyLayout;
renderTopologyLayout=()=>{comparedTopology();if(!['pending','adopted'].includes(migration?.snapshot?.candidate?.state))renderLayoutCompare();placeLayoutPending()};
const pendingPlaceRoute=placePaletteRoute;
placePaletteRoute=()=>{pendingPlaceRoute();placeLayoutPending();if(paletteRoute==='layout'){renderTopologyLayout();const item=sectionNodes.get('topology-layout');if(item)item.open=true}};
addEventListener('message',event=>{if(event.data?.type==='paletteLiveInteraction'&&paletteRoute==='layout')renderTopologyLayout()});
// Master candidate above Scratch. The render rebuilds the section body and the sprite editor wraps the grid later, so the grid is
// never moved once: a persistent dock in the desk (no ids) receives the freshly rendered master unit after every render, with the
// previous one removed first (never two #layoutGrid). Away from Layout the dock is emptied and the section renders as before.
function layoutMasterDock(){
  const desk=sections.querySelector(':scope > .palette-desk');if(!desk)return null;
  let dock=desk.querySelector(':scope > .layout-master-dock');
  if(!dock){dock=document.createElement('div');dock.className='layout-master-dock';dock.setAttribute('role','group');dock.setAttribute('aria-label','Master palette candidate');dock.hidden=true;const title=document.createElement('h4');title.textContent='Master palette · candidate';dock.append(title);desk.append(dock)}
  return dock;
}
function placeLayoutMaster(){
  const dock=layoutMasterDock();if(!dock)return;
  const grid=sections.querySelector('[data-body="topology-layout"] #layoutGrid');
  for(const stale of [...dock.children].slice(1))stale.remove();
  if(paletteRoute==='layout'&&grid){dock.append(grid);dock.hidden=false}else dock.hidden=true;
}
const dockedTopology=renderTopologyLayout;
// A host answer must not take the grids away from a color that is being held.
let layoutRenderWaiting=false;
renderTopologyLayout=()=>{if(globalThis.paletteIndexDragActive){layoutRenderWaiting=true;return}dockedTopology();placeLayoutMaster()};
addEventListener('palette-index-drag-end',()=>{if(layoutRenderWaiting){layoutRenderWaiting=false;renderTopologyLayout()}});
const dockedPlaceRoute=placePaletteRoute;
placePaletteRoute=()=>{dockedPlaceRoute();if(paletteRoute!=='layout'&&layoutMasterDock()?.querySelector('#layoutGrid'))renderTopologyLayout();placeBankOrder()};
// Scratch (Bank B) directly under the master candidate, Bank A (Current) after it: the same two card nodes, really moved inside
// .bank-pair, so Tab order equals the visual order. Every consumer finds a card by [data-bank-card], never by position. Other routes
// keep the native A then B order. A rebuilt bank editor arrives in native order, so the check also runs on DOM changes; it is a no-op
// when the order is already right.
function placeBankOrder(){
  const pair=sections.querySelector('[data-body="live-edit"] .bank-pair');if(!pair)return;
  const current=pair.querySelector(':scope > [data-bank-card="A"]'),scratch=pair.querySelector(':scope > [data-bank-card="B"]');if(!current||!scratch)return;
  const first=paletteRoute==='layout'?scratch:current;
  if(pair.firstElementChild!==first)pair.prepend(first);
}
new MutationObserver(placeBankOrder).observe(sections,{childList:true,subtree:true});
`;
}

module.exports = { layoutImpact, styles, clientScript };
