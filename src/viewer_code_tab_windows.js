
'use strict';
const { key } = require('./entity_file_order');

const COMMANDS = {
  'split-right': 'splitEditorRight',
  'split-move-right': 'moveEditorToNextGroup',
  'split-move-left': 'moveEditorToPreviousGroup',
  'move-new-window': 'moveEditorToNewWindow',
  'copy-new-window': 'copyEditorToNewWindow'
};

function plainFileUri(uri) {
  return !!uri?.fsPath && uri.scheme === 'file' && !uri.authority && !uri.query && !uri.fragment;
}

async function openWindowAction(vscode, binding, action, guard) {
  const suffix = COMMANDS[action];
  if (!Object.hasOwn(COMMANDS, action)) {
    throw new Error(`Unsupported window action "${action}". Supported: ${Object.keys(COMMANDS).join(', ')}.`);
  }
  const command = 'workbench.action.' + suffix;
  if (!binding || typeof binding.filename !== 'string') {
    throw new Error('Window action requires binding.filename.');
  }
  const target = key(binding.filename);
  guard(true);

  const doc = vscode.workspace.textDocuments.find(d =>
    !d.isClosed && plainFileUri(d.uri) && key(d.fileName) === target);
  if (!doc) {
    throw new Error(`No open native text document for "${binding.filename}"; open it in a native editor first.`);
  }

  function locate() {
    const matches = [];
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (input instanceof vscode.TabInputText && plainFileUri(input.uri) &&
            key(input.uri.fsPath) === target) {
          matches.push({ group, tab });
        }
      }
    }
    if (matches.length > 1) {
      throw new Error(`Ambiguous native tabs for "${binding.filename}": close duplicate tabs and retry.`);
    }
    return matches[0] || null;
  }
  const found = locate();

  const editor = await vscode.window.showTextDocument(doc, {
    preview: false,
    viewColumn: found ? found.group.viewColumn : undefined
  });

  const resolved = locate();
  const activeGroup = vscode.window.tabGroups.activeTabGroup;
  const activeTab = activeGroup && activeGroup.activeTab;
  const ok = editor && editor === vscode.window.activeTextEditor &&
    editor.document === doc && !doc.isClosed && vscode.workspace.textDocuments.includes(doc) &&
    resolved && resolved.group === activeGroup && resolved.tab === activeTab &&
    editor.viewColumn === activeGroup.viewColumn &&
    activeTab && activeTab.input instanceof vscode.TabInputText &&
    plainFileUri(activeTab.input.uri) && key(activeTab.input.uri.fsPath) === target &&
    (!found || (activeGroup === found.group && activeTab === found.tab));
  if (!ok) {
    throw new Error(`Native activation for "${binding.filename}" did not settle on the expected editor/tab; command not executed.`);
  }
  guard(false);
  return vscode.commands.executeCommand(command);
}

module.exports = { openWindowAction };
