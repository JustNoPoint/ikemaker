'use strict';

const { resolvedSprite } = require('./sff_reader');

function paletteEvidence(archive, sprite, override) {
  const owner = resolvedSprite(archive, sprite);
  if ([11, 12].includes(owner.format) || [24, 32].includes(owner.colorDepth)) return { kind: 'truecolor' };
  if (Array.isArray(override)) return { kind: 'custom-preview' };
  const index = Number.isInteger(override) ? override : sprite.paletteIndex;
  const palette = archive.palettes[index];
  return palette ? { kind: Number.isInteger(override) ? 'preview' : 'stored',
    physicalIndex: index, group: palette.group, number: palette.number } : null;
}

function paletteEvidenceLabel(palette) {
  if (palette?.kind === 'truecolor') return 'Truecolor sprite';
  if (palette?.kind === 'custom-preview') return 'Custom palette preview';
  if (palette?.kind === 'stored' || palette?.kind === 'preview') {
    return (palette.kind === 'preview' ? 'Preview palette ' : 'Stored palette ') + palette.group + ',' + palette.number;
  }
  return '';
}

function sffLayerEvidence(sprite, item, palette, unsavedAxes) {
  const label = paletteEvidenceLabel(palette);
  return [
    'Sprite ' + sprite.group + ',' + sprite.number + ' · physical #' + sprite.index,
    label || 'Palette evidence unavailable',
    (unsavedAxes ? 'Unsaved SFF axis ' : 'Saved SFF axis ') + sprite.axisX + ',' + sprite.axisY,
    'Preview offset ' + item.x + ',' + item.y
  ].join(' · ');
}

module.exports = { paletteEvidence, paletteEvidenceLabel, sffLayerEvidence };
