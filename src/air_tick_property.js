'use strict';

// Authored frame-row properties for AIR (A2d, generalized from the accepted A2c offset helper).
// Lexical: only the requested tokens change. Optional columns are inserted only through the highest changed column.
// Dependency: element-level coverage over every source edge i -> successor(i), per sampled channel. No tick-sized arrays.

const PLAIN_INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)$/;
// Public blend forms: blank, A, A1, S, and AS<0-256>D<0-256>.
const BLEND_BASIC = new Set(['', 'A', 'A1', 'S']);
// Requestable flip forms (case-insensitive). HH is not equivalent to H: the engine applies sign per occurrence.
const FLAG_TOKENS = new Set(['', 'H', 'V', 'HV', 'VH']);
const FIELD_ORDER = ['x', 'y', 'flags', 'blend', 'scaleX', 'scaleY', 'angle'];
// Row field index for each property (AIR order: group, index, x, y, time, flip, blend, scaleX, scaleY, angle).
const FIELD_INDEX = { x: 2, y: 3, flags: 5, blend: 6, scaleX: 7, scaleY: 8, angle: 9 };
// Sampled channel that a change can move (sample() in src/air_visual.js).
const CHANNEL = { x: 'offset', y: 'offset', flags: 'offset', blend: 'blend', scaleX: 'scale', scaleY: 'scale', angle: 'angle' };
// Parser defaults for an absent column (src/air_preview_model.js parseAir).
const DEFAULT = { flags: '', blend: '', scaleX: 1, scaleY: 1, angle: 0 };
// Explicit placeholders for inserted columns that the request does not set.
const PLACEHOLDER_BY_FIELD = { 5: '', 6: '', 7: '1', 8: '1', 9: '0' };

function fail(message) {
  throw new Error(message);
}

function splitLines(text) {
  const parts = String(text).split(/(\r\n|\n|\r)/), lines = [];
  for (let index = 0; index < parts.length; index += 2) lines.push({ content: parts[index], eol: parts[index + 1] ?? '' });
  return lines;
}

// Returns null for a non-frame line. Throws when a line looks like a frame row but is not five plain integers.
function frameRowFields(content) {
  const commentAt = content.indexOf(';');
  const body = commentAt >= 0 ? content.slice(0, commentAt) : content;
  if (!/^[ \t]*-?\d+[ \t]*,/.test(body)) return null;
  const fields = [];
  let position = 0;
  for (;;) {
    const comma = body.indexOf(',', position);
    const end = comma < 0 ? body.length : comma;
    const raw = body.slice(position, end), token = raw.trim();
    const start = position + (raw.length - raw.trimStart().length);
    fields.push({ start, end: start + token.length, token });
    if (comma < 0) break;
    position = comma + 1;
  }
  if (fields.length < 5) throw new Error('Offset edits need a mandatory five-column AIR frame row.');
  for (let index = 0; index < 5; index += 1) {
    if (!PLAIN_INTEGER.test(fields[index].token)) throw new Error('AIR frame row fields must be plain integers before an offset edit.');
  }
  return { body, tail: content.slice(body.length), fields };
}

function authoredFrameRow(lines, purpose) {
  const rows = [];
  lines.forEach((line, index) => {
    const row = frameRowFields(line.content);
    if (row) rows.push({ index, row });
  });
  if (rows.length !== 1) fail('An authored property ' + purpose + ' needs exactly one AIR frame row in the element block.');
  return rows[0];
}

// Numeric request value: the author's finite JS number (or decimal string), not rounded. Math.fround is checked
// only for native overflow. The text is String(value) with any exponent expanded to plain decimal digits.
function numericValue(input) {
  let value;
  if (typeof input === 'number') value = input;
  else if (typeof input === 'string' && DECIMAL.test(input.trim())) value = Number(input.trim());
  else fail('Scale and angle must be finite decimal numbers.');
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) fail('Scale and angle must be finite decimal numbers within range.');
  return value;
}

