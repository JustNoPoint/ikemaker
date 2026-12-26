'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { hash } = require('./mutation_safety');
const { parseSffBuffer, paletteRgba, resolvedPalette, spriteIndexPlane } = require('./sff_reader');
const { canonicalizeEmbeddedPng8 } = require('./sff_png8_source');
const { directFile, inspectQuickNativeAvailability } = require('./sff_quick_native_write');
const { planPaintLayerExport, revalidatePaintLayerExport } = require('./palette_paint_layer_export');
const writerPreference = require('./sff_writer_preference');
const storage = require('./sff_private_storage');

function fileGeneration(filename) {
  const stat = fs.lstatSync(filename,{bigint:true});
  return [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String);
}

function generationToken(filename,generation,archiveHash) {
  return hash(JSON.stringify([filename,...generation,archiveHash]));
}

function captureArchive(filename) {
  const absolute = path.resolve(filename);
  const before = fileGeneration(absolute), file = directFile(absolute);
  const after = fileGeneration(absolute);
  if (before.some((entry,index) => entry !== after[index]) ||
      after[0] !== file.identity.device || after[1] !== file.identity.inode) {
    throw new Error('The layer export destination changed while reading its exact identity.');
  }
  return { archive:parseSffBuffer(file.bytes,file.path), archiveHash:file.byteHash,
    fileToken:generationToken(file.path,after,file.byteHash) };
}

const idOf = row => `${row.group},${row.number}`;
const sameBytes = (left,right) => String(left).toLowerCase() === right;

function prepareCreatorDraft(archive, plan, scratch) {
  const creator = require('./sff_creator_workspace');
  const { draft,target } = creator.compactIntakeBaseDraft(archive.filename,true);
  if (!sameBytes(target.fingerprint,plan.evidence.archiveHash) || target.sffVersion !== '2.1') {
    throw new Error('Creator attached a different SFF snapshot. Review the current archive again.');
  }
  const overrides = {};
  draft.sources = plan.rows.map((row,index) => {
    const filename = path.join(scratch,`layer-${index + 1}.png`);
    fs.writeFileSync(filename,row.bytes,{flag:'wx',mode:0o600});
    const source = creator.sourceFromFile(filename,{label:row.name},row.bytes);
    const paletteId = idOf(row.palette);
    overrides[source.id] = { group:row.group,number:row.index,axisX:row.axisX,axisY:row.axisY,
      paletteId,indexingPaletteId:paletteId,cropMode:'none',duplicatePolicy:'preserve-separate' };
    return source;
  });
  draft.addedSpritePaletteId = '';
  draft.storedSpritePaletteId = '';
  Object.assign(draft.configuration,{ overrides,collisionPolicy:'stop',cropMode:'none',png8Optimization:'none',
    paletteMode:'target',preferredWriter:'ikemaker',duplicatePolicy:'preserve-separate' });
  const safe = creator.safeDraft(draft), state = creator.applyState(safe);
  if (!state.enabled) throw new Error(state.reason);
  assertReadyRows(plan,state.plan.ready);
  return safe;
}

function assertReadyRows(plan, ready) {
  if (ready.length !== plan.rows.length) throw new Error('Creator changed the number of reviewed paint outputs.');
  for (const [index,row] of plan.rows.entries()) {
    const actual = ready[index];
    if (actual.group !== row.group || actual.number !== row.index || actual.axisX !== row.axisX || actual.axisY !== row.axisY ||
        actual.paletteId !== idOf(row.palette) || actual.indexingPaletteId !== idOf(row.palette) ||
        actual.cropMode !== 'none' || actual.duplicatePolicy !== 'preserve-separate' ||
        !sameBytes(actual.source?.byteHash,row.pngHash) || !sameBytes(actual.source?.decodedHash,row.indexPlaneHash) ||
        actual.source?.width !== row.width || actual.source?.height !== row.height) {
      throw new Error(`Creator changed the reviewed assignment or PNG for layer ${row.name}.`);
    }
  }
}

