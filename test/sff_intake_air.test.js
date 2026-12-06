'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseAir } = require('../src/air_preview_model');
const { gifActionBlock } = require('../src/gif_air_model');
const { encodeIndexedPng } = require('../src/palette_indexed_png');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { createSffV21Bytes } = require('../src/sff_v21_writer');
const { captureTarget, adoptCandidateWithArtifacts } = require('../src/sff_build_safety');
const { hash } = require('../src/mutation_safety');
const { planIntakeAir, applyIntakeAir, verifyIntakeAirAdmission } = require('../src/sff_intake_air_model');
const { readAirTarget, intakeAirArtifacts } = require('../src/sff_intake_air_artifacts');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-intake-air-'));
const sffPath = path.join(folder, 'target.sff');
const airPath = path.join(folder, 'target.air');
const secondAir = path.join(folder, 'alternate.air');
const airText = '[Begin Action 4] ; Old action\r\n0, 0, 0, 0, 5\r\n\r\n; Next action\r\n[Begin Action 5]\r\n0, 0, 0, 0, 7\r\n';
const source = (name, group, number, provenance) => ({ group, number, sourceId: name, source: { name, provenance } });
const ready = [source('third', 80, 3), source('first', 3, 10), source('second remapped', 3, 41)];
const base = { airPath, airText, sffPath, ready, action: 6 };
const fields = frame => [frame.group, frame.index, frame.x, frame.y, frame.rawTime];

function archive(rows) {
  const colors = Array.from({ length: 256 }, (_, i) => [i, i, i, i ? 255 : 0]), indices = Buffer.from([1]);
  const png = encodeIndexedPng({ width: 1, height: 1 }, indices, colors);
  const pngSource = { relativePath: 'input/frame.png', byteHash: hash(png), decodedHash: hash(indices), width: 1, height: 1, provenance: {} };
  const specification = createSffBuildSpecification({
    planId: 'intake-air-test', sourceRoot: 'input', target: { archiveIdentity: 'target.sff', sffVersion: '2.1' },
    sprites: rows.map(({ group, number }, i) => ({
      entryId: `sprite-${i}`, group, number, axisX: 0, axisY: 0, colorDepth: 8, format: 'png8',
      compression: 'png8', paletteId: 'palette', duplicatePolicy: 'preserve-separate', source: pngSource
    })),
    palettes: [{ entryId: 'palette', group: 1, number: 1, tableOrder: 'sff', duplicatePolicy: 'preserve-separate', colors, source: pngSource }],
    requirements: ['sff-v2.1', 'sprite-png8', 'embedded-palettes'], decisions: [], options: { shared: {}, backends: {} }
  });
  return createSffV21Bytes(specification, { sources: new Map([[pngSource.relativePath, png]]) });
}

