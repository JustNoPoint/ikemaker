'use strict';
// Exact-URI match only: identical basenames in other folders never collide.
module.exports = function nativeReturnColumn(vscode, document) {
  const w = vscode && vscode.window;
  if (!w || !vscode.TabInputText || !w.tabGroups || !Array.isArray(w.tabGroups.all) || !Array.isArray(w.visibleTextEditors)) return undefined;
  const uri = document && document.uri;
  if (!uri || uri.scheme !== 'file' || uri.authority || uri.query || uri.fragment || typeof uri.toString !== 'function') return undefined;
  const key = uri.toString();
  const isMatch = (tab) => !!tab && tab.input instanceof vscode.TabInputText && !!tab.input.uri && tab.input.uri.toString() === key;
  const validCol = (c) => Number.isInteger(c) && c > 0;
  const cols = new Set();
  for (const g of w.tabGroups.all) {
    if (!g || !validCol(g.viewColumn) || !Array.isArray(g.tabs)) continue;
    if (g.tabs.some(isMatch)) cols.add(g.viewColumn);
  }
  if (cols.size === 0) return undefined;
  if (cols.size === 1) return cols.values().next().value;
  const vis = new Set();
  for (const e of w.visibleTextEditors) {
    if (e && e.document === document && validCol(e.viewColumn) && cols.has(e.viewColumn)) vis.add(e.viewColumn);
  }
  if (vis.size === 1) return vis.values().next().value;
  const a = w.tabGroups.activeTabGroup;
  if (a && validCol(a.viewColumn) && cols.has(a.viewColumn) && Array.isArray(a.tabs) && a.tabs.some(isMatch)) return a.viewColumn;
  throw new Error('Ambiguous native text tabs for ' + key + ' in viewColumns [' + Array.from(cols).join(', ') + ']. Close duplicate tabs or focus the intended editor group, then retry.');
};
