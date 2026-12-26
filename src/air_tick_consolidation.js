'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { rewriteElementTime } = require('./air_element_split');
const { buildTickIndex, selectWholeElements } = require('./air_tick_selection');
const { tickFramePose } = require('./air_tick_edit');
const { successorOf } = require('./air_tick_property');
const { MAX_SOURCE_BYTES } = require('./air_collision_edit_plan');

const ownedLoopLine = /^[ \t]*LoopStart[ \t]*(?:;[^\r\n]*)?(?:\r\n|\n|$)/gim;
const ownedInterpolationLine = /^[ \t]*Interpolate[ \t]+(?:offset|scale|angle|blend)[ \t]*(?:;[^\r\n]*)?(?:\r\n|\n|$)/gim;
const annotatedMetadata = /;[^\r\n]*\bIKEMaker\s+(?:generated layer animation\b|link-except\s*=)/i;
const ending = /(?:\r\n|\n)$/;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
// IKEMEN reads an individual AIR duration as a signed 32-bit integer.
const MAX_AUTHORED_DURATION = 2147483647;

function equivalentBody(text) {
  return rewriteElementTime(text, 1).replace(ending, '');
}

function bareTokens(text) {
  const row = text.replace(ending, '');
  if (/[;\r\n]/.test(row)) return null;
  return rewriteElementTime(row, 1).split(',').map(field => field.trim());
}

function loopTick(action) {
  return action.frames.slice(0, action.loopStart).reduce((total, frame) => total + Math.max(frame.rawTime, 0), 0);
}

