'use strict';

const { ANCHORS } = require('./sff_creator_model');
const { CORNERS, SCOPES, MAX_TOLERANCE } = require('./sff_intake_transparency');

const choose = (...values) => value => values.includes(value);
const integer = (min, max) => value => Number.isSafeInteger(value) && value >= min && value <= max;
const u16 = integer(0, 65535), i16 = integer(-32768, 32767), i32 = integer(-2147483648, 2147483647);
const bool = value => typeof value === 'boolean';
const control = /[\x00-\x1f\x7f]/;
const label = value => typeof value === 'string' && value.length <= 120 && !control.test(value);
const reference = value => typeof value === 'string' && value.length > 0 && value.length <= 4096 && !control.test(value);
const optional = check => value => value === null || check(value);
const paletteId = value => typeof value === 'string' && /^\d+,\d+$/.test(value) && value.split(',').every(part => u16(Number(part)));
const frameFields = { duration: integer(1, 2147483647), x: i32, y: i32 };
const frameOverrides = value => value === null || (value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).length <= 4096 && Object.entries(value).every(([id, frame]) => reference(id) && frame &&
    typeof frame === 'object' && !Array.isArray(frame) && Object.entries(frame).every(([field, setting]) =>
      Object.hasOwn(frameFields, field) && frameFields[field](setting))));
const fields = {
  numbering: { group: [null, optional(u16)], startIndex: [0, u16], step: [1, integer(1, 65535)], collisionPolicy: ['stop', choose('stop', 'skip', 'next-free')] },
  registration: { anchor: ['bottom-center', value => ANCHORS.has(value)], offsetX: [0, i16], offsetY: [0, i16], cropMode: ['none', choose('none', 'before-axis', 'after-axis')] },
  palette: { mode: ['own', choose('own', 'shared', 'master', 'true-color')], masterId: [null, optional(paletteId)],
    order: ['first-occurrence', choose('first-occurrence', 'hue', 'hexadecimal', 'brightness', 'frequency')],
    group: [null, optional(u16)], index: [null, optional(u16)], name: ['', label] },
  transparency: { mode: ['alpha', choose('alpha', 'corner', 'explicit', 'background')], corner: ['top-left', choose(...CORNERS)], sourceId: [null, optional(reference)],
    color: [null, optional(value => Array.isArray(value) && value.length === 3 && value.every(integer(0, 255)))],
    scope: ['global', choose(...SCOPES)], tolerance: [0, integer(0, MAX_TOLERANCE)] },
  preview: { enabled: [false, bool] },
  air: { enabled: [false, bool], target: [null, optional(reference)], operation: ['create', choose('create', 'append')],
    action: [null, optional(i32)], name: ['', label], duration: [1, integer(1, 2147483647)], x: [0, i32], y: [0, i32],
    loopAt: [null, optional(integer(0, 4095))], frameOverrides: [null, frameOverrides] },
  bake: { enabled: [false, bool] }
};

function checkedField(path, value) {
  const [section, name, extra] = String(path).split('.');
  const spec = !extra && Object.hasOwn(fields, section) && Object.hasOwn(fields[section], name) && fields[section][name];
  if (!spec || !spec[1](value)) throw Error(`Invalid PSD layer setting ${path}.`);
  return [section, name, value && typeof value === 'object' ? structuredClone(value) : value];
}

function normalizedBase(base = {}) {
  const defaults = Object.fromEntries(Object.entries(fields).map(([section, values]) => [section,
    Object.fromEntries(Object.entries(values).map(([key, [value]]) => [key, value]))]));
  for (const [section, values] of Object.entries(base)) {
    if (!Object.hasOwn(fields, section) || !values || typeof values !== 'object' || Array.isArray(values)) throw Error('Unknown PSD layer settings section.');
    for (const [name, value] of Object.entries(values)) {
      const [group, key, copy] = checkedField(`${section}.${name}`, value);
      defaults[group][key] = copy;
    }
  }
  return defaults;
}

function createLayeredIntakeSettings({ base, layers }) {
  if (!Array.isArray(layers) || !layers.length) throw Error('Choose the PSD layer assignments before editing settings.');
  const keys = new Set(), sources = new Set();
  const rows = layers.map(layer => {
    const { key, name, slot, sourceIds } = layer;
    if (!reference(key) || keys.has(key) || !['background', 'skip', 0, 1, 2, 3, 4].includes(slot) || !Array.isArray(sourceIds) || !sourceIds.length) throw Error('Each PSD layer needs a stable assignment and sprite slot.');
    keys.add(key);
    for (const id of sourceIds) {
      if (!reference(id) || sources.has(id)) throw Error('A PSD source can belong to only one layer assignment.');
      sources.add(id);
    }
    return { key, name: String(name || key), slot, sourceIds: [...sourceIds], overrides: {} };
  });
  return { base: normalizedBase(base), layers: rows, advanced: false, editor: null };
}

