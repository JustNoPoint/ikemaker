'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { buildTickIndex, canonicalTickIntervals, locateIndexedTick } = require('./air_tick_selection');
const { rewriteElementTime, segmentElementBlock } = require('./air_element_split');
const { createTickCollisionCapture, MAX_SOURCE_BYTES } = require('./air_collision_edit_plan');
const { successorOf } = require('./air_tick_property');
const { tickFramePose } = require('./air_tick_edit');
const { sourceFingerprint } = require('./air_batch_scope');

const captured = new WeakMap();
const MAX_COPY_BYTES = MAX_SOURCE_BYTES / 2;
const hasInterpolation = frame => Boolean(frame?.interpolate?.length);
const hasUnsupported = block => block?.boundaryBefore.some(item => item.startsWith('unsupported directive'));
const eolFor = source => source.includes('\r\n') ? '\r\n' : '\n';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function authoredAction(source, action) {
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) throw new Error('This AIR source is too large for exact tick clipboard editing.');
  const ownership = frameElementRanges(source, action);
  if (ownership.action.readOnly || ownership.action.loopMarkers.length > 1 ||
      ownership.action.loopMarkers.some(index => index >= ownership.action.frames.length)) {
    throw new Error('Choose an authored AIR Action with an unambiguous LoopStart.');
  }
  return ownership;
}

function exactTick(index, single) {
  const location = single && locateIndexedTick(index, single.tick);
  if (!location || location.frameIndex !== single.frameIndex || location.offset !== single.offset) {
    throw new Error('Choose one exact finite tick in the current authored AIR source.');
  }
  return location;
}

function copiedPose(frame) {
  const pose = tickFramePose(frame);
  for (const key of Object.keys(pose)) {
    if (/^clsn[12](Default|Source)/.test(key)) delete pose[key];
  }
  return pose;
}

function captureTickRuns(source, { action, intervals, single }, capability) {
  if (!['stable-source-order', 'indexed-label'].includes(capability?.profile)) {
    throw new Error('Choose a verified collision allocation profile before copying ticks.');
  }
  const before = authoredAction(source, action), { frames, loopStart } = before.action;
  const index = buildTickIndex(before.action), chosen = canonicalTickIntervals(intervals, index);
  if (!chosen.length) throw new Error('Select at least one finite tick to copy.');
  if (single) {
    exactTick(index, single);
    if (chosen.length !== 1 || chosen[0].some(tick => tick !== single.tick)) throw new Error('The copied tick selection changed.');
  }
  const eol = eolFor(source), copyCollisions = createTickCollisionCapture(source, capability);
  const runs = [], poses = [];
  let interval = 0, tickCount = 0, bytes = 0;
  for (const { frameIndex, start, endExclusive, duration: originalDuration } of index.segments) {
    while (chosen[interval]?.[1] < start) interval++;
    if (!(chosen[interval]?.[0] < endExclusive)) continue;
    const frame = frames[frameIndex], block = before.blocks[frameIndex];
    if (![frame.group, frame.index, frame.x, frame.y].every(Number.isSafeInteger)) {
      throw new Error(`Element ${frameIndex + 1} has unsafe sprite or offset numbers. Review its AIR source before copying ticks.`);
    }
    if (hasUnsupported(block)) throw new Error(`Element ${frameIndex + 1} has an unsupported AIR directive. Review its source before copying ticks.`);
    if (hasInterpolation(frame) || hasInterpolation(frames[successorOf(frameIndex, frames.length, loopStart)])) {
      throw new Error(`Element ${frameIndex + 1} participates in interpolation. Copying this run would require preserving its sampled curve.`);
    }
    const { prefix, localText, row } = copyCollisions(frame, block, eol);
    if (/;[^\r\n]*\bIKEMaker link-except=/i.test(row)) {
      throw new Error(`Element ${frameIndex + 1} has a linked layer exception. Copy an authored tick without linked metadata.`);
    }
    const localPrefix = prefix.replace(/(^[ \t]*)LoopStart[ \t]*(;[^\r\n]*)?(\r\n|\n|$)/gim,
      (_line, indent, comment, ending) => comment ? indent + comment + ending : '');
    const pose = copiedPose(frame);
    while (chosen[interval]?.[0] < endExclusive) {
      const [from, to] = chosen[interval], first = Math.max(start, from), last = Math.min(endExclusive - 1, to);
      const duration = last - first + 1;
      const text = localPrefix + localText + (duration === originalDuration ? row : rewriteElementTime(row, duration));
      bytes += Buffer.byteLength(text, 'utf8');
      if (bytes > MAX_COPY_BYTES) throw new Error('The copied tick runs exceed the AIR clipboard size limit. Select fewer runs.');
      tickCount += duration;
      runs.push(Object.freeze({ frameIndex, first, last, duration, text }));
      poses.push(pose);
      if (to >= endExclusive) break;
      interval++;
    }
  }
  const clipboard = Object.freeze({ sourceAction: action, intervals: Object.freeze(chosen.map(Object.freeze)), runs: Object.freeze(runs), tickCount });
  captured.set(clipboard, { fingerprint: sourceFingerprint(source), poses });
  return clipboard;
}

