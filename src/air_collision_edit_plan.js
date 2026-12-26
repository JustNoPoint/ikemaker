'use strict';

const crypto = require('crypto');
const { types: utilTypes } = require('util');
const { createAirCollisionInspection, deepFreeze } = require('./air_collision_inspection_model');
const { createAirCollisionEditImpact, MAX_RECORDS } = require('./air_collision_edit_impact_model');

const SCHEMA = 'ikemaker.air-collision-edit-plan';
const MAX_SOURCE_BYTES = 16 * 1024 * 1024;
const MAX_PATCH_BYTES = 1024 * 1024;
const MAX_CONTEXT_BYTES = 8192;
const HASH = /^[A-F0-9]{64}$/;
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);

function sha(value) { return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').toUpperCase(); }
function canonical(value) { if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])); return value; }
function semanticHash(value) { return sha(JSON.stringify(canonical(value))); }
function plain(value, stack = new WeakSet()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || utilTypes.isProxy(value) || stack.has(value)) return false;
  stack.add(value); const keys = Object.keys(value), own = Reflect.ownKeys(value), prototype = Object.getPrototypeOf(value);
  const descriptor = key => { const item = Object.getOwnPropertyDescriptor(value, key); return Boolean(item && Object.prototype.hasOwnProperty.call(item, 'value') && plain(item.value, stack)); };
  const valid = Array.isArray(value) ? own.length === keys.length + 1 && own.includes('length') && keys.length === value.length && keys.every((key, index) => Number(key) === index && descriptor(key)) : (prototype === Object.prototype || prototype === null) && own.length === keys.length && keys.every(key => !FORBIDDEN.has(key) && descriptor(key));
  stack.delete(value); return valid;
}
function frozen(value, seen = new WeakSet()) { if (!value || typeof value !== 'object') return true; if (seen.has(value)) return true; if (!Object.isFrozen(value)) return false; seen.add(value); return Object.values(value).every(item => frozen(item, seen)); }
function effects() { return { filesystem: false, editor: false, clipboard: false, command: false, route: false, mutationAuthority: false }; }
function finish(body) { const semantic = { schema: SCHEMA, version: 1, ...body, effects: effects() }; return deepFreeze({ ...semantic, planHash: semanticHash(semantic) }); }
function unavailable(reason, status = 'unavailable', evidence = {}) { return finish({ status, ready: false, reason: String(reason), sourceFingerprint: String(evidence.sourceFingerprint || ''), inspectionHash: String(evidence.inspectionHash || ''), impactHash: String(evidence.impactHash || ''), capabilityFingerprint: String(evidence.capabilityFingerprint || ''), selection: evidence.selection || null, ownership: null, impact: '', patch: null, resultingFingerprint: '', context: null, limitations: [String(reason)] }); }
function normalizedRect(value) { if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isSafeInteger)) return null; const [x1, y1, x2, y2] = value.map(Number); return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]; }
function linesOf(text) { const rows = []; let start = 0; for (let index = 0; index < text.length;) { if (text[index] !== '\r' && text[index] !== '\n') { index += 1; continue; } const contentEnd = index; let eol = text[index++]; if (eol === '\r' && text[index] === '\n') eol += text[index++]; rows.push({ number: rows.length + 1, start, contentEnd, end: index, content: text.slice(start, contentEnd), eol }); start = index; } rows.push({ number: rows.length + 1, start, contentEnd: text.length, end: text.length, content: text.slice(start), eol: '' }); return rows; }
function targetDecision(inspection) { const fingerprint = inspection.capabilityFingerprint, profile = inspection.target?.allocation?.id; return profile === 'indexed-label' ? { capability: { id: 'collision.air-index-allocation' }, enabled: true, status: 'supported', capabilityFingerprint: fingerprint, message: String(inspection.target?.allocation?.reason || '') } : { enabled: false, status: 'unsupported', capabilityFingerprint: fingerprint }; }
function validateFrozenEvidence(value, schema, hashName) { if (!value || !plain(value) || !frozen(value) || value.schema !== schema || value.version !== 1 || !HASH.test(String(value[hashName] || ''))) return false; const { [hashName]: supplied, ...semantic } = value, calculated = schema === 'ikemaker.air-collision-inspection' ? sha(JSON.stringify(semantic)) : semanticHash(semantic); return calculated === supplied; }
function parseHeader(row, expectedGroup) {
  const match = /^(\s*)(Clsn([12])(Default)?)(\s*:\s*)(\d+)([^\r\n]*)$/i.exec(row.content);
  if (!match || `clsn${match[3]}` !== expectedGroup) return null;
  const tail = match[7], commentAt = tail.indexOf(';');
  if (commentAt < 0 && tail.trim()) return null;
  return { indent: match[1], token: match[2], count: Number(match[6]), countStart: row.start + match.index + match[1].length + match[2].length + match[5].length, countEnd: row.start + match.index + match[1].length + match[2].length + match[5].length + match[6].length };
}
function parseAssignment(row, expectedGroup) {
  const match = /^(\s*)(Clsn([12]))(\s*\[\s*)(\d+)(\s*\]\s*=\s*)([^;]*?)(\s*)(;.*)?$/i.exec(row.content);
  if (!match || `clsn${match[3]}` !== expectedGroup) return null;
  const rect = normalizedRect(String(match[7]).split(',').map(value => Number(value.trim())));
  if (!rect) return null;
  const coordinateStart = row.start + match[1].length + match[2].length + match[4].length + match[5].length + match[6].length;
  return { indent: match[1], label: Number(match[5]), rect, coordinateStart, coordinateEnd: coordinateStart + match[7].length, inlineComment: match[9] || '' };
}
function exactBlock(text, lineNumber, groupKey, options = {}) {
  return exactBlockRows(linesOf(text), lineNumber, groupKey, options);
}
function exactBlockRows(rows, lineNumber, groupKey, options) {
  const headerRow = rows[lineNumber - 1], header = headerRow && parseHeader(headerRow, groupKey);
  if (!header || !Number.isSafeInteger(header.count) || header.count < 0 || header.count > MAX_RECORDS) return null;
  const assignments = [], body = [], boundaryLine = Number(options.boundaryLine); let cursor = lineNumber, last = lineNumber - 1;
  while (cursor < rows.length && assignments.length < header.count) {
    const row = rows[cursor], clean = row.content.replace(/;.*/, '').trim();
    if (Number.isSafeInteger(boundaryLine) && row.number >= boundaryLine) break;
    if (!clean) { body.push({ kind: 'trivia', row }); last = cursor; cursor += 1; continue; }
    if (!/^clsn/i.test(clean)) return null;
    const parsed = parseAssignment(row, groupKey); if (!parsed) return null;
    body.push({ kind: 'assignment', row, parsed }); assignments.push({ row, parsed }); last = cursor; cursor += 1;
  }
  if (assignments.length > header.count || (assignments.length < header.count && options.allowIncomplete !== true)) return null;
  return { rows, headerRow, header, body, assignments, incomplete: assignments.length < header.count, start: headerRow.start, end: rows[last]?.end ?? headerRow.end };
}
function commentOnly(row, indent) { const at = row.content.indexOf(';'); return at < 0 ? '' : `${indent}${row.content.slice(at).trimEnd()}${row.eol}`; }
function coordinateText(rect) { return rect.join(', '); }

