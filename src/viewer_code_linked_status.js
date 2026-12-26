'use strict';

// "Syncing edits…" in the status bar, only when the user goes straight between the live Viewer and the text tab of the
// same file while the side they arrive at is behind. It has no command, takes no focus and delays nothing.
const { identity } = require('./viewer_character_owner_choice');

const SYNCING = '$(sync~spin) Syncing edits…';
const REASON_MS = 8000;
const ARRIVING = {
  native: 'Syncing edits from the Text Editor Viewer into this file',
  viewer: 'Syncing edits from this file into the Text Editor Viewer'
};

// `behind(side)` says whether the 'native' tab or the 'viewer' tab does not yet show the newest text.
function createLinkedStatus({ vscode, filename, viewType, behind, reasonMs = REASON_MS }) {
  const tabs = vscode.window.tabGroups;
  if (!tabs?.onDidChangeTabs || !vscode.window.createStatusBarItem) return { refresh() {}, fail() {}, dispose() {} };
  let item, showing = null, timer, disposed = false;

  const sameFile = uri => uri?.scheme === 'file' && Boolean(uri.fsPath) && identity(uri.fsPath) === identity(filename);
  function side() {
    const input = tabs.activeTabGroup?.activeTab?.input;
    if (!input) return 'other';
    if (typeof vscode.TabInputText === 'function' && input instanceof vscode.TabInputText) return sameFile(input.uri) ? 'native' : 'other';
    if (typeof vscode.TabInputCustom === 'function' && input instanceof vscode.TabInputCustom) {
      return input.viewType === viewType && sameFile(input.uri) ? 'viewer' : 'other';
    }
    return 'other';
  }
  function hide() {
    clearTimeout(timer);
    showing = null;
    item?.hide();
  }
  function put(text, label) {
    item ||= vscode.window.createStatusBarItem(vscode.StatusBarAlignment?.Left);
    item.name = 'Text Editor Viewer sync';
    item.text = text;
    item.tooltip = label;
    item.accessibilityInformation = { label, role: 'status' };
    item.show();
  }

  let current = side();
  function switched() {
    if (disposed) return;
    const next = side();
    if (next === current) return;
    const from = current;
    current = next;
    hide();
    if ((from === 'viewer' && next === 'native' || from === 'native' && next === 'viewer') && behind(next)) {
      showing = next;
      put(SYNCING, ARRIVING[next]);
    }
  }
  const subscriptions = [tabs.onDidChangeTabs(switched), tabs.onDidChangeTabGroups?.(switched)];

  return {
    // Clears as soon as the side being waited for is current. It never appears from here.
    refresh() { if (showing && !behind(showing)) hide(); },
    // Replaces a showing status with why the text will not arrive.
    fail(reason) {
      if (!showing) return;
      hide();
      const text = 'Edits not synced: ' + reason;
      put('$(warning) ' + (text.length > 120 ? text.slice(0, 119) + '…' : text), text);
      timer = setTimeout(hide, reasonMs);
      timer.unref?.();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      for (const subscription of subscriptions) subscription?.dispose();
      item?.dispose();
    }
  };
}

module.exports = { createLinkedStatus, SYNCING };