function planTickRunInsertion(source, { action, single, side }, clipboard) {
  const evidence = captured.get(clipboard);
  if (!evidence || evidence.fingerprint !== sourceFingerprint(source)) throw new Error('Copy the tick runs again from this exact unchanged AIR source.');
  if (!['before', 'after'].includes(side)) throw new Error('Choose Before or After the selected tick.');
  const before = authoredAction(source, action), { frames, loopStart, loopMarkers } = before.action;
  const index = buildTickIndex(before.action);
  exactTick(index, single);
  const boundary = single.tick + (side === 'after' ? 1 : 0);
  const left = locateIndexedTick(index, boundary - 1), right = locateIndexedTick(index, boundary);
  const leftIndex = left?.frameIndex ?? -1, rightIndex = right?.frameIndex ?? leftIndex + 1;
  const split = leftIndex === rightIndex;
  const leftBlock = before.blocks[leftIndex], rightBlock = before.blocks[rightIndex];
  if (hasUnsupported(leftBlock) || hasUnsupported(rightBlock)) throw new Error('The insertion boundary has an unsupported AIR directive. Review it in Source.');
  if ((!split && rightIndex !== leftIndex + 1) || frames[rightIndex]?.rawTime === 0) {
    throw new Error('A zero-duration element makes this tick boundary ambiguous. Choose a different insertion point.');
  }
  if (!Number.isSafeInteger(index.finiteTicks + clipboard.tickCount)) throw new Error('The inserted runs would overflow the finite AIR tick count.');
  const eol = eolFor(source);
  const terminated = value => /[\r\n]$/.test(value) ? value : value + eol;
  const payload = clipboard.runs.map(run => terminated(run.text)).join('');
  let patch;
  if (split) {
    const children = segmentElementBlock(before, leftIndex, [right.offset, right.duration - right.offset], eol);
    patch = { start: leftBlock.start, end: leftBlock.end, text: terminated(children[0]) + payload + children[1] };
  } else {
    // Insert before the right element's anchored LoopStart and any shared
    // default declaration that its block deliberately excludes.
    const at = leftBlock?.end ?? before.range.headerEnd;
    const trivia = source.slice(at, rightBlock?.start ?? before.range.end);
    if (/^[ \t]*;/m.test(trivia)) throw new Error('An unattached comment makes this insertion boundary ambiguous. Review it in AIR Source.');
    patch = { start: at, end: at, text: (at > 0 && !/[\r\n]/.test(source[at - 1]) ? eol : '') + payload };
  }
  const output = applyActionPatches(source, [patch]);
  const after = authoredAction(output, action).action;
  const insertedRuns = clipboard.runs.length, isolatedIndex = split ? leftIndex + 1 : rightIndex;
  const added = insertedRuns + Number(split);
  const remapping = frames.map((_frame, frameIndex) => {
    const to = frameIndex + 1 + (frameIndex >= isolatedIndex ? added : 0);
    return split && frameIndex === leftIndex ? { from: frameIndex + 1, to, count: 2, toLast: to + insertedRuns + 1 }
      : { from: frameIndex + 1, to, count: 1 };
  });
  const mapped = frame => remapping[frame].to - 1;
  const afterIndex = buildTickIndex(after);
  if (after.frames.length !== frames.length + added || afterIndex.finiteTicks !== index.finiteTicks + clipboard.tickCount ||
      afterIndex.heldFrameIndex !== (index.heldFrameIndex === null ? null : mapped(index.heldFrameIndex)) ||
      !same(after.loopMarkers, loopMarkers.map(mapped))) {
    throw new Error('The insertion would change the original loop, hold, or duration unexpectedly. Nothing was written.');
  }
  for (const [frameIndex, original] of frames.entries()) {
    const mapping = remapping[frameIndex];
    const first = after.frames[mapping.to - 1], second = mapping.toLast && after.frames[mapping.toLast - 1];
    const pose = tickFramePose(original);
    if (!same(pose, tickFramePose(first)) || first.rawTime !== (second ? right.offset : original.rawTime) ||
        (second && (!same(pose, tickFramePose(second)) || second.rawTime !== original.rawTime - right.offset))) {
      throw new Error('The insertion would change an original element or shared collision default. Nothing was written.');
    }
    const oldTarget = successorOf(frameIndex, frames.length, loopStart);
    const newTarget = successorOf((mapping.toLast || mapping.to) - 1, after.frames.length, after.loopStart);
    if ((hasInterpolation(frames[oldTarget]) || hasInterpolation(after.frames[newTarget])) && newTarget !== mapped(oldTarget)) {
      throw new Error('The insertion would change an existing interpolation edge. Choose a boundary outside the interpolation.');
    }
  }
  for (const [index, run] of clipboard.runs.entries()) {
    const slot = isolatedIndex + index, inserted = after.frames[slot];
    if (hasInterpolation(after.frames[successorOf(slot, after.frames.length, after.loopStart)])) {
      throw new Error('The insertion would place copied ticks on an interpolation edge. Choose a different boundary.');
    }
    if (inserted.rawTime !== run.duration || !same(copiedPose(inserted), evidence.poses[index]) ||
        ['clsn1', 'clsn2'].some(group => inserted[group + 'Ownership'] !== 'element')) {
      throw new Error('The copied sprite properties or exact local collision records could not be verified. Nothing was written.');
    }
  }
  const hasHold = index.heldFrameIndex !== null;
  return { patch, output, action, boundary, side, insertedTicks: clipboard.tickCount, insertedRuns, remapping, isolatedIndex, added,
    affectedFrom: (split ? leftIndex : rightIndex) + 1, joinsLoop: !hasHold && isolatedIndex >= after.loopStart, hasHold };
}

module.exports = { captureTickRuns, planTickRunInsertion };