// Pre-index the unchanged source once. The frame and block come from the AIR
// parser; this resolves the exact authored row in the chosen allocation profile.
function createFilledCollisionEditor(text, {groupKey, slot, rect, profile, inferredSourceOrder = false}) {
  const rows = linesOf(text), blocks = new Map();
  const stable = profile === 'stable-source-order';
  const recordsKey = groupKey + (stable ? 'StableRecords' : 'IndexedRecords');
  return (frame, block) => {
    const fail = () => { throw new Error(`Element ${block.frameIndex + 1} needs an exact filled ${groupKey.toUpperCase()}[${slot}] slot in the reviewed allocation profile.`); };
    const ownership = frame[groupKey + 'Ownership'];
    const local = ownership === 'element', shared = ownership === 'default-declared-for-this-element' || ownership === 'inherited-default';
    const ownerLine = frame[groupKey + 'Line'];
    const record = frame[recordsKey]?.[slot], authored = frame[groupKey + 'AuthoredRecords'];
    if ((!local && !shared) || !Number.isSafeInteger(ownerLine) || record?.index !== slot ||
        !Number.isSafeInteger(record.line) || !Array.isArray(record.rect) || !Array.isArray(authored) ||
        (!stable && (frame[groupKey + 'CompilerInvalid'] || record.allocation !== 'authored' || record.authoredIndex !== slot ||
          authored.filter(item => item.index === slot).length !== 1)) ||
        (inferredSourceOrder && authored.some((item, index) => item.index !== index))) fail();
    if (!blocks.has(ownerLine)) {
      const exact = exactBlockRows(rows, ownerLine, groupKey, {
        boundaryLine: frame.line, allowIncomplete: stable && local
      });
      const assignment = exact?.assignments.find(item => item.row.number === record.line);
      if (!assignment || /default$/i.test(exact.header.token) !== shared ||
          assignment.parsed.label !== record.authoredIndex || assignment.parsed.rect.some((value, index) => value !== record.rect[index])) fail();
      blocks.set(ownerLine, { exact, assignment });
    }
    const { exact, assignment } = blocks.get(ownerLine);
    const frameRow = rows[frame.line - 1];
    if (assignment.row.number !== record.line || !frameRow || frameRow.start < block.start || frameRow.end !== block.end ||
        (local ? exact.start < block.start || exact.end > frameRow.start : exact.end > block.start)) fail();
    const changed = record.rect.some((value, index) => value !== rect[index]);
    if (!changed) return null;
    const { coordinateStart, coordinateEnd } = assignment.parsed;
    if (local) {
      return {
        line: record.line, localCopy: false,
        text: text.slice(block.start, coordinateStart) + coordinateText(rect) + text.slice(coordinateEnd, block.end)
      };
    }
    const localBlock = (text.slice(exact.start, coordinateStart) + coordinateText(rect) + text.slice(coordinateEnd, exact.end))
      .replace(/^([ \t]*Clsn[12])Default(?=[ \t]*:)/i, '$1');
    return {
      line: record.line, localCopy: true,
      text: text.slice(block.start, frameRow.start) + localBlock + text.slice(frameRow.start, block.end)
    };
  };
}
function assignmentText(group, label, rect, indent, eol) { return `${indent}${group}[${label}] = ${coordinateText(rect)}${eol}`; }
function replacementBlock(block, group, after, profile, operation, selectedSlot, eol) {
  const stable = profile === 'stable-source-order', desired = new Map(after.filter(item => item.filled && (stable ? Number.isSafeInteger(item.sourceLine) : true)).map(item => [stable ? item.sourceLine : item.authoredLabel ?? item.slot, item]));
  const header = block.headerRow.content.slice(0, block.header.countStart - block.headerRow.start) + String(after.length) + block.headerRow.content.slice(block.header.countEnd - block.headerRow.start) + block.headerRow.eol;
  let output = header;
  for (const item of block.body) {
    if (item.kind === 'trivia') { output += item.row.content + item.row.eol; continue; }
    const label = item.parsed.label, identity = stable ? item.row.number : label, wanted = desired.get(identity);
    if (!wanted) { output += commentOnly(item.row, item.parsed.indent); continue; }
    if (operation.kind === 'edit' && wanted.slot === selectedSlot) output += item.row.content.slice(0, item.parsed.coordinateStart - item.row.start) + coordinateText(wanted.normalizedRect) + item.row.content.slice(item.parsed.coordinateEnd - item.row.start) + item.row.eol;
    else output += item.row.content + item.row.eol;
    desired.delete(identity);
  }
  const indent = block.assignments[0]?.parsed.indent || block.header.indent, insertionEol = eol || block.headerRow.eol || '\n';
  const additions = after.filter(item => item.filled && !Number.isSafeInteger(item.sourceLine));
  for (const record of additions.sort((a, b) => a.slot - b.slot)) output += assignmentText(block.header.token.replace(/Default$/i, ''), profile === 'indexed-label' ? record.authoredLabel ?? record.slot : record.authoredLabel ?? record.slot, record.normalizedRect, indent, insertionEol);
  return output;
}
function generatedBlock(groupKey, records, profile, indent, eol) {
  const group = groupKey === 'clsn2' ? 'Clsn2' : 'Clsn1'; let output = `${indent}${group}: ${records.length}${eol}`;
  for (const record of records) output += assignmentText(group, profile === 'indexed-label' ? record.authoredLabel ?? record.slot : record.slot, record.normalizedRect || [0, 0, 0, 0], indent, eol);
  return output;
}
function exactElementCollisionReader(rows, { groupKey, profile, inferredSourceOrder }) {
  const blocks = new Map();
  const stable = profile === 'stable-source-order';
  const group = groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2';
  return (frame, block) => {
    const element = block.frameIndex + 1;
    const fail = reason => { throw new Error(group + ' on element ' + element + ' ' + reason); };
    const ownership = frame[groupKey + 'Ownership'];
    const local = ownership === 'element';
    const shared = ownership === 'default-declared-for-this-element' || ownership === 'inherited-default';
    const ownerLine = frame[groupKey + 'Line'], frameRow = rows[frame.line - 1];
    const effective = frame[groupKey + (stable ? 'StableRecords' : 'IndexedRecords')];
    const authored = frame[groupKey + 'AuthoredRecords'];
    if ((!local && !shared && ownership !== 'none') || !frameRow || frameRow.start < block.start ||
        frameRow.end !== block.end || !Array.isArray(effective) || !Array.isArray(authored) ||
        frame[groupKey + 'CompilerInvalid'] || effective.length !== authored.length ||
        (inferredSourceOrder && authored.some((record, index) => record.index !== index)) ||
        (!stable && effective.some((record, index) => record.allocation !== 'authored' || record.authoredIndex !== index))) {
      fail('does not have an exact collision block in the reviewed allocation profile.');
    }
    let exact;
    if (local || shared) {
      if (!blocks.has(ownerLine)) blocks.set(ownerLine, exactBlockRows(rows, ownerLine, groupKey, { boundaryLine: frame.line }));
      exact = blocks.get(ownerLine);
      if (!exact || /default$/i.test(exact.header.token) !== shared || exact.header.count !== authored.length ||
          (local ? exact.start < block.start || exact.end > frameRow.start : exact.end > block.start) ||
          exact.assignments.some(({ row, parsed }, i) => row.number !== authored[i].line || parsed.label !== authored[i].index ||
            parsed.rect.some((value, j) => value !== authored[i].rect[j]))) {
        fail('cannot be copied or edited losslessly.');
      }
    } else if (effective.length || ownerLine != null) {
      fail('has ambiguous empty collision ownership.');
    }

    return { local, shared, exact, frameRow, authored, effective, fail };
  };
}

