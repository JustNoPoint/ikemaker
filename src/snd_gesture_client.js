'use strict';

// The SND Viewer's description of itself for asset_gesture_client.
const { assetGestureClient } = require('./asset_gesture_client');

// Serialized into the page; `model` and `vscode` are the Viewer page's own.
function sndGesturePage() {
  const pane = document.getElementById('previewPane');
  if (!pane) return null;
  // The row highlighted in the sound list, which a single click moves without opening its waveform. A row is one
  // physical entry, also among repeated IDs; a row that is not listed cannot be dragged.
  const chosen = () => {
    const row = document.querySelector('#entries [data-sound-archive-index][aria-selected="true"]');
    return row && model.entries.find(entry => String(entry.archiveIndex) === row.dataset.soundArchiveIndex) || null;
  };
  return {
    id: 'sndGesture', message: 'sndGesture', noun: 'sound', vscode,
    header: () => ({ bindingGeneration: model.generation, sourceFingerprint: model.sourceFingerprint }),
    row: () => { const entry = chosen(); return entry ? { archiveIndex: entry.archiveIndex, group: entry.group, index: entry.index } : null; },
    label: () => {
      const entry = chosen(), same = model.entries.filter(item => item.group === entry.group && item.index === entry.index);
      return 'sound ' + entry.group + ',' + entry.index + ' · physical ' + entry.archiveIndex +
        (same.length > 1 ? ' · copy ' + (same.findIndex(item => item.archiveIndex === entry.archiveIndex) + 1) + ' of ' + same.length : '');
    },
    boundary: () => {
      const last = model.entries.reduce((found, item) => !found || item.archiveIndex > found.archiveIndex ? item : found, null);
      return last ? { kind: 'between-sounds', id: last.group + ',' + last.index + '@' + last.archiveIndex, position: model.entries.length } : null;
    },
    // WAV files take the same reviewed way as the drop box below. Voice cuts keep their own handling there.
    files: globalThis.ikmSndFiles && {
      invite: '⤓ Drop WAVs or a sound here',
      title: 'Drop a sound dragged from another SND Viewer, or WAV files to review before anything is added. Click to choose WAV files. If a file drag crosses VS Code tabs or side bars, hold Shift until the pointer is over this page.',
      add: () => globalThis.ikmSndFiles.add(), attach: (zone, say) => globalThis.ikmSndFiles.attach(zone, say)
    },
    mount: bar => pane.insertBefore(bar, pane.firstChild)
  };
}

function inject(html) {
  const nonce = /<script nonce="([^"]+)"/.exec(html), at = html.lastIndexOf('</body>');
  if (!nonce || at < 0) return html;
  return html.slice(0, at) + '<script nonce="' + nonce[1] + '">(()=>{const page=(' + sndGesturePage.toString() + ')();if(page)(' + assetGestureClient.toString() + ')(page)})()</script>' + html.slice(at);
}

module.exports = { inject };
