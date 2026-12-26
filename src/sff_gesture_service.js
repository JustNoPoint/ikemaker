'use strict';

// Joins ordinary SFF Viewers to the gesture coordinator and, for a completed gesture, to the existing Quick Transfer
// queue and decisions. Writing happens only from the final confirmation, through the existing Quick Transfer build
// and adoption path.
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { createAssetGestureCoordinator } = require('./asset_gesture_coordinator');
const { createSffGestureAdapter } = require('./sff_gesture_binding');
const { hash } = require('./mutation_safety');

const viewer = () => require('./sff_viewer');
const canonical = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);

// Windows cuts the middle out of a long line in a modal, which can hide the only folder that differs. These are the
// two paths from where they part, short enough to stay whole, or null when the short forms would look alike.
function shortLabels(first, second) {
  const parts = [first, second].map(filename => path.resolve(filename).split(path.sep));
  if (canonical(first) === canonical(second)) return null;
  const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  let common = 0;
  while (common < Math.min(parts[0].length, parts[1].length) - 1 && same(parts[0][common], parts[1][common])) common++;
  const cut = segment => segment.length > 16 ? segment.slice(0, 7) + '…' + segment.slice(-8) : segment;
  const labels = parts.map(all => {
    const rest = all.slice(common);
    return (rest.length > 3 ? [rest[0], '…', ...rest.slice(-2)] : rest).map(cut).join(path.sep);
  });
  return same(labels[0], labels[1]) ? null : labels;
}
// The whole path on indented lines short enough to stay whole.
const wrapped = filename => (filename.match(/[^\\/]*[\\/]|[^\\/]+$/g) || []).flatMap(piece => piece.match(/.{1,70}/g))
  .reduce((lines, piece) => (lines.length && lines[lines.length - 1].length + piece.length <= 70 ? (lines[lines.length - 1] += piece) : lines.push(piece), lines), [])
  .map(line => '      ' + line).join('\n');
let service = null;

// The DEF as saved on disk, and only while the editor holds no unsaved change to it.
function assignedSff(ownerDef) {
  const open = (vscode.workspace.textDocuments || []).find(document => document.fileName && canonical(document.fileName) === canonical(ownerDef));
  if (open?.isDirty) throw new Error('Save the character DEF first.');
  return require('./related_work').resolveAssigned(ownerDef).sff || '';
}

