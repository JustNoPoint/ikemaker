'use strict';

// Opens the live Viewer as an optional custom text editor of its file. VS Code then knows which document the Viewer
// tab belongs to, so its own Save and Auto Save rules (focus change included) apply. Nothing here saves or changes a
// setting. The text editor stays the default, and only the open command connects a Viewer to an owner and range.
const path = require('node:path');

const VIEW_TYPE = 'ikemen.viewerCode.editor';
const OPEN_TIMEOUT = 15000;
const key = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
const UNCONNECTED = '<!doctype html><html lang="en"><head><meta charset="UTF-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Text Editor Viewer</title></head><body>' +
  '<p role="status">This Text Editor Viewer is not connected, and nothing here is edited or saved. Close this tab, then run ' +
  '<strong>Open Text Editor Viewer</strong> to choose the character and the range again.</p></body></html>';

function createCustomEditorOpener(vscode, context, connect, bindText) {
  const waiting = new Map(), open = new Map();
  const sameChoice = (a, b) => (a.kind || 'code') === (b.kind || 'code') && key(a.defPath || '') === key(b.defPath || '') && a.range.start === b.range.start &&
    a.range.end === b.range.end && a.expected === b.expected;

  context.subscriptions.push(vscode.window.registerCustomEditorProvider(VIEW_TYPE, {
    // A plain file can be reopened by exact URI. A code range still needs an explicit owner and range.
    resolveCustomTextEditor(document, panel) {
      const file = (document.uri?.scheme || 'file') === 'file' && document.fileName ? key(document.fileName) : '';
      let request = waiting.get(file);
      if (!request && file && bindText && !open.has(file)) {
        try {
          const binding = bindText(document);
          if (binding) request = { binding, done() {}, fail: error => vscode.window.showWarningMessage(error.message) };
        } catch (error) { void vscode.window.showWarningMessage(error.message); }
      }
      if (!request) {
        panel.webview.options = { enableScripts: false, localResourceRoots: [] };
        panel.webview.html = UNCONNECTED;
        return;
      }
      waiting.delete(file);
      try {
        request.binding.assertCurrent();
        panel.webview.options = { enableScripts: true, localResourceRoots: [] };
        panel.title = path.basename(request.binding.filename) + ' — Text Editor Viewer';
        let explicitReveal;
        connect(request.binding, panel, revealTab => { explicitReveal = revealTab; });
        open.set(file, { panel, binding: request.binding, explicitReveal });
        panel.onDidDispose(() => { if (open.get(file)?.panel === panel) open.delete(file); });
        request.done(panel);
      } catch (error) {
        panel.webview.options = { enableScripts: false, localResourceRoots: [] };
        panel.webview.html = UNCONNECTED;
        request.fail(error);
      }
    }
  }, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false }));

  const reveal = binding => vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(binding.filename), VIEW_TYPE,
    { viewColumn: vscode.ViewColumn.Active, preview: false });

  return async function openViewer(binding) {
    const file = key(binding.filename);
    if (waiting.has(file)) throw Error('The Text Editor Viewer for this file is still opening.');
    const existing = open.get(file);
    if (existing) {
      const sameText = binding.kind && existing.binding.kind === binding.kind &&
        key(existing.binding.defPath || '') === key(binding.defPath || '');
      if (sameChoice(existing.binding, binding) || sameText) {
        binding.assertCurrent();
        existing.explicitReveal?.();
        existing.panel.reveal(existing.panel.viewColumn, false);
        return existing.panel;
      }
      // One Viewer per file. Another choice replaces it only when it holds no unwritten or staged work, or the user agrees.
      if (!await require('./viewer_close').prepare([existing.panel], vscode)) return;
      existing.panel.dispose();
      open.delete(file);
    }
    let timer;
    const connected = new Promise((done, fail) => {
      waiting.set(file, { binding, done, fail });
      timer = setTimeout(() => fail(Error('VS Code did not open the Text Editor Viewer for this file. Close any earlier Viewer tab for it and try again.')), OPEN_TIMEOUT);
    });
    connected.catch(() => {});
    try {
      await reveal(binding);
      return await connected;
    } finally {
      clearTimeout(timer);
      waiting.delete(file);
    }
  };
}

module.exports = { createCustomEditorOpener, VIEW_TYPE };