try {
  const reviewed = planIntakeAir({ ...base, name: 'Walk', duration: 3, x: -2, loopAt: 1,
    frameOverrides: { first: { duration: 7, y: -4 } } });
  const createdText = applyIntakeAir(reviewed, airText);
  assert.ok(createdText.startsWith(airText));
  assert.ok(createdText.includes('[Begin Action 6] ; Walk'));
  const created = parseAir(createdText).find(action => action.number === 6);
  assert.deepEqual(created.frames.map(fields), [[80, 3, -2, 0, 3], [3, 10, -2, -4, 7], [3, 41, -2, 0, 3]]);
  assert.equal(created.loopStart, 1);
  assert.throws(() => applyIntakeAir(reviewed, airText + ' '), /changed after review/);
  assert.throws(() => planIntakeAir({ ...base, ready: [ready[0], { ...ready[0], sourceId: 'duplicate-destination' }] }), /appears more than once/);
  assert.throws(() => planIntakeAir({ ...base, action: 4 }), /already exists/);
  assert.throws(() => planIntakeAir({ ...base, mode: 'append' }), /no longer exists/);
  assert.throws(() => planIntakeAir({ ...base, action: 4, airText: airText + '[Begin Action 4]\n1, 1, 0, 0, 2\n' }), /duplicate/);
  assert.throws(() => planIntakeAir({ ...base, frameOverrides: { skipped: { duration: 2 } } }), /no longer admitted/);
  assert.throws(() => planIntakeAir({ ...base, airText: '[Begin Action 4]\nCopy Action 5\n[Begin Action 5]\n0,0,0,0,1', action: 4, mode: 'append' }), /authored/);
  assert.throws(() => planIntakeAir({ ...base, airText: '[Begin Action 4]\n0,0,0,0,1\nInterpolate Offset\n', action: 4, mode: 'append' }), /ends with AIR directives/);
  assert.throws(() => planIntakeAir({ ...base, airText: '[Begin Action 4]\n0,0,0,0,-1\n', action: 4, mode: 'append' }), /contains a hold/);

  const appendedPlan = planIntakeAir({ ...base, action: 4, mode: 'append', duration: 2, holdLast: true });
  const appendedText = applyIntakeAir(appendedPlan, airText);
  const [appended, preserved] = parseAir(appendedText);
  assert.deepEqual(appended.frames.map(fields), [[0, 0, 0, 0, 5], [80, 3, 0, 0, 2], [3, 10, 0, 0, 2], [3, 41, 0, 0, -1]]);
  assert.deepEqual(preserved.frames.map(fields), [[0, 0, 0, 0, 7]]);
  assert.ok(appendedText.includes('\r\n\r\n; Next action\r\n'));
  assert.doesNotThrow(() => planIntakeAir({ ...base, airText: '\uFEFF' }));
  assert.doesNotThrow(() => planIntakeAir({ ...base, airText: '\uFEFF[Begin Action 4]\r0,0,0,0,1\r', action: 4, mode: 'append' }));

  const gifReady = ready.map((row, sourceOrdinal) => ({
    ...row, source: { ...row.source, provenance: { role: 'gif-frame', sourceFile: 'walk.gif',
      sourceByteHash: 'a'.repeat(64), sourceOrdinal, timingAvailable: true, delayMs: [20, 40, 90][sourceOrdinal] } }
  }));
  const gif = planIntakeAir({ ...base, ready: gifReady, timing: 'gif' });
  assert.deepEqual(gif.frames.map(item => item.duration), [1, 3, 5]);
  assert.deepEqual(gif.frames.map(item => item.delayMs), [20, 40, 90]);
  const shortFrames = gifReady.map((row, i) => ({
    ...row, source: { ...row.source, provenance: { ...row.source.provenance, delayMs: i === 0 ? 1 : 25 } }
  }));
  const resampled = planIntakeAir({ ...base, timing: 'gif-resample', ready: shortFrames });
  assert.ok(resampled.omitted.includes('third'));
  assert.throws(() => planIntakeAir({ ...base, timing: 'gif-resample', ready: shortFrames, frameOverrides: {
    third: { duration: 4 }
  } }), /omitted by GIF resampling/);
  const frameLines = block => block.split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.replace(/, /g, ','));
  for (const [plan, rows, resample] of [[gif, gifReady, false], [resampled, shortFrames, true]]) {
    const legacy = gifActionBlock({ action: 6, group: 0, frameCount: rows.length, useGifTiming: true, resampleTo60: resample,
      delaysMs: rows.map(row => row.source.provenance.delayMs),
      spriteRefs: rows.map(({ group, number }) => ({ group, index: number })) });
    assert.deepEqual(frameLines(plan.patch.text), frameLines(legacy));
  }

  fs.writeFileSync(airPath, airText);
  fs.writeFileSync(secondAir, airText);
  const original = archive([source('original', 0, 0)]);
  const bytes = archive([source('original', 0, 0), ...ready]);
  const receipt = { targetPath: sffPath, byteHash: hash(bytes), finalReady: ready, written: true, verified: true };
  const scoped = planIntakeAir({ ...base, airPath: secondAir, action: 4, mode: 'append', sourceIds: ['second remapped'] });
  const companions = intakeAirArtifacts([reviewed, appendedPlan, scoped], receipt, bytes);
  const separateAction = planIntakeAir({ ...base, sourceIds: ['third', 'first'] });
  assert.equal(intakeAirArtifacts([separateAction, scoped], receipt, bytes).length, 2);
  assert.throws(() => intakeAirArtifacts([scoped], { ...receipt, finalReady: ready.slice(0, 2) }, bytes), /mapping differs/);
  const legacyAir = Buffer.concat([Buffer.from('; legacy '), Buffer.from([0x81, 0x40, 0xe9]), Buffer.from('\r\n' + airText)]);
  fs.writeFileSync(secondAir, legacyAir);
  const legacySnapshot = readAirTarget(secondAir);
  const legacyPlan = planIntakeAir({ ...base, airPath: secondAir, airText: legacySnapshot.text, airByteHash: legacySnapshot.snapshot.hash });
  const [legacyWrite] = intakeAirArtifacts([legacyPlan], receipt, bytes);
  assert.ok(legacyWrite.content.subarray(0, legacyAir.length).equals(legacyAir));
  const accentedName = planIntakeAir({ ...base, airPath: secondAir, airText: legacySnapshot.text, name: 'René' });
  assert.throws(() => intakeAirArtifacts([accentedName], receipt, bytes), /ASCII action name/);
  fs.writeFileSync(secondAir, legacySnapshot.text, 'utf8');
  assert.throws(() => intakeAirArtifacts([legacyPlan], receipt, bytes), /changed after review/);
  fs.writeFileSync(secondAir, airText);
  assert.deepEqual(companions.map(item => item.snapshot.filename), [airPath, secondAir]);
  assert.deepEqual(parseAir(companions[0].content.toString()).map(item => item.frames.length), [4, 1, 3]);
  assert.deepEqual(parseAir(companions[1].content.toString())[0].frames.map(fields), [[0, 0, 0, 0, 5], [3, 41, 0, 0, 1]]);
  assert.throws(() => intakeAirArtifacts([reviewed, reviewed], receipt, bytes), /More than one/);
  assert.throws(() => intakeAirArtifacts([reviewed], { ...receipt, finalReady: ready.slice().reverse() }, bytes), /mapping differs/);
  assert.throws(() => intakeAirArtifacts([reviewed], receipt, original), /verified SFF changed/);
  const missing = archive(ready.slice(0, 2));
  assert.throws(() => intakeAirArtifacts([reviewed], { ...receipt, byteHash: hash(missing) }, missing), /one exact sprite 3,41/);
  assert.throws(() => readAirTarget(airPath, { workspace: { textDocuments: [{ isDirty: true, fileName: airPath }] } }), /Save or revert/);
  fs.writeFileSync(secondAir, airText + '; Changed after review');
  assert.throws(() => intakeAirArtifacts([scoped], receipt, bytes), /changed after review/);
  fs.writeFileSync(secondAir, airText);

  fs.writeFileSync(sffPath, original);
  const expected = captureTarget(fs, sffPath);
  let failInstall = true;
  const fault = { ...fs, renameSync(from, to) {
    if (failInstall && to === airPath && from.endsWith('.tmp')) {
      failInstall = false;
      throw new Error('Injected AIR install failure');
    }
    fs.renameSync(from, to);
  } };
  assert.throws(() => adoptCandidateWithArtifacts(fault, { bytes, hash: hash(bytes) }, expected, companions), /Injected AIR install failure/);
  assert.deepEqual(fs.readFileSync(sffPath), original);
  assert.equal(fs.readFileSync(airPath, 'utf8'), airText);
  assert.equal(fs.readFileSync(secondAir, 'utf8'), airText);

  assert.equal(adoptCandidateWithArtifacts(fs, { bytes, hash: hash(bytes) }, expected, companions, {
    label: 'test-intake-air', backupVersions: 1, journal: true, journalRoot: folder
  }).filter(item => item.backup && item.journal).length, 3);
  assert.equal(verifyIntakeAirAdmission(reviewed, receipt), true);
  assert.equal(readAirTarget(airPath).text, companions[0].content.toString());
  assert.throws(() => verifyIntakeAirAdmission(reviewed, { ...receipt, verified: false }), /verified build receipt/);
} finally {
  fs.rmSync(folder, { recursive: true });
}

console.log('SFF intake AIR mapping, actual archive checks, staleness, and coordinated write tests passed.');
