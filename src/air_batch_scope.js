'use strict';

const crypto = require('crypto');

const MODES = Object.freeze(['current', 'marked', 'visible', 'group', 'range', 'work-set', 'all']);
function sourceFingerprint(text) { return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').toUpperCase(); }
function integer(value, label) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^[+-]?\d+$/.test(value.trim()))) {
    throw new Error(`${label} must be a whole number.`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${label} must be a whole number.`);
  return number;
}
function uniqueNumbers(values) { return [...new Set((values || []).map(value => integer(value, 'Action number')))]; }
function showMissing(numbers) { return numbers.slice(0, 10).join(', ') + (numbers.length > 10 ? ', …' : ''); }

function snapshot(text, actions = [], resource = '') {
  const entries = (actions || []).map((action, sourceOrder) => Object.freeze({ id: String(action.number), number: Number(action.number), sourceOrder: Number.isInteger(action.sourceOrder) ? action.sourceOrder : sourceOrder, group: String(action.category || 'Uncategorized') }));
  const counts = new Map(); for (const entry of entries) counts.set(entry.id, (counts.get(entry.id) || 0) + 1);
  let evidence;
  return Object.freeze({ resource: String(resource || ''), fingerprint: sourceFingerprint(text), entries: Object.freeze(entries),
    ambiguousIds: Object.freeze([...counts].filter(([, count]) => count > 1).map(([id]) => id)),
    evidenceFor(entry) {
      if (!evidence) {
        const parsed = require('./air_preview_model').parseAir(text), lines = String(text || '').split(/\r?\n/);
        evidence = new Map(parsed.map((action, index) => {
          const stop = (parsed[index + 1]?.line || lines.length + 1) - 1;
          const body = lines.slice(action.line - 1, stop).join('\n').trimEnd();
          return [action.number, { body, source: action.resolvedFrom }];
        }));
      }
      const action = evidence.get(entry.number);
      if (!action) return null;
      return sourceFingerprint(JSON.stringify([action.body, evidence.get(action.source)?.body || null]));
    } });
}

function numbersForRequest(scopeSnapshot, request = {}, workSets = []) {
  if (!scopeSnapshot?.fingerprint || !Array.isArray(scopeSnapshot.entries)) throw new Error('The AIR scope snapshot is invalid.');
  if (request.fingerprint && request.fingerprint !== scopeSnapshot.fingerprint) throw new Error('The AIR source changed after this scope was chosen. Reopen the scope and review it again.');
  const mode = String(request.mode || ''); if (!MODES.includes(mode)) throw new Error(`Unsupported AIR batch scope: ${mode || 'none'}.`);
  let numbers, workSet;
  if (mode === 'current') numbers = [integer(request.currentAction, 'Current action')];
  else if (mode === 'marked') numbers = request.markedActions || [];
  else if (mode === 'visible') numbers = request.visibleActions || [];
  else if (mode === 'group') numbers = scopeSnapshot.entries.filter(entry => entry.group === String(request.group)).map(entry => entry.number);
  else if (mode === 'range') { const first = integer(request.first, 'First action number'), last = integer(request.last, 'Last action number'); if (last < first) throw new Error('The action-number range must be ordered first-to-last.'); numbers = scopeSnapshot.entries.filter(entry => entry.number >= first && entry.number <= last).map(entry => entry.number); }
  else if (mode === 'work-set') {
    workSet = workSets.find(value => value.id === request.workSetId); if (!workSet) throw new Error('The selected AIR work set no longer exists.');
    if (workSet.fingerprint !== scopeSnapshot.fingerprint) throw new Error(`Work set “${workSet.name}” belongs to an older revision of this AIR. Recreate it before applying changes.`);
    numbers = workSet.entryIds || [];
  } else numbers = scopeSnapshot.entries.map(entry => entry.number);
  const available = new Set(scopeSnapshot.entries.map(entry => entry.number));
  const requested = new Set(uniqueNumbers(numbers));
  const missing = [...requested].filter(number => !available.has(number));
  if (missing.length) {
    const subject = workSet ? `Work set “${workSet.name}”` : 'The chosen AIR batch scope';
    throw new Error(`${subject} references actions that are no longer present: ${showMissing(missing)}. No partial subset was accepted.`);
  }
  numbers = [...available].filter(number => requested.has(number));
  if (!numbers.length) throw new Error('The chosen AIR batch scope contains no animations.');
  const chosenIds = numbers.map(String), ambiguous = chosenIds.filter(id => scopeSnapshot.ambiguousIds.includes(id));
  if (ambiguous.length) throw new Error(`The chosen scope contains duplicate AIR action identities (${[...new Set(ambiguous)].join(', ')}). Mutation is blocked until those action numbers are unique.`);
  return numbers;
}

function resolveScope(scopeSnapshot, request = {}, workSets = [], options = {}) {
  if (options.requireFingerprint && !request.fingerprint) {
    throw new Error('Refresh the exact AIR selection before applying this batch mutation.');
  }
  const numbers = numbersForRequest(scopeSnapshot, request, workSets), identities = numbers.map(String);
  const body = { schemaVersion: 1, assetKind: 'air-action', resource: scopeSnapshot.resource, sourceFingerprint: scopeSnapshot.fingerprint, mode: request.mode, identities, resolvedCount: identities.length };
  return Object.freeze({ ...body, resolutionHash: crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').toUpperCase(), numbers: Object.freeze(numbers) });
}

function createWorkSet(scopeSnapshot, name, numbers) {
  const cleanName = String(name || '').trim(); if (!cleanName || cleanName.length > 80) throw new Error('Work set name must contain 1–80 characters.');
  const selected = new Set(uniqueNumbers(numbers)), entries = scopeSnapshot.entries.filter(entry => selected.has(entry.number));
  const present = new Set(entries.map(entry => entry.number)), missing = [...selected].filter(number => !present.has(number));
  if (missing.length) throw new Error(`The work set references actions that are no longer present: ${showMissing(missing)}. Nothing was saved.`);
  const ambiguous = entries.filter(entry => scopeSnapshot.ambiguousIds.includes(entry.id)).map(entry => entry.id); if (ambiguous.length) throw new Error(`A work set cannot save ambiguous duplicate action identities: ${[...new Set(ambiguous)].join(', ')}.`);
  const entryIds = entries.map(entry => entry.id); if (!entryIds.length) throw new Error('Select at least one animation before saving a work set.');
  const id = crypto.createHash('sha256').update(scopeSnapshot.fingerprint).update('\0').update(cleanName.toLowerCase()).digest('hex').slice(0, 20);
  return Object.freeze({ version: 1, id, name: cleanName, fingerprint: scopeSnapshot.fingerprint,
    entryIds: Object.freeze(entryIds), entryEvidence: Object.freeze(entries.map(entry => scopeSnapshot.evidenceFor?.(entry) || null)) });
}

module.exports = { MODES, sourceFingerprint, snapshot, numbersForRequest, resolveScope, createWorkSet };
