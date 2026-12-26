'use strict';

// Compact bottom utility strip (Fighter Factory style tab-like launchers: Issues, Advanced Search, Output, Debugger, Watch).
// Shared by viewers; SFF is the pilot. It adds no dispatch of its own: each button posts the same two-key
// `viewerToolbarAction` message as the View menu row for that route (id `command.<command>`), so the host's existing menu
// definitions, availability guard (Watch needs a debug session and says so) and command allowlist decide everything.
// Launch on click/keyboard only. No selected state, no live Watch/Output content, no engine output (no such channel).
const routes = require('./view_utility_routes');

const items = () => routes.ROUTES.filter(route => route.available && route.row && route.command).map(route => ({
  label: route.strip || route.label, command: route.command, actionId: 'command.' + route.command, tooltip: route.tooltip,
}));

const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function html() {
  const buttons = items().map(item => `<button type="button" class="ikm-us-tab" data-us-action="${esc(item.actionId)}" title="${esc(item.tooltip)}">${esc(item.label)}</button>`).join('');
  return `<nav id="ikmUtilityStrip" class="ikm-us" aria-label="VS Code utility views"><div class="ikm-us-row">${buttons}<button type="button" class="ikm-us-more" aria-haspopup="true" aria-expanded="false" aria-label="More utility views" title="More utility views" hidden>…</button></div><div class="ikm-us-pop" role="group" aria-label="More utility views" hidden></div></nav>`;
}

function styles() {
  // The id-based, doubly :not() selectors outrank the Icons-mode flat button rules so the tabs keep their own look.
  const b = 'html:not(#ikm-a):not(#ikm-b):not(#ikm-c) body #ikmUtilityStrip button';
  return `
#ikmUtilityStrip{position:relative;flex:none;min-width:0;max-width:100%;box-sizing:border-box;background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-sideBar-background));border-top:1px solid var(--vscode-panel-border,#80808059)}
#ikmUtilityStrip .ikm-us-row{display:flex;flex-wrap:nowrap;align-items:stretch;gap:0;height:22px;overflow:hidden;min-width:0}
${b}{box-sizing:border-box!important;flex:0 0 auto!important;height:22px!important;min-height:22px!important;margin:0!important;padding:0 9px!important;font-size:11px!important;line-height:20px!important;white-space:nowrap;width:auto!important;max-width:none!important;border:0!important;border-right:1px solid var(--vscode-panel-border,#80808059)!important;border-radius:0!important;background:var(--vscode-tab-inactiveBackground,transparent)!important;color:var(--vscode-tab-inactiveForeground,var(--vscode-foreground))!important;cursor:pointer}
${b}:hover{background:var(--vscode-tab-hoverBackground,var(--vscode-toolbar-hoverBackground))!important;color:var(--vscode-tab-hoverForeground,var(--vscode-foreground))!important}
${b}:focus-visible{outline:1px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:-2px}
${b}[hidden],#ikmUtilityStrip .ikm-us-tab.ikm-us-over{display:none!important}
#ikmUtilityStrip .ikm-us-pop{position:absolute;right:0;bottom:100%;z-index:20;display:flex;flex-direction:column;min-width:140px;max-width:100%;background:var(--vscode-menu-background,var(--vscode-editorWidget-background,var(--vscode-sideBar-background)));border:1px solid var(--vscode-menu-border,var(--vscode-panel-border,#80808080))}
#ikmUtilityStrip .ikm-us-pop[hidden]{display:none!important}
html:not(#ikm-a):not(#ikm-b):not(#ikm-c) body #ikmUtilityStrip .ikm-us-pop button{text-align:left;border-right:0!important;width:100%!important}
@media(forced-colors:active){${b}{background:Canvas!important;color:ButtonText!important;border-color:ButtonText!important}${b}:focus-visible{outline-color:Highlight!important}}
`;
}

