'use strict';

// Quick Transfer into an SFF 2.0 destination: append only. The reviewed decisions go through
// sff_transfer_v20_adapter, and the file is written by the existing private Windows x64 RAW8 2.0 route with one
// reviewed Write action made after the person confirms. No writer, certification or authority rule lives here.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { classifySffVersion } = require('./sff_version_profile');

const APPLY = 'Apply verified sprites';
const LISTED = 12; // More rows than this are shown in full in a list before the confirmation.
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
const identityOf = row => row.group + ',' + row.number;
const refusal = message => Object.assign(new Error(message), { transferRefusal: true });

function isV20Destination(archive) {
  if (archive.header.legacy) return false;
  const profile = classifySffVersion(archive);
  return profile.version === '2.0' && !profile.ambiguous;
}

// Refuses, before any question, a destination or host the 2.0 route cannot write.
function assertWritable(targetFile) {
  const available = require('./sff_v20_user_write_authority').userWriteAvailability({ kind: 'append', path: targetFile });
  if (!available.enabled) throw refusal('This SFF 2.0 destination cannot be written: ' + available.reason);
}

// Everything that will be written, built in memory from the reviewed decisions.
const prepare = reviewed => require('./sff_transfer_v20_adapter').adaptSffTransferToV20(reviewed);

function describe(reviewed, out) {
  const { resolution, sourceArchive, destinationArchive } = reviewed;
  const rows = resolution.items.map((item, at) => {
    const sprite = sourceArchive.sprites[item.sourcePhysicalIndex], row = out.appended[at];
    const source = sourceArchive.palettes[sprite.paletteIndex];
    const id = { 'manual-identity': 'ID entered by you', 'add-next-free': 'next free ID', 'preserve-identity': 'same ID as the source' }[item.identityAction] || item.identityAction;
    const colors = item.paletteAction === 'import-source-palette'
      ? 'new palette ' + row.palette + ' copied from source palette ' + identityOf(source)
      : 'destination palette ' + row.palette + (item.paletteAction === 'map-existing-palette' ? ' chosen by you' : ' (same colors)');
    const link = item.linkAction === 'preserve-link' ? 'linked to destination physical #' + row.linkedTo : item.linkAction === 'flatten-copy' ? 'link flattened' : 'own pixels';
    return identityOf(sprite) + ' (source physical #' + sprite.index + ', ' + sprite.width + '×' + sprite.height + ') → ' + row.identity + ' · new destination physical #' + row.physicalIndex +
      '\n    ' + id + ' · axis ' + sprite.axisX + ',' + sprite.axisY + ' · ' + colors + ' · ' + link;
  });
  const notes = [
    'SFF 2.0 append by IKEMaker’s built-in writer. The destination stays SFF 2.0.',
    'Its ' + destinationArchive.sprites.length + ' sprite(s) and ' + destinationArchive.palettes.length + ' palette(s) keep their order. Nothing is replaced, skipped or converted.',
    'Transparency: SFF 2.0 keeps index 0 clear and every other index solid. Colors used by the copied sprites do not change.',
    out.normalizedUnusedAlpha
      ? 'Changed: ' + out.normalizedUnusedAlpha + ' unused palette entr' + (out.normalizedUnusedAlpha === 1 ? 'y' : 'ies') + ' in the new palette(s) ' + out.importedPalettes.join(', ') + ' get that clear/solid value.'
      : 'No unused palette entry needs a transparency change.'
  ];
  return { rows, notes };
}

async function reviewAllRows(vscode, rows) {
  if (rows.length <= LISTED) return true;
  const items = rows.map(text => { const [label, detail] = text.split('\n'); return { label, detail: detail.trim() }; });
  return Boolean(await vscode.window.showQuickPick(items, { title: 'All ' + rows.length + ' sprites to append — Enter continues to the confirmation, Esc cancels', ignoreFocusOut: true, matchOnDetail: true }));
}

