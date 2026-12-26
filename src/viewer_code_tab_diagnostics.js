'use strict';
const fileKey = require('./entity_file_order').key;

function isRelevantFileUri(uri) {
  return !!uri && uri.scheme === 'file' && !uri.authority && !uri.query && !uri.fragment;
}

exports.create = function create(vscode, context, reg, notify) {
  const severityEnum = (vscode && vscode.DiagnosticSeverity) || {};
  const ERROR = typeof severityEnum.Error === 'number' ? severityEnum.Error : 0;
  const WARNING = typeof severityEnum.Warning === 'number' ? severityEnum.Warning : 1;

  // Fresh read every call; nothing is cached across files or events.
  function counts(filename) {
    const result = { errors: 0, warnings: 0 };
    if (typeof filename !== 'string' || filename.length === 0) return result;
    try {
      if (!vscode || !vscode.Uri || typeof vscode.Uri.file !== 'function') return result;
      if (!vscode.languages || typeof vscode.languages.getDiagnostics !== 'function') return result;
      const diagnostics = vscode.languages.getDiagnostics(vscode.Uri.file(filename));
      if (!diagnostics || typeof diagnostics.length !== 'number') return result;
      for (let i = 0; i < diagnostics.length; i++) {
        const diagnostic = diagnostics[i];
        if (!diagnostic) continue;
        if (diagnostic.severity === ERROR) result.errors += 1;
        else if (diagnostic.severity === WARNING) result.warnings += 1;
      }
    } catch (_) {
      // Tolerate missing or throwing APIs; report zero counts.
    }
    return result;
  }

  function onDidChangeDiagnostics(event) {
    const affected = new Map();
    for (const uri of event.uris || []) {
      if (!isRelevantFileUri(uri) || !uri.fsPath) continue;
      const entryKey = fileKey(uri.fsPath);
      if (affected.has(entryKey)) continue;
      const entry = reg.get(entryKey);
      if (!entry) continue;
      const tally = counts(entry.binding.filename);
      entry.diagnostics = tally;
      affected.set(entryKey, { token: entry.token, ...tally });
    }
    if (affected.size) notify([...affected.values()]);
  }

  if (context?.subscriptions && vscode.languages?.onDidChangeDiagnostics) {
    context.subscriptions.push(vscode.languages.onDidChangeDiagnostics(onDidChangeDiagnostics));
  }
  return counts;
};
