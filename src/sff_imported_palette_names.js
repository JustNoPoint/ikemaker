'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PaletteDomainRegistry, MAX_REGISTRY_BYTES } = require('./palette_domain_registry');
const { applyOperation } = require('./palette_domain_model');
const { inventory } = require('./palette_matrix_model');
const { parseSffBuffer, resolvedPalette } = require('./sff_reader');
const { normalizeLabel } = require('./sff_quick_index_workshop');
const { hash } = require('./mutation_safety');

function hasImportedPaletteNames(draft, ready) {
  const imported = draft?.configuration?.importedPalettes;
  if (!Array.isArray(imported)) return false;
  const used = ready && new Set(ready.map(row => row.paletteId));
  return imported.some(palette => palette?.reviewedQuickIndexName && (!used || used.has(palette.id)));
}

function creatorBuildRoute(draft, writer, ready) {
  if (writer === 'sprmake2') return 'build';
  if (writer === 'both') return 'buildCompared';
  if (draft.configuration.directAir || hasImportedPaletteNames(draft,ready)) return 'buildDirectAirBuiltIn';
  const version = draft.target?.sffVersion || draft.configuration.newArchiveVersion || '2.1';
  if (draft.target?.path && ['2.0','2.1'].includes(String(version))) return 'startProductionBuiltIn';
  return version === '2.0' ? 'buildBuiltInV20' : 'buildBuiltInV21Single';
}

function byCoordinate(observed) {
  const result = new Map();
  for (const palette of observed.palettes) {
    const id = `${palette.group},${palette.number}`;
    result.set(id, result.has(id) ? null : palette);
  }
  return result;
}

function paletteOwner(archive, palette) {
  const owner = resolvedPalette(archive, palette.physicalIndex);
  return owner ? [owner.index,owner.group,owner.number].join(',') : '';
}

function prepareImportedPaletteNames(api, targetPath, draft, ready, { io = fs, now = new Date() } = {}) {
  if (!hasImportedPaletteNames(draft, ready || [])) return undefined;
  const rows = new Map();
  for (const row of ready || []) {
    if (!rows.has(row.paletteId)) rows.set(row.paletteId, []);
    rows.get(row.paletteId).push(row);
  }
  const names = draft.configuration.importedPalettes.filter(palette => palette.reviewedQuickIndexName && rows.has(palette.id));
  if (!names.length) return undefined;
  if (!targetPath || !io.existsSync(targetPath)) throw Error('Choose the existing SFF reviewed for these palette names.');
  const filename = path.resolve(targetPath);
  const folder = api?.workspace?.getWorkspaceFolder?.(api.Uri.file(filename));
  const registry = new PaletteDomainRegistry(path.resolve(folder?.uri?.fsPath || path.dirname(filename)), { fs:io });
  const before = registry.snapshot(filename);
  if (before.readOnly) throw Error(`Palette metadata is read-only: ${before.error}`);
  const activeBytes = io.readFileSync(filename), activeHash = hash(activeBytes), active = parseSffBuffer(activeBytes, filename);
  const originalInventory = inventory(active), originalPalettes = byCoordinate(originalInventory);
  const planned = names.map(palette => {
    const { name, token } = palette.reviewedQuickIndexName;
    const normalized = normalizeLabel(name);
    if (!normalized || !/^[a-f0-9]{64}$/.test(token) || !rows.get(palette.id).some(row => {
      const proof = row.source?.provenance?.quickIndex;
      return proof?.token === token && proof.label === normalized;
    })) throw Error('A palette name is no longer bound to its reviewed Quick Index sources. Review the batch again.');
    if (originalPalettes.has(palette.id) || Object.hasOwn(before.archive.paletteNames, palette.id)) {
      throw Error(`Palette ${palette.id} already has a stored palette or name. Choose a different palette index before importing.`);
    }
    return { id:palette.id, name:normalized, colors:JSON.stringify(palette.colors) };
  });
  return evidence => {
    const current = registry.snapshot(filename);
    if (current.readOnly || current.archiveKey !== before.archiveKey || current.exists !== before.exists ||
      current.byteHash !== before.byteHash || current.document.revision !== before.document.revision) {
      throw Error('Palette metadata changed after review. Review the current import again.');
    }
    if (hash(io.readFileSync(filename)) !== activeHash || path.resolve(String(evidence.targetPath || '')) !== filename || !Buffer.isBuffer(evidence.bytes) ||
       hash(evidence.bytes).toLowerCase() !== String(evidence.byteHash).toLowerCase()) throw Error('The named palette candidate changed before adoption.');
    const candidate = parseSffBuffer(evidence.bytes, filename), observed = inventory(candidate), candidatePalettes = byCoordinate(observed);
    const existingNames = Object.fromEntries(Object.entries(current.archive.paletteNames).map(([id,metadata]) => {
      const prior = originalPalettes.get(id), next = candidatePalettes.get(id);
      const exact = prior && next && !prior.unavailable && !next.unavailable && metadata.confirmedColorHash &&
        metadata.confirmedColorHash === prior.effectiveColorHash && metadata.confirmedColorHash === next.effectiveColorHash &&
        metadata.reviewedPhysicalIndex === prior.physicalIndex && metadata.reviewedPhysicalIndex === next.physicalIndex &&
        metadata.reviewedInventoryHash === originalInventory.inventoryHash && prior.link === next.link &&
        paletteOwner(active,prior) === paletteOwner(candidate,next);
      return [id, exact ? { ...metadata, reviewedInventoryHash:observed.inventoryHash } : metadata];
    }));
    let document = { ...current.document, archives:{ ...current.document.archives,
      [current.archiveKey]:{ ...current.archive, paletteNames:existingNames } } };
    for (const item of planned) {
      const exact = candidatePalettes.get(item.id);
      if (!exact || exact.unavailable || JSON.stringify(exact.swatches) !== item.colors) {
        throw Error(`Candidate palette ${item.id} does not match the reviewed named palette.`);
      }
      document = applyOperation(document, current.archiveKey, { kind:'putPaletteName', coordinate:{ group:exact.group, number:exact.number },
        value:{ name:item.name, aliases:[], confirmedColorHash:exact.effectiveColorHash, reviewedPhysicalIndex:exact.physicalIndex,
          reviewedInventoryHash:observed.inventoryHash, updatedAt:now.toISOString() } });
    }
    const content = Buffer.from(`${JSON.stringify(document, null, 2)}\n`);
    if (content.length > MAX_REGISTRY_BYTES) throw Error('Palette metadata would exceed the registry size limit.');
    return [{ snapshot:{ filename:current.filename, exists:current.exists, hash:current.byteHash }, content }];
  };
}

function combineIntakeArtifacts(...builders) {
  const available = builders.filter(Boolean);
  return available.length ? evidence => available.flatMap(build => build(evidence)) : undefined;
}

module.exports = { hasImportedPaletteNames, creatorBuildRoute, prepareImportedPaletteNames, combineIntakeArtifacts };
