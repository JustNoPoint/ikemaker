'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const settings = require('../src/sff_layered_intake_settings');

const layer = (key, slot) => ({ key, name: key, slot, sourceIds: [key + '-1', key + '-2'] });
const layouts = [layer('base', 0), layer('background', 'background'), ...[1, 2, 3, 4].map(slot => layer(`layer${slot}`, slot)), layer('scratch', 'skip')];
const draft = base => settings.createLayeredIntakeSettings({ base, layers: layouts });
function override(state, key, patch) {
  let next = settings.openLayer(state, key);
  for (const [field, value] of Object.entries(patch)) next = settings.editLayerSetting(next, field, value);
  return settings.finishLayer(next);
}

test('compact inheritance retains all five artwork banks and keeps backgrounds outside conversion and AIR', () => {
  const state = draft({ numbering: { group: 7, startIndex: 14, step: 10 }, palette: { mode: 'shared' } });
  const review = settings.reviewLayeredIntakeSettings(state);
  assert.deepEqual(review.artworkRows.map(row => row.settings.numbering.group), [7, 10007, 20007, 30007, 40007]);
  assert.ok(review.artworkRows.every(row => row.settings.numbering.startIndex === 14 && row.settings.numbering.step === 10));
  assert.equal(review.paletteBatches.length, 1);
  assert.deepEqual(review.paletteBatches[0].sourceIds, layouts.filter(row => typeof row.slot === 'number').flatMap(row => row.sourceIds));
  assert.deepEqual(review.paletteBatches[0].transparency, { mode: 'alpha' });
  assert.equal(review.backgrounds[0].role, 'transparent-slot-swatch');
  assert.equal(review.skipped[0].key, 'scratch');
  assert.equal(review.airRows.length, 0);
  assert.throws(() => settings.openLayer(state, 'base'), /Enable Advanced Layered/);
});

test('layer navigation preserves drafts and cancels only the currently open page', () => {
  const start = settings.setAdvanced(draft({ numbering: { group: 15, startIndex: 9 } }), true);
  let state = settings.openLayer(start, 'base');
  state = settings.editLayerSetting(state, 'numbering.startIndex', 21);
  state = settings.stepLayer(state, 1);
  assert.equal(state.editor.key, 'layer1');
  state = settings.editLayerSetting(state, 'numbering.group', 800);
  assert.throws(() => settings.reviewLayeredIntakeSettings(state), /Close the layer settings/);
  state = settings.finishLayer(state, { cancel: true });
  assert.equal(settings.effectiveLayerSettings(state, 'layer1').numbering.group, 10015);
  assert.equal(settings.effectiveLayerSettings(state, 'base').numbering.startIndex, 21);
  assert.equal(settings.effectiveLayerSettings(start, 'base').numbering.startIndex, 9);
  assert.throws(() => settings.openLayer(state, 'background'), /artwork layer/);
});

test('copies sparse overrides, supports per-field inheritance, reset, and compact mode round trip', () => {
  let state = settings.setAdvanced(draft({ preview: { enabled: false } }), true);
  state = override(state, 'layer1', { 'transparency.mode': 'explicit', 'transparency.color': [0, 255, 0], 'preview.enabled': true });
  state = settings.copyLayerSettings(state, 'layer1', ['layer2', 'layer4']);
  state = settings.finishLayer(settings.editLayerSetting(settings.openLayer(state, 'layer2'), 'preview.enabled', undefined));
  state = settings.resetLayerSettings(state, 'layer4');
  assert.equal(settings.effectiveLayerSettings(state, 'layer1').preview.enabled, true);
  assert.equal(settings.effectiveLayerSettings(state, 'layer2').preview.enabled, false);
  assert.equal(settings.effectiveLayerSettings(state, 'layer2').transparency.mode, 'explicit');
  assert.equal(settings.effectiveLayerSettings(state, 'layer4').transparency.mode, 'alpha');
  state = settings.updateBaseSettings(state, { preview: { enabled: true } });
  assert.ok(settings.effectiveLayerSettings(state, 'layer2').preview.enabled);
  state = settings.setAdvanced(state, false);
  assert.equal(settings.effectiveLayerSettings(state, 'layer2').transparency.mode, 'alpha');
  state = settings.setAdvanced(state, true);
  assert.equal(settings.effectiveLayerSettings(state, 'layer2').transparency.mode, 'explicit');
});

test('shared palette scope refuses conflicting settings and foreign corner samples', () => {
  let state = settings.setAdvanced(draft({ palette: { mode: 'shared' } }), true);
  state = override(state, 'layer1', { 'palette.order': 'frequency' });
  assert.throws(() => settings.reviewLayeredIntakeSettings(state), /same palette order/);
  state = override(state, 'layer1', { 'palette.mode': 'own', 'transparency.mode': 'corner', 'transparency.sourceId': 'background-1' });
  assert.throws(() => settings.reviewLayeredIntakeSettings(state), /artwork source/);
  state = override(state, 'layer1', { 'transparency.sourceId': 'layer1-2' });
  const review = settings.reviewLayeredIntakeSettings(state);
  assert.deepEqual(review.paletteBatches.map(batch => [batch.mode, batch.sourceIds.length]), [['shared', 8], ['own', 2]]);
});

test('review separates exact master, True Color, eligible bake and AIR targets/actions', () => {
  let state = settings.setAdvanced(draft(), true);
  state = override(state, 'base', { 'palette.mode': 'master', 'palette.masterId': '1,1', 'air.enabled': true, 'air.target': 'body', 'air.action': 200 });
  state = override(state, 'layer1', { 'bake.enabled': true, 'air.enabled': true, 'air.target': 'cosmetic', 'air.action': 200 });
  state = override(state, 'layer2', { 'palette.mode': 'true-color' });
  const review = settings.reviewLayeredIntakeSettings(state);
  assert.deepEqual(review.bake, { key: 'layer1', slot: 1 });
  assert.deepEqual(review.airRows.map(({ target, action }) => [target, action]), [['body', 200], ['cosmetic', 200]]);
  assert.deepEqual(review.paletteBatches.flatMap(row => row.layerKeys), ['layer1','layer3','layer4']);
  assert.throws(() => settings.reviewLayeredIntakeSettings(state, { targetVersion: '2.0' }), /SFF 2.1/);
  state = override(state, 'layer1', { 'air.target': 'body' });
  assert.throws(() => settings.reviewLayeredIntakeSettings(state), /same action/);
});

test('AIR frame settings stay bound to their own layer during copy and review', () => {
  let state = settings.setAdvanced(draft(), true);
  const sourceOverrides = { 'layer1-2': { duration: 7, x: -2 } };
  state = override(state, 'layer1', { 'air.enabled': true, 'air.target': 'body', 'air.action': 10, 'air.frameOverrides': sourceOverrides });
  sourceOverrides['layer1-2'].duration = 9;
  state = settings.copyLayerSettings(state, 'layer1', ['layer2']);
  state = override(state, 'layer2', { 'air.action': 11 });
  const review = settings.reviewLayeredIntakeSettings(state);
  assert.deepEqual(review.airRows[0].frameOverrides, { 'layer1-2': { duration: 7, x: -2 } });
  assert.equal(review.airRows[1].frameOverrides, null);
  state = override(state, 'layer2', { 'air.frameOverrides': { 'base-1': { x: 100 } } });
  assert.throws(() => settings.reviewLayeredIntakeSettings(state), /outside its current source/);
});
