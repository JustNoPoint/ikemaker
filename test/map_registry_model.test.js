'use strict';

const assert = require('assert');
const model = require('../src/map_registry_model');

const source = `# Temporary visible UI for validating the authored hit classification.
# Event contract (owned by the attacking player):
# JNP_UI_event_type 0 = none, 1 = Counter Hit, 2 = Punish Counter
# JNP_UI_event_serial increments once for every published event
# JNP_UI_event_owner attacker player ID

map(JNP_UI_event_type) := 1;
if map(JNP_UI_event_type) = 1 {
  map(JNP_UI_event_serial) += 1;
}
map(Simple) = 4;
map(MoveName) := "sLP";
`;

const occurrences = model.occurrences(source, 'common.zss', 'zss');
const type = occurrences.filter((item) => item.name === 'JNP_UI_event_type');
assert.deepStrictEqual(type.map((item) => item.access), ['write', 'read']);
assert.strictEqual(type[0].observedValue, '1');
assert.ok(type[0].notes.map((note) => note.text).join('\n').includes('0 = none'));
assert.strictEqual(occurrences.find((item) => item.name === 'JNP_UI_event_serial').access, 'read-write');
assert.strictEqual(occurrences.find((item) => item.name === 'Simple').access, 'read', 'equality must never be treated as a writer');
assert.strictEqual(occurrences.find((item)=>item.name==='MoveName').valueKind,'string');

const entries = model.aggregate(occurrences);
const event = entries.find((entry) => entry.name === 'JNP_UI_event_type');
assert.deepStrictEqual(event.suggestedPath, ['JNP', 'UI', 'event']);
assert.strictEqual(event.ownership, 'Unknown');
assert.strictEqual(event.runtimeReceiver, 'Unknown');
assert.ok(event.notes[0].filename.endsWith('common.zss'));
const serial = entries.find((entry) => entry.name === 'JNP_UI_event_serial');
assert.strictEqual(serial.displayReads, 1, 'read-write must count as visible read activity');
assert.strictEqual(serial.displayWrites, 1, 'read-write must count as visible write activity');
const moveName=entries.find(entry=>entry.name==='MoveName');assert.deepStrictEqual(moveName.valueKinds,['string']);assert.strictEqual(moveName.stringWrites,1);
assert.deepStrictEqual(model.namespaceFor('JNP_SF6_UI_event_type'), { author: 'JNP', game: 'SF6', confirmed: true });
assert.deepStrictEqual(model.namespaceFor('TeamZ2_HDBZ_guard_mode'), { author: 'TeamZ2', game: 'HDBZ', confirmed: true });
assert.strictEqual(model.namespaceFor('JNP_cfg_shared').confirmed, false);

const tree = model.buildTree(entries);
assert.ok(tree.children.has('JNP'));
assert.ok(model.search(entries, 'counter hit').some((entry) => entry.name === 'JNP_UI_event_type'));
assert.strictEqual(model.snippet('JNP_UI_event_type', 'name'), 'JNP_UI_event_type');
assert.strictEqual(model.snippet('JNP_UI_event_type', 'read'), 'map(JNP_UI_event_type)');
assert.strictEqual(model.snippet('JNP_UI_event_type', 'compare', '2'), 'map(JNP_UI_event_type) = 2');
assert.strictEqual(model.snippet('JNP_UI_event_type', 'set', '2'), 'map(JNP_UI_event_type) := 2;');
assert.throws(() => model.snippet('JNP_UI_event_type', 'read', '1', 'lua'), /not validated/);

const lexical = model.occurrences('map(A) := 1; map(B) := 2; text: "map(NotAReference)"; # map(NotEither)', 'multi.zss', 'zss');
assert.deepStrictEqual(lexical.map((item) => item.name), ['A', 'B']);
assert.deepStrictEqual(lexical.map((item) => item.access), ['write', 'write']);

