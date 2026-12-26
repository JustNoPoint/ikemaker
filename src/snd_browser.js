'use strict';

const path = require('path');
const vscode = require('vscode');
const { readSnd, soundPeaks, soundAnalysis, soundDuplicates } = require('./snd_reader');
const soundProfile = require('./sound_profile');
const { soundCategory } = require('./organizer');
const { chooseFileOrFolder } = require('./open_target_picker');
const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
const { protect } = require('./webview_policy');
const presentation = require('./viewer_presentation');
const { style: companionBrowserStyle, clientScript: companionBrowserClientScript, createMinimumWidthController } = require('./companion_browser_layout');
const { createBrowserReadinessController } = require('./companion_browser_lifecycle');
const { resizeActiveAuxiliaryWindowBy } = require('./windows_auxiliary_window');
const { hash } = require('./mutation_safety');
const entityHeader = require('./entity_header');

const VIEW_TYPE = 'ikemenSndBrowser';
const DISPLAY_MODE_KEY = 'ikemaker.sndBrowserDisplayMode.v1';
const DISPLAY_MODES = ['list', 'thumbnails', 'combined'];
const sessions = new Map();
let extensionContext = null;
const {pathKey: key} = require('./snd_voice_destination');
const sessionKey = (filename,options={}) => options.transferPinned?`transfer:${String(options.transferSessionId||'')}:${String(options.transferRole||'')}`:key(filename);
const safe = value => JSON.stringify(value).replace(/[<>&]/g, char => ({ '<': '\\u003c', '>': '\\u003e', '&': '\\u0026' })[char]);

function profileFor(filename) {
  const found = soundProfile.locate(filename);
  if (!found) return null;
  try { return soundProfile.read(found); } catch (_) { return null; }
}

function modelFor(filename, archive = readSnd(filename), session = {}) {
  const profile = profileFor(filename), names = profile?.profile ? soundProfile.eventMap(profile.profile) : new Map();
  let distinctNames=require('./snd_names').empty();try{distinctNames=require('./snd_names').read(filename)}catch{}
  const duplicates=soundDuplicates(archive), duplicateMembers=require('./snd_reader').duplicateMembers(archive,duplicates);
  return {
    filename: path.resolve(filename), generation:session.generation, floating:Boolean(session.floating), transfer:session.transferPinned?{sessionId:String(session.transferSessionId||''),role:String(session.transferRole||'endpoint'),generation:Number(session.transferGeneration)||0,sourceHandleId:String(session.transferSourceHandleId||'')}:null,
    history:session.historyState||{available:false,undo:false,redo:false,reason:'Open the exact SND Viewer to use its edit history.'},
    title: path.basename(filename),
    entries: archive.entries.map(entry => {
      const named = names.get(entry.identity), labels=require('./snd_names').labels(distinctNames,entry,named?.name||named?.id||''), name=labels.name, role = String(named?.role || '').trim(), duplicate=duplicates.get(entry.archiveIndex)||{};
      return { archiveIndex: entry.archiveIndex, group: entry.group, index: entry.index, identity: entry.identity, ...labels, duplicateMember:duplicateMembers.has(entry.archiveIndex), role, category: soundCategory({ ...entry, name }), namedBuckets: [...new Set([role ? `Role · ${role}` : '', name ? `Name · ${name}` : ''].filter(Boolean))], ...entry.wav, qa:soundAnalysis(archive,entry),dataSize:entry.dataSize,exactAudioDuplicateOf:duplicate.exactOf??null,pcmDuplicateOf:duplicate.pcmOf??null,duplicateOf:entry.duplicateOf,durationSeconds: entry.wav?.valid ? entry.wav.durationSeconds : null, valid: entry.wav?.valid !== false };
    })
  };
}

function waveformPreviewPeaks(archive, entry, buckets = 72, sampleCap = 4096) {
  return soundPeaks(archive, entry, buckets, sampleCap);
}

