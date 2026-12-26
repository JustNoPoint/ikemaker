'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const origins = new Map(), sourcePanels = new Map();
const archiveContexts=new Map();
let archiveContextStore;
function archiveContext(filename) {
  const identity=assetKey(filename);
  if(!archiveContexts.has(identity)){const restored=archiveContextStore?.restore(filename);if(restored)archiveContexts.set(identity,restored);}
  return archiveContexts.get(identity);
}
function archiveRegistry(def) {
  const vscode=require('vscode');
  const extraDefs=vscode.workspace.getConfiguration?.('ikemenZss',vscode.Uri.file(def))?.get('viewerSharedFxDefs',[])||[];
  return require('./viewer_archive_registry').collect(def,{extraDefs,readText:file=>vscode.workspace.textDocuments.find(doc=>assetKey(doc.fileName)===assetKey(file))?.getText()||fs.readFileSync(file,'utf8')});
}
function sendArchiveContext(panel,filename) {
  const context=archiveContext(filename);
  panel.webview.postMessage({type:'viewerArchiveContext',label:context?(context.invalid?'Shared context needs review':'Shared '+context.prefix.toUpperCase())+' · '+path.basename(filename):'',detail:context?filename+'\nOwner: '+context.ownerDef+'\n'+context.record.source:''});
}
async function rememberArchive(filename,context) {
  await archiveContextStore?.remember(filename,context);
  if(context)archiveContexts.set(assetKey(filename),context);else archiveContexts.delete(assetKey(filename));
  for(const [panel,key] of sourcePanels)if(key===assetKey(filename))sendArchiveContext(panel,filename);
}
const assetKey = filename => filename ? path.resolve(filename).toLowerCase() : '';
const restores=new Map(),readyWaiters=new Map();let restoreId=0;
function panelReady(panel) {
  if(sourcePanels.has(panel))return Promise.resolve(true);
  return new Promise(resolve=>{
    const timer=setTimeout(()=>{readyWaiters.delete(panel);resolve(false);},5000);
    readyWaiters.set(panel,()=>{clearTimeout(timer);readyWaiters.delete(panel);resolve(true);});
  });
}
function referenceExists(filename,kind,reference) {
  if(kind==='commands'){
    if(!reference)return false;
    const read=file=>require('vscode').workspace.textDocuments.find(doc=>assetKey(doc.fileName)===assetKey(file))?.getText()??fs.readFileSync(file,'utf8');
    const files=require('./command_movelist_workspace').contextFiles(filename,read);
    if(reference.tab==='movelist'){
      const assigned=(files.movelists||[]).find(item=>assetKey(item.resolved)===assetKey(reference.file));
      return Boolean(assigned&&fs.existsSync(assigned.resolved));
    }
    if(!files.commandFile||assetKey(reference.file)!==assetKey(files.commandFile))return false;
    return !!require('./command_movelist_navigation').findCommand(require('./command_movelist_model').parseCommands(read(files.commandFile),files.commandFile).commands,reference);
  }
  if(kind==='stage'&&reference){
    const document=require('vscode').workspace.textDocuments.find(doc=>assetKey(doc.fileName)===assetKey(filename));
    const text=document?document.getText():fs.readFileSync(filename,'utf8');
    const model=require('./stage_model').stageModel(require('./def_model').parseDef(text));
    return !!require('./stage_navigation').findBackground(model.backgrounds,reference);
  }
  if(kind==='code'&&reference){
    const document=require('vscode').workspace.textDocuments.find(doc=>assetKey(doc.fileName)===assetKey(filename));
    const text=document?document.getText():fs.readFileSync(filename,'utf8');
    const model=require('./code_structure_model');
    const language=/\.lua$/i.test(filename)?'lua':/\.(?:cns|st|txt|cmd|mfg|inp|jnp)$/i.test(filename)?'cns':'zss';
    const lines=text.split(/\r?\n/),nodes=model.flatten(model.parseCodeStructure(text,language,filename));
    for(const node of nodes)node.sourceExcerpt=lines.slice(node.startLine,Math.min(node.endLine+1,node.startLine+10)).join('\n');
    return !!require('./code_structure_navigation').findBlock(nodes,reference);
  }
  if(kind==='storyboard'&&reference){
    const document=require('vscode').workspace.textDocuments.find(doc=>assetKey(doc.fileName)===assetKey(filename));
    const text=document?document.getText():fs.readFileSync(filename,'utf8');
    const scenes=require('./storyboard_model').storyboardModel(require('./def_model').parseDef(text)).scenes;
    return typeof reference.sceneKey==='string'?scenes.filter(scene=>scene.key===reference.sceneKey).length===1:Number.isInteger(reference.sceneNumber)&&scenes.filter(scene=>scene.number===reference.sceneNumber).length===1;
  }
  if(!Number.isInteger(reference?.group))return true;
  if(kind==='air'){
    const document=require('vscode').workspace.textDocuments.find(doc=>assetKey(doc.fileName)===assetKey(filename));
    const action=require('./air_preview_model').parseAir(document?document.getText():fs.readFileSync(filename,'utf8')).find(item=>item.number===reference.group);
    return Boolean(action && (!Number.isInteger(reference.frameIndex)||reference.frameIndex>=0&&reference.frameIndex<action.frames.length));
  }
  if(kind==='sff')return require('./sff_reader').readSff(filename).sprites.some(item=>item.group===reference.group&&item.number===reference.number);
  if(kind==='snd')return require('./snd_reader').readSnd(filename).entries.some(item=>item.group===reference.group&&item.index===reference.number);
  return true;
}
function acknowledgeRestore(panel,message) {
  const pending=restores.get(message.requestId);
  if(pending?.panel===panel){restores.delete(message.requestId);clearTimeout(pending.timer);pending.resolve(message.ok===true);}
}
function restorePanel(panel,point) {
  return new Promise(resolve=>{
    const requestId=++restoreId;
    const timer=setTimeout(()=>{restores.delete(requestId);resolve(false);},5000);
    restores.set(requestId,{panel,resolve,timer});
    Promise.resolve(panel.webview.postMessage({type:'viewerHistoryRestore',requestId,kind:point.kind,reference:point.reference})).catch(()=>acknowledgeRestore(panel,{requestId,ok:false}));
  });
}
// One authority with a separate history for each editor group. Each viewer is told its own group's state.
const history = require('./viewer_history').createHistoryAuthority({open:openHistoryPoint,window:()=>require('vscode').window,changed:sendHistoryState});
function sendHistoryState() {
  for(const panel of new Set([...sourcePanels.keys(),...historyPanels]))sendPanelHistory(panel);
}
// Companion pages with Back and Forward but no viewer of their own, such as the Sprite Browser. They only receive the state.
const historyPanels=new Set(), sourceBindings=new WeakMap(), sourceReaders=new WeakMap();
const editorReaders=new WeakMap();
function currentEditorPoint(panel,requester=false) {
  const point=editorReaders.get(panel)?.(requester);
  return point?.panel===panel&&point.kind==='viewer_code'&&point.ownerDef?point:null;
}
function matchesEditor(point,requester=false) {
  const live=currentEditorPoint(point?.panel,requester);
  return Boolean(live&&point.kind==='viewer_code'&&sameOwner(point,live)&&
    assetKey(live.filename)===assetKey(point.filename)&&JSON.stringify(live.reference)===JSON.stringify(point.reference));
}
function editorHistoryPoint(panel,requester=false) {
  const point=history.origin({panel})?.history.current();
  return point?.panel===panel&&matchesEditor(point,requester)?point:null;
}
function registerEditorHistory(panel,reader) {
  if(typeof reader!=='function')return;
  editorReaders.set(panel,reader);
  registerHistoryPanel(panel);
}
function refreshEditorHistory(panel) {
  if(editorReaders.has(panel))sendPanelHistory(panel);
}
function sourceHistoryPoint(panel) {
  const binding=sourceBindings.get(panel),bound=sourceReaders.get(panel)?.();
  if(!binding||!bound||bound.document!==binding.document||bound.document.isClosed||
     assetKey(bound.descriptor?.ownerDef)!==assetKey(binding.ownerDef))return null;
  const point=binding.scope.history.current();
  if(point?.kind!=='source'||assetKey(point.filename)!==assetKey(bound.document.fileName)||
     point.line!==binding.line||point.text!==binding.text||history.origin(point)!==binding.scope)return null;
  return point;
}
function sendPanelHistory(panel) {
  const disabled={back:false,forward:false,busy:false};
  let state;
  if(sourceReaders.has(panel))state=sourceHistoryPoint(panel)?sourceBindings.get(panel).scope.history.state():disabled;
  else if(editorReaders.has(panel))state=editorHistoryPoint(panel,true)||editorHistoryPoint(panel)?history.state(panel):disabled;
  else state=history.state(panel);
  panel.webview.postMessage({type:'viewerHistoryState',...state});
}
function registerHistoryPanel(panel,readSource) {
  if(readSource)sourceReaders.set(panel,readSource);
  if(!panel?.webview)return;
  if(!historyPanels.has(panel)){historyPanels.add(panel);panel.onDidDispose?.(()=>historyPanels.delete(panel));panel.onDidChangeViewState?.(refreshHistoryState);}
  sendPanelHistory(panel);
}
// A viewer moved to another group shows that group's state. Waits until VS Code has reported all positions.
let historyRefresh;
function refreshHistoryState() {
  clearTimeout(historyRefresh);historyRefresh=setTimeout(sendHistoryState,50);historyRefresh.unref?.();
}
// Owner identity. Only the asset viewers act for a DEF; other workspaces are identified by their file.
const ASSET_KINDS=new Set(['sff','air','snd']);
const AMBIGUOUS_OWNER='owner-ambiguous';
const MANUAL_ARCHIVE='Archive selected manually';
// The shared context each panel was opened with. null means it was opened as an ordinary asset.
const panelContexts=new WeakMap();
const bindContext=(panel,filename,context)=>{if(panel)panelContexts.set(panel,{key:assetKey(filename),context:context||null});};
const panelIdentity=panel=>panel?require('./character_view_policy').characterPanelIdentity(panel):null;
function panelOwner(panel,filename) {
  const identity=panelIdentity(panel);
  if(!identity)return {known:false,ownerDef:''};
  if(assetKey(identity.filename)!==assetKey(filename))return {known:true,stale:true,ownerDef:''};
  const ownerDef=identity.ownerDef||(identity.ownerDefs.length===1?identity.ownerDefs[0]:'');
  return {known:true,ownerDef,ownerDefs:identity.ownerDefs,ambiguous:!ownerDef&&identity.ownerDefs.length>1};
}
const listed=(owner,ownerDef)=>Boolean(ownerDef)&&(owner.ownerDefs||[]).some(def=>assetKey(def)===assetKey(ownerDef));
// Never labels a viewer from the per-file store alone: the panel's own owner must agree.
function panelContext(panel,filename,ownerDef) {
  const bound=panel&&panelContexts.get(panel);
  const context=bound&&bound.key===assetKey(filename)?bound.context:ownerDef?archiveContext(filename):undefined;
  return context&&!context.invalid&&(!ownerDef||assetKey(context.ownerDef)===assetKey(ownerDef))?context:undefined;
}
// Advanced Creator tabs opened from a viewer or the Sprite Browser, with the DEF that opened them.
const creatorPanels=new WeakMap();
// Which DEF opened the Creator draft on each archive, for this session, and the draft as that DEF last had it.
const creatorDrafts=new Map();
const CREATOR_COMMAND='SFF: Open Advanced Creator';
const SFF_KINDS=new Set(['sff_browser','sff_creator']);
function viewerPoint(filename,kind,reference,panel,route) {
  const creator=panel&&creatorPanels.get(panel);
  // The Creator page reports itself as an SFF page; history must not treat it as a viewer.
  if(creator&&creator.key===assetKey(filename))return {filename:path.resolve(filename),kind:'sff_creator',panel,...(creator.ownerDef?{ownerDef:creator.ownerDef}:{}),...(creator.ambiguous?{route:AMBIGUOUS_OWNER}:{})};
  const point={filename:path.resolve(filename),kind,reference,panel};
  if(!ASSET_KINDS.has(kind))return {...point,archiveContext:panelContext(panel,filename)};
  const owner=panelOwner(panel,filename);
  if(route) {
    // A completed connected open: the route names the owner, the panel must not contradict it.
    const conflict=owner.ownerDef&&route.ownerDef&&assetKey(owner.ownerDef)!==assetKey(route.ownerDef);
    const ownerDef=conflict?'':route.ownerDef||owner.ownerDef;
    return {...point,...(ownerDef?{ownerDef}:{}),archiveContext:conflict?undefined:route.context||undefined,...(conflict||owner.stale?{route:AMBIGUOUS_OWNER}:{})};
  }
  if(owner.stale)return {...point,panel:undefined,archiveContext:undefined,route:AMBIGUOUS_OWNER};
  // A shared-archive tab can list several DEFs with none active; the context it was opened with names the one in use.
  const bound=panel&&panelContexts.get(panel);
  if(owner.ambiguous&&bound?.key===assetKey(filename)&&listed(owner,bound.context?.ownerDef))return {...point,ownerDef:bound.context.ownerDef,archiveContext:bound.context};
  const context=owner.ambiguous?undefined:panelContext(panel,filename,owner.ownerDef);
  const ownerDef=owner.ownerDef||(owner.ambiguous?'':context?.ownerDef||'');
  return {...point,...(ownerDef?{ownerDef}:{}),archiveContext:context,...(owner.ambiguous?{route:AMBIGUOUS_OWNER}:{})};
}
// True when this live panel can stand for the saved asset point.
function panelServes(panel,point,ownerDef,context) {
  const identity=panelIdentity(panel);
  if(!identity||identity.kind!==point.kind)return false;
  const owner=panelOwner(panel,point.filename);
  if(owner.stale)return false;
  if(context&&!owner.ownerDef)return listed(owner,ownerDef);
  if(owner.ambiguous)return false;
  return ownerDef?Boolean(owner.ownerDef)&&assetKey(owner.ownerDef)===assetKey(ownerDef):!owner.ownerDef;
}
// Checks the saved owner against the files as they are now. Writes nothing.
function checkSavedOwner(point) {
  const vscode=require('vscode'),saved=point.archiveContext;
  if(point.route===AMBIGUOUS_OWNER)return {error:'its character owner could not be determined'};
  const ownerDef=point.ownerDef||saved?.ownerDef||'';
  const assetKind=SFF_KINDS.has(point.kind)?'sff':point.kind;
  if(!ASSET_KINDS.has(assetKind))return {ownerDef:'',context:saved};
  if(point.ownerDef&&saved?.ownerDef&&assetKey(point.ownerDef)!==assetKey(saved.ownerDef))return {error:'its saved owners disagree'};
  if(!ownerDef)return {ownerDef};
  if(!fs.existsSync(ownerDef))return {error:path.basename(ownerDef)+' is no longer available'};
  if(saved?.prefix) {
    const record={ownerDef:saved.ownerDef,prefix:saved.prefix,manual:saved.record?.source===MANUAL_ARCHIVE};
    const context=require('./viewer_archive_context').createStore({get:()=>({[assetKey(point.filename)]:record})},(def,prefix,kind)=>require('./viewer_archive_registry').resolveReference(archiveRegistry(def),prefix,kind).candidates).restore(point.filename);
    return !context||context.invalid?{error:path.basename(ownerDef)+' no longer provides this shared archive'}:{ownerDef,context};
  }
  if(require('./viewer_character_owner_choice').readOwner(point.filename,assetKind,ownerDef,{openDocuments:vscode.workspace.textDocuments||[]}))return {ownerDef};
  let shared=false;
  try{shared=archiveRegistry(ownerDef).candidates.some(item=>item[assetKind]&&assetKey(item[assetKind])===assetKey(point.filename));}catch(_){}
  return shared?{ownerDef}:{error:path.basename(ownerDef)+' no longer assigns this file'};
}
// A dirty header Navigator keeps its originating tab. Its DEF can still be verified,
// but this receipt never authorizes replacing or closing a tab.
function retainedOwner(ownerDef,filename) {
  const vscode=require('vscode');
  try {
    if(!ownerDef||vscode.workspace.textDocuments.some(doc=>doc.isDirty&&assetKey(doc.fileName)===assetKey(ownerDef)))return null;
    const files=require('./air_code_destination').connectedNavigatorFiles(ownerDef,vscode);
    if(!files.some(file=>assetKey(file)===assetKey(filename)))return null;
    return crypto.createHash('sha256').update(fs.readFileSync(ownerDef)).digest('hex');
  } catch(_) {return null;}
}
function currentPoint(filename,kind,message,panel) {
  if(kind==='commands'&&panel){
    const exact=require('./command_movelist_workspace').headerPoint(panel,message?.navigationSelection);
    if(exact&&assetKey(exact.filename)===assetKey(filename))return history.begin(exact,panel);
  }
  // A Navigator opened from a viewer header keeps its DEF while its file is unchanged; any other one is only a file.
  if(kind==='code'&&panel){
    const code=headerWorkspace('code'),exact=code.headerPoint(panel,message?.navigationSelection);
    if(exact&&assetKey(exact.filename)===assetKey(filename))return history.begin(exact,panel);
    const recorded=history.origin({panel})?.history.current();
    if(recorded?.retainedNavigator&&recorded.panel===panel&&assetKey(recorded.filename)===assetKey(filename)){
      const shown=code.navigatorSelection(panel);
      if(shown&&sameOwner(recorded,shown)&&assetKey(shown.filename)===assetKey(filename))
        return history.begin({...recorded,reference:message?.navigationSelection},panel);
    }
  }
  if(kind==='palette'){
    const point=require('./palette_workshop_destinations').historySnapshot(panel);
    return point&&assetKey(point.filename)===assetKey(filename)?history.begin(point,panel):null;
  }
  return history.begin(viewerPoint(filename,kind,message?.navigationSelection,panel),panel);
}
async function openPresetPoint(point, column, onRestored) {
  const vscode = require('vscode');
  if (!fs.existsSync(point.filename)) return false;
  let context;
  if(point.archiveContext){
    const saved=point.archiveContext;
    context=require('./viewer_archive_context').createStore({get:()=>({[assetKey(point.filename)]:saved})},(def,prefix,kind)=>require('./viewer_archive_registry').resolveReference(archiveRegistry(def),prefix,kind).candidates).restore(point.filename);
    if(!context||context.invalid)return false;
  }
  if (point.reference && !referenceExists(point.filename, point.kind, point.reference)) return false;
  let opened;
  if (point.kind === 'air') opened = await require('./air_viewer').openAirPreview(vscode.Uri.file(point.filename), {preserveFocus:true,action:point.reference?.group,frameIndex:point.reference?.frameIndex});
  else {
    const command = {workflow:'ikemen.productionWorkflow.open',roster:'ikemen.selectDef.openWorkspace',health:'ikemen.characterHealth.open',connections:'ikemen.characterDependencies.open',tests:'ikemen.testSessions.open',project_manager:'ikemen.projectManager.open',mutation_history:'ikemen.mutations.openHistory',cns_converter:'ikemen.cnsConverter.open',menu_modes:'ikemen.menuModes.openCreator',story_dialogue:'ikemen.storyDialogue.openCreator',palette_index_organizer:'ikemen.paletteOrganizer.open',artist_intake:'ikemen.artistIntake.open',sff_assembly:'sff.openAssembly',move_lab:'ikemen.moveLab.open',spatial_composer:'ikemen.explodComposer.open',helper:'ikemen.helperLab.open',throw_creator:'ikemen.throwCreator.open',hitdef:'ikemen.hitDef.openEditor',palfx_editor:'zss.openPalFxEditor',screenpack:'ikemen.ui.openWorkspace',sff:'sff.openViewer',snd:'snd.openViewer',constants:'ikemen.moveConstants.open',storyboard:'ikemen.storyboard.open',code:'ikemen.codeStructure.openWorkspace',stage:'ikemen.stage.openWorkspace',commands:'ikemen.commandMovelist.openEditor'}[point.kind];
    if (!command) return false;
    opened = await vscode.commands.executeCommand(command, vscode.Uri.file(point.filename), ['roster','workflow','cns_converter','menu_modes','story_dialogue','palette_index_organizer','artist_intake','sff_assembly','move_lab','spatial_composer','helper','throw_creator','hitdef','palfx_editor','screenpack'].includes(point.kind)?{reference:point.reference,preset:true}:point.kind === 'health' ? {reference:point.reference} : point.kind === 'constants' ? {history:true} : ['sff','snd'].includes(point.kind) ? column : undefined, point.reference, point.kind==='sff'?{ownerDef:point.archiveContext?.ownerDef||context?.ownerDef}:undefined);
  }
  if (!opened) return false;
  const panel = opened.panel || opened;
  if (!await panelReady(panel)) return false;
  if (point.reference && !await restorePanel(panel,point)) return false;
  await rememberArchive(point.filename,context);
  bindContext(panel,point.filename,context);
  panel.reveal(column,true);
  if(onRestored)onRestored(panel);
  return true;
}
// The Sprite Browser as a return target: its own file, owner and selected sprite.
function browserPoint(panel) {
  const point=browserTarget(panel);
  return point&&history.begin(point);
}
function browserTarget(panel) {
  const state=require('./sff_browser').historyState(panel);
  if(!state)return null;
  return {filename:path.resolve(state.filename),kind:'sff_browser',panel,reference:state.selected,...(state.ownerDef?{ownerDef:state.ownerDef}:{}),...(state.ambiguous?{route:AMBIGUOUS_OWNER}:{})};
}
// VS Code reports a newly shown tab as active a moment after the opening command returns.
async function takesFocus(panel) {
  for(let waited=0;waited<=1500;waited+=50) {
    try{if(panel.active===true&&panel.visible!==false)return true;}catch(_){return false;}
    await new Promise(done=>setTimeout(done,50));
  }
  return false;
}
const sameOwner=(a,b)=>a.route!==AMBIGUOUS_OWNER&&b.route!==AMBIGUOUS_OWNER&&(a.ownerDef?assetKey(a.ownerDef):'')===(b.ownerDef?assetKey(b.ownerDef):'');
// Runs an existing SFF Viewer route to the separate Sprite Browser. It is a visit only when that Browser shows
// the same archive for the same character and takes the focus. Refused, closed or background Browsers are not.
async function openSpriteBrowser(from,run) {
  const historyStart=history.origin(from),result=await run(),shown=()=>{
    // The section in the Viewer's own sidebar is not another place to go back from.
    const panel=require('./sff_browser').browserSnapshot(from.filename)?.panel,to=panel&&!panel.ikemakerDock&&browserTarget(panel);
    return to&&assetKey(to.filename)===assetKey(from.filename)&&sameOwner(from,to)?to:null;
  };
  const before=shown();
  if(!before||!await takesFocus(before.panel))return result;
  const to=shown();
  if(to?.panel===before.panel)history.transition(from,to,historyStart);
  return result;
}
// The Sprite Browser's own button back to its viewer. run() returns true only when that exact viewer is connected.
async function focusBrowserViewer(from,run) {
  const historyStart=from&&history.origin(from),result=await run();
  if(!result||!from)return result;
  const panel=require('./sff_viewer').resolveSffHistoryOwner(from.filename)?.panel;
  if(!panel||!await takesFocus(panel))return result;
  const to=viewerPoint(from.filename,'sff',from.reference,panel);
  if(to.panel===panel&&sameOwner(from,to))history.transition(from,to,historyStart);
  return result;
}
// Why this DEF may not be taken to the unfinished draft on this archive, or '' when its ownership is proven.
function draftRefusal(filename,ownerDef,state) {
  const key=assetKey(filename);
  if(!state.pending||!state.target||assetKey(state.target)!==key)return '';
  const known=creatorDrafts.get(key),same=value=>Boolean(ownerDef)&&assetKey(value)===assetKey(ownerDef);
  const other=(known&&!same(known.ownerDef)&&known.ownerDef)||state.ownerDefs.find(value=>!same(value));
  // The only proof is this session's record of that DEF with the same draft. Current DEF assignments prove nothing about who staged it.
  const unchanged=known&&state.epoch===known.epoch&&(state.panel&&state.panel===known.panel||state.stamp===known.stamp);
  if(!other&&unchanged)return '';
  return 'Advanced Creator has unfinished changes to '+path.basename(filename)+(other&&ownerDef?' opened for '+path.basename(other):'; IKEMaker cannot confirm which character they belong to')+
    '. Run “'+CREATOR_COMMAND+'” from the Command Palette to review that draft, then finish or discard it. Nothing was changed.';
}
// Runs the existing Advanced Creator handoff and records it only when Creator really shows this archive.
async function openAdvancedCreator(from,open) {
  // With no identifiable origin there is no owner to check, so nothing is opened.
  if(!from)return;
  const vscode=require('vscode'),creator=require('./sff_creator_workspace'),key=assetKey(from.filename);
  const ownerDef=from.route===AMBIGUOUS_OWNER?'':from.ownerDef||'';
  const refusal=draftRefusal(from.filename,ownerDef,creator.creatorHandoffState());
  if(refusal){vscode.window.showWarningMessage(refusal);return;}
  const historyStart=history.origin(from),panel=await open();
  if(!panel)return panel;
  const after=creator.creatorHandoffState();
  if(after.panel!==panel||assetKey(after.target)!==key)return panel;
  creatorPanels.set(panel,{key,ownerDef,ambiguous:from.route===AMBIGUOUS_OWNER});
  if(ownerDef) {
    const record={ownerDef,panel,epoch:after.epoch,stamp:after.stamp};
    creatorDrafts.set(key,record);
    // Edits made in this tab stay with its owner after it closes, unless another route restaged the draft.
    panel.onDidDispose(()=>{const last=creator.creatorHandoffState();if(creatorDrafts.get(key)===record&&last.epoch===record.epoch)record.stamp=last.stamp;});
  } else creatorDrafts.delete(key);
  history.transition(from,viewerPoint(from.filename,'sff_creator',undefined,panel),historyStart);
  return panel;
}
// Returning to a tool only reveals the tab that is still there; nothing is opened, rebound or staged.
async function returnToTool(point,ownerDef) {
  const vscode=require('vscode');
  const refuse=reason=>{vscode.window.showInformationMessage(reason+' Open it again from the SFF Viewer.');return false;};
  const name=path.basename(point.filename),same=value=>(value?assetKey(value):'')===(ownerDef?assetKey(ownerDef):'');
  if(point.kind==='sff_creator') {
    const state=require('./sff_creator_workspace').creatorHandoffState(),bound=point.panel&&creatorPanels.get(point.panel);
    if(!bound||state.panel!==point.panel||assetKey(state.target)!==assetKey(point.filename)||bound.key!==assetKey(point.filename)||!same(bound.ownerDef))
      return refuse('The Advanced Creator tab for '+name+' is closed or now holds another draft or owner.');
    const refusal=draftRefusal(point.filename,ownerDef,state);
    if(refusal){vscode.window.showWarningMessage(refusal);return false;}
    point.panel.reveal(undefined,false);
    return true;
  }
  const browser=require('./sff_browser'),state=point.panel&&browser.historyState(point.panel);
  if(!state||state.ambiguous||assetKey(state.filename)!==assetKey(point.filename)||!same(state.ownerDef))
    return refuse('The Sprite Browser for '+name+' is closed or now shows another file or owner.');
  if(point.reference&&!browser.historyRestore(point.panel,point.reference)){vscode.window.showInformationMessage('The selected sprite is no longer in '+name+'.');return false;}
  point.panel.reveal(undefined,false);
  return true;
}
// visit names the history that asked, and receives the panel that was shown.
// A header visit uses the same group history as Back and Forward. Keep the
// source alive until the destination is ready and the source is still clean.
// mode: 'here' replaces the clean origin in its tab (ordinary icon click); 'beside' opens in the side
// group; 'tab' opens a new tab in the origin's group; 'window' opens a new tab there and moves only that
// new tab to a new window. Only 'here' ever closes the origin, and only after the exact destination is
// the active tab of the origin's group. Anything else keeps every tab where it was.
const PLACEMENTS=new Set(['here','beside','tab','window']);
const webviewType=value=>String(value||'').replace(/^mainThreadWebview-/,'');
// The two code workspaces that can stand in a viewer's tab. Both offer captureHeader, headerPoint and headerHistoryCurrent.
const headerWorkspace=kind=>kind==='code'?require('./code_structure_workspace'):require('./command_movelist_workspace');
const HEADER_VIEW={commands:'ikemenCommandMovelist',code:'ikemen.codeStructure'};
async function switchAsset(panel,mode,open,historyVisit=false,commandRoute=false) {
  const workspace=require('./asset_workspace'), vscode=require('vscode');
  const column=panel?.viewColumn,fromHistory=historyVisit===true;
  const refuse=(reason='The viewer changed or has unfinished edits. Its tab was kept open.')=>{void vscode.window.showInformationMessage(reason);return false;};
  if(!PLACEMENTS.has(mode))return refuse('This placement is not available for this viewer. Nothing was opened.');
  if(!panel?.active||!Number.isInteger(column)||column<1)return refuse();
  if(!historyVisit&&sourcePanels.has(panel)&&history.state(panel).busy)return refuse('Back or Forward is still opening a viewer. Try again when it finishes.');
  // commandRoute: true or a saved point for a CMD route, {kind:'code'} or a saved point for a Navigator route.
  const headerKind=commandRoute?(commandRoute.kind==='code'?'code':'commands'):'';
  const commands=headerKind?headerWorkspace(headerKind):null;
  const commandOrigin=commands&&webviewType(panel.viewType)===HEADER_VIEW[headerKind];
  const captureSource=()=>commandOrigin?commands.captureHeader(panel):workspace.captureForSwitch(panel);
  const source=await captureSource();
  if(!source||!source.current()||!panel.active||panel.viewColumn!==column)return refuse();
  const workshop=source.kind==='palette';
  if(!workshop&&!commandOrigin&&!ASSET_KINDS.has(source.kind))return refuse('This view cannot start a viewer route. Nothing was opened.');
  const from=currentPoint(source.file,source.kind,{navigationSelection:source.reference},panel);
  if(!from||workshop&&!from.ownerDef)return refuse('Keep the Workshop open until the exact owner, selection and clean editing state are verified.');
  if(commands&&(!from.ownerDef||commandOrigin&&!from.commandBinding))return refuse();
  const scope=history.origin(from);
  // Viewers already open before this route. One of them coming back is a reused tab, never a new one.
  const before=new Set(sourcePanels.keys());
  let existingTabs;
  if(commands&&mode==='window'){
    try {
      const groups=vscode.window.tabGroups?.all;
      if(groups?.length)existingTabs=new Set(groups.flatMap(group=>group.tabs||[]));
    } catch(_){return refuse();}
  }
  let handoff;
  // Bind the first live owner publication to this opening operation alone. A new
  // Workshop can receive its owner while separate startup messages are still lost.
  const prepareNavigation=mode==='here'&&!workshop ? (destination,send,unchanged)=>{
    if(handoff||before.has(destination)||!source.current())return false;
    const clean=workspace.captureForSwitch(destination,send);
    handoff={destination,clean,unchanged};
    return clean;
  } : undefined;
  const opened=await open(prepareNavigation);
  const target=opened?.panel||opened;
  // A destination that opened nothing is reported, not silent. Its own guards decided; this tab stays open.
  if(!target?.webview&&!opened&&!fromHistory){
    return refuse('The destination did not open: its source, owner or archive changed, or it is still busy. This tab was kept open.');
  }
  if(!target?.webview||target===panel)return opened;
  if(!await panelReady(target)||!await takesFocus(target)||!source.current()||panel.viewColumn!==column)return refuse();
  const commandTarget=commands&&webviewType(target.viewType)===HEADER_VIEW[headerKind];
  const identity=!commandTarget?panelIdentity(target):headerKind==='code'?commands.headerOwner(target):{filename:from.ownerDef,kind:'commands'};
  if(!identity||!sourcePanels.has(target)||assetKey(identity.filename)!==sourcePanels.get(target))return refuse();
  const kind=commandTarget?headerKind:identity.kind==='palette'?'palette':path.extname(identity.filename).slice(1).toLowerCase();
  const reused=before.has(target);
  if(commands&&(reused||commandOrigin===commandTarget))return refuse();
  const commandTicket=commandTarget?await commands.captureHeader(target):null;
  const to=commandTarget?(commandTicket&&commands.headerPoint(target,commandTicket.reference))
    :kind==='palette'?(reused?require('./palette_workshop_destinations').historySnapshot(target)
    :await require('./palette_workshop_destinations').waitForHistory(target,from.ownerDef))
    :viewerPoint(identity.filename,kind,undefined,target);
  if(!to||(!ASSET_KINDS.has(kind)&&kind!=='palette'&&!commandTarget)||!sameOwner(from,to)||
     !source.current()||panel.viewColumn!==column||!target.active||target.visible===false)return refuse();
  const paletteRoute=workshop||kind==='palette';
  const commandCurrent=()=>{
    if(!commands)return true;
    const asset=commandOrigin?to:from, cmd=commandOrigin?from:to;
    if(!commands.headerHistoryCurrent(cmd)||!sameOwner(from,to))return false;
    const owner=require('./viewer_character_owner_choice').readOwner(asset.filename,asset.kind==='palette'?'sff':asset.kind,asset.ownerDef,
      {openDocuments:vscode.workspace.textDocuments});
    return Boolean(owner&&!owner.dirty&&owner.defHash===cmd.commandBinding[0].hash&&
      (asset.kind!=='palette'||owner.defHash===asset.reference.defHash));
  };
  if(!commandCurrent())return refuse();
  if(paletteRoute&&!commands){
    const asset=workshop?to:from, palette=workshop?from:to;
    const owner=require('./viewer_character_owner_choice').readOwner(asset.filename,asset.kind,asset.ownerDef,
      {openDocuments:vscode.workspace.textDocuments});
    if(!owner||owner.dirty||owner.defHash!==palette.reference.defHash||assetKey(owner.sffPath)!==assetKey(palette.filename))return refuse();
    // Only a fresh destination can take this tab. A reused Workshop or asset keeps the origin alive.
    if(mode==='here'&&reused)mode='tab';
  }
  // The exact destination is the active tab of the origin's group.
  const shownHere=()=>{
    let group,tab,modeled;
    try{group=vscode.window.tabGroups?.activeTabGroup;tab=group?.activeTab;modeled=(vscode.window.tabGroups?.all||[]).length>0;}catch(_){return false;}
    if(!target.active||target.viewColumn!==column||panel.disposed===true)return false;
    // A host that reports no tab groups at all is checked by the panels alone.
    if(!group||!modeled)return true;
    return group.viewColumn===column&&webviewType(tab?.input?.viewType)===webviewType(target.viewType);
  };
  if(mode==='here'){
    if(target.viewColumn!==column||!history.owns(scope,target))return refuse();
    const final=await captureSource();
    if(!final||!source.current()||!shownHere()||panel.viewColumn!==column)return refuse();
    if(paletteRoute){
      const palette=workshop?from:to;
      const verified=require('./palette_workshop_destinations').historySnapshot(palette.panel);
      if(!verified||!sameOwner(palette,verified)||JSON.stringify(verified.reference)!==JSON.stringify(palette.reference))return refuse();
      if(kind==='palette'){
        if(handoff?.destination!==target||!handoff.unchanged())return refuse();
        const ready=await handoff.clean;
        if(!ready||!ready.current()||!handoff.unchanged()||!source.current()||!shownHere())return refuse();
        const current=require('./palette_workshop_destinations').historySnapshot(target);
        if(!current||!sameOwner(to,current)||JSON.stringify(current.reference)!==JSON.stringify(to.reference))return refuse();
      }
    }
    if(commands){
      if(!commandCurrent()||!source.current()||!shownHere()||panel.viewColumn!==column||
         commandTarget&&!commandTicket.current()||commandOrigin&&JSON.stringify(final.reference)!==JSON.stringify(source.reference))return refuse();
      if(commandTarget&&historyVisit&&JSON.stringify(to.reference)!==JSON.stringify(commandRoute.reference))return refuse();
    }
    if(!workshop)from.reference=final.reference;
    // Only a tab created for this step stands in the origin's place; Back may then replace it again.
    if(!reused)to.replaceTab=true;
    panel.dispose();
  }
  const commandPlacementCurrent=()=>{
    if(!commands)return true;
    if(!commandTicket?.current()||!commandCurrent()||!source.current()||!target.active||
       target.visible===false||panel.viewColumn!==column||before.has(target))return false;
    if(mode==='beside')return target.viewColumn!==column;
    if(!shownHere())return false;
    if(mode!=='window'||!existingTabs)return true;
    try{
      const tab=vscode.window.tabGroups?.activeTabGroup?.activeTab;
      return Boolean(tab&&!existingTabs.has(tab)&&webviewType(tab.input?.viewType)===webviewType(target.viewType));
    }catch(_){return false;}
  };
  if(mode!=='here'&&!commandPlacementCurrent())return refuse();
  if(mode==='tab'&&(target.viewColumn!==column||!history.owns(scope,target)))return refuse('The viewer opened outside this editor group. Both tabs were kept open.');
  if(mode==='window'){
    if(reused)return refuse(path.basename(identity.filename)+' is already open, so it was shown in its tab. No other tab was moved to a new window.');
    if(target.viewColumn!==column||!shownHere()||!source.current())return refuse('The new viewer lost focus before it could move to a new window. It stayed in a new tab; nothing else was moved.');
  }
  if(!historyVisit)history.transition(from,to,scope);
  if(mode==='window'){
    // Checked again right before the move: the command moves whatever editor is active.
    if(!shownHere()||!commandPlacementCurrent())return refuse('The new viewer lost focus before it could move to a new window. It stayed in a new tab; nothing else was moved.');
    try{await require('./toolbar_open_disposition').apply(vscode,'window');}
    catch(_){return refuse('This VS Code cannot move the viewer to a new window. It stayed in a new tab.');}
  }
  return opened;
}
// Code Navigator from an exact viewer header. open(column) runs the verified one-use request; without a column the
// Navigator opens or comes forward as it always did. The viewer's tab is replaced only by a fresh Navigator on a
// saved file, from a clean viewer of the same character. Every other case keeps both tabs and is an ordinary visit.
async function openNavigator(panel,mode,{ownerDef,document},open) {
  const vscode=require('vscode'),code=headerWorkspace('code'),column=panel?.viewColumn;
  const refuse=reason=>{void vscode.window.showInformationMessage(reason);return false;};
  const fresh=()=>Number.isInteger(column)&&column>0&&!code.navigatorPanel()&&code.headerReady(ownerDef,document);
  const kept=()=>refuse(code.navigatorPanel()
    ?'Code Navigator is already open, so it was not opened in another place. Close it first, or use Code Navigator to go to it.'
    :'Save or revert '+path.basename(document.fileName)+' and its character DEF before opening Code Navigator in another place. Nothing was opened.');
  if(mode!=='here'&&!fresh())return kept();
  const source=await require('./asset_workspace').captureForSwitch(panel);
  let from=source&&currentPoint(source.file,source.kind,{navigationSelection:source.reference},panel);
  const exact=Boolean(from?.ownerDef&&from.route!==AMBIGUOUS_OWNER&&assetKey(from.ownerDef)===assetKey(ownerDef));
  if(mode!=='here'&&!exact)return refuse('The viewer has unfinished edits or its character is not certain. Nothing was opened.');
  if(mode!=='here'&&!fresh())return kept();
  if(exact&&fresh())
    return switchAsset(panel,mode,()=>open(mode==='beside'?vscode.ViewColumn.Beside:column),false,{kind:'code'});
  const start=history.origin(from||{panel});
  if(!from){
    // An unfinished viewer cannot name its selection. Keep the one its history already has.
    const identity=panelIdentity(panel),saved=start?.history.current();
    if(identity&&ASSET_KINDS.has(identity.kind)&&!(saved?.kind===identity.kind&&assetKey(saved.filename)===assetKey(identity.filename)))
      from=viewerPoint(identity.filename,identity.kind,undefined,panel);
  }
  const opened=await open();
  if(!opened?.webview||!await takesFocus(opened))return opened;
  const shown=code.navigatorSelection(opened);
  if(shown&&assetKey(shown.filename)===assetKey(document.fileName)&&assetKey(shown.ownerDef)===assetKey(ownerDef)){
    const bound=code.headerPoint(opened,shown.reference);
    const retainedNavigator=!bound&&exact&&document.isDirty&&retainedOwner(ownerDef,shown.filename);
    history.transition(from,bound||{...viewerPoint(shown.filename,'code',shown.reference,opened),ownerDef,
      ...(retainedNavigator?{retainedNavigator}:{})},start);
  }
  return opened;
}
// The Navigator a Back or Forward step leaves, as it is now. Without a binding it may not be closed.
function navigatorStart(from) {
  const code=headerWorkspace('code'),panel=code.navigatorPanel(),shown=panel&&code.navigatorSelection(panel);
  const exact=shown&&panel.active===true&&assetKey(shown.filename)===assetKey(from.filename)&&code.headerPoint(panel,shown.reference);
  return exact||{...from,commandBinding:undefined};
}
async function restoreWorkshop(point,visit) {
  const vscode=require('vscode'), {filename,ownerDef,reference}=point;
  const {historySnapshot,waitForHistory}=require('./palette_workshop_destinations');
  if(!ownerDef||!reference?.selection||!reference.archiveHash||!reference.defHash)return false;
  const valid=()=>{
    const owner=require('./viewer_character_owner_choice').readOwner(filename,'sff',ownerDef,
      {openDocuments:vscode.workspace.textDocuments});
    if(!owner||owner.dirty||owner.defHash!==reference.defHash)return false;
    try{return require('./mutation_safety').hash(require('./sff_reader').readSff(filename).buffer)===reference.archiveHash;}
    catch(_){return false;}
  };
  if(!valid())return false;
  const matches=panel=>{
    const actual=historySnapshot(panel);
    return actual&&sameOwner(point,actual)&&assetKey(filename)===assetKey(actual.filename)&&
      JSON.stringify(actual.reference)===JSON.stringify(reference);
  };
  const live=[...sourcePanels.keys()].filter(panel=>panelIdentity(panel)?.kind==='palette'&&sourcePanels.get(panel)===assetKey(filename));
  if(live.length){
    if(live.length!==1||!history.owns(visit.scope,live[0])||!matches(live[0]))return false;
    const panel=live[0],clean=await require('./asset_workspace').captureForSwitch(panel);
    if(!clean||!clean.current()||!matches(panel))return false;
    panel.reveal(undefined,false);
    if(!await takesFocus(panel)||!matches(panel))return false;
    visit.panel=panel;return true;
  }
  const origin=visit.replaceColumn||visit.from?.panel?.viewColumn||history.column(visit.scope);
  if(!Number.isInteger(origin)||origin<1)return false;
  const from=visit.from?.panel;
  const current=()=>valid()&&(!from||from.active===true&&from.viewColumn===origin);
  if(!current())return false;
  const panel=await vscode.commands.executeCommand('ikemen.palette.openWorkspace',vscode.Uri.file(filename),{
    ownerDef,keepTextHeader:true,assetOpenMode:'new',section:'live-edit',workshopTask:'editing',
    prepareNavigation:visit.prepareNavigation,
    selection:reference.selection,airDestination:{ownerDef,archiveHash:reference.archiveHash,current,
      headerPlacement:{origin,beside:false}}
  });
  if(!panel?.webview||!await panelReady(panel)||!await takesFocus(panel)||
     !await waitForHistory(panel,ownerDef)||!panel.active||panel.visible===false||!matches(panel))return false;
  visit.panel=panel;return true;
}
async function openHistoryPoint(point,visit={}) {
  const vscode=require('vscode');
  if(!fs.existsSync(point.filename)){vscode.window.showInformationMessage('This history file is no longer available: '+point.filename);return false;}
  if(point.kind==='source')return openSource(point);
  const keep=reason=>{void vscode.window.showInformationMessage(reason);return false;};
  if(point.kind==='viewer_code'){
    if(!point.panel||!history.owns(visit.scope,point.panel)||!matchesEditor(point))
      return keep('The recorded Text Editor Viewer has changed, has unsaved work or is no longer available. Its tab was kept.');
    point.panel.reveal(undefined,false);
    if(!await takesFocus(point.panel)||!matchesEditor(point))return false;
    visit.panel=point.panel;
    return true;
  }
  if(visit.from?.kind==='viewer_code'&&(!visit.from.panel?.active||!matchesEditor(visit.from,true)&&!matchesEditor(visit.from)))
    return keep('The Text Editor Viewer changed or has unsaved work. Its tab was kept.');
  // Checked before anything opens or comes forward, and again inside a replacing step.
  if(point.kind!=='code'&&visit.from?.kind==='code'&&headerWorkspace('code').headerOwnerChanged(visit.from.panel))
    return keep('The character DEF changed after Code Navigator was opened from it. Code Navigator was kept open and nothing else was opened. Restore that DEF, or open the viewer you want from Code Navigator’s own toolbar.');
  if(point.kind==='commands'&&point.commandBinding&&!require('./command_movelist_workspace').headerHistoryCurrent(point))return false;
  let exactCode=false;
  if(point.kind==='code'&&point.commandBinding){
    await vscode.workspace.openTextDocument(vscode.Uri.file(point.filename));
    exactCode=headerWorkspace('code').headerHistoryCurrent(point);
  }
  if(!exactCode&&!referenceExists(point.filename,point.kind,point.reference)){vscode.window.showInformationMessage('The selected history item no longer exists in '+path.basename(point.filename)+'.');return false;}
  const saved=checkSavedOwner(point);
  if(saved.error){vscode.window.showInformationMessage('This history item for '+path.basename(point.filename)+' was not opened: '+saved.error+'.');return false;}
  if(SFF_KINDS.has(point.kind)){const ok=await returnToTool(point,saved.ownerDef);if(ok)visit.panel=point.panel;return ok;}
  const {ownerDef,context}=saved,asset=ASSET_KINDS.has(point.kind);
  // The Workshop and Sprite Viewer can both be registered on the very same SFF.
  const shows=panel=>Boolean(panel)&&sourcePanels.get(panel)===assetKey(point.filename)&&
    (!asset||panelIdentity(panel)?.kind===point.kind);
  const own=panel=>history.owns(visit.scope,panel);
  // An owned point may return to its own viewer, or to any live viewer in the same group that shows this file for the same DEF.
  const previous=visit.from?.kind==='code'?navigatorStart(visit.from):visit.from;
  const navigatorStep=point.kind==='code'||previous?.kind==='code', headerStep=Boolean(HEADER_VIEW[point.kind]||HEADER_VIEW[previous?.kind]);
  const retained=point.retainedNavigator?point:visit.scope?.history?.current?.();
  if(retained?.retainedNavigator){
    if(retainedOwner(retained.ownerDef,retained.filename)!==retained.retainedNavigator)
      return keep('The recorded character DEF or code assignment changed. The current tabs were kept.');
    if(asset||point.kind==='palette'){
      const shown=headerWorkspace('code').navigatorSelection(previous?.panel);
      if(!shown||!sameOwner(retained,shown)||!sameOwner(retained,point)||assetKey(shown.filename)!==assetKey(retained.filename))
        return keep('Code Navigator no longer shows the recorded file and character. The current tabs were kept.');
      if(point.panel&&sourcePanels.has(point.panel)&&!own(point.panel))
        return keep('The recorded viewer is still open in another editor group. Select that tab to continue. No tab was opened or closed.');
    }
  }
  let replacing=visit.replaceTab===true&&!visit.switching;
  if(replacing){
    // The step describes one recorded tab giving way to another. Only that exact tab, still showing the recorded
    // view for the recorded owner, may be closed. The same DEF or editor group proves nothing about another tab.
    const leaving=visit.scope?.history?.current?.();
    const recorded=path.basename(leaving?.filename||'');
    if(!leaving?.panel||!sourcePanels.has(leaving.panel)){
      // The recorded tab is gone, so there is nothing to replace. The viewer that asked stays open.
      if(point.kind==='commands')return keep('The tab this step would replace is already closed, so Commands / Movelist was not opened and this tab was kept. Open it from this viewer’s toolbar.');
      replacing=false;
    } else if(previous?.panel!==leaving.panel){
      // Helper, HitDef and Move Lab also report the kind 'code', but only the Navigator can stand in a viewer's tab.
      const viewer=previous?.panel&&(ASSET_KINDS.has(previous.kind)||['palette','commands'].includes(previous.kind)||
        previous.kind==='code'&&previous.panel===headerWorkspace('code').navigatorPanel());
      if(viewer||HEADER_VIEW[point.kind])
        return keep('Back and Forward here belong to another open tab ('+recorded+'), not to this one. No tab was opened or closed. Select that tab and try again.');
      // A tool page, or a viewer whose owner is not certain, is never closed: the saved viewer opens or comes forward as before.
      replacing=false;
    } else if(headerStep&&previous.panel.active!==true){
      return keep('Select the '+recorded+' tab first, then choose Back or Forward again. Nothing was opened or closed.');
    } else if(previous.kind!==leaving.kind||assetKey(previous.filename)!==assetKey(leaving.filename)||assetKey(previous.ownerDef)!==assetKey(leaving.ownerDef)||
              previous.kind==='code'&&!previous.commandBinding){
      // A Navigator that history reopened without its owner can never be proven clean for that DEF, even when saved.
      // It keeps its tab and its text; the recorded viewer opens or comes forward in its own tab for its own owner.
      const unbound=previous.kind==='code'&&(asset||point.kind==='palette')?headerWorkspace('code').unboundNavigator(previous.panel,leaving):null;
      if(unbound?.conflict)
        return keep('The viewer recorded before '+recorded+' was not opened. '+unbound.conflict+' Code Navigator, its text and all other tabs were kept.');
      if(unbound){replacing=false;visit.keptTab=true;}
      else if(previous.kind==='code')
        return keep('Code Navigator shows another file, follows the active editor, or has unsaved or unfinished changes in its file or character DEF. It was kept open. Return it to '+recorded+' and save or revert that file, then try again.');
      else if(headerStep)return keep('This tab changed since it was recorded, or has unsaved or unfinished edits. It was kept open and nothing was opened.');
      // The tab was given another file or owner in place. It is kept, and the saved viewer opens beside it in its own tab.
      replacing=false;
    }
  }
  if(navigatorStep&&replacing){
    if(point.kind==='code'&&!point.commandBinding)replacing=false;
    else if(HEADER_VIEW[point.kind]&&HEADER_VIEW[previous.kind])
      return keep('This step would replace one code workspace with another. Both were kept; go back through the viewer between them.');
    else if(point.kind==='code'){
      if(headerWorkspace('code').navigatorPanel())return keep('Code Navigator is already open in another tab. Its file and selection were kept, and this viewer stayed open.');
      if(!exactCode)return keep(path.basename(point.filename)+', its character DEF or the selected block changed or is unsaved. Open Code Navigator again from this viewer.');
    }
  }
  const bound=value=>value&&HEADER_VIEW[value.kind]&&value.commandBinding?value:null;
  const commandRoute=bound(point)||bound(previous);
  if(replacing&&(point.kind==='commands'||previous?.kind==='commands')&&!commandRoute)return false;
  if(commandRoute&&replacing){
    const commands=headerWorkspace(commandRoute.kind);
    if(!previous?.panel?.active||!sameOwner(point,previous)||!commands.headerHistoryCurrent(commandRoute))
      return keep('The viewer, its character or the connected file changed. Nothing was opened or closed.');
    const replaceColumn=previous.panel.viewColumn;
    return switchAsset(previous.panel,'here',async prepareNavigation=>{
      const ok=await openHistoryPoint(point,Object.assign(visit,{switching:true,replaceColumn,prepareNavigation}));
      return ok&&visit.panel;
    },true,commandRoute);
  }
  if(visit.switching&&point.kind==='commands'&&point.commandBinding){
    const commands=require('./command_movelist_workspace');
    const exactOwnerGuard=()=>commands.headerHistoryCurrent(point);
    if(!exactOwnerGuard())return false;
    const panel=await vscode.commands.executeCommand('ikemen.commandMovelist.openEditor',vscode.Uri.file(point.ownerDef),
      {headerNavigation:true,headerColumn:visit.replaceColumn,suppressSourceSelection:true,exactOwnerGuard},point.reference);
    if(!panel?.webview)return false;
    visit.panel=panel;
    return true;
  }
  const navigator=point.kind==='code'&&point.ownerDef?headerWorkspace('code').navigatorPanel():null;
  // The visit's own tab, kept open by an earlier Back. Without a scope its character is only guessed from the file.
  const keptNavigator=navigator&&navigator===point.panel?headerWorkspace('code').unboundNavigator(navigator,point):null;
  if(navigator){
    // One shared Navigator: history never changes the file or character it shows now.
    const shown=headerWorkspace('code').navigatorSelection(navigator);
    if(!shown||assetKey(shown.filename)!==assetKey(point.filename)||assetKey(shown.ownerDef)!==assetKey(point.ownerDef)&&keptNavigator?.conflict!=='')
      return keep(keptNavigator?.conflict?keptNavigator.conflict+' Code Navigator, its file and selection were kept.'
        :'Code Navigator is open with another file or character. Its file and selection were kept.');
  } else if(exactCode){
    // The entry's own one-use request is spent. The saved DEF, file and block were proven again above.
    const origin=visit.switching?previous?.panel:null;
    const panel=await require('./air_code_destination').reopenNavigator(point,visit.switching?visit.replaceColumn:history.column(visit.scope),
      ()=>!visit.switching||Boolean(origin)&&origin.active===true&&origin.viewColumn===visit.replaceColumn);
    if(!panel||!await panelReady(panel))return keep('Code Navigator was not opened because the viewer, its character or the code file changed.');
    visit.panel=panel;
    return true;
  } else if(visit.switching&&point.kind==='code')return keep(path.basename(point.filename)+' changed while Code Navigator was opening. Nothing was closed.');
  // visit.replaceTab: this Back/Forward step was recorded as one tab replacing the other, in either direction.
  if((asset||point.kind==='palette')&&replacing&&previous?.panel?.active&&previous.panel!==point.panel&&
     (ASSET_KINDS.has(previous.kind)||previous.kind==='palette')&&sameOwner(previous,point)){
    const replaceColumn=previous.panel.viewColumn;
    return switchAsset(previous.panel,'here',async prepareNavigation=>{
      const ok=await openHistoryPoint(point,Object.assign(visit,{switching:true,replaceColumn,prepareNavigation}));
      return ok&&visit.panel;
    },true);
  }
  if(point.kind==='palette')return restoreWorkshop(point,visit);
  const live=!asset?(navigator||(shows(point.panel)?point.panel:undefined))
    :[point.panel,...(ownerDef?[...sourcePanels.keys()]:[])].find(panel=>shows(panel)&&own(panel)&&panelServes(panel,point,ownerDef,context));
  if(live) {
    live.reveal(undefined,false);
    // A code file without blocks has nothing to select.
    // In a kept Navigator with an open document the host records the block too, so its next refresh stays on it.
    const ok=navigator&&!point.reference||await (keptNavigator?.conflict===''&&keptNavigator.open
      ?headerWorkspace('code').restoreHistoryBlock(live,point,()=>restorePanel(live,point)):restorePanel(live,point));
    if(ok){visit.panel=live;bindContext(live,point.filename,context);await rememberArchive(point.filename,context);}
    if(!ok)vscode.window.showInformationMessage('The history item could not be selected. It may have changed, or the viewer has an unapplied edit.');
    return ok;
  }
  let opened;
  // The viewers reuse, rebind or replace an open tab of the same file. If another group has one, open a separate tab here.
  const pinned=visit.switching&&Number.isInteger(visit.replaceColumn)&&visit.replaceColumn>0?visit.replaceColumn:undefined;
  const column=asset?pinned||history.column(visit.scope):undefined;
  const separate=asset&&[...sourcePanels.keys()].some(panel=>shows(panel)&&
    (!own(panel)||!panelServes(panel,point,ownerDef,context)))?{assetOpenMode:'new'}:{};
  if(point.kind==='air')opened=await require('./air_viewer').openAirPreview(vscode.Uri.file(point.filename),{preserveFocus:false,action:point.reference?.group,frameIndex:point.reference?.frameIndex,...(ownerDef?{ownerDef}:{}),...(column?{viewerColumn:column}:{}),...separate});
  const command={sff:'sff.openViewer',snd:'snd.openViewer',constants:'ikemen.moveConstants.open',storyboard:'ikemen.storyboard.open',code:'ikemen.codeStructure.openWorkspace',stage:'ikemen.stage.openWorkspace',commands:'ikemen.commandMovelist.openEditor'}[point.kind];
  const args=[vscode.Uri.file(point.filename),point.kind==='constants'?{history:true}:column,point.reference];
  if(point.kind==='sff')args.push({...(ownerDef?{ownerDef}:{}),...separate,historyNavigation:true});
  if(point.kind==='snd'&&(ownerDef||separate.assetOpenMode))args.push(undefined,{...(ownerDef?{ownerDef}:{}),...separate});
  if(command)opened=await vscode.commands.executeCommand(command,...args);
  if(opened){
    const panel=opened.panel||opened;
    if(!await panelReady(panel))return false;
    if(asset&&(!shows(panel)||!own(panel)||!panelServes(panel,point,ownerDef,context))){vscode.window.showInformationMessage('The viewer for '+path.basename(point.filename)+' is showing a different character owner. The history item was not selected.');return false;}
    // Code Navigator is registered before its page can receive a message, so it waits for that page and proves the block first.
    const ok=point.kind==='code'?await headerWorkspace('code').restoreHistoryBlock(panel,point,()=>restorePanel(panel,point)):await restorePanel(panel,point);
    if(ok){visit.panel=panel;bindContext(panel,point.filename,context);await rememberArchive(point.filename,context);}
    else if(point.kind==='code')vscode.window.showInformationMessage('The history item in '+path.basename(point.filename)+' could not be selected in Code Navigator. The file and any unsaved edits were not changed.');
    return ok;
  }
  if(command||point.kind==='air')return false;
  vscode.window.showInformationMessage('This workspace was closed. Reopen it before continuing this history path.');return false;
}
// The history is the one of the group holding the viewer that made the point. A command has no point.
async function visitHistory(point,run) {
  const window=require('vscode').window;
  if(!point&&history.undecided()){window.showInformationMessage('Select the viewer whose history you want to use, then choose Back or Forward again.');return false;}
  try{return await run();}
  catch(error){window.showErrorMessage('Could not restore viewer history: '+error.message);return false;}
}
const travelHistory=(delta,point)=>visitHistory(point,()=>history.travel(delta,point));
// For the recent-screens menu: up to ten entries of the point's own group. An id from any other group opens nothing.
const recentHistory=(point,count)=>history.recent(point,count);
const jumpHistory=(id,point)=>visitHistory(point,()=>history.jump(id,point));
function locateOrigin(text, origin) {
  const lines=String(text).split(/\r?\n/);
  if(lines[origin.line]===origin.text)return origin.line;
  const matches=lines.map((line,index)=>line===origin.text?index:-1).filter(index=>index>=0);
  return matches.length===1?matches[0]:-1;
}
function rememberSource(filename, origin) {
  if(!filename || !origin?.filename || !Number.isInteger(origin.line) || typeof origin.text!=='string')return;
  origins.set(assetKey(filename),{...origin});
  for(const [panel,key] of sourcePanels)if(key===assetKey(filename))panel.webview.postMessage({type:'viewerSourceAvailable',available:true,label:path.basename(origin.filename)+':'+(origin.line+1)});
}
function registerSourcePanel(panel, filename) {
  if(!panel?.webview)return;
  if(!sourcePanels.has(panel)){panel.onDidDispose?.(()=>sourcePanels.delete(panel));panel.onDidChangeViewState?.(refreshHistoryState);}
  require('./viewer_sessions').updateSource(panel,filename);
  const key=assetKey(filename);sourcePanels.set(panel,key);const origin=origins.get(key);
  readyWaiters.get(panel)?.();
  panel.webview.postMessage({type:'viewerSourceAvailable',available:Boolean(origin),label:origin?path.basename(origin.filename)+':'+(origin.line+1):''});
  panel.webview.postMessage({type:'viewerHistoryState',...history.state(panel)});
  sendArchiveContext(panel,filename);
}
async function backToSource(filename,point) {
  const vscode=require('vscode'),origin=origins.get(assetKey(filename));
  if(!origin)return vscode.window.showInformationMessage('Open this viewer from a code reference to use Back to Source.');
  const start=history.origin(point);
  if(await openSource(origin,point,start)!==false)history.transition(point||viewerPoint(filename,path.extname(filename).slice(1)),{...origin,kind:'source'},start);
}
function textWorkspaceContext(origin,fromPoint){
  const named=fromPoint?.ownerDef||fromPoint?.archiveContext?.ownerDef,ownerDef=named&&path.isAbsolute(named)?path.resolve(named):'',root=ownerDef?path.dirname(ownerDef):path.dirname(path.resolve(origin.filename));
  return{type:'character',key:root,label:path.basename(root),root,ownerDef,files:[path.resolve(origin.filename)]};
}
async function openSource(origin,fromPoint,scope) {
  const vscode=require('vscode');
  if(!fs.existsSync(origin.filename)){vscode.window.showInformationMessage('The originating source file is no longer available.');return false;}
  const document=await vscode.workspace.openTextDocument(origin.filename),line=locateOrigin(document.getText(),origin);
  if(line<0){vscode.window.showInformationMessage('The originating line changed or became ambiguous. Open the source through Text Editors and choose the intended line.');return false;}
  const character=Math.min(origin.character||0,document.lineAt(line).text.length);
  if(fromPoint?.panel&&typeof vscode.commands?.executeCommand==='function'){
    try{
      const filename=path.resolve(origin.filename),attachment=await vscode.commands.executeCommand('ikemen.textToolbar.resumeFromVisualViewer',{files:[filename],selectedFile:filename,preserveConnected:true,transitionPanel:fromPoint.panel,context:textWorkspaceContext(origin,fromPoint)});
      if(attachment?.aborted===true)return false;
      if(attachment?.attached===true){
        const visible=(vscode.window.visibleTextEditors||[]).find(editor=>assetKey(editor.document?.fileName)===assetKey(filename)),editor=visible||((vscode.window.activeTextEditor&&assetKey(vscode.window.activeTextEditor.document?.fileName)===assetKey(filename))?vscode.window.activeTextEditor:null),selection=new vscode.Range(line,character,line,character);
        const nativeColumn=Number.isInteger(attachment.nativeColumn)&&attachment.nativeColumn>0?attachment.nativeColumn:editor?.viewColumn;
        if(nativeColumn){
          await require('./native_source_focus').showNativeSource(vscode,document,{preview:false,viewColumn:nativeColumn,selection});
          if(attachment.panel&&scope&&assetKey(attachment.selectedFile)===assetKey(filename)){
            sourceBindings.set(attachment.panel,{scope,document,ownerDef:textWorkspaceContext(origin,fromPoint).ownerDef,
              line:origin.line,text:origin.text});
          }
          return true;
        }
      }
    }catch(_){/* Older hosts fall through to the native source route. */}
  }
  const visible=(vscode.window.visibleTextEditors||[]).find(editor=>assetKey(editor.document?.fileName)===assetKey(origin.filename));
  const existingGroup=(vscode.window.tabGroups?.all||[]).find(group=>(group.tabs||[]).some(tab=>assetKey((tab.input?.uri||tab.input?.modified||tab.input?.original)?.fsPath)===assetKey(origin.filename)));
  const viewColumn=visible?.viewColumn||existingGroup?.viewColumn||origin.viewColumn||vscode.ViewColumn?.Beside;
  await require('./native_source_focus').showNativeSource(vscode,document,{preview:false,viewColumn,selection:new vscode.Range(line,character,line,character)});
  return true;
}
async function openViewerSource(filename, requestedLine, fromPoint) {
  const vscode=require('vscode');
  if(!fs.existsSync(filename)){vscode.window.showInformationMessage('The source file is no longer available.');return false;}
  const document=await vscode.workspace.openTextDocument(filename);
  const lines=document.getText().split(/\r?\n/);
  const value=Number(requestedLine);
  const line=Math.max(0,Math.min(lines.length-1,Number.isFinite(value)?Math.trunc(value):0));
  return openReferenceSource({filename,line,character:0,text:lines[line]},fromPoint);
}
async function openReferenceSource(origin,fromPoint) {
  const start=history.origin(fromPoint);
  const ok=await openSource(origin,fromPoint,start);
  if(ok)history.transition(fromPoint,{...origin,kind:'source'},start);
  return ok;
}