function expandExponent(text) {
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/i.exec(text);
  if (!match) fail('Scale and angle could not be written as plain decimal text.');
  const [, sign, integerPart, fraction = '', exponent] = match;
  const digits = integerPart + fraction, point = integerPart.length + Number(exponent);
  let body;
  if (point <= 0) body = '0.' + '0'.repeat(-point) + digits;
  else if (point >= digits.length) body = digits + '0'.repeat(point - digits.length);
  else body = digits.slice(0, point) + '.' + digits.slice(point);
  return sign + body;
}

function decimalText(input) {
  const text = String(numericValue(input));
  if (text === '-0') return '0';
  return /e/i.test(text) ? expandExponent(text) : text;
}

// Canonical flip for a supported token, or null (unusual flags are never equivalent to a request).
function flagsCanonical(text) {
  const upper = String(text).trim().toUpperCase();
  if (!FLAG_TOKENS.has(upper)) return null;
  return upper === 'VH' ? 'HV' : upper;
}

// Canonical blend for a supported token, or null. Custom modes require both alpha lanes.
function blendCanonical(text) {
  const upper = String(text).trim().toUpperCase();
  if (BLEND_BASIC.has(upper)) return upper;
  const match = /^(AS|SS|SAS)(\d+)D(\d+)$/.exec(upper);
  if (!match) return null;
  const [, mode, src, dst] = match;
  const source = Number(src), destination = Number(dst);
  if (!Number.isSafeInteger(source) || !Number.isSafeInteger(destination) || source > 256 || destination > 256) return null;
  return mode + source + 'D' + destination;
}

function blendRequest(text) {
  const canonical = blendCanonical(text);
  if (canonical === null) fail('Blend must be blank, A, A1, S, or an AS, SS or SAS token with both alpha lanes from 0 to 256; other forms are not generated.');
  return canonical;
}

// Validates a request and returns a plain canonical object with only the requested keys.
function normalizeAuthoredProperties(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail('Authored properties must be an object.');
  const out = {};
  for (const key of Object.keys(fields)) {
    if (!FIELD_ORDER.includes(key)) fail('Unknown authored property ' + key + '.');
    const value = fields[key];
    if (value === undefined) continue;
    if (key === 'x' || key === 'y') {
      if (!Number.isSafeInteger(value)) fail(key + ' offset must be a safe integer.');
      out[key] = value;
    } else if (key === 'flags') {
      const canonical = flagsCanonical(String(value));
      if (canonical === null) fail('Flip must be blank, H, V, HV, or VH.');
      out.flags = canonical;
    } else if (key === 'blend') {
      out.blend = blendRequest(String(value));
    } else {
      out[key] = numericValue(value);
    }
  }
  return out;
}

function captureAuthoredProperties(blockText) {
  if (typeof blockText !== 'string') fail('Authored property block text must be a string.');
  const { row } = authoredFrameRow(splitLines(blockText), 'copy');
  return Object.freeze(Object.fromEntries(FIELD_ORDER.map(key => {
    const token = row.fields[FIELD_INDEX[key]]?.token ?? null;
    const input = key === 'x' || key === 'y' ? Number(token) : token === null || token === '' ? DEFAULT[key] : token;
    try {
      const value = normalizeAuthoredProperties({ [key]: input })[key];
      return [key, Object.freeze({ token, value, supported: true })];
    } catch {
      return [key, Object.freeze({ token, value: null, supported: false })];
    }
  })));
}

function selectClipboardProperties(snapshot, fieldMask) {
  if (!Array.isArray(fieldMask) || !fieldMask.length || fieldMask.length > FIELD_ORDER.length ||
      fieldMask.some(key => !FIELD_ORDER.includes(key)) || new Set(fieldMask).size !== fieldMask.length) {
    fail('Choose at least one distinct authored clipboard field.');
  }
  const chosen = {};
  for (const key of FIELD_ORDER) {
    if (!fieldMask.includes(key)) continue;
    const item = snapshot?.[key];
    if (item?.supported !== true || item.value === null || item.value === undefined) {
      fail('The copied ' + key + ' value is not supported for paste. Leave that field unchecked or edit it in AIR Source.');
    }
    chosen[key] = item.value;
  }
  return normalizeAuthoredProperties(chosen);
}

