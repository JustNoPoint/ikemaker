'use strict';

// Saves a prepared import: the destination SFF and AIR together, as one mutation_safety write set in the same way as
// the SFF commands' companion adoption, and one guarded Undo of exactly that save. Every check is repeated after each
// wait; the write itself has no wait in it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseSffBuffer } = require('./sff_reader');

const CONFIRM = 'Save BOTH files';
const CONFIRM_UNDO = 'Restore BOTH originals';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const keyOf = filename => { const stat = fs.statSync(filename, { bigint: true }); return stat.ino ? stat.dev + ':' + stat.ino : fs.realpathSync.native(filename).toLowerCase(); };

// A file that is about to be replaced must be a plain file reached by its own path, with no second name.
function writable(filename) {
  const stat = fs.lstatSync(filename, { bigint: true });
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(path.basename(filename) + ' is a link, not a plain file.');
  if (stat.nlink > 1n) throw new Error(path.basename(filename) + ' has more than one name (a hard link). Replacing it would separate them.');
  if (fs.realpathSync.native(filename).toLowerCase() !== path.resolve(filename).toLowerCase()) throw new Error(path.basename(filename) + ' is reached through a link or alias path.');
  if (!(stat.mode & 0o200n)) throw new Error(path.basename(filename) + ' is read-only.');
  return keyOf(filename);
}

// The AIR bytes on disk, which must be UTF-8 (with or without a BOM) and say exactly what the review read.
function airText(filename, expected) {
  const bytes = fs.readFileSync(filename);
  if ((bytes[0] === 0xFF && bytes[1] === 0xFE) || (bytes[0] === 0xFE && bytes[1] === 0xFF)) throw new Error(path.basename(filename) + ' is UTF-16; only UTF-8 is saved.');
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) throw new Error(path.basename(filename) + ' is not UTF-8; saving could change its other bytes.');
  if (text.replace(/^\uFEFF/, '') !== expected.replace(/^\uFEFF/, '')) throw new Error(path.basename(filename) + ' on disk differs from the reviewed text.');
  return bytes;
}

// No unsaved editor and no busy or edited Viewer for any of these files, under any of their names.
function idle(vscode, files, sffs) {
  const keys = new Set(files.map(keyOf)), same = filename => { try { return keys.has(keyOf(filename)); } catch (_) { return false; } };
  for (const document of vscode.workspace.textDocuments) {
    if (!document.isDirty || (document.uri?.scheme || 'file') !== 'file' || !same(document.uri?.fsPath || document.fileName)) continue;
    throw new Error('Save or revert ' + path.basename(document.fileName) + ' first.');
  }
  const air = require('./air_viewer');
  for (const panel of air.airGesturePanels()) {
    const owner = air.airGestureOwner(panel);
    if (owner && (same(owner.filename) || (owner.sffPath && same(owner.sffPath))) && (owner.busy || owner.dirty)) throw new Error('An AIR Viewer of these files is busy or has unsaved edits.');
  }
  const viewer = require('./sff_viewer');
  const open = viewer.sffGesturePanels().map(panel => viewer.sffGestureOwner(panel)?.filename).filter(name => name && same(name));
  for (const filename of new Set([...sffs, ...open])) {
    if (viewer.sffArchivePendingEdits(filename) || !viewer.quickTransferDestinationClean(filename)) throw new Error('A sprite Viewer of ' + path.basename(filename) + ' is busy or has unsaved edits.');
  }
}

// Everything that must hold just before the write. Returns the original bytes and the bytes to write.
function inspect(vscode, content, prepared, current) {
  const { source, destination } = content;
  if (!current()) throw new Error('A file or Viewer changed since the review.');
  const sffKey = writable(destination.sffPath), airKey = writable(destination.filename);
  if (sffKey !== prepared.sffKey || airKey !== prepared.airKey || airKey !== destination.fileKey) throw new Error('A destination file was replaced since it was prepared.');
  if (new Set([sffKey, airKey, keyOf(source.sffPath), keyOf(source.filename)]).size !== 4) throw new Error('A destination file is the same physical file as another file of this transfer.');
  idle(vscode, [source.filename, source.ownerDef, source.sffPath, destination.filename, destination.ownerDef, destination.sffPath], [source.sffPath, destination.sffPath]);
  const sff = fs.readFileSync(destination.sffPath), sourceSff = fs.readFileSync(source.sffPath);
  if (sha(sff).toUpperCase() !== destination.sffFingerprint || sha(sourceSff).toUpperCase() !== source.sffFingerprint) throw new Error('An SFF changed since the review.');
  airText(source.filename, source.text);
  const air = airText(destination.filename, destination.text);
  if (sha(prepared.bytes).toUpperCase() !== prepared.sha) throw new Error('The prepared SFF bytes changed.');
  require('./air_quick_sprite_import').assertImportTarget(parseSffBuffer(sff, destination.sffPath));
  require('./air_gesture_candidate').verify(prepared.bytes, { ...prepared.plan, source: parseSffBuffer(sourceSff, source.sffPath), destination: parseSffBuffer(sff, destination.sffPath) });
  if (!prepared.air.startsWith(destination.text) || prepared.air.length === destination.text.length) throw new Error('The prepared AIR text is not an addition to the reviewed text.');
  // The original bytes, BOM included, stay as they are; only the reviewed block is added.
  return { sff, air, nextSff: prepared.bytes, nextAir: Buffer.concat([air, Buffer.from(prepared.air.slice(destination.text.length), 'utf8')]) };
}