function fitSprite(sprite, width, height) {
  const scale = Math.min(8, Math.max(0.001, Math.min(Math.max(1, width - 80) / Math.max(1, sprite.width), Math.max(1, height - 80) / Math.max(1, sprite.height))));
  return { scale, x: (sprite.axisX - sprite.width / 2) * scale, y: (sprite.axisY - sprite.height / 2) * scale };
}

// Only accept complete static references. Expressions and shared prefixes need
// an explicit choice of archive; silently assuming the character is incorrect.
function referenceAt(text, line) {
  const lines = String(text).split(/\r?\n/), raw = (lines[line] || '').replace(/\/\/.*$/, '').trim();
  if (/^[;#]/.test(raw)) return null;
  let kind = '', value = '';
  const field = /\b(anim|animation|sparkno|guard\.sparkno|hitsound|guardsound|sprite|value)\s*[:=]\s*([^;\n}]+)/i.exec(raw);
  if (!field) {
    const frame = /^(-?\d+)\s*,\s*(-?\d+)\s*,\s*-?\d+\s*,\s*-?\d+\s*,/.exec(raw);
    return frame && lines.slice(0, line).some(value => /^\s*\[begin action\s/i.test(value)) ? {kind:'sff', group:Number(frame[1]), number:Number(frame[2])} : null;
  }
  const name = field[1].toLowerCase(); value = field[2].trim();
  if (name === 'value') {
    const context = lines.slice(Math.max(0, line - 30), line + 1).join('\n');
    const controllers = [...context.matchAll(/(?:^\s*type\s*=\s*(\w+)|\b(\w+)\s*\{)/gim)];
    const last = controllers.at(-1);
    const controller = (last?.[1] || last?.[2] || '').toLowerCase();
    kind = controller === 'playsnd' ? 'snd' : /^changeanim/.test(controller) ? 'air' : '';
  } else kind = /sound/.test(name) ? 'snd' : name === 'sprite' ? 'sff' : 'air';
  if (!kind) return null;
  const match = /^([a-z_][a-z0-9_]*?)?\s*(-?\d+)\s*(?:,\s*(-?\d+))?$/i.exec(value);
  if (!match || (kind !== 'air' && match[3] === undefined)) return { kind, expression: value };
  return { kind, prefix: match[1] || (/sparkno|sound/.test(name) && name !== 'value' ? 'f' : ''), group: Number(match[2]), number: match[3] === undefined ? undefined : Number(match[3]) };
}

function associatedDefs(seed, readText, options = {}) {
  const { resolveAssigned } = require('./related_work');
  const result = [], wanted = path.resolve(seed).toLowerCase();
  if (/\.def$/i.test(seed) && require('./character_picker').isCharacterDef(seed)) return [path.resolve(seed)];
  let preferredOwner=options.ownerDef||'';
  if(!preferredOwner){const context=require('./authoring_context_registry').currentContext?.();if(context?.type==='character')preferredOwner=context.ownerDef||'';}
  if(preferredOwner){let text;try{text=readText?.(preferredOwner);}catch(_){}const assigned=resolveAssigned(preferredOwner,text);if(Object.values(assigned).flat().some(file=>typeof file==='string'&&file&&assetKey(file)===wanted))return[path.resolve(preferredOwner)];}
  let folder = path.dirname(path.resolve(seed));
  for (let depth = 0; depth < 5; depth++) {
    if (!fs.existsSync(folder)) break;
    for (const name of fs.readdirSync(folder).filter(name => /\.def$/i.test(name))) {
      const filename = path.join(folder, name);
      let text;
      try { text = readText?.(filename); } catch (_) { continue; }
      const assets = resolveAssigned(filename, text);
      if ([assets.def, assets.sff, assets.air, assets.snd, ...assets.code].some(file => file && path.resolve(file).toLowerCase() === wanted)) result.push(filename);
    }
    if (path.basename(folder).toLowerCase() === 'chars' || path.dirname(folder) === folder) break;
    folder = path.dirname(folder);
  }
  // Broad roster discovery is reserved for deliberate owner selection.
  // Passive toolbar/context projection must remain local and bounded.
  if (options.discoverAll === true) {
    const { gameRoot, characterDefs } = require('./character_context');
    const root = gameRoot(seed);
    for (const filename of root ? characterDefs(root) : []) {
      if (result.includes(filename)) continue;
      let text;
      try { text = readText?.(filename); } catch (_) { continue; }
      const assets = resolveAssigned(filename, text);
      if ([assets.def, assets.sff, assets.air, assets.snd, assets.movelist, ...assets.code].some(file => file && assetKey(file) === wanted)) result.push(filename);
    }
  }
  return [...new Set(result)].filter(filename=>options.discoverAll===true||!/^(?:template|sharedtemplate)$/i.test(path.basename(path.dirname(filename))));
}

function cleanDocumentText(vscode, filename) {
  const document = (vscode.workspace.textDocuments || []).find(item => !item.isClosed && assetKey(item.fileName) === assetKey(filename));
  if (document?.isDirty) throw new Error(`Save or revert ${path.basename(filename)} before opening an exact animation reference.`);
  if (document) return { text: document.getText(), version: Number.isSafeInteger(document.version) ? document.version : null, document };
  if (!fs.existsSync(filename)) throw new Error(`${path.basename(filename)} is unavailable.`);
  return { text: fs.readFileSync(filename, 'utf8'), version: null, document: null };
}
function selectedAnimationContext(vscode, defPath, generation) {
  const { resolveAssigned } = require('./related_work'), { exactStateSources } = require('./exact_state_sources'), { hash } = require('./mutation_safety'), def = cleanDocumentText(vscode, defPath), assets = resolveAssigned(defPath, def.text);
  if (!assets.air) throw new Error('The selected character DEF has no assigned AIR file.');
  const air = cleanDocumentText(vscode, assets.air), assignedSources = exactStateSources(defPath, def.text);
  if (!assignedSources.length) throw new Error('The selected character has no bounded assigned CNS/ST/ZSS source graph.');
  const sources = assignedSources.map(filename => { const current = cleanDocumentText(vscode, filename); return { available: true, dirty: false, filename, syntax: /\.zss$/i.test(filename) ? 'zss' : 'cns', text: current.text, sourceHash: hash(current.text), version: current.version }; });
  return { defPath: path.resolve(defPath), defText: def.text, defDirty: false, airPath: path.resolve(assets.air), airText: air.text, assignedSources, sources, inventoryComplete: true, generation };
}
function selectionOffsets(document, selection) {
  if (typeof document.offsetAt === 'function') return { start: document.offsetAt(selection.start), end: document.offsetAt(selection.end) };
  const text = document.getText(), starts = [0]; for (let at = 0; at < text.length; at += 1) if (text[at] === '\n') starts.push(at + 1);
  const offset = point => (starts[point.line] ?? text.length) + Number(point.character || 0);
  return { start: offset(selection.start), end: offset(selection.end) };
}
async function openSelectedAnimationReference(services = {}) {
  const vscode = services.vscode || require('vscode'), editor = services.editor || vscode.window.activeTextEditor;
  if (!editor || !/\.(?:cns|st|zss)$/i.test(editor.document.fileName || '')) return vscode.window.showInformationMessage('Open a CNS, ST, or ZSS source and select a supported animation value expression.');
  const sourcePath = path.resolve(editor.document.fileName), sourceVersion = editor.document.version, capturedSelection = selectionOffsets(editor.document, editor.selection), owners = associatedDefs(sourcePath);
  let defPath = owners.length === 1 ? owners[0] : '';
  if (owners.length > 1) { const picked = await vscode.window.showQuickPick(owners.map(filename => ({ label: path.basename(filename), description: filename, filename })), { title: 'Choose the exact character owner for this animation reference', matchOnDescription: true }); if (!picked) return; defPath = picked.filename; }
  if (!defPath) return vscode.window.showInformationMessage('This source is not assigned by one exact character DEF. Open it through Character Essentials or choose an assigned source.');
  const currentSelection = selectionOffsets(editor.document, editor.selection);
  if (vscode.window.activeTextEditor?.document !== editor.document || editor.document.version !== sourceVersion || currentSelection.start !== capturedSelection.start || currentSelection.end !== capturedSelection.end) return vscode.window.showInformationMessage('The editor or selection context changed before animation-reference lookup.');
  const generation = Date.now(), buildContext = () => selectedAnimationContext(vscode, defPath, generation); let initialContext; try { initialContext = buildContext(); } catch (error) { return vscode.window.showInformationMessage(error.message); } const source = initialContext.sources.find(item => assetKey(item.filename) === assetKey(sourcePath));
  if (!source) return vscode.window.showInformationMessage('The selected source is no longer in that character DEF’s assigned source graph.');
  const { buildAirActionUsageSnapshot, validateAirExpressionTargetAuthority } = require('./air_action_usage_authority'), { resolveSelectedAnimationOccurrence, consumeAnimationTargetRoute } = require('./air_expression_navigation'), { hash } = require('./mutation_safety');
  const snapshot = buildAirActionUsageSnapshot({ ...initialContext, targetToken: () => crypto.randomBytes(24).toString('hex') }), resolved = resolveSelectedAnimationOccurrence(snapshot, { sourcePath, sourceText: editor.document.getText(), sourceHash: hash(editor.document.getText()), selectionStart: capturedSelection.start, selectionEnd: capturedSelection.end });
  if (!resolved.available) return vscode.window.showInformationMessage(resolved.reason);
  if (!resolved.exact || !resolved.occurrence.targetRoute) { const selectable = Number.isInteger(resolved.occurrence.action) && require('./air_preview_model').parseAir(initialContext.airText).some(item => item.number === resolved.occurrence.action); return require('./air_docking_workspace').open(vscode.Uri.file(initialContext.airPath), { view: 'references', action: selectable ? resolved.occurrence.action : null, referenceScope: selectable ? 'selected' : 'all', occurrenceId: resolved.occurrence.id, ownerDef: defPath }); }
  const authority = snapshot.targetAuthorities.get(resolved.occurrence.targetRoute); if (!authority) return vscode.window.showInformationMessage('Exact animation target authority could not be issued.');
  const validate = () => { try { return validateAirExpressionTargetAuthority(authority, { ...buildContext(), targetToken: item => item.occurrenceId === authority.occurrenceId ? authority.route : '0'.repeat(48) }); } catch (_) { return null; } };
  if (!validate()) return vscode.window.showInformationMessage('The source, character assignment, or AIR changed before navigation.');
  await vscode.workspace.openTextDocument(initialContext.airPath);
  if (vscode.window.activeTextEditor?.document !== editor.document || !validate()) return vscode.window.showInformationMessage('The editor, source, or AIR changed while opening. Nothing stale was selected.');
  const airViewer = require('./air_viewer'), opened = await airViewer.openAirPreview(vscode.Uri.file(initialContext.airPath), { preserveFocus: false });
  if (!validate()) { opened?.panel?.reveal?.(); return vscode.window.showInformationMessage('The source or AIR changed during viewer acquisition. No target Action was selected.'); }
  if (!consumeAnimationTargetRoute(snapshot, authority.route)) return vscode.window.showInformationMessage('That exact animation route was already used or became invalid. Refresh before selecting an Action.');
  if (!airViewer.selectAirAction(initialContext.airPath, authority.action)) return vscode.window.showInformationMessage('The AIR viewer changed before the exact Action could be selected.');
  return opened;
}

async function resolveOwner(seed, prompt=true, options={}) {
  const vscode = require('vscode');
  const { nearestCharacterDef, chooseCharacterDef } = require('./character_picker');
  seed = seed?.fsPath || seed || '';
  // An inherited archive family is meaningful only when one visual asset
  // viewer intentionally routes to another. Text-editor navigation must use
  // the character DEF assignment and must never inherit a stale FX archive.
  const inherited=options.allowArchiveContext===true?archiveContext(seed):undefined;
  const context=require('./authoring_context_registry').currentContext?.();
  const hinted=context?.type==='character'?context.ownerDef:'';
  let knownOwner='';
  if(seed&&hinted){const assigned=require('./related_work').resolveAssigned(hinted);if(Object.values(assigned).flat().some(file=>typeof file==='string'&&file&&assetKey(file)===assetKey(seed)))knownOwner=hinted;}
  const localOwners = seed && !inherited && !knownOwner ? associatedDefs(seed) : [];
  const sharedLocal=localOwners.some(filename=>/^(?:template|sharedtemplate)$/i.test(path.basename(path.dirname(filename))));
  const owners = inherited?[inherited.ownerDef]:knownOwner?[knownOwner]:seed && prompt && (sharedLocal||!localOwners.length) ? associatedDefs(seed,undefined,{discoverAll:true}) : localOwners;
  let def = owners.length === 1 ? owners[0] : '';
  if (owners.length > 1) {
    const picked = await vscode.window.showQuickPick(owners.map(filename => ({label:path.basename(filename), description:filename, filename})), {title:'Choose the asset owner', matchOnDescription:true});
    if (!picked) return;
    def = picked.filename;
  }
  if (!def) {const nearby=nearestCharacterDef(seed)||'';if(nearby&&!/^(?:template|sharedtemplate)$/i.test(path.basename(path.dirname(nearby))))def=nearby;}
  if (!def && /\.air$/i.test(seed)) {const inferred=require('./character_asset_resolver').inferCharacterFiles(seed)?.defPath||'';if(inferred&&!/^(?:template|sharedtemplate)$/i.test(path.basename(path.dirname(inferred))))def=inferred;}
  if (!def && prompt) def = await chooseCharacterDef(seed ? vscode.Uri.file(seed) : undefined, { title: 'Choose the character for this viewer' });
  if (!def && prompt) return;
  return {def,inherited};
}

function allowsArchiveContext(seed, fromPoint) {
  const filename=seed?.fsPath||seed||'';
  const seedKind=path.extname(filename).slice(1).toLowerCase();
  return Boolean(fromPoint?.panel)&&['sff','air','snd'].includes(String(fromPoint.kind||seedKind).toLowerCase());
}

// "Open in new window" for a source file. workbench.action.moveEditorToNewWindow moves whatever editor is active,
// and showTextDocument may reveal an editor that was already open, so the move runs only for a proven fresh native
// text tab of exactly this file: not open anywhere before, not dirty, the only tab of it, active in the active group.
// Anything else keeps every editor where it is and says why.
const SOURCE_WINDOW=Object.freeze({
  stale:'The viewer lost focus while the source was opening. Nothing was opened or moved.',
  identity:'IKEMaker could not confirm the source editor, so nothing was moved to a new window.',
  existing:'This source is already open, so it was shown in its tab. No existing editor was moved to a new window.',
  dirty:'This source has unsaved edits, so it was shown without moving it to a new window.',
  unproven:'The selected source opened, but focus changed before it could move to a new window. Nothing else was moved.',
  failed:'This VS Code could not move the source to a new window. It stayed beside.'
});
async function placeSourceWindow(vscode,filename,fromPoint) {
  const key=assetKey(filename),groups=vscode.window.tabGroups,say=message=>{void vscode.window.showInformationMessage(message);};
  const TextInput=vscode.TabInputText;
  // A native text tab of this exact file; diffs, notebooks, custom editors and webviews never count.
  const textTab=tab=>{
    const input=tab?.input;
    if(!input?.uri||input.original||input.modified)return false;
    if(typeof TextInput==='function'&&!(input instanceof TextInput))return false;
    return assetKey(input.uri.fsPath)===key;
  };
  const tabs=()=>{try{return Array.isArray(groups?.all)?groups.all.flatMap(group=>(group.tabs||[]).map(tab=>({group,tab}))):null;}catch(_){return null;}};
  const originCurrent=()=>!fromPoint?.panel||(fromPoint.panel.active===true&&fromPoint.panel.disposed!==true);
  if(!key||!originCurrent()){say(SOURCE_WINDOW.stale);return undefined;}
  const document=await vscode.workspace.openTextDocument(vscode.Uri.file(filename));
  if(!document||assetKey(document.uri?.fsPath||document.fileName)!==key){say(SOURCE_WINDOW.identity);return undefined;}
  // The opening await may have let the person move on; then nothing is shown or moved.
  if(!originCurrent()){say(SOURCE_WINDOW.stale);return undefined;}
  const before=tabs();
  if(!before){say(SOURCE_WINDOW.identity);return vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.Beside,preview:false,preserveFocus:false});}
  const open=before.filter(item=>textTab(item.tab));
  if(open.length||document.isDirty){
    // Shown where it already is; its tabs and unsaved edits stay in place.
    const at=open.find(item=>item.group.isActive)||open[0];
    say(open.length?SOURCE_WINDOW.existing:SOURCE_WINDOW.dirty);
    return vscode.window.showTextDocument(document,{viewColumn:at?.group.viewColumn??vscode.ViewColumn.Beside,preview:false,preserveFocus:false});
  }
  const known=new Set(before.map(item=>item.tab));
  const editor=await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.Beside,preview:false,preserveFocus:false});
  const proven=()=>{
    if(!editor||editor.document!==document||vscode.window.activeTextEditor!==editor||document.isClosed||document.isDirty)return false;
    const group=groups.activeTabGroup,tab=group?.activeTab,now=tabs();
    if(!group||!tab||!now||!textTab(tab)||known.has(tab))return false;
    if(Number.isInteger(editor.viewColumn)&&group.viewColumn!==editor.viewColumn)return false;
    const mine=now.filter(item=>textTab(item.tab));
    return mine.length===1&&mine[0].tab===tab;
  };
  if(!proven()){say(SOURCE_WINDOW.unproven);return editor;}
  try{await require('./toolbar_open_disposition').apply(vscode,'window');}
  catch(_){say(SOURCE_WINDOW.failed);}
  return editor;
}
async function openConnected(seed, target, reference, sourceOrigin, fromPoint, owner, navigationOptions={}) {
  const vscode=require('vscode');
  const {resolveAssigned}=require('./related_work');
  seed=seed?.fsPath||seed||'';
  const editorOrigin=navigationOptions.editorOrigin;
  const historyStart=history.origin(editorOrigin||fromPoint,sourceOrigin?.filename);
  const exactAirSff = target === 'sff' ? navigationOptions.exactAirSff : undefined;
  const exactProjectAsset = navigationOptions.origin === 'text' ? navigationOptions.exactProjectAsset : undefined;
  const standaloneSff = exactAirSff?.standalone === true;
  if (exactAirSff && ((!standaloneSff && !owner?.def) || !exactAirSff.sourceGuard())) return exactAirSff.cancelOpen();
  if (exactProjectAsset && (!owner?.def || !exactProjectAsset.sourceGuard())) return exactProjectAsset.cancelOpen();
  const viewerColumn=Number.isInteger(fromPoint?.panel?.viewColumn)&&fromPoint.panel.viewColumn>0?fromPoint.panel.viewColumn:undefined;
  // A native text editor is an exact source route.  Persisted shared-FX
  // context belongs to visual-to-visual navigation only; inheriting it here
  // can replace a character AIR/SFF with the last shared archive after a
  // cold start.
  const assetOrigin=!exactAirSff&&navigationOptions.origin!=='text'&&allowsArchiveContext(seed,fromPoint);
  if (!standaloneSff) {
    // The viewer the request came from names its own owner; nothing is looked up by filename.
    const context=assetOrigin?fromPoint.archiveContext:undefined,origin=fromPoint?.panel?fromPoint.ownerDef||context?.ownerDef:'';
    if(!owner&&origin){
      if(!fs.existsSync(origin))return vscode.window.showInformationMessage(path.basename(origin)+' is no longer available. Nothing was opened.');
      owner={def:origin,inherited:context};
    }
    owner=owner||await resolveOwner(seed,true,{allowArchiveContext:false});if(!owner?.def)return;
  }
  const def=owner?.def,inherited=assetOrigin?owner.inherited:undefined;
  const ownerDocument=(vscode.workspace.textDocuments||[]).find(document=>assetKey(document.fileName)===assetKey(def));
  const assets = standaloneSff ? { sff:exactAirSff.filename } : resolveAssigned(def,exactAirSff || exactProjectAsset ? undefined : ownerDocument?.getText?.());
  if (reference?.expression && assets.constants && fs.existsSync(assets.constants)) {
    const name = /^const\(\s*([\w.]+)\s*\)$/i.exec(reference.expression)?.[1];
    const document = vscode.workspace.textDocuments.find(doc => path.resolve(doc.fileName).toLowerCase() === path.resolve(assets.constants).toLowerCase());
    const constant = name && require('./move_constants_model').parseConstants(document ? document.getText() : fs.readFileSync(assets.constants, 'utf8')).byName.get(name.toLowerCase());
    if (constant && target === 'air' && Number.isInteger(constant.value)) reference = {...reference,expression:undefined,kind:target, group:constant.value};
  }
  if (target === 'source') {
    const textSeed = [assets.sff, assets.snd].some(f => f && assetKey(f) === assetKey(seed)) ? '' : seed;
    const files = [...new Set([textSeed, assets.def, assets.air, ...assets.code].filter(f => f && fs.existsSync(f)))];
    const root = path.dirname(def), ordered = [...new Set([def, ...files].map(filename => path.resolve(filename)))];
    const context={type:'character',key:path.resolve(root),label:path.basename(root),root:path.resolve(root),ownerDef:path.resolve(def),files:ordered};
    if(['beside','window'].includes(navigationOptions.disposition)){
      const preferred=ordered.find(filename=>path.resolve(filename).toLowerCase()===path.resolve(seed).toLowerCase())||def;
      // New window moves only a proven fresh native editor of exactly this file; Beside is unchanged.
      if(navigationOptions.disposition==='window')return placeSourceWindow(vscode,preferred,fromPoint);
      const document=await vscode.workspace.openTextDocument(vscode.Uri.file(preferred));
      return vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.Beside,preview:false,preserveFocus:false});
    }
    const preferred=ordered.find(filename=>path.resolve(filename).toLowerCase()===path.resolve(seed).toLowerCase())||def;
    const document=await vscode.workspace.openTextDocument(vscode.Uri.file(preferred));
    if(fromPoint?.panel){
      try{
        require('./air_viewer').captureSourceReturnForPanel?.(fromPoint.panel,preferred);
        const attachment=await vscode.commands.executeCommand('ikemen.textToolbar.resumeFromVisualViewer',{files:ordered,selectedFile:preferred,preserveConnected:true,transitionPanel:fromPoint.panel,context});
        if(attachment?.aborted===true)return false;
        if(attachment?.attached===true){
          const visible=(vscode.window.visibleTextEditors||[]).find(editor=>assetKey(editor.document?.fileName)===assetKey(preferred)),editor=visible||((vscode.window.activeTextEditor&&assetKey(vscode.window.activeTextEditor.document?.fileName)===assetKey(preferred))?vscode.window.activeTextEditor:null);
          const nativeColumn=Number.isInteger(attachment.nativeColumn)&&attachment.nativeColumn>0?attachment.nativeColumn:editor?.viewColumn||vscode.ViewColumn.Active;
          return require('./native_source_focus').showNativeSource(vscode,document,{viewColumn:nativeColumn,preview:false});
        }
      }catch(error){
        void vscode.window.showErrorMessage('Could not create the Text Editor header: '+(error?.message||String(error)));
        return false;
      }
      void vscode.window.showErrorMessage('The Text Editor header could not be attached. Please reopen Text Editor from the viewer.');
      return false;
    }
    const visible=(vscode.window.visibleTextEditors||[]).find(editor=>assetKey(editor.document?.fileName)===assetKey(preferred));
    return vscode.window.showTextDocument(document,{viewColumn:visible?.viewColumn||vscode.ViewColumn?.Beside,preview:false,preserveFocus:false});
  }
  const exactTextAsset=navigationOptions.origin==='text' && assets[target] && assetKey(seed)===assetKey(assets[target])?path.resolve(seed):'';
  let filename = exactTextAsset||(inherited?inherited.record[target]:assets[target]),chosenContext=inherited||null;
  if (reference?.prefix && reference.prefix.toLowerCase() !== 's' || reference?.expression) {
    const registry=archiveRegistry(def),combined=String(reference.prefix||'')+String(reference.group??'');
    const matched=registry.candidates.map(item=>item.prefix).sort((a,b)=>b.length-a.length).find(prefix=>combined.toLowerCase().startsWith(prefix)&&/^-?\d+$/.test(combined.slice(prefix.length)));
    if(matched)reference={...reference,prefix:matched,group:Number(combined.slice(matched.length))};
    const resolved=require('./viewer_archive_registry').resolveReference(registry,reference.prefix,target);
    let record=resolved.candidates.length===1?resolved.candidates[0]:null;
    if(resolved.candidates.length>1){const choice=await vscode.window.showQuickPick(resolved.candidates.map(item=>({label:path.basename(item[target]),description:item[target],detail:item.source,record:item})),{title:'Choose archive for duplicate prefix '+resolved.prefix,matchOnDescription:true});if(!choice)return;record=choice.record;}
    if(record&&!reference.expression){filename=record[target];chosenContext={ownerDef:def,prefix:resolved.prefix,record};}
    else {
      const picked = await vscode.window.showOpenDialog({ title: `Unresolved ${reference.expression || reference.prefix + reference.group}: choose ${target.toUpperCase()} archive`, filters: { [target.toUpperCase()]: [target] }, canSelectMany: false });
      if (!picked?.length) return;
      filename = picked[0].fsPath;chosenContext={ownerDef:def,prefix:reference.prefix||'manual',record:{[target]:filename,source:'Archive selected manually'}};
    }
  }
  // Without this file the character still has a way on: Home at the matching entry, with its New and Open.
  if ((!filename || !fs.existsSync(filename)) && !reference && !chosenContext && !exactAirSff && !exactProjectAsset)
    return require('./header_landing').open(vscode,target,`${path.basename(def)} has no available ${target.toUpperCase()}.`);
  if (!filename || !fs.existsSync(filename)) return vscode.window.showInformationMessage(`No available ${target.toUpperCase()} is assigned to ${chosenContext?'shared prefix '+chosenContext.prefix:'this character'}.`);
  if (exactAirSff) {
    const { identity } = require('./viewer_character_owner_choice');
    if (!exactAirSff.sourceGuard() || identity(filename) !== identity(exactAirSff.filename)) return exactAirSff.cancelOpen();
  }
  if (exactProjectAsset) {
    const { identity } = require('./viewer_character_owner_choice');
    if (!exactProjectAsset.sourceGuard() || identity(filename) !== identity(exactProjectAsset.filename)) return exactProjectAsset.cancelOpen();
  }
  let sffFingerprint;
  if (Number.isInteger(reference?.group)) {
    let found = false;
    if (target === 'air') {
      const document = vscode.workspace.textDocuments.find(doc => path.resolve(doc.fileName).toLowerCase() === path.resolve(filename).toLowerCase());
      found = require('./air_preview_model').parseAir(document ? document.getText() : fs.readFileSync(filename, 'utf8')).some(action => action.number === reference.group);
    } else if (target === 'snd') found = require('./snd_reader').readSnd(filename).entries.some(entry => entry.group === reference.group && entry.index === reference.number);
    else if (target === 'sff') {
      const archive = require('./sff_reader').readSff(filename);
      found = archive.sprites.some(sprite => sprite.group === reference.group && sprite.number === reference.number);
      if (exactAirSff) sffFingerprint = require('./mutation_safety').hash(archive.buffer);
    }
    if (!found) return vscode.window.showInformationMessage(`${target.toUpperCase()} reference ${reference.group}${reference.number === undefined ? '' : ',' + reference.number} was not found in ${path.basename(filename)}.`);
  }
  const origin=sourceOrigin||origins.get(assetKey(seed));
  if(origin)rememberSource(filename,origin);
  let opened;
  if (target==='sff' && (reference?.paletteReturnContext || exactAirSff)) {
    sffFingerprint ??= require('./mutation_safety').hash(fs.readFileSync(filename));
    if (reference?.paletteReturnContext) reference = {...reference,paletteReturnContext:{...reference.paletteReturnContext,sffPath:path.resolve(filename),sffByteHash:sffFingerprint}};
  }
  if (target === 'air') opened=await require('./air_viewer').openAirPreview(vscode.Uri.file(filename), { preserveFocus: false, action: reference?.group, frameIndex: reference?.frameIndex, viewerColumn, ownerDef:def,
    ...(exactProjectAsset ? { sourceReturnGuard:exactProjectAsset.sourceGuard, keepTextHeader:true, assetOpenMode:'new', reuseOpenAsset:true } : {}) });
  if (target === 'air' && exactProjectAsset && !opened && !exactProjectAsset.sourceGuard()) return exactProjectAsset.cancelOpen();
  const command = { sff: 'sff.openViewer', snd: 'snd.openViewer' }[target];
  if (command) {
    // SFF takes session ownership fourth; SND reserves fourth for exact sound authority.
    const args = [vscode.Uri.file(filename), viewerColumn, reference];
    if (target === 'snd') args.push(undefined);
    const sffOptions = exactAirSff
      ? { ownerDef:def, sourceFingerprint:sffFingerprint, sourceGuard:exactAirSff.sourceGuard, cancelSourceNavigation:exactAirSff.cancelOpen,
          ...(exactAirSff.headerPlacement ? { headerPlacement:exactAirSff.headerPlacement, keepTextHeader:true, assetOpenMode:'new' } : {}) }
      : { ownerDef:def };
    if (exactProjectAsset) {
      Object.assign(sffOptions,{ keepTextHeader:true, assetOpenMode:'new', reuseOpenAsset:true, preserveFocus:false });
      if (target === 'sff') Object.assign(sffOptions,{sourceFingerprint:exactProjectAsset.sourceFingerprint,
        sourceGuard:exactProjectAsset.sourceGuard,cancelSourceNavigation:exactProjectAsset.cancelOpen});
      if (target === 'snd') Object.assign(sffOptions,{reuseOpenAsset:false,airDestination:{current:exactProjectAsset.sourceGuard}});
    }
    if (standaloneSff) Object.assign(sffOptions, { assetOpenMode:'new', skipOwnerSelection:true });
    args.push(sffOptions);
    opened=await vscode.commands.executeCommand(command, ...args);
  }
  if(opened){
    const panel=opened.panel||opened;
    bindContext(panel,filename,chosenContext);
    await rememberArchive(filename,chosenContext);
    if(!navigationOptions.headerSwitch){
      const destination=viewerPoint(filename,target,reference,panel,{ownerDef:def,context:chosenContext});
      if(!editorOrigin)history.transition(fromPoint||(sourceOrigin?{...sourceOrigin,kind:'source'}:null),destination,historyStart);
      else if(matchesEditor(editorOrigin,true)&&sameOwner(editorOrigin,destination)&&
              history.owns(historyStart,panel)&&panelServes(panel,destination,def,chosenContext))
        history.transition(editorOrigin,destination,historyStart);
    }
  }
  return opened;
}

