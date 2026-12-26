'use strict';

// palette_catalog_link.js
// Asks the Palette Workshop Browser to open the catalog as a floating panel,
// then restores this webview's docked catalog view when the browser returns an
// authenticated one. palette_catalog_float.begin owns validation, stale
// rejection, nonce handling and the result; this module only supplies the
// injected callbacks. No source writes, no selection.

async function floatCatalog({ vscode, filename, panel, message, assertBound }) {
  const browser = require('./palette_workshop_browser');
  const { begin } = require('./palette_catalog_float');

  const view = message?.request?.view;

  // The requested view must match the bound source exactly, and the request id
  // must be a usable nonce; otherwise refuse before touching the browser.
  if (
    !view ||
    view.sourceHash !== message.sourceFingerprint ||
    !Number.isSafeInteger(message.requestId) ||
    message.requestId < 1
  ) {
    throw new Error('Invalid catalog float request.');
  }

  await begin({
    filename,
    view,
    assertBound,
    open: () =>
      browser.open(vscode.Uri.file(filename), { tab: 'palettes', autoFloat: true }),
    lookup: browser.browserSnapshot,
    modelFor: browser.modelFor,
    deliver: async (current) => {
      assertBound(); // sync: throws if the binding is stale
      const record = browser.browserSnapshot(filename);
      if (!record?.panel.active) throw Error('Focus the floating Palette Browser before returning.');
      await browser.restoreWindow(record);
      assertBound();
      panel.reveal(panel.viewColumn, false);
      assertBound();
      // Revalidate the returned view against the original binding.
      if (!current || current.sourceHash !== message.sourceFingerprint) {
        return false;
      }
      return await panel.webview.postMessage({
        type: 'catalogDockRestore',
        bindingGeneration: message.bindingGeneration,
        sourceFingerprint: message.sourceFingerprint,
        requestId: message.requestId,
        catalog: browser.modelFor(filename),
        view: current,
      });
    },
  });

  return 'Palette Browser floated.';
}

module.exports = floatCatalog;
