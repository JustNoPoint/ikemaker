'use strict';
async function pickConnected(vscode, binding, assertActive, readDef) {
  const path = require('path');
  const { assignedFiles } = require('./viewer_code_files');
  const { key } = require('./entity_file_order');
  assertActive();
  binding.assertOwnerCurrent();
  const defPath = binding.defPath;
  const dir = path.dirname(defPath);
  const items = [];
  const seen = new Set();
  for (const f of assignedFiles(defPath, readDef())) {
    if (!f || f.problem || !f.real) continue;
    const ext = path.extname(f.filename).toLowerCase();
    if (ext !== '.zss' && ext !== '.cns') continue;
    const k = key(f.filename);
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ label: path.basename(f.filename), description: path.relative(dir, f.filename), detail: (f.labels || []).join(', '), file: f });
  }
  if (!items.length) return null;
  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select connected code file', matchOnDescription: true, matchOnDetail: true });
  if (!picked || !items.includes(picked)) return null;
  const snap = picked.file;
  const filename = snap.filename;
  const prove = () => {
    assertActive();
    binding.assertOwnerCurrent();
    const k = key(filename);
    const cur = assignedFiles(defPath, readDef()).find(f => f && key(f.filename) === k);
    if (!cur || cur.filename !== filename || cur.problem || !cur.real) throw new Error('connected file no longer valid');
    if (key(cur.real) !== key(snap.real)) throw new Error('real path changed');
    if ((cur.labels || []).join('\u0000') !== (snap.labels || []).join('\u0000')) throw new Error('labels changed');
    return cur;
  };
  prove();
  return { filename, defPath, prove };
}
module.exports = pickConnected;
