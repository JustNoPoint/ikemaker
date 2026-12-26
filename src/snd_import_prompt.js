'use strict';

// The "Add sounds" prompt inside the SND Viewer. Dropped and chosen WAV files share it. The host works out every ID with
// snd_intake_model and answers with a view; the page only shows it. Nothing is written before the reviewed build.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const intake = require('./snd_intake_model');

const MESSAGE = 'sndImport', PREFERENCE = 'ikemaker.sndImport.v1';
let memento = null, remembered = {};
function usePreferences(store) { memento = store || null; remembered = memento?.get?.(PREFERENCE) || {}; }
function remember(settings) {
  const next = { detect: settings.detect, step: settings.step };
  if (remembered.detect === next.detect && remembered.step === next.step) return;
  remembered = next;
  Promise.resolve(memento?.update?.(PREFERENCE, next)).catch(() => {});
}

const REASONS = Object.freeze({
  'wav-format-not-supported-by-sndmaker': 'Not supported. Use 8- or 16-bit PCM, mono or stereo.',
  'wav-structure-invalid': 'This WAV is damaged or incomplete.',
  'magic-extension-mismatch': 'This is not a WAV file.',
  'unsupported-format-for-surface': 'This is not a WAV file.',
  'per-file-byte-limit-exceeded': 'This file is too large.',
  'aggregate-byte-limit-exceeded': 'The files are too large together. Add this one separately.',
  'item-count-limit-exceeded': 'Too many files at once. Add this one separately.'
});
const whole = value => { const text = String(value ?? '').trim(), number = Number(text); return /^\d+$/.test(text) && number <= intake.MAX_ID ? number : null; };

