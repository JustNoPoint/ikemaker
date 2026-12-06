'use strict';

const path = require('node:path');
const { planSpriteIntake } = require('./sff_creator_model');
const { applyGuidedGrouping, assertGuidedPairing } = require('./sff_guided_grouping');

function compactSourceMetadata(filename, provenance) {
  const plain = path.resolve(provenance?.quickIndex?.originalPath || provenance?.originalIndexedPath || filename);
  const filenameIdentity = process.platform === 'win32' ? plain.toLowerCase() : plain;
  if (!provenance?.sourceFile) return { sourceIdentity: filenameIdentity, label: path.basename(plain), provenance };
  const original = path.resolve(provenance.sourceFile);
  const identity = provenance.quickLayer ? `quick-layer:${original}:${provenance.sequenceOrdinal}:${provenance.quickLayer.slot}:${provenance.sourceOrdinal}`
    : provenance.role === 'image' ? (process.platform === 'win32' ? original.toLowerCase() : original)
      : `guided:${provenance.sourceByteHash}:${provenance.role}:${provenance.sourceOrdinal}`;
  return { sourceIdentity: identity, label: `${path.basename(original)} · ${provenance.role} ${provenance.sourceOrdinal}`, provenance };
}

function resolveQuickIndexRows(draft, selectedSourceIds) {
  const selected = new Map(selectedSourceIds.map((id, ordinal) => [id, ordinal]));
  if (selected.size !== selectedSourceIds.length) throw Error('Each Quick Index source must appear once.');
  const configuration = draft.configuration, overrides = {};
  // Numbering is independent of registration and crop: crop can only be resolved
  // after the shared transparency policy has produced the actual indexed bytes.
  for (const source of draft.sources) {
    overrides[source.id] = { ...configuration.overrides?.[source.id], cropMode: 'none', axisX: 0, axisY: 0 };
  }
  const replacements = new Set(draft.replaceSpriteIdentities || []);
  const identities = (draft.existingIdentities || draft.target?.identities || []).filter(id => !replacements.has(id));
  const plan = planSpriteIntake(draft.sources, { ...configuration, overrides }, identities);
  assertGuidedPairing(plan, configuration);
  if (plan.conflicts.length) {
    const first = plan.conflicts[0];
    throw Error(`Resolve ${plan.conflicts.length} sprite numbering conflict(s) before Quick Index. ${first.identity ? first.identity + ': ' : ''}${first.reason}`);
  }
  const ready = plan.ready.filter(row => selected.has(row.sourceId));
  const finalRows = ready.map(row => ({
    sourceId: row.sourceId, ordinal: selected.get(row.sourceId), group: row.group, number: row.number, identity: row.identity,
    cropMode: configuration.overrides?.[row.sourceId]?.cropMode || configuration.cropMode || 'none'
  }));
  return { finalRows, assignedPaletteIds: new Map(ready.map(row => [row.sourceId, row.paletteId])), skipped: plan.skipped.filter(row => selected.has(row.sourceId)).map(row => ({ ordinal: selected.get(row.sourceId), identity: row.identity })) };
}

function resolveCompactQuickIndex(api, baseDraft, admission, settings) {
  const additions = admission.paths.map((filename, index) => api.sourceFromFile(filename,
    compactSourceMetadata(filename, admission.sourceProvenance[index]), admission.admittedBuffers[index]));
  const draft = { ...baseDraft, sources: [...baseDraft.sources], configuration: {
    ...baseDraft.configuration, ...api.compactIntakeConfiguration(settings), overrides: { ...baseDraft.configuration.overrides }
  } };
  api.mergeCreatorSources(draft, additions);
  applyGuidedGrouping(draft.configuration, additions, settings);
  api.applyReviewedSheetIdentities(draft.configuration, additions);
  return resolveQuickIndexRows(draft, additions.map(source => source.id));
}

module.exports = { compactSourceMetadata, resolveQuickIndexRows, resolveCompactQuickIndex };
