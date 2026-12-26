'use strict';

const bankClear = require('./palette_bank_clear');
const { invertSwatchIndexes, fillSwatchRgb, mappedLockedSwatchIndexes } = require('./palette_swatch_selection');
const { dropPlacement, placeColors, exactColors, exactColorList } = require('./palette_workshop_drop');
const { attachBankDraftTools } = require('./palette_bank_draft_tools');
const { bankSelectionIdentity } = require('./palette_bank_selection_store');

function bankGridDestination(index,key){
 const column=index%16;
 if(key==='ArrowLeft')return column>0?index-1:index;
 if(key==='ArrowRight')return column<15?index+1:index;
 if(key==='ArrowUp')return Math.max(column,index-16);
 if(key==='ArrowDown')return Math.min(240+column,index+16);
 if(key==='Home')return index-column;
 if(key==='End')return index-column+15;
 return null;
}
function storedBankBLayout(map) {
 if(!Array.isArray(map)||map.length!==256||map[0]!==0||new Set(map).size!==256||
    map.some(index=>!Number.isInteger(index)||index<0||index>255))throw Error('Invalid retained Bank B index layout.');
 return map.slice();
}
function storedBankBArchive(identity) {
 try {
  const [filename,hash]=JSON.parse(identity);
  return filename&&/^[a-f0-9]{64}$/.test(hash)?{filename,hash}:null;
 } catch {return null;}
}
function identityIndexMap(){return Array.from({length:256},(_,index)=>index)}
function archiveBankIdentity(target,physicalIndex){return JSON.stringify([String(target?.filename||''),String(target?.byteHash||''),Number(target?.byteLength)||0,physicalIndex===null?'none':Number(physicalIndex)])}
function retargetPreviewBank(ui,target,physicalIndex){const identity=archiveBankIdentity(target,physicalIndex);if(ui.previewTargetIdentity===identity)return false;ui.previewTargetIdentity=identity;ui.bankAPhysical=Number(physicalIndex);ui.workingColor=null;ui.previewB=false;ui.previewSavedA=false;return true;}
function composeIndexMaps(previous,next){if(!Array.isArray(previous)||previous.length!==256||!Array.isArray(next)||next.length!==256)throw new Error('Palette index maps must contain exactly 256 entries.');return previous.map(index=>next[index])}
function uniqueColorIndices(colors,limit=100){const seen=new Set(),indexes=[];for(let index=0;index<(colors||[]).length&&indexes.length<limit;index++){const color=colors[index];if(!Array.isArray(color))continue;const key=color.slice(0,4).map(value=>Math.max(0,Math.min(255,Number(value)||0))).join(',');if(seen.has(key))continue;seen.add(key);indexes.push(index)}return indexes}
function bankGestureSnapshot(bank,colors,indexMap,selection,workingColor,linkOrder){return{bank,colors:Array.isArray(colors)?colors.map(color=>color.slice()):[],indexMap:bank==='B'&&Array.isArray(indexMap)?indexMap.slice():null,selection:selection?{bank:selection.bank,indices:(selection.indices||[]).slice(),anchor:selection.anchor}:null,workingColor:bank==='A'&&Array.isArray(workingColor)?workingColor.slice():null,...(linkOrder===undefined?{}:{linkOrder:Array.isArray(linkOrder)?linkOrder.slice():null})}}
function bankGestureChanged(before,after){if(!before||!after||before.bank!==after.bank)return false;const flat=value=>(value||[]).flat().join(',');return flat(before.colors)!==flat(after.colors)||flat(before.indexMap)!==flat(after.indexMap)||flat(before.workingColor)!==flat(after.workingColor)||flat(before.linkOrder)!==flat(after.linkOrder)}
function recordBankGesture(undo,redo,before,after,limit=30){if(before?.bank!=='B'||!bankGestureChanged(before,after))return false;undo.push(bankGestureSnapshot('B',before.colors,before.indexMap,before.selection,null,before.linkOrder));if(undo.length>limit)undo.shift();redo.splice(0,redo.length);return true}
function stepBankHistory(from,to,current){if(!from.length)return null;to.push(bankGestureSnapshot('B',current.colors,current.indexMap,current.selection,null,current.linkOrder));return from.pop()}
function previewBankFromToggle(previewB){return previewB?'B':'A'}
function bankBStageRequest(name,group,number,colors,indexMap){
 const cleanName=String(name||'').trim(),cleanGroup=Number(group),cleanNumber=Number(number);
 if(!cleanName)throw new Error('Give the new Bank B palette a name.');
 if(!Number.isInteger(cleanGroup)||cleanGroup<0||cleanGroup>65535||!Number.isInteger(cleanNumber)||cleanNumber<0||cleanNumber>65535)throw new Error('Choose a whole-number palette group and index from 0 through 65535.');
 if(!Array.isArray(colors)||colors.length!==256||colors.some(color=>!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255)))throw new Error('Bank B must contain exactly 256 RGBA colors before it can be staged.');
 if(!Array.isArray(indexMap)||indexMap.length!==256||indexMap.some((value,index)=>!Number.isInteger(value)||value!==index))throw new Error('Bank B has retained index connections. Restore an identity layout or continue through Index Layout & Migration.');
 return{name:cleanName,group:cleanGroup,number:cleanNumber,colors:colors.map(color=>color.slice()),indexMap:indexMap.slice()};
}
function rearrangeBank(colors,selected,destination,offset=true){
 if(!Array.isArray(colors)||colors.length!==256)throw new Error('Bank B must contain exactly 256 colors.');
 const source=[...new Set((selected||[]).map(Number))].filter(Number.isInteger).sort((a,b)=>a-b),start=Number(destination);
 if(!source.length||!Number.isInteger(start)||start<1||start+source.length>256)throw new Error('The selected colors do not fit at that destination.');
 if(source.includes(0))throw new Error('Transparent index 0 cannot be moved.');
 const targets=source.map((_,offsetIndex)=>start+offsetIndex);if(targets.includes(0))throw new Error('Transparent index 0 cannot be replaced.');
 const tagged=colors.map((color,index)=>({color:color.slice(),oldIndex:index}));let arranged;
 if(offset){const moving=tagged.filter(item=>source.includes(item.oldIndex)),remaining=tagged.filter(item=>!source.includes(item.oldIndex));arranged=[...remaining.slice(0,start),...moving,...remaining.slice(start)];}
 else{const origins=identityIndexMap(),sourceSet=new Set(source),targetSet=new Set(targets),displaced=targets.filter(index=>!sourceSet.has(index)).map(index=>origins[index]),vacated=source.filter(index=>!targetSet.has(index));targets.forEach((target,index)=>origins[target]=source[index]);vacated.forEach((target,index)=>origins[target]=displaced[index]);arranged=origins.map(oldIndex=>tagged[oldIndex]);}
 const oldToNew=identityIndexMap();arranged.forEach((item,newIndex)=>oldToNew[item.oldIndex]=newIndex);if(oldToNew[0]!==0)throw new Error('Transparent index 0 cannot be displaced.');
 return{colors:arranged.map(item=>item.color.slice()),oldToNew,selected:source.map(index=>oldToNew[index]),targets};
}

function styles() { return bankClear.styles()+String.raw`
.bank-card[data-bank-card="A"] .bank-card-content{display:grid;grid-template-rows:auto auto}.bank-card[data-bank-card="A"] .bank-grid{grid-column:1;grid-row:1}.bank-remap-slot{grid-column:2;grid-row:1/3;min-width:0;overflow:auto}.bank-remap-slot .sprite-remap-dock{display:block;align-self:start;border:0;padding:0;background:transparent}.bank-remap-slot .sprite-remap-dock>h4,.bank-remap-slot .sprite-remap-dock>p,.bank-remap-slot .sprite-remap-dock>.sprite-remap-legend{display:none}.bank-remap-slot .remap-presets{max-height:none}.bank-remap-help{grid-column:1;grid-row:2;align-self:start;margin-top:6px;padding-top:5px;border-top:1px solid var(--vscode-panel-border);font-size:11px}.bank-remap-help h4,.bank-remap-help p{margin:0 0 3px}.bank-remap-help .sprite-remap-legend{display:flex;gap:12px;color:var(--vscode-descriptionForeground)}
.bank-card[data-bank-card="B"] .bank-card-content{grid-template-rows:auto auto auto}#bankScratchRecovery[hidden]{display:none!important}.bank-b-options{grid-column:1/-1;grid-row:2;display:flex;gap:8px 14px;align-items:center;flex-wrap:wrap;margin-top:6px;padding-top:6px;border-top:1px solid var(--vscode-panel-border)}.bank-b-options label{display:flex;gap:5px;align-items:center}.bank-b-options .muted{flex-basis:100%}.bank-b-save{grid-column:1/-1;grid-row:3;display:grid;grid-template-columns:minmax(110px,1fr) 78px 78px auto auto;gap:5px;align-items:end;padding-top:6px;border-top:1px solid var(--vscode-panel-border)}.bank-b-save label{display:grid;gap:2px}.bank-b-save input{min-width:0;width:100%}@media(max-width:650px){.bank-b-save{grid-template-columns:1fr 1fr}.bank-b-save label:first-child{grid-column:1/-1}.bank-b-save button{width:100%}}
.bank-grid button.drop-replace{outline:2px solid var(--vscode-focusBorder);cursor:copy}.bank-grid button.drop-before{box-shadow:-3px 0 0 var(--vscode-focusBorder);cursor:alias}.bank-grid button.drop-after{box-shadow:3px 0 0 var(--vscode-focusBorder);cursor:alias}
.live-layout.dual-bank-live{grid-template-columns:minmax(390px,480px) minmax(480px,1fr);align-items:start}.dual-bank-live>.live-preview{order:2;grid-column:2;min-width:0;min-height:560px;position:sticky;top:78px}.dual-bank-live>.live-preview img{max-height:calc(100vh - 120px);max-width:100%;object-fit:contain}.dual-bank-live>.live-controls{order:1;grid-column:1;min-width:0}.bank-editor{display:grid;gap:7px;margin-bottom:10px;min-width:0;overflow:hidden}.bank-toolbar,.bank-actions{display:flex;gap:5px;align-items:center;flex-wrap:wrap;min-width:0}.bank-toolbar label{min-width:0}.bank-toolbar select{min-width:105px;max-width:100%}.bank-pair{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;min-width:0}.bank-card{min-width:0;border:1px solid var(--vscode-panel-border);padding:6px;overflow:auto}.bank-card.active{border-color:var(--vscode-focusBorder)}.bank-card h4{margin:0 0 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bank-card-content{display:grid;grid-template-columns:274px minmax(92px,1fr);gap:8px;align-items:start;min-width:0}.bank-side-tools{display:flex;flex-direction:column;gap:4px;min-width:0}.bank-side-tools button{width:100%;text-align:left}.bank-side-tools .sprite-tools{position:static;display:grid;grid-template-columns:repeat(2,34px);gap:3px}.bank-side-tools .sprite-tools button{width:34px}.bank-grid{display:grid;grid-template-columns:repeat(16,16px);grid-auto-rows:16px;gap:1px;width:max-content;max-width:100%;background:var(--vscode-panel-border);border:1px solid var(--vscode-panel-border)}.bank-grid button{box-sizing:border-box;min-width:16px!important;width:16px!important;height:16px!important;min-height:16px!important;aspect-ratio:auto;padding:0!important;border:1px solid color-mix(in srgb,var(--vscode-panel-border) 55%,transparent)!important}.bank-grid button.selected{outline:2px solid var(--vscode-focusBorder);outline-offset:-1px;z-index:1}.bank-grid button.locked{box-shadow:inset 0 0 0 1px #fff}.bank-color-editor{display:grid;grid-template-columns:minmax(148px,200px) minmax(0,1fr);gap:8px;border:1px solid var(--vscode-panel-border);padding:7px;min-width:0}.bank-picker{display:grid;grid-template-columns:minmax(128px,176px) 20px;grid-template-rows:128px auto;gap:6px;min-width:0}.bank-sv{width:100%;height:128px;cursor:crosshair}.bank-hue{width:20px;height:128px;cursor:ns-resize}.bank-picker canvas[aria-disabled="true"]{cursor:not-allowed}.bank-compare{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:5px}.bank-compare label{display:grid;grid-template-columns:auto 1fr;gap:5px;align-items:center}.bank-compare output{height:22px;border:1px solid var(--vscode-panel-border)}.bank-fields{display:grid;grid-template-columns:22px minmax(70px,1fr) 58px;gap:3px 5px;align-items:center;min-width:0}.bank-fields input[type=range]{width:100%;min-width:0}.bank-fields input[type=number]{width:58px;box-sizing:border-box}.bank-fields .wide{grid-column:1/-1;display:grid;grid-template-columns:auto minmax(0,1fr);gap:5px;align-items:center}.bank-fields .wide input{min-width:0;width:100%}.bank-fields .r{accent-color:#e44}.bank-fields .g{accent-color:#4c6}.bank-fields .b{accent-color:#48e}.bank-fields .a{accent-color:#aaa}.bank-status{min-height:18px;margin:0}.bank-note{padding-left:7px;border-left:3px solid var(--vscode-focusBorder)}@media(max-width:980px){.live-layout.dual-bank-live{grid-template-columns:minmax(0,1fr)}.dual-bank-live>.live-preview,.dual-bank-live>.live-controls{grid-column:1}.dual-bank-live>.live-preview{order:1;position:static;min-height:360px}.dual-bank-live>.live-controls{order:2}}@media(max-width:520px){.bank-color-editor,.bank-card-content{grid-template-columns:1fr}.bank-picker{justify-self:center;width:min(100%,202px)}.bank-side-tools{flex-direction:row;flex-wrap:wrap}}@media(max-width:430px){.bank-toolbar label,.bank-toolbar select,.bank-toolbar button{width:100%}}
`; }