// post(message) reaches the page. finish(draft) runs the existing review and build and returns what it did, or null after
// Cancel there. closed() releases the temporary copies.
function createImport({ state, rejected = [], nameOf, formats, defaults, target, existing, current, post, finish, closed }) {
  const id = crypto.randomUUID(), records = state.candidate.records, byOrdinal = new Map(records.map(record => [record.sourceOrdinal, record]));
  const items = records.map(record => ({ ordinal: record.sourceOrdinal, name: nameOf(record.canonicalPath) }));
  const named = items.some(item => intake.filenameId(item.name).index !== undefined);
  let settings = { detect: named && remembered.detect !== false, fillRest: false, group: String(defaults.group), start: String(defaults.index), step: remembered.step === 10 ? 10 : 1 };
  let choices = {}, issue = '', open = true, busy = false, seq = 0;

  const proposal = () => {
    const group = whole(settings.group), start = whole(settings.start), picked = {};
    for (const [ordinal, choice] of Object.entries(choices)) {
      const row = {};
      if (choice.id) row.id = { group: whole(choice.id.group), index: whole(choice.id.index) };
      if (choice.skip) row.skip = true;
      if (choice.replace) row.replace = choice.replace;
      picked[ordinal] = row;
    }
    return intake.propose({ manifest: state.manifest, items, settings: { ...settings, group, start }, choices: picked });
  };
  const view = () => {
    const rows = proposal(), count = kind => rows.filter(row => row.state === kind).length;
    return { type: MESSAGE + 'View', id, seq, target: path.basename(target), targetPath: target, settings, issue, busy,
      settingsIssue: whole(settings.group) === null || whole(settings.start) === null ? 'Group and start index must be whole numbers from 0 to ' + intake.MAX_ID + '.' : '',
      ready: rows.filter(row => row.ready && row.action !== 'skip').length, skipped: count('skipped'), open: rows.filter(row => !row.ready).length,
      collisions: count('collision'), missing: count('missing'),
      rejected: rejected.map(item => ({ name: nameOf(item.originalPath), reason: REASONS[item.reasons?.[0]] || 'This file could not be read.' })),
      rows: rows.map(row => {
        const format = formats.get(byOrdinal.get(row.ordinal).canonicalPath);
        const typed = choices[row.ordinal]?.id;
        return { ...row, shown: typed || (Number.isSafeInteger(row.index) ? { group: String(row.group), index: String(row.index) } : null),
          format: format && { channels: format.channels, sampleRate: format.sampleRate, bitsPerSample: format.bitsPerSample, seconds: format.dataSize / (format.sampleRate * format.channels * format.bitsPerSample / 8) } };
      }) };
  };
  const send = () => open && post(view());
  const close = message => { if (!open) return; open = false; closed(); return post({ type: MESSAGE + 'Closed', id, message }); };
  const accept = message => {
    if (Number.isSafeInteger(message.seq)) seq = message.seq;
    const input = message.settings;
    if (input && typeof input === 'object') {
      settings = { detect: input.detect === true, fillRest: input.fillRest === true, group: String(input.group ?? '').slice(0, 20), start: String(input.start ?? '').slice(0, 20), step: Number(input.step) === 10 ? 10 : 1 };
      remember({ detect: named ? settings.detect : remembered.detect, step: settings.step });
    }
    if (message.choices && typeof message.choices === 'object') {
      choices = {};
      for (const item of items) {
        const given = message.choices[item.ordinal];
        if (!given || typeof given !== 'object') continue;
        choices[item.ordinal] = { ...(given.id && typeof given.id === 'object' ? { id: { group: String(given.id.group ?? '').slice(0, 20), index: String(given.id.index ?? '').slice(0, 20) } } : {}),
          ...(given.skip === true ? { skip: true } : {}), ...(typeof given.replace === 'string' ? { replace: given.replace.slice(0, 24) } : {}) };
      }
    }
  };
  const nextFree = only => {
    // One after another, so that every new number is taken into account for the next sound.
    for (const row of proposal()) {
      if (only === undefined ? row.state !== 'collision' : row.ordinal !== only) continue;
      if (!Number.isSafeInteger(row.index)) continue;
      const free = intake.freeIndex({ manifest: state.manifest, rows: proposal(), ordinal: row.ordinal });
      choices[row.ordinal] = { id: { group: String(row.group), index: String(free) } };
    }
  };
  const clip = bytes => { const { uri, peaks, durationSeconds, audioUnavailable } = require('./snd_audio_audition').clip(bytes) || {}; return { uri, peaks, seconds: durationSeconds, issue: audioUnavailable }; };
  const audio = message => {
    const record = byOrdinal.get(Number(message.ordinal));
    if (!record) return;
    const reply = { type: MESSAGE + 'Audio', id, ordinal: record.sourceOrdinal, existing: message.existing === true };
    try {
      if (message.existing) {
        const row = proposal().find(item => item.ordinal === record.sourceOrdinal), bytes = Number.isSafeInteger(row?.index) && existing(row.group, row.index);
        if (!bytes) throw Error('There is no sound with this ID to compare.');
        return post({ ...reply, identity: row.group + ',' + row.index, clip: clip(bytes) });
      }
      const bytes = fs.readFileSync(record.canonicalPath);
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== record.byteHash) throw Error('This WAV changed after it was added here. Cancel and add it again.');
      return post({ ...reply, clip: clip(bytes) });
    } catch (error) { return post({ ...reply, clip: { issue: error.message } }); }
  };
  async function handle(message) {
    if (!open || message?.id !== id) return;
    if (message.action === 'cancel') return close('Nothing was added.');
    if (message.action === 'audio') return audio(message);
    if (busy) return;
    issue = '';
    accept(message);
    try {
      if (message.action === 'nextFree') nextFree(message.ordinal === undefined ? undefined : Number(message.ordinal));
      if (message.action !== 'apply') return send();
      current();
      const rows = proposal();
      if (rows.some(row => !row.ready)) throw Error('Some sounds still need an ID or a choice.');
      if (rows.every(row => row.action === 'skip')) throw Error('Every sound is skipped. Nothing to add.');
      busy = true; await send();
      const done = await finish(intake.draftFromRows({ manifest: state.manifest, manifestPath: state.manifestPath, candidate: state.candidate, rows }));
      busy = false;
      if (done) return close(done);
      return send();
    } catch (error) { busy = false; issue = error.message; return send(); }
  }
  return { id, handle, show: send, close, get open() { return open; } };
}

