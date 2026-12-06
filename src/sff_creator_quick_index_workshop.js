'use strict';

const { randomBytes } = require('node:crypto');

function verifyCreatorQuickIndexWorkshopDraft(retained, requested, fingerprint) {
  if (fingerprint(retained) !== fingerprint(requested)) {
    throw Error('The Creator draft changed or is still saving. Review the current shared palette before opening Palette Workshop.');
  }
  return retained;
}

function verifyCreatorQuickIndexRequestRevision(revision) {
  if (!Number.isSafeInteger(revision) || revision < 0) throw Error('The Quick Index preview revision is invalid. Review the current batch.');
}

function createCreatorQuickIndexWorkshopLease() {
  let active;
  return {
    open({ target, draftFingerprint, writer, reviewToken, request, markedIds }) {
      active = { lease: randomBytes(24).toString('hex'), target, draftFingerprint, writer, reviewToken,
        request: JSON.parse(JSON.stringify(request)), markedIds: [...markedIds] };
      return active.lease;
    },
    validate(handoff, { target, draftFingerprint, writer }) {
      const lease = handoff.returnContext.creatorIntake?.lease;
      if (active && active.lease !== lease) {
        throw Error('A newer Creator Quick Index session superseded this Palette Workshop review. Return from the newer review.');
      }
      if (!active || active.target !== target || active.draftFingerprint !== draftFingerprint
        || active.writer !== writer || active.reviewToken !== handoff.workshopReview?.token) {
        throw Error('The originating Creator draft, writer, or Quick Index review changed while Palette Workshop was open. Review the current batch again.');
      }
      return active;
    },
    close(lease) { if (active?.lease === lease) active = undefined; },
  };
}

module.exports = { createCreatorQuickIndexWorkshopLease, verifyCreatorQuickIndexWorkshopDraft, verifyCreatorQuickIndexRequestRevision };
