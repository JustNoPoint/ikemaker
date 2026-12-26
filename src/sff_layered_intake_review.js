'use strict';

const { createHash } = require('node:crypto');
const { basename } = require('node:path');
const { planSpriteIntake } = require('./sff_creator_model');
const { decodePng } = require('./palette_index_organizer_model');
const { analyzeQuickIndex, materializeQuickIndex } = require('./sff_quick_index');
const { analyzeExactMasterImages, materializeExactMaster } = require('./sff_master_intake');
const { cropIndexedPng8 } = require('./sff_crop_source');
const { rgbaPng, paletteRgba } = require('./sff_reader');
const { applyTransparencyMask } = require('./sff_intake_transparency');
const { composePsdPreviewFrame } = require('./sff_intake_psd_composite');
const { planPreviewSequence } = require('./sff_intake_preview_sequence');

const hash = value => createHash('sha256').update(value).digest('hex');
const dataUri = buffer => 'data:image/png;base64,' + buffer.toString('base64');

function planLayerDestinations(admission, settings, archive) {
  const proofs = admission.sourceProvenance, occupied = archive.sprites.map(row => `${row.group},${row.number}`), resolved = new Map(), skipped = [], layerOwners = new Map();
  for (const layer of settings.artworkRows) {
    const { numbering, registration } = layer.settings;
    const sources = proofs.flatMap((proof, index) => proof.quickLayer.layerKey === layer.key ? [{ id: proof.quickLayer.sourceId,
      name: `${basename(proof.sourceFile || admission.paths[index])} · ${proof.layerMetadata?.name || layer.name}`, width: admission.admittedBuffers[index].readUInt32BE(16), height: admission.admittedBuffers[index].readUInt32BE(20),
      sequenceOrdinal: proof.sequenceOrdinal, index }] : []);
    const overrides = Object.fromEntries(sources.map(source => [source.id, { group: numbering.group, number: numbering.startIndex + source.sequenceOrdinal * numbering.step }]));
    const plan = planSpriteIntake(sources, { ...numbering, anchor: registration.anchor, offsetX: registration.offsetX, offsetY: registration.offsetY, overrides }, occupied);
    if (plan.conflicts.length) {
      const conflict = plan.conflicts[0], previous = layerOwners.get(conflict.identity);
      if (previous) throw Error(`${layer.name} and ${previous} both request sprite ${conflict.identity}. Choose distinct destinations or a deliberate conflict policy.`);
      throw Error(`${layer.name}: ${conflict.identity || ''} ${conflict.reason}`);
    }
    for (const row of plan.skipped) skipped.push({ label: layer.name, sourceId: row.sourceId, identity: row.identity });
    for (const row of plan.ready) {
      occupied.push(row.identity);
      layerOwners.set(row.identity, layer.name);
      resolved.set(row.sourceId, { ...row, sourceIndex: row.source.index, layerKey: layer.key, cropMode: registration.cropMode });
    }
  }
  return { rows: proofs.map(proof => resolved.get(proof.quickLayer.sourceId)).filter(Boolean), skipped };
}

function policyFor(settings, sources, admission) {
  const { mode, corner, color, sourceId, scope, tolerance } = settings;
  if (mode === 'background') {
    const swatch = paletteSwatch(sources, admission);
    if (!swatch) throw Error('Assign a reviewed one-color PSD background before using its color as a key.');
    return { mode:'explicit', color:swatch, scope, tolerance };
  }
  const sourceIndex = sourceId ? sources.findIndex(row => row.sourceId === sourceId) : 0;
  if (mode === 'corner' && sourceIndex < 0) throw Error('The sampled PSD layer was skipped. Choose another corner source.');
  return { mode, corner, color, sourceIndex, scope, tolerance };
}

function paletteSwatch(rows, admission) {
  const colors = rows.map(row => admission.sourceProvenance[row.sourceIndex].quickLayer.transparencyKey).filter(Boolean);
  if (colors.some(color => color.join(',') !== colors[0].join(','))) throw Error('Layers sharing a palette have different transparency background swatches. Review the background roles.');
  return colors[0];
}

