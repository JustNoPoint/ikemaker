'use strict';
function quickWriteAvailability(target,writerMode){
  if(target.sffVersionAmbiguous)return{enabled:false,reason:target.sffVersionReason||'The SFF version could not be classified. Quick Write will not guess.'};
  if(target.sffVersion==='2.0'){
    // Advice for the exact target and the IKEMaker writer: a dev scoped grant, or (below) the normal Windows x64 raw8 route. Neither is permission by itself.
    if(writerMode==='ikemaker'&&target.path&&require('./sff_scoped_v20_write_authorization').isArmedFor(target.path))return{enabled:true,reason:'',trueColor:false,partialAlpha:false,preservesVersion:'2.0',label:'Scoped Windows disposable SFF 2.0 authorization (single use)'};
    // Normal Windows x64 raw8 route: advice only. The writer still requires the explicit reviewed Write action; this result is never permission.
    if(writerMode==='ikemaker'&&target.path){const user=require('./sff_v20_user_write_authority').userWriteAvailability({kind:'append',path:target.path});return user.enabled?{enabled:true,reason:'',trueColor:false,partialAlpha:false,preservesVersion:'2.0',label:'Windows x64 raw8 SFF 2.0 append (explicit reviewed Write only)'}:{enabled:false,reason:user.reason,trueColor:false,partialAlpha:false,preservesVersion:'2.0'};}
    // Other writers and any target outside the Windows x64 raw8 route: a 2.0 archive keeps its format and the generic bundled certificate stays non-authorizing.
    const certificate=require('./sff_bundled_certification').resolveBundledSffCertification('sff-v2.0','ikemaker-builtin-sff-v2.0');
    return{enabled:false,reason:certificate.available?'SFF 2.0 Quick Write is certified but its writer route is not enabled in this build.':certificate.reason,trueColor:false,partialAlpha:false,preservesVersion:'2.0'};
  }
  if(target.sffVersion!=='2.1')return{enabled:false,reason:'Quick Write currently preserves existing SFF 2.0 and 2.1 archives. Use Advanced for an explicitly reviewed format conversion.'};
  if(writerMode==='ikemaker'){
    const certificate=require('./sff_bundled_certification').resolveBundledSffCertification('sff-v2.1','ikemaker-builtin-sff-v21-png8-prerelease');
    if(!certificate.available)return{enabled:false,reason:certificate.reason};
    const inspect=require('./sff_quick_native_write').inspectQuickNativeAvailability;
    return{...inspect({draft:{target},capabilityRequest:certificate.capabilityRequest}),trueColor:inspect({draft:{target},build:{specification:{sprites:[{format:'png32',colorDepth:32}],palettes:[]}},capabilityRequest:certificate.capabilityRequest}).enabled,partialAlpha:true,label:certificate.label};
  }
  if(target.duplicateSpriteIds?.length)return{enabled:false,reason:'SprMake2 cannot preserve repeated sprite identities. Choose IKEMaker; existing sprites will not be renumbered.'};
  return{enabled:true,reason:'',trueColor:false,partialAlpha:false,label:writerMode==='both'?'Both validate the same request; verified SprMake2 bytes update this SFF.':'SprMake2 validates a private candidate before updating this SFF.'};
}
module.exports={quickWriteAvailability};
