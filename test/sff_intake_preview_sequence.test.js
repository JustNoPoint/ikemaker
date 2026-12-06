'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { rgbaPng } = require('../src/sff_reader');
const { encodeIndexedPng } = require('../src/palette_indexed_png');
const { stageQuickIndex } = require('../src/sff_quick_index_intake');
const { cumulativeTiming, resampleTiming, TICK_MS_60 } = require('../src/gif_air_model');
const { planPreviewSequence, createPreviewPlayback, updatePreviewPlayback, currentPreviewFrame } = require('../src/sff_intake_preview_sequence');
const { composePsdPreviewFrame } = require('../src/sff_intake_psd_composite');

const red = [255, 0, 0, 255];
const green = [0, 255, 0, 255];
const blue = [0, 0, 255, 255];
const clear = [0, 0, 0, 0];

test('GIF preview uses staged or selected output order and one frame provides both panes', () => {
  const sourceIds = ['first', 'second', 'third'];
  const sourceProvenance = [40, 100, 160].map((delayMs, sourceOrdinal) => ({
    role: 'gif-frame', sourceFile: 'animation.gif', sourceByteHash: 'gif-hash', sourceOrdinal, delayMs, timingAvailable: true,
  }));
  const admission = {
    paths: sourceIds.map(id => id + '.png'),
    admittedBuffers: [red, green, blue].map(color => rgbaPng(1, 1, Buffer.from(color))),
    sourceProvenance,
  };
  const finalRows = [2, 0, 1].map(ordinal => ({ ordinal, cropMode: 'none' }));
  const staged = stageQuickIndex(admission, { sourceIds, finalRows, settings: { transparency: { mode: 'alpha' } } });
  const selectedIds = Object.freeze(['first', 'third']);
  const plan = planPreviewSequence(staged.state.items, sourceProvenance, { selectedIds, timing: 'gif' });
  assert.deepEqual(plan.frames.map(({ id, position, durationMs }) => [id, position, durationMs]), [['third', 0, 160], ['first', 1, 40]]);
  const steps = planPreviewSequence(staged.state.items, sourceProvenance, { selectedIds, timing: 'cumulative' });
  assert.deepEqual(steps.frames.map(frame => frame.durationMs), cumulativeTiming([160, 40]).map(frame => frame.ticks * TICK_MS_60));
  const sampled = planPreviewSequence(staged.state.items, sourceProvenance, { selectedIds, timing: 'resampled' });
  assert.deepEqual(sampled.frames.map(frame => frame.durationMs), resampleTiming([160, 40]).map(frame => frame.ticks * TICK_MS_60));
  let state = updatePreviewPlayback(plan, createPreviewPlayback(), { type: 'play' });
  state = updatePreviewPlayback(plan, state, { type: 'tick', deltaMs: 160 });
  const identity = currentPreviewFrame(plan, state);
  const frame = staged.frame(identity.position);
  assert.equal(frame.id, 'first');
  assert.match(frame.original, /^data:image\/png;base64,/);
  assert.match(frame.indexed, /^data:image\/png;base64,/);
  state = updatePreviewPlayback(plan, state, { type: 'pause' });
  assert.equal(updatePreviewPlayback(plan, state, { type: 'tick', deltaMs: 80 }), state);
  state = updatePreviewPlayback(plan, state, { type: 'play' });
  state = updatePreviewPlayback(plan, state, { type: 'tick', deltaMs: 80 });
  assert.equal(state.playing, false);
  assert.equal(currentPreviewFrame(plan, state).id, 'first');
  assert.deepEqual(selectedIds, ['first', 'third']);
  assert.deepEqual(staged.state.items.map(item => item.id), ['third', 'first', 'second']);
  assert.throws(() => planPreviewSequence(staged.state.items, [], { timing: 'gif' }), /one GIF/);
  assert.throws(() => planPreviewSequence(staged.state.items, sourceProvenance.map(proof => ({ ...proof, delayMs: 0 })), { timing: 'gif' }), /positive delay/);
});

