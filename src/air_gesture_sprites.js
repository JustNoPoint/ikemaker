'use strict';

// Sprite dependencies of one reviewed Action when the two SFF files differ. Read-only: compares the sprite each side
// would actually draw, records the person's decision for every referenced ID, and plans imports without writing.
const { resolvedSprite, paletteRgba, spriteIndexPlane, spritePng, spriteDataUri } = require('./sff_reader');

const idOf = sprite => sprite.group + ',' + sprite.number;
// Duplicate IDs are separate physical rows; a runtime ID draws the first of them.
const rowsOf = (archive, id) => (archive?.sprites || []).map((sprite, physical) => ({ sprite, physical })).filter(row => idOf(row.sprite) === id);
const IMPORT_HELD = 'Importing is only prepared in this step: nothing is written to the project, and Copy is unavailable while any sprite is marked for import.';
const parseId = value => { const match = /^(\d{1,5}),(\d{1,5})$/.exec(value || ''), group = Number(match?.[1]), number = Number(match?.[2]); return match && group <= 65535 && number <= 65535 ? group + ',' + number : null; };
// The source ID while it is free, otherwise the first free number of its group.
function proposal(id, used) {
  if (!used.has(id)) return id;
  const group = id.split(',')[0];
  for (let number = 0; number <= 65535; number += 1) if (!used.has(group + ',' + number)) return group + ',' + number;
  return '';
}

function evidence(archive, sprite) {
  const owner = resolvedSprite(archive, sprite);
  const indexed = owner.legacy || owner.colorDepth === 5 || owner.colorDepth === 8;
  const value = { size: owner.width + '×' + owner.height, axis: sprite.axisX + ',' + sprite.axisY, indexed };
  if (!indexed) return { ...value, pixels: require('./palette_index_organizer_model').decodePng(spritePng(archive, sprite)).rgba };
  const palette = archive.palettes[sprite.paletteIndex];
  if (!palette) throw new Error('its palette is missing');
  return { ...value, pixels: spriteIndexPlane(archive, sprite).indices, colors: JSON.stringify(paletteRgba(archive, sprite.paletteIndex)), paletteId: idOf(palette) };
}

function differences(from, to) {
  const out = [];
  if (from.indexed !== to.indexed) out.push('one is indexed and the other true colour');
  if (from.size !== to.size) out.push('size ' + from.size + ' → ' + to.size);
  else if (!Buffer.from(from.pixels).equals(Buffer.from(to.pixels))) out.push('pixels');
  if (from.axis !== to.axis) out.push('axis ' + from.axis + ' → ' + to.axis);
  if (from.indexed && to.indexed) {
    if (from.colors !== to.colors) out.push('palette colours');
    if (from.paletteId !== to.paletteId) out.push('palette ' + from.paletteId + ' → ' + to.paletteId);
  }
  return out;
}

const image = (archive, sprite) => {
  try { const owner = resolvedSprite(archive, sprite); return owner.width * owner.height <= 1024 * 1024 ? spriteDataUri(archive, sprite) : ''; }
  catch (_) { return ''; }
};
const describeRows = rows => rows.length > 1 ? 'rows ' + rows.map(row => '#' + row.physical).join(', ') + ' (row #' + rows[0].physical + ' is drawn)' : 'row #' + rows[0].physical;

// The existing import planner reads both archives and analyses them; it is run once per set of imported IDs.
const analysed = new WeakMap();
function analyse(content, dependencies) {
  const cache = analysed.get(content) || analysed.set(content, new Map()).get(content), key = dependencies.map(d => d.id).join(' ');
  if (!cache.has(key)) cache.set(key, require('./air_quick_sprite_import').planImport({ spriteDependencies: dependencies, missingSourceSprites: [] }, content.sourceSff, content.destinationSff));
  return cache.get(key);
}

// The planner's palette choices with the reviewed sprite IDs. Nothing is replaced and nothing is written.
function planImports(content, dependencies, targets) {
  const base = analyse(content, dependencies);
  if (!base.resolution) throw new Error('Both sides are the same physical SFF file.');
  const { analysis, source, destination } = base, wanted = new Map(dependencies.map(d => [d.physicalIndices[0], targets.get(d.id)]));
  const items = require('./air_quick_sprite_import').dependencyDecisions(analysis, destination).items.map(choice => {
    const [group, number] = wanted.get(analysis.items.find(item => item.id === choice.id).physicalIndex).split(',').map(Number);
    return { ...choice, identity: { action: 'manual-identity', group, number } };
  });
  const resolution = require('./sff_transfer_resolution_model').planSffTransferResolution({ analysis, decisions: { items, placement: { kind: 'append-end' } }, destinationArchive: destination });
  if (!resolution.readyForApply || resolution.items.some(item => item.identityAction === 'replace-existing')) throw new Error('A sprite or palette could not be resolved without replacing something.');
  return { seed: base.seed, analysis, resolution, source, destination };
}