const cns = model.occurrences('[State Add]\ntype = MapAdd\nMap(collection) = 1\ntrigger1 = Map(collection) < 10\n[State Set]\ntype = MapSet\nMap(total) = 4', 'legacy.cns', 'ikemen-cns');
assert.deepStrictEqual(cns.filter((item) => item.name === 'collection').map((item) => item.access), ['read-write', 'read']);
assert.strictEqual(cns.find((item) => item.name === 'total').access, 'write');
const cnsOrder = model.occurrences('[State Set]\ntrigger1 = Map(condition) = 1\nMap(target) = 4\ntype = MapSet\n[State Add]\ntrigger1 = Map(otherCondition) = 1\ntype = MapAdd\nMap(accumulator) = 2', 'ordered.cns', 'ikemen-cns');
assert.deepStrictEqual(cnsOrder.map((item) => [item.name, item.access]), [['condition', 'read'], ['target', 'write'], ['otherCondition', 'read'], ['accumulator', 'read-write']]);
const def=model.occurrences('[Info]\nname = "Ryu"\n[Map]\nGame.Mode = "training" ; comment\nRounds = 2\nScale = 1.25\n', 'Ryu.def', 'ikemen-def');
assert.deepStrictEqual(def.map(item=>[item.name,item.valueKind,item.observedValue]),[['Game.Mode','string',''],['Rounds','integer','2'],['Scale','float','1.25']],'character DEF [Map] defaults join the registry with automatic kinds and no retained string contents');
const defEntries=model.aggregate(def),defMode=defEntries.find(item=>item.name==='Game.Mode');assert.deepStrictEqual(defMode.valueKinds,['string']);assert.deepStrictEqual(defMode.observedValues,[]);assert.strictEqual(defMode.stringWrites,1);
const stableDef=model.capabilityProjection(defEntries,{enabledCapabilities:[]}),nightlyDef=model.capabilityProjection(defEntries,{enabledCapabilities:['def.auto-typed-maps','zss.runtime-strings']});assert(stableDef.every(item=>item.valueKinds.length===0&&item.stringWrites===0),'1.0 projection hides all later DEF map kind claims');assert.deepStrictEqual(nightlyDef.map(item=>item.valueKinds[0]),['string','integer','float'],'exact supporting capabilities expose DEF map kinds');
const stableRuntime=model.capabilityProjection(entries,{enabledCapabilities:[]}),nightlyRuntime=model.capabilityProjection(entries,{enabledCapabilities:['zss.runtime-strings']});assert(!stableRuntime.find(item=>item.name==='MoveName').valueKinds.includes('string'));assert(nightlyRuntime.find(item=>item.name==='MoveName').valueKinds.includes('string'),'string-valued runtime maps remain absent for 1.0 and visible only under the verified string capability');
assert.throws(() => model.snippet('total', 'set', '4', 'ikemen-cns'), /controller-specific/);

const indexed = model.occurrences([
  'map(curScale, 0) := 1; // map(comment, 2)',
  'map(curScale, 2) := "variant"; map(curScale, var(1 + map(key, 3)))',
  'map(curScale) = 1; # map(anotherComment, 1)'
].join('\n'), 'indexed.zss');
assert.deepStrictEqual(indexed.map(site => [site.name, site.access, site.indexed, site.slot, site.indexSource]), [
  ['curScale', 'write', true, 0, '0'],
  ['curScale', 'write', true, 2, '2'],
  ['curScale', 'read', true, null, 'var(1 + map(key, 3))'],
  ['key', 'read', true, 3, '3'],
  ['curScale', 'read', false, 0, '']
]);
const indexedFamily = model.aggregate(indexed).find(entry => entry.name === 'curScale');
assert.deepStrictEqual(indexedFamily.valueKinds, ['integer']);
assert.strictEqual(indexedFamily.occurrences[1].valueKind, 'string');
assert.strictEqual(model.capabilityProjection([indexedFamily], { enabledCapabilities: ['zss.runtime-strings'] })[0].stringWrites, 0);
assert.deepStrictEqual(model.occurrences('trigger1 = map(x, 1) := 3 ; map(comment, 2)', 'indexed.cns', 'ikemen-cns')
  .map(site => [site.name, site.access, site.slot]), [['x', 'write', 1]]);
for (const prefix of ['map(', 'map(curs', 'if map(outer, map(inner']) assert(model.mapNamePosition(prefix), prefix);
for (const prefix of ['map(curScale, ', 'map(curScale, var(1 + ', 'map(curScale, var(1))', '"map(', '# map(', '// map(']) {
  assert(!model.mapNamePosition(prefix), prefix);
}
assert(!model.mapNamePosition('; map(', 'ikemen-cns'));
const literal = model.occurrences('map("CurScale", 0) := 2; map(curscale); map(5, 1)', 'quoted.zss');
assert.deepStrictEqual(literal.map(site => [site.name, site.character]), [['CurScale', 5], ['curscale', 29], ['5', 44]]);
assert.strictEqual(model.aggregate(literal).find(entry => entry.name === 'CurScale').occurrences.length, 2);

console.log('Map registry model tests passed');
