'use strict';

exports.createReview = function createReview(provider, scope, resolve) {
  let approvals = new Map();
  let snapshotId = null;
  let generation = 0;
  let busy = false;

  function reset(projection) {
    approvals = new Map();
    generation += 1;
    snapshotId = (projection && projection.snapshotId) || null;
  }

  function register(key, node, decoration) {
    if (typeof key !== 'string' || !node) return undefined;
    if (
      node.nodeType === 'controller' &&
      decoration && typeof decoration.reviewController === 'string' &&
      node.controller && typeof node.controller.name === 'string' &&
      decoration.reviewController.toLowerCase() === node.controller.name.toLowerCase()
    ) {
      approvals.set(key, { node, kind: 'review' });
      return 'review';
    }
    if (
      node.nodeType === 'controllerGroup' &&
      decoration &&
      (node.status === 'new' || node.status === 'changed') &&
      decoration.reviewGroup === node.status &&
      provider.reviewStore?.available
    ) {
      approvals.set(key, { node, kind: 'clear' });
      return 'clear';
    }
    return undefined;
  }

  async function run(key, live) {
    if (busy) return undefined;
    const entry = approvals.get(key);
    if (!entry) return undefined;
    live(); // throws when stale
    const node = entry.node;
    if (resolve(key) !== node) return undefined;
    const ctx = scope();
    const gen = generation;
    const stillBound = () =>
      generation === gen &&
      approvals.get(key) === entry &&
      resolve(key) === node &&
      provider.reviewContext(scope()) === provider.reviewContext(ctx);
    const isCurrent = () => {
      try { live(); return stillBound(); } catch { return false; }
    };
    busy = true;
    try {
      if (entry.kind === 'review') {
        return await provider.reviewControllerFor(
          node.controller, ctx, snapshotId, isCurrent, node.dialect, { reviewOnly: true }
        );
      }
      return await provider.clearReviewGroupFor(node.status, ctx, snapshotId, isCurrent);
    } finally {
      busy = false;
    }
  }

  return { reset, register, run };
};