function assertSpecification(archive, plan, specification) {
  if (!sameBytes(specification.target?.archiveFingerprint,plan.evidence.archiveHash) ||
      specification.target?.sffVersion !== '2.1' ||
      specification.palettes.length !== archive.palettes.length ||
      specification.sprites.length !== archive.sprites.length + plan.rows.length) {
    throw new Error('The build package changes the reviewed destination or row counts.');
  }
  for (const [index,row] of plan.rows.entries()) {
    const actual = specification.sprites[archive.sprites.length + index];
    const palette = specification.palettes[row.palette.physicalIndex];
    if (!palette || idOf(palette) !== idOf(row.palette) ||
        (actual.paletteId !== palette.entryId && actual.paletteId !== idOf(palette)) ||
        actual.group !== row.group || actual.number !== row.index || actual.axisX !== row.axisX || actual.axisY !== row.axisY ||
        actual.crop?.mode !== 'none' || actual.duplicatePolicy !== 'preserve-separate' || actual.linkTargetEntryId ||
        actual.format !== 'png8' || actual.compression !== 'png8' || actual.colorDepth !== 8 ||
        actual.source?.width !== row.width || actual.source?.height !== row.height ||
        !sameBytes(actual.source?.byteHash,row.pngHash) || !sameBytes(actual.source?.decodedHash,row.indexPlaneHash)) {
      throw new Error(`The packaged axes, palette or indexed bytes changed for layer ${row.name}.`);
    }
  }
}

function assertPaintLayerCandidate(archive, plan, bytes) {
  const candidate = parseSffBuffer(bytes,archive.filename);
  if (candidate.palettes.length !== archive.palettes.length ||
      candidate.sprites.length !== archive.sprites.length + plan.rows.length) {
    throw new Error('The candidate changed the number of reviewed sprites or palettes.');
  }
  for (const original of archive.palettes) {
    const next = candidate.palettes[original.index];
    if (idOf(next) !== idOf(original) || next.colors !== original.colors || next.dataSize !== original.dataSize ||
        (original.dataSize === 0 && original.link !== next.link) ||
        JSON.stringify(paletteRgba(candidate,next.index)) !== JSON.stringify(paletteRgba(archive,original.index))) {
      throw new Error(`The candidate changes existing physical palette ${original.index} (${idOf(original)}).`);
    }
  }
  for (const original of archive.sprites) {
    const next = candidate.sprites[original.index];
    const mismatched = ['group','number','axisX','axisY','width','height','format','colorDepth','paletteIndex'].some(key => next[key] !== original[key]);
    if (mismatched || Boolean(original.dataSize) !== Boolean(next.dataSize) ||
        (original.dataSize === 0 && original.link !== next.link) ||
        (original.dataSize && !bytes.subarray(next.dataOffset,next.dataOffset + next.dataSize)
          .equals(archive.buffer.subarray(original.dataOffset,original.dataOffset + original.dataSize)))) {
      throw new Error(`The candidate changes existing physical sprite ${original.index} (${idOf(original)}).`);
    }
  }
  for (const [index,row] of plan.rows.entries()) {
    const output = candidate.sprites[archive.sprites.length + index];
    if (output.group !== row.group || output.number !== row.index || output.axisX !== row.axisX || output.axisY !== row.axisY ||
        output.width !== row.width || output.height !== row.height || output.paletteIndex !== row.palette.physicalIndex ||
        resolvedPalette(candidate,output.paletteIndex)?.index !== row.palette.ownerPhysicalIndex ||
        output.colorDepth !== 8 || output.format !== 10 || output.dataSize <= 4 ||
        hash(spriteIndexPlane(candidate,output).indices) !== row.indexPlaneHash ||
        !bytes.subarray(output.dataOffset + 4,output.dataOffset + output.dataSize).equals(canonicalizeEmbeddedPng8(row.bytes))) {
      throw new Error(`The candidate does not preserve the reviewed physical palette, axes or indexed bytes for layer ${row.name}.`);
    }
  }
}