// Runs in the page.
function installImport(vscode) {
  const M = 'sndImport', make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
  const dialog = make('dialog', { id: 'sndImport' }); dialog.setAttribute('aria-labelledby', 'sndImportTitle');
  const title = make('h2', { id: 'sndImportTitle' });
  const number = (id, text) => { const input = make('input', { id, type: 'text', inputMode: 'numeric', autocomplete: 'off' }); return [make('label', {}, text + ' ', input), input]; };
  const detect = make('input', { id: 'sndImportDetect', type: 'checkbox' }), detectLabel = make('label', { title: 'Reads names such as 5_0.wav, hit 10,3.wav or S20-1.wav' }, detect, ' Use group, index from filenames');
  const [groupLabel, group] = number('sndImportGroup', 'Group'), [startLabel, start] = number('sndImportStart', 'Start index');
  const step = make('select', { id: 'sndImportStep' }, make('option', { value: '1', textContent: '1' }), make('option', { value: '10', textContent: '10' })), stepLabel = make('label', {}, 'Step ', step);
  const button = (id, text) => make('button', { id, type: 'button', textContent: text });
  const fill = button('sndImportFill', 'Number the rest'), free = button('sndImportFree', 'Next free for all');
  fill.title = 'Number the sounds without an ID in their name from Group and Start index';
  const note = make('p', { id: 'sndImportNote' }); note.setAttribute('role', 'status');
  const list = make('ul', { id: 'sndImportRows' }); list.setAttribute('aria-label', 'Sounds to add');
  const cancel = button('sndImportCancel', 'Cancel'), apply = button('sndImportApply', 'Review and add…');
  dialog.append(make('header', {}, title), make('div', { className: 'sndImportNumbers' }, detectLabel, groupLabel, startLabel, stepLabel, fill, free), note, list, make('footer', {}, cancel, apply));
  document.body.append(dialog);

  const player = new Audio(); player.preload = 'auto';
  let view = null, settings = null, choices = {}, seq = 0, timer = 0, selected = null, clips = new Map(), playing = '', wanted = '', opener = null;
  const rows = new Map(), row = ordinal => view?.rows.find(item => item.ordinal === ordinal), send = (action, extra = {}) => vscode.postMessage({ type: M, id: view.id, action, ...extra });
  const change = (action = 'change', extra = {}) => { clearTimeout(timer); seq += 1; send(action, { seq, settings, choices, ...extra }); };
  const soon = () => { clearTimeout(timer); seq += 1; timer = setTimeout(() => change(), 120); };
  const time = seconds => seconds < 10 ? seconds.toFixed(2) + ' s' : Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  const facts = f => f ? time(f.seconds) + ' · ' + (f.sampleRate / 1000) + ' kHz · ' + f.bitsPerSample + '-bit ' + (f.channels === 2 ? 'stereo' : 'mono') : '';

  const stop = () => { wanted = ''; playing = ''; player.pause(); player.removeAttribute('src'); buttons(); draw(); };
  const key = existing => (existing ? 'old ' + (row(selected)?.group + ',' + row(selected)?.index) : 'new ' + selected);
  // Each row plays its own sound, and the sound its ID already holds where there is one.
  function buttons() {
    for (const [ordinal, entry] of rows) {
      const item = row(ordinal), mine = playing === 'new ' + ordinal, taken = item?.occupied, current = ordinal === selected && playing.startsWith('old');
      const face = mine ? 'stop' : 'play'; if (entry.play.dataset.face !== face) { entry.play.dataset.face = face; entry.play.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true" style="display:block;margin:auto;pointer-events:none"><path d="' + (mine ? 'M2 2h8v8H2z' : 'M3 1.5v9L10.5 6z') + '"/></svg>'; } entry.play.title = mine ? 'Stop' : 'Play'; entry.play.setAttribute('aria-label', (mine ? 'Stop ' : 'Play ') + (item?.name || ''));
      entry.old.hidden = !taken; set(entry.old, 'textContent', current ? '■ Current' : '▶ Current');
      if (taken) { entry.old.title = (current ? 'Stop' : 'Play') + ' the sound now at ' + item.group + ',' + item.index; entry.old.setAttribute('aria-label', entry.old.title); }
    }
  }
  // The row already states the format; only a sound that cannot be played adds a line to it.
  function draw() {
    for (const [ordinal, entry] of rows) { const issue = clips.get('new ' + ordinal)?.issue, text = issue || row(ordinal)?.note || ''; if (entry.text.textContent !== text) entry.text.textContent = text; }
  }
  function start_(name) {
    const clip = clips.get(name); wanted = '';
    if (!clip?.uri) { draw(); return; }
    playing = name; player.src = clip.uri;
    player.play().catch(() => { if (playing === name) { stop(); note.textContent = 'This sound could not be played.'; } });
    buttons();
  }
  function toggle(existing) {
    const name = key(existing), same = playing === name; stop();
    if (same || selected === null) return;
    if (clips.has(name)) return start_(name);
    wanted = name; send('audio', { ordinal: selected, existing });
  }
  player.addEventListener('ended', stop);
  function select(ordinal, focus) {
    if (!row(ordinal)) return;
    if (ordinal !== selected) {
      stop(); selected = ordinal;
      if (!clips.has('new ' + ordinal)) send('audio', { ordinal });
    }
    for (const [at, entry] of rows) { const on = at === ordinal; entry.item.tabIndex = on ? 0 : -1; entry.item.setAttribute('aria-current', String(on)); }
    if (focus) rows.get(ordinal).item.focus();
    buttons(); draw();
  }
  const near = (ordinal, by) => { const at = view.rows.findIndex(item => item.ordinal === ordinal); return view.rows[Math.max(0, Math.min(view.rows.length - 1, at + by))]?.ordinal; };

  function entryFor(ordinal) {
    if (rows.has(ordinal)) return rows.get(ordinal);
    const field = label => { const input = make('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off' }); input.dataset.field = label; return input; };
    const entry = { item: make('li'), name: make('span', { className: 'name' }), group: field('group'), index: field('index'), facts: make('span', { className: 'facts' }), state: make('span', { className: 'state' }), act: make('select'), play: make('button', { type: 'button', className: 'play' }), old: make('button', { type: 'button', className: 'old' }), text: make('span') };
    entry.state.append(entry.old, entry.text);
    entry.item.dataset.ordinal = ordinal;
    entry.item.append(entry.play, entry.name, make('span', { className: 'ids' }, entry.group, ',', entry.index), entry.act, entry.facts, entry.state);
    const typed = () => { const { skip, replace, ...rest } = choices[ordinal] || {}; choices[ordinal] = { ...rest, id: { group: entry.group.value, index: entry.index.value } }; soon(); };
    entry.group.oninput = entry.index.oninput = typed;
    entry.act.onchange = () => {
      const pick = entry.act.value, item = row(ordinal), { skip, replace, ...rest } = choices[ordinal] || {}; choices[ordinal] = rest;
      if (pick === 'free') return change('nextFree', { ordinal });
      if (pick === 'skip') choices[ordinal].skip = true;
      if (pick === 'replace') { choices[ordinal].replace = item.group + ',' + item.index; choices[ordinal].id = { group: String(item.group), index: String(item.index) }; }
      change();
    };
    entry.play.onclick = () => { select(ordinal); toggle(false); }; entry.old.onclick = () => { select(ordinal); toggle(true); };
    entry.item.addEventListener('focusin', () => select(ordinal));
    entry.item.addEventListener('mousedown', () => select(ordinal));
    entry.item.addEventListener('keydown', event => {
      const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8, Home: -1e6, End: 1e6 }[event.key], field = event.target.dataset.field;
      if (event.target === entry.act || event.ctrlKey || event.altKey || event.metaKey) return;
      if (by && !(field && /Home|End/.test(event.key))) { event.preventDefault(); const next = near(ordinal, by), target = rows.get(next); if (field) { select(next); target[field].focus(); target[field].select(); } else select(next, true); }
      else if (event.target === entry.item && (event.key === ' ' || event.key === 'Enter')) { event.preventDefault(); if (!event.repeat) toggle(false); }
    });
    list.append(entry.item); rows.set(ordinal, entry); return entry;
  }
  const set = (node, name, value) => { if (node[name] !== value) node[name] = value; };
  function render() {
    set(title, 'textContent', 'Add sounds to ' + view.target); title.title = view.targetPath;
    set(detect, 'checked', settings.detect); set(step, 'value', String(settings.step));
    for (const [input, value] of [[group, settings.group], [start, settings.start]]) if (document.activeElement !== input) set(input, 'value', value);
    fill.hidden = !(settings.detect && (view.missing || settings.fillRest)); fill.setAttribute('aria-pressed', String(settings.fillRest)); free.hidden = view.collisions < 2;
    for (const item of view.rows) {
      const entry = entryFor(item.ordinal);
      set(entry.name, 'textContent', item.name); entry.name.title = item.name; set(entry.facts, 'textContent', facts(item.format));
      for (const field of ['group', 'index']) { const input = entry[field]; if (document.activeElement !== input) set(input, 'value', item.shown?.[field] ?? ''); input.setAttribute('aria-label', (field === 'group' ? 'Group of ' : 'Index of ') + item.name); set(input, 'disabled', item.action === 'skip'); }
      const options = [item.ready && item.action === 'add' ? ['add', 'Add'] : item.ready ? null : ['', 'Choose…'], item.occupied ? ['replace', 'Replace ' + item.group + ',' + item.index] : null,
        ['collision', 'duplicate'].includes(item.state) || item.action === 'replace' ? ['free', 'Next free index'] : null, item.action === 'skip' ? ['add', 'Add'] : null, ['skip', 'Skip']].filter(Boolean);
      const shape = JSON.stringify(options); if (entry.shape !== shape) { entry.shape = shape; entry.act.replaceChildren(...options.map(([value, text]) => make('option', { value, textContent: text }))); }
      set(entry.act, 'value', item.ready ? item.action : ''); entry.act.setAttribute('aria-label', 'What to do with ' + item.name);
      entry.item.dataset.state = item.state;
    }
    const files = count => count + (count === 1 ? ' sound' : ' sounds');
    const parts = [view.issue || view.settingsIssue, files(view.ready) + ' ready' + (view.open ? ', ' + view.open + (view.open === 1 ? ' needs' : ' need') + ' a change' : '') + (view.skipped ? ', ' + view.skipped + ' skipped' : '') + '.',
      view.rejected.length ? 'Left out: ' + view.rejected.slice(0, 3).map(item => item.name + ' (' + item.reason + ')').join(' ') + (view.rejected.length > 3 ? ' and ' + (view.rejected.length - 3) + ' more.' : '') : ''];
    set(note, 'textContent', parts.filter(Boolean).join(' ')); note.title = view.rejected.map(item => item.name + ': ' + item.reason).join('\n'); note.dataset.issue = String(Boolean(view.issue || view.settingsIssue));
    set(apply, 'disabled', view.busy || Boolean(view.open) || !view.ready || Boolean(!settings.detect && view.settingsIssue)); set(cancel, 'disabled', view.busy);
    buttons(); draw();
  }
  function shut(message) {
    stop(); clearTimeout(timer); view = null; selected = null; clips = new Map(); rows.clear(); list.replaceChildren(); if (dialog.open) dialog.close();
    const status = document.getElementById('sndGestureStatus'); if (status) status.textContent = message || '';
    const back = opener?.isConnected && opener !== document.body ? opener : document.getElementById('sndGestureZone'); opener = null; back?.focus?.({ preventScroll: true });
  }
  const abandon = () => { if (view && !view.busy) { send('cancel'); stop(); } };
  cancel.onclick = abandon; dialog.addEventListener('cancel', event => { event.preventDefault(); abandon(); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  apply.onclick = () => { stop(); change('apply'); };
  detect.onchange = () => { settings.detect = detect.checked; change(); }; step.onchange = () => { settings.step = Number(step.value); change(); };
  group.oninput = () => { settings.group = group.value; soon(); }; start.oninput = () => { settings.start = start.value; soon(); };
  fill.onclick = () => { settings.fillRest = !settings.fillRest; change(); }; free.onclick = () => change('nextFree');
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }); addEventListener('pagehide', stop);
  addEventListener('message', event => {
    const message = event.data || {};
    if (message.type === M + 'View') {
      if (view && view.id === message.id && message.seq < seq) return;
      const fresh = view?.id !== message.id; if (fresh && view) shut('');
      view = message; settings = { ...message.settings };
      if (fresh) seq = message.seq; else if (message.seq < seq) return;
      choices = {}; for (const item of view.rows) { const kept = {}; if (item.from === 'typed') kept.id = { ...item.shown }; if (item.action === 'skip') kept.skip = true; if (item.action === 'replace') { kept.replace = item.group + ',' + item.index; } if (Object.keys(kept).length) choices[item.ordinal] = kept; }
      render();
      if (fresh) { opener = document.activeElement; document.getElementById('audio')?.pause(); if (!dialog.open) dialog.showModal(); list.scrollTop = 0; select((view.rows.find(item => !item.ready) || view.rows[0]).ordinal, true); }
    } else if (view && message.id === view.id && message.type === M + 'Audio') {
      const name = message.existing ? 'old ' + message.identity : 'new ' + message.ordinal; if (message.existing && message.clip.issue) { note.textContent = message.clip.issue; return; }
      clips.set(name, message.clip); if (clips.size > 24) for (const at of clips.keys()) { if (at !== name && at !== 'new ' + selected) { clips.delete(at); break; } }
      if (wanted === name) start_(name); draw();
    } else if (view && message.id === view.id && message.type === M + 'Closed') shut(message.message);
  });
}

