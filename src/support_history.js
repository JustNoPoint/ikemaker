'use strict';

// New & Pending Support: what the coding checks found that this IKEMaker version cannot fully use yet. It is a dated log
// of the same discoveries the updater stores, not a catalog. Nothing here reaches completion, checks or insertion, and a
// record is never removed: once IKEMaker itself supports the name, the record is marked as supported and stays.
const knowledge = require('./coding_knowledge');

const names_ = require('./engine_names');

const KEY = 'ikemenZss.codingSupportLog.v1';
const KINDS = {
  controller: { label: 'State controller', found: 'New state controller', gaps: ['value checks', 'preview'], why: 'Value checks and previews are part of IKEMaker itself. A coding update adds only names, parameters and help.' },
  parameter: { label: 'Parameter', found: 'New parameter', gaps: ['value checks', 'preview'], why: 'Value checks and previews are part of IKEMaker itself. A coding update adds only names, parameters and help.' },
  trigger: { label: 'Trigger', found: 'New trigger', gaps: ['syntax coloring', 'value checks'], why: 'Coloring and value checks are part of IKEMaker itself. A coding update adds only names and help.' },
  lua: { label: 'Lua function', found: 'New Lua function', gaps: ['argument checks'], why: 'The Lua reference is part of IKEMaker itself, so a coding update cannot add this function.' },
  syntax: { label: 'ZSS syntax', found: 'New ZSS statement', gaps: ['syntax coloring', 'syntax checks', 'preview'], why: 'New syntax needs new reading and checking rules in IKEMaker itself.' },
  feature: { label: 'Engine feature', found: 'New engine feature', gaps: ['syntax coloring', 'value checks', 'preview'], why: 'This was announced by a source you configured. IKEMaker needs its own support and tests for it.' }
};
const SUGGESTIONS = ['completion', 'insertion', 'hover help'];
const lower = value => String(value || '').trim().toLowerCase();
const clip = (value, limit) => String(value || '').trim().slice(0, limit);
const recordId = (kind, name, parent = '') => [kind, ...parent ? [lower(parent)] : [], lower(name)].join(':');
const recordsOf = saved => saved && typeof saved === 'object' && saved.records && typeof saved.records === 'object' ? saved.records : {};
const note = (record, at, text) => { record.events = [...record.events || [], { at, text }]; };

