'use strict';

const { createHash } = require('node:crypto');
const { resolvedPalette, resolvedSprite, spriteIndexPlane } = require('./sff_reader');

const limits = Object.freeze({ entries: 20000, sprites: 4096, frames: 65536, pixels: 32000000 });
const digest = value => createHash('sha256').update(value).digest('hex');
const identity = item => ({ physicalIndex: item.index, group: item.group, number: item.number });
const sameIdentity = (item, requested) => item && requested && item.index === requested.physicalIndex &&
  item.group === requested.group && item.number === requested.number;
const spriteKey = (group, number) => group + ',' + number;

function exactAction(scope) {
  const { actions, action } = scope;
  if (!Array.isArray(actions) || actions.length > limits.entries || !Number.isInteger(action?.number) ||
      !Number.isInteger(action?.line) || !/^[a-f0-9]{64}$/.test(scope.airHash || '')) {
    throw Error('Choose an exact authored AIR action from the reviewed source.');
  }
  const matches = actions.filter(item => item.number === action.number);
  if (matches.length !== 1 || matches[0].line !== action.line || matches[0].shadowedDuplicate) {
    throw Error('The selected AIR action changed or its action number is ambiguous.');
  }
  const { frames, copyError, copyAction, copyResolved } = matches[0];
  if (!Array.isArray(frames) || frames.length > limits.frames) throw Error('The AIR action exceeds the audit frame limit.');
  const unresolvedAction = Boolean(copyError || Number.isInteger(copyAction) && !copyResolved);
  return { frames, locator: { number: action.number, line: action.line }, unresolvedAction };
}

function collectSprites(archive, scope, excluded) {
  if (scope.kind === 'family') {
    if (archive.sprites.length > limits.entries) throw Error('The archive exceeds the complete palette-family audit limit.');
    return { sprites: archive.sprites };
  }
  if (scope.kind === 'current' || scope.kind === 'selected') {
    if (!Array.isArray(scope.sprites) || !scope.sprites.length || scope.sprites.length > limits.sprites ||
        scope.kind === 'current' && scope.sprites.length !== 1) throw Error('Choose the exact physical sprites to audit.');
    return { sprites: scope.sprites.map(requested => {
      const sprite = archive.sprites[requested?.physicalIndex];
      if (!sameIdentity(sprite, requested)) throw Error('A selected physical sprite changed. Refresh the scope.');
      return sprite;
    }) };
  }
  if (scope.kind !== 'animation') throw Error('Choose a supported used-color scope.');

  const { frames, locator, unresolvedAction } = exactAction(scope);
  if (unresolvedAction) excluded.unresolvedAction++;
  if (archive.sprites.length > limits.entries) throw Error('The archive exceeds the complete AIR lookup limit.');
  const byCoordinate = new Map();
  for (const sprite of archive.sprites) {
    const key = spriteKey(sprite.group, sprite.number);
    byCoordinate.set(key, byCoordinate.has(key) ? null : sprite);
  }
  const sprites = [], seen = new Set();
  for (const frame of frames) {
    if (frame?.group === -1 || frame?.index === -1) {
      excluded.blankFrames++;
      continue;
    }
    if (!Number.isInteger(frame?.group) || !Number.isInteger(frame?.index) || frame.group < 0 || frame.index < 0) {
      excluded.invalidFrames++;
      continue;
    }
    const key = spriteKey(frame.group, frame.index);
    if (seen.has(key)) continue;
    seen.add(key);
    if (seen.size > limits.sprites) throw Error('The action exceeds the distinct sprite audit limit.');
    const sprite = byCoordinate.get(key);
    if (sprite) sprites.push(sprite);
    else if (sprite === null) excluded.ambiguousSprites++;
    else excluded.missingSprites++;
  }
  return { sprites, locator };
}

