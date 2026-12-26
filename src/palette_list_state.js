'use strict';

// Palette Workshop only: View > Palette list as a checked row over the list that already exists
// ("Palette List & Thumbnails", the .palette-desk details). The hidden owner reports the details' own open state and
// forwards to it, so the summary, the View row and any route that opens the section stay one state. Collapsing keeps
// the list in the page (selection, filters, marks and drafts are untouched) and reclaims its column; opening restores it.
// The floating Browser routes (FFS8) are separate launchers and are not checked here.
function styles() {
  const wide = '@media(min-width:901px){';
  // Editing and Layout keep the list in the left column; Color Separation keeps it in the right one (its own rule below, with the
  // extra [data-palette-route="cs"] weight so the reversed columns win over the left-column rule).
  const rail = ':is(body[data-palette-route="editing"]:not([data-palette-group="management"]),body[data-palette-route="layout"]) #sections>.palette-desk';
  const csRail = 'body[data-palette-route="cs"] #sections>.palette-desk';
  const shut = '>[data-section="embedded"]:not([open])';
  return `${wide}
${rail}:has(${shut}){grid-template-columns:var(--pw-list-rail,26px) minmax(0,1fr)!important}
${csRail}:has(${shut}){grid-template-columns:minmax(0,1fr) var(--pw-list-rail,26px)!important}
${csRail}:has(${shut})>[data-section="live-edit"]{grid-column:1!important}
${csRail}>[data-section="embedded"]:not([open]){grid-column:2;justify-self:end;width:var(--pw-list-rail,26px);margin-right:0}
:is(${rail},${csRail})>[data-section="embedded"]:not([open]){height:auto;overflow:hidden;min-width:0}
${rail}>[data-section="embedded"]:not([open]){position:static}
:is(${rail},${csRail})>[data-section="embedded"]:not([open])>summary{writing-mode:vertical-rl;white-space:nowrap;padding:6px 3px!important;width:auto}
}`;
}

function mount(doc) {
  const win = doc.defaultView, body = doc.body;
  const list = () => doc.querySelector('#sections > .palette-desk > details[data-section="embedded"]');
  const note = () => doc.dispatchEvent(new win.CustomEvent('ikemaker-toolbar-state-changed'));
  const button = doc.createElement('button');
  let remembered = null, watched = null, lastFocus = null;
  button.type = 'button';
  button.id = 'paletteListState';
  button.hidden = true;
  button.textContent = 'Palette list';
  // The route owns whether the list is used at all (Images & Templates hides it on purpose): that is unavailable, never something to force open.
  const usable = () => { const item = list(); return !!item && !item.hidden && item.getClientRects().length > 0; };
  const shown = () => { const item = list(); return usable() && item.open; };
  const sync = () => {
    const item = list(), open = shown(), busy = body.inert === true;
    button.disabled = busy || !usable();
    button.setAttribute('aria-pressed', String(open));
    button.title = busy ? 'The Workshop is busy.' : !usable() ? 'The palette list is not used on this route.' : 'Palette list' + (open ? ' is shown. Choose to collapse it.' : ' is collapsed. Choose to show it.');
    if (item && item !== watched) {
      watched = item;
      new win.MutationObserver(() => { sync(); note(); }).observe(item, { attributes: true, attributeFilter: ['open', 'hidden'] });
      // Routes hide the whole desk or switch body routes: keep availability truthful for those too.
      const desk = item.parentElement;
      if (desk) new win.MutationObserver(() => { sync(); note(); }).observe(desk, { attributes: true, attributeFilter: ['hidden', 'class'] });
      new win.MutationObserver(() => { sync(); note(); }).observe(body, { attributes: true, attributeFilter: ['data-palette-route', 'data-palette-group'] });
    }
  };
  button.ikemakerToolbarSync = sync;
  button.ikemakerToolbarUnavailable = () => (usable() ? '' : 'The palette list is not used on this route.');
  button.onclick = () => {
    const item = list();
    if (!usable() || body.inert === true) return;
    if (item.open) {
      // Focus came from the list if the last control focused outside the menu was inside it; keep that exact control for the return.
      const summary = item.querySelector(':scope > summary');
      remembered = lastFocus && item.contains(lastFocus) && lastFocus !== summary ? lastFocus : null;
      item.open = false;
      if (lastFocus && summary) summary.focus({ preventScroll: true });
    } else {
      item.open = true;
      const back = remembered; remembered = null;
      if (back && back.isConnected && !back.disabled) back.focus({ preventScroll: true });
    }
    sync();
    note();
  };
  body.append(button);
  sync();
  // The last control focused outside the View menu: used only to return focus after a collapse and restore.
  doc.addEventListener('focusin', event => { const item = list(); if (item && item.contains(event.target)) lastFocus = event.target; else if (!event.target.closest || !event.target.closest('details.viewer-dropdown')) lastFocus = null; }, true);
  // The summary and routes toggle the same details; keep the row truthful after any of them.
  doc.addEventListener('toggle', event => { if (event.target === list()) { sync(); note(); } }, true);
  win.setTimeout(sync, 0);
}

function clientScript() { return '(' + mount.toString() + ')(document);'; }

module.exports = { styles, mount, clientScript };
