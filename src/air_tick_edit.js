'use strict';

const { applyActionPatches, frameElementRanges } = require('./air_preview_model');
const { segmentElementBlock, splitElementPatch } = require('./air_element_split');

// The tick is an absolute, zero-based position on the action's first traversal.
// Playback's looping and zero-duration fallback are deliberately irrelevant here.
function locateEditableTick(action, tick) {
  if (!Number.isSafeInteger(tick) || tick < 0) return null;
  let start = 0;
  for (const [frameIndex, frame] of (action?.frames || []).entries()) {
    const duration = frame.rawTime;
    if (!Number.isSafeInteger(duration) || duration < 0 || !Number.isSafeInteger(start + duration)) return null;
    if (tick < start + duration) return { frameIndex, offset: tick - start, start, duration };
    start += duration;
  }
  return null;
}

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function pose(frame, ignoredCollision = '', ignoreSprite = false) {
  const { group, index, x, y, flags, blend, scaleX, scaleY, angle, fieldCount, interpolate } = frame;
  const result = { x, y, flags, blend, scaleX, scaleY, angle, fieldCount, interpolate };
  if (!ignoreSprite) Object.assign(result, { group, index });
  for (const kind of ['clsn1', 'clsn2']) {
    for (const variant of ['', 'Default']) {
      if (!variant && kind === ignoredCollision) continue;
      const key = kind + variant;
      result[key] = frame[key];
      for (const profile of ['', 'Stable', 'Indexed', 'Authored']) {
        const field = key + profile + 'Records';
        result[field] = frame[field]?.map(({ line, ...record }) => record);
      }
    }
    if (kind !== ignoredCollision) {
      result[kind + 'Source'] = frame[kind + 'Source'];
      result[kind + 'CompilerInvalid'] = frame[kind + 'CompilerInvalid'];
    }
  }
  return result;
}

function replaceSpriteTokens(block, group, index) {
  const spriteLine = /^([ \t]*)-?\d+([ \t]*,[ \t]*)-?\d+(?=[ \t]*,)/m;
  if (!spriteLine.test(block.text)) throw new Error('The selected AIR sprite fields cannot be edited losslessly.');
  return block.text.replace(spriteLine, (_, indent, comma) => indent + group + comma + index);
}

function localizeDefaultOwner(text, frame, kind) {
  if (frame[kind + 'Ownership'] !== 'default-declared-for-this-element') return text;
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  const local = lines.slice(frame[kind + 'Line'] - 1, frame[kind + 'EvidenceEndLine']);
  const header = /^([ \t]*Clsn[12])Default(?=[ \t]*:)/i;
  if (!local.length || !header.test(local[0]) || frame[kind + 'CompilerInvalid']) {
    throw new Error('The shared collision default cannot be copied losslessly to this tick.');
  }
  local[0] = local[0].replace(header, '$1');
  lines.splice(frame.line - 1, 0, local.join(''));
  return lines.join('');
}

