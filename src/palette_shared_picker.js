'use strict';

// One live color editor follows the bank being edited. Show both gives each bank its own editor in Palette Editing.
// The editor of the active bank always carries the usual ids, so every other tool finds the right controls.
const PARTS = ['bankSv', 'bankHue', 'bankNew', 'bankCurrent', 'bankCurrentLabel', 'bankFields', 'bankExact'];

function styles() {
  const on = 'body[data-palette-route="editing"]:not([data-palette-group="management"])';
  const both = ':is(body[data-palette-route="editing"],body[data-palette-route="cs"])';
  return `
.bank-color-editor{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;border:0;padding:0}
.bank-ed{display:grid;grid-template-columns:minmax(148px,200px) minmax(0,1fr);gap:6px 8px;align-items:start;min-width:0;padding:5px;border:1px solid var(--vscode-panel-border)}
.bank-ed>:is(.bank-ed-head,.bank-ed-foot){grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0}
.bank-ed :is(.bank-ed-head,.bank-ed-foot) button{padding:2px 6px;min-height:22px}
.bank-ed-name{flex:1 1 90px;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bank-ed-kind{display:block;font-weight:400;font-size:11px;line-height:14px;overflow:hidden;text-overflow:ellipsis;color:var(--vscode-descriptionForeground)}
.bank-ed .bank-compare output{display:inline-block;box-sizing:border-box;width:44px;height:20px;border:1px solid var(--vscode-panel-border)}
.bank-ed .bank-compare label{display:inline-flex;align-items:center;gap:5px}
/* The pane keeps its own scroll place through a render; the browser must not add its own correction. */
${on} .live-controls{overflow-anchor:none}
.bank-ed-pick{display:inline-flex}
.bank-ed-pick button{min-width:26px;margin:0;font-weight:600}
.bank-ed-pick button[aria-pressed=true],.bank-ed-head button[data-ed-show][aria-pressed=true],.bank-ed-head button[data-ed-both][aria-pressed=true]{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
.bank-ed-count{margin-left:auto;color:var(--vscode-descriptionForeground)}
.bank-color-editor[data-both=true]>.bank-ed[data-active=true]{border-color:var(--vscode-focusBorder)}
.bank-color-editor[data-both=true] .bank-ed-pick{display:none}
.bank-grid button.kept-selection{outline:2px dashed var(--vscode-focusBorder);outline-offset:-2px}
${both} .bank-color-editor .bank-ed{display:flex;flex-direction:column;align-items:stretch}
${on} .bank-color-editor[data-both=true]{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(214px,1fr))}
body:not([data-palette-route="editing"]) [data-ed-both]{display:none!important}
${on} .pw-edit-undo{display:flex;flex-wrap:wrap;gap:4px}
${on} .pw-edit-undo button{padding:2px 6px;min-height:22px}
`;
}

