'use strict';

const { archiveFingerprint } = require('./sff_batch_scope');
const { resolvedSprite, spritePng } = require('./sff_reader');
const { renderedPixelHash } = require('./sff_selection_evidence');

const EXACT_DUPLICATE_LIMITS = Object.freeze({ rows: 4096, pixels: 32_000_000, pixelsPerSprite: 1_000_000, skipExamples: 12 });

function boundedLimits(request = {}) {
  return Object.fromEntries(Object.entries(EXACT_DUPLICATE_LIMITS).map(([key, maximum]) => {
    const proposed = request[key];
    return [key, Number.isSafeInteger(proposed) && proposed > 0 ? Math.min(proposed, maximum) : maximum];
  }));
}

function hashSprite(archive, sprite, resolved, limits) {
  return renderedPixelHash(spritePng(archive, sprite), { maximumPixels: limits.pixelsPerSprite,
    expectedWidth: resolved.width, expectedHeight: resolved.height });
}

async function scanExactRenderedDuplicates(archive, options = {}, services = {}) {
  if (!Array.isArray(archive?.sprites) || !Buffer.isBuffer(archive.buffer)) {
    throw Error('An exact loaded SFF is required to scan rendered duplicates.');
  }
  const { signal, cancelled, onProgress } = options;
  const limits = boundedLimits(options.limits);
  const isCancelled = () => Boolean(signal?.aborted || cancelled?.());
  const render = services.hashSprite || hashSprite;
  const hashes = new Map(), skipExamples = [];
  const skippedByReason = { unresolvedLink: 0, undecodable: 0, perSpritePixels: 0, aggregatePixels: 0, rows: 0 };
  const total = archive.sprites.length, maximumRows = Math.min(total, limits.rows);
  let processed = 0, scanned = 0, skipped = 0, pixels = 0, sourceFingerprint = null;
  const state = () => ({ processed, total, scanned, skipped, pixels });
  function reportSkip(sprite, reason, detail) {
    skipped++;
    skippedByReason[reason]++;
    if (skipExamples.length < limits.skipExamples) skipExamples.push({
      index: sprite.index, group: sprite.group, number: sprite.number, reason,
      ...(detail ? { detail: String(detail).slice(0, 160) } : {})
    });
  }
  function result(aborted) {
    const sets = aborted ? [] : [...hashes.values()].filter(indexes => indexes.length > 1);
    return { ...state(), cancelled: aborted, complete: !aborted && skipped === 0 && scanned === total,
      sourceFingerprint: aborted ? null : sourceFingerprint, skippedByReason, skipExamples, limits, sets };
  }
  function inspect(sprite, at) {
    if (!sprite || sprite.index !== at) {
      reportSkip({ index: at }, 'undecodable', 'The physical sprite identity is invalid.');
      return;
    }
    let resolved;
    try { resolved = resolvedSprite(archive, sprite); }
    catch (error) { reportSkip(sprite, 'unresolvedLink', error.message); return; }
    const { width, height } = resolved, count = width * height;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || !Number.isSafeInteger(count)) {
      reportSkip(sprite, 'undecodable', 'The resolved sprite dimensions are invalid.');
      return;
    }
    if (!resolved.legacy && resolved.format === 0 && [5, 8, 24, 32].includes(resolved.colorDepth)) {
      const stride = Math.ceil(resolved.colorDepth / 8);
      if (resolved.dataSize < count * stride) {
        reportSkip(sprite, 'undecodable', 'The raw pixel payload is truncated.');
        return;
      }
    }
    if (count > limits.pixelsPerSprite) { reportSkip(sprite, 'perSpritePixels'); return; }
    if (pixels + count > limits.pixels) { reportSkip(sprite, 'aggregatePixels'); return; }
    pixels += count;
    try {
      const digest = render(archive, sprite, resolved, limits);
      if (!hashes.has(digest)) hashes.set(digest, []);
      hashes.get(digest).push(sprite.index);
      scanned++;
    } catch (error) { reportSkip(sprite, 'undecodable', error.message); }
  }

  if (isCancelled()) return result(true);
  onProgress?.(state());
  await new Promise(resolve => setImmediate(resolve));
  if (isCancelled()) return result(true);
  sourceFingerprint = archiveFingerprint(archive);
  let deadline = performance.now() + 8, steps = 0;
  while (processed < maximumRows) {
    if (isCancelled()) return result(true);
    inspect(archive.sprites[processed], processed);
    processed++;
    if (++steps >= 8 || performance.now() >= deadline) {
      onProgress?.(state());
      await new Promise(resolve => setImmediate(resolve));
      deadline = performance.now() + 8;
      steps = 0;
    }
  }
  if (isCancelled()) return result(true);
  skippedByReason.rows = total - maximumRows;
  skipped += skippedByReason.rows;
  onProgress?.(state());
  return result(isCancelled());
}

function exactDuplicateIndices(scan, mode, currentIndex) {
  if (!['duplicate-current', 'duplicate-all'].includes(mode)) throw Error('Choose an exact duplicate selection mode.');
  if (!scan || scan.cancelled) return [];
  if (mode === 'duplicate-current') return scan.sets.find(indexes => indexes.includes(currentIndex))?.slice() || [];
  return scan.sets.flat().sort((a, b) => a - b);
}

module.exports = { EXACT_DUPLICATE_LIMITS, scanExactRenderedDuplicates, exactDuplicateIndices };