function createPaintLayerAppendSession({api,observe}) {
  if (typeof observe !== 'function') throw new Error('The live Workshop layer owner is required.');
  let pending = null, active = null, disposed = false;
  const current = () => {
    if (disposed || api?.workspace?.isTrusted !== true || writerPreference.snapshot().mode !== 'ikemaker') {
      throw new Error('Appending paint layers requires a live trusted Workshop and the current IKEMaker writer.');
    }
    // Observe is a synchronous host callback. It must obtain actual owner and
    // renderer evidence and the current layer draft, never trust paths or tokens
    // asserted by a message from the webview.
    const scope = observe();
    if (scope?.exactIndexedPreview !== true || typeof scope.filename !== 'string' || !path.isAbsolute(scope.filename)) {
      throw new Error('Use the exact bound indexed archive palette and finish any other Workshop preview or draft first.');
    }
    const {archive,archiveHash,fileToken} = captureArchive(scope.filename);
    const binding = {filename:archive.filename,archiveHash,fileToken,ownerToken:scope.ownerToken,
      sessionRevision:scope.sessionRevision,draftRevision:scope.draftRevision,sprite:scope.sprite,
      pixelToken:scope.pixelToken,sourcePalette:scope.sourcePalette};
    return {archive,binding,layers:scope.layers,assignments:scope.assignments};
  };
  function review() {
    if (active) throw new Error('Wait for the current paint layer append to finish.');
    pending = null;
    const input = current(), plan = planPaintLayerExport(input);
    const available = inspectQuickNativeAvailability({draft:{target:{sffVersion:'2.1'}}});
    if (!available.enabled) throw new Error(available.reason);
    pending = {token:randomUUID(),plan};
    return {token:pending.token,destination:plan.evidence.filename,
      rows:plan.rows.map(({bytes,palette,usedSlots,...row}) => ({...row,palette:{...palette},usedSlots:[...usedSlots]})),
      hidden:plan.hidden.map(row => ({...row}))};
  }
  function cancel(token) {
    if (pending?.token === token) { pending = null;return true; }
    if (active?.token === token) { active.cancelled = true;return true; }
    return false;
  }
  async function write(token) {
    if (active || !pending || pending.token !== token) throw new Error('Start a fresh paint layer review before writing.');
    const approval = pending;
    pending = null;
    active = {token,cancelled:false};
    let scratch,receipt,failed;
    const assertCurrent = () => {
      if (active.cancelled || disposed) throw new Error('The paint layer append was cancelled before adoption.');
      const input = current();
      const plan = revalidatePaintLayerExport(approval.plan,input);
      if (active.cancelled || disposed) throw new Error('The paint layer append was cancelled before adoption.');
      return {input,plan};
    };
    try {
      const {input,plan} = assertCurrent();
      const parent = storage.directory('sources');
      fs.mkdirSync(parent,{recursive:true});
      scratch = fs.mkdtempSync(path.join(parent,'paint-layer-append-'));
      const draft = prepareCreatorDraft(input.archive,plan,scratch);
      receipt = await require('./sff_creator_workspace').buildCompactIntakeNow(draft,{
        api,writerMode:'ikemaker',assertCurrent,
        checkReviewedBases:specification => assertSpecification(input.archive,plan,specification),
        // An empty artifact set adds no parallel write path. The existing host
        // provides the actual candidate bytes immediately before adoption.
        companionArtifacts:({targetPath,finalReady,bytes}) => {
          const fresh = assertCurrent();
          if (targetPath !== fresh.input.archive.filename) throw new Error('The candidate belongs to another archive.');
          assertReadyRows(fresh.plan,finalReady);
          assertPaintLayerCandidate(fresh.input.archive,fresh.plan,bytes);
          const {filename,archiveHash,fileToken} = fresh.plan.evidence;
          if (generationToken(filename,fileGeneration(filename),archiveHash) !== fileToken) {
            throw new Error('The reviewed paint layer destination changed before adoption.');
          }
          return [];
        }
      });
    } catch (error) {
      failed = error;
    } finally {
      active = null;
      if (scratch) {
        try {
          for (let index = 0; index < approval.plan.rows.length; index++) {
            fs.rmSync(path.join(scratch,`layer-${index + 1}.png`),{force:true});
          }
          fs.rmdirSync(scratch);
        } catch (error) {
          const warning = `Temporary paint layer sources remain in ${scratch}: ${error.message}`;
          if (receipt) receipt = {...receipt,warning:[receipt.warning,warning].filter(Boolean).join(' ')};
          else failed = new Error(`${failed.message} ${warning}`,{cause:failed});
        }
      }
    }
    if (failed) throw failed;
    return receipt;
  }
  return {review,write,cancel,dispose(){disposed = true;pending = null;}};
}

module.exports = { createPaintLayerAppendSession,assertPaintLayerCandidate };
