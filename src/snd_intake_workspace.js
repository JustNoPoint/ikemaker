'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const soundBuild = require('./sound_build');
const intake = require('./snd_intake_model');
const drop = require('./desktop_drop_intake_contract');
const hostDrop = require('./desktop_drop_host_evidence');
const { wavInfo } = require('./snd_reader');
const { transactionalWriteSet } = require('./mutation_safety');

let generation = 0;

function digest(buffer) { return crypto.createHash('sha256').update(buffer).digest('hex'); }
function nonce() { return crypto.randomBytes(18).toString('hex'); }
function cleanBasename(filename) {
  const stem = path.basename(filename, path.extname(filename)).normalize('NFC').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return `${stem || 'sound'}.wav`;
}
function validateSndMakerWavBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.readUInt32LE(4) + 8 !== bytes.length) return { valid: false, reason: 'wav-structure-invalid' };
  const info = wavInfo(bytes);
  if (!info.valid || info.dataOffset === null || info.dataSize < 1) return { valid: false, reason: 'wav-structure-invalid' };
  const expectedBlockAlign = info.channels * info.bitsPerSample / 8;
  if (info.format !== 1 || ![8, 16].includes(info.bitsPerSample) || ![1, 2].includes(info.channels) || !Number.isSafeInteger(info.sampleRate) || info.sampleRate < 1 || info.blockAlign !== expectedBlockAlign || info.byteRate !== info.sampleRate * info.blockAlign || info.dataSize % info.blockAlign !== 0 || info.dataOffset + info.dataSize > bytes.length) return { valid: false, reason: 'wav-format-not-supported-by-sndmaker' };
  return { valid: true, format: info.format, channels: info.channels, sampleRate: info.sampleRate, bitsPerSample: info.bitsPerSample, dataSize: info.dataSize };
}
function inspectSndMakerWav(filename, format, io = fs) {
  if (String(format).toLowerCase() !== 'wav') return { valid: false, reason: 'unsupported-format-for-surface' };
  return validateSndMakerWavBytes(io.readFileSync(filename));
}
function wavEvidence(filename, ordinal, session, io = fs, remainingBytes = session.limits.maxAggregateBytes) {
  const requested = path.resolve(filename).normalize('NFC'), canonical = (io.realpathSync.native ? io.realpathSync.native(requested) : io.realpathSync(requested)).normalize('NFC'), stat = io.statSync(canonical);
  if (!stat.isFile()) return { kind: 'file', path: canonical, canonicalPathEvidence: canonical, byteLength: 0, byteHash: '', headerBytes: Buffer.alloc(0) };
  if (path.extname(canonical).toLowerCase() !== '.wav' || stat.size > session.limits.maxFileBytes || stat.size > remainingBytes) return { kind: 'file', path: canonical, canonicalPathEvidence: canonical, byteLength: stat.size, byteHash: '', headerBytes: Buffer.alloc(0) };
  const bytes = io.readFileSync(canonical);
  return { kind: 'file', path: canonical, canonicalPathEvidence: canonical, byteLength: bytes.length, byteHash: digest(bytes), headerBytes: bytes.subarray(0, session.limits.maxHeaderBytes), soundEvidence: validateSndMakerWavBytes(bytes), sourceOrdinal: ordinal };
}
function admitWavPaths(paths, options = {}) {
  const currentSession = options.session || drop.createDropSession({ surface: drop.SURFACES.SND, generation: options.generation ?? ++generation, sessionNonce: options.sessionNonce || nonce(), limits: options.limits });
  let remaining = currentSession.limits.maxAggregateBytes;
  const items = (paths || []).slice(0, currentSession.limits.maxItems + 1).map((filename, ordinal) => {
    if (ordinal >= currentSession.limits.maxItems) return { kind: 'file', path: String(filename), canonicalPathEvidence: String(filename), byteLength: 0, byteHash: '', headerBytes: Buffer.alloc(0) };
    const item = wavEvidence(filename, ordinal, currentSession, options.fs || fs, remaining);
    if (/^[a-f0-9]{64}$/.test(item.byteHash)) remaining -= item.byteLength;
    return item;
  });
  const admission = drop.admitDesktopDrop({ session: currentSession, currentSession, items });
  return { session: currentSession, admission };
}
function stageBatch({ manifestPath, paths, destinationHint, session, generation: requestedGeneration, sessionNonce, limits, fs: io = fs } = {}) {
  const absoluteManifest = path.resolve(manifestPath || '');
  if (path.extname(absoluteManifest).toLowerCase() === '.snd') throw new Error('A SndMaker text manifest is required; batch intake never writes an SND archive.');
  const manifestBytes = io.readFileSync(absoluteManifest), manifest = soundBuild.parse(manifestBytes.toString('utf8'));
  const admitted = admitWavPaths(paths, { session, generation: requestedGeneration, sessionNonce, limits, fs: io });
  if (!admitted.admission.candidate) throw new Error('No supported WAV source passed intake validation.');
  const draft = intake.createDraft({ manifest, manifestPath: absoluteManifest, candidate: admitted.admission.candidate, targetFingerprint: intake.manifestFingerprint(manifest), destinationHint });
  return Object.freeze({ manifestPath: absoluteManifest, manifestBytes, manifestHash: digest(manifestBytes), manifest, session: admitted.session, admission: admitted.admission, candidate: admitted.admission.candidate, draft });
}
function stageAdmittedBatch({manifestPath, admission, destinationHint, session, fs:io=fs, seed:initial}={}) {
  const absoluteManifest = path.resolve(manifestPath || '');
  if (path.extname(absoluteManifest).toLowerCase() === '.snd') throw new Error('A SndMaker text manifest is required; batch intake never writes an SND archive.');
  if (!admission?.candidate) throw new Error('No supported WAV source passed intake validation.');
  drop.assertCurrentDropCandidate(admission.candidate, session);
  let seed = null;
  if (initial) {
    const { manifestBytes: seedBytes, writes: seedWrites, expectedHashes: seedExpected } = initial;
    if (!Buffer.isBuffer(seedBytes) || !Array.isArray(seedWrites)) throw new Error('Seed intake requires manifestBytes and a writes array; a seed never carries the manifest.');
    if (io.existsSync(absoluteManifest)) throw new Error('Seed intake requires that the manifest does not exist yet.');
    const manifestKey = absoluteManifest.toLowerCase(), seen = new Set(), expected = {};
    for (const [rawPath, hash] of Object.entries(seedExpected || {})) {
      const abs = path.resolve(rawPath), key = abs.toLowerCase();
      if (rawPath !== initial.profilePath || !path.isAbsolute(rawPath) || !/^[a-f0-9]{64}$/.test(hash) ||
          key === manifestKey || expected[key]) throw new Error(`Seed expected hashes may only name replaceable files such as the profile: ${abs}`);
      expected[key] = { path: abs, hash };
    }
    const normalized = [];
    for (const [rawPath, data] of seedWrites) {
      if (!path.isAbsolute(rawPath)) throw new Error('Seed write paths must be absolute.');
      const abs = path.resolve(rawPath), key = abs.toLowerCase(), bytes = typeof data === 'string' || Buffer.isBuffer(data) ? data : Buffer.from(String(data ?? ''));
      if (key === manifestKey) throw new Error('A seed never writes the manifest.');
      if (seen.has(key)) throw new Error(`Duplicate seed write target: ${abs}`);
      seen.add(key);
      const gate = expected[key];
      if (gate && abs!==gate.path) throw Error('Unexpected sound profile path.');
      if (gate) {
        if (!io.existsSync(abs) || digest(io.readFileSync(abs)) !== gate.hash) throw new Error(`The seed replacement file changed after the seed was prepared: ${abs}`);
      } else if (io.existsSync(abs)) {
        throw new Error(`An unexpected file already exists at the seed target: ${abs}`);
      }
      normalized.push(Object.freeze({ path: abs, bytes }));
    }
    for (const key of Object.keys(expected)) if (!seen.has(key)) throw new Error(`A seed expected hash has no matching write: ${expected[key].path}`);
    seed = Object.freeze({ writes: Object.freeze(normalized), expectedHashes: Object.freeze(expected) });
  }
  const manifestBytes = seed ? initial.manifestBytes : io.readFileSync(absoluteManifest), manifest = soundBuild.parse(manifestBytes.toString('utf8'));
  const draft = intake.createDraft({ manifest, manifestPath: absoluteManifest, candidate: admission.candidate, targetFingerprint: intake.manifestFingerprint(manifest), destinationHint });
  return Object.freeze({ manifestPath: absoluteManifest, manifestBytes, manifestHash: digest(manifestBytes), manifest, session, admission, candidate: admission.candidate, draft, seed });
}
function retainedTarget(manifestPath, operation) {
  const leaf = cleanBasename(operation.sourcePath), extension = path.extname(leaf), stem = path.basename(leaf, extension);
  return path.join(path.dirname(manifestPath), 'wav', 'imported', `${stem}-${operation.sourceHash.slice(0, 12)}${extension}`);
}
function verifyPlanSources(plan, io = fs) {
  for (const operation of plan.operations) {
    if (operation.action === 'skip') continue;
    const bytes = io.readFileSync(operation.sourcePath);
    if (bytes.length !== operation.sourceBytes || digest(bytes) !== operation.sourceHash) throw new Error(`WAV source changed after review: ${operation.sourcePath}`);
    if (drop.detectedHeaderFormat(bytes.subarray(0, 64)) !== 'wav') throw new Error(`WAV source format changed after review: ${operation.sourcePath}`);
  }
}
function buildWriteSet(state, draft, options = {}) {
  const io = options.fs || fs, seed = state.seed;
  if (!drop.assertCurrentDropCandidate(state.candidate, options.currentSession || state.session)) throw new Error('The WAV intake candidate is stale.');
  let currentManifest;
  if (seed) {
    if (io.existsSync(state.manifestPath)) throw new Error('A manifest appeared after seeded intake review began.');
    currentManifest = state.manifest;
  } else {
    const currentBytes = io.readFileSync(state.manifestPath);
    currentManifest = soundBuild.parse(currentBytes.toString('utf8'));
    if (digest(currentBytes) !== state.manifestHash || intake.manifestFingerprint(currentManifest) !== draft.manifestFingerprint) throw new Error('The SndMaker manifest changed after intake review began.');
  }
  const plan = intake.planDraft(draft, currentManifest, state.candidate.candidateId);
  verifyPlanSources(plan, io);
  const writes = [], retained = new Map(), plannedTargets = new Set(), seedTargets = new Set();
  if (seed) {
    for (const entry of seed.writes) {
      const gate = seed.expectedHashes[entry.path.toLowerCase()];
      if (gate ? (!io.existsSync(entry.path) || digest(io.readFileSync(entry.path)) !== gate.hash) : io.existsSync(entry.path)) throw new Error(`The seed became stale after intake review began: ${entry.path}`);
      seedTargets.add(entry.path.toLowerCase());
      writes.push([entry.path, entry.bytes]);
    }
  }
  for (const operation of plan.operations) {
    if (operation.action === 'skip') continue;
    const target = retainedTarget(state.manifestPath, operation), targetKey = path.resolve(target).toLowerCase();
    if (seedTargets.has(targetKey)) throw new Error(`Seed intake already writes ${target}.`);
    const bytes = io.readFileSync(operation.sourcePath);
    if (digest(bytes)!==operation.sourceHash) throw Error('The WAV source changed during intake.');
    if (io.existsSync(target)) {
      if (digest(io.readFileSync(target)) !== operation.sourceHash) throw new Error(`A different retained WAV already uses ${target}.`);
    } else if (!plannedTargets.has(targetKey)) { writes.push([target, bytes]); plannedTargets.add(targetKey); }
    retained.set(operation.rowId, path.relative(path.dirname(state.manifestPath), target).replace(/\\/g, '/'));
  }
  const nextManifest = intake.materializeManifest(plan, currentManifest, operation => retained.get(operation.rowId));
  writes.push([state.manifestPath, soundBuild.stringify(nextManifest)]);
  return { plan, nextManifest, writes };
}
// Owner/approval checks are the API caller's responsibility before apply.
function applyReviewedBatch(state, draft, options = {}) {
  const io = options.fs || fs, seed = state.seed, prepared = buildWriteSet(state, draft, options);
  const expectedHashes = seed ? {} : { [path.resolve(state.manifestPath)]: state.manifestHash };
  if (seed) for (const gate of Object.values(seed.expectedHashes)) expectedHashes[gate.path] = gate.hash;
  (options.writeSet || transactionalWriteSet)(io, prepared.writes, {
    label: 'sound-batch-intake', journal: true, aggregateJournal: true, journalRoot: path.dirname(state.manifestPath), expectedHashes,
    exclusiveNew:true, recheckOnInstall:true,
    allowExisting: filename => { const key = path.resolve(filename).toLowerCase(); return seed ? seed.expectedHashes[key]?.path===path.resolve(filename) : path.resolve(filename)===state.manifestPath; },
  });
  return prepared;
}
async function chooseDestination(api, defaultGroup = 0, defaultIndex = 0) {
  const value = await api.window.showInputBox({ title: 'Batch WAV destination', prompt: 'Enter group,start index. Existing identities stop for collision review.', ignoreFocusOut: true, value: `${defaultGroup},${defaultIndex}`, validateInput: text => /^\d+\s*,\s*\d+$/.test(text) ? undefined : 'Enter group,start index.' });
  if (!value) return null;
  const [group, index] = value.split(',').map(Number);
  return { kind: 'replace-or-insert', group, index };
}
async function resolveCollisions(state, api) {
  let draft = state.draft;
  for (const row of draft.rows.filter(item => item.state === 'collision')) {
    const choice = await api.window.showQuickPick([
      { label: `Replace ${row.group},${row.index}`, action: 'replace', description: 'Replace only this manifest row after final review.' },
      { label: 'Use next free index', action: 'next-free', description: 'Keep existing rows and choose the next open index.' },
      { label: 'Choose another identity…', action: 'manual', description: 'Enter an exact group,index destination.' },
      { label: 'Skip this WAV', action: 'skip', description: 'Leave it out of this batch.' }
    ], { title: `Collision for ${path.basename(row.sourcePath)}`, ignoreFocusOut: true, placeHolder: `${row.group},${row.index} already exists. Nothing has changed yet.` });
    if (!choice) return null;
    let resolution = { action: choice.action };
    if (choice.action === 'manual') {
      const value = await api.window.showInputBox({ title: 'Manual sound identity', prompt: 'Enter group,index', ignoreFocusOut: true, validateInput: text => /^\d+\s*,\s*\d+$/.test(text) ? undefined : 'Enter group,index.' });
      if (!value) return null;
      const [group, index] = value.split(',').map(Number); resolution = { action: 'manual', group, index };
    }
    draft = intake.resolveRow(draft, row.rowId, resolution, state.manifest);
  }
  return draft;
}
// Checks the files and binds them to the build manifest. formats, when given, collects what was read about each WAV.
async function prepareBatch({ manifestPath, paths, hint, seed, formats }, api = vscode) {
  const inspectSound = (filename, format, io) => { const info = inspectSndMakerWav(filename, format, io); if (info.valid) formats?.set(filename, info); return info; };
  const prepare = (progress = { report() {} }, token = { isCancellationRequested: false }) => {
    let prior = 0;
    return hostDrop.prepareDesktopDropAsync({ surface: drop.SURFACES.SND, generation: ++generation, sessionNonce: nonce(), paths, inspectSound, isCancelled: () => token.isCancellationRequested, onProgress: state => { const percent = state.total ? Math.floor(state.completed / state.total * 100) : 0; progress.report({ increment: Math.max(0, percent - prior), message: state.path ? path.basename(state.path) : 'Validated' }); prior = percent; } });
  };
  const prepared = typeof api.window.withProgress === 'function' ? await api.window.withProgress({ location: vscode.ProgressLocation?.Notification, title: `Reviewing ${paths.length} WAV source${paths.length === 1 ? '' : 's'}`, cancellable: true }, prepare) : await prepare();
  if (prepared.admission.status === 'cancelled') return null;
  if (!prepared.admission.candidate) return { admission: prepared.admission };
  return stageAdmittedBatch({ manifestPath, seed, session: prepared.session, admission: prepared.admission, destinationHint: hint });
}
async function finishBatch(state, draft, options, api = vscode) {
  const plan = intake.planDraft(draft, state.manifest, state.candidate.candidateId), applied = plan.operations.filter(item => item.action !== 'skip');
  if (!applied.length) { await api.window.showInformationMessage('Every WAV was skipped. The SndMaker manifest and SND archive were not changed.'); return null; }
  if (options.reviewBatch && !await options.reviewBatch(state, applied)) return null;
  options.assertCurrent?.();
  const result = applyReviewedBatch(state, draft);
  const build = options.buildSndManifest || require('./snd_builder').buildSndManifest;
  const built = await build(state.manifestPath, { api, confirm: false });
  if (!built?.built) await api.window.showInformationMessage(`The reviewed WAV sources were retained in ${state.manifestPath}, but the current SND could not be updated.`);
  return { ...result, build: built };
}
async function open(options = {}, api = vscode) {
  let manifestPath = options.manifestPath;
  if (!manifestPath) {
    const manifest = await api.window.showOpenDialog({ title: 'Choose the authoritative SndMaker build manifest', canSelectMany: false, filters: { 'SndMaker text': ['txt'] } });
    manifestPath = manifest?.[0]?.fsPath;
  }
  if (!manifestPath) return null;
  let paths = options.paths;
  if (!paths?.length && !options.stageSources) {
    const picked = await api.window.showOpenDialog({ title: 'Add WAV sources to reviewed SndMaker plan', canSelectMany: true, filters: { WAV: ['wav'] } });
    paths = (picked || []).map(item => item.fsPath);
  }
  if (!options.stageSources && !paths.length) return null;
  const hint = options.destinationHint || await chooseDestination(api, options.defaultGroup ?? 0, options.defaultIndex ?? 0);
  if (!hint) return null;
  // Dropped contents are written to temporary files only once a destination is chosen.
  if (options.stageSources) paths = await options.stageSources();
  const state = await prepareBatch({ manifestPath, paths, hint, seed: options.reviewBatch ? options.seed : undefined }, api);
  if (!state) { await api.window.showInformationMessage('WAV batch intake cancelled. The manifest and SND archive were not changed.'); return null; }
  if (!state.candidate) throw new Error('No supported WAV source passed intake validation.');
  if (state.admission.rejected.length) await api.window.showWarningMessage(`${state.admission.rejected.length} dropped or selected item(s) were rejected. Only ${state.candidate.records.length} validated WAV source(s) remain in this review.`);
  const draft = await resolveCollisions(state, api);
  if (!draft) return null;
  return finishBatch(state, draft, options, api);
}
function register(context) { require('./snd_import_prompt').usePreferences(context.globalState); context.subscriptions.push(vscode.commands.registerCommand('snd.openBatchIntake', (manifestPath, options = {}) => open({ ...options, manifestPath: manifestPath?.fsPath || manifestPath }))); }

module.exports = { cleanBasename, validateSndMakerWavBytes, inspectSndMakerWav, wavEvidence, admitWavPaths, stageBatch, stageAdmittedBatch, retainedTarget, verifyPlanSources, buildWriteSet, applyReviewedBatch, chooseDestination, resolveCollisions, prepareBatch, finishBatch, open, register };
