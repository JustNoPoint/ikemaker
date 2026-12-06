'use strict';

const assert = require('assert');
const crypto = require('crypto');
const { createSffBuildSpecification, specificationHash } = require('../src/sff_build_specification');
const {
  createSffBuildSpecificationV2, deepFreeze, hashSpecification, logicalHash
} = require('../src/sff_build_specification_v2');
const { encodeIndexedPng } = require('../src/palette_indexed_png');
const { parseSffBuffer, rgbaPng } = require('../src/sff_reader');
const { assertSffV20Raw8 } = require('../src/sff_v20_strict_validator');
const { createSffV20Raw8Bytes } = require('../src/sff_v20_raw8_writer');
const { assertSffV21Mixed } = require('../src/sff_v21_mixed_strict_validator');
const { assertSffV21Png8 } = require('../src/sff_v21_strict_validator');
const { createSffV21Png8Bytes } = require('../src/sff_v21_png8_writer');
const { createSffV21Bytes } = require('../src/sff_v21_writer');

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const dimensions = { width: 2, height: 1 };
const colors = Array.from({ length: 256 }, (_, index) => [index, 255 - index, 0, index === 0 ? 0 : 255]);
const indexedPixels = Buffer.from([0, 173]);
const rgbaPixels = Buffer.from([0, 0, 0, 0, 26, 97, 211, 128]);
const indexedPng = encodeIndexedPng(dimensions, indexedPixels, colors);
const trueColorPng = rgbaPng(dimensions.width, dimensions.height, rgbaPixels);
const indexedSource = source('input/indexed.png', indexedPng, indexedPixels);
const trueColorSource = source('input/truecolor.png', trueColorPng, rgbaPixels);
const indexedSources = new Map([[indexedSource.relativePath, indexedPng]]);
const mixedSources = new Map([...indexedSources, [trueColorSource.relativePath, trueColorPng]]);
const measuredEntry = 'boundary';

function source(relativePath, png, pixels) {
  return { relativePath, byteHash: sha256(png), decodedHash: sha256(pixels), ...dimensions };
}

function raw8Specification(identity) {
  return createSffBuildSpecificationV2({
    planId: 'sprite-identity-boundary-raw8',
    selection: { targetId: 'sff-v2.0', backendId: 'ikemaker-builtin-sff-v2.0' },
    archive: { identity: 'boundary.sff' },
    logical: {
      sourceRoot: 'input',
      sprites: [{
        entryId: measuredEntry, ...identity, ...dimensions, axisX: -3, axisY: 7,
        pixels: { kind: 'indexed8', decodedHash: indexedSource.decodedHash },
        paletteEntryId: 'palette', source: indexedSource
      }],
      palettes: [{ entryId: 'palette', group: 1, number: 1, colors, source: indexedSource }]
    },
    encodingIntent: { compression: { default: 'raw8' }, crop: { default: 'none' }, paletteMode: 'embedded' }
  });
}

function pngSpecification(identity, mixed) {
  const indexedSprite = {
    entryId: measuredEntry, ...identity, axisX: -3, axisY: 7, colorDepth: 8, format: 'png8', compression: 'png8',
    paletteId: 'palette', duplicatePolicy: 'preserve-separate', source: indexedSource
  };
  const sprites = mixed ? [
    {
      ...indexedSprite, colorDepth: 32, format: 'png32', compression: 'png32',
      paletteId: null, source: trueColorSource
    },
    { ...indexedSprite, entryId: 'indexed-companion', group: 2, number: 2 }
  ] : [indexedSprite];
  return createSffBuildSpecification({
    planId: 'sprite-identity-boundary-png',
    sourceRoot: 'input',
    target: { archiveIdentity: 'boundary.sff', sffVersion: '2.1' },
    sprites,
    palettes: [{ entryId: 'palette', group: 1, number: 1, tableOrder: 'sff', colors, source: indexedSource }],
    requirements: ['sff-v2.1', 'sprite-png8', 'embedded-palettes', ...(mixed ? ['sprite-truecolor'] : [])]
  });
}

// Builders refuse malformed identities. Reseal a valid fixture after changing
// only the selected identity so each invalid case reaches the serializer guard.
function withInvalidIdentity(specification, field, value) {
  const modified = structuredClone(specification);
  if (modified.version === 2) {
    modified.logical.sprites[0][field] = value;
    modified.logicalHash = logicalHash(modified.logical);
    modified.specificationHash = hashSpecification(modified);
  } else {
    modified.sprites[0][field] = value;
    modified.specificationHash = specificationHash(modified);
  }
  return deepFreeze(modified);
}

const routes = [
  {
    label: 'Built-in SFF v2.0 RAW8 writer',
    specification: raw8Specification,
    write: specification => createSffV20Raw8Bytes(specification, { decodedPixelsByEntryId: { [measuredEntry]: indexedPixels } }),
    validate: assertSffV20Raw8,
    format: 0
  },
  {
    label: 'Built-in SFF v2.1 PNG8 writer',
    specification: identity => pngSpecification(identity, false),
    write: specification => createSffV21Png8Bytes(specification, { sources: indexedSources }),
    validate: assertSffV21Png8,
    format: 10
  },
  {
    label: 'Built-in SFF v2.1 writer',
    specification: identity => pngSpecification(identity, true),
    write: specification => createSffV21Bytes(specification, { sources: mixedSources }),
    validate: assertSffV21Mixed,
    format: 12
  }
];

const fixedIdentity = { group: 20, number: 7 };
let cases = 0;
for (const route of routes) {
  const base = route.specification(fixedIdentity);
  for (const field of ['group', 'number']) {
    for (const value of [-1, 0, 1, 65534, 65535, 65536]) {
      const label = route.label + ' ' + field + '=' + value;
      if (value < 0 || value > 65535) {
        const invalid = withInvalidIdentity(base, field, value);
        assert.throws(() => route.write(invalid), {
          message: route.label + ': sprite ' + measuredEntry + ' ' + field
            + ' must be an integer from 0 through 65535; received ' + value + '.'
        }, label);
      } else {
        const identity = { ...fixedIdentity, [field]: value };
        const specification = route.specification(identity), bytes = route.write(specification);
        const spriteOffset = bytes.readUInt32LE(36);
        assert.strictEqual(bytes.readUInt16LE(spriteOffset), identity.group, label + ' serialized group');
        assert.strictEqual(bytes.readUInt16LE(spriteOffset + 2), identity.number, label + ' serialized index');
        assert.strictEqual(bytes[spriteOffset + 14], route.format, label + ' serializer route');
        const { group, number } = route.validate(bytes, specification).sprites[0];
        assert.deepStrictEqual({ group, number }, identity, label + ' strict reopen');
        const reopened = parseSffBuffer(bytes).sprites[0];
        assert.deepStrictEqual({ group: reopened.group, number: reopened.number }, identity, label + ' reader reopen');
      }
      cases += 1;
    }
  }
}
assert.strictEqual(cases, 36);
console.log('36 sprite group/index boundaries passed across RAW8, PNG8, and mixed v2.1.');