const styles = () => `
#sndImport{box-sizing:border-box;width:min(860px,calc(100vw - 16px));height:min(620px,calc(100vh - 16px));min-height:min(300px,calc(100vh - 16px));max-height:calc(100vh - 16px);max-width:calc(100vw - 16px);padding:0;border:1px solid var(--vscode-focusBorder,#2f9bff);background:var(--vscode-editor-background,#1e1e1e);color:var(--vscode-foreground,#ccc);overflow:hidden;resize:both}
#sndImport[open]{display:flex;flex-direction:column}
#sndImport::backdrop{background:rgba(0,0,0,.45)}
#sndImport>*{flex:0 0 auto;margin:0;padding:6px 10px}
#sndImport header,#sndImport footer,#sndImport .sndImportNumbers{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
#sndImport h2{flex:1;margin:0;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sndImport input[type=text]{width:7ch;box-sizing:content-box;padding:2px 4px;background:var(--vscode-input-background,#333);color:var(--vscode-input-foreground,#ccc);border:1px solid var(--vscode-input-border,var(--vscode-panel-border,#777))}
#sndImport label{display:inline-flex;align-items:center;gap:4px;margin:0}
#sndImport button{white-space:nowrap}
#sndImport #sndImportNote{min-height:1.3em;max-height:2.6em;overflow:auto;padding-block:2px}
#sndImportNote[data-issue=true]{color:var(--vscode-errorForeground,#f48771)}
#sndImport #sndImportRows{flex:1 1 90px;min-height:60px;margin:0 10px;padding:0;overflow-y:auto;list-style:none;border:1px solid var(--vscode-panel-border,#777)}
#sndImportRows li{display:grid;grid-template-columns:28px minmax(90px,1.4fr) auto 150px minmax(0,1.1fr) minmax(0,1.3fr);align-items:center;gap:2px 8px;padding:3px 6px;border-bottom:1px solid var(--vscode-panel-border,#777);border-left:4px solid transparent}
#sndImportRows li[aria-current=true]{background:var(--vscode-list-inactiveSelectionBackground,#37373d);border-left-color:var(--vscode-focusBorder,#2f9bff)}
#sndImportRows li:focus-visible{outline:2px solid var(--vscode-focusBorder,#2f9bff);outline-offset:-2px}
#sndImportRows .name,#sndImportRows .facts{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sndImportRows .play{width:28px;min-height:24px;margin:0;padding:0}
#sndImportRows .old{margin:0 6px 0 0;padding:1px 6px}
#sndImportRows .ids{white-space:nowrap}
#sndImportRows .ids input{margin:0 2px}
#sndImportRows select{width:100%;min-width:0;margin:0}
#sndImportRows li:is([data-state=collision],[data-state=duplicate],[data-state=missing],[data-state=invalid]) .state{color:var(--vscode-errorForeground,#f48771)}
#sndImportRows li[data-state=skipped] :is(.name,.facts){opacity:.7}
#sndImport footer{justify-content:flex-end}
#sndImport [hidden]{display:none!important}
@media(max-width:640px){#sndImportRows li{grid-template-columns:28px minmax(0,1fr) auto minmax(0,130px)}#sndImportRows .facts{grid-column:2}#sndImportRows .state{grid-column:3/-1}}
@media(max-height:420px){#sndImport>*{padding-block:2px}}
`;
const clientScript = () => "(()=>{(" + installImport.toString() + ")(vscode)})();";

module.exports = { MESSAGE, usePreferences, createImport, styles, clientScript };
