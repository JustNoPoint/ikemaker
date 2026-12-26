'use strict';

const path = require('node:path');
const { hash } = require('./mutation_safety');
const { friendlyVersion, paletteRgba, resolvedPalette, spriteIndexPlane } = require('./sff_reader');
const { previewToken } = require('./palette_workshop_pixel_picker');
const { encodeIndexedPng } = require('./palette_indexed_png');

const MAX_LAYERS = 64;
const MAX_CELLS = 8_000_000;
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const sameColor = (left, right) => left.every((channel, index) => channel === right[index]);

function paletteChoice(archive, selection) {
  const { physicalIndex, group, number } = selection || {};
  const row = archive.palettes[physicalIndex];
  if (!Number.isSafeInteger(physicalIndex) || !row || row.index !== physicalIndex ||
      row.group !== group || row.number !== number) {
    throw new Error('Choose an exact physical palette from this SFF.');
  }
  if (archive.palettes.filter(item => item.group === group && item.number === number).length !== 1) {
    throw new Error(`Palette ${group},${number} has a duplicate ID. Choose an unambiguous palette.`);
  }
  const owner = resolvedPalette(archive, physicalIndex);
  const count = owner?.colors;
  if (!integer(count, 1, 256) || owner.dataSize < count * 4 || owner.dataSize % 4 !== 0) {
    throw new Error(`Palette ${group},${number} has no complete declared RGBA table.`);
  }
  return { physicalIndex, group, number, ownerPhysicalIndex: owner.index, count, colors: paletteRgba(archive, physicalIndex) };
}

