'use strict';

// Judging and applying the reviewed copy of one dragged AIR Action. The plan comes from the existing AIR Transfer
// resolution and is applied by the existing AIR Transfer editor route: one undoable editor edit. This module never saves.
const crypto = require('crypto');
const { actionSourceRanges } = require('./air_preview_model');

const sha = value => crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').toUpperCase();
const lineAt = (text, offset) => text.slice(0, offset).split(/\r\n|\r|\n/).length;

const sameSff = content => Boolean(content.source.sffFingerprint && content.source.sffFingerprint === content.destination.sffFingerprint);

// Referenced Actions are never copied here. With byte-identical SFF files the references need no decision; otherwise
// every referenced sprite needs one (air_gesture_sprites.js).
function dependencyProblems(content, sprites) {
  const { analysis } = content, problems = [];
  if (analysis.items[0].copyDependency) problems.push('This Action copies another Action. Copying referenced Actions is not available yet.');
  if (sprites) {
    if (sprites.problems.length) problems.push('The two SFF files differ: choose what to do with each referenced sprite.', ...sprites.problems);
  } else {
    for (const sprite of analysis.spriteDependencies) if (sprite.status === 'missing') problems.push('Sprite ' + sprite.id + ' is missing from the SFF.');
  }
  return problems;
}

// The plan's appended block, rebuilt from the chosen block alone: comment and blank lines after its last data line
// belong to its neighbours, the header carries the reviewed comment, and the destination's line endings are used.
function addedText(content, number, comment, reviewedComment, mappings) {
  const { source, destination, analysis } = content, target = destination.text;
  const lines = actionSourceRanges(source.text)[analysis.items[0].physicalIndex].text.split(/\r\n|\r|\n/);
  while (lines.length > 1 && /^\s*(;.*)?$/.test(lines[lines.length - 1])) lines.pop();
  const header = /^(\s*\[\s*begin\s+action\s+)-?\d+(\s*\])(.*)$/i.exec(lines[0]);
  if (!header) throw new Error('The source Action header could not be read.');
  const note = comment === reviewedComment && header[3].includes(';') ? header[3] : comment ? ' ; ' + comment : '';
  lines[0] = header[1] + number + header[2] + note;
  const eol = (/\r\n|\r|\n/.exec(target) || /\r\n|\r|\n/.exec(source.text) || ['\r\n'])[0];
  const ended = /[\r\n]$/.test(target);
  // Reviewed destination IDs replace source IDs in this block's frame lines, and nowhere else.
  const block = require('./air_transfer_resolution').remapFrames(lines.join(eol), mappings);
  return (ended ? eol : eol + eol) + block + (ended ? eol : '');
}

// The last lines of the destination, and the same lines followed by what would be added.
function preview(text, added) {
  const lines = text.split(/(?<=\n|\r(?!\n))/), before = lines.slice(-12).join('');
  return { before: (lines.length > 12 ? '…\n' : '') + before, after: (lines.length > 12 ? '…\n' : '') + before + added };
}