// Runs inside the webview script (has `vscode`, `document`). One row stays one row: tabs that do not fit move, in order, into the
// "…" list above the strip; Escape or an outside click closes it and focus returns to "…".
function install(post) {
  const root = document.getElementById('ikmUtilityStrip');
  if (!root || root.dataset.ready) return null;
  root.dataset.ready = '1';
  const row = root.querySelector('.ikm-us-row'), more = root.querySelector('.ikm-us-more'), pop = root.querySelector('.ikm-us-pop');
  const tabs = [...row.querySelectorAll('.ikm-us-tab')];
  const closePop = refocus => { pop.hidden = true; more.setAttribute('aria-expanded', 'false'); if (refocus) more.focus(); };
  let signature = null;
  // Re-fit the row. When focus is inside the strip it is carried to the equivalent visible control (never taken from elsewhere):
  // a tab that moved into the list -> the "…" button; a list copy whose tab is visible again -> that tab; "…" gone -> the last tab.
  const layout = () => {
    const inside = root.contains(document.activeElement) ? document.activeElement : null;
    const focusId = inside ? inside.getAttribute('data-us-action') : null, focusWasMore = inside === more;
    // Measure copies so checking the fit never hides the currently focused button.
    const measure = row.cloneNode(true);
    measure.setAttribute('aria-hidden', 'true');
    Object.assign(measure.style, {position: 'absolute', visibility: 'hidden', width: 'max-content', overflow: 'visible'});
    const samples = [...measure.querySelectorAll('button')];
    for (const sample of samples) { sample.hidden = false; sample.classList.remove('ikm-us-over'); sample.tabIndex = -1; }
    root.append(measure);
    const widths = samples.map(sample => sample.getBoundingClientRect().width);
    measure.remove();
    const moreWidth = widths.pop();
    let total = widths.reduce((sum, width) => sum + width, 0);
    let fit = tabs.length;
    if (total > row.clientWidth) {
      total += moreWidth;
      while (fit > 0 && total > row.clientWidth) total -= widths[--fit];
    }
    const over = tabs.slice(fit);
    const next = over.map(tab => tab.getAttribute('data-us-action')).join('|');
    if (next === signature) return; // Same split: leave the current list and focus alone.
    signature = next;
    tabs.forEach((tab, index) => tab.classList.toggle('ikm-us-over', index >= fit));
    more.hidden = !over.length;
    pop.replaceChildren();
    for (const tab of over) { const copy = tab.cloneNode(true); copy.classList.remove('ikm-us-over'); copy.classList.add('ikm-us-copy'); pop.append(copy); }
    closePop(false);
    if (!inside) return;
    const visible = tabs.filter(tab => !tab.classList.contains('ikm-us-over'));
    const own = focusId && tabs.find(tab => tab.getAttribute('data-us-action') === focusId);
    let target = null;
    if (own && !own.classList.contains('ikm-us-over')) target = own;
    else if (own && !more.hidden) target = more;
    else if (focusWasMore) target = more.hidden ? visible[visible.length - 1] : more;
    (target || visible[visible.length - 1])?.focus();
  };
  const send = button => { const id = button.getAttribute('data-us-action'); if (id) post({ type: 'viewerToolbarAction', actionId: id }); };
  root.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('button');
    if (!button || !root.contains(button)) return;
    if (button === more) { const open = pop.hidden; pop.hidden = !open; more.setAttribute('aria-expanded', String(open)); if (open) pop.querySelector('button')?.focus(); return; }
    if (button.hasAttribute('data-us-action')) { const inPop = pop.contains(button); send(button); if (inPop) closePop(true); }
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !pop.hidden) { event.preventDefault(); event.stopPropagation(); closePop(true); }
    if (!pop.hidden && pop.contains(event.target) && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault(); const list = [...pop.querySelectorAll('button')], at = list.indexOf(event.target);
      list[(at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    }
  });
  root.addEventListener('focusout', event => {
    if (pop.hidden || (event.relatedTarget && root.contains(event.relatedTarget))) return;
    // relatedTarget can be null when Tab leaves the document or a focused copy is replaced during layout.
    queueMicrotask(() => { if (!pop.hidden && !root.contains(document.activeElement)) closePop(false); });
  });
  document.addEventListener('mousedown', event => { if (!pop.hidden && !root.contains(event.target)) closePop(false); });
  if (typeof ResizeObserver === 'function') new ResizeObserver(layout).observe(root); else addEventListener('resize', layout);
  layout();
  return { layout };
}

const clientScript = () => `(${install.toString()})(message=>vscode.postMessage(message));`;

module.exports = { items, html, styles, clientScript };
