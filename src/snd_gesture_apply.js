'use strict';

// The confirmed copy of one reviewed sound to a free ID of the destination SND, and its name. The archive is built,
// verified, backed up and adopted by the existing SND Transfer route; Undo is the destination Viewer's own history.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const vscode = require('vscode');
const { hash, transactionalWrite } = require('./mutation_safety');
const { soundBuffer } = require('./snd_reader');
const names = require('./snd_names');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const CONFIRM = 'Copy sound';

const headerVersion = bytes => bytes.readUInt16LE(12) + '.' + bytes.readUInt16LE(14);
// What the person should not miss, read from the verified candidate and the current file.
function notices(before, candidate, newNamesFile) {
  const lines = [];
  if (!before.subarray(12, 16).equals(candidate.subarray(12, 16))) {
    lines.push('⚠ SND header version changes: ' + headerVersion(before) + ' → ' + headerVersion(candidate) + ' (SndMaker rewrites the whole archive).');
  }
  if (newNamesFile) lines.push('⚠ Undo copy will leave an empty sound names file (there is none now).');
  return lines.length ? [...lines, ''] : lines;
}

// An atomic replace would silently detach the other names of a linked file, so such a target is refused.
function assertPlainFile(filename, label) {
  if (!fs.existsSync(filename)) return;
  const stat = fs.lstatSync(filename);
  if (stat.isSymbolicLink() || stat.nlink > 1) throw new Error('The ' + label + ' is a link to a file known by another path. Copying into it is refused.');
}

// `plan` is the judged target; `still()` says why the drop or the staged values no longer hold, or ''.
async function copy(content, plan, { facts, still }) {
  const { source, destination, analysis } = content, item = analysis.items[0], { group, index } = plan;
  const namesFile = names.filenameFor(destination.filename);
  const guard = () => {
    const why = still();
    if (why) throw new Error(why + ' Nothing was written.');
    assertPlainFile(destination.filename, 'destination SND');
    assertPlainFile(namesFile, 'destination names file');
  };
  guard();
  const resolution = require('./snd_transfer_resolution_model').planSndTransferResolution({ analysis, destinationArchive: destination.archive,
    decisions: [{ id: item.id, action: group + ',' + index === item.identity ? 'preserve-identity' : 'manual-identity', group, index }] });
  if (resolution.status !== 'ready') throw new Error('The plan is not ready. Nothing was written.');
  const namesExisted = fs.existsSync(namesFile), namesBefore = names.readSnapshot(destination.filename);
  const nextNames = plan.writeName ? Buffer.from(names.encode(names.setSound(namesBefore.document, group, index, plan.name))) : null;
  const before = fs.readFileSync(destination.filename);
  const prepared = require('./snd_transfer_apply').prepareSndTransferBuild({ packageRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-snd-transfer-')),
    analysis, resolution, sourceArchive: source.archive, destinationArchive: destination.archive });
  const executable = require('./bundled_tools').resolveProjectTool(
    vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(destination.filename)).get('sndMakerPath', 'sndmaker.exe'), destination.filename, 'sndmaker.exe');
  let refused = '';
  const executed = await require('./snd_transfer_execute').executeSndTransferPackage(prepared, {
    destination: destination.filename, destinationFingerprint: analysis.destinationFingerprint, executable,
    confirmAdoption: async summary => {
      guard();
      const candidate = fs.readFileSync(prepared.candidate);
      if (sha(candidate) !== summary.candidateHash) { refused = 'The built candidate changed before it could be confirmed. Nothing was written.'; return false; }
      const detail = [...notices(before, candidate, Boolean(nextNames) && !namesExisted), 'Source: ' + source.filename, 'Source DEF: ' + source.ownerDef, 'Sound: ' + facts.sound.text, facts.sound.detail, '',
        'Destination: ' + destination.filename, 'Destination DEF: ' + destination.ownerDef,
        'Add as ' + group + ',' + index + ' at physical ' + destination.archive.entries.length + ' (after the ' + destination.archive.entries.length + ' existing sounds). Nothing is replaced.',
        nextNames ? 'Sound name: “' + plan.name.trim() + '”, written to ' + namesFile : 'Sound names file: not changed.',
        'The destination SND will hold ' + summary.soundCount + ' sounds. Candidate SHA-256 ' + summary.candidateHash,
        'A backup of the current SND is kept in its backups folder. The source is not changed.'].join('\n');
      const answer = await vscode.window.showWarningMessage('Copy sound ' + item.identity + ' into ' + path.basename(destination.filename) + ' as ' + group + ',' + index + '?',
        { modal: true, detail }, CONFIRM);
      if (answer !== CONFIRM) return false;
      try { guard(); } catch (error) { refused = error.message; return false; }
      return true;
    }
  });
  if (refused) throw new Error(refused);
  if (executed.cancelled) return { cancelled: true };
  const after = fs.readFileSync(destination.filename);
  const files = [{ target: destination.filename, before, after }];
  const lines = ['Copied sound ' + item.identity + ' as ' + group + ',' + index + ' at physical ' + destination.archive.entries.length + '.',
    'Backup of the previous SND: ' + executed.durableBackup.path];
  if (nextNames) {
    try {
      fs.mkdirSync(path.dirname(namesFile), { recursive: true });
      transactionalWrite(fs, namesFile, nextNames, { label: 'snd-transfer-sound-name', backup: false, journal: false,
        expectedHash: hash(namesBefore.bytes), ...(namesExisted ? {} : { allowExisting: false }) });
      // Undo restores an empty names list where there was no file.
      files.push({ target: namesFile, before: namesExisted ? namesBefore.bytes : Buffer.from(names.encode(names.empty())), after: nextNames });
      lines.push('Saved the sound name “' + plan.name.trim() + '”.');
    } catch (error) { lines.push('The sound was copied, but its name was NOT saved: ' + error.message); }
  }
  if (executed.receiptWarning) lines.push(executed.receiptWarning);
  if (sha(soundBuffer(require('./snd_reader').parseSndBuffer(after), require('./snd_reader').parseSndBuffer(after).entries[destination.archive.entries.length])) !== item.contentFingerprint) {
    lines.push('The copied sound does not read back as reviewed. Use Undo.');
  }
  return { cancelled: false, files, lines };
}

module.exports = { copy, assertPlainFile, CONFIRM };
