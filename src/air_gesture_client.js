'use strict';

// The AIR Viewer's description of itself for asset_gesture_client.
const { assetGestureClient } = require('./asset_gesture_client');

// Serialized into the page; `model`, `action` and `vscode` are the Viewer page's own.
function airGesturePage() {
  const stage = document.getElementById('stage');
  if (!stage) return null;
  const style = document.createElement('style');
  const nonce = document.querySelector('style[nonce]')?.nonce;
  if (nonce) style.nonce = nonce;
  style.textContent = '.center:has(>#airGestureBar){grid-template-rows:auto minmax(200px,1fr) 126px!important}';
  document.head.append(style);
  // The Viewer shows the first block of a repeated Action number, so which physical block is dragged is chosen here.
  const pick = document.createElement('select');
  pick.id = 'airGestureOccurrence';
  pick.setAttribute('aria-label', 'Which block of this Action number to transfer');
  const occurrences = () => action ? model.actions.filter(item => item.number === action.number).sort((a, b) => a.sourceOrder - b.sourceOrder) : [];
  let shown = '';
  const current = () => {
    const all = occurrences(), key = model.sourceFingerprint + '/' + (action && action.number);
    if (key !== shown) {
      shown = key;
      pick.replaceChildren(...all.map((item, index) => new Option('copy ' + (index + 1) + ' of ' + all.length + ' · line ' + item.line, String(item.sourceOrder))));
      pick.hidden = all.length < 2;
    }
    return all.find(item => String(item.sourceOrder) === pick.value) || all[0] || null;
  };
  return {
    id: 'airGesture', message: 'airGesture', noun: 'Action', vscode,
    header: () => ({ bindingGeneration: model.bindingGeneration, sourceFingerprint: model.sourceFingerprint }),
    row: () => { const item = current(); return item ? { physicalIndex: item.sourceOrder, number: item.number } : null; },
    label: () => { const item = current(); return 'Action ' + item.number + ' · block #' + item.sourceOrder; },
    boundary: () => {
      const last = model.actions.reduce((found, item) => !found || item.sourceOrder > found.sourceOrder ? item : found, null);
      return last ? { kind: 'between-actions', id: 'action:' + last.number + '@' + last.sourceOrder, position: last.sourceOrder + 1 } : null;
    },
    mount: bar => { bar.insertBefore(pick, bar.children[1]); stage.parentNode.insertBefore(bar, stage); }
  };
}

function inject(html) {
  const nonce = /<script nonce="([^"]+)"/.exec(html), at = html.lastIndexOf('</body>');
  if (!nonce || at < 0) return html;
  return html.slice(0, at) + '<script nonce="' + nonce[1] + '">(()=>{const page=(' + airGesturePage.toString() + ')();if(page)(' + assetGestureClient.toString() + ')(page)})()</script>' + html.slice(at);
}

// The same Viewer pages also carry the hold shown while the editor is behind a saved AIR.
module.exports = { inject: html => require('./air_hold_client').inject(inject(html)) };
