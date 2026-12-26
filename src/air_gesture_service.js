'use strict';

// Host side of dragging (or sending) an Action from one ordinary AIR Viewer to another, up to an editable review.
// The only writes are the review's confirmed editor edit and, with imports, its confirmed paired save.
const path = require('path');
const vscode = require('vscode');
const { createAssetGestureCoordinator } = require('./asset_gesture_coordinator');
const { createAirGestureAdapter } = require('./air_gesture_binding');

const viewer = () => require('./air_viewer');
let service = null;

function create() {
  const adapter = createAirGestureAdapter({ snapshot: panel => viewer().airGestureOwner(panel), readSff: filename => require('./sff_reader').readSff(filename) });
  const coordinator = createAssetGestureCoordinator({ adapters: [adapter] });
  let liveUntil = 0, open = null;
  const post = (panel, message) => { try { Promise.resolve(panel.webview.postMessage(message)).catch(() => {}); } catch (_) {} };
  const say = (panel, text, idle = false) => post(panel, { type: 'airGestureStatus', text, idle });
  const others = panel => viewer().airGesturePanels().filter(other => other !== panel);

  // The success message describes the destination text as copied. Undo or any later edit of it makes that obsolete.
  let success = null;
  const forget = () => { success?.watch?.dispose(); success = null; };
  function succeeded(panel, filename) {
    forget();
    say(panel, 'Copied into the destination editor. Save or Auto Save applies now.', true);
    const key = path.resolve(filename).toLowerCase(), same = document => path.resolve(document.fileName).toLowerCase() === key;
    const copied = vscode.workspace.textDocuments.find(same)?.getText();
    success = { watch: vscode.workspace.onDidChangeTextDocument?.(({ document }) => {
      if (same(document) && document.getText() !== copied) { forget(); say(panel, '', true); }
    }) };
  }

  function present(panel, reviewId) {
    if (open) { open.panel.reveal?.(); return say(panel, 'Finish or cancel the open AIR transfer review first.', true); }
    try {
      const content = coordinator.useReview(reviewId);
      forget();
      // What the Viewer's status line says once something was written, at once and again when the review closes.
      const texts = { saved: 'Saved the destination SFF and AIR.', restored: 'Both originals were restored.',
        incomplete: 'The paired save needs attention: recovery was incomplete or not confirmed.' };
      let refreshProblem = '';
      const written = outcome => texts[outcome] + (refreshProblem ? ' A Viewer was not fully refreshed; see the review.' : '');
      open = require('./air_gesture_review').open(content, {
        current: () => coordinator.stillCurrent(content),
        reason: () => ['source', 'destination'].map(side => { const why = adapter.changed(content[side]); return why && side + ' AIR: ' + why; }).filter(Boolean).join(' '),
        wrote: (outcome, refresh) => { refreshProblem = refresh; say(panel, written(outcome), true); },
        closed: outcome => {
          open = null;
          if (outcome === 'applied') return succeeded(panel, content.destination.filename);
          say(panel, outcome === 'cancelled' ? 'Cancelled. Nothing was written.' : texts[outcome] ? written(outcome) : 'Review closed. Nothing was written.', true);
        }
      });
      open.from = panel; open.to = content.destination.panel;
      say(panel, 'Review open. Nothing is written yet.', true);
    } catch (error) { say(panel, error.message + ' Nothing was written.', true); }
  }

  // The keyboard and menu route: the same checks, with the destination picked from a list.
  async function send(panel, event) {
    const owner = viewer().airGestureOwner(panel);
    if (!owner || Object.keys(event).sort().join('|') !== 'bindingGeneration|row|seq|sourceFingerprint|type' ||
      event.bindingGeneration !== owner.generation || event.sourceFingerprint !== owner.sourceFingerprint) return;
    coordinator.cancel();
    const short = require('./sff_gesture_service').shortLabels;
    const items = others(panel).map(other => ({ panel: other, owner: viewer().airGestureOwner(other) }))
      .filter(item => item.owner && path.resolve(item.owner.filename).toLowerCase() !== path.resolve(owner.filename).toLowerCase())
      .map(item => ({ label: short(owner.filename, item.owner.filename)?.[1] || item.owner.filename,
        description: item.owner.ownerDef ? path.basename(item.owner.ownerDef) : 'no character DEF', detail: item.owner.filename, panel: item.panel }));
    if (!items.length) return say(panel, 'Open the destination AIR in another AIR Viewer first.', true);
    const picked = await vscode.window.showQuickPick(items, { title: 'Send Action ' + event.row?.number + ' to…', placeHolder: 'You review before anything is copied.' });
    if (!picked) return;
    const result = coordinator.direct(panel, event, picked.panel);
    if (result.status !== 'review') return say(panel, result.reason || 'Nothing was staged.', true);
    return present(panel, result.reviewId);
  }

  async function handle(panel, event) {
    if (event?.type === 'send') return send(panel, event);
    const result = coordinator.handle(panel, event);
    // The release lands on another page, so the pressed page is told that its press is over.
    const over = () => { for (const other of others(panel)) post(other, { type: 'airGestureEnded' }); };
    // A release or cancel over a Viewer the drag never entered still ends it, so nothing can be dropped later.
    const offZone = result.status === 'ignored' && (event?.type === 'cancel' || (event?.type === 'release' && event.target === null));
    if (offZone && Date.now() < liveUntil) {
      liveUntil = 0; coordinator.cancel(); over();
      say(panel, 'Released off the drop zone. Nothing was staged.', true);
      for (const other of others(panel)) say(other, '', true);
      return undefined;
    }
    if (result.status === 'review' || result.status === 'cancelled') { liveUntil = 0; over(); }
    if (result.status === 'armed') { liveUntil = Date.now() + 15000; for (const other of others(panel)) post(other, { type: 'airGestureArmed' }); }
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
