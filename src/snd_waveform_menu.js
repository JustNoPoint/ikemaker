'use strict';

// Waveform context menu for the sound viewer webview.
// Host contract: #wave canvas is mounted, STYLE is injected once, `let sndWaveMenu`
// exists in the webview, and `soundRequestId` is the host's current-load token.
// The menu only forwards to real toolbar buttons via .click(); it never touches audio.

const STYLE = `
.snd-wave-menu{position:fixed;z-index:1000;display:flex;flex-direction:column;
box-sizing:border-box;max-height:calc(100vh - 8px);overflow:auto;min-width:min(9.5rem,90vw);width:max-content;max-width:min(16rem,calc(100vw - 1.5rem));padding:2px;
border:1px solid var(--vscode-menu-border,var(--vscode-widget-border,rgba(128,128,128,.4)));
border-radius:4px;
background:var(--vscode-menu-background,var(--vscode-editorWidget-background,#252526));
color:var(--vscode-menu-foreground,var(--vscode-editorWidget-foreground,#ccc));
box-shadow:0 2px 8px var(--vscode-widget-shadow,rgba(0,0,0,.45));
font-family:var(--vscode-font-family,sans-serif);font-size:var(--vscode-font-size,13px);user-select:none}
.snd-wave-menu[hidden]{display:none}
.snd-wave-menu__item{display:block;padding:4px 10px;border-radius:3px;cursor:pointer;
white-space:nowrap;overflow:hidden;text-overflow:ellipsis;outline:1px solid transparent;outline-offset:-2px}
.snd-wave-menu__item:hover:not(.is-disabled),.snd-wave-menu__item:focus{outline:1px solid var(--vscode-focusBorder,#007fd4);outline-offset:-2px;
background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground,#04395e));
color:var(--vscode-menu-selectionForeground,var(--vscode-list-activeSelectionForeground,#fff))}
.snd-wave-menu__item.is-disabled{cursor:default;opacity:.45;background:none;color:var(--vscode-disabledForeground,rgba(128,128,128,.6))}
`;

// Serialized verbatim into the webview: self-contained, single-line string literals only.
function mount(getRequestId) {
  var ITEMS = [
    ['sndSelectAllSamples', 'Select all samples'],
    ['sndWaveDeselect', 'Deselect'],
    ['sndWaveFitSelection', 'Fit selection'],
    ['sndWaveFit', 'Reset waveform view']
  ];
  var wave = document.getElementById('wave');
  if (!wave) return { dismiss: function () {} };

  var open = false;
  var byKey = false;
  var stamp = null;
  var cur = -1;

  var menu = document.createElement('div');
  menu.className = 'snd-wave-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Waveform');
  menu.hidden = true;
  document.body.appendChild(menu);

  var rows = ITEMS.map(function (item) {
    var row = document.createElement('div');
    row.className = 'snd-wave-menu__item';
    row.setAttribute('role', 'menuitem');
    row.tabIndex = -1;
    row.textContent = item[1];
    row.dataset.sndTarget = item[0];
    row.addEventListener('click', function () { activate(row); });
    menu.appendChild(row);
    return row;
  });

  function stampOf() {
    try { var v = getRequestId(); return v === undefined ? null : v; } catch (e) { return null; }
  }

  function usable(btn) {
    return !!btn && btn.isConnected && !btn.disabled && !btn.hasAttribute('disabled') &&
      btn.getAttribute('aria-disabled') !== 'true';
  }

  // Reflect real button state; disabled items stay focusable, never activate.
  function sync() {
    rows.forEach(function (row) {
      var ok = usable(document.getElementById(row.dataset.sndTarget));
      row.classList.toggle('is-disabled', !ok);
      row.setAttribute('aria-disabled', ok ? 'false' : 'true');
    });
  }

  function activate(row) {
    if (!open) return;
    if (stamp === null || stampOf() !== stamp) { close(false); return; }           // stale sound: bail, no click
    var btn = document.getElementById(row.dataset.sndTarget);
    if (!usable(btn)) { sync(); return; }                        // rechecked on activation
    close(true);
    btn.click();                                                 // host button owns the action
  }

  function show(x, y) {
    menu.hidden = false;
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';
    var b = menu.getBoundingClientRect();
    var maxX = Math.max(4, window.innerWidth - b.width - 4);
    var maxY = Math.max(4, window.innerHeight - b.height - 4);
    menu.style.left = Math.min(Math.max(4, x), maxX) + 'px';
    menu.style.top = Math.min(Math.max(4, y), maxY) + 'px';
    menu.style.visibility = '';
  }

  function focusRow(i) {
    if (!rows.length) return;
    cur = ((i % rows.length) + rows.length) % rows.length;
    try { rows[cur].focus({ preventScroll: true }); } catch (e) { rows[cur].focus(); }
  }

  function firstEnabled() {
    for (var i = 0; i < rows.length; i++) if (rows[i].getAttribute('aria-disabled') !== 'true') return i;
    return 0;
  }

  function onPointer(e) { if (!menu.contains(e.target)) close(false); }
  function onStop() { close(false); }
  function onFocusOut(e) { var t = e.relatedTarget; if (t && !menu.contains(t)) close(false); }

  function listen(on) {
    var op = on ? 'addEventListener' : 'removeEventListener';
    document[op]('pointerdown', onPointer, true);
    document[op]('scroll', onPointer, true);
    window[op]('blur', onStop);
    window[op]('resize', onStop);
    menu[op]('focusout', onFocusOut);
  }

  function start(x, y, viaKey) {
    open = true;
    byKey = !!viaKey;
    stamp = stampOf();
    sync();
    show(x, y);
    listen(true);
    focusRow(firstEnabled());
  }

  function close(restore) {
    if (!open) return;
    open = false;
    byKey = false;
    stamp = null;
    cur = -1;
    menu.hidden = true;
    listen(false);
    if (restore) { try { wave.focus({ preventScroll: true }); } catch (e) {} }
  }

  // Pointer entry point. A keyboard-opened menu is not repositioned by the synthetic event.
  wave.addEventListener('contextmenu', function (e) {
    if (wave.hasAttribute('data-snd-dragging')) { e.preventDefault(); return; }
    e.preventDefault();
    if (open) { if (!byKey) show(e.clientX, e.clientY); return; }
    start(e.clientX, e.clientY, false);
  });

  // Scoped to the canvas: never intercepts keys globally, never opens twice.
  wave.addEventListener('keydown', function (e) {
    if (open || e.repeat || wave.hasAttribute('data-snd-dragging')) return;
    var k = e.key;
    if (!(k === 'ContextMenu' || k === 'Menu' || (k === 'F10' && e.shiftKey))) return;
    e.preventDefault();
    var r = wave.getBoundingClientRect();
    start(r.left + 8, r.top + 8, true);
  });

  menu.addEventListener('keydown', function (e) {
    e.stopPropagation();
    var at = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(at < 0 ? 0 : at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(at < 0 ? rows.length - 1 : at - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusRow(0); }
    else if (e.key === 'End') { e.preventDefault(); focusRow(rows.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { if (at >= 0) { e.preventDefault(); rows[at].click(); } }
    else if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'Tab') { close(false); }                 // closes, no trap, focus not moved
  });

  return { dismiss: function () { close(false); } };
}

// Assigns the host-declared sndWaveMenu; injects the stale-sound getter as source.
function script() {
  return ';sndWaveMenu=(' + mount.toString() + ')(()=>soundRequestId);';
}

module.exports = { STYLE, script };
