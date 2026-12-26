'use strict';

// Reusable PalNo authoring controls. The host owns the context (exact DEF, SFF, freshness, pending edits); the page only
// sends a PalNo and the wanted values, never a file to act on. Edits go through the reviewed transaction only.

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const { parseDef, sections, unquote } = require('./def_model');
const { resolveModel, describe } = require('./selectable_palette');
const { reviewSelectablePaletteAssignment, describeProposal, APPLY, actPathAllowed } = require('./selectable_palette_assignment');
const { parseSffBuffer, paletteRgba } = require('./sff_reader');

const MESSAGE = 'paletteAssignment';
const STATE = 'paletteAssignmentState';
// A host whose owner can change in place posts { type: REBIND, binding } with its new binding.
const REBIND = 'paletteAssignmentRebind';
const DRAFTS = 'Save or discard the pending SFF draft in this Viewer first.';
const SOURCES = { 'declared-internal': 'declared internal SFF palette', 'implicit-conventional': 'no palN line, conventional SFF lookup', act: 'declared ACT file' };

// What a host captures when it shows a DEF: its saved bytes and the one SFF it names.
function snapshotOwner(defPath) {
  const unavailable = 'Palette authoring needs a saved DEF that names exactly one existing SFF.';
  try {
    const exact = path.resolve(defPath), bytes = fs.readFileSync(exact);
    const files = sections(parseDef(bytes.toString('utf8'), exact), 'files');
    const lines = files.length === 1 ? files[0].entries.filter(item => item.normalized === 'sprite' || item.normalized === 'sff') : [];
    if (lines.length !== 1) return Object.freeze({ unavailable });
    const filename = path.resolve(path.dirname(exact), unquote(lines[0].value).trim().replace(/[\\/]/g, path.sep));
    if (!fs.statSync(filename).isFile()) return Object.freeze({ unavailable });
    return Object.freeze({ filename, owner: Object.freeze({ defPath: exact, defHash: hash(bytes) }), expectedArchiveHash: hash(fs.readFileSync(filename)) });
  } catch { return Object.freeze({ unavailable }); }
}

const exact = (value, keys) => Boolean(value) && typeof value === 'object' && Object.keys(value).sort().join() === [...keys].sort().join();

// The request the page may make. Anything else, including extra fields, is dropped.
function checkedMessage(message) {
  const base = ['type', 'binding', 'requestId', 'action', 'slot'];
  if (message?.type !== MESSAGE || !Number.isSafeInteger(message.requestId) || typeof message.slot !== 'number') return null;
  if (message.action === 'inspect') return exact(message, base) ? message : null;
  if (message.action === 'defaults') return exact(message, [...base, 'defaults']) && (message.defaults === null || Array.isArray(message.defaults)) ? message : null;
  if (message.action !== 'assign' || !exact(message, [...base, 'value'])) return null;
  const value = message.value;
  return value === null || (value?.kind === 'internal' && exact(value, ['kind', 'group', 'number'])) ||
    (value?.kind === 'act' && exact(value, ['kind', 'path'])) ? message : null;
}

function proofLines(model, context) {
  const lines = ['Character DEF: ' + context.owner.defPath, 'SFF (DEF [Files] sprite): ' + context.filename];
  if (model.engine) lines.push('Engine: Nightly ' + model.engine.commit);
  if (model.source) lines.push('Source: ' + SOURCES[model.source]);
  if (model.declarations.length > 1) lines.push('Declared lines: ' + model.declarations.join(' | '));
  if (model.requested) lines.push('Requested: SFF ' + model.requested.group + ',' + model.requested.number);
  if (model.candidates.length > 1) lines.push('Matching physical rows: ' + model.candidates.map(index => '#' + index).join(', '));
  if (model.physical) {
    lines.push('Physical palette row: #' + model.physical.index);
    if (model.physical.linkChain.length > 1) lines.push('Link chain: ' + model.physical.linkChain.map(index => '#' + index).join(' → '));
  }
  if (model.act) lines.push('ACT file: ' + (model.act.path || model.act.value) + (model.act.present ? ' (present)' : ' (missing)'));
  if (model.defaults) lines.push('pal.defaults: ' + (model.defaults.declared ? model.defaults.raw : 'not declared'));
  return lines;
}

