'use strict';

// Whether the Text Editor Viewer offers suggestions while typing. One VS Code setting, also reachable from the viewer.
const TYPE = 'viewerCodeSuggestMode', SECTION = 'ikemenZss', KEY = 'viewer.codeSuggestions';

module.exports = function createSuggestions(vscode, context) {
  const pages = new Set();
  const automatic = () => vscode.workspace.getConfiguration?.(SECTION).get(KEY, 'automatic') !== 'shortcut';
  const publish = post => Promise.resolve(post({ type: TYPE, automatic: automatic() })).catch(() => {});
  const listener = vscode.workspace.onDidChangeConfiguration?.(event => {
    if (event.affectsConfiguration(`${SECTION}.${KEY}`)) for (const post of pages) void publish(post);
  });
  if (listener) context.subscriptions.push(listener);
  return {
    TYPE, automatic, publish,
    track(panel, post) { pages.add(post); panel.onDidDispose(() => pages.delete(post)); },
    async receive(message) {
      if (Object.keys(message).length !== 2 || typeof message.automatic !== 'boolean') return false;
      await vscode.workspace.getConfiguration(SECTION).update(KEY, message.automatic ? 'automatic' : 'shortcut', vscode.ConfigurationTarget.Global);
      for (const post of pages) void publish(post);
      return true;
    }
  };
};
