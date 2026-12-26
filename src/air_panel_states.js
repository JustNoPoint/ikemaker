'use strict';

// AIR Viewer only: View > Left panel / Right panel / Action list as checked rows over the controls that already exist.
// Left panel is the saved-layout "Show left panel" route, Right panel is the Right Browser command, Action list is the
// animation list group of the left rail. The hidden owners below only report state and forward to those routes.
function mount(doc, host) {
  const win = doc.defaultView, body = doc.body;
  const left = doc.querySelector('.workspace>.left');
  if (!left) return;
  const note = () => doc.dispatchEvent(new win.CustomEvent('ikemaker-toolbar-state-changed'));
  const own = (id, name, shown, reason, toggle) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.id = id;
    button.hidden = true;
    button.textContent = name;
    const sync = () => {
      const open = shown(), busy = body.inert === true;
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(open));
      button.title = busy ? 'The Viewer is busy.' : name + (open ? ' is shown. Choose to hide it.' : ' is hidden. Choose to show it.');
    };
    button.ikemakerToolbarSync = sync;
    if (reason) button.ikemakerToolbarUnavailable = reason;
    if (toggle) button.onclick = () => { if (body.inert === true || (reason && reason())) return; toggle(); sync(); };
    body.append(button);
    sync();
    return { button, sync };
  };
  const hidden = () => left.hasAttribute('data-layout-hidden') || left.hasAttribute('data-pane-closed');
  let returnFocus = false;
  const leftOwner = own('airLeftPanelToggle', 'Left panel', () => !hidden(),
    () => (win.ikemakerViewerLayoutLeft && win.ikemakerViewerLayoutLeft.ready() ? '' : 'The saved layout is still loading.'),
    () => {
      returnFocus = !hidden() && left.contains(doc.activeElement);
      const reopen = doc.querySelector('[data-pane-reopen="airRail"]');
      if (left.hasAttribute('data-pane-closed') && !left.hasAttribute('data-layout-hidden') && reopen) reopen.click();
      else win.ikemakerViewerLayoutLeft.toggle();
    });
  const group = doc.querySelector('[data-air-shell-group="animations"]');
  const listOwner = group && own('airActionListToggle', 'Action list', () => group.open && !(hidden() && left.contains(group)),
    () => (hidden() && left.contains(group) ? 'Show the left panel first.' : ''),
    () => {
      const hadFocus = group.contains(doc.activeElement);
      group.open = !group.open;
      if (hadFocus && !group.open) group.querySelector('summary').focus({ preventScroll: true });
    });
  // The save round trip applies the layout later; keep the mark, the list row and focus in step with the real rail.
  new win.MutationObserver(() => {
    if (hidden() && returnFocus) {
      returnFocus = false;
      const stage = doc.querySelector('.workspace>.center') || body;
      if (!stage.hasAttribute('tabindex')) stage.setAttribute('tabindex', '-1');
      stage.focus({ preventScroll: true });
    }
    leftOwner.sync(); listOwner && listOwner.sync(); note();
  }).observe(left, { attributes: true, attributeFilter: ['data-layout-hidden','data-pane-closed'] });
  if (group) group.addEventListener('toggle', () => { listOwner.sync(); note(); });
  // Right panel: the Right Browser command stays the one route; this owner only reports whether it is open.
  const rightButton = doc.querySelector('[data-toolbar-icon-action="command.air.toggleRightBrowser"]');
  let known = null;
  const rightOwner = own('airRightPanelState', 'Right panel', () => (known === null ? rightButton?.getAttribute('aria-pressed') === 'true' : known));
  win.addEventListener('message', event => {
    if (event.data?.type !== host.browserState) return;
    known = event.data.rightOpen === true;
    rightOwner.sync(); note();
  });
}

module.exports = { mount };
