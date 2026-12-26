'use strict';

// SFF Viewer only: View > Left panel / Right panel as checked rows that drive the real panes.
// The rows read these hidden owners when the menu opens, so the mark is true after any other route changed a pane.
function mount(doc, host) {
  const owners = [];
  const own = (id, name, paneId, shown, toggle) => {
    const pane = doc.getElementById(paneId);
    if (!pane) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.id = id;
    button.hidden = true;
    button.textContent = name;
    const sync = () => {
      const open = shown(), busy = doc.body.inert === true;
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(open));
      button.title = busy ? 'The Viewer is busy.' : name + (open ? ' is shown. Choose to hide it.' : ' is hidden. Choose to show it.');
    };
    button.ikemakerToolbarSync = sync;
    button.onclick = () => { if (doc.body.inert === true) return; toggle(pane); sync(); };
    doc.body.append(button);
    new MutationObserver(sync).observe(pane, { attributes: true, attributeFilter: ['class'] });
    sync();
    owners.push(button);
  };
  own('sffLeftPanelToggle', 'Left panel', 'left1', host.left, pane => {
    const hadFocus = pane.contains(doc.activeElement), workspace = doc.getElementById('workspace');
    // Hiding shortens a stacked workspace and the browser clamps its scroll; keep the place to return to.
    if (host.left()) pane.dataset.returnScroll = String(workspace?.scrollTop || 0);
    host.toggleLeft();
    if (!host.left() === false && workspace) {
      const back = Number(pane.dataset.returnScroll || 0);
      workspace.scrollTop = back;
      requestAnimationFrame(() => { if (host.left()) workspace.scrollTop = back; });
    }
    // A hidden pane cannot keep focus: hand it to the preview, which stays on screen.
    if (hadFocus && !host.left()) {
      const stage = doc.querySelector('.preview') || doc.body;
      if (!stage.hasAttribute('tabindex')) stage.setAttribute('tabindex', '-1');
      stage.focus({ preventScroll: true });
    }
  });
  own('sffRightPanelToggle', 'Right panel', 'right1', host.right, () => host.toggleRight());
  // Ctrl+Alt+L / Ctrl+Alt+R arrive from the extension host as messages (VS Code takes the chord first), like Ctrl+Alt+O.
  // Where the chord is not bound (other viewers, transfer, workspace editor) the menu must not promise it.
  const win = doc.defaultView;
  if (!host.shortcuts) {
    for (const id of ['sff.view.leftPanel', 'sff.view.rightPanel']) {
      const item = doc.querySelector('[data-toolbar-action-id="' + id + '"]');
      if (!item) continue;
      for (const child of item.querySelectorAll('*').length ? item.querySelectorAll('*') : [item]) {
        if (!child.children.length) child.textContent = child.textContent.replace(/ \(Ctrl\+Alt\+[LR]\)/, '');
      }
      for (const name of ['title', 'aria-label']) if (item.hasAttribute(name)) item.setAttribute(name, item.getAttribute(name).replace(/ (\(|· )Ctrl\+Alt\+[LR]\)?/, ''));
    }
  }
  // AltGr is Ctrl+Alt on Windows layouts: a chord that was really a typed character must not toggle a pane.
  let altGraph = -1e9;
  win.addEventListener('keydown', event => { if (event.getModifierState && event.getModifierState('AltGraph')) altGraph = Date.now(); }, true);
  const typing = node => {
    if (!node) return false;
    if (node.isContentEditable) return true;
    if (node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') return true;
    return node.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset', 'file', 'image'].includes(node.type);
  };
  win.addEventListener('message', event => {
    const data = event.data;
    if (!host.shortcuts || data?.type !== 'sffTogglePanel') return;
    const owner = { left: 'sffLeftPanelToggle', right: 'sffRightPanelToggle' }[data.panel];
    if (!owner) return;
    // Same gate as Ctrl+Alt+O (this page really has focus, is visible, no dialog) plus: not typing, not AltGr, not busy.
    if (!doc.hasFocus() || doc.visibilityState !== 'visible' || doc.querySelector('dialog[open]')) return;
    if (doc.body.inert === true || typing(doc.activeElement) || Date.now() - altGraph < 600) return;
    const button = doc.getElementById(owner);
    button?.ikemakerToolbarSync?.();
    if (button && !button.disabled) button.click();
  });
  return owners;
}

module.exports = { mount };
