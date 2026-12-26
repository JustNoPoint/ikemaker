'use strict';

const fs=require('node:fs');
const {hash,transactionalWrite,optionsFromConfig}=require('./mutation_safety');
const {readSff,usesFullCsMaster}=require('./sff_reader');
const {paletteWorkspaceService}=require('./palette_workspace_service');
const {stagePaletteDeletion}=require('./palette_plan');
const {readLifecycleRegistry}=require('./sff_placeholder_lifecycle');
const {deletionReferences,review}=require('./sff_unused_palettes');
const {deleteUnusedPalettes,unusedPaletteReferences}=require('./palette_workshop_browser');
const sharing=require('./palette_link_workspace');
const viewer=require('./sff_viewer');

async function run({vscode,filename,tool,palette,archive,defs,verifyWorkshop,assertCurrent}) {
  const service=paletteWorkspaceService(), sourceHash=hash(archive.buffer);
  await verifyWorkshop();
  const binding=await viewer.prepareBrowserArchiveAction(filename,{
    ownerDef:defs[0],ownerDefs:defs,sourceFingerprint:sourceHash
  },assertCurrent);
  const beforeWrite=async()=>{
    await verifyWorkshop();
    await binding.checkDraft();
  };
  const profile=vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(filename)).get('sffNamingProfile','none');
  const readReferences=()=>unusedPaletteReferences(filename);
  const inspect=()=>{
    binding.assertCurrent();
    if(!viewer.quickTransferDestinationClean(filename))throw Error('Finish or revert pending SFF Viewer edits before reviewing palette cleanup.');
    const files=readReferences(), lifecycle=readLifecycleRegistry(filename);
    const evidence=hash(Buffer.from(JSON.stringify({
      references:files.map(({filename,text})=>[filename,hash(Buffer.from(text))]).sort((a,b)=>a[0].localeCompare(b[0])),
      profile:vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(filename)).get('sffNamingProfile','none'),
      lifecycle
    })));
    return {files,lifecycle,evidence};
  };
  const original=inspect();
  const fresh=()=>{
    const current=inspect();
    if(current.evidence!==original.evidence)throw Error('Palette references, profile, or ownership changed. Review cleanup again.');
    return current;
  };
  function checkIdentity(row,lifecycle) {
    const id=row.group+','+row.number;
    if(archive.palettes.some(item=>item.index!==row.index&&item.group===row.group&&item.number===row.number)) {
      throw Error('Palette '+id+' has multiple physical rows. Resolve the duplicate ID before cleanup.');
    }
    if(profile==='jnp'&&usesFullCsMaster(archive,row.index))throw Error('The protected full-CS master and its aliases cannot be changed by cleanup.');
    if(lifecycle.records.some(item=>item.paletteId===id))throw Error('Palette '+id+' has a temporary lifecycle owner. Review it in its owning workflow.');
  }
  if(tool==='unused'){
    const session=assertCurrent();
    const result=await deleteUnusedPalettes(filename,{
      expectedHash:sourceHash,revision:session.revision
    },{
      validateCandidates:plan=>{
        const {lifecycle}=fresh();
        for(const candidate of plan.candidates)checkIdentity(archive.palettes[candidate.physicalIndex],lifecycle);
      },
      beforeWrite
    });
    return result?{message:result.removed.length+' reviewed unused palette(s) deleted and reopened.',saved:true,buffer:result.buffer}:null;
  }
  if(tool==='deletePalette'){
    const audit=review(archive,original.files);
    checkIdentity(palette,original.lifecycle);
    if(!audit.candidates.some(item=>item.physicalIndex===palette.index)) {
      const reason=audit.protected.find(item=>item.physicalIndex===palette.index)?.reason||'unverified ownership';
      throw Error('The selected palette is protected ('+reason+'). Review its users before staging deletion.');
    }
    const answer=await vscode.window.showWarningMessage(
      'Stage palette '+palette.group+','+palette.number+' for deletion?',
      {modal:true,detail:filename+'\nPhysical palette row: '+(palette.index+1)+
        '\nAudit found no sprite users, palette links, or known authored references to this row in the connected source scope.\n\nThe active SFF stays unchanged until Build & Verify.'},
      'Stage Palette Deletion');
    if(answer!=='Stage Palette Deletion')return null;
    await beforeWrite();
    fresh();
    stagePaletteDeletion(filename,palette);
    service.refreshFacts(filename,{staged:'reviewed-plan'});
    return {message:'Selected palette deletion staged. The SFF is unchanged.'};
  }

  const validate=({mode,groups})=>{
    const {files,lifecycle}=fresh();
    const audit=deletionReferences(files);
    if(files.summary?.incomplete||audit.unresolved||audit.dynamicGroups.size) {
      throw Error('Palette references are incomplete or dynamic. Resolve them before reviewing duplicate cleanup.');
    }
    for(const group of groups)for(const [position,index] of group.entries()){
      const row=archive.palettes[index],id=row.group+','+row.number;
      checkIdentity(row,lifecycle);
      if(!row.dataSize||archive.palettes.some(item=>!item.dataSize&&item.link===index)) {
        throw Error('Palette '+id+' is linked or owns a linked palette. Preserve those identities in their owning workflow.');
      }
      if(mode==='merge'&&position>0&&((files.length&&row.group===1)||audit.coordinates.has(id))) {
        throw Error('Duplicated palette '+id+' has a protected or authored numeric identity. Choose Link to retain IDs.');
      }
    }
  };
  const result=await sharing.open({archive,protectedMaster:profile==='jnp',
    validate,detailPrefix:filename+'\n\n',apply:async plan=>{
      await beforeWrite();
      fresh();
      const entry=binding.owner?.assetHistory;
      transactionalWrite(fs,filename,plan.buffer,{
        ...optionsFromConfig(vscode,filename,'sff-palette-sharing'),expectedHash:plan.sourceHash
      });
      if(hash(readSff(filename).buffer)!==hash(plan.buffer))throw Error('The saved palette cleanup did not reopen with the reviewed bytes.');
      if(entry){
        entry.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer});
        while(entry.undo.length>20)entry.undo.shift();
        entry.redo.length=0;
      }
      service.mutate(filename,{selection:{palette:null}});
      service.refresh(filename,{acceptTarget:true});
      return {message:'Reviewed duplicate palettes '+(plan.mode==='merge'?'merged':'linked')+'.',saved:true};
    }
  });
  return result?.saved?result:null;
}

module.exports={run};

