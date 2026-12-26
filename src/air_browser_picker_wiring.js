'use strict';

// PROVISIONAL. Names the AIR Browser template's own draft state for the tracker.
// Probes return true (pending), false (none) or anything else (cannot tell).

const { createAirDraftTracker } = require('./air_browser_draft_status_client');

// Controls that only change what is shown; their values are not edits.
const NAVIGATION_IDS = ['browserAirFile', 'sort', 'filter', 'actionCategory', 'actionNamed', 'spriteGroupFilter', 'spriteGroup',
  'spriteFilter', 'spriteReviewFilter', 'spriteView', 'spriteShowThumbs', 'spriteThumbSize', 'animateThumbnails',
  'alignmentAction', 'alignmentElement', 'alignmentBefore', 'alignmentAfter', 'referenceScope', 'referenceStatus',
  'referenceFilter', 'collisionCategory', 'collisionRelation', 'collisionGroup', 'collisionElement', 'collisionSlot',
  'collisionRecord',
  // Target-range parameters for Add range; the real assistance draft is covered by the assistance probes.
  'assistStart', 'assistEnd'];

function draftTrackerClientScript() {
  return `const airDraftTracker=(${createAirDraftTracker.toString()})({document,navigationIds:${JSON.stringify(NAVIGATION_IDS)},
  ignore:node=>Boolean(node.dataset?.inspectorControl),probes:[
    ()=>globalThis.ikemenIsBusy()===true,
    ()=>globalThis.ikemenInspectorDraftPending?.(),
    ()=>Boolean(assistanceDraft&&assistanceProjection&&JSON.stringify(assistanceDraft)!==JSON.stringify(createAssistanceDraft(assistanceProjection))),
    ()=>Boolean(assistanceReview||assistanceApplyAuthority),
    ()=>Boolean(destinationReview||existingItem),
    ()=>queryConditionApplyAuthority!==null||queryConditionPendingApply>=0,
    ()=>runtimeApplyRequest>0,
    // A ready runtime-controller review: the reviewed diff has live Apply authority and the Apply button is enabled.
    ()=>Boolean(runtimeControllerApply.dataset.token)
  ]});`;
}

module.exports = { NAVIGATION_IDS, draftTrackerClientScript };
