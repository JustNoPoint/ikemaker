'use strict';

// A viewer page's part of a drag from one asset viewer to another, for any asset kind that uses
// asset_gesture_coordinator. It reports only what this page's own pointer does; the host decides what that means.
// The pointer rules are those proven natively for SFF (sff_gesture_client.js), which can move onto this later.
//
// `page` supplies: id (element id prefix), message (message type prefix), vscode, noun, header() →
// {bindingGeneration, sourceFingerprint}, row() → the exact row or null, label(), boundary() → append target or null,
// mount(bar). Optional `files`: {invite, add(), attach(zone) → {blue}} makes the zone take files as well. The function is serialized into the page, so it uses nothing from this module.
function assetGestureClient(page) {
  const make = (tag, suffix, text) => { const node = document.createElement(tag); node.id = page.id + suffix; if (text) node.textContent = text; return node; };
  const bar = make('section', 'Bar');
  bar.setAttribute('aria-label', 'Transfer ' + page.noun + ' between Viewers');
  bar.style.cssText = 'display:flex;flex:0 0 auto;flex-wrap:wrap;align-items:stretch;gap:4px;padding:4px;user-select:none;-webkit-user-select:none';
  const grab = make('button', 'Grab');
  grab.type = 'button'; grab.draggable = false;
  grab.title = 'Drag onto the drop zone of another Viewer. Enter or Space lists the open Viewers instead.';
  grab.style.cssText = 'cursor:grab;touch-action:none;-webkit-user-drag:none';
  const send = make('button', 'Send', 'Send to…');
  send.type = 'button'; send.title = 'Choose another open Viewer for this ' + page.noun;
  const zone = make('div', 'Zone', '');
  const invite = page.files?.invite || '⤓ Drop a dragged ' + page.noun + ' here';
  zone.setAttribute('role', page.files ? 'button' : 'note');
  zone.style.cssText = 'flex:1 1 140px;min-height:28px;display:flex;align-items:center;justify-content:center;border:2px dashed var(--vscode-panel-border,#777);border-radius:3px;padding:2px 6px';
  zone.textContent = invite;
  if (page.files) {
    zone.tabIndex = 0; zone.title = page.files.title; zone.style.cursor = 'pointer';
    zone.addEventListener('click', event => { if (event.isTrusted) page.files.add(); });
    zone.addEventListener('keydown', event => { if (event.isTrusted && !event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); page.files.add(); } });
  }
  const status = make('span', 'Status');
  status.setAttribute('role', 'status');
  status.style.cssText = 'flex:1 0 100%;font-size:smaller';
  const resting = page.files?.attach(zone, text => { status.textContent = text; }).blue || 'var(--vscode-panel-border,#777)';
  bar.append(grab, send, zone, status);
  page.mount(bar);

  let sequence = 0, localPress = false, pressedHandle = false, heldOver = false, armedTimer = 0, waiting = false;
  const post = (type, extra = {}) => {
    // Time based so that a reloaded page never repeats a number the host has seen.
    sequence = Math.max(sequence + 1, Date.now());
    page.vscode.postMessage({ type: page.message, event: { type, seq: sequence, ...page.header(), ...extra } });
  };
  const label = () => {
    const row = page.row(), text = row ? '⠿ Drag ' + page.label() : '⠿ No ' + page.noun;
    if (grab.textContent !== text) grab.textContent = text;
    grab.disabled = send.disabled = !row;
  };
  const highlight = on => { zone.style.borderColor = on ? 'var(--vscode-focusBorder,#2f9bff)' : resting; zone.style.borderStyle = on ? 'solid' : 'dashed'; };
  const armed = on => {
    clearTimeout(armedTimer);
    waiting = on;
    zone.textContent = on ? '⤓ Release the ' + page.noun + ' here' : invite;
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
  let chorded = false, pressPointer = null, overPointer = null;
  const spoil = pointerId => {
    chorded = true; localPress = false; pressedHandle = false; heldOver = false; highlight(false); armed(false);
    post('down', { pointerId });
  };

  addEventListener('pointerdown', event => {
    if (!real(event)) return;
    if (event.buttons & (event.buttons - 1)) return spoil(event.pointerId);
    chorded = false; localPress = true; withdraw(0); armed(false);
    pressedHandle = event.button === 0 && event.buttons === 1 && event.target === grab && Boolean(page.row());
    pressPointer = event.pointerId;
    if (pressedHandle) post('press', { pointerId: event.pointerId, row: page.row() });
    else post('down', { pointerId: event.pointerId });
  }, true);
  addEventListener('pointermove', event => {
    if (!real(event)) return;
    const buttons = event.buttons;
    if (!buttons) {
      chorded = false; withdraw(0);
      if (pressedHandle) cancel(event.pointerId);
      localPress = false; pressedHandle = false;
      return;
    }
    if (chorded) return;
    if ((buttons & 1 && buttons !== 1) || ((pressedHandle || heldOver) && buttons !== 1)) return spoil(event.pointerId);
    if (buttons !== 1) { localPress = false; return; }
    // A held move in a page that saw no press belongs to a drag begun elsewhere.
    if (localPress) return;
    const boundary = zone.contains(event.target) ? page.boundary() : null;
    if (!boundary) return withdraw(buttons);
    heldOver = true; overPointer = event.pointerId; highlight(true);
    post('over', { pointerId: event.pointerId, buttons, target: boundary });
  }, true);
  addEventListener('pointerup', event => {
    if (!real(event)) return;
    if (heldOver || (localPress && pressedHandle)) {
      if (event.button !== 0 || event.buttons !== 0 || event.pointerId !== (heldOver ? overPointer : pressPointer)) return spoil(event.pointerId);
      const target = heldOver && zone.contains(event.target) ? page.boundary() : null;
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
  grab.addEventListener('mousedown', event => event.preventDefault());
  grab.addEventListener('dragstart', event => event.preventDefault());
  const choose = () => { const row = page.row(); if (row) post('send', { row }); };
  send.addEventListener('click', event => { if (event.isTrusted) choose(); });
  grab.addEventListener('click', event => { if (event.isTrusted && event.detail === 0) choose(); });
  addEventListener('message', ({ data }) => {
    if (data?.type === page.message + 'Armed') {
      localPress = false; pressedHandle = false; armed(true);
    } else if (data?.type === page.message + 'Ended') {
      // The release landed on another page, so this one is told that its press is over.
      localPress = false; pressedHandle = false;
    } else if (data?.type === page.message + 'Status') {
      status.textContent = String(data.text || '').slice(0, 300);
      if (data.idle) { armed(false); highlight(false); }
    }
  });
  setInterval(label, 200);
  label();
}

module.exports = { assetGestureClient };
