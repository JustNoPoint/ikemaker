'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const controllers = require('../data/sctrl.json');
const triggers = require('../data/triggers.json');
const catalog = require('../data/engine-capability-catalog.json');
const engine = require('../src/engine_registry_model');
const policy = require('../src/engine_capability_policy');
const { filterAvailable } = require('../src/catalog_capability_filter');
const { RUNTIME_CAPABILITY_IDS } = require('../src/runtime_capability_ids');
const { analyzeZss } = require('../src/analyzer');

const snapshot = target => ({ enabledCapabilities: RUNTIME_CAPABILITY_IDS.filter(id => policy.decision(catalog, target, id).enabled) });
const stable = snapshot(engine.STABLE_TARGET);
const older = snapshot({ buildId: 'ikemen-go-nightly-fb269c975745-windows-x64', channel: 'nightly', commit: 'fb269c975745d3effc447af4c6d74dd2988fc9ba' });
const newer = snapshot({ buildId: 'ikemen-go-nightly-f7f2b01e33c2-windows-x64', channel: 'nightly', commit: 'f7f2b01e33c22e58a0a90f7291e5e356fcfeee7b' });
const names = (snap, controller, source = controllers) => filterAvailable(source, snap).find(entry => entry.name === controller).params.map(p => p.name);

test('HitFallSet, allowpalfx and shadow position follow the exact build', () => {
  for (const snap of [stable, older]) {
    assert.ok(names(snap, 'HitFallSet').includes('xvel') && names(snap, 'HitFallSet').includes('yvel'));
    assert.ok(!names(snap, 'HitFallSet').includes('velocity'));
    assert.ok(!names(snap, 'HitOverride').includes('allowpalfx'));
  }
  assert.deepEqual(names(newer, 'HitFallSet'), ['value', 'velocity']);
  assert.ok(names(newer, 'HitOverride').includes('allowpalfx'));
  assert.ok(older.enabledCapabilities.every(id => newer.enabledCapabilities.includes(id)), 'the newer build keeps inherited support');
  const cached = controllers.map(entry => entry.name === 'ModifyShadow'
    ? { ...entry, params: [...entry.params, { name: 'x' }, { name: 'y' }, { name: 'z' }] } : entry);
  assert.ok(names(stable, 'ModifyShadow', cached).includes('x'));
  for (const name of ['x', 'y', 'z']) assert.ok(!names(newer, 'ModifyShadow', cached).includes(name));
  for (const controller of ['ModifyShadow', 'ModifyReflection']) {
    assert.ok(names(stable, controller).includes('offset'));
    assert.ok(!names(stable, controller).includes('x'), 'no position suggestions are added');
  }
});

test('diagnostics agree with the offered parameters', () => {
  const source = ['[StateDef 100]', 'hitFallSet {', '  xvel: 1;', '  velocity: 1, 2;', '}',
    'hitOverride {', '  attr: SCA, NA;', '  stateNo: 100;', '  allowPalFx: 1;', '}', 'modifyShadow {', '  x: 1;', '}'].join('\n');
  const flagged = snap => analyzeZss(source, { capabilities: snap }).issues
    .filter(issue => issue.code === 'unsupported-engine-capability').map(issue => issue.line);
  assert.deepEqual(flagged(stable), [3, 8]);
  assert.deepEqual(flagged(newer), [2, 11]);
});

test('trigger signatures match the compiler', () => {
  const byName = name => triggers.find(entry => entry.name === name);
  assert.deepEqual(byName('DrawPal').argumentSlots[0].choices.map(choice => choice.value), ['group', 'index']);
  assert.equal(byName('GroundLevel').arguments, 'none');
  assert.equal(byName('JugglePoints').signature, 'JugglePoints(id)');
});

const issues = (source, snap) => analyzeZss(source, { capabilities: snap }).issues.map(issue => issue.code);

test('stable recognizes HitDefVar(hitdamage)', () => {
  assert.deepEqual(issues('if HitDefVar(hitdamage) > 0 {}', stable), []);
});

test('stable rejects bare AnimLoopCount', () => {
  assert.deepEqual(issues('if AnimLoopCount > 0 {}', stable), ['unsupported-engine-capability']);
  assert.deepEqual(issues('if AnimLoopCount > 0 {}', older), []);
});

test('HitDefVar string returns stay Nightly-only', () => {
  const entry = snap => filterAvailable(triggers, snap).find(item => item.name === 'HitDefVar');
  assert.ok(!entry(stable).returnType.includes('strings'));
  assert.ok(entry(older).returnType.includes('strings'));
});

test('HitDefVar completion and signature help use the fall.?velocity names', () => {
  const { normalizeTriggerCatalog } = require('../src/trigger_catalog_normalization');
  const { triggerSignatureHelp } = require('../src/language_providers');
  const upstream = [{ name: 'HitDefVar', signature: 'HitDefVar(param)', description: 'Use fall.velocity.x, fall.velocity.y or fall.velocity.z.' }];
  const expected = ['fall.xvelocity', 'fall.yvelocity', 'fall.zvelocity'];
  for (const entries of [filterAvailable(normalizeTriggerCatalog(triggers), stable), normalizeTriggerCatalog(upstream)]) {
    const entry = entries.find(item => item.name === 'HitDefVar');
    assert.deepEqual(entry.argumentSlots[0].choices.map(choice => choice.value), expected);
    const shown = JSON.stringify([entry, triggerSignatureHelp({ name: 'HitDefVar', activeParameter: 0 }, entries, stable)]);
    assert.ok(!/fall\.velocity\./i.test(shown));
  }
});
