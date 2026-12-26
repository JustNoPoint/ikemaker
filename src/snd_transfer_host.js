'use strict';

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { hash } = require('./mutation_safety');
const { createAssetTransferMode } = require('./sff_transfer_mode');
const { readSnd,soundDataUri } = require('./snd_reader');
const { sndTransferSelectionItems, analyzeSndTransfer } = require('./snd_transfer_model');
const { planSndTransferResolution } = require('./snd_transfer_resolution_model');
const { prepareSndTransferBuild } = require('./snd_transfer_apply');
const { executeSndTransferPackage } = require('./snd_transfer_execute');

let host = null;
function canonical(filename){const result=path.resolve(filename);return process.platform==='win32'?result.toLocaleLowerCase('en-US'):result;}
function sameFile(left,right){
  if(canonical(left)===canonical(right))return true;
  try{const a=fs.statSync(path.resolve(left)),b=fs.statSync(path.resolve(right));return a.dev===b.dev&&a.ino===b.ino;}catch(_){return false}
}
function endpointForFile(filename,entityIdentity,label){const exact=path.resolve(filename),bytes=fs.readFileSync(exact);return{kind:'snd',entityIdentity:String(entityIdentity||`snd-file:${canonical(exact)}`),fileIdentity:exact,fingerprint:hash(bytes),label:String(label||path.basename(exact))};}
function exactDragAuthority(snapshot,sourceHandleId,authority){
  if(!authority||typeof authority!=='object'||Array.isArray(authority)||Object.keys(authority).sort().join('|')!=='generation|schema|selection|sessionId|sourceHandleId')throw new Error('The SND Transfer drag authority is malformed.');
  if(authority.schema!=='ikemaker.snd-transfer-drag'||authority.sessionId!==snapshot.session.sessionId||authority.generation!==snapshot.session.generation||authority.sourceHandleId!==sourceHandleId)throw new Error('The SND Transfer drag belongs to a stale or different endpoint session.');
  if(!Array.isArray(authority.selection)||!authority.selection.length||authority.selection.length>4096||authority.selection.some(value=>!Number.isSafeInteger(value)||value<0)||new Set(authority.selection).size!==authority.selection.length)throw new Error('The SND Transfer drag must contain a unique exact bounded physical selection.');
  return [...authority.selection];
}
function exactDestinationBoundary(archive,boundary){
  if(!boundary||typeof boundary!=='object'||Array.isArray(boundary)||Object.keys(boundary).sort().join('|')!=='id|kind|position'||boundary.kind!=='between-sounds')throw new Error('The SND Transfer drop boundary is malformed.');
  const match=/^(-?\d+),(-?\d+)@(\d+)$/.exec(String(boundary.id||'')),position=Number(boundary.position);if(!match||!Number.isSafeInteger(position))throw new Error('The SND Transfer drop boundary is invalid.');
  const group=Number(match[1]),index=Number(match[2]),physicalIndex=Number(match[3]),entry=archive.entries[physicalIndex];if(!entry||entry.group!==group||entry.index!==index||![physicalIndex,physicalIndex+1].includes(position))throw new Error('The SND Transfer destination boundary is stale or mismatched.');
  return{kind:'between-sounds',id:`${group},${index}@${physicalIndex}`,position};
}
function sndDestinationDuplicateGate(archive){const count=Array.isArray(archive?.entries)?archive.entries.filter(entry=>entry?.duplicateOf!==null&&entry?.duplicateOf!==undefined).length:0;return count?Object.freeze({count,summary:`The Destination contains ${count} duplicate group,index occurrence(s). Resolve them before a preservation-safe SndMaker transfer.`}):null;}

