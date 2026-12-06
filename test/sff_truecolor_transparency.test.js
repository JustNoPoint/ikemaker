'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { crc32 } = require('../src/sff_png8_source');
const { decodePng } = require('../src/palette_index_organizer_model');
const { encodeIndexedPng, readIndexedPng } = require('../src/palette_indexed_png');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { createSffV21Bytes } = require('../src/sff_v21_writer');
const { assertSffV21Mixed } = require('../src/sff_v21_mixed_strict_validator');
const T = require('../src/sff_truecolor_transparency');

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function chunk(type, data) { const name = Buffer.from(type), out = Buffer.alloc(data.length + 12); out.writeUInt32BE(data.length); name.copy(out, 4); data.copy(out, 8); out.writeUInt32BE(crc32(Buffer.concat([name, data])), data.length + 8); return out; }
// 8-bit PNG of colour type 2 (RGB) or 6 (RGBA), optional tRNS payload.
function png(width, height, type, pixels, trns = null) {
  const channels = type === 2 ? 3 : 4, ihdr = Buffer.alloc(13), raw = Buffer.alloc(height * (width * channels + 1));
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = type;
  for (let y = 0; y < height; y++) { const at = y * (width * channels + 1); raw[at] = 0; pixels.copy(raw, at + 1, y * width * channels, (y + 1) * width * channels); }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), ...(trns ? [chunk('tRNS', Buffer.from(trns))] : []), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const magentaKey = [0, 255, 0, 0, 0, 255]; // 16-bit samples R=255 G=0 B=255
const rgb = Buffer.from([255, 0, 255, 10, 20, 30, 255, 0, 255, 250, 240, 230]); // two magenta pixels
const keyedPng = () => png(2, 2, 2, rgb, magentaKey);
const expectedRgba = Buffer.from([255, 0, 255, 0, 10, 20, 30, 255, 255, 0, 255, 0, 250, 240, 230, 255]);

test('RGB24 + tRNS with keyed pixels is preserved as an exact RGBA32 snapshot; the original is untouched', () => {
  const source = keyedPng(), before = Buffer.from(source);
  const inspected = T.inspectTruecolorTransparency(source);
  assert.equal(inspected.hasTrns, true);
  assert.deepEqual(inspected.key, [255, 0, 255]);
  assert.equal(inspected.keyedPixels, 2);
  assert.equal(inspected.preserve, true);
  assert.equal(inspected.format, 'png32');
  assert.equal(inspected.decodedHash, sha(expectedRgba));
  const result = T.normalizeTruecolorTransparency(source);
  assert.ok(source.equals(before), 'source bytes unchanged');
  assert.equal(result.normalized, true);
  assert.equal(result.kind, T.KIND);
  assert.equal(result.originalByteHash, sha(source));
  assert.equal(result.outputByteHash, sha(result.bytes));
  const out = decodePng(result.bytes);
  assert.equal(out.colorType, 6);
  assert.ok(out.rgba.equals(expectedRgba), 'keyed pixels alpha 0 with their RGB kept; others opaque and identical');
  assert.equal(T.truecolorColorDepth(source), 32);
});

test('RGB24 without keyed pixels keeps png24, the original bytes and the legacy RGB decoded hash', () => {
  const noMatch = png(2, 2, 2, rgb, [0, 1, 0, 2, 0, 3]), plain = png(2, 2, 2, rgb);
  for (const [source, hasTrns] of [[noMatch, true], [plain, false]]) {
    const inspected = T.inspectTruecolorTransparency(source);
    assert.equal(inspected.hasTrns, hasTrns);
    assert.equal(inspected.keyedPixels, 0);
    assert.equal(inspected.format, 'png24');
    assert.equal(inspected.decodedHash, sha(rgb), 'same hash as the existing RGB24 evidence');
    const result = T.normalizeTruecolorTransparency(source);
    assert.equal(result.normalized, false);
    assert.strictEqual(result.bytes, source);
    assert.equal(T.truecolorColorDepth(source), 24);
  }
});

