'use strict';

const { cumulativeTiming, resampleTiming, TICK_MS_60 } = require('./gif_air_model');

// Quick Index items are in reviewed output order. Their index points back into
// admission.sourceProvenance, while stage.frame takes the position in items.
function planPreviewSequence(items, provenance, options = {}) {
  const selected = options.selectedIds === undefined ? new Set(items.map(item => item.id)) : new Set(options.selectedIds);
  const ordered = items.flatMap((item, position) => selected.has(item.id) ? [{ id: item.id, position, proof: provenance[item.index] }] : []);
  if (!ordered.length || ordered.length !== selected.size) throw Error('Choose current staged frames for animation preview.');
  const mode = options.timing ?? 'uniform';
  let timeline;
  if (mode === 'uniform') {
    const durationMs = options.durationMs ?? 100;
    if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 86400000) throw Error('Choose a positive preview frame duration.');
    timeline = ordered.map((_, sourceIndex) => ({ sourceIndex, durationMs }));
  } else if (['gif', 'cumulative', 'resampled'].includes(mode)) {
    const first = ordered[0].proof;
    if (!first?.sourceFile || !first.sourceByteHash || ordered.some(({ proof }) => proof?.role !== 'gif-frame'
      || proof.sourceFile !== first.sourceFile || proof.sourceByteHash !== first.sourceByteHash || proof.timingAvailable !== true)) {
      throw Error('Choose frames with retained timing from one GIF, or use uniform timing.');
    }
    const delaysMs = ordered.map(({ proof }) => proof.delayMs);
    const timing = mode === 'resampled' ? resampleTiming(delaysMs) : cumulativeTiming(delaysMs);
    timeline = timing.map(({ sourceIndex, delayMs, ticks }) => ({ sourceIndex, durationMs: mode === 'gif' ? delayMs : ticks * TICK_MS_60 }));
  } else {
    throw Error('Choose uniform or GIF preview timing.');
  }
  let totalMs = 0;
  const frames = timeline.map(({ sourceIndex, durationMs }) => {
    const { id, position } = ordered[sourceIndex];
    totalMs += durationMs;
    return { id, position, durationMs, endMs: totalMs };
  });
  if (!Number.isFinite(totalMs) || totalMs <= 0) throw Error('Preview duration must be finite and positive.');
  return { frames, totalMs, loop: options.loop === true };
}

function createPreviewPlayback(reducedMotion = false) {
  return { elapsedMs: 0, playing: false, reducedMotion };
}

function updatePreviewPlayback(plan, state, event) {
  switch (event.type) {
    case 'play':
      if ((state.reducedMotion && event.explicit !== true) || plan.frames.length < 2) return state;
      return { ...state, elapsedMs: state.elapsedMs === plan.totalMs ? 0 : state.elapsedMs, playing: true };
    case 'pause':
      return { ...state, playing: false };
    case 'reduced-motion':
      return { ...state, reducedMotion: event.enabled === true, playing: event.enabled === true ? false : state.playing };
    case 'seek':
      if (!Number.isInteger(event.frame) || !plan.frames[event.frame]) throw Error('Choose a frame from the preview sequence.');
      return { ...state, elapsedMs: event.frame === 0 ? 0 : plan.frames[event.frame - 1].endMs };
    case 'tick': {
      if (!state.playing) return state;
      if (!Number.isFinite(event.deltaMs) || event.deltaMs < 0) throw Error('Preview elapsed time must be finite and non-negative.');
      const elapsedMs = plan.loop ? (state.elapsedMs + event.deltaMs % plan.totalMs) % plan.totalMs
        : Math.min(plan.totalMs, state.elapsedMs + event.deltaMs);
      return { ...state, elapsedMs, playing: plan.loop || elapsedMs < plan.totalMs };
    }
    default:
      throw Error('Unknown preview playback action.');
  }
}

function currentPreviewFrame(plan, state) {
  let low = 0;
  let high = plan.frames.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (plan.frames[middle].endMs <= state.elapsedMs) low = middle + 1;
    else high = middle;
  }
  return plan.frames[low];
}

module.exports = { planPreviewSequence, createPreviewPlayback, updatePreviewPlayback, currentPreviewFrame };
