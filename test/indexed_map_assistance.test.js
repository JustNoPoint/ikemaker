'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {mapCalls} = require('../src/map_call_model');
const {dynamicMapKeySites} = require('../src/nightly_string_assistance');
const {analyzeZss, collectRecords, dynamicCommandOperands} = require('../src/analyzer');
const {symbolAt, canRename} = require('../src/zss_navigation');
const {expressionCallAtPosition, triggerSignatureHelp, projectNameCompletionContext} = require('../src/language_providers');

const findings = (source, enabledCapabilities, code) =>
  analyzeZss(source, {capabilities:{enabledCapabilities}}).issues.filter(issue=>issue.code===code);

test('indexed Map treats the bare name independently of literal, nested and redirected indexes', () => {
  const code=['map(curScale,0) := 0.85;', 'map(curScale,1) += .25;',
    'if root, map(curScale, map(slot)) > 1 {}', 'if map(curScale, parent, var(3)) > 1 {}'].join('\n');
  assert.deepEqual(findings(code, [], 'unsupported-dynamic-map-key'),[]);
  const records=collectRecords(code,'pose.zss').maps;
  assert.deepEqual(records.map(({name, mapSlot, access, runtimeOwner})=>[name,mapSlot,access,runtimeOwner]),[
    ['curScale',0,'write','self'], ['curScale',1,'add','self'],
    ['curScale',null,'read','root'], ['slot',undefined,'read','self'], ['curScale',null,'read','self']
  ]);
  assert.equal(symbolAt(code,0,5,'pose.zss').name,'curScale');
  assert.equal(symbolAt(code,0,14,'pose.zss'),null);
  assert.deepEqual(collectRecords('if root, map(parent, map(Index)) > 0 {}','pose.zss').maps.map(site=>site.runtimeOwner),['root','self']);
  assert.deepEqual(collectRecords('if root, map(parent, parent, map(Index)) > 0 {}','pose.zss').maps.map(site=>site.runtimeOwner),['root','parent']);
});

test('quoted literals, genuine dynamic keys and malformed calls receive distinct evidence', () => {
  const source=[
    'let sample := "map(fake + call())"; # map($ghost)',
    'map("cur,Scale", 1) := 2;',
    'map(ifelse($air, "air,a)", "ground"), ifelse($state, 0, 1)) := 2;',
    'map($choice, 0) += 1;',
    'map(foo,); map(,1); map(foo, 1, 2); map($choice, parent,); map($choice, (1]);',
    'call map(Synthetic, 1);'
  ].join('\n');
  assert.deepEqual(mapCalls(source.split('\n')[4]),[],'editor-incomplete and malformed calls do not become dynamic-key findings');
  const sites=dynamicMapKeySites(source);
  assert.deepEqual(sites.map(({line,access,summary})=>[line,access,summary]),[
    [1,'write','quoted key literal · 9 source character(s)'],
    [2,'write','conditional key expression'],
    [3,'add','scoped local key expression']
  ]);
  const diagnostics=findings(source, [], 'unsupported-dynamic-map-key');
  assert.deepEqual(diagnostics.map(issue=>source.split('\n')[issue.line].slice(issue.start,issue.start+issue.length)),
    ['"cur,Scale"','ifelse($air, "air,a)", "ground")','$choice']);
  assert.match(diagnostics[0].message,/quoted map key/);
  assert.equal(findings(source,['zss.dynamic-map-keys'],'unsupported-dynamic-map-key').length,0);
  assert.deepEqual(collectRecords(source,'case.zss').maps.map(record=>record.literal),[undefined,false,false]);
  assert.equal(symbolAt(source,1,6,'case.zss').name,'cur,Scale');
  assert.equal(canRename(symbolAt(source,2,8,'case.zss')),false);
});

test('CNS indexes preserve redirects and semicolon comments', () => {
  const source='trigger1 = parent, Map(curScale, Max(0, var(2))) = 1 ; Map(fake, 3)';
  const records=collectRecords(source,'pose.cns').maps;
  assert.equal(records.length,1);
  assert.equal(records[0].name,'curScale');
  assert.equal(records[0].runtimeOwner,'parent');
  assert.equal(records[0].mapSlot,null);
  assert.equal(dynamicCommandOperands('if Command = map(queue, 1) {}')[0].name,'queue');
  assert.equal(dynamicCommandOperands('if Command == map(queue, 1) {}')[0].name,'queue');
  for (const redirect of ['StateOwner','HelperIndex(2)','Player(1)','PlayerIndex(2)']) {
    assert.ok(mapCalls(`map(key, ${redirect}, var(0))`).length);
    assert.equal(collectRecords(`if ${redirect}, map(key, 1) > 0 {}`,'pose.zss').maps[0].runtimeOwner,redirect);
  }
  assert.equal(mapCalls('map(key, ifelse(Time = [0,5), 0, 1))').length,1);
  assert.deepEqual(dynamicMapKeySites('map(\ncurScale,\n1)'),[],'multiline editor input does not produce a misleading dynamic-key warning');

});

