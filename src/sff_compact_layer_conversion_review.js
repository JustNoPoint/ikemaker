'use strict';

const path = require('node:path');
const { resolveLayerIntake } = require('./sff_quick_layer_admission');
const { prepareQuickLayerPalettes } = require('./sff_quick_layer_palettes');

const COMPACT_LAYER_PREPARATION = Symbol('compact named layer preparation');

function compactLayerDestination(proof, slot, settings) {
  const ordinal = Number(proof.sequenceOrdinal);
  const group = Number(settings.group) + 10000 * slot;
  const number = Number(settings.startIndex) + ordinal * (settings.numberingMode === 'stepped' ? 10 : 1);
  if (![group, number, ordinal].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 65535)) {
    throw Error('Named PSD layer identities must fit the SFF group/index range.');
  }
  return { group, number };
}

function prepareCompactLayerConversion(message, admission, archive, directory) {
  if (message.conversionDestination !== 'write') throw Error('Compact named layer conversion preview applies to Write SFF.');
  const admitted = resolveLayerIntake(admission, message.sourceIds, message.layerPlan);
  const provenance = admitted.sourceProvenance;
  const palettes = prepareQuickLayerPalettes({ buffers: admitted.admittedBuffers, provenance, archive, directory, baseGroup: Number(message.group) });
  const finalRows = provenance.map((proof, ordinal) => {
    const row = palettes.rows[ordinal];
    const { group, number } = compactLayerDestination(proof, row.slot, message);
    return { ordinal, identity: `${group},${number}`, cropMode: row.paletteChoice === 'true-color' ? 'none' : message.cropMode || 'none' };
  });
  const identities = new Set(finalRows.map(row => row.identity));
  if (identities.size !== finalRows.length) throw Error('Two named PSD layers use the same destination. Choose unique destinations and review again.');
  const occupied = archive.sprites.filter(sprite => identities.has(`${sprite.group},${sprite.number}`)).map(sprite => `${sprite.group},${sprite.number}`);
  if (occupied.length) throw Error(`Named PSD layer destinations already exist: ${occupied.slice(0, 8).join('; ')}${occupied.length > 8 ? '; more…' : ''}. Choose unused destinations and review again.`);
  const sources = provenance.map((proof, index) => ({
    id: proof.quickLayer.sourceId,
    label: proof.sourceLabel || `${path.basename(proof.sourceFile || admitted.paths[index])} · ${proof.layerMetadata?.name || `page ${proof.sourceOrdinal + 1}`}`,
    original: admitted.admittedBuffers[index],
    prepared: palettes.rows[index].paletteChoice === 'true-color' ? null : palettes.buffers[index],
    reviewIndexed: true
  }));
  return { admitted, palettes, sources, finalRows, provenance };
}

module.exports = { COMPACT_LAYER_PREPARATION, compactLayerDestination, prepareCompactLayerConversion };