// Merges what one check found. Entries that are missing this time are left exactly as they were.
function record(saved, { entries, builds = new Map(), label = commit => commit.slice(0, 7), at, revision = '' }) {
  const records = { ...recordsOf(saved) };
  const store = (id, next) => { if (JSON.stringify(next) !== JSON.stringify(records[id])) records[id] = next; };
  for (const entry of entries) {
    const id = recordId(entry.kind, entry.name, entry.parent), old = records[id];
    const next = old ? { ...old } : { id, kind: entry.kind, name: clip(entry.name, 200), ...entry.parent ? { parent: clip(entry.parent, 200) } : {}, ...entry.compilerName ? { compilerName: entry.compilerName } : {},
      foundAt: at, ...revision ? { revision } : {}, builds: {}, events: [{ at, text: 'Found online' }] };
    if (entry.about) next.about = clip(entry.about, 1600);
    if (/^https:\/\//i.test(entry.url || '')) next.url = entry.url;
    // weak: the page itself was not read this time, so a published example already saved is the better one.
    if (entry.reference?.text && !(entry.weak && next.reference)) next.reference = { title: entry.reference.title, text: clip(entry.reference.text, 4000), from: entry.reference.from };
    if (entry.documented !== undefined && entry.documented !== next.documented) {
      if (old && entry.documented) note(next, at, 'Documentation was published');
      next.documented = entry.documented;
    }
    if (entry.develop !== undefined && entry.develop !== next.develop) {
      if (old) note(next, at, entry.develop ? 'Added to IKEMEN’s development source' : 'No longer in IKEMEN’s development source');
      next.develop = entry.develop;
    }
    store(id, next);
  }
  for (const [id, old] of Object.entries(records)) {
    const next = { ...old, builds: { ...old.builds } };
    for (const [commit, build] of builds) {
      const has = knowledge.buildHas(build, old), before = old.builds?.[commit]?.has;
      if (has === before) continue;
      next.builds[commit] = { label: label(commit), has };
      if (has === 'yes') note(next, at, `Found in the source of ${label(commit)}`);
    }
    store(id, next);
  }
  return { version: 1, records };
}

// supported(record): this IKEMaker version itself knows the name. Going back to an older version opens the record again.
function reconcile(saved, { supported, version, at }) {
  const records = { ...recordsOf(saved) };
  for (const [id, old] of Object.entries(records)) {
    const now = Boolean(supported(old));
    if (now === Boolean(old.resolvedAt)) continue;
    const next = { ...old };
    if (now) { next.resolvedAt = at; next.resolvedIn = version; note(next, at, `Supported by IKEMaker ${version}`); }
    else { delete next.resolvedAt; delete next.resolvedIn; note(next, at, `Pending again in IKEMaker ${version}`); }
    records[id] = next;
  }
  return { version: 1, records };
}

const list = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

// What a page shows for the engine builds in use. offered(record, target): the editors suggest it for that build now.
function rows(saved, { targets = [], targetLabel = target => target.version, offered = () => false } = {}) {
  return Object.values(recordsOf(saved)).filter(old => KINDS[old.kind]).map(old => {
    const kind = KINDS[old.kind], builds = Object.values(old.builds || {});
    const checked = names_.evidence(old);
    const has = target => {
      const commit = knowledge.exactCommit(target);
      const observed = old.builds?.[commit]?.has;
      if (observed === 'yes' || observed === 'no') return observed;
      // A saved discovery may predate the bundled checks. Use only an exact
      // engine match and keep the original discovery history intact.
      const verified = checked && names_.checkedBuild(checked, target);
      return verified ? (verified.has ? 'yes' : 'no') : 'unknown';
    };
    const inUse = targets.some(target => has(target) === 'yes'), elsewhere = builds.filter(build => build.has === 'yes');
    // The builds IKEMaker ships names for answer at once; a build in use that was read itself answers for itself.
    const nowhere = Boolean(checked?.none && !old.develop && !elsewhere.length && !old.resolvedAt);
    const state = old.resolvedAt ? 'supported' : inUse ? 'limited' : elsewhere.length ? 'other' : 'unverified';
    const confirmed = elsewhere.length > 0 || old.develop === true, working = inUse && targets.some(target => offered(old, target));
    const stateText = { supported: `Supported by IKEMaker ${old.resolvedIn}`, limited: 'In your build, limited support',
      other: targets.some(target => has(target) === 'no') ? 'Not in your build' : targets.length ? 'Not confirmed for your build' : 'In a known engine build',
      unverified: checked?.kind === 'misspelled' ? 'Spelling mistake on the documentation page' : old.develop ? 'In development, not in a known build' : 'Unverified: not found in IKEMEN’s source' }[state];
    const names = new Set(targets.map(target => knowledge.exactCommit(target)));
    const where = [...targets.map(target => `${targetLabel(target)}: ${{ yes: 'has it', no: 'does not have it', unknown: 'not confirmed' }[has(target)]}`),
      ...Object.entries(old.builds || {}).filter(([commit, build]) => build.has === 'yes' && !names.has(commit)).map(([, build]) => `${build.label}: has it`)];
    if (old.develop !== undefined) where.push(`Development source: ${old.develop ? 'has it' : 'does not have it'}`);
    const missing = old.resolvedAt ? [] : [...working ? [] : SUGGESTIONS, ...kind.gaps];
    const waiting = !old.resolvedAt && inUse && !working && knowledge.suggestible(old);
    return {
      id: old.id, name: old.parent ? `${old.parent}: ${old.name}` : old.name, kind: kind.label, state, stateText, foundAt: old.foundAt, revision: old.revision ? old.revision.slice(0, 7) : '',
      changed: kind.found + (old.parent ? ` of ${old.parent}` : ''), about: old.about || '', where, missing: list(missing), works: working && !old.resolvedAt ? list(SUGGESTIONS) : '',
      checked: checked ? checked.builds.map(build => `${build.label}: ${build.has ? 'has it' : 'does not have it'}`) : [],
      form: { alias: 'Another name', pattern: 'Pattern', common: 'Shared parameter', misspelled: 'Spelling mistake' }[checked?.kind] || '', note: checked?.note || '',
      why: old.resolvedAt ? '' : nowhere ? [checked.kind === 'absent' ? checked.note : '', 'No checked engine build accepts it, so IKEMaker does not suggest it.'].filter(Boolean).join(' ') : [waiting ? 'Update coding knowledge to add completion, insertion and hover help.' : '',
        old.kind === 'trigger' && old.documented === false ? 'No documentation has been published for it, so there is no help to add.' : '', kind.why, `${waiting || working ? 'The rest' : 'This'} needs an IKEMaker update.`].filter(Boolean).join(' '),
      reference: confirmed && old.reference ? { ...old.reference, warning: state === 'other' ? `${stateText}. Do not use it there.` : state === 'unverified' ? 'No known engine build has this yet.' : 'For manual use. Test it in the game.' } : null,
      referenceNote: old.resolvedAt || confirmed && old.reference ? '' : confirmed ? 'No syntax has been published yet.' : 'No syntax is shown, because IKEMEN’s source does not confirm it.',
      link: Boolean(old.url), events: old.events || []
    };
  });
}

// The updater owns the stored log; the Update Center and every Text Viewer read it here.
let service = null;
const connect = value => { service = value; };
const shared = () => service;

module.exports = { connect, shared, KEY, KINDS, recordId, recordsOf, record, reconcile, rows };
