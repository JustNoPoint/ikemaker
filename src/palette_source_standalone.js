'use strict';

const bridge = require('./palette_source_bridge');
const policy = require('./webview_policy');
const header = require('./palette_workshop_header');

const READY_TIMEOUT_MS = 15000;

function bootstrapHtml(panel) {
  const client = String(bridge.clientScript()).replace(/<\/script/gi, '<\\/script');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Source images · Palette Workshop</title>
<style>
${header.styles()}
html, body { height: 100%; margin: 0; }
body {
  display: flex; flex-direction: column;
  background: var(--vscode-editor-background);
  color: var(--vscode-editor-foreground);
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
}
header[inert] { opacity: .6; pointer-events: none; }
#pickerStatus {
  margin: 0; padding: 8px 16px;
  color: var(--vscode-descriptionForeground);
  border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-editorWidget-border));
}
#sections { flex: 1 1 auto; min-height: 0; position: relative; overflow: auto; }
</style>
</head>
<body>
<header id="pickerHeader" inert>${header.html()}</header>
<p id="pickerStatus" role="status">Choosing source images…</p>
<main id="sections"></main>
<script>
const vscode = acquireVsCodeApi();
${client}

vscode.postMessage({ type: 'palettePickerReady' });
</script>
</body>
</html>`;
  return policy.protect(html, panel.webview.cspSource);
}

async function openSourcePickerPanel(vscode, column) {
  const panel = vscode.window.createWebviewPanel(
    'ikemenPaletteWorkspace',
    'Source images · Palette Workshop',
    column,
    { enableScripts: true, retainContextWhenHidden: true }
  );

  return new Promise((resolve, reject) => {
    let settled = false;
    let detached = false;
    let closed = false;
    let readyTimer = null;
    const subscriptions = [];

    function clearBootstrapTimer() {
      if (readyTimer !== null) { clearTimeout(readyTimer); readyTimer = null; }
    }

    function detach() {
      if (detached) return;
      detached = true;
      clearBootstrapTimer();
      while (subscriptions.length) subscriptions.pop().dispose();
    }

    function dispose() {
      if (detached || closed) return;
      panel.dispose();
    }

    function settle(value) {
      if (settled) return;
      settled = true;
      clearBootstrapTimer();
      resolve(value);
    }

    subscriptions.push(panel.onDidDispose(() => {
      closed = true;
      bridge.cancel(panel);
      detach();
      settle(null);
    }));

    subscriptions.push(panel.webview.onDidReceiveMessage((message) => {
      if (closed || !message || typeof message !== 'object') return;
      if (message.type === 'paletteSourceReply') {
        bridge.receive(panel, message);
        return;
      }
      if (message.type === 'palettePickerReady') {
        settle({ panel, detach, dispose, get closed(){ return closed; } });
      }
    }));

    readyTimer = setTimeout(() => {
      readyTimer = null;
      if (settled || closed) return;
      settled = true;
      detach();
      panel.dispose();
      reject(new Error('Palette source picker did not become ready within ' +
        (READY_TIMEOUT_MS / 1000) + 's; the provisional panel was closed.'));
    }, READY_TIMEOUT_MS);

    panel.webview.html = bootstrapHtml(panel);
  });
}

module.exports = { openSourcePickerPanel };