// One line per palette outcome, each with a key that the person acknowledges.
function paletteOutcomes(plan) {
  const out = new Map();
  for (const item of plan.resolution.items) {
    if (item.paletteAction === 'not-applicable') continue;
    const from = plan.source.palettes[item.sourcePaletteIndex], imported = item.paletteAction === 'import-source-palette';
    const to = imported ? item.destinationPaletteIndex : plan.destination.palettes[item.destinationPaletteIndex];
    const key = (imported ? 'import:' : 'reuse:') + idOf(from) + '>' + idOf(to);
    const clash = plan.destination.palettes.find(palette => idOf(palette) === idOf(from));
    const text = !imported ? 'Reuse destination palette ' + idOf(to) + ': same ID and exactly the same colours as source ' + idOf(from) + '.'
      : 'Import source palette ' + idOf(from) + ' with its colours as new destination palette ' + idOf(to) +
        (idOf(to) === idOf(from) ? '.' : clash ? ', because destination ' + idOf(from) + ' is already used and is not replaced or remapped.' : ', outside the selectable character palette group.');
    const entry = out.get(key) || out.set(key, { key, text, sprites: [] }).get(key);
    entry.sprites.push(item.destinationIdentity);
  }
  return [...out.values()].map(({ key, text, sprites }) => ({ key, text: text + ' Used by imported ' + sprites.join(', ') + '.' }));
}

// `decisions` is { [sourceId]: { choice: ''|'use'|'use-different'|'import', target?: 'group,index' } }. A missing
// target means the default: the source ID, or for an import the proposed free ID.
function evaluate(content, decisions = {}) {
  const sourceArchive = content.sourceSff, destinationArchive = content.destinationSff;
  const rows = [], problems = [], mappings = new Map(), accepted = [], mapping = [], imports = [], targets = new Map();
  const dependencies = content.analysis.spriteDependencies;
  // Typed import IDs are reserved before any ID is proposed.
  const used = new Set((destinationArchive?.sprites || []).map(idOf));
  for (const { id } of dependencies) {
    const typed = decisions[id]?.choice === 'import' && decisions[id].target !== undefined && parseId(decisions[id].target.trim());
    if (typed) used.add(typed);
  }
  const claimed = new Set();
  for (const dependency of dependencies) {
    const id = dependency.id, choice = decisions[id]?.choice || '', from = rowsOf(sourceArchive, id);
    let target = decisions[id]?.target?.trim();
    if (target === undefined) {
      target = choice === 'import' ? proposal(id, used) : id;
      if (choice === 'import') used.add(target);
    }
    const valid = parseId(target), to = valid ? rowsOf(destinationArchive, valid) : [];
    const row = { id, choice, target, sourceImage: '', targetImage: '' };
    rows.push(row);
    if (!from.length) { row.text = id + ': missing from the source SFF.'; problems.push('Sprite ' + id + ' is missing from the SFF.'); continue; }
    row.sourceImage = image(sourceArchive, from[0].sprite);
    let text = id + ': source ' + describeRows(from) + '. ', changes = null;
    if (!destinationArchive) text += 'The destination has no SFF.';
    else if (!valid) text += 'Enter a destination ID as group,index, each from 0 to 65535.';
    else if (!to.length) text += choice === 'import' ? valid + ' is free in the destination.' : 'Destination has no ' + valid + '.';
    else {
      row.targetImage = image(destinationArchive, to[0].sprite);
      try {
        changes = differences(evidence(sourceArchive, from[0].sprite), evidence(destinationArchive, to[0].sprite));
        text += 'Destination ' + valid + ' ' + describeRows(to) + ': ' + (changes.length ? 'DIFFERENT (' + changes.join('; ') + ').' : 'identical pixels, palette and axis.');
      } catch (error) { text += 'Destination ' + valid + ' cannot be compared: ' + error.message + '.'; }
    }
    row.text = text;
    if (!choice) problems.push('Choose what to do with sprite ' + id + '.');
    else if (choice === 'import') {
      if (!valid) problems.push('Sprite ' + id + ': the import ID must be group,index, each from 0 to 65535.');
      else if (to.length) problems.push('Sprite ' + id + ': import ID ' + valid + ' is already used in the destination. Nothing is replaced.');
      else if (claimed.has(valid)) problems.push('Sprite ' + id + ': import ID ' + valid + ' is already chosen for another import.');
      else {
        claimed.add(valid);
        imports.push(dependency);
        targets.set(id, valid);
        const [group, index] = valid.split(',').map(Number);
        if (valid !== id) mappings.set(id, { group, index });
        mapping.push({ id, target: valid, how: 'imported' });
      }
    } else if (!to.length) problems.push('Sprite ' + id + ': the destination has no sprite ' + target + ' to use.');
    else if (!changes) problems.push('Sprite ' + id + ': ' + target + ' could not be compared.');
    else if (choice === 'use' && changes.length) problems.push('Sprite ' + id + ': ' + target + ' differs. Choose "Use it although it differs" to accept that, or another ID.');
    else {
      const [group, index] = valid.split(',').map(Number);
      if (valid !== id) mappings.set(id, { group, index });
      accepted.push(id + ' → destination ' + valid + (changes.length ? ' (different: ' + changes.join('; ') + ')' : ' (identical)'));
      mapping.push({ id, target: valid, how: 'reused' });
    }
  }
  const importing = rows.some(row => row.choice === 'import');
  let plan = null, palettes = [];
  if (imports.length) {
    try {
      const problem = require('./air_quick_sprite_import').importTargetProblem(destinationArchive);
      if (problem) throw new Error('Importing needs an SFF 2.1 destination; this one is ' + problem.replace(/^SFF /, '') + '. Nothing is upgraded.');
      plan = planImports(content, imports, targets);
      palettes = paletteOutcomes(plan);
    } catch (error) { problems.push('This import cannot be prepared: ' + error.message); }
  }
  return { rows, problems, mappings, accepted, mapping, importing, plan, palettes };
}

module.exports = { evaluate, differences, evidence, rowsOf, parseId, IMPORT_HELD };
