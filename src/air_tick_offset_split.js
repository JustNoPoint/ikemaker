'use strict';

const { applyActionPatches, frameElementRanges, parseAir } = require('./air_preview_model');
const { rewriteElementTime } = require('./air_element_split');
const { locateEditableTick, replaceSpriteTokens, tickFramePose, verifyRangeCollision, verifyStructuralCollision } = require('./air_tick_edit');
const { createFilledCollisionEditor, createStructuralCollisionEditor,
  createTickCollisionReturnEditor, createTickCollisionMakeLocalEditor, createTickCollisionDefaultVerifier } = require('./air_collision_edit_plan');
const { editAuthoredProperties, editSplitProperties, editSplitBlend, normalizeAuthoredProperties, decimalText,
  successorOf } = require('./air_tick_property');
const { buildTickIndex } = require('./air_tick_selection');
const { authoredValue, interpolationLabels, requirePreviewDirective } = require('./air_tick_interpolation');
const { previewConsumers } = require('./air_tick_consumers');
const { parseBlend, sample } = require('./air_visual');
const { interpolateSplitFloat, readSplitFloat } = require('./air_tick_split_float');
const { requireComparableSplitTopology } = require('./air_tick_split_topology');

const MAX_OFFSET_SPLIT_TICKS = 4096;
const MIN_INT32 = -2147483648, MAX_INT32 = 2147483647;
const int32 = value => Number.isInteger(value) && value >= MIN_INT32 && value <= MAX_INT32;
const float32 = Math.fround;
const axisFlags = { x: 'H', y: 'V' };
const blendAxes = { src: 'source alpha', dst: 'destination alpha' };
const alphaByte = value => Number.isInteger(value) && value >= 0 && value <= 255;
const point = ({ x, y }) => ({ x, y });
const knownChannels = Object.keys(interpolationLabels);
const scalars = { scale: { scaleX: [7, 1], scaleY: [8, 1] }, angle: { degrees: [9, 0] } };
const channelsOf = frame => knownChannels.filter(kind => frame.interpolate.includes(kind));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const lineRecords = text => text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) || [];
const commentCount = text => lineRecords(text).filter(line => line.includes(';')).length;
const protectedNote = /;[^\r\n]*\bIKEMaker\s+(?:generated layer animation\b|link-except\s*=)/i;
class SplitPrefixSampleMismatch extends Error {}
class IncomingSampleMismatch extends Error {
  constructor(mismatches) {
    super(mismatches[0].message);
    this.indices = mismatches.map(({ index }) => index);
  }
}

function normalizeSplitSprite(sprite) {
  if (!sprite || typeof sprite !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(sprite)) ||
      Reflect.ownKeys(sprite).length !== 2) throw new Error('Choose one exact attached SFF sprite.');
  const fields = {};
  for (const key of ['group', 'index']) {
    const descriptor = Object.getOwnPropertyDescriptor(sprite, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !int32(descriptor.value) || descriptor.value < 0) {
      throw new Error('Choose one exact attached SFF sprite.');
    }
    fields[key] = descriptor.value;
  }
  return Object.freeze(fields);
}

function ownData(value, keys) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Reflect.ownKeys(value).length !== keys.length) return null;
  const fields = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return null;
    fields[key] = descriptor.value;
  }
  return fields;
}

function normalizeSampledOffsetFields(value) {
  const axes = value && typeof value === 'object' ? Reflect.ownKeys(value) : [];
  const fields = ownData(value, Object.keys(axisFlags).filter(axis => axes.includes(axis)));
  if (!fields || !axes.length || !Object.values(fields).every(int32)) {
    throw new Error('Enter X and/or Y as whole-number sampled Offset values in the signed 32-bit range.');
  }
  return Object.freeze(fields);
}

function supportedNativeScale(value) {
  return Number.isFinite(value) && (value === 0 || Number.isFinite(float32(1 / value)));
}

function requestedNativeDecimal(number, fallback, label) {
  if (!Number.isFinite(float32(number))) {
    throw new Error('The requested sampled ' + label + ' is not representable as a finite native float32 value.');
  }
  const native = readSplitFloat(decimalText(number), fallback, label);
  if (number !== 0 && native === 0) {
    throw new Error('The requested nonzero sampled ' + label + ' underflows to zero in the native float32 reader.');
  }
  return native;
}

function normalizeSampledScaleFields(value) {
  const axes = value && typeof value === 'object' ? Reflect.ownKeys(value) : [];
  const fields = ownData(value, Object.keys(scalars.scale).filter(axis => axes.includes(axis)));
  if (!fields || !axes.length || !Object.values(fields).every(Number.isFinite)) {
    throw new Error('Enter one or two finite sampled Scale numbers.');
  }
  for (const [axis, number] of Object.entries(fields)) {
    if (number === 0) {
      fields[axis] = 0;
      continue;
    }
    const native = requestedNativeDecimal(number, 1, 'Scale');
    if (!supportedNativeScale(native)) {
      throw new Error('The requested nonzero sampled Scale requires a finite native reciprocal.');
    }
  }
  return Object.freeze(fields);
}

function normalizeSampledAngleFields(value) {
  const fields = ownData(value, ['angle']);
  if (!fields || !Number.isFinite(fields.angle)) throw new Error('Enter one finite sampled Angle in degrees.');
  const angle = fields.angle === 0 ? 0 : fields.angle;
  const native = requestedNativeDecimal(angle, 0, 'Angle');
  // The pinned renderers multiply float32 degrees by pi before dividing by 180.
  if (!Number.isFinite(float32(native * float32(Math.PI)))) {
    throw new Error('The requested sampled Angle would overflow the pinned native rotation conversion.');
  }
  return Object.freeze({ angle });
}

function normalizeSampledBlendFields(value) {
  const axes = value && typeof value === 'object' ? Reflect.ownKeys(value) : [];
  const fields = ownData(value, Object.keys(blendAxes).filter(axis => axes.includes(axis)));
  if (!fields || !axes.length || !Object.values(fields).every(alphaByte)) {
    throw new Error('Enter source and/or destination sampled Blend alpha as whole numbers from 0 to 255.');
  }
  for (const axis of axes) if (fields[axis] === 0) fields[axis] = 0;
  return Object.freeze(fields);
}

function normalizeInterpolatedBlendModeFields(value) {
  const keys = value && typeof value === 'object' ? Reflect.ownKeys(value) : [];
  const axes = Object.keys(blendAxes).filter(axis => keys.includes(axis));
  const fields = ownData(value, ['mode', ...axes]);
  if (!fields || !['none', 'add', 'sub', 'subadd'].includes(fields.mode) || !axes.every(axis => alphaByte(fields[axis]))) {
    throw new Error('Choose a Blend mode: normal, add, sub, or subadd. Alpha values are whole numbers from 0 to 255.');
  }
  if (fields.mode === 'none' && axes.length) throw new Error('Normal Blend takes no source or destination alpha.');
  for (const axis of axes) if (fields[axis] === 0) fields[axis] = 0;
  return Object.freeze(fields);
}

