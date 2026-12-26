'use strict';

// Public-facing status labels; never leak raw discovery detail or paths.
const STATUS_LABEL = {
  current: 'Current',
  moved: 'Moved',
  stale: 'Stale',
  unlinked: 'Unlinked',
  changed: 'Changed',
  missing: 'Missing',
  mismatch: 'Mismatch'
};

// Actionable recovery hints for non-insertable discovery states.
const STATUS_REASON = {
  stale: 'Entry is stale; re-scan personal examples to refresh it.',
  unlinked: 'Example has no source link; relink it to a file to use its text.',
  changed: 'Source file changed; re-scan to capture the updated text.',
  missing: 'Source file is missing; restore the file or remove this entry.',
  mismatch: 'Source no longer matches the record; re-scan to relink it.'
};

const LANG_BY_EXT = { '.zss': 'zss', '.cns': 'ikemen-cns' };

function extensionOf(filename) {
  const dot = filename.lastIndexOf('.');
  return dot < 0 ? '' : filename.slice(dot).toLowerCase();
}

function str(value, fallback) {
  return typeof value === 'string' ? value : fallback;
}

exports.personalRows = function (examples, languageId) {
  if (!Array.isArray(examples)) return [];
  const rows = [];
  const counts = new Map();
  for (const row of examples) if (row) counts.set(row.id, (counts.get(row.id)||0)+1);
  for (const record of examples) {
    if (!record || typeof record !== 'object') continue;
    const id = record.id;
    if (typeof id !== 'string' || id === '' || counts.get(id)!==1) continue;

    const status = str(record.status, '');
    const filename = str(record.filename, '');
    const source = record.source;
    const linked = !!source && typeof source === 'object' &&
      filename !== '' && source.filename === filename;
    const lang = LANG_BY_EXT[extensionOf(filename)];

    let available = true;
    let reason = 'Ready to insert.';
    if (status !== 'current' && status !== 'moved') {
      available = false;
      reason = Object.hasOwn(STATUS_REASON,status) ? STATUS_REASON[status] :
        'Unsupported status; re-scan personal examples to refresh this entry.';
    } else if (!linked) {
      available = false;
      reason = 'Source link does not match the recorded file; re-scan to relink it.';
    } else if (!lang) {
      available = false;
      reason = 'Unsupported file type; only .zss and .cns examples can be inserted.';
    } else if (lang !== languageId) {
      available = false;
      reason = 'Example targets ' + lang + '; switch to that language to insert it.';
    } else if (typeof record.text !== 'string' || !record.text.trim()) {
      available = false;
      reason = 'No example text captured; re-scan to capture the block text.';
    }

    const section = {
      id: 'block:' + (linked ? source.fingerprint : id),
      label: Object.hasOwn(STATUS_LABEL,status) ? STATUS_LABEL[status] : 'Unavailable',
      available: available,
      reason: reason
    };
    if (available) section.text = record.text; // verbatim; never expanded or edited
    rows.push({
      id: 'personal:' + id,
      label: str(record.label, id),
      detail: str(record.kind, ''),
      source: str(record.sourceLabel, ''),
      sections: [section]
    });
  }
  return rows;
};