'use strict';

const fs=require('fs'),path=require('path'),crypto=require('crypto'),vscode=require('vscode');
const { createAssetTransferMode }=require('./sff_transfer_mode');
const { airTransferSelectionItems,analyzeAirTransfer }=require('./air_transfer_model');
const { resolveAirTransfer }=require('./air_transfer_resolution');
const { applyAirTransferPlan }=require('./air_transfer_apply');
const { actionSourceRanges,parseAir }=require('./air_preview_model');
const { readSff,spriteDataUri }=require('./sff_reader');
let host=null;
const sha=value=>crypto.createHash('sha256').update(String(value),'utf8').digest('hex').toUpperCase();
const bytesSha=value=>crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
function assertSffReceiptEvidence(evidence,sourceSff,destinationSff){if(!evidence||!sourceSff||!destinationSff)throw new Error('The finalized SFF Transfer receipt is unavailable. Review the sprite handoff again.');for(const [role,filename]of [['source',sourceSff],['destination',destinationSff]]){const expected=evidence[role];if(!expected||canonical(filename)!==canonical(expected.fileIdentity)||!fs.existsSync(filename)||bytesSha(fs.readFileSync(filename))!==expected.fingerprint?.toUpperCase())throw new Error(`The ${role} SFF changed after its finalized Transfer receipt. No AIR was changed; review the sprite handoff again.`);}return true;}
const canonical=value=>process.platform==='win32'?path.resolve(value).toLocaleLowerCase('en-US'):path.resolve(value);
function liveDocument(filename){return(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&canonical(item.fileName)===canonical(filename));}
function textOf(filename){const document=liveDocument(filename);return document?document.getText():fs.readFileSync(filename,'utf8');}
function endpoint(filename,label){const exact=path.resolve(filename);return{kind:'air',entityIdentity:`air-file:${canonical(exact)}`,fileIdentity:exact,fingerprint:sha(textOf(exact)),label:label||path.basename(exact)};}
function exactDrag(snapshot,sourceHandleId,authority){if(!authority||authority.schema!=='ikemaker.air-transfer-drag'||authority.sessionId!==snapshot.session.sessionId||authority.generation!==snapshot.session.generation||authority.sourceHandleId!==sourceHandleId||authority.sourceFingerprint!==snapshot.session.source.fingerprint||!Array.isArray(authority.physicalIndices)||!authority.physicalIndices.length||authority.physicalIndices.length>512)throw new Error('The AIR Transfer drag authority is stale or malformed.');return authority.physicalIndices;}
function exactBoundary(text,boundary){const rows=actionSourceRanges(text),physical=Number(boundary?.targetPhysicalIndex),row=rows[physical],position=Number(boundary?.position);if(boundary?.kind!=='between-actions'||boundary.destinationFingerprint!==sha(text)||!row||boundary.targetId!==`action:${row.number}@${physical}`||![physical,physical+1].includes(position))throw new Error('The AIR Transfer insertion boundary is stale or invalid.');return{kind:'between-actions',targetPhysicalIndex:physical,targetId:boundary.targetId,position};}
async function identityDecision(item,queued){
 let decision;
 if(queued){
  const target=Number(queued.id);
  const identity=queued.outcome==='skip'?'skip':queued.outcome==='replace'?'replace-existing':target===item.actionNumber?'preserve-action':'manual-action';
  decision={id:item.id,identity,copyDependency:'preserve-copy'};
  if(target!==item.actionNumber)decision.manualAction=target;
  if(queued.outcome==='replace')decision.destinationPhysicalIndex=queued.destinationPhysicalIndex;
 }else{const choices=item.destinationConflict.choices.map(action=>({label:action==='preserve-action'?'Keep Action '+item.actionNumber:action==='add-next-free'?'Use next free Action ID':action==='replace-existing'?'Replace an exact Destination occurrence':action==='manual-action'?'Choose Action ID…':'Skip this action',action})),picked=await vscode.window.showQuickPick(choices,{title:`AIR Transfer · Action ${item.actionNumber}`,placeHolder:'Resolve the Destination Action ID explicitly'});if(!picked)return null;decision={id:item.id,identity:picked.action,copyDependency:'preserve-copy'};if(picked.action==='manual-action'){const value=await vscode.window.showInputBox({title:'Destination Action ID',value:String(item.actionNumber),validateInput:value=>/^\d+$/.test(value)?undefined:'Enter a non-negative whole Action ID.'});if(value===undefined)return null;decision.manualAction=Number(value)}if(picked.action==='replace-existing'){const occurrence=await vscode.window.showQuickPick(item.destinationConflict.physicalIndices.map(index=>({label:`Physical action ${index}`,index})),{title:`Replace which exact Action ${item.actionNumber} occurrence?`});if(!occurrence)return null;decision.destinationPhysicalIndex=occurrence.index}}if(item.copyDependency&&decision.identity!=='skip'){const copy=await vscode.window.showQuickPick([{label:'Materialize frames (Recommended)',description:'Copy the resolved frame data so no Copy Action dependency remains.',value:'materialize-copy'},{label:'Include exact Copy Action targets',description:'Copy and remap the complete reviewed target chain.',value:'include-copy-targets'},{label:'Skip this action',value:'skip'}],{title:`Action ${item.actionNumber} uses Copy Action ${item.copyDependency.targetNumber}`});if(!copy)return null;if(copy.value==='skip')decision.identity='skip';else decision.copyDependency=copy.value}return decision;}