function page(model) {
  return protect(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
${companionBrowserStyle()}${entityHeader.style()}${presentation.style()}
:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}button,input,select{font:inherit;color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:5px}.bar,.modes,.filters{display:flex;gap:6px;align-items:center;padding:7px;border-bottom:1px solid var(--vscode-panel-border)}.bar{flex-wrap:wrap}.bar strong{margin-right:auto}#owner{flex-basis:100%;overflow-wrap:anywhere}.modes button.active{background:var(--vscode-button-background);color:var(--vscode-button-foreground);outline:2px solid var(--vscode-focusBorder)}.filters{display:grid;grid-template-columns:minmax(120px,2fr) repeat(3,minmax(100px,1fr))}main{height:calc(100vh - 126px);overflow:auto;padding:7px}.filters input,.filters select{min-width:0;width:100%}@media(max-width:640px){.filters{grid-template-columns:repeat(2,minmax(0,1fr))}#search{grid-column:1/-1}}.results{display:grid;gap:6px}.results.thumbnails{grid-template-columns:repeat(auto-fill,minmax(132px,1fr))}.card{display:grid;grid-template-columns:1fr;gap:5px;text-align:left;padding:7px;background:var(--vscode-sideBar-background);border:1px solid var(--vscode-panel-border)}.results.list .wave{display:none}.results.list .card{grid-template-columns:minmax(90px,auto) 1fr;align-items:center}.results.combined .card{grid-template-columns:minmax(130px,35%) 1fr;align-items:center}.card:hover,.card.active{background:var(--vscode-list-hoverBackground);outline:1px solid var(--vscode-focusBorder)}.wave{height:54px;width:100%;background:#132033}.primary{font-weight:700}.meta,.status{color:var(--vscode-descriptionForeground)}.empty{padding:20px;text-align:center;color:var(--vscode-descriptionForeground)}body{display:flex;flex-direction:column}.bar,.modes,.filters{flex-shrink:0;flex-wrap:wrap}main{height:auto;flex:1;min-height:0}@media(max-height:540px){body{height:auto;min-height:100vh;overflow-y:auto}main{flex:none;height:60vh;min-height:180px}}
</style></head><body class="ikemaker-companion-browser">${entityHeader.html()}<header class="bar"><strong>${model.transfer?`SND Transfer · ${model.transfer.role}`:'SND Lists / Waveforms'}</strong>${model.transfer?'<button id="focusEndpoint" data-ikm-action-icon="▣" aria-label="Focus SND Viewer" title="Focus SND Viewer"><span data-ikm-action-label>Focus SND Viewer</span></button>'+(model.transfer.role==='source'?'<button id="copySelected" aria-describedby="status" disabled title="Select one or more sounds to enable Copy Selected.">Copy Selected</button>':''):''}<button id="browserUndo" aria-describedby="historyStatus"${model.transfer?' hidden':''} data-ikm-action-icon="↶" aria-label="Undo"><span data-ikm-action-label>Undo</span></button><button id="browserRedo" aria-describedby="historyStatus"${model.transfer?' hidden':''} data-ikm-action-icon="↷" aria-label="Redo"><span data-ikm-action-label>Redo</span></button><button id="windowMode" data-ikm-action-icon="↗" aria-label="Float Window" title="Float Window"><span data-ikm-action-label>Float Window</span></button><button id="editor" ${model.transfer?'hidden':''} data-ikm-action-icon="▣" aria-label="Open SND Editor" title="Open SND Editor"><span data-ikm-action-label>Open SND Editor</span></button><button id="close" data-ikm-action-icon="×" aria-label="Close Browser" title="Close Browser"><span data-ikm-action-label>Close Browser</span></button>${presentation.chooserHtml()}<small id="owner"></small></header><nav class="modes" aria-label="Sound result layout"><button data-mode="list">List</button>${model.transfer?'':'<button id="openHighlightedSound" disabled>Open highlighted sound</button>'}<button data-mode="thumbnails">Thumbnails</button><button data-mode="combined">Combined</button><span id="status" class="status" role="status" aria-live="polite"></span><span id="historyStatus" class="status" role="status" aria-live="polite"${model.transfer?' hidden':''}></span></nav><section class="filters" aria-label="Sound filters"><input id="search" aria-label="Search SND sounds" placeholder="Find group,index, name, or category"><select id="group" aria-label="Filter sounds by numeric group"><option value="">All numeric groups</option></select><select id="category" aria-label="Filter sounds by functional category"><option value="">All functional categories</option></select><select id="named" aria-label="Filter sounds by profile name or role"><option value="">All profile names / roles</option></select></section><main aria-label="Sound results"><div id="results" class="results"></div></main><script>
const vscode=acquireVsCodeApi(),model=${safe(model)},saved=vscode.getState()||{},peaks=new Map(),peakQueued=new Set();const displayModes=${JSON.stringify(DISPLAY_MODES)};let mode=displayModes.includes(saved.mode)?saved.mode:model.transfer?'combined':displayModes.includes(model.displayMode)?model.displayMode:'list',selected=Number.isInteger(saved.selected)?saved.selected:null,anchor=Number.isInteger(saved.anchor)?saved.anchor:null,marked=new Set(Array.isArray(saved.marked)?saved.marked:[]),floating=Boolean(model.floating ?? saved.floating),history=model.history||{},peakTimer=null,peakObserver=null;
${presentation.clientScript({vscodeVariable:'vscode'})}
document.getElementById('owner').textContent=model.filename;const results=document.getElementById('results'),search=document.getElementById('search'),group=document.getElementById('group'),category=document.getElementById('category'),named=document.getElementById('named'),status=document.getElementById('status'),historyStatus=document.getElementById('historyStatus'),browserUndo=document.getElementById('browserUndo'),browserRedo=document.getElementById('browserRedo'),windowMode=document.getElementById('windowMode'),copySelected=document.getElementById('copySelected');
function browserDropPaths(transfer){const paths=[...transfer.files].map(file=>file.path).filter(Boolean),uris=String(transfer.getData('text/uri-list')||'').split(/[\\r\\n]+/).map(value=>value.trim()).filter(value=>value.startsWith('file:///')).map(value=>{try{const decoded=decodeURIComponent(value.slice(8));return /^[A-Za-z]:\\//.test(decoded)?decoded.replace(/\\//g,'\\\\'):''}catch{return''}}).filter(Boolean);return [...new Set([...paths,...uris])]}
const readExplorerFiles=${require('./explorer_file_drop').clientScript('snd')};
if(!model.transfer){const desktopDrop=document.createElement('button');desktopDrop.textContent='Add / Drop WAVs';desktopDrop.title='Drop WAV files here or press Enter to focus the authoritative reviewed SndMaker intake. If the drag crosses VS Code tabs or side bars, hold Shift until the pointer is over this page.';desktopDrop.onclick=()=>vscode.postMessage({type:'forwardDesktopDrop',paths:[]});desktopDrop.ondragover=event=>{event.preventDefault();event.dataTransfer.dropEffect='copy'};desktopDrop.ondrop=async event=>{event.preventDefault();const drop={type:'forwardDesktopDrop',dropped:true,generation:model.generation,filename:model.filename,paths:browserDropPaths(event.dataTransfer)};if(!drop.paths.length){try{drop.files=await readExplorerFiles(event.dataTransfer)}catch(error){status.textContent=error.message;return}}vscode.postMessage(drop)};document.querySelector('header.bar').append(desktopDrop)}
for(const value of[...new Set(model.entries.map(item=>item.group))].sort((a,b)=>a-b)){const option=document.createElement('option');option.value=String(value);option.textContent='Group '+value;group.append(option)}for(const value of[...new Set(model.entries.map(item=>item.category))].sort()){const option=document.createElement('option');option.value=value;option.textContent=value;category.append(option)}for(const value of[...new Set(model.entries.flatMap(item=>item.namedBuckets||[]))].sort()){const option=document.createElement('option');option.value=value;option.textContent=value;named.append(option)}search.value=saved.search||'';group.value=saved.group||'';category.value=saved.category||'';named.value=saved.named||'';
function windowLabel(){const label=floating?'Return to Main Window':'Float Window';windowMode.dataset.ikmActionIcon=floating?'↙':'↗';windowMode.setAttribute('aria-label',label);windowMode.title=label;windowMode.querySelector('[data-ikm-action-label]').textContent=label}
function persist(){vscode.setState({filename:model.filename,transferPinned:!!model.transfer,mode,selected,anchor,marked:[...marked],floating,search:search.value,group:group.value,category:category.value,named:named.value})}function visible(){const q=search.value.trim().toLowerCase(),g=group.value,c=category.value,n=named.value;return model.entries.filter(item=>(!q||(item.identity+' '+item.name+' '+item.category+' '+(item.namedBuckets||[]).join(' ')).toLowerCase().includes(q))&&(!g||item.group===Number(g))&&(!c||item.category===c)&&(!n||(item.namedBuckets||[]).includes(n)))}function draw(canvas,data){const ctx=canvas.getContext('2d'),w=canvas.clientWidth||120,h=canvas.clientHeight||54,r=devicePixelRatio||1;canvas.width=Math.round(w*r);canvas.height=Math.round(h*r);ctx.setTransform(r,0,0,r,0,0);ctx.clearRect(0,0,w,h);ctx.strokeStyle='#55c8ff';ctx.beginPath();const mid=h/2;if(!data?.length){ctx.moveTo(0,mid);ctx.lineTo(w,mid)}else data.forEach((value,index)=>{const x=index*w/Math.max(1,data.length-1),amp=value*(h*.44);ctx.moveTo(x,mid-amp);ctx.lineTo(x,mid+amp)});ctx.stroke()}
function flushPeaks(){peakTimer=null;const indices=[...peakQueued].slice(0,8);for(const index of indices)peakQueued.delete(index);if(indices.length)vscode.postMessage({type:'peaks',indices});if(peakQueued.size)peakTimer=setTimeout(flushPeaks,40)}function queuePeak(index){if(peaks.has(index)||peakQueued.has(index))return;peakQueued.add(index);if(!peakTimer)peakTimer=setTimeout(flushPeaks,20)}function observePeaks(){peakObserver?.disconnect();if(mode==='list')return;peakObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const canvas=entry.target,index=Number(canvas.dataset.index);if(peaks.has(index))draw(canvas,peaks.get(index));else queuePeak(index)}},{root:document.querySelector('main'),rootMargin:'120px'});document.querySelectorAll('canvas.wave').forEach(canvas=>peakObserver.observe(canvas))}
function selectionChanged(item,event){const list=visible(),at=list.findIndex(value=>value.archiveIndex===item.archiveIndex);if(event.shiftKey&&anchor!==null){const from=list.findIndex(value=>value.archiveIndex===anchor);if(from>=0)for(let index=Math.min(from,at);index<=Math.max(from,at);index++)marked.add(list[index].archiveIndex)}else if(event.ctrlKey||event.metaKey){if(marked.has(item.archiveIndex))marked.delete(item.archiveIndex);else marked.add(item.archiveIndex);anchor=item.archiveIndex}else{marked=new Set([item.archiveIndex]);anchor=item.archiveIndex}selected=item.archiveIndex;persist();vscode.postMessage({type:'transferSelection',selected:item.archiveIndex,marked:[...marked],anchor});render()}
function dragAuthority(){return JSON.stringify({schema:'ikemaker.snd-transfer-drag',sessionId:model.transfer.sessionId,generation:model.transfer.generation,sourceHandleId:model.transfer.sourceHandleId,selection:[...marked]})}
function syncHistory(){if(model.transfer)return;const unavailable=!history.available,undoReason=unavailable?(history.reason||'Open the exact SND Viewer to use its edit history.'):'There is no SND viewer change to undo.',redoReason=unavailable?(history.reason||'Open the exact SND Viewer to use its edit history.'):'There is no SND viewer change to redo.';browserUndo.disabled=unavailable||!history.undo;browserRedo.disabled=unavailable||!history.redo;browserUndo.title=browserUndo.disabled?undoReason:'Undo the latest change owned by this exact SND Viewer.';browserRedo.title=browserRedo.disabled?redoReason:'Redo the latest change owned by this exact SND Viewer.';historyStatus.textContent=unavailable?'History: '+undoReason:'History: '+(history.undo?'Undo available':'no change to undo')+'; '+(history.redo?'Redo available':'no change to redo')+'.'}
const openHighlighted=document.getElementById('openHighlightedSound');
function highlightSound(item){
  selected=item.archiveIndex;persist();
  for(const row of results.querySelectorAll('[data-archive-index]')){
    const highlighted=Number(row.dataset.archiveIndex)===selected;
    row.classList.toggle('active',highlighted);row.setAttribute('aria-pressed',String(highlighted))
  }
  openHighlighted.disabled=false
}
function openSound(item){
  if(!item)return;
  highlightSound(item);
  vscode.postMessage({type:'select',reference:{archiveIndex:item.archiveIndex,group:item.group,number:item.index}})
}
if(openHighlighted)openHighlighted.onclick=()=>openSound(visible().find(item=>item.archiveIndex===selected));
function render(){const focusedIndex=document.activeElement?.dataset?.archiveIndex,list=visible();results.textContent='';results.className='results '+mode;if(openHighlighted)openHighlighted.disabled=!list.some(item=>item.archiveIndex===selected);document.querySelectorAll('[data-mode]').forEach(button=>{button.classList.toggle('active',button.dataset.mode===mode);button.setAttribute('aria-pressed',String(button.dataset.mode===mode))});const needsCopySelection=Boolean(copySelected&&marked.size===0);status.textContent=list.length+' shown · '+model.entries.length+' total'+(model.transfer?' · '+marked.size+' selected':'')+(needsCopySelection?' · Select one or more sounds to enable Copy Selected.':'');if(copySelected){copySelected.disabled=needsCopySelection;copySelected.title=needsCopySelection?'Select one or more sounds to enable Copy Selected.':'Copy '+marked.size+' selected sound'+(marked.size===1?'':'s')+' to the pinned destination.'}if(!list.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='No sounds match these filters.';results.append(empty);return}for(const item of list){const button=document.createElement('button');button.className='card'+(selected===item.archiveIndex?' active':'')+(marked.has(item.archiveIndex)?' marked':'');button.dataset.archiveIndex=String(item.archiveIndex);if(model.transfer)button.setAttribute('aria-current',String(selected===item.archiveIndex));button.setAttribute('aria-pressed',String(model.transfer?marked.has(item.archiveIndex):selected===item.archiveIndex));button.onkeydown=event=>{const at=list.indexOf(item);if(!model.transfer&&event.key==='Enter'){event.preventDefault();if(!event.repeat)openSound(item);return}if(event.key===' '&&model.transfer){event.preventDefault();selectionChanged(item,{ctrlKey:true});return}const next=event.key==='ArrowDown'||event.key==='ArrowRight'?list[at+1]:event.key==='ArrowUp'||event.key==='ArrowLeft'?list[at-1]:null;if(next){event.preventDefault();if(event.shiftKey&&model.transfer)selectionChanged(next,{shiftKey:true});if(!model.transfer)highlightSound(next);results.querySelector('[data-archive-index="'+next.archiveIndex+'"]')?.focus()}};button.draggable=Boolean(model.transfer&&model.transfer.role==='source');const canvas=document.createElement('canvas');canvas.className='wave';canvas.dataset.index=String(item.archiveIndex);button.append(canvas);const text=document.createElement('span');text.innerHTML='<span class="primary"></span><br><span class="meta"></span>';text.querySelector('.primary').textContent=(marked.has(item.archiveIndex)?'✓ ':'')+item.identity+(item.name?' · '+item.name:'');text.querySelector('.meta').textContent=[item.category,...(item.namedBuckets||[]),Number.isFinite(item.durationSeconds)?item.durationSeconds.toFixed(3)+' sec':'Duration unavailable','physical '+item.archiveIndex].filter(Boolean).join(' · ');button.append(text);button.onclick=event=>{if(model.transfer)selectionChanged(item,event);else highlightSound(item)};if(!model.transfer)button.ondblclick=()=>openSound(item);button.ondragstart=event=>{if(!model.transfer||model.transfer.role!=='source')return;if(!marked.has(item.archiveIndex)){marked=new Set([item.archiveIndex]);selected=anchor=item.archiveIndex}event.dataTransfer.setData('application/x-ikemaker-snd-transfer',dragAuthority());event.dataTransfer.effectAllowed='copy'};button.ondragover=event=>{if(model.transfer?.role==='destination'&&event.dataTransfer.types.includes('application/x-ikemaker-snd-transfer')){event.preventDefault();event.dataTransfer.dropEffect='copy'}};button.ondrop=event=>{if(model.transfer?.role!=='destination')return;event.preventDefault();vscode.postMessage({type:'transferDrop',authority:event.dataTransfer.getData('application/x-ikemaker-snd-transfer'),boundary:{kind:'between-sounds',id:item.identity+'@'+item.archiveIndex,position:event.offsetY<button.clientHeight/2?item.archiveIndex:item.archiveIndex+1}})};results.append(button);if(mode!=='list'&&peaks.has(item.archiveIndex))draw(canvas,peaks.get(item.archiveIndex))}observePeaks();if(focusedIndex!==undefined)results.querySelector('[data-archive-index="'+focusedIndex+'"]')?.focus({preventScroll:true})}
document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{mode=button.dataset.mode;persist();render();if(!model.transfer)vscode.postMessage({type:'rememberSndBrowserMode',mode,generation:model.generation})});for(const field of[search,group,category,named])field.oninput=()=>{persist();render()};browserUndo.onclick=()=>{if(!browserUndo.disabled)vscode.postMessage({type:'documentUndo'})};browserRedo.onclick=()=>{if(!browserRedo.disabled)vscode.postMessage({type:'documentRedo'})};document.getElementById('editor').onclick=()=>vscode.postMessage({type:'editor'});document.getElementById('close').onclick=()=>vscode.postMessage({type:'close'});if(model.transfer){document.getElementById('focusEndpoint').onclick=()=>vscode.postMessage({type:'transferFocus'});if(copySelected)copySelected.onclick=()=>{if(!copySelected.disabled&&marked.size)vscode.postMessage({type:'transferCopy',marked:[...marked],selected,anchor})}}windowMode.onclick=()=>vscode.postMessage({type:floating?'return':'float'});addEventListener('message',event=>{const message=event.data||{};if(message.type==='sndBrowserModeStatus'){status.textContent=message.text;return}if(message.type==='peaks'){for(const item of message.items||[])peaks.set(item.archiveIndex,item.values||[]);for(const canvas of results.querySelectorAll('canvas.wave'))if(peaks.has(Number(canvas.dataset.index)))draw(canvas,peaks.get(Number(canvas.dataset.index)))}else if(message.type==='historyState'){history=message.value||{};syncHistory()}else if(message.type==='floating'){floating=Boolean(message.value);windowLabel();persist()}else if(message.type==='showBrowse'){render()}});windowLabel();syncHistory();render();
</script><script>${require('./snd_names_search_client').browserScript()}${entityHeader.clientScript({vscodeVariable:'vscode'})}${companionBrowserClientScript()}${require('./universal_toolbar_webview').companionBrowserShortcutClientScript()}</script></body></html>`);
}

function renderRecord(record) {
  require('./viewer_browser_state').registerBrowser('snd',record);
  record.readiness.arm();
  if(!record.transferPinned)record.historyState=require('./snd_viewer').sndViewerHistoryState(record.filename);
  const model = modelFor(record.filename, record.archive, record);
  if (!record.transferPinned) {
    const mode = extensionContext?.workspaceState?.get?.(DISPLAY_MODE_KEY);
    if (DISPLAY_MODES.includes(mode)) model.displayMode = mode;
  }
  record.panel.webview.html = page(model);
}

function focusedBrowser(panel) {
  return require('./companion_browser_lifecycle').focusedBrowser(vscode,panel,VIEW_TYPE);
}

async function placeBrowser(record, floating, sourceCurrent = () => true) {
  const { panel, generation, filename, ownerDef } = record;
  const current = () => !record.disposed && !record.unavailable && record.generation===generation &&
    record.filename===filename && record.ownerDef===ownerDef &&
    sessions.get(record.transferPinned ? record.sessionKey : key(filename))===record;
  const changed = () => Error('The exact Sound Browser or character assignment changed. No editor was moved.');
  if (!current() || !sourceCurrent()) throw changed();
  const samePlacement = record.floating===floating;
  if (samePlacement && !floating) return;
  if (record.renaming) throw Error('Finish or cancel the current sound name before moving the Browser.');
  if (record.placing) throw Error('Wait for the current Sound Browser window move to finish.');
  record.placing=true;
  try {
    if (floating && !samePlacement && !await record.readiness.wait()) throw Error('Wait for the Sound Browser to finish loading before floating it.');
    if (!current() || !sourceCurrent()) throw changed();
    panel.reveal(samePlacement ? undefined : panel.viewColumn,false);
    const deadline = Date.now()+750;
    while (!focusedBrowser(panel) && current() && sourceCurrent() && Date.now()<deadline) {
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    if (!current() || !sourceCurrent()) throw changed();
    if (samePlacement) {
      if (!focusedBrowser(panel)) {
        const notice = `VS Code did not confirm focus for the existing floating Sound Browser for ${path.basename(filename)}. It remains open in its current window.`;
        void Promise.resolve().then(() => vscode.window.showWarningMessage(notice)).catch(() => {});
      }
      return;
    }
    if (!focusedBrowser(panel)) throw Error('The exact Sound Browser tab could not be focused. No editor was moved.');
    if (!floating) {
      try { await vscode.commands.executeCommand('workbench.action.disableWindowAlwaysOnTop'); } catch (_) {}
      if (!current() || !sourceCurrent()) throw changed();
      if (!focusedBrowser(panel)) throw Error('The exact Sound Browser tab lost focus. No editor was moved.');
    }
    if (!floating) {
      await record.minimumWidth.beforeReturn();
      if (!current() || !sourceCurrent() || !focusedBrowser(panel)) throw changed();
    }
    const moved = await vscode.commands.executeCommand(floating?'workbench.action.moveEditorToNewWindow':'workbench.action.restoreEditorsToMainWindow');
    if (moved===false) throw Error('VS Code could not move the Sound Browser. Its current tab was kept.');
    if (!current()) return;
    record.floating=floating;
    require('./viewer_browser_state').refreshBrowser('snd',record);
    if (floating) {
      // VS Code can reparent the panel without retaining its renderer. Reload the same panel from its retained webview state.
      renderRecord(record);
      const ready = await record.readiness.wait();
      if (!ready || !current()) return;
      if (focusedBrowser(panel)) {
        record.minimumWidth.beginOpening();
        await record.minimumWidth.request();
        if (current() && focusedBrowser(panel)) {
          try { await vscode.commands.executeCommand('workbench.action.enableWindowAlwaysOnTop'); } catch (_) {}
        }
      }
    } else record.minimumWidth.endFloating();
    if (current()) await panel.webview.postMessage({type:'floating',value:floating});
  } finally {
    if (!floating && record.floating) record.minimumWidth.resumeFloating();
    record.placing=false;
  }
}

async function attach(panel, filename, archive, options = {}) {
  let ownerDef = options.ownerDef || '';
  if (!ownerDef && !options.airDestination) {
    try { const owners = require('./viewer_navigation').associatedDefs(filename); if (owners.length === 1) ownerDef = path.resolve(owners[0]); }
    catch (_) { /* This archive can still be browsed without a character owner. */ }
  }
  const record = { panel, filename:path.resolve(filename), archive, floating: options.floating===true, readiness: createBrowserReadinessController(),generation:1,disposed:false,unavailable:false,ownerDef,transferPinned:options.transferPinned===true,transferRole:String(options.transferRole||''),transferSessionId:String(options.transferSessionId||''),transferGeneration:Number(options.transferGeneration)||0,transferSourceHandleId:String(options.transferSourceHandleId||''),transferCallbacks:options.transferCallbacks||null,sessionKey:sessionKey(filename,options) };
  record.minimumWidth = createMinimumWidthController(panel, vscode.commands, undefined, { floatingOnly: true, storage: extensionContext?.workspaceState, preferenceKey: 'ikemaker.companionBrowserWidth.v2.snd', resizeNative: resizeActiveAuxiliaryWindowBy });
  sessions.set(record.sessionKey, record);
  panel.webview.options = { enableScripts: true };
  renderRecord(record);
  if(!record.transferPinned)require('./viewer_close').support(panel,{readOnly:true});
  panel.webview.onDidReceiveMessage(async message => {
    if(presentation.isMessage(message))return !record.disposed&&!record.unavailable&&presentation.handle(message,panel);
    if(message?.type==='ikemenBrowserShortcut'){await require('./viewer_browser_shortcut').handleCompanion(message,'snd',record.filename,panel,{api:vscode});return;}
    if (record.readiness.signal(message)) return;
    if (message.type === 'rememberSndBrowserMode') {
      if (record.transferPinned || record.disposed || record.unavailable || sessions.get(key(record.filename)) !== record ||
          Object.keys(message).length !== 3 || message.generation !== record.generation || !DISPLAY_MODES.includes(message.mode)) return;
      try {
        await extensionContext?.workspaceState?.update?.(DISPLAY_MODE_KEY, message.mode);
      } catch {
        if (!record.disposed) await panel.webview.postMessage({ type:'sndBrowserModeStatus', text:'This Sound Browser layout could not be remembered.' });
      }
      return;
    }
    if (message.type === 'documentUndo') { if(!record.transferPinned&&!record.disposed&&!record.unavailable)await require('./snd_viewer').requestSndViewerHistory(record.filename,'undo'); return; }
    if (message.type === 'documentRedo') { if(!record.transferPinned&&!record.disposed&&!record.unavailable)await require('./snd_viewer').requestSndViewerHistory(record.filename,'redo'); return; }
    if (message.type === 'companionBrowserViewport') { await record.minimumWidth.handle(message); return; }
    if (message.type === 'close') { panel.dispose(); return; }
    if (message.type==='float' || message.type==='return') {
      if (!focusedBrowser(panel)) {
        void vscode.window.showWarningMessage('Focus the exact Sound Browser tab before moving it.');
        return;
      }
      try { await placeBrowser(record,message.type==='float'); }
      catch (error) { void vscode.window.showWarningMessage(error.message); }
      return;
    }
    if(record.disposed||record.unavailable)return;
    if(message.type==='renameLabel'){
      const current=()=>!record.disposed&&!record.unavailable&&!record.transferPinned&&record.generation===message.generation&&record.filename===message.filename;
      const entry=record.archive.entries[message.index];
      if(!current()||!entry||entry.group!==message.group||entry.index!==message.number||!['group','index'].includes(message.kind)||record.placing||record.renaming)return;
      record.renaming=true;
      try{await require('./snd_viewer').renameSndLabel(record.filename,record.archive,{type:message.kind==='group'?'renameSoundGroup':'renameSoundIndex',group:entry.group},entry,current)}
      catch(error){vscode.window.showErrorMessage(error.message)}
      finally{record.renaming=false}
      return;
    }
    if (message.type === 'editor') { if(record.transferPinned)return record.transferCallbacks?.focus?.();await vscode.commands.executeCommand('snd.openViewer', vscode.Uri.file(record.filename)); return; }
    if (message.type === 'transferFocus') { return record.transferCallbacks?.focus?.(); }
    if (message.type === 'transferCopy') { if(!record.transferPinned||record.transferRole!=='source')return;let selection;try{selection=require('./snd_transfer_model').sndTransferSelectionItems(record.archive,Array.isArray(message.marked)?message.marked:[]);}catch(_){return;}record.transferCallbacks?.selectionChanged?.(selection,{selected:message.selected,marked:message.marked,anchor:message.anchor});return record.transferCallbacks?.copy?.(); }
    if (message.type === 'transferSelection') { const indices=Array.isArray(message.marked)&&message.marked.length?message.marked:[message.selected];const selection=require('./snd_transfer_model').sndTransferSelectionItems(record.archive,indices);return record.transferCallbacks?.selectionChanged?.(selection,{selected:message.selected,marked:indices,anchor:message.anchor}); }
    if (message.type === 'transferDrop') { let authority;try{authority=JSON.parse(String(message.authority||''))}catch(_){throw new Error('The SND Transfer drag authority is malformed.')}return record.transferCallbacks?.drop?.(authority,message.boundary); }
    if (message.type === 'forwardDesktopDrop') {
      if(record.transferPinned)return;
      if(!message.dropped){await require('./snd_viewer').forwardDesktopDrop(record.filename, []);return;}
      if(message.generation!==record.generation||message.filename!==record.filename)return vscode.window.showWarningMessage('This Sound Browser changed. Drop the files again.');
      const paths=Array.isArray(message.paths)?message.paths:[],files=Array.isArray(message.files)?message.files:[];
      if(!paths.length&&!files.length)return vscode.window.showWarningMessage('No files were received. Use Add Sounds in the SND Viewer.');
      try{await require('./snd_viewer').forwardDesktopDrop(record.filename, paths, files, record.archive.buffer);}
      catch(error){vscode.window.showErrorMessage(error.message);}
      return;
    }
    if (message.type === 'select') { if (!require('./snd_viewer').selectSndSound(record.filename, message.reference)) await vscode.commands.executeCommand('snd.openViewer', vscode.Uri.file(record.filename), undefined, message.reference); return; }
    if (message.type === 'peaks') { const generation=record.generation,items = []; for (const archiveIndex of [...new Set(message.indices || [])].slice(0, 8)) { const entry = record.archive.entries[archiveIndex]; if (entry) items.push({ archiveIndex, values: waveformPreviewPeaks(record.archive, entry, 72, 4096) }); } if(!record.disposed&&!record.unavailable&&record.generation===generation)panel.webview.postMessage({ type: 'peaks', items }); }
  });
  panel.onDidDispose(() => { record.disposed=true;record.generation++;record.readiness.dispose(); if (sessions.get(record.sessionKey) === record) sessions.delete(record.sessionKey); });
  const root=record.ownerDef?path.dirname(record.ownerDef):path.dirname(record.filename);require('./authoring_context_registry').registerAuthoringPanel(panel,{type:'character',key:record.ownerDef||root,label:path.basename(root),root,ownerDef:record.ownerDef,files:[record.ownerDef,record.filename].filter(Boolean)});
  require('./entity_switch_runtime').attachEntitySurface(panel,{surfaceId:'snd.browser',transferPinned:record.transferPinned,createAdapter:()=>createSndBrowserRetargetAdapter(record)});
  return record;
}

function rebindRecord(record,target){
  const oldKey=key(record.filename),occupied=sessions.get(key(target.filename));if(occupied&&occupied!==record)throw new Error('The destination SND browser is already open.');if(sessions.get(oldKey)===record)sessions.delete(oldKey);
  record.filename=path.resolve(target.filename);record.archive=target.archive;record.ownerDef=target.ownerDef||'';record.unavailable=false;record.generation++;sessions.set(key(record.filename),record);record.panel.title=`${path.basename(record.filename)} · SND Browser`;renderRecord(record);
  const root=record.ownerDef?path.dirname(record.ownerDef):path.dirname(record.filename);require('./authoring_context_registry').registerAuthoringPanel(record.panel,{type:'character',key:record.ownerDef||root,label:path.basename(root),root,ownerDef:record.ownerDef,files:[record.ownerDef,record.filename].filter(Boolean)});return record;
}
function suspendRecord(record,descriptor,reason){if(sessions.get(key(record.filename))===record)sessions.delete(key(record.filename));record.unavailable=true;require('./viewer_browser_state').refreshBrowser('snd',record);record.generation++;record.panel.title=`SND Browser · ${descriptor?.label||'Unavailable'}`;record.panel.webview.html=require('./entity_unavailable_view').entityUnavailableHtml({surface:'snd.browser',label:descriptor?.label||'Selected entity',reason});require('./authoring_context_registry').registerAuthoringPanel(record.panel,{type:descriptor?.kind||'workspace',key:descriptor?.ownerFile||descriptor?.identity||'unavailable',label:descriptor?.label||'Unavailable',root:descriptor?.ownerFile?path.dirname(descriptor.ownerFile):'',ownerDef:descriptor?.kind==='character'?descriptor.ownerFile:'',files:descriptor?.ownerFile?[descriptor.ownerFile]:[]});}
function createSndBrowserRetargetAdapter(record,services={}){
  const resolve=services.resolveTargets||require('./entity_target_resolver').resolveEntityTargets,stillCurrent=services.targetsStillCurrent||require('./entity_target_resolver').targetsStillCurrent,reader=services.readSnd||readSnd,fileSystem=services.fs||require('fs'),rebind=services.rebind||rebindRecord,suspend=services.suspend||suspendRecord;
  const stamp=filename=>hash(fileSystem.readFileSync(filename));
  return{id:record.transferPinned?`snd.browser.transfer.${record.transferRole}`:'snd.browser',surfaceId:'snd.browser',transferPinned:record.transferPinned,async supports(){return!record.disposed&&!record.transferPinned;},async prepare(transaction){if(record.disposed)return{ok:false,reason:'The SND browser closed during switching.'};const capture=record.unavailable?{unavailable:true}:{filename:record.filename,archive:record.archive,ownerDef:record.ownerDef,stamp:stamp(record.filename)};if(transaction.to.kind!=='character')return{ok:true,capture,target:null,reason:'This entity has no applicable SND browser.'};let targets;try{targets=resolve(transaction.to,services);}catch(error){return{ok:true,capture,target:null,reason:error.message};}if(!targets.snd?.available)return{ok:true,capture,target:null,reason:targets.snd?.reason||'No SND applies to this entity.'};const filename=path.resolve(targets.snd.filename),occupied=sessions.get(key(filename));if(occupied&&occupied!==record)return{ok:false,reason:'The destination SND browser is already open.'};return{ok:true,capture,target:{filename,archive:reader(filename),ownerDef:path.resolve(transaction.to.ownerFile),targets,stamp:stamp(filename)}};},async validate(_transaction,prepared){if(record.disposed)return{ok:false,reason:'The SND browser closed during switching.'};if(!prepared.target)return true;try{return stamp(prepared.target.filename)===prepared.target.stamp&&stillCurrent(prepared.target.targets,services)||{ok:false,reason:'The destination SND or exact owner assignment changed while switching.'};}catch{return{ok:false,reason:'The destination SND became unavailable.'};}},async commit(transaction,prepared){if(!prepared.target)suspend(record,transaction.to,prepared.reason);else rebind(record,prepared.target);prepared.committed=true;},async rollback(transaction,prepared){if(!prepared?.committed||prepared.rolledBack)return;if(prepared.capture?.unavailable)suspend(record,transaction.from,'The prior entity has no applicable SND browser.');else{const currentStamp=stamp(prepared.capture.filename),archive=currentStamp===prepared.capture.stamp?prepared.capture.archive:reader(prepared.capture.filename);rebind(record,{...prepared.capture,archive});}prepared.rolledBack=true;}};
}

async function open(uri, options = {}) {
  let filename = uri?.fsPath;
  if (!filename) filename = await chooseFileOrFolder({ title: 'Open SND Lists / Waveforms', filters: { 'IKEMEN/MUGEN sounds': ['snd'] }, extensions: ['snd'] });
  if (!filename) return;
  filename = path.resolve(filename);
  const assertAirCurrent = () => {
    if (options.airDestination && !options.airDestination.current()) throw Error(require('./air_snd_destination').changed);
  };
  assertAirCurrent();
  const recordKey=sessionKey(filename,options);let record = sessions.get(recordKey);
  if (record && options.airDestination && key(record.ownerDef) !== key(options.ownerDef)) {
    throw Error('Sound Browser is already open for this archive with a different or unverified owner.');
  }
  if (!record) {
    const archive = readSnd(filename);
    assertAirCurrent();
    const panel = trackViewerPanel(vscode.window.createWebviewPanel(VIEW_TYPE, `${options.transferPinned?`Transfer ${options.transferRole} · `:''}${path.basename(filename)} · SND Browser`, preferredViewerColumn(vscode.ViewColumn.Beside), { enableScripts: true, retainContextWhenHidden: true }));
    record = await attach(panel, filename, archive, options);
  }
  else if (!options.autoFloat || !record.floating) record.panel.reveal(record.panel.viewColumn, false);
  if (options.autoFloat) await placeBrowser(record,true,options.airDestination?.current);
  if (options.showBrowse !== false) record.panel.webview.postMessage({ type: 'showBrowse' });
  return record;
}

async function browseLists(uri) {
  let filename = uri?.fsPath;
  if (!filename) filename = await chooseFileOrFolder({ title: 'Open SND Lists / Waveforms', filters: { 'IKEMEN/MUGEN sounds': ['snd'] }, extensions: ['snd'] });
  if (!filename) return;
  filename = path.resolve(filename);
  const existing = sessions.get(key(filename));
  return open(vscode.Uri.file(filename), { autoFloat: !existing, showBrowse: true });
}
function browserSnapshot(filename){return filename?sessions.get(key(filename))||null:null;}
function register(context) { extensionContext = context; context.subscriptions.push(vscode.commands.registerCommand('snd.browseLists', uri => browseLists(uri)), vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, { async deserializeWebviewPanel(panel,state) {
    if(state?.transferPinned||!state?.filename||!path.isAbsolute(state.filename)||path.extname(state.filename).toLowerCase()!=='.snd'){panel.dispose();return}
    try{await attach(panel,state.filename,readSnd(state.filename),{floating:state.floating})}catch(error){panel.dispose();vscode.window.showWarningMessage('Could not restore SND Browser: '+error.message)}
  } })); }

function closeTransferSession(sessionId){for(const record of [...sessions.values()])if(record.transferPinned&&record.transferSessionId===String(sessionId||'')){try{record.panel.dispose()}catch(_){}}}
function updateHistoryState(filename,value){const exact=key(filename);for(const record of sessions.values())if(!record.transferPinned&&key(record.filename)===exact&&!record.disposed&&!record.unavailable){record.historyState={available:Boolean(value?.available),undo:Boolean(value?.undo),redo:Boolean(value?.redo),reason:String(value?.reason||'')};record.panel.webview.postMessage({type:'historyState',value:record.historyState});}}
function refresh(filename){const record=sessions.get(key(filename));if(!record||record.disposed||record.transferPinned)return false;rebindRecord(record,{filename,archive:readSnd(filename),ownerDef:record.ownerDef});return true}

module.exports = { register, open, browseLists, browserSnapshot, modelFor, page, waveformPreviewPeaks, attach, rebindRecord, suspendRecord, createSndBrowserRetargetAdapter, closeTransferSession, updateHistoryState, refresh, sessionKey };