// Engine pins whose ACT read order has been checked: Ikemen GO src/image.go readActPalette is identical in both.
const ACT_PREVIEW_PINS = ['5b9adce5436392b9625d1c139f2473ed761fa928', 'f39d863d725229e803cf52daa84a8250d4ac3700', ...require('./def_source_pin').DEF_SOURCE_PINS];

// An authored preview of the file the DEF names. Triplet i of the first 768 bytes is shown in slot 255 - i, slot 0 is
// transparent, and the Adobe trailer of a 772 byte file is ignored. Only a saved regular file inside the DEF folder.
function actColors(model, context, documents) {
  const none = swatchNote => ({ swatches: null, swatchNote });
  if (!ACT_PREVIEW_PINS.includes(model.engine.pin)) return none('ACT colors are not previewed for this engine build: its read order is not verified.');
  if (!actPathAllowed(model.act.value)) return none('No ACT preview: the file must be named by a plain path inside the Character DEF folder.');
  const folder = path.dirname(context.owner.defPath), filename = model.act.path;
  const same = value => path.resolve(String(value)).toLowerCase() === path.resolve(filename).toLowerCase();
  let bytes;
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile()) return none('No ACT preview: not a regular file.');
    const inside = path.relative(fs.realpathSync(folder), fs.realpathSync(filename));
    if (!inside || inside === '..' || inside.startsWith('..' + path.sep) || path.isAbsolute(inside))
      return none('No ACT preview: the file resolves outside the Character DEF folder.');
    if (documents.some(item => !item.isClosed && item.isDirty && same(item.fileName)))
      return none('No ACT preview: the ACT file has unsaved changes.');
    if (stat.size !== 768 && stat.size !== 772) return none('No ACT preview: the file is not 768 or 772 bytes.');
    bytes = fs.readFileSync(filename);
  } catch { return none('No ACT preview: the file cannot be read.'); }
  if (bytes.length !== 768 && bytes.length !== 772) return none('No ACT preview: the file is not 768 or 772 bytes.');
  const swatches = Array.from({ length: 256 }, (_, slot) => {
    const at = (255 - slot) * 3;
    return [bytes[at], bytes[at + 1], bytes[at + 2], slot ? 255 : 0];
  });
  return { swatches, swatchAlpha: true, swatchNote: 'Authored preview of the assigned ACT file, in the Nightly ' + model.engine.pin.slice(0, 7) + ' read order; slot 0 is transparent. Not an in-game result.' };
}

// Colors come from the resolved SFF palette in the archive the host captured, or from the assigned ACT file.
function colors(model, context, documents) {
  if (model.status !== 'resolved') return { swatches: null, swatchNote: '' };
  if (model.source === 'act') return actColors(model, context, documents);
  const buffer = fs.readFileSync(context.filename);
  if (hash(buffer) !== context.expectedArchiveHash) return { swatches: null, swatchNote: '' };
  return { swatches: paletteRgba(parseSffBuffer(buffer, context.filename), model.physical.index).slice(0, 256), swatchNote: 'Colors stored in this SFF palette.' };
}

