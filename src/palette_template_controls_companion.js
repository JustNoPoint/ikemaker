'use strict';

const VIEW = 'ikemenPaletteTemplateCompanion';
const readOnly = new Set(['templateLayoutRequest','templateLayoutAssets']);
const mutators = new Set([
  'templatePlaceImage','templateRemoveImageFromCanvas','templateAddImageToCanvas','templateSwatchSettings',
  'templateLoadPalette','templateGroupGapSettings','templateFillerSettings','templateFillerDisplaySettings','templateDisplaySettings',
  'templateAnnotationColorSettings','templateBorderLineAdd','templateBorderLinesAdd','templateBorderLinesClear',
  'templateBorderHistoryUndo','templateBorderHistoryRedo','templateFinalizeForOrdering','templateSaveSheet',
  'templateSaveMergedImage','templateSaveLayeredPsd','templateContinuePaletteEditing'
]);

function authorize(message, model) {
  if (message?.type !== 'workspaceAction') return false;
  if (readOnly.has(message.action)) return true;
  if (!mutators.has(message.action)) return false;
  if (!model?.projectionHash || message.templateProjectionHash !== model.projectionHash || message.templateProjectionLayoutHash !== model.layoutHash) {
    throw Error('The template changed in the other window. Review the current canvas before editing.');
  }
  return true;
}

function mirrorProjection(message) {
  return {...message,model:{...message.model,placementRequestId:'',canvasMutationRequestId:''}};
}

module.exports = {VIEW,authorize,mirrorProjection};
