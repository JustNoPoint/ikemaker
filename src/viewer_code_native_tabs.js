'use strict';
const fs = require('fs');
const order = require('./entity_file_order');
const nativeReturn = require('./viewer_code_native_return');
const isNativeUri = (u) => !!u?.fsPath && u.scheme === 'file' && !u.authority && !u.query && !u.fragment;
function nativeTabs(vscode) {
  const out = [];
  const groups = vscode && vscode.window && vscode.window.tabGroups && vscode.window.tabGroups.all;
  if (!groups || !vscode.TabInputText) return out;
  for (const g of groups) for (const t of (g && g.tabs) || []) {
    if (t && t.input instanceof vscode.TabInputText && isNativeUri(t.input.uri)) out.push(t);
  }
  return out;
}
function project(vscode, panels) {
  const map = new Map();
  const open = new Map();
  for (const t of nativeTabs(vscode)) {
    const k = order.key(t.input.uri.fsPath);
    if (!open.has(k)) open.set(k, t);
  }
  if (!open.size) return map;
  const owners = new Map();
  const viewed = new Set();
  for (const p of panels || []) {
    const b = p && p.binding;
    if (b?.filename) viewed.add(order.key(b.filename));
    if (!Array.isArray(b?.files)) continue;
    for (const f of b.files) {
      if (!f || !f.filename || !/\.(zss|cns)$/i.test(f.filename)) continue;
      const k = order.key(f.filename);
      const prev = owners.get(k);
      if (prev) {
        if (f.problem || !f.real || prev.file.real !== f.real || order.key(prev.defPath) !== order.key(b.defPath)) prev.bad = true;
        continue;
      }
      owners.set(k, { defPath: b.defPath, file: f, binding: b, bad: !!f.problem || !f.real });
    }
  }
  for (const [k, tab] of open) {
    const o = owners.get(k);
    if (viewed.has(k) || !o || o.bad) continue;
    const uri = tab.input.uri, f = o.file, b = o.binding;
    const assertCurrent = () => {
      if (b.assertCurrent() === false) throw new Error('Stale binding: ' + f.filename);
      let real;
      try { real = fs.realpathSync(f.filename); } catch (e) { throw new Error('Native file missing: ' + f.filename); }
      if (real !== f.real || fs.realpathSync(uri.fsPath) !== real) throw new Error('Native file changed: ' + f.filename);
      if (!nativeTabs(vscode).some((t) => t.input.uri.fsPath === uri.fsPath)) throw new Error('Native tab closed: ' + f.filename);
    };
    map.set(k, {
      native: true,
      binding: { filename: f.filename, defPath: b.defPath, assertCurrent },
      async reveal(guard) {
        guard(); assertCurrent();
        const doc = await vscode.workspace.openTextDocument(uri);
        guard(); assertCurrent();
        if (!doc || doc.isClosed || !isNativeUri(doc.uri) || doc.uri.toString() !== uri.toString()) {
          throw new Error('Native document unavailable: ' + f.filename);
        }
        const viewColumn = nativeReturn(vscode, doc);
        if (viewColumn == null) throw new Error('Native view column unavailable: ' + f.filename);
        return vscode.window.showTextDocument(doc, { viewColumn, preview: false });
      }
    });
  }
  return map;
}
module.exports = { project };