// Authored equality against a targeted token. Unusual targeted flips and malformed nonblank numeric tokens are refused,
// never repaired or treated as a parser-default no-op. Blank scale and angle follow the pinned parser default
// (blank optional columns are ignored, so the default applies).
function sameAsRequest(key, token, requested) {
  if (key === 'x' || key === 'y') return Number(token) === requested;
  if (key === 'flags') {
    if (token === undefined || token.trim() === '') return requested === '';
    const canonical = flagsCanonical(token);
    if (canonical === null) fail('Targeted flip token ' + token.trim() + ' is not a supported AIR flip; edit it in AIR Source.');
    return canonical === requested;
  }
  if (key === 'blend') {
    if (token === undefined || token.trim() === '') return requested === '';
    return blendCanonical(token) === requested;
  }
  if (token === undefined || token.trim() === '') return DEFAULT[key] === requested;
  if (!DECIMAL.test(token.trim())) fail('Targeted ' + key + ' token ' + token.trim() + ' is malformed; edit it in AIR Source.');
  return Number(token.trim()) === requested;
}

function replacementText(key, value) {
  if (key === 'x' || key === 'y') return String(value);
  if (key === 'flags' || key === 'blend') return value;
  return decimalText(value);
}


// Edits one authored frame row lexically. Returns { text, changedFields } in canonical field order.
function editAuthoredProperties(blockText, fields) {
  if (typeof blockText !== 'string') fail('Authored property block text must be a string.');
  return editAuthoredRow(blockText, normalizeAuthoredProperties(fields));
}

// Internal split edits may need a canonical decimal even when its Maker value matches the existing token.
function editSplitProperties(blockText, fields, rewriteDecimalFields) {
  const values = normalizeAuthoredProperties(fields);
  return editAuthoredRow(blockText, values, rewriteDecimalFields);
}

// Internal split output only. The proof reads back the generated alpha bytes and checks their mode.
function editSplitBlend(blockText, mode, src, dst, retainedAxes) {
  const prefix = { add: 'AS', sub: 'SS', subadd: 'SAS' }[mode];
  if (!prefix || ![src, dst].every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
    fail('A split boundary needs an exactly representable authored Blend mode and integer alpha bytes.');
  }
  if (!retainedAxes) return editAuthoredRow(blockText, { blend: prefix + src + 'D' + dst }).text;
  const { row } = authoredFrameRow(splitLines(blockText), 'edit');
  const explicit = /^(AS|SS|SAS)(\d+)(?:D(\d+))?$/i.exec(row.fields[FIELD_INDEX.blend]?.token ?? '');
  // Maker clamps directly. The pinned native readers mask the authored integer before clamping.
  const digits = (axis, sample, original) => retainedAxes.includes(axis) && original !== undefined &&
    Number(original) < 0x4000 && Math.min(255, Number(original)) === sample &&
    Math.min(255, Number(original) & 0x3fff) === sample ? original : sample;
  const blend = prefix + digits('src', src, explicit?.[2]) + 'D' + digits('dst', dst, explicit?.[3]);
  return editAuthoredRow(blockText, { blend }, ['blend']).text;
}

