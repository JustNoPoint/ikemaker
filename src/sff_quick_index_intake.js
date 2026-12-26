'use strict';

const { createHash } = require('node:crypto');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, join } = require('node:path');
const { decodePng } = require('./palette_index_organizer_model');
const { encodeIndexedPng, readIndexedPng } = require('./palette_indexed_png');
const { analyzeQuickIndex, materializeQuickIndex } = require('./sff_quick_index');
const { cropIndexedPng8 } = require('./sff_crop_source');
const { planPreviewSequence } = require('./sff_intake_preview_sequence');
const { reorderPlan, recolorPlan, normalizeRgbEdits, allocatePlacement } = require('./sff_quick_index_workshop');

const sha = buffer => createHash('sha256').update(buffer).digest('hex');
const pngUri = buffer => `data:image/png;base64,${buffer.toString('base64')}`;

function originalSourceLabel(filename, proof) {
  if (!proof?.sourceFile) return proof?.sourceLabel || basename(filename);
  const name = basename(proof.sourceFile);
  if (proof.role === 'image' || proof.role === 'composite') return name;
  if (proof.role === 'gif-frame' && Number.isInteger(proof.sourceOrdinal)) return `${name} · Frame ${proof.sourceOrdinal + 1}`;
  if (proof.role === 'separate-layer') return `${name} · ${proof.layerMetadata?.name || proof.layerRole || `Layer ${Number(proof.sourceOrdinal || 0) + 1}`}`;
  if (Number.isInteger(proof.sourceOrdinal)) return `${name} · Image ${proof.sourceOrdinal + 1}`;
  return proof.sourceLabel || name;
}

