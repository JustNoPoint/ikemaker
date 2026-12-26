'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { rewriteElementTime, segmentElementBlock } = require('./air_element_split');
const { buildTickIndex, selectWholeElements, selectTickRuns, balancedDurations, MAX_AUTHORED_DURATION } = require('./air_tick_selection');
const { tickFramePose } = require('./air_tick_edit');
const { successorOf } = require('./air_tick_property');
const { duration: playbackDuration } = require('./air_playback');
const { MAX_SOURCE_BYTES } = require('./air_collision_edit_plan');

function playbackTiming(action) {
  const { frames, loopStart } = action, starts = [];
  let total = 0;
  for (const [index, frame] of frames.entries()) {
    starts.push(total);
    const duration = playbackDuration(frame, index, frames.length);
    if (duration === Infinity) return { starts, repeatStart: null, repeatTicks: null };
    if (!Number.isSafeInteger(frame.rawTime) || frame.rawTime < -1 || !Number.isSafeInteger(total + duration)) {
      throw new Error('The Action playback timing exceeds the exact duration range.');
    }
    total += duration;
  }
  const repeatStart = starts[loopStart], repeatTicks = total - repeatStart;
  return { starts, repeatStart: repeatTicks > 0 ? repeatStart : null, repeatTicks: repeatTicks > 0 ? repeatTicks : null };
}

function durationLabel(run, selectedRuns) {
  const element = `Element ${run.frameIndex + 1}`;
  return selectedRuns ? `${element}, selected ticks ${run.start}–${run.endExclusive - 1} (0-based),` : element;
}

