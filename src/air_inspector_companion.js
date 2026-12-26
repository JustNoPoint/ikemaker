'use strict';
const crypto=require('crypto'),path=require('path');
const viewers=new Map(),browsers=new Map(),viewerBindings=new WeakMap(),browserBindings=new WeakMap(),rightBrowserContexts=new WeakMap();
const key=value=>path.resolve(value).toLowerCase();
function liveViewer(entry){
 const {panel,session,identity,generation}=entry;
 return viewerBindings.get(panel)===entry&&!session.disposed&&!session.unavailable&&session.panel===panel&&
  key(session.airPath)===identity&&Number(session.bindingGeneration||0)===generation;
}
function viewerEntries(identity){
 const entries=identity?[...(viewers.get(identity)||[])]:[...viewers.values()].flatMap(group=>[...group]);
 return entries.filter(liveViewer);
}
function activeViewer(entries){return entries.find(entry=>entry.panel.active===true&&entry.panel.visible!==false);}
function browserViewer(identity,record){
 const matches=viewerEntries(identity).filter(owner=>matchesBrowserOwner(owner,record));
 return activeViewer(matches)||matches.at(-1);
}
function viewerOwner(session){return session?.activeOwner?.defPath||'';}
function ownerKey(value){return value?key(value):'';}
function unresolvedViewerOwner(owner){const session=owner?.session;return Boolean(session&&!viewerOwner(session)&&(session.defPath||session.ownerDefs?.length||owner.hasOwnerCandidates));}
function matchesBrowserOwner(owner,record){
 if(!owner||record.unavailable||record.airSourceAvailable===false)return false;
 if(owner.session.uiOwner||record.data.uiOwner){
  const proof=provedUiViewerBinding(owner.session);
  return Boolean(proof&&!record.data.ownerDef&&ownerKey(proof.uiOwner)===ownerKey(record.data.uiOwner)&&
   proof.uiOwnerHash===record.data.uiOwnerHash&&ownerKey(proof.sffPath)===ownerKey(record.data.sffPath)&&
   owner.session.lastClientModel?.sourceFingerprint===record.data.sourceFingerprint);
 }
 if(unresolvedViewerOwner(owner)||ownerKey(viewerOwner(owner.session))!==ownerKey(record.data.ownerDef)||ownerKey(owner.session.sffPath)!==ownerKey(record.data.sffPath))return false;
 if(!record.data.connectedAirBinding)return true;
 const session=owner.session,binding=session.connectedAirBinding;
 if(!binding)return record.data.connectedAirBindingKind==='primary';
 if(binding.targetId!==record.data.connectedAirBinding.targetId)return false;
 if(ownerKey(binding.ownerDef)!==ownerKey(record.data.connectedAirBinding.ownerDef))return false;
 if(!binding.ownerDef){
  const scope=files=>[...new Set((files||[]).map(ownerKey))].sort().join('\0');
  if(scope(session.ownerDefs)!==scope(record.data.ownerDefs))return false;
 }
 return true;
}
function connectedViewerProof(session){
 if(!session.connectedAirBinding)return null;
 return require('./air_viewer').proveConnectedAirBrowserBinding(session.airPath,{
  connectedAirBinding:session.connectedAirBinding,ownerDefs:session.ownerDefs,ownerDef:viewerOwner(session),sffPath:session.sffPath
 });
}
function provedViewerBinding(session){
 const ownerDef=viewerOwner(session);if(!ownerDef||!session.sffPath)return null;
 const proof=require('./viewer_character_owner_choice').readOwner(session.airPath,'air',ownerDef);
 if(!proof?.sffPath||key(proof.sffPath)!==key(session.sffPath)||session.activeOwner.defHash!==proof.defHash)return null;
 const connected=connectedViewerProof(session);
 return{ownerDef:proof.defPath,sffPath:proof.sffPath,
  ...(connected?{connectedAirBinding:connected.connectedAirBinding,ownerDefs:connected.ownerDefs}:{})};
}
function provedUiViewerBinding(session){
 const {uiOwner,airPath,sffPath,lastClientModel}=session;
 if(!uiOwner)return null;
 const proof=require('./air_viewer').resolveUiAirAssignment(airPath,uiOwner,{savedOnly:true});
 return proof&&proof.uiOwnerHash===lastClientModel?.uiOwnerHash&&ownerKey(proof.sffPath)===ownerKey(sffPath)?proof:null;
}
function activeBrowserOwnerBinding(filename,onUnavailable){
 const owner=activeViewer(viewerEntries(key(filename)));
 if(!owner)return null;
 const {session}=owner;
 if(session.uiOwner)return{uiOwner:session.uiOwner,uiOwnerHash:session.lastClientModel?.uiOwnerHash||'',sffPath:session.sffPath||'',ownerDef:null};
 if(!session.connectedAirBinding)return provedViewerBinding(session);
 try{
  const binding=provedViewerBinding(session);
  if(!binding)onUnavailable?.('The connected AIR Viewer no longer has an exact DEF and SFF assignment.');
  return binding;
 }catch(error){
  onUnavailable?.(error.message);
  return null;
 }
}
function rightBrowserRestriction(context){
 if(context.transferPinned||context.transfer)return 'Use Open Lists for this pinned AIR Transfer panel.';
 if(context.sourceKind==='stage')return 'Use the existing Stage AIR tools for this embedded Stage animation.';
 if(context.uiOwner)return 'Use the existing Browser and Inspector routes for Screenpack AIR.';
 return '';
}
function rightBrowserUnavailableReason(panel){
 const context=rightBrowserContexts.get(panel);
 return context&&!context.disposed&&!context.unavailable?rightBrowserRestriction(context):'Open the owning AIR Viewer to use its Right Browser.';
}
function browserViewerOrigin(filename,panel){
 const entries=panel?null:viewerEntries(filename?key(filename):undefined);
 const owner=panel?viewerBindings.get(panel):activeViewer(entries)||(filename?entries.at(-1):undefined);
 if(!owner||filename&&owner.identity!==key(filename))return null;
 const {session}=owner,defPath=viewerOwner(session),sffPath=session.sffPath||'',uiOwner=session.uiOwner||'';
 const sourceFingerprint=session.lastClientModel?.sourceFingerprint||'';
 const ownerContext=String(session.sourceReturnContext||'');
 const isCurrent=()=>liveViewer(owner)&&!session.transferPinned&&
   viewerOwner(session)===defPath&&(session.uiOwner||'')===uiOwner&&(session.sffPath||'')===sffPath&&String(session.sourceReturnContext||'')===ownerContext&&
   (session.lastClientModel?.sourceFingerprint||'')===sourceFingerprint;
 if(!isCurrent())return null;
 const uiProof=uiOwner?provedUiViewerBinding(session):null;
 if(uiOwner&&!uiProof)return null;
 const proof=defPath?require('./viewer_character_owner_choice').readOwner(session.airPath,'air',defPath):null;
 const proved=proof&&proof.defHash===session.activeOwner.defHash&&ownerKey(proof.sffPath)===ownerKey(sffPath);
 if(defPath&&!proved)return null;
 let connected;
 try{connected=connectedViewerProof(session);}catch(_){return null;}
 const current=()=>{
   if(!isCurrent())return false;
   if(uiProof)return provedUiViewerBinding(session)?.uiOwnerHash===uiProof.uiOwnerHash;
   if(connected){
    try{if(connectedViewerProof(session)?.stamp!==connected.stamp)return false;}catch(_){return false;}
   }
   if(!proof)return true;
   const fresh=require('./viewer_character_owner_choice').readOwner(session.airPath,'air',proof.defPath);
   return fresh?.defHash===proof.defHash&&ownerKey(fresh.sffPath)===ownerKey(sffPath);
 };
 const unresolvedOwner=!uiProof&&unresolvedViewerOwner(owner);
 return {panel:owner.panel,airPath:session.airPath,ownerDef:proof?.defPath||null,
   sffPath:unresolvedOwner?'':sffPath,unresolvedOwner,sourceFingerprint,ownerContext,current,
   ...(connected?{connectedAirBinding:connected.connectedAirBinding,ownerDefs:connected.ownerDefs}:{}),
   ...(uiProof?{uiOwner:uiProof.uiOwner,uiOwnerHash:uiProof.uiOwnerHash}:{})};
}
function isViewerPanelLive(panel,filename){
 const owner=viewerBindings.get(panel);
 return Boolean(owner&&owner.identity===key(filename)&&!owner.session.disposed&&!owner.session.unavailable&&owner.session.panel===panel&&
   Number(owner.session.bindingGeneration||0)===owner.generation);
}
function captureBrowserViewerSelection(origin,navigation){
 const entry=viewerBindings.get(origin.panel);
 if(!entry?.ready||!origin.current()||!origin.sourceFingerprint||entry.selectionRequests.size>=4)return Promise.resolve(null);
 const nonce=entry.nonce,requestId=crypto.randomUUID();
 const request={type:'airBrowserCaptureViewerSelection',nonce,requestId};
 if(navigation)request.navigation={...navigation,ownerContext:origin.ownerContext,sourceFingerprint:origin.sourceFingerprint};
 return new Promise(resolve=>{
  const finish=selection=>{
   clearTimeout(timer);
   entry.selectionRequests.delete(requestId);
   resolve(selection);
  };
  const timer=setTimeout(()=>finish(null),750);
  entry.selectionRequests.set(requestId,{finish,origin,nonce,navigation});
  Promise.resolve().then(()=>entry.selectionRequests.has(requestId)&&origin.current()&&
    entry.panel.webview.postMessage(request))
    .then(delivered=>{if(delivered===false)finish(null);},()=>finish(null));
 });
}
function acceptBrowserViewerSelection(entry,message){
 const pending=entry.selectionRequests.get(message.requestId),{session}=entry;
 if(!pending||message.nonce!==pending.nonce||message.nonce!==entry.nonce)return;
 const {origin,finish,navigation}=pending;
 if(!origin.current()||message.ownerContext!==origin.ownerContext||message.sourceFingerprint!==origin.sourceFingerprint){finish(null);return;}
 if(navigation&&message.navigationRefusal==='draft'){
   finish({navigationRefusal:'Finish or revert the current AIR draft first.'});return;
 }
 if(navigation&&(message.navigationAccepted!==true||message.action!==navigation.action||message.frame!==navigation.frameIndex)){
   finish(null);return;
 }
 const actions=session.lastClientModel?.actions;
 if(!Array.isArray(actions)){finish(null);return;}
 if(actions.length===0&&message.action===undefined){finish({...origin});return;}
 const action=Number.isSafeInteger(message.action)&&actions.find(item=>item.number===message.action);
 const frame=Number.isSafeInteger(message.frame)&&message.frame>=0&&action?.frames[message.frame];
 if(!action||actions.some(item=>item!==action&&item.number===action.number)||(!frame&&(action.frames.length!==0||message.frame!==0))){finish(null);return;}
 finish({...origin,action:action.number,elementIndex:frame?message.frame:undefined});
}
async function navigateRightBrowserViewer(record,selection,isCurrent){
 const data=record.data;
 const assigned=record.rightViewerPanel;
 const candidates=assigned?[viewerBindings.get(assigned)]:viewerEntries(key(data.airPath));
 const matches=candidates.filter(entry=>entry&&matchesBrowserOwner(entry,record)&&entry.session.lastClientModel?.sourceFingerprint===data.sourceFingerprint);
 const entry=matches.length===1?matches[0]:null;
 const origin=entry&&browserViewerOrigin(data.airPath,entry.panel);
 if(!origin)return 'Open the exact owning AIR Viewer and reopen its Right Browser.';
 // Check and select in the live renderer before revealing or reopening the Viewer.
 const current=()=>origin.current()&&matchesBrowserOwner(entry,record)&&isCurrent();
 if(!current())return 'The AIR Browser or its owning Viewer changed. Try again from the current Viewer.';
 if([...entry.selectionRequests.values()].some(pending=>pending.navigation))return 'Wait for the current AIR navigation to finish.';
 const result=await captureBrowserViewerSelection({...origin,current},{...selection,rightBrowserSelectionOrigin:record.browserId});
 if(!current()||!result)return 'The owning AIR Viewer did not accept the Action. Refresh its Right Browser and try again.';
 if(result.navigationRefusal)return result.navigationRefusal;
 entry.panel.reveal?.(entry.panel.viewColumn,false);
 return '';
}
function currentSnapshot(owner,record){
 const snapshot=owner?.snapshot;
 if(!snapshot||snapshot.ownerContext!==String(owner.session.sourceReturnContext||'')||
    record.data.uiOwner&&snapshot.sourceFingerprint!==record.data.sourceFingerprint)return null;
 return snapshot;
}
function publish(identity){
 const available=viewerEntries(identity),visible=activeViewer(available)||available.at(-1);
 for(const entry of browsers.get(identity)||[]){
  if(entry.record.connectedAirPause)continue;
  const owner=browserViewer(identity,entry.record),matches=Boolean(owner);
  const snapshot=currentSnapshot(owner,entry.record);
  const status=matches?'Waiting for the AIR Viewer inspector…':unresolvedViewerOwner(visible)?'Choose the character DEF in the AIR Viewer to reconnect its inspector.':visible?'The AIR Viewer is using a different owning DEF or SFF. Return to the AIR Viewer for this browser binding.':'Open this AIR in its Viewer to reconnect the inspector.';
  entry.panel.webview.postMessage({type:'airInspectorModel',browserRenderToken:entry.record.browserRenderToken,model:matches?snapshot||null:null,available:Boolean(visible),status});
 }
}
function retainedDrafts(state){
 const source=state?.airInspectorDrafts,value={};if(source&&typeof source==='object'&&!Array.isArray(source))for(const[id,draft]of Object.entries(source).slice(0,512)){if(!/^(?:control-\d+|node:[A-Za-z0-9_:-]{1,110})$/.test(id)||!draft||typeof draft!=='object')continue;const valid=value=>typeof value==='string'&&value.length<=8192;const data=draft.value;if(!valid(data)&&!(Array.isArray(data)&&data.length<=65536&&data.every(valid)))continue;value[id]={value:data,checked:draft.checked===true};}
 return{airInspectorDraftContext:typeof state?.airInspectorDraftContext==='string'?state.airInspectorDraftContext.slice(0,1024):'',airInspectorDrafts:value};
}
function registerViewer(session){
 if(typeof session?.panel?.webview?.onDidReceiveMessage!=='function'||!session.airPath)return;
 rightBrowserContexts.set(session.panel,session);
 if(session.transferPinned)return;const panel=session.panel,identity=key(session.airPath),old=viewerBindings.get(panel),generation=Number(session.bindingGeneration)||0;if(old?.session===session&&old.generation===generation)return;
 old?.dispose();const hasOwnerCandidates=!viewerOwner(session)&&!session.defPath&&!session.ownerDefs?.length&&require('./viewer_character_owner_choice').candidateOwners(session.airPath,'air').length>0;
 const entry={panel,identity,session,generation,nonce:crypto.randomBytes(16).toString('hex'),snapshot:null,hasOwnerCandidates,ready:false,selectionRequests:new Map()},subscriptions=[];
 const retireSelectionRequests=()=>{for(const pending of entry.selectionRequests.values())pending.finish(null);};
 if(!viewers.has(identity))viewers.set(identity,new Set());
 const entries=viewers.get(identity);
 entry.dispose=()=>{
  retireSelectionRequests();
  for(const sub of subscriptions)sub?.dispose?.();
  if(viewerBindings.get(panel)===entry)viewerBindings.delete(panel);
  if(entries.delete(entry)){
   if(!entries.size)viewers.delete(identity);
   publish(identity);
  }
 };
 entries.add(entry);viewerBindings.set(panel,entry);
 subscriptions.push(panel.webview.onDidReceiveMessage(async message=>{
  if(!liveViewer(entry))return;
  if(message?.type==='airInspectorOpen'&&message.nonce===entry.nonce){
    const vscode=require('vscode'),workspace=require('./air_docking_workspace');
    const binding=browserViewerOrigin(session.airPath,panel);
    const origin=binding&&await captureBrowserViewerSelection(binding);
    if(binding&&!origin){await vscode.window.showInformationMessage?.('The current AIR Viewer selection is not ready. Try AIR details again.');return;}
    if(!origin){await vscode.window.showInformationMessage?.(session.uiOwner?'Save or reopen the UI DEF before opening AIR details.':'Choose the current AIR Viewer character DEF before opening AIR details.');return;}
    try{
      const record=await workspace.open(vscode.Uri.file(origin.airPath),{autoFloat:true,view:'inspector',viewerOrigin:origin,
        ownerDef:origin.ownerDef,sffPath:origin.sffPath,action:origin.action,elementIndex:origin.elementIndex,
        ...(origin.uiOwner?{uiOwner:origin.uiOwner,uiOwnerHash:origin.uiOwnerHash}:{})});
      if(!record||!origin.current())return;
      if(matchesBrowserOwner(entry,record))await workspace.showInspector(record);
      else await vscode.window.showInformationMessage?.('The AIR Browser uses a different or unresolved character DEF or SFF. Use Choose character DEF to reconnect AIR details.');
    }catch(error){await vscode.window.showInformationMessage?.(error.message);}
    return;
  }
  if(message?.type==='airInspectorFocusOwner'&&message.nonce===entry.nonce){panel.reveal?.(panel.viewColumn,false);return;}
  if(message?.type==='airInspectorReady'){retireSelectionRequests();entry.ready=true;entry.nonce=crypto.randomBytes(16).toString('hex');entry.snapshot=null;publish(identity);await panel.webview.postMessage({type:'airInspectorBind',nonce:entry.nonce,observe:Boolean(browsers.get(identity)?.size)});return;}
  if(message?.type==='airBrowserViewerSelection'){acceptBrowserViewerSelection(entry,message);return;}
  if(message?.type!=='airInspectorSnapshot'||message.nonce!==entry.nonce||!Number.isSafeInteger(message.serial)||message.serial<1||!Array.isArray(message.controls)||message.controls.length>512||!Array.isArray(message.prose)||message.prose.length>128)return;
  const ownerContext=String(session.sourceReturnContext||'');
  if(message.ownerContext!==ownerContext||entry.snapshot&&message.serial<=entry.snapshot.serial)return;
  const bounded=(value,max)=>typeof value==='string'&&value.length<=max;
  if(!message.controls.every(control=>control&&bounded(control.id,128)&&bounded(control.label,512)&&bounded(control.group,128)&&['button','summary','select','text','search','number','range','checkbox','radio','color','textarea'].includes(control.type)&&bounded(control.value,8192)&&typeof control.disabled==='boolean'&&(control.disabledReason===undefined||bounded(control.disabledReason,1024))&&Array.isArray(control.options)&&control.options.length<=65536&&control.options.every(option=>bounded(option.value,1024)&&bounded(option.label,512))))return;
  if(JSON.stringify(message).length>8*1024*1024)return;
  if(new Set(message.controls.map(control=>control.id)).size!==message.controls.length||!message.prose.every(row=>row&&bounded(row.text,4096)&&bounded(row.group,128)))return;
  entry.snapshot={nonce:entry.nonce,serial:message.serial,ownerContext,sourceFingerprint:typeof message.sourceFingerprint==='string'?message.sourceFingerprint.slice(0,128):'',action:message.action,frame:message.frame,controls:message.controls,prose:message.prose};publish(identity);
 }));subscriptions.push(panel.onDidDispose?.(entry.dispose));publish(identity);
}
function registerBrowser(record){
 const panel=record?.panel,filename=record?.data?.airPath;if(typeof panel?.webview?.onDidReceiveMessage!=='function'||!filename||record.transferPinned)return;const identity=key(filename),old=browserBindings.get(panel);if(old?.identity===identity){publish(identity);return;}old?.dispose();const entry={panel,identity,record},subscriptions=[];if(!browsers.has(identity))browsers.set(identity,new Set());browsers.get(identity).add(entry);
 entry.dispose=()=>{for(const sub of subscriptions)sub?.dispose?.();browsers.get(identity)?.delete(entry);if(!browsers.get(identity)?.size){for(const owner of viewerEntries(identity))owner.panel.webview.postMessage({type:'airInspectorObserve',nonce:owner.nonce,enabled:false})}if(browserBindings.get(panel)===entry)browserBindings.delete(panel)};browserBindings.set(panel,entry);for(const owner of viewerEntries(identity))owner.panel.webview.postMessage({type:'airInspectorObserve',nonce:owner.nonce,enabled:true});
 subscriptions.push(panel.webview.onDidReceiveMessage(async message=>{
  if(browserBindings.get(panel)!==entry||message?.browserRenderToken!==record.browserRenderToken||record.disposed||record.unavailable||record.airSourceAvailable===false||key(record.data.airPath)!==identity)return;
  if(message?.type==='airInspectorBrowserReady'){publish(identity);return;}
  if(message?.type==='airBrowserPersistedState'&&message.state?.airPath&&key(message.state.airPath)===identity&&message.state.sourceFingerprint===record.data.sourceFingerprint){record.retainedState=require('./air_docking_workspace').safeAirBrowserRetainedState(record.data,message.state);return;}
  const owner=browserViewer(identity,record);if(message?.type==='airInspectorReturn'){
   if(matchesBrowserOwner(owner,record))owner.panel.reveal?.(owner.panel.viewColumn,false);
   else try{await require('./air_docking_workspace').returnToBrowserViewer(record,{},()=>!record.disposed&&record.browserRenderToken===message.browserRenderToken);}catch(error){await panel.webview.postMessage({type:'browserOwnerStatus',browserRenderToken:message.browserRenderToken,text:error.message});}return;
  }
  if(message?.type!=='airInspectorIntent'||record.browserState?.primaryView!=='inspector'||!matchesBrowserOwner(owner,record)||!currentSnapshot(owner,record)||owner.session.panel!==owner.panel||key(owner.session.airPath)!==identity||Number(owner.session.bindingGeneration||0)!==owner.generation||message.nonce!==owner.nonce||message.serial!==owner.snapshot.serial||message.ownerContext!==owner.snapshot.ownerContext||owner.snapshot.ownerContext!==String(owner.session.sourceReturnContext||''))return;
  const control=owner.snapshot.controls.find(control=>control.id===message.id);if(!control||control.disabled)return;const multiple=control.type==='select'&&control.multiple===true;if(multiple){if(!Array.isArray(message.value)||message.value.length>65536||message.value.some(value=>typeof value!=='string'||!control.options.some(option=>option.value===value)))return;}else if(!['string','boolean'].includes(typeof message.value)||typeof message.value==='string'&&message.value.length>8192)return;
  await owner.panel.webview.postMessage({type:'airInspectorInvoke',nonce:owner.nonce,serial:message.serial,ownerContext:owner.snapshot.ownerContext,id:message.id,value:message.value});
 }));subscriptions.push(panel.onDidDispose?.(entry.dispose));publish(identity);
}
function hasActiveInspector(session){const identity=session?.airPath&&key(session.airPath),owner=identity&&viewerBindings.get(session.panel);return Boolean(owner&&liveViewer(owner)&&owner.snapshot&&owner.snapshot.ownerContext===String(session.sourceReturnContext||'')&&owner.session===session&&owner.panel===session.panel&&owner.generation===Number(session.bindingGeneration||0)&&[...(browsers.get(identity)||[])].some(entry=>entry.panel.active===true&&entry.panel.visible!==false&&!entry.record.disposed&&entry.record.browserState?.primaryView==='inspector'&&key(entry.record.data.airPath)===identity&&matchesBrowserOwner(owner,entry.record)));}
function viewerClient(api){
 const root=document.querySelector('.workspace>.right');if(!root)return;let nonce='',serial=0,last='',timer=0,observing=false;let rootObserver=null,dialogObserver=null;const nodes=new Map(),ids=new WeakMap();let next=0,invoking=false;const inspectorDialogs=new Set();
 const kind=node=>node.tagName==='SUMMARY'?'summary':node.tagName==='BUTTON'?'button':node.tagName==='SELECT'?'select':node.tagName==='TEXTAREA'?'textarea':node.type||'text';
 const roots=()=>[root,...[...inspectorDialogs].filter(node=>node.isConnected&&node.open)];
 const visible=node=>{for(let at=node;at&&at!==root;at=at.parentElement){if(at.hidden)return false;if(at.tagName==='DETAILS'&&!at.open&&node!==at.querySelector(':scope>summary'))return false;const css=getComputedStyle(at);if(css.display==='none'||css.visibility==='hidden')return false;}return true};
 const group=node=>node.closest('dialog')?.id||node.closest('.panel')?.id||'Inspector';
 const text=node=>(node.textContent||'').replace(/\s+/g,' ').trim();
 function snapshot(force=false){timer=0;if(!nonce||!observing)return;const controls=[],prose=[];nodes.clear();for(const owner of roots()){
  for(const node of owner.querySelectorAll('button,input,select,textarea,summary')){if(!visible(node)||['hidden','file'].includes(node.type))continue;const type=kind(node);if(!['button','summary','select','text','search','number','range','checkbox','radio','color','textarea'].includes(type))continue;let id=ids.get(node);if(!id){id=node.id?'node:'+node.id:'control-'+(++next);ids.set(node,id)}nodes.set(id,node);let label=node.getAttribute('aria-label')||node.labels?.[0]?.textContent||node.closest('label')?.textContent||node.title||(['button','summary'].includes(type)?text(node):node.id)||'Inspector control';if(node.tagName==='BUTTON'&&text(node)==='Go')label='Go — '+text(node.closest('li')||node.parentElement).replace(/\bGo\b/g,'').trim();controls.push({id,type,label:label.replace(/\s+/g,' ').trim().slice(0,512),group:group(node),value:String(node.value||'').slice(0,8192),checked:node.checked===true,disabled:node.disabled===true||node.readOnly===true||node.getAttribute('aria-disabled')==='true',disabledReason:(node.getAttribute('aria-description')||node.dataset?.disabledReason||node.title||'').slice(0,1024),multiple:node.multiple===true,selected:node.tagName==='SELECT'?[...node.selectedOptions].map(option=>option.value):[],pressed:node.getAttribute('aria-pressed'),min:node.min||'',max:node.max||'',step:node.step||'',options:type==='select'?[...node.options].map(option=>({value:option.value.slice(0,1024),label:option.textContent.slice(0,512),disabled:option.disabled===true})):[]});if(controls.length>=512)break;}
  for(const node of owner.querySelectorAll('h2,h3,h4,p,li,.readout,.error,[role="status"]')){if(visible(node)&&text(node)&&(!node.querySelector('input,select,textarea')||node.tagName==='LI'))prose.push({group:group(node),text:text(node).slice(0,4096)});if(prose.length>=128)break;}
 }
 const body={ownerContext:api.ownerContext?.()||'',sourceFingerprint:api.fingerprint?.()||'',action:api.action(),frame:api.frame(),controls,prose},signature=JSON.stringify(body);if(!force&&signature===last)return;last=signature;api.post({type:'airInspectorSnapshot',nonce,serial:++serial,...body});
 }
 const schedule=()=>{if(observing&&!timer)timer=setTimeout(snapshot,100)};const observe=enabled=>{observing=enabled===true;if(!observing){rootObserver?.disconnect();dialogObserver?.disconnect();clearTimeout(timer);timer=0;return}rootObserver??=new MutationObserver(schedule);dialogObserver??=new MutationObserver(schedule);rootObserver.observe(root,{subtree:true,childList:true,attributes:true,characterData:true});dialogObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});snapshot(true)};
 addEventListener('message',event=>{
  const message=event.data;
  if(message?.type!=='airBrowserCaptureViewerSelection'||!nonce||message.nonce!==nonce||typeof message.requestId!=='string')return;
  const navigation=message.navigation;
  const result=navigation?api.navigate?.(navigation):null;
  api.post({type:'airBrowserViewerSelection',nonce,requestId:message.requestId,
   ownerContext:api.ownerContext?.()||'',sourceFingerprint:api.fingerprint?.()||'',action:api.action(),frame:api.frame(),
   ...(navigation?{navigationAccepted:result===true,navigationRefusal:result==='draft'?'draft':''}:{})});
 });
 addEventListener('message',event=>{const message=event.data||{};if(message.type==='model'){schedule();return}if(message.type==='airInspectorBind'){nonce=message.nonce;last='';observe(message.observe);return}if(message.type==='airInspectorObserve'&&message.nonce===nonce){observe(message.enabled);return}if(message.type!=='airInspectorInvoke'||message.nonce!==nonce||message.serial!==serial||message.ownerContext!==api.ownerContext?.())return;const before=last;snapshot();if(last!==before||message.serial!==serial)return;const node=nodes.get(message.id);if(!node||!node.isConnected||node.disabled||node.readOnly||node.getAttribute('aria-disabled')==='true'||!visible(node))return;const type=kind(node);invoking=true;try{if(type==='button'||type==='summary'){if(node.dataset.panel==='layerPanel'){const launcher=document.querySelector('[data-preview-layers-launcher]');if(launcher?.getAttribute('aria-expanded')!=='true')launcher?.click();api.post({type:'airInspectorFocusOwner',nonce})}else{const prior=new Set(document.querySelectorAll('dialog[open]'));node.click();for(const dialog of document.querySelectorAll('dialog[open]'))if(!prior.has(dialog))inspectorDialogs.add(dialog)}}else if(type==='checkbox'||type==='radio'){if(typeof message.value!=='boolean')return;node.checked=message.value;node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}))}else{if(type==='select'&&node.multiple){if(!Array.isArray(message.value)||message.value.some(value=>![...node.options].some(option=>option.value===value&&!option.disabled)))return;for(const option of node.options)option.selected=message.value.includes(option.value)}else{if(typeof message.value!=='string')return;if(type==='select'&&![...node.options].some(option=>option.value===message.value&&!option.disabled))return;node.value=message.value;}node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}))}}finally{invoking=false}schedule()});
 const openInspector=()=>{if(nonce&&!invoking)api.post({type:'airInspectorOpen',nonce})};if(typeof switchRightPanel==='function'){const originalSwitch=switchRightPanel;switchRightPanel=function(id){const result=originalSwitch(id);if(result&&id!=='layerPanel')openInspector();return result}}root.addEventListener('click',event=>{if(event.target.closest?.('[data-panel]'))openInspector()});
 const jump=document.getElementById('airInspectorJump');
 if(jump){
   jump.textContent='AIR details';jump.title='Open Frame, Collision, Push, Runtime and Source details in AIR Browser';jump.setAttribute('aria-label',jump.title);
   const canvasActions=document.getElementById('canvasPrimaryActions');
   jump.style.cssText='display:inline-flex!important;width:auto!important;min-height:24px;padding:3px 7px;font-size:12px';
   if(canvasActions)canvasActions.prepend(jump);
   else{jump.style.cssText+=';position:absolute;left:6px;top:6px;z-index:20';document.getElementById('stage')?.append(jump)}
   jump.onclick=openInspector;
 }
 document.addEventListener('input',schedule,true);document.addEventListener('change',schedule,true);document.addEventListener('click',schedule,true);api.post({type:'airInspectorReady'});
}
function browserClient(){
 const button=document.createElement('button');button.dataset.primary='inspector';button.id='airInspectorPrimaryTab';button.setAttribute('role','tab');button.setAttribute('aria-controls','airInspectorCompanion');button.textContent='Inspector';document.querySelector('[data-primary="actions"]')?.parentElement?.append(button);const section=document.createElement('section');section.id='airInspectorCompanion';section.className='hidden';section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby','airInspectorPrimaryTab');section.style.cssText='overflow:auto;padding:8px;min-height:0';document.querySelector('main.panel')?.append(section);let current=null;const retained=saved;let draftContext=retained.airInspectorDraftContext||'',drafts=retained.airInspectorDrafts||{};const saveDrafts=()=>{vscode.setState({...vscode.getState(),airInspectorDraftContext:draftContext,airInspectorDrafts:drafts});vscode.postMessage({type:'airBrowserPersistedState',state:vscode.getState()})};globalThis.ikemenInspectorDraftPending=()=>Object.keys(drafts).length>0;const basePersist=persist;persist=()=>{basePersist();vscode.postMessage({type:'airBrowserPersistedState',state:vscode.getState()})};
 const send=message=>vscode.postMessage(message);const tabs=()=>[...document.querySelectorAll('[data-primary]')];const syncTabs=()=>tabs().forEach(node=>{const active=node.dataset.primary===primaryView;node.setAttribute('role','tab');node.setAttribute('aria-selected',String(active));node.tabIndex=active?0:-1});const tablist=button.parentElement;tablist?.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||!event.target.closest('[data-primary]'))return;const nodes=tabs(),index=nodes.indexOf(event.target.closest('[data-primary]')),next=event.key==='Home'?0:event.key==='End'?nodes.length-1:(index+(event.key==='ArrowLeft'?-1:1)+nodes.length)%nodes.length;event.preventDefault();event.stopImmediatePropagation();nodes[next].focus();nodes[next].click();syncTabs()},true);const show=()=>{document.querySelectorAll('main.panel>section,main.panel>#actionControls,main.panel>#list').forEach(node=>node.classList.add('hidden'));section.classList.remove('hidden');document.querySelectorAll('[data-primary]').forEach(node=>node.classList.toggle('active',node===button));primaryView='inspector';if(typeof renderPrimary==='function')renderPrimary();if(typeof publishBrowserState==='function')publishBrowserState();syncTabs();persist()};button.onclick=show;
 const render=message=>{current=message.model;const context=current?JSON.stringify([model.airPath,current.sourceFingerprint||model.sourceFingerprint,current.ownerContext,current.action,current.frame]):'';if(context&&context!==draftContext){draftContext=context;drafts={};saveDrafts()}const active=document.activeElement,focused=active?.dataset?.inspectorControl,caret=focused&&typeof active.selectionStart==='number'?[active.selectionStart,active.selectionEnd]:null;section.replaceChildren();const title=document.createElement('h3');title.textContent='AIR Inspector';const back=document.createElement('button');back.textContent=message.available?'Return to AIR Viewer':'Open AIR Viewer';back.onclick=()=>send({type:'airInspectorReturn'});const status=document.createElement('p');status.setAttribute('role','status');status.textContent=current?'Action '+current.action+' · frame '+(Number(current.frame)+1)+' · Controls belong to the exact AIR Viewer.':message.status;section.append(title,back,status);if(!current)return;
 const groups=[...new Set([...current.controls.map(control=>control.group),...current.prose.map(row=>row.group)])];for(const group of groups){const host=document.createElement('section'),heading=document.createElement('h4');heading.textContent=group.replace(/([a-z])([A-Z])/g,'$1 $2');host.append(heading);for(const row of current.prose.filter(row=>row.group===group)){const p=document.createElement('p');p.textContent=row.text;host.append(p)}for(const control of current.controls.filter(control=>control.group===group)){const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:5px 0';let field;if(['button','summary'].includes(control.type)){field=document.createElement('button');field.textContent=control.label;if(control.pressed!==null)field.setAttribute('aria-pressed',control.pressed)}else{const caption=document.createElement('span');caption.textContent=control.label;label.append(caption);field=document.createElement(control.type==='select'?'select':control.type==='textarea'?'textarea':'input');if(control.type==='select'){for(const option of control.options){const item=document.createElement('option');item.value=option.value;item.textContent=option.label;item.disabled=option.disabled===true;field.append(item)}}else if(control.type!=='textarea')field.type=control.type;field.multiple=control.multiple===true;const draft=drafts[control.id];if(draft&&JSON.stringify(draft.value)===JSON.stringify(control.multiple?control.selected:control.value)&&draft.checked===control.checked)delete drafts[control.id];if(control.multiple){const values=drafts[control.id]?.value??control.selected??[];for(const option of field.options)option.selected=values.includes(option.value)}else field.value=drafts[control.id]?.value??control.value;field.checked=drafts[control.id]?.checked??control.checked;for(const name of ['min','max','step'])if(control[name])field[name]=control[name];}field.dataset.inspectorControl=control.id;if(!['button','summary'].includes(control.type))field.addEventListener('input',()=>{drafts[control.id]={value:field.multiple?[...field.selectedOptions].map(option=>option.value):field.value,checked:field.checked};saveDrafts()});field.disabled=control.disabled;field.setAttribute('aria-label',control.label);if(control.disabled&&control.disabledReason){field.title=control.disabledReason;field.setAttribute('aria-description',control.disabledReason)}field.addEventListener(['button','summary'].includes(control.type)?'click':'change',()=>send({type:'airInspectorIntent',nonce:current.nonce,serial:current.serial,ownerContext:current.ownerContext,id:control.id,value:['checkbox','radio'].includes(control.type)?field.checked:field.multiple?[...field.selectedOptions].map(option=>option.value):field.value||''}));label.append(field);host.append(label)}section.append(host)}const target=[...section.querySelectorAll('[data-inspector-control]')].find(node=>node.dataset.inspectorControl===focused);if(target&&!target.disabled){target.focus();if(caret)try{target.setSelectionRange(...caret)}catch(_){}}};
 addEventListener('message',event=>{if(event.data?.type==='airInspectorModel')render(event.data);if(event.data?.type==='airInspectorShow'){show();send({type:'airInspectorShown',request:event.data.request})}});document.querySelectorAll('[data-primary]').forEach(node=>{if(node===button)return;node.addEventListener('click',()=>{section.classList.add('hidden');syncTabs()})});if(primaryView==='inspector')show();else syncTabs();send({type:'airInspectorBrowserReady'});
}
function localDetailsClient(){
 const rail=document.querySelector('.workspace>.right');if(!rail)return;const dialog=document.createElement('dialog');dialog.id='airLocalDetailsDialog';dialog.setAttribute('aria-label','AIR details');dialog.style.cssText='position:fixed;z-index:15000;width:min(660px,94vw);max-height:85vh;overflow:auto;box-sizing:border-box;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder);padding:10px';const heading=document.createElement('h2');heading.textContent='AIR details';heading.id='airLocalDetailsTitle';dialog.setAttribute('aria-labelledby',heading.id);const close=document.createElement('button');close.type='button';close.textContent='Close AIR details';dialog.append(heading,close,rail);rail.style.cssText='display:block;width:100%;min-width:0;max-width:100%;padding:0;border:0;overflow:visible';document.body.append(dialog);
 const jump=document.getElementById('airInspectorJump')||document.createElement('button');jump.id='airInspectorJump';jump.type='button';jump.textContent='AIR details';jump.setAttribute('aria-label','Open AIR details');jump.setAttribute('aria-haspopup','dialog');jump.setAttribute('aria-controls',dialog.id);jump.title='Open native AIR details for this exact owner';jump.style.cssText='display:inline-flex!important;width:auto!important;min-height:24px;padding:3px 7px;font-size:12px';
 const canvasActions=document.getElementById('canvasPrimaryActions');
 if(canvasActions)canvasActions.prepend(jump);
 else{jump.style.cssText+=';position:absolute;left:6px;top:6px;z-index:20';document.getElementById('stage')?.append(jump)}
 let returnFocus=null;
 const open=()=>{if(dialog.open)return;returnFocus=document.activeElement;dialog.showModal();(rail.querySelector('[aria-selected="true"]')||close).focus()};jump.onclick=open;close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{if(returnFocus?.isConnected)returnFocus.focus();else jump.focus()});if(typeof switchRightPanel==='function'){const original=switchRightPanel;switchRightPanel=function(id){const result=original(id);if(result&&id!=='layerPanel')open();return result}}const layers=rail.querySelector('[data-panel="layerPanel"]');if(layers){if(typeof airPanelTabs!=='undefined'){const index=airPanelTabs.indexOf(layers);if(index>=0)airPanelTabs.splice(index,1)}layers.remove();}
}
function installViewer(page,model={}){
 const restriction=rightBrowserRestriction(model);
 if(restriction){
  page=page.replace(/<button(?=[^>]*data-toolbar-(?:action-id|icon-action)="command\.air\.toggleRightBrowser")/g,
    `<button disabled aria-disabled="true" aria-description="${restriction}"`);
 }
 if(model.sourceKind==='stage'||model.transfer)return page.replace(/<body\b([^>]*)>/i,'<body$1 data-air-inspector-local="true">').replace('</script></body>',`(${localDetailsClient.toString()})();</script></body>`);
 return page.replace('</style>','.workspace>.right{display:none!important;width:0!important;min-width:0!important;max-width:0!important}.workspace{grid-template-columns:minmax(160px,245px) minmax(0,1fr)!important}</style>').replace('</script></body>',`(${viewerClient.toString()})({post:message=>vscode.postMessage(message),action:()=>action?.number,frame:()=>frameIndex,fingerprint:()=>model.sourceFingerprint,ownerContext:()=>model.sourceReturnContext||'',navigate:navigateRightBrowserAction});</script></body>`);
}
function installBrowser(page){return page.replace('</style>','#actionsPanel.hidden{display:none!important}#airInspectorCompanion.hidden{display:none!important}#airInspectorCompanion:not(.hidden){display:block!important}</style>').replace('vscode.setState({airPath:model.airPath,','vscode.setState({airInspectorDrafts:vscode.getState()?.airInspectorDrafts??model.retargetState?.airInspectorDrafts,airInspectorDraftContext:vscode.getState()?.airInspectorDraftContext??model.retargetState?.airInspectorDraftContext,airPath:model.airPath,').replace('</body>',`<script${(()=>{const nonce=page.match(/<script[^>]*\bnonce=["']([^"']+)["']/i)?.[1];return nonce?' nonce="'+nonce+'"':''})()}>(${browserClient.toString()})();</script></body>`);}
const viewerSessions=()=>viewerEntries().map(entry=>entry.session);
module.exports={viewerSessions,retainedDrafts,hasActiveInspector,activeBrowserOwnerBinding,browserViewerOrigin,captureBrowserViewerSelection,
 navigateRightBrowserViewer,isViewerPanelLive,rightBrowserUnavailableReason,localDetailsClient,registerViewer,registerBrowser,installViewer,installBrowser,viewerClient,browserClient};
