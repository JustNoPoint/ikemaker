'use strict';

const { CATEGORY_LABELS, searchSymbols, stringFlowRoles } = require('./project_symbol_catalog');

const {describe} = require('./viewer_code_contracts');
const PAGE_SIZE = 60;
const MAX_QUERY_LENGTH = 256;

// Collapse whitespace so detail text stays compact and single-line.
function compact(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

// Defensive basename: never surface a full path in a row.
function basename(file) {
  const text = file === null || file === undefined ? '' : String(file);
  const segments = text.split(/[\\/]/).filter(Boolean);
  return segments.length > 0 ? segments[segments.length - 1] : '';
}

function buildDetail(item, site, flowText) {
  const parts = [];
  const owner = compact([site.ownerKind, site.ownerName].filter(Boolean).join(' '));
  if (owner) parts.push(owner);
  const signature = compact(site.displaySignature || site.signature || item.signatures?.[0]);
  if (signature) parts.push(signature);
  if (flowText) parts.push('strings: ' + flowText);
  return parts.join(' · ');
}

exports.page = function page(model, capabilities, requestOptions, siteKey) {
  const { query = '', category = '', offset = 0 } = requestOptions || {};

  if (typeof query !== 'string' || query.length > MAX_QUERY_LENGTH) {
    throw new TypeError('query must be a string of at most ' + MAX_QUERY_LENGTH + ' characters');
  }
  if (typeof category !== 'string') {
    throw new TypeError('category must be a string');
  }
  if (category !== '' && !Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, category)) {
    throw new Error('unsupported category: ' + category);
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new RangeError('offset must be a safe integer >= 0');
  }
  if (typeof siteKey !== 'function') {
    throw new TypeError('siteKey must be a function');
  }

  const caps = capabilities || {};
  const options = {
    nightlyStringsEnabled: caps.nightlyStringsEnabled === true,
    enabledCapabilities: caps.enabledCapabilities || [],
  };

  const groups = Object.keys(CATEGORY_LABELS).map((id) => ({ id, label: CATEGORY_LABELS[id] }));

  const roles = new Set();
  const filter = options.nightlyStringsEnabled && requestOptions?.flow;
  const items = searchSymbols(model, query, {}, options);
  const rows = [];
  let total = 0;

  // Stream items -> sites in catalog order. Count every matching site for
  // `total`, but materialize rows (and call siteKey) only inside the page
  // window, so the full flattened usage list is never allocated.
  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue;
    if (category !== '' && item.category !== category) continue;

    const sites = Array.isArray(item.sites) ? item.sites : [];
    const tags = options.nightlyStringsEnabled ? stringFlowRoles(item,options) : [];
    for(const tag of tags) roles.add(tag);
    if (filter && !(filter==='*' ? tags.length : tags.includes(filter))) continue;
    const flowText = tags.join(', ');
    let contract;

    for (const site of sites) {
      if (!site) continue;
      const index = total;
      total += 1;
      if (index < offset || rows.length >= PAGE_SIZE) continue;

      // One disclosure per symbol per page, even if the first usage was on a previous page.
      rows.push({
        contract: contract === undefined ? (contract=describe(item, options)) : undefined,
        name: item.name,
        category: item.category,
        detail: buildDetail(item, site, flowText),
        file: basename(site.file),
        line: site.line,
        role: site.role,
        key: siteKey(site),
      });
    }
  }

  return { total, offset, groups, rows, roles:[...roles], strings:options.nightlyStringsEnabled };
};