function manualDurations(values, { elements, selectedTicks }, selectedRuns) {
  if (!Array.isArray(values) || values.length !== elements.length) {
    throw new Error(selectedRuns ? 'Enter one duration for each selected tick run.' : 'Enter one duration for each selected element.');
  }
  let total = 0;
  const durations = [];
  for (const [index, element] of elements.entries()) {
    const value = values[index];
    if (!Object.hasOwn(values, index) || !Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${durationLabel(element, selectedRuns)} needs a positive safe integer duration.`);
    }
    total += value;
    if (!Number.isSafeInteger(total)) throw new Error('The assigned duration total exceeds the safe integer range.');
    durations.push(value);
  }
  if (total !== selectedTicks) throw new Error(`Assigned durations must preserve the selected total of ${selectedTicks} ticks.`);
  return { durations, allocation: null };
}

function partitionDuration(start, duration, selected) {
  const parts = [];
  let cursor = start;
  for (const run of selected) {
    if (run.assigned === run.duration) continue;
    if (cursor < run.start) parts.push({ start: cursor, endExclusive: run.start, duration: run.start - cursor });
    parts.push({ start: run.start, endExclusive: run.endExclusive, duration: run.assigned });
    cursor = run.endExclusive;
  }
  const endExclusive = start + duration;
  if (cursor < endExclusive) parts.push({ start: cursor, endExclusive, duration: endExclusive - cursor });
  return parts;
}

function commentLines(text) {
  return text.split(/\r?\n/).filter(line => line.includes(';')).length;
}

function durationRows({ selections, remapping, partitions, oldTiming, newTiming, frames, after, selectedRuns }) {
  const elementChanges = [], runChanges = [];
  for (const [index, frame] of frames.entries()) {
    const firstChild = remapping[index].to - 1;
    const parts = partitions.get(index);
    const startBefore = oldTiming.starts[index], startAfter = newTiming.starts[firstChild];
    const durationBefore = frame.rawTime;
    const durationAfter = parts ? parts.reduce((total, part) => total + part.duration, 0) : after.frames[firstChild].rawTime;
    if (startBefore !== startAfter || durationBefore !== durationAfter || remapping[index].count > 1) {
      elementChanges.push({ element: index + 1, selected: selections.has(index), durationBefore, durationAfter, startBefore, startAfter });
    }
    if (!selectedRuns) continue;
    let child = 0;
    for (const run of selections.get(index) || []) {
      while (parts && run.start >= parts[child].endExclusive) child++;
      const offset = run.start - (parts?.[child].start ?? startBefore);
      const runStartAfter = newTiming.starts[firstChild + child] + offset;
      runChanges.push({ element: index + 1, childElement: firstChild + child + 1,
        startBefore: run.start, endBefore: run.endExclusive - 1, durationBefore: run.duration,
        startAfter: runStartAfter, endAfter: runStartAfter + run.assigned - 1, durationAfter: run.assigned });
    }
  }
  return { elementChanges, runChanges };
}

function planTickRedistribution(source, request) {
  const { action, intervals } = request, manual = Object.hasOwn(request, 'durations');
  const selectedRuns = Object.hasOwn(request, 'allocationScope') && request.allocationScope === 'selected-runs';
  if (Object.hasOwn(request, 'allocationScope') && (!selectedRuns || !manual)) {
    throw Error('Choose an explicit duration for each selected tick run.');
  }
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) throw new Error('This AIR source is too large for exact duration balancing.');
  const before = frameElementRanges(source, action);
  const { frames, loopStart, loopMarkers } = before.action;
  if (before.action.readOnly || loopMarkers.some(index => index >= frames.length)) {
    throw new Error('Choose an authored AIR Action with an unambiguous LoopStart.');
  }
  const index = buildTickIndex(before.action);
  const scope = (selectedRuns ? selectTickRuns : selectWholeElements)(intervals, index, frames.length);
  const { durations, allocation } = manual ? manualDurations(request.durations, scope, selectedRuns) : balancedDurations(scope);
  const selections = new Map(), partitions = new Map();
  for (const [position, run] of scope.elements.entries()) {
    const assigned = durations[position];
    if (assigned > MAX_AUTHORED_DURATION) {
      throw Error(`${durationLabel(run, selectedRuns)} cannot exceed ${MAX_AUTHORED_DURATION} ticks in one authored element.`);
    }
    if (!selections.has(run.frameIndex)) selections.set(run.frameIndex, []);
    selections.get(run.frameIndex).push({ ...run, assigned });
  }

  const oldTiming = playbackTiming(before.action), remapping = [], expected = [], pieces = [];
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  let start = null, end, isolatedIndex, duplicateCommentLines = 0;
  for (const [frameIndex, frame] of frames.entries()) {
    const firstChild = expected.length, runs = selections.get(frameIndex);
    let count = 1;
    if (runs?.some(run => run.duration !== run.assigned)) {
      const block = before.blocks[frameIndex];
      const target = successorOf(frameIndex, frames.length, loopStart);
      if (frames[target].interpolate?.length) {
        throw Error(`Changing element ${frameIndex + 1}'s duration would change interpolation into element ${target + 1}. Review its timing in AIR Source.`);
      }
      if (block.boundaryBefore.some(item => item.startsWith('unsupported directive'))) {
        throw Error(`Element ${frameIndex + 1} has an unsupported AIR directive at its timing boundary. Review it in AIR Source.`);
      }
      const parts = partitionDuration(oldTiming.starts[frameIndex], frame.rawTime, runs);
      if (parts.some(part => part.duration > MAX_AUTHORED_DURATION)) {
        throw Error(`A child of element ${frameIndex + 1} would exceed ${MAX_AUTHORED_DURATION} ticks. Review the durations in AIR Source.`);
      }
      partitions.set(frameIndex, parts);
      count = parts.length;
      let children = [block.text];
      if (count > 1) {
        if (/;[^\r\n]*\bIKEMaker\s+(?:generated layer animation\b|link-except\s*=)/i.test(block.text)) {
          throw Error(`Splitting element ${frameIndex + 1} would duplicate linked or generated metadata. Review it in AIR Source.`);
        }
        children = segmentElementBlock(before, frameIndex, parts.map(part => part.endExclusive - part.start), eol);
        duplicateCommentLines += children.reduce((total, child) => total + commentLines(child), 0) - commentLines(block.text);
      }
      if (start === null) {
        start = block.start;
        isolatedIndex = firstChild;
      } else pieces.push(source.slice(end, block.start));
      for (const [child, part] of parts.entries()) {
        const originalDuration = part.endExclusive - part.start;
        pieces.push(part.duration === originalDuration ? children[child] : rewriteElementTime(children[child], part.duration));
        expected.push({ frame, rawTime: part.duration });
      }
      end = block.end;
    } else expected.push({ frame, rawTime: frame.rawTime });
    remapping.push({ from: frameIndex + 1, to: firstChild + 1, count });
  }
  if (start === null) {
    throw Error(selectedRuns ? 'The assigned durations already match the selected tick runs.' :
      manual ? 'The assigned durations already match the selected elements.' : 'The selected element durations are already balanced.');
  }
  const patch = { start, end, text: pieces.join('') };
  const output = applyActionPatches(source, [patch]), after = frameElementRanges(output, action).action;
  const afterIndex = buildTickIndex(after);
  const mapped = frameIndex => frameIndex === null ? null : remapping[frameIndex].to - 1;
  if (expected.length !== after.frames.length || afterIndex.finiteTicks !== index.finiteTicks ||
      afterIndex.heldFrameIndex !== mapped(index.heldFrameIndex) || after.loopStart !== mapped(loopStart) ||
      JSON.stringify(after.loopMarkers) !== JSON.stringify(loopMarkers.map(mapped)) ||
      expected.some(({ frame, rawTime }, child) => after.frames[child].rawTime !== rawTime ||
        JSON.stringify(tickFramePose(frame)) !== JSON.stringify(tickFramePose(after.frames[child])))) {
    throw Error('Redistributing durations would change another authored property, collision default, loop marker, or hold. Nothing was written.');
  }

  const newTiming = playbackTiming(after);
  const { elementChanges, runChanges } = durationRows({ selections, remapping, partitions, oldTiming, newTiming, frames, after, selectedRuns });

  return {
    action: before.action.number, patch, output, intervals: scope.intervals,
    selectedElements: Array.from(selections.keys(), frameIndex => frameIndex + 1), elementChanges,
    selectedTicks: scope.selectedTicks, allocationMode: manual ? 'manual' : 'balanced', targetDurations: durations, allocation,
    allocationScope: selectedRuns ? 'selected-runs' : 'whole-elements', runChanges, remapping, isolatedIndex,
    added: expected.length - frames.length, duplicateCommentLines,
    finiteTicksBefore: index.finiteTicks, finiteTicksAfter: afterIndex.finiteTicks,
    repeatStartBefore: oldTiming.repeatStart, repeatStartAfter: newTiming.repeatStart,
    repeatTicksBefore: oldTiming.repeatTicks, repeatTicksAfter: newTiming.repeatTicks,
    affectedFrom: remapping.find(row => row.count > 1)?.from ?? null
  };
}

module.exports = { planTickRedistribution };
