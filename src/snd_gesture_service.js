'use strict';

// Host side of dragging (or sending) a sound from one ordinary SND Viewer to another, up to an editable review. The
// only writes are the review's confirmed copy and its Undo.
const path = require('path');
const vscode = require('vscode');
const { createAssetGestureCoordinator } = require('./asset_gesture_coordinator');
const { createSndGestureAdapter } = require('./snd_gesture_binding');

const viewer = () => require('./snd_viewer');
let service = null;

function create() {
  const adapter = createSndGestureAdapter({ snapshot: panel => viewer().sndGestureOwner(panel) });
  const coordinator = createAssetGestureCoordinator({ adapters: [adapter] });
  let liveUntil = 0, open = null;
  const post = (panel, message) => { try { Promise.resolve(panel.webview.postMessage(message)).catch(() => {}); } catch (_) {} };
  const say = (panel, text, idle = false) => post(panel, { type: 'sndGestureStatus', text, idle });
  const others = panel => viewer().sndGesturePanels().filter(other => other !== panel);

  function present(panel, reviewId) {
    if (open) { open.panel.reveal?.(); return say(panel, 'Finish or cancel the open SND transfer review first.', true); }
    try {
      const content = coordinator.useReview(reviewId);
      const why = () => ['source', 'destination'].map(side => { const text = adapter.changed(content[side]); return text && side + ' SND: ' + text; }).filter(Boolean).join(' ');
      const texts = { cancelled: 'Cancelled. Nothing was written.', closed: 'Review closed. Nothing was written.',
        copied: 'Copied the sound into the destination SND.', undone: 'The copy was undone.' };
      // At the write itself a working source is refused; the destination is held by the write.
      const strict = () => why() || (adapter.changed(content.source, { whileBusy: false }) && 'source SND: ' + adapter.changed(content.source, { whileBusy: false }));
      open = require('./snd_gesture_review').open(content, {
        changed: why, strict,
        wrote: outcome => say(panel, texts[outcome], true),
        closed: outcome => { open = null; say(panel, texts[outcome], true); }
      });
      open.from = panel; open.to = content.destination.panel;
      say(panel, 'Review open. Nothing is written.', true);
    } catch (error) { say(panel, error.message + ' Nothing was written.', true); }
    return undefined;
  }

  // The keyboard route: the same checks, with the destination picked from a list.
  async function send(panel, event) {
    const owner = viewer().sndGestureOwner(panel);
    if (!owner || Object.keys(event).sort().join('|') !== 'bindingGeneration|row|seq|sourceFingerprint|type' ||
      event.bindingGeneration !== owner.generation || event.sourceFingerprint !== owner.sourceFingerprint) return undefined;
    coordinator.cancel();
    const short = require('./sff_gesture_service').shortLabels;
    const items = others(panel).map(other => ({ panel: other, owner: viewer().sndGestureOwner(other) }))
      .filter(item => item.owner && path.resolve(item.owner.filename).toLowerCase() !== path.resolve(owner.filename).toLowerCase())
      .map(item => ({ label: short(owner.filename, item.owner.filename)?.[1] || item.owner.filename,
        description: item.owner.ownerDefs.length === 1 ? path.basename(item.owner.ownerDefs[0]) : 'no single character DEF', detail: item.owner.filename, panel: item.panel }));
    if (!items.length) return say(panel, 'Open the destination SND in another SND Viewer first.', true);
    const picked = await vscode.window.showQuickPick(items, { title: 'Send sound ' + event.row?.group + ',' + event.row?.index + ' to…', placeHolder: 'You review first. Nothing is copied.' });
    if (!picked) return undefined;
    const result = coordinator.direct(panel, event, picked.panel);
    if (result.status !== 'review') return say(panel, result.reason || 'Nothing was staged.', true);
    return present(panel, result.reviewId);
  }

  async function handle(panel, event) {
    if (event?.type === 'send') return send(panel, event);
    const result = coordinator.handle(panel, event);
    // The release lands on another page, so the pressed page is told that its press is over.
    const over = () => { for (const other of others(panel)) post(other, { type: 'sndGestureEnded' }); };
    // A release or cancel over a Viewer the drag never entered still ends it, so nothing can be dropped later.
    const offZone = result.status === 'ignored' && (event?.type === 'cancel' || (event?.type === 'release' && event.target === null));
    if (offZone && Date.now() < liveUntil) {
      liveUntil = 0; coordinator.cancel(); over();
      say(panel, 'Released off the drop zone. Nothing was staged.', true);
      for (const other of others(panel)) say(other, '', true);
      return undefined;
    }
    if (result.status === 'review' || result.status === 'cancelled') { liveUntil = 0; over(); }
    if (result.status === 'armed') { liveUntil = Date.now() + 15000; for (const other of others(panel)) post(other, { type: 'sndGestureArmed' }); }
    else if (result.status === 'entered') say(panel, 'Release to review.');
    else if (result.status === 'rejected') say(panel, result.reason);
    else if (result.status === 'ignored' && result.reason === 'stale page' && event?.type === 'press') say(panel, 'This Viewer is behind its file. Wait for it to refresh.', true);
    else if (result.status === 'cancelled') { say(panel, result.reason, true); for (const other of others(panel)) say(other, '', true); }
    else if (result.status === 'review') return present(panel, result.reviewId);
    return undefined;
  }

  function disposed(panel) {
    coordinator.disposed(panel);
    if (open && (open.from === panel || open.to === panel)) open.refresh();
  }

  return { handle, disposed };
}

const current = () => service || (service = create());
module.exports = {
  handle: (panel, event) => current().handle(panel, event),
  disposed: panel => service?.disposed(panel)
};