const options = (sffPath, label) => require('./sff_viewer').sffReviewWriteOptions(sffPath, { label, backupVersions: 10, journal: true, recheckOnInstall: true, preserveFirstOnCompanionFailure: true });

// What is really on disk now, per file.
function states(files) {
  return files.map(({ filename, original, imported }) => {
    let now = null;
    try { now = fs.readFileSync(filename); } catch (_) { /* reported as unreadable */ }
    return { filename, state: !now ? 'missing or unreadable' : now.equals(original) ? 'original' : now.equals(imported) ? 'imported' : 'neither original nor imported' };
  });
}

const describeStates = list => list.map(item => item.filename + ': ' + item.state).join('; ');

// Reports a failed write set by reading both files back. `wanted` is the state every file should be in if nothing changed.
function failure(error, files, wanted, action) {
  const now = states(files), untouched = now.every(item => item.state === wanted);
  const out = new Error(untouched ? action + ' failed and was rolled back; both files read back as before. ' + error.message
    : 'RECOVERY INCOMPLETE. ' + action + ' did not finish and the two files are not both as before. Do not use them until this is resolved. Now: ' + describeStates(now) +
      '. Backups are under .ikemen-tools/backups. ' + error.message);
  out.incomplete = !untouched;
  return out;
}

// The files are already written here: whatever goes wrong is a Viewer problem, reported apart from the save.
async function refreshViewers(airPath, sffPath) {
  const notices = [];
  try { notices.push(...await require('./air_viewer').refreshPairedAir(airPath, sffPath)); } catch (error) { notices.push('The AIR Viewers could not be refreshed: ' + error.message); }
  try {
    const viewer = require('./sff_viewer');
    if (viewer.sffArchivePendingEdits(sffPath)) notices.push('A sprite Viewer of this SFF is busy or has unfinished edits and was not refreshed.');
    else if (!await viewer.refreshRestoredSprites(sffPath)) notices.push('A sprite Viewer of this SFF was not refreshed.');
  } catch (error) { notices.push('The sprite Viewers could not be refreshed: ' + error.message); }
  return notices.length ? 'Viewer refresh (the files themselves are written): ' + notices.join(' ') : '';
}

// Short labels that differ come first: Windows cuts the middle out of long paths. Whole paths follow, wrapped.
function destinationLabels(content, names, defNames) {
  const sffNames = require('./sff_gesture_service').shortLabels(content.source.sffPath, content.destination.sffPath);
  if (!sffNames) throw new Error('The source and destination SFF paths look the same in short form. Rename a folder so they differ.');
  return ['Destination SFF: ' + sffNames[1], 'Destination AIR: ' + names[1], 'Destination DEF: ' + defNames[1],
    'Source SFF: ' + sffNames[0], 'Source AIR: ' + names[0], 'Source DEF: ' + defNames[0]];
}
function fullPaths(rows) {
  const { wrapped } = require('./air_gesture_apply');
  return ['Full paths:', ...rows.flatMap(([label, filename]) => [label, wrapped(filename)])];
}
function confirmation(content, decision, prepared, labels) {
  const { source, destination } = content;
  return [...labels, '', 'Writes BOTH files to disk now. This is not an editor edit: VS Code Undo and Save do not apply.',
    'AIR: append Action ' + decision.number + (decision.comment ? ' ("' + decision.comment + '")' : '') + ' at the end.',
    'SFF: add ' + prepared.imports + ' sprite(s) and ' + prepared.newPalettes + ' palette(s); original records keep their decoded content.',
    'Frames:', ...decision.mapping, 'Palettes:', ...decision.palettes.map(palette => palette.text),
    'Originals are also kept under .ikemen-tools/backups, and Undo both is offered while the review stays open.', '',
    ...fullPaths([['Destination SFF', destination.sffPath], ['Destination AIR', destination.filename], ['Destination DEF', destination.ownerDef],
      ['Source SFF', source.sffPath], ['Source AIR', source.filename], ['Source DEF', source.ownerDef]])].join('\n');
}

