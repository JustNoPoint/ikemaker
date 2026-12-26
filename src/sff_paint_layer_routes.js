'use strict';

const PAINT_LAYER_ROUTES = Object.freeze({
  add: ['Add layer','spriteLayerAdd'],
  delete: ['Delete layer…','spriteLayerDelete'],
  duplicate: ['Duplicate layer','spriteLayerDuplicate'],
  mergeDown: ['Merge down','spriteLayerMerge'],
  mergeVisible: ['Merge visible…','spriteMergeVisible'],
  mergeAll: ['Merge all…','spriteMergeAll'],
  saveVisible: ['Save visible as sprites…','spriteSaveLayers'],
  play: ['Play layers','spritePlayLayers'],
  selectAll: ['Select all pixels','spriteSelectAllPixels'],
  deselect: ['Deselect pixels','spriteDeselectPixels'],
  invert: ['Invert pixel selection','spriteInvertPixels'],
  rotate: ['Rotate…','spriteRotatePixels'],
  flipHorizontal: ['Flip horizontally','spriteFlipPixelsX'],
  flipVertical: ['Flip vertically','spriteFlipPixelsY']
});

const PAINT_REPLACEMENT='reviewReplacement';

function paintFocusSupported(operation){return operation===PAINT_REPLACEMENT||Object.hasOwn(PAINT_LAYER_ROUTES,operation);}

function samePaintSprite(expected,actual) {
  return Boolean(expected&&actual&&Number.isSafeInteger(expected.physicalIndex)&&
    expected.physicalIndex===actual.physicalIndex&&expected.group===actual.group&&expected.number===actual.number);
}

function samePaintPalette(expected,actual){
  return Number.isSafeInteger(expected?.physicalIndex) ? samePaintSprite(expected,actual) : !Number.isSafeInteger(actual?.physicalIndex);
}

module.exports = { PAINT_LAYER_ROUTES,PAINT_REPLACEMENT,paintFocusSupported,samePaintSprite,samePaintPalette };
