'use strict';

const path = require('path');
const { stageConversionReview } = require('./sff_conversion_review');
const { resolveCompactQuickIndex } = require('./sff_quick_index_admission');
const { planPreviewSequence } = require('./sff_intake_preview_sequence');

function masterMaskSummary(mask, finalRows) {
  if (!mask) return null;
  const rows = finalRows.map(row => mask.stats[row.ordinal]);
  return { key: mask.plan.key, scope: mask.plan.scope, tolerance: mask.plan.tolerance, warnings: mask.warnings,
    keyedPixels: rows.reduce((count,row) => count + row.keyedPixels,0),
    keyedPartialAlphaPixels: rows.reduce((count,row) => count + row.keyedPartialAlphaPixels,0) };
}

function createCompactConversionReview({ creator, targetPath, targetRevision, writer, admit, prepare }) {
  let retained;
  function input(message, original, prepared) {
    if (prepared.layerConversion) {
      const { sources, finalRows } = prepared.layerConversion;
      return { sources, finalRows, binding: { targetRevision, writer: writer(), destination: 'write',
        settings: creator.compactIntakeConfiguration({ ...message, palette:'image', separatePsdGroups:false }), layerPlan: message.layerPlan,
        palettes: prepared.layerConversion.palettes.review } };
    }
    if (!Array.isArray(original.paths) || original.paths.length !== original.admittedBuffers?.length ||
      original.paths.length !== original.sourceProvenance?.length || original.paths.length !== message.sourceIds?.length ||
      original.paths.length !== prepared.admittedBuffers?.length) throw Error('The prepared conversion batch changed. Review the selected images again.');
    const destination = message.conversionDestination;
    if (!['write', 'stage'].includes(destination)) throw Error('Choose Write SFF or Stage for Creator before reviewing the conversion.');
    const { draft } = creator.compactIntakeBaseDraft(targetPath, destination === 'write');
    const settings = { ...message, paletteChoice: prepared.palette, paletteMode: prepared.paletteMode, preferredWriter: writer() };
    const { finalRows, assignedPaletteIds, skipped } = resolveCompactQuickIndex(creator, draft, prepared, settings);
    const imagePalette = prepared.paletteMode === 'image';
    if (imagePalette && finalRows.some(row => assignedPaletteIds.get(row.sourceId) && original.admittedBuffers[row.ordinal][25] !== 3)) {
      throw Error('A retained Creator source has an explicit palette override. Clear the override in Creator before reviewing the image palette.');
    }
    const displayRows = imagePalette && message.reversed === true
      ? finalRows.map(row => ({ ...row, paletteTableOrder: 'reversed' })) : finalRows;
    return {
      sources: original.paths.map((filename, index) => {
        const proof = original.sourceProvenance[index];
        const name = path.basename(proof?.sourceFile || filename);
        return { id: message.sourceIds[index], label: name + (proof?.role && proof.role !== 'image' ? ` · ${proof.role} ${proof.sourceOrdinal}` : ''),
          reviewIndexed: String(original.palette).startsWith('master:'),
          original: original.admittedBuffers[index], prepared: prepared.admittedBuffers[index]?.[25] === 3 ? prepared.admittedBuffers[index] : null };
      }),
      finalRows: displayRows,
      binding: { targetRevision, writer: writer(), destination, palette: original.palette,
        settings: creator.compactIntakeConfiguration(settings), skipped,
        ...(prepared.masterMask ? { masterMask: prepared.masterMask.plan } : {}) }
    };
  }
  return {
    async handle(message) {
      const reply = { type: message.action, revision: message.revision, token: message.token,
        frameRequest: message.frameRequest, animationRequest: message.animationRequest, page: message.page };
      try {
        if (message.action === 'conversionReview') {
          retained = undefined;
          const original = admit(message);
          const prepared = await prepare(message, original);
          if (!prepared) throw Error('Conversion review cancelled. The selected images are unchanged.');
          try {
            const reviewInput = input(message, original, prepared.admission);
            const stage = stageConversionReview(reviewInput);
            const mask = masterMaskSummary(prepared.admission.masterMask, reviewInput.finalRows);
            const provenance = prepared.admission.layerConversion?.provenance || original.sourceProvenance;
            retained = { stage, revision: message.revision, provenance, mask, maskStats: prepared.admission.masterMask?.stats, partialMaskViewed: false };
            const first = stage && provenance[stage.state.items[0].index];
            const gif = Boolean(first?.sourceFile && first.sourceByteHash && stage.state.items.every(({ index }) => {
              const proof = provenance[index];
              return proof?.role === 'gif-frame' && proof.timingAvailable === true && proof.sourceFile === first.sourceFile && proof.sourceByteHash === first.sourceByteHash;
            }));
            const maskStart = mask && stage?.state.items.findIndex(item => retained.maskStats[item.index]?.keyedPartialAlphaPixels > 0);
            return { ...reply, state: stage ? { ...stage.state, animation: { gif }, ...(mask ? { masterMask: { ...mask, startPosition: maskStart } } : {}) } : { notRequired: true, items: [], pageCount: 0 } };
          } finally { prepared.dispose?.(); }
        }
        if (retained?.revision !== message.revision || retained?.stage?.state.token !== message.token) throw Error('The conversion preview changed. Review the current images.');
        if (message.action === 'conversionFrame') {
          const frame = retained.stage.frame(message.index);
          const mask = retained.maskStats?.[frame.admittedIndex];
          if (mask?.keyedPartialAlphaPixels) retained.partialMaskViewed = true;
          return { ...reply, frame: mask ? { ...frame, masterMask: mask } : frame };
        }
        if (message.action === 'conversionPage') return { ...reply, rows: retained.stage.page(message.page) };
        if (message.action === 'conversionAnimation') return { ...reply, plan: planPreviewSequence(retained.stage.state.items, retained.provenance, { selectedIds: message.selectedIds, timing: message.timing, loop: true }) };
        throw Error('Unknown conversion review action.');
      } catch (error) { return { ...reply, error: error.message }; }
    },
    assertCurrent(message, original, prepared) {
      if (!message.previewConversion) return;
      if ((message.action === 'buildNow') !== (message.conversionDestination === 'write')) throw Error('Review the conversion for this Write or Stage destination.');
      const fresh = input(message, original, prepared);
      const converted = fresh.finalRows.some(row => (fresh.sources[row.ordinal].original[25] !== 3 || fresh.sources[row.ordinal].reviewIndexed) && fresh.sources[row.ordinal].prepared);
      if (!converted && !message.conversionApproval?.token && !retained?.stage) return;
      if (!retained?.stage) throw Error('Review and open the indexed conversion before continuing.');
      retained.stage.assertCurrent(message.conversionApproval, fresh);
      if (retained.mask?.keyedPartialAlphaPixels && (!retained.partialMaskViewed || message.conversionApproval?.reviewedMaskPartialAlpha !== true)) {
        throw Error('Approve the reviewed partially transparent pixels made transparent by the selected key before importing.');
      }
    },
    reset() { retained = undefined; }
  };
}

module.exports = { createCompactConversionReview };