test('RGBA, indexed and non-8-bit sources are not handled here and are returned untouched', () => {
  const rgba = png(2, 2, 6, expectedRgba);
  const colors = Array.from({ length: 256 }, () => [0, 0, 0, 255]); colors[0] = [0, 0, 0, 0]; colors[5] = [9, 9, 9, 255];
  const indexed = encodeIndexedPng({ width: 2, height: 1 }, Buffer.from([0, 5]), colors);
  for (const source of [rgba, indexed]) {
    assert.equal(T.inspectTruecolorTransparency(source).applicable, false);
    const result = T.normalizeTruecolorTransparency(source);
    assert.equal(result.normalized, false);
    assert.strictEqual(result.bytes, source);
  }
  assert.deepEqual([...readIndexedPng(indexed).indices], [0, 5], 'indexed slots untouched');
  assert.equal(T.truecolorColorDepth(rgba), 32);
  assert.throws(() => T.truecolorColorDepth(indexed), /colour type 2/);
  const sixteen = png(1, 1, 2, Buffer.from([1, 2, 3])); sixteen[24] = 16;
  assert.equal(T.inspectTruecolorTransparency(sixteen).applicable, false);
  assert.throws(() => T.inspectTruecolorTransparency(Buffer.from('not a png')), /valid PNG/);
});

test('the normalized snapshot passes the existing v2.1 writer and strict validator as png32 with alpha retained', () => {
  const result = T.normalizeTruecolorTransparency(keyedPng());
  const sprite = { entryId: 'keyed', group: 10, number: 0, axisX: 0, axisY: 0, colorDepth: result.colorDepth, format: result.format, compression: result.format, paletteId: null, linkTargetEntryId: null,
    duplicatePolicy: 'preserve-separate', crop: { mode: 'none', axisDeltaX: 0, axisDeltaY: 0 },
    source: { relativePath: 'input/keyed.png', byteHash: result.outputByteHash, decodedHash: result.decodedHash, width: 2, height: 2, provenance: { kind: 'truecolor-trns-test', truecolorTransparency: { kind: result.kind, originalByteHash: result.originalByteHash, keyedPixels: result.keyedPixels } } } };
  const spec = createSffBuildSpecification({ planId: 'truecolor-trns-test', sourceRoot: 'input', target: { archiveIdentity: 'trns.sff', sffVersion: '2.1' }, sprites: [sprite], palettes: [],
    requirements: ['sff-v2.1', 'preserve-authored-physical-order', 'immutable-source-snapshots', 'candidate-before-adoption', 'sprite-truecolor'], decisions: [], options: { shared: {}, backends: {} } });
  const bytes = createSffV21Bytes(spec, { sources: new Map([['input/keyed.png', result.bytes]]) });
  const report = assertSffV21Mixed(bytes, spec);
  assert.deepEqual(report.sprites.map(row => [row.format, row.colorDepth, row.pixelKind, row.decodedHash]), [[12, 32, 'rgba32', sha(expectedRgba)]]);
});

test('legacy behaviour this fixes: the same source written as png24 loses its tRNS transparency', () => {
  const source = keyedPng();
  const sprite = { entryId: 'legacy', group: 10, number: 0, axisX: 0, axisY: 0, colorDepth: 24, format: 'png24', compression: 'png24', paletteId: null, linkTargetEntryId: null,
    duplicatePolicy: 'preserve-separate', crop: { mode: 'none', axisDeltaX: 0, axisDeltaY: 0 },
    source: { relativePath: 'input/legacy.png', byteHash: sha(source), decodedHash: sha(rgb), width: 2, height: 2, provenance: { kind: 'truecolor-trns-test' } } };
  const spec = createSffBuildSpecification({ planId: 'truecolor-trns-legacy', sourceRoot: 'input', target: { archiveIdentity: 'legacy.sff', sffVersion: '2.1' }, sprites: [sprite], palettes: [],
    requirements: ['sff-v2.1', 'preserve-authored-physical-order', 'immutable-source-snapshots', 'candidate-before-adoption', 'sprite-truecolor'], decisions: [], options: { shared: {}, backends: {} } });
  const report = assertSffV21Mixed(createSffV21Bytes(spec, { sources: new Map([['input/legacy.png', source]]) }), spec);
  assert.deepEqual(report.sprites.map(row => [row.pixelKind, row.decodedHash]), [['rgb24', sha(rgb)]], 'png24 stores RGB only: the keyed magenta becomes visible');
});