function editAuthoredRow(blockText, requested, rewriteFields = []) {
  const keys = FIELD_ORDER.filter(key => Object.hasOwn(requested, key));
  if (!keys.length) return { text: blockText, changedFields: [] };

  const lines = splitLines(blockText);
  const { index, row } = authoredFrameRow(lines, 'edit');
  const existing = row.fields;

  const changed = keys.filter(key => {
    const field = existing[FIELD_INDEX[key]];
    if (key === 'blend' && rewriteFields.includes(key)) return field?.token !== requested[key];
    return !sameAsRequest(key, field ? field.token : undefined, requested[key]) ||
      ((key === 'scaleX' || key === 'scaleY' || key === 'angle') && rewriteFields.includes(key));
  });
  if (!changed.length) return { text: blockText, changedFields: [] };

  // Only columns up to the highest actually changed field are inserted. X/Y are always present.
  const highestColumn = Math.max(-1, ...changed.filter(key => FIELD_INDEX[key] >= 5).map(key => FIELD_INDEX[key]));
  const lastIndex = existing.length - 1;
  const between = existing.length > 4 ? row.body.slice(existing[3].end, existing[4].start) : '';
  const separator = /^,\s*$/.test(between) ? between : ', ';
  const columnText = {};
  for (const key of changed) if (FIELD_INDEX[key] >= existing.length) columnText[FIELD_INDEX[key]] = replacementText(key, requested[key]);
  let insertion = '';
  for (let column = existing.length; column <= highestColumn; column += 1) {
    insertion += separator + (columnText[column] !== undefined ? columnText[column] : PLACEHOLDER_BY_FIELD[column]);
  }

  const edits = [];
  let insertionAdded = false;
  for (const key of changed) {
    const column = FIELD_INDEX[key];
    if (column >= existing.length) continue;
    let text = replacementText(key, requested[key]);
    if (column === lastIndex && insertion) { text += insertion; insertionAdded = true; }
    edits.push({ start: existing[column].start, end: existing[column].end, text });
  }
  if (insertion && !insertionAdded) edits.push({ start: existing[lastIndex].end, end: existing[lastIndex].end, text: insertion });

  let body = row.body;
  for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.text + body.slice(edit.end);
  lines[index].content = body + row.tail;
  return {
    text: lines.map(line => line.content + line.eol).join(''),
    changedFields: FIELD_ORDER.filter(key => changed.includes(key)),
  };
}

// Offset-only wrapper with the accepted A2c contract and messages.
function replaceAuthoredOffsets(blockText, axes) {
  if (typeof blockText !== 'string') throw new Error('Offset block text must be a string.');
  if (!axes || typeof axes !== 'object' || Array.isArray(axes)) throw new Error('Offset axes must be an object.');
  const allowed = ['x', 'y'];
  for (const key of Object.keys(axes)) if (!allowed.includes(key)) throw new Error('Unsupported offset axis ' + key + '.');
  const requested = allowed.filter(key => axes[key] !== undefined);
  for (const key of requested) {
    if (!Number.isSafeInteger(axes[key])) throw new Error('Offset ' + key + ' must be a safe integer.');
  }
  if (!requested.length) return blockText;

  const lines = splitLines(blockText);
  const rows = [];
  lines.forEach((line, index) => {
    const fields = frameRowFields(line.content);
    if (fields) rows.push({ index, fields });
  });
  if (rows.length !== 1) throw new Error('An offset edit needs exactly one AIR frame row in the element block.');
  const { index, fields } = rows[0];
  const row = fields;
  const fieldIndex = { x: 2, y: 3 };
  const edits = [];
  for (const key of requested) {
    const field = row.fields[fieldIndex[key]];
    if (!PLAIN_INTEGER.test(field.token)) throw new Error('The ' + key + ' offset token must be a plain integer.');
    const current = Number(field.token);
    if (!Number.isSafeInteger(current)) throw new Error('The ' + key + ' offset token is outside the safe integer range.');
    if (current === axes[key]) continue;
    edits.push({ start: field.start, end: field.end, text: String(axes[key]) });
  }
  if (!edits.length) return blockText;
  let body = row.body;
  for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.text + body.slice(edit.end);
  lines[index].content = body + row.tail;
  return lines.map(line => line.content + line.eol).join('');
}

function successorOf(index, frameCount, loopStart) {
  if (index + 1 < frameCount) return index + 1;
  return Math.max(0, Math.min(frameCount - 1, loopStart));
}

