'use strict';

const FIELDS = ['id', 'kind', 'label', 'source', 'detail', 'compatibility', 'status', 'parentId', 'structureId'];

exports.project = (catalog, library, capabilities) => {
  const nightlyStringsEnabled = capabilities.nightlyStringsEnabled === true;
  const options = { nightlyStringsEnabled, capabilities };
  const rows = catalog.allItems();
  const byId = new Map();
  const visible = new Map();
  for (const row of rows) {
    byId.set(row.id, row);
    visible.set(row.id, library.visible(row, nightlyStringsEnabled, capabilities) === true);
  }
  const favoriteRows = library.favorites(options);
  const recentRows = library.recents(options);
  const favoriteIds = new Set(favoriteRows.map(row => row.id));
  const descriptors = new Map();
  for (const row of rows) {
    if (!visible.get(row.id)) continue;
    const descriptor = { favorite: favoriteIds.has(row.id) };
    for (const field of FIELDS) if (row[field] !== undefined) descriptor[field] = row[field];
    if (row.kind === 'recipeSection') {
      const parent = byId.get(row.parentId);
      if (!parent || !visible.get(parent.id)) continue;
      descriptor.parentLabel = parent.label;
    }
    descriptors.set(row.id, descriptor);
  }
  const project = items => {
    const out = [];
    for (const item of items) {
      const descriptor = descriptors.get(item.id);
      if (descriptor) out.push(descriptor);
    }
    return out;
  };
  const all = project(rows);
  return {
    favorites: project(favoriteRows),
    recents: project(recentRows),
    examples: all.filter(descriptor => descriptor.kind === 'examplePack'),
    all
  };
};