function stageLayeredIntake(admission, review, archive, options = {}) {
  const { rows, skipped } = planLayerDestinations(admission, review, archive);
  if (!rows.length) throw Error('Every selected artwork layer was skipped. Choose available sprite destinations.');
  const profileByKey = new Map(review.artworkRows.map(row => [row.key, row.settings]));
  const slotsByKey = new Map(review.artworkRows.map(row => [row.key, row.slot]));
  const converted = new Map(), warnings = [], partial = [];
  const occupiedPalettes = new Set(archive.palettes.map(palette => `${palette.group},${palette.number}`));
  for (const batch of review.paletteBatches) {
    const sources = rows.filter(row => batch.sourceIds.includes(row.sourceId));
    if (!sources.length) continue;
    const images = sources.map(row => decodePng(admission.admittedBuffers[row.sourceIndex]));
    const quick = analyzeQuickIndex(images, { order: batch.order, transparency: policyFor(batch.transparency, sources, admission) });
    if (quick.review.overflow) throw Error(quick.review.warnings.at(-1));
    const swatch = paletteSwatch(sources, admission);
    if (swatch && !quick.review.transparency.key) quick.colors[0] = [...swatch, 0];
    const buffers = materializeQuickIndex(quick, { supportsPartialAlpha: options.supportsPartialAlpha === true, reviewedPartialAlpha: true });
    if (quick.review.partialAlphaPixels) partial.push(...sources.map(source => source.sourceId));
    warnings.push(...quick.review.warnings);
    const group = batch.identity.group ?? (batch.mode === 'shared' ? 1 : 65000 + slotsByKey.get(batch.layerKeys[0]));
    let number = batch.identity.index ?? 0;
    if (batch.identity.index === null) while (occupiedPalettes.has(`${group},${number}`)) number++;
    const paletteId = `${group},${number}`;
    if (number > 65535 || occupiedPalettes.has(paletteId)) throw Error(`Palette ${paletteId} is occupied or unavailable. Choose an unused palette identity.`);
    occupiedPalettes.add(paletteId);
    sources.forEach((row, index) => converted.set(row.sourceId, { bytes: buffers[index], mode: 'generated', paletteId, paletteName: batch.identity.name }));
  }
  for (const [key, settings] of profileByKey) {
    const sources = rows.filter(row => row.layerKey === key), mode = settings.palette.mode;
    if (!sources.length || !['master', 'true-color'].includes(mode)) continue;
    const images = sources.map(row => decodePng(admission.admittedBuffers[row.sourceIndex]));
    if (mode === 'true-color') {
      const mask = applyTransparencyMask(images, policyFor(settings.transparency, sources, admission));
      if (mask.totals.keyedPartialAlphaPixels) partial.push(...sources.map(source => source.sourceId));
      warnings.push(...mask.warnings);
      sources.forEach((row, index) => {
        const image = mask.images[index];
        converted.set(row.sourceId, { mode, bytes: rgbaPng(image.width, image.height, image.rgba) });
      });
      continue;
    }
    const matches = archive.palettes.filter(palette => `${palette.group},${palette.number}` === settings.palette.masterId);
    if (matches.length !== 1) throw Error(`Exact master palette ${settings.palette.masterId} is missing or ambiguous.`);
    const master = analyzeExactMasterImages(images, paletteRgba(archive, matches[0].index), { transparency: policyFor(settings.transparency, sources, admission) });
    if (master.ambiguities.length) throw Error(`Master ${settings.palette.masterId} has ambiguous used indexes. Review those choices before importing this layer.`);
    const buffers = materializeExactMaster(master, {}, { reviewedPartialAlpha: true });
    warnings.push(...(master.transparency?.warnings || []));
    if (master.partialAlpha?.keyedPartialAlphaPixels || master.partialAlpha?.retainedPartialAlphaPixels) partial.push(...sources.map(source => source.sourceId));
    sources.forEach((row, index) => converted.set(row.sourceId, { mode, paletteId: settings.palette.masterId, bytes: buffers[index] }));
  }
  const token = hash(JSON.stringify([options.targetRevision, options.airProof, review, rows.map(row => [row.sourceId, row.identity, row.cropMode]), admission.admittedBuffers.map(hash)]));
  const frames = new Map(rows.map(row => {
    const output = converted.get(row.sourceId);
    if (!output) throw Error('A reviewed PSD artwork row lost its palette scope.');
    const andCrop = row.cropMode !== 'none' ? cropIndexedPng8(output.bytes) : null;
    return [row.sourceId, { bytes: andCrop?.buffer || output.bytes, bounds: andCrop?.bounds || null }];
  }));
  const state = { token, skipped, warnings: [...new Set(warnings)], requiresPartialAlphaReview: partial.length > 0,
    items: rows.map(row => ({ id: row.sourceId, layerKey: row.layerKey, label: row.source.name, identity: row.identity,
      preview: profileByKey.get(row.layerKey).preview.enabled, mode: converted.get(row.sourceId).mode, paletteId: converted.get(row.sourceId).paletteId })), artwork: review.artworkRows.map(row => ({ key: row.key, name: row.name, slot: row.slot,
        palette: row.settings.palette.mode, air: row.settings.air.enabled ? { target:row.settings.air.target, action:row.settings.air.action, operation:row.settings.air.operation } : null, bake: row.settings.bake.enabled })) };
  const documents = new Map();
  for (const row of rows) {
    const proof = admission.sourceProvenance[row.sourceIndex], source = proof.sourceFile;
    if (!documents.has(source)) documents.set(source, []);
    documents.get(source).push({ row, layer:proof.layerMetadata });
  }
  const compositions = new Map();
  for (const [source, layers] of documents) {
    const available = layers.length > 1 && layers.some(({ row }) => profileByKey.get(row.layerKey).preview.enabled) && layers.every(({ layer }) =>
      layer?.metadataKnown?.visibility && layer.metadataKnown.opacity && layer.metadataKnown.blend && Number.isSafeInteger(layer.index));
    if (available) compositions.set(`psd:${compositions.size}`, { label:basename(source), layers });
  }
  state.composites = [...compositions].map(([id, { label }]) => ({ id, label }));
  state.playback = Object.fromEntries([
    ...review.artworkRows.map(layer => [`layer:${layer.key}`, state.items.filter(row => row.layerKey === layer.key && row.preview && row.mode !== 'true-color')]),
    ['composite', state.composites]
  ].filter(([, items]) => items.length > 1).map(([key, items]) => [key, planPreviewSequence(items, [], { timing:'uniform', loop:true }).frames]));
  return {
    state,
    airReady: rows.map(row => ({ sourceId:row.sourceId, group:row.group, number:row.number, layerKey:row.layerKey, source:{ name:row.source.name } })),
    frame(id, stack) {
      if (compositions.has(id)) {
        if (!['top-first','bottom-first'].includes(stack)) throw Error('Review whether PSD page 1 is the top or bottom artwork layer.');
        const { layers } = compositions.get(id), first = layers[0].row.source;
        const result = composePsdPreviewFrame({ id, width:first.width, height:first.height, layers:layers.map(({ row, layer }) => ({ id:row.sourceId,
          renderOrder:stack === 'top-first' ? -layer.index : layer.index, layout:'canvas', visible:layer.visible,
          opacity:layer.opacity, opacityApplied:true, compose:layer.compose })) }, sourceId => {
          const source = layers.find(({ row }) => row.sourceId === sourceId).row, frame = frames.get(sourceId);
          return { id:sourceId, original:admission.admittedBuffers[source.sourceIndex], indexed:frame.bytes, indexedBounds:frame.bounds };
        });
        return { id, layerKeys:layers.filter(({ layer }) => layer.visible !== false).map(({ row }) => row.layerKey), width:result.width,height:result.height,
          original:dataUri(rgbaPng(result.width,result.height,result.original)), indexed:dataUri(rgbaPng(result.width,result.height,result.indexed)) };
      }
      const row = rows.find(item => item.sourceId === id), frame = frames.get(id);
      if (!frame || !row || !profileByKey.get(row.layerKey).preview.enabled || converted.get(id).mode === 'true-color') throw Error('Enable indexed preview for this artwork layer.');
      const original = admission.admittedBuffers[row.sourceIndex];
      return { id, layerKeys:[row.layerKey], width: original.readUInt32BE(16), height: original.readUInt32BE(20), indexedBounds: frame.bounds,
        original: dataUri(original), indexed: dataUri(frame.bytes) };
    },
    apply(approval) {
      if (approval?.token !== token) throw Error('PSD layer settings or admitted rows changed. Review the batch again.');
      if (state.requiresPartialAlphaReview && approval.reviewedPartialAlpha !== true) throw Error('Review the partially transparent PSD artwork before importing.');
      return { rows: rows.map(row => ({ ...row, ...converted.get(row.sourceId) })), airRows: review.airRows, bake: review.bake, skipped, settingsByLayer: profileByKey };
    }
  };
}

module.exports = { planLayerDestinations, stageLayeredIntake };
