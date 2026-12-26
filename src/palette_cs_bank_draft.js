'use strict';

const path = require('path');
const fs = require('fs');
const {createHash} = require('crypto');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const { resolvedPalette, readSff } = require('./sff_reader');
const { planTemplateSeparation } = require('./palette_cs_sprite_separation_sff');
const { bindTemplate } = require('./palette_cs_template_binding');

const fail = (message) => { throw new Error(message); };
const isSlot = (value) => Number.isInteger(value) && value >= 0 && value <= 255;
const uniqueSorted = (values) => [...new Set(values)].sort((a, b) => a - b);

async function prepareBank({ archive, session, collective, name, free, mode = 'shared', range }) {
  if (!archive || !Array.isArray(archive.sprites) || !Array.isArray(archive.palettes)) fail('Bank draft requires a freshly parsed SFF archive.');
  if (typeof archive.filename !== 'string' || !path.isAbsolute(archive.filename)) fail('Archive filename must be absolute.');
  if (typeof name !== 'string' || !name.trim()) fail('A bank name is required.');
  if (!session || !Number.isInteger(session.revision)) fail('Session revision is required.');

  // Intake evidence: the parsed archive must be exactly the template source SFF.
  const source = session.organizer?.templateSource?.sff;
  if (!source || typeof source.filename !== 'string' || typeof source.byteHash !== 'string' || !Array.isArray(source.records) || !source.records.length) fail('Missing template source SFF evidence.');
  if (path.normalize(archive.filename) !== path.normalize(source.filename)) fail('Archive filename does not match the template source SFF.');
  if (sha(archive.buffer) !== source.byteHash) fail('Archive byte hash does not match the template source SFF.');
  const target = session.context?.origin?.targetSff;
  const targetFilename = typeof target === 'string' ? target : target?.filename;
  if (!target || targetFilename !== source.filename) fail('Session origin target SFF does not match the template source.');
  if (typeof target === 'object' && target.byteHash !== source.byteHash) fail('Session origin target SFF hash does not match the template source.');

  if (!collective || typeof collective.inventoryHash !== 'string' || !Array.isArray(collective.images)) fail('Missing collective inventory evidence.');
  if (session.collective?.inventoryHash !== collective.inventoryHash) fail('Session collective inventory hash mismatch.');
  const imageIds = session.collective.selectedImageIds;
  if (!Array.isArray(imageIds) || !imageIds.length) fail('No selected images in the session collective.');
  if (new Set(imageIds).size !== imageIds.length) fail('Selected image ids must be unique across pages.');

  // Map selection by image id, then by exact cache filename + byte hash to physical rows.
  const imagesById = new Map(collective.images.map((image) => [image.imageId, image]));
  const paletteAt = index => archive.palettes[index];
  const byPath = new Map(source.records.map(row => [row.filename,row]));
  const records = [];
  const selected = [];
  const seenPhysical = new Set();
  for (const imageId of imageIds) {
    const image = imagesById.get(imageId);
    if (!image) fail(`Selected image ${imageId} is absent from the collective inventory.`);
    const record = byPath.get(image.filename);
    if (!record || record.byteHash !== image.byteHash) fail('Selected image no longer matches its cache record.');
    if (!record.indexed) fail(`Source record ${record.group},${record.number} is not palette-indexed.`);
    const sprite = archive.sprites[record.physicalIndex];
    if (!sprite || sprite.group !== record.group || sprite.number !== record.number) fail(`Source record ${record.group},${record.number} does not match archive physical row ${record.physicalIndex}.`);
    if (resolvedPalette(archive, sprite.paletteIndex).index !== record.ownerPhysicalIndex) fail(`Palette owner mismatch for source record ${record.group},${record.number}.`);
    if (!Number.isInteger(record.palettePhysicalIndex) || !paletteAt(record.palettePhysicalIndex)) fail(`Source record ${record.group},${record.number} has no valid palette identity.`);
    if (!Array.isArray(record.slots) || record.slots.some((slot) => !slot || !isSlot(slot.sourceIndex))) fail(`Invalid slot evidence for source record ${record.group},${record.number}.`);
    if (seenPhysical.has(record.physicalIndex)) fail('Duplicate selected physical row.');
    seenPhysical.add(record.physicalIndex);
    records.push(record);
    selected.push({ physicalIndex: record.physicalIndex, group: record.group, number: record.number });
  }

  // Single primary owner: every selected record must resolve to the first record's effective palette owner.
  const primaryOwner = resolvedPalette(archive, records[0].palettePhysicalIndex).index;
  for (const record of records) {
    if (resolvedPalette(archive, record.palettePhysicalIndex).index !== primaryOwner) fail('Selection spans multiple effective palette owners; a bank requires a single primary owner.');
  }

  // Primary palette first, then every other distinct effective owner once.
  const identities = [paletteAt(records[0].palettePhysicalIndex)];
  const owners = new Set([primaryOwner]);
  for (const palette of archive.palettes) {
    const owner = resolvedPalette(archive, palette.index).index;
    if (owners.has(owner)) continue;
    owners.add(owner);
    identities.push(palette);
  }

  // Reserved slots come only from the organizer's template index draft.
  const reservedValues = [];
  const indexDraft = session.organizer.templateIndexDraft;
  if (indexDraft) {
    if (indexDraft.inventoryHash !== collective.inventoryHash) fail('Refresh the stale index draft before separating sprites.');
    for (const entry of indexDraft.assigned || []) reservedValues.push(entry.index);
    if (indexDraft.fillerIndexes != null) {
      if (!Array.isArray(indexDraft.fillerIndexes)) fail('templateIndexDraft.fillerIndexes must be an array.');
      reservedValues.push(...indexDraft.fillerIndexes);
    }
    // Slots kept free between groups are as reserved as the padding color.
    reservedValues.push(...(indexDraft.reservedIndexes || []));
    reservedValues.push(...Object.values(indexDraft.indexByColorId || {}));
  }
  if (reservedValues.some((value) => !isSlot(value))) fail('Reserved slot evidence contains invalid slot indexes.');
  const reserved = uniqueSorted(reservedValues);
  const reservedSet = new Set(reserved);

  // Free slots are the user's explicit approval per palette; never inferred from color.
  if (!Array.isArray(free)) fail('Explicit free-slot approval is required for every palette.');
  const palettes = identities.map((palette) => {
    const approved = free;
    if (!Array.isArray(approved)) fail(`No approved free-slot list for palette ${palette.group},${palette.number} (physical ${palette.index}).`);
    if (approved.some((value) => !isSlot(value) || value === 0)) fail(`Approved free slots for palette ${palette.group},${palette.number} must be nonzero slot indexes.`);
    const freeSlots = uniqueSorted(approved).filter((index) => !reservedSet.has(index));
    if (!freeSlots.length) fail(`Palette ${palette.group},${palette.number} has no usable free slot after reserved protection.`);
    return { physicalIndex: palette.index, group: palette.group, number: palette.number, free: freeSlots, reserved };
  });

  const plan = await planTemplateSeparation({ archive, archiveHash: source.byteHash, name, selected, palettes, mode, range });
  if (!plan || typeof plan.name !== 'string' || !plan.name.trim() || !Array.isArray(plan.pairs)) fail('Separation planner returned no usable plan.');
  if (plan.pairs.some((pair) => !Array.isArray(pair) || pair.length !== 2 || !isSlot(pair[0]) || !isSlot(pair[1]))) fail('Separation plan contains invalid slot pairs.');
  if (plan.name === 'Original') fail('Bank group name duplicates the Original zone.');

  bindTemplate({ archive, plan, sffSource: source, collective, layout: { items: [] } });


  const originalSlots = uniqueSorted(source.records.filter(r => r.ownerPhysicalIndex === primaryOwner).flatMap((record) => record.slots.map((slot) => slot.sourceIndex)).filter((index) => index !== 0));
  const zones = [
    { name: 'Original', memberIndexes: originalSlots },
    { name: plan.name, memberIndexes: plan.pairs.map((pair) => pair[1]) }
  ];
  const baseDraft = { revision: session.revision + 1, name: plan.name, selected, palettes, mode, range, paletteIndex: 0, zones, pairs: plan.pairs };

  const {updatePadding,describePadding} = require('./palette_cs_bank_padding');
  const draft = updatePadding(plan,session.organizer,collective.inventoryHash,baseDraft);
  const needed = plan.pairs.length;
  const available = plan.available;
  const rowsText = selected.map((row) => `${row.group},${row.number} (physical ${row.physicalIndex})`).join('; ');
  const paletteText = palettes.map((palette, i) => `${i === 0 ? 'primary ' : ''}${palette.group},${palette.number} (physical ${palette.physicalIndex})`).join('; ');
  const pairsText = plan.pairs.map(([from, to]) => `${from}->${to}`).join(', ') || 'none';
  const detail = [
    `Bank "${plan.name}": ${needed} slot pair(s) needed, ${available} approved free slot(s) available.`,
    `Assigned rows: ${rowsText}.`,
    `Palette identities: ${paletteText}.`,
    `Slot pairs: ${pairsText}.`,
    ...(plan.templateCopyOwners?.length ? ['Selected linked sprites use separate template pixels. Other linked sprites keep their original indices.'] : []),
    ...describePadding(draft.padding),
    `Source SFF ${source.filename} unchanged.`
  ].join('\n');

  return { draft, detail };
}

