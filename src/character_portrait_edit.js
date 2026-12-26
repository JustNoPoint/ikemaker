'use strict';

// Reviewed edit of one Character DEF's portrait overrides and [Info] portraitscale. It never writes a file: an accepted
// review becomes one editor edit (one Undo) through the reviewed workspace patch writer. It does not save; VS Code Auto
// Save may. The SFF and AIR are only read.

const fs = require('node:fs');
const path = require('node:path');
const { hash: digest } = require('./mutation_safety');
const { parseDef } = require('./def_model');
const { readOwner, identity } = require('./viewer_character_owner_choice');
const { parseSffBuffer } = require('./sff_reader');
const { parseAir } = require('./air_preview_model');
const { engineTargetFor } = require('./selectable_palette');
const { lineSpans } = require('./selectable_palette_assignment');
const { PORTRAIT_ROLES, buildPortraitCatalog, engineEntries } = require('./character_portrait_catalog');
const writer = require('./reviewed_workspace_patch_writer');

const PREFIX = 'character-portrait-edit:';
const APPLY = 'Apply Reviewed Change';
const FIELDS = ['anim', 'spr', 'offset', 'scale'];
const SECTIONS = { select: 'Select Screen', vs: 'VS Screen', victory: 'Victory Screen', hiscore: 'Hiscore Info', lifebar: 'Lifebar', info: 'Info' };
const DUPLICATE = 'An earlier section already fills this slot.';
const running = new Set();

function fail(code, message) { const error = new Error(message); error.code = PREFIX + code; throw error; }
const whole = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
// A float32 the engine can hold: finite, and not silently flattened to zero.
const float32 = value => typeof value === 'number' && Number.isFinite(value) && Number.isFinite(Math.fround(value)) && (value === 0 || Math.fround(value) !== 0);
const pair = (value, ok) => Array.isArray(value) && value.length === 2 && ok(value[0], 0) && ok(value[1], 1);
const VALID = {
  anim: value => whole(value, 0x7fffffff),
  spr: value => pair(value, (part, index) => whole(part, index ? 0xffff : 0xfffe)),
  offset: value => pair(value, float32),
  scale: value => pair(value, float32)
};