function clientScript() {
  return String.raw`
const pickerParts=${JSON.stringify(PARTS)};
function setupSharedPicker(api){
 const {root,ui,status}=api,frame=root.querySelector('.bank-color-editor'),first=document.createElement('div');first.className='bank-ed';
 first.append(...frame.childNodes);for(const name of pickerParts){const node=first.querySelector('#'+name);if(node)node.dataset.ed=name}
 const pristine=first.cloneNode(true);pristine.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));frame.append(first);
 const editors=[],kept=ui.keptSelection||(ui.keptSelection={});
 const part=(ed,name)=>ed.box.querySelector('[data-ed="'+name+'"]');
 const bankOf=ed=>ed.bank||ui.selection.bank;
 const active=ed=>bankOf(ed)===ui.selection.bank;
 const chosen=ed=>active(ed)?ui.selection.indices:kept[bankOf(ed)]?.indices||[1];
 const slot=ed=>chosen(ed)[0]??1;
 const follows=ed=>bankOf(ed)==='B'&&ui.followA;
 const color=ed=>active(ed)?api.activeColor():api.colors(bankOf(ed))[slot(ed)]||[0,0,0,255];
 const same=(a,b)=>Boolean(a&&b)&&a.every((value,at)=>value===b[at]);
 const saved=ed=>follows(ed)?null:api.saved(bankOf(ed),slot(ed));
 function decorate(ed){
  const head=document.createElement('div'),foot=document.createElement('div');head.className='bank-ed-head';foot.className='bank-ed-foot';
  head.innerHTML='<span class="bank-ed-pick" role="group" aria-label="Bank to edit"><button type="button" data-ed-bank="A">A</button><button type="button" data-ed-bank="B">B</button></span><span class="bank-ed-name"><span data-ed-title></span> <span class="bank-ed-kind"></span></span><button type="button" data-ed-show></button><button type="button" data-ed-both>Show both</button>';
  foot.innerHTML='<button type="button" data-ed-slot>Original color</button><button type="button" data-ed-all></button><span class="bank-ed-count" role="status"></span>';
  ed.box.prepend(head);ed.box.append(foot);
  for(const button of head.querySelectorAll('[data-ed-bank]')){button.title='Edit Bank '+button.dataset.edBank+' here. Each bank keeps its own swatch selection.';button.onclick=()=>{if(ui.selection.bank===button.dataset.edBank)return;activate(button.dataset.edBank);api.redraw()}}
  head.querySelector('[data-ed-show]').onclick=()=>{const bank=bankOf(ed);if((bank==='B')!==Boolean(ui.previewB))root.querySelector('#previewBank').click();label()};
  head.querySelector('[data-ed-both]').onclick=()=>{ui.showBoth=!ui.showBoth;vscode.setState({...vscode.getState(),paletteShowBothEditors:ui.showBoth});arrange();api.redraw();editors[0].box.querySelector('[data-ed-both]').focus({preventScroll:true})};
  foot.querySelector('[data-ed-slot]').onclick=()=>{own(ed);const original=saved(ed);if(original){api.begin();api.apply(original.slice(),true)}label()};
  const all=foot.querySelector('[data-ed-all]');let armed=0;
  // Undo cannot bring back a Bank A draft after this, so it takes a second press.
  all.onclick=()=>{own(ed);if(bankOf(ed)==='A'&&Date.now()-armed>4000){armed=Date.now();all.textContent='Press again: all original';status('This drops every unsaved color of this palette, and Undo Color cannot bring them back. Press again within 4 seconds.');setTimeout(()=>{armed=0;if(all.isConnected)label()},4000);return}armed=0;api.resetAll(bankOf(ed));label()};
 }
 function open(bank){const ed={bank,box:editors.length?pristine.cloneNode(true):first};if(!editors.length)ed.box=first;editors.push(ed);if(!ed.box.querySelector('.bank-ed-head'))decorate(ed);if(!ed.box.isConnected||ed.box.parentNode!==frame)frame.append(ed.box);api.gestures(ed);return ed}
 function names(){for(const ed of editors)for(const name of pickerParts){const node=part(ed,name);if(node){if(active(ed))node.id=name;else node.removeAttribute('id')}}}
 function clearNames(){for(const ed of editors)for(const name of pickerParts)part(ed,name)?.removeAttribute('id');names()}
 function arrange(){
  const both=Boolean(ui.showBoth)&&document.body.dataset.paletteRoute==='editing'&&document.body.dataset.paletteGroup!=='management';
  if(editors.length&&both===(editors.length===2))return false;
  for(const ed of editors.splice(1))ed.box.remove();
  if(!editors.length)open(null);editors[0].bank=both?'A':null;if(both)open('B');
  frame.dataset.both=String(both);clearNames();document.dispatchEvent(new Event('ikmPresentationChanged'));return true;
 }
 // Working in an editor makes its bank the active one, with the swatches that were selected there.
 function activate(bank){
  if(ui.selection.bank===bank)return;
  const back=kept[bank];ui.selection={bank,indices:back?back.indices.slice():[1],anchor:back?back.anchor:1};
  const at=ui.selection.indices[0];ui.workingRemapButton=0;ui.workingColor=bank==='A'&&at!==undefined?api.colors('A')[at].slice():null;
  api.activated();clearNames();
 }
 function own(ed){if(!active(ed))activate(ed.bank)}
 const editorOf=target=>editors.find(ed=>ed.box.contains(target));
 for(const type of ['pointerdown','focusin'])root.addEventListener(type,event=>{if(!event.target.matches?.('.bank-ed :is(input,canvas)'))return;const ed=editorOf(event.target);if(ed)own(ed)},{capture:true});
 function changed(bank){let count=0;const now=api.colors(bank);for(let at=0;at<256;at++){const original=api.saved(bank,at);if(original&&!same(original,now[at]))count++}return count}
 function label(){
  for(const ed of editors){
   const bank=bankOf(ed),list=chosen(ed),box=ed.box,put=(node,text)=>{if(node.textContent!==text)node.textContent=text},original=saved(ed),locked=api.locked(bank,slot(ed));
   box.dataset.active=String(active(ed));box.dataset.bank=bank;box.setAttribute('role','group');box.setAttribute('aria-label','Color editor for Bank '+bank);
   put(box.querySelector('[data-ed-title]'),'Bank '+bank+(list.length>1?', '+list.length+' swatches':list.length?', index '+list[0]:', no swatch'));
   put(box.querySelector('.bank-ed-kind'),api.kind(bank));box.querySelector('.bank-ed-name').title=box.querySelector('.bank-ed-name').textContent;
   for(const button of box.querySelectorAll('[data-ed-bank]'))button.setAttribute('aria-pressed',String(button.dataset.edBank===bank));
   const show=box.querySelector('[data-ed-show]'),shown=(bank==='B')===Boolean(ui.previewB);put(show,shown?'On sprite':'Show on sprite');show.setAttribute('aria-pressed',String(shown));show.title=shown?'The sprite shows Bank '+bank+'.':'Show Bank '+bank+' on the sprite. This changes no file.';
   const pair=box.querySelector('[data-ed-both]');put(pair,ed===editors[0]&&editors.length===2?'Show one':'Show both');pair.hidden=ed!==editors[0];pair.setAttribute('aria-pressed',String(editors.length===2));pair.title=editors.length===2?'Use one editor that follows the bank you select.':'Give Bank A and Bank B their own editor.';
   const one=box.querySelector('[data-ed-slot]'),all=box.querySelector('[data-ed-all]'),count=changed(bank),temporary=original&&!same(original,color(ed));
   one.disabled=!temporary||(bank==='B'&&locked)||follows(ed);one.title=!original?'This bank has no saved palette to return to.':'Return this swatch to its saved color. Undo can bring the edit back.';
   put(all,bank==='A'&&api.groupScope()?'Reset group…':'Reset all…');all.disabled=!count||follows(ed);all.title=bank==='A'?'Drop the unsaved colors of this palette. Undo Color cannot bring them back.':'Return every unlocked Bank B color to the loaded palette. Undo Bank B can bring them back.';
   put(box.querySelector('.bank-ed-count'),follows(ed)?'Follows A':!api.saved(bank,1)?'Scratch':count?count+' changed':'No changes');
  }
  const other=ui.selection.bank==='A'?'B':'A',keptSet=new Set(editors.length===2?kept[other]?.indices||[]:[]);
  for(const bank of ['A','B']){const grid=root.querySelector('[data-bank-grid="'+bank+'"]');if(grid)[...grid.children].forEach((button,at)=>button.classList.toggle('kept-selection',bank===other&&keptSet.has(at)))}
 }
 function remember(){const {bank,indices,anchor}=ui.selection;kept[bank]={indices:indices.slice(),anchor};names();queueMicrotask(()=>globalThis.refreshWorkshopPanes?.())}
 // While one control moves, the other controls of the same editor follow. The moving one keeps what the hand gave it.
 function live(channel,value){
  const ed=editors.find(active);if(!ed||follows(ed))return;
  const c=api.activeColor(),v=api.hsv(c),now={r:c[0],g:c[1],b:c[2],a:c[3],h:Math.round(v.h),s:Math.round(v.s),v:Math.round(v.v)};now[channel]=value;
  for(const input of part(ed,'bankFields').querySelectorAll('[data-channel],[data-number]')){const key=input.dataset.channel||input.dataset.number,text=String(now[key]);if(input!==document.activeElement&&input.value!==text)input.value=text}
  part(ed,'bankExact').value=c.join(', ');
 }
 if(ui.showBoth===undefined)ui.showBoth=vscode.getState()?.paletteShowBothEditors===true;
 root.ikemakerPickerRoute=()=>{if(arrange())api.redraw()};
 return {editors,part,color,saved,follows,own,arrange,label,remember,live,clearNames,bankOf};
}
{const place=placePaletteRoute;placePaletteRoute=(...args)=>{const result=place(...args);sections.querySelector('[data-body="live-edit"] .bank-editor')?.ikemakerPickerRoute?.();return result}}
`;
}

module.exports = { styles, clientScript };
