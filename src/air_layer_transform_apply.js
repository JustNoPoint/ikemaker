'use strict';
const path=require('path');
const {client}=require('./air_layer_source_client');
const {parseAir,updateFrameDirectives,frameElementRanges,applyActionPatches}=require('./air_preview_model');
const {normalizePreviewLayers}=require('./preview_layers_model');
const {sourceFingerprint}=require('./air_batch_scope');
const GROUPS=Object.freeze({offset:['x','y'],time:['time'],flip:['flags'],blend:['blend'],scale:['scaleX','scaleY'],angle:['angle']});
const MAX_ELEMENTS = require('./air_frame_property_batch').MAX_FRAMES;
const INTERPOLATION = Object.freeze(['offset', 'blend', 'scale', 'angle']);
const SCOPES = Object.freeze({following:'Current and following',current:'One element',matching:'All matching sprite elements',marked:'Marked source elements',range:'Source element range',all:'All source elements'});

function overlayIndices(count, message, limit = 512, frames = []) {
 const start = message.frameIndex, scope = message.scope || 'following';
 if (!['following','current','matching','marked','range','all'].includes(scope)) throw Error('Choose a valid overlay source scope.');
 if (!Number.isInteger(start) || start < 0 || start >= count) throw Error('Choose an existing starting overlay element.');
 let indices;
 if (scope === 'marked') {
  const values = message.markedIndices;
  if (!Array.isArray(values) || !values.length || values.length > limit || new Set(values).size !== values.length ||
      values.some(index => !Number.isInteger(index) || index < 0 || index >= count)) throw Error('Mark distinct existing overlay elements (at most '+limit+').');
  indices = values.slice().sort((a,b)=>a-b);
 } else if (scope === 'matching') {
  const seed = frames[start];
  if (!seed || seed.group < 0 || seed.index < 0) throw Error('Choose an overlay element with a sprite to match.');
  indices = [];
  for (const [index, frame] of frames.entries()) {
   if (frame.group !== seed.group || frame.index !== seed.index) continue;
   indices.push(index);
   if (indices.length > limit) throw Error('Review at most '+limit+' source elements at once.');
  }
 } else {
  const first = scope === 'all' ? 0 : start;
  const last = scope === 'current' ? start : scope === 'range' ? message.endFrameIndex : count-1;
  if (!Number.isInteger(last) || last < first || last >= count) throw Error('Choose an ordered range of existing overlay elements.');
  if (last-first+1 > limit) throw Error('Review at most '+limit+' source elements at once.');
  indices = Array.from({length:last-first+1},(_,index)=>first+index);
 }
 return indices;
}