function exactPalette(archive, requested, role) {
  const selected = archive.palettes[requested?.physicalIndex];
  if (!sameIdentity(selected, requested)) throw Error('The ' + role + ' physical palette changed. Refresh the scope.');
  const owner = resolvedPalette(archive, selected.index);
  if (!owner) throw Error('The ' + role + ' palette has no resolved physical owner.');
  return { selected, owner, authority: { ...identity(selected), effectiveOwnerPhysicalIndex: owner.index } };
}

function prepareAudit({ archive, palette, sourcePalette, scope }, alternate) {
  if (!Buffer.isBuffer(archive?.buffer) || !Array.isArray(archive.sprites) || !Array.isArray(archive.palettes)) {
    throw Error('Used-color audit requires an exact loaded SFF archive.');
  }
  const target = exactPalette(archive, palette, alternate ? 'preview target' : 'selected');
  const source = alternate ? exactPalette(archive, sourcePalette, 'authored source') : target;
  if (alternate && source.owner.index === target.owner.index) {
    throw Error('Choose a preview target with a different physical owner from its authored source palette.');
  }
  const excluded = { truecolor: 0, differentPalette: 0, blankFrames: 0, invalidFrames: 0, missingSprites: 0,
    ambiguousSprites: 0, unresolvedAction: 0, unresolvedSpriteLinks: 0, unresolvedPalettes: 0, undecodable: 0, budget: 0 };
  const { sprites, locator } = collectSprites(archive, scope || {}, excluded);
  const unique = [...new Map(sprites.map(sprite => [sprite.index, sprite])).values()];
  const archiveHash = digest(archive.buffer);
  const scopeEvidence = [scope.kind, locator || null, scope.kind === 'animation' ? scope.airHash || null : null,
    unique.map(sprite => sprite.index)];
  const authorityHash = digest(JSON.stringify(alternate
    ? ['projected-alternate', archiveHash, target.authority, source.authority, ...scopeEvidence]
    : [archiveHash, target.authority, ...scopeEvidence]));
  return { archive, scope, source, target, excluded, unique, locator, archiveHash, authorityHash, alternate };
}

function reviewAlternatePaletteUsage(input) {
  const { source, target, unique, scope, locator, archiveHash, authorityHash } = prepareAudit(input, true);
  return { authorityHash, archiveHash, kind: scope.kind, locator, sourcePalette: source.authority,
    previewPalette: target.authority, scopedSprites: unique.length };
}