function stageQuickIndex(admission, options = {}) {
  const { paths, admittedBuffers, sourceProvenance } = admission;
  const { sourceIds, settings, targetRevision, supportsPartialAlpha = false, destination, finalRows } = options;
  if (paths.length !== admittedBuffers.length || paths.length !== sourceIds?.length || paths.length !== sourceProvenance.length || new Set(sourceIds).size !== paths.length) {
    throw Error('Quick Index source order no longer matches the admitted batch. Review it again.');
  }
  const rows = [];
  const indexedSources = [];
  const admitted = finalRows || admittedBuffers.map((_, ordinal) => ({ ordinal, cropMode: 'none' }));
  for (const { ordinal: index, cropMode, identity } of admitted) {
    const buffer = admittedBuffers[index];
    if (!Number.isInteger(index) || !Buffer.isBuffer(buffer)) throw Error('The reviewed sprite admission contains an unknown source.');
    if (buffer[25] === 3) { indexedSources.push(index); continue; }
    rows.push({ index, id: sourceIds[index], label: originalSourceLabel(paths[index], sourceProvenance[index]), original: buffer, cropMode: cropMode || 'none', identity });
  }
  if (!rows.length) throw Error('All admitted images are indexed already. Keep their existing index or remap choices.');
  const transparency = { ...settings?.transparency };
  if ((transparency.mode ?? 'corner') === 'corner' && transparency.sourceId !== undefined) {
    transparency.sourceIndex = rows.findIndex(row => row.id === transparency.sourceId);
    if (transparency.sourceIndex < 0) throw Error('Choose a corner sample from the admitted conversion images.');
  }
  const baseline = analyzeQuickIndex(rows.map(row => decodePng(row.original)), { ...settings, transparency });
  const baseToken = sha(JSON.stringify({ targetRevision, sourceIds, hashes: admittedBuffers.map(sha), settings, destination, supportsPartialAlpha, finalRows }));
  const restored = options.workshopReview;
  if (restored && (baseline.review.overflow || restored.token !== baseToken ||
      JSON.stringify(baseline.colors.slice(0, baseline.review.slotUse)) !== JSON.stringify(restored.palette))) {
    throw Error('The Workshop palette belongs to the previously reviewed batch. Clear its order or restore those review settings.');
  }
  const arranged = restored ? reorderPlan(baseline, restored.order) : baseline;
  const edits = restored ? normalizeRgbEdits(restored.edits, restored.palette) : [];
  const recolor = edits.length ? recolorPlan(arranged, restored.order, edits) : null;
  const plan = recolor?.plan || arranged;
  const review = { ...plan.review, transparency: { ...plan.review.transparency }, existingIndexedCount: admitted.length - rows.length };
  if (review.transparency.sourceIndex !== undefined) review.transparency.sourceLabel = rows[review.transparency.sourceIndex].label;
  review.transparency.cornerMismatches = review.transparency.cornerMismatches.map(item => ({ ...item, label: rows[item.sourceIndex].label }));
  const placement = restored?.placement && { group: restored.placement.group,
    number: allocatePlacement(restored.placement, options.occupiedPalettes) };
  const token = restored ? sha(JSON.stringify([baseToken, restored.order, placement, restored.label || '', edits])) : baseToken;
  const recolorToken = recolor ? sha(JSON.stringify(['approve-quick-index-rgb', token])) : null;
  let canApply = !review.overflow && (!review.retainedPartialAlphaPixels || supportsPartialAlpha);
  if (!review.overflow && !canApply) review.warnings = [...review.warnings, 'The selected output cannot preserve the retained partial palette alpha.'];
  const existing = new Map();
  for (const index of indexedSources) {
    try {
      const exact = require('./sff_exact_image_palette').exactImagePalette(admittedBuffers[index], { writerMode: supportsPartialAlpha ? 'ikemaker' : 'sprmake2', materialize: admittedBuffers[index][24] !== 8 });
      if (exact.buffer) existing.set(index, exact.buffer);
    } catch (error) {
      canApply = false;
      review.warnings.push(`${originalSourceLabel(paths[index], sourceProvenance[index])}: ${error.message}`);
    }
  }
  const indexedPreview = position => {
    const image = plan.images[position], buffer = encodeIndexedPng(image, image.indices, plan.colors);
    if (rows[position].cropMode === 'none') return { buffer, bounds: null };
    return cropIndexedPng8(buffer);
  };
  if (!review.overflow) rows.forEach((row, position) => {
    if (row.cropMode === 'none' || plan.images[position].indices.some(index => index !== 0)) return;
    canApply = false;
    review.warnings.push(`${row.label} is fully transparent after indexing. Choose Do not crop or revise the transparency settings.`);
  });
  const items = rows.map(({ id, label, index, identity }, position) => {
    const proof = sourceProvenance[index];
    const gifPreviewGroup = proof?.role === 'gif-frame' && proof.timingAvailable && proof.sourceFile && proof.sourceByteHash
      ? sha(JSON.stringify([proof.sourceFile, proof.sourceByteHash])) : null;
    return { id, label, index, identity, gifPreviewGroup, ...(recolor ? { recoloredPixels: recolor.counts[position] } : {}) };
  });
  return {
    state: { token, canApply, review, items, palette: plan.colors?.slice(0, review.slotUse) || [], placement,
      ...(restored?.label ? { paletteLabel: restored.label } : {}),
      ...(recolor ? { recolor: { token: recolorToken, changes: recolor.changes, affectedPixels: recolor.counts.reduce((total, count) => total + count, 0) } } : {}) },
    workshopReview: review.overflow ? null : { token: baseToken, settings, destination: destination?.intent,
      palette: baseline.colors.slice(0, review.slotUse), order: restored?.order || Array.from({ length: review.slotUse }, (_, slot) => slot),
      placement: restored?.placement || { group: destination?.paletteGroup ?? 1, number: null },
      ...(restored?.label ? { label: restored.label } : {}), ...(edits.length ? { edits } : {}),
      ...(options.pendingPaletteIds?.length ? { pendingPaletteIds: options.pendingPaletteIds } : {}) },
    frame(index) {
      if (!Number.isInteger(index) || !rows[index] || review.overflow) throw Error('That staged indexed image is unavailable. Review the current batch.');
      const image = plan.images[index];
      const { buffer, bounds } = indexedPreview(index);
      return { ...items[index], admittedIndex: items[index].index, index, width: image.width, height: image.height, indexedBounds: bounds,
        original: pngUri(rows[index].original), indexed: pngUri(buffer),
        ...(recolor ? { beforeRecolor: pngUri(encodeIndexedPng(image, image.indices, arranged.colors)) } : {}) };
    },
    sequence({ selectedIds, timing, durationMs, loop }) {
      if (review.overflow || !Array.isArray(selectedIds) || selectedIds.length < 2 || selectedIds.length > items.length) throw Error('Choose at least two staged indexed images to play.');
      return planPreviewSequence(items, sourceProvenance, { selectedIds, timing, durationMs, loop });
    },
    thumbnails(indices) {
      if (!Array.isArray(indices) || indices.length > 12 || review.overflow) throw Error('Choose one page of staged indexed thumbnails.');
      return [...new Set(indices)].map(index => {
        if (!Number.isInteger(index) || !rows[index]) throw Error('That staged indexed thumbnail is unavailable.');
        const image = rows[index].cropMode === 'none' ? plan.images[index] : readIndexedPng(indexedPreview(index).buffer);
        const scale = Math.min(1, 48 / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale));
        const plane = Buffer.alloc(width * height);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          plane[y * width + x] = image.indices[Math.floor(y * image.height / height) * image.width + Math.floor(x * image.width / width)];
        }
        return { index, image: pngUri(encodeIndexedPng({ width, height }, plane, plan.colors)) };
      });
    },
    materialize(approval) {
      if (approval?.token !== token) throw Error('Quick Index settings or admitted images changed. Review the current batch before importing.');
      if (recolor && approval?.recolorToken !== recolorToken) throw Error('Explicitly approve the exact reviewed RGB changes before importing.');
      if (!canApply) throw Error(review.warnings.at(-1));
      const indexed = materializeQuickIndex(plan, { supportsPartialAlpha, reviewedPartialAlpha: approval.reviewedPartialAlpha === true });
      const directory = mkdtempSync(join(tmpdir(), 'ikemaker-quick-index-'));
      const output = { ...admission, palette: 'image', paletteMode: 'image', paletteId: '', paths: [...paths],
        admittedBuffers: [...admittedBuffers], sourceProvenance: [...sourceProvenance], dispose() { rmSync(directory, { recursive: true, force: true }); } };
      try {
        for (const [index, bytes] of existing) {
          const filename = join(directory, `existing-${index}.png`);
          writeFileSync(filename, bytes, { flag: 'wx' });
          output.paths[index] = filename;
          output.admittedBuffers[index] = bytes;
          output.sourceProvenance[index] = { ...sourceProvenance[index], originalIndexedPath: paths[index] };
        }
        rows.forEach(({ index }, position) => {
          const bytes = indexed[position], filename = join(directory, `indexed-${index}.png`);
          writeFileSync(filename, bytes, { flag: 'wx' });
          output.paths[index] = filename;
          output.admittedBuffers[index] = bytes;
          output.sourceProvenance[index] = { ...sourceProvenance[index], quickIndex: { token, position, reservedTransparentIndex: 0, originalPath: paths[index], ...(placement ? { placement } : {}), ...(restored?.label ? { label:restored.label } : {}) } };
        });
        return output;
      } catch (error) {
        output.dispose();
        throw error;
      }
    }
  };
}