function slots(text, singleRange=false) {
  const parts = text.split(',');
  if (singleRange && parts.length !== 1) fail('Use one source range, for example 12-15.');
  const result = new Set();
  for (const part of parts) {
    const match = /^(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/.exec(part.trim());
    if (!match) fail('Enter slot numbers or ranges separated by commas.');
    const start = Number(match[1]), end = Number(match[2] || match[1]);
    if (!start || end < start || end > 255) fail('Use ascending ranges from 1 to 255.');
    if (singleRange) return [start,end];
    for (let i=start; i<=end; i++) result.add(i);
  }
  return [...result];
}

async function reviewSelection({service, filename, window, getCollective}) {
  const session = service.sourceSnapshot(filename);
  const source = session.organizer?.templateSource?.sff;
  if (session.context.kind !== 'collective-source' || !source || source.filename !== session.context.origin?.targetSff ||
      source.records?.[0]?.filename !== filename || !session.collective?.selectedImageIds?.length)
    fail('Select indexed thumbnails from the active SFF before separating sprites.');
  if (session.organizer.templateBankDraft) fail('Undo the current bank before assigning another.');
  function fresh() {
    if (service.sourceSnapshot(filename) !== session || session.stale) fail('Selection changed. Review the sprite bank again.');
    for (const file of [source,...source.records]) {
      if (sha(fs.readFileSync(file.filename)) !== file.byteHash) fail('SFF or cached image changed. Reload the images.');
    }
  }
  const draft = await promptBank({window,session,assertFresh:fresh,
    lookup:()=>({archive:readSff(source.filename),collective:getCollective(session)})});
  if (!draft) return;
  return service.updateSource(filename,session.revision,{organizer:{templateBankDraft:draft}});
}

async function promptBank({window,session,archive,collective,assertFresh,lookup}) {
  const name = await window.showInputBox({title:'Separate selected sprites',prompt:'Name this color bank',placeHolder:'Fire FX'});
  if (name === undefined) return;
  const choice = await window.showQuickPick([
    {mode:'shared',label:'Duplicate only colors shared with other sprites'},
    {mode:'range',label:'Copy an entire index range'}
  ],{title:'Choose which colors to duplicate'});
  if (!choice) return;
  let range;
  if (choice.mode === 'range') {
    const entered = await window.showInputBox({title:'Source slots',placeHolder:'12-15'});
    if (entered === undefined) return;
    range = slots(entered,true);
  }
  const entered = await window.showInputBox({title:'Available destination slots',prompt:'Only list slots you can replace in every palette. Used and reserved slots are protected.',placeHolder:'180-183, 190'});
  if (entered === undefined) return;
  assertFresh();
  if (lookup) ({archive,collective}=lookup());
  const {draft,detail} = await prepareBank({archive,session,collective,name,mode:choice.mode,range,free:slots(entered)});
  assertFresh();
  const review = lookup ? detail : detail + `\nCreate ${collective.images.length} private template image copies for this draft.`;
  if (await window.showWarningMessage('Separate selected sprites in this draft?',{modal:true,detail:review},'Apply') !== 'Apply') return;
  assertFresh();
  return draft;
}
module.exports = {prepareBank,reviewSelection,promptBank};
