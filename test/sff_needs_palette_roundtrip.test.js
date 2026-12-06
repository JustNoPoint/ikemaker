'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const handoffs = require('../src/sff_needs_palette_handoff');
const { encodeIndexedPng } = require('../src/palette_indexed_png');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { createSffV21Png8Bytes } = require('../src/sff_v21_png8_writer');

const originalLoad = Module._load;
Module._load = function (request, parent, main) {
  if (request === 'vscode') return { Uri: { file: fsPath => ({ fsPath }) }, window: {}, workspace: { workspaceFolders: [] }, commands: {} };
  return originalLoad.call(this, request, parent, main);
};
const quick = require('../src/sff_add_sprites_workspace');
Module._load = originalLoad;

const hash = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-intake-workshop-return-'));
  require('../src/sff_private_storage').register({ globalStorageUri: { fsPath: root } });
  try {
    const colors = Array.from({ length: 256 }, (_, i) => [i, i, i, i ? 255 : 0]);
    const indices = Buffer.from([1]), png = encodeIndexedPng({ width: 1, height: 1 }, indices, colors);
    const source = { relativePath: 'input/sprite.png', byteHash: hash(png), decodedHash: hash(indices), width: 1, height: 1 };
    const spec = createSffBuildSpecification({ planId: 'return-fixture', sourceRoot: 'input', target: { archiveIdentity: 'target.sff', sffVersion: '2.1' },
      sprites: [{ entryId: 'sprite', group: 1, number: 1, axisX: 0, axisY: 0, colorDepth: 8, format: 'png8', compression: 'png8', paletteId: 'palette', duplicatePolicy: 'preserve-separate', source }],
      palettes: [{ entryId: 'palette', group: 1, number: 1, tableOrder: 'sff', duplicatePolicy: 'preserve-separate', colors, source }],
      requirements: ['sff-v2.1', 'sprite-png8', 'embedded-palettes'], decisions: [], options: { shared: {}, backends: {} } });
    const target = path.join(root, 'target.sff'), archive = createSffV21Png8Bytes(spec, { sources: new Map([[source.relativePath, png]]) });
    const sourcePaths = ['second.png', 'first.png'].map(name => path.join(root, name));
    for (const filename of sourcePaths) fs.writeFileSync(filename, png);
    fs.writeFileSync(target, archive);
    let handoff;
    const api = { window: {}, Uri: { file: fsPath => ({ fsPath }) }, commands: { async executeCommand(command, uri, options) {
      assert.equal(command, 'ikemen.palette.openWorkspace');
      assert.equal(uri.fsPath, target);
      handoff = options.handoff;
    } } };
    const sender = quick.createEmbeddedSession(target, api);
    const selected = await sender.seedSources(sourcePaths);
    const message = {
      action: 'paletteWorkshop', sourceIds: selected.map(item => item.id), group: 7, startIndex: 19,
      numberingMode: 'stepped', collisionPolicy: 'next-free', anchor: 'top-right', offsetX: -8, offsetY: 11,
      cropMode: 'after-axis', palette: 'needs-palette', tilingMethod: 'reviewed-tiles',
      directAir: true, shareIdentical: true, reversed: true, detect: true, png8Optimization: 'zlib9-smaller-only'
    };
    assert.deepEqual(await sender.handle(message), { type: 'close' });
    sender.dispose();
    assert.deepEqual(handoffs.revalidate(handoff).sources.map(row => row.intake.id), message.sourceIds);
    assert.deepEqual(handoff.sources.map(row => row.intake.name), selected.map(row => row.name));
    assert.ok(handoff.sources.every(row => fs.existsSync(row.filename)), 'private source snapshots outlive the original popup');
    let context = { needsPaletteHandoff: handoff, returnContext: handoff.returnContext };
    const service = { snapshot: () => ({ context }), mutate: (_filename, patch) => ({ context: context = { ...context, ...patch.context } }) };
    await assert.rejects(() => handoffs.returnToIntake(service, target, async () => { throw Error('Unable to open restored Quick Import'); }), /Unable to open/);
    assert.equal(context.needsPaletteHandoff.handoffHash, handoff.handoffHash);

    fs.writeFileSync(sourcePaths[0], Buffer.concat([png, Buffer.from([0])]));
    await assert.rejects(() => handoffs.returnToIntake(service, target, async () => assert.fail('Stale original reached the new panel')), /changed/i);
    fs.writeFileSync(sourcePaths[0], png);
    const replacement = Buffer.from(archive); replacement[100] ^= 1;
    fs.writeFileSync(target, replacement);
    await assert.rejects(() => handoffs.returnToIntake(service, target, async () => assert.fail('Stale target reached the new panel')), /target SFF changed/i);
    fs.writeFileSync(target, archive);
    const snapshot = handoff.sources[1].filename;
    fs.writeFileSync(snapshot, Buffer.concat([png, Buffer.from([0])]));
    await assert.rejects(() => handoffs.returnToIntake(service, target, async () => assert.fail('Stale retained source reached the new panel')), /changed/i);
    fs.writeFileSync(snapshot, png);
    assert.equal(context.needsPaletteHandoff.handoffHash, handoff.handoffHash, 'failed validation keeps the return available');

    const receiver = quick.createEmbeddedSession(target, api);
    const restored = await handoffs.returnToIntake(service, target, guarded => receiver.restoreRetained(guarded));
    assert.deepEqual(restored.sources.map(row => row.id), message.sourceIds);
    assert.deepEqual(restored.sources.map(row => row.name), selected.map(row => row.name));
    for (const key of ['group','startIndex','numberingMode','collisionPolicy','anchor','offsetX','offsetY','cropMode','tilingMethod',
      'directAir','shareIdentical','reversed','detect','png8Optimization']) assert.equal(restored.choices[key], message[key], key);
    assert.equal(context.needsPaletteHandoff, null);
    assert.deepEqual(fs.readFileSync(target), archive);
    assert.deepEqual(await receiver.handle({ action: 'cancel' }), { type: 'close' });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

main().then(() => console.log('Palette Workshop returns the exact Quick Import batch and rejects stale source or target evidence.')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