function artwork(draft, key) {
  const layer = draft.layers.find(row => row.key === key && typeof row.slot === 'number');
  if (!layer) throw Error('Choose a Base or artwork layer to edit sprite import settings.');
  return layer;
}

function setAdvanced(draft, advanced) {
  if (draft.editor) throw Error('Finish or cancel the open layer settings before changing Advanced Layered.');
  return { ...draft, advanced: advanced === true };
}

function updateBaseSettings(draft, patch) {
  if (draft.editor) throw Error('Finish the open layer settings before editing the shared base.');
  const validated = normalizedBase(patch);
  const base = { ...draft.base };
  for (const [section, values] of Object.entries(patch)) {
    base[section] = { ...base[section], ...Object.fromEntries(Object.keys(values).map(key => [key, validated[section][key]])) };
  }
  return { ...draft, base };
}

function openLayer(draft, key) {
  if (!draft.advanced) throw Error('Enable Advanced Layered to edit individual layers.');
  if (draft.editor?.key === key) return draft;
  const layer = artwork(draft, key);
  return { ...draft, editor: { key, initial: layer.overrides } };
}

function stepLayer(draft, delta) {
  if (!draft.editor || (delta !== -1 && delta !== 1)) throw Error('Open the layer settings to navigate.');
  const layers = draft.layers.filter(layer => typeof layer.slot === 'number');
  const next = layers[layers.findIndex(layer => layer.key === draft.editor.key) + delta];
  return next ? openLayer(draft, next.key) : draft;
}

function changeOverrides(draft, key, overrides) {
  return { ...draft, layers: draft.layers.map(row => row.key === key ? { ...row, overrides } : row) };
}

function editLayerSetting(draft, field, value) {
  if (!draft.editor) throw Error('Open a PSD layer before editing its settings.');
  const layer = artwork(draft, draft.editor.key), overrides = { ...layer.overrides };
  if (value === undefined) delete overrides[field];
  else overrides[field] = checkedField(field, value)[2];
  return changeOverrides(draft, layer.key, overrides);
}

function finishLayer(draft, { cancel = false } = {}) {
  if (!draft.editor) return draft;
  const next = cancel ? changeOverrides(draft, draft.editor.key, draft.editor.initial) : draft;
  return { ...next, editor: null };
}

function copyLayerSettings(draft, sourceKey, destinationKeys) {
  if (!draft.advanced || draft.editor) throw Error('Finish the open settings page before copying layer overrides.');
  const source = artwork(draft, sourceKey), targets = new Set(destinationKeys);
  for (const key of targets) artwork(draft, key);
  return { ...draft, layers: draft.layers.map(row => {
    if (!targets.has(row.key) || row.key === sourceKey) return row;
    const copied = Object.fromEntries(Object.entries(source.overrides).filter(([field]) => field !== 'air.frameOverrides')
      .map(([field, value]) => [field, checkedField(field, value)[2]]));
    if (Object.hasOwn(row.overrides, 'air.frameOverrides')) copied['air.frameOverrides'] = row.overrides['air.frameOverrides'];
    return { ...row, overrides: copied };
  }) };
}

function resetLayerSettings(draft, key) {
  artwork(draft, key);
  return changeOverrides(draft, key, {});
}

function effectiveLayerSettings(draft, key) {
  const layer = artwork(draft, key), settings = normalizedBase(draft.base);
  const overrides = draft.advanced ? layer.overrides : {};
  for (const [field, value] of Object.entries(overrides)) {
    const [section, name, checked] = checkedField(field, value);
    settings[section][name] = checked;
  }
  // A destination entered on the layer page is exact. The compact inherited
  // group follows the existing PSD sprite-bank convention.
  const baseGroup = draft.base.numbering.group ?? 0;
  settings.numbering.group = Object.hasOwn(overrides, 'numbering.group') && overrides['numbering.group'] !== null
    ? settings.numbering.group : baseGroup + 10000 * layer.slot;
  return { ...settings, inheritedFields: Object.entries(fields).flatMap(([section, members]) => Object.keys(members)
    .map(name => `${section}.${name}`).filter(field => !Object.hasOwn(overrides, field))) };
}

