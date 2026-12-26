'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSff } = require('./sff_reader');
const { planTemplateSeparation } = require('./palette_cs_sprite_separation_sff');
const { composeBoundSheet } = require('./palette_cs_template_sheet');
const { buildTemplateExportReview, requireTemplateExportReview } = require('./palette_template_export_evidence');
const { captureTemplateExportDestinations, writeExclusiveTemplateExport } = require('./palette_template_export_writer');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function reviewBankSheet({ filename, output, current, snapshot, confirm }) {
  if (typeof current !== 'function' || typeof confirm !== 'function') throw new Error('current() and confirm() callbacks are required');
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new Error('seed must be an absolute first cache PNG path');
  if (typeof output !== 'string' || !path.isAbsolute(output)) throw new Error('output must be an absolute path');

  const state = current();
  const session = state && state.session;
  if (!session || session.context?.kind !== 'collective-source') throw new Error('active collective-source session required');
  const targetSff = session.context.origin?.targetSff;
  const sffSource = session.organizer?.templateSource?.sff;
  const draft = session.organizer?.templateBankDraft;
  if (typeof targetSff !== 'string' || !path.isAbsolute(targetSff)) throw new Error('session owner targetSff must be absolute');
  if (!sffSource || sffSource.filename !== targetSff || typeof sffSource.byteHash !== 'string' || !Array.isArray(sffSource.records) || !sffSource.records.length) throw new Error('template source must be the exact owner SFF with records');
  if (filename !== sffSource.records[0].filename) throw new Error('seed must be the first record cache PNG');
  if (!draft || typeof draft.name !== 'string' || !Array.isArray(draft.selected) || !draft.selected.length || !Number.isInteger(draft.paletteIndex) || draft.paletteIndex < 0) throw new Error('incomplete template bank draft');
  if (!state.collective?.inventoryHash || !state.collective.images || !state.finalized) throw new Error('collective inventory and finalized layout required');
  const revision = session.revision;
  if (!Number.isSafeInteger(revision)) throw new Error('session revision required');

  const assertFresh = () => {
    const s = snapshot();
    if (s !== session || s.revision !== revision || s.context?.kind !== 'collective-source'
      || s.context.origin?.targetSff !== targetSff
      || s.organizer?.templateSource?.sff?.filename !== targetSff
      || s.organizer?.templateSource?.sff?.byteHash !== sffSource.byteHash
      || s.organizer?.templateBankDraft?.revision !== draft.revision) throw new Error('session changed during template review');
  };
  const verifyDisk = () => {
    if (sha(fs.readFileSync(sffSource.filename)) !== sffSource.byteHash) throw new Error('owner SFF changed on disk');
    for (const record of sffSource.records) {
      if (sha(fs.readFileSync(record.filename)) !== record.byteHash) throw new Error(`cache PNG changed on disk: ${record.filename}`);
    }
  };
  const prepare = async () => {
    const archive = readSff(sffSource.filename);
    const plan = await planTemplateSeparation({ archive, archiveHash: sffSource.byteHash, name: draft.name, selected: draft.selected, palettes: draft.palettes, mode: draft.mode, range: draft.range, destinationSlots: draft.destinationSlots });
    assertFresh();
    const {plan:projected,padding} = require('./palette_cs_bank_padding').projectPadding(
      plan,session.organizer,state.collective.inventoryHash,draft.paletteIndex);
    const same = require('node:util').isDeepStrictEqual;
    if (!same(padding,draft.padding??null) ||
        (padding && !same(projected.palettes[draft.paletteIndex].colors,draft.outputColors)))
      throw Error('Padding assignments changed. Review padding again before saving.');
    return { archive, plan: require('./palette_cs_bank_colors').coloredPlan(projected, draft) };
  };
  const evidence = (sheet, plan, collective, finalized) => ({
    finalization: finalized,
    inventoryHash: collective.inventoryHash,
    format: 'indexed-png',
    background: { index: 0, rgba: sheet.backgroundEntry },
    outputs: [{ filename: output, role: 'image', exists: false, byteHash: sha(sheet.bytes), byteLength: sheet.bytes.length }],
    indexedAuthority: { width: sheet.width, height: sheet.height, indices: sheet.indices },
    separation: { archiveFilename: sffSource.filename, sourceId: plan.sourceId, name: plan.name, selected: plan.selected, pairs: plan.pairs, paletteAuthority: plan.paletteAuthority, paletteIndex: draft.paletteIndex, revision: draft.revision, zones: draft.zones }
  });

  if (Boolean(draft.showCells) !== Boolean(state.finalized.bankCells?.length))
    throw Error('Refresh the bank swatches before saving this template.');
  const first = await prepare();
  const sheet = composeBoundSheet({ archive: first.archive, plan: first.plan, sffSource, collective: state.collective, finalized: state.finalized, paletteIndex: draft.paletteIndex });
  const review = buildTemplateExportReview(evidence(sheet, first.plan, state.collective, state.finalized));
  if (!review?.reviewHash || review.coverage?.complete !== true) throw new Error('incomplete template export review coverage');

  assertFresh();
  verifyDisk();
  const reviewedDestinations = captureTemplateExportDestinations(fs, [[output, sheet.bytes]]);
  const assigned = new Set(first.plan.selected);
  const chosen = first.plan.paletteAuthority?.[draft.paletteIndex];
  const approved = await confirm({
    name: draft.name,
    rows: sffSource.records.filter(r => assigned.has(r.physicalIndex)).map(r => ({ physicalIndex: r.physicalIndex, group: r.group, number: r.number })),
    pairs: first.plan.pairs,
    colors: (draft.overrides || []).filter(o => o.paletteIndex === draft.paletteIndex),
    palette: { index: draft.paletteIndex, group: chosen?.group, number: chosen?.number },
    output,
    padding: require('./palette_cs_bank_padding').describePadding(draft.padding),
    width: sheet.width,
    height: sheet.height,
    scope: draft.showCells ? 'indexed PNG with bank swatches' : 'sprite-only indexed PNG',
    swatches: draft.showCells ? draft.zones.map(z=>z.name+' · indices '+z.memberIndexes.join(', ')) : []
  });
  if (approved !== true) return false;

  assertFresh();
  const again = await prepare();
  assertFresh();
  const freshState = current();
  const finalSheet = composeBoundSheet({ archive: again.archive, plan: again.plan, sffSource, collective: freshState.collective, finalized: freshState.finalized, paletteIndex: draft.paletteIndex });
  requireTemplateExportReview(review.reviewHash, evidence(finalSheet, again.plan, freshState.collective, freshState.finalized));
  assertFresh();
  const writes = [[output, finalSheet.bytes]];
  verifyDisk();
  writeExclusiveTemplateExport(fs, writes, reviewedDestinations);
  return true;
}

module.exports = { reviewBankSheet };
