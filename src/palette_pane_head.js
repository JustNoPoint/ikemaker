'use strict';
/*
 * The slim header of one Workshop pane: grip, title, what it shows now, Move or swap, Collapse. The buttons are the ones the shared
 * pane tools already use; this only gives each pane its own strip instead of a shared one above both.
 * A collapsed pane keeps its strip with the way back: a rail beside its neighbour, a row above or below it.
 * paneHead() runs in the webview and must stay self-contained.
 */
function paneHead(doc, { id, title, move, collapse, reopen, kind = 'paneMove' }) {
  const svg = path => '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
  const head = doc.createElement('div');
  head.className = 'pw-head';
  head.dataset.headFor = id;
  head.setAttribute('role', 'group');
  head.setAttribute('aria-label', title + ' header');
  move.innerHTML = '<svg viewBox="0 0 16 16" width="10" height="14" aria-hidden="true" focusable="false" fill="currentColor"><path d="M5 2h2v2H5zM9 2h2v2H9zM5 7h2v2H5zM9 7h2v2H9zM5 12h2v2H5zM9 12h2v2H9z"/></svg>';
  move.tabIndex = -1; // The Move or swap button is the keyboard's way in.
  const name = doc.createElement('b'), sub = doc.createElement('span'), place = doc.createElement('button');
  name.textContent = title;
  sub.className = 'pw-head-sub';
  place.type = 'button';
  place.dataset[kind] = id;
  place.className = 'pw-head-place';
  place.title = 'Move or swap ' + title;
  place.setAttribute('aria-label', place.title);
  place.setAttribute('aria-haspopup', 'dialog');
  place.innerHTML = svg('<path d="M2 5.5h11M10 2.5l3 3-3 3M14 10.5H3M6 7.5l-3 3 3 3"/>');
  head.append(move, name, sub, place, collapse, reopen);
  return { head, sub, show(text) { if (sub.textContent !== text) { sub.textContent = text; sub.title = text; } } };
}

const styles = `
#sections#sections .pw-head{
  display:flex;align-items:center;gap:5px;box-sizing:border-box;min-width:0;height:22px;min-height:22px;margin:0;padding:0 4px;overflow:hidden;white-space:nowrap;
  font-size:12px;line-height:20px;list-style:none;cursor:grab;touch-action:none;user-select:none;
  color:var(--vscode-sideBarSectionHeader-foreground,var(--vscode-foreground,CanvasText));
  background:var(--vscode-sideBarSectionHeader-background,var(--vscode-sideBar-background,Canvas))!important;background-image:none!important;
  border:0;border-bottom:1px solid var(--vscode-panel-border,GrayText)
}
#sections#sections .pw-head>b{flex:0 1 auto;min-width:24px;overflow:hidden;text-overflow:ellipsis;font-weight:600}
#sections#sections .pw-head>.pw-head-sub{flex:1 9 0;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--vscode-descriptionForeground,inherit)}
#sections#sections .pw-head>button{
  display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:20px;height:19px;min-height:19px;margin:0;padding:0 3px;border:0;color:inherit;background:none;box-shadow:none
}
#sections#sections .pw-head>button[hidden]{display:none!important}
#sections#sections .pw-head>button:is([data-pane-move],[data-dock-grip]):not(.pw-head-place){min-width:12px;padding:0 1px;cursor:grab}
#sections#sections :is(.pw-head,summary)>:is(.pw-head-place,[data-pane-collapse],[data-pane-reopen],[data-dock-collapse],[data-dock-reopen]){cursor:pointer}
#sections#sections .pw-head>button:hover{background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))}
#sections#sections .pw-head>button:focus-visible{outline:1px solid var(--vscode-focusBorder,Highlight);outline-offset:-1px}
#sections#sections .pw-head[data-head-closed]>:not([data-pane-reopen],[data-dock-reopen]){display:none!important}
#sections#sections .pw-head[data-head-closed]{padding:0;cursor:default}
#sections#sections .pw-head[data-head-closed]>:is([data-pane-reopen],[data-dock-reopen]){flex:1 1 auto;width:100%;justify-content:flex-start;gap:6px;padding:0 6px;font-weight:600}
#sections#sections .pw-head[data-head-rail]{height:100%;width:24px;min-width:24px;border:0;border-inline:1px solid var(--vscode-panel-border,GrayText)}
#sections#sections .pw-head[data-head-rail]>:is([data-pane-reopen],[data-dock-reopen]){writing-mode:vertical-rl;height:100%;padding:6px 0}
@media(forced-colors:active){#sections#sections .pw-head{border-bottom-color:CanvasText}#sections#sections .pw-head>button{color:ButtonText;background:ButtonFace}}
`;

module.exports = { paneHead, styles };
