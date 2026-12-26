'use strict';

// Quick Add with no SFF open. The Add Sprites session is built around one existing archive, so with none open it is
// given a private, one-sprite 2.1 placeholder to read from. The placeholder is never a destination: it lives in the
// extension's private storage, is never shown or written to, and is deleted when the panel closes.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function placeholderBytes() {
  const { createSffBuildSpecification } = require('./sff_build_specification');
  const { createSffV21Png8Bytes } = require('./sff_v21_png8_writer');
  const { encodeIndexedPng } = require('./palette_indexed_png');
  const colors = Array.from({ length: 256 }, (_, index) => [index, index, index, index ? 255 : 0]);
  const plane = Buffer.from([1]), image = encodeIndexedPng({ width: 1, height: 1 }, plane, colors);
  const source = { relativePath: 'placeholder.png', byteHash: sha(image), decodedHash: sha(plane), width: 1, height: 1 };
  const spec = createSffBuildSpecification({ planId: 'quick-add-no-sff-placeholder', sourceRoot: 'input', target: { archiveIdentity: 'placeholder.sff', archiveFingerprint: null, sffVersion: '2.1' },
    requirements: ['sff-v2.1', 'preserve-authored-physical-order', 'immutable-source-snapshots', 'candidate-before-adoption', 'sprite-png8', 'embedded-palettes'],
    sprites: [{ entryId: 'sprite:0', group: 0, number: 0, axisX: 0, axisY: 0, colorDepth: 8, format: 'png8', compression: 'png8', paletteId: 'palette:0', duplicatePolicy: 'preserve-separate', crop: { mode: 'none', axisDeltaX: 0, axisDeltaY: 0 }, source }],
    palettes: [{ entryId: 'palette:0', group: 1, number: 1, tableOrder: 'sff', duplicatePolicy: 'preserve-separate', colors, source }], decisions: [], options: { shared: { fullRebuild: true }, backends: {} } });
  return createSffV21Png8Bytes(spec, { sources: new Map([['placeholder.png', image]]) });
}

function create(directory = require('./sff_private_storage').directory('builds')) {
  fs.mkdirSync(directory, { recursive: true });
  const folder = fs.mkdtempSync(path.join(directory, 'quick-add-no-sff-')), file = path.join(folder, 'no-sff-open.sff');
  fs.writeFileSync(file, placeholderBytes(), { flag: 'wx' });
  return Object.freeze({ path: file, dispose() { fs.rmSync(folder, { recursive: true, force: true }); } });
}

module.exports = { create };