// Returns null when not confirmed. Otherwise both files were written and read back, and `undo` restores them.
async function save(vscode, content, prepared, { decision, names, defNames, current }) {
  const { destination } = content, sffPath = destination.sffPath, airPath = destination.filename;
  inspect(vscode, content, prepared, current);
  const labels = destinationLabels(content, names, defNames);
  const answer = await vscode.window.showWarningMessage('Save BOTH destination SFF and AIR?', { modal: true, detail: confirmation(content, decision, prepared, labels) }, CONFIRM);
  if (answer !== CONFIRM) return null;
  const { adoptCandidateWithArtifacts, withTargetLease } = require('./sff_build_safety');
  let note = '';
  const written = await withTargetLease(sffPath, () => {
    const exact = inspect(vscode, content, prepared, current);
    const files = [{ filename: sffPath, original: exact.sff, imported: exact.nextSff }, { filename: airPath, original: exact.air, imported: exact.nextAir }];
    const def = fs.readFileSync(destination.ownerDef);
    try {
      adoptCandidateWithArtifacts(fs, exact.nextSff, { filename: sffPath, exists: true, hash: sha(exact.sff) },
        [{ snapshot: { filename: airPath, hash: sha(exact.air) }, content: exact.nextAir }], options(sffPath, 'paired-air-sff-import'));
    } catch (error) {
      if (!error.committed) throw failure(error, files, 'original', 'Save');
      note = ' ' + error.message;
    }
    const now = states(files);
    if (now.some(item => item.state !== 'imported')) throw Object.assign(new Error('NOT CONFIRMED. The write finished but the files do not read back as written: ' + describeStates(now) + '.'), { incomplete: true });
    // The saved files themselves, not merely their bytes: Undo writes over these and no others.
    return { files, def, labels, ids: { sff: writable(sffPath), air: writable(airPath), def: keyOf(destination.ownerDef) } };
  });
  const refresh = await refreshViewers(airPath, sffPath);
  return { message: 'Saved BOTH files and read them back: ' + path.basename(sffPath) + ' and ' + path.basename(airPath) + '.' + note, refresh,
    undo: alive => undo(vscode, content, written, alive) };
}

// The destination Viewer that was saved into: the same panel on the same files. Its refreshes change neither.
function sameViewer(destination) {
  const owner = require('./air_viewer').airGestureOwner(destination.panel);
  if (!owner || owner.unavailable) throw new Error('The destination AIR Viewer that was saved into is no longer open.');
  const same = (a, b) => path.resolve(a || '.').toLowerCase() === path.resolve(b || '.').toLowerCase();
  if (owner.instanceId !== destination.instanceId || owner.connected || !same(owner.filename, destination.filename) ||
    !same(owner.ownerDef, destination.ownerDef) || !same(owner.sffPath, destination.sffPath)) throw new Error('The destination AIR Viewer now shows something else.');
}

async function undo(vscode, content, written, alive = () => false) {
  const { destination } = content, [sff, air] = written.files;
  const check = () => {
    if (!alive()) throw new Error('The review was closed.');
    sameViewer(destination);
    if (writable(sff.filename) !== written.ids.sff || writable(air.filename) !== written.ids.air ||
      fs.lstatSync(destination.ownerDef).isSymbolicLink() || keyOf(destination.ownerDef) !== written.ids.def) {
      throw new Error('A destination file is no longer the file that was saved, even if its contents match.');
    }
    idle(vscode, [air.filename, destination.ownerDef, sff.filename], [sff.filename]);
    if (!fs.readFileSync(destination.ownerDef).equals(written.def)) throw new Error('The destination character DEF changed since the save.');
    const now = states(written.files);
    if (now.some(item => item.state !== 'imported')) throw new Error('A file changed since the save, so neither was restored: ' + describeStates(now) + '.');
  };
  check();
  const answer = await vscode.window.showWarningMessage('Restore BOTH original files?', { modal: true,
    detail: [...written.labels, '', 'Writes BOTH files to disk now, AIR first and then SFF, back to their exact bytes from before the save.', '',
      ...fullPaths([['Destination SFF', sff.filename], ['Destination AIR', air.filename], ['Destination DEF', destination.ownerDef]])].join('\n') }, CONFIRM_UNDO);
  if (answer !== CONFIRM_UNDO) return null;
  const { withTargetLease } = require('./sff_build_safety');
  let note = '';
  await withTargetLease(sff.filename, () => {
    check();
    try {
      // The AIR goes first, so that no saved state refers to sprites that are no longer there.
      require('./mutation_safety').transactionalWriteSet(fs, [[air.filename, air.original], [sff.filename, sff.original]], {
        ...options(sff.filename, 'undo-paired-air-sff-import'), aggregateJournal: true,
        expectedHashes: { [path.resolve(air.filename)]: sha(air.imported), [path.resolve(sff.filename)]: sha(sff.imported) } });
    } catch (error) {
      if (!error.committed) throw failure(error, written.files, 'imported', 'Undo');
      note = ' ' + error.message;
    }
    const now = states(written.files);
    if (now.some(item => item.state !== 'original')) throw Object.assign(new Error('NOT CONFIRMED. Undo finished but the files do not read back as the originals: ' + describeStates(now) + '.'), { incomplete: true });
  });
  const refresh = await refreshViewers(air.filename, sff.filename);
  return { message: 'Restored BOTH original files and read them back.' + note, refresh };
}

module.exports = { save, CONFIRM, CONFIRM_UNDO };
