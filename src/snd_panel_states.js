'use strict';

// SND Viewer only: View > Left panel / Right panel / Sound list as checked rows over the controls that already exist.
// Left panel is the saved-layout "Show sounds panel" route, Right panel is the dock's own Right sidebar button and
// Sound list is the collapsible list under the transport. The hidden owners only report state and forward to those routes.
function mount(doc) {
  const win = doc.defaultView, body = doc.body;
  const left = doc.getElementById('organizePane'), rail = doc.getElementById('toolsPane');
  const dockButton = doc.querySelector('.snd-browser-placement>[aria-controls="toolsPane"]');
  if (!left || !rail || !dockButton) return;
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
    button.ikemakerToolbarUnavailable = reason;
    button.onclick = () => { if (body.inert === true || reason()) return; toggle(); sync(); };
    body.append(button);
    sync();
    return { sync };
  };
  const hidden = () => left.hasAttribute('data-layout-hidden')||left.hasAttribute('data-pane-closed');
  let returnFocus = false;
  const leftOwner = own('sndLeftPanelToggle', 'Left panel', () => !hidden(),
    () => (win.ikemakerViewerLayoutLeft && win.ikemakerViewerLayoutLeft.ready() ? '' : 'The saved layout is still loading.'),
    () => {
      if(left.hasAttribute('data-pane-closed')&&!left.hasAttribute('data-layout-hidden')){
        doc.querySelector('[data-pane-reopen=rail]')?.click();return;
      }
      returnFocus = !hidden() && left.contains(doc.activeElement); win.ikemakerViewerLayoutLeft.toggle(); });
  const rightOwner = own('sndRightPanelToggle', 'Right panel', () => !rail.hidden&&!rail.hasAttribute('data-pane-closed'),
    () => (dockButton.disabled || dockButton.closest('[inert]') ? 'The right sidebar is not available now.' : ''),
    () => dockButton.click());
  // The sound list is the collapsible list under the transport; its own toggle (#sndSoundListToggle) is the one route.
  // That list mounts after this module, so the toggle is looked up when used and watched from the first sync that finds it.
  const preview=doc.getElementById('previewPane');
  const waveformClosed=()=>preview?.hasAttribute('data-pane-closed') && !doc.getElementById('soundsPane')?.hasAttribute('data-pane-id');
  const listToggle = () => doc.getElementById('sndSoundListToggle');
  let watched = null;
  const watchList = () => {
    const toggle = listToggle();
    if (!toggle || toggle === watched) return;
    watched = toggle;
    new win.MutationObserver(() => { listOwner.sync(); note(); }).observe(toggle, { attributes: true, attributeFilter: ['aria-expanded', 'disabled'] });
  };
  const listOwner = own('sndSoundListState', 'Sound list', () => { watchList(); return !waveformClosed() && listToggle()?.getAttribute('aria-expanded') === 'true'; },
    () => (!listToggle() ? 'The sound list is not available in this viewer.' : listToggle().disabled ? 'The sound list stays open next to Voice Cuts.' : ''),
    () => {
      if(waveformClosed()){
        doc.querySelector('[data-pane-reopen=preview]')?.click();
        if(listToggle()?.getAttribute('aria-expanded')==='true')return;
      }
      listToggle().click();
    });
  const syncAll = () => { leftOwner.sync(); rightOwner.sync(); listOwner.sync(); note(); };
  new win.MutationObserver(() => {
    if (hidden() && returnFocus) {
      returnFocus = false;
      const stage = doc.getElementById('previewPane') || body;
      if (!stage.hasAttribute('tabindex')) stage.setAttribute('tabindex', '-1');
      stage.focus({ preventScroll: true });
    }
    syncAll();
  }).observe(left, { attributes: true, attributeFilter: ['data-layout-hidden','data-pane-closed'] });
  if(preview)new win.MutationObserver(syncAll).observe(preview,{attributes:true,attributeFilter:['data-pane-closed']});
  new win.MutationObserver(syncAll).observe(rail, { attributes: true, attributeFilter: ['hidden','data-pane-closed'] });
  doc.addEventListener('ikemakerSndDockVisibility', () => { rightOwner.sync(); note(); });
}

module.exports = { mount };