function planTickConsolidation(source, { action, intervals }) {
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) throw Error('This AIR source is too large for exact tick consolidation.');
  const before = frameElementRanges(source, action);
  const { frames, loopStart, loopMarkers } = before.action;
  if (before.action.readOnly || loopMarkers.some(index => index >= frames.length)) {
    throw Error('Choose an authored AIR Action with an unambiguous LoopStart.');
  }
  const index = buildTickIndex(before.action);
  if (index.heldFrameIndex !== null && index.heldFrameIndex !== frames.length - 1) {
    throw Error('Consolidation requires any hold to be the last element. Review the nonterminal hold in AIR Source.');
  }
  const { intervals: chosen, elements, selectedTicks } = selectWholeElements(intervals, index, frames.length);
  const first = elements[0].frameIndex, last = elements.at(-1).frameIndex;
  if (chosen.length !== 1 || last - first + 1 !== elements.length) {
    throw Error('Select contiguous whole elements without crossing a zero-duration element.');
  }
  if (selectedTicks > MAX_AUTHORED_DURATION) {
    throw Error(`The merged element would exceed ${MAX_AUTHORED_DURATION} ticks. Select a shorter run of whole elements.`);
  }
  const anchor = before.blocks[first], anchorPose = tickFramePose(frames[first]);
  const anchorBody = anchor.text.replace(ownedLoopLine, '').replace(ownedInterpolationLine, '');
  const normalizedAnchor = equivalentBody(anchorBody);
  const anchorTokens = bareTokens(anchorBody);
  let duplicateCommentLines = 0;
  for (let at = first; at <= last; at++) {
    const block = before.blocks[at], label = `Element ${at + 1}`;
    if (block.boundaryBefore.some(boundary => boundary.startsWith('unsupported directive'))) {
      throw Error(`${label} has an unsupported AIR directive at the consolidation boundary. Review it in AIR Source.`);
    }
    if (annotatedMetadata.test(block.text)) {
      throw Error(`${label} contains linked or generated metadata. Review it in AIR Source.`);
    }
    if (at === first) continue;
    if (block.loopStart || loopMarkers.includes(at)) {
      throw Error(`${label} owns a LoopStart. Keep that element boundary or move the marker explicitly in AIR Source.`);
    }
    if (block.boundaryBefore.some(boundary => /Default changes/.test(boundary))) {
      throw Error(`${label} changes a shared collision default. Keep that boundary or review it in AIR Source.`);
    }
    if (block.interpolation.length) {
      throw Error(`${label} starts an interpolation inside the selection. Keep that boundary or review it in AIR Source.`);
    }
    const gap = source.slice(before.blocks[at - 1].end, block.start);
    if (annotatedMetadata.test(gap)) throw Error(`${label} has linked or generated metadata at the boundary.`);
    if (gap.includes(';')) throw Error(`${label} has a comment between selected elements. Review its ownership in AIR Source.`);
    if (gap.trim()) throw Error(`${label} has an unsupported AIR directive at the consolidation boundary.`);
    if (equivalentBody(block.text) !== normalizedAnchor && !(anchorTokens && same(bareTokens(block.text), anchorTokens))) {
      if (block.text.includes(';') || anchorBody.includes(';')) {
        throw Error(`${label} has a comment or annotated authored block that is not an exact duplicate. Review it in AIR Source.`);
      }
      throw Error(`${label} has different authored fields or collision records. Choose identical elements.`);
    }
    // Incoming interpolation belongs to the surviving anchor and remains valid
    // from its unchanged predecessor. Other authored and effective data match.
    if (!same({ ...tickFramePose(frames[at]), interpolate: anchorPose.interpolate }, anchorPose)) {
      throw Error(`${label} differs in its authored pose or effective shared collision defaults.`);
    }
    duplicateCommentLines += block.text.split(/\r?\n/).filter(line => line.includes(';')).length;
  }

  const next = before.blocks[last + 1], tail = before.blocks[last];
  const followingGap = source.slice(tail.end, next?.start ?? before.range.nextStart);
  if (annotatedMetadata.test(followingGap)) throw Error('Linked or generated metadata follows the selection. Review it in AIR Source.');
  if (/^[ \t]*;/m.test(followingGap)) {
    throw Error('A comment follows the last selected element. Review its ownership in AIR Source before consolidating.');
  }
  if (next?.boundaryBefore.some(boundary => boundary.startsWith('unsupported directive')) || (!next && followingGap.trim())) {
    throw Error('An unsupported AIR directive follows the last selected element. Review it in AIR Source.');
  }
  const mergedText = rewriteElementTime(anchor.text, selectedTicks).replace(ending, '') + (tail.text.match(ending)?.[0] ?? '');
  const patch = { start: anchor.start, end: tail.end, text: mergedText };
  const output = applyActionPatches(source, [patch]);
  const after = frameElementRanges(output, action).action, afterIndex = buildTickIndex(after);
  const mapIndex = original => original < first ? original : original <= last ? first : original - (last - first);
  const hasHold = index.heldFrameIndex !== null;
  const oldLoopTick = loopTick(before.action), newLoopTick = loopTick(after);
  if (after.frames.length !== frames.length - (last - first) || afterIndex.finiteTicks !== index.finiteTicks ||
      afterIndex.heldFrameIndex !== (hasHold ? mapIndex(index.heldFrameIndex) : null) ||
      after.loopStart !== mapIndex(loopStart) || !same(after.loopMarkers, loopMarkers.map(mapIndex)) || oldLoopTick !== newLoopTick) {
    throw Error('Consolidation would change the loop, hold, or total duration unexpectedly. Nothing was written.');
  }
  for (const [original, frame] of frames.entries()) {
    const mapped = mapIndex(original), actual = after.frames[mapped];
    const inside = original >= first && original <= last;
    const oldTarget = successorOf(original, frames.length, loopStart);
    const newTarget = successorOf(mapped, after.frames.length, after.loopStart);
    if (frames[oldTarget].interpolate?.length || after.frames[newTarget].interpolate?.length) {
      if (inside || newTarget !== mapIndex(oldTarget)) {
        throw Error(`Consolidation would change interpolation sampled from element ${original + 1}. Keep its original duration, including at the loop boundary.`);
      }
    }
    const expectedPose = inside && original !== first ? { ...tickFramePose(frame), interpolate: anchorPose.interpolate } : tickFramePose(frame);
    if (actual.rawTime !== (inside ? selectedTicks : frame.rawTime) || !same(expectedPose, tickFramePose(actual))) {
      throw Error(`Consolidation would change the pose or shared collision defaults of element ${original + 1}. Nothing was written.`);
    }
  }
  const repeatBefore = index.finiteTicks - oldLoopTick, repeatAfter = afterIndex.finiteTicks - newLoopTick;
  return {
    action: before.action.number, patch, output, intervals: chosen,
    mergedElements: elements.map(element => element.frameIndex + 1), retainedElement: first + 1,
    mergedDuration: selectedTicks, duplicateCommentLines, isolatedIndex: first, affectedFrom: first + 1,
    remapping: frames.map((_, from) => ({ from: from + 1, to: mapIndex(from) + 1 })),
    finiteTicksBefore: index.finiteTicks, finiteTicksAfter: afterIndex.finiteTicks,
    repeatStartBefore: hasHold || !repeatBefore ? null : oldLoopTick,
    repeatStartAfter: hasHold || !repeatAfter ? null : newLoopTick,
    repeatTicksBefore: hasHold || !repeatBefore ? null : repeatBefore,
    repeatTicksAfter: hasHold || !repeatAfter ? null : repeatAfter, hasHold
  };
}

module.exports = { planTickConsolidation };
