'use strict';

// Quick Add destinations. "Create New SFF…" is always available. One destination stays simple (no assignment UI);
// a second destination shows the assignment list and a review for each output.
function html() {
  return `<section class="step" id="destinations"><h2>Destination</h2><div class="body">
<p id="destSummary" class="muted" role="status" aria-live="polite">Images go to the active SFF.</p>
<div class="actions"><button id="destCreateNew" type="button">Create New SFF…</button><button id="destAddExisting" type="button">Add Existing SFF…</button><button id="destWriteNew" type="button" hidden>Write destination SFF files</button></div>
<div id="destRows"></div>
<div id="destAssign" hidden><p class="muted">Check images, then assign them to a destination. Unassigned images go to the active SFF.</p>
<label class="field">Assign checked images to<select id="destTarget"></select></label><button id="destAssignChecked" type="button">Assign checked</button><div id="destImages"></div></div>
<div id="destReview" role="status" aria-live="polite"></div>
<p id="destReport" role="status" aria-live="polite"></p></div></section>`;
}
function clientScript() {
  return `(function(){const $=id=>document.getElementById(id),esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let news=[],existing=[],assignments={},seq=0,counter=0,existingCounter=0,outputs=[],lastKey='',checked=new Set(),writing=null;
const picking=new Set();
const NOACTIVE=initial.noActive===true,ACTIVE='active',dflt=()=>NOACTIVE?((news[0]&&news[0].id)||''):ACTIVE,summary=$('destSummary'),rows=$('destRows'),assign=$('destAssign'),target=$('destTarget'),images=$('destImages'),review=$('destReview'),report=$('destReport');
globalThis.activeSources=()=>NOACTIVE?[]:sources.filter(s=>(assignments[s.id]||ACTIVE)===ACTIVE);
const findDest=id=>existing.find(n=>n.id===id)||news.find(n=>n.id===id);
const label=id=>id===ACTIVE?'Active SFF':(findDest(id)?.path?findDest(id).path.split(/[\\\\/]/).pop():findDest(id)?.kind==='existing'?'Existing SFF':'New SFF');
function payload(){return{destinations:[...existing.map(n=>({id:n.id,kind:'existing',path:n.path||'',label:n.label||'',expectedFingerprint:n.expectedFingerprint||'',palette:{base:n.base||'',applied:n.applied||'',store:n.store===true}})),...news.map(n=>({id:n.id,kind:'new',version:n.version,path:n.path||'',configuration:n.group===''?{}:{group:Number(n.group),startIndex:Number(startIndex.value||0),step:1}}))],assignments:{...assignments},group:Number(group.value||0),startIndex:Number(startIndex.value||0)}}
function assignedExtra(){return [...existing,...news].filter(n=>sources.some(s=>(assignments[s.id]||dflt())===n.id))}
function choosePath(n,type){
  if(pending||picking.has(n.id))return;
  picking.add(n.id);refresh();
  vscode.postMessage({type,destinationId:n.id,version:n.version});
}
function drawRows(){rows.innerHTML=[...existing.map(n=>'<div class="row" data-id="'+n.id+'"><span>Existing SFF '+esc(n.path||'No file chosen')+'</span> <button type="button" data-echoose="'+n.id+'">Change file…</button> <button type="button" data-eremove="'+n.id+'">Remove</button> <label>Base Palette (this SFF) <input data-ebase="'+n.id+'" type="text" autocomplete="off" placeholder="own image palette" value="'+esc(n.base||'')+'" style="width:8em"></label> <label>Applied Palette <input data-eapplied="'+n.id+'" type="text" autocomplete="off" placeholder="Same as Base" value="'+esc(n.applied||'')+'" style="width:8em"></label> <label><input data-estore="'+n.id+'" type="checkbox"'+(n.store?' checked':'')+'> Store Applied as default</label></div>'),...news.map(n=>'<div class="row" data-id="'+n.id+'"><label>New SFF version <select data-version="'+n.id+'"><option value="2.1"'+(n.version==='2.1'?' selected':'')+'>SFF 2.1 (recommended)</option><option value="2.0"'+(n.version==='2.0'?' selected':'')+'>SFF 2.0</option></select></label> <button type="button" data-choose="'+n.id+'">'+(n.path?'Change file…':'Choose file…')+'</button> <span>'+esc(n.path||'No file chosen')+'</span> <label>First group <input data-group="'+n.id+'" type="number" min="0" max="65535" value="'+esc(n.group)+'" placeholder="same as above" style="width:7em"></label> <button type="button" data-remove="'+n.id+'">Remove</button></div>')].join('');
for(const el of rows.querySelectorAll('[data-echoose]'))el.onclick=()=>choosePath(existing.find(x=>x.id===el.dataset.echoose),'chooseExistingSff');
for(const el of rows.querySelectorAll('[data-eremove]'))el.onclick=()=>{const id=el.dataset.eremove;picking.delete(id);existing=existing.filter(n=>n.id!==id);for(const k of Object.keys(assignments))if(assignments[k]===id)delete assignments[k];draw();refresh()};
for(const el of rows.querySelectorAll('[data-ebase]'))el.oninput=el.onchange=()=>{existing.find(n=>n.id===el.dataset.ebase).base=el.value;refresh()};
for(const el of rows.querySelectorAll('[data-eapplied]'))el.oninput=el.onchange=()=>{existing.find(n=>n.id===el.dataset.eapplied).applied=el.value;refresh()};
for(const el of rows.querySelectorAll('[data-estore]'))el.onchange=()=>{existing.find(n=>n.id===el.dataset.estore).store=el.checked;refresh()};
for(const el of rows.querySelectorAll('[data-version]'))el.onchange=()=>{news.find(n=>n.id===el.dataset.version).version=el.value;refresh()};
for(const el of rows.querySelectorAll('[data-choose]'))el.onclick=()=>choosePath(news.find(x=>x.id===el.dataset.choose),'chooseNewSff');
for(const el of rows.querySelectorAll('[data-group]'))el.oninput=el.onchange=()=>{news.find(n=>n.id===el.dataset.group).group=el.value;refresh()};
for(const el of rows.querySelectorAll('[data-remove]'))el.onclick=()=>{const id=el.dataset.remove;picking.delete(id);news=news.filter(n=>n.id!==id);for(const k of Object.keys(assignments))if(assignments[k]===id)delete assignments[k];draw();refresh()}}
function drawAssign(){assign.hidden=(existing.length+news.length)<=(NOACTIVE?1:0);target.innerHTML=(NOACTIVE?'':'<option value="'+ACTIVE+'">Active SFF</option>')+existing.map(n=>'<option value="'+n.id+'">'+esc(label(n.id))+' (existing SFF)</option>').join('')+news.map(n=>'<option value="'+n.id+'">'+esc(label(n.id))+' (SFF '+n.version+')</option>').join('');
images.innerHTML=sources.map(s=>'<label style="display:block"><input type="checkbox" data-check="'+esc(s.id)+'"'+(checked.has(s.id)?' checked':'')+'> '+esc(s.name||s.id)+' \\u2192 <b>'+esc(!(existing.length+news.length)&&NOACTIVE?'(choose a new SFF)':label(assignments[s.id]||dflt()||ACTIVE))+'</b></label>').join('');
for(const el of images.querySelectorAll('[data-check]'))el.onchange=()=>{if(el.checked)checked.add(el.dataset.check);else checked.delete(el.dataset.check)}}
function draw(){drawRows();drawAssign();const parts=[];if(existing.length)parts.push(existing.length+' existing SFF'+(existing.length===1?'':'s'));if(news.length)parts.push(news.length+' new SFF'+(news.length===1?'':'s'));summary.textContent=NOACTIVE?(news.length?'No SFF is open. These images are written to '+news.length+' new SFF file'+(news.length===1?'':'s')+'; nothing existing is changed.':'No SFF is open. Choose Create New SFF… to write these images to a new archive.'):parts.length?'One import, '+(existing.length+news.length+1)+' destinations: the active SFF and '+parts.join(' and ')+'.':'Images go to the active SFF.'}
function drawReview(){review.innerHTML=outputs.map(o=>'<div class="review-row"><b>'+esc(o.label)+'</b> \\u00b7 SFF '+esc(o.version)+' ('+esc(o.versionSource)+')<br>'+esc(o.path||'')+'<br>'+o.images.length+' image'+(o.images.length===1?'':'s')+': '+esc(o.images.slice(0,6).join(', '))+(o.images.length>6?'\\u2026':'')+'<br>Sprite IDs: '+esc(o.ids.slice(0,8).join(', '))+(o.ids.length>8?'\\u2026':'')+' \\u00b7 Axes: '+esc(o.sprites.slice(0,3).map(r=>r.axisX+','+r.axisY).join(' ; '))+' \\u00b7 Palette: '+esc(o.palette)+(o.conflicts.length?'<br><span class="error">ID conflicts in '+esc(o.label)+': '+esc(o.conflicts.map(c=>c.id).join(', '))+'</span>':'')+(o.reason?'<br><span class="error">'+esc(o.reason)+'</span>':'')+(o.write.enabled?'':'<br><span class="muted">Write: '+esc(o.write.reason)+'</span>')+'</div>').join('')}
function proposalRequest(){return {...quickIndexContext(),...(globalThis.baseAppliedIntent?.()||{}),...payload()}}
function proposalKey(request){return JSON.stringify([writerMode,[...picking],request])}
function hasDisplayedReview(){return outputs.length>0&&outputs.every(o=>o.proposalHash)}
globalThis.scopedDestinationReview=()=>{
  if(!assignedExtra().length)return undefined;
  const request=proposalRequest();
  if(lastKey!==proposalKey(request)||!hasDisplayedReview())return null;
  return {...request,reviewedProposals:Object.fromEntries(outputs.map(o=>[o.destinationId,o.proposalHash]))};
};
function syncWrite(){
  const button=$('destWriteNew');button.hidden=!assignedExtra().some(n=>n.path);button.disabled=pending||!hasDisplayedReview();
}
function refresh(){
  const request=proposalRequest(),key=proposalKey(request);
  if(key!==lastKey){
    lastKey=key;
    const requestId=++seq;
    outputs=[];drawReview();
    const destinations=[...existing,...news];
    if(sources.length&&destinations.length&&!picking.size&&destinations.every(n=>n.path))
      vscode.postMessage({...request,type:'destinationPlan',requestId});
  }
  syncWrite();
}
group.addEventListener('input',refresh);startIndex.addEventListener('input',refresh);
$('destCreateNew').onclick=()=>{if(pending)return;const n={id:'new'+(++counter),version:'2.1',path:'',group:''};news.push(n);draw();choosePath(n,'chooseNewSff')};
$('destAddExisting').onclick=()=>{if(NOACTIVE||pending)return;const n={id:'existing'+(++existingCounter),path:'',label:''};existing.push(n);draw();choosePath(n,'chooseExistingSff')};
$('destAssignChecked').onclick=()=>{for(const id of checked)assignments[id]=target.value;checked.clear();draw();render()};
addEventListener('message',event=>{const m=event.data||{};
if(m.refreshDestinations){lastKey='';refresh()};
if(m.type==='existingSffPath'){const n=existing.find(x=>x.id===m.destinationId);if(!n||!picking.delete(n.id))return;if(m.path){if(n.path!==m.path){n.base='';n.applied='';n.store=false}n.path=m.path;n.expectedFingerprint='';n.label=m.path.split(/[\\\\/]/).pop();report.textContent=''}else if(m.error){report.textContent=m.error;if(!n.path){existing=existing.filter(x=>x.id!==n.id)}}else if(m.cancelled&&!n.path){existing=existing.filter(x=>x.id!==n.id)}draw();refresh();return}
if(m.type==='newSffPath'){const n=news.find(x=>x.id===m.destinationId);if(!n||!picking.delete(n.id))return;if(m.path){n.path=m.path;report.textContent=''}else if(m.error){report.textContent=m.error;if(!n.path){news=news.filter(x=>x.id!==n.id)}}else if(m.cancelled&&!n.path){news=news.filter(x=>x.id!==n.id)}draw();refresh();return}
if(m.type==='destinationState'){
  refresh();
  if(m.requestId!==seq)return;
  outputs=m.outputs;
  let stale=false;
  for(const o of outputs){
    const n=existing.find(x=>x.id===o.destinationId);
    if(!n||!o.fingerprint)continue;
    if(n.expectedFingerprint&&n.expectedFingerprint!==o.fingerprint){
      n.expectedFingerprint='';
      report.textContent=o.label+' changed after it was reviewed. Check the refreshed plan before writing.';
      stale=true;
    }else n.expectedFingerprint=o.fingerprint;
  }
  if(stale){refresh();return}
  lastKey=proposalKey(proposalRequest());
  drawReview();syncWrite();return;
}
if(m.type==='destinationReport'&&writing&&m.requestId===writing.requestId){const done=writing;writing=null;pending=false;if(m.writeAvailability)initial.writeAvailability=m.writeAvailability;
const unchanged=done.key===proposalKey(proposalRequest());
if(Array.isArray(m.keepBase)&&unchanged){
  if(m.keepBase.includes(ACTIVE))globalThis.keepBaseApplied?.();
  for(const n of existing)if(m.keepBase.includes(n.id))n.store=false;
}
const saved=new Set(m.saved.flatMap(x=>x.sourceIds));sources=sources.filter(s=>!saved.has(s.id));for(const id of saved)delete assignments[id];
report.textContent=m.message;lastKey='';draw();render();
if(!m.failed.length&&m.activeSourceIds.length&&m.activeCanWrite&&done.proceed&&unchanged)done.proceed();
else if(!m.failed.length&&m.activeSourceIds.length&&m.activeCanWrite&&done.proceed)report.textContent=m.message+' Review the current settings before writing the active SFF.';
else if(!m.failed.length&&m.activeSourceIds.length&&done.proceed)report.textContent=m.message+' The active SFF was not written: '+m.activeReason;
return}});
function writeDestinations(proceed){
  refresh();
  if(!hasDisplayedReview()){report.textContent='Review the current destination plan before writing.';return}
  const request=proposalRequest(),reviewedProposals=Object.fromEntries(outputs.map(o=>[o.destinationId,o.proposalHash]));
  if(!beginPending('Writing destination SFF files\u2026'))return;
  const requestId=++seq;writing={requestId,proceed,key:proposalKey(request)};
  vscode.postMessage({...request,reviewedProposals,includeActiveWrite:Boolean(proceed),type:'destinationWrite',requestId});
}
$('destWriteNew').onclick=()=>{if(assignedExtra().length)writeDestinations(null)};
const original=buildNow.onclick;
buildNow.onclick=function(event){if(!assignedExtra().length)return original.call(this,event);
writeDestinations(()=>original.call(buildNow,event))};
if(NOACTIVE)for(const id of ['stage','advanced','paletteWorkshop','buildNow','baseRow','moreSffTools','openSheetAdvanced','destAddExisting'])$(id).hidden=true;
const baseRender=render;render=function(){baseRender.apply(this,arguments);drawAssign();refresh()};draw();refresh()})();`;
}
// Self-contained (injected into the webview by source): one sentence for the generic review step. Sprite IDs for images
// sent to another destination appear only in that destination's own review, so this step must not claim them.
function reviewSummary(state) {
  const count = state.count, active = state.activeCount, where = ' at group ' + state.group + ', index ' + state.startIndex + ' using ' + state.writer + '.';
  if (active === count) return count + ' image(s) will be staged' + where;
  const note = ' Each destination review lists its own sprite IDs.';
  if (active === 0) return 'No images are staged in the active SFF.' + note;
  return active + ' of ' + count + ' image(s) will be staged in the active SFF' + where + ' The others go to their assigned destinations.' + note;
}
module.exports = { html, clientScript, reviewSummary };