function clientScript() { return String.raw`
${invertSwatchIndexes.toString()}
${fillSwatchRgb.toString()}
${bankClear.reviewBankClear.toString()}
${mappedLockedSwatchIndexes.toString()}
${identityIndexMap.toString()}
${bankGridDestination.toString()}
${storedBankBLayout.toString()}
${storedBankBArchive.toString()}
${attachBankDraftTools.toString()}
${bankSelectionIdentity.toString()}
${archiveBankIdentity.toString()}
${composeIndexMaps.toString()}
${uniqueColorIndices.toString()}
${bankGestureSnapshot.toString()}
${bankGestureChanged.toString()}
${recordBankGesture.toString()}
${stepBankHistory.toString()}
${previewBankFromToggle.toString()}
${bankBStageRequest.toString()}
${rearrangeBank.toString()}
${exactColors.toString()}
${exactColorList.toString()}
${dropPlacement.toString()}
${placeColors.toString()}
${retargetPreviewBank.toString()}
const bankLinkRenderer=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let bankLinkRevision=0;
function invalidateBankImageLink(){post('paletteLinkImage',{step:'bankRevision',bankRenderer:bankLinkRenderer,bankRevision:++bankLinkRevision})}
function flushBankAColor(){sendPaletteColors(true)}
// A host answer to one color must not replace the control that is being dragged for the next one.
addEventListener('pointerdown',event=>{if(event.target.closest?.('.bank-color-editor .bank-fields input,.bank-color-editor canvas'))bankColorGesture=true;else flushBankAColor()},{capture:true});
for(const type of ['pointerup','pointercancel'])addEventListener(type,()=>{if(!bankColorGesture)return;setTimeout(()=>{bankColorGesture=false;if(bankColorRenderWaiting){bankColorRenderWaiting=false;renderLiveGuarded()}},0)},{capture:true});
let dualBankUi={bankBLinkOrder:null,previewTargetIdentity:'',bankAPhysical:null,bankBPhysical:null,bankBIdentity:'',colorsB:null,bankBIndexMap:identityIndexMap(),bankBUndo:[],bankBRedo:[],retainColorValues:true,offsetColors:true,selection:{bank:'B',indices:[1],anchor:1},workingColor:null,workingRemapButton:0,focusSelection:false,lightenSelection:false,followA:false,previewB:false,previewSavedA:false,drag:null,dropRequest:'',focusIndex:{A:1,B:1},scratch:null},paletteFocusRequest='';
function focusPaletteEditorTool(focus,tool=''){const host=sections.querySelector('[data-body="live-edit"]'),root=host?.querySelector('.bank-editor'),preview=host?.querySelector('.live-preview'),editor=preview?.querySelector('#spriteEditorMount');if(!preview||(!root&&!editor))return false;requestAnimationFrame(()=>{const expandButton=editor?.querySelector('#spriteExpandViewer');if(!tool&&focus!=='expand'&&expandButton?.getAttribute('aria-pressed')==='true')expandButton.click();let target=root||editor;if(focus==='tools')target=root?.querySelector('#bankImageToolsSlot')||editor?.querySelector('.sprite-tools');else if(focus==='remap')target=root?.querySelector('#bankRemapPrimarySlot');else if(focus==='layers'||focus==='masks'){target=editor?.querySelector('details[data-editor-section="'+focus+'"]');if(target)target.open=true}else if(focus==='expand'){if(expandButton?.getAttribute('aria-pressed')!=='true')expandButton?.click();target=editor?.querySelector('#spriteViewport')||editor?.querySelector('#tcViewport')}
  if(tool){
    const buttons=editor?Array.from(editor.querySelectorAll('button[data-tool]')):[];
    const original=buttons.find(b=>b.dataset.tool===tool);
    const live=!!original&&editor.isConnected&&host.contains(editor)&&sections.contains(host);
    const route=live?sections.querySelector('.pw-cmd[data-route="cs"]'):null;
    if(route&&route.getAttribute('aria-pressed')!=='true')route.click();
    const same=live&&editor.isConnected&&sections.contains(host)&&host.contains(editor)&&editor.contains(original);
    if(same){
      const slot=host.querySelector('#bankImageToolsSlot');
      const proxy=slot?Array.from(slot.querySelectorAll('[data-tool]')).find(b=>b.dataset.tool===tool):null;
      const pick=proxy||original;
      if(original.disabled||pick.disabled||!pick.getClientRects().length||getComputedStyle(pick).visibility==='hidden')return;
      pick.click();
      pick.scrollIntoView({block:'center',inline:'nearest'});
      pick.focus();
    }
    return;
  }
  target?.scrollIntoView({block:'center',inline:'nearest'});target?.focus?.()});return true}
function applyPaletteFocusRequest(root,preview){const origin=session?.context?.origin||{},request=String(origin.requestId||'');if(!['sff-browser','palette-companion'].includes(origin.surface)||!request||request===paletteFocusRequest)return;paletteFocusRequest=request;focusPaletteEditorTool(origin.focus||'live-edit',origin.tool||'')}
addEventListener('message',event=>{const message=event.data||{};if(message.type==='paletteCompanionFocusTool')focusPaletteEditorTool(String(message.focus||'live-edit'),String(message.tool||''))});
function paletteCompanionBridgeSnapshot(){const host=sections.querySelector('[data-body="live-edit"]'),bank=host?.querySelector('.bank-editor'),editor=host?.querySelector('#spriteEditorMount');if(!bank||!editor)return{ready:false,reason:'The Palette Workshop editor is still loading.',panes:{}};
// A delayed companion event must never bind to a replacement control at the same position.
if(!paletteCompanionBridgeSnapshot.issueBridgeKey)paletteCompanionBridgeSnapshot.issueBridgeKey=(()=>{const issued=new WeakMap();const prefix=Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)),n=>String(n).padStart(10,'0')).join('');let counter=0;const issue=(node,pane)=>{const known=issued.get(node);if(known&&known.pane===pane)return known.key;const key=pane+':'+prefix+(++counter);issued.set(node,{pane:pane,key:key});return key};issue.matches=(item,key)=>issued.get(item)?.key===key;return issue})();
const issue=paletteCompanionBridgeSnapshot.issueBridgeKey,mark=(node,pane)=>{const marked=new Set();for(const item of node.querySelectorAll('button,input,select,textarea,summary,canvas')){if(item.matches('[data-ikm-section-switch]'))continue;item.dataset.paletteBridgeKey=issue(item,pane);marked.add(item)}for(const stray of node.querySelectorAll('[data-palette-bridge-key]'))if(!marked.has(stray))stray.removeAttribute('data-palette-bridge-key')};
mark(bank,'banks');mark(editor,'editor');const clone=node=>{const copy=node.cloneNode(true);copy.querySelectorAll('[data-ikm-section-switch]').forEach(own=>own.remove());const targets=new Map([...copy.querySelectorAll('[data-palette-bridge-key]')].map(item=>[item.dataset.paletteBridgeKey,item]));for(const item of node.querySelectorAll('[data-palette-bridge-key]')){const target=targets.get(item.dataset.paletteBridgeKey);if(!target)continue;if('value'in item){target.value=item.value;target.setAttribute('value',item.value)}if('checked'in item){target.checked=item.checked;target.toggleAttribute('checked',item.checked)}if(item.tagName==='SELECT'){for(let index=0;index<target.options.length;index++){const selected=index===item.selectedIndex;target.options[index].selected=selected;target.options[index].toggleAttribute('selected',selected)}}if(item.tagName==='TEXTAREA')target.textContent=item.value;if(item.tagName==='DETAILS')target.toggleAttribute('open',item.open);if(item.tagName==='CANVAS')try{target.style.backgroundImage='url("'+item.toDataURL()+'")';target.style.backgroundSize='100% 100%'}catch(_){}}return copy},banks=clone(bank);banks.querySelectorAll('.bank-remap-slot,.bank-remap-help').forEach(node=>node.remove());const remap=document.createElement('div'),primary=editor.querySelector('#spriteRemapPrimaryDock');if(primary)remap.append(clone(primary));const help=bank.querySelector('.bank-remap-help');if(help)remap.append(clone(help));const layer=editor.querySelector('details[data-editor-section="layers"]'),mask=editor.querySelector('details[data-editor-section="masks"]');return{ready:true,panes:{banks:banks.outerHTML,remap:remap.innerHTML,layers:layer?clone(layer).outerHTML:'',masks:mask?clone(mask).outerHTML:''}}}
function publishPaletteCompanionBridge(){vscode.postMessage({type:'paletteCompanionBridgeSnapshot',snapshot:paletteCompanionBridgeSnapshot()})}
function invokePaletteCompanionBridge(action={}){const key=String(action.key||''),eventName=String(action.event||'click'),allowed=new Set(['click','contextmenu','input','change','pointerdown','pointermove','pointerup','pointercancel','dragstart','drop']);if(!/^(?:banks|editor):\d+$/.test(key)||!allowed.has(eventName))return publishPaletteCompanionBridge();const find=()=>[...document.querySelectorAll('[data-palette-bridge-key]')].find(item=>item.dataset.paletteBridgeKey===key&&paletteCompanionBridgeSnapshot.issueBridgeKey?.matches(item,key));let target=find();if(!target){paletteCompanionBridgeSnapshot();target=find()}if(!target)return publishPaletteCompanionBridge();const init={bubbles:true,cancelable:true,button:Number(action.button)||0,buttons:Number(action.buttons)||0,shiftKey:Boolean(action.shiftKey),ctrlKey:Boolean(action.ctrlKey),metaKey:Boolean(action.metaKey)};if('value'in action&&'value'in target)target.value=String(action.value);if('checked'in action&&'checked'in target)target.checked=Boolean(action.checked);if(eventName.startsWith('pointer')&&target.tagName==='CANVAS'){const rect=target.getBoundingClientRect(),event={...init,clientX:rect.left+Math.max(0,Math.min(1,Number(action.xRatio)||0))*rect.width,clientY:rect.top+Math.max(0,Math.min(1,Number(action.yRatio)||0))*rect.height,pointerId:1,preventDefault(){},stopPropagation(){}};const handler=target['on'+eventName],capture=target.setPointerCapture;try{target.setPointerCapture=()=>{};if(typeof handler==='function')handler.call(target,event)}finally{target.setPointerCapture=capture}}else if(eventName==='dragstart'||eventName==='drop'){const handler=target['on'+eventName],rect=target.getBoundingClientRect(),dragEvent={...init,clientX:rect.left+Math.max(0,Math.min(1,Number(action.xRatio)||0))*rect.width,clientY:rect.top+Math.max(0,Math.min(1,Number(action.yRatio)||0))*rect.height,dataTransfer:{files:[],setData(){},getData(){return''}},preventDefault(){},stopPropagation(){}};if(typeof handler==='function')handler.call(target,dragEvent)}else if(eventName==='click'||eventName==='contextmenu')target.dispatchEvent(new MouseEvent(eventName,init));else target.dispatchEvent(new Event(eventName,{bubbles:true,cancelable:true}));if(eventName!=='input'&&(!eventName.startsWith('pointer')||eventName==='pointerup'||eventName==='pointercancel')&&eventName!=='dragstart')requestAnimationFrame(()=>requestAnimationFrame(publishPaletteCompanionBridge))}
addEventListener('message',event=>{const message=event.data||{};if(message.type==='paletteCompanionBridgeAction'){if(message.action?.kind==='snapshot')publishPaletteCompanionBridge();else invokePaletteCompanionBridge(message.action)}});
let bankUnselectedDisclosureOpen=false;
function enhanceDualBankEditor(){
 const host=sections.querySelector('[data-body="live-edit"]'),layout=host?.querySelector('.live-layout');if(!host||!layout||!live?.available||!Array.isArray(live.colors)||!Array.isArray(live.paletteBanks))return;
 layout.classList.add('dual-bank-live');const preview=layout.querySelector('.live-preview'),controls=[...layout.children].find(child=>child!==preview&&!child.matches('.live-ab-dock,.pw-head,[data-pane-divider]'));if(!controls)return;controls.classList.add('live-controls');if(controls.querySelector('.bank-editor'))return;
 const banks=live.paletteBanks,activePhysical=Number(live.palette.physicalIndex),archiveIdentity=archiveBankIdentity(session?.target,null);
 if(dualBankUi.recoveryAttempted!==archiveIdentity){
  dualBankUi.recoveryAttempted=archiveIdentity;
  const saved=vscode.getState()||{},stored=saved.bankBWorkingDraft,storedArchive=storedBankBArchive(stored?.archiveIdentity);
  const recoveries=Array.isArray(saved.bankBRecoveryDrafts)?saved.bankBRecoveryDrafts:[];
  const legacyDirty=stored?.scratch?JSON.stringify(stored.colors)!==stored.scratch.colorsStamp:Boolean(stored);
  const retainEarlier=storedArchive&&stored.archiveIdentity!==archiveIdentity&&(stored.dirty??legacyDirty)&&
    !recoveries.some(record=>record.archiveIdentity===stored.archiveIdentity);
  dualBankUi.recoveryOverflow=Boolean(retainEarlier&&recoveries.length>=8);
  if(retainEarlier&&!dualBankUi.recoveryOverflow){
   vscode.setState({...saved,bankBRecoveryDrafts:[...recoveries,stored]});
  }
  if(stored?.archiveIdentity===archiveIdentity&&/^[a-f0-9]{64}$/.test(session?.target?.byteHash||'')&&
    (stored.physicalIndex===null||banks.some(item=>item.physicalIndex===stored.physicalIndex))){
   try{
    const map=storedBankBLayout(stored.map);
    dualBankUi.colorsB={physicalIndex:stored.physicalIndex,colors:exactColors(stored.colors)};
    dualBankUi.bankBPhysical=stored.physicalIndex;dualBankUi.bankBIdentity=archiveBankIdentity(session?.target,stored.physicalIndex);
    dualBankUi.bankBIndexMap=map.slice();dualBankUi.bankBLinkOrder=null;
    if(stored.linkOrder&&stored.physicalIndex!==null)dualBankUi.bankBLinkOrder=storedBankBLayout(stored.linkOrder);
    dualBankUi.scratch=stored.scratch||null;dualBankUi.recoveredWorkingBank=true;
   }catch{/* Invalid webview state is ignored. */}
  }
 }retargetPreviewBank(dualBankUi,session?.target,activePhysical);if(!banks.some(item=>item.physicalIndex===dualBankUi.bankAPhysical))dualBankUi.bankAPhysical=activePhysical;const bankA=banks.find(item=>item.physicalIndex===dualBankUi.bankAPhysical)||banks[0];if(!bankA)return;if(dualBankUi.bankBPhysical!==null&&!banks.some(item=>item.physicalIndex===dualBankUi.bankBPhysical)){dualBankUi.bankBPhysical=null;dualBankUi.colorsB=null}const bankB=dualBankUi.bankBPhysical===null?null:banks.find(item=>item.physicalIndex===dualBankUi.bankBPhysical)||null;
 const bankBIdentity=archiveBankIdentity(session?.target,bankB?.physicalIndex??null);if(dualBankUi.bankBIdentity!==bankBIdentity){dualBankUi.bankBIdentity=bankBIdentity;dualBankUi.bankBLinkOrder=bankB?identityIndexMap():null;invalidateBankImageLink();dualBankUi.scratch=null;dualBankUi.recoveredWorkingBank=false;dualBankUi.colorsB=null;dualBankUi.bankBIndexMap=identityIndexMap();dualBankUi.bankBUndo=[];dualBankUi.bankBRedo=[]}
 // Bank A shows the palette as it is being edited: the retained draft when this palette has one, otherwise the saved colors.
 const savedA=bankA.colors.map(color=>color.slice()),bankAIsOpen=bankA.physicalIndex===activePhysical&&!live.candidateReadOnly;
 const lockedA=index=>(live.interaction?.lockedIndexes||[0]).includes(index);
 const sameColor=(left,right)=>Boolean(left&&right)&&left.every((value,channel)=>value===right[channel]);
 const retainedB=dualBankUi.colorsB&&dualBankUi.colorsB.physicalIndex===dualBankUi.bankBPhysical?dualBankUi.colorsB.colors:null,colorsA=(bankAIsOpen&&live.previewDirty&&live.colors?live.colors:bankA.colors).map(color=>color.slice()),colorsB=(retainedB||(bankB?bankB.colors:Array.from({length:256},()=>[0,0,0,0]))).map(color=>color.slice());dualBankUi.colorsB={physicalIndex:dualBankUi.bankBPhysical,colors:colorsB};
 // Colors on their way to the draft are already in live.colors. A kept color needs no temporary copy, so the draft always decides.
 if(dualBankUi.selection.bank==='A'&&bankAIsOpen&&dualBankUi.selection.indices.length&&!lockedA(dualBankUi.selection.indices[0]))dualBankUi.workingColor=colorsA[dualBankUi.selection.indices[0]].slice();
 const root=document.createElement('section');root.className='bank-editor';root.setAttribute('aria-label','Palette banks and live color editor');root.innerHTML='<div class="bank-actions bank-actions-primary"><button id="focusPixelTools">Image tools</button><button id="focusLayers">Layers</button><button id="focusMasks">CS masks</button><button id="openAssetBrowser">Open Browser…</button></div><div class="bank-toolbar"><b>Palette banks & color editor</b><label>Bank A <select id="bankASelect"></select></label><label>Bank B <select id="bankBSelect"></select></label><button id="cloneBank">Clone A → B</button><label title="Temporarily show Bank B using Bank A colors. This is not saved and does not create an SFF palette link."><input id="followBank" type="checkbox"> Link B preview to A</label><button id="previewBank" aria-pressed="false">Preview B</button><button id="adoptBank">Use B as current draft…</button></div><p class="bank-note muted">Bank A is read-only; Bank B is local. Save B as New stages a copy. Overwrite changes the SFF. Both ask first. <span data-ikm-help="Palette banks" data-ikm-help-mode="popover">Bank A shows a saved palette; changing a color there makes only a temporary working color. Bank B edits stay in this Workshop, with their own Undo Bank B. The sprite shows Bank A, or your unsaved draft of it. Preview A shows the saved colors; Preview B shows Bank B until you stop it. Save B as New Palette stages a PNG; the SFF changes only when you build and adopt the plan. Overwrite Selected Palette changes that palette in the SFF once you confirm. Palette Undo works while this Workshop stays open and nothing else changes the SFF. Both saves are off while Link B preview to A is on, or while moved Bank B colors stay connected to the sprite. Overwrite also needs a palette in Bank B.</span></p><div class="bank-pair"><section class="bank-card" data-bank-card="A"><h4>Bank A · source '+esc(bankA.group)+','+esc(bankA.number)+'</h4><div class="bank-card-content"><div class="bank-grid" data-bank-grid="A" role="grid" aria-label="Palette bank A"></div><div class="bank-side-tools"><b>Source tools</b><button id="sideCloneBank">Clone A → B</button><button id="sidePreviewA">Preview A</button><span class="muted">Drag one or several colors into Bank B. Bank A is never edited here.</span></div></div></section><section class="bank-card" data-bank-card="B"><h4>Bank B · '+(bankB?'editable '+esc(bankB.group)+','+esc(bankB.number):'None · empty scratch')+'</h4><div class="bank-card-content"><div class="bank-grid" data-bank-grid="B" role="grid" aria-label="Palette bank B"></div><div class="bank-side-tools" id="bankImageToolsSlot"><b>Image tools</b><span class="muted">Tools load from the indexed sprite preview.</span></div></div></section></div><div class="bank-color-editor"><div class="bank-picker"><canvas class="bank-sv" id="bankSv" width="176" height="128" aria-label="Saturation and value field"></canvas><canvas class="bank-hue" id="bankHue" width="20" height="128" aria-label="Vertical hue strip"></canvas><div class="bank-compare"><label>New <output id="bankNew"></output></label><label><span id="bankCurrentLabel">Current</span> <output id="bankCurrent"></output></label></div></div><div class="bank-fields" id="bankFields"></div></div><div class="bank-actions"><button id="undoBank" '+(live.canUndo?'':'disabled')+' title="Undo the last color change in this palette draft. Project Undo is separate.">Undo Color</button><button id="redoBank" '+(live.canRedo?'':'disabled')+' title="Redo the last undone color change in this palette draft.">Redo Color</button></div><p class="bank-status muted" id="bankStatus" role="status" aria-live="polite"></p>';
 controls.prepend(root);const bankASide=root.querySelector('[data-bank-card="A"] .bank-side-tools');bankASide.className='bank-remap-slot';bankASide.id='bankRemapPrimarySlot';bankASide.setAttribute('aria-label','Remappen pairs beside Bank A');bankASide.innerHTML='<span class="muted">Remappen controls load with the indexed sprite.</span><button id="sideCloneBank" hidden>Clone A → B</button><button id="sidePreviewA" hidden>Preview A</button>';const sourceSelector=root.querySelector('#bankASelect'),selector=root.querySelector('#bankBSelect');for(const item of banks){const option=document.createElement('option');option.value=item.physicalIndex;option.textContent=item.group+','+item.number+(item.linked?' · linked to '+item.ownerPhysicalIndex:'');sourceSelector.append(option)}const none=document.createElement('option');none.value='';none.textContent='None · empty scratch';selector.append(none);for(const item of banks){const option=document.createElement('option');option.value=item.physicalIndex;option.textContent=item.group+','+item.number+(item.linked?' · linked to '+item.ownerPhysicalIndex:'');selector.append(option)}sourceSelector.value=String(bankA.physicalIndex);sourceSelector.onchange=()=>{dualBankUi.bankAPhysical=Number(sourceSelector.value);dualBankUi.selection={bank:'A',indices:[1],anchor:1};enhanceRefresh()};selector.value=bankB?String(bankB.physicalIndex):'';selector.onchange=()=>{
  if(dualBankUi.scratch&&JSON.stringify(bankBScratchColors())!==dualBankUi.scratch.colorsStamp&&root.querySelector('#bankScratchReplace')?.checked!==true){
   selector.value='';status('Save local scratch changes or check Replace local Bank B before switching.');return;
  }
  dualBankUi.scratch=null;dualBankUi.recoveredWorkingBank=false;if(!dualBankUi.recoveryOverflow)vscode.setState({...vscode.getState(),bankBWorkingDraft:null});dualBankUi.bankBPhysical=selector.value===''?null:Number(selector.value);dualBankUi.colorsB=null;dualBankUi.selection={bank:'B',indices:[1],anchor:1};enhanceRefresh()};
 let bankDraftTools;
 const bankBOptions=document.createElement('div');bankBOptions.className='bank-b-options';bankBOptions.innerHTML='<label title="Keep sprite pixels connected to their original colors while Bank B indexes are rearranged. Preview-only until a reviewed all-attached-sprites reindex is approved."><input id="retainBankBValues" type="checkbox"> Retain color values</label><label title="On inserts and shifts surrounding colors. Off swaps or rotates only the selected and destination indexes."><input id="offsetBankBColors" type="checkbox"> Offset colors</label><button id="undoBankB" type="button">Undo Bank B</button><button id="redoBankB" type="button">Redo Bank B</button><span class="muted">Bank B is a local workspace. These controls never write an embedded palette.</span>';const bankBContent=root.querySelector('[data-bank-card="B"] .bank-card-content');bankBContent.append(bankBOptions);const bankLink=document.createElement('button');bankLink.id='bankLinkIndexedImage';bankLink.type='button';bankLink.textContent='Link indexed image to Bank B…';bankBOptions.append(bankLink);
 bankLink.onclick=()=>{if(bankLink.disabled)return;invalidateBankImageLink();paletteImageLink.open(bankLink,{bank:{revision:bankLinkRevision,renderer:bankLinkRenderer,archiveHash:session.target.byteHash,physicalIndex:bankB.physicalIndex,layout:dualBankUi.bankBLinkOrder.slice(),colors:colorsB.map(color=>color.slice())}})};
 const suggestedGroup=bankB?.group??bankA.group,usedInGroup=banks.filter(item=>item.group===suggestedGroup).map(item=>Number(item.number)),suggestedNumber=Math.min(65535,usedInGroup.length?Math.max(...usedInGroup)+1:0),bankBSave=document.createElement('div');bankBSave.className='bank-b-save';bankBSave.innerHTML='<label>Name<input id="bankBSaveName" maxlength="128" value="New palette"></label><label>Group<input id="bankBSaveGroup" type="number" min="0" max="65535" value="'+suggestedGroup+'"></label><label>Index<input id="bankBSaveNumber" type="number" min="0" max="65535" value="'+suggestedNumber+'"></label><button id="saveBankBNew" type="button">Save B as New Palette…</button><button id="overwriteBankB" type="button">Overwrite Selected Palette…</button>';bankBContent.append(bankBSave);root.querySelector('#adoptBank').hidden=true;
 root.querySelector('#adoptBank')?.remove();
 sourceSelector.addEventListener('change',()=>{dualBankUi.workingColor=null;pickerOriginal=null},{capture:true});
 const colorActions=document.createElement('div');colorActions.className='bank-actions bank-working-color-actions';colorActions.innerHTML='<button id="useWorkingRemapOld" type="button">Use working color as Remap Old</button><button id="useWorkingRemapNew" type="button">Use working color as Remap New</button><span class="muted" id="workingColorNote">Bank A adjustments are a temporary working color and never alter Bank A.</span>';root.querySelector('.bank-color-editor').after(colorActions);const focusLabel=document.createElement('label');focusLabel.id='focusSelectedColorsLabel';focusLabel.title='Darken every sprite color except the selected Bank A or Bank B indexes. This changes only the preview.';focusLabel.innerHTML='<input id="focusSelectedColors" type="checkbox"> Darken unselected sprite colors';const lightenLabel=document.createElement('label');lightenLabel.id='lightenSelectedColorsLabel';lightenLabel.title='Lighten every sprite color except the selected Bank A or Bank B indexes. This changes only the preview.';lightenLabel.innerHTML='<input id="lightenSelectedColors" type="checkbox"> Lighten unselected sprite colors';
 const colors=bank=>bank==='A'?colorsA:(dualBankUi.followA?colorsA:colorsB),bankBLocks=()=>mappedLockedSwatchIndexes(live.interaction?.lockedIndexes||[],dualBankUi.bankBLinkOrder||dualBankUi.bankBIndexMap),locked=(bank,index,mappedLocks)=>bank==='A'||dualBankUi.followA||mappedLocks.has(index);
 function useSpriteIndex(index,button=0,color=null){const editor=preview.querySelector('#spriteEditorMount'),remap=preview.querySelector('#spriteRemapPrimaryDock'),detail={index,button,color,result:null},assign=remap?.ikemakerUseSpriteIndex||editor?.ikemakerUseSpriteIndex;if(typeof assign==='function')detail.result=assign(index,button,color);else if(editor)editor.dispatchEvent(new CustomEvent('ikemaker-use-sprite-index',{detail}));if(detail.result?.tool==='remap')status('Remappen pair '+(detail.result.pair+1)+': old/source '+detail.result.from+' · new/replacement '+detail.result.to);return detail.result}
 function useWorkingColorForRemap(button){const editor=preview.querySelector('#spriteEditorMount'),toolButton=editor?.querySelector('.sprite-tools [data-tool="remap"]');toolButton?.click();dualBankUi.workingRemapButton=button;const index=dualBankUi.selection.indices[0]??1,result=useSpriteIndex(index,button,activeColor().slice());status(result?.tool==='remap'?'Working color assigned to Remappen '+(button===2?'new/replacement':'old/source')+'.':'Remappen tools are still loading. Try again in a moment.')}
 function rgbaCss(c){return 'rgba('+c[0]+','+c[1]+','+c[2]+','+(c[3]/255)+')'}function status(message){root.querySelector('#bankStatus').textContent=message}
 function bankStamp(){return JSON.stringify([dualBankUi.bankBIdentity,dualBankUi.scratch?.draftId,colorsB,dualBankUi.bankBIndexMap])}
 function bankBScratchColors(table=colorsB){const copy=exactColors(table);copy[0]=[0,0,0,0];return copy}
 function persistBankBWorking(){
  if(!/^[a-f0-9]{64}$/.test(session?.target?.byteHash||'')||dualBankUi.recoveryOverflow)return;
  const scratch=dualBankUi.scratch;
  const dirty=scratch?JSON.stringify(bankBScratchColors())!==scratch.colorsStamp||dualBankUi.bankBIndexMap.some((index,at)=>index!==at):
    dualBankUi.bankBUndo.length>0||dualBankUi.recoveredWorkingBank;
  vscode.setState({...vscode.getState(),bankBWorkingDraft:{archiveIdentity,physicalIndex:dualBankUi.bankBPhysical,colors:colorsB,
    map:dualBankUi.bankBIndexMap,linkOrder:dualBankUi.bankBLinkOrder,scratch,dirty}});
 }
 function bankBSnapshot(){return bankGestureSnapshot('B',colorsB,dualBankUi.bankBIndexMap,dualBankUi.selection,null,dualBankUi.bankBLinkOrder)}
 function pushBankBUndo(snapshot=bankBSnapshot()){dualBankUi.bankBUndo.push(bankGestureSnapshot('B',snapshot.colors,snapshot.indexMap||dualBankUi.bankBIndexMap,snapshot.selection||dualBankUi.selection,null));if(dualBankUi.bankBUndo.length>30)dualBankUi.bankBUndo.shift();dualBankUi.bankBRedo=[];syncBankBPolicy()}
 function finishBankBGesture(snapshot,moved,control){
  if(snapshot?.bank!=='B'||(!moved&&!bankGestureChanged(snapshot,bankBSnapshot())))return false;
  dualBankUi.bankBLinkOrder=moved&&snapshot.linkOrder?composeIndexMaps(snapshot.linkOrder,moved):null;
  const group=control?paletteColorGroupFor(JSON.stringify(['B',dualBankUi.bankBIdentity,dualBankUi.selection.indices,control])):null;
  const joined=Boolean(group)&&dualBankUi.bankBGroup===group&&dualBankUi.bankBUndo.length>0&&!dualBankUi.bankBRedo.length;dualBankUi.bankBGroup=group;
  const changed=joined||recordBankGesture(dualBankUi.bankBUndo,dualBankUi.bankBRedo,snapshot,bankBSnapshot(),30);
  if(changed){invalidateBankImageLink();persistBankBWorking();syncBankBPolicy()}
  return changed;
 }
 function restoreBankB(from,to,label){breakPaletteColorGroup();dualBankUi.bankBGroup=null;const snapshot=stepBankHistory(from,to,bankBSnapshot());if(!snapshot)return;colorsB.splice(0,256,...snapshot.colors.map(color=>color.slice()));dualBankUi.bankBIndexMap=snapshot.indexMap.slice();dualBankUi.bankBLinkOrder=snapshot.linkOrder?.slice()||null;invalidateBankImageLink();dualBankUi.selection={bank:snapshot.selection.bank,indices:snapshot.selection.indices.slice(),anchor:snapshot.selection.anchor};persistBankBWorking();drawBanks();drawControls();syncBankBPolicy();refreshPreview();status(label)}
 function syncBankBPolicy(){bankLink.disabled=!bankB||dualBankUi.followA||!dualBankUi.bankBLinkOrder;
 bankLink.title=bankLink.disabled?'Load an embedded palette in Bank B, turn off Follow A and use swatch reorders only.':'Review a new PNG using this exact Bank B reorder.';
 root.querySelector('#retainBankBValues').checked=dualBankUi.retainColorValues;root.querySelector('#offsetBankBColors').checked=dualBankUi.offsetColors;root.querySelector('#undoBankB').disabled=!dualBankUi.bankBUndo.length;root.querySelector('#redoBankB').disabled=!dualBankUi.bankBRedo.length;const mapped=dualBankUi.bankBIndexMap.some((value,index)=>value!==index),saveNew=root.querySelector('#saveBankBNew'),overwrite=root.querySelector('#overwriteBankB');saveNew.disabled=dualBankUi.followA||mapped;saveNew.title=dualBankUi.followA?'Turn off Follow A before saving Bank B.':mapped?'Preview B uses retained color connections. Restore an identity layout or use Index Layout & Migration so saved output cannot diverge from the preview.':'Stage a separately named lossless RGBA indexed PNG source at the exact group and index; the active SFF stays unchanged until build.';overwrite.disabled=!bankB||dualBankUi.followA||mapped;overwrite.title=!bankB?'Select an embedded palette for Bank B first.':mapped?'Retained color connections require an all-attached-sprites reindex before overwrite.':dualBankUi.followA?'Turn off Follow A before overwriting Bank B.':'Explicitly replace only the selected Bank B palette after confirmation.';if(typeof syncPaletteHistoryOwners==='function')syncPaletteHistoryOwners()}
 let pickerOriginal=null;
 // The saved color of one slot, or null where there is no saved palette. Moved Bank B colors keep their own saved color.
 const savedSlot=(bank,index)=>bank==='A'?savedA[index]||null:bankB?bankB.colors[dualBankUi.bankBIndexMap.indexOf(index)]||null:null;
 const picker=setupSharedPicker({root,ui:dualBankUi,status,activeColor:()=>activeColor(),colors:bank=>colors(bank),saved:savedSlot,
  locked:(bank,index)=>bank==='A'?lockedA(index):locked('B',index,bankBLocks()),groupScope:()=>live.interaction?.scope==='group',
  kind:bank=>bank==='A'?bankAIsOpen?'working copy':'temporary color only':dualBankUi.followA?'follows A':bankB?'local copy of '+bankB.group+','+bankB.number:'scratch',
  hsv:c=>hsv(c),begin:()=>{controlBefore=colorGestureSnapshot()},apply:(color,final)=>applyColor(color,final),redraw:()=>{drawBankSelection();drawControls();refreshPreview()},
  activated:()=>{pendingUsedSelection=null;pickerOriginal=null;controlBefore=null;drawBankSelection();refreshPreview();showIndexNavigator()},gestures:ed=>setupPickerGestures(ed),
  resetAll:bank=>{
   if(bank==='A'){dropPaletteColors();dualBankUi.workingColor=null;post('interactionReset');return status('Unsaved colors were dropped. The SFF was not changed.')}
   const before=bankBSnapshot(),mappedLocks=bankBLocks();let count=0;
   for(let index=0;index<256;index++){const original=savedSlot('B',index);if(original&&!locked('B',index,mappedLocks)&&!sameColor(original,colorsB[index])){colorsB[index]=original.slice();count++}}
   finishBankBGesture(before);drawBanks();drawControls();syncBankBPolicy();refreshPreview();status(count+' Bank B colors returned to the loaded palette. Undo Bank B restores them.')}});
 const followsPreview=()=>dualBankUi.selection.bank==='B'&&dualBankUi.followA;
 if(preview.ikemakerSpriteColorPicked)preview.removeEventListener('ikemaker-sprite-color-picked',preview.ikemakerSpriteColorPicked);preview.ikemakerSpriteColorPicked=event=>{pendingUsedSelection=null;const index=Math.max(0,Math.min(255,Number(event.detail?.index)||0)),bank=dualBankUi.previewB?'B':'A';dualBankUi.selection={bank,indices:[index],anchor:index};dualBankUi.workingRemapButton=event.detail?.button===2?2:0;dualBankUi.workingColor=bank==='A'?colorsA[index].slice():null;pickerOriginal=(bank==='B'?colorsB:savedA)[index]?.slice()||null;drawBankSelection();drawControls();refreshPreview();status('Picked sprite index '+index+' into the '+(event.detail?.button===2?'secondary/new':'primary/old')+' color slot.')};preview.addEventListener('ikemaker-sprite-color-picked',preview.ikemakerSpriteColorPicked);
 function select(bank,index,event){breakPaletteColorGroup();paletteColorWorking=false;pendingUsedSelection=null;const s=dualBankUi.selection,same=s.bank===bank,current=same?s.indices:[],anchor=same?s.anchor:null;let next;if(event.shiftKey&&anchor!==null){const range=[];for(let at=Math.min(anchor,index);at<=Math.max(anchor,index);at++)range.push(at);next=(event.ctrlKey||event.metaKey)?[...new Set([...current,...range])]:range;dualBankUi.selection={bank,indices:next,anchor}}else if(event.ctrlKey||event.metaKey){next=current.includes(index)?current.filter(value=>value!==index):[...current,index].sort((a,b)=>a-b);dualBankUi.selection={bank,indices:next,anchor:index}}else dualBankUi.selection={bank,indices:[index],anchor:index};dualBankUi.workingRemapButton=event.button===2?2:0;dualBankUi.workingColor=bank==='A'?colorsA[index].slice():null;pickerOriginal=(bank==='B'?colorsB:savedA)[index].slice();useSpriteIndex(index,dualBankUi.workingRemapButton,colors(bank)[index]);drawBankSelection();drawControls();refreshPreview();showIndexNavigator()}
 let pendingUsedSelection=null;
 function selectSwatches(bank,indexes,label){
  pendingUsedSelection=null;
  const clean=[...new Set(indexes)].filter(index=>Number.isInteger(index)&&index>0&&index<256).sort((a,b)=>a-b);
  dualBankUi.selection={bank,indices:clean,anchor:clean[0]??null};
  dualBankUi.workingColor=null;pickerOriginal=clean.length?(bank==='B'?colorsB:savedA)[clean[0]].slice():null;
  drawBankSelection();drawControls();refreshPreview();status(label+' · '+clean.length+' swatches selected. Index 0 stays protected.');
 }
 let swatchFillRgb=null;
 function swatchAction(detail){
  const bank=dualBankUi.selection.bank;
  if(detail.action==='scope'){pendingUsedSelection=Date.now()+'-'+Math.random().toString(16).slice(2);post('interactionSelectUsed',{scope:detail.scope,expectedHash:session.target?.byteHash,revision:session.revision,requestId:pendingUsedSelection});return}
  pendingUsedSelection=null;
  if(detail.action==='variations'){const panel=host.querySelector('#groupedPaletteVariations');if(!panel)return status('Grouped variation controls are still loading.');panel.open=true;if(!document.dispatchEvent(new CustomEvent('ikmDockShow',{detail:'ptVariations',cancelable:true})))return;panel.scrollIntoView({block:'nearest'});panel.querySelector('summary')?.focus();return}
  if(detail.action==='used-visible'){selectSwatches(dualBankUi.previewB?'B':'A',detail.indexes||[],'Visible image colors');return}
  if(detail.action==='copy-to-b'){if(bank!=='A'||!dualBankUi.selection.indices.length)return status('Select Bank A swatches to copy their selection into Bank B.');if(dualBankUi.followA)return status('Turn off Follow A before selecting Bank B colors for editing.');selectSwatches('B',dualBankUi.selection.indices.map(index=>dualBankUi.bankBIndexMap[index]),'Copied selection to Bank B; colors unchanged');return}
  if(detail.action==='invert'){selectSwatches(bank,invertSwatchIndexes(dualBankUi.selection.indices),'Inverted '+bank+' swatch selection (not an unused-color audit)');return}
  if(detail.action==='fill'){
   if(bank!=='B')return status('Bank A is read-only. Copy selection to Bank B to keep its existing colors, or clone A into B.');
   if(dualBankUi.followA)return status('Turn off Follow A before filling Bank B.');
   if(!dualBankUi.selection.indices.length)return status('Select swatches to fill first.');
   if(!swatchFillRgb)return status('Choose a Fill color before filling selected Bank B swatches.');
   const before=bankBSnapshot(),result=fillSwatchRgb(colorsB,dualBankUi.selection.indices,swatchFillRgb,bankBLocks());
   if(!result.changed.length)return status('No editable RGB values changed. Locked colors and transparency are preserved.');
   colorsB.splice(0,256,...result.colors);finishBankBGesture(before);drawBanks();drawControls();syncBankBPolicy();refreshPreview();
   status('Filled '+result.changed.length+' Bank B swatches. Alpha, index 0 and locked colors were preserved. Undo Bank B restores this edit; save separately.');
  }
 }
 if(preview.ikemakerPaletteSelectionAction)preview.removeEventListener('ikemaker-palette-selection-action',preview.ikemakerPaletteSelectionAction);
 preview.ikemakerPaletteSelectionAction=event=>{try{swatchAction(event.detail||{})}catch(error){status(error.message)}};
 preview.addEventListener('ikemaker-palette-selection-action',preview.ikemakerPaletteSelectionAction);
 const selectionTools=document.createElement('div');selectionTools.className='bank-actions';selectionTools.setAttribute('aria-label','Swatch selection tools');
 for(const [action,label] of [['used-visible','Select visible image colors'],['invert','Invert swatch selection'],['copy-to-b','Copy selection to B'],['fill','Fill selected RGB']]){
  const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.swatchAction=action;
  button.title=action==='fill'?'Choose a Fill color, then replace RGB in the editable Bank B selection. Alpha and locked colors are preserved.':action==='invert'?'Select the other nonzero slots in the active bank. This does not certify they are unused elsewhere.':'Select exact palette slots in the on-screen image, including unsaved layer edits.';
  button.onclick=()=>{try{if(action==='used-visible'){const editor=preview.querySelector('#spriteEditorMount');if(!editor?.ikemakerVisibleSwatches)return status('Load an indexed sprite to select its used swatches.');swatchAction({action,indexes:editor.ikemakerVisibleSwatches()})}else swatchAction({action})}catch(error){status(error.message)}};
  selectionTools.append(button);
 }
 const fillButton=selectionTools.querySelector('[data-swatch-action="fill"]');fillButton.disabled=true;const fillLabel=document.createElement('label');fillLabel.textContent='Fill color ';const fillColor=document.createElement('input');fillColor.type='color';fillColor.value='#000000';fillColor.setAttribute('aria-label','Selected swatch fill color');fillColor.onchange=()=>{swatchFillRgb=[1,3,5].map(at=>parseInt(fillColor.value.slice(at,at+2),16));fillButton.disabled=false;status('Fill color chosen. Use Fill selected RGB to preview it in editable Bank B. Alpha stays unchanged.')};fillLabel.append(fillColor);selectionTools.append(fillLabel);
 const useFillColor=document.createElement('button');useFillColor.type='button';useFillColor.textContent='Use this fill color';useFillColor.onclick=fillColor.onchange;selectionTools.append(useFillColor);
 root.querySelector('.bank-toolbar').after(selectionTools);
 const placementPanel=document.createElement('details');
 placementPanel.id='bankPlacement';
 placementPanel.innerHTML='<summary>Place colors in Bank B</summary><div class="bank-actions"><label>Destination index <input id="bankPlacementIndex" type="number" min="1" max="255" step="1" value="1" required></label><label>Placement <select id="bankPlacementMode"><option value="replace">Replace A → B / Swap within B</option><option value="insert-before">Insert before</option><option value="insert-after">Insert after</option></select></label><button id="placeBankSelection" type="button">Place selected swatches</button><button id="chooseBankBFile" type="button">Load palette file here…</button></div><p class="muted">Choose a destination from 1–255. Arrow keys move between swatches. Shift+Arrow extends a range, Ctrl+Space toggles one swatch, Alt+Arrow opens placement from A or nudges the selected B block, and Escape clears the selection.</p>';
 selectionTools.after(placementPanel);
 const placementIndex=placementPanel.querySelector('#bankPlacementIndex'),placementMode=placementPanel.querySelector('#bankPlacementMode');
 function placementDestination(){if(!placementIndex.checkValidity())throw Error('Choose a whole-number Bank B destination from 1 to 255.');return placementIndex.valueAsNumber}
 function focusSwatch(bank,index){dualBankUi.focusIndex[bank]=index;const grid=root.querySelector('[data-bank-grid="'+bank+'"]');[...grid.children].forEach((button,at)=>button.tabIndex=at===index?0:-1);grid.children[index]?.focus()}
 placementPanel.querySelector('#placeBankSelection').onclick=()=>{try{const s=dualBankUi.selection;applyBankPlacement({bank:s.bank,indices:s.indices},'B',placementDestination(),placementMode.value,true);if(dualBankUi.selection.bank==='B')focusSwatch('B',dualBankUi.selection.indices[0]??1)}catch(error){status(error.message)}};
 placementPanel.querySelector('#chooseBankBFile').onclick=()=>{try{if(dualBankUi.followA)throw Error('Turn off Follow A before loading a palette file.');const destination=placementDestination(),requestId=Date.now()+'-'+Math.random().toString(16).slice(2);dualBankUi.dropRequest=requestId;dualBankUi.dropBaseline=bankStamp();status('Choose a palette file for Bank B.');post('paletteChooseBankBFile',{requestId,destination,placement:placementMode.value,target:{byteHash:session?.target?.byteHash||'',byteLength:session?.target?.byteLength}})}catch(error){status(error.message)}};
 root.addEventListener('keydown',event=>{
  const swatch=event.target.closest?.('[data-bank-grid] button');if(!swatch)return;
  const bank=swatch.dataset.bank,index=Number(swatch.dataset.index),next=bankGridDestination(index,event.key);
  if(event.key==='Escape'){event.preventDefault();selectSwatches(bank,[],'Cleared Bank '+bank+' selection');return}
  if(event.altKey&&event.key.startsWith('Arrow')){
   event.preventDefault();
   if(!dualBankUi.selection.indices.length||dualBankUi.selection.bank!==bank)select(bank,index,event);
   if(bank==='B'){
    const selection=dualBankUi.selection,first=Math.min(...selection.indices),destination=bankGridDestination(first,event.key);
    if(destination===first||destination<1)return status('The selection cannot move farther in that direction.');
    const previous=bankStamp();
    applyBankPlacement({bank,indices:selection.indices},'B',destination,'replace',false);
    if(bankStamp()!==previous)focusSwatch('B',dualBankUi.selection.indices[0]);
    return;
   }
   placementPanel.open=true;placementIndex.value=String(Math.max(1,next??index));placementIndex.focus();placementIndex.select();return;
  }
  if((event.ctrlKey||event.metaKey)&&event.key===' '){event.preventDefault();select(bank,index,event);return}
  if(next===null)return;
  event.preventDefault();
  if(event.shiftKey){if(dualBankUi.selection.bank!==bank||dualBankUi.selection.anchor===null)select(bank,index,{button:0});select(bank,next,event)}
  focusSwatch(bank,next);
 });
 const receiveUsedSelection=event=>{
  if(!root.isConnected){removeEventListener('message',receiveUsedSelection);return}
  const message=event.data;
  if(message?.type!=='paletteUsedSelection'||!pendingUsedSelection||message.requestId!==pendingUsedSelection)return;
  if(message.revision!==session.revision||message.expectedHash!==session.target?.byteHash||message.archiveHash!==session.target?.byteHash||message.palette?.physicalIndex!==bankA.physicalIndex||message.palette?.group!==bankA.group||message.palette?.number!==bankA.number)return status('The palette or source changed during color selection. Request the selection again.');
  dualBankUi.previewB=false;selectSwatches('A',message.indexes||[],message.scope+' saved-source colors'+(message.complete?'':' · incomplete coverage; no unused-color claim'));
  preview.dispatchEvent(new CustomEvent('ikemaker-palette-used-selection-accepted',{bubbles:true,detail:message}));
 };
 addEventListener('message',receiveUsedSelection);
 function drawBankSelection(){bankDraftTools?.update();for(const bank of ['A','B']){const selected=dualBankUi.selection.bank===bank,set=new Set(selected?dualBankUi.selection.indices:[]),grid=root.querySelector('[data-bank-grid="'+bank+'"]');[...grid.children].forEach((button,index)=>{button.classList.toggle('selected',set.has(index));button.setAttribute('aria-selected',String(set.has(index)))});root.querySelector('[data-bank-card="'+bank+'"]').classList.toggle('active',selected)}picker.remember();picker.label()}
  function clearDropCues(){root.querySelectorAll('.drop-replace,.drop-before,.drop-after').forEach(node=>node.classList.remove('drop-replace','drop-before','drop-after'))}function placementFor(button,event){const rect=button.getBoundingClientRect();return dropPlacement(event.clientX,rect.left,rect.width)}async function droppedFiles(event,bank,index,placement){const files=[...(event.dataTransfer?.files||[])];if(!files.length)return false;if(bank!=='B'||index===0){status('External palette files can only be dropped into editable Bank B indexes.');return true}if(files.length!==1){status('Drop one palette file here. Use Add Palettes for multi-file batches.');return true}const file=files[0],bytes=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(reader.error||new Error('The dropped file could not be read.'));reader.onload=()=>resolve(String(reader.result||'').split(',').pop()||'');reader.readAsDataURL(file)}),requestId=Date.now()+'-'+Math.random().toString(16).slice(2);dualBankUi.dropRequest=requestId;dualBankUi.dropBaseline=bankStamp();status('Inspecting '+file.name+'…');post('paletteDropFiles',{requestId,destination:index,placement,files:[{name:file.name,size:file.size,bytes}],target:{byteHash:session?.target?.byteHash||'',byteLength:session?.target?.byteLength}});return true}
  function paintSwatch(button,bank,index,color,mappedLocks){
  button.style.setProperty('background-color',rgbaCss(color),'important');const edited=bank==='A'&&!sameColor(color,savedA[index]);
  if(edited){button.dataset.edited='true';button.style.setProperty('background-image','linear-gradient(135deg,'+rgbaCss([...savedA[index].slice(0,3),255])+' 38%,transparent 38%)','important')}
  else{delete button.dataset.edited;button.style.removeProperty('background-image')}
  button.title='Bank '+bank+' index '+index+' · RGBA '+color.join(', ')+(bank==='A'?(edited?' · edited draft, saved RGBA '+savedA[index].join(', '):' · source-only'):mappedLocks.has(index)?' · locked source swatch':'')+' · drop on center to replace; drop at an edge to insert';
  button.setAttribute('aria-label',button.title);button.classList.toggle('locked',locked(bank,index,mappedLocks));
 }
 let syncedA='';
 // A color step from the host or from this page: update the values that changed and nothing else.
 function syncBankA(){
  const next=bankAIsOpen&&live.previewDirty&&live.colors?live.colors:bankA.colors,mappedLocks=bankBLocks(),grids=(dualBankUi.followA?['A','B']:['A']).map(bank=>[bank,root.querySelector('[data-bank-grid="'+bank+'"]')]);
  const showing=()=>JSON.stringify([dualBankUi.selection,dualBankUi.workingColor,live.previewDirty]);let changed=false;
  for(let index=0;index<256;index++){
   if(sameColor(next[index],colorsA[index]))continue;
   changed=true;
   colorsA[index]=next[index].slice();
   for(const [bank,grid] of grids)if(grid.children[index])paintSwatch(grid.children[index],bank,index,colorsA[index],mappedLocks);
  }
  setPaletteValue(root.querySelector('#undoBank'),'disabled',!live.canUndo);setPaletteValue(root.querySelector('#redoBank'),'disabled',!live.canRedo);bankDraftTools?.update();
  // A value still being dragged or typed stays as the user has it.
  if(!paletteColorWorking&&!bankColorGesture){
   const s=dualBankUi.selection;
   if(s.bank==='A'&&bankAIsOpen&&s.indices.length&&!lockedA(s.indices[0]))dualBankUi.workingColor=colorsA[s.indices[0]].slice();
   if((changed||syncedA!==showing())&&(s.bank==='A'||dualBankUi.followA))drawControls();
  }
  if(!changed&&syncedA===showing())return;
  syncedA=showing();showIndexNavigator();refreshPreview();
 }
 root.ikemakerSyncColors=syncBankA;
 function drawBanks(){bankDraftTools?.update();const mappedLocks=bankBLocks();for(const bank of ['A','B']){const grid=root.querySelector('[data-bank-grid="'+bank+'"]');grid.textContent='';colors(bank).forEach((color,index)=>{const button=document.createElement('button');button.type='button';button.dataset.viewerColorSwatch='true';button.dataset.bank=bank;button.dataset.index=String(index);button.tabIndex=index===dualBankUi.focusIndex[bank]?0:-1;button.onfocus=()=>{if(dualBankUi.focusIndex[bank]!==index){dualBankUi.focusIndex[bank]=index;[...grid.children].forEach((item,at)=>item.tabIndex=at===index?0:-1)}};paintSwatch(button,bank,index,color,mappedLocks);button.classList.toggle('selected',dualBankUi.selection.bank===bank&&dualBankUi.selection.indices.includes(index));button.setAttribute('aria-selected',String(dualBankUi.selection.bank===bank&&dualBankUi.selection.indices.includes(index)));button.draggable=index!==0&&!(bank==='B'&&dualBankUi.followA);button.onclick=event=>select(bank,index,event);button.ondragstart=event=>{if(!dualBankUi.selection.indices.includes(index)||dualBankUi.selection.bank!==bank)dualBankUi.selection={bank,indices:[index],anchor:index};dualBankUi.drag={bank,indices:dualBankUi.selection.indices.slice()};event.dataTransfer.setData('application/x-ikemaker-dual-palette',JSON.stringify(dualBankUi.drag));event.dataTransfer.effectAllowed=bank==='B'?'copyMove':'copy'};button.ondragend=()=>{dualBankUi.drag=null;clearDropCues()};button.ondragleave=()=>clearDropCues();button.ondragover=event=>{if(index===0)return;event.preventDefault();clearDropCues();const placement=placementFor(button,event);button.classList.add(placement==='replace'?'drop-replace':placement==='insert-before'?'drop-before':'drop-after');event.dataTransfer.dropEffect=placement==='replace'?'copy':'move'};button.ondrop=async event=>{event.preventDefault();const placement=placementFor(button,event);clearDropCues();try{if(!await droppedFiles(event,bank,index,placement))drop(bank,index,placement)}catch(error){status(error.message)}finally{dualBankUi.drag=null}};grid.append(button)});root.querySelector('[data-bank-card="'+bank+'"]').classList.toggle('active',dualBankUi.selection.bank===bank)}}
 root.addEventListener('contextmenu',event=>{const button=event.target.closest?.('[data-bank-grid] button');if(button){event.preventDefault();const grid=button.closest('[data-bank-grid]'),bank=grid.dataset.bankGrid,index=[...grid.children].indexOf(button);select(bank,index,{button:2,shiftKey:event.shiftKey,ctrlKey:event.ctrlKey,metaKey:event.metaKey});return}if(event.target.closest?.('.bank-color-editor')){event.preventDefault();dualBankUi.workingRemapButton=2;useSpriteIndex(dualBankUi.selection.indices[0]??1,2,activeColor().slice())}});
  function drop(bank,destination,placement='replace'){return applyBankPlacement(dualBankUi.drag,bank,destination,placement,false)}
  function applyBankPlacement(drag,bank,destination,placement,explicit){if(!drag||destination===0)return;if(bank==='A')return status('Bank A is source-only. Drag colors from A into Bank B.');if(bank==='B'&&dualBankUi.followA)return status('Turn off Follow A before editing Bank B. Follow is preview-only.');const colorsOnly=document.body?.dataset?.paletteRoute==='editing';if(colorsOnly){if(drag.bank==='B')return status('Rearrange Bank B swatches in Palette Layout or Color Separation.');placement='replace'}const source=drag.colors||colors(drag.bank),indices=[...new Set(drag.indices)].sort((a,b)=>a-b);if(indices.some(index=>index===0))return status('Transparent index 0 cannot be dragged.');if(!indices.length)return status('Select swatches before placing them.');const before=bankBSnapshot();if(drag.bank==='B'){const target=placement==='insert-after'?destination+1:destination;let moved;try{moved=rearrangeBank(colorsB,indices,target,explicit?placement!=='replace':dualBankUi.offsetColors)}catch(error){return status(error.message)}if([...bankBLocks()].some(slot=>moved.oldToNew[slot]!==slot))return status('The move would displace a locked Bank B swatch.');colorsB.splice(0,256,...moved.colors);dualBankUi.bankBIndexMap=dualBankUi.retainColorValues?composeIndexMaps(dualBankUi.bankBIndexMap,moved.oldToNew):identityIndexMap();dualBankUi.selection={bank:'B',indices:moved.selected,anchor:moved.selected[0]};finishBankBGesture(before,moved.oldToNew);drawBanks();drawControls();syncBankBPolicy();refreshPreview();return status('Moved '+indices.length+' Bank B color'+(indices.length===1?'':'s')+'. '+(dualBankUi.retainColorValues?'Sprite pixels remain connected to their exact colors.':'Sprite pixels remain at their numeric indexes.')+' One Undo restores the complete move.')}const incoming=indices.map(index=>source[index].slice()),mode=placement==='replace'?'replace':placement;const start=placement==='insert-after'?destination+1:destination;if(explicit&&start+incoming.length>256)return status('The selected swatches do not fit at that destination.');let result;try{result=placeColors(colorsB,incoming,destination,mode,incoming.length)}catch(error){return status(error.message)}colorsB.splice(0,256,...result.colors);dualBankUi.selection={bank:'B',indices:Array.from({length:Math.max(0,result.range[1]-result.range[0]+1)},(_,offset)=>result.range[0]+offset),anchor:result.range[0]};finishBankBGesture(before);drawBanks();drawControls();syncBankBPolicy();refreshPreview();status((result.mode==='insert'?'Inserted':'Replaced')+' '+incoming.length+' color'+(incoming.length===1?'':'s')+' in Bank B. One Undo restores the complete drop.')}
  const onPaletteDropMessage=event=>{if(!root.isConnected){removeEventListener('message',onPaletteDropMessage);return}const message=event.data||{};if(message.type==='paletteBankBOperationCancelled'&&message.requestId===dualBankUi.dropRequest){dualBankUi.dropRequest='';status(message.reason||'Palette file selection cancelled.');return}if(message.type==='paletteWorkshopDropRepair'){status(message.reason||'The dropped image was routed to repair.');return}if(message.type!=='paletteWorkshopDropDecoded'||String(message.requestId||'')!==dualBankUi.dropRequest)return;dualBankUi.dropRequest='';if(dualBankUi.followA)return status('Turn off Follow A before loading a dropped palette into Bank B.');if(dualBankUi.dropBaseline!==bankStamp())return status('Bank B changed while the palette file loaded. Choose it again.');if(dualBankUi.bankBIndexMap.some((index,at)=>index!==at))return status('Restore identity positions before loading a palette file into a rearranged Bank B.');const before=bankBSnapshot();let result;try{result=placeColors(colorsB,message.colors,Number(message.destination),document.body?.dataset?.paletteRoute==='editing'?'replace':String(message.placement||'replace'),Number(message.entryCount)||256)}catch(error){return status(error.message)}colorsB.splice(0,256,...result.colors);dualBankUi.bankBIndexMap=identityIndexMap();dualBankUi.selection={bank:'B',indices:Array.from({length:Math.max(0,result.range[1]-result.range[0]+1)},(_,offset)=>result.range[0]+offset),anchor:result.range[0]};finishBankBGesture(before);drawBanks();drawControls();syncBankBPolicy();refreshPreview();status((result.mode==='insert'?'Inserted':'Replaced')+' colors from '+message.name+' in one undoable Bank B drop. No palette file or SFF was changed.')};addEventListener('message',onPaletteDropMessage);addEventListener('blur',()=>{dualBankUi.drag=null;clearDropCues()},{once:true});
 function hsv(c){const r=c[0]/255,g=c[1]/255,b=c[2]/255,max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;if(d){if(max===r)h=60*(((g-b)/d)%6);else if(max===g)h=60*((b-r)/d+2);else h=60*((r-g)/d+4)}return{h:(h+360)%360,s:max?d/max*100:0,v:max*100}}
 function fromHsv(h,s,v,a){h=((Number(h)%360)+360)%360;s=Math.max(0,Math.min(100,Number(s)))/100;v=Math.max(0,Math.min(100,Number(v)))/100;const c=v*s,x=c*(1-Math.abs((h/60)%2-1)),m=v-c;let p=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];return p.map(n=>Math.round((n+m)*255)).concat(Math.max(0,Math.min(255,Math.round(a))))}
 function activeColor(){const s=dualBankUi.selection,index=s.indices[0]??1;if(s.bank==='A'&&Array.isArray(dualBankUi.workingColor))return dualBankUi.workingColor;return colors(s.bank)[index]||[0,0,0,255]}
 const unselected=document.createElement('details'),unselectedSummary=document.createElement('summary');
 unselected.className='pw-unselected-colors';unselected.open=bankUnselectedDisclosureOpen;
 unselected.ontoggle=()=>{if(unselected.isConnected)bankUnselectedDisclosureOpen=unselected.open};
 unselected.onkeydown=event=>{
  if(event.key!=='Escape'||!unselected.open)return;
  event.preventDefault();event.stopPropagation();unselected.open=false;unselectedSummary.focus();
 };
 const unselectedOptions=document.createElement('div');
 unselectedOptions.append(focusLabel,lightenLabel);unselected.append(unselectedSummary,unselectedOptions);
 function labelUnselectedColors(){
  const mode=dualBankUi.focusSelection?'Darken':dualBankUi.lightenSelection?'Lighten':'Normal';
  unselectedSummary.textContent='Unselected colors: '+mode;
  unselectedSummary.dataset.active=String(mode!=='Normal');
 }
 const focusInput=focusLabel.querySelector('#focusSelectedColors'),lightenInput=lightenLabel.querySelector('#lightenSelectedColors');focusInput.checked=dualBankUi.focusSelection;lightenInput.checked=dualBankUi.lightenSelection;focusInput.onchange=event=>{dualBankUi.focusSelection=event.target.checked;if(dualBankUi.focusSelection){dualBankUi.lightenSelection=false;lightenInput.checked=false}refreshPreview();status(dualBankUi.focusSelection?'Unselected sprite colors are darkened in the preview.':'The sprite preview is showing all colors normally.')};lightenInput.onchange=event=>{dualBankUi.lightenSelection=event.target.checked;if(dualBankUi.lightenSelection){dualBankUi.focusSelection=false;focusInput.checked=false}refreshPreview();status(dualBankUi.lightenSelection?'Unselected sprite colors are lightened in the preview.':'The sprite preview is showing all colors normally.')};root.querySelector('#useWorkingRemapOld').onclick=()=>useWorkingColorForRemap(0);root.querySelector('#useWorkingRemapNew').onclick=()=>useWorkingColorForRemap(2);for(const picker of [root.querySelector('#bankSv'),root.querySelector('#bankHue')])picker.addEventListener('pointerdown',event=>{if(!followsPreview())dualBankUi.workingRemapButton=event.button===2?2:0},{capture:true});
 function drawPicker(){for(const ed of picker.editors)drawPickerIn(ed);picker.label()}
 function drawPickerIn(ed){const sv=picker.part(ed,'bankSv'),hue=picker.part(ed,'bankHue'),svCtx=sv.getContext('2d'),hueCtx=hue.getContext('2d'),current=picker.color(ed),now=hsv(current),svImage=svCtx.createImageData(sv.width,sv.height),hueImage=hueCtx.createImageData(hue.width,hue.height);for(let y=0;y<sv.height;y++)for(let x=0;x<sv.width;x++){const c=fromHsv(now.h,x/(sv.width-1)*100,(1-y/(sv.height-1))*100,255),at=(y*sv.width+x)*4;svImage.data.set(c,at)}svCtx.putImageData(svImage,0,0);svCtx.beginPath();svCtx.arc(now.s/100*(sv.width-1),(1-now.v/100)*(sv.height-1),5,0,Math.PI*2);svCtx.strokeStyle='#fff';svCtx.lineWidth=2;svCtx.stroke();for(let y=0;y<hue.height;y++){const c=fromHsv(y/(hue.height-1)*360,100,100,255);for(let x=0;x<hue.width;x++){const at=(y*hue.width+x)*4;hueImage.data.set(c,at)}}hueCtx.putImageData(hueImage,0,0);hueCtx.fillStyle='#fff';hueCtx.fillRect(0,Math.max(0,Math.min(hue.height-2,now.h/360*hue.height-1)),hue.width,2);picker.part(ed,'bankNew').style.background=rgbaCss(current);picker.part(ed,'bankCurrent').style.background=rgbaCss(picker.saved(ed)||(picker.follows(ed)?current:picker.bankOf(ed)===dualBankUi.selection.bank&&pickerOriginal||current))}
 function drawControls(){for(const ed of picker.editors)drawControlsIn(ed);picker.clearNames();picker.label()}
 function drawControlsIn(ed){const c=picker.color(ed),v=hsv(c),fields=picker.part(ed,'bankFields');if(!pickerOriginal)pickerOriginal=(followsPreview()?colorsB[dualBankUi.selection.indices[0]??1]:dualBankUi.selection.bank==='A'?savedA[dualBankUi.selection.indices[0]??1]:c).slice();picker.part(ed,'bankCurrentLabel').textContent=picker.saved(ed)?'Saved':'Current';const defs=[['R','r',0,255,c[0]],['G','g',0,255,c[1]],['B','b',0,255,c[2]],['A','a',0,255,c[3]],['H','h',0,359,Math.round(v.h)],['S','s',0,100,Math.round(v.s)],['V','v',0,100,Math.round(v.v)]];const previewOnly=picker.follows(ed),previewReason='Turn off Follow A before editing Bank B. Follow is preview-only.';
  // Keep the same controls while the bank stays editable, so a slider keeps keyboard focus from step to step.
  if(!previewOnly&&fields.dataset.live==='true'){for(const d of defs)for(const input of fields.querySelectorAll('[data-channel='+d[1]+'],[data-number='+d[1]+']'))if(input.value!==String(d[4]))input.value=String(d[4]);const exact=fields.querySelector('[data-ed=bankExact]');exact.value=c.join(', ');drawPickerIn(ed);return}
  fields.dataset.live=String(!previewOnly);fields.innerHTML=defs.map(d=>'<label>'+d[0]+'</label><input class="'+d[1]+'" data-channel="'+d[1]+'" type="range" min="'+d[2]+'" max="'+d[3]+'" value="'+d[4]+'"><input data-number="'+d[1]+'" type="number" min="'+d[2]+'" max="'+d[3]+'" value="'+d[4]+'">').join('')+'<label class="wide">Exact RGBA / hex <input data-ed="bankExact" value="'+c.join(', ')+'"></label>';
  for(const canvas of [picker.part(ed,'bankSv'),picker.part(ed,'bankHue')]){
   if(previewOnly){canvas.setAttribute('aria-disabled','true');canvas.title=previewReason}
   else{canvas.removeAttribute('aria-disabled');canvas.removeAttribute('title')}
  }
  if(previewOnly){
   for(const input of fields.querySelectorAll('input')){
    if(input.type==='range')input.disabled=true;else input.readOnly=true;
    input.title=previewReason;
   }
   drawPickerIn(ed);return;
  }
  for(const input of fields.querySelectorAll('[data-channel],[data-number]')){input.oninput=()=>{beginControlGesture();change(input.dataset.channel||input.dataset.number,input.value,false)};input.onchange=()=>{beginControlGesture();change(input.dataset.channel||input.dataset.number,input.value,true)};input.onwheel=event=>{event.preventDefault();picker.own(ed);beginControlGesture();const step=event.shiftKey?10:1;input.value=String(Math.max(Number(input.min),Math.min(Number(input.max),Number(input.value)+(event.deltaY<0?step:-step))));change(input.dataset.channel||input.dataset.number,input.value,true)}}fields.querySelector('[data-ed=bankExact]').onchange=event=>{beginControlGesture();const c=activeColor(),text=event.target.value,hex=/^\s*#?([0-9a-f]{6})([0-9a-f]{2})?\s*$/i.exec(text),rgba=/^\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(\d{1,3}))?\s*$/i.exec(text);let next;if(hex)next=[0,2,4].map(at=>parseInt(hex[1].slice(at,at+2),16)).concat(hex[2]?parseInt(hex[2],16):c[3]);else if(rgba)next=[Number(rgba[1]),Number(rgba[2]),Number(rgba[3]),rgba[4]===undefined?c[3]:Number(rgba[4])].map(n=>Math.max(0,Math.min(255,Math.round(n))));if(next)applyColor(next,true);else{controlBefore=null;status('Enter R,G,B,A or #RRGGBB / #RRGGBBAA exactly.')}};drawPickerIn(ed)}
 function change(channel,value,final){let c=activeColor().slice(),current=hsv(c);if('rgba'.includes(channel))c['rgba'.indexOf(channel)]=Math.max(0,Math.min(255,Math.round(Number(value))));else{current[channel]=Number(value);c=fromHsv(current.h,current.s,current.v,c[3])}applyColor(c,final);if(!final)picker.live(channel,value)}
 // Returns '' when the color joined the retained draft, or the reason why it is only a temporary working color.
 function keepBankAColor(index,color){
  if(!bankAIsOpen)return 'Temporary color only: '+bankA.group+','+bankA.number+' is not the palette open in the preview. Open it there to keep edits.';
  if(lockedA(index))return 'Temporary color only: index '+index+' is locked. Unlock it to keep edits.';
  if(sameColor(color,colorsA[index]))return '';
  // The edit is shown now. The host answer never puts an older color back.
  queuePaletteColor(bankA.physicalIndex,index,color);showPaletteColors();
  return '';
 }
 // The index slider names the same color as a single Bank A selection.
 function showIndexNavigator(){
  const s=dualBankUi.selection;if(s.bank!=='A'||s.indices.length!==1||!bankAIsOpen)return;
  const host=sections.querySelector('[data-body="live-edit"]'),slider=host?.querySelector('#indexSlider');if(!slider)return;
  const index=s.indices[0],label=slider.parentElement.querySelector(':scope>span'),picker=host.querySelector('#liveColor');
  slider.value=String(index);if(label)label.textContent='Index '+index;
  if(picker){picker.value='#'+colorsA[index].slice(0,3).map(value=>value.toString(16).padStart(2,'0')).join('');picker.disabled=lockedA(index);picker.previousSibling?.parentElement?.previousElementSibling?.style.setProperty('background',rgbaCss(colorsA[index]))}
 }
 function applyColor(color,final){const s=dualBankUi.selection,index=s.indices[0]??1;paletteColorWorking=!final;if(s.bank==='A'){dualBankUi.workingColor=color.slice();if(final){useSpriteIndex(index,dualBankUi.workingRemapButton,dualBankUi.workingColor);controlBefore=null;const kept=keepBankAColor(index,color);if(kept||sameColor(color,colorsA[index])){refreshPreview();drawControls()}status(kept||'Index '+index+' changed in the '+bankA.group+','+bankA.number+' draft. The SFF is unchanged until you save.');return}useSpriteIndex(index,dualBankUi.workingRemapButton,dualBankUi.workingColor);refreshPreview();drawPicker();return}if(dualBankUi.followA)return status('Turn off Follow A before editing Bank B. Follow is preview-only.');const mappedLocks=bankBLocks(),editable=s.indices.filter(index=>!locked(s.bank,index,mappedLocks));if(!editable.length)return status('The selected indexes are protected.');editable.forEach(colorIndex=>colors(s.bank)[colorIndex]=color.slice());useSpriteIndex(index,dualBankUi.workingRemapButton,color);drawBanks();refreshPreview();if(final){if(controlBefore)finishBankBGesture(controlBefore,null,paletteColorControl);controlBefore=null;drawControls();commit(s.bank,'Edited '+editable.length+' selected color'+(editable.length===1?'':'s'))}}


  function setupMakerDropper(){
    preview.makerDropperCleanup?.();
    if(!live.available||!live.indexPlane)return;
    const fields=root.querySelector('#bankFields');if(!fields)return;
    const button=document.createElement('button');
    button.type='button';button.id='makerSample';button.className='bank-sample-button';button.textContent='Sample RGBA';button.setAttribute('aria-pressed','false');button.title='One-shot: sample the visible sprite color into the selected swatch';
    const dock=layout.querySelector('.live-ab-dock');
    (dock||root.querySelector('.bank-actions')).append(button);
    button.title='Copy color and opacity to one Bank B draft swatch or the temporary Bank A working color. Escape cancels.';
    button.hidden=document.body.dataset.paletteRoute!=='editing';
    let armed=false,ctx=null;
    function sampleContext(){
      const mountEl=preview.querySelector('#spriteEditorMount');
      const readPixel=typeof mountEl?.readMakerPixel==='function'?mountEl.readMakerPixel:null;
      const canvas=mountEl?.querySelector('#spriteCanvas')||preview.querySelector('#spriteCanvas');
      if(!root.isConnected||document.body.dataset.paletteRoute!=='editing'||live.candidateReadOnly||controlBefore||dualBankUi.drag)return{fail:'Finish the edit or refresh the sprite before sampling.'};
      if(preview.querySelector('.palette-ab-comparison:not([hidden]),.palette-sprite-proof:not([hidden])'))return{fail:'Close the comparison or sprite proof before sampling.'};
      if(!readPixel||!canvas)return{fail:'Live sprite preview is not ready to sample.'};
      const sel=dualBankUi.selection;
      if(!sel||sel.indices.length!==1)return{fail:'Select exactly one swatch to sample into.'};
      const index=sel.indices[0];
      if(sel.bank==='B'){

        if(dualBankUi.followA)return{fail:'Turn off Follow A before sampling into Bank B.'};
        if(locked('B',index,bankBLocks()))return{fail:'The selected index is protected.'};
      }
      return{readPixel,canvas,index,bank:sel.bank,stamp:JSON.stringify([bankStamp(),dualBankUi.previewB,dualBankUi.previewSavedA,dualBankUi.workingColor,live.pixelPickToken,live.spriteProofRevision,bankA.physicalIndex]),source:session?.target?.filename,identity:live.palette?.physicalIndex,selection:sel};
    }
    function disarm(){armed=false;ctx=null;button.textContent="Sample RGBA";button.setAttribute('aria-pressed','false');}
    const onClick=()=>{
      if(armed){disarm();status('Sampling cancelled.');return;}
      const next=sampleContext();
      if(next.fail)return status(next.fail);
      ctx=next;armed=true;dock?.dispatchEvent(new Event('ikemaker-reveal-sample'));button.textContent='Cancel '+ctx.bank+' '+ctx.index;button.setAttribute('aria-pressed','true');
      status('Sampling Bank '+ctx.bank+' · swatch '+ctx.index+'. Click the sprite preview, or press Escape.');
    };
    const onKey=e=>{if(e.key==='Escape'&&armed){disarm();status('Sampling cancelled.');}};
    const onDown=e=>{
      if(!armed||e.button!==0)return;
      if(e.target!==ctx.canvas){disarm();status('Sample only on the sprite preview.');return;}
      e.preventDefault();e.stopPropagation();
      const cur=sampleContext();
      if(cur.fail||cur.index!==ctx.index||cur.bank!==ctx.bank||cur.stamp!==ctx.stamp||cur.source!==ctx.source||cur.canvas!==ctx.canvas||cur.selection!==ctx.selection){disarm();status(cur.fail||'Bank or sprite changed. Sampling cancelled.');return;}
      const p=ctx.readPixel(e.clientX,e.clientY);
      if(!p){status('Click landed outside the sprite. Try again.');return;}
      if(ctx.bank==='B'&&live.opacityByIndex){
        if(p.rgba[3] !== (ctx.index===0?0:255)){disarm();status('SFF 2.0 cannot keep this opacity in that slot.');return;}
        p.rgba[3]=colorsB[ctx.index][3];
      }
      if(ctx.bank==='B')controlBefore=bankBSnapshot();
      applyColor(p.rgba.slice(),true);
      const label=p.index===null?'composite RGBA':'index '+p.index+(p.displayIndex===p.index?'':' (display '+p.displayIndex+')');
      status('Sampled '+label+' into '+(ctx.bank==='A'?'temporary A color ':'Bank B draft ')+ctx.index+'.');
      disarm();
    };
    button.addEventListener('click',onClick);
    preview.addEventListener('pointerdown',onDown,{capture:true,passive:false});
    layout.addEventListener('keydown',onKey);
    preview.makerDropperCleanup=()=>{button.remove();button.removeEventListener('click',onClick);preview.removeEventListener('pointerdown',onDown,{capture:true});layout.removeEventListener('keydown',onKey);preview.makerDropperCleanup=null;};
  }
  setupMakerDropper();

 function commit(bank,label){if(bank==='B')status('Bank B updated locally. No retained palette draft was changed.')}
 root.ikemakerReadStatus=()=>{
  const {bank,indices}=dualBankUi.selection, count=indices.length, index=count===1?indices[0]:null;
  const item=bank==='A'?bankA:bankB, coordinate=item?item.group+','+item.number+' #'+item.physicalIndex:'scratch';
  const valid=color=>Array.isArray(color)&&color.length===4&&color.every(value=>Number.isInteger(value)&&value>=0&&value<=255);
  const swatch=index===null?null:colors(bank)[index];
  const working=bank==='A'&&valid(swatch)&&valid(dualBankUi.workingColor)&&
    dualBankUi.workingColor.some((value,channel)=>value!==swatch[channel]);
  const color=working?dualBankUi.workingColor:swatch;
  const identity=bank==='A'?'Bank A '+coordinate+(working?' · temporary color':' · source'):
    dualBankUi.followA?'Bank B · follows A '+bankA.group+','+bankA.number+' #'+bankA.physicalIndex+' · preview':
    'Bank B '+coordinate+' · working copy';
  return {position:valid(color)?'Index '+index+' · RGBA '+color.join(', '):count?'Multiple swatches':'No swatch selected',
    positionTitle:valid(color)?'Index '+index+' · RGBA '+color.join(', ')+' · '+identity:
      count?'Multiple selected swatches; no single RGBA value':'No swatch selected',
    version:count+' selected',versionTitle:count+' selected swatches in Bank '+bank,identity};
 };
 function refreshPreview(){
  labelUnselectedColors();
  const bank=previewBankFromToggle(dualBankUi.previewB);
  const indexMap=bank==='B'&&!dualBankUi.followA?dualBankUi.bankBIndexMap:identityIndexMap();
  const focusIndices=dualBankUi.selection.indices.slice();
  const previewColors=(bank==='A'?savedA:colors(bank)).map(color=>color.slice());
  // Bank A stays the saved source for paint and bank operations, while the default display follows the retained preview.
  const useDraft=bank==='A'&&!dualBankUi.previewSavedA&&live.previewDirty&&bankA.physicalIndex===activePhysical;
  const displayColors=useDraft?live.colors.map(color=>color.slice()):previewColors;
  const index=dualBankUi.selection.indices[0]??1;
  if(bank==='A'&&dualBankUi.selection.bank==='A'&&Array.isArray(dualBankUi.workingColor)&&dualBankUi.workingColor.some((value,channel)=>value!==colorsA[index]?.[channel])&&!(dualBankUi.previewSavedA&&sameColor(dualBankUi.workingColor,savedA[index]))){
   previewColors[index]=dualBankUi.workingColor.slice();
   displayColors[index]=previewColors[index];
  }
  preview.querySelector('#spriteEditorMount')?.dispatchEvent(new CustomEvent('ikemaker-palette-preview',{detail:{
   colors:previewColors,displayColors,indexMap,focusIndices,dimUnselected:dualBankUi.focusSelection,lightenUnselected:dualBankUi.lightenSelection
  }}));
  picker.label();
  const button=root.querySelector('#previewBank');
  button.textContent=dualBankUi.previewB?'Stop Preview B':'Preview B';
  button.setAttribute('aria-pressed',String(dualBankUi.previewB));
  globalThis.ikemakerRefreshPaletteStatus?.();
 }
 let pickerBefore=null,controlBefore=null;const colorGestureSnapshot=()=>dualBankUi.selection.bank==='B'?bankBSnapshot():bankGestureSnapshot('A',[],null,dualBankUi.selection,dualBankUi.workingColor);const beginControlGesture=()=>{if(!controlBefore)controlBefore=colorGestureSnapshot()};const restoreGesture=snapshot=>{paletteColorWorking=false;if(!snapshot)return;if(snapshot.bank==='A')dualBankUi.workingColor=Array.isArray(snapshot.workingColor)?snapshot.workingColor.slice():null;else{colorsB.splice(0,256,...snapshot.colors.map(color=>color.slice()));dualBankUi.bankBIndexMap=snapshot.indexMap.slice();dualBankUi.bankBLinkOrder=snapshot.linkOrder?.slice()||null}refreshPreview();drawBanks();drawControls();syncBankBPolicy()};const beginPicker=(canvas,event,use)=>{if(followsPreview())return status('Turn off Follow A before editing Bank B. Follow is preview-only.');pickerBefore=colorGestureSnapshot();if(dualBankUi.selection.bank!=='A')pickerOriginal=activeColor().slice();canvas.setPointerCapture(event.pointerId);use(event);useSpriteIndex(dualBankUi.selection.indices[0]??1,event.button===2?2:0)};function setupPickerGestures(ed){const sv=picker_part(ed,'bankSv'),hueStrip=picker_part(ed,'bankHue');const useSv=event=>{const rect=sv.getBoundingClientRect(),x=Math.max(0,Math.min(rect.width,event.clientX-rect.left)),y=Math.max(0,Math.min(rect.height,event.clientY-rect.top)),now=hsv(activeColor());applyColor(fromHsv(now.h,x/rect.width*100,(1-y/rect.height)*100,activeColor()[3]),false);drawControls()};const useHue=event=>{const rect=hueStrip.getBoundingClientRect(),y=Math.max(0,Math.min(rect.height,event.clientY-rect.top)),now=hsv(activeColor());applyColor(fromHsv(y/rect.height*360,now.s,now.v,activeColor()[3]),false);drawControls()};for(const [canvas,use] of [[sv,useSv],[hueStrip,useHue]]){canvas.oncontextmenu=event=>event.preventDefault();canvas.onpointerdown=event=>beginPicker(canvas,event,use);canvas.onpointermove=event=>{if(!followsPreview()&&(event.buttons&3))use(event)};canvas.onpointerup=()=>{paletteColorWorking=false;if(followsPreview()&&!pickerBefore)return;if(dualBankUi.selection.bank==='A'){if(!pickerBefore)return;pickerBefore=null;applyColor(activeColor().slice(),true);return}finishBankBGesture(pickerBefore);pickerBefore=null;drawControls();commit(dualBankUi.selection.bank,'Rectangular color picker edit')};canvas.onpointercancel=()=>{if(followsPreview()&&!pickerBefore)return;restoreGesture(pickerBefore);pickerBefore=null;status('Canceled color-picker edit; the palette draft was restored.')}}}root.addEventListener('focusin',event=>{if(!followsPreview()&&event.target.matches?.('.bank-fields input'))beginControlGesture()},{capture:true});root.addEventListener('pointerdown',event=>{if(!followsPreview()&&event.target.matches?.('.bank-fields input')){useSpriteIndex(dualBankUi.selection.indices[0]??1,event.button===2?2:0);beginControlGesture()}},{capture:true});root.addEventListener('focusout',event=>{if(event.target.matches?.('.bank-fields input'))setTimeout(()=>{if(!root.contains(document.activeElement)||!document.activeElement.matches?.('.bank-fields input'))controlBefore=null},0)},{capture:true});root.addEventListener('pointercancel',event=>{if(!event.target.matches?.('.bank-fields input')||!controlBefore)return;restoreGesture(controlBefore);controlBefore=null;status('Canceled color edit; the palette draft was restored.')},{capture:true});
 picker.arrange();
 const retainBankB=root.querySelector('#retainBankBValues'),offsetBankB=root.querySelector('#offsetBankBColors');retainBankB.onchange=()=>{dualBankUi.retainColorValues=retainBankB.checked;status(dualBankUi.retainColorValues?'Future Bank B rearrangements will keep Preview B pixels connected to their original colors. Saving stays blocked until the layout is reconciled.':'Future Bank B rearrangements will leave sprite pixels at their numeric indexes.')};offsetBankB.onchange=()=>{dualBankUi.offsetColors=offsetBankB.checked;status(dualBankUi.offsetColors?'Offset colors is on: moves insert and shift surrounding Bank B indexes.':'Offset colors is off: moves swap or rotate only selected and destination indexes.')};root.querySelector('#undoBankB').onclick=()=>restoreBankB(dualBankUi.bankBUndo,dualBankUi.bankBRedo,'Undid the last local Bank B change.');root.querySelector('#redoBankB').onclick=()=>restoreBankB(dualBankUi.bankBRedo,dualBankUi.bankBUndo,'Redid the last local Bank B change.');root.querySelector('#saveBankBNew').onclick=()=>{if(dualBankUi.followA)return status('Turn off Follow A before saving Bank B.');let request;try{request=bankBStageRequest(root.querySelector('#bankBSaveName').value,root.querySelector('#bankBSaveGroup').value,root.querySelector('#bankBSaveNumber').value,colorsB,dualBankUi.bankBIndexMap)}catch(error){return status(error.message)}status('Reviewing the new Bank B palette…');post('paletteStageBankBNew',request)};root.querySelector('#overwriteBankB').onclick=()=>{if(!bankB)return status('Select an embedded Bank B palette before overwriting.');if(dualBankUi.bankBIndexMap.some((value,index)=>value!==index))return status('Retained color connections require a reviewed all-attached-sprites reindex before overwrite.');status('Reviewing the explicit Bank B overwrite…');post('paletteOverwriteBankB',{physicalIndex:bankB.physicalIndex,group:bankB.group,number:bankB.number,colors:colorsB,indexMap:dualBankUi.bankBIndexMap})};syncBankBPolicy();
 const cloneButton=root.querySelector('#cloneBank'),sideClone=root.querySelector('#sideCloneBank'),syncFollowButtons=()=>{cloneButton.disabled=sideClone.disabled=dualBankUi.followA;cloneButton.title=sideClone.title=dualBankUi.followA?'Turn off Follow A before cloning into Bank B.':'';syncBankBPolicy()};const clone=()=>{if(dualBankUi.followA)return status('Turn off Follow A before cloning Bank A into Bank B.');for(let i=0;i<256;i++)colorsB[i]=colorsA[i].slice();const selected=dualBankUi.selection.bank==='A'?dualBankUi.selection.indices.slice():[1];dualBankUi.selection={bank:'B',indices:selected,anchor:selected[0]??null};drawBanks();drawControls();refreshPreview();status('Bank A cloned into Bank B locally. No retained draft was changed.')};cloneButton.onclick=sideClone.onclick=clone;root.querySelector('#sidePreviewA').onclick=()=>{dualBankUi.previewB=false;dualBankUi.previewSavedA=true;refreshPreview();status('Previewing Bank A. No retained draft was changed.')};root.querySelector('#followBank').checked=dualBankUi.followA;root.querySelector('#followBank').onchange=event=>{dualBankUi.followA=event.target.checked;invalidateBankImageLink();syncFollowButtons();drawBanks();if(dualBankUi.selection.bank==='B')drawControls();refreshPreview();status(dualBankUi.followA?'Bank B follows A for preview only. No SFF link was created.':'Follow preview is off; Bank B is independently editable.')};root.querySelector('#previewBank').onclick=()=>{dualBankUi.previewB=!dualBankUi.previewB;dualBankUi.previewSavedA=false;refreshPreview();status(dualBankUi.previewB?'Live Bank B preview is on. Palette edits appear immediately; an empty Bank B makes the sprite invisible.':'Live Bank B preview is off. The current palette preview is restored.')};root.querySelector('#undoBank').onclick=()=>stepPaletteColors('undo');root.querySelector('#redoBank').onclick=()=>stepPaletteColors('redo');const focusEditor=target=>{const editor=preview.querySelector('#spriteEditorMount');if(!editor)return status('Image tools are still loading. Try again in a moment.');const details=target?editor.querySelector(target):null;if(details){details.open=true;details.scrollIntoView({block:'center'})}else editor.scrollIntoView({block:'start'});editor.querySelector('#spriteViewport')?.focus()};root.querySelector('#focusPixelTools').onclick=()=>focusEditor();root.querySelector('#focusLayers').onclick=()=>focusEditor('details[data-editor-section="layers"]');root.querySelector('#focusMasks').onclick=()=>focusEditor('details[data-editor-section="masks"]');root.querySelector('#openAssetBrowser').textContent='Browse sprites…';root.querySelector('#openAssetBrowser').onclick=()=>post('openAssetBrowser',{tab:'groupsSprites'});syncFollowButtons();drawBanks();drawControls();if(typeof activatePaletteSpriteEditor==='function')activatePaletteSpriteEditor();const imageTools=preview.querySelector('.sprite-tools'),slot=root.querySelector('#bankImageToolsSlot');if(imageTools&&slot){slot.querySelector('.muted')?.remove();imageTools.hidden=true;for(const original of imageTools.querySelectorAll('button')){const proxy=original.cloneNode(true);proxy.onclick=()=>{original.click();for(const button of slot.querySelectorAll('[data-tool]'))button.classList.toggle('active',button.dataset.tool===proxy.dataset.tool)};slot.append(proxy)}}refreshPreview();
 const spriteBrowserButton=root.querySelector('#openAssetBrowser');spriteBrowserButton.onclick=()=>post('openAssetBrowser',{tab:'sprites'});const paletteBrowserButton=document.createElement('button');paletteBrowserButton.id='openPaletteBrowser';paletteBrowserButton.textContent='Palette list & thumbnails…';paletteBrowserButton.onclick=()=>post('openAssetBrowser',{tab:'palettes'});root.querySelector('.bank-actions-primary')?.append(paletteBrowserButton);
 const previewTools=preview.querySelector('.sprite-editor-bar');
 preview.querySelector('.pw-unselected-colors')?.remove();
 previewTools?.after(unselected);
 const cloneBankAction=cloneButton.onclick;cloneButton.onclick=sideClone.onclick=()=>{if(dualBankUi.followA)return cloneBankAction();const before=bankBSnapshot();dualBankUi.bankBIndexMap=identityIndexMap();cloneBankAction();finishBankBGesture(before);syncBankBPolicy()};
 const primaryRemap=preview.querySelector('#spriteRemapPrimaryDock'),remapSlot=root.querySelector('#bankRemapPrimarySlot');if(primaryRemap&&remapSlot){remapSlot.textContent='';remapSlot.append(primaryRemap);const help=document.createElement('div');help.className='bank-remap-help';for(const node of [...primaryRemap.children])if(node.matches('h4,p,.sprite-remap-legend'))help.append(node.cloneNode(true));const cloneRemap=document.createElement('button');cloneRemap.id='cloneUniqueAToRemap';cloneRemap.textContent='Clone unique A indices → Remappen';cloneRemap.title='Fill up to 100 Remappen pairs with one index for each distinct RGBA color in Bank A. Duplicate color values are skipped. The cloned colors remain independent when Bank A changes.';cloneRemap.onclick=()=>{const entries=uniqueColorIndices(colorsA,100).map(index=>({index,color:colorsA[index].slice()})),clone=primaryRemap.ikemakerCloneUniqueRemap||preview.querySelector('#spriteEditorMount')?.ikemakerCloneUniqueRemap,result=typeof clone==='function'?clone(entries):null;status(result?'Cloned '+result.count+' independent unique Bank A color '+(result.count===1?'index':'indices')+' into Remappen. Existing pairs were replaced.':'Remappen is still loading. Try again in a moment.')};help.append(cloneRemap);root.querySelector('[data-bank-card="A"] .bank-card-content')?.append(help)}bankDraftTools=attachBankDraftTools({
  after:placementPanel,post,status,selectionIdentity:bankSelectionIdentity,
  following:()=>dualBankUi.followA,currentScratch:()=>dualBankUi.scratch,
  scratchChanged:()=>Boolean(dualBankUi.scratch&&JSON.stringify(bankBScratchColors())!==dualBankUi.scratch.colorsStamp),
  recoveryDraft:()=>{
   const state=vscode.getState()||{},current=storedBankBArchive(archiveIdentity);
   const records=state.bankBRecoveryDrafts||[];
   const record=[...records].reverse().find(item=>{
    const old=storedBankBArchive(item.archiveIdentity);
    return current&&old&&old.filename===current.filename&&old.hash!==current.hash;
   });
   if(!record)return null;
   try{
    const colors=exactColors(record.colors),map=storedBankBLayout(record.map);
    return{identity:record.archiveIdentity,archiveHash:storedBankBArchive(record.archiveIdentity).hash,
      colors:bankBScratchColors(map.map(index=>colors[index])),reconciled:map.some((index,at)=>index!==at)};
   }catch{return null}
  },
  recoveryOverflow:()=>dualBankUi.recoveryOverflow,
  completeRecovery:identity=>{
   const state=vscode.getState()||{};
   const working=state.bankBWorkingDraft;
   const remaining=(state.bankBRecoveryDrafts||[]).filter(item=>item.archiveIdentity!==identity);
   const recoverOverflow=dualBankUi.recoveryOverflow&&working?.archiveIdentity!==identity&&Boolean(storedBankBArchive(working?.archiveIdentity));
   if(recoverOverflow)remaining.push(working);
   vscode.setState({...state,bankBRecoveryDrafts:remaining,bankBWorkingDraft:working?.archiveIdentity===identity?null:working});
   if(recoverOverflow){dualBankUi.recoveryOverflow=false;persistBankBWorking()}
  },
  bankStamp,hasRetainedLayout:()=>dualBankUi.bankBIndexMap.some((index,at)=>index!==at),
  reconcile:()=>{
   if(dualBankUi.followA)throw Error('Turn off Follow A before restoring identity positions.');
   const before=bankBSnapshot(),map=dualBankUi.bankBIndexMap;
   const next=map.map(index=>colorsB[index].slice());
   const selection=dualBankUi.selection;
   if(selection.bank==='B'){
    const selected=new Set(selection.indices);
    dualBankUi.selection={bank:'B',indices:map.flatMap((index,at)=>selected.has(index)?[at]:[]),anchor:selection.anchor===null?null:map.indexOf(selection.anchor)};
   }
   colorsB.splice(0,256,...next);dualBankUi.bankBIndexMap=identityIndexMap();
   finishBankBGesture(before);drawBanks();drawControls();syncBankBPolicy();refreshPreview();
   status('Restored identity positions while preserving connected preview colors. Undo Bank B restores the rearrangement.');
  },
  selectionRecord:(bank=dualBankUi.selection.bank)=>({bank,archiveHash:session.target?.byteHash||'',palettePhysicalIndex:bank==='A'?bankA.physicalIndex:dualBankUi.bankBPhysical,scratchId:bank==='B'?dualBankUi.scratch?.draftId||'':'',map:bank==='A'?identityIndexMap():dualBankUi.bankBIndexMap.slice(),indexes:dualBankUi.selection.indices.slice()}),
  select:selectSwatches,placement:()=>({destination:placementDestination(),placement:placementMode.value}),
  scratchColors:()=>{if(dualBankUi.followA)throw Error('Turn off Follow A before saving Bank B.');if(dualBankUi.bankBIndexMap.some((index,at)=>index!==at))throw Error('Scratch palettes store colors without sprite index connections. Choose Restore identity positions before saving.');return bankBScratchColors()},
  copyScratch:(document,context)=>applyBankPlacement({bank:'A',colors:exactColors(document.colors),indices:context.indexes},'B',context.destination,context.placement,true),
  bindScratch:(document,mode)=>{
   const next=exactColors(document.colors);
   if(mode==='open'){
    const locallyChanged=dualBankUi.scratch?JSON.stringify(bankBScratchColors())!==dualBankUi.scratch.colorsStamp:dualBankUi.bankBUndo.length>0||dualBankUi.recoveredWorkingBank;
    if(locallyChanged&&root.querySelector('#bankScratchReplace')?.checked!==true)throw Error('Bank B has local edits. Save to the tray or check Replace local Bank B when opening.');
    root.querySelector('#bankScratchReplace').checked=false;
    colorsB.splice(0,256,...next);dualBankUi.bankBIndexMap=identityIndexMap();dualBankUi.bankBUndo=[];dualBankUi.bankBRedo=[];
    dualBankUi.selection={bank:'B',indices:[1],anchor:1};
   }
   dualBankUi.scratch={...document,colorsStamp:JSON.stringify(next)};
   dualBankUi.bankBPhysical=null;dualBankUi.bankBLinkOrder=null;invalidateBankImageLink();dualBankUi.bankBIdentity=archiveBankIdentity(session?.target,null);dualBankUi.colorsB={physicalIndex:null,colors:colorsB};
   selector.value='';dualBankUi.recoveredWorkingBank=false;persistBankBWorking();
   drawBanks();drawControls();syncBankBPolicy();refreshPreview();
   status((mode==='open'?'Opened ':'Retained ')+document.name+' in the scratch tray.');
  }
 });
 function proveClearBank(token){
   return new Promise((resolve,reject)=>{
     const id=Array.from(crypto.getRandomValues(new Uint32Array(4)),part=>part.toString(16).padStart(8,'0')).join('');
     const finish=()=>{clearTimeout(deadline);removeEventListener('message',receive);};
     const receive=({data})=>{
       if(data?.type!=='paletteTableClearProof'||data.id!==id)return;
       finish();
       if(data.token)resolve(data.token);else reject(Error(data.message));
     };
     const deadline=setTimeout(()=>{finish();reject(Error('Palette Workshop did not verify the current archive. Close this review and try again.'));},3500);
     addEventListener('message',receive);
     post('paletteTableTool',{tool:'clearProof',id,token,expectedHash:session.target?.byteHash,palette:session.selection?.palette});
   });
 }
 root.ikemenReviewClearBankB=()=>reviewBankClear({doc:document,opener:selector,prove:proveClearBank,plan:()=>{
   if(!root.isConnected||session.stale||dualBankUi.bankBIdentity!==bankBIdentity)throw Error('The palette workspace changed. Close this review and reopen Clear palette.');
   if(dualBankUi.followA)throw Error('Turn off Link B preview to A in Color Separation before clearing Bank B.');
   if(controlBefore||dualBankUi.drag||!globalThis.ikemenPaletteTaskCanOpen?.())throw Error('Finish the current color or palette draft review before clearing Bank B.');
   const empty=!bankB&&!dualBankUi.scratch&&!dualBankUi.recoveredWorkingBank&&!dualBankUi.bankBUndo.length&&!dualBankUi.bankBRedo.length&&
     colorsB.every(color=>color.every(channel=>channel===0))&&dualBankUi.bankBIndexMap.every((index,at)=>index===at);
   const source=empty?bankA:bankB;
   const count=source?source.storedColorCount:colorsB.length;
   if(!Number.isInteger(count)||count<1||count>256)throw Error('The exact color count for this palette is unavailable.');
   const map=dualBankUi.bankBLinkOrder||dualBankUi.bankBIndexMap;
   if(map.slice(0,count).some(index=>index>=count))throw Error('This Bank B layout moves colors beyond its stored table. Restore identity positions before clearing the palette.');
   const actualLocks=bankBLocks(), before=(empty?colorsA:colorsB).map(color=>color.slice());
   const cleared=fillSwatchRgb(before,Array.from({length:count},(_,index)=>index),[0,0,0],actualLocks);
   const rowLabel=source?source.group+','+source.number+' · physical row '+(source.physicalIndex+1):'';
   const scope=empty?'Bank B is empty. This will clone Bank A ('+rowLabel+') and clear its editable colors as one working edit.':
     bankB?'Working Bank B from palette '+rowLabel+'.':dualBankUi.scratch?'Current Bank B scratch draft. The saved scratch palette is untouched.':'Current local Bank B working palette.';
   const seal=JSON.stringify([bankBIdentity,bankLinkRevision,bankA.physicalIndex,empty,count,bankStamp(),[...actualLocks],session.target?.filename,session.target?.byteHash]);
   const mutates=cleared.colors.some((color,index)=>color.some((channel,at)=>channel!==colorsB[index][at]));
   return {...cleared,clone:empty,scope,count,before,seal,mutates};
 },apply:plan=>{
   const before=bankBSnapshot();
   colorsB.splice(0,colorsB.length,...plan.colors);
   finishBankBGesture(before);
   drawBanks();drawControls();refreshPreview();syncBankBPolicy();
   status(plan.clone?'Bank A cloned and cleared in Bank B. Archive unchanged.':'Cleared '+plan.changed.length+' editable RGB slots in Bank B. Archive unchanged.');
 }});
 applyPaletteFocusRequest(root,preview);setTimeout(publishPaletteCompanionBridge,0)
}
// A redraw replaces the bank controls. Keep keyboard focus on the same bank list, Help or Clone button of the same banks
// (a list that was just changed has already chosen the bank it is held for),
// only while nothing else has taken focus and the user has done nothing since.
let bankFocusHeld=null;
const bankFocusOwner=()=>JSON.stringify([archiveBankIdentity(session?.target,null),dualBankUi.bankAPhysical,dualBankUi.bankBPhysical,document.body.dataset.paletteRoute||'',document.body.dataset.paletteGroup||'']);
const bankHelpOpen=root=>{const tip=globalThis.ikmContextHelp?.inspect(root.querySelector('.bank-note [data-ikm-help]')).tip;return Boolean(tip&&!tip.hidden)};
// The pane inside the live section that scrolls the banks. A render builds a new one, at the top.
const bankPane=root=>{for(let node=root.parentElement;node&&!node.matches('[data-body]');node=node.parentElement)if(/auto|scroll/.test(getComputedStyle(node).overflowY))return node;return null};
function holdBankFocus(){
 const root=sections.querySelector('[data-body="live-edit"] .bank-editor'),node=document.activeElement;if(!root?.contains(node))return;
 const selector=['#bankASelect','#bankBSelect','#cloneBank','.bank-note .ikm-help-trigger'].find(item=>node.matches(item));
 const pane=bankPane(root);
 bankFocusHeld=selector&&document.hasFocus()?{selector,owner:bankFocusOwner(),helpOpen:bankHelpOpen(root),pane,top:pane?.scrollTop||0,left:pane?.scrollLeft||0}:null;
}
function restoreBankFocus(){
 const held=bankFocusHeld,root=sections.querySelector('[data-body="live-edit"] .bank-editor');bankFocusHeld=null;
 if(!held||!root||held.owner!==bankFocusOwner()||!document.hasFocus()||(document.activeElement&&document.activeElement!==document.body))return;
 globalThis.ikmContextHelp?.refresh();const node=root.querySelector(held.selector);
 if(!node||node.disabled||node.closest('[inert],[aria-hidden="true"]')||!node.checkVisibility({checkVisibilityCSS:true}))return;
 const pane=bankPane(root);if(pane&&held.pane&&pane!==held.pane){pane.scrollTop=held.top;pane.scrollLeft=held.left}
 const mark='data-palette-viewport-restore-focus';node.setAttribute(mark,'');try{node.focus({preventScroll:true})}finally{node.removeAttribute(mark)}
 if(!held.helpOpen&&node.matches('.ikm-help-trigger'))globalThis.ikmContextHelp?.hideAll();
}
for(const type of ['pointerdown','keydown','focusin'])addEventListener(type,()=>{bankFocusHeld=null},true);
addEventListener('blur',()=>{bankFocusHeld=null}); // The window only: a removed button also reports blur.
// The route layouts reorder a new bank from their observers, which would drop focus again: restore after them, before the next paint.
const picker_part=(ed,name)=>ed.box.querySelector('[data-ed="'+name+'"]');
const enhanceBankCore=enhanceDualBankEditor;enhanceDualBankEditor=()=>{enhanceBankCore();if(bankFocusHeld)queueMicrotask(restoreBankFocus)};
function enhanceRefresh(){holdBankFocus();const editor=sections.querySelector('[data-body="live-edit"] #spriteEditorMount'),primaryRemap=document.querySelector('#spriteRemapPrimaryDock'),remapHome=editor?.querySelector('#spriteRemapPrimaryHome');if(primaryRemap&&remapHome&&!remapHome.contains(primaryRemap))remapHome.append(primaryRemap);
 const bank=sections.querySelector('[data-body="live-edit"] .bank-editor'),home=bank?.parentElement;
 // A full render puts its Editing & preview box inside the bank. Carry that same box over; only a render can build another.
 const options=bank?.querySelector(':scope > .live-options');
 // Panes around the bank shift while it is out and being reordered. Put them back before the next paint,
 // and keep the browser from adjusting them until the new bank has settled.
 const scrolled=[];for(let node=home;node&&node!==document.body;node=node.parentElement)if(node.scrollTop||node.scrollLeft){scrolled.push([node,node.scrollTop,node.scrollLeft]);node.style.overflowAnchor='none'}
 bank?.remove();enhanceDualBankEditor();
 queueMicrotask(()=>{for(const [node,top,left] of scrolled){node.scrollTop=top;node.scrollLeft=left}});
 requestAnimationFrame(()=>requestAnimationFrame(()=>{for(const [node] of scrolled)node.style.overflowAnchor=''}));
 if(!options)return;
 delete options.dataset.pwOrder; // The route layouts number the children of a new bank only while none has a number.
 (home.querySelector(':scope > .bank-editor')||home).append(options);
}
const dualBankRenderCore=renderLive;renderLive=()=>{holdBankFocus();dualBankRenderCore();requestAnimationFrame(enhanceDualBankEditor)};
`; }

module.exports = { styles, clientScript, identityIndexMap, archiveBankIdentity, retargetPreviewBank, composeIndexMaps, uniqueColorIndices, bankGestureSnapshot, bankGestureChanged, recordBankGesture, stepBankHistory, previewBankFromToggle, bankBStageRequest, rearrangeBank, bankGridDestination };