test('reduced motion starts paused and preserves explicit Play and frame navigation', () => {
  const plan = planPreviewSequence([{ id: 'a' }, { id: 'b' }], [], { durationMs: 25, loop: true });
  let state = createPreviewPlayback(true);
  assert.equal(updatePreviewPlayback(plan, state, { type: 'play' }), state);
  state = updatePreviewPlayback(plan, state, { type: 'seek', frame: 1 });
  assert.equal(currentPreviewFrame(plan, state).id, 'b');
  state = updatePreviewPlayback(plan, state, { type: 'play', explicit: true });
  assert.equal(state.playing, true);
  state = updatePreviewPlayback(plan, state, { type: 'reduced-motion', enabled: true });
  assert.equal(state.playing, false);
  state = updatePreviewPlayback(plan, state, { type: 'reduced-motion', enabled: false });
  assert.equal(state.playing, false);
  state = updatePreviewPlayback(plan, state, { type: 'play' });
  state = updatePreviewPlayback(plan, state, { type: 'tick', deltaMs: 25 });
  assert.equal(currentPreviewFrame(plan, state).id, 'a');
  state = updatePreviewPlayback(plan, state, { type: 'reduced-motion', enabled: true });
  assert.equal(state.playing, false);
});

test('PSD composite compares the same frame on its original canvas, including actual crop and indexed alpha', () => {
  const png = (...colors) => rgbaPng(colors.length, 1, Buffer.from(colors.flat()));
  const indexed = (slots, palette) => encodeIndexedPng({ width: slots.length, height: 1 }, Buffer.from(slots),
    Array.from({ length: 256 }, (_, i) => palette[i] || clear));
  const pairs = {
    base: { id: 'base', original: png(red, red, clear), indexed: indexed([1, 1, 0], [clear, red]) },
    top: { id: 'top', original: png(clear, blue, green), indexed: indexed([1], [clear, blue]), indexedBounds: { x: 1, y: 0, width: 1, height: 1 } },
    local: { id: 'local', original: png(blue, green), indexed: indexed([1, 2], [clear, blue, green]) },
  };
  const layers = [
    { id: 'top', renderOrder: 2, layout: 'canvas', visible: true, opacity: .5, opacityApplied: false, compose: 'over' },
    { id: 'base', renderOrder: 1, layout: 'canvas', visible: true, opacity: 1, opacityApplied: true },
    { id: 'local', renderOrder: 0, layout: 'local', x: -1, y: 0, visible: true, opacity: 1, opacityApplied: false },
    { id: 'hidden', visible: false },
    { id: 'matte', role: 'background', visible: true },
  ];
  const sourceIds = [];
  const composite = composePsdPreviewFrame({ id: 'psd-frame-4', width: 3, height: 1, layers }, id => {
    sourceIds.push(id);
    return pairs[id];
  });
  assert.equal(composite.id, 'psd-frame-4');
  assert.deepEqual(sourceIds, ['local', 'base', 'top']);
  assert.deepEqual([...composite.original], [...red, 127, 0, 128, 255, 0, 255, 0, 128]);
  assert.deepEqual([...composite.indexed], [...red, 127, 0, 128, 255, ...clear]);
  const bakedLayers = [{ ...layers[0], opacityApplied: true }, layers[1], layers[2]];
  const bakedBlue = [0, 0, 255, 128];
  const baked = composePsdPreviewFrame({ width: 3, height: 1, layers: bakedLayers }, id => id === 'top'
    ? { ...pairs.top, original: png(clear, bakedBlue, [0, 255, 0, 128]), indexed: indexed([1], [clear, bakedBlue]) }
    : pairs[id]);
  assert.deepEqual(baked.original, composite.original, 'opacity already baked into isolated alpha is not applied twice');
  assert.deepEqual(baked.indexed, composite.indexed);
  assert.throws(() => composePsdPreviewFrame({ width: 3, height: 1, layers }, () => pairs.top), /layer changed/);
  assert.throws(() => composePsdPreviewFrame({ width: 3, height: 1, layers: [{ ...layers[0], compose: 'multiply' }] }, () => pairs.top), /supported blend/);
  const oversized = Buffer.from(pairs.base.original);
  oversized.writeUInt32BE(4096, 16);
  oversized.writeUInt32BE(4096, 20);
  assert.throws(() => composePsdPreviewFrame({ width: 3, height: 1, layers: [layers[1]] }, () => ({ ...pairs.base, original: oversized })), /pixel safety limit/);
});