function registerViewerNavigation(context) {
  require('./viewer_toolbar').configure(context);
  archiveContextStore=require('./viewer_archive_context').createStore(context.workspaceState,(def,prefix,kind)=>require('./viewer_archive_registry').resolveReference(archiveRegistry(def),prefix,kind).candidates);
  const vscode = require('vscode');
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.viewer.back',()=>travelHistory(-1)));
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.viewer.forward',()=>travelHistory(1)));
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.viewer.openReference', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const reference = referenceAt(editor.document.getText(), editor.selection.active.line);
    if (!reference) return vscode.window.showInformationMessage('Place the cursor on an animation, sprite, or sound assignment.');
    const at=editor.selection.active;
    return openConnected(editor.document.fileName, reference.kind, reference,{filename:editor.document.fileName,line:at.line,character:at.character,viewColumn:editor.viewColumn,text:editor.document.lineAt(at.line).text});
  }));
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.air.openSelectedAnimationReference', () => openSelectedAnimationReference({ vscode })));
}

module.exports = { placeSourceWindow, SOURCE_WINDOW, switchAsset, openNavigator, registerHistoryPanel, sourceHistoryPoint, registerEditorHistory, editorHistoryPoint, refreshEditorHistory, resetSourcePanel:panel=>sourcePanels.delete(panel), openPresetPoint, openHistoryPoint, resolveOwner, allowsArchiveContext, fitSprite, referenceAt, associatedDefs, selectedAnimationContext, selectionOffsets, openSelectedAnimationReference, openConnected, registerViewerNavigation, locateOrigin, rememberSource, registerSourcePanel, backToSource, currentPoint, travelHistory, recentHistory, jumpHistory, acknowledgeRestore, archiveRegistry, openReferenceSource, openViewerSource, archiveContext, browserPoint, openAdvancedCreator, openSpriteBrowser, focusBrowserViewer };
