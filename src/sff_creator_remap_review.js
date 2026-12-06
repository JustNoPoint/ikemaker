'use strict';

const { stageConversionReview } = require('./sff_conversion_review');
const { planPreviewSequence } = require('./sff_intake_preview_sequence');

function createCreatorRemapReview(prepare) {
  let retained;
  return {
    handle(message) {
      const reply = { type: message.type, revision: message.revision, token: message.token, frameRequest: message.frameRequest,
        animationRequest: message.animationRequest, page: message.page };
      try {
        if (message.type === 'conversionReview') {
          retained = undefined;
          const { previewInput, provenance } = prepare(message);
          const stage = stageConversionReview(previewInput);
          if (!stage) return { ...reply, state: { notRequired: true, items: [], pageCount: 0 } };
          retained = { stage, revision: message.revision, provenance };
          const first = provenance[stage.state.items[0].index];
          const gif = Boolean(first?.sourceFile && first.sourceByteHash && stage.state.items.every(({ index }) => {
            const proof = provenance[index];
            return proof?.role === 'gif-frame' && proof.timingAvailable === true && proof.sourceFile === first.sourceFile && proof.sourceByteHash === first.sourceByteHash;
          }));
          return { ...reply, state: { ...stage.state, animation: { gif } } };
        }
        if (!retained || retained.revision !== message.revision || retained.stage.state.token !== message.token) {
          throw Error('The conversion preview changed. Review the current marked images.');
        }
        if (message.type === 'conversionFrame') return { ...reply, frame: retained.stage.frame(message.index) };
        if (message.type === 'conversionPage') return { ...reply, rows: retained.stage.page(message.page) };
        if (message.type === 'conversionAnimation') return { ...reply, plan: planPreviewSequence(retained.stage.state.items, retained.provenance,
          { selectedIds: message.selectedIds, timing: message.timing, loop: true }) };
        throw Error('Unknown conversion review action.');
      } catch (error) {
        return { ...reply, error: error.message };
      }
    },
    assertCurrent(message, previewInput) {
      if (message.previewConversion !== true) return;
      if (message.conversionApproval?.token || previewInput.sources.some(source => source.original[25] !== 3)) {
        if (!retained) throw Error('Review and open the marked indexed conversion before applying it.');
        retained.stage.assertCurrent(message.conversionApproval, previewInput);
      }
    },
    reset() { retained = undefined; },
  };
}

module.exports = { createCreatorRemapReview };