function buildAirTransferReceipt(plan,review){if(plan?.status!=='ready'||!review||review.analysisIdentity!==plan.analysisIdentity)throw new Error('AIR Transfer receipt requires the exact ready review and plan.');const ranges=actionSourceRanges(plan.outputText),sources=new Map([...review.items,...review.copyClosureItems].map(item=>[item.id,item])),details=[],mappings=[];for(const outcome of plan.outcomes){const status=outcome.status,destinationId=outcome.destinationAction===null?undefined:`action:${outcome.destinationAction}@${outcome.destinationPhysicalIndex}`;details.push({id:outcome.id,status,destinationId,message:status});if(status==='added'||status==='replaced'){const target=ranges[outcome.destinationPhysicalIndex],source=sources.get(outcome.id);if(!target||target.number!==outcome.destinationAction||!source)throw new Error(`The reviewed Destination mapping for ${outcome.id} could not be proven before Apply.`);mappings.push({sourceId:outcome.id,sourceContentFingerprint:source.contentFingerprint,destinationId,destinationContentFingerprint:sha(target.text)})}}return{details,mappings}}
class AirTransferHost{
 constructor(compact=false){this.compact=compact;this.handles=new Map();this.plans=new Map();this.sffContinuations=new Map();this.sffReceipts=new Map();this.opening=null;this.mode=createAssetTransferMode('air',{captureNormalContext:async()=>this.opening?.normalContext,resolveEndpoint:c=>this.resolve(c),revalidateEndpoint:e=>endpoint(e.fileIdentity,e.label),openPinnedEndpoint:(e,o)=>this.openPinned(e,o),closePinnedEndpoints:h=>this.closePinned(h),guardClose:handles=>require('./viewer_close').prepare(handles.map(handle=>this.handles.get(handle.id)?.session?.panel).filter(Boolean),vscode),restoreNormalContext:async c=>{if(!c?.filename)return false;return Boolean(await require('./air_viewer').openAirPreview(vscode.Uri.file(c.filename),{viewerColumn:c.column}))},updateEndpointRoles:(changes,c)=>this.updateRoles(changes,c),buildReview:input=>this.buildReview(input),continueAssembly:async()=>({status:'not-applicable'})});}
 async resolve(candidate){if(candidate?.kind==='air'&&candidate.fileIdentity)return endpoint(candidate.fileIdentity,candidate.label);throw new Error('Choose an exact AIR file endpoint.');}
 async choose(role,exclude){const picked=await vscode.window.showOpenDialog({title:`AIR Transfer — choose ${role}`,canSelectMany:false,filters:{'AIR animations':['air']}});if(!picked?.[0])return null;if(canonical(picked[0].fsPath)===canonical(exclude))throw new Error('Source and Destination must be different AIR files.');return endpoint(picked[0].fsPath);}
 async open(uri,sourceOwner){
  const filename=uri?.fsPath;
  if(!filename||!fs.existsSync(filename))return vscode.window.showInformationMessage('Open an AIR viewer before starting AIR Transfer.');
  if(this.opening)throw new Error('A pinned AIR Transfer is already opening.');
  const opening={sessionId:crypto.randomUUID(),normalContext:{filename,column:vscode.window.tabGroups?.activeTabGroup?.viewColumn||vscode.ViewColumn.One},sourceOwner};
  this.opening=opening;
  try{
   sourceOwner?.(filename);
   const destination=await this.choose('Destination',filename);
   if(!destination)return null;
   sourceOwner?.(filename);
   return await this.mode.open({source:endpoint(filename),destination,sessionId:opening.sessionId});
  }finally{this.opening=null}
 }