test('string-map addition needs the same proven slot, with zero equivalent to the default', () => {
  const source=['map(sample, 0) := "text";','map(sample, 1) += 1;','map(sample) += 1;',
    'map(sample, $index) += 1;', 'map(other, 1) := "text";','map(other, 1) += 1;','map(other, 2) += "text";'].join('\n');
  assert.deepEqual(findings(source,['zss.runtime-strings'],'string-map-add').map(issue=>issue.line),[2,5,6]);
});

test('Map signature help identifies the Nightly-only second argument and preserves name completion', () => {
  const base=triggerSignatureHelp({name:'Map',activeParameter:0});
  assert.equal(base.signatures[0].label,'Map(name)');
  const code='Map(curScale, ';
  const call=expressionCallAtPosition(code,code.length);
  const indexed=triggerSignatureHelp(call);
  assert.equal(indexed.signatures[0].label,'Map(name, index)');
  assert.equal(indexed.activeParameter,1);
  assert.match(indexed.signatures[0].parameters[1].documentation,/Current Nightly only/);
  assert.equal(projectNameCompletionContext('Map(cur',7).kind,'map');
  assert.equal(projectNameCompletionContext(code,code.length),null);
});


test('numeric index operands retain symbol evidence but do not inherit the map result’s string usage', () => {
  const source=['[StateDef 100]','let slot := 0;', 'helper {',
    ' name: map(Label, map(Label) + map(Slot) + $slot);','}',
    'if Command == map(Label, map(Label)) {}'].join('\n');
  const records=collectRecords(source,'input.zss');
  const controller=records.maps.filter(record=>record.line===3);
  assert.deepEqual(controller.map(record=>[record.name,record.metadata['string usage']]),[
    ['Label','runtime string input'],['Label',undefined],['Slot',undefined]
  ]);
  const local=records.locals.find(record=>record.line===3&&record.name==='slot');
  assert.ok(local,'local used as an index stays available as a symbol');
  assert.equal(local.metadata['string usage'],undefined);
  assert.deepEqual(records.maps.filter(record=>record.line===5).map(record=>record.metadata.usage),
    ['dynamic command name',undefined]);
});


test('compiler token keys and quoted aliases are recorded exactly while numeric expressions get a type error', () => {
  const source=['map(5, 0) := 1;', 'map(-1, 1) := 2;', 'map(1+2) := 3;',
    'map(a.b,1) := 4;', 'map("CurScale",0) := "ready";','map(curscale) += 1;'].join('\n');
  assert.deepEqual(findings(source,[],'unsupported-dynamic-map-key').map(issue=>issue.line),[4]);
  assert.deepEqual(findings(source,['zss.dynamic-map-keys'],'invalid-map-key-type').map(issue=>issue.line),[1,2]);
  assert.deepEqual(collectRecords(source,'fixture.zss').maps.map(site=>site.name),['5','a.b','CurScale','curscale']);
  assert.deepEqual(findings(source,['zss.runtime-strings','zss.dynamic-map-keys'],'string-map-add').map(issue=>issue.line),[5]);
});

test('known Map controller indexes survive CNS conversion and avoid unknown-field repair', () => {
  const { analyzeLegacyCode }=require('../src/character_health_model');
  const { convertCnsToZss }=require('../src/cns_to_zss');
  const catalog=require('../src/live_coding_catalog').controllers;
  for(const controller of ['MapSet','MapAdd','ParentMapSet','TeamMapAdd']){
    const source=`[Statedef 200]\n[State 200, set]\ntype = ${controller}\ntrigger1 = 1\nmap = "slot"\nindex = 2\nvalue = 1\n`;
    assert.ok(!analyzeLegacyCode(source,'test.cns').some(issue=>issue.code==='unknown-controller-parameter'&&issue.key==='index'));
    const result=convertCnsToZss(source,{catalog});
    assert.ok(!result.findings.some(issue=>issue.code==='unknown-parameter'&&issue.message.includes('.index')));
    assert.ok(result.findings.some(issue=>issue.code==='nightly-map-index'));
    assert.match(result.text,/index: 2/);
  }
});

test('helper dataflow names the literal map key and preserves the index separately', () => {
  const {inspectSource}=require('../src/helper_authoring_model');
  const result=inspectSource({filename:'fixture.zss',text:'parent, map(curScale, 1) := 2;\nif map(curScale, var(2)) > 0 {}'});
  assert.deepEqual(result.flows.map(site=>[site.scope,site.map,site.mapSlot]),[['parent','curScale',1]]);
  assert.deepEqual(result.reads.map(site=>[site.map,site.mapSlot]),[['curScale',null]]);
});
