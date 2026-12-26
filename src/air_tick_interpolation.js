'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { locateEditableTick, tickFramePose } = require('./air_tick_edit');
const { successorOf } = require('./air_tick_property');
const { buildTickIndex } = require('./air_tick_selection');
const { previewConsumers } = require('./air_tick_consumers');
const { parseBlend, sample } = require('./air_visual');

const interpolationLabels = Object.freeze({ offset: 'Offset', scale: 'Scale', angle: 'Angle', blend: 'Blend' });
const channels = Object.keys(interpolationLabels);
const directiveRecord = /^(\s*)interpolate(\s+)(offset|scale|angle|blend)\s*(;[^\r\n]*)?$/i;
const protectedNote = /\bIKEMaker\s+(?:generated layer animation\b|link-except\s*=)/i;
const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const matches = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const offset = ({ x, y }) => ({ x, y });
const scale = ({ scaleX, scaleY }) => ({ scaleX, scaleY });
const angle = frame => ({ degrees: frame.angle });
const blend = frame => frame.blendState || parseBlend(frame.blend);
const sampledValue = { offset, scale, angle, blend };
const basicBlend = /^(?:A|A1|S|SA)?$/i;
const explicitBlend = /^(?:AS|SS|SAS)(\d+)(?:D(\d+))?$/i;

function normalizeInterpolationChanges(changes) {
  if (!changes || typeof changes !== 'object') throw new Error('Choose interpolation changes in a plain object.');
  const prototype = Object.getPrototypeOf(changes);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error('Choose interpolation changes in a plain object.');
  }
  const keys = Reflect.ownKeys(changes);
  if (!keys.length) throw new Error('Choose at least one incoming interpolation change.');
  const values = new Map();
  for (const key of keys) {
    if (!channels.includes(key)) throw new Error('Unknown incoming interpolation channel.');
    const descriptor = Object.getOwnPropertyDescriptor(changes, key);
    if (!Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'boolean') {
      throw new Error('Choose a boolean enabled value for each incoming interpolation change.');
    }
    values.set(key, descriptor.value);
  }
  return Object.freeze(Object.fromEntries(channels.filter(key => values.has(key)).map(key => [key, values.get(key)])));
}

function lineRecords(block) {
  return [...block.text.matchAll(/([^\r\n]+)(\r\n|\r|\n|$)|()(\r\n|\r|\n)/g)];
}

function endpointFields(block) {
  return lineRecords(block).at(-1)[1].split(';', 1)[0].split(',').map(token => token.trim());
}

function requirePreviewDirective(block, kind) {
  const owned = lineRecords(block).flatMap(record => {
    const match = directiveRecord.exec(record[1]);
    return match?.[3].toLowerCase() === kind ? [match] : [];
  });
  if (owned.length !== 1 || owned[0][2] !== ' ' || protectedNote.test(owned[0][4] || '') ||
      block.boundaryBefore.some(note => /^unsupported directive/i.test(note))) {
    throw new Error('The affected ' + interpolationLabels[kind] + ' interpolation directive cannot be verified. Review it in AIR Source.');
  }
}

function authoredValue(kind, frame, fields) {
  if (kind === 'offset' && (![frame.x, frame.y].every(Number.isSafeInteger) || !/^(?:H|V|HV|VH)?$/i.test(fields[5] || ''))) {
    throw new Error('The affected Offset endpoint or flip flags cannot be previewed reliably. Review them in AIR Source.');
  }
  if (kind === 'blend') {
    const token = fields[6] || '';
    const alpha = explicitBlend.exec(token);
    if (!basicBlend.test(token) && (!alpha || Number(alpha[1]) >= 0x4000 ||
        (alpha[2] !== undefined && Number(alpha[2]) >= 0x4000))) {
      throw new Error('This authored Blend endpoint cannot be previewed reliably. Review its token in AIR Source.');
    }
    return token;
  }
  const indices = kind === 'scale' ? [7, 8] : kind === 'angle' ? [9] : [];
  for (const index of indices) {
    const token = fields[index];
    if (token && (!decimal.test(token) || !Number.isFinite(Math.fround(Number(token))))) {
      throw new Error('Malformed ' + interpolationLabels[kind] + ' endpoint. Review its authored value in AIR Source.');
    }
  }
  return sampledValue[kind](frame);
}

function sampledImpact(kind, before, after, duration, interpolated = true) {
  const value = sampledValue[kind];
  const beforeSamples = { first: value(before.first), last: value(before.last) };
  const afterSamples = { first: value(after.first), last: value(after.last) };
  const changesPreview = !matches(beforeSamples, afterSamples);
  return {
    before: beforeSamples, after: afterSamples, changesPreview,
    noEffectReason: changesPreview ? null : kind === 'blend' && beforeSamples.first.mode === 'none' && interpolated
      ? 'The predecessor is in normal blend mode.' : duration === 1 && interpolated
        ? 'The predecessor has one tick, so it samples only the starting value.' : 'The sampled endpoints coincide.'
  };
}

const sampleSpan = (action, index, duration) => ({
  first: sample(action, index, 0), last: sample(action, index, duration - 1)
});

