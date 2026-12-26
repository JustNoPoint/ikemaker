'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const { parseDef, sections, entry, unquote } = require('./def_model');
const { assignedPath, parseInternalPaletteKey, selectablePaletteEngine, SELECTABLE_PALETTE_PINS } = require('./character_dependency_model');
const { readOwner } = require('./viewer_character_owner_choice');
const { parseSffBuffer, paletteRgba } = require('./sff_reader');

const MESSAGE = 'inspectSelectablePalette';

function engineTargetFor(defPath) {
  const metadata = require('./metadata_registry'), registry = metadata.find(defPath);
  if (!registry) return require('./engine_registry_model').normalizeTarget(null);
  const loaded = metadata.read(registry);
  return loaded.issues.some(issue => issue.level === 'error') ? null :
    require('./project_context_model').contextFor(defPath, loaded.root, loaded.registry).engineTarget;
}

// pal.defaults is what the DEF declares. It is reported as is and never changes what a slot maps to.
function declaredDefaults(document) {
  const info = sections(document, 'info');
  const found = info.length === 1 && entry(info[0], 'pal.defaults');
  if (!found) return { declared: false, raw: '', slots: null };
  const raw = unquote(found.value).trim(), parts = raw.split(',').map(item => item.trim());
  return { declared: true, raw, slots: parts.every(item => /^[0-9]+$/.test(item)) ? parts.map(Number) : null };
}

// The palette rows an SFF v2 palette passes through to reach its own colors.
function linkProof(archive, index) {
  const linkChain = [];
  let at = index;
  while (archive.palettes[at] && !linkChain.includes(at)) {
    linkChain.push(at);
    if (archive.palettes[at].dataSize !== 0) return { index, linkChain, dataIndex: at };
    at = archive.palettes[at].link;
  }
  return { index, linkChain, dataIndex: null };
}

// Read-only. Reports the saved assignment and its proof; it does not decode ACT files or guess an engine fallback.
function resolveModel({ filename, owner, documents, expectedArchiveHash, slot }) {
  const model = { slot, status: 'refused', reason: null, source: null, owner: null, engine: null, defaults: null,
    value: null, declarations: [], requested: null, physical: null, candidates: [], act: null };
  const done = (status, reason = null) => Object.assign(model, { status, reason });
  if (!Number.isInteger(slot) || slot < 1 || slot > 65535) return done('refused', 'slot-invalid');
  if (!owner) return done('refused', 'no-owner');
  const defPath = owner.defPath;
  model.owner = { defPath, defHash: owner.defHash };
  const fresh = readOwner(filename, 'sff', defPath, { openDocuments: documents });
  if (!fresh || fresh.dirty || fresh.defHash !== owner.defHash) return done('refused', 'owner-stale');
  const target = engineTargetFor(defPath);
  const { support, pin } = selectablePaletteEngine(target);
  if (support === 'stable') return done('refused', 'engine-stable-legacy');
  if (!pin) return done('refused', 'engine-unverified');
  model.engine = { channel: target.channel, commit: target.commit, pin };
  const bytes = fs.readFileSync(defPath);
  if (hash(bytes) !== fresh.defHash) return done('refused', 'def-changed');
  const document = parseDef(bytes.toString('utf8'), defPath);
  const files = sections(document, 'files');
  if (files.length !== 1 || document.sections.some(item => item.normalized.endsWith('.files')))
    return done('unavailable', 'files-unresolved');
  model.defaults = declaredDefaults(document);
  // Which of several palN lines would apply is not established, so none of them is offered as the mapping.
  const lines = files[0].entries.filter(item => item.normalized === 'pal' + slot);
  model.declarations = lines.map(item => unquote(item.value).trim());
  if (lines.length > 1) return done('ambiguous', 'assignment-duplicate');
  const declared = lines[0];
  const value = declared && unquote(declared.value).trim();
  const key = declared ? parseInternalPaletteKey(value) : { group: 1, index: slot };
  model.value = declared ? value : null;
  const buffer = fs.readFileSync(filename);
  if (hash(buffer) !== expectedArchiveHash) return done('refused', 'archive-changed');

  if (!key) {
    if (!value || /[\0\r\n]/.test(value) || (value.includes(',') && !/\.act$/i.test(value)))
      return done('unavailable', 'assignment-unrecognized');
    const act = assignedPath(defPath, value, declared.key);
    model.source = 'act';
    model.act = { value, path: act || null, present: false, decoded: false };
    try {
      if (fs.statSync(act).isFile()) {
        fs.accessSync(act, fs.constants.R_OK);
        model.act.present = true;
        return done('resolved');
      }
    } catch { /* No readable ACT at this path. */ }
    return done('unavailable', 'act-missing');
  }

  model.source = declared ? 'declared-internal' : 'implicit-conventional';
  model.requested = { group: key.group, number: key.index };
  const archive = parseSffBuffer(buffer, filename);
  if (archive.header.version[0] !== 2) return done('unavailable', 'archive-not-v2');
  model.candidates = archive.palettes.filter(item => item.group === key.group && item.number === key.index).map(item => item.index);
  if (!model.candidates.length) return done('unavailable', 'mapping-missing');
  if (model.candidates.length > 1) return done('ambiguous', 'mapping-duplicate');
  model.physical = linkProof(archive, model.candidates[0]);
  try {
    if (paletteRgba(archive, model.physical.index)) return done('resolved');
  } catch { /* Keep a broken link unavailable. */ }
  model.physical.dataIndex = null;
  return done('unavailable', 'palette-data-unavailable');
}

