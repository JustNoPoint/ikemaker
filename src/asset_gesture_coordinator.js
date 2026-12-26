'use strict';

// Host authority for "press in one asset viewer, release over a target in another". A webview only learns of its own
// pointer, so each side reports what it sees and the host joins them. A completed gesture yields a single-use review of
// exact identities; nothing is staged, committed or written here. Asset kinds plug in through adapters.
//
// Page messages (exact fields; identity comes from the panel object the host received them on, never from the message):
//   all      { type, seq, bindingGeneration, sourceFingerprint, pointerId }
//   press    + row                  a primary press on a row
//   down                            any other pointerdown
//   over     + buttons, target      a move; target is the drop target under the pointer, or null
//   release  + buttons, button, target
//   cancel                          pointercancel or Escape
const HEADER = ['type', 'seq', 'bindingGeneration', 'sourceFingerprint', 'pointerId'];
const FIELDS = { press: ['row'], down: [], over: ['buttons', 'target'], release: ['buttons', 'button', 'target'], cancel: [] };

const wellFormed = message => Boolean(message && typeof message === 'object' && Object.hasOwn(FIELDS, message.type) &&
  Object.keys(message).sort().join('|') === [...HEADER, ...FIELDS[message.type]].sort().join('|') &&
  Number.isSafeInteger(message.seq) && message.seq > 0 && Number.isSafeInteger(message.pointerId));
const sameBoundary = (left, right) => Boolean(left && right) && ['kind', 'id', 'position'].every(key => left[key] === right[key]) && Object.keys(right).length === 3;
const result = (status, reason) => reason ? { status, reason } : { status };

