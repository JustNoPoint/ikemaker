'use strict';
// palette_cs_bank_actions.js — bank filter / recolor / undo-color actions (single session host).

const crypto = require('crypto');
const fs = require('fs/promises');
const { parseSffBuffer } = require('./sff_reader');
const { planTemplateSeparation } = require('./palette_cs_sprite_separation_sff');
const { coloredPlan, filterSprites } = require('./palette_cs_bank_colors');
const { bindTemplate } = require('./palette_cs_template_binding');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const hex2 = (n) => n.toString(16).padStart(2, '0');
const rgbHex = (c) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;

// Recheck SFF bytes and every record cache; returns SFF bytes or null on mismatch.
async function verifyBytes(source) {
  const bytes = await fs.readFile(source.filename);
  if (sha256(bytes) !== String(source.byteHash).toLowerCase()) return null;
  for (const rec of source.records) {
    if (sha256(await fs.readFile(rec.filename)) !== String(rec.byteHash).toLowerCase()) return null;
  }
  return bytes;
}

function slotColor(colored, paletteIndex, slot) {
  const [r,g,b,a] = colored.palettes[paletteIndex].colors[slot];
  return {r,g,b,a};
}

function stale() { throw Error('The bank or its source changed. Refresh the template and try again.'); }

async function bankAction({ service, filename, window, getCollective, action, slot, by, revision, change, layoutFor, paddingSettings }) {
  const session = service.sourceSnapshot(filename);
  if (!session || session.stale || session.context?.kind !== 'collective-source' || session.revision !== revision) return stale();
  const organizer = session.organizer;
  const draft = organizer?.templateBankDraft && { ...organizer.templateBankDraft };
  const source = organizer && organizer.templateSource && organizer.templateSource.sff;
  if (!draft || !source || !Array.isArray(source.records) || source.records.length === 0) return stale();
  if (!session.context || !session.context.origin || session.context.origin.targetSff !== source.filename) return stale();
  if (source.records[0].filename !== filename) return stale(); // seed === first cache record
  if (action !== 'templateBankFilter' && action !== 'templateBankRecolor' && action !== 'templateBankUndoColor' && action !== 'templateBankOrder' && action !== 'templateBankCells' && action !== 'templateBankMove' && action !== 'templateBankPadding' && action !== 'templateBankRelocate') return stale();

  const sameSession = () => service.sourceSnapshot(filename) === session;
  const bytes = await verifyBytes(source);
  if (!bytes || !sameSession()) return stale();

  const commit = (changed) => {
    if (!sameSession()) return stale();
    return service.updateSource(filename, session.revision, { organizer: changed });
  };

  // Undo last recolor only (distinct from bank Undo); restores the single saved overrides array.
  if (action === 'templateBankUndoColor') {
    if (!draft.undoColors) return stale();
    draft.overrides = draft.undoColors;
    delete draft.undoColors;
    draft.revision++;
    return commit({ templateBankDraft: draft, templateBankFilter: null });
  }

  if (action === 'templateBankFilter' && by === 'clear') {
    return commit({ templateBankFilter: null });
  }

  const archive = parseSffBuffer(bytes,source.filename);
  const plan = await planTemplateSeparation({
    archive, archiveHash: source.byteHash,
    name: draft.name, selected: draft.selected, palettes: draft.palettes, mode: draft.mode, range: draft.range, destinationSlots: draft.destinationSlots,
  });
  if (!plan || !Array.isArray(plan.paletteAuthority) || !plan.paletteAuthority[0]) return stale();
  const colored = coloredPlan(plan, draft);

  // Primary palette family only: collective images matched by filename+byteHash against owner records.
  const collective = getCollective(session);
  const images = Array.isArray(collective) ? collective : (collective && collective.images) || [];
  const owner = plan.paletteAuthority[0].effectiveOwnerPhysicalIndex;
  const keys = new Set(source.records
    .filter((r) => r.ownerPhysicalIndex === owner)
    .map((r) => `${r.filename}\u0000${r.byteHash}`));
  const items = images
    .filter((im) => keys.has(`${im.filename}\u0000${im.byteHash}`))
    .map((im) => ({ imageId: im.imageId }));
  const bindings = bindTemplate({ archive, plan, sffSource: source, collective, layout: { items } });

  if (action === 'templateBankRelocate') {
    const undo = change?.undo === true;
    let destinationSlots;
    if (undo) {
      destinationSlots = draft.undoDestinationSlots;
      if (!Array.isArray(destinationSlots) || destinationSlots.length === 0) {
        throw Error('No undo destination slots recorded for this draft.');
      }
    } else {
      const originalSlots = new Set(draft.pairs.map(([src]) => src));
      const approved = plan.paletteAuthority[0].free.filter(i => i > 0 && !originalSlots.has(i)
        && plan.paletteAuthority.every(p=>p.free.includes(i)));
      const input = await window.showInputBox({
        title: 'Relocate template bank',
        value: draft.pairs.map(([, dest]) => dest).join(','),
        ignoreFocusOut: true,
        prompt: `Enter one destination per source (${draft.pairs.map(([src])=>src).join(', ')}), separated by commas. Approved slots: ${approved.join(', ')}.`
      });
      if (input == null) return undefined;
      if (!sameSession()) stale();
      destinationSlots = [];
      for (const part of input.split(',')) {
        const token = part.trim();
        const slot = Number(token);
        if (!/^\d{1,3}$/.test(token) || slot < 1 || slot > 255) {
          throw Error('Destinations must be a strict comma-separated list of decimal integers 1-255.');
        }
        destinationSlots.push(slot);
      }
      if (destinationSlots.length !== draft.pairs.length) {
        throw Error(`Expected ${draft.pairs.length} destinations in source order, received ${destinationSlots.length}.`);
      }
    }
    if (!sameSession()) stale();
    if (!(await verifyBytes(source))) stale();
    if (!sameSession()) stale();
    const newPlan = await planTemplateSeparation({
      archive,
      archiveHash: source.byteHash,
      name: draft.name,
      selected: draft.selected,
      palettes: draft.palettes,
      mode: draft.mode,
      range: draft.range,
      destinationSlots
    });
    if (!sameSession()) stale();
    const next = require('./palette_cs_bank_relocation').relocateBank(draft, newPlan, organizer, collective.inventoryHash, undo);
    coloredPlan(newPlan, next); // planner + relocateBank output validated; draft-only, no writes
    const fmt = pairs => pairs.map(([src, dest]) => `${src}\u2192${dest}`).join(', ');
    const palettes = newPlan.paletteAuthority.map(p=>p.group+','+p.number+' (#'+p.physicalIndex+')');
    let detail = `Bank: ${draft.name}\nSelected sprites: ${newPlan.selected.length}\nPalettes: ${palettes.join(' · ')}\n`
      + `Current slots: ${fmt(draft.pairs)}\nProposed slots: ${fmt(next.pairs)}\n`
      + 'This updates the template draft only. Group order and source SFF files stay unchanged.';
    if (next.padding) {
      const list = p => p.paddingIndexes.join(', ') || 'none';
      detail += `\nSpare padding slots: ${list(draft.padding)} → ${list(next.padding)}`
        + `\nReserved gaps: ${next.padding.fillerIndexes.join(', ') || 'none'}`;
    }
    const choice = await window.showWarningMessage('Apply template bank relocation?', { modal: true, detail }, 'Apply');
    if (choice !== 'Apply') return undefined;
    if (!sameSession()) stale();
    if (!(await verifyBytes(source))) stale();
    if (!sameSession()) stale();
    return commit({ templateBankDraft: next, templateFinalizedOutput: null, templateBankFilter: null });
  }
  if (action === 'templateBankPadding') {
    const settings = paddingSettings(session,collective);
    const next = require('./palette_cs_bank_padding').updatePadding(plan,
      {...organizer,templateSwatches:settings},collective.inventoryHash,draft);
    next.revision++;
    return commit({templateSwatches:settings,templateBankDraft:next,templateFinalizedOutput:null});
  }
  if (action === 'templateBankMove') {
    const {items,settings} = layoutFor(session,collective);
    const cells = require('./palette_cs_bank_cells').bankCells(draft,items,settings);
    const moved = require('./palette_cs_bank_positions').moveGroup(draft,cells,items,change);
    // Match sprite placement: update the canvas without replacing the focused contact sheet.
    if (!sameSession()) return stale();
    return service.mutateSourceQuiet(filename,{organizer:{...organizer,templateBankDraft:moved,templateFinalizedOutput:null}});
  }
  if (action === 'templateBankCells') {
    if (!draft.showCells && organizer.templateSwatches?.enabled)
      throw Error('Disable the ordinary swatch layers before adding indexed bank swatches.');
    draft.showCells = !draft.showCells;
    if (draft.showCells) draft.cellPalette = plan.palettes[draft.paletteIndex].colors.map(c=>c.slice());
    else delete draft.cellPalette;
    if (draft.showCells && draft.cellPositions) {
      const {items,settings}=layoutFor(session,collective);
      try {
        require('./palette_cs_bank_cells').previewCells(draft,items,settings);
      } catch (error) {
        const answer=await window.showWarningMessage('The previous swatch positions no longer fit.',
          {modal:true,detail:error.message},'Reset group positions');
        if (answer!=='Reset group positions') return;
        if (!sameSession() || !await verifyBytes(source)) return stale();
        draft.cellPositions=null;
        require('./palette_cs_bank_cells').previewCells(draft,items,settings);
      }
    }
    draft.revision++;
    return commit({templateBankDraft:draft});
  }
  if (action === 'templateBankOrder') {
    const ordered = require('./palette_cs_bank_order').orderBank(draft, colored.palettes[draft.paletteIndex].colors, change);
    return commit({ templateBankDraft: ordered });
  }

  if (action === 'templateBankFilter') {
    if (by !== 'color' && by !== 'index') return stale();
    const hit = new Set(filterSprites(colored, bindings, draft.paletteIndex, slot, by));
    const imageIds = bindings.filter((b) => hit.has(b.physicalIndex)).map((b) => b.imageId);
    const filter = { by, slot, imageIds };
    return commit({ templateBankFilter: filter });
  }

  // Recolor: destination slot must be present in draft.pairs.
  const inPairs = plan.pairs.some(([,to]) => to === slot);
  if (!inPairs) throw Error('Choose a destination slot in this bank.');
  if (!sameSession()) stale();
  const pal = plan.paletteAuthority[draft.paletteIndex];
  const paletteLabel = [pal.group,pal.number].join(',');

  const before = slotColor(colored, draft.paletteIndex, slot);
  const input = await window.showInputBox({
    prompt: `Bank "${draft.name}" · palette ${paletteLabel} · slot ${slot}: new #RRGGBB (alpha ${before.a} preserved)`,
    value: rgbHex(before),
    ignoreFocusOut: true,
  });
  if (input == null) return;
  if (!sameSession()) stale();
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(input);
  if (!m) throw Error('Enter a six-digit RGB color such as #DE3C5A.');
  const rgb = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  const afterHex = rgbHex({ r: rgb[0], g: rgb[1], b: rgb[2] });

  const rows = bindings.filter(b => b.indices.includes(slot)).map(b => {
    const row = archive.sprites[b.physicalIndex];
    return row.group + ',' + row.number + ' [row ' + row.index + ']';
  });
  const message = `Recolor bank "${draft.name}", palette ${paletteLabel}, slot ${slot}: `
    + `${rgbHex(before)} alpha ${before.a} → ${afterHex} alpha ${before.a} (alpha preserved). `
    + `Affected sprite rows: ${rows.length ? rows.join(', ') : 'none'}.`;
  const choice = await window.showWarningMessage('Apply this bank color?', { modal: true, detail: message }, 'Apply');
  if (choice !== 'Apply') return;
  if (!sameSession() || !await verifyBytes(source)) stale();

  const previous = draft.overrides ? draft.overrides.slice() : [];
  draft.undoColors = previous; // retain exactly ONE undo step
  draft.overrides = previous
    .filter((o) => !(o.paletteIndex === draft.paletteIndex && o.slot === slot))
    .concat([{ paletteIndex: draft.paletteIndex, slot, rgb }]);
  draft.revision++;
  return commit({ templateBankDraft: draft, templateBankFilter: null });
}

module.exports = { bankAction };