function planTickEdit(source, { action, frameIndex, tick, offset, change }, collisionPatch) {
  const before = frameElementRanges(source, action);
  const selected = before.action.frames[frameIndex];
  const location = locateEditableTick(before.action, tick);
  if (before.action.readOnly || !selected || !location || location.frameIndex !== frameIndex || location.offset !== offset) {
    throw new Error('Select an exact finite tick. Zero-length and held elements have no editable tick.');
  }
  const block = before.blocks[frameIndex];
  if (block.boundaryBefore.some(item => item.startsWith('unsupported directive'))) throw new Error('This AIR element has an unsupported directive. Edit it in AIR Source.');
  const sprite = change?.kind === 'sprite';
  let expectedRect;
  if (sprite) {
    if (![change.group, change.index].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('Choose an exact attached SFF sprite.');
    if (change.group === selected.group && change.index === selected.index) throw new Error('Choose a different sprite for the selected tick.');
  } else {
    if (change?.kind !== 'collision' || !['clsn1', 'clsn2'].includes(change.groupKey) || typeof collisionPatch !== 'function' ||
        !Number.isSafeInteger(change.slot) || change.slot < 0 || !Array.isArray(change.rect) || change.rect.length !== 4 ||
        !change.rect.every(Number.isSafeInteger)) throw new Error('Select one sprite or one exact CLSN box to change.');
    const [x1, y1, x2, y2] = change.rect;
    expectedRect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  }

  let output = source;
  const split = (index, firstTicks) => {
    // splitElementPatch resolves and reparses its input each time.
    output = applyActionPatches(output, [splitElementPatch(output, { action, frameIndex: index, firstTicks })]);
  };
  if (offset) split(frameIndex, offset);
  const isolatedIndex = frameIndex + Number(offset > 0);
  if (offset + 1 < selected.rawTime) split(isolatedIndex, 1);
  let isolatedSource = frameElementRanges(output, action);
  if (!sprite) {
    const localized = localizeDefaultOwner(output, isolatedSource.action.frames[isolatedIndex], change.groupKey);
    if (localized !== output) {
      output = localized;
      isolatedSource = frameElementRanges(output, action);
    }
  }
  const isolated = isolatedSource.blocks[isolatedIndex], isolatedFrame = isolatedSource.action.frames[isolatedIndex];
  const propertyPatch = sprite
    ? { start: isolated.start, end: isolated.end, replacement: replaceSpriteTokens(isolated, change.group, change.index) }
    : collisionPatch(output, { action, elementIndex: isolatedIndex, groupKey: change.groupKey, slot: change.slot, operation: { kind: 'edit', rect: expectedRect } });
  if (!propertyPatch || !Number.isSafeInteger(propertyPatch.start) || !Number.isSafeInteger(propertyPatch.end) ||
      propertyPatch.start < isolated.start || propertyPatch.end > isolated.end || propertyPatch.end < propertyPatch.start ||
      typeof propertyPatch.replacement !== 'string') throw new Error('The property edit would cross the selected AIR element.');
  output = applyActionPatches(output, [{ ...propertyPatch, text: propertyPatch.replacement }]);

  const after = frameElementRanges(output, action);
  const childTimes = [offset, 1, selected.rawTime - offset - 1].filter(value => value > 0);
  const added = childTimes.length - 1;
  const shifted = index => index > frameIndex ? index + added : index;
  const expected = before.action.frames.flatMap((frame, index) => index === frameIndex
    ? childTimes.map(rawTime => ({ frame, rawTime }))
    : [{ frame, rawTime: frame.rawTime }]);
  if (after.action.frames.length !== expected.length ||
      after.action.loopStart !== shifted(before.action.loopStart) ||
      !same(after.action.loopMarkers, before.action.loopMarkers.map(shifted)) ||
      !expected.every(({ frame, rawTime }, index) => {
        const edited = index === isolatedIndex, actual = after.action.frames[index];
        const ignored = edited && !sprite ? change.groupKey : '';
        return actual.rawTime === rawTime && same(pose(frame, ignored, edited && sprite), pose(actual, ignored, edited && sprite));
      })) throw new Error('The edit would change another tick, element boundary, LoopStart, or collision default.');
  const edited = after.action.frames[isolatedIndex];
  if (sprite) {
    if (edited.group !== change.group || edited.index !== change.index) throw new Error('The selected tick sprite change could not be verified.');
  } else {
    // The existing collision edit plan names the verified allocation profile.
    // A stable source slot and an indexed label can refer to different lines.
    const profile = propertyPatch.profile;
    if (!['stable-source-order', 'indexed-label'].includes(profile)) throw new Error('The collision allocation profile could not be verified.');
    const stable = profile === 'stable-source-order', field = change.groupKey + (stable ? 'StableRecords' : 'IndexedRecords');
    const beforeRects = isolatedFrame[field].map(record => record.rect), afterRects = edited[field].map(record => record.rect);
    if (!beforeRects[change.slot] || same(beforeRects[change.slot], expectedRect) || edited[change.groupKey + 'Source'] !== 'element' ||
        !same(afterRects, beforeRects.map((value, slot) => slot === change.slot ? expectedRect : value))) {
      throw new Error('The selected collision slot or its unaffected boxes could not be verified.');
    }
    if (isolatedFrame[change.groupKey + 'Source'] === 'element') {
      const authored = change.groupKey + 'AuthoredRecords', slotField = stable ? 'stableSlot' : 'indexedSlot';
      const untouched = records => records.map(({ line, ...record }) => {
        if (record[slotField] !== change.slot) return record;
        const { rect, rawRect, ...identity } = record;
        return identity;
      });
      if (!same(untouched(isolatedFrame[authored]), untouched(edited[authored]))) {
        throw new Error('The edit would alter another authored collision box or change a collision label.');
      }
    }
  }
  const suffix = source.slice(block.end);
  if (!output.startsWith(source.slice(0, block.start)) || !output.endsWith(suffix)) throw new Error('The edit would change AIR source outside the reviewed element.');
  const patch = { start: block.start, end: block.end, text: output.slice(block.start, output.length - suffix.length) };
  return { patch, output, before: block.text, action, tick, isolatedIndex, added, childTimes,
    remapping: before.action.frames.map((_, index) => ({ from: index + 1, to: shifted(index) + 1, count: index === frameIndex ? childTimes.length : 1 }))
  };
}

function verifyRangeCollision(frame, actual, editedLine, { groupKey, profile, rect }) {
  if (actual[groupKey + 'Ownership'] !== 'element') return false;
  const records = groupKey + (profile === 'stable-source-order' ? 'StableRecords' : 'IndexedRecords');
  const authored = groupKey + 'AuthoredRecords';
  const effective = ({ line, ...record }, before) => before && editedLine === line ? { ...record, rect } : record;
  const source = ({ line, ...record }, before) => before && editedLine === line ? { ...record, rect, rawRect: rect } : record;
  return same(frame[records].map(record => effective(record, true)), actual[records].map(record => effective(record, false))) &&
    same(frame[authored].map(record => source(record, true)), actual[authored].map(record => source(record, false)));
}

function verifyStructuralCollision(actual, expected, { groupKey, profile }) {
  if (actual[groupKey + 'Ownership'] !== 'element' || actual[groupKey + 'CompilerInvalid']) return false;
  const records = groupKey + (profile === 'stable-source-order' ? 'StableRecords' : 'IndexedRecords');
  return same(actual[records].map(({ authoredIndex, rect }) => ({ authoredIndex, rect })), expected.projection) &&
    same(actual[groupKey + 'AuthoredRecords'].map(({ index, indexText, rect, rawRect, authoredKind, authoredGroupToken }) =>
      ({ index, indexText, rect, rawRect, authoredKind, authoredGroupToken })), expected.authored);
}

function planTickRangeEdit(source, { action, intervals, change, single }, collisionCapability) {
  const { buildTickIndex, canonicalTickIntervals, locateIndexedTick } = require('./air_tick_selection');
  const before = frameElementRanges(source, action);
  if (before.action.readOnly) throw new Error('Select an editable AIR Action.');
  const sprite = change?.kind === 'sprite';
  const offset = change?.kind === 'offset';
  const property = offset || change?.kind === 'property';
  let collision, editCollision, structural, ownershipEdit, propertyValues, propertyTools;
  if (sprite) {
    if (![change.group, change.index].every(value => Number.isSafeInteger(value) && value >= 0)) {
      throw new Error('Choose an exact attached SFF sprite for the selected ticks.');
    }
  } else if (property) {
    const key = offset ? 'axes' : 'fields';
    const allowed = offset ? ['x', 'y'] : ['x', 'y', 'flags', 'blend', 'scaleX', 'scaleY', 'angle'];
    const fields = change[key];
    const error = offset ? 'Enter at least one exact X or Y offset as a whole number.' : 'Enter at least one supported AIR frame property.';
    if (!fields || Object.getPrototypeOf(fields) !== Object.prototype || Reflect.ownKeys(change).length !== 2 ||
        !Object.hasOwn(change, key) || !Object.hasOwn(change, 'kind') || !Object.keys(fields).length ||
        Reflect.ownKeys(fields).some(field => !allowed.includes(field) || fields[field] === undefined) ||
        ['x', 'y'].some(axis => Object.hasOwn(fields, axis) && !Number.isSafeInteger(fields[axis]))) throw new Error(error);
    propertyTools = require('./air_tick_property');
    propertyValues = propertyTools.normalizeAuthoredProperties(fields);
  } else {
    const { profile, inferredSourceOrder, referenceFrame } = collisionCapability || {};
    if (change?.kind !== 'collision' || !['clsn1', 'clsn2'].includes(change.groupKey) ||
        !['stable-source-order', 'indexed-label'].includes(profile)) {
      throw new Error('Select one existing CLSN box in a proven collision allocation profile.');
    }
    const editor = require('./air_collision_edit_plan');
    const validRect = rect => Array.isArray(rect) && rect.length === 4 && rect.every(Number.isSafeInteger);
    const validSlot = slot => Number.isSafeInteger(slot) && slot >= 0;
    collision = { groupKey: change.groupKey, profile, inferredSourceOrder, referenceFrame };
    if (Object.hasOwn(change, 'operation')) {
      const operation = Object.getOwnPropertyDescriptor(change, 'operation')?.value;
      const kind = operation && Object.getOwnPropertyDescriptor(operation, 'kind')?.value;
      const fields = operation && typeof operation === 'object' && Reflect.ownKeys(operation).every(key => typeof key === 'string')
        ? Reflect.ownKeys(operation).sort().join(',') : '';
      if (!operation || Object.getPrototypeOf(operation) !== Object.prototype ||
          Reflect.ownKeys(change).length !== 3 || !['kind', 'groupKey', 'operation'].every(key => Object.hasOwn(change, key)) ||
          !(kind === 'add' && fields === 'kind,rect' && validRect(operation.rect) ||
            kind === 'delete' && fields === 'kind,slot' && validSlot(operation.slot) ||
            (kind === 'clear' || kind === 'return-to-default' || kind === 'make-local') && fields === 'kind')) throw new Error('Choose an exact collision operation.');
      structural = kind;
      ownershipEdit = kind === 'return-to-default' || kind === 'make-local';
      if (ownershipEdit) {
        const ownValue = (object, key) => object && Object.getOwnPropertyDescriptor(object, key)?.value;
        const tick = ownValue(single, 'tick');
        const interval = Array.isArray(intervals) && intervals.length === 1 && ownValue(intervals, '0');
        if (Object.getPrototypeOf(change) !== Object.prototype || ownValue(change, 'kind') !== 'collision' ||
            ownValue(change, 'groupKey') !== collision.groupKey || !single || Object.getPrototypeOf(single) !== Object.prototype ||
            Reflect.ownKeys(single).length !== 3 || ![tick, ownValue(single, 'frameIndex'), ownValue(single, 'offset')].every(Number.isSafeInteger) ||
            !Array.isArray(interval) || Reflect.ownKeys(intervals).length !== 2 || interval.length !== 2 ||
            Reflect.ownKeys(interval).length !== 3 || ownValue(interval, '0') !== tick || ownValue(interval, '1') !== tick) {
          throw new Error(kind === 'make-local' ? 'Select exactly one finite tick to make its inherited collision block local.' :
            'Select exactly one finite tick to return its local collision block to Default.');
        }
        const createEditor = kind === 'make-local' ? editor.createTickCollisionMakeLocalEditor : editor.createTickCollisionReturnEditor;
        const editOwnership = createEditor(source, collision);
        editCollision = (_frame, block) => editOwnership(before, block.frameIndex, ownValue(single, 'offset'));
      } else editCollision = editor.createStructuralCollisionEditor(source, { ...collision, operation });
    } else {
      if (!validSlot(change.slot) || !validRect(change.rect)) throw new Error('Select one exact filled collision box and coordinates.');
      const [x1, y1, x2, y2] = change.rect;
      const rect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
      Object.assign(collision, { slot: change.slot, rect });
      editCollision = editor.createFilledCollisionEditor(source, collision);
    }
  }
  const tickIndex = buildTickIndex(before.action);
  const selected = canonicalTickIntervals(intervals, tickIndex);
  if (!selected.length) throw new Error('Select at least one finite tick.');
  if (single) {
    const location = locateIndexedTick(tickIndex, single.tick);
    if ((!property && !structural) || selected.length !== 1 || selected[0].some(tick => tick !== single.tick) ||
        !location || location.frameIndex !== single.frameIndex || location.offset !== single.offset) {
      throw new Error('Select the exact finite ' + (structural ? 'collision' : offset ? 'offset' : 'property') + '-edit tick in the current AIR source.');
    }
  }
  if (collision) {
    const reference = tickIndex.segments.find(segment => segment.frameIndex === collision.referenceFrame);
    if (!reference || !selected.some(([first, last]) => first < reference.endExclusive && last >= reference.start)) {
      throw new Error('Inspect a selected tick before editing the range’s collision box.');
    }
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const pieces = [], expected = [], remapping = [], collisionWitnesses = [], changedFieldsByFrame = new Map();
  const fieldColumns = { x: 3, y: 4, flags: 6, blend: 7, scaleX: 8, scaleY: 9, angle: 10 };
  let interval = 0, segment = 0, start = null, end = null, affected = 0, changedTicks = 0, localCopies = 0;
  let isolatedIndex;
  for (const [index, frame] of before.action.frames.entries()) {
    const span = tickIndex.segments[segment];
    const block = before.blocks[index], runs = [];
    let collisionEdit, propertyEdit;
    if (span?.frameIndex === index) {
      segment++;
      while (selected[interval]?.[1] < span.start) interval++;
      if (selected[interval]?.[0] < span.endExclusive) {
        collisionEdit = editCollision?.(frame, block);
        if (property) propertyEdit = propertyTools.editAuthoredProperties(block.text, propertyValues);
      }
      if (sprite ? frame.group !== change.group || frame.index !== change.index : propertyEdit?.changedFields.length || collisionEdit) {
        let cursor = span.start;
        while (selected[interval]?.[0] < span.endExclusive) {
          const [first, last] = selected[interval];
          const from = Math.max(first, span.start), to = Math.min(last + 1, span.endExclusive);
          if (cursor < from) runs.push({ rawTime: from - cursor, edited: false });
          runs.push({ rawTime: to - from, edited: true, interval: [from, to - 1] });
          cursor = to;
          if (last >= span.endExclusive) break;
          interval++;
        }
        if (runs.length && cursor < span.endExclusive) runs.push({ rawTime: span.endExclusive - cursor, edited: false });
      }
    }
    remapping.push({ from: index + 1, to: expected.length + 1, count: runs.length || 1 });
    if (!runs.length) {
      expected.push({ frame, rawTime: frame.rawTime, edited: false });
      continue;
    }
    if (block.boundaryBefore.some(item => item.startsWith('unsupported directive'))) throw new Error('A selected AIR element has an unsupported directive. Edit it in AIR Source.');
    if (property) changedFieldsByFrame.set(index, propertyEdit.changedFields);
    if (structural) collisionWitnesses.push({ ...collisionEdit.witness, intervals: runs.filter(run => run.edited).map(run => run.interval) });
    const replacement = sprite ? replaceSpriteTokens(block, change.group, change.index) : property ? propertyEdit.text : collisionEdit.text;
    const childText = child => runs[child].edited ? replacement : block.text;
    const children = runs.length === 1 ? [childText(0)] : segmentElementBlock(before, index, runs.map(run => run.rawTime), eol, childText);
    if (start === null) start = block.start;
    else pieces.push(source.slice(end, block.start));
    for (const [child, run] of runs.entries()) {
      if (single && run.edited) isolatedIndex = expected.length;
      expected.push({ frame, ...run, child, collisionEdit, changedFields: propertyEdit?.changedFields });
      if (run.edited) {
        changedTicks += run.rawTime;
        if (collisionEdit?.localCopy) localCopies++;
      }
      pieces.push(children[child]);
    }
    affected++;
    end = block.end;
  }
  if (!affected) throw new Error(sprite ? 'Choose a different sprite for at least one selected tick.' :
    property ? 'The selected ticks already use these ' + (offset ? 'offsets.' : 'property values.') :
      structural === 'clear' ? 'The selected ticks already have no boxes in this collision group.' :
        'The selected collision boxes already use these coordinates.');
  const propertyDependencies = property && propertyTools.assertPropertyDependencies(before.action, tickIndex, selected, changedFieldsByFrame);
  const patch = { start, end, text: pieces.join('') };
  const output = applyActionPatches(source, [patch]);
  const after = frameElementRanges(output, action).action;
  const verifyDefault = collisionWitnesses.some(witness => witness.declaresOnOriginalElement) &&
    require('./air_collision_edit_plan').createTickCollisionDefaultVerifier(source, output, patch);
  const shifted = index => index == null ? index : remapping[index]?.to - 1;
  if (after.frames.length !== expected.length || after.loopStart !== shifted(before.action.loopStart) ||
      !same(after.loopMarkers, before.action.loopMarkers.map(shifted)) ||
      !expected.every(({ frame, rawTime, edited, child, collisionEdit, changedFields }, index) => {
        const actual = after.frames[index];
        const ignored = edited && collision ? collision.groupKey : '';
        const expectedPose = pose(frame, ignored, edited && sprite);
        if (edited && property) {
          for (const field of changedFields) {
            expectedPose[field] = propertyValues[field];
            expectedPose.fieldCount = Math.max(expectedPose.fieldCount, fieldColumns[field]);
          }
        }
        return actual.rawTime === rawTime && same(expectedPose, pose(actual, ignored, edited && sprite)) &&
          (!verifyDefault || verifyDefault(frame, actual)) &&
          (!ownershipEdit || ['clsn1', 'clsn2'].every(kind => {
            if (kind === ignored) return true;
            const original = frame[kind + 'Ownership'];
            const laterChild = child > 0 && kind === collision.groupKey &&
              collisionEdit?.witness.declaresOnOriginalElement && original === 'default-declared-for-this-element';
            return actual[kind + 'Ownership'] === (laterChild ? 'inherited-default' : original);
          })) &&
          (!edited || (sprite ? actual.group === change.group && actual.index === change.index : property ||
            (ownershipEdit ? collisionEdit.verify(actual) : structural ? verifyStructuralCollision(actual, collisionEdit, collision)
              : verifyRangeCollision(frame, actual, collisionEdit.line, collision))));
      })) throw new Error('The edit would change another tick, element boundary, LoopStart, or collision default.');
  return { patch, output, action, intervals: selected, changedTicks, affected, added: expected.length - before.blocks.length, remapping, localCopies, isolatedIndex,
    propertyDependencies, offsetDependencies: offset && propertyDependencies, propertyValues, collisionWitnesses,
    ...(ownershipEdit ? { consumers: require('./air_tick_consumers').previewConsumers(source, output, action) } : {}) };
}

module.exports = { locateEditableTick, planTickEdit, planTickRangeEdit, replaceSpriteTokens, tickFramePose: pose,
  verifyRangeCollision, verifyStructuralCollision };