function createAssetGestureCoordinator({ adapters, now = Date.now, id = () => require('crypto').randomUUID(), gestureMs = 15000, reviewMs = 120000 }) {
  const sequences = new WeakMap();
  const consumed = new WeakMap();
  let gesture = null, review = null;

  const owning = panel => {
    for (const adapter of adapters) { const header = adapter.header(panel); if (header) return { adapter, header }; }
    return null;
  };
  const end = reason => { gesture = null; return result('cancelled', reason); };
  const withdraw = panel => { if (gesture?.entry?.panel === panel) gesture.entry = null; };
  const involved = panel => gesture && (gesture.panel === panel || gesture.entry?.panel === panel);
  const fresh = (adapter, binding) => { try { return adapter.current(binding) === true; } catch (_) { return false; } };

  function press(panel, adapter, message) {
    gesture = null;
    try {
      const { binding, selection } = adapter.press(panel, message.row);
      gesture = { panel, adapter, binding, selection, expires: now() + gestureMs, entry: null, refused: new WeakSet() };
      return result('armed');
    } catch (error) { return result('rejected', error.message); }
  }

  function over(panel, adapter, message) {
    if (panel === gesture.panel) return result('ignored');
    // A move without the primary button is a hover; it also takes back an earlier held entry.
    if (!(message.buttons & 1) || message.target === null) { withdraw(panel); return result('ignored'); }
    // One refusal per viewer and gesture, so later moves do not read its files again.
    if (gesture.refused.has(panel)) return result('ignored');
    if (adapter.kind !== gesture.adapter.kind) { gesture.refused.add(panel); return result('rejected', 'The target is a different asset kind.'); }
    try {
      // Binding reads files, so do it once per entered page; later moves only check the target. Release rechecks both ends.
      const held = gesture.entry, generation = message.bindingGeneration;
      if (held && held.panel === panel && held.generation === generation) {
        held.boundary = adapter.boundary(panel, message.target);
        held.pointerId = message.pointerId;
        return result('entered');
      }
      const { binding, boundary } = adapter.target(panel, message.target);
      adapter.compatible(gesture.binding, binding);
      gesture.entry = { panel, binding, boundary, generation, pointerId: message.pointerId };
      return result('entered');
    } catch (error) { withdraw(panel); gesture.refused.add(panel); return result('rejected', error.message); }
  }

  function release(panel, message) {
    if (message.button !== 0 || (message.buttons & 1)) return result('ignored');
    if (panel === gesture.panel) return end('Released at the source.');
    const entry = gesture.entry;
    // A release this host never saw enter held is a stray.
    if (!entry || entry.panel !== panel || entry.pointerId !== message.pointerId) return result('ignored');
    if (!sameBoundary(entry.boundary, message.target)) return end('Released away from the entered target.');
    const { adapter, binding, selection } = gesture;
    if (!fresh(adapter, binding) || !fresh(adapter, entry.binding)) return end('The source or destination changed during the gesture.');
    gesture = null;
    return offer(adapter, binding, selection, entry.binding, entry.boundary);
  }

  function offer(adapter, source, selection, destination, boundary) {
    try {
      const content = adapter.review(source, selection, destination, boundary);
      review = { id: id(), adapter, source, destination, content, expires: now() + reviewMs };
      return { status: 'review', reviewId: review.id };
    } catch (error) { return result('cancelled', error.message); }
  }

  // Without a drag (keyboard or menu): the host picked the destination panel itself.
  function direct(sourcePanel, message, destinationPanel) {
    gesture = null;
    const from = owning(sourcePanel), to = owning(destinationPanel);
    if (!from || !to || from.adapter !== to.adapter) return result('rejected', 'Choose two viewers of the same asset kind.');
    try {
      const adapter = from.adapter, source = adapter.press(sourcePanel, message.row);
      const target = adapter.append(destinationPanel);
      adapter.compatible(source.binding, target.binding);
      return offer(adapter, source.binding, source.selection, target.binding, target.boundary);
    } catch (error) { return result('rejected', error.message); }
  }

  function handle(panel, message) {
    const owner = owning(panel);
    if (!owner) return result('ignored', 'not a bound viewer');
    if (!wellFormed(message)) return result('rejected', 'malformed message');
    // A message from a page this viewer has since replaced says nothing about the current one.
    if (message.bindingGeneration !== owner.header.generation || message.sourceFingerprint !== owner.header.sourceFingerprint) return result('ignored', 'stale page');
    const seen = sequences.get(panel);
    if (seen && seen.generation === owner.header.generation && message.seq <= seen.seq) return result('ignored', 'replayed or out-of-order message');
    sequences.set(panel, { generation: owner.header.generation, seq: message.seq });
    if (message.type === 'press') return press(panel, owner.adapter, message);
    if (!gesture) return result('ignored');
    if (message.type === 'down') return end('Another pointer press.');
    if (message.type === 'cancel') return involved(panel) ? end('Cancelled.') : result('ignored');
    if (now() >= gesture.expires) return end('The gesture expired.');
    return message.type === 'over' ? over(panel, owner.adapter, message) : release(panel, message);
  }

  function useReview(reviewId) {
    if (!review || review.id !== reviewId) throw new Error('That transfer review is no longer available.');
    const taken = review;
    review = null;
    consumed.set(taken.content, taken);
    if (now() >= taken.expires) throw new Error('That transfer review expired.');
    if (!fresh(taken.adapter, taken.source) || !fresh(taken.adapter, taken.destination)) throw new Error('The source or destination changed since the release. Repeat the gesture.');
    return taken.content;
  }

  // For a consumed review that the person is still deciding on.
  const stillCurrent = content => { const taken = consumed.get(content); return Boolean(taken) && fresh(taken.adapter, taken.source) && fresh(taken.adapter, taken.destination); };

  // Call when a viewer closes or is rebound.
  function disposed(panel) {
    if (involved(panel)) gesture = null;
    if (review && (review.source.panel === panel || review.destination.panel === panel)) review = null;
    sequences.delete(panel);
  }

  return Object.freeze({ handle, direct, useReview, stillCurrent, disposed, cancel: () => { gesture = null; review = null; } });
}

module.exports = { createAssetGestureCoordinator };
