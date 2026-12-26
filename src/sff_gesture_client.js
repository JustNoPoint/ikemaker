'use strict';

// The ordinary SFF Viewer page's part of a cross-Viewer sprite drag. It reports only what this page's own pointer
// does; the host decides what that means. A press reaches only the pressed page, and the held move and release reach
// the page under the pointer (evidence-T1b/NATIVE.md), so neither side waits for the other's events.
function client(readExplorerFiles, fileDropTarget, droppedPaths) {
  const stage = document.getElementById('stage');
  if (!stage || model.transfer) return;
  const bar = document.createElement('section');
  bar.id = 'sffGestureBar';
  bar.setAttribute('aria-label', 'Transfer a sprite between SFF Viewers');
  bar.style.cssText = 'display:flex;flex:none;flex-wrap:wrap;align-items:stretch;gap:4px;margin:4px 0;user-select:none;-webkit-user-select:none';
  const grab = document.createElement('button');
  grab.id = 'sffGestureGrab'; grab.type = 'button'; grab.className = 'tool'; grab.draggable = false;
  grab.title = 'Drag onto the drop zone of another SFF Viewer. Enter or Space lists the open Viewers instead.';
  grab.style.cssText = 'cursor:grab;touch-action:none;-webkit-user-drag:none';
  const send = document.createElement('button');
  send.id = 'sffGestureSend'; send.type = 'button'; send.className = 'tool'; send.textContent = 'Send to…';
  send.title = 'Choose another open SFF Viewer for the displayed sprite';
  const zone = document.createElement('div');
  zone.id = 'sffGestureZone'; zone.setAttribute('role', 'button'); zone.tabIndex = 0;
  const invite = '⤓ Drop PNGs or a sprite here';
  zone.textContent = invite;
  zone.title = 'Drop a sprite dragged from another SFF Viewer, or PNG files to review in Quick Add or Advanced Creator. Click to open Quick Add. If a file drag crosses VS Code tabs or side bars, hold Shift until the pointer is over this page.';
  zone.style.cssText = 'flex:1 1 140px;min-height:28px;display:flex;align-items:center;justify-content:center;border:2px dashed;border-radius:3px;padding:2px 6px;cursor:pointer';
  const status = document.createElement('span');
  status.id = 'sffGestureStatus'; status.setAttribute('role', 'status');
  status.style.cssText = 'flex:1 0 100%;font-size:smaller';
  bar.append(grab, send, zone, status);
  // The stage can share a side-by-side row with the layer preview; the bar goes above that row, not inside it.
  const block = stage.parentNode.classList.contains('preview') ? stage : stage.parentNode;
  block.parentNode.insertBefore(bar, block);

  let sequence = 0, localPress = false, pressedHandle = false, heldOver = false, armedTimer = 0, waiting = false;
  const post = (type, extra = {}) => {
    // Time based so that a reloaded page never repeats a number the host has seen.
    sequence = Math.max(sequence + 1, Date.now());
    vscode.postMessage({ type: 'sffGesture', event: { type, seq: sequence, bindingGeneration: model.bindingGeneration, sourceFingerprint: model.sourceFingerprint, ...extra } });
  };
  const row = () => ({ physicalIndex: selected.index, group: selected.group, number: selected.number });
  const appendBoundary = () => {
    const last = model.sprites.reduce((found, sprite) => !found || sprite.index > found.index ? sprite : found, null);
    return last ? { kind: 'between-sprites', id: last.group + ',' + last.number + '@' + last.index, position: last.index + 1 } : null;
  };
  const label = () => {
    const text = selected ? '⠿ Drag ' + selected.group + ',' + selected.number + ' · #' + selected.index : '⠿ No sprite';
    if (grab.textContent !== text) grab.textContent = text;
    grab.disabled = send.disabled = !selected;
  };
  // PNG files go to the same review as in the Sprite Browser. The SFF is not changed by a drop.
  const addImages = extra => vscode.postMessage({ type: 'sffViewerAddImages', bindingGeneration: model.bindingGeneration, sourceFingerprint: model.sourceFingerprint, ...extra });
  const dropImages = async event => {
    const images = { dropped: true, paths: droppedPaths(event.dataTransfer) };
    status.textContent = '';
    if (!images.paths.length) {
      try { images.files = await readExplorerFiles(event.dataTransfer); } catch (error) { status.textContent = error.message; return; }
    }
    addImages(images);
  };
  const files = fileDropTarget(zone, { drop: dropImages });
  fileDropTarget(stage, { drop: dropImages, border: null, tint: false });
  zone.addEventListener('click', event => { if (event.isTrusted) addImages({ dropped: false }); });
  zone.addEventListener('keydown', event => { if (event.isTrusted && !event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); addImages({ dropped: false }); } });
  const highlight = on => { zone.style.borderColor = on ? 'var(--vscode-focusBorder,#2f9bff)' : files.blue; zone.style.borderStyle = on ? 'solid' : 'dashed'; };
  const armed = on => {
    clearTimeout(armedTimer);
    waiting = on;
    zone.textContent = on ? '⤓ Release the sprite here' : invite;
    // Nothing reports a release outside every Viewer, so the invitation lapses with the gesture.
    if (on) armedTimer = setTimeout(expire, 15000);
  };
  const expire = () => {
    withdraw(0); armed(false); highlight(false);
    if (status.textContent === 'Release to review.') status.textContent = '';
  };
  const withdraw = buttons => {
    if (!heldOver) return;
    heldOver = false; highlight(false);
    post('over', { pointerId: 1, buttons, target: null });
  };

  // Only the browser's own primary-pointer input counts: script-made events never arm, move or finish a gesture.
  const real = event => event.isTrusted && event.isPrimary;
  // Set by a second button; nothing more is reported until every button is up.
  let chorded = false, pressPointer = null, overPointer = null;
  // Any page's `down` ends the gesture at the host, whichever page it began in.
  const spoil = pointerId => {
    chorded = true; localPress = false; pressedHandle = false; heldOver = false; highlight(false); armed(false);
    post('down', { pointerId });
  };

  addEventListener('pointerdown', event => {
    if (!real(event)) return;
    if (event.buttons & (event.buttons - 1)) return spoil(event.pointerId);
    chorded = false; localPress = true; withdraw(0); armed(false);
    pressedHandle = event.button === 0 && event.buttons === 1 && event.target === grab && Boolean(selected);
    pressPointer = event.pointerId;
    if (pressedHandle) post('press', { pointerId: event.pointerId, row: row() });
    else post('down', { pointerId: event.pointerId });
  }, true);
  addEventListener('pointermove', event => {
    if (!real(event)) return;
    const buttons = event.buttons;
    if (!buttons) {
      chorded = false; withdraw(0);
      // The handle was let go where this page could not see it.
      if (pressedHandle) cancel(event.pointerId);
      localPress = false; pressedHandle = false;
      return;
    }
    if (chorded) return;
    // More than one button, or the left button let go while another stays down.
    if ((buttons & 1 && buttons !== 1) || ((pressedHandle || heldOver) && buttons !== 1)) return spoil(event.pointerId);
    if (buttons !== 1) { localPress = false; return; }
    // A held move in a page that saw no press belongs to a drag begun elsewhere.
    if (localPress) return;
    const boundary = zone.contains(event.target) ? appendBoundary() : null;
    if (!boundary) return withdraw(buttons);
    heldOver = true; overPointer = event.pointerId; highlight(true);
    post('over', { pointerId: event.pointerId, buttons, target: boundary });
  }, true);
  addEventListener('pointerup', event => {
    if (!real(event)) return;
    if (heldOver || (localPress && pressedHandle)) {
      if (event.button !== 0 || event.buttons !== 0 || event.pointerId !== (heldOver ? overPointer : pressPointer)) return spoil(event.pointerId);
      const target = heldOver && zone.contains(event.target) ? appendBoundary() : null;
      if (heldOver) { highlight(false); armed(false); }
      heldOver = false;
      post('release', { pointerId: event.pointerId, buttons: event.buttons, button: event.button, target });
    } else if (!localPress && !chorded && event.button === 0 && !event.buttons) {
      // A primary release with no press here ends a drag begun elsewhere, away from the zone. It is reported even
      // before the host's armed notice arrives, which a quick drag can outrun. The host ignores it unless a press is live.
      expire();
      post('release', { pointerId: event.pointerId, buttons: 0, button: 0, target: null });
    }
    if (!event.buttons) chorded = false;
    localPress = false; pressedHandle = false;
  }, true);
  const cancel = pointerId => {
    if (!pressedHandle && !heldOver && !waiting) return;
    pressedHandle = false; heldOver = false; localPress = false; highlight(false); armed(false);
    post('cancel', { pointerId });
  };
  addEventListener('pointercancel', event => { if (real(event)) cancel(event.pointerId); }, true);
  addEventListener('keydown', event => { if (event.isTrusted && event.key === 'Escape') cancel(1); }, true);
  // Keep a press on the handle from turning into a text or element drag.
  grab.addEventListener('mousedown', event => event.preventDefault());
  grab.addEventListener('dragstart', event => event.preventDefault());
  const choose = () => { if (selected) post('send', { row: row() }); };
  // The keyboard and menu route is its own message and never touches the drag state.
  send.addEventListener('click', event => { if (event.isTrusted) choose(); });
  grab.addEventListener('click', event => { if (event.isTrusted && event.detail === 0) choose(); });
  addEventListener('message', ({ data }) => {
    if (data?.type === 'sffGestureArmed') {
      // Another Viewer holds the press; any press remembered here has ended without telling this page.
      localPress = false; pressedHandle = false; armed(true);
    } else if (data?.type === 'sffGestureEnded') {
      // A press kept here would make this page ignore the start of the next drag made towards it.
      localPress = false; pressedHandle = false;
    } else if (data?.type === 'sffGestureStatus') {
      status.textContent = String(data.text || '').slice(0, 300);
      if (data.idle) { armed(false); highlight(false); }
    }
  });
  setInterval(label, 200);
  label();
}

const files = require('./explorer_file_drop');

function inject(html) {
  const nonce = /<script nonce="([^"]+)"/.exec(html), at = html.lastIndexOf('</body>');
  if (!nonce || at < 0) return html;
  return html.slice(0, at) + '<script nonce="' + nonce[1] + '">(' + client.toString() + ')(' + files.clientScript('sff') + ',' + files.fileDropTarget.toString() + ',' + files.droppedPaths.toString() + ')</script>' + html.slice(at);
}

module.exports = { inject };
