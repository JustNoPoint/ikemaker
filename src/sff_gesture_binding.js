'use strict';

// The SFF side of asset_gesture_coordinator, for ordinary (not Transfer-pinned) SFF Viewers. `snapshot(panel)` is the
// Viewer's own record of what that panel shows (sff_viewer.sffGestureOwner).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const exactKeys = (value, keys) => Boolean(value && typeof value === 'object') && Object.keys(value).sort().join('|') === keys;
// Device and file number see through links and alternate spellings of one physical file.
function fileKey(filename) {
  const stat = fs.statSync(filename, { bigint: true });
  return stat.ino ? stat.dev + ':' + stat.ino : fs.realpathSync.native(filename).toLowerCase();
}

// `assigned(ownerDef)` is the SFF that DEF currently names.
const fileKeyOf = filename => { try { return fileKey(filename); } catch (_) { return ''; } };

function createSffGestureAdapter({ snapshot, assigned, readFile = fs.readFileSync }) {
  const clean = owner => Boolean(owner) && !owner.disposed && !owner.unavailable && !owner.transferPinned && !owner.unresolvedOwner && !owner.busy && !owner.draftPending && !owner.dirty;

  // The panel's exact archive and DEF, checked against the bytes on disk now.
  function bind(panel) {
    const owner = snapshot(panel);
    if (!owner || owner.disposed || owner.unavailable) throw new Error('That SFF Viewer is no longer available.');
    if (owner.transferPinned) throw new Error('Pinned Transfer viewers use their own drag.');
    if (owner.unresolvedOwner) throw new Error('Choose this SFF’s character DEF first.');
    if (owner?.busy) throw new Error('This SFF Viewer is still working. Try again in a moment.');
    if (!clean(owner)) throw new Error('Finish or discard pending SFF edits first.');
    if (!owner.ownerDef) throw new Error('Open this SFF from its character DEF first.');
    const named = assigned(owner.ownerDef);
    if (!named || fileKeyOf(named) !== fileKey(owner.filename)) throw new Error('The character DEF no longer assigns this SFF.');
    if (sha(readFile(owner.filename)) !== owner.sourceFingerprint) throw new Error('The SFF changed on disk. Reopen the Viewer.');
    return Object.freeze({ kind: 'sff', panel, instanceId: owner.instanceId, generation: owner.generation, filename: path.resolve(owner.filename),
      sourceFingerprint: owner.sourceFingerprint, ownerDef: path.resolve(owner.ownerDef),
      defFingerprint: sha(readFile(owner.ownerDef)), fileKey: fileKey(owner.filename) });
  }

  function current(binding) {
    const now = bind(binding.panel);
    return ['instanceId', 'generation', 'filename', 'sourceFingerprint', 'ownerDef', 'defFingerprint', 'fileKey'].every(key => now[key] === binding[key]);
  }

  function press(panel, row) {
    const binding = bind(panel), sprite = snapshot(panel).archive.sprites[row?.physicalIndex];
    if (!exactKeys(row, 'group|number|physicalIndex') || !Number.isSafeInteger(row.physicalIndex) || !sprite || sprite.index !== row.physicalIndex || sprite.group !== row.group || sprite.number !== row.number) {
      throw new Error('The pressed sprite is not that physical row.');
    }
    const selection = require('./sff_browser').transferSelectionItems(snapshot(panel).archive, [{ physicalIndex: sprite.index, group: sprite.group, number: sprite.number }]);
    return { binding, selection };
  }

  function boundary(panel, value) {
    const archive = snapshot(panel).archive;
    if (archive.header.legacy) throw new Error('Choose an SFF v2 destination; SFF v1 is supported as a source.');
    return require('./sff_transfer_host').exactDestinationBoundary(archive, value);
  }
  const target = (panel, value) => ({ binding: bind(panel), boundary: boundary(panel, value) });
  // The end of the destination's physical table, which Quick Transfer appends to.
  function append(panel) {
    const last = snapshot(panel)?.archive.sprites.at(-1);
    if (!last) throw new Error('The destination SFF has no sprites to append after.');
    return target(panel, { kind: 'between-sprites', id: last.group + ',' + last.number + '@' + last.index, position: last.index + 1 });
  }

  function compatible(source, destination) {
    if (source.panel === destination.panel) throw new Error('Release in a different SFF Viewer.');
    if (source.fileKey === destination.fileKey || source.filename.toLowerCase() === destination.filename.toLowerCase()) throw new Error('Both viewers show the same file.');
  }

  // Exact identities in the existing Transfer session shape. Not staged: the review step does that.
  function review(source, selection, destination, boundary) {
    const { endpointForFile } = require('./sff_transfer_host');
    const sessions = require('./asset_transfer_session');
    const endpoint = binding => {
      const made = endpointForFile(binding.filename, binding.ownerDef ? 'sff-def:' + binding.ownerDef.toLowerCase() + '|' + binding.filename.toLowerCase() : '');
      if (made.fingerprint.toLowerCase() !== binding.sourceFingerprint) throw new Error('The SFF changed while the review was prepared.');
      return made;
    };
    const session = sessions.createTransferSession({ kind: 'sff', source: endpoint(source), destination: endpoint(destination), sourceSelection: selection });
    const request = sessions.createTransferRequest(session, { method: 'drag-drop', boundary });
    const owner = binding => Object.freeze({ ownerDef: binding.ownerDef, defFingerprint: binding.defFingerprint });
    return Object.freeze({ kind: 'sff', session, request, owners: Object.freeze({ source: owner(source), destination: owner(destination) }) });
  }

  const header = panel => { const owner = snapshot(panel); return owner ? { generation: owner.generation, sourceFingerprint: owner.sourceFingerprint } : null; };
  return Object.freeze({ kind: 'sff', header, bind, current, press, target, append, boundary, compatible, review });
}

module.exports = { createSffGestureAdapter };