function describe(model) {
  if (model.reason === 'slot-invalid') return 'Enter a PalNo from 1 to 65535.';
  if (model.reason === 'no-owner') return 'Choose the exact Character DEF to inspect its PalNo assignments.';
  const label = path.basename(model.owner.defPath) + ' · pal' + model.slot + ': ';
  const mapping = model.requested && 'SFF ' + model.requested.group + ',' + model.requested.number +
    (model.source === 'declared-internal' ? ' (assigned)' : ' (default)');
  if (model.status === 'resolved') return label + (model.source === 'act' ? 'ACT ' + model.value : mapping);
  return label + {
    'owner-stale': 'Character DEF has changed or has unsaved edits. Save it and refresh the owner.',
    'engine-stable-legacy': 'Nightly selectable palette lookup is unavailable on Stable 1.0.0.',
    'engine-unverified': 'Selectable palette lookup is unverified for this engine target.',
    'def-changed': 'Character DEF changed. Refresh the owner.',
    'files-unresolved': 'The effective [Files] section is unresolved.',
    'assignment-duplicate': 'declared more than once in [Files]; the assignment is ambiguous.',
    'assignment-unrecognized': 'The explicit palette assignment is unrecognized.',
    'act-missing': 'ACT unavailable at the assigned path (' + model.value + ')',
    'archive-changed': 'SFF changed on disk. Refresh the workspace to inspect this archive.',
    'archive-not-v2': 'Internal selectable lookup requires an SFF v2 archive.',
    'mapping-missing': mapping + ' unavailable in the archive.',
    'mapping-duplicate': mapping + ' · duplicate identifier; physical row is unresolved.',
    'palette-data-unavailable': mapping + ' · palette data unavailable.'
  }[model.reason];
}

function inspect(message, context) {
  if (!Number.isSafeInteger(message.requestId) || !Number.isInteger(message.slot) || message.slot < 1 || message.slot > 65535) return;
  let text;
  try { text = describe(resolveModel({ ...context, slot: message.slot })); }
  catch { text = 'Selectable PalNo data is unavailable. Verify the exact DEF and archive.'; }
  return { type: MESSAGE, binding: message.binding, requestId: message.requestId, text };
}

function markup() {
  return '<details id="selectablePalette" class="muted"><summary>Selectable PalNo</summary>' +
    '<div class="actions"><label>PalNo <input type="number" min="1" max="65535" step="1" value="1" style="width:7ch" title="Inspect the saved assignment. The engine PaletteMax setting controls the selectable range."></label> ' +
    '<button type="button">Look up</button></div><p role="status" style="overflow-wrap:anywhere"></p></details>';
}

function mount(host, vscode, binding, messageType) {
  const input = host.querySelector('input'), status = host.querySelector('[role="status"]');
  let requestId = 0;
  function request() {
    const slot = input.valueAsNumber;
    requestId++;
    if (!input.validity.valid || !Number.isInteger(slot)) {
      status.textContent = 'Enter a positive whole PalNo.';
      return;
    }
    status.textContent = '';
    vscode.postMessage({ type: messageType, binding, requestId, slot });
  }
  host.querySelector('button').onclick = request;
  input.oninput = () => { requestId++; status.textContent = ''; };
  input.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    request();
  };
  host.addEventListener('toggle', () => { if (host.open) request(); });
  addEventListener('message', event => {
    const data = event.data;
    if (data?.type === messageType && data.binding === binding && data.requestId === requestId)
      status.textContent = data.text;
    if (data?.type === 'selectablePaletteOwnerChanged') {
      requestId++;
      status.textContent = '';
      if (host.open) request();
    }
  });
  return host;
}

function client(binding) {
  return `(${mount.toString()})(document.getElementById('selectablePalette'),vscode,${binding},${JSON.stringify(MESSAGE)})`;
}

module.exports = { MESSAGE, NIGHTLY_PINS: SELECTABLE_PALETTE_PINS, markup, client, inspect, resolveModel, describe, engineTargetFor };
