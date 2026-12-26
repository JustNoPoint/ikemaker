'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { locateEditableTick, tickFramePose } = require('./air_tick_edit');
const { editAuthoredProperties, normalizeAuthoredProperties, successorOf } = require('./air_tick_property');
const { buildTickIndex } = require('./air_tick_selection');
const { authoredValue, endpointFields, requirePreviewDirective, sampledImpact, sampleSpan } = require('./air_tick_interpolation');
const { previewConsumers } = require('./air_tick_consumers');

const channelFor = { x: 'offset', y: 'offset', scaleX: 'scale', scaleY: 'scale', angle: 'angle', blend: 'blend' };
const fieldColumns = { x: 3, y: 4, blend: 7, scaleX: 8, scaleY: 9, angle: 10 };
const fieldOrder = Object.keys(channelFor);
const matches = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function normalizeEndpointFields(fields) {
  if (!fields || typeof fields !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(fields))) {
    throw new Error('Choose authored endpoint fields in a plain object.');
  }
  const keys = Reflect.ownKeys(fields);
  if (!keys.length) throw new Error('Choose at least one authored endpoint field.');
  const values = {};
  for (const key of keys) {
    if (!fieldOrder.includes(key)) throw new Error('Unknown authored endpoint field.');
    const descriptor = Object.getOwnPropertyDescriptor(fields, key);
    const value = descriptor?.value;
    if (!descriptor || !Object.hasOwn(descriptor, 'value') ||
        (key === 'blend' ? typeof value !== 'string' : typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Error('Choose exact numeric endpoint values and a supported Blend token.');
    }
    values[key] = value;
  }
  const normalized = normalizeAuthoredProperties(values);
  return Object.freeze(Object.fromEntries(fieldOrder.filter(key => Object.hasOwn(normalized, key)).map(key => [key, normalized[key]])));
}

function verifyEndpoints(kind, before, after, index) {
  for (const version of [before, after]) {
    const frame = version.action.frames[index];
    authoredValue(kind, frame, endpointFields(version.blocks[index]));
  }
}

function describeSpans(before, after, index, channels, tickIndex) {
  const original = before.action;
  const { frames, loopStart } = original;
  const segments = new Map(tickIndex.segments.map(segment => [segment.frameIndex, segment]));
  const spans = [];
  for (let from = 0; from < frames.length; from++) {
    const to = successorOf(from, frames.length, loopStart);
    const direct = from === index, incoming = to === index;
    if (!direct && !incoming) continue;
    const interpolatedChannels = channels.filter(kind => frames[to].interpolate.includes(kind));
    if (!direct && !interpolatedChannels.length) continue;
    const segment = segments.get(from);
    if (!segment || interpolatedChannels.length && !segments.has(to)) {
      throw new Error('A zero-length, held, or unresolved interpolation span cannot be reviewed here.');
    }
    const roles = [];
    if (direct) roles.push('direct');
    if (incoming && interpolatedChannels.length) roles.push('incoming');
    if (direct && interpolatedChannels.length) roles.push('outgoing');
    const sampledChannels = direct ? channels : interpolatedChannels;
    for (const kind of sampledChannels) {
      verifyEndpoints(kind, before, after, from);
      if (interpolatedChannels.includes(kind)) {
        requirePreviewDirective(before.blocks[to], kind);
        if (to !== from) verifyEndpoints(kind, before, after, to);
      }
    }
    const initial = sampleSpan(original, from, segment.duration), revised = sampleSpan(after.action, from, segment.duration);
    const impacts = Object.fromEntries(sampledChannels.map(kind => {
      const interpolated = interpolatedChannels.includes(kind);
      return [kind, { interpolated, ...sampledImpact(kind, initial, revised, segment.duration, interpolated) }];
    }));
    spans.push({
      roles, fromElement: from + 1, toElement: interpolatedChannels.length ? to + 1 : null,
      wraps: Boolean(interpolatedChannels.length && from + 1 === frames.length),
      startTick: segment.start, endTick: segment.endExclusive - 1, duration: segment.duration, channels: impacts
    });
  }
  return spans;
}

function planTickEndpointEdit(source, { action, single, fields: requested } = {}) {
  const fields = normalizeEndpointFields(requested);
  if (!Number.isSafeInteger(action) || !single) throw new Error('Select one exact finite tick.');
  const before = frameElementRanges(source, action);
  const original = before.action;
  if (original.readOnly) throw new Error('Select the authoritative Action to edit an authored endpoint.');
  const location = locateEditableTick(original, single.tick);
  if (!location || location.frameIndex !== single.frameIndex || location.offset !== single.offset) {
    throw new Error('Select one exact finite tick.');
  }
  const { frameIndex: index } = location;
  const tickIndex = buildTickIndex(original);
  const firstHold = original.frames.findIndex(frame => frame.rawTime === -1);
  if (firstHold >= 0 && firstHold !== original.frames.length - 1) {
    throw new Error('This Action has a nonterminal hold. Its endpoint timing cannot be reviewed reliably here.');
  }
  const block = before.blocks[index];
  if (block.boundaryBefore.some(note => /^unsupported directive/i.test(note))) {
    throw new Error('The selected endpoint has an unsupported directive. Review its ownership in AIR Source.');
  }
  const row = /[^\r\n]+(?:\r\n|\r|\n)?$/.exec(block.text)[0];
  const edit = editAuthoredProperties(row, fields);
  const { changedFields } = edit;
  if (!changedFields.length) throw new Error('The authored endpoint already uses those values.');
  const patch = { start: block.end - row.length, end: block.end, text: edit.text };
  const output = applyActionPatches(source, [patch]);
  const after = frameElementRanges(output, action);
  if (after.action.loopStart !== original.loopStart || !matches(after.action.loopMarkers, original.loopMarkers) ||
      after.action.frames.length !== original.frames.length ||
      !original.frames.every((frame, frameIndex) => {
        const revised = after.action.frames[frameIndex];
        const expected = tickFramePose(frame);
        if (frameIndex === index) for (const field of changedFields) {
          expected[field] = fields[field];
          expected.fieldCount = Math.max(expected.fieldCount, fieldColumns[field]);
        }
        return frame.rawTime === revised.rawTime && matches(expected, tickFramePose(revised));
      })) {
    throw new Error('The proposed endpoint edit would change other AIR semantics. Nothing was written.');
  }
  const channels = [...new Set(changedFields.map(field => channelFor[field]))];
  const affectedSpans = describeSpans(before, after, index, channels, tickIndex);
  const authoredChanges = Object.fromEntries(changedFields.map(field => {
    const value = version => field === 'blend' ? endpointFields(version.blocks[index])[6] || '' :
      version.action.frames[index][field];
    return [field, { before: value(before), after: value(after) }];
  }));
  const consumers = previewConsumers(source, output, action);
  return { action, tick: single.tick, isolatedIndex: index, fields, changedFields, authoredChanges, output, patch, added: 0,
    affectedSpans, consumers };
}

module.exports = { normalizeEndpointFields, planTickEndpointEdit };