function* scanUsedColors(prepared) {
  const { archive, scope, source: authored, target, excluded, unique, locator, archiveHash, authorityHash, alternate } = prepared;
  const { selected, owner } = authored;
  const paletteOwners = new Map([[selected.index, owner.index]]);
  const planes = new Map();
  const present = new Uint8Array(256);
  let decodedPixels = 0, auditedSprites = 0, remainingPixels = limits.pixels;
  let processedSprites = 0;
  const audited = [], progress = () => ({ processedSprites, totalSprites: unique.length, decodedPixels, auditedSprites });
  let cancelled = yield progress();
  for (const sprite of unique) {
    if (cancelled) break;
    try {
      let source;
      try { source = resolvedSprite(archive, sprite); }
      catch { excluded.unresolvedSpriteLinks++; continue; }
      const depth = Number(source.colorDepth);
      if ([24, 32].includes(depth)) { excluded.truecolor++; continue; }
      if (![5, 8].includes(depth)) { excluded.undecodable++; continue; }
      const paletteIndex = sprite.paletteIndex;
      if (!paletteOwners.has(paletteIndex)) {
        let effective;
        try { effective = resolvedPalette(archive, paletteIndex); }
        catch { /* A corrupt palette link leaves scope coverage unknown. */ }
        paletteOwners.set(paletteIndex, effective?.index ?? null);
      }
      const effectiveOwner = paletteOwners.get(paletteIndex);
      if (effectiveOwner === null) { excluded.unresolvedPalettes++; continue; }
      if (effectiveOwner !== owner.index) { excluded.differentPalette++; continue; }
      if (!planes.has(source.index)) {
        const { width, height } = source;
        const pixels = width * height;
        let status = 'undecodable';
        if (Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 && Number.isSafeInteger(pixels)) {
          if (pixels > remainingPixels || planes.size >= limits.sprites) status = 'budget';
          else {
            remainingPixels -= pixels;
            try {
              const { indices } = spriteIndexPlane(archive, source);
              for (let start = 0; start < indices.length; start += 65536) {
                const end = Math.min(indices.length, start + 65536);
                for (let at = start; at < end; at++) present[indices[at]] = 1;
                decodedPixels += end - start;
                if (yield progress()) { cancelled = true; break; }
              }
              if (cancelled) break;
              status = 'audited';
            } catch { /* An invalid index plane prevents a complete audit. */ }
          }
        }
        planes.set(source.index, status);
      }
      const status = planes.get(source.index);
      if (status !== 'audited') { excluded[status]++; continue; }
      auditedSprites++;
      audited.push([sprite.index, paletteIndex, source.index]);
    } finally {
      if (!cancelled) {
        processedSprites++;
        cancelled = yield progress();
      }
    }
  }
  const { invalidFrames, missingSprites, ambiguousSprites, unresolvedAction, unresolvedSpriteLinks, unresolvedPalettes, undecodable, budget } = excluded;
  const complete = !cancelled && !(invalidFrames || missingSprites || ambiguousSprites || unresolvedAction ||
    unresolvedSpriteLinks || unresolvedPalettes || undecodable || budget);
  const canLabelUnused = !alternate && complete && auditedSprites > 0;
  const usedIndexes = [], unusedIndexes = [];
  for (let index = 1; index < 256; ++index) {
    if (present[index]) usedIndexes.push(index);
    else if (canLabelUnused) unusedIndexes.push(index);
  }
  const audit = { kind: scope.kind, palette: target.authority, archiveHash, authorityHash: cancelled ? null : authorityHash, locator,
    usedIndexes, unusedIndexes, protectedIndexes: [0], complete, canLabelUnused, excluded,
    scopedSprites: unique.length, auditedSprites, decodedPixels, auditMembership: audited };
  if (cancelled) audit.cancelled = true;
  if (alternate) {
    audit.usageKind = 'projected-alternate';
    audit.sourcePalette = authored.authority;
  }
  return audit;
}

function reviewedAlternate(input) {
  const prepared = prepareAudit(input, true);
  if (input.review?.authorityHash !== prepared.authorityHash) {
    throw Error('The reviewed alternate palette projection changed. Review its authored source and scope again.');
  }
  return prepared;
}

function scanSync(iterator) {
  let step = iterator.next();
  while (!step.done) step = iterator.next(false);
  return step.value;
}

async function scanAsync(iterator, { signal, onProgress } = {}) {
  let step = iterator.next();
  onProgress?.(step.value);
  if (!signal?.aborted) await new Promise(resolve => setImmediate(resolve));
  let deadline = performance.now() + 8, work = 0;
  while (!step.done) {
    if (!signal?.aborted && (++work >= 32 || performance.now() >= deadline)) {
      onProgress?.(step.value);
      if (!signal?.aborted) await new Promise(resolve => setImmediate(resolve));
      deadline = performance.now() + 8;
      work = 0;
    }
    const latest = step.value;
    step = iterator.next(Boolean(signal?.aborted));
    if (step.done && !step.value.cancelled) onProgress?.(latest);
  }
  return step.value;
}

function auditUsedColors(input) {
  return scanSync(scanUsedColors(prepareAudit(input, false)));
}

async function auditUsedColorsAsync(input, options) {
  return scanAsync(scanUsedColors(prepareAudit(input, false)), options);
}

function auditAlternatePaletteUsage(input) {
  return scanSync(scanUsedColors(reviewedAlternate(input)));
}

async function auditAlternatePaletteUsageAsync(input, options) {
  return scanAsync(scanUsedColors(reviewedAlternate(input)), options);
}

module.exports = { auditUsedColors, auditUsedColorsAsync, reviewAlternatePaletteUsage,
  auditAlternatePaletteUsage, auditAlternatePaletteUsageAsync, limits };