function indexPolicy(settings) {
  const { mode, corner, sourceId, color, scope, tolerance } = settings.transparency;
  const transparency = mode === 'alpha' ? { mode } : {
    mode, scope, tolerance, ...(mode === 'explicit' ? { color } : mode === 'corner' ? { corner, ...(sourceId ? { sourceId } : {}) } : {})
  };
  const { group, index, name } = settings.palette;
  return { order: settings.palette.order, transparency, identity: { group, index, name } };
}

function reviewLayeredIntakeSettings(draft, { targetVersion = '2.1' } = {}) {
  if (draft.editor) throw Error('Close the layer settings before reviewing the full PSD batch.');
  const artworkRows = [], paletteBatches = [], airRows = [], backgrounds = [], skipped = [];
  let shared, bake;
  for (const layer of draft.layers) {
    if (layer.slot === 'background') { backgrounds.push({ ...layer, role: 'transparent-slot-swatch' }); continue; }
    if (layer.slot === 'skip') { skipped.push(layer); continue; }
    const settings = effectiveLayerSettings(draft, layer.key), mode = settings.palette.mode;
    if (!u16(settings.numbering.group)) throw Error(`${layer.name} needs an in-range sprite group.`);
    if (mode === 'master' && !settings.palette.masterId) throw Error(`${layer.name} needs an exact embedded master palette.`);
    if (mode === 'true-color' && targetVersion !== '2.1') throw Error(`${layer.name} needs SFF 2.1 for True Color.`);
    if (mode === 'true-color' && settings.registration.cropMode !== 'none') throw Error(`${layer.name} needs a retained full canvas for True Color.`);
    if (settings.transparency.mode === 'explicit' && !settings.transparency.color) throw Error(`${layer.name} needs an explicit transparency color.`);
    if (settings.bake.enabled) {
      if (!layer.slot || bake) throw Error('Choose one equipment layer in slots 1–4 for silhouette bake review.');
      if (settings.numbering.group !== (draft.base.numbering.group ?? 0) + 10000 * layer.slot) throw Error(`${layer.name} must keep its linked equipment group to route a silhouette bake.`);
      bake = { key: layer.key, slot: layer.slot };
    }
    if (settings.air.enabled) {
      if (!settings.air.target || settings.air.action === null) throw Error(`${layer.name} needs a connected AIR file and separate action number.`);
      if (Object.keys(settings.air.frameOverrides || {}).some(id => !layer.sourceIds.includes(id))) throw Error(`${layer.name} has an AIR frame edit outside its current source assignment.`);
      const target = settings.air.target.toLowerCase();
      if (airRows.some(row => row.target.toLowerCase() === target && row.action === settings.air.action)) throw Error('Two PSD layer reviews cannot edit the same action in one AIR file.');
      airRows.push({ key: layer.key, sourceIds: [...layer.sourceIds], ...settings.air });
    }
    const own = mode === 'own', quick = own || mode === 'shared';
    if (quick) {
      const policy = indexPolicy(settings);
      if (own) paletteBatches.push({ ...policy, mode, layerKeys: [layer.key], sourceIds: [...layer.sourceIds] });
      else {
        if (!shared) { shared = { ...policy, mode, layerKeys: [], sourceIds: [] }; paletteBatches.push(shared); }
        if (JSON.stringify(policy) !== JSON.stringify({ order: shared.order, transparency: shared.transparency, identity: shared.identity })) throw Error('Layers sharing one palette need the same palette order, identity and transparency policy.');
        shared.layerKeys.push(layer.key); shared.sourceIds.push(...layer.sourceIds);
      }
    }
    artworkRows.push({ key: layer.key, name: layer.name, slot: layer.slot, sourceIds: [...layer.sourceIds], settings });
  }
  if (!artworkRows.length) throw Error('Choose at least one Base or artwork layer before reviewing the PSD batch.');
  for (const batch of paletteBatches) {
    if (batch.transparency.sourceId && !batch.sourceIds.includes(batch.transparency.sourceId)) throw Error('Sample the shared transparency corner from an artwork source in that palette batch.');
  }
  return { artworkRows, paletteBatches, airRows, backgrounds, skipped, bake: bake || null };
}

module.exports = { createLayeredIntakeSettings, setAdvanced, updateBaseSettings, openLayer, stepLayer, editLayerSetting, finishLayer, copyLayerSettings, resetLayerSettings, effectiveLayerSettings, reviewLayeredIntakeSettings };