// The Write request in the form the existing 2.0 route and its authority read.
function writeRequest(reviewed, out, sourceFile, targetFile) {
  const { resolution, sourceArchive, destinationArchive } = reviewed;
  const storage = require('./sff_private_storage').directory('builds');
  fs.mkdirSync(storage, { recursive: true });
  const packageRoot = fs.realpathSync.native(fs.mkdtempSync(path.join(storage, 'quick-transfer-v20-')));
  const outputDirectory = path.join(packageRoot, 'build'), specificationPath = path.join(packageRoot, 'specification.json');
  for (const [relative, bytes] of out.sources) {
    const filename = path.join(outputDirectory, ...relative.split('/'));
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, bytes, { flag: 'wx' });
  }
  fs.writeFileSync(specificationPath, JSON.stringify(out.specification) + '\n', { flag: 'wx' });
  const targetHash = sha(destinationArchive.buffer);
  const build = { specification: out.specification, specificationHash: out.specification.specificationHash, specificationPath, outputDirectory,
    outputSff: targetFile, targetSnapshot: { filename: targetFile, exists: true, hash: targetHash } };
  const draft = { target: { path: targetFile, sffVersion: '2.0', expectedFingerprint: targetHash },
    sources: [{ id: 'quick-transfer-source', path: sourceFile, byteHash: sha(sourceArchive.buffer), provenance: null }],
    configuration: plain({ route: 'quick-transfer', requestIdentity: resolution.requestIdentity, placement: resolution.placement, decisions: resolution.items, candidateHash: out.candidateHash }) };
  const sealed = new Map(out.specification.sprites.map(sprite => [sprite.entryId, sprite.source.byteHash]));
  const ready = resolution.items.map((item, at) => {
    const [group, number] = out.appended[at].identity.split(',').map(Number), sprite = sourceArchive.sprites[item.sourcePhysicalIndex];
    return { sourceId: 'quick-transfer-source', identity: out.appended[at].identity, group, number, axisX: sprite.axisX, axisY: sprite.axisY,
      paletteId: out.appended[at].palette, paletteChoice: item.paletteAction, source: { byteHash: sealed.get('added-' + at) } };
  });
  return { packageRoot, build, draft, plan: { ready, conflicts: [], skipped: [] } };
}

// options is the same as applyReviewedQuickSprites; `stillAllowed` adds the caller's own late check.
async function applyV20(vscode, session, reviewed, completed, options = {}) {
  const { seed, resolution, sourceArchive, destinationArchive, current } = reviewed;
  const sourceFile = session.source.fileIdentity, targetFile = session.destination.fileIdentity;
  const decided = JSON.stringify(resolution);
  const out = prepare(reviewed), { rows, notes } = describe(reviewed, out);
  const unchanged = () => {
    // The files first: a file that is now something else must be reported as changed, not judged as the reviewed one.
    if (!current() || JSON.stringify(resolution) !== decided || sha(fs.readFileSync(sourceFile)) !== sha(sourceArchive.buffer) || sha(fs.readFileSync(targetFile)) !== sha(destinationArchive.buffer)) {
      throw refusal('The source, destination or a decision changed after the review. Nothing was written.');
    }
    require('./sff_transfer_version_gate').assertTransferFiles(sourceFile, targetFile, resolution.items, { quickV20: true });
  };
  unchanged();
  if (!await reviewAllRows(vscode, rows)) return { applied: false };
  const request = writeRequest(reviewed, out, sourceFile, targetFile);
  const prepared = { generated: request.build, v20: { rows, notes } };
  let userWrite = null, result = null, started = false;
  try {
    const confirm = options.confirm ? () => options.confirm({ prepared }) : async () => {
      if (!current()) return false;
      const listed = rows.length > LISTED ? [...rows.slice(0, LISTED), '… and ' + (rows.length - LISTED) + ' more, listed in the previous step'] : rows;
      const reply = await vscode.window.showWarningMessage('Apply ' + rows.length + ' sprite(s) to ' + path.basename(targetFile) + '?', { modal: true,
        detail: ['Source SFF:', sourceFile, 'Destination SFF:', targetFile, '', ...listed, '', ...notes,
          'To change an ID or palette, Cancel and review again. Only the destination SFF is written. This route adds no Viewer Undo step; use Make Backup first if you need one.'].join('\n') }, APPLY);
      return reply === APPLY; // A change made while this was open is reported by the check below, not dropped silently.
    };
    if (await confirm() !== true) return { applied: false };
    unchanged();
    const authority = require('./sff_v20_user_write_authority'), intents = require('./sff_quick_write_intent');
    const { build, draft, plan, packageRoot } = request;
    userWrite = authority.beginUserWrite({ kind: 'append', owner: { isCurrent: current }, draft, ready: plan.ready });
    const intent = intents.createQuickWriteIntent({ build, draft, plan, writerMode: 'ikemaker' });
    started = true;
    const written = await require('./sff_quick_native_write').executeQuickNativeWrite({ build, packageRoot, draft, plan, intent, userWrite,
      assertCurrent: async () => { unchanged(); const problem = options.stillAllowed?.(); if (problem) throw refusal(problem); } });
    result = { ...written, candidateHash: written.byteHash };
  } finally {
    if (userWrite) require('./sff_v20_user_write_authority').revokeUserWrite(userWrite);
    // A package is kept once the writer has been given it: its receipts refer to it.
    if (!started) fs.rmSync(request.packageRoot, { recursive: true, force: true });
  }
  await completed({ seed, resolution, prepared, result });
  if (!options.quiet) await vscode.window.showInformationMessage('Quick Transfer appended ' + rows.length + ' verified sprite(s) to ' + path.basename(targetFile) + ' (SFF 2.0).' + (result.warning ? ' ' + result.warning : ''));
  return { applied: true, count: rows.length, result };
}

module.exports = { isV20Destination, assertWritable, prepare, applyV20 };