// `value` is the typed Action number. `ready` comes with the exact plan that Apply would use.
function judge(content, value, comment, reviewedComment, decisions) {
  const { source, destination, analysis, placement } = content, item = analysis.items[0];
  const ranges = actionSourceRanges(destination.text), used = new Set(ranges.map(range => range.number));
  let free = item.actionNumber; while (used.has(free)) free += 1;
  // With differing SFF files and at least one reference, each sprite is compared and decided.
  const sprites = analysis.spriteDependencies.length && !sameSff(content) ? require('./air_gesture_sprites').evaluate(content, decisions) : null;
  const { parseAir } = require('./air_preview_model');
  const named = frames => frames.map(frame => frame.group + ',' + frame.index);
  // What each frame of the copied block will name, frame by frame.
  const frameMap = (sprites?.mapping || []).map(entry => ({ ...entry, frames: named(parseAir(source.text)[item.physicalIndex].frames).flatMap((id, index) => id === entry.id ? [index + 1] : []) }));
  const extra = { sprites: sprites?.rows || null, palettes: sprites?.palettes || [], importing: Boolean(sprites?.importing), importPlan: sprites?.plan || null, accepted: sprites?.accepted || [],
    mapping: frameMap.map(entry => 'Frame' + (entry.frames.length > 1 ? 's ' : ' ') + entry.frames.join(', ') + ': ' + entry.id + ' → ' + entry.target + ' (' + entry.how + (entry.target === entry.id ? ', ID unchanged' : '') + ')') };
  const blocked = lines => ({ ready: false, lines, free, ...preview(destination.text, ''), after: 'Nothing can be added yet.', ...extra });
  const problems = dependencyProblems(content, sprites);
  if (!/^\d{1,10}$/.test(value) || Number(value) > 2147483647) return blocked(['Enter a whole Action number from 0 to 2147483647.', ...problems]);
  const number = Number(value);
  const occupied = ranges.flatMap((range, index) => range.number === number ? ['block #' + index + ' (line ' + lineAt(destination.text, range.start) + ')'] : []);
  if (occupied.length) return blocked(['Conflict: the destination already has Action ' + number + ' at ' + occupied.join(', ') + '. Next free number: ' + free + '. Replacing is not offered.', ...problems]);
  if (problems.length) return blocked(['Action ' + number + ' is free in the destination.', ...problems]);
  const plan = require('./air_transfer_resolution').resolveAirTransfer({ review: analysis, sourceText: source.text, destinationText: destination.text, placement,
    decisions: [{ id: item.id, copyDependency: 'preserve-copy', ...(number === item.actionNumber ? { identity: 'preserve-action' } : { identity: 'manual-action', manualAction: number }) }] });
  if (plan.status !== 'ready') return blocked(plan.unresolved.map(problem => 'Unresolved: ' + problem));
  const mappings = sprites?.mappings || new Map();
  const added = addedText(content, number, comment, reviewedComment, mappings), outputText = destination.text + added;
  const result = actionSourceRanges(outputText);
  if (result.length !== ranges.length + 1 || result[ranges.length].number !== number) return blocked(['The added block could not be verified in the result.']);
  // Every frame must now name exactly the reviewed ID: its own, or the one chosen for it.
  const expected = named(parseAir(source.text)[item.physicalIndex].frames).map(id => mappings.has(id) ? mappings.get(id).group + ',' + mappings.get(id).index : id);
  if (JSON.stringify(named(parseAir(outputText)[ranges.length].frames)) !== JSON.stringify(expected)) return blocked(['A frame line could not be given its reviewed sprite ID. Nothing can be copied.']);
  const free_ = 'Action ' + number + ' is free in the destination. It would be added at the end, as block #' + placement.position + '.';
  return { ready: !extra.importing, free, number, ...preview(destination.text, added), ...extra,
    lines: extra.importing ? [free_, require('./air_gesture_sprites').IMPORT_HELD] : [free_],
    plan: { ...plan, patches: [{ start: destination.text.length, end: destination.text.length, text: added, sequence: 0 }], outputText, outputFingerprint: sha(outputText) } };
}

const CONFIRM = 'Copy into destination editor';
// The whole path on indented lines short enough for the Windows confirmation to keep whole.
const wrapped = filename => (filename.match(/[^\\/]*[\\/]|[^\\/]+$/g) || []).flatMap(piece => piece.match(/.{1,70}/g))
  .reduce((lines, piece) => (lines.length && lines[lines.length - 1].length + piece.length <= 70 ? (lines[lines.length - 1] += piece) : lines.push(piece), lines), [])
  .map(line => '      ' + line).join('\n');

// The short labels come first: Windows cuts the middle out of long paths, which can hide the folder that differs.
function confirmation(content, decision) {
  const { source, destination, analysis } = content, item = analysis.items[0], { names, defNames } = decision;
  const line = lineAt(source.text, actionSourceRanges(source.text)[item.physicalIndex].start);
  return ['Source AIR: ' + names[0], 'Destination AIR: ' + names[1], 'Source DEF: ' + defNames[0], 'Destination DEF: ' + defNames[1], '',
    'Copy: Action ' + item.actionNumber + ' · block #' + item.physicalIndex + ' · line ' + line,
    'As: new Action ' + decision.number + ' · block #' + content.placement.position,
    'Comment: ' + (decision.comment || '(none)'),
    ...(decision.accepted?.length ? ['Destination sprites used (no SFF is written):', ...decision.accepted.slice(0, 12).map(text => '  ' + text),
      ...(decision.accepted.length > 12 ? ['  … and ' + (decision.accepted.length - 12) + ' more, shown in the review'] : [])] : []), '',
    'Nothing changes before you confirm. The copy is one Undo step in the destination editor, and VS Code Save or Auto Save applies to it afterwards. The source is not changed.', '',
    'Full paths:', 'Source AIR', wrapped(source.filename), 'Destination AIR', wrapped(destination.filename),
    'Source DEF', wrapped(source.ownerDef), 'Destination DEF', wrapped(destination.ownerDef)].join('\n');
}
// `current()` is re-checked after every wait; the edit itself follows the last check without another wait.
async function apply(vscode, content, decision, current) {
  const { source, destination } = content;
  const stale = () => { if (!current()) throw new Error('A file or Viewer changed. Nothing was written. Cancel and drag again.'); };
  stale();
  const answer = await vscode.window.showWarningMessage('Copy this Action into the destination AIR editor?', { modal: true, detail: confirmation(content, decision) }, CONFIRM);
  if (answer !== CONFIRM) return false;
  stale();
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(destination.filename));
  stale();
  await require('./air_transfer_apply').applyAirTransferPlan(vscode, { plan: decision.plan, sourceText: source.text, document });
  return true;
}

module.exports = { judge, apply, dependencyProblems, wrapped, CONFIRM };