function sourceBinding(archive, binding) {
  // These stamps must come from the host's current owner and file observation.
  // A reviewed plan alone grants no permission to open, stage or write a file.
  if (!Buffer.isBuffer(archive?.buffer) || typeof archive.filename !== 'string' || !archive.filename ||
      !binding || typeof binding.filename !== 'string' || !path.isAbsolute(binding.filename) ||
      path.resolve(archive.filename) !== path.resolve(binding.filename) ||
      !validHash(binding.archiveHash) || hash(archive.buffer) !== binding.archiveHash ||
      !validHash(binding.ownerToken) || !validHash(binding.fileToken) ||
      !integer(binding.sessionRevision, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(binding.draftRevision, 0, Number.MAX_SAFE_INTEGER)) {
    throw new Error('The indexed Workshop owner, archive or draft evidence is stale or incomplete.');
  }
  if (friendlyVersion(archive.header.version) !== '2.1') {
    throw new Error('This exact layer output plan requires an existing SFF 2.1 archive.');
  }
  const { physicalIndex, group, number } = binding.sprite || {};
  const sprite = archive.sprites[physicalIndex];
  if (!Number.isSafeInteger(physicalIndex) || !sprite || sprite.index !== physicalIndex || sprite.group !== group ||
      sprite.number !== number || ![5,8].includes(sprite.colorDepth)) {
    throw new Error('The bound physical indexed sprite changed. Reopen the layer review.');
  }
  const plane = spriteIndexPlane(archive, sprite);
  if (binding.pixelToken !== previewToken({ resourceHash:binding.archiveHash, sprite:{ physicalIndex, group, number }, indexPlane:plane })) {
    throw new Error('The indexed source sprite changed. Reopen the layer review.');
  }
  const { width, height } = plane;
  if (!integer(width * height, 1, 1048576)) throw new Error('This indexed artwork exceeds the paint editor size limit.');
  const palette = paletteChoice(archive, binding.sourcePalette);
  return { width,height,palette, evidence:{
    filename:path.resolve(binding.filename), archiveHash:binding.archiveHash, fileToken:binding.fileToken,
    ownerToken:binding.ownerToken, sessionRevision:binding.sessionRevision, draftRevision:binding.draftRevision,
    pixelToken:binding.pixelToken, sprite:{ physicalIndex,group,number },
    sourcePalette:{physicalIndex:palette.physicalIndex,group:palette.group,number:palette.number,ownerPhysicalIndex:palette.ownerPhysicalIndex}
  }};
}

function planPaintLayerExport({ archive, binding, layers, assignments } = {}) {
  const { width,height,palette:sourcePalette,evidence } = sourceBinding(archive,binding);
  if (!Array.isArray(layers) || !integer(layers.length, 1, MAX_LAYERS) || layers.length * width * height > MAX_CELLS ||
      !Array.isArray(assignments) || assignments.length > MAX_LAYERS) {
    throw new Error('The layer stack or assignment batch is empty or exceeds the paint export limit.');
  }
  const visible = layers.filter(layer => layer?.visible === true);
  if (!visible.length || assignments.length !== visible.length) {
    throw new Error('Provide one destination for every visible paint layer. Hidden layers are excluded.');
  }
  const ids = new Set(), byLayer = new Map(), rows = [], hidden = [], stack = [];
  for (const assignment of assignments) {
    if (!assignment || byLayer.has(assignment.layerId)) throw new Error('Choose exactly one destination per visible layer.');
    byLayer.set(assignment.layerId,assignment);
  }
  const occupied = new Set(archive.sprites.map(({group,number}) => `${group},${number}`));
  for (const layer of layers) {
    if (!layer || typeof layer.id !== 'string' || !layer.id || layer.id.length > 128 || ids.has(layer.id) ||
        typeof layer.name !== 'string' || !layer.name || layer.name.length > 256 || /[\u0000-\u001f\u007f]/.test(layer.name) ||
        typeof layer.visible !== 'boolean' ||
        !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1 ||
        !(layer.pixels instanceof Int16Array) || layer.pixels.length !== width * height ||
        (layer.mask != null && (!(layer.mask instanceof Uint8Array) || layer.mask.length !== width * height ||
          layer.mask.some(bit => bit > 1)))) {
      throw new Error('A paint layer has invalid or ambiguous identity, size, opacity or edit mask.');
    }
    ids.add(layer.id);
    const draftPlane = Buffer.alloc(width * height * 2);
    for (let at = 0; at < layer.pixels.length; at++) {
      const value = layer.pixels[at];
      if (value < -1 || value > 255) throw new Error(`${layer.name} contains an invalid stored palette index.`);
      draftPlane.writeInt16LE(value,at * 2);
    }
    stack.push([layer.id,layer.name,layer.visible,layer.opacity,hash(draftPlane),layer.mask ? hash(layer.mask) : null]);
    if (!layer.visible) {
      hidden.push({layerId:layer.id,name:layer.name});
      continue;
    }
    const assignment = byLayer.get(layer.id);
    if (!assignment) throw new Error(`Choose an output for visible layer ${layer.name}.`);
    const {group,index,axisX,axisY} = assignment;
    if (!integer(group,0,65535) || !integer(index,0,65535) || !integer(axisX,-32768,32767) || !integer(axisY,-32768,32767)) {
      throw new Error(`${layer.name} requires integer group/index and signed 16-bit axes.`);
    }
    const identity = `${group},${index}`;
    if (occupied.has(identity)) throw new Error(`Sprite ${identity} is already allocated. Choose a distinct unused output ID.`);
    occupied.add(identity);
    const target = paletteChoice(archive,assignment.palette);
    const indices = Buffer.from(layer.pixels.map(slot => Math.max(0,slot)));
    const slots = [...new Set(indices)].sort((a,b) => a - b);
    if (slots.includes(0) && sourcePalette.colors[0][3] !== 0) {
      throw new Error(`${layer.name} uses transparent slot 0, but the source palette gives it opacity.`);
    }
    for (const slot of slots) {
      if (slot >= sourcePalette.count || slot >= target.count) {
        throw new Error(`${layer.name} uses slot ${slot}, outside the declared source or output palette.`);
      }
      const [r,g,b,alpha] = sourcePalette.colors[slot];
      const exact = [r,g,b,Math.round(alpha * layer.opacity)];
      if (!sameColor(exact,target.colors[slot])) {
        throw new Error(`${layer.name} slot ${slot} needs exact RGBA ${exact.join(', ')} at the same output index. Choose a matching palette or adjust layer opacity.`);
      }
    }
    const { physicalIndex, ownerPhysicalIndex, count, colors } = target;
    const palette = { physicalIndex,group:target.group,number:target.number,ownerPhysicalIndex,count };
    const bytes = encodeIndexedPng({width,height},indices,colors,{bitDepth:8,paletteCount:count});
    rows.push({layerId:layer.id,name:layer.name,opacity:layer.opacity,group,index,identity,axisX,axisY,width,height,palette,
      usedSlots:slots,fullyTransparent:slots.every(slot => colors[slot][3] === 0),
      pngHash:hash(bytes),indexPlaneHash:hash(indices),bytes});
  }
  const reviewHash = hash(JSON.stringify({evidence,stack,rows:rows.map(({bytes,...row}) => row)}));
  return {evidence,rows,hidden,reviewHash};
}

function revalidatePaintLayerExport(reviewed, current) {
  const fresh = planPaintLayerExport(current);
  if (!validHash(reviewed?.reviewHash) || reviewed.reviewHash !== fresh.reviewHash) {
    throw new Error('The layer export owner, artwork or output settings changed. Review the current plan again.');
  }
  return fresh;
}

module.exports = { planPaintLayerExport,revalidatePaintLayerExport };
