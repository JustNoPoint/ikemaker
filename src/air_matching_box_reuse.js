'use strict';

const { actionSourceRanges, applyActionPatches, parseAir } = require('./air_preview_model');
const { inspectAuthoredCollisionAction, linkedCollisionBaseActions } = require('./air_collision_cleanup');
const { sourceFingerprint } = require('./air_batch_scope');

const kinds = ['clsn1', 'clsn2'];
const signedInt = value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
const targetId = (action, frameIndex) => `${action}:${frameIndex}`;
const groupName = kind => kind === 'clsn1' ? 'Clsn1' : 'Clsn2';
const pose = frame => ({ x: frame.x, y: frame.y, flip: frame.flags, scaleX: frame.scaleX, scaleY: frame.scaleY, angle: frame.angle });
const recordGeometry = (frame, field) => frame[field].map(box => [box.index, ...(box.rawRect || box.rect)]);
const boxesEqual = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function matchingInventory(text, selection) {
  if (typeof text !== 'string' || !signedInt(selection?.action) ||
      !Number.isSafeInteger(selection?.frameIndex) || selection.frameIndex < 0) {
    throw new Error('Select one exact authored AIR frame as the collision source.');
  }
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  const sourceText = text.slice(bom), ranges = actionSourceRanges(sourceText);
  if (sourceText.split(/\r?\n/).filter(line => /^\s*\[\s*begin\s+action\b/i.test(line)).length !== ranges.length) {
    throw new Error('Malformed AIR Action headers make the matching scope ambiguous. Review AIR Source.');
  }
  const actions = parseAir(sourceText);
  const inherited = new Set(actions.filter(action => action.readOnly).map(action => action.resolvedFrom));
  for (const copy of sourceText.matchAll(/^[ \t]*copy[ \t]+action[ \t]+([+-]?\d+)[ \t]*(?=;|\r?$)/gim)) {
    inherited.add(Number(copy[1]));
  }
  const linked = linkedCollisionBaseActions(sourceText);
  const byId = new Map();
  for (const range of ranges) byId.set(range.number, byId.has(range.number) ? null : range);
  function inspect(action) {
    const range = byId.get(action?.number);
    const fail = () => { throw new Error('The Action has ambiguous, linked, or unsupported authored collision source.'); };
    if (!range || !signedInt(action.number) || action.readOnly || inherited.has(action.number) || linked.has(action.number)) fail();
    return { ...inspectAuthoredCollisionAction(range, action, fail), range, offset: range.start + bom };
  }
  const origin = actions.find(item => item.number === selection.action);
  const sourceFrame = origin?.frames[selection.frameIndex];
  if (!sourceFrame || !signedInt(sourceFrame.group) || !signedInt(sourceFrame.index) ||
      sourceFrame.group < 0 || sourceFrame.index < 0) throw new Error('Choose a non-blank authored sprite occurrence.');
  const sourceAction = inspect(origin), rawSource = sourceAction.action.frames[selection.frameIndex];
  if (sourceAction.lines[sourceFrame.line - sourceAction.range.lineIndex - 1]?.index !== rawSource.start) {
    throw new Error('The exact source AIR frame could not be verified.');
  }
  const sourceBoxes = rawSource.effective;
  const originalPose = pose(sourceFrame);
  const source = {
    action: selection.action, frameIndex: selection.frameIndex, line: sourceFrame.line,
    group: sourceFrame.group, index: sourceFrame.index, pose: originalPose,
    groups: Object.fromEntries(kinds.map(kind => [kind, sourceBoxes[kind]?.boxes.length || 0]))
  };
  const candidates = new Map(), skipped = [];
  for (const action of actions) {
    const frameIndices = action.frames.flatMap((frame, index) =>
      frame.group === source.group && frame.index === source.index &&
      (action !== origin || index !== source.frameIndex) ? [index] : []);
    if (!frameIndices.length) continue;
    let inspection;
    try { inspection = action === origin ? sourceAction : inspect(action); }
    catch (error) {
      skipped.push({ action: action.number, frameIndices, reason: error.message });
      continue;
    }
    for (const frameIndex of frameIndices) {
      const frame = action.frames[frameIndex], targetPose = pose(frame);
      const differences = Object.keys(targetPose).filter(field => targetPose[field] !== originalPose[field]);
      const target = { id: targetId(action.number, frameIndex), action: action.number, frameIndex, line: frame.line,
        pose: targetPose, differences };
      candidates.set(target.id, { target, inspection, parsedAction: action, frame });
    }
  }
  return { source, sourceFrame, sourceBoxes, candidates, skipped, sourceFingerprint: sourceFingerprint(text) };
}

function listMatchingAirBoxTargets(text, selection) {
  const { source, candidates, skipped, sourceFingerprint } = matchingInventory(text, selection);
  return { source, targets: Array.from(candidates.values(), row => row.target), skipped, sourceFingerprint };
}

function replacementBlock(kind, copied, destination, indent, eol) {
  const name = groupName(kind);
  const header = destination
    ? destination.header.replace(/(:[ \t]*)\d+/, (_count, prefix) => prefix + copied.length)
    : `${indent}${name}: ${copied.length}${eol}`;
  // Keep destination comments in source order, including comments from boxes
  // whose label or geometry no longer exists in the replacement.
  const comments = destination?.boxes.map(box => box.leading.join('') + (box.comment
    ? box.indent + box.comment + (box.raw.match(/\r?\n$/)?.[0] || eol) : '')).join('') || '';
  const assignmentIndent = destination?.boxes[0]?.indent ?? destination?.indent ?? indent;
  return header + comments + copied.map(box => `${assignmentIndent}${name}[${box.slot}] = ${box.rect.join(', ')}${eol}`).join('');
}

function planMatchingAirBoxReuse(text, request) {
  if (request?.sourceFingerprint !== sourceFingerprint(text)) throw new Error('The matching AIR source changed. Refresh the target list.');
  const selectedKinds = request.kind === 'both' ? kinds : [request.kind];
  const ids = request.targetIds;
  if (!selectedKinds.every(kind => kinds.includes(kind)) || !Array.isArray(ids) || !ids.length ||
      ids.length > 4096 || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string')) {
    throw new Error('Choose exact matching target frames and one or both AIR collision groups.');
  }
  const inventory = matchingInventory(text, request.source);
  if (ids.some(id => !inventory.candidates.has(id))) throw new Error('A selected target is no longer an eligible matching frame.');
  const copiedKinds = selectedKinds.filter(kind => inventory.sourceBoxes[kind]?.boxes.length);
  const skippedGroups = selectedKinds.filter(kind => !copiedKinds.includes(kind));
  const patches = [], rows = [], expected = new Map();
  const { sourceFrame } = inventory;
  for (const id of ids) {
    const { target, inspection, parsedAction, frame } = inventory.candidates.get(id);
    const raw = inspection.action.frames[target.frameIndex];
    const frameRow = inspection.lines[target.line - inspection.range.lineIndex - 1];
    if (frameRow?.index !== raw.start) throw new Error('The exact matching AIR frame source could not be verified.');
    const fileEol = inspection.range.text.match(/\r?\n/)?.[0] || '\n';
    const indent = /^[ \t]*/.exec(frameRow[0])[0];
    let insertion = '';
    const updated = [];
    for (const kind of copiedKinds) {
      const geometry = recordGeometry(sourceFrame, kind + 'AuthoredRecords');
      if (boxesEqual(geometry, recordGeometry(frame, kind + 'AuthoredRecords'))) continue;
      const local = raw.local[kind];
      const eol = (local?.header || frameRow[0]).match(/\r?\n$/)?.[0] || fileEol;
      const replacement = replacementBlock(kind, inventory.sourceBoxes[kind].boxes, local, indent, eol);
      if (local) {
        patches.push({ start: inspection.offset + local.start, end: inspection.offset + local.end, text: replacement });
      } else insertion += replacement;
      updated.push(kind);
    }
    if (insertion) patches.push({ start: inspection.offset + raw.start, end: inspection.offset + raw.start, text: insertion });
    rows.push({ ...target, copiedGroups: updated });
    if (updated.length) {
      if (!expected.has(target.action)) expected.set(target.action, { parsedAction, changes: new Map() });
      expected.get(target.action).changes.set(target.frameIndex, updated);
    }
  }

  const afterText = applyActionPatches(text, patches);
  if (patches.length) verifyOutput(afterText, sourceFrame, expected);
  return { beforeText: text, afterText, patches, source: inventory.source, rows, skippedGroups,
    sourceFingerprint: inventory.sourceFingerprint };
}

function verifyOutput(afterText, sourceFrame, expected) {
  for (const after of parseAir(afterText)) {
    const scope = expected.get(after.number);
    if (!scope) continue;
    const { parsedAction, changes } = scope;
    const profiles = ['AuthoredRecords', 'StableRecords', 'IndexedRecords'];
    if (after.frames.length !== parsedAction.frames.length || parsedAction.frames.some((before, index) =>
      kinds.some(kind => {
        const changed = changes.get(index)?.includes(kind), next = after.frames[index];
        return (changed && next[kind + 'Ownership'] !== 'element') ||
          profiles.some(profile =>
            !boxesEqual(recordGeometry(before, kind + 'Default' + profile), recordGeometry(next, kind + 'Default' + profile)) ||
            !boxesEqual(recordGeometry(changed ? sourceFrame : before, kind + profile), recordGeometry(next, kind + profile)));
      }))) {
      throw new Error('The matching collision proposal changed unselected geometry or could not reproduce the exact source boxes.');
    }
    expected.delete(after.number);
  }
  if (expected.size) throw new Error('A reviewed matching AIR Action could not be found in the proposed text.');
}

module.exports = { listMatchingAirBoxTargets, planMatchingAirBoxReuse };
