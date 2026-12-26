'use strict';

// Palette Editing keeps its editor and preview in place while colors change. Edits, Undo and Redo are shown at once and
// numbered. The host answers each number, so an older answer never puts an older color back: whatever the host has not
// answered yet is replayed on top of its colors.
const clientScript = () => String.raw`
var paletteColorOps=[],paletteColorHost=null,paletteColorSeq=0,paletteColorSentAt=0,paletteColorTimer=0,paletteColorGroup=null,paletteColorGroups=0,paletteColorControl='',paletteColorWorking=false,paletteColorOwed=false,paletteColorKept=false;
const paletteColorPage=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),PALETTE_COLOR_IDLE=600;
const samePaletteRgba=(left,right)=>Boolean(left&&right)&&left.every((value,channel)=>value===right[channel]);
const samePaletteTable=(left,right)=>Boolean(left&&right)&&left.length===right.length&&left.every((color,index)=>samePaletteRgba(color,right[index]));
// Repeated steps of one control belong to one Undo until the user pauses, changes the target or control, presses Enter or undoes.
// Writing a value that is already there still wakes every observer of the page.
function setPaletteValue(element,name,value){if(element&&element[name]!==value)element[name]=value}
function breakPaletteColorGroup(){paletteColorGroup=null}
function paletteColorGroupFor(key){
 const now=globalThis.event?.timeStamp||performance.now();
 if(!paletteColorGroup||paletteColorGroup.key!==key||now-paletteColorGroup.at>=PALETTE_COLOR_IDLE)paletteColorGroup={id:paletteColorPage+'-'+(++paletteColorGroups),key,at:now};
 paletteColorGroup.at=performance.now();return paletteColorGroup.id;
}
function notePaletteColorControl(event){
 const target=event.target.closest?.('.bank-fields input,.bank-color-editor canvas');if(!target)return;
 const editor=target.closest('.bank-ed'),name=target.dataset.channel?'range '+target.dataset.channel:target.dataset.number?'number '+target.dataset.number:target.dataset.ed||'';
 const control=(editor?[...editor.parentNode.children].indexOf(editor):0)+' '+name;
 if(control!==paletteColorControl||event.type==='pointerdown'&&target.type!=='number')breakPaletteColorGroup();
 paletteColorControl=control;
 // The field commits its value after this key event.
 if(event.type==='keydown'&&event.key==='Enter')setTimeout(breakPaletteColorGroup,0);
}
for(const type of ['pointerdown','keydown','input','change','wheel'])addEventListener(type,notePaletteColorControl,{capture:true,passive:true});
function rememberPaletteColors(model){
 paletteColorHost=model?.available&&Array.isArray(model.colors)?{colors:model.colors,previewDirty:model.previewDirty,interaction:model.interaction||{},canUndo:model.canUndo,canRedo:model.canRedo,physicalIndex:model.palette?.physicalIndex}:null;
 if(paletteColorOps.some(op=>op.physicalIndex!==paletteColorHost?.physicalIndex))paletteColorOps=[];
}
function overlayPaletteColors(){
 const host=paletteColorHost;if(!host||!live?.available)return;
 let colors=host.colors,active=host.interaction.activeIndex,status=host.interaction.status;
 const steps=(host.interaction.checkpoints||[]).slice(),undone=host.canRedo?(host.interaction.redo||[]).slice():[];
 for(const op of paletteColorOps){
  if(op.kind==='edit'){
   if(samePaletteRgba(colors[op.index],op.color))continue;
   const last=steps.at(-1),joined=Boolean(last?.group)&&last.group===op.group;
   if(!joined)steps.push({colors,group:op.group});
   colors=colors.map((value,index)=>index===op.index?op.color:value);undone.length=0;
   if(joined&&samePaletteTable(colors,last.colors))steps.pop();
   active=op.index;status='Index '+op.index+' changed in the draft. The SFF is unchanged until you save.';
  }else{
   const from=op.kind==='undo'?steps:undone,to=op.kind==='undo'?undone:steps,step=from.pop();
   if(!step)continue;
   to.push({colors});colors=step.colors;status=(op.kind==='undo'?'Undid':'Redid')+' the last color change.';
  }
 }
 const saved=live.paletteBanks?.find(item=>item.physicalIndex===host.physicalIndex)?.colors;
 Object.assign(live,{colors,canUndo:steps.length>0,canRedo:undone.length>0,previewDirty:paletteColorOps.length?!samePaletteTable(colors,saved):host.previewDirty,interaction:{...host.interaction,activeIndex:active,status}});
}
// One message is on its way at a time; quick steps after it wait together. Any other action first sends what is waiting.
function sendPaletteColors(all){
 if(!paletteColorOps)return;clearTimeout(paletteColorTimer);
 const waiting=paletteColorOps.filter(op=>!op.sent);if(!waiting.length)return;
 const left=4000-(performance.now()-paletteColorSentAt);
 if(!all&&left>0&&paletteColorOps.some(op=>op.sent)){paletteColorTimer=setTimeout(()=>sendPaletteColors(false),left);return}
 paletteColorSentAt=performance.now();
 for(const op of waiting){
  op.sent=true;
  if(op.kind==='edit')post('paletteBankColor',{physicalIndex:op.physicalIndex,index:op.index,color:op.color,group:op.group,seq:op.seq});
  else post(op.kind==='undo'?'interactionUndo':'interactionRedo',{seq:op.seq});
 }
}
function queuePaletteColor(physicalIndex,index,color){
 const group=paletteColorGroupFor(JSON.stringify(['A',physicalIndex,index,paletteColorControl])),last=paletteColorOps.at(-1);
 if(last&&!last.sent&&last.kind==='edit'&&last.group===group)last.color=color.slice();
 else paletteColorOps.push({kind:'edit',seq:++paletteColorSeq,physicalIndex,index,color:color.slice(),group,sent:false});
 overlayPaletteColors();sendPaletteColors(false);
}
function stepPaletteColors(kind){
 breakPaletteColorGroup();paletteColorWorking=false;
 if(!paletteColorHost||!(kind==='undo'?live.canUndo:live.canRedo))return;
 paletteColorOps.push({kind,seq:++paletteColorSeq,physicalIndex:paletteColorHost.physicalIndex,sent:false});
 overlayPaletteColors();sendPaletteColors(false);showPaletteColors();
}
function dropPaletteColors(){breakPaletteColorGroup();paletteColorWorking=false;paletteColorOps=paletteColorOps.filter(op=>op.sent)}
function paletteColorBank(){return sections.querySelector('[data-body="live-edit"] .bank-editor')}
const PALETTE_COLOR_KEYS=new Set(['constraints','scopeSummary','previewDirty','interaction','embeddedColor','activeColor','quantizedColor','quantization','canUndo','canRedo','dataUri','focusDataUri','ab','changedReview','precisionConversion','spriteProofRevision','colors','indexPlane','paletteBanks']);
const PALETTE_COLOR_STATE=new Set(['checkpoints','redo','status','activeIndex','randomArmed']);
function paletteColorShape(model,skip){return JSON.stringify(Object.keys(model||{}).filter(key=>!skip.has(key)).sort().map(key=>[key,model[key]]))}
const paletteColorVariation=model=>Boolean(model.previewDirty)&&model.interaction?.checkpoints?.at(-1)?.label==='Before grouped hue variation';
function paletteColorsFit(prior,model){
 const route=document.body.dataset.paletteRoute;
 return Boolean(prior?.available&&model?.available&&['editing','cs'].includes(route)&&document.body.dataset.paletteGroup!=='management'&&paletteColorBank()?.ikemakerSyncColors&&
  prior.constraints?.evidence?.resource?.byteHash===model.constraints?.evidence?.resource?.byteHash&&!paletteColorVariation(prior)&&!paletteColorVariation(model)&&
  prior.ab?.mode===model.ab?.mode&&prior.ab?.actionNumber===model.ab?.actionNumber&&paletteColorShape(prior.interaction,PALETTE_COLOR_STATE)===paletteColorShape(model.interaction,PALETTE_COLOR_STATE)&&
  (model.interaction?.scope!=='group'||paletteColorShape(prior.scopeSummary,new Set())===paletteColorShape(model.scopeSummary,new Set()))&&
  paletteColorShape(prior,PALETTE_COLOR_KEYS)===paletteColorShape(model,PALETTE_COLOR_KEYS));
}
function receivePaletteLive(model,step){
 const prior=live,priorHost=paletteColorHost,began=performance.now(),group=paletteColorGroup&&began-paletteColorGroup.at<PALETTE_COLOR_IDLE?paletteColorGroup:null;
 if(step?.seq)paletteColorOps=paletteColorOps.filter(op=>op.seq>step.seq);
 const fits=step&&priorHost&&paletteColorsFit({...prior,interaction:priorHost.interaction,previewDirty:priorHost.previewDirty},model);
 rememberPaletteColors(model);paletteColorKept=Boolean(fits);
 if(fits){
  const ab=prior.ab&&model.ab?Object.assign(prior.ab,model.ab):model.ab;
  live=Object.assign(prior,model,{ab});overlayPaletteColors();showPaletteColors();queuePaletteColorDetails();
 }else{live=model;overlayPaletteColors();renderLiveGuarded()}
 // Time the page itself needed is not a pause of the user.
 if(group)group.at+=performance.now()-began;
 sendPaletteColors(false);
}
function answerPaletteColors(message){
 paletteColorOps=message.type==='paletteColorStepFailed'?paletteColorOps.filter(op=>op.seq!==message.seq):paletteColorOps.filter(op=>op.seq>message.seq);
 overlayPaletteColors();showPaletteColors();
 if(message.type==='paletteColorStepFailed'){const status=paletteColorBank()?.querySelector('#bankStatus');if(status)status.textContent=message.reason||'That color change was not kept.'}
 sendPaletteColors(false);
}
// What one color step changes on the page while the editor, the sprite and every scroll position stay.
function showPaletteColors(){
 const host=sections.querySelector('[data-body="live-edit"]');if(!host||!live?.available)return;
 paletteColorBank()?.ikemakerSyncColors?.();
 const dirty=Boolean(live.previewDirty),interaction=live.interaction||{},active=Math.max(0,Math.min(255,Number(interaction.activeIndex)||0)),get=id=>host.querySelector(id);
 const note=host.querySelector('.live-tools:has(#undoColor)')?.nextElementSibling;
 if(note?.matches('p')){const text=interaction.status||'Preview-only until you choose Save/Replace. Transparent index 0 starts locked and alpha preservation starts on.';setPaletteValue(note,'textContent',text);setPaletteValue(note,'title',text)}
 setPaletteValue(get('#undoColor'),'disabled',!live.canUndo);
 if(interaction.scope!=='group')setPaletteValue(get('#resetDraft'),'disabled',!dirty);
 for(const [id,name] of [['#paletteBack','Previous'],['#paletteSlider',''],['#paletteNext','Next']]){const control=get(id);if(!control)continue;setPaletteValue(control,'disabled',dirty);if(name)setPaletteValue(control,'title',dirty?'Reset or save the draft before changing palettes':name+' embedded palette')}
 if(interaction.scope==='index'){
  const locked=(interaction.lockedIndexes||[]).includes(active),lock=get('#lockColor');
  for(const id of ['#pasteColor','#restoreColor','#randomColor'])setPaletteValue(get(id),'disabled',locked);
  if(lock&&!lock.title.startsWith(locked?'Unlock':'Lock')){lock.title=(locked?'Unlock':'Lock')+' active index';lock.setAttribute('aria-label',(locked?'Unlock':'Lock')+' active palette index');lock.textContent=locked?'🔒':'🔓'}
 }
 if(get('#indexBack'))get('#indexBack').onclick=()=>post('interactionIndex',{value:(active+255)%256});
 if(get('#indexNext'))get('#indexNext').onclick=()=>post('interactionIndex',{value:(active+1)%256});
 const swatch=get('#liveColor'),color=live.colors?.[active];if(swatch&&color)setPaletteValue(swatch,'value','#'+color.slice(0,3).map(value=>value.toString(16).padStart(2,'0')).join(''));
 const chip=host.querySelector('.live-color>.chip');if(chip&&color){const shade=rgbaColor(color);if(chip.dataset.shade!==shade){chip.dataset.shade=shade;chip.style.background=shade}}
 if(get('#liveColor'))get('#liveColor').onchange=event=>post('paletteHtmlColor',{colorIndex:active,value:event.target.value});
 const list=sections.querySelector('#embeddedPaletteList');if(list&&list.dataset.draft!==String(dirty))list.ikemakerDraft?.(dirty);
}
// Reviews and notes around the editor follow when the steps pause, so they never slow the next one.
let paletteColorDetails=0;
function queuePaletteColorDetails(){clearTimeout(paletteColorDetails);paletteColorDetails=setTimeout(()=>{
 if(!paletteColorBank()?.ikemakerSyncColors||!live?.available)return;
 const active=paletteColorGroup&&performance.now()-paletteColorGroup.at<PALETTE_COLOR_IDLE?paletteColorGroup:null,began=performance.now();
 showPaletteColorDetails();showPaletteUsageDetails();
 if(active)active.at+=performance.now()-began;
},300)}
function showPaletteColorDetails(){
 const host=sections.querySelector('[data-body="live-edit"]');if(!host)return;
 const dim=live.interaction?.focusMode!=='off',plain=host.querySelector('.live-preview>img');if(plain)plain.src=dim?live.focusDataUri||live.dataUri:live.dataUri;
 const thumb=sections.querySelector('#embeddedPaletteSprite');if(thumb&&!thumb.hidden&&live.dataUri)thumb.src=live.dataUri;
 const text=[...host.querySelectorAll('.live-options>p.muted')].find(item=>item.textContent.startsWith('Embedded '));
 if(text)text.textContent='Embedded '+(live.embeddedColor||[]).join(',')+' · preview '+(live.activeColor||[]).join(',')+' · comparison '+(live.quantizedColor||[]).join(',')+' · '+(live.quantization?.changedCount||0)+' affected entries. Comparison never changes saved colors.';
 host.querySelector('.live-options')?.ikemakerPrecision?.();
 const limits=host.querySelector('.constraint-reasons'),wasOpen=limits?.open,parent=limits?.parentNode,next=limits?.nextSibling;limits?.remove();
 renderConstraintReasons(host);const fresh=host.querySelector('.constraint-reasons');if(fresh&&limits){fresh.open=wasOpen;parent.insertBefore(fresh,next)}
 const oldReview=host.querySelector('.changed-review'),oldToggle=host.querySelector('[data-changed-toggle]');
 if(oldReview){oldReview.replaceWith(oldReview.ikemakerPlace=document.createComment(''));}
 const togglePlace=oldToggle?document.createComment(''):null;oldToggle?.replaceWith(togglePlace);
 setupChangedReview(oldReview?.ikemakerPicked);
 const review=host.querySelector('.changed-review'),toggle=host.querySelector('[data-changed-toggle]');
 if(review&&oldReview){review.open=oldReview.open;oldReview.ikemakerPlace.replaceWith(review)}else oldReview?.ikemakerPlace.remove();
 if(toggle&&togglePlace)togglePlace.replaceWith(toggle);else togglePlace?.remove();
 live.ab?.reload?.();
}
function receivePaletteSession(next,step){
 const fits=step&&['editing','cs'].includes(document.body.dataset.paletteRoute)&&paletteColorBank()?.ikemakerSyncColors&&next.sessionId===session.sessionId&&next.target?.byteHash===session.target?.byteHash&&
  next.context.kind===session.context.kind&&next.stale===session.stale&&next.applyAllowed===session.applyAllowed&&!next.candidate?.active&&!session.candidate?.active;
 session=next;bankHighlight.refresh(session);
 if(!fits)return false;
 paletteColorOwed=true;renderDraftFacts(true);queuePaletteColorDetails();
 return true;
}
function showPaletteUsageDetails(){
 const host=sections.querySelector('[data-body="live-edit"]'),usage=host.querySelector('.palette-usage-variations'),open=usage&&['usage-review','hue-relationships'].map(name=>usage.querySelector('[data-'+name+']')?.open);
 if(usage&&!usage.contains(document.activeElement)){
  attachPaletteUsageVariations(host,live,session,post);
  ['usage-review','hue-relationships'].forEach((name,at)=>{const details=host.querySelector('.palette-usage-variations [data-'+name+']');if(details)details.open=Boolean(open[at])});
 }
 host.querySelector('#usedColorScope')?.onchange?.();
}
// Sections outside this task are brought up to date when the user goes there.
const paletteColorRoute=setPaletteRoute;setPaletteRoute=(id,group)=>{paletteColorRoute(id,group);if(paletteColorOwed){paletteColorOwed=false;render()}};
`;

const styles = () => `
[data-body="live-edit"] .live-tools:has(#undoColor)+p,#embeddedPaletteStatus{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:1.3em}
`;
module.exports = { clientScript, styles };