function create() {
  const adapter = createSffGestureAdapter({ snapshot: panel => viewer().sffGestureOwner(panel), assigned: assignedSff });
  const coordinator = createAssetGestureCoordinator({ adapters: [adapter] });
  // `presenting` covers an actual review only. `liveUntil` is while a pressed sprite can still be dropped.
  let presenting = false, liveUntil = 0;
  const post = (panel, message) => { try { Promise.resolve(panel.webview.postMessage(message)).catch(() => {}); } catch (_) {} };
  const say = (panel, text, idle = false) => post(panel, { type: 'sffGestureStatus', text, idle });
  const others = panel => viewer().sffGesturePanels().filter(other => other !== panel);
  // Notifications are not awaited: one left unanswered must not hold up the next transfer.
  const notify = (kind, text, button, chosen) => {
    try { Promise.resolve(vscode.window[kind](text, ...(button ? [button] : []))).then(choice => button && choice === button ? chosen() : undefined).catch(() => {}); } catch (_) {}
  };
  // What was reviewed: each physical source row and the ID it resolved to.
  const describe = (items, archive) => {
    const lines = items.slice(0, 4).map(item => {
      const sprite = archive.sprites[item.sourcePhysicalIndex];
      const source = sprite.group + ',' + sprite.number + ' (physical #' + item.sourcePhysicalIndex + ')';
      if (item.action !== 'copy') return source + ' skipped';
      return source + ' → ' + item.destinationIdentity + (Number.isSafeInteger(item.destinationPhysicalIndex) ? ' (replacing physical #' + item.destinationPhysicalIndex + ')' : '');
    });
    return lines.join('; ') + (items.length > lines.length ? '; and ' + (items.length - lines.length) + ' more' : '');
  };
  // The physical row the build plan gives each copied sprite. IDs can repeat, so a row is never looked up by ID.
  const plannedRows = (resolution, specification) => new Map(resolution.items.filter(item => item.action === 'copy').map(item => {
    const rows = (specification?.sprites || []).flatMap((sprite, index) => sprite?.source?.provenance?.sourceIdentity === item.id ? [index] : []);
    const sprite = specification?.sprites?.[rows[0]];
    if (rows.length !== 1 || sprite.group + ',' + sprite.number !== item.destinationIdentity || (item.identityAction === 'replace-existing' && rows[0] !== item.destinationPhysicalIndex)) {
      throw new Error('The build plan does not place ' + item.destinationIdentity + ' on one exact physical row. Nothing was written.');
    }
    return [item.id, rows[0]];
  }));
  // Everything the final confirmation states about what will be written.
  const confirmation = (review, reviewed, planned, notes = [], checked = []) => {
    const { source, destination } = review.session, { resolution, sourceArchive, destinationArchive } = reviewed;
    const palette = index => { const entry = destinationArchive.palettes[index]; return entry ? entry.group + ',' + entry.number : '?'; };
    const lines = resolution.items.map(item => {
      const sprite = sourceArchive.sprites[item.sourcePhysicalIndex], name = sprite.group + ',' + sprite.number + ' (source physical #' + sprite.index + ', ' + sprite.width + '×' + sprite.height + ')';
      if (item.action !== 'copy') return name + ' · skipped';
      const replaced = item.identityAction === 'replace-existing' ? destinationArchive.sprites[item.destinationPhysicalIndex] : null;
      const axes = replaced && item.axisAction === 'preserve-destination' ? replaced : sprite;
      // Which of the sprites sharing that ID is replaced.
      const copies = replaced ? destinationArchive.sprites.filter(other => other.group === replaced.group && other.number === replaced.number) : [];
      const where = replaced ? 'replaces destination physical #' + replaced.index + ' (copy ' + (copies.indexOf(replaced) + 1) + ' of ' + copies.length + ' with ID ' + replaced.group + ',' + replaced.number + ', now axis ' + replaced.axisX + ',' + replaced.axisY + ')'
        : 'new destination physical #' + planned.get(item.id);
      const id = { 'manual-identity': 'ID entered by you', 'add-next-free': 'next free ID', 'replace-existing': 'replacing the existing ID', 'preserve-identity': 'same ID as the source' }[item.identityAction] || item.identityAction;
      const colors = item.paletteAction === 'import-source-palette' ? 'source palette imported as ' + item.destinationPaletteIndex.group + ',' + item.destinationPaletteIndex.number
        : Number.isSafeInteger(item.destinationPaletteIndex) ? 'destination palette ' + palette(item.destinationPaletteIndex) : item.paletteAction;
      const link = { 'direct-copy': 'own pixels', 'preserve-link': 'link kept', 'flatten-copy': 'link flattened' }[item.linkAction] || item.linkAction;
      const stored = viewer().sffSpriteReviewRecord(source.fileIdentity, sprite.group + ',' + sprite.number);
      const kept = stored && [stored.customName ? 'name "' + stored.customName + '"' : '', stored.note ? 'note' : '', stored.flags?.length ? 'flags' : ''].filter(Boolean).join(', ');
      return name + ' → ' + item.destinationIdentity + ' · ' + where + '\n    ' + id + ' · axis ' + axes.axisX + ',' + axes.axisY + (axes === sprite ? ' from the source' : ' kept from the destination') +
        ' · ' + colors + ' · ' + link + (checked.find(row => row.id === item.id)?.colors ? '\n    ' + checked.find(row => row.id === item.id).colors : '') + '\n    ' + (kept ? 'Not copied: ' + kept : 'No stored name, note or flags on the source sprite');
    });
    if (lines.length > 12) lines.splice(12, lines.length, '… and ' + (lines.length - 12) + ' more, decided in the previous step');
    const files = [source.fileIdentity, destination.fileIdentity], defs = [review.owners.source.ownerDef, review.owners.destination.ownerDef];
    const sffNames = shortLabels(...files);
    // One character DEF may assign both archives; that is one file, not an ambiguity.
    const defNames = canonical(defs[0]) === canonical(defs[1]) ? [path.basename(defs[0]) + ' (the same file for both)', path.basename(defs[1]) + ' (the same file for both)'] : shortLabels(...defs);
    if (!sffNames || !defNames) return null;
    return ['Source SFF: ' + sffNames[0], 'Destination SFF: ' + sffNames[1], 'Source DEF: ' + defNames[0], 'Destination DEF: ' + defNames[1], '',
      ...(require('./sff_transfer_color_check').colorWarning(checked) ? [require('./sff_transfer_color_check').colorWarning(checked), ''] : []),
      ...lines, ...(resolution.items.filter(item => item.action === 'copy').length === 1 ? ['After writing you can set the destination name and note, as a separate optional step.'] : []), '', ...notes, 'Only the destination SFF is written. The source is not changed. Undo is in the destination Viewer while it stays open; use Make Backup for a permanent copy.', '',
      'Full paths:', 'Source SFF', wrapped(files[0]), 'Destination SFF', wrapped(files[1]), 'Source DEF', wrapped(defs[0]), 'Destination DEF', wrapped(defs[1])].join('\n');
  };
  // Another name for the destination bytes would make a write change, or silently split, something else.
  const aliased = filename => { const stat = fs.lstatSync(filename); return stat.isSymbolicLink() || stat.nlink > 1; };
  // A Viewer is briefly busy after a row is selected. Give it up to three seconds before judging it.
  const idle = async (...panels) => {
    for (let step = 0; step < 60 && panels.some(item => viewer().sffGestureOwner(item)?.busy); step += 1) await new Promise(resolve => setTimeout(resolve, 50));
  };

  async function present(panel, reviewId, destinationPanel) {
    if (presenting) return say(panel, 'Finish the open transfer review first.', true);
    presenting = true;
    try {
      const review = coordinator.useReview(reviewId);
      const current = () => coordinator.stillCurrent(review);
      const changed = () => new Error('The source, destination or a character DEF changed. Nothing was staged.');
      const { readSff } = require('./sff_reader'), quick = require('./sff_quick_transfer');
      const { source, destination } = review.session;
      const sourceArchive = readSff(source.fileIdentity), destinationArchive = readSff(destination.fileIdentity);
      const rows = await quick.pickSprites(sourceArchive, destinationArchive, { queued: review.request.selection.map(item => item.physicalIndex) });
      if (!rows?.length) return say(panel, 'Transfer cancelled. Nothing was written.', true);
      await idle(...viewer().sffGesturePanels());
      if (!current()) throw changed();
      const selection = require('./sff_browser').transferSelectionItems(sourceArchive, rows);
      // The review holds normalized endpoints; the session builder takes the plain five fields.
      const plain = ({ kind, entityIdentity, fileIdentity, fingerprint, label }) => ({ kind, entityIdentity, fileIdentity, fingerprint, label });
      const session = quick.standaloneReview(plain(source), plain(destination), selection);
      const unwritten = text => { say(panel, text + ' Nothing was written.', true); notify('showInformationMessage', text + ' Nothing was written.'); };
      let reviewed;
      try { reviewed = await quick.reviewQuickSprites(vscode, session, current, rows); }
      catch (error) { if (error.transferRefusal) return unwritten(error.message); throw error; }
      if (!reviewed) return say(panel, 'Transfer cancelled. Nothing was written.', true);
      const copied = reviewed.resolution.items.filter(item => item.action === 'copy').length;
      const detail = describe(reviewed.resolution.items, reviewed.sourceArchive);
      if (!copied) return unwritten('Every reviewed sprite is skipped.');
      const target = destination.fileIdentity;
      const problem = () => {
        if (!current()) return 'The source, destination or a character DEF changed, or a Viewer is no longer clean.';
        if (require('./sff_viewer').sffArchivePendingEdits(target)) return 'Another Viewer of the destination is busy or has unsaved changes.';
        if (aliased(target)) return 'The destination file is linked under another name.';
        return '';
      };
      let refused = '';
      let planned = null;
      const confirm = async ({ prepared, rows: checked }) => {
        try { planned = plannedRows(reviewed.resolution, prepared.generated.specification); }
        catch (error) { refused = error.message.replace(' Nothing was written.', ''); return false; }
        await idle(...viewer().sffGesturePanels());
        refused = problem();
        if (refused) return false;
        const stated = confirmation(review, reviewed, planned, prepared.v20?.notes, checked);
        if (!stated) { refused = 'The source and destination paths look the same in the short form the confirmation shows. Rename a folder so they differ.'; return false; }
        const answer = await vscode.window.showWarningMessage('Apply ' + copied + ' sprite(s) to ' + path.basename(target) + '?', { modal: true, detail: stated }, 'Apply verified sprites');
        if (answer !== 'Apply verified sprites') { refused = 'Apply cancelled.'; return false; }
        await idle(...viewer().sffGesturePanels());
        // Checked last, with nothing awaited between here and the writer's own target check.
        refused = problem();
        return !refused;
      };
      say(panel, 'Checking a private copy before asking to apply…');
      let followUp = '', finished = null;
      const outcome = await quick.applyReviewedQuickSprites(vscode, session, reviewed, async ({ result }) => {
        // The file is written from here on; a failure below must not be reported as nothing written.
        try {
          const after = fs.readFileSync(target), first = reviewed.resolution.items.find(item => item.action === 'copy');
          if (require('crypto').createHash('sha256').update(after).digest('hex').toUpperCase() !== String(result.candidateHash).toUpperCase()) throw new Error('the destination changed again');
          const physicalIndex = planned.get(first.id), written = readSff(target).sprites[physicalIndex];
          if (!written || written.group + ',' + written.number !== first.destinationIdentity) throw new Error('the written row is not where the build plan put it');
          // Fingerprints of what was just written and reviewed, for the optional name and note step.
          if (copied === 1) finished = { id: first.destinationIdentity, sourceId: sourceArchive.sprites[first.sourcePhysicalIndex].group + ',' + sourceArchive.sprites[first.sourcePhysicalIndex].number,
            source: { sff: source.fileIdentity, sffHash: hash(reviewed.sourceArchive.buffer), def: review.owners.source.ownerDef, defHash: hash(fs.readFileSync(review.owners.source.ownerDef)) },
            destination: { sff: target, sffHash: hash(after), def: review.owners.destination.ownerDef, defHash: hash(fs.readFileSync(review.owners.destination.ownerDef)), panel: destinationPanel },
            shortName: (shortLabels(source.fileIdentity, target) || [null, path.basename(target)])[1], wrapped };
          await viewer().recordSffArchiveAdoption(destinationPanel, target, { before: reviewed.destinationArchive.buffer, after, afterSelection: { physicalIndex, group: written.group, number: written.number } });
        } catch (error) { followUp = ' Reopen the destination Viewer (' + error.message + ').'; }
      }, { confirm, quiet: true, stillAllowed: problem });
      if (!outcome.applied) return unwritten(refused || 'Apply cancelled.');
      const done = 'Applied: ' + detail + '.' + followUp;
      say(panel, done, true);
      notify('showInformationMessage', 'Applied ' + copied + ' sprite(s) and skipped ' + (reviewed.resolution.items.length - copied) + ' from ' + path.basename(source.fileIdentity) + ' to ' +
        path.basename(target) + ': ' + detail + '. Undo is in the destination Viewer.' + followUp,
        finished && 'Name and note…', () => require('./sff_gesture_metadata').offer(finished));
    } catch (error) {
      say(panel, error.message, true);
      notify('showErrorMessage', 'SFF sprite transfer: ' + error.message);
    } finally { presenting = false; }
  }

  // The keyboard and menu route: the same checks, with the destination picked from a list.
  async function send(panel, event) {
    const owner = viewer().sffGestureOwner(panel);
    if (!owner || Object.keys(event).sort().join('|') !== 'bindingGeneration|row|seq|sourceFingerprint|type' ||
      event.bindingGeneration !== owner.generation || event.sourceFingerprint !== owner.sourceFingerprint) return;
    coordinator.cancel();
    const items = others(panel).map(other => ({ panel: other, owner: viewer().sffGestureOwner(other) }))
      .filter(item => item.owner && canonical(item.owner.filename) !== canonical(owner.filename))
      .map(item => ({ label: path.basename(item.owner.filename), description: item.owner.ownerDef ? path.basename(item.owner.ownerDef) : 'no character DEF', detail: item.owner.filename, panel: item.panel }));
    if (!items.length) return say(panel, 'Open the destination SFF in another SFF Viewer first.', true);
    const picked = await vscode.window.showQuickPick(items, { title: 'Send sprite ' + event.row?.group + ',' + event.row?.number + ' to…', placeHolder: 'You review before anything is written.' });
    if (!picked) return;
    await idle(panel, picked.panel);
    const result = coordinator.direct(panel, event, picked.panel);
    if (result.status !== 'review') return say(panel, result.reason || 'Nothing was staged.', true);
    return present(panel, result.reviewId, picked.panel);
  }

  async function handle(panel, event) {
    if (event?.type === 'send') return send(panel, event);
    const result = coordinator.handle(panel, event);
    // The release lands on another page, so the pressed page is told that its press is over.
    const over = () => { for (const other of others(panel)) post(other, { type: 'sffGestureEnded' }); };
    if (result.status === 'review' || result.status === 'cancelled') over();
    // A release or cancel over a Viewer the drag never entered still ends it, so nothing can be dropped later.
    const offZone = result.status === 'ignored' && (event?.type === 'cancel' || (event?.type === 'release' && event.target === null));
    if (offZone && Date.now() < liveUntil) {
      liveUntil = 0; coordinator.cancel(); over();
      say(panel, 'Released off the drop zone. Nothing was staged.', true);
      for (const other of others(panel)) say(other, '', true);
      return undefined;
    }
    if (result.status === 'armed') liveUntil = Date.now() + 15000;
    else if (result.status === 'cancelled' || result.status === 'review') liveUntil = 0;
    if (result.status === 'armed') for (const other of others(panel)) post(other, { type: 'sffGestureArmed' });
    else if (result.status === 'entered') say(panel, 'Release to review.');
    else if (result.status === 'rejected') say(panel, result.reason);
    else if (result.status === 'cancelled') { say(panel, result.reason, true); for (const other of others(panel)) say(other, '', true); }
    else if (result.status === 'review') return present(panel, result.reviewId, panel);
    return undefined;
  }

  return { handle, disposed: panel => coordinator.disposed(panel) };
}

const current = () => service || (service = create());
module.exports = {
  shortLabels,
  handle: (panel, event) => current().handle(panel, event),
  disposed: panel => service?.disposed(panel)
};