function reviewDirectives(text, action, indices, settings) {
 const loop = settings?.loop || 'keep', interpolation = settings?.interpolation || {};
 if (!['keep','set','clear'].includes(loop) || loop !== 'keep' && indices.length !== 1 ||
     Object.entries(interpolation).some(([key,value])=>!INTERPOLATION.includes(key)||!['keep','on','off'].includes(value))) {
  throw Error('Choose valid interpolation settings. LoopStart can be moved or cleared on one element at a time.');
 }
 if (loop === 'keep' && !Object.values(interpolation).some(value=>value!=='keep')) throw Error('Choose an interpolation or LoopStart change.');
 const blocks = require('./air_preview_model').frameElementRanges(text, action.number).blocks;
 let output = text;
 const markerIndices = blocks.filter(block=>block.loopStart).map(block=>block.frameIndex);
 // The existing writer makes an enabled marker unique. Refuse to normalize existing
 // multiple markers when the only request was an interpolation edit.
 if (loop === 'keep' && markerIndices.length > 1 && indices.some(index=>markerIndices.includes(index))) {
  throw Error('This Action has multiple LoopStart markers. Review the exact loop marker before editing interpolation on it.');
 }
 for (const index of indices) {
  const set = new Set(action.frames[index].interpolate || []);
  for (const key of INTERPOLATION) {
   if (interpolation[key] === 'on') set.add(key);
   if (interpolation[key] === 'off') set.delete(key);
  }
  const keepMarker = loop === 'keep' && markerIndices.includes(index);
  output = updateFrameDirectives(output,{action:action.number,frameIndex:index,loopStart:loop==='set'||keepMarker,interpolate:[...set]});
 }
 const before = markerIndices.map(index=>index+1);
 const next = require('./air_preview_model').frameElementRanges(output, action.number).blocks
  .filter(block=>block.loopStart).map(block=>block.frameIndex+1);
 return {output,plans:[],directiveSummary:{loopBefore:before,loopAfter:next,interpolation}};
}
function layerTarget(state,message){
 const value=normalizePreviewLayers(state),layer=value.layers.find(item=>item.id===value.primary);
 if(value.selected.length!==1||value.selected[0]!==value.primary||!layer||layer.id==='base'||layer.id!==message.layerId||layer.source.kind!=='animation')throw Error('Select exactly one independent AIR animation layer before editing its source elements.');
 if(Number(layer.source.action)!==Number(message.action))throw Error('The selected overlay animation changed. Review it again.');
 return{value,layer};
}
function plan(text,state,message,services){
 const {value,layer}=layerTarget(state,message),fingerprint=sourceFingerprint(text);
 if(message.sourceFingerprint!==fingerprint)throw Error('The overlay AIR source changed. Reload the authored element values.');
 const actions=parseAir(text).filter(item=>item.number===Number(layer.source.action));if(actions.length!==1||actions[0].readOnly)throw Error('The overlay source Action is missing, duplicated, or read-only.');
 const action=actions[0],scope=message.scope||'following',indices=overlayIndices(action.frames.length,message,MAX_ELEMENTS,action.frames),start=indices[0];
 const expected=indices.map(i=>services.frameToken(fingerprint,action.number,i,action.frames[i]));
 if(!Array.isArray(message.batchTokens)||expected.length!==message.batchTokens.length||expected.some((token,i)=>token!==message.batchTokens[i]))throw Error('The overlay element authority is stale or belongs to another Action.');
 let review;
 if(message.propertyGroup==='directives') review=reviewDirectives(text,action,indices,message.directive);
 else {
  const names=GROUPS[message.propertyGroup],properties=message.properties;
  if(!names||!Array.isArray(properties)||properties.length!==names.length||properties.some((item,i)=>item?.property!==names[i]))throw Error('The overlay property group is invalid.');
  const mode=message.mode||'set',requests=properties.map(item=>({action:action.number,frameIndices:indices,property:item.property,mode,value:item.value}));
  review=services.reviewSequence(text,requests);
 }
 const otherLayers=value.layers.filter(item=>item.id!==layer.id&&item.id!=='base'&&item.source.kind==='animation'&&Number(item.source.action)===action.number).map(item=>({id:item.id,label:item.label}));
 return{...review,action:action.number,start,scope,indices,layerId:layer.id,label:layer.label,sharedWithBase:services.baseAction!=null&&action.number===Number(services.baseAction),otherLayers:otherLayers.map(item=>item.label),otherLayerIds:otherLayers.map(item=>item.id),sourceFingerprint:fingerprint};
}
function trimmedPatch(start, before, after) {
 if(before===after)return null;
 let first=0,lastBefore=before.length,lastAfter=after.length;
 while(first<lastBefore&&first<lastAfter&&before[first]===after[first])first++;
 while(lastBefore>first&&lastAfter>first&&before[lastBefore-1]===after[lastAfter-1]){lastBefore--;lastAfter--;}
 return {start:start+first,end:start+lastBefore,text:after.slice(first,lastAfter)};
}

