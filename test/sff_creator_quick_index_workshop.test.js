'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createCreatorQuickIndexWorkshopLease, verifyCreatorQuickIndexWorkshopDraft, verifyCreatorQuickIndexRequestRevision } = require('../src/sff_creator_quick_index_workshop');
const { createQuickIndexReview } = require('../src/sff_quick_index_intake');
const { bindQuickIndexPalettes } = require('../src/sff_quick_index_palette');
const handoffs = require('../src/sff_needs_palette_handoff');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { createSffV21Png8Bytes } = require('../src/sff_v21_png8_writer');
const { rgbaPng, indexedSourcePng } = require('../src/sff_reader');
const { readIndexedPng8 } = require('../src/sff_png8_source');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

test('Creator Workshop arrangement returns bound to its live draft and requires fresh converted preview', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-creator-quick-index-workshop-'));
  try {
    const target = path.join(root, 'creator.sff');
    const archive = createSffV21Png8Bytes(createSffBuildSpecification({ planId: 'creator-handoff', sourceRoot: 'input',
      target: { archiveIdentity: 'creator.sff', sffVersion: '2.1' }, sprites: [], palettes: [], decisions: [],
      requirements: ['sff-v2.1', 'sprite-png8', 'embedded-palettes'], options: { shared: {}, backends: {} } }));
    fs.writeFileSync(target, archive);
    const originalTable = Array.from({ length: 256 }, (_, i) => [i, i, 255 - i, i ? 255 : 0]);
    const admittedBuffers = [rgbaPng(2, 1, Buffer.from([255, 0, 0, 255, 0, 0, 255, 255])),
      indexedSourcePng(2, 1, Buffer.from([0, 7]), originalTable)];
    const sourceIds = ['marked-rgba', 'marked-indexed'];
    const paths = sourceIds.map(id => path.join(root, id + '.png'));
    paths.forEach((filename, i) => fs.writeFileSync(filename, admittedBuffers[i]));
    const admission = { paths, admittedBuffers, sourceProvenance: [null, null] };
    const settings = { order: 'first-occurrence', transparency: { mode: 'alpha' } };
    let restored;
    const resolver = createQuickIndexReview(() => ({ admission, options: { sourceIds, settings,
      targetRevision: digest(archive), workshopReview: restored, occupiedPalettes: new Set(['4,20']),
      destination: { intent: 'stage', paletteGroup: 4 },
      finalRows: [{ ordinal: 1, identity: '9,0' }, { ordinal: 0, identity: '9,1' }] } }));
    const first = resolver.handle({ action: 'quickIndexReview', revision: 1 });
    assert.deepEqual(first.state.items.map(row => row.identity), ['9,1']);
    const { workshopReview } = resolver.openWorkshop({ quickIndexApproval: { token: first.state.token } });
    const owner = createCreatorQuickIndexWorkshopLease();
    const binding = { target, draftFingerprint: 'authoring-draft', writer: 'ikemaker' };
    const lease = owner.open({ ...binding, reviewToken: first.state.token, request: { sourceIds }, markedIds: sourceIds });
    const handoff = handoffs.create({
      target: { filename: target, bytes: archive.length, hash: digest(archive), version: '2.1' },
      sources: paths.map((filename, i) => ({ filename, bytes: admittedBuffers[i].length, hash: digest(admittedBuffers[i]),
        width: 2, height: 1, bitDepth: 8, colorType: admittedBuffers[i][25] })),
      returnContext: { command: 'sff.openCreator', targetPath: target, creatorIntake: { lease, paletteIds: ['4,20'] } },
      tilingMethod: 'single-palette', workshopReview,
    });
    let current = { context: { needsPaletteHandoff: handoff } };
    const service = { snapshot: () => current, mutate: (_owner, patch) => { current = { context: { ...current.context, ...patch.context } }; } };
    const edit = { handoffHash: handoff.handoffHash, order: [0, 2, 1], placement: { group: 4, number: 20 }, label: 'Creator order' };
    await assert.rejects(handoffs.returnToIntake(service, target, assert.fail, edit), /already exists/);
    await assert.rejects(handoffs.returnToIntake(service, target, returned => owner.validate(returned, { ...binding, writer: 'sprmake2' }),
      { ...edit, placement: { group: 4, number: 22 } }), /Creator draft, writer/);
    await handoffs.returnToIntake(service, target, returned => {
      const saved = owner.validate(returned, binding);
      assert.deepEqual(saved.markedIds, sourceIds);
      restored = returned.workshopReview;
      owner.close(saved.lease);
      resolver.reset();
      return { panel: true };
    }, { ...edit, placement: { group: 4, number: 22 } });
    assert.equal(current.context.needsPaletteHandoff, null);
    assert.throws(() => owner.validate(handoff, binding), /Creator draft, writer/);
    assert.deepEqual(fs.readFileSync(target), archive);
    paths.forEach((filename, i) => assert.deepEqual(fs.readFileSync(filename), admittedBuffers[i]));
    const second = resolver.handle({ action: 'quickIndexReview', revision: 2 });
    assert.deepEqual(second.state.placement, { group: 4, number: 22 });
    assert.notEqual(second.state.token, first.state.token);
    assert.throws(() => resolver.materialize({ previewIndexed: true, quickIndexApproval: { token: second.state.token } }), /Open a staged indexed image/);
    resolver.handle({ action: 'quickIndexFrame', revision: 2, token: second.state.token, index: 0 });
    const output = resolver.materialize({ previewIndexed: true, quickIndexApproval: { token: second.state.token } });
    try {
      assert.deepEqual(output.admittedBuffers[1], admittedBuffers[1], 'already-indexed PNG retains its bytes');
      assert.deepEqual([...readIndexedPng8(output.admittedBuffers[0]).indices], [2, 1]);
      const draft = { configuration: { imagePaletteGroup: 4, imagePaletteTableOrder: 'index', overrides: {} }, target: { palettes: [] } };
      bindQuickIndexPalettes(draft, sourceIds.map((id, i) => ({ id, provenance: output.sourceProvenance[i] })), output.admittedBuffers, root);
      assert.deepEqual(draft.configuration.overrides, { 'marked-rgba': { paletteId: '4,22' } });
      assert.equal(draft.configuration.importedPalettes[0].id, '4,22');
    } finally { output.dispose(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('only the matching durable draft and public revisions can enter a Creator Workshop review', () => {
  const retained = { sourceIds: ['first'], destination: 'stage' };
  const fingerprint = draft => digest(JSON.stringify(draft));
  assert.equal(verifyCreatorQuickIndexWorkshopDraft(retained, { ...retained }, fingerprint), retained);
  assert.throws(() => verifyCreatorQuickIndexWorkshopDraft(retained, { ...retained, sourceIds: ['replaced'] }, fingerprint), /changed or is still saving/);
  for (const revision of [-1, undefined, '1', 1.5]) {
    assert.throws(() => verifyCreatorQuickIndexRequestRevision(revision), /revision is invalid/);
  }
  assert.doesNotThrow(() => verifyCreatorQuickIndexRequestRevision(0));
});

test('a superseded Creator Workshop lease explains which review to return from', () => {
  const owner = createCreatorQuickIndexWorkshopLease();
  const binding = { target: 'creator.sff', draftFingerprint: 'retained', writer: 'ikemaker' };
  const request = { ...binding, reviewToken: 'review', request: { sourceIds: ['one'] }, markedIds: ['one'] };
  const older = owner.open(request), newer = owner.open(request);
  const handoff = lease => ({ returnContext: { creatorIntake: { lease } }, workshopReview: { token: 'review' } });
  assert.throws(() => owner.validate(handoff(older), binding), /newer Creator Quick Index session superseded/);
  assert.equal(owner.validate(handoff(newer), binding).lease, newer);
});