test('Creator source evidence and package preserve keyed RGB through both SFF writers', async context => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
  const load = Module._load;
  let commands, creator;
  try {
    Module._load = function (request, parent, main) {
      if (request === 'vscode') return { Uri: { file: fsPath => ({ fsPath }) }, workspace: { workspaceFolders: [], getConfiguration: () => ({ get: (_key, fallback) => fallback }) }, window: {}, env: {}, commands: {} };
      return load.call(this, request, parent, main);
    };
    commands = require('../src/sff_commands');
    creator = require('../src/sff_creator_workspace');
  } finally {
    Module._load = load;
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-trns-package-'));
  try {
    const colors = Array.from({ length: 256 }, (_, i) => [i, i, i, i ? 255 : 0]);
    const indexed = encodeIndexedPng({ width: 2, height: 2 }, Buffer.from([0, 1, 3, 200]), colors);
    const originals = [['keyed.png', keyedPng()], ['opaque.png', png(2, 2, 2, rgb)], ['indexed.png', indexed]];
    for (const [name, data] of originals) fs.writeFileSync(path.join(root, name), data);
    assert.equal(creator.sourceFromFile(path.join(root, 'keyed.png')).decodedHash, sha(expectedRgba));
    assert.equal(creator.sourceFromFile(path.join(root, 'opaque.png')).decodedHash, sha(rgb));
    assert.equal(creator.defaultDraft().configuration.directAir, false);
    assert.equal(creator.safeDraft({ configuration: { directAir: true, gifAirAfterBuild: true } }).configuration.gifAirAfterBuild, false);
    assert.equal(creator.safeDraft({ configuration: { directAir: 'true' } }).configuration.directAir, false);
    const manifestPath = path.join(root, 'review.csv'), outputDirectory = path.join(root, 'package'), outputSff = path.join(root, 'target.sff');
    fs.writeFileSync(manifestPath, [
      'OriginalRelativePath,ComputedGroup,ImageIndex,AxisX,AxisY,SourceSHA256,ReviewStatus',
      ...originals.map(([name, data], i) => `${name},50,${i},0,0,${sha(data)},APPROVED`), ''
    ].join('\r\n'));
    const build = await commands.createBuildPackage({
      manifestPath, sourceRoot: root, outputDirectory, outputSff, candidateOutputSff: path.join(outputDirectory, 'candidate.sff'),
      buildProfile: { getHitIndexing: { enabled: false } }, duplicateHandling: { sprites: 'preserve-separate', palettes: 'preserve-separate' }
    });
    const [keyed, opaque, indexedRow] = build.specification.sprites;
    assert.deepEqual([keyed.format, opaque.format, indexedRow.format], ['png32', 'png24', 'png8']);
    assert.equal(keyed.source.decodedHash, sha(expectedRgba));
    assert.equal(opaque.source.byteHash, sha(originals[1][1]));
    assert.equal(opaque.source.decodedHash, sha(rgb));
    const retained = build.receipt.approvedSourceSnapshots.find(item => item.entryId === keyed.entryId);
    assert.deepEqual(fs.readFileSync(path.join(outputDirectory, retained.relativePath)), originals[0][1]);
    assert.equal(retained.byteHash, sha(originals[0][1]));
    const native = createSffV21Bytes(build.specification, { sources: new Map(build.specification.sprites.map(({ source }) =>
      [source.relativePath, fs.readFileSync(path.join(outputDirectory, source.relativePath))])) });
    const { parseSffBuffer, spritePng } = require('../src/sff_reader'), read = bytes => parseSffBuffer(bytes);
    const assertInstalled = bytes => {
      const result = read(bytes);
      assert.deepEqual(result.sprites.map(row => row.colorDepth), [32, 24, 8]);
      assert.deepEqual(decodePng(spritePng(result, result.sprites[0])).rgba, expectedRgba);
      assert.deepEqual(readIndexedPng(spritePng(result, result.sprites[2])).indices, Buffer.from([0, 1, 3, 200]));
    };
    assertInstalled(native);
    const manifest = require('../src/media_editor_manifest').write([
      { type: 'sprite', group: 51, index: 0, file: 'keyed.png' },
      { type: 'sprite', group: 51, index: 1, file: 'opaque.png' }
    ]);
    const interchange = require('../src/sff_media_interchange').planImport(read(native), manifest, manifestPath, filename => fs.readFileSync(filename));
    const added = interchange.archive.sprites.filter(item => item.group === 51);
    assert.deepEqual(added.map(item => item.colorDepth), [32, 24]);
    assert.deepEqual(decodePng(spritePng(interchange.archive, added[0])).rgba, expectedRgba);
    if (process.platform === 'win32' && fs.existsSync(build.sprmake)) {
      const execution = await commands.executeGeneratedBuild(build, { confirmAdoption: async () => true });
      assert.equal(execution.validation.strict.status, 'passed');
      assertInstalled(fs.readFileSync(outputSff));
      context.diagnostic('Bundled SprMake2 built and independently verified the exact keyed RGBA pixels.');
    }
    for (const [name, data] of originals) assert.deepEqual(fs.readFileSync(path.join(root, name)), data);
  } finally { fs.rmSync(root, { recursive: true }); }
});
