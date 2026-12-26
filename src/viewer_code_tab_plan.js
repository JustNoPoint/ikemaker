
'use strict';
const { key } = require('./entity_file_order');
const VIEW = 'ikemen.viewerCode.editor';
const ACTIONS = ['close', 'close-others', 'close-right', 'close-saved', 'close-all', 'keep-open'];

function isViewer(tab, vscode) {
  const i = tab.input;
  if (typeof vscode.TabInputCustom !== "function" || !(i instanceof vscode.TabInputCustom) || i.viewType !== VIEW) return false;
  const u = i.uri;
  return !!u && u.fsPath && u.scheme === 'file' && !u.query && !u.fragment && !u.authority;
}

function entryKey(entry) {
  const b = entry && entry.binding;
  const p = b && b.filename;
  return p ? key(p) : null;
}

// Unique viewer tab across all groups, in the entry's own column. Never by label.
function locate(vscode, entry) {
  const k = entryKey(entry);
  if (!k || !entry.panel) return null;
  const hits = [];
  for (const g of vscode.window.tabGroups.all)
    for (const t of g.tabs)
      if (isViewer(t, vscode) && key(t.input.uri.fsPath) === k) hits.push({ group: g, tab: t });
  if (hits.length !== 1) return null;
  return hits[0].group.viewColumn === entry.panel.viewColumn ? hits[0] : null;
}

function planTabs(vscode, entries, target, action) {
  if (ACTIONS.indexOf(action) < 0) throw new Error('unknown action: ' + action);
  const list = Array.isArray(entries) ? entries : [];
  if (!target || list.indexOf(target) < 0) throw new Error('missing target');
  const hit = locate(vscode, target);
  if (!hit || target.hidden || !Number.isInteger(hit.group.viewColumn)) return null;
  const group = hit.group, tab = hit.tab;
  if (action === 'keep-open') return { group, tab, closing: [] };
  if (action === 'close') return { group, tab, closing: [{ entry: target, tab }] };

  const idx = group.tabs.indexOf(tab);
  const peers = new Map();
  for (const e of list) {
    if (e === target || e.hidden || !e.panel || e.panel.viewColumn !== group.viewColumn) continue;
    const h = locate(vscode, e);
    if (!h || h.group !== group || peers.has(h.tab)) return null; // ambiguous bulk scope
    peers.set(h.tab, e);
  }

  const closing = [];
  group.tabs.forEach((t, i) => {
    const e = t === tab ? target : peers.get(t);
    if (!e) return;
    if (action === 'close-others' && t === tab) return;
    if (action === 'close-right' && i <= idx) return;
    if (action === 'close-saved' && !(t.isDirty === false && !e.dirty)) return;
    closing.push({ entry: e, tab: t });
  });
  return { group, tab, closing };
}

module.exports = { planTabs };