class SndTransferHost{
  constructor(services={}){
    this.services=services;this.handles=new Map();this.reviews=new Map();this.openingContext=null;
    this.mode=createAssetTransferMode('snd',{
      captureNormalContext:async()=>this.openingContext,
      resolveEndpoint:(candidate,role)=>this.resolveEndpoint(candidate,role),
      revalidateEndpoint:endpoint=>endpointForFile(endpoint.fileIdentity,endpoint.entityIdentity,endpoint.label),
      openPinnedEndpoint:(endpoint,options)=>this.openPinnedEndpoint(endpoint,options),
      closePinnedEndpoints:handles=>this.closePinnedEndpoints(handles),
      guardClose:handles=>require('./viewer_close').prepare(handles.map(handle=>this.handles.get(handle.id)?.panel).filter(Boolean),vscode),
      restoreNormalContext:context=>this.restoreNormalContext(context),
      updateEndpointRoles:(changes,context)=>this.updateEndpointRoles(changes,context),
      buildReview:input=>this.buildReview(input)
    });
  }
  async chooseEndpoint(role,excludedFile){const titleRole=role==='source'?'Source':'Destination',files=await vscode.window.showOpenDialog({title:`SND Transfer — choose ${titleRole} SND`,canSelectMany:false,filters:{'SND sound archives':['snd']}});if(!files?.[0])return null;if(sameFile(files[0].fsPath,excludedFile)){await vscode.window.showWarningMessage('Choose a different physical SND. Transfer Source and Destination cannot be the same file.');return null}return endpointForFile(files[0].fsPath,'',path.basename(files[0].fsPath));}
  async open(uri){if(this.mode.snapshot().active){await vscode.window.showInformationMessage('SND Transfer is already open. Exit it before starting another session.');return this.mode.snapshot()}const filename=uri?.fsPath;if(!filename||path.extname(filename).toLowerCase()!=='.snd'||!fs.existsSync(filename)){await vscode.window.showInformationMessage('Open an SND viewer before starting SND Transfer.');return null}const destination=await this.chooseEndpoint('destination',filename);if(!destination)return null;this.openingContext={filename:path.resolve(filename),viewColumn:vscode.window.tabGroups?.activeTabGroup?.viewColumn||vscode.ViewColumn.One};try{return await this.mode.open({source:endpointForFile(filename,'',path.basename(filename)),destination,sessionId:crypto.randomUUID()})}catch(error){await vscode.window.showErrorMessage(`Could not open SND Transfer: ${error.message}`);return null}finally{this.openingContext=null}}
  async resolveEndpoint(candidate){if(candidate?.kind==='snd'&&candidate.fileIdentity)return endpointForFile(candidate.fileIdentity,candidate.entityIdentity,candidate.label);throw new Error('That exact SND endpoint is unavailable.');}

