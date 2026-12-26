'use strict';

// The AIR Viewer page while its editor document is behind the saved file (model.editorBehind): says so, stops edits
// before the page changes anything, repairs one that was sent anyway, and offers the reload. Navigation is untouched.

// Serialized into the page; the names used below are the Viewer page's own.
function airHoldPage() {
  const REASON = 'Editing is held: VS Code still has this AIR as it was before the save. Looking around still works.';
  if (typeof sourceFrameRestriction !== 'function') return;
  // Every frame and Action edit asks this first, so nothing is changed optimistically.
  const restriction = sourceFrameRestriction;
  sourceFrameRestriction = (...args) => model.editorBehind ? REASON : restriction(...args);
  // The Action buttons are otherwise enabled by their own rules.
  if (typeof setDisabledReason === 'function') {
    const set = setDisabledReason;
    setDisabledReason = (id, disabled, reason, title) => model.editorBehind && ['newAction', 'duplicateAction', 'deleteSelectedActions'].includes(id)
      ? set(id, true, REASON, title) : set(id, disabled, reason, title);
  }
  const style = document.createElement('style');
  const nonce = document.querySelector('style[nonce]')?.nonce;
  if (nonce) style.nonce = nonce;
  style.textContent = '#airHold{position:fixed;left:0;right:0;bottom:0;z-index:1000;padding:8px 12px;background:var(--vscode-inputValidation-warningBackground,#5a4a00);' +
    'color:var(--vscode-foreground,#fff);border-top:2px solid var(--vscode-inputValidation-warningBorder,#cc9900)}#airHold[hidden]{display:none}#airHold button{margin-left:12px}';
  document.head.append(style);
  const banner = document.createElement('div');
  banner.id = 'airHold'; banner.setAttribute('role', 'alert'); banner.hidden = true;
  const text = document.createElement('span'), reload = document.createElement('button');
  reload.id = 'airHoldReload'; reload.type = 'button'; reload.textContent = 'Reload AIR from disk (opens beside)';
  reload.addEventListener('click', () => vscode.postMessage({ type: 'reloadBehindAir' }));
  banner.append(text, reload);
  document.body.append(banner);
  // Over the lower edge of the preview, where it covers no control.
  const place = () => {
    const box = document.getElementById('stage')?.getBoundingClientRect();
    if (!box?.width || banner.hidden) return;
    banner.style.left = box.left + 'px';
    banner.style.right = Math.max(0, window.innerWidth - box.right) + 'px';
    banner.style.bottom = Math.max(0, window.innerHeight - box.bottom) + 'px';
  };
  window.addEventListener('resize', place);
  let shown = false;
  const show = () => {
    const held = Boolean(model.editorBehind);
    if (!held && !shown) return;
    shown = held;
    banner.hidden = !held;
    text.textContent = REASON;
    for (const id of ['collisionPanel', 'indexedCollisionPanel', 'pushPanel', 'runtimePanel', 'layerPanel']) {
      const panel = document.getElementById(id);
      if (panel) panel.inert = held;
    }
    setFrameControlsDisabled(!current());
    updateActionSelection();
    place();
  };
  // An edit that reached the host was refused: drop what the page had already shown for it.
  const repair = () => {
    clearTimeout(frameAutoTimer); frameAutoTimer = null;
    actionMutationBusy = false; collisionNudgePending = false; collisionClipboardPending = false;
    revertFrameFields('frameEditStatus');
    frameFieldsTouched = false;
    if (edit) { edit = null; editDrag = null; renderBoxEditor(); }
    updateActionSelection();
    draw();
    for (const id of ['frameEditStatus', 'timelineStatus']) { const status = document.getElementById(id); if (status) status.textContent = REASON + ' Nothing was changed.'; }
  };
  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'model') setTimeout(show, 0);
    else if (data?.type === 'error' && data.held) setTimeout(repair, 0);
  });
  show();
}

function inject(html) {
  const nonce = /<script nonce="([^"]+)"/.exec(html), at = html.lastIndexOf('</body>');
  if (!nonce || at < 0) return html;
  return html.slice(0, at) + '<script nonce="' + nonce[1] + '">(' + airHoldPage.toString() + ')()</script>' + html.slice(at);
}

module.exports = { inject };
