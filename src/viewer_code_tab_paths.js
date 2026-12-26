
'use strict';
const path = require('path');
exports.copyPath = function (vscode, binding, action) {
  const b = binding || {};
  const fail = m => Promise.reject(new Error('copyPath: ' + m));
  if (!b.filename || !b.defPath) return fail('binding requires absolute filename and defPath');
  const clip = vscode && vscode.env && vscode.env.clipboard;
  if (!clip || typeof clip.writeText !== 'function') return fail('vscode.env.clipboard.writeText unavailable');
  let text;
  if (action === 'copy-path') text = b.filename;
  else if (action === 'copy-relative-path' || action === 'copy-breadcrumbs-path') {
    let rel = '';
    try {
      if (vscode.workspace && vscode.Uri && typeof vscode.workspace.asRelativePath === 'function')
        rel = vscode.workspace.asRelativePath(vscode.Uri.file(b.filename), false) || '';
    } catch (_) {}
    if (!rel) rel = path.relative(path.dirname(b.defPath), b.filename);
    if (action === 'copy-relative-path') text = rel;
    else {
      const def = path.basename(path.dirname(b.defPath));
      const parts = rel.split(/[\\/]+/).filter(Boolean);
      if (parts[0] === def) parts.shift();
      text = [def].concat(parts).join(' › ');
    }
  } else return fail('unknown action "' + action + '"');
  return Promise.resolve(clip.writeText(text));
};