// getContext() is synchronous and returns { unavailable } or { filename, owner, expectedArchiveHash, archiveDirty }.
// view is a plain object the host keeps across re-renders: { slot, open, notice }. checkDrafts, when given, resolves false
// while the host surface holds unsubmitted work; it is asked before the review and again after it is accepted.
function createPaletteAssignmentHost({ vscode, post, getBinding, getContext, view = {}, checkDrafts }) {
  function inspect(message, notice) {
    const state = { type: STATE, binding: message.binding, requestId: message.requestId, slot: message.slot,
      summary: '', lines: [], swatches: null, swatchNote: '', canEdit: false, blocked: '', notice: notice || '' };
    try {
      const context = getContext();
      if (context.unavailable) return Object.assign(state, { blocked: context.unavailable });
      const documents = [...(vscode.workspace.textDocuments || [])];
      const model = resolveModel({ ...context, documents, slot: message.slot });
      state.summary = describe(model);
      state.lines = proofLines(model, context);
      Object.assign(state, colors(model, context, documents));
      if (context.archiveDirty) state.blocked = 'The SFF has pending edits. Save or revert them first.';
      else if (model.status === 'refused' || model.reason === 'files-unresolved' || model.reason === 'assignment-duplicate') state.blocked = state.summary;
      state.canEdit = !state.blocked;
    } catch {
      state.blocked = 'Palette data is unavailable. Verify the exact DEF and archive, then Refresh.';
    }
    return state;
  }

  async function handle(raw) {
    const message = checkedMessage(raw);
    if (!message || message.binding !== getBinding()) return false;
    view.slot = message.slot; view.open = true;
    if (message.action === 'inspect') { await post(inspect(message)); return true; }
    const before = inspect(message);
    if (!before.canEdit) { await post({ ...before, notice: before.blocked }); return false; }
    const filename = getContext().filename;
    // Live on every call: a new binding, another SFF or an unavailable host answers with no owner.
    const current = () => {
      const context = message.binding === getBinding() ? getContext() : null;
      return context && !context.unavailable && context.filename === filename ? context : null;
    };
    const change = message.action === 'defaults' ? { defaults: message.defaults } : { assignment: { slot: message.slot, value: message.value } };
    let notice, applied = false, drafted = false;
    const clean = async () => { const ok = !checkDrafts || await checkDrafts() === true; drafted = !ok; return ok; };
    const confirm = checkDrafts && (async proposal => await vscode.window.showWarningMessage('Review the palette assignment change for ' +
      path.basename(proposal.defPath), { modal: true, detail: describeProposal(proposal) }, APPLY) === APPLY && clean());
    try {
      if (!await clean()) {
        if (message.binding === getBinding()) await post(inspect(message, DRAFTS));
        return false;
      }
      const result = await reviewSelectablePaletteAssignment(vscode, { filename, getContext: current, change, confirm });
      applied = result.status === 'applied';
      notice = applied ? 'Applied to the open DEF; this review did not save it. Save it (unless Auto Save has), then Refresh.' :
        drafted ? DRAFTS : 'Cancelled. Nothing changed.';
    } catch (error) { notice = 'Not applied: ' + error.message; }
    view.notice = applied ? notice : '';
    if (message.binding !== getBinding()) return applied;
    await post({ ...inspect(message, notice), applied });
    return applied;
  }

  return { handle };
}

function style() {
  return '.pa{margin-top:10px}.pa fieldset{border:1px solid var(--vscode-panel-border);margin:8px 0;display:flex;flex-wrap:wrap;gap:6px;align-items:center}' +
    '.pa input[type=number]{width:8ch}.pa fieldset{min-width:0;padding-inline:4px}.pa select,.pa input,.pa button,.pa label{max-width:100%;box-sizing:border-box;white-space:normal}.pa ul,.pa p{overflow-wrap:anywhere}.pa p:empty,.pa ul:empty{display:none}' +
    '.pa-swatches{display:grid;grid-template-columns:repeat(16,minmax(0,12px));gap:1px}.pa-swatches i{height:12px;outline:1px solid var(--vscode-panel-border)}' +
    '.pa [hidden]{display:none!important}';
}

