'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createCompactConversionReview } = require('../src/sff_compact_conversion_review');
const { rgbaPng, indexedSourcePng } = require('../src/sff_reader');

function fixture(inputIndexed = false) {
  const red = [255, 0, 0, 255];
  const indexed = (color = red) => indexedSourcePng(1, 1, Buffer.from([1]), Array.from({ length: 256 }, (_, index) => index === 1 ? color : [0, 0, 0, 0]));
  const original = { paths: ['first.png'], admittedBuffers: [inputIndexed ? indexed() : rgbaPng(1, 1, Buffer.from(red))],
    sourceProvenance: [null], palette: 'image', paletteMode: 'image' };
  const prepared = { ...original, paths: ['private-output.png'], admittedBuffers: [indexed()] };
  const existing = { id: 'retained', name: 'retained.png', width: 1, height: 1 };
  const controls = { writer: 'ikemaker', releases: 0, direct: [], draftSources: [existing], overrides: {} };
  const creator = {
    compactIntakeBaseDraft(_path, direct) {
      controls.direct.push(direct);
      return { draft: { sources: direct ? [] : controls.draftSources, configuration: { overrides: direct ? {} : controls.overrides }, target: { identities: [] } } };
    },
    sourceFromFile(filename, meta, bytes) {
      return { id: meta.sourceIdentity, name: filename, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    },
    compactIntakeConfiguration(message) { return { group: message.group, startIndex: message.startIndex, cropMode: message.cropMode }; },
    mergeCreatorSources(draft, additions) { draft.sources.push(...additions); },
    applyReviewedSheetIdentities() {},
  };
  const host = createCompactConversionReview({ creator, targetPath: 'target.sff', targetRevision: 'target-fingerprint', writer: () => controls.writer,
    admit: () => original, prepare: async () => ({ admission: prepared, dispose() { controls.releases++; } }) });
  const review = { action: 'conversionReview', revision: 1, group: 7, startIndex: 10, cropMode: 'none', sourceIds: ['first'] };
  return { host, indexed, original, prepared, controls, review };
}

test('compact review binds its destination, current numbering, viewed output and currently prepared bytes', async () => {
  const { host, indexed, original, prepared, controls, review } = fixture();
  const writeReview = await host.handle({ ...review, conversionDestination: 'write' });
  assert.equal(writeReview.state.items[0].identity, '7,10');
  assert.equal(controls.releases, 1, 'the retained review keeps bytes, allowing preparation resources to be released');
  const apply = { ...review, action: 'buildNow', conversionDestination: 'write', previewConversion: true, conversionApproval: { token: writeReview.state.token } };
  assert.throws(() => host.assertCurrent(apply, original, prepared), /Open the current staged indexed output/);
  const frame = await host.handle({ action: 'conversionFrame', revision: 1, token: writeReview.state.token, frameRequest: 4, index: 0 });
  assert.equal(frame.frameRequest, 4);
  assert.equal(frame.frame.id, 'first');
  host.assertCurrent(apply, original, prepared);
  assert.throws(() => host.assertCurrent(apply, { ...original, admittedBuffers: [indexed()] }, prepared), /staged indexed output/);
  assert.throws(() => host.assertCurrent(apply, original, { ...prepared, admittedBuffers: [] }), /batch changed/);
  assert.throws(() => host.assertCurrent({ ...apply, action: 'stage' }, original, prepared), /Write or Stage destination/);
  assert.throws(() => host.assertCurrent(apply, original, { ...prepared, admittedBuffers: [indexed([0, 0, 255, 255])] }), /staged indexed output/);
  controls.writer = 'sprmake2';
  assert.throws(() => host.assertCurrent(apply, original, prepared), /staged indexed output/);
  controls.writer = 'ikemaker';

  const retainedReview = await host.handle({ ...review, revision: 2, conversionDestination: 'stage' });
  assert.equal(retainedReview.state.items[0].identity, '7,11', 'Stage includes retained Creator rows while direct Write does not');
  const staged = { ...apply, revision: 2, action: 'stage', conversionDestination: 'stage', conversionApproval: { token: retainedReview.state.token } };
  const staleFrame = await host.handle({ action: 'conversionFrame', revision: 1, token: writeReview.state.token, index: 0 });
  assert.match(staleFrame.error, /preview changed/);
  await host.handle({ action: 'conversionFrame', revision: 2, token: retainedReview.state.token, index: 0 });
  host.assertCurrent(staged, original, prepared);
  controls.draftSources = [];
  assert.throws(() => host.assertCurrent(staged, original, prepared), /staged indexed output/);
  host.reset();
  assert.throws(() => host.assertCurrent(staged, original, prepared), /Review and open/);
});

test('compact no-conversion review returns a tokenless result for existing indexed sources', async () => {
  const { host, original, prepared, review } = fixture(true);
  const response = await host.handle({ ...review, conversionDestination: 'stage' });
  assert.deepEqual(response.state, { notRequired: true, items: [], pageCount: 0 });
  host.assertCurrent({ ...review, action: 'stage', conversionDestination: 'stage', previewConversion: true, conversionApproval: null }, original, prepared);
  assert.throws(() => host.assertCurrent({ ...review, action: 'buildNow', conversionDestination: 'stage', previewConversion: true }, original, prepared), /Write or Stage destination/);
});

test('exact master review includes intentionally reindexed originals and transparent-slot evidence', async () => {
  const { host, original, prepared, review } = fixture(true);
  original.palette = 'master:1,1';
  prepared.paletteMode = 'target';
  const response = await host.handle({ ...review, conversionDestination: 'write' });
  assert.equal(response.state.items.length, 1);
  assert.equal(response.state.items[0].reindexed, true);
  const result = await host.handle({ action: 'conversionFrame', revision: 1, token: response.state.token, index: 0 });
  assert.deepEqual(result.frame.transparency, { transparentPixels: 0, partialAlphaPixels: 0, totalPixels: 1, index0Alpha: 0 });
  host.assertCurrent({ ...review, action: 'buildNow', conversionDestination: 'write', previewConversion: true,
    conversionApproval: { token: response.state.token } }, original, prepared);
});

test('refuses an own-palette preview when a retained Creator override would replace its table', async () => {
  const { host, prepared, controls, review } = fixture();
  const { compactSourceMetadata } = require('../src/sff_quick_index_admission');
  const { sourceIdentity } = compactSourceMetadata(prepared.paths[0], prepared.sourceProvenance[0]);
  controls.overrides[sourceIdentity] = { paletteId: '1,2' };
  for (const reversed of [false, true]) {
    const result = await host.handle({ ...review, reversed, conversionDestination: 'stage' });
    assert.match(result.error, /Clear the override in Creator/);
  }
});
