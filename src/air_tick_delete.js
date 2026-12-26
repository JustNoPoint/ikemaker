'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { buildTickIndex, canonicalTickIntervals, locateIndexedTick } = require('./air_tick_selection');
const { rewriteElementTime } = require('./air_element_split');
const { tickFramePose } = require('./air_tick_edit');
const { successorOf } = require('./air_tick_property');
const { MAX_SOURCE_BYTES } = require('./air_collision_edit_plan');
const { duration: playbackDuration } = require('./air_playback');

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const unsupported = block => block?.boundaryBefore.some(item => item.startsWith('unsupported directive'));

function repeatTicks(action) {
  const { frames, loopStart } = action;
  if (frames.at(-1).rawTime === -1) return null;
  let total = 0;
  for (let index = loopStart; index < frames.length; index++) {
    total += playbackDuration(frames[index], index, frames.length);
  }
  return Number.isSafeInteger(total) ? total : undefined;
}

function planTickDeletion(source, { action, intervals, single }) {
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) throw new Error('This AIR source is too large for exact tick deletion.');
  const before = frameElementRanges(source, action);
  const { frames, loopStart, loopMarkers } = before.action;
  if (before.action.readOnly || loopMarkers.some(index => index >= frames.length)) {
    throw new Error('Choose an authored AIR Action with an unambiguous LoopStart.');
  }
  const index = buildTickIndex(before.action), chosen = canonicalTickIntervals(intervals, index);
  if (!chosen.length) throw new Error('Select at least one finite tick to delete.');
  if (single) {
    const location = locateIndexedTick(index, single.tick);
    if (!location || location.frameIndex !== single.frameIndex || location.offset !== single.offset ||
        chosen.length !== 1 || chosen[0].some(tick => tick !== single.tick)) {
      throw new Error('Choose one exact finite tick in the current authored AIR source.');
    }
  }

  const expectedTimes = frames.map(frame => frame.rawTime), changedBlocks = [];
  let interval = 0, deletedTicks = 0;
  for (const { frameIndex, start, endExclusive, duration } of index.segments) {
    while (chosen[interval]?.[1] < start) interval++;
    let removed = 0;
    while (chosen[interval]?.[0] < endExclusive) {
      const [first, last] = chosen[interval];
      removed += Math.min(last + 1, endExclusive) - Math.max(first, start);
      if (last >= endExclusive) break;
      interval++;
    }
    if (!removed) continue;
    const block = before.blocks[frameIndex], remaining = duration - removed;
    if (!remaining && (block.loopStart || loopMarkers.includes(frameIndex))) {
      throw new Error(`Deleting element ${frameIndex + 1} would remove its LoopStart. Move the marker explicitly in AIR Source first.`);
    }
    if (unsupported(block) || (!remaining && unsupported(before.blocks[frameIndex + 1]))) {
      throw new Error(`Element ${frameIndex + 1} has an unsupported AIR directive at the deletion boundary. Review it in AIR Source.`);
    }
    expectedTimes[frameIndex] = remaining || null;
    changedBlocks.push({ ...block, text: remaining ? rewriteElementTime(block.text, remaining) : '' });
    deletedTicks += removed;
  }

  const finiteTicksAfter = index.finiteTicks - deletedTicks;
  const hasHold = index.heldFrameIndex !== null;
  if (!finiteTicksAfter && (!hasHold || index.heldFrameIndex !== frames.length - 1)) {
    throw new Error('Tick deletion would leave no finite ticks or verified terminal hold.');
  }
  const removedElements = [], remapping = [], retained = [];
  expectedTimes.forEach((time, originalIndex) => {
    if (time === null) removedElements.push(originalIndex + 1);
    else retained.push(originalIndex);
    remapping.push({ from: originalIndex + 1, to: time === null ? null : retained.length });
  });

  const patchStart = changedBlocks[0].start, parts = [];
  let cursor = patchStart;
  for (const block of changedBlocks) {
    parts.push(source.slice(cursor, block.start), block.text);
    cursor = block.end;
  }
  const patch = { start: patchStart, end: cursor, text: parts.join('') };
  const output = applyActionPatches(source, [patch]);
  const after = frameElementRanges(output, action).action, afterIndex = buildTickIndex(after);
  const mapped = original => remapping[original].to === null ? null : remapping[original].to - 1;
  if (retained.length !== after.frames.length || afterIndex.finiteTicks !== finiteTicksAfter ||
      afterIndex.heldFrameIndex !== (hasHold ? mapped(index.heldFrameIndex) : null) ||
      !same(after.loopMarkers, loopMarkers.map(mapped)) || after.loopStart !== (loopMarkers.length ? mapped(loopStart) : 0)) {
    throw new Error('The deletion would change the surviving loop, hold, or duration unexpectedly. Nothing was written.');
  }
  for (const number of removedElements) {
    const target = successorOf(number - 1, frames.length, loopStart);
    if (mapped(target) !== null && frames[target].interpolate?.length) {
      throw new Error(`Deleting element ${number} would remove an interpolation predecessor of surviving element ${target + 1}. Review the timing in AIR Source.`);
    }
  }
  for (const [survivor, original] of retained.entries()) {
    if (after.frames[survivor].rawTime !== expectedTimes[original] ||
        !same(tickFramePose(frames[original]), tickFramePose(after.frames[survivor]))) {
      throw new Error(`Deleting these ticks would change surviving element ${original + 1} or its shared collision defaults. Nothing was written.`);
    }
    const oldTarget = successorOf(original, frames.length, loopStart);
    const newTarget = successorOf(survivor, after.frames.length, after.loopStart);
    if ((frames[oldTarget].interpolate?.length || after.frames[newTarget].interpolate?.length) &&
        (newTarget !== mapped(oldTarget) || expectedTimes[original] !== frames[original].rawTime)) {
      throw new Error(`Deleting these ticks would change the interpolation sampled from element ${original + 1}. Review the timing in AIR Source.`);
    }
  }

  const seam = locateIndexedTick(afterIndex, chosen[0][0]);
  const isolatedIndex = seam?.frameIndex ?? afterIndex.heldFrameIndex ?? afterIndex.segments.at(-1).frameIndex;
  return { action, patch, output, intervals: chosen, deletedTicks, removedElements, remapping,
    affectedFrom: removedElements[0] ?? null, isolatedIndex,
    finiteTicksBefore: index.finiteTicks, finiteTicksAfter, loopStartBefore: loopStart, loopStartAfter: after.loopStart,
    repeatTicksBefore: repeatTicks(before.action), repeatTicksAfter: repeatTicks(after), hasHold };
}

module.exports = { planTickDeletion };
