'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { rgbaPng } = require('../src/sff_reader');
const { assertSffV21Mixed } = require('../src/sff_v21_mixed_strict_validator');
const { assertSffV21Png8 } = require('../src/sff_v21_strict_validator');
const { createSffV21Png8Bytes } = require('../src/sff_v21_png8_writer');
const { createSffV21Bytes } = require('../src/sff_v21_writer');

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const pixels = Buffer.from([50, 90, 180, 128]);
const png = rgbaPng(1, 1, pixels);
const source = {
  relativePath: 'input/truecolor.png', byteHash: sha256(png), decodedHash: sha256(pixels), width: 1, height: 1
};

function specification(sprites) {
  return createSffBuildSpecification({
    planId: 'reserved-header-test', sourceRoot: 'input',
    target: { archiveIdentity: 'reserved-header.sff', sffVersion: '2.1' },
    sprites, palettes: []
  });
}

const cases = [
  {
    name: 'PNG8',
    bytes: createSffV21Png8Bytes(specification([])),
    validate: assertSffV21Png8
  },
  {
    name: 'mixed',
    bytes: createSffV21Bytes(specification([{
      entryId: 'truecolor', group: 1, number: 1, colorDepth: 32, format: 'png32', compression: 'png32', source
    }]), { sources: new Map([[source.relativePath, png]]) }),
    validate: assertSffV21Mixed
  }
];

const acceptedReservedBytes = [];
for (const { name, bytes, validate } of cases) {
  for (const compatibilityProfile of ['canonical', 'sprmake2-v2.1']) {
    const options = { compatibilityProfile };
    const original = validate(bytes, null, options);
    assert.strictEqual(original.compatibilityProfile, compatibilityProfile);
    for (let offset = 68; offset <= 75; offset += 1) {
      assert.strictEqual(bytes[offset], 0);
      const mutated = Buffer.from(bytes);
      mutated[offset] = 0x41;
      try {
        validate(mutated, null, options);
        acceptedReservedBytes.push(name + ' / ' + compatibilityProfile + ' / byte ' + offset);
      } catch (error) {
        assert.match(error.message, /reserved header bytes .*must be zero|reserved header bytes must be zero/i);
      }
    }
    for (const offset of [76, 511]) {
      const mutated = Buffer.from(bytes);
      mutated[offset] = 0x41;
      const expected = typeof original.evidence === 'object'
        ? { ...original, evidence: { ...original.evidence, archiveByteHash: sha256(mutated) } }
        : original;
      assert.deepStrictEqual(validate(mutated, null, options), expected,
        name + ' / ' + compatibilityProfile + ' should accept comment byte ' + offset);
    }
  }
}
assert.deepStrictEqual(acceptedReservedBytes, [], 'Reserved offsets accepted across both v2.1 paths and profiles');
console.log('32 reserved-byte rejections and 8 comment-byte positives passed across both paths and profiles.');
