'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { readSff, friendlyVersion, spritePng } = require('./sff_reader');
const { stringifyCsv } = require('./sff');
const { spriteSystemName } = require('./sff_names');
const { buildAssembly, operationLabel } = require('./sff_assembly_model');
const { createBuildPackage } = require('./sff_commands');
const { DEFAULT_PROFILE } = require('./sff_build_profile');
const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
const { launchControlsHtml, launchControlsClientScript, handleLaunchMessage } = require('./launch_controls');
const { transactionalWriteSet, transactionalWrite, beginExternalMutation } = require('./mutation_safety');
const { FormDrafts } = require('./form_drafts');
const { validateSffTransferAssemblySeed } = require('./sff_transfer_assembly_adapter');
const { analyzeSffTransferConflicts } = require('./sff_transfer_conflict_model');
const { planSffTransferResolution } = require('./sff_transfer_resolution_model');
const { collectSffTransferDecisions } = require('./sff_transfer_decision_ui');
const { prepareSffTransferBuild } = require('./sff_transfer_apply');
const { transferRecoveryMessage } = require('./sff_transfer_recovery_message');

let formDrafts = new FormDrafts();
const sessions = new Map();
const ASSEMBLY_MESSAGE_TYPES = new Set(['thumb', 'assemblyDraft', 'discardAssemblyDraft', 'rejectAssemblyTransferSeed', 'resolveAssemblyTransfer', 'applyAssemblyTransfer', 'build']);
const MAX_OPERATIONS = 5000, MAX_SELECTION = 10000, MAX_REVISION = 1000000000;