function interpolationPatch(block, range, changes, flags) {
  const records = lineRecords(block);
  const directives = records.flatMap(record => {
    const match = directiveRecord.exec(record[1]);
    return match ? [{ record, indent: match[1], separator: match[2], kind: match[3].toLowerCase(), comment: match[4] }] : [];
  });
  const edits = [], insertions = [], preservedComments = [];
  for (const [kind, enabled] of Object.entries(changes)) {
    const owned = directives.filter(directive => directive.kind === kind);
    const label = interpolationLabels[kind];
    if (owned.length > 1 || flags.includes(kind) !== (owned.length === 1) ||
        block.boundaryBefore.some(note => /^unsupported directive/i.test(note))) {
      throw new Error('The target has an ambiguous or repeated ' + label + ' directive. Review its source ownership first.');
    }
    if (owned[0] && owned[0].separator !== ' ') {
      throw new Error('The ' + label + ' directive uses noncanonical spacing and cannot be previewed reliably. Review it in AIR Source.');
    }
    if (enabled === flags.includes(kind)) {
      throw new Error('Incoming ' + label + ' interpolation is already ' + (enabled ? 'enabled' : 'disabled') + '.');
    }
    if (enabled) {
      insertions.push('Interpolate ' + label);
      continue;
    }
    const { record, indent, comment } = owned[0];
    if (comment && protectedNote.test(comment)) {
      throw new Error('The ' + label + ' directive has a protected annotation. Review it in AIR Source.');
    }
    if (comment) preservedComments.push(kind);
    edits.push({ start: record.index, end: record.index + record[0].length, text: comment ? indent + comment + record[2] : '' });
  }
  if (insertions.length) {
    const row = records.at(-1);
    const eol = row[2] || records.find(record => record[2])?.[2] || /\r\n|\n|\r/.exec(range.text)?.[0] || '\n';
    const indent = /^[ \t]*/.exec(row[1])[0];
    edits.push({ start: row.index, end: row.index, text: insertions.map(line => indent + line + eol).join('') });
  }
  edits.sort((left, right) => left.start - right.start);
  const start = edits[0].start, end = edits.at(-1).end;
  const patch = {
    start: block.start + start,
    end: block.start + end,
    text: applyActionPatches(block.text.slice(start, end), edits.map(edit => ({
      start: edit.start - start, end: edit.end - start, text: edit.text
    })))
  };
  return { patch, preservedComments };
}

function planTickInterpolation(text, { action, single, changes: requested } = {}) {
  const changes = normalizeInterpolationChanges(requested);
  if (!Number.isSafeInteger(action) || !single) throw new Error('Select one exact finite tick.');
  const before = frameElementRanges(text, action);
  const original = before.action;
  if (original.readOnly) throw new Error('This inherited Action cannot own an interpolation directive.');
  const location = locateEditableTick(original, single.tick);
  if (!location || location.frameIndex !== single.frameIndex || location.offset !== single.offset) {
    throw new Error('Select one exact finite tick.');
  }
  const frameIndex = location.frameIndex;
  const target = original.frames[frameIndex];
  const { patch, preservedComments } = interpolationPatch(before.blocks[frameIndex], before.range, changes, target.interpolate);

  const { frames, loopStart } = original;
  const predecessorIndices = frames.flatMap((_, i) => successorOf(i, frames.length, loopStart) === frameIndex ? [i] : []);
  const segments = new Map(buildTickIndex(original).segments.map(segment => [segment.frameIndex, segment]));
  if (!predecessorIndices.length || predecessorIndices.some(index => !segments.has(index))) {
    throw new Error('A zero-length, held, or unresolved interpolation span cannot be reviewed here.');
  }
  const output = applyActionPatches(text, [patch]);
  const after = frameElementRanges(output, action).action;
  const expectedFlags = [...target.interpolate.filter(kind => changes[kind] !== false),
    ...Object.keys(changes).filter(kind => changes[kind])];
  const signature = (frame, index) => {
    const pose = tickFramePose(frame);
    if (index === frameIndex) delete pose.interpolate;
    return { pose, rawTime: frame.rawTime };
  };
  if (after.loopStart !== loopStart || !matches(after.loopMarkers, original.loopMarkers) ||
      !matches(after.frames.map(signature), frames.map(signature)) ||
      !matches(after.frames[frameIndex].interpolate, expectedFlags)) {
    throw new Error('The proposed directives would change other AIR semantics. Nothing was written.');
  }
  const keys = Object.keys(changes), targetFields = endpointFields(before.blocks[frameIndex]);
  const edges = predecessorIndices.map(index => {
    const { start, endExclusive, duration } = segments.get(index);
    const fromFields = endpointFields(before.blocks[index]);
    const beforeSamples = sampleSpan(original, index, duration), afterSamples = sampleSpan(after, index, duration);
    const channelImpacts = Object.fromEntries(keys.map(kind => {
      return [kind, {
        authoredFrom: authoredValue(kind, frames[index], fromFields),
        authoredTarget: authoredValue(kind, target, targetFields),
        ...sampledImpact(kind, beforeSamples, afterSamples, duration)
      }];
    }));
    return { fromElement: index + 1, toElement: frameIndex + 1, wraps: index + 1 === frames.length,
      startTick: start, endTick: endExclusive - 1, duration, channels: channelImpacts };
  });
  const consumers = previewConsumers(text, output, action);
  return { action, tick: single.tick, isolatedIndex: frameIndex, changes, output, patch, added: 0, edges, preservedComments, consumers };
}

function planTickOffsetInterpolation(text, { action, single, enabled } = {}) {
  const { changes, edges, preservedComments, consumers, ...plan } =
    planTickInterpolation(text, { action, single, changes: { offset: enabled } });
  return { ...plan, enabled, preservedComment: preservedComments.includes('offset'), edges: edges.map(edge => {
    const { channels: { offset: { noEffectReason, ...impact } }, ...span } = edge;
    return { ...span, ...impact };
  }) };
}

module.exports = {
  interpolationLabels, normalizeInterpolationChanges, planTickInterpolation, planTickOffsetInterpolation,
  endpointFields, authoredValue, requirePreviewDirective, sampledImpact, sampleSpan
};