function normalizeSplitCollision(request) {
  const data = ownData(request, ['groupKey', 'operation']);
  const kind = data?.operation && Object.getOwnPropertyDescriptor(data.operation, 'kind')?.value;
  const keys = kind === 'edit' ? ['kind', 'slot', 'rect'] :
    kind === 'add' ? ['kind', 'rect'] : kind === 'delete' ? ['kind', 'slot'] :
      kind === 'clear' || kind === 'return-to-default' || kind === 'make-local' ? ['kind'] : [];
  const operation = keys.length && ownData(data.operation, keys);
  const invalid = () => new Error('Choose one exact CLSN group and collision operation for the selected tick.');
  if (!operation || !['clsn1', 'clsn2'].includes(data.groupKey) ||
      (keys.includes('slot') && (!Number.isSafeInteger(operation.slot) || operation.slot < 0))) throw invalid();
  if (keys.includes('rect')) {
    const rect = operation.rect;
    if (!Array.isArray(rect) || rect.length !== 4 || Reflect.ownKeys(rect).length !== 5) throw invalid();
    const values = [0, 1, 2, 3].map(index => Object.getOwnPropertyDescriptor(rect, index)?.value);
    if (!values.every(Number.isSafeInteger)) throw invalid();
    operation.rect = Object.freeze(values);
  }
  return Object.freeze({ groupKey: data.groupKey, operation: Object.freeze(operation) });
}