 async quickTransfer(uri){
  const current=this.mode.snapshot();
  if(current.active){
   if(uri?.fsPath&&![current.session.source,current.session.destination].some(e=>canonical(e.fileIdentity)===canonical(uri.fsPath)))throw new Error('Finish the active AIR transfer before opening a different pair.');
   return this.pickQuickRows();
  }
  let destination=uri?.fsPath;
  if(!destination||path.extname(destination).toLowerCase()!=='.air'){
   const files=await vscode.window.showOpenDialog({title:'Quick Transfer — choose destination AIR',canSelectMany:false,filters:{Animations:['air']}});
   destination=files?.[0]?.fsPath;
  }
  if(!destination)return;
  const source=await this.choose('Source',destination);
  if(!source)return;
  const quick=new AirTransferHost(true);
  quick.sffContinuations=this.sffContinuations;
  quick.sffReceipts=this.sffReceipts;
  await quick.mode.open({source,destination:endpoint(destination),sessionId:crypto.randomUUID()});
  return quick.pickQuickRows();
 }
 async pickQuickRows(){
  const snapshot=this.mode.snapshot(),source=snapshot.session.source,destination=snapshot.session.destination;
  const text=textOf(source.fileIdentity),target=textOf(destination.fileIdentity);
  if(sha(text)!==source.fingerprint||sha(target)!==destination.fingerprint)throw new Error('An AIR changed. Reopen Quick Transfer to review the current actions.');
  const describe=(range,physicalIndex)=>{
   const comment=range.text.split(/\r?\n/,1)[0].split(';').slice(1).join(';').trim();
   return {identity:String(range.number),label:'Action '+range.number+(comment?' — '+comment:''),description:'Archive position '+(physicalIndex+1),physicalIndex};
  };
  const owner=this.sourceHandle().session;
  let archive=owner.archive,actions,byKey;
  const getPreview=owner.sffPath?row=>{
   if(!archive)archive=readSff(owner.sffPath);
   if(!byKey)byKey=new Map(archive.sprites.map(sprite=>[sprite.group+','+sprite.number,sprite]));
   if(!actions)actions=parseAir(text);
   const frames=actions[row.physicalIndex]?.frames||[];
   for(const frame of frames){
    if(frame.group===-1||frame.index===-1)continue;
    const sprite=byKey.get(frame.group+','+frame.index);
    if(sprite&&sprite.width*sprite.height<=4*1024*1024)return spriteDataUri(archive,sprite);
   }
  }:undefined;
  const result=await require('./quick_transfer_picker').pickTransferRows({kind:'air',spriteImport:true,source:source.fileIdentity,destination:destination.fileIdentity,getPreview,rows:actionSourceRanges(text).map(describe),allowTargetId:true,allowConflictPolicy:true,maxSelection:512});
  const picked=result?.rows||result,importSprites=result?.importSprites===true;
  if(!picked?.length)return;
  const queued=await require('./air_snd_quick_identities').queuedIdentities('air',picked,actionSourceRanges(target).map(row=>row.number),vscode.window);
  if(!queued)return;
  const fresh=this.mode.snapshot();
  if(!fresh.active||fresh.session.sessionId!==snapshot.session.sessionId||fresh.session.generation!==snapshot.session.generation||sha(textOf(source.fileIdentity))!==source.fingerprint||sha(textOf(destination.fileIdentity))!==destination.fingerprint)throw new Error('The AIR transfer changed while its queue was open. Reopen Quick Transfer.');
  const selected=picked.filter(row=>queued.get(row.physicalIndex)?.outcome!=='skip');
  if(!selected.length)return vscode.window.showInformationMessage('All queued actions were skipped.');
  const selection=airTransferSelectionItems(text,selected.map(row=>row.physicalIndex));
  this.mode.setSelection('source',selection,snapshot.handles.source.id);
  if(importSprites){
    for(const [role,handle] of [['source',this.sourceHandle()],['destination',this.destinationHandle()]]){
      if(handle.session.sffPath&&fs.existsSync(handle.session.sffPath))continue;
      const files=await vscode.window.showOpenDialog({title:'Import sprites — choose '+role+' SFF',canSelectMany:false,filters:{Sprites:['sff']}});
      if(!files?.length)return;
      handle.session.sffPath=files[0].fsPath;
    }
  }
  return this.copy(queued,importSprites);
 }
 async openPinned(exact,options){
  if(this.compact){
   const id=crypto.randomUUID(),filename=exact.fileIdentity;
   const files=require('./air_viewer').resolveAirCharacterFiles(filename);
   const session={sffPath:files?.sffPath||''};
   this.handles.set(id,{id,role:options.role,session,filename});
   return {id,role:options.role,endpointIdentity:exact.identity};
  }
  let handleId='';
  const callbacks={selectionChanged:(numbers)=>this.viewerSelection(options.role,handleId,numbers),copy:numbers=>this.copyFromViewer(options.role,handleId,numbers),browser:()=>this.openBrowser(options.role),change:role=>this.change(role),swap:()=>this.swap(),exit:()=>this.exit(),closed:id=>{if(id)this.handles.delete(id);options.callbacks.closed(id)}};
  const opening=this.opening;
  const sourceOwner=options.role==='source'&&opening?.sessionId===options.sessionId&&canonical(exact.fileIdentity)===canonical(opening.normalContext.filename)?opening.sourceOwner:null;
  const session=await require('./air_viewer').openAirTransferEndpoint(exact.fileIdentity,{sessionId:options.sessionId,role:options.role,callbacks,sourceOwner});
  if(!session)throw new Error(`The ${options.role} AIR viewer did not open.`);
  handleId=`${options.sessionId}:${options.role}:${crypto.randomBytes(8).toString('hex')}`;
  require('./air_viewer').bindAirTransferHandle(session,handleId);
  const handle={id:handleId,role:options.role,session,filename:exact.fileIdentity,sessionId:options.sessionId,callbacks};
  this.handles.set(handleId,handle);
  return{id:handleId,endpointIdentity:exact.identity,role:options.role};
 }
 async closePinned(refs){const ids=new Set(refs.map(ref=>this.handles.get(ref.id)?.sessionId).filter(Boolean));for(const id of ids)require('./air_transfer_browser').closeSession(id);for(const ref of refs){const handle=this.handles.get(ref.id);this.handles.delete(ref.id);try{handle?.session?.panel?.dispose?.()}catch(_){}}}
 async updateRoles(changes,context){const prepared=changes.map(change=>({change,handle:this.handles.get(change.handle.id)}));if(prepared.some(item=>!item.handle||item.handle.sessionId!==context.sessionId))throw new Error('A pinned AIR endpoint changed before Swap Sides.');const viewer=require('./air_viewer'),applied=[];try{require('./air_transfer_browser').closeSession(context.sessionId);for(const item of prepared){const prior=item.handle.role;if(!viewer.updateAirTransferRole(item.handle.session,item.change.role,context.sessionId))throw new Error('A pinned AIR endpoint role could not be updated.');applied.push({handle:item.handle,prior});}for(const item of prepared)item.handle.role=item.change.role}catch(error){for(const item of applied.reverse())viewer.updateAirTransferRole(item.handle.session,item.prior,context.sessionId);throw error}}
 async resolveSffMappings(review){const source=this.sourceHandle(),destination=this.destinationHandle(),sourceSff=source?.session?.sffPath,destinationSff=destination?.session?.sffPath;if(!sourceSff||!destinationSff)throw new Error('Animation with sprites requires connected Source and Destination SFF files.');const accepted=this.sffReceipts.get(review.analysisIdentity);if(accepted){assertSffReceiptEvidence(accepted.evidence,sourceSff,destinationSff);return accepted.spriteMappings}const sffHost=require('./sff_transfer_host').currentSffTransferHost?.(),snapshot=sffHost?.mode?.snapshot?.(),continuation=this.sffContinuations.get(review.analysisIdentity),adapter=require('./air_transfer_sff_adapter');if(continuation&&snapshot?.session?.result){const receipt=adapter.acceptFinalizedSffTransfer({continuation,sffSession:snapshot.session});const accepted={spriteMappings:receipt.spriteMappings,evidence:Object.freeze({source:continuation.sourceEndpoint,destination:receipt.destinationEndpoint})};assertSffReceiptEvidence(accepted.evidence,sourceSff,destinationSff);this.sffReceipts.set(review.analysisIdentity,Object.freeze(accepted));this.sffContinuations.delete(review.analysisIdentity);return receipt.spriteMappings}const endpointsMatch=snapshot?.active&&canonical(snapshot.session.source.fileIdentity)===canonical(sourceSff)&&canonical(snapshot.session.destination.fileIdentity)===canonical(destinationSff);if(endpointsMatch&&snapshot.session.pendingReview?.status==='ready'){const next=adapter.createAirTransferSffContinuation({airReview:review,sffSession:snapshot.session});this.sffContinuations.set(review.analysisIdentity,next);const answer=await vscode.window.showWarningMessage('The exact SFF Transfer selection is ready. Complete its reviewed Advanced Assembly, then retry this AIR transfer to accept the finalized sprite mappings.',{modal:true,detail:'AIR will not change until the SFF result is finalized and its exact receipt is accepted.'},'Continue SFF Transfer');if(answer==='Continue SFF Transfer')await sffHost.continueInAssembly();return null}const answer=await vscode.window.showWarningMessage('Animation with sprites needs a reviewed SFF Transfer for the exact referenced sprite occurrences.',{modal:true,detail:`Source SFF: ${sourceSff}\nDestination SFF: ${destinationSff}\n\nOpen SFF Transfer, select every referenced physical sprite occurrence, stage its review, then retry this AIR transfer. No AIR was changed.`},'Open SFF Transfer');if(answer==='Open SFF Transfer')await vscode.commands.executeCommand('sff.openTransferMode',vscode.Uri.file(sourceSff));return null}
 sourceHandle(){const snapshot=this.mode.snapshot(),ref=snapshot.handles?.source;return ref&&this.handles.get(ref.id)}destinationHandle(){const snapshot=this.mode.snapshot(),ref=snapshot.handles?.destination;return ref&&this.handles.get(ref.id)}
 selectionFromNumbers(handle,numbers){const text=textOf(handle.filename),rows=actionSourceRanges(text),indices=[];for(const number of [...new Set(numbers.map(Number))]){const matches=rows.map((row,index)=>({row,index})).filter(item=>item.row.number===number);if(matches.length!==1)throw new Error(`Action ${number} is duplicated. Use Open Lists to choose exact physical occurrences.`);indices.push(matches[0].index)}return airTransferSelectionItems(text,indices)}
 viewerSelection(role,handleId,numbers){const handle=this.handles.get(handleId);if(!handle||handle.role!==role)return null;try{return this.mode.setSelection(role,this.selectionFromNumbers(handle,numbers),handleId)}catch{return null}}
 async copyFromViewer(role,handleId,numbers){try{const handle=this.handles.get(handleId);if(role!=='source'||!handle)throw new Error('Copy Selected is available only from the Source.');this.mode.setSelection('source',this.selectionFromNumbers(handle,numbers),handleId);return await this.copy()}catch(error){return vscode.window.showErrorMessage(`AIR Transfer: ${error.message}`)}}
 async buildReview({session,request},queued,importSprites){const sourceText=textOf(session.source.fileIdentity),destinationText=textOf(session.destination.fileIdentity),mode=queued?{value:importSprites?'animation-with-sprites':'animation-only'}:await vscode.window.showQuickPick([{label:'Animation only',description:'Copy AIR actions; keep sprite group/index references unchanged.',value:'animation-only'},{label:'Animation with sprites',description:'Require a finalized reviewed SFF Transfer receipt before AIR Apply.',value:'animation-with-sprites'}],{title:'AIR Transfer dependencies'});if(!mode)return null;const sourceHandle=this.sourceHandle(),destinationHandle=this.destinationHandle(),sourceSff=mode.value==='animation-with-sprites'&&(this.compact||importSprites)&&sourceHandle?.session?.sffPath?readSff(sourceHandle.session.sffPath):sourceHandle?.session?.archive,destinationSff=mode.value==='animation-with-sprites'&&(this.compact||importSprites)&&destinationHandle?.session?.sffPath?readSff(destinationHandle.session.sffPath):destinationHandle?.session?.archive,review=analyzeAirTransfer({sourceText,destinationText,selection:request.selection,dependencyMode:mode.value,sourceSff,destinationSff});let spriteMappings=[],spriteImport=null;if(importSprites&&review.spriteDependencies.length){
    spriteImport=require('./air_quick_sprite_import').planImport(review,sourceSff,destinationSff);
    spriteMappings=spriteImport.mappings;
  }else if(review.includeSprites&&review.spriteDependencies.length){spriteMappings=await this.resolveSffMappings(review);if(!spriteMappings)return{status:'blocked',reviewFingerprint:review.analysisIdentity,summary:'Complete the exact reviewed SFF Transfer continuation, then retry.'}}const decisions=[];for(const item of review.items){const decision=await identityDecision(item,queued?.get(item.physicalIndex));if(!decision)return null;decisions.push(decision)}for(const closure of review.copyClosureItems){if(decisions.some(item=>item.id===closure.id))continue;const existing=review.items.find(item=>item.id===closure.id);if(existing)continue;const conflict={...closure,destinationConflict:{choices:['preserve-action','add-next-free','manual-action','skip'],physicalIndices:[]}};const decision=await identityDecision(conflict);if(!decision)return null;decisions.push(decision)}const placement=request.boundary?exactBoundary(destinationText,{kind:'between-actions',destinationFingerprint:request.destinationFingerprint,targetPhysicalIndex:Number(String(request.boundary.id).split('@').pop()),targetId:request.boundary.id,position:request.boundary.position}):null,plan=resolveAirTransfer({review,sourceText,destinationText,decisions,spriteMappings,placement,...(queued?{queueOrder:true}:{})});if(plan.status!=='ready'){await vscode.window.showWarningMessage(`AIR Transfer is blocked: ${plan.unresolved.join(' ')}`);return{status:'blocked',reviewFingerprint:review.analysisIdentity,summary:plan.unresolved.join(' ')}}this.plans.set(request.requestIdentity,{plan,sourceText,review,decisions,spriteMappings,spriteImport,sffEvidence:spriteImport?.evidence||this.sffReceipts.get(review.analysisIdentity)?.evidence||null});return{status:'ready',reviewFingerprint:plan.planIdentity,summary:`${plan.outcomes.filter(item=>item.status!=='skipped').length} action(s) reviewed; no file has been saved.`}}
 async copy(queued,importSprites){try{const reviewed=await this.mode.reviewSelection('copy-selected',{},queued?input=>this.buildReview(input,queued,importSprites):undefined);if(reviewed.status!=='ready')return reviewed;return await this.apply(reviewed.request)}catch(error){await vscode.window.showErrorMessage(`AIR Transfer: ${error.message}`);return null}}
 async insert(role,handleId,boundary){try{if(role!=='destination'||this.destinationHandle()?.id!==handleId)throw new Error('The pinned destination changed.');const exact=exactBoundary(textOf(this.destinationHandle().filename),boundary),reviewed=await this.mode.reviewSelection('copy-selected',{boundary:{kind:'between-actions',id:exact.targetId,position:exact.position}});if(reviewed.status!=='ready')return reviewed;return await this.apply(reviewed.request)}catch(error){await vscode.window.showErrorMessage('AIR Transfer insertion: '+error.message);return null}}
 async drop(role,handleId,authority,boundary){try{if(role!=='destination')throw new Error('Drops are accepted only by the Destination.');const snapshot=this.mode.snapshot(),source=this.sourceHandle(),destination=this.handles.get(handleId);if(!source||!destination)throw new Error('A pinned endpoint closed.');const indices=exactDrag(snapshot,source.id,authority),selection=airTransferSelectionItems(textOf(source.filename),indices),exact=exactBoundary(textOf(destination.filename),boundary);this.mode.setSelection('source',selection,source.id);const requestBoundary={kind:'between-actions',id:exact.targetId,position:exact.position},reviewed=await this.mode.reviewSelection('drag-drop',{boundary:requestBoundary});if(reviewed.status!=='ready')return reviewed;return await this.apply(reviewed.request)}catch(error){await vscode.window.showErrorMessage(`AIR Transfer drop: ${error.message}`);return null}}
 validateApplyContext(stored,request){const snapshot=this.mode.snapshot(),source=this.sourceHandle(),destination=this.destinationHandle();if(!snapshot.active||snapshot.session.pendingReview?.request?.requestIdentity!==request.requestIdentity||!source||!destination||canonical(source.filename)!==canonical(snapshot.session.source.fileIdentity)||canonical(destination.filename)!==canonical(snapshot.session.destination.fileIdentity))throw new Error('The AIR Transfer endpoints or reviewed request changed. Review the selection again.');if(sha(textOf(source.filename))!==stored.plan.sourceFingerprint||sha(textOf(destination.filename))!==stored.plan.destinationFingerprint)throw new Error('The reviewed AIR source or destination changed. No AIR was changed.');if(stored.review.includeSprites&&stored.review.spriteDependencies.length)assertSffReceiptEvidence(stored.sffEvidence,source.session?.sffPath,destination.session?.sffPath);return{source,destination};}
 async apply(request){const stored=this.plans.get(request.requestIdentity);if(!stored)throw new Error('The reviewed AIR Transfer plan expired. Review the selection again.');this.validateApplyContext(stored,request);if(stored.spriteImport?.resolution)require('./air_quick_sprite_import').assertImportTarget(readSff(stored.spriteImport.destination.filename));const answer=await vscode.window.showWarningMessage('Apply the reviewed AIR Transfer to the open Destination editor?',{modal:true,detail:(request.boundary?'Insert '+(request.boundary.position===Number(String(request.boundary.id).split('@').pop())?'before':'after')+' destination '+request.boundary.id+'.\n':'')+(stored.spriteImport?.resolution?
    'Write '+stored.spriteMappings.length+' referenced sprite(s) and their palettes to '+stored.spriteImport.destination.filename+', then apply the animation as one unsaved AIR edit. Undo or discard of the AIR edit keeps the saved sprites.\n'+require('./air_quick_sprite_import').paletteReview(stored.spriteImport)+'\n'+stored.spriteMappings.filter(m=>m.sourceId!==m.destinationGroup+','+m.destinationIndex).slice(0,12).map(m=>m.sourceId+' → '+m.destinationGroup+','+m.destinationIndex).join(' · '):
    'This creates one VS Code Undo step. It does not save the AIR file automatically. The Source remains unchanged.')},'Apply to editor');if(answer!=='Apply to editor')return{status:'cancelled'};let{destination}=this.validateApplyContext(stored,request);const document=liveDocument(destination.filename)||await vscode.workspace.openTextDocument(destination.filename),receipt=buildAirTransferReceipt(stored.plan,stored.review);const checked=this.validateApplyContext(stored,request);if(checked.destination!==destination)throw new Error('The Destination AIR endpoint changed while opening its document.');let adopted=null,importedArchive=null;
    try{
      if(stored.spriteImport?.resolution){
        importedArchive=await require('./air_quick_sprite_import').writeSprites(stored.spriteImport,()=>this.validateApplyContext(stored,request),hash=>{adopted=hash;});
        stored.sffEvidence=stored.spriteImport.evidence;
        this.validateApplyContext(stored,request);
      }
      await applyAirTransferPlan(vscode,{plan:stored.plan,sourceText:stored.sourceText,document});
    }catch(error){
      if(adopted){
        this.plans.delete(request.requestIdentity);
        try{require('./air_quick_sprite_import').restoreDestination(stored.spriteImport,adopted);}
        catch(restoreError){throw Error(error.message+' Destination SFF recovery requires review: '+restoreError.message);}
        const refreshed=await Promise.allSettled([
          Promise.resolve().then(()=>require('./air_viewer').refreshTransferredSprites(readSff(stored.spriteImport.destination.filename))),
          Promise.resolve().then(()=>require('./sff_viewer').refreshRestoredSprites(stored.spriteImport.destination.filename))
        ]);
        const refreshNote=refreshed.some(result=>result.status==='rejected'||result.value===false)?' Reopen the affected sprite viewers after preserving any pending edits.':'';
        throw Error(error.message+' The destination SFF was restored. Review the transfer again.'+refreshNote);
      }
      throw error;
    }
    if(importedArchive){
      try{await require('./air_viewer').refreshTransferredSprites(importedArchive);}
      catch(error){await vscode.window.showWarningMessage('Transfer applied. Reopen the AIR viewer to refresh its sprites. '+error.message);}
    }
    const finalText=stored.plan.outputText,rebased=endpoint(destination.filename),finalized=this.mode.finalizeAssemblyResult(request.requestIdentity,receipt.details,rebased,receipt.mappings);this.plans.delete(request.requestIdentity);this.sffReceipts.delete(stored.review.analysisIdentity);if(destination.session.panel)await destination.session.panel.webview.postMessage({type:'model',model:require('./air_viewer').clientModel?require('./air_viewer').clientModel(destination.session,finalText):destination.session.lastClientModel});await vscode.window.showInformationMessage(importedArchive ? 'Sprites and palettes saved. Save the destination AIR to keep the animation edit. Undo in AIR keeps the saved sprites.' : 'AIR Transfer applied to the Destination editor as one undoable, unsaved edit.');return finalized;}
 async openBrowser(role){const snapshot=this.mode.snapshot(),ref=snapshot.handles?.[role],handle=ref&&this.handles.get(ref.id);if(!handle)return null;const text=textOf(handle.filename),fingerprint=sha(text);if(fingerprint!==snapshot.session[role].fingerprint)throw new Error(`The ${role} AIR changed. Reopen or change the Transfer endpoint before using its browser.`);const exactSelection=indices=>{const current=textOf(handle.filename);if(sha(current)!==fingerprint)throw new Error(`The ${role} AIR changed while its Transfer browser was open. Reopen the list before selecting.`);return airTransferSelectionItems(current,indices)};return require('./air_transfer_browser').open(handle.filename,{sessionId:snapshot.session.sessionId,role,generation:snapshot.session.generation,sourceHandleId:snapshot.handles.source.id,text,fingerprint,callbacks:{selection:(indices)=>this.mode.setSelection(role,exactSelection(indices),handle.id),copy:indices=>{this.mode.setSelection('source',exactSelection(indices),handle.id);return this.copy()},insert:boundary=>this.insert(role,handle.id,boundary),drop:(authority,boundary)=>this.drop(role,handle.id,authority,boundary),focus:()=>require('./air_viewer').focusAirTransferEndpoint(handle.session)}})}
 async swap(){return this.mode.swapSides()}async change(role){const other=role==='source'?this.destinationHandle():this.sourceHandle(),candidate=await this.choose(role,other.filename);if(candidate)return this.mode.changeEndpoint(role,candidate)}async exit(){return this.mode.exit()}
}
function registerAirTransferHost(context){host=new AirTransferHost();context.subscriptions.push(vscode.commands.registerCommand('air.openTransferMode',uri=>host.open(uri)),vscode.commands.registerCommand('air.quickTransfer',uri=>host.quickTransfer(uri).catch(error=>vscode.window.showErrorMessage('AIR Quick Transfer: '+error.message))));return host;}
function openFromViewer(uri,sourceOwner) {
 if(!host)throw new Error('Pinned AIR Transfer is unavailable.');
 return host.open(uri,sourceOwner);
}
module.exports={AirTransferHost,registerAirTransferHost,openFromViewer,endpoint,exactDrag,exactBoundary,buildAirTransferReceipt,assertSffReceiptEvidence};
