'use strict';

// The AIR side of asset_gesture_coordinator. `snapshot(panel)` is the Viewer's record of what that panel shows
// (air_viewer.airGestureOwner).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const sha = value => crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
function fileKey(filename) {
  const stat = fs.statSync(filename, { bigint: true });
  return stat.ino ? stat.dev + ':' + stat.ino : fs.realpathSync.native(filename).toLowerCase();
}

const stamp = filename => { const stat = fs.statSync(filename, { bigint: true }); return stat.size + ':' + stat.mtimeNs; };

function createAirGestureAdapter({ snapshot, readSff }) {
  // The panel's exact AIR, DEF and SFF. `check` is the Viewer's own test that the DEF still assigns them unchanged.
  function bind(panel) {
    const owner = snapshot(panel);
    if (!owner || owner.unavailable) throw new Error('That AIR Viewer is no longer available.');
    if (owner.busy) throw new Error('This AIR Viewer is still saving or working. Try again in a moment.');
    if (owner.connected) throw new Error('Open this AIR from its own character DEF first.');
    if (!owner.ownerDef) throw new Error('Open this AIR from its character DEF first.');
    if (owner.dirty) throw new Error('Save or revert this AIR first.');
    if (owner.behind) throw new Error('VS Code has not reloaded this AIR since it was saved. Use Reload AIR from disk in its Viewer first.');
    const check = owner.check();
    if (!check) throw new Error('Open this AIR from its character DEF first.');
    check(owner.filename);
    return Object.freeze({ kind: 'air', panel, instanceId: owner.instanceId, generation: owner.generation, filename: path.resolve(owner.filename),
      sourceFingerprint: owner.sourceFingerprint, documentVersion: owner.documentVersion, ownerDef: path.resolve(owner.ownerDef),
      defFingerprint: owner.defHash, sffPath: owner.sffPath, sffFingerprint: owner.sffPath ? sha(fs.readFileSync(owner.sffPath)) : '',
      fileKey: fileKey(owner.filename), fileStamp: stamp(owner.filename), document: owner.document || null, text: owner.text });
  }
  const SAME = { instanceId: 'Viewer instance', generation: 'Viewer binding', filename: 'file path', sourceFingerprint: 'text', ownerDef: 'character DEF',
    defFingerprint: 'DEF content', sffPath: 'SFF path', sffFingerprint: 'SFF content', fileKey: 'file identity' };
  // Why the binding no longer holds, or '' while it does. bind() itself refuses unsaved, busy, closed and reassigned owners.
  function changed(binding) {
    let now;
    try { now = bind(binding.panel); } catch (error) { return error.message; }
    const field = Object.keys(SAME).find(key => now[key] !== binding[key]);
    if (field) return SAME[field] + ' changed.';
    // While the editor keeps one document, its version counts every edit, so it must not move at all.
    if (now.document === binding.document) {
      return now.documentVersion === binding.documentVersion ? '' : 'editor document version changed from ' + binding.documentVersion + ' to ' + now.documentVersion + '.';
    }
    // VS Code closes a clean document that no tab shows and numbers a reopened one afresh, so versions cannot be compared
    // across that. The text is already known equal and clean; the file must also not have been written in between.
    return now.fileStamp === binding.fileStamp ? '' : 'file was written while its editor document was closed or reopened.';
  }
  const current = binding => changed(binding) === '';

  function press(panel, row) {
    const binding = bind(panel);
    const range = require('./air_preview_model').actionSourceRanges(binding.text)[row?.physicalIndex];
    if (!row || Object.keys(row).sort().join('|') !== 'number|physicalIndex' || !Number.isSafeInteger(row.physicalIndex) || !range || range.number !== row.number) {
      throw new Error('The pressed Action is not that physical block.');
    }
    return { binding, selection: require('./air_transfer_model').airTransferSelectionItems(binding.text, [row.physicalIndex]) };
  }

  // The end of the destination AIR, in the gesture's {kind, id, position} form.
  function lastBoundary(text) {
    const ranges = require('./air_preview_model').actionSourceRanges(text), index = ranges.length - 1;
    if (index < 0) throw new Error('The destination AIR has no Action to add after.');
    return { kind: 'between-actions', id: 'action:' + ranges[index].number + '@' + index, position: index + 1 };
  }
  function boundary(panel, value) {
    const exact = lastBoundary(snapshot(panel).text);
    if (!value || Object.keys(value).sort().join('|') !== 'id|kind|position' || value.kind !== exact.kind || value.id !== exact.id || value.position !== exact.position) {
      throw new Error('The destination AIR changed; that drop position is stale.');
    }
    return Object.freeze(exact);
  }
  const target = (panel, value) => ({ binding: bind(panel), boundary: boundary(panel, value) });
  const append = panel => target(panel, lastBoundary(snapshot(panel)?.text || ''));

  function compatible(source, destination) {
    if (source.panel === destination.panel) throw new Error('Release in a different AIR Viewer.');
    if (source.fileKey === destination.fileKey || source.filename.toLowerCase() === destination.filename.toLowerCase()) throw new Error('Both viewers show the same file.');
  }

  // Exact texts and the existing analysis. Nothing is staged in a Transfer session and nothing is written.
  function review(source, selection, destination, at) {
    const archive = binding => binding.sffPath ? readSff(binding.sffPath) : null;
    const sourceSff = archive(source), destinationSff = archive(destination);
    const analysis = require('./air_transfer_model').analyzeAirTransfer({ sourceText: source.text, destinationText: destination.text, selection,
      dependencyMode: 'animation-only', ...(sourceSff ? { sourceSff } : {}), ...(destinationSff ? { destinationSff } : {}) });
    const placement = Object.freeze({ kind: at.kind, targetPhysicalIndex: at.position - 1, targetId: at.id, position: at.position });
    return Object.freeze({ kind: 'air', source, destination, analysis, placement, sourceSff, destinationSff });
  }

  const header = panel => { const owner = snapshot(panel); return owner ? { generation: owner.generation, sourceFingerprint: owner.sourceFingerprint } : null; };
  return Object.freeze({ kind: 'air', header, bind, current, changed, press, target, append, boundary, compatible, review });
}

module.exports = { createAirGestureAdapter };
