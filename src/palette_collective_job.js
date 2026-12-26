'use strict';

function runCollectiveSteps(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

async function runCollectiveStepsAsync(steps, { signal, onProgress } = {}) {
  const abortIfNeeded = () => {
    if (signal?.aborted) throw Object.assign(new Error('Palette collective scan cancelled.'), { name: 'AbortError', code: 'ABORT_ERR' });
  };
  let lastPhase = '', stepsSinceYield = 0, deadline = 0;
  try {
    abortIfNeeded();
    for (let step = steps.next(); ; step = steps.next()) {
      abortIfNeeded();
      if (step.done) return step.value;
      const progress = step.value;
      if (progress.phase !== lastPhase || ++stepsSinceYield >= 8 || performance.now() >= deadline) {
        lastPhase = progress.phase;
        onProgress?.(progress);
        abortIfNeeded();
        await new Promise(resolve => setImmediate(resolve));
        abortIfNeeded();
        stepsSinceYield = 0;
        deadline = performance.now() + 8;
      }
    }
  } finally {
    steps.return();
  }
}

module.exports = { runCollectiveSteps, runCollectiveStepsAsync };
