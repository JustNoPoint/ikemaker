'use strict';

const { actionSourceRanges, applyActionPatches } = require('./air_preview_model');
const { scan } = require('./air_collision_cleanup');
const { sourceFingerprint } = require('./air_batch_scope');

const KINDS = ['clsn1', 'clsn2'];
const integer = value => Number.isSafeInteger(value) && value >= -2147483648 && value <= 2147483647;
const directive = /^(?:loopstart|interpolate\s+(?:offset|scale|angle|blend))$/i;
const numberField = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;
const blendField = /^(?:a|a1|s|sa|(?:as|ss|sas)\d+d\d+)$/i;
const rawActionHeader = /^\s*\[\s*begin\s+action\b/i;
const significant = text => text.replace(/;.*/, '').trim();

function verifiedFrameLine(text) {
  const fields = significant(text).split(',').map(field => field.trim());
  if (fields.length < 5 || fields.length > 10 ||
    fields.slice(0, 5).some(value => !/^-?\d+$/.test(value) || !integer(Number(value)))) return false;
  if (fields[5] && !/^(?:h|v|hv|vh)$/i.test(fields[5])) return false;
  if (fields[6] && !blendField.test(fields[6])) return false;
  return fields.slice(7).every(value => !value || numberField.test(value) && Number.isFinite(Math.fround(Number(value))));
}

function inspectAction(text) {
  if (/\r(?!\n)|\0/.test(text)) throw new Error('Unsupported line endings or binary data in this Action.');
  const { actions: [action], lines } = scan(text);
  if (!action || !integer(action.number)) throw new Error('The Action header is outside the supported integer range.');
  const blocksByStart = new Map(action.blocks.map(block => [block.start, block]));
  const framesByStart = new Map(action.frames.map(frame => [frame.start, frame]));
  const defaults = { clsn1: [], clsn2: [] };
  let currentBlock, pending = new Set(), pendingDirective = false;
  const unchangedLines = [lines[0][0]];
  for (const match of lines.slice(1)) {
    const raw = match[0];
    if (currentBlock && match.index < currentBlock.end) continue;
    currentBlock = blocksByStart.get(match.index);
    if (currentBlock) {
      const { kind, boxes } = currentBlock;
      if (pending.has(kind)) throw new Error('More than one ' + kind + ' declaration applies to the same frame.');
      if (boxes.some(box => !integer(box.slot) || box.slot >= boxes.length || !box.rect.every(integer))) {
        throw new Error('Collision slots or coordinates are missing, out of range or ambiguous.');
      }
      pending.add(kind);
      if (currentBlock.isDefault) defaults[kind].push(currentBlock);
      continue;
    }
    const clean = significant(raw);
    if (!clean) continue;
    if (directive.test(clean)) {
      pendingDirective = true;
      unchangedLines.push(raw);
      continue;
    }
    if (!framesByStart.has(match.index) || !verifiedFrameLine(raw)) {
      throw new Error('Unsupported or malformed AIR line: ' + clean.slice(0, 100));
    }
    unchangedLines.push(raw);
    pending.clear();
    pendingDirective = false;
  }
  if (pending.size || pendingDirective) throw new Error('A collision block or directive has no following frame.');
  if (!action.frames.length) throw new Error('The Action has no authored frames.');
  return { ...action, defaults, unchangedLines };
}

// Keep both numeric identities and source-order identities. Reversed
// rectangle coordinates or reordered identical slots are left alone.
const geometry = block => block ? JSON.stringify(block.boxes.map(box => [box.slot, ...box.rect])) : '[]';
const hasTrivia = block => Boolean(block.headerComment || block.boxes.some(box => box.comment || box.leading.length));

function planKind(action, kind, result) {
  const skip = (code, reason, frame) => result.skips.push({ action: action.number, kind, code, reason, ...(frame ? { frame } : {}) });
  const existing = action.defaults[kind];
  if (existing.length > 1) {
    skip('repeated-defaults', 'Multiple defaults were preserved. No local blocks of this kind were changed.');
    return;
  }
  const eligible = action.frames.flatMap((frame, index) => {
    const block = frame.local[kind];
    if (!block?.boxes.length) return [];
    if (hasTrivia(block)) {
      skip('authored-trivia', 'The local block contains comments or blank lines.', index + 1);
      return [];
    }
    return [{ index, block, key: geometry(block) }];
  });
  const remove = ({ index, block }) => result.edits.push({
    operation: 'remove-redundant-local', action: action.number, kind, frame: index + 1,
    start: block.start, end: block.end, text: ''
  });
  if (existing.length === 1) {
    const active = existing[0], key = geometry(active);
    for (const local of eligible) if (local.block.start > active.start && local.key === key) remove(local);
    return;
  }

  // A new default survives subsequent frames. Only a suffix fully covered by
  // original locals can gain one safely. Different locals and explicit zero
  // blocks stay in place, so each still overrides the new default.
  const uncovered = action.frames.findLastIndex(frame => !frame.local[kind]);
  const occurrences = new Map(), covered = new Map();
  for (const local of eligible) {
    occurrences.set(local.key, (occurrences.get(local.key) || 0) + 1);
    if (local.index > uncovered) covered.set(local.key, (covered.get(local.key) || 0) + 1);
  }
  const first = eligible.find(local => local.index > uncovered && covered.get(local.key) >= 2);
  if (!first) {
    if ([...occurrences.values()].some(count => count >= 2)) {
      skip('uncovered-frame', 'A later frame has no local block. Promoting the repeated boxes would make that frame inherit new boxes.', uncovered + 1);
    }
    return;
  }
  const { index, block, key } = first;
  result.edits.push({
    operation: 'promote-local-to-default', action: action.number, kind, frame: index + 1,
    start: block.start, end: block.start + block.header.length,
    text: block.header.replace(/Clsn[12](?=\s*:)/i, '$&Default')
  });
  for (const local of eligible) if (local.index > index && local.key === key) remove(local);
}

function compareActions(before, after) {
  if (before.number !== after.number || before.frames.length !== after.frames.length ||
    JSON.stringify(before.unchangedLines) !== JSON.stringify(after.unchangedLines)) return false;
  const signatures = new WeakMap();
  const signature = block => {
    if (!block) return '[]';
    if (!signatures.has(block)) signatures.set(block, geometry(block));
    return signatures.get(block);
  };
  return before.frames.every((frame, index) =>
    KINDS.every(kind => signature(frame.effective[kind]) === signature(after.frames[index].effective[kind])));
}

function planAirOptimization(text, request = { scope: 'file' }) {
  if (typeof text !== 'string') throw new TypeError('AIR Optimize requires source text.');
  if (!request || !['file', 'action'].includes(request.scope) ||
      request.scope === 'action' && !integer(request.action)) throw new Error('Choose an exact Action or the current AIR file.');
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  const source = text.slice(bom), ranges = actionSourceRanges(source);
  const scope = request.scope === 'file' ? { scope: 'file' } : { scope: 'action', action: request.action };
  const selected = ranges.filter(range => scope.scope === 'file' || range.number === scope.action);
  const counts = { actionsInScope: selected.length, actionsChecked: 0, actionsChanged: 0, framesChecked: 0,
    removedLocalBlocks: 0, promotedDefaults: 0, removedLines: 0 };
  const patches = [], skips = [];
  const actionIds = new Map();
  for (const range of ranges) actionIds.set(range.number, (actionIds.get(range.number) || 0) + 1);
  // A malformed Action header may shadow another ID in a different parser.
  const rawHeaders = source.split(/\r\n|\r|\n/).filter(line => rawActionHeader.test(line));
  if (rawHeaders.length !== ranges.length) skips.push({ code: 'malformed-header', reason: 'A malformed AIR Action header makes the file boundaries ambiguous.' });
  else if (!selected.length) skips.push({ ...scope, code: 'empty-scope', reason: 'There is no exact authored Action in this scope.' });
  else for (const range of selected) {
    const skip = (code, reason) => skips.push({ action: range.number, code, reason });
    if (actionIds.get(range.number) !== 1) {
      if (!skips.some(entry => entry.action === range.number && entry.code === 'duplicate-action')) skip('duplicate-action', 'Duplicate Action IDs require Source review.');
      continue;
    }
    try {
      const action = inspectAction(range.text);
      counts.actionsChecked++;
      counts.framesChecked += action.frames.length;
      const result = { edits: [], skips: [] };
      for (const kind of KINDS) planKind(action, kind, result);
      skips.push(...result.skips);
      if (!result.edits.length) continue;
      const candidate = inspectAction(applyActionPatches(range.text, result.edits));
      if (!compareActions(action, candidate)) {
        skip('invariant-mismatch', 'Frame order, directives or ordered collision geometry changed in the proposal.');
        continue;
      }
      counts.actionsChanged++;
      for (const edit of result.edits) {
        const offset = range.start + bom, before = range.text.slice(edit.start, edit.end);
        patches.push({ ...edit, start: edit.start + offset, end: edit.end + offset, before });
        if (edit.operation === 'remove-redundant-local') {
          counts.removedLocalBlocks++;
          counts.removedLines += (before.match(/\n/g) || []).length;
        } else counts.promotedDefaults++;
      }
    } catch (error) {
      skip('unsupported-action', error.message);
    }
  }
  patches.sort((left, right) => left.start - right.start);
  const afterText = applyActionPatches(text, patches);
  return { ...scope, sourceFingerprint: sourceFingerprint(text), beforeText: text, afterText, counts, patches, skips };
}

module.exports = { planAirOptimization };