function json(value) { return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026'); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }
function plainObject(value) { return Boolean(value) && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null); }
function exactObject(value, keys) { return plainObject(value) && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort()); }
function validDigest(value) { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }
function compact(archive) {
  const groups = new Map();
  for (const sprite of archive.sprites) { if (!groups.has(sprite.group)) groups.set(sprite.group, []); groups.get(sprite.group).push({ index: sprite.index, number: sprite.number, axisX: sprite.axisX, axisY: sprite.axisY, width: sprite.width, height: sprite.height, name: spriteSystemName(sprite.group, sprite.number).systemName || '' }); }
  return { filename: archive.filename, version: friendlyVersion(archive.version), count: archive.sprites.length, groups: [...groups].map(([group, sprites]) => ({ group, sprites })) };
}
function resolveAppliedPhysicalMappings({ resolution, validated, specification, finalRows }) {
  if (!Array.isArray(resolution?.items) || !Array.isArray(validated?.sourceSelection?.items) || !Array.isArray(specification?.sprites) || !Array.isArray(finalRows)) throw new TypeError('Exact Transfer result evidence is required.');
  const sourceItems = new Map(validated.sourceSelection.items.map(item => [item.id, item]));
  return resolution.items.filter(item => item.action === 'copy').map(item => {
    const sourceItem = sourceItems.get(item.id), destinationPhysicalIndex = specification.sprites.findIndex(row => row?.source?.provenance?.sourceIdentity === item.id), match = finalRows[destinationPhysicalIndex];
    if (!sourceItem || destinationPhysicalIndex < 0 || !match || match.identity !== item.destinationIdentity) throw new Error(`The verified candidate does not expose the sealed physical Destination mapping for ${item.id} → ${item.destinationIdentity}.`);
    return { sourceId: item.id, sourceContentFingerprint: sourceItem.contentFingerprint, destinationId: item.destinationIdentity, destinationPhysicalIndex, destinationPhysicalOccurrence: finalRows.slice(0, destinationPhysicalIndex + 1).filter(row => row.identity === item.destinationIdentity).length - 1, destinationContentFingerprint: match.evidence };
  });
}
async function chooseSff(title) { const picked = await vscode.window.showOpenDialog({ title, canSelectMany: false, filters: { 'SFF archive': ['sff'] } }); return picked?.[0]?.fsPath || ''; }
function fileHash(filename) { return fs.existsSync(filename) ? crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex') : ''; }
function assemblyReference(baseFile, sourceFile) {
  const baseHash = fileHash(baseFile), sourceHash = fileHash(sourceFile);
  return baseHash && sourceHash ? { baseFile: path.resolve(baseFile), sourceFile: path.resolve(sourceFile), baseHash, sourceHash, identity: crypto.createHash('sha256').update(path.resolve(baseFile).toLowerCase()).update('\0').update(baseHash).update('\0').update(path.resolve(sourceFile).toLowerCase()).update('\0').update(sourceHash).digest('hex') } : null;
}
function validReference(reference) { const current = reference?.baseFile && reference?.sourceFile ? assemblyReference(reference.baseFile, reference.sourceFile) : null; return current && current.identity === reference.identity && current.baseHash === reference.baseHash && current.sourceHash === reference.sourceHash ? current : null; }
function normalizeAssemblyOperations(value, base, source) {
  if (!Array.isArray(value) || value.length > MAX_OPERATIONS || !Array.isArray(base?.sprites) || !Array.isArray(source?.sprites)) return null;
  const sourceIndices = new Set(source.sprites.map(sprite => sprite.index)), sourceGroups = new Set(source.sprites.map(sprite => sprite.group)), baseGroups = new Set(base.sprites.map(sprite => sprite.group));
  const operations = [];
  for (const item of value) {
    const hasTarget = Object.prototype.hasOwnProperty.call(item || {}, 'targetGroup'), keys = hasTarget ? ['selection','targetGroup','mode','preserveDestinationAxis','label'] : ['selection','mode','preserveDestinationAxis','label'];
    if (!exactObject(item, keys) || !plainObject(item.selection) || !['append','replace'].includes(item.mode) || typeof item.preserveDestinationAxis !== 'boolean' || typeof item.label !== 'string') return null;
    const hasIndices = exactObject(item.selection, ['indices']), hasGroups = exactObject(item.selection, ['groups']);
    if (hasIndices === hasGroups) return null;
    const values = hasIndices ? item.selection.indices : item.selection.groups, admitted = hasIndices ? sourceIndices : sourceGroups, limit = hasIndices ? MAX_SELECTION : 1000;
    if (!Array.isArray(values) || !values.length || values.length > limit || values.some(value => !Number.isSafeInteger(value) || !admitted.has(value)) || new Set(values).size !== values.length) return null;
    if (hasTarget && (!Number.isSafeInteger(item.targetGroup) || !baseGroups.has(item.targetGroup))) return null;
    const selection = hasIndices ? { indices: [...values] } : { groups: [...values] }, normalized = { selection, ...(hasTarget ? { targetGroup: item.targetGroup } : {}), mode: item.mode, preserveDestinationAxis: item.preserveDestinationAxis };
    operations.push({ ...normalized, label: operationLabel(normalized) });
  }
  return operations;
}
function safeAssemblyDraft(value, base, source) {
  if (!exactObject(value, ['operations','selected','mode','preserveDestinationAxis']) || !['append','replace'].includes(value.mode) || typeof value.preserveDestinationAxis !== 'boolean' || !Array.isArray(value.selected) || value.selected.length > MAX_SELECTION) return null;
  const operations = normalizeAssemblyOperations(value.operations, base, source); if (!operations) return null;
  const sourceIndices = new Set(source.sprites.map(sprite => sprite.index));
  if (value.selected.some(index => !Number.isSafeInteger(index) || !sourceIndices.has(index)) || new Set(value.selected).size !== value.selected.length) return null;
  return { operations, selected: [...value.selected], mode: value.mode, preserveDestinationAxis: value.preserveDestinationAxis };
}
function transferIdentity(seed) { return seed?.authority?.requestIdentity || ''; }
function validAssemblyMessage(message, base, source, transferSeed = null) {
  if (!plainObject(message) || !ASSEMBLY_MESSAGE_TYPES.has(message.type)) return false;
  if (message.type === 'thumb') return exactObject(message, ['type','request']) && /^(source|base):\d+$/.test(message.request);
  if (message.type === 'assemblyDraft') return exactObject(message, ['type','identity','revision','draft']) && validDigest(message.identity) && Number.isSafeInteger(message.revision) && message.revision > 0 && message.revision <= MAX_REVISION && Boolean(safeAssemblyDraft(message.draft, base, source));
  if (message.type === 'discardAssemblyDraft') return exactObject(message, ['type','identity']) && validDigest(message.identity);
  if (message.type === 'build') return exactObject(message, ['type','identity','revision','operations']) && validDigest(message.identity) && Number.isSafeInteger(message.revision) && message.revision >= 0 && message.revision <= MAX_REVISION && Boolean(normalizeAssemblyOperations(message.operations, base, source)?.length);
  if (message.type === 'rejectAssemblyTransferSeed' || message.type === 'resolveAssemblyTransfer' || message.type === 'applyAssemblyTransfer') return exactObject(message, ['type','transferIdentity']) && validDigest(message.transferIdentity) && message.transferIdentity === transferIdentity(transferSeed);
  return false;
}

function html(model) { const clientModel=json(model);model={...model,source:{...model.source,filename:escapeHtml(model.source.filename)},base:{...model.base,filename:escapeHtml(model.base.filename)}};return `<!doctype html><html><head><meta charset="utf-8"><style>
:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}header{display:flex;gap:7px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--vscode-panel-border);flex-wrap:wrap;position:sticky;top:0;z-index:4;background:var(--vscode-editor-background)}button,select{font:inherit}button{padding:6px 9px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0;cursor:pointer}button:disabled,select:disabled,input:disabled{cursor:not-allowed;opacity:.58}button:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}main{min-height:calc(100vh - 48px);display:grid;grid-template-columns:minmax(240px,1fr) minmax(260px,320px) minmax(240px,1fr)}.archive{overflow:auto;padding:10px;min-width:0}.plan{border-left:1px solid var(--vscode-panel-border);border-right:1px solid var(--vscode-panel-border);padding:10px;overflow:auto;min-width:0}.group{border:1px solid var(--vscode-panel-border);margin:7px 0;background:var(--vscode-sideBar-background)}.group>summary{padding:8px;cursor:pointer}.group-actions{display:flex;gap:5px;flex-wrap:wrap;padding:0 7px 7px}.sprites{padding:3px}.sprite{display:grid;grid-template-columns:58px minmax(0,1fr);gap:7px;align-items:center;padding:4px;border:1px solid transparent;cursor:pointer;width:100%;color:inherit;background:transparent;font:inherit;text-align:left}.sprite.selected,.sprite[aria-pressed="true"]{border-color:var(--vscode-focusBorder);box-shadow:inset 0 0 0 1px var(--vscode-focusBorder)}.sprite.review-boundary{box-shadow:inset 0 3px var(--vscode-charts-yellow),inset 0 -3px var(--vscode-charts-yellow)}.sprite img,.preview{width:54px;height:54px;object-fit:contain;background:#282828}.drop{outline:2px dashed var(--vscode-focusBorder)}.operation,.transfer-review{padding:7px;margin:6px 0;border:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}.transfer-review{border-color:var(--vscode-charts-yellow)}.muted{color:var(--vscode-descriptionForeground)}.status{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}label{display:block;margin:8px 0}@media(max-width:850px){main{grid-template-columns:minmax(0,1fr)}.plan{order:-1;border-left:0;border-right:0;border-bottom:1px solid var(--vscode-panel-border)}header{position:static}}</style></head><body><header><b>Two-SFF Assembly</b><span class="muted">Drag source groups or selected sprites, or use the keyboard buttons in each group.</span><button id="build">Create reviewed SFF package…</button><button id="discardDraft" hidden>Discard recovered plan</button><span id="draftStatus" class="status" role="status" aria-live="polite"></span><span id="actionStatus" class="status muted" role="status" aria-live="polite">Select Source sprites, then choose a Destination group.</span>${launchControlsHtml('sff_assembly')}</header><main><section class="archive" aria-labelledby="sourceHeading"><h2 id="sourceHeading">Source · ${model.source.count} sprites</h2><p>${model.source.filename}</p><p id="selectionStatus" class="muted" role="status" aria-live="polite">No Source sprites selected.</p><div id="source" role="group" aria-label="Source sprite selection"></div></section><aside class="plan" aria-labelledby="planHeading"><h2 id="planHeading">Assembly plan</h2><div id="transferReview" class="transfer-review" role="region" aria-label="Reviewed SFF Transfer selection" aria-live="polite" hidden></div><label>Drop behavior <select id="mode"><option value="append">Add at next free indexes</option><option value="replace">Replace matching indexes</option></select></label><label><input type="checkbox" id="axis" checked> Keep destination axis when replacing</label><button id="original">Add selected using original groups/indexes</button><button id="clear">Clear plan</button><div id="ops" role="list" aria-label="Planned assembly operations"></div><p class="muted">Nothing is written until you create the package. Collisions stop the operation unless Replace is explicitly selected.</p></aside><section class="archive" aria-labelledby="baseHeading"><h2 id="baseHeading">Destination / template · ${model.base.count} sprites</h2><p>${model.base.filename}</p><div id="base" role="group" aria-label="Destination sprite groups"></div></section></main><script>
const vscode=acquireVsCodeApi(),model=${clientModel},recovered=model.recoveredDraft,byId=id=>document.getElementById(id),mode=byId('mode'),axis=byId('axis');let incoming=model.transferSeed||null,incomingAnalysis=model.transferAnalysis||null,incomingResolution=null,transferConflict=!!(incoming&&recovered?.operations?.length),selected=new Set(transferConflict?(recovered?.selected||[]):(incoming?.sourceSelection?.physicalIndices||recovered?.selected||[])),anchor=-1,operations=recovered?.operations||[],revision=0,storedRevision=0,hostBusy=false,archiveStale=false,thumbObserver=null;const MAX_THUMBS=512,thumbs=new Map(),requestedThumbs=new Set(),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),sourceOrder=model.source.groups.flatMap(g=>g.sprites.map(s=>s.index));
const transferId=()=>incoming?.authority?.requestIdentity||'';
function snapshot(){return{operations:operations.map(o=>({...o,selection:o.selection.indices?{indices:[...o.selection.indices]}:{groups:[...o.selection.groups]}})),selected:[...selected],mode:mode.value,preserveDestinationAxis:axis.checked}}
function stage(){if(archiveStale||!model.reference?.identity)return;revision++;vscode.postMessage({type:'assemblyDraft',identity:model.reference.identity,revision,draft:snapshot()});syncControls()}
function reason(control,disabled,text){if(!control)return;control.dataset=control.dataset||{};control.dataset.baseLabel=control.dataset.baseLabel||control.getAttribute?.('aria-label')||control.closest?.('label')?.textContent?.trim()||control.textContent?.trim()||control.id||'Control';control.disabled=Boolean(disabled);control.title=disabled?text:(control.dataset.readyTitle||'');control.setAttribute?.('aria-label',disabled?control.dataset.baseLabel+'. '+text:control.dataset.baseLabel)}
function syncControls(){const pending=storedRevision<revision,hasSelection=selected.size>0,hasOperations=operations.length>0,wait=archiveStale?'The Destination SFF changed. Reopen Assembly to continue.':'Wait for the current SFF Assembly action to finish.',blocked=hostBusy||archiveStale,transfer=Boolean(incoming);reason(byId('build'),blocked||!hasOperations||pending||transfer,blocked?wait:transfer?'Resolve or keep/reject the reviewed Transfer selection first.':!hasOperations?'Add at least one operation first.':'Wait for the assembly draft to finish saving.');reason(byId('discardDraft'),blocked,wait);reason(byId('original'),blocked||!hasSelection||transfer,blocked?wait:transfer?'Finish the reviewed Transfer selection first.':'Select one or more Source sprites first.');reason(byId('clear'),blocked||!hasOperations,blocked?wait:'The assembly plan is already empty.');reason(mode,blocked||transfer,blocked?wait:'Finish the reviewed Transfer selection first.');reason(axis,blocked||transfer,blocked?wait:'Finish the reviewed Transfer selection first.');for(const control of document.querySelectorAll('#source .sprite,[data-select-group],[data-add-group],[data-remove]'))reason(control,blocked||transfer,blocked?wait:'Finish the reviewed Transfer selection first.');const ready=incomingResolution?.readyForApply===true;reason(byId('resolveTransfer'),blocked||!incoming||transferConflict,blocked?wait:!incoming?'No reviewed Transfer selection is active.':'Choose whether to replace or keep the recovered plan first.');reason(byId('applyTransfer'),blocked||!ready,blocked?wait:'Review and resolve every Transfer decision first.');reason(byId('loadTransfer'),blocked,wait);reason(byId('keepRecovered'),blocked,wait)}
function thumbMarkup(side,index){const request=side+':'+index,uri=thumbs.get(request);return '<img alt="" loading="lazy" '+(uri?'src="'+esc(uri)+'"':'data-thumb="'+request+'"')+'>'}
function groupHtml(g,isSource){const active=anchor>=0?anchor:(selected.size?[...selected][0]:sourceOrder[0]),canDrag=isSource&&!incoming&&!hostBusy&&!archiveStale;return '<details class="group" data-group="'+g.group+'" '+(g.sprites.length<20?'open':'')+'><summary draggable="'+canDrag+'" data-drag-group="'+g.group+'"><b>Group '+g.group+'</b> · '+g.sprites.length+' sprites</summary><div class="group-actions">'+(isSource?'<button type="button" data-select-group="'+g.group+'">Select all in group '+g.group+'</button>':'<button type="button" data-add-group="'+g.group+'">Add selected to group '+g.group+'</button>')+'</div><div class="sprites">'+g.sprites.map(s=>{const label='Sprite '+g.group+','+s.number+' · '+(s.name||'Unmapped')+' · axis '+s.axisX+','+s.axisY;return isSource?'<button type="button" class="sprite '+(selected.has(s.index)?'selected ':'')+'" draggable="'+canDrag+'" data-index="'+s.index+'" data-group="'+g.group+'" aria-pressed="'+(selected.has(s.index)?'true':'false')+'" tabindex="'+(s.index===active?'0':'-1')+'" aria-label="'+esc(label)+(selected.has(s.index)?' · selected':' · not selected')+'">'+thumbMarkup('source',s.index)+'<span><b>'+g.group+','+s.number+'</b><br>'+esc(s.name||'Unmapped')+'<br><small>axis '+s.axisX+','+s.axisY+'</small></span></button>':'<div class="sprite '+(incoming?.destinationBoundary?.targetPhysicalIndex===s.index?'review-boundary':'')+'" data-index="'+s.index+'" data-group="'+g.group+'" role="group" aria-label="'+esc(label)+'">'+thumbMarkup('base',s.index)+'<span><b>'+g.group+','+s.number+'</b><br>'+esc(s.name||'Unmapped')+'<br><small>axis '+s.axisX+','+s.axisY+'</small></span></div>'}).join('')+'</div></details>'}
function beginHostAction(text){hostBusy=true;byId('actionStatus').textContent=text;syncControls()}
function renderTransfer(){const host=byId('transferReview');host.hidden=!incoming;if(!incoming){host.innerHTML='';return}const boundary=incoming.destinationBoundary,where=boundary?boundary.placement+' '+boundary.targetIdentity+' · physical '+boundary.targetPhysicalIndex:'placement not chosen',u=incomingAnalysis?.unresolved||{},ready=incomingResolution?.readyForApply===true;host.innerHTML='<b>Reviewed Transfer selection</b><p>'+incoming.sourceSelection.physicalIndices.length+' exact Source occurrence(s) · '+esc(where)+'</p><p><b>Initial conflicts:</b> '+(u.placement?'placement · ':'')+(u.identity||0)+' identity · '+(u.links||0)+' link · '+(u.palettes||0)+' palette decision(s)</p><p class="muted">'+(ready?'All choices are resolved. Prepare creates an immutable candidate package; a separate final confirmation is required before the Destination SFF is replaced.':'Identity conflicts, linked sprites, palette compatibility, insertion order, and Apply still require review. The active SFF cannot be changed from this unresolved plan.')+'</p>'+(transferConflict?'<button id="loadTransfer">Replace recovered plan with this review</button> <button id="keepRecovered">Keep recovered plan</button>':'<button id="resolveTransfer">Review Transfer decisions…</button> <button id="applyTransfer">Prepare / Apply reviewed Transfer…</button>');if(transferConflict){byId('loadTransfer').onclick=()=>{operations=[];selected=new Set(incoming.sourceSelection.physicalIndices);transferConflict=false;byId('actionStatus').textContent='Recovered plan replaced by the reviewed Transfer selection.';render();stage()};byId('keepRecovered').onclick=()=>{const identity=transferId();beginHostAction('Keeping the recovered plan…');vscode.postMessage({type:'rejectAssemblyTransferSeed',transferIdentity:identity})}}else{byId('resolveTransfer').onclick=()=>{beginHostAction('Reviewing Transfer decisions…');vscode.postMessage({type:'resolveAssemblyTransfer',transferIdentity:transferId()})};byId('applyTransfer').onclick=()=>{beginHostAction('Preparing the reviewed Transfer…');vscode.postMessage({type:'applyAssemblyTransfer',transferIdentity:transferId()})}}}
function requestThumb(img){const request=img?.dataset?.thumb;if(!request||requestedThumbs.has(request))return;requestedThumbs.add(request);vscode.postMessage({type:'thumb',request})}
function requestVisibleThumbs(){const images=[...document.querySelectorAll('img[data-thumb]')];if(typeof IntersectionObserver==='undefined'){for(const img of images)requestThumb(img);return}thumbObserver?.disconnect();thumbObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){requestThumb(entry.target);thumbObserver.unobserve(entry.target)}},{rootMargin:'160px'});for(const img of images)thumbObserver.observe(img)}
function render(focusIndex){byId('source').innerHTML=model.source.groups.map(g=>groupHtml(g,true)).join('');byId('base').innerHTML=model.base.groups.map(g=>groupHtml(g,false)).join('');byId('ops').innerHTML=operations.length?operations.map((o,i)=>'<div class="operation" role="listitem">'+esc(o.label)+'<br><button type="button" data-remove="'+i+'" aria-label="Remove operation '+(i+1)+': '+esc(o.label)+'">Remove</button></div>').join(''):'<p class="muted">No assembly operations yet.</p>';byId('selectionStatus').textContent=selected.size?selected.size+' Source sprite'+(selected.size===1?'':'s')+' selected.':'No Source sprites selected.';renderTransfer();wire();syncControls();requestVisibleThumbs();if(Number.isInteger(focusIndex))document.querySelector('#source .sprite[data-index="'+focusIndex+'"]')?.focus()}
function wire(){const spriteButtons=[...document.querySelectorAll('#source .sprite')];spriteButtons.forEach((el,pos)=>{el.onclick=e=>{const id=+el.dataset.index;if(e.shiftKey&&anchor>=0){const all=spriteButtons.map(x=>+x.dataset.index),a=all.indexOf(anchor),b=all.indexOf(id);selected.clear();for(let i=Math.min(a,b);i<=Math.max(a,b);i++)selected.add(all[i])}else if(e.ctrlKey||e.metaKey){selected.has(id)?selected.delete(id):selected.add(id)}else selected=new Set([id]);anchor=id;render(id);stage()};el.onkeydown=e=>{const delta=e.key==='ArrowRight'||e.key==='ArrowDown'?1:e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:0,next=e.key==='Home'?0:e.key==='End'?spriteButtons.length-1:delta?Math.max(0,Math.min(spriteButtons.length-1,pos+delta)):-1;if(next<0)return;e.preventDefault();for(const button of spriteButtons)button.tabIndex=-1;spriteButtons[next].tabIndex=0;spriteButtons[next].focus()};el.ondragstart=e=>{const ids=selected.has(+el.dataset.index)?[...selected]:[+el.dataset.index];e.dataTransfer.setData('text/plain',JSON.stringify({indices:ids}))}});document.querySelectorAll('[data-select-group]').forEach(el=>el.onclick=()=>{const group=+el.dataset.selectGroup,found=model.source.groups.find(item=>item.group===group);selected=new Set((found?.sprites||[]).map(sprite=>sprite.index));anchor=found?.sprites?.[0]?.index??-1;render(anchor);stage()});document.querySelectorAll('[data-add-group]').forEach(el=>el.onclick=()=>add({indices:[...selected]},+el.dataset.addGroup));document.querySelectorAll('[data-drag-group]').forEach(el=>el.ondragstart=e=>e.dataTransfer.setData('text/plain',JSON.stringify({groups:[+el.dataset.dragGroup]})));document.querySelectorAll('#base .group').forEach(el=>{el.ondragover=e=>{e.preventDefault();el.classList.add('drop')};el.ondragleave=()=>el.classList.remove('drop');el.ondrop=e=>{e.preventDefault();el.classList.remove('drop');try{const value=JSON.parse(e.dataTransfer.getData('text/plain'));if(!value||(!Array.isArray(value.indices)&&!Array.isArray(value.groups)))throw new Error('unsupported drop');add(value,+el.dataset.group)}catch(error){byId('actionStatus').textContent='That drop did not contain a current Source sprite or group selection.'}}});document.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{operations.splice(+el.dataset.remove,1);byId('actionStatus').textContent='Operation removed.';render();stage();byId('clear').focus()})}
const wireWithDrag=wire;wire=function(){wireWithDrag();if(archiveStale||hostBusy||incoming){for(const element of document.querySelectorAll('[data-drag-group],#source .sprite')){element.draggable=false;element.ondragstart=null}for(const element of document.querySelectorAll('#base .group')){element.ondragover=null;element.ondragleave=null;element.ondrop=null}}};
function add(selection,targetGroup){if(incoming||hostBusy||archiveStale)return;if(!Array.isArray(selection.indices)&&!Array.isArray(selection.groups))return;if(Array.isArray(selection.indices)&&!selection.indices.length){byId('actionStatus').textContent='Select one or more Source sprites first.';byId('source').focus?.();return}const o={selection:Array.isArray(selection.indices)?{indices:[...selection.indices]}:{groups:[...selection.groups]},targetGroup,mode:mode.value,preserveDestinationAxis:axis.checked};o.label=o.mode+': '+((o.selection.indices||[]).length?o.selection.indices.length+' selected sprite(s)':'group '+o.selection.groups.join(','))+' → group '+targetGroup;operations.push(o);byId('actionStatus').textContent='Operation added to Destination group '+targetGroup+'.';render();stage()}
byId('original').onclick=()=>{if(!selected.size)return;const o={selection:{indices:[...selected]},mode:mode.value,preserveDestinationAxis:axis.checked};o.label=o.mode+': '+selected.size+' selected sprite(s) → original identities';operations.push(o);byId('actionStatus').textContent='Operation added with original identities.';render();stage()};byId('clear').onclick=()=>{operations=[];byId('actionStatus').textContent='Assembly plan cleared.';render();stage()};mode.value=recovered?.mode||'append';axis.checked=recovered?.preserveDestinationAxis!==false;mode.onchange=axis.onchange=stage;byId('discardDraft').hidden=!recovered;byId('draftStatus').textContent=recovered?'Recovered the plan for these exact SFF files.':'';byId('discardDraft').onclick=()=>{beginHostAction('Discarding the recovered plan…');vscode.postMessage({type:'discardAssemblyDraft',identity:model.reference?.identity})};byId('build').onclick=()=>{beginHostAction('Preparing the reviewed SFF package…');vscode.postMessage({type:'build',identity:model.reference?.identity,revision,operations:snapshot().operations})};addEventListener('message',e=>{const m=e.data||{};if(m.type==='thumb'&&typeof m.request==='string'&&typeof m.uri==='string'){thumbs.set(m.request,m.uri);while(thumbs.size>MAX_THUMBS){const evicted=thumbs.keys().next().value;thumbs.delete(evicted);requestedThumbs.delete(evicted)}for(const img of document.querySelectorAll('img[data-thumb="'+m.request+'"]')){img.src=m.uri;img.removeAttribute('data-thumb')}}if(m.type==='assemblyActionState'){hostBusy=Boolean(m.busy);byId('actionStatus').textContent=m.status||'';syncControls()}if(m.type==='assemblyTransferSeedOffered'){incoming=m.seed;incomingAnalysis=m.analysis;incomingResolution=null;transferConflict=operations.length>0;if(!transferConflict)selected=new Set(incoming.sourceSelection.physicalIndices);render();if(!transferConflict)stage()}if(m.type==='assemblyTransferResolution'&&m.transferIdentity===transferId()){incomingResolution=m.resolution;hostBusy=false;byId('actionStatus').textContent='Transfer decisions reviewed.';render()}if(m.type==='assemblyTransferRejected'&&m.transferIdentity===transferId()){incoming=null;incomingAnalysis=null;incomingResolution=null;transferConflict=false;hostBusy=false;byId('actionStatus').textContent='Recovered plan kept; Transfer selection closed.';render()}if(m.type==='assemblyTransferApplied'){incoming=null;incomingAnalysis=null;incomingResolution=null;hostBusy=false;archiveStale=m.requiresReopen!==false;byId('draftStatus').textContent=m.summary||'Transfer applied.';byId('actionStatus').textContent='Destination SFF changed. Reopen Assembly to continue.';render()}if(m.type==='assemblyDraftStored'&&m.identity===model.reference?.identity){storedRevision=Math.max(storedRevision,m.revision||0);syncControls()}if(m.type==='assemblyDraftDiscarded'&&m.identity===model.reference?.identity){hostBusy=false;operations=[];selected.clear();byId('discardDraft').hidden=true;byId('draftStatus').textContent='';byId('actionStatus').textContent='Recovered plan discarded.';render()}if(m.type==='ikemenPresetCapture')vscode.postMessage({type:'ikemenPresetState',id:m.id,reference:model.reference})});render();globalThis.ikemenNavigationSelection=()=>model.reference;globalThis.ikemenCanRestoreNavigation=ref=>!!ref&&ref.identity===model.reference?.identity;globalThis.ikemenRestoreNavigation=()=>true;globalThis.ikemenIsBusy=()=>hostBusy||storedRevision<revision;globalThis.ikemenHasUnappliedEdits=()=>operations.length>0;globalThis.ikemenCanKeepDraft=()=>!!model.reference&&storedRevision>=revision;${launchControlsClientScript()}</script></body></html>`; }

async function createAssemblyPackage(base, source, operations, options = {}) {
  const checkCurrent = typeof options.checkCurrent === 'function' ? options.checkCurrent : () => true, assertCurrent = () => { if (!checkCurrent()) throw new Error('One of the SFF sources or the assembly plan changed. Review the current plan and try again.'); };
  assertCurrent();
  const reviewedOperations = normalizeAssemblyOperations(operations, base, source); if (!reviewedOperations || reviewedOperations.length !== operations?.length) throw new Error('The assembly operations are invalid or no longer match the exact SFF sources.');
  operations = reviewedOperations;
  const plan = buildAssembly(base, source, operations); if (!plan.changes.length) return vscode.window.showWarningMessage('The assembly plan contains no changes.');
  if (plan.conflicts.length) return vscode.window.showErrorMessage(`Assembly stopped: ${plan.conflicts.length} identity collision(s). Choose Replace or Add at next free indexes. First: ${plan.conflicts[0].identity}`);
  const picked = await vscode.window.showOpenDialog({ title: 'Choose a folder for the assembled SFF package', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!picked?.[0]) return;
  assertCurrent();
  const root = path.join(picked[0].fsPath, `sff-assembly-${Date.now()}`), sprites = path.join(root, 'sprites');
  const rows = [], writes = [];
  for (const item of plan.rows) {
    const archive = item.archive === 'base' ? base : source, sprite = archive.sprites[item.sourceIndex], filename = `g${String(item.group).padStart(5,'0')}_i${String(item.number).padStart(5,'0')}.png`, absolute = path.join(sprites, filename), data = spritePng(archive, sprite); writes.push([absolute, data]);
    rows.push({ OriginalRelativePath: path.join('sprites', filename), SourceArchive: archive.filename, SourceIdentity: `${sprite.group},${sprite.number}`, SuggestedName: spriteSystemName(item.group, item.number).systemName || '', BaseGroup: item.group, ComputedGroup: item.group, ImageIndex: item.number, AxisX: item.axisX, AxisY: item.axisY, SourceSHA256: crypto.createHash('sha256').update(data).digest('hex').toUpperCase(), ReviewStatus: 'APPROVED', ReviewReason: item.archive === 'base' ? 'Preserved destination sprite.' : 'Explicitly staged through two-SFF assembly.' });
  }
  const manifest = path.join(root, 'assembly-manifest.csv'); writes.push([manifest, stringifyCsv(rows)], [path.join(root, 'assembly-plan.json'), `${JSON.stringify({ version: 1, scope: 'SFF_ONLY', airPolicy: 'PRESERVE_DESTINATION_UNCHANGED', base: base.filename, source: source.filename, operations, changes: plan.changes }, null, 2)}\n`]); assertCurrent(); transactionalWriteSet(fs, writes, { label: 'two-sff-assembly-package', allowExisting: false, backup: false, journal: false });
  const outputName = `${path.parse(base.filename).name}-assembled.sff`, outputSff = path.join(root, outputName), outputDirectory = path.join(root, 'build'), build = await createBuildPackage({ sourceRoot: root, manifestPath: manifest, outputDirectory, outputSff, paletteSourceSff: base.filename, buildProfile: { ...DEFAULT_PROFILE, profileName: 'Two-SFF reviewed assembly' } });
  const action = await vscode.window.showInformationMessage(`Assembly package ready: ${plan.changes.length} change(s), ${plan.rows.length} total sprites.`, 'Build assembled SFF', 'Open manifest', 'Open build.cmd'); if (action === 'Build assembled SFF') await runSprMaker(build, outputDirectory, outputSff, root); if (action === 'Open manifest') vscode.window.showTextDocument(vscode.Uri.file(manifest)); if (action === 'Open build.cmd') vscode.window.showTextDocument(vscode.Uri.file(build.batchPath));
}

async function runSprMaker(build, outputDirectory, outputSff, root) {
  if (!fs.existsSync(build.sprmake)) return vscode.window.showErrorMessage(`SprMaker2 was not found: ${build.sprmake}`);
  const guard = beginExternalMutation(fs, outputSff, { label: 'two-sff-assembly', journalRoot: root, backup: false });
  const result = spawnSync(build.sprmake, [build.definitionPath], { cwd: outputDirectory, windowsHide: true, encoding: 'utf8' });
  transactionalWrite(fs, path.join(outputDirectory, 'sprmake2.log'), `${result.stdout || ''}${result.stderr || ''}`, { label: 'two-sff-assembly-log', journalRoot: root, backup: false });
  if (result.error || result.status !== 0 || !fs.existsSync(outputSff)) { guard.rollback(); throw result.error || new Error(`SprMaker2 failed with exit code ${result.status}. Review sprmake2.log.`); }
  guard.complete(); await vscode.window.showInformationMessage(`Assembled SFF created: ${outputSff}`);
}

const hashArchiveBytes = archive => crypto.createHash('sha256').update(archive.buffer).digest('hex');

function samePhysicalArchive(base, source) {
  const identity = require('./viewer_character_owner_choice').identity;
  if (identity(base) === identity(source)) return true;
  const left = fs.statSync(base, { bigint: true }), right = fs.statSync(source, { bigint: true });
  return left.ino !== 0n && left.dev === right.dev && left.ino === right.ino;
}

async function openSffAssembly(uri, options = {}) {
  const bound = options?.boundBase;
  if (bound && (options.preset || options.transferSeed || typeof uri?.fsPath !== 'string' ||
      !path.isAbsolute(uri.fsPath) || !validDigest(bound.sourceFingerprint) ||
      typeof bound.assertCurrent !== 'function' || typeof bound.checkDraft !== 'function'))
    throw new Error('Two-SFF assembly needs an exact ordinary Sprite Browser destination.');
  if (bound) bound.assertCurrent();
  let reference = options?.preset ? validReference(options.reference) : null;
  if (options?.preset && !reference) return;
  const baseFile = bound ? path.resolve(uri.fsPath) : reference?.baseFile ||
    (/\.sff$/i.test(uri?.fsPath || '') && fs.existsSync(uri.fsPath) ? uri.fsPath : await chooseSff('Choose the destination or template SFF'));
  if (!baseFile) return;
  const sourceFile = reference?.sourceFile || await chooseSff('Choose the source SFF');
  if (!sourceFile) return;
  if (bound) {
    bound.assertCurrent();
    const { fileStamp } = require('./sff_workspace_destinations');
    const sourceStamp = fileStamp(sourceFile);
    if (!sourceStamp) throw new Error('The selected source SFF is unavailable. Choose it again.');
    if (samePhysicalArchive(baseFile, sourceFile)) throw new Error('Choose a second SFF archive distinct from the destination.');
    reference = assemblyReference(baseFile, sourceFile);
    if (reference?.baseHash !== bound.sourceFingerprint)
      throw new Error('The bound destination or selected source SFF is no longer available. Refresh and choose the pair again.');
    await bound.checkDraft();
    if (fileStamp(sourceFile) !== sourceStamp || !validReference(reference))
      throw new Error('An SFF in the selected assembly pair changed. Choose the pair again.');
  } else {
    reference ||= assemblyReference(baseFile, sourceFile);
    if (!reference) return;
  }
  const base = readSff(baseFile), source = readSff(sourceFile), transferSeed = options?.transferSeed ? validateSffTransferAssemblySeed({ seed: options.transferSeed, reference, sourceArchive: source, destinationArchive: base }) : null, transferAnalysis = transferSeed ? analyzeSffTransferConflicts({ seed: transferSeed, sourceArchive: source, destinationArchive: base }) : null;
  if (bound && (hashArchiveBytes(base) !== reference.baseHash || hashArchiveBytes(source) !== reference.sourceHash))
    throw new Error('An SFF in the selected assembly pair changed while loading. Choose the pair again.');
  if (sessions.has(reference.identity)) { const existing = sessions.get(reference.identity); if (!validReference(reference)) return;
    if (bound && existing.transferSeed) throw new Error('Finish the reviewed Transfer for this exact pair before opening ordinary Two-SFF assembly.');
    if (transferSeed) { existing.transferGeneration++; existing.transferSeed = transferSeed; existing.transferAnalysis = transferAnalysis; existing.transferDecisions = null; existing.transferResolution = null; existing.panel.webview.postMessage({ type: 'assemblyTransferSeedOffered', seed: transferSeed, analysis: transferAnalysis }); } existing.panel.reveal(undefined, false); return existing.panel; }
  const recoveredDraft = safeAssemblyDraft(formDrafts.read(`sff-assembly:${reference.identity}`), base, source), model = { base: compact(base), source: compact(source), reference, recoveredDraft, transferSeed, transferAnalysis }, seed = baseFile;
  const owner = { panel: null, base, source, reference, transferSeed, transferAnalysis, transferDecisions: null, transferResolution: null, busy: 0, disposed: false, exclusive: false, generation: 1, transferGeneration: transferSeed ? 1 : 0, storedRevision: 0, pendingDrafts: 0, draftQueue: Promise.resolve(), thumbCache: new Map() };
  const panel = owner.panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenSffAssembly', `SFF Assembly · ${path.basename(baseFile)}`, preferredViewerColumn(vscode.ViewColumn.Active), { enableScripts: true, retainContextWhenHidden: true }));
  sessions.set(reference.identity, owner); panel.webview.html = require('./webview_policy').protect(html(model), panel.webview.cspSource);
  require('./viewer_sessions').register(panel, baseFile, 'sff_assembly', true);
  require('./viewer_close').support(panel, { isBusy: () => owner.busy > 0, keepDraft: () => formDrafts.flush() });
  const post = message => { if (!owner.disposed) panel.webview.postMessage(message); };
  const actionState = (busy, status) => post({ type: 'assemblyActionState', busy: Boolean(busy), status: String(status || '') });
  async function runExclusive(label, task) {
    if (owner.exclusive) { actionState(true, `Finish the current SFF Assembly action before ${label.toLowerCase()}.`); return; }
    owner.exclusive = true; owner.busy++; actionState(true, `${label}…`);
    try { const status = await task(); actionState(false, status || `${label} closed.`); }
    catch (error) { actionState(false, `Could not ${label.toLowerCase()}: ${error.message}`); throw error; }
    finally { owner.exclusive = false; owner.busy--; }
  }
  panel.webview.onDidReceiveMessage(message => {
    Promise.resolve().then(async () => {
      if (owner.disposed) return;
      if (!ASSEMBLY_MESSAGE_TYPES.has(message?.type)) { await handleLaunchMessage(message, seed, 'sff', panel); return; }
      if (!validAssemblyMessage(message, owner.base, owner.source, owner.transferSeed)) throw new Error('The SFF Assembly request is invalid or no longer matches the visible plan.');
      if (message.type === 'thumb') { const cached = owner.thumbCache.get(message.request); if (cached) { post({ type: 'thumb', request: message.request, uri: cached }); return; } const [side, raw] = message.request.split(':'), archive = side === 'source' ? owner.source : owner.base, sprite = archive.sprites[Number(raw)]; if (!sprite) throw new Error('The requested sprite thumbnail is no longer available.'); const uri = `data:image/png;base64,${spritePng(archive, sprite).toString('base64')}`; owner.thumbCache.set(message.request, uri); while (owner.thumbCache.size > 512) owner.thumbCache.delete(owner.thumbCache.keys().next().value); post({ type: 'thumb', request: message.request, uri }); return; }
      if (message.type === 'assemblyDraft') {
        if (owner.exclusive) throw new Error('Finish the current SFF Assembly action before changing the plan.');
        if (message.identity !== reference.identity || !validReference(reference)) throw new Error('The assembly sources changed. Reopen them before continuing this plan.');
        const draft = safeAssemblyDraft(message.draft, owner.base, owner.source), identity = reference.identity, generation = owner.generation;
        owner.busy++; owner.pendingDrafts++;
        owner.draftQueue = owner.draftQueue.then(async () => {
          if (owner.disposed || owner.generation !== generation || message.revision <= owner.storedRevision || !validReference(reference)) return;
          await formDrafts.stage(`sff-assembly:${identity}`, draft);
          if (owner.disposed || owner.generation !== generation || !validReference(reference)) return;
          owner.storedRevision = message.revision; post({ type: 'assemblyDraftStored', identity, revision: message.revision });
        }).catch(error => vscode.window.showErrorMessage(`SFF assembly failed: ${error.message}`)).finally(() => { owner.pendingDrafts--; owner.busy--; }); return;
      }
      if (message.type === 'discardAssemblyDraft') { if (message.identity !== reference.identity || !validReference(reference)) throw new Error('The recovered plan no longer matches the exact SFF sources.'); await runExclusive('Discard the recovered plan', async () => { const generation = owner.generation; await owner.draftQueue; if (owner.disposed || owner.generation !== generation || !validReference(reference)) return 'The draft discard was superseded.'; await formDrafts.discard(`sff-assembly:${reference.identity}`); if (owner.disposed || owner.generation !== generation) return 'The draft discard was superseded.'; owner.storedRevision = 0; post({ type: 'assemblyDraftDiscarded', identity: reference.identity }); return 'Recovered plan discarded.'; }); return; }
      if (message.type === 'rejectAssemblyTransferSeed') { await runExclusive('Keep the recovered plan', async () => { const identity = transferIdentity(owner.transferSeed); if (identity !== message.transferIdentity) throw new Error('The reviewed Transfer selection changed.'); await vscode.commands.executeCommand('sff.transfer.cancelAssemblyHandoff', identity); owner.transferGeneration++; owner.transferSeed = null; owner.transferAnalysis = null; owner.transferDecisions = null; owner.transferResolution = null; post({ type: 'assemblyTransferRejected', transferIdentity: identity }); return 'Recovered plan kept; Transfer selection closed.'; }); return; }
      if (message.type === 'resolveAssemblyTransfer') {
        await runExclusive('Review Transfer decisions', async () => {
          if (!owner.transferSeed) throw new Error('There is no reviewed Transfer selection to resolve.');
          const identity = transferIdentity(owner.transferSeed), transferGeneration = owner.transferGeneration, generation = owner.generation;
          if (identity !== message.transferIdentity) throw new Error('The reviewed Transfer selection changed.');
          const currentSource = readSff(sourceFile), currentBase = readSff(baseFile), validated = validateSffTransferAssemblySeed({ seed: owner.transferSeed, reference, sourceArchive: currentSource, destinationArchive: currentBase }), analysis = analyzeSffTransferConflicts({ seed: validated, sourceArchive: currentSource, destinationArchive: currentBase }), decisions = await collectSffTransferDecisions(vscode, analysis, currentBase);
          if (!decisions) return 'Transfer decision review cancelled; no plan changed.';
          if (owner.disposed || owner.generation !== generation || owner.transferGeneration !== transferGeneration || transferIdentity(owner.transferSeed) !== identity || !validReference(reference)) return 'The Transfer decision review was superseded.';
          const freshSource = readSff(sourceFile), freshBase = readSff(baseFile), freshValidated = validateSffTransferAssemblySeed({ seed: owner.transferSeed, reference, sourceArchive: freshSource, destinationArchive: freshBase }), freshAnalysis = analyzeSffTransferConflicts({ seed: freshValidated, sourceArchive: freshSource, destinationArchive: freshBase }), resolution = planSffTransferResolution({ analysis: freshAnalysis, decisions, destinationArchive: freshBase });
          owner.source = freshSource; owner.base = freshBase; owner.transferSeed = freshValidated; owner.transferAnalysis = freshAnalysis; owner.transferDecisions = decisions; owner.transferResolution = resolution; owner.thumbCache.clear();
          post({ type: 'assemblyTransferResolution', transferIdentity: identity, resolution }); return 'Transfer decisions reviewed.';
        }); return;
      }
      if (message.type === 'applyAssemblyTransfer') {
        await runExclusive('Prepare and apply the reviewed Transfer', async () => {
          if (!owner.transferSeed || !owner.transferDecisions || !owner.transferResolution?.readyForApply) throw new Error('Review and resolve every Transfer decision before preparing Apply.');
          const allowed = () => require('./sff_transfer_version_gate').assertTransferFiles(sourceFile, baseFile, owner.transferResolution.items);
          allowed();
          const identity = transferIdentity(owner.transferSeed), transferGeneration = owner.transferGeneration, generation = owner.generation;
          if (identity !== message.transferIdentity) throw new Error('The reviewed Transfer selection changed.');
          const current = () => !owner.disposed && owner.generation === generation && owner.transferGeneration === transferGeneration && transferIdentity(owner.transferSeed) === identity && Boolean(validReference(reference));
          const project = () => { const sourceArchive = readSff(sourceFile), destinationArchive = readSff(baseFile), validated = validateSffTransferAssemblySeed({ seed: owner.transferSeed, reference, sourceArchive, destinationArchive }), analysis = analyzeSffTransferConflicts({ seed: validated, sourceArchive, destinationArchive }), resolution = planSffTransferResolution({ analysis, decisions: owner.transferDecisions, destinationArchive }); return { sourceArchive, destinationArchive, validated, analysis, resolution }; };
          let projected = project(); if (!projected.resolution.readyForApply) throw new Error('The Transfer decisions became incomplete after revalidation. Review them again.');
          const picked = await vscode.window.showOpenDialog({ title: 'Choose a folder for the reviewed SFF Transfer package', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!picked?.[0]) return 'Transfer package selection cancelled; the active SFF is unchanged.';
          if (!current()) return 'The reviewed Transfer was superseded before package creation.';
          projected = project(); if (!projected.resolution.readyForApply) throw new Error('The Transfer decisions became incomplete after the folder choice. Review them again.');
          const packageRoot = path.join(picked[0].fsPath, `sff-transfer-${Date.now()}`), prepared = await prepareSffTransferBuild({ packageRoot, seed: projected.validated, analysis: projected.analysis, resolution: projected.resolution, sourceArchive: projected.sourceArchive, destinationArchive: projected.destinationArchive });
          if (!current()) return 'The reviewed Transfer changed after candidate preparation; the package was retained without adoption.';
          const action = await vscode.window.showInformationMessage(`Reviewed Transfer package ready for ${path.basename(baseFile)}. The active SFF is still unchanged.`, { modal: true, detail: `${projected.resolution.items.filter(item => item.action === 'copy').length} copy/replacement(s) · ${projected.resolution.items.filter(item => item.action === 'skip').length} skipped · package ${packageRoot}\nBuild runs privately, validates the candidate, and asks again before adoption.` }, 'Build candidate and review impact', 'Open manifest');
          if (action === 'Open manifest') { if (current()) await vscode.window.showTextDocument(vscode.Uri.file(prepared.manifest)); return 'Transfer manifest opened; the active SFF is unchanged.'; }
          if (action !== 'Build candidate and review impact') return 'Transfer candidate retained without changing the active SFF.';
          if (!current()) return 'The reviewed Transfer was superseded before candidate build.';
          const execution = await vscode.commands.executeCommand('sff.transfer.beginAssemblyExecution', projected.resolution.requestIdentity);
          if (!execution?.token) throw new Error('The current Transfer review could not be bound before execution. No candidate was built or adopted.');
          try {
          const result = await require('./sff_commands').executeGeneratedBuild(prepared.generated, { confirmAdoption: async ({ impact, validation, candidateHash }) => { if (!current()) return false; allowed(); const answer = await vscode.window.showWarningMessage(`Adopt the verified SFF Transfer candidate?`, { modal: true, detail: `Target: ${baseFile}\nCandidate: ${candidateHash}\nValidation: ${validation?.strict?.status || validation?.status || 'passed'}\nImpact: ${JSON.stringify(impact)}\nPrivate temporary recovery is retained on failure or interruption and removed after verified completion. No permanent backup is kept automatically; use Make Backup separately if wanted. Binary adoption is not native text Undo.` }, 'Adopt verified candidate'); if (answer !== 'Adopt verified candidate' || !current()) return false; allowed(); return true; } });
          if (result.cancelled) { if (!owner.disposed) vscode.window.showInformationMessage('Verified Transfer candidate retained without changing the active SFF.'); return 'Verified candidate retained without adoption.'; }
          const resolution = projected.resolution, validated = projected.validated, details = resolution.items.map(item => item.action === 'skip' ? { id: item.id, status: 'skipped', message: item.reason || 'Skipped by reviewed decision.' } : { id: item.id, status: item.identityAction === 'replace-existing' ? 'replaced' : 'added', destinationId: item.destinationIdentity, message: `Verified ${item.identityAction}.` }), finalArchive = readSff(baseFile), finalRows = require('./sff_view_organization').snapshot(finalArchive).rows, mappings = resolveAppliedPhysicalMappings({ resolution, validated, specification: prepared.generated.specification, finalRows });
          const recorded = await vscode.commands.executeCommand('sff.transfer.recordAssemblyResult', resolution.requestIdentity, details, mappings, execution.token); if (!recorded) throw new Error('The verified Transfer result could not be attached to its active session. The SFF was adopted safely; reopen Transfer to continue from the execution receipt.');
          owner.transferGeneration++; owner.generation++; owner.transferSeed = null; owner.transferAnalysis = null; owner.transferDecisions = null; owner.transferResolution = null;
          post({ type: 'assemblyTransferApplied', requiresReopen: true, summary: `Transfer applied. ${transferRecoveryMessage(result)} Reopen Assembly to review the changed Destination SFF.` });
          if (!owner.disposed) vscode.window.showInformationMessage(`SFF Transfer applied and verified. Execution receipt: ${result.executionReceiptPath}`); return 'Transfer applied and verified. Reopen Assembly to review the changed Destination SFF.';
          } finally { await vscode.commands.executeCommand('sff.transfer.endAssemblyExecution', execution.token); }
        }); return;
      }
      if (message.type === 'build') {
        if (message.identity !== reference.identity || message.revision !== owner.storedRevision || owner.pendingDrafts || !validReference(reference)) throw new Error('Save and review the current exact-source assembly plan before creating a package.');
        if (owner.transferSeed) throw new Error('Resolve or keep/reject the reviewed Transfer selection before creating an ordinary Assembly package.');
        const operations = normalizeAssemblyOperations(message.operations, owner.base, owner.source); if (!operations?.length) throw new Error('Add at least one valid assembly operation first.');
        await runExclusive('Create the reviewed SFF package', async () => {
          const generation = owner.generation, revision = owner.storedRevision, currentBase = owner.base, currentSource = owner.source;
          const checkCurrent = () => !owner.disposed && owner.generation === generation && owner.storedRevision === revision && owner.pendingDrafts === 0 && !owner.transferSeed && Boolean(validReference(reference));
          await createAssemblyPackage(currentBase, currentSource, operations, { checkCurrent }); return 'Reviewed SFF package workflow closed.';
        });
      }
    }).catch(error => { if (ASSEMBLY_MESSAGE_TYPES.has(message?.type) && !owner.exclusive) actionState(false, `SFF Assembly could not continue: ${error.message}`); vscode.window.showErrorMessage(`SFF assembly failed: ${error.message}`); });
  });
  panel.onDidDispose(() => { owner.disposed = true; const handoffIdentity = transferIdentity(owner.transferSeed); if (handoffIdentity) Promise.resolve(vscode.commands.executeCommand('sff.transfer.cancelAssemblyHandoff', handoffIdentity)).catch(() => {}); if (sessions.get(reference.identity) === owner) sessions.delete(reference.identity); });
  return panel;
}
function registerSffAssembly(context) { formDrafts = new FormDrafts(context.workspaceState, 'ikemaker.sffAssemblyDrafts.v1'); context.subscriptions.push(vscode.commands.registerCommand('sff.openAssembly', (uri, options) => openSffAssembly(uri, options))); }

module.exports = { registerSffAssembly, openSffAssembly, createAssemblyPackage, compact, html, assemblyReference, validReference, safeAssemblyDraft, normalizeAssemblyOperations, validAssemblyMessage, resolveAppliedPhysicalMappings };