function overlaySourcePatches(before, after, action) {
 const original=frameElementRanges(before,action), reviewed=frameElementRanges(after,action);
 if(original.blocks.length!==reviewed.blocks.length)throw Error('The reviewed overlay changed the authored frame structure.');
 const patches=original.blocks.map((block,index)=>trimmedPatch(block.start,block.text,reviewed.blocks[index].text)).filter(Boolean);
 if(applyActionPatches(before,patches)===after)return patches;
 // A directive can sit in a gap between recognized element blocks.
 const fallback=trimmedPatch(original.range.start,original.range.text,reviewed.range.text);
 if(fallback&&applyActionPatches(before,[fallback])===after)return [fallback];
 throw Error('The reviewed overlay cannot be applied within its exact Action source range.');
}
async function handle(env){
 const {session,message,vscode}=env;if(session.sourceKind==='stage'||session.transfer||session.transferPinned||session.disposed||session.unavailable)throw Error('Authored overlay edits require a standalone, writable AIR viewer.');
 const key=file=>{const resolved=path.resolve(String(file||''));return process.platform==='win32'?resolved.toLowerCase():resolved};
 const owner=()=>JSON.stringify([session.sourceReturnContext||'',session.activeOwner?.defPath||'',session.bindingGeneration||0]);
 const reviewedOwner=owner(),currentOwnerContext=session.sourceReturnContext||'';
 if(key(message.airPath)!==key(session.airPath)||String(message.sffPath||'')!==String(session.sffPath||'')||
    currentOwnerContext&&message.ownerContext!==currentOwnerContext)throw Error('The overlay asset or active owner binding changed.');
 const baseAction=session.selectedAction,baseFrame=session.selectedFrame,load=()=>env.loadLayers();
 const services={frameToken:(fingerprint,action,index,frame)=>env.frameToken(session,fingerprint,action,index,frame),reviewSequence:env.reviewSequence,baseAction};
 const document=await vscode.workspace.openTextDocument(session.airPath),baseline=env.baseline(document),review=plan(baseline.text,load(),message,services);
 const indices=review.indices,positions=indices.length<12?indices.map(i=>i+1).join(', '):indices.slice(0,10).map(i=>i+1).join(', ')+', …';
 const operation=review.directiveSummary
    ? 'Interpolation: '+Object.entries(review.directiveSummary.interpolation).filter(([,value])=>value!=='keep').map(([kind,value])=>kind+' '+value).join(', ') +
      '\nLoopStart elements: '+(review.directiveSummary.loopBefore.join(', ')||'none')+' → '+(review.directiveSummary.loopAfter.join(', ')||'none')+'.\n'+
      'Interpolation targets the selected element from the preceding element. The last element targets LoopStart (or element 1). A held element does not advance.'
    : 'Operation: '+String(message.mode||'set')+' · '+message.properties.map(item=>item.property+' = '+item.value).join(', ')+'.';
 const detail=`File: ${session.airPath}\nLayer: ${review.label} (${review.layerId})\nSource Action ${review.action} · ${SCOPES[review.scope]} · ${indices.length} element(s): ${positions}.\n${operation}\n\n${review.sharedWithBase?'The selected base animation shares this source Action.':''}${review.otherLayers.length?' Other overlays sharing this Action: '+review.otherLayers.join(', ')+'.':''}\n\nThis edits authored AIR source and preserves whole-layer preview transforms and collision blocks. Generated controllers are not regenerated. One VS Code Undo restores the edit. Configured Auto Save applies.`;
 const answer=await vscode.window.showWarningMessage(`Apply to ${review.label}: Action ${review.action}, ${indices.length} element(s)?`,{modal:true,detail},'Apply Overlay Source Edit');if(answer!=='Apply Overlay Source Edit')return{status:'cancelled'};
 const current=await vscode.workspace.openTextDocument(session.airPath);
 if(session.disposed||session.unavailable||session.transferPinned||key(session.airPath)!==key(message.airPath)||
    String(session.sffPath||'')!==String(message.sffPath||'')||owner()!==reviewedOwner||session.selectedAction!==baseAction||session.selectedFrame!==baseFrame)throw Error('The active owner or viewer selection changed during review.');
 env.requireBaseline(current,baseline);
 const {value:fresh,layer:freshLayer}=layerTarget(load(),message);
 if (freshLayer.label!==review.label) throw Error('The selected layer changed during review.');
 const otherLayers=fresh.layers.filter(item=>item.id!==review.layerId&&item.id!=='base'&&item.source.kind==='animation'&&Number(item.source.action)===review.action);
 if(JSON.stringify(otherLayers.map(item=>[item.id,item.label]))!==JSON.stringify(review.otherLayerIds.map((id,index)=>[id,review.otherLayers[index]])))throw Error('Overlays sharing this source Action changed. Review the updated layers.');
 const patches=overlaySourcePatches(baseline.text,review.output,review.action);
 const applied=await env.replace(session,review.output,{document:current,...baseline,patches});await env.finish(session,applied,{action:baseAction,frameIndex:baseFrame,status:`Updated ${indices.length} element(s) in overlay ${review.label}, Action ${review.action}. VS Code Undo is available.`});return{status:'applied',action:review.action,start:review.start};
}
function install(page){return page.replace('</style>',`.overlay-source-editor{margin-top:8px;padding:5px;border:1px solid var(--vscode-panel-border)}.overlay-source-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.overlay-source-fields label{min-width:0;display:flex;flex-direction:column}.overlay-source-fields label[hidden]{display:none}.overlay-source-editor input,.overlay-source-editor select{width:100%;min-width:0;box-sizing:border-box}.overlay-source-editor>button{width:100%;height:auto;white-space:normal;padding:5px}.overlay-source-target{overflow-wrap:anywhere;font-size:11px}</style>`).replace('</script></body>',`(${client.toString()})({model:()=>model,post:message=>vscode.postMessage(message)},${overlayIndices.toString()});</script></body>`);}
module.exports={GROUPS,layerTarget,overlayIndices,plan,overlaySourcePatches,handle,install};