// Validate both groups against one unchanged row index before recording the
// authored collision text for a copied tick run.
function createTickCollisionCapture(text, capability) {
  const rows = linesOf(text);
  const readers = ['clsn1', 'clsn2'].map(groupKey => exactElementCollisionReader(rows, { ...capability, groupKey }));
  return (frame, block, eol) => {
    const groups = readers.map(read => read(frame, block));
    const { frameRow } = groups[0];
    const owned = groups.filter(group => group.local).map(group => group.exact).sort((a, b) => a.start - b.start);
    let cursor = block.start;
    let remainder = '';
    for (const exact of owned) {
      remainder += text.slice(cursor, exact.start);
      cursor = exact.end;
    }
    remainder += text.slice(cursor, frameRow.start);
    if (remainder.split(/\r\n|\n|\r/).some(line => !/^(?:LoopStart)?$/i.test(line.replace(/;.*/, '').trim()))) {
      throw new Error(`Element ${block.frameIndex + 1} has extra or unsupported directives. Review its AIR source before copying ticks.`);
    }
    const indent = /^[ \t]*/.exec(frameRow.content)[0];
    let localText = '';
    for (const [index, group] of groups.entries()) {
      const labels = group.authored.map(record => record.index);
      if (labels.some(label => !Number.isSafeInteger(label)) || new Set(labels).size !== labels.length ||
          group.authored.some(record => record.rawRect.some(value => !Number.isSafeInteger(value)))) {
        group.fail('has ambiguous collision labels or coordinates. Review its source before copying ticks.');
      }
      if (group.local) continue;
      localText += group.shared ? text.slice(group.exact.start, group.exact.end).replace(/^([ \t]*Clsn[12])Default(?=[ \t]*:)/i, '$1')
        : indent + 'Clsn' + (index + 1) + ': 0' + eol;
    }
    const rowStart = frameRow.start - block.start;
    return { prefix: block.text.slice(0, rowStart), localText, row: text.slice(frameRow.start, frameRow.end) };
  };
}

