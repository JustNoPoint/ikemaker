'use strict';

const presentation = require('./viewer_presentation');
const contextHelp = require('./viewer_context_help');
const fs=require('node:fs'),path=require('node:path'),{Worker}=require('node:worker_threads');
const DEFAULTS=Object.freeze({thresholdDb:-42,minSilenceMs:350,paddingMs:25}),MAX_SESSION=64*1024*1024;
function sameSourceFile(source,target){if(require('./snd_voice_destination').pathKey(source)===require('./snd_voice_destination').pathKey(target))return true;if(!fs.existsSync(target))return false;const a=fs.statSync(source,{bigint:true}),b=fs.statSync(target,{bigint:true});return a.ino!==0n&&a.ino===b.ino&&a.dev===b.dev||require('./snd_voice_destination').pathKey(fs.realpathSync(source))===require('./snd_voice_destination').pathKey(fs.realpathSync(target));}
function analyzeWorker(filename,options,workers){return new Promise((resolve,reject)=>{const worker=new Worker(require.resolve('./snd_voice_split_worker'));workers.add(worker);let settled=false;const finish=(error,result)=>{if(settled)return;settled=true;workers.delete(worker);void worker.terminate();error?reject(error):resolve(result);};worker.once('error',error=>finish(error));worker.once('exit',()=>finish(Error('Voice detection was cancelled.')));worker.once('message',message=>finish(message.error?Error(message.error):null,message.result));worker.postMessage({filename,options});});}
function changeClips(clips,request,frames,nextId){
 if(!Array.isArray(request.ids)||!request.ids.length||new Set(request.ids).size!==request.ids.length)throw Error('Select current clips first.');const selected=new Set(request.ids),indices=clips.flatMap((clip,index)=>selected.has(clip.id)?[index]:[]);if(indices.length!==selected.size)throw Error('A selected clip is stale. Select it again.');
 const next=clips.map(clip=>({...clip}));if(request.operation==='reject'||request.operation==='keep'){for(const i of indices)next[i].rejected=request.operation==='reject';return next;}
 if(request.operation==='merge'){if(indices.length<2||indices.some((index,i)=>i&&index!==indices[i-1]+1))throw Error('Select two or more adjacent clips to merge.');const first=indices[0],last=indices.at(-1);next.splice(first,last-first+1,{id:nextId(),start:next[first].start,end:next[last].end,rejected:false});return next;}
 if(request.operation==='split'){if(indices.length!==1)throw Error('Select exactly one clip to split.');const index=indices[0],clip=next[index],at=request.frame;if(!Number.isSafeInteger(at)||at<=clip.start||at>=clip.end||at>=frames)throw Error('Choose a split time strictly inside the selected clip.');next.splice(index,1,{...clip,id:nextId(),end:at},{...clip,id:nextId(),start:at});return next;}
 throw Error('Unknown clip review operation.');
}
function client(api){
 const doc=api.document||document,q=id=>doc.getElementById(id),selected=new Set(),pageSize=100;let revision=0,clips=[],sampleRate=1,busy=false,dirty=false,exported=false,page=0,auditionStart=0,auditionEnd=null,auditionTimer=null;
 const cutRows=q('voiceClips'), elements=cutRows.ownerDocument;
 let library, voiceDragTicket=null, visible=[], focusId=null;
 function refreshSelection(){
   for(const row of q('voiceClips').children){
     const checked=selected.has(row.cutId);
     row.querySelector('input').checked=checked;
     row.classList.toggle('cutSelected',checked);
   }
   setSplitMidpoint();
   availability();
 }
 library = api.cutLibrary({q,document:doc,pointerDrop:api.pointerDrop,selected, clips:()=>clips, blocked:()=>busy||dirty, canImport:api.canImport,refilter:()=>{page=0;render();},
   dragPayload:ids=>voiceDragTicket?{ticket:voiceDragTicket,ids,revision}:null,
   post:(type,fields)=>api.post({type,revision,numbering:numbering(),...fields}),refresh:refreshSelection});
 (api.listen||addEventListener)('focus',()=>{if(revision && !busy)api.post({type:'prepareDrag',revision});});
 function status(text){q('voiceStatus').textContent=text;}
 function numbering(){return {group:Number(q('voiceGroup').value),startIndex:Number(q('voiceFirstIndex').value),batchStart:Number(q('voiceBatchStart').value),batchCount:Number(q('voiceBatchCount').value)};}
 function availability(){library?.update();q('voiceAssignedIds').disabled=busy;for(const id of ['voiceThreshold','voicePause','voicePadding','voiceGroup','voiceFirstIndex','voiceBatchStart','voiceBatchCount','voiceSplitTime'])q(id).disabled=busy;for(const id of ['voiceAnalyze','voiceOpenSession','voiceSelectPage','voiceSelectMatching','voiceClearSelection'])q(id).disabled=busy;q('voiceGroup').disabled=q('voiceFirstIndex').disabled=busy||q('voiceAssignedIds').checked;q('voiceMerge').disabled=busy||dirty||selected.size<2;q('voiceSplit').disabled=busy||dirty||selected.size!==1;for(const id of ['voiceReject','voiceKeep'])q(id).disabled=busy||dirty||!selected.size;q('voiceExport').disabled=busy||dirty||!clips.some(clip=>!clip.rejected);q('voiceImport').disabled=busy||dirty||!(api.canImportPackage??api.canImport)||!exported;q('voiceSaveSession').disabled=busy||dirty||revision===0;q('voicePreviousPage').disabled=busy||page===0;q('voiceNextPage').disabled=busy||(page+1)*pageSize>=visible.length;q('voiceJump').disabled=busy||!visible.length;q('voiceJumpClip').disabled=busy||!visible.length;
 for(const button of cutRows.querySelectorAll('button'))button.disabled=busy||dirty;
 const shown=visible.length?'Clips '+(page*pageSize+1)+'–'+Math.min(visible.length,(page+1)*pageSize)+' of '+visible.length:(clips.length?'No matching cuts.':'No voiced clips detected.');
 q('voicePageStatus').textContent=shown+' '+clips.filter(c=>!c.rejected).length+' kept in recording, '+selected.size+' selected across pages';}

 function setSplitMidpoint(){
  if(selected.size!==1)return;
  const remaining=clips.find(clip=>selected.has(clip.id));
  if(remaining)q('voiceSplitTime').value=String((remaining.start+remaining.end)/2/sampleRate);
 }
 function render(focusCut=false){
  const focused=cutRows.getRootNode().activeElement;
  const restore=cutRows.contains(focused);
  const control=restore && focused.matches('input,button') ? focused.tagName.toLowerCase() : '';
  visible=library.visibleCuts();
  page=Math.max(0,Math.min(page,Math.max(0,Math.ceil(visible.length/pageSize)-1)));
  const shown=visible.slice(page*pageSize,(page+1)*pageSize);
  if(!shown.some(clip=>clip.id===focusId))focusId=shown[0]?.id;
  cutRows.replaceChildren();
  shown.forEach((clip,slot)=>{
   const index=page*pageSize+slot,label=clip.name||('Clip '+(index+1)),row=elements.createElement('tr'),choose=elements.createElement('input');
   row.cutId=clip.id;
   row.cutPosition=index;
   row.classList.toggle('cutSelected',selected.has(clip.id));
   library.decorate(row,clip);
   row.tabIndex=clip.id===focusId?0:-1;
   row.setAttribute('aria-describedby','voiceCutKeys');
   row.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Space K R Enter');
   choose.type='checkbox';
   choose.checked=selected.has(clip.id);
   choose.disabled=busy;
   choose.setAttribute('aria-label','Select '+label);
   choose.onchange=()=>{choose.checked?selected.add(clip.id):selected.delete(clip.id);refreshSelection();};
   const cell=elements.createElement('td');
   cell.append(choose);
   row.append(cell);
   const destinations=(clip.placements||[]).map(item=>(item.historical?'Previously added: ':'')+item.destination+' · Entity: '+(item.entityId||'Unknown')+' · '+item.group+','+item.index);
   const values=[label,clip.group==null||clip.index==null?'—':clip.group+','+clip.index,(clip.start/sampleRate).toFixed(6),
    (clip.end/sampleRate).toFixed(6),((clip.end-clip.start)/sampleRate).toFixed(6),clip.rejected?'Rejected':'Keep',
    destinations.length?(clip.addedHere?'Added here · ':'Placement history · ')+destinations.join('\n'):'Unassigned'];
   const labels=['Cut','Group, index','Start (s)','End (s)','Duration (s)','Review','Added to'];
   values.forEach((value,position)=>{
    const td=elements.createElement('td');
    td.textContent=String(value);
    td.dataset.label=labels[position];
    row.append(td);
   });
   const play=elements.createElement('button');
   play.textContent='Audition';
   play.setAttribute('aria-label','Audition '+label);
   play.title='Audition '+label;
   play.onclick=()=>api.post({type:'audition',revision,id:clip.id});
   const td=elements.createElement('td');
   td.append(play);
   row.append(td);
   cutRows.append(row);
  });
  availability();
  if(focusCut || restore){
   const row=[...cutRows.children].find(item=>item.cutId===focusId);
   const child=control && row?.querySelector(control+':not(:disabled)');
   (child || row || q('cutFind')).focus();
  }
 }
 cutRows.addEventListener('focusin',event=>{
  const row=event.target.closest('tr');
  if(row?.parentElement!==cutRows)return;
  for(const previous of cutRows.querySelectorAll('tr[tabindex="0"]'))previous.tabIndex=-1;
  row.tabIndex=0;
  focusId=row.cutId;
 });
 cutRows.addEventListener('keydown',event=>{
  const row=event.target;
  if(row.parentElement!==cutRows || event.defaultPrevented || event.isComposing ||
     event.altKey || event.ctrlKey || event.metaKey)return;
  const key=event.key.toLowerCase();
  if(!['arrowup','arrowdown',' ','k','r','enter'].includes(key) || event.shiftKey && !['k','r'].includes(key))return;
  event.preventDefault();
  event.stopPropagation();
  if(busy)return;
  if(key==='arrowup' || key==='arrowdown'){
   const position=Math.max(0,Math.min(visible.length-1,row.cutPosition+(key==='arrowup'?-1:1)));
   const nextPage=Math.floor(position/pageSize);
   if(nextPage===page)cutRows.children[position%pageSize]?.focus();
   else{
    page=nextPage;
    focusId=visible[position].id;
    render(true);
   }
  }else if(!event.repeat){
   const control=key===' '?row.querySelector('input'):key==='enter'?row.querySelector('button'):q(key==='k'?'voiceKeep':'voiceReject');
   if(control && !control.disabled)control.click();
  }
 },true);
 function edit(operation){api.post({type:'edit',revision,operation,numbering:numbering(),ids:[...selected],frame:Math.round(Number(q('voiceSplitTime').value)*sampleRate)});}
 for(const id of ['voiceThreshold','voicePause','voicePadding'])q(id).oninput=()=>{dirty=true;availability();status('Detection settings changed. Detect clips again before editing, saving or exporting.');};
 q('voiceAnalyze').onclick=()=>api.post({type:'analyze',revision,numbering:numbering(),options:{thresholdDb:Number(q('voiceThreshold').value),minSilenceMs:Number(q('voicePause').value),paddingMs:Number(q('voicePadding').value)}});
 for(const [id,operation]of [['voiceMerge','merge'],['voiceSplit','split'],['voiceReject','reject'],['voiceKeep','keep']])q(id).onclick=()=>edit(operation);
 q('voiceSelectMatching').onclick=()=>{for(const clip of visible)selected.add(clip.id);setSplitMidpoint();render();};q('voiceSelectPage').onclick=()=>{for(const clip of visible.slice(page*pageSize,(page+1)*pageSize))selected.add(clip.id);setSplitMidpoint();render();};q('voiceClearSelection').onclick=()=>{selected.clear();render();};
 q('voiceJump').onclick=()=>{
  const value=Number(q('voiceJumpClip').value);
  if(!Number.isSafeInteger(value)||value<1||value>visible.length){
   status('Choose a clip position from 1 to '+visible.length+'.');
   return;
  }
  page=Math.floor((value-1)/pageSize);
  focusId=visible[value-1].id;
  render(true);
 };
 q('voicePreviousPage').onclick=()=>{page--;render();};
 q('voiceNextPage').onclick=()=>{page++;render();};
 q('voiceExport').onclick=()=>api.post({type:'export',revision,assignedIds:q('voiceAssignedIds').checked,...numbering()});q('voiceSaveSession').onclick=()=>api.post({type:'saveSession',revision,numbering:numbering()});q('voiceOpenSession').onclick=()=>api.post({type:'openSession',revision});
 q('voiceImport').onclick=()=>api.post({type:'import',revision,assignedIds:q('voiceAssignedIds').checked,numbering:numbering()});q('voiceAssignedIds').onchange=()=>{exported=false;availability();};for(const id of ['voiceGroup','voiceFirstIndex','voiceBatchStart','voiceBatchCount'])q(id).oninput=()=>{exported=false;availability();};q('voiceCancel').onclick=()=>api.post({type:'cancel'});
 for(const id of ['voiceOriginal','voiceAudition'])q(id).addEventListener('play',()=>q(id==='voiceOriginal'?'voiceAudition':'voiceOriginal').pause());
 function stopAudition(){
  const audio=q('voiceAudition');
  if(auditionEnd!==null && audio.currentTime>=auditionEnd){
   clearTimeout(auditionTimer);
   audio.pause();
   if(audio.currentTime>auditionEnd)audio.currentTime=auditionEnd;
  }else scheduleAudition();
 }
 function scheduleAudition(){clearTimeout(auditionTimer);const audio=q('voiceAudition');if(auditionEnd!==null&&!audio.paused)auditionTimer=setTimeout(stopAudition,Math.max(10,(auditionEnd-audio.currentTime)*1000/Math.max(.1,audio.playbackRate||1)));}
 q('voiceAudition').addEventListener('play',()=>{
  const audio=q('voiceAudition');
  if(auditionEnd!==null&&(audio.currentTime<auditionStart||audio.currentTime>=auditionEnd))audio.currentTime=auditionStart;
 });
 for(const event of ['playing','seeked','ratechange'])q('voiceAudition').addEventListener(event,scheduleAudition);q('voiceAudition').addEventListener('timeupdate',stopAudition);q('voiceAudition').addEventListener('pause',()=>clearTimeout(auditionTimer));
 (api.listen||addEventListener)('message',event=>{const message=event.data;if(message.type==='voiceDragTicket'){if(message.revision===revision)voiceDragTicket=message.ticket;return;}if(message.type==='voiceSplitBusy'){busy=message.busy;if(busy)status(({ready:'Detecting pauses in the background. Large recordings may take time; Close review cancels.',analyze:'Detecting pauses in the background. Large recordings may take time; Close review cancels.',export:'Verifying source audio and preparing the reviewed clip package…',saveSession:'Verifying the source recording before saving reviewed cuts…',openSession:'Checking the saved source recording…',audition:'Opening the reviewed source time range…',import:'Opening the existing SND package import review…'})[message.operation]||'Updating reviewed cuts…');render();return;}if(message.type==='voiceSplitError'||message.type==='voiceSplitImportResult'){status(message.message);return;}if(message.type==='voiceSplitAudition'){q('voiceOriginal').pause();const audio=q('voiceAudition');audio.pause();auditionStart=message.startSeconds;auditionEnd=message.endSeconds;status('Audition '+message.startSeconds.toFixed(6)+'–'+message.endSeconds.toFixed(6)+' source seconds.');if(audio.getAttribute('src')!==message.sourceUri)audio.src=message.sourceUri;const play=()=>{audio.currentTime=message.startSeconds;void audio.play().catch(()=>status('Press Play in the clip audio controls to audition.'));};if(audio.readyState)play();else{audio.addEventListener('loadedmetadata',play,{once:true});audio.load();}return;}if(message.type==='voiceSplitSessionSaved'){status('Saved reviewed cuts to '+message.path);return;}if(message.type!=='voiceSplitModel')return;if(message.destinationPath!==undefined){q('voiceDestination').textContent=message.destinationPath+' · Entity: '+(message.destinationEntityId||'Unknown (standalone or ambiguous owner)');q('voiceDestinationRow').hidden=!message.destinationPath;}if(revision===message.revision&&message.voiceDragTicket&&message.clips&&message.sourcePath===q('voiceSource').textContent&&!message.message){
   voiceDragTicket=message.voiceDragTicket;
   clips=message.clips;
   render();
   return;
 }
 q('voiceAudition').pause();q('voiceAudition').removeAttribute('src');auditionEnd=null;revision=message.revision;voiceDragTicket=message.voiceDragTicket||null;clips=message.clips;sampleRate=message.sampleRate;
 if(message.sourcePath && q('voiceSource').textContent!==message.sourcePath){selected.clear();page=0;}
 else{
   const currentIds=new Set(clips.map(clip=>clip.id));
   for(const id of selected)if(!currentIds.has(id))selected.delete(id);
 }
 library.reset();dirty=false;exported=Boolean(message.exported);if(message.options){for(const [key,id]of [['thresholdDb','voiceThreshold'],['minSilenceMs','voicePause'],['paddingMs','voicePadding']])q(id).value=String(message.options[key]);}if(message.numbering){for(const [key,id]of [['group','voiceGroup'],['startIndex','voiceFirstIndex'],['batchStart','voiceBatchStart'],['batchCount','voiceBatchCount']])q(id).value=String(message.numbering[key]);}if(message.sourceUri){if(q('voiceOriginal').getAttribute('src')!==message.sourceUri){q('voiceOriginal').pause();q('voiceOriginal').src=message.sourceUri;}q('voiceSource').textContent=message.sourcePath;
 const origin=message.origin||{};
 q('cutOrigin').textContent=[origin,...(origin.aliases||[])].filter(entry=>entry.path).map(entry=>(entry.deviceLabel?entry.deviceLabel+' · ':'')+entry.path).filter((entry,i,list)=>list.indexOf(entry)===i).join(' · ')||message.sourcePath;}const kept=clips.filter(clip=>!clip.rejected).length;
 const summary=!clips.length?'No clips in this session. Detect again to find takes.':!kept?'All clips are rejected. Select a clip and choose Keep selected to include it in the export.':kept+' of '+clips.length+(clips.length===1?' clip kept.':' clips kept.');
 status(message.message||summary);render();});
 availability();api.post({type:'ready'});return {selected,revision:()=>revision};
}
const cutView=require('./snd_cut_library_view');
function html(sourceUri,filename,canImport=true,destinationPath='',canImportPackage=canImport){const escaped=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));return `<!doctype html><html><head><meta charset="utf-8"><style>${presentation.style()}${contextHelp.style()}.sound-presentation{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.sound-presentation [hidden]{display:none!important}body{font-family:var(--vscode-font-family);background:var(--vscode-editor-background);color:var(--vscode-foreground);padding:16px}label{display:inline-flex;flex-direction:column;gap:4px;margin:8px}button,input{color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-panel-border);padding:6px}button:disabled{opacity:.5}table{border-collapse:collapse;width:100%}td,th{text-align:left;border-bottom:1px solid var(--vscode-panel-border);padding:6px}pre{white-space:pre-wrap}#voiceClips tr:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}audio{display:block;width:100%;max-width:700px}${cutView.style}</style></head><body><h1>Split Voice WAV · Review</h1><div class="sound-presentation" role="group" aria-label="Viewer display">${presentation.chooserHtml()}</div><p>Source WAV <span id="voiceSource">${escaped(filename)}</span></p><p id="voiceDestinationRow"${destinationPath?'':' hidden'}>Destination SND <span id="voiceDestination">${escaped(destinationPath)}</span></p><p data-ikm-help="Voice cut workflow">Detect takes separated by silence, then review them. Merge includes the silence between adjacent clips. Split uses a source-WAV time. Reject excludes a clip from export. The original recording stays intact. Select cuts to add them directly to a sound archive or export a WAV package.</p><label>Silence threshold (dBFS)<input id="voiceThreshold" type="number" min="-120" max="0" step="any" value="-42" aria-describedby="voiceThresholdHint"></label><small id="voiceThresholdHint">Lower for quiet lines. Raise if background noise fills the pauses.</small><label>Minimum pause milliseconds<input id="voicePause" type="number" min="1" max="60000" value="350"></label><label>Edge padding milliseconds<input id="voicePadding" type="number" min="0" max="60000" value="25"></label><button id="voiceAnalyze">Detect clips again</button><h2>Original WAV</h2><audio id="voiceOriginal" aria-label="Original voice recording" controls preload="metadata" src="${escaped(sourceUri)}"></audio><div><button id="voiceSelectPage">Select this page</button><button id="voiceSelectMatching">Select all matching cuts</button><button id="voiceClearSelection">Clear clip selection</button><button id="voiceMerge">Merge selected</button><label>Split at source seconds<input id="voiceSplitTime" type="number" min="0" step=".000001"></label><button id="voiceSplit">Split selected</button><button id="voiceReject">Reject selected</button><button id="voiceKeep">Keep selected</button></div><p data-ikm-help="Finding voice cut boundaries">Pauses between spoken lines determine cuts. Merge adjacent detections when a dramatic pause belongs inside one line; split consecutive lines where a short pause was missed. Every detected clip is reachable across these pages.</p><button id="voicePreviousPage" aria-label="Previous 100 clips" title="Previous 100 clips" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous 100 clips</span></button><span id="voicePageStatus" role="status"></span><button id="voiceNextPage" aria-label="Next 100 clips" title="Next 100 clips" data-ikm-action-icon="▶"><span data-ikm-action-label>Next 100 clips</span></button><label>Go to clip position<input id="voiceJumpClip" type="number" min="1" value="1"></label><button id="voiceJump">Go to clip</button>${cutView.controls}<p id="voiceCutKeys">From a focused cut: ↑↓ move between cuts and pages, Space toggles selection, Enter auditions. K keeps and R rejects all selected cuts across pages.</p><table id="cutTable" aria-label="Voice cuts"><thead><tr><th>Select</th><th>Cut name</th><th>Group, index</th><th>Start seconds</th><th>End seconds</th><th>Duration</th><th>Review</th><th>Added to</th><th>Audition</th></tr></thead><tbody id="voiceClips"></tbody></table><h2>Clip audition</h2><audio id="voiceAudition" aria-label="Selected voice clip audition" controls></audio><h2>Export package</h2><label><input id="voiceAssignedIds" type="checkbox" checked>Use each cut’s assigned group and index</label><label>Sequential group<input id="voiceGroup" type="number" min="0" max="2147483647" value="0"></label><label>SND index for the first kept clip<input id="voiceFirstIndex" type="number" min="0" max="2147483647" value="0"></label><label>First kept clip position in this package (1-based)<input id="voiceBatchStart" type="number" min="1" value="1"></label><label>Clips in this package (maximum 4096)<input id="voiceBatchCount" type="number" min="1" max="4096" value="100"></label><p>Large recordings can be exported in explicit batches. Each compatible SND package accepts up to 4096 sounds and 256 MB of WAVs; choose smaller batches if needed. For sequential numbering, clear the assigned numbers checkbox and enter a group and first index. No clips are silently omitted.</p><p>Export creates numbered WAVs and a manifest in source order. Use Add selected to SND to import the selected cuts with their assigned numbers.</p><p>IKeMaker remembers these cuts when you reopen the recording. To move them to another device, copy the WAV and a saved cut session together. The session includes names, numbers, recording locations and SND placement history.</p><button id="voiceSaveSession">Save cut session…</button><button id="voiceOpenSession">Open cut session…</button><button id="voiceExport">Export reviewed clips…</button><button id="voiceImport" disabled${canImportPackage?'':' hidden'}>Import exported package into SND…</button><button id="voiceCancel">Close review</button><pre id="voiceStatus" role="status">Detecting voice clips…</pre><script>const vscode=acquireVsCodeApi();${presentation.clientScript({ vscodeVariable: 'vscode' })}${contextHelp.clientScript()}(${client.toString()})({cutLibrary:(${cutView.cutLibrary.toString()}),post:message=>vscode.postMessage(message),defaults:${JSON.stringify(DEFAULTS)},canImport:${JSON.stringify(canImport)},canImportPackage:${JSON.stringify(canImportPackage)}});</script></body></html>`;}
async function readSession(filename,fileApi,locate){if(fs.statSync(filename).size>MAX_SESSION)throw Error('The cut session exceeds 64 MB.');const saved=require('./snd_voice_cut_session').decode(filename,fs.readFileSync(filename,'utf8'));let actualHash;try{actualHash=await fileApi.hashFile(saved.sourcePath);}catch(error){if(!locate)throw error;const candidate=await locate(saved);if(!candidate)throw Error('Source relocation cancelled.');actualHash=await fileApi.hashFile(candidate);if(actualHash===saved.sourceHash)saved.sourcePath=path.resolve(candidate);}if(actualHash!==saved.sourceHash)throw Error('The saved source WAV hash does not match. The current review is unchanged.');const actual=await fileApi.inspectFile(saved.sourcePath);if(actual.sampleRate!==saved.sampleRate||actual.frames!==saved.frames)throw Error('Saved source dimensions differ from the WAV. The current review is unchanged.');return saved;}
async function open({vscode,sourcePath,importPackage,importClips,destinationPath,destinationEntityId,services={}}){
 if(!sourcePath){const picked=await vscode.window.showOpenDialog({title:'Choose a voice WAV or saved cut session',canSelectMany:false,filters:{'WAV or saved voice cuts':['wav','json'],WAV:['wav'],'Voice cuts':['json']}});sourcePath=picked?.[0]?.fsPath;}if(!sourcePath)return null;
 const fileApi=services.fileApi||require('./snd_voice_split_file');
 const locate=async()=>{const picked=await vscode.window.showOpenDialog({title:'Locate missing original recording (exact hash required)',canSelectMany:false,filters:{WAV:['wav']}});return picked?.[0]?.fsPath;};
 const restored=/\.json$/i.test(sourcePath)?await readSession(path.resolve(sourcePath),fileApi,locate):null;if(restored)sourcePath=restored.sourcePath;
 sourcePath=path.resolve(sourcePath);const sourceStat=fs.statSync(sourcePath);if(!sourceStat.isFile())throw Error('Choose an existing WAV file.');const workers=new Set(),panel=services.createPanel?services.createPanel(sourcePath):vscode.window.createWebviewPanel('ikemenSndVoiceSplit','Split Voice WAV · Review',vscode.ViewColumn.Active,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[vscode.Uri.file(path.dirname(sourcePath))]});let disposed=false,busy=false,revision=0,analysis=null,clips=[],id=0,edited=false,exported=null,sourceHash=null,sourceStamp=sourceStat,options={...DEFAULTS},numbering={group:0,startIndex:0,batchStart:1,batchCount:100};
    require('./viewer_group').trackViewerPanel(panel);
 const library=require('./snd_voice_cut_library'),drag=require('./snd_voice_drag'),crypto=require('node:crypto');
 const libraryPath=path.resolve(services.libraryPath||path.join(path.dirname(sourcePath),'.ikemen-tools','voice-cut-library.json'));
 let {document:libraryDocument,bytes:libraryObserved}=library.readSnapshot(libraryPath),voiceDragTicket=null;
 function portableHistory(){
   const origin=libraryDocument.sources[sourceHash]?.origin;
   if(!origin)return undefined;
   const ids=new Set(clips.map(clip=>clip.id));
   const imports=libraryDocument.imports.map(item=>({...item,entries:item.entries.filter(entry=>ids.has(entry.clipId))})).filter(item=>item.entries.length);
   return {origin,imports};
 }
 function restoreHistory(saved){
   if(!saved.history)return;
   const record=libraryDocument.sources[saved.sourceHash]||{};
   const previous=record.origin||saved.history.origin;
   const locations=new Map();
   for(const item of [...saved.history.origin.aliases,...previous.aliases])locations.set(JSON.stringify([item.deviceLabel,item.path]),item);
   libraryDocument.sources[saved.sourceHash]={...record,origin:{...previous,aliases:[...locations.values()]}};
   libraryDocument.imports=require('./snd_voice_placement_history').mergeImports(libraryDocument.imports,saved.history.imports);
 }
 function currentState(){return {sampleRate:analysis.sampleRate,frames:analysis.frames,clips,options,numbering,edited};}
 function updateLibrary(){library.validateClips(clips);libraryDocument=library.source(libraryDocument,sourceHash,sourcePath,currentState());}
 async function persistLibrary(){
   await validate();
   const safety=require('./mutation_safety'),expectedHash=safety.hash(libraryObserved);
   if(safety.hash(library.snapshot(libraryPath))!==expectedHash)throw Error('The cut library changed in another review. Reopen before saving.');
   updateLibrary();
   const bytes=Buffer.from(library.encode(libraryDocument));
   fs.mkdirSync(path.dirname(libraryPath),{recursive:true});
   safety.transactionalWrite(fs,libraryPath,bytes,safety.optionsFromConfig(vscode,libraryPath,'voice-cut-library',{expectedHash,allowExisting:true}));
   libraryObserved=bytes;
 }
 if(restored){restoreHistory(restored);analysis={sampleRate:restored.sampleRate,frames:restored.frames};sourceHash=restored.sourceHash;options=restored.options;numbering=restored.numbering;clips=library.identify(restored.clips,restored.clips);edited=true;revision++;}
 const post=message=>!disposed&&panel.webview.postMessage(message),sourceUri=()=>panel.webview.asWebviewUri(vscode.Uri.file(sourcePath)).toString()+(sourceHash?'?voiceHash='+sourceHash:''),model=message=>{drag.revoke(panel);const captured=revision;voiceDragTicket=analysis?issueTicket(captured):null;return post({type:'voiceSplitModel',revision,voiceDragTicket,libraryPath,origin:libraryDocument.sources[sourceHash]?.origin,clips:presentClips(),sampleRate:analysis?.sampleRate||1,exported:exported?.revision===revision,options,numbering,sourceUri:sourceUri(),sourcePath,destinationPath:destinationPath||'',destinationEntityId:destinationEntityId||'',message});};
 const {pathKey}=require('./snd_voice_destination');
 function presentClips(){
   let archive;
   const ids=new Set(clips.map(clip=>clip.id));
   const needsVerification=destinationPath&&libraryDocument.imports.some(item=>pathKey(item.destination)===pathKey(destinationPath)&&pathKey(item.entityId)===pathKey(destinationEntityId)&&item.entries.some(entry=>ids.has(entry.clipId)));
   if(needsVerification&&fs.existsSync(destinationPath)){
     try{archive=require('./snd_reader').readSnd(destinationPath);}catch{/* Unreadable destination keeps historical records visible. */}
   }
   return require('./snd_voice_placement_history').presentClips({clips,imports:libraryDocument.imports,destinationPath,entityId:destinationEntityId,archive,
     hashEntry:entry=>require('./snd_audio_processing').hash(require('./snd_reader').soundBuffer(archive,entry))});
 }

 function issueTicket(captured){return drag.issue({owner:panel,isCurrent:()=>!disposed&&revision===captured,materialize:request=>materialize(request),describe:path.basename(sourcePath),onConsumed:()=>{if(!disposed&&revision===captured){voiceDragTicket=issueTicket(captured);void post({type:'voiceDragTicket',revision,ticket:voiceDragTicket});}}});}
 const ticketTimer=setInterval(()=>{if(!disposed&&analysis){voiceDragTicket=issueTicket(revision);void post({type:'voiceDragTicket',revision,ticket:voiceDragTicket});}},60000);ticketTimer.unref?.();
 const validate=async()=>{if(disposed)throw Error('The voice review was closed.');if(!sourceHash||await fileApi.hashFile(sourcePath)!==sourceHash)throw Error('The source WAV changed during review. Reopen Split Voice WAV.');};
 panel.onDidDispose(()=>{disposed=true;clearInterval(ticketTimer);drag.revoke(panel);for(const worker of workers)void worker.terminate();workers.clear();});
 async function detect(settings){const resume=!analysis,previous=clips;let result;if(resume){const hash=await fileApi.hashFile(sourcePath),saved=libraryDocument.sources[hash];if(saved){const actual=await fileApi.inspectFile(sourcePath);if(actual.frames!==saved.frames||actual.sampleRate!==saved.sampleRate)throw Error('Saved source dimensions differ from the WAV.');result={...saved,sourceHash:hash};}}result=result||await (services.analyze||analyzeWorker)(sourcePath,settings,workers);analysis=result;sourceHash=result.sourceHash;sourceStamp=fs.statSync(sourcePath);options={...settings};const saved=resume?libraryDocument.sources[sourceHash]:null;clips=saved?saved.clips:library.identify(result.clips.map(clip=>({...clip,rejected:false})),previous);if(saved){options=saved.options;numbering=saved.numbering;}else{numbering.batchStart=1;numbering.batchCount=Math.min(100,Math.max(1,clips.length));}revision++;edited=saved ? saved.edited!==false : edited;exported=null;await persistLibrary();await model(clips.length ? undefined : 'No clips detected. Listen to the original recording, then lower the silence threshold and detect again if you hear a voice.');}
 function fitBatch(){
   const kept=clips.filter(clip=>!clip.rejected).length;
   numbering.batchStart=Math.min(numbering.batchStart,Math.max(1,kept));
   numbering.batchCount=Math.min(numbering.batchCount,4096,Math.max(1,kept-numbering.batchStart+1));
 }
 function select(ids){if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('Select current cuts first.');const requested=new Set(ids);const chosen=clips.filter(clip=>requested.has(clip.id));if(chosen.length!==ids.length)throw Error('A selected cut is stale.');return chosen;}
 async function materialize(request){
  const captured=revision;if(request.revision!==captured)throw Error('The cut review changed. Select current cuts again.');
  const chosen=select(request.ids);if(chosen.some(clip=>clip.rejected))throw Error('Keep selected cuts before importing.');if(chosen.length>4096)throw Error('Choose at most 4096 cuts per import.');
  await validate();let total=512;const sounds=[];
  for(const [i,clip]of chosen.entries()){const bytes=await fileApi.clipFile(sourcePath,clip.start,clip.end,256*1024*1024-total);total+=bytes.length+16;if(total>256*1024*1024)throw Error('Choose a smaller clip batch (256 MB maximum).');const assignment=request.assignments?.find(entry=>entry.clipId===clip.id);sounds.push({group:assignment?.group??request.group??clip.group,index:assignment?.index??(request.startIndex===undefined?clip.index:request.startIndex+i),bytes,clipId:clip.id,name:clip.name,wavHash:require('./snd_audio_processing').hash(bytes),provenance:{voiceClipId:clip.id,sourcePath,sourceDevice:require('node:os').hostname(),sourceHash,startFrame:clip.start,endFrame:clip.end,sampleRate:analysis.sampleRate,libraryId:libraryDocument.id}});}
  const fresh=async()=>{if(revision!==captured)throw Error('The cut review changed during import.');await validate();if(require('./snd_audio_processing').hash(library.snapshot(libraryPath))!==require('./snd_audio_processing').hash(libraryObserved))throw Error('The cut library changed during import.');};
  return {sounds,validate:fresh,planPlacementWrites:async (result,previousHashes)=>{
   await fresh();
   const expected=new Map(sounds.map(sound=>[sound.clipId,sound]));
   for(const entry of result.entries){
    const sound=expected.get(entry.clipId);
    if(!sound||sound.group!==entry.group||sound.index!==entry.index||sound.wavHash!==entry.wavHash)throw Error('Imported cut identities differ from the reviewed selection.');
    expected.delete(entry.clipId);
   }
   if(expected.size)throw Error('Imported cut identities differ from the reviewed selection.');
   if(libraryDocument.imports.some(item=>item.importId===result.importId))throw Error('This import was already recorded.');
   if(result.entries.some(entry=>(!previousHashes||previousHashes.get(entry.group+','+entry.index)===entry.wavHash)&&libraryDocument.imports.some(item=>pathKey(item.destination)===pathKey(result.destination)&&pathKey(item.entityId)===pathKey(result.entityId)&&item.entries.some(old=>old.clipId===entry.clipId&&old.group===entry.group&&old.index===entry.index&&old.wavHash===entry.wavHash))))throw Error('A selected cut was already added to this destination and sound number. Choose another destination or number.');
   const next=structuredClone(libraryDocument);next.imports.push(result);const plan=library.writePlan(libraryPath,next,libraryObserved),names=require('./snd_names'),namesPath=names.filenameFor(result.destination),namesSnapshot=names.readSnapshot(result.destination),namesDocument=names.applyImports(namesSnapshot.document,sounds);fs.mkdirSync(path.dirname(namesPath),{recursive:true});
   plan.writes.push([namesPath,names.encode(namesDocument)]);plan.expectedHashes[path.resolve(namesPath)]=require('./snd_audio_processing').hash(namesSnapshot.bytes);
   const committedLibrary=Buffer.from(plan.writes[0][1]);
   plan.onCommitted=()=>{libraryDocument=next;libraryObserved=committedLibrary;void model('Added '+sounds.length+' cuts to '+result.destination+'.');};return plan;
  }};
 }
 panel.webview.onDidReceiveMessage(async message=>{if(disposed)return;if(presentation.isMessage(message))return presentation.handle(message,panel);if(message.type==='cancel'){panel.dispose();return;}if(busy)return;
  if(message.type==='prepareDrag'){
    if(analysis&&message.revision===revision){voiceDragTicket=issueTicket(revision);await post({type:'voiceDragTicket',revision,ticket:voiceDragTicket});}
    return;
  }
  busy=true;
  const changesReview=['analyze','edit','labelCuts','deleteCuts','relocateSource','openSession'].includes(message.type);
  const before=changesReview?{revision,analysis,clips,exported,edited,options,numbering:{...numbering},libraryDocument:message.type==='openSession'?structuredClone(libraryDocument):libraryDocument,sourcePath,sourceHash,sourceStamp,roots:panel.webview.options}:null;
  await post({type:'voiceSplitBusy',busy:true,operation:message.type});try{
  if(message.type==='ready'){if(!analysis)await detect(options);else{await persistLibrary();await model(restored?'Restored reviewed cuts without running detection.':undefined);}return;}if(message.revision!==revision)throw Error('The clip review changed. Select its current clips again.');
  if(message.type==='analyze'){if(edited&&await vscode.window.showWarningMessage('Detect clips again?',{modal:true,detail:'Detecting again can change cut boundaries. Cuts with new boundaries lose their assigned names, numbers and review decisions.'},'Detect Again')!=='Detect Again')return;for(const key of ['group','startIndex'])if(Number.isSafeInteger(message.numbering?.[key])&&message.numbering[key]>=0&&message.numbering[key]<=2147483647)numbering[key]=message.numbering[key];await detect(message.options);}
  else if(message.type==='edit'){if(!analysis)throw Error('Detect clips first.');const previous=clips;const updated=changeClips(previous,message,analysis.frames,()=>crypto.randomUUID());clips=message.operation==='split'||message.operation==='merge'?library.identify(updated,previous):updated;const requested=message.numbering||{};for(const key of ['group','startIndex','batchStart','batchCount'])if(Number.isSafeInteger(requested[key])&&requested[key]>=(key==='group'||key==='startIndex'?0:1)&&requested[key]<=2147483647)numbering[key]=requested[key];fitBatch();edited=true;exported=null;revision++;await persistLibrary();await model();}
  else if(message.type==='relocateSource'){const picked=await vscode.window.showOpenDialog({title:'Locate the original voice recording',canSelectMany:false,filters:{WAV:['wav']}});if(!picked?.[0])return;const candidate=path.resolve(picked[0].fsPath);if(await fileApi.hashFile(candidate)!==sourceHash)throw Error('This WAV does not match the reviewed recording hash.');sourcePath=candidate;sourceStamp=fs.statSync(sourcePath);panel.webview.options={...panel.webview.options,localResourceRoots:[vscode.Uri.file(path.dirname(sourcePath))]};revision++;await persistLibrary();await model('Located the matching recording; source history retained.');}
  else if(message.type==='labelCuts'){
   const chosen=select(message.ids),next=clips.map(clip=>({...clip}));
   if(message.name!==undefined&&chosen.length!==1)throw Error('Rename one selected cut at a time.');
   const byId=new Map(next.map(clip=>[clip.id,clip]));
   chosen.forEach((clip,i)=>{const item=byId.get(clip.id);if(message.name!==undefined)item.name=library.name(message.name);if(message.group!==undefined)item.group=message.group;if(message.startIndex!==undefined)item.index=message.startIndex+i;});
   library.validateClips(next);clips=next;edited=true;exported=null;revision++;await persistLibrary();await model();
  }
  else if(message.type==='deleteCuts'){const chosen=new Set(select(message.ids).map(clip=>clip.id));clips=clips.filter(clip=>!chosen.has(clip.id));fitBatch();edited=true;exported=null;revision++;await persistLibrary();await model();}
  else if(message.type==='addCuts'){
   const materialized=await materialize({ids:message.ids,revision});
   try{
    if(importClips)await importClips(materialized);
    else{
     const picked=await vscode.window.showOpenDialog({title:'Choose destination sound archive',canSelectMany:false,filters:{'Sound archive':['snd']}});if(!picked?.[0])return;
     const filename=path.resolve(picked[0].fsPath),reader=require('./snd_reader'),archive=reader.readSnd(filename),safety=require('./mutation_safety'),expected=safety.hash(archive.buffer);
     const assertDestination=()=>{if(safety.hash(fs.readFileSync(filename))!==expected)throw Error('The destination SND changed during review. Reopen it before importing.');};
     const imported=await require('./snd_voice_drop_workspace').importClips({vscode,archive,materialized,assertDestination,apply:async result=>{assertDestination();safety.transactionalWriteSet(fs,[[filename,result.bytes],...result.writes],safety.optionsFromConfig(vscode,filename,'voice-cut-direct-import',{expectedHashes:{...result.expectedHashes,[filename]:result.sourceHash},aggregateJournal:true,allowExisting:true}));}});
     if(imported?.destination){destinationPath=imported.destination;destinationEntityId=imported.entityId;}
    }
   }finally{await model();}
  }
  else if(message.type==='audition'){const clip=clips.find(clip=>clip.id===message.id);if(!clip)throw Error('Choose a current clip.');const stamp=fs.statSync(sourcePath);if(stamp.size!==sourceStamp.size||stamp.mtimeMs!==sourceStamp.mtimeMs)throw Error('The source WAV changed. Reopen this review before auditioning.');await post({type:'voiceSplitAudition',sourceUri:sourceUri(),startSeconds:clip.start/analysis.sampleRate,endSeconds:clip.end/analysis.sampleRate});}
  else if(message.type==='saveSession'){await validate();const target=await vscode.window.showSaveDialog({title:'Save reviewed voice cuts',defaultUri:vscode.Uri.file(sourcePath.replace(/\.wav$/i,'')+'.voice-cuts.json'),filters:{'Voice cut session':['json']}});if(!target)return;const filename=path.resolve(target.fsPath);if(path.extname(filename).toLowerCase()!=='.json'||sameSourceFile(sourcePath,filename))throw Error('Choose a separate .json cut session file.');if(fs.existsSync(filename)&&fs.statSync(filename).size>MAX_SESSION)throw Error('The existing cut session exceeds 64 MB. Choose another destination.');const codec=require('./snd_voice_cut_session'),text=codec.encode(filename,{sourcePath,sourceHash,history:portableHistory(),sampleRate:analysis.sampleRate,frames:analysis.frames,clips,options,numbering:message.numbering});if(Buffer.byteLength(text)>MAX_SESSION)throw Error('The cut session exceeds 64 MB.');const safety=require('./mutation_safety'),observed=fs.existsSync(filename)?fs.readFileSync(filename):Buffer.alloc(0);await validate();safety.transactionalWrite(fs,filename,text,safety.optionsFromConfig(vscode,filename,'save-voice-cuts',{expectedHash:safety.hash(observed),allowExisting:true}));numbering={...message.numbering};await post({type:'voiceSplitSessionSaved',path:filename});}
  else if(message.type==='openSession'){const picked=await vscode.window.showOpenDialog({title:'Open reviewed voice cuts',canSelectMany:false,filters:{'Voice cut session':['json']}});if(!picked?.[0])return;const filename=picked[0].fsPath,saved=await readSession(filename,fileApi,locate);if(edited&&await vscode.window.showWarningMessage('Open the saved cut session?',{modal:true,detail:'Replace this review with the saved cuts and rejection decisions. Source WAVs and SNDs remain unchanged.'},'Open Cut Session')!=='Open Cut Session')return;restoreHistory(saved);sourcePath=saved.sourcePath;sourceHash=saved.sourceHash;sourceStamp=fs.statSync(sourcePath);analysis={sampleRate:saved.sampleRate,frames:saved.frames};clips=library.identify(saved.clips,saved.clips);options=saved.options;numbering=saved.numbering;edited=true;exported=null;revision++;panel.webview.options={...panel.webview.options,localResourceRoots:[vscode.Uri.file(path.dirname(sourcePath))]};await persistLibrary();await model('Restored reviewed cuts without running detection.');}
  else if(message.type==='export'){const kept=clips.filter(clip=>!clip.rejected),{group,startIndex:start,batchStart,batchCount}=message,assignedIds=message.assignedIds===true;if(!kept.length)throw Error('Keep at least one reviewed clip.');if(!Number.isSafeInteger(group)||group<0||group>2147483647||!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(batchStart)||batchStart<1||batchStart>kept.length||!Number.isSafeInteger(batchCount)||batchCount<1||batchCount>4096||batchStart+batchCount-1>kept.length||(!assignedIds&&start+batchStart+batchCount-2>2147483647))throw Error('Choose a valid kept-clip batch (up to 4096), with whole SND IDs from 0 to 2147483647.');const chosen=kept.slice(batchStart-1,batchStart-1+batchCount);await validate();let total=512;const entries=chosen.map((clip,index)=>({type:'sound',group:assignedIds?clip.group:group,index:assignedIds?clip.index:start+batchStart-1+index,file:'sounds/voice_'+String(batchStart+index).padStart(6,'0')+'.wav',clip})),files=[];total+=entries.length*16;for(const entry of entries){const bytesOut=await fileApi.clipFile(sourcePath,entry.clip.start,entry.clip.end,256*1024*1024-total);total+=bytesOut.length;if(total>256*1024*1024)throw Error('This SND package exceeds 256 MB. Export a smaller explicit clip batch; no package was written.');files.push({file:entry.file,bytes:bytesOut});}const content={files,text:require('./media_editor_manifest').write(entries)};
   const folder=await (services.exportPackage||require('./snd_package_export').exportPackage)(content,{vscode,sourcePath,defaultName:path.parse(sourcePath).name+'-clips-'+batchStart,validate,review:async target=>await vscode.window.showWarningMessage('Export '+chosen.length+' reviewed voice clips?',{modal:true,detail:'Destination: '+target+'\nKept clip positions '+batchStart+'–'+(batchStart+batchCount-1)+' of '+kept.length+'; remaining clips stay in this review.\nSND IDs: '+(assignedIds?'Assigned per cut':group+','+(start+batchStart-1)+' through '+group+','+(start+batchStart+batchCount-2))+'\n'+chosen.slice(0,100).map((clip,index)=>entries[index].group+','+entries[index].index+' '+clip.name+' · '+(clip.start/analysis.sampleRate).toFixed(6)+'–'+(clip.end/analysis.sampleRate).toFixed(6)+' seconds').join('\n')+(chosen.length>100?'\nAdditional reviewed clips: '+(chosen.length-100):'')+'\n\nSource WAV and current SND stay unchanged. A new ordered WAV/INI package is created.'},'Export Clips')==='Export Clips'});if(folder){numbering={group,startIndex:start,batchStart,batchCount};const {hash}=require('./snd_audio_processing');
    exported={folder,revision,assignedIds,assignments:entries.map(entry=>({clipId:entry.clip.id,group:entry.group,index:entry.index})),numbering:{...numbering},expectedPackage:{
     manifestHash:hash(Buffer.from(content.text)),
     wavHashes:new Map(files.map(file=>[file.file,hash(file.bytes)]))
    }};await model('Exported kept clips '+batchStart+'–'+(batchStart+batchCount-1)+' of '+kept.length+' to '+folder+'. Import this package when ready, or export another explicit batch.');}}
  else if(message.type==='import'){if(!exported||exported.revision!==revision||exported.assignedIds!==(message.assignedIds===true)||!importPackage||JSON.stringify(exported.numbering)!==JSON.stringify(message.numbering))throw Error('Export the current reviewed clips first.');await validate();const materialized=await materialize({ids:exported.assignments.map(entry=>entry.clipId),assignments:exported.assignments,revision});const result=await importPackage(path.join(exported.folder,'manifest.txt'),exported.expectedPackage,materialized);if(result?.destination){destinationPath=result.destination;destinationEntityId=result.entityId||'';await model();}
   await post({type:'voiceSplitImportResult',message:result?.destination?'Imported '+result.count+' '+(result.count===1?'clip':'clips')+' into '+result.destination+'.':'Import cancelled. The exported package is ready to use.'});}
  else throw Error('Unknown voice review operation.');
 }catch(error){
   if(before){
     ({revision,analysis,clips,exported,edited,options,numbering,libraryDocument,sourcePath,sourceHash,sourceStamp}=before);
     panel.webview.options=before.roots;
   }
   await post({type:'voiceSplitError',message:error.message});}finally{busy=false;await post({type:'voiceSplitBusy',busy:false});}});
 panel.webview.html=require('./webview_policy').protect(html(sourceUri(),sourcePath,true,destinationPath,Boolean(importPackage)),panel.webview.cspSource);return panel;
}
module.exports={DEFAULTS,MAX_SESSION,analyzeWorker,changeClips,client,html,readSession,open};
