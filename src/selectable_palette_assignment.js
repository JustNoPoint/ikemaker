'use strict';

// Reviewed edit of a Character DEF's [Files] palN and [Info] pal.defaults. It never writes a file: an accepted review
// becomes one editor edit (one Undo) through the reviewed workspace patch writer. It does not save; VS Code Auto Save may.

const fs = require('node:fs');
const path = require('node:path');
const { hash: digest } = require('./mutation_safety');
const { parseDef, sections, unquote } = require('./def_model');
const { parseInternalPaletteKey, assignedPath, selectablePaletteEngine } = require('./character_dependency_model');
const { readOwner, identity } = require('./viewer_character_owner_choice');
const { parseSffBuffer, paletteRgba, actRgba } = require('./sff_reader');
const { engineTargetFor } = require('./selectable_palette');
const writer = require('./reviewed_workspace_patch_writer');

const PREFIX = 'selectable-palette-assignment:';
const APPLY = 'Apply Reviewed Change';
const MAX_DEFAULTS = 256;
const running = new Set();

function fail(code, message) { const error = new Error(message); error.code = PREFIX + code; throw error; }
const slotNumber = value => Number.isInteger(value) && value >= 1 && value <= 65535;
const word = value => Number.isInteger(value) && value >= 0 && value <= 65535;

// Owner-relative ACT only. Anything that could leave the DEF folder or be read as DEF syntax is refused.
function actPathAllowed(value) {
  return typeof value === 'string' && value.length <= 260 && value === value.trim() && /\.act$/i.test(value) &&
    !/[\x00-\x1f\x7f;"'=\[\],:*?<>|]/.test(value) && !/^[\\/]/.test(value) &&
    value.split(/[\\/]/).every(part => part && part !== '.' && part !== '..' && part === part.trim());
}

// Returns a private copy of the request, so later changes by the caller cannot alter a reviewed proposal.
function checkedChange(change) {
  const result = {};
  if (change?.assignment !== undefined) {
    const { slot, value } = change.assignment || {};
    if (!slotNumber(slot)) fail('slot-invalid', 'Choose a PalNo from 1 to 65535.');
    if (value === null) result.assignment = { slot, value: null };
    else if (value?.kind === 'internal' && word(value.group) && word(value.number))
      result.assignment = { slot, value: { kind: 'internal', group: value.group, number: value.number } };
    else if (value?.kind === 'act' && actPathAllowed(value.path)) result.assignment = { slot, value: { kind: 'act', path: value.path } };
    else fail('target-invalid', 'Choose an SFF palette, or an .act file inside the Character DEF folder.');
  }
  if (change?.defaults !== undefined) {
    const list = change.defaults;
    if (list !== null && !(Array.isArray(list) && list.length && list.length <= MAX_DEFAULTS && list.every(slotNumber) && new Set(list).size === list.length))
      fail('defaults-invalid', 'pal.defaults takes different PalNo values from 1 to 65535.');
    result.defaults = list && [...list];
  }
  if (!('assignment' in result) && !('defaults' in result)) fail('request-invalid', 'There is no palette change to review.');
  return result;
}

// Where one physical line of the text starts and ends, including its line break.
function lineSpans(text) {
  const spans = [];
  let start = 0;
  for (const match of text.matchAll(/\r?\n/g)) {
    spans.push({ start, end: match.index, next: match.index + match[0].length });
    start = match.index + match[0].length;
  }
  spans.push({ start, end: text.length, next: text.length });
  return spans;
}

function uncommented(raw) {
  let quoted = false;
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === '"' && raw[index - 1] !== '\\') quoted = !quoted;
    if (raw[index] === ';' && !quoted) return raw.slice(0, index);
  }
  return raw;
}