function editIsolatedCollision(source, ownership, index, collision, ownershipEdit) {
  const { groupKey, operation, profile, inferredSourceOrder } = collision;
  const block = ownership.blocks[index], before = ownership.action.frames[index];
  if (ownershipEdit) {
    const { createEditor, original } = ownershipEdit;
    const edit = createEditor(source, collision)(ownership, index, 0);
    const output = applyActionPatches(source, [{ start: block.start, end: block.end, text: edit.text }]);
    const makingLocal = operation.kind === 'make-local';
    const ownershipWitness = makingLocal ? { localCopy: true, beforeOwnership: 'inherited-default', afterOwnership: 'element' } :
      { beforeOwnership: 'element', afterOwnership: 'inherited-default' };
    return { output, verify: original.verify, witness: { ...ownershipWitness, ...original.witness,
      groupKey, operation: operation.kind, profile } };
  }
  const structural = operation.kind !== 'edit';
  const [x1, y1, x2, y2] = operation.rect || [];
  const rect = operation.rect && [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  const edit = structural
    ? createStructuralCollisionEditor(source, collision)(before, block)
    : createFilledCollisionEditor(source, { groupKey, profile, inferredSourceOrder, slot: operation.slot, rect })(before, block);
  if (!edit) throw new Error(structural ? 'The selected tick already has no boxes in this collision group.' :
    'The selected collision box already uses these coordinates.');
  if (edit.localCopy && protectedNote.test(edit.text)) {
    throw new Error('Copying the shared collision default would repeat a protected annotation. Review it in AIR Source.');
  }
  const output = applyActionPatches(source, [{ start: block.start, end: block.end, text: edit.text }]);
  const records = profile === 'stable-source-order' ? 'StableRecords' : 'IndexedRecords';
  const witness = { groupKey, operation: operation.kind, profile, slot: structural ? edit.witness.slot : operation.slot,
    localCopy: edit.localCopy, beforeOwnership: before[groupKey + 'Ownership'], afterOwnership: 'element',
    beforeCount: before[groupKey + records].length,
    afterCount: structural ? edit.witness.afterCount : before[groupKey + records].length };
  const verify = actual => {
    if (!structural) {
      return ['stable-source-order', 'indexed-label'].every(allocation =>
        verifyRangeCollision(before, actual, edit.line, { groupKey, profile: allocation, rect })) &&
        before[groupKey + 'CompilerInvalid'] === actual[groupKey + 'CompilerInvalid'];
    }
    if (!verifyStructuralCollision(actual, edit, collision)) return false;
    // A structural change can shift source-order slots and indexed slots differently.
    // Project the independently expected authored survivors and addition in both profiles.
    const header = groupKey + ': ' + edit.authored.length;
    const rows = edit.authored.map(record =>
      record.authoredGroupToken + '[' + record.indexText + '] = ' + record.rawRect.join(', '));
    const [expected] = parseAir(['[Begin Action 0]', header, ...rows, '0,0,0,0,1'].join('\n'))[0].frames;
    const withoutLine = ({ line, ...record }) => record;
    return ['StableRecords', 'IndexedRecords'].every(key =>
      same(expected[groupKey + key].map(withoutLine), actual[groupKey + key].map(withoutLine)));
  };
  return { output, verify, witness };
}

function storedOffset(frame, axis) {
  const authored = frame[axis], flipped = frame.flags.includes(axisFlags[axis]);
  const stored = flipped ? -authored : authored;
  if (!int32(authored) || !int32(stored)) throw new Error('Offset read or flip exceeds the native int32 range.');
  return stored;
}

function nativeStaticOffset(frame) {
  return Object.fromEntries(Object.entries(axisFlags).map(([axis, flag]) => {
    const origin = float32(storedOffset(frame, axis));
    return [axis, frame.flags.includes(flag) ? -origin : origin];
  }));
}

// These two pinned anim.go implementations compute progress, offset difference and draw-origin addition
// in this order. Refuse int32 overflow before modeling their float32 operations (including the flip on read).
function nativeOffset(frame, target, elapsed) {
  const progress = float32(float32(elapsed) / float32(frame.rawTime));
  return Object.fromEntries(Object.keys(axisFlags).map(axis => {
    const from = storedOffset(frame, axis), to = storedOffset(target, axis), delta = to - from;
    if (!int32(delta)) throw new Error('The modeled Offset interpolation subtraction exceeds the native int32 range between these endpoints.');
    const origin = float32(float32(from) + float32(float32(delta) * progress));
    return [axis, frame.flags.includes(axisFlags[axis]) ? -origin : origin];
  }));
}

function sampledChannel(kind, frame) {
  if (kind === 'offset') return point(frame);
  if (kind === 'blend') return frame.blendState || parseBlend(frame.blend);
  if (kind === 'angle') return { degrees: frame.angle };
  return { scaleX: frame.scaleX, scaleY: frame.scaleY };
}

function equalChannel(kind, before, after) {
  return Object.keys(before).every(key => {
    const left = before[key], right = after[key];
    if (typeof left !== 'number') return left === right;
    return Number.isFinite(left) && (kind === 'offset' ? left === right : Object.is(left, right));
  });
}

function retainedBlendByte(axis, maker, native, tick) {
  if (!alphaByte(maker[axis]) || !alphaByte(native[axis]) || maker[axis] !== native[axis]) {
    throw new Error('The untouched Blend ' + blendAxes[axis] + ' at Action tick ' + tick +
      ' is not one exact byte in both preview models. Enter an explicit value from 0 to 255 for that lane. Nothing was written.');
  }
  return maker[axis];
}

function requestedBlendMode(fields, maker, native, tick) {
  const { mode } = fields;
  if (mode === maker.mode) {
    throw new Error('The selected tick already has the requested Blend mode. Use Edit sampled Blend to change alpha.');
  }
  if (mode === 'none') return parseBlend('');
  if (maker.mode === 'none' && (!Object.hasOwn(fields, 'src') || !Object.hasOwn(fields, 'dst'))) {
    throw new Error('Enter both source and destination alpha when changing from normal Blend.');
  }
  const src = fields.src ?? retainedBlendByte('src', maker, native, tick);
  const dst = fields.dst ?? retainedBlendByte('dst', maker, native, tick);
  return { mode, src, dst };
}

function requireSupportedScales(maker, native) {
  if (!Object.values(maker).every(Number.isFinite) || !Object.values(native).every(supportedNativeScale)) {
    throw new Error('Exact sampled Scale editing requires finite values and finite native reciprocals for nonzero scales in the affected span.');
  }
}

function rawFrameFields(block) {
  return lineRecords(block.text).at(-1).replace(/[\r\n]+$/, '').split(';', 1)[0].split(',')
    .map(token => token.replace(/^[ \t]+|[ \t]+$/g, ''));
}

function nativeEndpoints(ownership, index, channels, verifyScale, verifyBlendMode) {
  if (!channels.length) return {};
  const frame = ownership.action.frames[index], block = ownership.blocks[index];
  const fields = rawFrameFields(block);
  if (!fields.slice(0, 5).every(token => /^-?[0-9]+$/.test(token))) {
    throw new Error('An affected frame row does not use supported plain integer fields. Review it in AIR Source.');
  }
  return Object.fromEntries(channels.map(kind => {
    if (kind === 'offset') {
      authoredValue(kind, frame, fields);
      for (const axis of Object.keys(axisFlags)) storedOffset(frame, axis);
      return [kind, point(frame)];
    }
    if (kind === 'blend') {
      try { return [kind, parseBlend(authoredValue(kind, frame, fields))]; }
      catch (error) {
        if (!verifyBlendMode) throw error;
        throw new Error('An affected frame row has an unsupported Blend token. Review it in AIR Source.', { cause: error });
      }
    }
    if (kind === 'angle' && fields.length > 10) {
      throw new Error('The affected Angle endpoint has extra columns and cannot be verified in AIR Source.');
    }
    const values = Object.fromEntries(Object.entries(scalars[kind]).map(([key, [column, fallback]]) =>
      [key, readSplitFloat(fields[column], fallback, interpolationLabels[kind])]));
    if (kind === 'scale' && verifyScale) {
      if (!/^(?:H|V|HV|VH)?$/i.test(fields[5] || '')) {
        throw new Error('An affected Scale endpoint has unsupported flip flags. Review it in AIR Source.');
      }
      requireSupportedScales(sampledChannel(kind, frame), values);
    }
    return [kind, values];
  }));
}

function nativeChannel(kind, from, to, frame, target, offset, progress) {
  if (kind === 'offset') return to ? nativeOffset(frame, target, offset) : nativeStaticOffset(frame);
  if (!to) return from;
  if (kind === 'blend') {
    if (from.mode === 'none') return from;
    return { mode: from.mode, src: interpolateSplitFloat(from.src, to.src, progress),
      dst: interpolateSplitFloat(from.dst, to.dst, progress) };
  }
  return Object.fromEntries(Object.keys(from).map(key => [key, interpolateSplitFloat(from[key], to[key], progress)]));
}

function childProperties(channels, sampled, frame, overrides, boundaryContext, selectedBlend) {
  const fields = {};
  if (channels.includes('offset')) Object.assign(fields, point(sampled));
  if (channels.includes('scale')) Object.assign(fields, sampledChannel('scale', sampled));
  if (channels.includes('angle')) fields.angle = sampled.angle;
  Object.assign(fields, overrides);
  if (channels.includes('offset') && ![fields.x, fields.y].every(int32)) {
    throw new Error(boundaryContext + 'A split boundary needs a fractional or out-of-range authored Offset. Nothing was written.');
  }
  const alpha = channels.includes('blend') ? sampledChannel('blend', sampled) : null;
  const blend = selectedBlend || (alpha && !equalChannel('blend', alpha, parseBlend(frame.blend)) ? alpha : null);
  if (blend && ![blend.src, blend.dst].every(Number.isInteger)) {
    throw new Error(boundaryContext + 'A split boundary needs a fractional authored Blend alpha. Nothing was written.');
  }
  return { fields, blend };
}

function splitText(block, durations, properties, channels, selectedChild, sprite, range, fieldCount) {
  const lines = lineRecords(block.text);
  const originalRow = lines.at(-1);
  const eol = /\r\n|\n|\r/.exec(originalRow)?.[0] || /\r\n|\n|\r/.exec(block.text)?.[0] || /\r\n|\n|\r/.exec(range.text)?.[0] || '\n';
  const indent = /^[ \t]*/.exec(originalRow)[0];
  return durations.map((duration, child) => {
    let row = durations.length === 1 ? originalRow : rewriteElementTime(originalRow, duration);
    let expectedFields = fieldCount;
    if (properties[child]) {
      const { fields, blend, rewriteDecimalFields, retainedBlendAxes } = properties[child];
      const edit = rewriteDecimalFields?.length ? editSplitProperties(row, fields, rewriteDecimalFields) : editAuthoredProperties(row, fields);
      row = edit.text;
      for (const key of edit.changedFields) {
        const column = key === 'angle' ? scalars.angle.degrees : scalars.scale[key];
        if (column) expectedFields = Math.max(expectedFields, column[0] + 1);
        if (key === 'flags') expectedFields = Math.max(expectedFields, 6);
      }
      if (blend) {
        row = blend.mode === 'none' ? editAuthoredProperties(row, { blend: '' }).text :
          editSplitBlend(row, blend.mode, blend.src, blend.dst, retainedBlendAxes);
        expectedFields = Math.max(expectedFields, 7);
      }
    }
    if (sprite && child === selectedChild) row = replaceSpriteTokens({ text: row }, sprite.group, sprite.index);
    if (child + 1 < durations.length && !/[\r\n]$/.test(row)) row += eol;
    const prefix = child ? lines.slice(0, -1)
      .filter(line => !/^\s*(?:loopstart|interpolate (?:offset|scale|angle|blend))\s*(?:;[^\r\n]*)?(?:\r\n|\r|\n|$)/i.test(line)).join('') +
        channels.map(kind => indent + 'Interpolate ' + interpolationLabels[kind] + eol).join('') : lines.slice(0, -1).join('');
    return { text: prefix + row, expectedFields };
  });
}

function requireFiniteSpan(segments, index) {
  const span = segments.get(index);
  if (!span || !int32(span.duration)) throw new Error('A zero-length, held, or unresolved interpolation span cannot be reviewed here.');
  return span;
}

function requireDirectiveOwnership(ownership, index) {
  const frame = ownership.action.frames[index], block = ownership.blocks[index];
  for (const kind of frame.interpolate) requirePreviewDirective(block, kind);
  if (block.boundaryBefore.some(note => /^unsupported directive/i.test(note))) {
    throw new Error('An affected element has an unsupported directive. Review it in AIR Source.');
  }
}

function planTickInterpolatedSpriteEdit(source, { action, single, sprite: requested } = {}) {
  return planTickInterpolationSplit(source, { action, single, sprite: normalizeSplitSprite(requested) });
}

function planTickInterpolatedCollisionEdit(source, { action, single, collision: requested } = {}) {
  const fields = ownData(requested, Object.hasOwn(requested || {}, 'inferredSourceOrder')
    ? ['groupKey', 'operation', 'profile', 'inferredSourceOrder'] : ['groupKey', 'operation', 'profile']);
  if (!fields || !['stable-source-order', 'indexed-label'].includes(fields.profile) ||
      (Object.hasOwn(fields, 'inferredSourceOrder') && typeof fields.inferredSourceOrder !== 'boolean')) {
    throw new Error('Review the collision group in a proven collision allocation profile.');
  }
  const collision = { ...normalizeSplitCollision({ groupKey: fields.groupKey, operation: fields.operation }),
    profile: fields.profile, inferredSourceOrder: fields.inferredSourceOrder };
  if (collision.operation.kind === 'return-to-default' || collision.operation.kind === 'make-local') {
    const exactTick = ownData(single, ['tick', 'frameIndex', 'offset']);
    if (!exactTick || !Object.values(exactTick).every(Number.isSafeInteger)) {
      throw new Error(collision.operation.kind === 'make-local' ? 'Select one exact finite tick to make its inherited collision block local.' :
        'Select one exact finite tick to return its local collision block to Default.');
    }
    single = exactTick;
  }
  return planTickInterpolationSplit(source, { action, single, collision });
}

function planTickInterpolatedOffsetEdit(source, { action, single, fields } = {}) {
  return planTickSampledChannelEdit(source, action, single, fields, 'offset');
}

function planTickInterpolatedScaleEdit(source, { action, single, fields } = {}) {
  return planTickSampledChannelEdit(source, action, single, fields, 'scale');
}

function planTickInterpolatedAngleEdit(source, { action, single, fields } = {}) {
  return planTickSampledChannelEdit(source, action, single, fields, 'angle');
}

function planTickInterpolatedBlendEdit(source, { action, single, fields } = {}) {
  return planTickSampledChannelEdit(source, action, single, fields, 'blend');
}

function normalizeInterpolatedFlipFields(value) {
  const fields = ownData(value, ['flags']);
  if (typeof fields?.flags !== 'string') throw new Error('Flip must be blank, H, V, HV, or VH.');
  return Object.freeze(normalizeAuthoredProperties(fields));
}

function requireInterpolationTick(single, label) {
  const claim = ownData(single, ['tick', 'frameIndex', 'offset']);
  if (!claim || !Object.values(claim).every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error('Select one exact finite Action tick to edit ' + label + '.');
  }
  return claim;
}

function planTickInterpolatedFlipEdit(source, { action, single, fields } = {}) {
  return planTickPropertySplit(source, { action, single: requireInterpolationTick(single, 'Flip'),
    flipEdit: normalizeInterpolatedFlipFields(fields) });
}

function planTickInterpolatedBlendModeEdit(source, { action, single, fields } = {}) {
  return planTickPropertySplit(source, { action, single: requireInterpolationTick(single, 'Blend mode'),
    blendModeEdit: normalizeInterpolatedBlendModeFields(fields) });
}

function planTickSampledChannelEdit(source, action, single, fields, channel) {
  const claim = requireInterpolationTick(single, 'sampled ' + interpolationLabels[channel]);
  const normalizers = { offset: normalizeSampledOffsetFields, scale: normalizeSampledScaleFields,
    angle: normalizeSampledAngleFields, blend: normalizeSampledBlendFields };
  const sampledEdit = { channel, fields: normalizers[channel](fields) };
  return planTickPropertySplit(source, { action, single: claim, sampledEdit });
}

function planTickPropertySplit(source, request) {
  try {
    return planTickInterpolationSplit(source, request);
  } catch (error) {
    if (error instanceof IncomingSampleMismatch && request.single.offset === 0) {
      return planTickInterpolationSplit(source, { ...request, startRepairs: new Set(error.indices) });
    }
    if (!(error instanceof SplitPrefixSampleMismatch) || request.single.offset < 2) throw error;
    return planTickInterpolationSplit(source, { ...request, bridge: true });
  }
}

function splitLayout(ownership, frameIndex, durations, channels, { selectedOffset, overrides, rewriteDecimalFields,
  selectedBlend, retainedBlendAxes, sprite, boundaryContext = '' } = {}) {
  const frame = ownership.action.frames[frameIndex], block = ownership.blocks[frameIndex];
  let start = 0;
  const starts = durations.map(ticks => {
    const at = start;
    start += ticks;
    return at;
  });
  const properties = starts.map(at => {
    const selected = at === selectedOffset;
    const fields = selected ? overrides : null, blend = selected ? selectedBlend : null;
    const values = at ? childProperties(channels, sample(ownership.action, frameIndex, at), frame, fields, boundaryContext, blend) :
      fields || blend ? { fields: fields || {}, blend } : null;
    if (values && fields && rewriteDecimalFields?.length) values.rewriteDecimalFields = rewriteDecimalFields;
    if (values && blend) values.retainedBlendAxes = retainedBlendAxes;
    return values;
  });
  const parts = splitText(block, durations, properties, channels, starts.indexOf(selectedOffset), sprite, ownership.range, frame.fieldCount);
  return { block, durations, channels, starts, properties, parts };
}

function composeSplitPatch(source, layouts) {
  const start = layouts[0].block.start, end = layouts.at(-1).block.end;
  let cursor = start, text = '';
  for (const { block, parts } of layouts) {
    text += source.slice(cursor, block.start) + parts.map(part => part.text).join('');
    cursor = block.end;
  }
  return { start, end, text };
}

function planTickInterpolationSplit(source, { action, single, sprite, collision, sampledEdit, flipEdit, blendModeEdit, bridge = false, startRepairs }) {
  if (!Number.isSafeInteger(action) || !single) throw new Error('Select one exact finite tick.');
  const ownership = frameElementRanges(source, action);
  const before = ownership.action, { frames, loopStart } = before;
  const location = locateEditableTick(before, single.tick);
  if (before.readOnly || !location || location.frameIndex !== single.frameIndex || location.offset !== single.offset) {
    throw new Error('Select one exact finite tick in an authoritative Action.');
  }
  const { frameIndex, start, duration, offset } = location;
  const editKind = blendModeEdit ? 'blend' : sampledEdit?.channel;
  const editName = flipEdit ? 'Flip' : interpolationLabels[editKind], editsScale = editKind === 'scale';
  const editsAngle = editKind === 'angle', editsDecimal = editsScale || editsAngle;
  const editsBlend = sampledEdit?.channel === 'blend';
  const editsProperty = Boolean(sampledEdit || flipEdit || blendModeEdit);
  const editsStart = editsProperty && offset === 0;
  if (duration < 2 && !editsStart) {
    throw new Error('This element already has one tick. Use the ordinary ' + (sprite ? 'sprite' : 'collision') + ' review.');
  }
  if (duration > MAX_OFFSET_SPLIT_TICKS) {
    throw new Error('Exact interpolation split proof is limited to ' + MAX_OFFSET_SPLIT_TICKS + ' ticks in an element.');
  }
  const frame = frames[frameIndex], block = ownership.blocks[frameIndex];
  if (sprite && sprite.group === frame.group && sprite.index === frame.index) throw new Error('Choose a different sprite for the selected tick.');
  if (protectedNote.test(block.text)) throw new Error('The selected element has a protected annotation. Review it in AIR Source.');
  const createOwnershipEditor = collision?.operation.kind === 'make-local' ? createTickCollisionMakeLocalEditor :
    collision?.operation.kind === 'return-to-default' ? createTickCollisionReturnEditor : null;
  const ownershipEdit = createOwnershipEditor && {
    createEditor: createOwnershipEditor, original: createOwnershipEditor(source, collision)(ownership, frameIndex, offset)
  };
  const originalFlip = flipEdit && normalizeAuthoredProperties({ flags: frame.flags }).flags;
  if (flipEdit && originalFlip === flipEdit.flags) throw new Error('The selected tick already has the requested Flip.');
  const hold = frames.findIndex(frame => frame.rawTime < 0);
  if (hold >= 0 && (frames[hold].rawTime !== -1 || hold !== frames.length - 1)) {
    throw new Error('A nonterminal hold or unsupported negative duration prevents an exact interpolation split.');
  }
  const nextIndex = successorOf(frameIndex, frames.length, loopStart);
  const channels = channelsOf(frames[nextIndex]), incomingChannels = channelsOf(frame);
  const incomingIndices = incomingChannels.length ? frames.flatMap((_frame, i) =>
    i !== frameIndex && successorOf(i, frames.length, loopStart) === frameIndex ? [i] : []) : [];
  const receivesOnly = duration > 1 && !channels.length && incomingIndices.length > 0;
  const receivesOnlySpriteOrCollision = receivesOnly && Boolean(sprite || collision);
  // Matching-channel start edits can move a predecessor sample and use the existing repair path.
  const receivesOnlySampled = receivesOnly && sampledEdit &&
    (offset > 0 || !incomingChannels.includes(editKind));
  // A first-row directive has no native or Maker target when playback loops to a later element.
  const dormantIncoming = Boolean(sprite || collision || sampledEdit) && frameIndex === 0 && duration > 1 &&
    loopStart > 0 && incomingChannels.length > 0 && !channels.length;
  const offsetBesideOutgoing = editKind === 'offset' && offset > 0 && channels.length > 0 && !channels.includes('offset');
  const proveAllChannels = Boolean(flipEdit || blendModeEdit || receivesOnlySampled || receivesOnlySpriteOrCollision ||
    dormantIncoming || offsetBesideOutgoing);
  if (proveAllChannels && !channels.length && !incomingIndices.length && !dormantIncoming) {
    throw new Error('The selected element has no interpolation to preserve. Use the ordinary tick ' + editName + ' editor.');
  }
  if (sampledEdit && editsStart && !channels.length && !receivesOnlySampled && !dormantIncoming &&
      !(incomingChannels.includes(editKind) && incomingIndices.length)) {
    throw new Error('The selected start has no interpolation to preserve for this ' + editName + '. Use the ordinary tick ' + editName + ' editor.');
  }
  if (editKind === 'offset' && !editsStart && !channels.length && !receivesOnlySampled && !dormantIncoming) {
    throw new Error('The selected element has no outgoing Offset interpolation to edit.');
  }
  if (!proveAllChannels && !editsStart && !channels.length) throw new Error('The element has no outgoing interpolation to preserve.');
  const proofChannels = proveAllChannels ? knownChannels : sampledEdit && !channels.includes(editKind) ? [editKind, ...channels] : channels;
  const segments = new Map(buildTickIndex(before).segments.map(span => [span.frameIndex, span]));
  requireFiniteSpan(segments, frameIndex);
  const hasAffectedSuccessor = channels.length || (!proveAllChannels && !editsStart);
  if (hasAffectedSuccessor) requireFiniteSpan(segments, nextIndex);
  // Only the selected and next rows own the incident directives. External predecessors' own incoming relationships stay untouched.
  requireDirectiveOwnership(ownership, frameIndex);
  if (frameIndex !== nextIndex && hasAffectedSuccessor) requireDirectiveOwnership(ownership, nextIndex);
  const verifyScale = editsScale || proveAllChannels;
  const readEndpoints = (owned, index, kinds) => nativeEndpoints(owned, index, kinds, verifyScale, Boolean(blendModeEdit));
  // Stock skips offset interpolation at elapsed zero. An isolated one-tick child can
  // introduce an otherwise overflowing signed subtraction that never executes.
  const readNativeSample = (kind, from, to, current, target, elapsed, progress) =>
    proveAllChannels && kind === 'offset' && elapsed === 0 ? nativeStaticOffset(current) :
      nativeChannel(kind, from, to, current, target, elapsed, progress);
  const originalFrom = readEndpoints(ownership, frameIndex, [...new Set([...proofChannels, ...incomingChannels])]);
  const originalTo = readEndpoints(ownership, nextIndex, channels);
  if (channels.includes('offset') && (!proveAllChannels || duration > 1)) nativeOffset(frame, frames[nextIndex], 0);
  for (const index of incomingIndices) {
    const span = requireFiniteSpan(segments, index);
    readEndpoints(ownership, index, incomingChannels);
    if (incomingChannels.includes('offset') && (!proveAllChannels || span.duration > 1)) nativeOffset(frames[index], frame, 0);
  }

  const editsSample = sampledEdit || blendModeEdit;
  const selectedBefore = editsSample && sampledChannel(editKind, sample(before, frameIndex, offset));
  const progressAt = (tick, ticks) => float32(float32(tick) / float32(ticks));
  const selectedNative = editsSample && nativeChannel(editKind, originalFrom[editKind], originalTo[editKind],
    frame, frames[nextIndex], offset, progressAt(offset, duration));
  if (editsScale) requireSupportedScales(selectedBefore, selectedNative);
  if (editsBlend && selectedBefore.mode === 'none') {
    throw new Error('The selected tick has normal Blend mode. Sampled Blend editing preserves the mode.');
  }
  const sampleKey = field => editsAngle ? 'degrees' : field;
  const decimalTokens = editsDecimal && Object.fromEntries(Object.entries(sampledEdit.fields).map(([field, value]) => [field, decimalText(value)]));
  const targets = editsDecimal ? Object.fromEntries(Object.entries(decimalTokens).map(([field, token]) =>
    [field, readSplitFloat(token, editsAngle ? 0 : 1, editName)])) :
    sampledEdit?.fields;
  // A requested zero uses canonical 0. Changing only an explicitly requested zero's sign is a no-op.
  // The exact preservation comparison below still distinguishes signed zero on all unedited samples.
  const editedAxes = sampledEdit && Object.keys(sampledEdit.fields).filter(axis =>
    sampledEdit.fields[axis] !== selectedBefore[sampleKey(axis)] ||
      ((editsDecimal || editsBlend) && targets[axis] !== selectedNative[sampleKey(axis)]));
  if (editedAxes && !editedAxes.length) throw new Error('The selected tick already has the requested sampled ' + editName + '.');
  const retainedBlendAxes = editsBlend ? Object.keys(blendAxes).filter(axis => !Object.hasOwn(sampledEdit.fields, axis)) : [];
  for (const axis of retainedBlendAxes) retainedBlendByte(axis, selectedBefore, selectedNative, single.tick);
  const requestedAxes = editsBlend ? Object.keys(sampledEdit.fields) : editedAxes;
  const overrides = requestedAxes && Object.fromEntries(requestedAxes.map(axis => [axis, sampledEdit.fields[axis]]));
  const expectedMode = blendModeEdit && requestedBlendMode(blendModeEdit, selectedBefore, selectedNative, single.tick);
  const expectedSample = expectedMode || (requestedAxes && { ...selectedBefore,
    ...Object.fromEntries(requestedAxes.map(axis => [sampleKey(axis), overrides[axis]])) });
  const expectedNative = expectedMode || (requestedAxes && { ...selectedNative,
    ...Object.fromEntries(requestedAxes.map(axis => [sampleKey(axis), targets[axis]])) });
  const rewriteDecimalFields = editsDecimal ? editedAxes : [];
  // A self-loop is both the edited element and its own incoming predecessor. Its final child targets the new start
  // but samples only at elapsed zero. The middle child targets the tail's original sample.
  const childTimes = startRepairs?.has(frameIndex) ? [1, duration - 2, 1] :
    [...(bridge ? [offset - 1, 1] : [offset]), 1, duration - offset - 1].filter(value => value > 0);
  const selectedLayout = splitLayout(ownership, frameIndex, childTimes, channels, { selectedOffset: offset,
    overrides: flipEdit || (editsBlend ? null : overrides), rewriteDecimalFields,
    selectedBlend: editsBlend || blendModeEdit ? expectedSample : null,
    retainedBlendAxes, sprite });
  const layouts = frames.map((original, index) => {
    if (index === frameIndex) return selectedLayout;
    if (!startRepairs?.has(index)) return null;
    const predecessor = ownership.blocks[index];
    if (protectedNote.test(predecessor.text)) {
      throw new Error('Incoming ' + editName + ' predecessor element ' + (index + 1) + ' has a protected annotation. Review it in AIR Source.');
    }
    requireDirectiveOwnership(ownership, index);
    const tailTick = segments.get(index).endExclusive - 1;
    const boundaryContext = 'Incoming ' + editName + ' predecessor element ' + (index + 1) + ', tail at Action tick ' + tailTick + ': ';
    return splitLayout(ownership, index, [original.rawTime - 1, 1], incomingChannels, { boundaryContext });
  });
  let totalElements = 0;
  const remapping = layouts.map((layout, i) => {
    const count = layout?.durations.length ?? 1, to = totalElements + 1;
    totalElements += count;
    return { from: i + 1, to, count };
  });
  // An authored LoopStart may also appear after the final frame. Preserve that trailing marker's position.
  const shifted = index => (remapping[index]?.to ?? totalElements + 1) - 1;
  const added = totalElements - frames.length, isolatedIndex = shifted(frameIndex) + selectedLayout.starts.indexOf(offset);
  const editedLayouts = layouts.filter(Boolean);
  const patch = composeSplitPatch(source, editedLayouts);
  let output = applyActionPatches(source, [patch]);
  const neutral = frameElementRanges(output, action);
  const expected = frames.flatMap((original, i) => layouts[i] ? layouts[i].durations.map((ticks, child) =>
    ({ original, duration: ticks, child, layout: layouts[i] })) : [{ original, duration: original.rawTime, child: null }]);
  if (neutral.action.frames.length !== expected.length || neutral.action.loopStart !== shifted(loopStart) ||
      !same(neutral.action.loopMarkers, before.loopMarkers.map(shifted)) ||
      !expected.every(({ original, duration: ticks, child, layout }, index) => {
        const actual = neutral.action.frames[index], pose = tickFramePose(original);
        if (child !== null) {
          if (layout.properties[child]) {
            const { fields, blend } = layout.properties[child];
            Object.assign(pose, fields);
            if (blend && !equalChannel('blend', parseBlend(actual.blend), blend)) return false;
            if (blend) pose.blend = actual.blend;
            pose.fieldCount = layout.parts[child].expectedFields;
          }
          if (child) pose.interpolate = layout.channels;
          if (index === isolatedIndex) Object.assign(pose, sprite);
        }
        return actual.rawTime === ticks && same(tickFramePose(actual), pose) &&
          ['clsn1', 'clsn2'].every(kind => actual[kind + 'Ownership'] === (child > 0 &&
            original[kind + 'Ownership'] === 'default-declared-for-this-element' ? 'inherited-default' : original[kind + 'Ownership']));
      })) throw new Error('The split would change an unreviewed AIR element, LoopStart, or collision default.');

  let afterOwnership = neutral, collisionWitness;
  if (collision) {
    const edited = editIsolatedCollision(output, neutral, isolatedIndex, collision, ownershipEdit);
    output = edited.output;
    afterOwnership = frameElementRanges(output, action);
    const { action: after } = afterOwnership;
    if (after.frames.length !== expected.length || after.loopStart !== neutral.action.loopStart ||
        !same(after.loopMarkers, neutral.action.loopMarkers) ||
        !neutral.action.frames.every((prior, index) => {
          const actual = after.frames[index], ignored = index === isolatedIndex ? collision.groupKey : '';
          return actual.rawTime === prior.rawTime && same(tickFramePose(actual, ignored), tickFramePose(prior, ignored)) &&
            ['clsn1', 'clsn2'].every(kind => kind === ignored || actual[kind + 'Ownership'] === prior[kind + 'Ownership']) &&
            (!ignored || edited.verify(actual));
        })) throw new Error('The collision split would change an unreviewed tick, box, or shared default.');
    const suffix = source.slice(block.end);
    if (!output.startsWith(source.slice(0, block.start)) || !output.endsWith(suffix)) {
      throw new Error('The collision split would change AIR source outside the reviewed element.');
    }
    patch.text = output.slice(block.start, output.length - suffix.length);
    collisionWitness = edited.witness;
    if (collisionWitness.declaresOnOriginalElement) {
      const verifyDefault = createTickCollisionDefaultVerifier(source, output, patch);
      if (!expected.every(({ original }, index) => verifyDefault(original, after.frames[index]))) {
        throw new Error('The collision split would change an unreviewed shared Default declaration.');
      }
    }
  }

  const after = afterOwnership.action;
  const postSegments = new Map(buildTickIndex(after).segments.map(span => [span.frameIndex, span]));
  const postStart = postSegments.get(after.loopStart)?.start ?? null, originalStart = segments.get(loopStart)?.start ?? null;
  if (postStart !== originalStart) throw new Error('The split would move the loop entry tick.');
  const selectedStart = shifted(frameIndex);
  const newIncomingTarget = readEndpoints(afterOwnership, selectedStart, incomingChannels);
  const mismatches = [];
  const incoming = incomingIndices.map(index => {
    const span = segments.get(index), wraps = index + 1 === frames.length;
    const repaired = startRepairs?.has(index);
    const tailIndex = shifted(index) + remapping[index].count - 1;
    const next = successorOf(tailIndex, after.frames.length, after.loopStart);
    const revisedTarget = after.frames[selectedStart];
    // Offset interpolation uses flag-adjusted endpoints even when the authored X and Y are identical.
    const targetChanged = kind => {
      const prior = originalFrom[kind], revised = newIncomingTarget[kind];
      // A Blend predecessor reads only the target's alpha operands. It keeps its own mode.
      if (blendModeEdit && kind === 'blend') return Object.keys(blendAxes).some(axis => prior[axis] !== revised[axis]);
      return !equalChannel(kind, prior, revised) || (flipEdit && kind === 'offset' &&
        Object.keys(axisFlags).some(axis => storedOffset(frame, axis) !== storedOffset(revisedTarget, axis)));
    };
    const dormantBlend = blendModeEdit && editsStart && parseBlend(frames[index].blend).mode === 'none';
    const affectsSamples = kind => !(kind === 'blend' && dormantBlend) && targetChanged(kind);
    const movedSampleTarget = !dormantBlend && incomingChannels.includes(editKind) &&
      (targetChanged(editKind) || ((editsDecimal || editsBlend) &&
        !equalChannel(editKind, sampledChannel(editKind, frame), sampledChannel(editKind, revisedTarget))));
    const incomingProof = !editsStart ? [] : proveAllChannels && incomingChannels.some(affectsSamples) ? incomingChannels :
      movedSampleTarget ? [editKind] : [];
    if (next !== selectedStart || !incomingChannels.every(kind =>
      incomingProof.includes(kind) || !affectsSamples(kind))) {
      throw new Error('The split would change an incoming interpolation transition.');
    }
    if (incomingProof.length && !repaired) {
      const edge = wraps ? 'repeat wrap' : 'preceding element';
      if (span.duration > MAX_OFFSET_SPLIT_TICKS) {
        throw new Error('Exact incoming ' + editName + ' proof from the ' + edge + ' is limited to ' + MAX_OFFSET_SPLIT_TICKS + ' ticks.');
      }
      const prior = frames[index], revised = after.frames[tailIndex];
      const priorOperands = readEndpoints(ownership, index, incomingProof);
      const revisedOperands = readEndpoints(afterOwnership, tailIndex, incomingProof);
      for (let i = 0; i < span.duration; i++) {
        const beforeFrame = sample(before, index, i), afterFrame = sample(after, tailIndex, i);
        const changed = incomingProof.find(kind => {
          const beforeMaker = sampledChannel(kind, beforeFrame), afterMaker = sampledChannel(kind, afterFrame);
          if (proveAllChannels && !equalChannel(kind, beforeMaker, afterMaker)) return true;
          const beforeNative = readNativeSample(kind, priorOperands[kind], originalFrom[kind], prior, frame, i, progressAt(i, span.duration));
          const afterNative = readNativeSample(kind, revisedOperands[kind], newIncomingTarget[kind], revised, revisedTarget,
            i, progressAt(i, revised.rawTime));
          if (kind === 'scale' && verifyScale) requireSupportedScales(beforeMaker, beforeNative);
          return !equalChannel(kind, beforeMaker, afterMaker) || !equalChannel(kind, beforeNative, afterNative);
        });
        if (changed) {
          const message = 'This edit cannot preserve the exact incoming ' + interpolationLabels[changed] + ' at Action tick ' +
            (span.start + i) + ' (' + edge + '). Nothing was written.';
          if (startRepairs || span.duration < 2) throw new Error(message);
          mismatches.push({ index, message });
          break;
        }
      }
    }
    return { fromElement: index + 1, toElement: frameIndex + 1, wraps,
      startTick: span.start, endTick: span.endExclusive - 1, channels: incomingChannels,
      ...(incomingProof.length ? { verification: 'samples' } : {}) };
  });

  let sampledWitness;
  function proveChildren(originalIndex, compared, from, to) {
    const layout = layouts[originalIndex], span = segments.get(originalIndex);
    const sourceFrame = frames[originalIndex], sourceNext = frames[successorOf(originalIndex, frames.length, loopStart)];
    const selected = originalIndex === frameIndex;
    return layout.durations.map((ticks, child) => {
      const index = shifted(originalIndex) + child, at = layout.starts[child];
      const targetIndex = successorOf(index, after.frames.length, after.loopStart);
      const actual = after.frames[index], next = after.frames[targetIndex];
      if (postSegments.get(index)?.start !== span.start + at) {
        throw new Error('A split child would move an unreviewed Action tick. Nothing was written.');
      }
      const nativeFrom = readEndpoints(afterOwnership, index, compared);
      const nativeTo = readEndpoints(afterOwnership, targetIndex, layout.channels);
      for (let i = 0; i < ticks; i++) {
        const originalTick = at + i;
        const priorMaker = sample(before, originalIndex, originalTick), nextMaker = sample(after, index, i);
        const priorProgress = progressAt(originalTick, span.duration), nextProgress = progressAt(i, ticks);
        for (const kind of compared) {
          const priorSample = sampledChannel(kind, priorMaker);
          const nextSample = sampledChannel(kind, nextMaker);
          const edited = Boolean(selected && editsSample && originalTick === offset && kind === editKind);
          const makerMatches = equalChannel(kind, edited ? expectedSample : priorSample, nextSample);
          const priorNative = readNativeSample(kind, from[kind], to[kind], sourceFrame, sourceNext, originalTick, priorProgress);
          if (kind === 'scale' && verifyScale) requireSupportedScales(priorSample, priorNative);
          const nextNative = (!proveAllChannels || makerMatches) &&
            readNativeSample(kind, nativeFrom[kind], nativeTo[kind], actual, next, i, nextProgress);
          if (!makerMatches || !equalChannel(kind, edited ? expectedNative : priorNative, nextNative)) {
            const tick = span.start + originalTick;
            const message = edited ? 'The requested ' + editName + ' cannot be represented exactly in both preview models at Action tick ' +
              tick + '. Nothing was written.' :
              'This split cannot preserve the exact sampled ' + interpolationLabels[kind] + ' at Action tick ' +
              tick + '. Nothing was written.';
            if (selected && editsProperty && !bridge && originalTick < offset) throw new SplitPrefixSampleMismatch(message);
            if (selected && editsStart && !startRepairs && duration > 2 && frameIndex === nextIndex &&
                !edited && (kind === editKind || flipEdit && kind === 'offset') && targetIndex === isolatedIndex) {
              if (!mismatches.some(item => item.index === frameIndex)) mismatches.push({ index: frameIndex, message });
              continue;
            }
            throw new Error(selected ? message : 'Incoming ' + editName + ' predecessor element ' + (originalIndex + 1) + ': ' + message);
          }
          if (edited) {
            sampledWitness = {
              before: { maker: selectedBefore, native: priorNative },
              after: { maker: nextSample, native: nextNative },
              ...(blendModeEdit ? {} : { editedAxes }),
              ...(editsDecimal ? { canonicalTokens: Object.fromEntries(editedAxes.map(axis => [axis, decimalTokens[axis]])) } : {}),
              ...(editsBlend || blendModeEdit ? { authoredToken: rawFrameFields(afterOwnership.blocks[index])[6] } : {}),
              ...(receivesOnlySampled ? { receivesOnly: true } : {}),
              ...(offsetBesideOutgoing ? { outgoingChannels: channels } : {}),
              bridge: bridge ? {
                element: isolatedIndex, tick: start + offset - 1,
                [editKind]: sampledChannel(editKind, sample(before, frameIndex, offset - 1))
              } : null
            };
          }
        }
      }
      const first = sample(after, index, 0), last = sample(after, index, ticks - 1);
      return { element: index + 1, startTick: span.start + at, endTick: span.start + at + ticks - 1, duration: ticks,
        channels: Object.fromEntries(compared.map(kind =>
          [kind, { first: sampledChannel(kind, first), last: sampledChannel(kind, last) }])) };
    });
  }

  const children = proveChildren(frameIndex, proofChannels, originalFrom, originalTo);
  if (mismatches.length) throw new IncomingSampleMismatch(mismatches);
  for (const index of incomingIndices.filter(index => startRepairs?.has(index))) {
    proveChildren(index, incomingChannels, readEndpoints(ownership, index, incomingChannels), originalFrom);
  }
  const predecessorRepairs = [...(startRepairs || [])].sort((left, right) => left - right).map(index => {
    const span = segments.get(index), tailIndex = shifted(index) + remapping[index].count - 1;
    return { fromElement: index + 1, tailElement: tailIndex + 1,
      targetElement: successorOf(tailIndex, after.frames.length, after.loopStart) + 1,
      wraps: index + 1 === frames.length, startTick: span.start, endTick: span.endExclusive - 1,
      tailTick: span.endExclusive - 1, durations: layouts[index].durations, channels: layouts[index].channels };
  });
  const consumers = previewConsumers(source, output, action);
  requireComparableSplitTopology(source, action, consumers);
  requireComparableSplitTopology(output, action, consumers);
  const loop = { before: loopStart + 1, after: after.loopStart + 1, tick: originalStart };
  const offsetOnly = proofChannels.length === 1 && proofChannels[0] === 'offset' && incomingChannels.every(kind => kind === 'offset');
  return { patch, output, action, tick: single.tick, isolatedIndex, added, childTimes, remapping, consumers,
    affectedFrom: remapping.find(item => item.count > 1)?.from ?? null,
    duplicateCommentLines: commentCount(patch.text) - commentCount(source.slice(patch.start, patch.end)),
    ...(collisionWitness ? { collisionWitness } : {}),
    ...(sampledWitness ? { [blendModeEdit ? 'blendModeWitness' : 'sampled' + editName + 'Witness']: sampledWitness } : {}),
    ...(flipEdit ? { flipWitness: { before: originalFlip, after: flipEdit.flags, bridge: bridge ? {
      element: isolatedIndex, tick: start + offset - 1, offset: point(sample(before, frameIndex, offset - 1))
    } : null } } : {}),
    interpolationWitness: { channels: proofChannels, samplesChecked: duration, children, incoming, loopStart: loop,
      ...(receivesOnlySpriteOrCollision ? { receivesOnly: true } : {}),
      ...(dormantIncoming ? { dormantIncoming: true } : {}),
      ...(predecessorRepairs.length ? { predecessorRepairs } : {}) },
    ...(offsetOnly ? { offsetWitness: { samplesChecked: duration, loopStart: loop,
      children: children.map(({ channels, ...span }) => ({ ...span, ...channels.offset })),
      incoming: incoming.map(({ channels, ...span }) => span) } } : {}) };
}

module.exports = { MAX_OFFSET_SPLIT_TICKS, normalizeSplitSprite, normalizeSplitCollision, normalizeSampledOffsetFields,
  normalizeSampledScaleFields, normalizeSampledAngleFields, normalizeSampledBlendFields, planTickInterpolatedSpriteEdit,
  planTickInterpolatedCollisionEdit, planTickInterpolatedOffsetEdit, planTickInterpolatedScaleEdit, planTickInterpolatedAngleEdit,
  planTickInterpolatedBlendEdit, normalizeInterpolatedFlipFields, planTickInterpolatedFlipEdit,
  normalizeInterpolatedBlendModeFields, planTickInterpolatedBlendModeEdit };