// changedFieldsByFrame: Map<originalIndex, canonical property names>, in strictly increasing source order.
// tickIndex: buildTickIndex(action). intervals: canonical inclusive [start, end] pairs.
function assertPropertyDependencies(action, tickIndex, intervals, changedFieldsByFrame) {
  const frames = action && action.frames;
  if (!Array.isArray(frames)) fail('Property dependency check needs an action with frames.');
  if (!tickIndex || !Array.isArray(tickIndex.segments)) fail('Property dependency check needs a tick index.');
  if (!Array.isArray(intervals)) fail('Property dependency check needs canonical intervals.');
  if (!(changedFieldsByFrame instanceof Map)) fail('Changed fields must be a Map of original indices to property names.');
  const count = frames.length;
  const channelsByFrame = new Map();
  let previous = -1;
  for (const [index, keys] of changedFieldsByFrame) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= count || index <= previous) {
      fail('Changed fields must be a Map of strictly increasing original indices.');
    }
    previous = index;
    if (!Array.isArray(keys) || !keys.length || keys.some(key => !FIELD_ORDER.includes(key))) {
      fail('Changed fields must name canonical authored properties.');
    }
    channelsByFrame.set(index, new Set(keys.map(key => CHANNEL[key])));
  }
  if (!count) return { checkedEdges: 0, requiredElements: [] };
  const loopStart = Number.isSafeInteger(action.loopStart) ? action.loopStart : 0;
  const segmentByFrame = new Map(tickIndex.segments.map(segment => [segment.frameIndex, segment]));

  // Binary search for a merged interval that contains the whole half-open span [start, end).
  const covered = (start, endExclusive) => {
    let low = 0, high = intervals.length - 1, found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (intervals[middle][0] <= start) { found = middle; low = middle + 1; } else high = middle - 1;
    }
    return found >= 0 && intervals[found][1] >= endExclusive - 1;
  };

  const requiredElements = [];
  for (let index = 0; index < count; index += 1) {
    const successor = successorOf(index, count, loopStart);
    const target = frames[successor];
    if (!target || !Array.isArray(target.interpolate)) continue;
    const channels = new Set([...(channelsByFrame.get(index) || []), ...(channelsByFrame.get(successor) || [])]);
    const enabled = [...channels].find(channel => target.interpolate.includes(channel));
    if (!enabled) continue;
    const segment = segmentByFrame.get(index);
    if (!segment) continue; // zero-duration or held source: no finite ticks to cover
    if (!covered(segment.start, segment.endExclusive)) {
      fail(
        'Element ' + (index + 1) + ' ticks ' + segment.start + '–' + (segment.endExclusive - 1) +
        ' are sampled toward ' + enabled + '-interpolated element ' + (successor + 1) + '; select the whole span or refuse the edit.'
      );
    }
    requiredElements.push(index);
  }
  return { checkedEdges: count, requiredElements };
}

// Offset-only wrapper with the accepted A2c contract and messages.
function assertOffsetDependencies(action, tickIndex, canonicalIntervals, changedOriginalIndices) {
  if (!action || !Array.isArray(action.frames)) fail('Offset dependency check needs an action with frames.');
  if (!Array.isArray(changedOriginalIndices)) fail('Changed element indices must be an array.');
  let previous = -1;
  for (const index of changedOriginalIndices) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= action.frames.length || index <= previous) {
      fail('Changed element indices must be strictly increasing original indices.');
    }
    previous = index;
  }
  return assertPropertyDependencies(action, tickIndex, canonicalIntervals, new Map(changedOriginalIndices.map(index => [index, ['x']])));
}

module.exports = {
  replaceAuthoredOffsets,
  assertOffsetDependencies,
  successorOf,
  normalizeAuthoredProperties,
  captureAuthoredProperties,
  selectClipboardProperties,
  editAuthoredProperties,
  editSplitProperties,
  editSplitBlend,
  assertPropertyDependencies,
  decimalText,
};