// Returns a private copy of the request, built only from checked numbers, so nothing the caller sends is written as text.
function checkedChange(change) {
  const result = { fields: [] }, seen = new Set();
  if (change?.fields !== undefined && !Array.isArray(change.fields)) fail('request-invalid', 'fields must be a list.');
  for (const item of change?.fields || []) {
    const definition = PORTRAIT_ROLES.find(entry => entry.role === item?.role);
    if (!definition) fail('role-invalid', 'Choose one of the supported portrait roles.');
    if (!FIELDS.includes(item.field) || item.field === 'anim' && !definition.readsAnim)
      fail('field-unsupported', 'The engine does not read this value for ' + definition.role + '.');
    if (item.value !== null && !VALID[item.field](item.value)) fail('value-invalid', 'That is not a usable ' + item.field + ' value.');
    if (seen.has(definition.role + ' ' + item.field)) fail('request-invalid', 'Each value can be changed once per review.');
    seen.add(definition.role + ' ' + item.field);
    result.fields.push({ role: definition.role, field: item.field, value: Array.isArray(item.value) ? [item.value[0], item.value[1]] : item.value });
  }
  if (change?.portraitScale !== undefined) {
    const value = change.portraitScale;
    if (value !== null && !float32(value)) fail('value-invalid', 'portraitscale takes a finite 32-bit number.');
    result.portraitScale = value;
  }
  if (!result.fields.length && !('portraitScale' in result)) fail('request-invalid', 'There is no portrait change to review.');
  return result;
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

const unsaved = (documents, filename) => documents.some(item => !item.isClosed && item.isDirty && identity(item.fileName) === identity(filename));

// The SFF, and the AIR when the DEF assigns one, as the surface last saw them.
function assets(filename, fresh, context, documents) {
  if (context.archiveDirty || unsaved(documents, filename)) fail('archive-dirty', 'Save or revert the pending SFF edits first.');
  const buffer = fs.readFileSync(filename);
  if (digest(buffer) !== context.expectedArchiveHash) fail('archive-changed', 'The SFF changed on disk. Refresh the workspace and review again.');
  const result = { archive: parseSffBuffer(buffer, filename), airPath: fresh.airPath, airHash: '', actions: null };
  if (!fresh.airPath) return result;
  if (context.airDirty || unsaved(documents, fresh.airPath)) fail('air-dirty', 'Save or revert the pending AIR edits first.');
  const air = fs.readFileSync(fresh.airPath);
  result.airHash = digest(air);
  if (result.airHash !== context.expectedAirHash) fail('air-changed', 'The AIR changed on disk. Refresh the workspace and review again.');
  result.actions = new Set(parseAir(air.toString('utf8')).map(action => action.number));
  return result;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const written = value => Array.isArray(value) ? value.join(',') : String(value);

// The same digits without an exponent, because the engine's ReadF32 does not read every exponent form.
function decimal(value) {
  const text = String(value), parts = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!parts) return text;
  const [, sign, head, tail = '', exponent] = parts, digits = head + tail, point = 1 + Number(exponent);
  return sign + (point <= 0 ? '0.' + '0'.repeat(-point) + digits : digits.padEnd(point, '0'));
}

// Everything the catalog says about the portrait values, for comparing before and after.
function snapshot(catalog, targets) {
  const values = [];
  for (const entry of catalog.roles) for (const field of FIELDS) {
    const item = entry.fields[field];
    if (item.status !== 'absent' && !targets.has(entry.role + ' ' + field)) values.push([entry.role, entry.language, field, item.status, item.raw]);
  }
  if (!targets.has('portraitscale')) values.push(['portraitscale', catalog.portraitScale.status, catalog.portraitScale.raw]);
  return JSON.stringify([values, catalog.unrecognized.map(item => [item.key, item.value])]);
}

// Every section's entries in the engine's reading.
const rest = document => document.sections.filter(section => section.name).map(section =>
  [...engineEntries(document, section)].map(([key, lines]) => [key, lines.map(line => line.raw)]));

// Synchronous on purpose: the live context, the document and the files are all read with no await before the caller
// uses the result.
function buildProposal(vscode, document, defPath, { filename, getContext, change: request }) {
  const context = liveContext(getContext), owner = context.owner;
  if (path.resolve(owner.defPath) !== defPath) fail('owner-changed', 'The surface now shows another Character DEF. Review again.');
  exactSource(defPath, document);
  const documents = [...(vscode.workspace.textDocuments || [])];
  const fresh = readOwner(filename, 'sff', defPath, { openDocuments: documents });
  if (!fresh || fresh.dirty || document.isDirty || document.isClosed || fresh.defHash !== owner.defHash)
    fail('owner-stale', 'The Character DEF does not own this SFF, changed, or has unsaved edits. Save it and refresh the owner.');
  const bytes = exactSource(defPath, document), text = document.getText();
  if (digest(bytes) !== fresh.defHash || bytes.toString('utf8').replace(/^\uFEFF/, '') !== text)
    fail('source-not-exact', 'The editor text is not exactly the saved DEF (changed or mixed line endings).');

  const language = String(context.language || ''), engineTarget = engineTargetFor(defPath);
  const options = { filename: defPath, engineTarget, language };
  const catalog = buildPortraitCatalog(text, options);
  if (catalog.support === 'unverified') fail('engine-unverified', 'Portrait editing is unverified for this engine target.');
  if (catalog.support !== 'nightly' && request.fields.length)
    fail('engine-stable-legacy', 'Stable 1.0.0 has no portrait overrides. Only portraitscale can be changed.');
  const { archive, airPath, airHash, actions } = assets(filename, fresh, context, documents);

  const source = parseDef(text, defPath), spans = lineSpans(text), eol = text.includes('\r\n') ? '\r\n' : '\n';
  const changes = [], edits = [], inserts = new Map(), appended = new Map(), warnings = new Set(), targets = new Set();

  // The section the engine reads for one family, or null when there is none yet.
  function sectionFor(family) {
    const picked = family === 'info' ? catalog.info : catalog.families.find(item => item.family === family);
    // Stable reports the override families as not read; only [Info] is ever edited there.
    if (picked.status === 'language-dependent') fail('language-dependent', 'This DEF has localized [' + SECTIONS[family] + '] sections. The engine language is needed to pick one.');
    if (!picked.section) return null;
    if (picked.ignoredSections.some(item => item.reason === DUPLICATE && item.language === picked.section.language))
      fail('section-duplicate', '[' + picked.section.name + '] appears more than once. Fix it in the DEF editor first.');
    return { name: picked.section.name, at: picked.section.line - 1 };
  }

  // One key of one family: replace its value, add it, or remove it while keeping any comment.
  function apply(family, role, key, value, current) {
    const section = sectionFor(family);
    const found = section && engineEntries(source, { line: section.at }).get(key);
    if (found?.length > 1) fail('key-duplicate', key + ' is declared more than once. Fix it in the DEF editor first.');
    if (current && !current.editSafe)
      fail('field-unsafe', key + ' is written in a way this tool cannot rewrite without losing something. Fix it in the DEF editor first.');
    const before = found ? found[0].raw : null;
    if (value === null ? !found : current?.value !== null && same(current?.value, value)) return;
    const change = { section: section ? section.name : SECTIONS[family], newSection: !section, key, role, before,
      after: value === null ? null : key === 'portraitscale' ? decimal(value) : written(value), beforeLine: null, afterLine: null };
    changes.push(change);
    if (found) {
      const line = found[0].line - 1, raw = source.lines[line], span = spans[line], cut = raw.indexOf(';');
      const code = cut < 0 ? raw : raw.slice(0, cut), comment = raw.slice(code.length);
      change.beforeLine = raw;
      if (value === null) {
        if (comment) {
          change.afterLine = /^[\t ]*/.exec(raw)[0] + comment;
          edits.push({ start: span.start, end: span.end, text: change.afterLine });
        } else edits.push({ start: span.next === span.end && line > 0 ? spans[line - 1].end : span.start, end: span.next, text: '' });
        return;
      }
      const equals = code.indexOf('='), tail = code.slice(equals + 1), old = tail.trim();
      const from = equals + 1 + (old ? tail.length - tail.trimStart().length : 0);
      const after = old ? change.after : ' ' + change.after;
      change.afterLine = raw.slice(0, from) + after + raw.slice(from + old.length);
      edits.push({ start: span.start + from, end: span.start + from + old.length, text: after });
      return;
    }
    change.afterLine = key + ' = ' + change.after;
    if (!section) {
      if (!appended.has(family)) appended.set(family, []);
      appended.get(family).push(change.afterLine);
      return;
    }
    const entries = [...engineEntries(source, { line: section.at }).values()].flat();
    const last = entries.reduce((line, item) => Math.max(line, item.line - 1), section.at);
    const indent = last > section.at ? /^[\t ]*/.exec(source.lines[last])[0] : '';
    change.afterLine = indent + change.afterLine;
    if (!inserts.has(last)) inserts.set(last, []);
    inserts.get(last).push(change.afterLine);
  }

  if ('portraitScale' in request) {
    const scale = catalog.portraitScale;
    targets.add('portraitscale');
    apply('info', null, 'portraitscale', request.portraitScale, { editSafe: scale.editSafe, value: scale.status === 'declared' ? scale.value : null });
    if (changes.length && request.portraitScale === 0) warnings.add('A portraitscale of 0 can make the portraits invisible.');
    if (changes.length && request.portraitScale < 0) warnings.add('A negative portraitscale can mirror the portraits.');
  }
  for (const { role, field, value } of request.fields) {
    const definition = PORTRAIT_ROLES.find(item => item.role === role);
    const section = sectionFor(definition.family);
    const entry = section && catalog.roles.find(item => item.role === role && item.sectionLine === section.at + 1);
    targets.add(role + ' ' + field);
    if (field === 'anim' && value !== null && !actions) fail('air-missing', 'The DEF has no readable AIR for an animation.');
    const count = changes.length;
    apply(definition.family, role, definition.keyPrefix + '.' + field, value, entry?.fields[field]);
    // A value that already stands needs no warning.
    if (changes.length === count) continue;
    if (value === null) warnings.add('Removing ' + definition.keyPrefix + '.' + field + ' restores the screenpack or fight screen default for ' + role + '.');
    else if (field === 'spr' && !archive.sprites.some(item => item.group === value[0] && item.number === value[1]))
      warnings.add('The SFF has no sprite ' + value.join(',') + ', so the engine falls back.');
    else if (field === 'anim' && !actions.has(value)) warnings.add('The AIR has no action ' + value + ', so the engine falls back.');
  }
  if (!changes.length) fail('no-change', 'The DEF already says this.');
  if (!catalog.consumersVerified && request.fields.length)
    warnings.add('How these values are used at runtime is verified only for f39d863.');

  for (const [line, lines] of inserts) {
    const span = spans[line], ended = span.next > span.end;
    edits.push({ start: span.next, end: span.next, text: ended ? lines.join(eol) + eol : eol + lines.join(eol) });
  }
  if (appended.size) {
    const blocks = [...appended].map(([family, lines]) => ['[' + SECTIONS[family] + ']', ...lines].join(eol)).join(eol + eol);
    const ended = /\n$/.test(text);
    edits.push({ start: text.length, end: text.length, text: !text ? blocks : ended ? eol + blocks + eol : eol + eol + blocks });
  }
  // Insertions come before a replacement that starts at the same place.
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  if (edits.some((item, index) => index && item.start < edits[index - 1].end)) fail('edit-unsafe', 'The portrait lines overlap.');
  let after = text;
  for (const item of [...edits].reverse()) after = after.slice(0, item.start) + item.text + after.slice(item.end);

  // Read the result back: only the reviewed values may differ, and each must read as requested.
  const result = buildPortraitCatalog(after, options);
  const readsAs = (status, got, value) => value === null ? status === 'absent' || status === 'default' : (status === 'valid' || status === 'declared') && same(got, value);
  let exact = snapshot(result, targets) === snapshot(catalog, targets);
  // Section by section, nothing but the reviewed keys may differ; appended sections hold only reviewed keys.
  const reviewedKeys = new Set(changes.map(item => item.key));
  const others = document_ => rest(document_).map(entries => entries.filter(([key]) => !reviewedKeys.has(key)));
  const oldSections = others(source), newSections = others(parseDef(after, defPath));
  exact &&= same(newSections.slice(0, oldSections.length), oldSections) && newSections.slice(oldSections.length).every(entries => !entries.length);
  for (const { role, field, value } of request.fields) {
    const chosen = result.roles.find(item => item.role === role);
    exact &&= chosen ? readsAs(chosen.fields[field].status, chosen.fields[field].value, value) : value === null;
  }
  if ('portraitScale' in request) exact &&= readsAs(result.portraitScale.status, result.portraitScale.value, request.portraitScale);
  if (!exact) fail('edit-unsafe', 'The edit would change more than the reviewed values.');

  const start = edits[0].start, end = Math.max(...edits.map(item => item.end));
  const replacement = after.slice(start, after.length - (text.length - end));
  const operation = Object.freeze({
    schema: writer.SCHEMA, version: 1, sourcePath: path.normalize(document.fileName), sourceWasOpen: true, sourceWasDirty: false,
    documentVersion: document.version, beforeHash: writer.hash(text), afterHash: writer.hash(after), start, end,
    before: text.slice(start, end), replacement, policy: start === end ? 'insert' : replacement === '' ? 'remove' : 'replace'
  });
  writer.validateOperation(operation);
  const list = Object.freeze([...warnings]);
  const fingerprint = digest(JSON.stringify([request, defPath, fresh.defHash, identity(filename), context.expectedArchiveHash,
    airPath && identity(airPath), airHash, language, engineTarget, list, operation]));
  return Object.freeze({ fingerprint, defPath, filename, airPath, language, changes: Object.freeze(changes.map(Object.freeze)), warnings: list,
    beforeText: text, afterText: after, operation, document });
}

const openDef = (vscode, defPath) => vscode.workspace.openTextDocument(vscode.Uri.file(defPath));

async function planCharacterPortraitEdit(vscode, { filename, getContext, change }) {
  const request = checkedChange(change);
  const defPath = path.resolve(liveContext(getContext).owner.defPath);
  const document = await openDef(vscode, defPath);
  return buildProposal(vscode, document, defPath, { filename, getContext, change: request });
}

function describeProposal(proposal) {
  const lines = ['Character DEF: ' + proposal.defPath, 'SFF: ' + path.resolve(proposal.filename), 'AIR: ' + (proposal.airPath || 'none assigned')];
  if (proposal.language) lines.push('Engine language: ' + proposal.language);
  let section = null;
  for (const item of proposal.changes) {
    if (item.section !== section) lines.push('', '[' + item.section + ']' + (item.newSection ? ' (new section)' : ''));
    section = item.section;
    if (item.beforeLine !== null) lines.push('- ' + item.beforeLine);
    if (item.afterLine !== null) lines.push('+ ' + item.afterLine);
  }
  if (proposal.warnings.length) lines.push('', ...proposal.warnings);
  lines.push('', 'Apply edits the DEF in the editor. This review does not save it, but VS Code Auto Save or a later Save writes it to disk.',
    'Undo reverts the edit; save again if it was already saved. The SFF and AIR are not changed.');
  return lines.join('\n');
}

const summary = proposal => Object.freeze({ defPath: proposal.defPath, changes: proposal.changes, warnings: proposal.warnings, saved: false });

// getContext() must return { owner: { defPath, defHash }, expectedArchiveHash, archiveDirty, expectedAirHash, airDirty,
// language } for the surface as it is now. It is read again after the review. confirm(proposal) may replace the built-in
// modal and must resolve true to apply.
async function reviewCharacterPortraitEdit(vscode, { filename, getContext, change, confirm }) {
  const request = checkedChange(change);
  const key = identity(getContext()?.owner?.defPath || '');
  if (running.has(key)) fail('busy', 'A portrait review is already open for this DEF.');
  running.add(key);
  try {
    const input = { filename, getContext, change: request };
    const reviewed = await planCharacterPortraitEdit(vscode, input);
    const accepted = confirm ? await confirm(reviewed) === true :
      await vscode.window.showWarningMessage('Review the portrait change for ' + path.basename(reviewed.defPath),
        { modal: true, detail: describeProposal(reviewed) }, APPLY) === APPLY;
    if (!accepted) return Object.freeze({ status: 'cancelled', ...summary(reviewed) });
    const document = await openDef(vscode, reviewed.defPath);
    // No await from here to the writer's applyEdit: what is validated is what is edited.
    const current = buildProposal(vscode, document, reviewed.defPath, input);
    if (current.fingerprint !== reviewed.fingerprint || current.document !== reviewed.document)
      fail('review-stale', 'The owner, DEF, SFF, AIR, language or engine target changed after review. Review it again.');
    await writer.applyReviewedWorkspacePatch(current.document, current.operation, vscode);
    return Object.freeze({ status: 'applied', ...summary(current) });
  } finally { running.delete(key); }
}

module.exports = { APPLY, planCharacterPortraitEdit, reviewCharacterPortraitEdit, describeProposal };