// embedded: inside an existing accordion that already has a PalNo field, a lookup button and its own result line.
function markup(view = {}, { embedded = false } = {}) {
  const slot = Number.isInteger(view.slot) && view.slot >= 1 && view.slot <= 65535 ? view.slot : 1;
  const notice = String(view.notice || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const head = embedded ? '<div id="paletteAssignment" class="pa"><p id="pa-status" hidden></p>' :
    `<details id="paletteAssignment" class="pa"${view.open ? ' open' : ''}><summary>PalNo palette assignment</summary>` +
    `<div><label>PalNo <input id="pa-slot" type="number" min="1" max="65535" step="1" value="${slot}"></label> <button type="button" id="pa-inspect">Inspect</button></div>` +
    '<p id="pa-status" role="status" aria-live="polite"></p>';
  return head + `<p id="pa-blocked"></p><p id="pa-notice" role="status" aria-live="polite">${notice}</p><ul id="pa-proof"></ul>` +
    '<div id="pa-swatches" class="pa-swatches" role="img" hidden></div><p id="pa-swatch-note"></p>' +
    '<fieldset><legend>Assignment for this PalNo</legend><label>Source <select id="pa-kind"><option value="internal">SFF palette</option><option value="act">ACT file in the DEF folder</option></select></label>' +
    '<label class="pa-internal">Group <input id="pa-group" type="number" min="0" max="65535" step="1" value="1"></label>' +
    '<label class="pa-internal">Number <input id="pa-number" type="number" min="0" max="65535" step="1" value="1"></label>' +
    '<label class="pa-act" hidden>ACT path <input id="pa-path" type="text" placeholder="pals/name.act"></label>' +
    '<button type="button" id="pa-apply" disabled>Review change…</button><button type="button" id="pa-remove" disabled>Review removal…</button></fieldset>' +
    '<fieldset><legend>pal.defaults (declared list)</legend><label>PalNo list <input id="pa-list" type="text" placeholder="1,2"></label>' +
    '<button type="button" id="pa-list-apply" disabled>Review defaults…</button><button type="button" id="pa-list-remove" disabled>Review removing defaults…</button></fieldset>' +
    (embedded ? '</div>' : '</details>');
}

// Runs in the page.
function mount(host, api, binding, messageType, stateType, rebindType) {
  if (!host) return;
  // Embedded, the surrounding accordion supplies the PalNo field and lookup button and is what opens.
  const embedded = host.tagName !== 'DETAILS', outer = embedded ? host.closest('details') : host;
  const shared = { slot: embedded && outer.querySelector('.actions input'), inspect: embedded && outer.querySelector('.actions button') };
  const $ = id => shared[id] || host.querySelector('#pa-' + id);
  const edits = ['apply', 'remove', 'list-apply', 'list-remove'].map($);
  let requestId = 0, canEdit = false, waiting = false;
  const lock = () => { edits.forEach(button => { button.disabled = waiting || !canEdit; }); $('slot').disabled = $('inspect').disabled = waiting; };
  const clear = () => {
    requestId++; canEdit = false; waiting = false;
    for (const id of ['status', 'blocked', 'notice', 'proof', 'swatches', 'swatch-note']) $(id).textContent = '';
    $('swatches').hidden = true; lock();
  };
  const send = (action, extra) => {
    if (!$('slot').validity.valid || !Number.isInteger($('slot').valueAsNumber)) { $('notice').textContent = 'Enter a PalNo from 1 to 65535.'; return; }
    requestId++; waiting = action !== 'inspect'; lock();
    api.postMessage({ type: messageType, binding, requestId, action, slot: $('slot').valueAsNumber, ...extra });
  };
  const assign = () => {
    if (edits[0].disabled) return;
    if ($('kind').value === 'act') return send('assign', { value: { kind: 'act', path: $('path').value } });
    if (![$('group'), $('number')].every(input => input.validity.valid && Number.isInteger(input.valueAsNumber))) { $('notice').textContent = 'Enter whole numbers for group and number.'; return; }
    send('assign', { value: { kind: 'internal', group: $('group').valueAsNumber, number: $('number').valueAsNumber } });
  };
  const defaults = () => {
    if (edits[2].disabled) return;
    const text = $('list').value.trim();
    if (!/^\d+(\s*,\s*\d+)*$/.test(text)) { $('notice').textContent = 'Enter PalNo values separated by commas.'; return; }
    send('defaults', { defaults: text.split(',').map(Number) });
  };
  $('inspect').addEventListener('click', () => { clear(); send('inspect'); });
  $('slot').addEventListener('input', clear);
  $('apply').onclick = assign;
  $('remove').onclick = () => send('assign', { value: null });
  $('list-apply').onclick = defaults;
  $('list-remove').onclick = () => send('defaults', { defaults: null });
  $('kind').onchange = () => {
    const act = $('kind').value === 'act';
    host.querySelectorAll('.pa-act').forEach(node => { node.hidden = !act; });
    host.querySelectorAll('.pa-internal').forEach(node => { node.hidden = act; });
  };
  const enter = (ids, action) => ids.forEach(id => { $(id).addEventListener('keydown', event => { if (event.key !== 'Enter') return; event.preventDefault(); action(); }); });
  enter(['slot'], () => { clear(); send('inspect'); });
  enter(['group', 'number', 'path'], assign);
  enter(['list'], defaults);
  outer.addEventListener('toggle', () => { if (outer.open && !$('status').textContent) send('inspect'); });
  addEventListener('message', event => {
    const data = event.data;
    if (rebindType && data?.type === rebindType && data.binding !== binding) {
      // Another owner: drop the old proof and typed values, and ignore replies to earlier requests.
      binding = data.binding; clear();
      for (const id of ['group', 'number', 'path', 'list']) $(id).value = $(id).defaultValue;
      $('kind').selectedIndex = 0; $('kind').onchange();
      if (outer.open) send('inspect');
      return;
    }
    if (data?.type !== stateType || data.binding !== binding || data.requestId !== requestId) return;
    waiting = false; canEdit = data.canEdit === true;
    $('status').textContent = data.summary;
    // Don't repeat what the line above already says; embedded, that line is the accordion's lookup answer.
    const said = embedded ? outer.querySelector(':scope > p').textContent.endsWith(data.blocked) : data.blocked === data.summary;
    $('blocked').textContent = data.blocked && !said ? data.blocked : '';
    // The accordion's own lookup answer described the DEF before this change.
    if (embedded && data.applied) outer.querySelector(':scope > p').textContent = '';
    if (data.notice) $('notice').textContent = data.notice;
    // A refusal arrives as both the blocked reason and the notice: keep the announced one.
    if (data.notice && data.notice === data.blocked) $('blocked').textContent = '';
    $('proof').replaceChildren(...data.lines.map(line => Object.assign(document.createElement('li'), { textContent: line })));
    $('swatches').replaceChildren(...(data.swatches || []).map(([r, g, b, a], slot) => {
      const cell = document.createElement('i');
      // SFF palettes are drawn opaque; only an ACT preview carries a meaningful alpha.
      const clear = data.swatchAlpha === true && a === 0;
      cell.style.backgroundColor = clear ? 'rgba(' + r + ',' + g + ',' + b + ',0)' : 'rgb(' + r + ',' + g + ',' + b + ')';
      if (clear) cell.title = 'Slot ' + slot + ': transparent';
      return cell;
    }));
    $('swatches').hidden = !data.swatches;
    $('swatches').setAttribute('aria-label', (data.swatches?.length || 0) + ' palette colors for PalNo ' + data.slot);
    $('swatch-note').textContent = data.swatchNote;
    lock();
  });
  if (outer.open) send('inspect');
}

// Script to run after markup() in a page that already has `vscode`.
function client(binding, { rebind = false } = {}) {
  // A string is a page expression for the binding, such as a field of the page's model.
  return `(${mount.toString()})(document.getElementById('paletteAssignment'),vscode,${typeof binding === 'string' ? binding : Number(binding)},${JSON.stringify(MESSAGE)},${JSON.stringify(STATE)}${rebind ? ',' + JSON.stringify(REBIND) : ''});`;
}

module.exports = { MESSAGE, STATE, REBIND, snapshotOwner, checkedMessage, createPaletteAssignmentHost, markup, style, client };
