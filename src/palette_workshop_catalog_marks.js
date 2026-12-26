'use strict';

// Catalog marks (Ctrl/Cmd+click or Space, Shift extends) and the Scratch to
// Layout review entry. Marks only preselect rows in the existing reviews.
function styles() {
  return `.embedded-palette-row[data-marked="true"]{box-shadow:inset 4px 0 0 var(--vscode-focusBorder,#08c);font-weight:600}.pw-marks{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:4px 0}`;
}

function clientScript() {
  return `
const paletteMarks=new Set();
let paletteMarkAnchor=null;
function catalogRows(){return [...sections.querySelectorAll('#embeddedPaletteList .embedded-palette-row')]}
function markStatusText(){
  const shown=new Set(catalogRows().map(row=>Number(row.dataset.physical)));
  return paletteMarks.size+' marked · '+[...paletteMarks].filter(id=>!shown.has(id)).length+' hidden by filters';
}
function drawPaletteMarks(){
  for(const row of catalogRows()){const marked=paletteMarks.has(Number(row.dataset.physical));row.dataset.marked=String(marked);row.setAttribute('aria-description',marked?'Marked':'Not marked')}
  for(const line of sections.querySelectorAll('.pw-mark-status'))line.textContent=markStatusText();
}
function markPaletteRow(row,extend){
  const rows=catalogRows(),at=rows.indexOf(row),id=Number(row.dataset.physical),from=rows.findIndex(item=>Number(item.dataset.physical)===paletteMarkAnchor);
  if(extend&&from>=0){for(const item of rows.slice(Math.min(at,from),Math.max(at,from)+1))paletteMarks.add(Number(item.dataset.physical))}
  else{if(paletteMarks.has(id))paletteMarks.delete(id);else paletteMarks.add(id);paletteMarkAnchor=id}
  drawPaletteMarks();
}
function paletteMarkControls(){
  const box=document.createElement('div'),status=document.createElement('span'),all=document.createElement('button'),clear=document.createElement('button');
  box.className='pw-marks';status.className='pw-mark-status muted';status.setAttribute('role','status');
  all.type=clear.type='button';all.textContent='Mark all matches';clear.textContent='Clear marks';
  all.onclick=()=>{for(const row of catalogRows())paletteMarks.add(Number(row.dataset.physical));drawPaletteMarks()};
  clear.onclick=()=>{paletteMarks.clear();paletteMarkAnchor=null;drawPaletteMarks()};
  box.append(status,all,clear);return box;
}
// Capture so a marking gesture never also selects the palette.
for(const type of ['click','keydown'])document.addEventListener(type,event=>{
  const row=event.target.closest?.('#embeddedPaletteList .embedded-palette-row');if(!row||!paletteRoute||paletteRoute==='workflows')return;
  const gesture=type==='click'?(event.ctrlKey||event.metaKey||event.shiftKey):event.key===' ';
  if(!gesture)return;
  event.preventDefault();event.stopPropagation();markPaletteRow(row,event.shiftKey);
},true);
document.addEventListener('keyup',event=>{if(event.key===' '&&paletteRoute&&event.target.closest?.('#embeddedPaletteList .embedded-palette-row'))event.preventDefault()},true);
const markedRender=renderEmbeddedPalettes;
renderEmbeddedPalettes=(...args)=>{
  const result=markedRender(...args),status=sections.querySelector('#embeddedPaletteStatus');
  if(status&&status.parentElement?.querySelector&&!status.parentElement.querySelector('.pw-marks'))status.after(paletteMarkControls());
  const filter=sections.querySelector('#embeddedPaletteFilter'),group=sections.querySelector('#embeddedPaletteGroup');
  for(const control of [filter,group])if(control&&!control.dataset?.marksBound&&control.addEventListener){control.dataset.marksBound='true';control.addEventListener(control===filter?'input':'change',drawPaletteMarks)}
  drawPaletteMarks();return result;
};

// Scratch holds a retained arrangement: offer its review in Palette Layout.
function retainedScratch(){
  let map,table;try{map=dualBankUi.bankBIndexMap;table=dualBankUi.colorsB?.colors}catch{}
  return Array.isArray(map)&&Array.isArray(table)&&map.some((value,index)=>value!==index)?{map:map.slice(),colors:table.map(color=>color.slice())}:null;
}
function reviewRetainedLayout(){
  const retained=retainedScratch();if(!retained)return;
  setPaletteRoute('layout');post('migrationApplyMap',retained);
}
function retainedButton(){const button=document.createElement('button');button.type='button';button.dataset.retainedReview='true';button.textContent='Review retained layout…';button.onclick=reviewRetainedLayout;return button}
function placeRetainedReview(){
  for(const host of [sections.querySelector('.layout-pending'),sections.querySelector('.layout-compare')]){
    if(!host)continue;const existing=host.querySelector('[data-retained-review]');
    if(!retainedScratch()){existing?.remove();continue}
    if(!existing)host.append(retainedButton());
  }
}
const retainedPlaceRoute=placePaletteRoute;
placePaletteRoute=()=>{retainedPlaceRoute();placeRetainedReview();drawPaletteMarks()};
const retainedTopology=renderTopologyLayout;
renderTopologyLayout=()=>{retainedTopology();placeRetainedReview()};
`;
}

module.exports = { styles, clientScript };
