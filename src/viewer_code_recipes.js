'use strict';
const catalog = require('./authoring_catalog');
const { entryAvailable } = require('./catalog_capability_filter');
const { structureById } = require('./zss_structures');
const { expand } = require('./viewer_snippet');

function pickSnippet(section, languageId) {
  if (languageId === 'ikemen-cns') return section.cnsSnippet;
  if (languageId === 'zss') return section.snippet || structureById(section.structureId)?.snippet;
  return undefined;
}

function sectionEntry(section, capabilities, languageId) {
  const base = {
    id: String(section.id ?? ''),
    label: String(section.label ?? ''),
    detail: String(section.detail ?? ''),
    text: '',
    available: false,
    reason: ''
  };
  if (section.referenceOnly) return { ...base, reason: 'reference only' };
  if (section.nightlyString && !capabilities.nightlyStringsEnabled) return { ...base, reason: 'nightly strings disabled' };
  if (!entryAvailable(section, capabilities)) return { ...base, reason: 'capability unavailable' };
  if (languageId !== 'ikemen-cns' && languageId !== 'zss') return { ...base, reason: 'Unavailable in this file language.' };
  const types = section.allowedFileTypes;
  if (Array.isArray(types) && types.length > 0 && !types.includes(languageId)) return { ...base, reason: 'Unavailable in this file language.' };
  const snippet = pickSnippet(section, languageId);
  if (typeof snippet !== 'string' || snippet.length === 0) return { ...base, reason: languageId === 'ikemen-cns' ? 'No CNS template.' : 'No ZSS template.' };
  const rendered = expand(snippet);
  return { ...base, text: String(rendered && rendered.text != null ? rendered.text : ''), available: true };
}

exports.browse = function browse(capabilities, languageId) {
  const recipes = catalog.recipes({ nightlyStringsEnabled: capabilities.nightlyStringsEnabled, capabilities });
  const items = catalog.allItems();
  return recipes.map((recipe) => ({
    id: String(recipe.id ?? ''),
    label: String(recipe.label ?? ''),
    detail: String(recipe.detail ?? ''),
    source: String(recipe.source ?? 'authoring_catalog'),
    sections: items
      .filter((item) => item.kind === 'recipeSection' && item.parentId === recipe.id)
      .map((section) => sectionEntry(section, capabilities, languageId))
  }));
};
