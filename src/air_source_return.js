'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {parseAir}=require('./air_preview_model');
const {currentIdentity}=require('./air_viewer_renderer');
const returns=new Map(),key=file=>path.resolve(file||'.').toLowerCase();
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function readText(filename,services){const doc=(services.getDocuments?.()||services.documents||[]).find(item=>!item.isClosed&&key(item.fileName)===key(filename));return doc?doc.getText():fs.readFileSync(filename,'utf8');}
function prepareAirSourceReturn(session,services={}){
 const cached=session?.sourceReturnSelection,hosted=Boolean(session?.airRenderer);
 const currentCache=cached&&cached.context===session.sourceReturnContext&&(!hosted||cached.origin===session.airRenderer.current)?cached:null;
 const explicit=Object.hasOwn(services,'selection'),selection=explicit?services.selection:currentCache;
 const legacyFallback=!hosted&&!explicit;
 const selectedAction=selection?.action??(legacyFallback?session?.selectedAction:undefined);
 const selectedFrame=selection?.frameIndex??(legacyFallback?session?.selectedFrame:undefined);
 if(session?.unavailable||session?.disposed||!session?.airPath||!session?.sffPath||!Number.isInteger(selectedAction)||!Number.isInteger(selectedFrame))return false;
 const owners=[...new Set((session.ownerDefs||[]).filter(Boolean).map(file=>path.resolve(file)))];
 const uiOwner=session.uiOwner?path.resolve(session.uiOwner):'',activeOwner=session.activeOwner?.defPath||'';
 if(!uiOwner&&!activeOwner&&owners.length>1)return null;
 const airPath=path.resolve(session.airPath),sffPath=path.resolve(session.sffPath),ownerDef=uiOwner?'':activeOwner?path.resolve(activeOwner):owners[0]||'';
 const ui=uiOwner?readUiAssignment(airPath,uiOwner,services):null;
 if(uiOwner&&(!ui?.uiOwnerHash||key(ui.sffPath)!==key(sffPath)))return null;
 const sffBytes=fs.readFileSync(sffPath),stat=fs.statSync(sffPath);
 const airText=readText(airPath,services);
 if(selection?.sourceFingerprint&&hash(airText).toUpperCase()!==selection.sourceFingerprint)return false;
 const actions=parseAir(airText).filter(action=>action.number===selectedAction),frame=actions.length===1?actions[0].frames[selectedFrame]:null;if(!frame||selection&&(frame.group!==selection.group||frame.index!==selection.index))return false;
 const connectedAirBinding=session.connectedAirBinding?Object.freeze({...session.connectedAirBinding}):null;
 const sourcePath=path.resolve(services.sourceFile||airPath);
 return Object.freeze({sourcePath,airPath,sffPath,ownerDef,connectedAirBinding,ownerHash:ownerDef?hash(readText(ownerDef,services)):'',sffHash:hash(sffBytes),sffDevice:String(stat.dev),sffInode:String(stat.ino),action:selectedAction,frameIndex:selectedFrame,frameCount:actions[0].frames.length,frameGroup:frame.group,frameNumber:frame.index,...(ui?{uiOwner,uiOwnerHash:ui.uiOwnerHash}:{})});
}
function readUiAssignment(airPath,uiOwner,services){
 return (services.resolveUiAirAssignment||require('./air_viewer').resolveUiAirAssignment)(airPath,uiOwner,{savedOnly:true});
}
function captureAirSourceReturn(session,services={}){
 if(session?.airPath)returns.delete(key(services.sourceFile||session.airPath));
 const token=prepareAirSourceReturn(session,services);
 if(!token)return false;
 const {sourcePath}=token;
 returns.delete(key(sourcePath));returns.set(key(sourcePath),token);while(returns.size>64)returns.delete(returns.keys().next().value);return true;
}
function validateAirSourceReturn(token,filename,ownerDef,services){
 try{
  if(key(filename)!==key(token.sourcePath)||String(ownerDef?key(ownerDef):'')!==String(token.ownerDef?key(token.ownerDef):''))throw Error('The AIR return belongs to a different character.');
  const stat=fs.statSync(token.sffPath);
  if(String(stat.dev)!==token.sffDevice||String(stat.ino)!==token.sffInode||hash(fs.readFileSync(token.sffPath))!==token.sffHash)throw Error('The sprite archive changed since this AIR viewer opened its source.');
  if(token.ownerDef){
   const ownerText=readText(token.ownerDef,services);if(hash(ownerText)!==token.ownerHash)throw Error('The character definition changed since the AIR source handoff.');
   const assigned=services.resolveAssigned&&!token.connectedAirBinding?services.resolveAssigned(token.ownerDef,ownerText):null;
   const resolved=assigned?{sffPath:assigned.sff,airPath:assigned.air}:(services.resolveBinding||require('./air_viewer').resolveAirCharacterFiles)(token.airPath,[token.ownerDef],{openDocuments:services.getDocuments?.()||services.documents||[]},token.connectedAirBinding);
   if(!resolved?.sffPath||key(resolved.sffPath)!==key(token.sffPath)||(resolved.airPath&&key(resolved.airPath)!==key(token.airPath)))throw Error('The character no longer assigns this exact AIR and sprite archive, or its connected binding is ambiguous.');
  }
  if(token.uiOwner){
   const ui=readUiAssignment(token.airPath,token.uiOwner,services);
   if(!ui?.uiOwnerHash||ui.uiOwnerHash!==token.uiOwnerHash||key(ui.sffPath)!==key(token.sffPath))throw Error('The saved Screenpack or lifebar AIR assignment changed.');
  }
  const matches=parseAir(readText(token.airPath,services)).filter(action=>action.number===token.action);
  if(matches.length!==1)throw Error('The returning AIR action was deleted or is ambiguous.');
  if(!matches[0].frames[token.frameIndex])throw Error('The returning AIR frame was deleted.');
  if(matches[0].frames.length!==token.frameCount||matches[0].frames[token.frameIndex].group!==token.frameGroup||matches[0].frames[token.frameIndex].index!==token.frameNumber)throw Error('The returning AIR frame sequence changed.');
  return{available:true,token};
 }catch(error){return{available:false,refused:true,reason:error.message+' Open the intended animation explicitly.'};}
}
function resolveAirSourceReturn(filename,ownerDef='',services={}){
 const token=returns.get(key(filename));if(!token)return{available:false};
 const resolved=validateAirSourceReturn(token,filename,ownerDef,services);
 if(resolved.refused)returns.delete(key(filename));
 return resolved;
}
function clearAirSourceReturn(filename){returns.delete(key(filename));}
function retainAirReturnOwner(ownerDef=''){for(const [source,token]of returns)if((token.ownerDef?key(token.ownerDef):'')!==(ownerDef?key(ownerDef):''))returns.delete(source);}
function verifyAirReturnSelection(session,selection,sprite){
 if(!selection||!session.sourceReturnContext||selection.context!==session.sourceReturnContext||key(selection.airPath)!==key(session.airPath)||key(selection.sffPath)!==key(session.sffPath)||!Number.isInteger(selection.action)||!Number.isInteger(selection.frameIndex)||selection.frameIndex<0)return null;
 const origin=currentIdentity(session,selection.renderer);
 if(session.airRenderer&&(!origin||!selection.sourceFingerprint||selection.sourceFingerprint!==session.lastClientModel?.sourceFingerprint))return null;
 const frame=session.sourceReturnFrameRefs?.get(`${selection.action}:${selection.frameIndex}`);
 if(!frame||frame.group!==sprite?.group||frame.index!==sprite?.index)return null;
 return {context:selection.context,action:selection.action,frameIndex:selection.frameIndex,group:frame.group,index:frame.index,
  ...(origin?{origin,sourceFingerprint:selection.sourceFingerprint}:{})};
}
function recordAirReturnFrame(session,message){
 const selection=verifyAirReturnSelection(session,message.navigationSelection,message.frame),requestId=message.requestId;
 if(!selection||!Number.isSafeInteger(requestId)||requestId<0)return false;
 const origin=selection.origin||session;
 if(requestId<=(origin.sourceReturnRequestId??-1))return false;
 origin.sourceReturnRequestId=requestId;session.sourceReturnSelection=selection;return true;
}
async function openAirSourceReturn(filename,ownerDef,services){
 const resolved=resolveAirSourceReturn(filename,ownerDef,services);
 if(resolved.refused){services.inform(resolved.reason);return{handled:true,opened:false};}
 if(!resolved.available)return{handled:false};
 return openPreparedAirSourceReturn(resolved.token,filename,services,()=>returns.get(key(filename))===resolved.token);
}
async function openPreparedAirSourceReturn(token,filename,services,isCurrent){
 const sourceReturnGuard=()=>{
  if(!isCurrent()){services.inform('A newer AIR source handoff superseded this return.');return false;}
  const current=validateAirSourceReturn(token,filename,token.ownerDef,services);
  if(!current.available){services.inform(current.reason);return false;}
  return true;
 };
 if(!sourceReturnGuard())return{handled:true,opened:false};
 const opened=await services.open(token.airPath,{preserveFocus:false,action:token.action,frameIndex:token.frameIndex,
  ownerDef:token.ownerDef,connectedAirBinding:token.connectedAirBinding,
  ...(token.uiOwner?{uiOwner:token.uiOwner,uiOwnerHash:token.uiOwnerHash}:{}),sourceReturnGuard});
 return{handled:true,opened};
}
module.exports={prepareAirSourceReturn,captureAirSourceReturn,resolveAirSourceReturn,clearAirSourceReturn,retainAirReturnOwner,verifyAirReturnSelection,recordAirReturnFrame,openAirSourceReturn,openPreparedAirSourceReturn};