  async quickTransfer(uri){
    const current=this.mode.snapshot();
    if(current.active){
      if(uri?.fsPath&&!this.roleForUri(uri))throw new Error('Finish the active SND transfer before opening a different pair.');
      return this.pickQuickRows();
    }
    let destination=uri?.fsPath;
    if(!destination||path.extname(destination).toLowerCase()!=='.snd'){
      const files=await vscode.window.showOpenDialog({title:'Quick Transfer — choose destination SND',canSelectMany:false,filters:{Sounds:['snd']}});
      destination=files?.[0]?.fsPath;
    }
    if(!destination)return;
    const source=await this.chooseEndpoint('source',destination);
    if(!source)return;
    const quick=new SndTransferHost({...this.services,compact:true});
    await quick.mode.open({source,destination:endpointForFile(destination),sessionId:crypto.randomUUID()});
    return quick.pickQuickRows();
  }
  async importProjectGroup({destination,destinationGroup,destinationArchive,ownerDefs,assertDestination}){
    const assertDestinationReady=()=>{
      if(this.mode.snapshot().active) throw Error('Finish the current SND Transfer before importing a project group.');
      assertDestination();
    };
    assertDestinationReady();
    const gate=sndDestinationDuplicateGate(destinationArchive);
    if(gate) throw Error(gate.summary);
    if(destinationArchive.issues.length || destinationArchive.entries.length!==destinationArchive.declaredCount) {
      throw Error('Resolve structural or unreadable WAV issues in the Destination SND before importing.');
    }
    if(destinationGroup<0 || destinationGroup>2147483647) throw Error('Choose a nonnegative Destination group for SND Transfer.');
    const project=await require('./snd_project_group_source').pickProjectSoundGroup(vscode,destination,ownerDefs,assertDestinationReady);
    if(!project) return;
    const source=project.archive;
    const rows=project.rows.map(row=>({identity:row.identity,physicalIndex:row.archiveIndex,
      targetId:destinationGroup+','+row.index,conflictPolicy:'ask'}));
    const queued=await require('./air_snd_quick_identities').queuedIdentities('snd',rows,
      destinationArchive.entries.map(row=>row.identity),vscode.window);
    if(!queued) return;
    project.assertCurrent();
    if([...queued.values()].every(item=>item.outcome==='skip')) return vscode.window.showInformationMessage('All sounds in the source group were skipped.');
    const mapping=rows.map(row=>{
      const decision=queued.get(row.physicalIndex);
      return {label:row.identity+' (source row '+(row.physicalIndex+1)+')',
        description:decision.outcome==='skip'?'Skip':decision.id+' · '+(decision.outcome==='replace'?
          'Replace Destination row '+(decision.destinationPhysicalIndex+1):'Add')};
    });
    if(mapping.length>50) {
      const next={label:'Continue to build review',description:mapping.length+' exact physical sound mappings'};
      const proceed=await vscode.window.showQuickPick([next,...mapping],{
        title:'Review the complete source-to-Destination sound mapping',matchOnDescription:true,
        placeHolder:'Inspect or search all rows. Select Continue to build review when ready.'
      });
      if(proceed!==next) return;
      project.assertCurrent();
    }
    const outcomes=[...queued.values()];
    const scope=[project.defPath,source.filename+' · source group '+project.sourceGroup,
      destination+' · Destination group '+destinationGroup,
      'All '+rows.length+' physical source entries were reviewed, including duplicates.',
      ['add','replace','skip'].map(outcome=>outcomes.filter(item=>item.outcome===outcome).length+' '+outcome).join(' · '),
      ...mapping.slice(0,50).map(row=>row.label+' → '+row.description),
      ...(mapping.length>50?['… and '+(mapping.length-50)+' more mappings listed in the complete review.']:[]),
      'Only the Destination SND changes on adoption. The source, character code, project profiles, custom names and SndMaker manifests stay as they are. Review any calls that depend on changed IDs or replaced sounds.'].join('\n');
    const review=await vscode.window.showWarningMessage('Review importing sound group '+project.sourceGroup+' into '+destinationGroup+'?',
      {modal:true,detail:scope},'Build Private Candidate');
    if(review!=='Build Private Candidate') return;
    project.assertCurrent();
    const quick=new SndTransferHost({...this.services,compact:true,projectGroupGuard:project.assertCurrent});
    try{
      const session=await quick.mode.open({source:endpointForFile(source.filename,'',path.basename(source.filename)),
        destination:endpointForFile(destination),sessionId:crypto.randomUUID()});
      project.assertCurrent();
      quick.mode.setSelection('source',sndTransferSelectionItems(source,rows.map(row=>row.physicalIndex)),session.handles.source.id);
      return await quick.copySelected('source',queued);
    } finally {
      await quick.exit();
    }
  }
  async pickQuickRows(){
    const snapshot=this.mode.snapshot(),{source,destination}=snapshot.session;
    const archive=readSnd(source.fileIdentity);
    const targetArchive=readSnd(destination.fileIdentity);
    if(hash(archive.buffer).toUpperCase()!==source.fingerprint||hash(targetArchive.buffer).toUpperCase()!==destination.fingerprint)throw new Error('An SND changed. Reopen Quick Transfer to review the current sounds.');
    const rows=archive.entries.map(entry=>({
      identity:entry.identity,label:entry.identity,physicalIndex:entry.archiveIndex,
      description:'Archive position '+(entry.archiveIndex+1)+(entry.wav?.valid?' · '+entry.wav.durationSeconds.toFixed(2)+' s · '+entry.wav.sampleRate+' Hz':'')
    }));
    const getAudio=row=>{
      const entry=archive.entries[row.physicalIndex];
      return entry?.wav?.valid&&entry.dataSize<=16*1024*1024?soundDataUri(archive,entry):null;
    };
    const picked=await require('./quick_transfer_picker').pickTransferRows({kind:'snd',source:source.fileIdentity,destination:destination.fileIdentity,rows,getAudio,allowTargetId:true,allowConflictPolicy:true,maxSelection:4096});
    if(!picked?.length)return;
    const queued=await require('./air_snd_quick_identities').queuedIdentities('snd',picked,targetArchive.entries.map(row=>row.identity),vscode.window);
    if(!queued)return;
    const fresh=this.mode.snapshot();
    if(!fresh.active||fresh.session.sessionId!==snapshot.session.sessionId||fresh.session.generation!==snapshot.session.generation||endpointForFile(source.fileIdentity).fingerprint.toUpperCase()!==source.fingerprint||endpointForFile(destination.fileIdentity).fingerprint.toUpperCase()!==destination.fingerprint)throw new Error('The SND transfer changed while its queue was open. Reopen Quick Transfer.');
    this.mode.setSelection('source',sndTransferSelectionItems(archive,picked.map(row=>row.physicalIndex)),snapshot.handles.source.id);
    if([...queued.values()].every(item=>item.outcome==='skip'))return vscode.window.showInformationMessage('All queued sounds were skipped.');
    return this.copySelected('source',queued);
  }
  async openPinnedEndpoint(endpoint,options){
    if(this.services.compact){
      const id=crypto.randomUUID();
      this.handles.set(id,{id,role:options.role,filename:endpoint.fileIdentity,entityIdentity:endpoint.entityIdentity});
      return {id,role:options.role,endpointIdentity:endpoint.identity};
    }
let handleId='';const callbacks={...options.callbacks,closed:id=>{const exact=id||handleId;if(exact)this.handles.delete(exact);require('./snd_browser').closeTransferSession(options.sessionId);return options.callbacks.closed(exact)}};const viewer=require('./snd_viewer'),panel=await viewer.openSndViewer(vscode.Uri.file(endpoint.fileIdentity),options.role==='source'?vscode.ViewColumn.One:vscode.ViewColumn.Beside,undefined,undefined,{transferPinned:true,transferRole:options.role,transferSessionId:options.sessionId,transferCallbacks:callbacks,entityIdentity:endpoint.entityIdentity});if(!panel)throw new Error(`The ${options.role} SND viewer did not open.`);const id=`${options.sessionId}:${options.role}:${crypto.randomBytes(8).toString('hex')}`,handle={id,endpointIdentity:endpoint.identity,role:options.role,panel,filename:endpoint.fileIdentity,sessionId:options.sessionId,transferCallbacks:callbacks,entityIdentity:endpoint.entityIdentity};handleId=id;viewer.bindSndTransferHandle(panel,id);this.handles.set(id,handle);return{id,endpointIdentity:endpoint.identity,role:options.role};}
  async closePinnedEndpoints(handles){const ids=new Set(handles.map(ref=>this.handles.get(ref.id)?.sessionId).filter(Boolean));for(const id of ids)require('./snd_browser').closeTransferSession(id);for(const ref of handles){const handle=this.handles.get(ref.id);this.handles.delete(ref.id);try{handle?.panel?.dispose?.()}catch(_){}}}
  async restoreNormalContext(context){if(!context?.filename||!fs.existsSync(context.filename))return false;return Boolean(await require('./snd_viewer').openSndViewer(vscode.Uri.file(context.filename),context.viewColumn));}
  async updateEndpointRoles(changes,context){const prepared=changes.map(change=>({change,handle:this.handles.get(change.handle.id)}));if(prepared.some(item=>!item.handle||item.handle.sessionId!==context.sessionId))throw new Error('A pinned SND Transfer panel closed or changed before Swap Sides.');require('./snd_browser').closeTransferSession(context.sessionId);const viewer=require('./snd_viewer'),applied=[];try{for(const item of prepared){const prior=item.handle.role;viewer.updateSndTransferRole(item.handle.panel,item.change.role,context.sessionId);applied.push({handle:item.handle,prior});}for(const item of prepared)item.handle.role=item.change.role}catch(error){for(const item of applied.reverse())viewer.updateSndTransferRole(item.handle.panel,item.prior,context.sessionId);throw error}}
  async decisionsFor(analysis){const decisions=[];for(const item of analysis.items){const choices=item.destinationConflict.choices.map(action=>({label:{'preserve-identity':'Preserve group, index','add-next-free':'Add at next free index','replace-existing':'Replace exact existing sound','manual-identity':'Choose group, index…','skip':'Skip this sound'}[action],description:`${item.label} · ${action}`,action}));const picked=await vscode.window.showQuickPick(choices,{title:`SND Transfer conflict — ${item.label}`,placeHolder:item.destinationConflict.status==='clear'?'Choose how to add this sound.':'The Destination already uses this group, index.'});if(!picked)return null;const decision={id:item.id,action:picked.action};if(picked.action==='manual-identity'){const value=await vscode.window.showInputBox({title:`Destination identity for ${item.label}`,prompt:'Enter group,index',value:`${item.group},${item.index}`,validateInput:text=>/^\s*\d+\s*,\s*\d+\s*$/.test(text)?undefined:'Use group,index with non-negative whole numbers.'});if(value===undefined)return null;const match=/^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(value);decision.group=Number(match[1]);decision.index=Number(match[2]);}decisions.push(decision);}return decisions;}
  async buildReview({session,request},queued){const sourceArchive=readSnd(session.source.fileIdentity),destinationArchive=readSnd(session.destination.fileIdentity),analysis=analyzeSndTransfer({sourceArchive,destinationArchive,selection:request.selection}),duplicateGate=sndDestinationDuplicateGate(destinationArchive);if(duplicateGate){await vscode.window.showWarningMessage(duplicateGate.summary);return{status:'blocked',reviewFingerprint:analysis.analysisIdentity,summary:duplicateGate.summary}}const decisions=queued?analysis.items.map(item=>{
      const choice=queued.get(item.physicalIndex),[group,index]=choice.id.split(',').map(Number);
      if(choice.outcome==='skip')return {id:item.id,action:'skip'};
      if(choice.outcome==='replace')return {id:item.id,action:'replace-existing',group,index,destinationPhysicalIndex:choice.destinationPhysicalIndex};
      return choice.id===item.identity?{id:item.id,action:'preserve-identity'}:{id:item.id,action:'manual-identity',group,index};
    }):await this.decisionsFor(analysis);if(!decisions)return null;const resolution=planSndTransferResolution({analysis,destinationArchive,decisions});if(resolution.status!=='ready')return{status:'blocked',reviewFingerprint:analysis.analysisIdentity,summary:`${resolution.unresolved.length} sound conflict decision(s) remain unresolved.`};this.reviews.set(request.requestIdentity,{analysis,resolution,sourceArchive,destinationArchive,boundary:request.boundary});return{status:'ready',reviewFingerprint:resolution.planIdentity,summary:`${resolution.items.filter(item=>item.action!=='skip').length} exact sound occurrence(s) reviewed for a private SndMaker candidate.`};}
  async executeReviewed(requestIdentity){const review=this.reviews.get(requestIdentity),snapshot=this.mode.snapshot(),destinationRef=snapshot.handles?.destination,destinationHandle=destinationRef&&this.handles.get(destinationRef.id);if(!review||!snapshot.active||!destinationHandle)throw new Error('The ready SND Transfer review or Destination endpoint is no longer available.');this.services.projectGroupGuard?.();const packageRoot=fs.mkdtempSync(path.join(os.tmpdir(),'ikemaker-snd-transfer-')),prepared=prepareSndTransferBuild({packageRoot,analysis:review.analysis,resolution:review.resolution,sourceArchive:review.sourceArchive,destinationArchive:review.destinationArchive,boundary:review.boundary}),executable=this.services.executable?this.services.executable(destinationHandle.filename):require('./bundled_tools').resolveProjectTool(vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(destinationHandle.filename)).get('sndMakerPath','sndmaker.exe'),destinationHandle.filename,'sndmaker.exe');const executed=await executeSndTransferPackage(prepared,{destination:destinationHandle.filename,destinationFingerprint:review.analysis.destinationFingerprint,executable,confirmAdoption:async summary=>{
      this.services.projectGroupGuard?.();
      const text='Candidate: '+summary.candidateHash+'\nDestination: '+destinationHandle.filename+
        '\nA durable backup is created before adoption.';
      const approved=(await vscode.window.showWarningMessage('Adopt reviewed SND Transfer candidate with '+summary.soundCount+' sound(s)?',
        {modal:true,detail:text},'Adopt Candidate'))==='Adopt Candidate';
      if(approved) this.services.projectGroupGuard?.();
      return approved;
    }});if(executed.cancelled){this.reviews.delete(requestIdentity);this.mode.cancelReview();return executed}if(executed.receiptWarning)await vscode.window.showWarningMessage(executed.receiptWarning);const details=review.resolution.items.map(item=>({id:item.id,status:item.action==='skip'?'skipped':item.action==='replace'?'replaced':'added',destinationId:item.action==='skip'?undefined:`${item.destinationGroup},${item.destinationIndex}`,message:item.action==='skip'?'Skipped by review.':item.action==='replace'?'Replaced the exact reviewed Destination occurrence.':'Added through the reviewed SndMaker candidate.'})),mappings=review.resolution.items.filter(item=>item.action!=='skip').map(item=>({sourceId:item.id,sourceContentFingerprint:item.contentFingerprint,destinationId:`${item.destinationGroup},${item.destinationIndex}`,destinationContentFingerprint:item.contentFingerprint})),destination=endpointForFile(destinationHandle.filename,destinationHandle.entityIdentity,path.basename(destinationHandle.filename)),result=this.mode.finalizeAssemblyResult(requestIdentity,details,destination,mappings);this.reviews.delete(requestIdentity);try{if(this.services.compact){const viewer=require('./snd_viewer'),owner=viewer.resolveSndHistoryOwner(destinationHandle.filename);if(owner)await viewer.populate(owner.panel,destinationHandle.filename,owner.session);}else await require('./snd_viewer').populate(destinationHandle.panel,destinationHandle.filename,{transferPinned:true,transferRole:'destination',transferSessionId:snapshot.session.sessionId,transferCallbacks:destinationHandle.transferCallbacks,entityIdentity:destinationHandle.entityIdentity});return{...result,execution:executed}}catch(error){await vscode.window.showWarningMessage(`SND Transfer was adopted and recorded, but the Destination viewer could not refresh: ${error.message}`);return{...result,execution:executed,viewerRefresh:'failed'}}}
  async copySelected(role='source',queued){try{if(role!=='source')throw new Error('Copy Selected is available only from the Source endpoint.');const result=await this.mode.reviewSelection('copy-selected',{},queued?input=>this.buildReview(input,queued):undefined);if(result.status!=='ready')return result;return await this.executeReviewed(result.request.requestIdentity)}catch(error){await vscode.window.showErrorMessage(`SND Transfer: ${error.message}`);return null}}
  async dropSelected(role,destinationHandleId,authority,boundary){try{if(role!=='destination')throw new Error('Transfer drops are accepted only by the Destination endpoint.');const snapshot=this.mode.snapshot(),sourceHandle=this.handles.get(snapshot.handles?.source?.id),destinationHandle=this.handles.get(snapshot.handles?.destination?.id);if(!sourceHandle||!destinationHandle||destinationHandle.id!==destinationHandleId)throw new Error('A Transfer endpoint changed before the drop.');const indices=exactDragAuthority(snapshot,sourceHandle.id,authority),sourceArchive=readSnd(sourceHandle.filename),destinationArchive=readSnd(destinationHandle.filename),selection=sndTransferSelectionItems(sourceArchive,indices),resolved=exactDestinationBoundary(destinationArchive,boundary);this.mode.setSelection('source',selection,sourceHandle.id);const result=await this.mode.reviewSelection('drag-drop',{boundary:resolved});if(result.status!=='ready')return result;return await this.executeReviewed(result.request.requestIdentity)}catch(error){await vscode.window.showErrorMessage(`SND Transfer drop: ${error.message}`);return null}}
  async swapSides(){try{return await this.mode.swapSides()}catch(error){await vscode.window.showErrorMessage(`Could not swap SND Transfer sides: ${error.message}`);return null}}
  async changeEndpoint(role){try{const snapshot=this.mode.snapshot();if(!snapshot.active)return null;const other=role==='source'?'destination':'source',otherHandle=this.handles.get(snapshot.handles[other]?.id);if(!otherHandle)throw new Error(`The current ${other} endpoint is no longer open.`);const candidate=await this.chooseEndpoint(role,otherHandle.filename);if(!candidate)return null;return await this.mode.changeEndpoint(role,candidate)}catch(error){await vscode.window.showErrorMessage(`Could not change SND Transfer ${role}: ${error.message}`);return null}}
  async exit(){try{this.reviews.clear();return await this.mode.exit()}catch(error){await vscode.window.showErrorMessage(`Could not exit SND Transfer: ${error.message}`);return null}}
  roleForUri(uri){const filename=uri?.fsPath,snapshot=this.mode.snapshot();if(!filename||!snapshot.active)return'';for(const role of ['source','destination']){const handle=this.handles.get(snapshot.handles[role]?.id);if(handle&&sameFile(handle.filename,filename))return role}return'';}
  async openBrowser(uri){const role=this.roleForUri(uri),snapshot=this.mode.snapshot();if(!role||!snapshot.active)return null;const handle=this.handles.get(snapshot.handles[role].id);return require('./snd_browser').open(vscode.Uri.file(handle.filename),{autoFloat:true,transferPinned:true,transferRole:role,transferSessionId:snapshot.session.sessionId,transferGeneration:snapshot.session.generation,transferSourceHandleId:snapshot.handles.source.id,transferCallbacks:{selectionChanged:(selection,projection)=>{const result=this.mode.setSelection(role,selection,handle.id);if(projection?.selected!==null)handle.panel.webview.postMessage({type:'navigateReference',reference:{archiveIndex:projection.selected,group:readSnd(handle.filename).entries[projection.selected]?.group,number:readSnd(handle.filename).entries[projection.selected]?.index}});return result},copy:()=>this.copySelected(role),drop:(authority,boundary)=>this.dropSelected(role,handle.id,authority,boundary),focus:()=>require('./snd_viewer').focusSndTransferEndpoint(handle.panel)}});}
}

function registerSndTransferHost(context){host=new SndTransferHost();context.subscriptions.push(vscode.commands.registerCommand('snd.openTransferMode',uri=>host.open(uri)),vscode.commands.registerCommand('snd.quickTransfer',uri=>host.quickTransfer(uri).catch(error=>vscode.window.showErrorMessage('SND Quick Transfer: '+error.message))),vscode.commands.registerCommand('snd.transfer.copySelected',uri=>host.copySelected(host.roleForUri(uri))),vscode.commands.registerCommand('snd.transfer.swapSides',()=>host.swapSides()),vscode.commands.registerCommand('snd.transfer.changeSource',()=>host.changeEndpoint('source')),vscode.commands.registerCommand('snd.transfer.changeDestination',()=>host.changeEndpoint('destination')),vscode.commands.registerCommand('snd.transfer.openBrowser',uri=>host.openBrowser(uri)),vscode.commands.registerCommand('snd.transfer.exit',()=>host.exit()));return host;}
function currentSndTransferHost(){return host;}

module.exports={SndTransferHost,registerSndTransferHost,currentSndTransferHost,endpointForFile,sameFile,exactDragAuthority,exactDestinationBoundary,sndDestinationDuplicateGate};