// Resolve each original element against one unchanged row index. Shared
// declarations are copied into a local override before the operation.
function createStructuralCollisionEditor(text, { groupKey, profile, inferredSourceOrder, operation }) {
  const read = exactElementCollisionReader(linesOf(text), { groupKey, profile, inferredSourceOrder });
  const stable = profile === 'stable-source-order';
  const kind = operation.kind;
  const group = groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2';
  const addRect = kind === 'add' ? normalizedRect(operation.rect) : null;
  return (frame, block) => {
    const element = block.frameIndex + 1;
    const { local, shared, exact, frameRow, authored, effective, fail } = read(frame, block);

    let slot = null, label = null, changedRect = null;
    const survivors = authored.slice();
    const after = effective.map(record => ({
      slot: record.index, authoredLabel: record.authoredIndex,
      sourceLine: record.line, filled: true, normalizedRect: record.rect
    }));
    if (kind === 'delete') {
      slot = operation.slot;
      const record = effective[slot], position = authored.findIndex(item => item.line === record?.line);
      if (record?.index !== slot || position < 0) fail('needs the selected filled box to delete.');
      if (!stable && slot !== effective.length - 1) fail('can delete only the highest safely shrinkable indexed label.');
      label = authored[position].index;
      changedRect = record.rect;
      after.splice(slot, 1);
      survivors.splice(position, 1);
    } else if (kind === 'add') {
      slot = after.length;
      if (!addRect || slot >= MAX_RECORDS) fail('cannot append another collision box.');
      const labels = new Set(authored.map(record => record.index));
      label = slot;
      if (labels.has(label)) {
        label = 0;
        while (labels.has(label)) label++;
      }
      changedRect = addRect;
      after.push({ slot, authoredLabel: label, sourceLine: null, filled: true, normalizedRect: addRect });
      survivors.push({ index: label, indexText: String(label), rect: addRect, rawRect: addRect, authoredKind: groupKey,
        authoredGroupToken: exact?.header.token.replace(/Default$/i, '') || group });
    } else {
      if (!after.length) return null;
      after.length = 0;
      survivors.length = 0;
    }
    if (inferredSourceOrder && survivors.some((record, index) => record.index !== index)) {
      fail('would make source-order and indexed allocation disagree. Select a proven engine target before deleting that box.');
    }

    const indent = /^[ \t]*/.exec(frameRow.content)[0];
    const eol = exact?.headerRow.eol || frameRow.eol || (text.includes('\r\n') ? '\r\n' : '\n');
    const replacement = exact
      ? replacementBlock(exact, group, after, profile, operation, slot, eol).replace(/^([ \t]*Clsn[12])Default(?=[ \t]*:)/i, '$1')
      : generatedBlock(groupKey, after, profile, indent, eol);
    return {
      text: local ? text.slice(block.start, exact.start) + replacement + text.slice(exact.end, block.end)
        : text.slice(block.start, frameRow.start) + replacement + text.slice(frameRow.start, block.end),
      localCopy: shared,
      witness: { element, slot, label, rect: changedRect, beforeCount: effective.length, afterCount: after.length },
      projection: after.map(({ authoredLabel, normalizedRect }) => ({ authoredIndex: authoredLabel, rect: normalizedRect })),
      authored: survivors.map(({ index, indexText, rect, rawRect, authoredKind, authoredGroupToken }) =>
        ({ index, indexText, rect, rawRect, authoredKind, authoredGroupToken }))
    };
  };
}

function returnReplacement(block) { let output = commentOnly(block.headerRow, block.header.indent); for (const item of block.body) output += item.kind === 'trivia' ? item.row.content + item.row.eol : commentOnly(item.row, item.parsed.indent); return output; }

const collisionRecordKinds = ['StableRecords', 'IndexedRecords', 'AuthoredRecords'];
const protectedCollisionAnnotation = /;[^\r\n]*\bIKEMaker\s+(?:generated layer animation\b|link-except\s*=)/i;
const sameCollisionRecords = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const exactCollisionRecords = records => records.every(record => Number.isSafeInteger(record.index) &&
  record.rawRect.every(Number.isSafeInteger)) && new Set(records.map(record => record.index)).size === records.length;

