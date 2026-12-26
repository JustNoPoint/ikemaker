'use strict';

const { hash } = require('./mutation_safety');
const { createPaintLayerAppendSession } = require('./palette_paint_layer_append');

const ACTION = 'paintLayerExport';
const MAX_LAYERS = 64;
const MAX_CELLS = 8_000_000;
const nonce = value => typeof value === 'string' && /^[a-z0-9-]{1,80}$/i.test(value);

function exactBytes(value,size) {
  if (typeof value !== 'string' || value.length !== Math.ceil(size/3)*4) throw new Error('A paint layer has an invalid draft plane.');
  const bytes = Buffer.from(value,'base64');
  if (bytes.length !== size || bytes.toString('base64') !== value) throw new Error('A paint layer has an invalid draft plane.');
  return bytes;
}

function snapshotDraft(message,context) {
  const {layers,assignments,draftRevision} = message;
  const count = context.width * context.height;
  if (!Array.isArray(layers) || !layers.length || layers.length>MAX_LAYERS ||
      layers.length*count>MAX_CELLS || !Array.isArray(assignments) || assignments.length>MAX_LAYERS ||
      !Number.isSafeInteger(draftRevision) || draftRevision<0) throw new Error('The paint layer review is missing or exceeds its size limit.');
  return {draftRevision,assignments,layers:layers.map(layer=>{
    if (!layer || typeof layer !== 'object') throw new Error('A paint layer is missing from the current draft.');
    const source = exactBytes(layer.pixels,count*2);
    const pixels = Int16Array.from({length:count},(_,index)=>source.readInt16LE(index*2));
    return {id:layer.id,name:layer.name,visible:layer.visible,opacity:layer.opacity,pixels,
      mask:layer.mask==null?null:Uint8Array.from(exactBytes(layer.mask,count))};
  })};
}

function stamp(context) {
  const {sessionRevision,archiveHash,archiveStamp,ownerToken,pixelToken,sourcePalette} = context;
  return hash(JSON.stringify([sessionRevision,archiveHash,archiveStamp,ownerToken,pixelToken,sourcePalette]));
}

function verifyRenderer(message,context) {
  if (message.pixelToken!==context.pixelToken || message.palettePhysicalIndex!==context.sourcePalette.physicalIndex ||
      !Array.isArray(message.colors) || message.colors.length!==256 ||
      context.colors.some((expected,index)=>{
        const color=message.colors[index];
        return !Array.isArray(color)||color.length!==4||expected.some((channel,at)=>channel!==color[at]);
      })) {
    throw new Error('Return to the selected embedded palette and current indexed sprite before reviewing paint layers.');
  }
}

function createPaintLayerExportHost({api,context,post,locked,afterWrite}) {
  let opened = null, approved = null, writing = false;
  const adapter = createPaintLayerAppendSession({api,observe:()=>{
    const fresh = context();
    if (!opened?.draft || stamp(fresh)!==opened.stamp) throw new Error('The Workshop owner, sprite or palette changed. Open a fresh layer review.');
    return {...fresh,...opened.draft,exactIndexedPreview:true};
  }});
  function invalidate(reason,forget=true) {
    if (approved) adapter.cancel(approved.token);
    approved = null;
    if (!opened) return;
    const {request} = opened;
    if (forget) opened = null;
    else opened.draft = null;
    if (reason) void post({type:ACTION,phase:'invalid',request,reason});
  }
  async function handle(message) {
    const {phase,request,generation} = message;
    if (!nonce(request)) return true;
    try {
      if (phase==='cancel'||phase==='invalidate') {
        if (opened?.request===request && (phase==='cancel'||Number.isSafeInteger(generation)&&generation>=opened.generation)) {
          opened.generation=generation;
          invalidate('',phase==='cancel');
        }
        return true;
      }
      if (writing) throw new Error('Wait for the current paint layer write to finish.');
      if (phase==='open') {
        invalidate('');
        const fresh = context();
        verifyRenderer(message,fresh);
        opened = {request,stamp:stamp(fresh),original:fresh,draft:null,generation:0};
        await post({type:ACTION,phase:'configure',request,destination:fresh.filename,palettes:fresh.palettes,source:fresh.source});
        return true;
      }
      if (!opened || request!==opened.request) throw new Error('Open a fresh paint layer review.');
      if (phase==='review') {
        if (!Number.isSafeInteger(generation)||generation<=opened.generation)return true;
        opened.generation=generation;
        invalidate('',false);
        const fresh = context();
        if (stamp(fresh)!==opened.stamp) throw new Error('The Workshop context changed. Open a fresh layer review.');
        verifyRenderer(message,fresh);
        opened.draft = snapshotDraft(message,fresh);
        approved = adapter.review();
        await post({type:ACTION,phase:'review',request,generation,review:approved});
      } else if (phase==='write') {
        if (!approved || generation!==opened.generation || message.token!==approved.token) throw new Error('Review the current outputs before writing.');
        writing = true;
        const previous = opened.original;
        try {
          await locked(async()=>{
            const receipt = await adapter.write(message.token);
            opened = null;approved = null;
            await afterWrite(receipt,previous,request);
          });
        } finally {
          writing = false;
          invalidate('');
        }
      }
    } catch(error) {
      if (!writing && approved && opened?.request===request && opened.generation===generation) {
        adapter.cancel(approved.token);approved = null;
      }
      await post({type:ACTION,phase:'error',request,generation,reason:error.message});
    }
    return true;
  }
  return {handle,invalidate,dispose(){invalidate('');adapter.dispose();}};
}

module.exports = { ACTION,createPaintLayerExportHost };
