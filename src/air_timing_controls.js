'use strict';
function installTimingControls(center, panel, placement, splitter, content, moveGrip, save) {
  var ZONES = ['below', 'above', 'left', 'right'];
  if (!content.id) content.id = 'timing-pane-content';

  var move = document.createElement('button');
  move.type = 'button';
  move.setAttribute('data-pane-move', 'timing');
  move.setAttribute('aria-label', 'Move timeline');
  move.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 1l3 3h-2v3h3V5l3 3-3 3v-2H9v3h2l-3 3-3-3h2V9H4v2l-3-3 3-3v2h3V4H5z"/></svg>';
  move.title = 'Move timeline and sprites';
  placement.closest('label').after(move);

  var collapse = document.createElement('button');
  collapse.type = 'button';
  collapse.title = 'Collapse timeline and sprites';
  collapse.textContent = '\u25BE';
  collapse.setAttribute('aria-label', 'Collapse timeline');
  collapse.setAttribute('aria-controls', content.id);
  collapse.setAttribute('aria-expanded', 'true');
  collapse.addEventListener('click', function (e) { e.stopPropagation(); save({ collapsed: true }); });
  move.insertAdjacentElement('afterend', collapse);

  var reopen = document.createElement('button');
  reopen.type = 'button';
  reopen.textContent = '\u25B4 Timeline and sprites';
  reopen.title = 'Expand timeline and sprites';
  reopen.setAttribute('aria-label', 'Expand timeline');
  reopen.setAttribute('aria-controls', content.id);
  reopen.setAttribute('aria-expanded', 'false');
  reopen.hidden = true;
  reopen.addEventListener('click', function (e) { e.stopPropagation(); save({ collapsed: false }); });
  panel.appendChild(reopen);

  function read() { return { panes: [{ id: 'timing', zone: placement.value }] }; }
  function commit(action) {
    if (!action || action.id !== 'timing' || ZONES.indexOf(action.zone) === -1) return false;
    save({ place: action.zone });
    return true;
  }
  function onActivate() { placement.focus(); }
  function showZones() {
    var r = center.getBoundingClientRect();
    var l = Math.max(0, r.left), t = Math.max(0, r.top);
    var w = Math.max(0, Math.min(window.innerWidth, r.right) - l);
    var h = Math.max(0, Math.min(window.innerHeight, r.bottom) - t);
    var overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.left = l + 'px';
    overlay.style.top = t + 'px';
    overlay.style.width = w + 'px';
    overlay.style.height = h + 'px';
    overlay.className='timing-drop-targets';
    overlay.style.display = 'grid';
    overlay.style.gridTemplateAreas = '". above ." "left . right" ". below ."';
    overlay.style.zIndex = '2147483647';
    ZONES.forEach(function (zone) {
      var target = document.createElement('button');
      target.type = 'button';
      target.setAttribute('data-pane-drop', zone);
      target.setAttribute('data-pane-zone', zone);
      target.textContent = zone.charAt(0).toUpperCase() + zone.slice(1);
      target.style.gridArea=zone;target.tabIndex=-1;
      overlay.appendChild(target);
    });
    center.appendChild(overlay);
    return function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  }

  moveGrip(center, read, commit, showZones, undefined, onActivate, ZONES);

  var lastClosed = null;
  var scroll = null;
  return function sync(closed) {
    closed = !!closed;
    var was = lastClosed;
    lastClosed = closed;
    var active = document.activeElement;
    var inside = !!active && (content.contains(active) || active === splitter);
    if (closed && was !== true) scroll = { top: content.scrollTop, left: content.scrollLeft };
    panel.setAttribute('data-timing-closed', String(closed));
    content.hidden = closed;
    splitter.hidden = closed;
    reopen.hidden = !closed;
    collapse.setAttribute('aria-expanded', String(!closed));
    reopen.setAttribute('aria-expanded', String(!closed));
    if (!closed && was === true && scroll) {
      content.scrollTop = scroll.top;
      content.scrollLeft = scroll.left;
    }
    if (closed && inside) reopen.focus();
    else if (!closed && active === reopen) placement.focus();
  };
}
module.exports={installTimingControls};
