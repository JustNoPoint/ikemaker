'use strict';

const path = require('node:path');

const STORAGE_KEY = 'ikemaker.palette.bankSelectionSets.v1';
const MAX_SETS = 32;
const MAX_RECORDS = 128;
const SCRATCH_KEY = STORAGE_KEY + ':scratch';

function normalizeBankSelection(item, archiveHash) {
  const name = String(item?.name || '').trim();
  const bank = item?.bank;
  const palettePhysicalIndex = item?.palettePhysicalIndex;
  const scratchId = String(item?.scratchId || '');
  const map = item?.map;
  const indexes = item?.indexes;
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) throw Error('Give the swatch selection a name up to 80 characters.');
  if (!/^[a-f0-9]{64}$/.test(archiveHash) || item.archiveHash !== archiveHash) throw Error('The saved selection belongs to a different archive revision.');
  if (bank !== 'A' && bank !== 'B') throw Error('Choose a valid Bank A or B selection.');
  if (palettePhysicalIndex !== null && (!Number.isSafeInteger(palettePhysicalIndex) || palettePhysicalIndex < 0)) throw Error('The palette selection has no exact physical identity.');
  if (scratchId && (bank !== 'B' || palettePhysicalIndex !== null || !/^[a-zA-Z0-9._:-]{1,120}$/.test(scratchId))) throw Error('The scratch palette selection has no exact identity.');
  if (!Array.isArray(map) || map.length !== 256 || map[0] !== 0 || new Set(map).size !== 256 ||
      map.some((slot, index) => !Number.isInteger(slot) || slot < 0 || slot > 255 || bank === 'A' && slot !== index)) throw Error('The saved selection has no exact Bank index layout.');
  if (!Array.isArray(indexes) || !indexes.length || indexes.length > 255 ||
      indexes.some(index => !Number.isInteger(index) || index < 1 || index > 255)) throw Error('Choose nontransparent swatches to save.');
  return { name, bank, archiveHash, palettePhysicalIndex, scratchId, map: map.slice(), indexes: [...new Set(indexes)].sort((a, b) => a - b) };
}

function bankSelectionIdentity(item) {
  return JSON.stringify([item.bank, item.scratchId ? '' : item.archiveHash, item.palettePhysicalIndex, item.scratchId || '', item.map]);
}

function selectionKey(item) {
  return JSON.stringify([bankSelectionIdentity(item), item.name]);
}

class PaletteBankSelectionStore {
  constructor(storage) {
    this.storage = storage;
    this.pending = Promise.resolve();
  }

  key(filename) {
    const absolute = path.resolve(filename);
    return STORAGE_KEY + ':' + (process.platform === 'win32' ? absolute.toLowerCase() : absolute);
  }

  list(filename, archiveHash) {
    const items = new Map();
    for (const item of [...this.read(this.key(filename)), ...this.read(SCRATCH_KEY)]) items.set(selectionKey(item), item);
    return [...items.values()].map(item => ({ ...item, stale: !item.scratchId && item.archiveHash !== archiveHash }));
  }

  partition(key) {
    const saved = this.storage.get(key, []);
    if (!Array.isArray(saved)) return { items: [], quarantine: [], invalidStore: true };
    const items = [], quarantine = saved.slice(MAX_RECORDS);
    for (const item of saved.slice(0, MAX_RECORDS)) {
      try { items.push(normalizeBankSelection(item, item.archiveHash)); }
      catch { quarantine.push(item); }
    }
    return { items, quarantine };
  }

  read(key) {
    return this.partition(key).items;
  }

  save(filename, archiveHash, item) {
    const clean = normalizeBankSelection(item, archiveHash);
    return this.change(filename, archiveHash, clean.scratchId ? SCRATCH_KEY : this.key(filename), items => {
      const next = items.filter(entry => selectionKey(entry) !== selectionKey(clean));
      const cohort = next.filter(entry => clean.scratchId ? entry.scratchId === clean.scratchId : !entry.scratchId && entry.archiveHash === archiveHash);
      if (cohort.length >= MAX_SETS) throw Error('Delete a saved selection before adding more than 32 to this revision or scratch palette.');
      if (next.length >= MAX_RECORDS) throw Error('Delete an older saved selection before adding more.');
      return [...next, clean];
    });
  }

  remove(filename, archiveHash, item) {
    const clean = normalizeBankSelection(item, item.archiveHash);
    const key = () => clean.scratchId && this.read(SCRATCH_KEY).some(entry => selectionKey(entry) === selectionKey(clean)) ? SCRATCH_KEY : this.key(filename);
    return this.change(filename, archiveHash, key, items => items.filter(entry => selectionKey(entry) !== selectionKey(clean)));
  }

  rebind(filename, archiveHash, item, target, { expectedIndexes } = {}) {
    const previous = normalizeBankSelection(item, item.archiveHash);
    const next = normalizeBankSelection(target, archiveHash);
    const approved = expectedIndexes === undefined ? previous.indexes :
      normalizeBankSelection({ ...next, indexes: expectedIndexes }, archiveHash).indexes;
    if (previous.scratchId || previous.archiveHash === archiveHash || previous.name !== next.name ||
        bankSelectionIdentity({ ...previous, archiveHash }) !== bankSelectionIdentity(next) ||
        approved.join() !== next.indexes.join()) {
      throw Error('Rebind requires the same named indexes, physical palette and layout on the reviewed current archive.');
    }
    return this.change(filename, archiveHash, this.key(filename), items => {
      const oldIndex = items.findIndex(entry => selectionKey(entry) === selectionKey(previous));
      if (oldIndex < 0 || items[oldIndex].indexes.join() !== previous.indexes.join()) throw Error('The stored selection changed. Open the tray again.');
      if (items.some(entry => selectionKey(entry) === selectionKey(next))) throw Error('A current selection already uses that name and layout.');
      if (items.filter(entry => !entry.scratchId && entry.archiveHash === archiveHash).length >= MAX_SETS) throw Error('Delete a current selection before rebinding another to this revision.');
      return items.map((entry, index) => index === oldIndex ? next : entry);
    });
  }

  change(filename, archiveHash, key, transform) {
    const operation = this.pending.then(async () => {
      const destination = typeof key === 'function' ? key() : key;
      const { items, quarantine, invalidStore } = this.partition(destination);
      if (invalidStore) throw Error('The saved selection store is unreadable. It was left intact.');
      const next = transform(items);
      await this.storage.update(destination, [...next, ...quarantine]);
      return this.list(filename, archiveHash);
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
}

module.exports = { PaletteBankSelectionStore, normalizeBankSelection, bankSelectionIdentity };