function createQuickIndexReview(resolve) {
  let retained;
  return {
    handle(message) {
      const { action: type, revision, frameRequest, playbackRequest, token } = message;
      const reply = { type, revision, frameRequest, playbackRequest, token };
      try {
        if (type === 'quickIndexReview') {
          retained = null;
          const { admission, options } = resolve(message);
          const staged = stageQuickIndex(admission, options);
          retained = { staged, revision, viewed: false, recolorViewed: false };
          return { ...reply, state: staged.state };
        }
        if (revision !== retained?.revision || token !== retained?.staged.state.token) throw Error('The Quick Index preview changed. Review the current batch.');
        if (type === 'quickIndexFrame') {
          const frame = retained.staged.frame(message.index);
          retained.viewed = true;
          if (frame.recoloredPixels > 0) retained.recolorViewed = true;
          return { ...reply, frame };
        }
        if (type === 'quickIndexThumbnails') return { ...reply, rows: retained.staged.thumbnails(message.indices) };
        if (type === 'quickIndexSequence') return { ...reply, sequence: retained.staged.sequence(message) };
        throw Error('Unknown Quick Index review request.');
      } catch (error) { return { ...reply, error: error.message }; }
    },
    // The reviewed result of one image, or why there is none.
    thumbnail(id, reviewToken) {
      const staged = retained?.staged, position = staged && staged.state.token === reviewToken ? staged.state.items.findIndex(item => item.id === id) : -2;
      if (position === -2) return { note: 'No result yet. Review the shared palette above first.' };
      if (position < 0) return { note: 'Already indexed. This image keeps its own palette.', same: true };
      return { result: staged.thumbnails([position])[0].image, note: 'Shared Quick Index palette, as reviewed above.' };
    },
    openWorkshop(message) {
      const { admission, options } = resolve(message), staged = stageQuickIndex(admission, options);
      if (!staged.state.canApply || staged.state.token !== retained?.staged.state.token ||
          message.quickIndexApproval?.token !== staged.state.token) throw Error('Review the current shared palette before opening Palette Workshop.');
      return { admission, workshopReview: staged.workshopReview };
    },
    materialize(message) {
      const { admission, options } = resolve(message), staged = stageQuickIndex(admission, options);
      if (message.previewIndexed === true && (!retained?.viewed || retained.staged.state.token !== staged.state.token)) {
        throw Error('Open a staged indexed image before importing the previewed batch.');
      }
      if (staged.state.recolor && (!retained?.recolorViewed || retained.staged.state.token !== staged.state.token)) {
        throw Error('Open a staged image affected by the RGB changes before importing.');
      }
      return { ...staged.materialize(message.quickIndexApproval), quickIndexFinalRows: options.finalRows };
    },
    reset() { retained = null; }
  };
}

module.exports = { stageQuickIndex, createQuickIndexReview };
