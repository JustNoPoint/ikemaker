'use strict';

const assert = require('assert');
const { blankSff, blankSnd } = require('../src/asset_templates');
const { friendlyVersion, parseSffBuffer } = require('../src/sff_reader');
const { sffV2LayoutIssues } = require('../src/sff_v2_layout');
const { parseSndBuffer } = require('../src/snd_reader');

const sff21Bytes = blankSff('2.1');
assert.deepStrictEqual(blankSff(), sff21Bytes);
assert.strictEqual(sff21Bytes.length, 512);
assert.deepStrictEqual([...sff21Bytes.subarray(12, 16)], [0, 1, 0, 2]);
assert.deepStrictEqual([...sff21Bytes.subarray(24, 28)], [0, 1, 0, 2]);
assert.deepStrictEqual(sffV2LayoutIssues(sff21Bytes), []);
const sff = parseSffBuffer(sff21Bytes, 'New.sff');
assert.strictEqual(sff.header.version.join('.'), '2.0.1.0');
assert.strictEqual(friendlyVersion(sff.header.version), '2.1');
assert.strictEqual(sff.sprites.length, 0);
assert.strictEqual(sff.palettes.length, 0);

const sff20Bytes = blankSff('2.0');
assert.deepStrictEqual([...sff20Bytes.subarray(12, 16)], [0, 0, 0, 2]);
assert.strictEqual(parseSffBuffer(sff20Bytes, 'Mugen.sff').header.version.join('.'), '2.0.0.0');
const snd = parseSndBuffer(blankSnd(), 'New.snd');
assert.deepStrictEqual(snd.version, [1, 0]);
assert.strictEqual(snd.entries.length, 0);
assert.deepStrictEqual(snd.issues, []);
console.log('Blank asset template tests passed');
