'use strict';

// The SND side of asset_gesture_coordinator. `snapshot(panel)` is the Viewer's record of what that panel shows
// (snd_viewer.sndGestureOwner). A binding names one Viewer, one SND file's bytes and the one character DEF that
// assigns it. Nothing here writes.
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { hash } = require('./mutation_safety');

const key = filename => path.resolve(filename).toLowerCase();
function fileKey(filename) {
  const stat = fs.statSync(filename, { bigint: true });
  return stat.ino ? stat.dev + ':' + stat.ino : fs.realpathSync.native(filename).toLowerCase();
}
const stamp = filename => { const stat = fs.statSync(filename, { bigint: true }); return stat.size + ':' + stat.mtimeNs; };
const unsaved = filename => (vscode.workspace.textDocuments || []).some(document => document.isDirty && !document.isClosed && key(document.fileName) === key(filename));

function createSndGestureAdapter({ snapshot }) {
  function bind(panel, { whileBusy = false } = {}) {
    const owner = snapshot(panel);
    if (!owner) throw new Error('That SND Viewer is no longer available.');
    if (owner.closing) throw new Error('This character workbench is closing.');
    if (owner.busy && !whileBusy) throw new Error('This SND Viewer is still saving or working. Try again in a moment.');
    if (!owner.ownerDefs.length) throw new Error('Open this SND from its character DEF first.');
    if (owner.ownerDefs.length > 1) throw new Error('This SND Viewer serves several character DEFs. Open the SND from one character in its own Viewer.');
    const filename = path.resolve(owner.filename), ownerDef = path.resolve(owner.ownerDefs[0]);
    if (unsaved(ownerDef)) throw new Error('Save or revert the selected character DEF first.');
    const names = require('./snd_names'), namesFile = names.filenameFor(filename);
    if (unsaved(namesFile) || unsaved(filename)) throw new Error('Save or revert this SND’s unsaved editor changes first.');
    if (require('./snd_waveform_review').hasOpen(filename)) throw new Error('Finish or close the Process Audio review for this SND first.');
    const assigned = require('./connected_asset_inventory').connectedAssetInventory(filename, [ownerDef], 'snd')
      .find(item => item.current && item.bindingKind !== 'current' && item.available !== false);
    if (!assigned) throw new Error('The character DEF ' + path.basename(ownerDef) + ' does not assign this SND.');
    const bytes = fs.readFileSync(filename);
    if (hash(bytes) !== owner.sourceFingerprint) throw new Error('This SND Viewer is behind its file. Wait for it to refresh, or reopen it.');
    let namesDocument = names.empty(), namesProblem = '';
    try { namesDocument = names.read(filename); } catch (error) { namesProblem = error.message; }
    return Object.freeze({ kind: 'snd', panel, instanceId: owner.instanceId, generation: owner.generation, filename, sourceFingerprint: owner.sourceFingerprint,
      ownerDef, defHash: hash(fs.readFileSync(ownerDef)), fileKey: fileKey(filename), fileStamp: stamp(filename),
      namesHash: fs.existsSync(namesFile) ? hash(fs.readFileSync(namesFile)) : '', namesDocument, namesProblem,
      archive: require('./snd_reader').parseSndBuffer(bytes, filename) });
  }
  const SAME = { instanceId: 'Viewer instance', generation: 'Viewer binding', filename: 'file path', sourceFingerprint: 'SND content', ownerDef: 'character DEF',
    defHash: 'DEF content', fileKey: 'file identity', fileStamp: 'file', namesHash: 'sound names' };
  // Why the binding no longer holds, or '' while it does. A Viewer answering its own messages is not a change.
  function changed(binding, options = { whileBusy: true }) {
    let now;
    try { now = bind(binding.panel, options); } catch (error) { return error.message; }
    const field = Object.keys(SAME).find(name => now[name] !== binding[name]);
    return field ? SAME[field] + ' changed.' : '';
  }
  // At the release and when the review opens, a working Viewer is refused as well.
  const current = binding => changed(binding, { whileBusy: false }) === '';

  function press(panel, row) {
    const binding = bind(panel);
    const entry = binding.archive.entries[row?.archiveIndex];
    if (!row || Object.keys(row).sort().join('|') !== 'archiveIndex|group|index' || !Number.isSafeInteger(row.archiveIndex) || !entry ||
        entry.group !== row.group || entry.index !== row.index) throw new Error('The pressed sound is not that physical entry.');
    return { binding, selection: require('./snd_transfer_model').sndTransferSelectionItems(binding.archive, [row.archiveIndex]) };
  }

  // The end of the destination SND, in the gesture's {kind, id, position} form.
  function lastBoundary(archive) {
    const last = archive.entries[archive.entries.length - 1];
    if (!last) throw new Error('The destination SND has no sound to add after.');
    return { kind: 'between-sounds', id: last.group + ',' + last.index + '@' + last.archiveIndex, position: archive.entries.length };
  }
  function atEnd(binding, value) {
    const exact = lastBoundary(binding.archive);
    const checked = require('./snd_transfer_host').exactDestinationBoundary(binding.archive, value);
    if (checked.id !== exact.id || checked.position !== exact.position) throw new Error('The destination SND changed; that drop position is stale.');
    return Object.freeze(exact);
  }
  const boundary = (panel, value) => atEnd(bind(panel), value);
  const target = (panel, value) => { const binding = bind(panel); return { binding, boundary: atEnd(binding, value) }; };
  const append = panel => { const binding = bind(panel); return { binding, boundary: lastBoundary(binding.archive) }; };

  function compatible(source, destination) {
    if (source.panel === destination.panel) throw new Error('Release in a different SND Viewer.');
    if (source.fileKey === destination.fileKey || key(source.filename) === key(destination.filename)) throw new Error('Both viewers show the same file.');
  }

  function review(source, selection, destination, at) {
    const analysis = require('./snd_transfer_model').analyzeSndTransfer({ sourceArchive: source.archive, destinationArchive: destination.archive, selection });
    return Object.freeze({ kind: 'snd', source, destination, analysis, boundary: at });
  }

  const header = panel => { const owner = snapshot(panel); return owner ? { generation: owner.generation, sourceFingerprint: owner.sourceFingerprint } : null; };
  return Object.freeze({ kind: 'snd', header, bind, current, changed, press, target, append, boundary, compatible, review });
}

module.exports = { createSndGestureAdapter };