// One key in one section: add, replace its value, or remove it while keeping any comment.
function lineEdit(text, section, key, after, eol) {
  const spans = lineSpans(text);
  const found = section.entries.find(item => item.normalized === key);
  if (!found) {
    if (after === null) return null;
    const previous = section.entries.at(-1);
    const span = spans[previous ? previous.line : section.line];
    const indent = previous ? /^[\t ]*/.exec(previous.raw)[0] : '';
    const line = indent + key + ' = ' + after, ended = span.next > span.end;
    return { start: span.next, end: span.next, text: ended ? line + eol : eol + line, before: null, beforeLine: null, afterLine: line };
  }
  const raw = found.raw, span = spans[found.line];
  if ((raw.match(/(?<!\\)"/g) || []).length % 2) fail('line-unparseable', 'The ' + key + ' line has an unmatched quote. Fix it in the DEF editor first.');
  const code = uncommented(raw), comment = raw.slice(code.length);
  const before = unquote(found.value).trim();
  if (after === null) {
    if (comment) {
      const kept = /^[\t ]*/.exec(raw)[0] + comment;
      return { start: span.start, end: span.end, text: kept, before, beforeLine: raw, afterLine: kept };
    }
    const lastLine = span.next === span.end && found.line > 0;
    return { start: lastLine ? spans[found.line - 1].end : span.start, end: span.next, text: '', before, beforeLine: raw, afterLine: null };
  }
  if (before === after) return null;
  const equals = code.indexOf('='), rest = code.slice(equals + 1), value = rest.trim();
  const from = equals + 1 + (value ? rest.length - rest.trimStart().length : 0);
  const written = value ? after : ' ' + after;
  return { start: span.start + from, end: span.start + from + value.length, text: written, before, beforeLine: raw,
    afterLine: raw.slice(0, from) + written + raw.slice(from + value.length) };
}

function readArchive(filename, expectedHash) {
  const buffer = fs.readFileSync(filename);
  if (digest(buffer) !== expectedHash) fail('archive-changed', 'The SFF changed on disk. Refresh the workspace and review again.');
  return parseSffBuffer(buffer, filename);
}

function internalProblem(archive, group, number) {
  if (archive.header.version[0] !== 2) return 'archive-not-v2';
  const matches = archive.palettes.filter(item => item.group === group && item.number === number);
  if (!matches.length) return 'mapping-missing';
  if (matches.length > 1) return 'mapping-duplicate';
  try { return paletteRgba(archive, matches[0].index) ? null : 'palette-data-unavailable'; } catch { return 'palette-data-unavailable'; }
}

// A new ACT must be a readable palette file that really lies inside the DEF folder.
function actTarget(defPath, value, documents) {
  const filename = assignedPath(defPath, value, 'pal1');
  let bytes, real;
  try {
    if (!fs.statSync(filename).isFile()) throw new Error('not a file');
    bytes = fs.readFileSync(filename);
    real = fs.realpathSync(filename);
  } catch { fail('act-missing', 'No readable ACT file at ' + value + '.'); }
  const inside = path.relative(fs.realpathSync(path.dirname(defPath)), real);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) fail('target-invalid', 'The ACT file resolves outside the Character DEF folder.');
  try { actRgba(bytes); } catch { fail('act-unusable', value + ' is not a 768 or 772 byte ACT palette.'); }
  if (documents.some(item => !item.isClosed && item.isDirty && identity(item.fileName) === identity(filename)))
    fail('act-unusable', value + ' has unsaved changes.');
  return { path: filename, hash: digest(bytes) };
}

// What a slot would look up after the edit. binding records what the answer depended on outside the DEF text, so a
// changed ACT file makes a reviewed proposal stale. Internal palettes are already bound by the archive hash.
function slotState(defPath, files, archive, slot) {
  const lines = files.entries.filter(item => item.normalized === 'pal' + slot);
  if (lines.length > 1) return { problem: 'declared more than once', binding: null };
  const value = lines.length ? unquote(lines[0].value).trim() : null;
  const key = lines.length ? parseInternalPaletteKey(value) : { group: 1, index: slot };
  if (key) return { problem: internalProblem(archive, key.group, key.index) && 'SFF ' + key.group + ',' + key.index, binding: null };
  if (!/\.act$/i.test(value)) return { problem: value || 'an empty assignment', binding: null };
  const binding = { slot, path: assignedPath(defPath, value, lines[0].key) || null, real: null, hash: null };
  let problem = value;
  try {
    const bytes = fs.readFileSync(binding.path);
    binding.real = fs.realpathSync(binding.path);
    binding.hash = digest(bytes);
    actRgba(bytes);
    problem = null;
  } catch { /* Missing or not an ACT palette: the warning names it. */ }
  return { problem, binding };
}

// The editor must hold exactly the saved bytes, as UTF-8.
function exactSource(defPath, document) {
  const bytes = fs.readFileSync(defPath);
  if (!Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes))
    fail('source-encoding', 'The Character DEF is not valid UTF-8, so editing it could change other bytes.');
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (document.encoding !== undefined && document.encoding !== (bom ? 'utf8bom' : 'utf8'))
    fail('source-encoding', 'The editor would save this DEF as ' + document.encoding + ', which does not match the file.');
  return bytes;
}

function liveContext(getContext) {
  const context = getContext();
  if (context && typeof context.then === 'function') fail('request-invalid', 'getContext must answer synchronously.');
  if (!context?.owner?.defPath) fail('no-owner', 'Choose the exact Character DEF first.');
  return context;
}

// Synchronous on purpose: the live context, the document and the files are all read with no await before the caller
// uses the result.
function buildProposal(vscode, document, defPath, { filename, getContext, change: request }) {
  const context = liveContext(getContext), owner = context.owner;
  if (path.resolve(owner.defPath) !== defPath) fail('owner-changed', 'The surface now shows another Character DEF. Review again.');
  if (context.archiveDirty) fail('archive-dirty', 'Save or revert the pending SFF edits first.');
  exactSource(defPath, document);
  const documents = [...(vscode.workspace.textDocuments || [])];
  const fresh = readOwner(filename, 'sff', defPath, { openDocuments: documents });
  if (!fresh || fresh.dirty || document.isDirty || document.isClosed || fresh.defHash !== owner.defHash)
    fail('owner-stale', 'The Character DEF does not own this SFF, changed, or has unsaved edits. Save it and refresh the owner.');
  const target = engineTargetFor(defPath);
  const engine = selectablePaletteEngine(target);
  if (engine.support === 'stable') fail('engine-stable-legacy', 'Selectable palette editing is unavailable on Stable 1.0.0.');
  if (!engine.pin) fail('engine-unverified', 'Selectable palette editing is unverified for this engine target.');

  const bytes = exactSource(defPath, document), text = document.getText();
  if (digest(bytes) !== fresh.defHash || bytes.toString('utf8').replace(/^\uFEFF/, '') !== text)
    fail('source-not-exact', 'The editor text is not exactly the saved DEF (changed or mixed line endings).');
  const parsed = parseDef(text, defPath);
  const files = sections(parsed, 'files');
  if (files.length !== 1 || parsed.sections.some(item => item.normalized.endsWith('.files')))
    fail('files-unresolved', 'The effective [Files] section is unresolved.');
  const archive = readArchive(filename, context.expectedArchiveHash);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const edits = [], changes = [];
  let act = null;
  const add = (sectionName, section, key, after) => {
    const edit = lineEdit(text, section, key, after, eol);
    if (!edit) return;
    edits.push(edit);
    changes.push({ section: sectionName, key, before: edit.before, after, beforeLine: edit.beforeLine, afterLine: edit.afterLine });
  };

  if ('defaults' in request) {
    const info = sections(parsed, 'info');
    if (info.length !== 1) fail('info-unresolved', 'Editing pal.defaults needs exactly one [Info] section.');
    if (info[0].entries.filter(item => item.normalized === 'pal.defaults').length > 1)
      fail('defaults-duplicate', 'pal.defaults is declared more than once. Fix it in the DEF editor first.');
    add('Info', info[0], 'pal.defaults', request.defaults && request.defaults.join(','));
  }
  if (request.assignment) {
    const { slot, value } = request.assignment, key = 'pal' + slot;
    if (files[0].entries.filter(item => item.normalized === key).length > 1)
      fail('assignment-duplicate', key + ' is declared more than once. Fix it in the DEF editor first.');
    let written = null;
    if (value?.kind === 'internal') {
      const problem = internalProblem(archive, value.group, value.number);
      if (problem) fail(problem, 'SFF ' + value.group + ',' + value.number + ' is not a usable palette in this archive (' + problem + ').');
      written = value.group + ',' + value.number;
    } else if (value) {
      act = actTarget(defPath, value.path, documents);
      written = value.path;
    }
    add('Files', files[0], key, written);
  }
  if (!edits.length) fail('no-change', 'The DEF already says this.');

  edits.sort((a, b) => a.start - b.start);
  if (edits.some((item, index) => index && item.start < edits[index - 1].end)) fail('edit-unsafe', 'The palette lines overlap.');
  let after = text;
  for (const item of [...edits].reverse()) after = after.slice(0, item.start) + item.text + after.slice(item.end);

  // Nothing but the reviewed keys may differ once the result is parsed again.
  const afterParsed = parseDef(after, defPath);
  const touched = new Set(changes.map(item => item.section.toLowerCase() + '/' + item.key));
  const rest = document_ => JSON.stringify(document_.sections.map(section => [section.normalized,
    section.entries.filter(item => !touched.has(section.normalized + '/' + item.normalized)).map(item => [item.normalized, item.value])]));
  const effective = (document_, item) => sections(document_, item.section)[0].entries.filter(line => line.normalized === item.key).map(line => unquote(line.value).trim());
  if (rest(afterParsed) !== rest(parsed) || changes.some(item => JSON.stringify(effective(afterParsed, item)) !== JSON.stringify(item.after === null ? [] : [item.after])))
    fail('edit-unsafe', 'The edit would change more than the reviewed lines.');

  const warnings = [], bindings = [], afterFiles = sections(afterParsed, 'files')[0];
  if (request.assignment && !request.assignment.value) {
    const slot = request.assignment.slot;
    const state = slotState(defPath, afterFiles, archive, slot);
    if (state.binding) bindings.push(state.binding);
    if (state.problem)
      warnings.push('Removing pal' + slot + ' restores SFF 1,' + slot + ', which is not usable in this archive.');
  }
  for (const slot of request.defaults || []) {
    const { problem, binding } = slotState(defPath, afterFiles, archive, slot);
    if (binding) bindings.push(binding);
    if (problem) warnings.push('pal.defaults lists pal' + slot + ', whose mapping is not usable (' + problem + ').');
  }

  const start = edits[0].start, end = Math.max(...edits.map(item => item.end));
  const replacement = after.slice(start, after.length - (text.length - end));
  const operation = Object.freeze({
    schema: writer.SCHEMA, version: 1, sourcePath: path.normalize(document.fileName), sourceWasOpen: true, sourceWasDirty: false,
    documentVersion: document.version, beforeHash: writer.hash(text), afterHash: writer.hash(after), start, end,
    before: text.slice(start, end), replacement, policy: start === end ? 'insert' : replacement === '' ? 'remove' : 'replace'
  });
  writer.validateOperation(operation);
  const fingerprint = digest(JSON.stringify([request, defPath, fresh.defHash, identity(filename), context.expectedArchiveHash, target, act, bindings, warnings, operation]));
  return Object.freeze({ fingerprint, defPath, filename, engine, request, changes, warnings, beforeText: text, afterText: after, operation, document });
}

const openDef = (vscode, defPath) => vscode.workspace.openTextDocument(vscode.Uri.file(defPath));

async function planSelectablePaletteAssignment(vscode, { filename, getContext, change }) {
  const request = checkedChange(change);
  const defPath = path.resolve(liveContext(getContext).owner.defPath);
  const document = await openDef(vscode, defPath);
  return buildProposal(vscode, document, defPath, { filename, getContext, change: request });
}

function describeProposal(proposal) {
  const lines = ['Character DEF: ' + proposal.defPath, 'SFF: ' + path.resolve(proposal.filename), ''];
  for (const item of proposal.changes) {
    lines.push('[' + item.section + ']');
    if (item.beforeLine !== null) lines.push('- ' + item.beforeLine);
    if (item.afterLine !== null) lines.push('+ ' + item.afterLine);
  }
  if (proposal.warnings.length) lines.push('', ...proposal.warnings);
  lines.push('', 'Apply edits the DEF in the editor. This review does not save it, but VS Code Auto Save or a later Save writes it to disk.',
    'Undo reverts the edit; save again if it was already saved. The SFF is not changed.');
  return lines.join('\n');
}

const summary = proposal => Object.freeze({ defPath: proposal.defPath, changes: proposal.changes, warnings: proposal.warnings, saved: false });

// getContext() must return { owner: { defPath, defHash }, expectedArchiveHash, archiveDirty } for the surface as it is
// now. It is read again after the review. confirm(proposal) may replace the built-in modal and must resolve true to apply.
async function reviewSelectablePaletteAssignment(vscode, { filename, getContext, change, confirm }) {
  const request = checkedChange(change);
  const key = identity(getContext()?.owner?.defPath || '');
  if (running.has(key)) fail('busy', 'A palette assignment review is already open for this DEF.');
  running.add(key);
  try {
    const input = { filename, getContext, change: request };
    const reviewed = await planSelectablePaletteAssignment(vscode, input);
    const accepted = confirm ? await confirm(reviewed) === true :
      await vscode.window.showWarningMessage('Review the palette assignment change for ' + path.basename(reviewed.defPath),
        { modal: true, detail: describeProposal(reviewed) }, APPLY) === APPLY;
    if (!accepted) return Object.freeze({ status: 'cancelled', ...summary(reviewed) });
    const document = await openDef(vscode, reviewed.defPath);
    // No await from here to the writer's applyEdit: what is validated is what is edited.
    const current = buildProposal(vscode, document, reviewed.defPath, input);
    if (current.fingerprint !== reviewed.fingerprint || current.document !== reviewed.document)
      fail('review-stale', 'The owner, DEF, archive, ACT file or engine target changed after review. Review it again.');
    await writer.applyReviewedWorkspacePatch(current.document, current.operation, vscode);
    return Object.freeze({ status: 'applied', ...summary(current) });
  } finally { running.delete(key); }
}

module.exports = { APPLY, actPathAllowed, planSelectablePaletteAssignment, reviewSelectablePaletteAssignment, describeProposal, lineSpans };