function hasExtraCollisionAssignment(rows, exact) {
  const last = exact.assignments.at(-1)?.row.number || exact.headerRow.number;
  for (let index = last; index < rows.length; index++) {
    const clean = rows[index].content.replace(/;.*/, '').trim();
    if (clean) return /^clsn[12](?:[ \t]*\[|[ \t]*=)/i.test(clean);
  }
  return false;
}

function requireDeclaringCollisionPreamble(text, rows, ownership, index, groupKey, fallbackLine, offset, fail) {
  const frame = ownership.action.frames[index], block = ownership.blocks[index];
  if (!Number.isSafeInteger(frame.rawTime) || !Number.isSafeInteger(offset) || offset < 0 || offset >= frame.rawTime) {
    fail('needs the exact finite tick on this shared Default declaration.');
  }
  const previousLine = ownership.action.frames[index - 1]?.line ?? ownership.range.lineIndex + 1;
  if (protectedCollisionAnnotation.test(text.slice(rows[previousLine - 1].end, block.end))) {
    fail('has a protected annotation in its element preamble. Review it in AIR Source.');
  }
  const seen = new Set();
  let found = false;
  for (let line = previousLine + 1; line < frame.line;) {
    const row = rows[line - 1], clean = row.content.replace(/;.*/, '').trim();
    if (!clean || /^(?:LoopStart|Interpolate[ \t]+(?:Offset|Scale|Angle|Blend))$/i.test(clean)) {
      line++;
      continue;
    }
    const header = /^(clsn[12])(default)?[ \t]*:[ \t]*\d+$/i.exec(clean);
    if (!header) fail('has an unsupported or ambiguous collision preamble. Review it in AIR Source.');
    const kind = header[1].toLowerCase(), isDefault = Boolean(header[2]);
    const exact = exactBlockRows(rows, line, kind, { boundaryLine: frame.line });
    if (!exact || seen.has(kind + isDefault) || (!isDefault && exact.start < block.start)) {
      fail('has an incomplete or ambiguous collision block in its element preamble.');
    }
    if (isDefault && kind !== groupKey && frame.rawTime > 1) {
      fail('has another collision Default in this element preamble. Review its ownership in AIR Source.');
    }
    seen.add(kind + isDefault);
    if (isDefault && kind === groupKey && line === fallbackLine) found = true;
    line = (exact.assignments.at(-1)?.row.number ?? line) + 1;
  }
  if (!found) fail('has no exact shared Default declaration in this element preamble.');
}

function proveTickCollisionDefault(text, rows, capability, ownership, index, offset, fail) {
  const { groupKey, profile, inferredSourceOrder } = capability;
  const frame = ownership.action.frames[index], block = ownership.blocks[index];
  const fallbackLine = frame[groupKey + 'DefaultLine'];
  if (!Number.isSafeInteger(fallbackLine)) fail('has no proven shared Default fallback.');
  const previousLine = ownership.action.frames[index - 1]?.line ?? ownership.range.lineIndex + 1;
  const declaresOnOriginalElement = fallbackLine > previousLine && fallbackLine < frame.line;
  if (declaresOnOriginalElement) {
    requireDeclaringCollisionPreamble(text, rows, ownership, index, groupKey, fallbackLine, offset, fail);
  } else if (index === 0 || fallbackLine >= previousLine) {
    fail('requires a proven shared Default before the selected frame.');
  }
  const fallback = exactBlockRows(rows, fallbackLine, groupKey, {
    boundaryLine: declaresOnOriginalElement ? frame.line : previousLine
  });
  if (!fallback || !/default$/i.test(fallback.header.token) || fallback.start < ownership.range.start ||
      fallback.end > block.start || hasExtraCollisionAssignment(rows, fallback)) {
    fail('has a shared Default that cannot be proven from its exact source.');
  }

  const { parseAir } = require('./air_preview_model');
  const fallbackText = text.slice(fallback.start, fallback.end);
  const [parsed] = parseAir('[Begin Action 0]\n' + fallbackText + '\n0,0,0,0,1\n');
  const reference = parsed?.frames[0];
  const fallbackAuthored = reference?.[groupKey + 'AuthoredRecords'];
  const labelRecords = reference?.[groupKey + 'IndexedRecords'];
  if (!reference || reference[groupKey + 'Ownership'] !== 'default-declared-for-this-element' ||
      reference[groupKey + 'CompilerInvalid'] || fallbackAuthored.length !== fallback.header.count ||
      !exactCollisionRecords(fallbackAuthored) ||
      (inferredSourceOrder && fallbackAuthored.some((record, i) => record.index !== i)) ||
      (profile === 'indexed-label' && labelRecords.some((record, i) => record.allocation !== 'authored' || record.authoredIndex !== i))) {
    fail('has a shared Default without a complete exact collision allocation.');
  }
  const expected = collisionRecordKinds.map(kind => reference[groupKey + kind].map(record => ({
    ...record, line: record.line === null ? null : record.line + fallbackLine - 2
  })));
  if (!collisionRecordKinds.every((kind, i) => sameCollisionRecords(frame[groupKey + 'Default' + kind], expected[i]))) {
    fail('has shared Default rows that do not match the active declaration.');
  }
  const rects = expected[profile === 'indexed-label' ? 1 : 0].map(record => record.rect);
  return { fallbackLine, fallback, fallbackText, expected, rects, declaresOnOriginalElement };
}

function declarationWitness(declaresOnOriginalElement, offset, beforeOwnership, afterOwnership) {
  return declaresOnOriginalElement ? { declaresOnOriginalElement, offset, beforeOwnership, afterOwnership } : {};
}

// The ownership operations leave each Default outside the source patch. Match relocated record
// rows to that same original occurrence, including identical defaults declared on later elements.
function createTickCollisionDefaultVerifier(source, output, patch) {
  const before = linesOf(source), after = linesOf(output);
  const lineDelta = linesOf(patch.text).length - linesOf(source.slice(patch.start, patch.end)).length;
  const relocate = line => {
    if (line === null) return null;
    const row = before[line - 1];
    if (!row || row.start >= patch.start && row.start < patch.end) return undefined;
    const next = line + (row.start >= patch.end ? lineDelta : 0);
    return after[next - 1]?.content === row.content && after[next - 1]?.eol === row.eol ? next : undefined;
  };
  return (original, actual) => ['clsn1Default', 'clsn2Default'].every(group => {
    const line = relocate(original[group + 'Line']);
    if (line === undefined || line !== actual[group + 'Line']) return false;
    return ['Records', ...collisionRecordKinds].every(kind => {
      const records = original[group + kind].map(record => ({ ...record, line: relocate(record.line) }));
      return records.every(record => record.line !== undefined) && sameCollisionRecords(actual[group + kind], records);
    });
  });
}

function createTickCollisionReturnEditor(text, capability) {
  const { groupKey } = capability;
  const rows = linesOf(text);
  const read = exactElementCollisionReader(rows, capability);
  const other = groupKey === 'clsn1' ? 'clsn2' : 'clsn1';
  return (ownership, index, offset) => {
    const frame = ownership.action.frames[index], block = ownership.blocks[index];
    const { local, exact, authored, effective, fail } = read(frame, block);
    if (!local) fail('needs an exact local block to return to its default.');
    if (hasExtraCollisionAssignment(rows, exact) || !exactCollisionRecords(authored)) fail('does not have an unambiguous complete local block.');
    if (protectedCollisionAnnotation.test(block.text)) fail('has a protected annotation. Review it in AIR Source.');
    if (frame.rawTime > 1 && frame[other + 'Ownership'] === 'default-declared-for-this-element') {
      fail('has another collision Default in this element preamble. Review its ownership in AIR Source.');
    }

    const { fallbackLine, expected, rects, declaresOnOriginalElement } =
      proveTickCollisionDefault(text, rows, capability, ownership, index, offset, fail);
    const afterOwnership = declaresOnOriginalElement && offset === 0 ? 'default-declared-for-this-element' : 'inherited-default';
    return {
      text: text.slice(block.start, exact.start) + returnReplacement(exact) + text.slice(exact.end, block.end),
      witness: { element: index + 1, slot: null, beforeCount: effective.length, afterCount: rects.length, fallbackLine,
        ...declarationWitness(declaresOnOriginalElement, offset, 'element', afterOwnership) },
      rects,
      verify: actual => actual[groupKey + 'Ownership'] === afterOwnership &&
        actual[groupKey + 'Line'] === fallbackLine && actual[groupKey + 'DefaultLine'] === fallbackLine &&
        !actual[groupKey + 'CompilerInvalid'] &&
        collisionRecordKinds.every((kind, i) => sameCollisionRecords(actual[groupKey + kind], expected[i]))
    };
  };
}

function createTickCollisionMakeLocalEditor(text, capability) {
  const { groupKey } = capability;
  const group = groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2';
  const rows = linesOf(text);
  const read = exactElementCollisionReader(rows, capability);
  return (ownership, index, offset) => {
    const frame = ownership.action.frames[index], block = ownership.blocks[index];
    const fail = reason => { throw new Error(group + ' on element ' + (index + 1) + ' ' + reason); };
    const kind = frame[groupKey + 'Ownership'];
    const declared = kind === 'default-declared-for-this-element';
    if (kind === 'element') fail('already has a local collision block.');
    if (!declared && kind !== 'inherited-default') fail('does not inherit a shared Default to make local.');
    if (!declared && frame.rawTime > 1 && block.boundaryBefore.some(item => /^clsn[12]Default changes before element /i.test(item))) {
      fail('has a collision Default in this element preamble. Review its ownership in AIR Source.');
    }
    const { frameRow } = read(frame, block);
    const previousRow = rows[ownership.action.frames[index - 1]?.line - 1];
    if (protectedCollisionAnnotation.test(text.slice(previousRow?.end ?? block.start, block.end))) {
      fail('has a protected annotation. Review it in AIR Source.');
    }
    const { fallbackLine, fallback, fallbackText, rects, declaresOnOriginalElement } =
      proveTickCollisionDefault(text, rows, capability, ownership, index, offset, fail);
    const beforeOwnership = declaresOnOriginalElement && offset === 0 ? kind : 'inherited-default';
    if (protectedCollisionAnnotation.test(fallbackText)) fail('inherits a Default with a protected annotation. Review it in AIR Source.');

    const assignments = fallback.assignments.map(item => item.row);
    const code = row => row.content.replace(/;.*/, '').trimEnd();
    const header = code(fallback.headerRow).replace(/^([ \t]*Clsn[12])Default(?=[ \t]*:)/i, '$1');
    const eol = frameRow.eol || fallback.headerRow.eol;
    const insertion = [header, ...assignments.map(code), ''].join(eol);
    const ordinal = new Map(assignments.map((row, i) => [row.number, i + 1]));
    const kinds = ['Records', ...collisionRecordKinds];
    return {
      text: text.slice(block.start, frameRow.start) + insertion + text.slice(frameRow.start, block.end),
      localCopy: true,
      witness: { element: index + 1, slot: null, beforeCount: rects.length, afterCount: rects.length, fallbackLine,
        ...declarationWitness(declaresOnOriginalElement, offset, beforeOwnership, 'element') },
      rects,
      verify: actual => {
        const headerLine = actual.line - assignments.length - 1;
        return actual[groupKey + 'Ownership'] === 'element' && actual[groupKey + 'Line'] === headerLine &&
          actual[groupKey + 'DefaultLine'] === fallbackLine && !actual[groupKey + 'CompilerInvalid'] &&
          sameCollisionRecords(actual[groupKey], frame[groupKey]) && kinds.every(field =>
            sameCollisionRecords(actual[groupKey + 'Default' + field], frame[groupKey + 'Default' + field]) &&
            sameCollisionRecords(actual[groupKey + field], frame[groupKey + field].map(record => ({
              ...record, line: record.line === null ? null : headerLine + ordinal.get(record.line)
            }))));
      }
    };
  };
}
function boundedContext(text, start, end, replacement) { return { before: text.slice(Math.max(0, start - MAX_CONTEXT_BYTES / 2), Math.min(text.length, end + MAX_CONTEXT_BYTES / 2)), replacement: replacement.slice(0, MAX_CONTEXT_BYTES), beforeOmitted: Math.max(0, start - MAX_CONTEXT_BYTES / 2), afterOmitted: Math.max(0, text.length - end - MAX_CONTEXT_BYTES / 2), replacementOmitted: Math.max(0, replacement.length - MAX_CONTEXT_BYTES) }; }

function createAirCollisionEditPlan(input = {}) {
  let text = '', inspection = null, impact = null;
  try {
    if (!plain(input)) return unavailable('Plan evidence is not canonical plain JSON.');
    text = String(input.text || ''); inspection = input.inspection; impact = input.impact;
    if (Buffer.byteLength(text, 'utf8') > MAX_SOURCE_BYTES) return unavailable(`AIR source exceeds ${MAX_SOURCE_BYTES} bytes.`);
    if (!validateFrozenEvidence(inspection, 'ikemaker.air-collision-inspection', 'inspectionHash')) return unavailable('The C8 inspection is missing, mutable, stale, or noncanonical.');
    if (!validateFrozenEvidence(impact, 'ikemaker.air-collision-edit-impact', 'impactHash')) return unavailable('The C12A impact is missing, mutable, stale, or noncanonical.');
    const capabilityFingerprint = String(input.capabilityFingerprint || ''), sourceFingerprint = sha(text), action = Number(input.action), actionOccurrence = Number(input.actionOccurrence || 0), elementIndex = Number(input.elementIndex), groupKey = input.groupKey === 'clsn2' ? 'clsn2' : input.groupKey === 'clsn1' ? 'clsn1' : '', slot = Number(input.slot), operation = input.operation || {}, evidence = { sourceFingerprint, capabilityFingerprint, inspectionHash: inspection.inspectionHash, impactHash: impact.impactHash }; let selection = { action, actionOccurrence, elementIndex, groupKey, slot, operation: { kind: String(operation.kind || '') } };
    if (!HASH.test(capabilityFingerprint) || sourceFingerprint !== inspection.sourceFingerprint || capabilityFingerprint !== inspection.capabilityFingerprint || !Number.isSafeInteger(action) || !Number.isSafeInteger(actionOccurrence) || actionOccurrence < 0 || !Number.isSafeInteger(elementIndex) || elementIndex < 0 || !groupKey || !Number.isSafeInteger(slot) || slot < 0 || !plain(operation)) return unavailable('Source, capability, or explicit edit selection evidence is invalid.', 'unavailable', { ...evidence, selection });
    if (!['add', 'edit', 'delete', 'return-to-default'].includes(operation.kind)) return unavailable('Operation must be add, edit, delete, or return-to-default.', 'conflict', { ...evidence, selection });
    const rect = operation.kind === 'add' || operation.kind === 'edit' ? normalizedRect(operation.rect) : null;
    if ((operation.kind === 'add' || operation.kind === 'edit') && !rect) return unavailable('Add/Edit coordinates must be four safe integers.', 'conflict', { ...evidence, selection });
    const operationKeys = Object.keys(operation).sort(), expectedKeys = operation.kind === 'add' || operation.kind === 'edit' ? ['kind', 'rect'] : ['kind'];
    if (operationKeys.length !== expectedKeys.length || operationKeys.some((key, index) => key !== expectedKeys[index])) return unavailable('Operation evidence contains unsupported or ambiguous fields.', 'conflict', { ...evidence, selection });
    selection = { ...selection, operation: rect ? { kind: operation.kind, rect } : { kind: operation.kind } };
    const rebuiltInspection = createAirCollisionInspection({ text, action, actionOccurrence, elementIndex, target: inspection.target?.value || null, allocationDecision: targetDecision(inspection), capabilityFingerprint, savedRuntimePlans: input.savedRuntimePlans || [], recoveryRuntimePlans: input.recoveryRuntimePlans || [] });
    if (rebuiltInspection.inspectionHash !== inspection.inspectionHash) return unavailable('The exact C8 inspection could not be reproduced from current evidence.', 'unavailable', { ...evidence, selection });
    const intent = selection.operation, rebuiltImpact = createAirCollisionEditImpact({ text, inspection: rebuiltInspection, capabilityFingerprint, action, actionOccurrence, elementIndex, groupKey, slot, intent });
    if (rebuiltImpact.impactHash !== impact.impactHash || rebuiltImpact.status === 'unavailable') return unavailable('The exact C12A edit impact could not be reproduced from current evidence.', 'unavailable', { ...evidence, selection });
    const profile = rebuiltImpact.selection.profile, status = rebuiltImpact.status, after = rebuiltImpact.proposedAfter, rows = linesOf(text), frameRow = rows[rebuiltImpact.selection.frameLine - 1];
    if (!frameRow || !Array.isArray(after)) return unavailable('The exact frame or proposed semantic result is unavailable.', 'conflict', { ...evidence, selection });
    if (profile === 'indexed-label' && operation.kind === 'delete' && slot !== rebuiltImpact.effectiveBefore.length - 1) return unavailable('Indexed-label deletion is ready only for the highest safely shrinkable allocated label.', 'conflict', { ...evidence, selection });
    let start, end, replacement, before, block = null;
    if (operation.kind === 'return-to-default') {
      block = exactBlock(text, rebuiltImpact.ownership.ownerLine, groupKey, { boundaryLine: rebuiltImpact.selection.frameLine, allowIncomplete: profile === 'stable-source-order' }); if (!block) return unavailable('The exact local collision block cannot be removed losslessly.', 'conflict', { ...evidence, selection });
      start = block.start; end = block.end; replacement = returnReplacement(block);
    } else if (status === 'inherited-default' || status === 'new-frame-block') {
      if (operation.kind !== 'add' && status === 'new-frame-block') return unavailable('A frame with no effective block supports Add only.', 'conflict', { ...evidence, selection });
      const indent = /^\s*/.exec(frameRow.content)[0], eol = frameRow.eol || (text.includes('\r\n') ? '\r\n' : '\n'); start = end = frameRow.start; replacement = generatedBlock(groupKey, after, profile, indent, eol);
    } else {
      block = exactBlock(text, rebuiltImpact.ownership.ownerLine, groupKey, { boundaryLine: rebuiltImpact.selection.frameLine, allowIncomplete: profile === 'stable-source-order' }); if (!block) return unavailable('The exact authored collision block cannot be changed losslessly.', 'conflict', { ...evidence, selection });
      const selected = rebuiltImpact.effectiveBefore.find(record => record.slot === slot), authored = selected && block.assignments.find(item => item.row.number === selected.sourceLine);
      if (operation.kind === 'edit' && selected?.filled && authored) { start = authored.parsed.coordinateStart; end = authored.parsed.coordinateEnd; replacement = coordinateText(after.find(record => record.slot === slot).normalizedRect); }
      else { start = block.start; end = block.end; replacement = replacementBlock(block, groupKey === 'clsn2' ? 'Clsn2' : 'Clsn1', after, profile, operation, slot, block.headerRow.eol || (text.includes('\r\n') ? '\r\n' : '\n')); }
    }
    before = text.slice(start, end); if (Buffer.byteLength(replacement, 'utf8') > MAX_PATCH_BYTES) return unavailable(`Exact patch exceeds ${MAX_PATCH_BYTES} bytes.`, 'conflict', { ...evidence, selection });
    const resultingText = text.slice(0, start) + replacement + text.slice(end), patch = { start, end, before, replacement };
    if (text.slice(start, end) !== before || text.slice(0, start) + replacement + text.slice(end) !== resultingText) return unavailable('Exact patch reconstruction failed.', 'unavailable', { ...evidence, selection });
    const affected = rebuiltImpact.ownership.affected, impactText = status === 'default-owner' ? `Default owner: ${affected.count} tied frame(s), ${affected.ownerCount} owner and ${affected.inheritorCount} inheritor(s).` : status === 'inherited-default' ? `Materialize all ${rebuiltImpact.materializesCount} effective ${rebuiltImpact.selection.group} boxes locally; shared default unchanged.` : operation.kind === 'return-to-default' ? `Remove this exact frame-local block and expose proven default at line ${rebuiltImpact.ownership.fallbackLine}.` : status === 'frame-specific' ? 'Change only this exact frame-local block.' : 'Create one frame-local collision block.';
    return finish({ status: 'ready', ready: true, reason: '', sourceFingerprint, inspectionHash: inspection.inspectionHash, impactHash: impact.impactHash, capabilityFingerprint, selection: { ...selection, profile, group: rebuiltImpact.selection.group, frameLine: rebuiltImpact.selection.frameLine }, ownership: rebuiltImpact.ownership, impact: impactText, patch, resultingFingerprint: sha(resultingText), context: boundedContext(text, start, end, replacement), limitations: ['One exact contiguous AIR source patch.', 'No save, filesystem write, command, clipboard, route, or editor mutation occurs in this planner.'] });
  } catch (error) { return unavailable(`Collision edit planning failed closed: ${error.message}`, 'unavailable', { sourceFingerprint: text ? sha(text) : '', inspectionHash: inspection && !utilTypes.isProxy(inspection) ? inspection.inspectionHash || '' : '', impactHash: impact && !utilTypes.isProxy(impact) ? impact.impactHash || '' : '' }); }
}

module.exports = { SCHEMA, MAX_SOURCE_BYTES, MAX_PATCH_BYTES, MAX_CONTEXT_BYTES, createAirCollisionEditPlan, createFilledCollisionEditor, createStructuralCollisionEditor, createTickCollisionCapture, createTickCollisionReturnEditor, createTickCollisionMakeLocalEditor, createTickCollisionDefaultVerifier };
