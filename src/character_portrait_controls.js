'use strict';

// Portrait authoring controls and resource jumps for a DEF surface. The host owns the context (exact DEF, SFF, AIR, language, freshness);
// the page only sends a role, a field and the wanted value, never a file to act on. Edits go through the reviewed
// portrait transaction only; jumps only read and go through the SFF and AIR Viewers' own entry points.

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const { parseSffBuffer } = require('./sff_reader');
const { parseAir } = require('./air_preview_model');
const { readOwner, identity } = require('./viewer_character_owner_choice');
const { engineTargetFor } = require('./selectable_palette');
const { gameRoot } = require('./character_context');
const { readConfiguredLanguage } = require('./pushbox_authoring');
const { snapshotOwner } = require('./palette_assignment_controls');
const { PORTRAIT_ROLES, buildPortraitCatalog } = require('./character_portrait_catalog');
const { reviewCharacterPortraitEdit } = require('./character_portrait_edit');

const MESSAGE = 'portraitEdit';
const picture = require('./character_portrait_preview');
const STATE = 'portraitEditState';
const SCALE = 'portraitscale';
const FIELDS = ['anim', 'spr', 'offset', 'scale'];
const DUPLICATE = 'An earlier section already fills this slot.';
const GROUPS = { select: 'Select screen', vs: 'VS screen', victory: 'Victory screen', hiscore: 'Hiscore', lifebar: 'Lifebar' };
const NEW_SECTION = { select: 'Select Screen', vs: 'VS Screen', victory: 'Victory Screen', hiscore: 'Hiscore Info', lifebar: 'Lifebar', info: 'Info' };
const LABELS = { anim: ['Animation'], spr: ['Group', 'Number'], offset: ['X', 'Y'], scale: ['X', 'Y'], portraitscale: ['Scale'] };
const TARGETS = { spr: 'sprite', anim: 'anim' };
const STABLE_NOTE = 'Stable 1.0.0 has no portrait overrides; only portraitscale can be changed.';

// What a host captures when it shows a DEF: the saved DEF, the SFF it names and the AIR it names, by hash.
function snapshotPortraitOwner(defPath) {
  const base = snapshotOwner(defPath);
  const unavailable = 'Portrait authoring needs a saved DEF that names exactly one existing SFF.';
  if (base.unavailable) return Object.freeze({ unavailable });
  try {
    const owner = readOwner(base.filename, 'sff', base.owner.defPath);
    if (!owner) return Object.freeze({ unavailable });
    return Object.freeze({ ...base, airPath: owner.airPath, expectedAirHash: owner.airPath ? hash(fs.readFileSync(owner.airPath)) : '' });
  } catch { return Object.freeze({ unavailable }); }
}

// The engine's saved language setting, or '' when this folder does not say.
function engineLanguage(defPath) {
  const root = gameRoot(defPath);
  if (!root) return { language: '', source: '' };
  for (const relative of ['save/config.ini', 'resources/defaultConfig.ini']) {
    try {
      const value = readConfiguredLanguage(fs.readFileSync(path.join(root, relative), 'utf8').replace(/^\uFEFF/, ''));
      if (value) return /^[A-Za-z]{2}(-[A-Za-z]+)?$/.test(value) ? { language: value, source: relative } : { language: '', source: '' };
    } catch { /* The next file may say. */ }
  }
  return { language: '', source: '' };
}

const exact = (value, keys) => Boolean(value) && typeof value === 'object' && Object.keys(value).sort().join() === [...keys].sort().join();
const numbers = value => Number.isFinite(value) || Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

// The request the page may make. Anything else, including extra fields, is dropped. Ranges are the transaction's job.
function checkedMessage(message) {
  const base = ['type', 'binding', 'requestId', 'action', 'role'];
  if (message?.type !== MESSAGE || !Number.isSafeInteger(message.requestId)) return null;
  if (message.role !== SCALE && !PORTRAIT_ROLES.some(item => item.role === message.role)) return null;
  if (message.action === 'inspect') return exact(message, base) ? message : null;
  if (message.action === 'open')
    return exact(message, [...base, 'target']) && message.role !== SCALE && Object.values(TARGETS).includes(message.target) ? message : null;
  if (message.action !== 'review' || !exact(message, [...base, 'field', 'value'])) return null;
  if (message.role === SCALE ? message.field !== SCALE : !FIELDS.includes(message.field)) return null;
  return message.value === null || numbers(message.value) ? message : null;
}

const shown = value => Array.isArray(value) ? value.join(',') : String(value);

function fieldStatus(item) {
  if (item.status === 'absent') return 'Not declared; the screenpack or fight screen default applies.';
  const at = ' Written: "' + item.raw + '" (line ' + item.line + ').';
  if (item.warnings.includes('repeated-key')) return 'Declared more than once; the first line counts. Fix it in the DEF editor first.' + at;
  if (item.warnings.includes('no-equals')) return 'The line has no "=". Fix it in the DEF editor first.' + at;
  if (item.warnings.includes('extra-values')) return 'Has extra values the engine ignores; rewriting would lose them.' + at;
  if (item.warnings.includes('signed-negative-exponent')) return 'The engine misreads a signed number with a negative exponent. Fix it in the DEF editor first.' + at;
  if (item.status === 'valid' || item.status === 'declared') return 'Declared: ' + shown(item.value) + ' (line ' + item.line + ').';
  return (item.reason || 'Not usable (' + item.status + ').') + at;
}

// Current assignments across every role, including what is ignored, so nothing is hidden behind the selector.
function overview(catalog) {
  const lines = [];
  const scale = catalog.portraitScale;
  lines.push('portraitscale: ' + (scale.raw === null ? 'not declared (1)' : '"' + scale.raw + '" (line ' + scale.line + (scale.editSafe ? '' : ', ' + scale.status + ', needs attention') + ')'));
  for (const entry of catalog.roles) {
    const parts = FIELDS.filter(field => entry.fields[field].status !== 'absent').map(field => {
      const item = entry.fields[field];
      const usable = item.status === 'valid' && !item.warnings.length;
      return field + ' ' + (usable ? shown(item.value) : '"' + item.raw + '" (' + [item.status === 'valid' ? '' : item.status, ...item.warnings].filter(Boolean).join(', ') + ')');
    });
    lines.push(entry.role + ' · [' + entry.section + '] line ' + entry.sectionLine + ': ' + parts.join('; '));
  }
  for (const family of catalog.families) for (const item of family.ignoredSections) lines.push('[' + item.name + '] line ' + item.line + ' is not used: ' + item.reason);
  for (const item of catalog.unrecognized) lines.push(item.key + ' · [' + item.section + '] line ' + item.line + ': ' + item.reason);
  return lines;
}

// getContext() is synchronous and returns { unavailable } or
// { filename, owner, expectedArchiveHash, archiveDirty, airPath, expectedAirHash, airDirty, language, languageSource }.
// view is a plain object the host keeps across re-renders: { role, open, notice }.
function createPortraitHost({ vscode, post, getBinding, getContext, view = {}, openers = viewerOpeners(vscode) }) {
  // targets receives the exact resource each jump would open; it never leaves the host.
  function inspect(message, notice, targets = {}) {
    const state = { type: STATE, binding: message.binding, requestId: message.requestId, role: message.role,
      summary: '', lines: [], overview: [], guidance: [], fields: [], canEdit: false, blocked: '', notice: notice || '' };
    try {
      const context = getContext();
      if (context.unavailable) return Object.assign(state, { blocked: context.unavailable });
      const defPath = context.owner.defPath, documents = [...(vscode.workspace.textDocuments || [])];
      const open = filename => documents.find(item => !item.isClosed && identity(item.fileName) === identity(filename));
      const bytes = fs.readFileSync(defPath), buffer = fs.readFileSync(context.filename);
      const air = context.airPath ? fs.readFileSync(context.airPath) : null;
      const defBlocked = open(defPath)?.isDirty ? 'The DEF has unsaved edits. Save it, then Refresh.' :
        hash(bytes) !== context.owner.defHash ? 'The DEF changed on disk. Refresh first.' : '';
      const sffBlocked = context.archiveDirty || open(context.filename)?.isDirty ? 'The SFF has pending edits. Save or revert them first.' :
        hash(buffer) !== context.expectedArchiveHash ? 'The SFF changed on disk. Refresh first.' : '';
      const airBlocked = air && (context.airDirty || open(context.airPath)?.isDirty) ? 'The AIR has unsaved edits. Save it first.' :
        air && hash(air) !== context.expectedAirHash ? 'The AIR changed on disk. Refresh first.' : '';
      const blocked = defBlocked || sffBlocked || airBlocked;
      const text = open(defPath)?.getText() ?? bytes.toString('utf8').replace(/^\uFEFF/, '');
      const catalog = buildPortraitCatalog(text, { filename: defPath, engineTarget: engineTargetFor(defPath), language: context.language });
      const definition = PORTRAIT_ROLES.find(item => item.role === message.role);
      const family = definition && catalog.families.find(item => item.family === definition.family);
      const picked = definition ? family : catalog.info;
      const section = picked.section;
      const duplicate = section && picked.ignoredSections.some(item => item.reason === DUPLICATE && item.language === section.language);
      const roleBlocked = catalog.support === 'unverified' ? 'Portrait editing is unverified for this engine target.' :
        definition && catalog.support !== 'nightly' ? STABLE_NOTE :
        picked.status === 'language-dependent' ? 'This DEF has localized sections and the engine language is unknown.' :
        duplicate ? '[' + section.name + '] appears more than once. Fix it in the DEF editor first.' : '';
      state.blocked = blocked || roleBlocked;
      state.summary = 'Portrait ' + (definition ? message.role : SCALE) + ' · ' + path.basename(defPath);
      state.lines = ['Character DEF: ' + defPath, 'SFF: ' + context.filename, 'AIR: ' + (context.airPath || 'none assigned'),
        'Engine: ' + (catalog.engine.channel || 'unknown') + ' ' + catalog.engine.commit.slice(0, 7) +
          (catalog.support === 'nightly' && !catalog.consumersVerified ? ' (runtime use of these values is verified only for f39d863)' : ''),
        'Engine language: ' + (context.language ? context.language + ' (' + context.languageSource + ')' : 'unknown'),
        'Section: ' + (section ? '[' + section.name + '] line ' + section.line : picked.status === 'language-dependent' ? 'depends on the engine language' :
          '[' + NEW_SECTION[definition ? definition.family : 'info'] + '] will be added')];
      state.overview = overview(catalog);
      if (definition) state.guidance = ['Precedence: ' + definition.precedence, 'Layer: ' + definition.layer, 'Palette: ' + definition.palette,
        ...(definition.offsetScaleFallback ? ['Offset and scale fallback: ' + definition.offsetScaleFallback] : [])];
      else state.guidance = ['A resolution factor for this character\'s portraits. Not declared means 1. Zero can hide portraits; a negative value can mirror them.'];

      const archive = parseSffBuffer(buffer, context.filename), sprites = archive.sprites;
      const airText = air ? air.toString('utf8') : '';
      const authoredActions = air ? parseAir(airText) : null;
      const parsedActions = (authoredActions || []).map(action => action.number);
      const actions = air && new Set(parsedActions);
      const entry = definition && section && catalog.roles.find(item => item.role === message.role && item.sectionLine === section.line);
      // What Open sprite or Open AIR Action would show for an authored value, or why it cannot.
      const resolveJump = (field, item, unread) => {
        const no = reason => ({ target: TARGETS[field], enabled: false, reason });
        const stale = defBlocked || (field === 'spr' ? sffBlocked : airBlocked) || roleBlocked;
        if (stale) return no(stale);
        if (unread || item.status !== 'valid' || item.warnings.length)
          return no(item.warnings.includes('repeated-key') ? 'The key is declared more than once.' : 'The written value is not usable as it stands.');
        if (field === 'spr') {
          const [group, number] = item.value;
          const matches = sprites.filter(sprite => sprite.group === group && sprite.number === number);
          if (matches.length !== 1) return no(matches.length ? matches.length + ' sprites are ' + group + ',' + number + '; open the SFF and choose one.' : 'The SFF has no sprite ' + group + ',' + number + '.');
          targets.sprite = { kind: 'sprite', filename: context.filename, reference: { physicalIndex: matches[0].index, group, number },
            label: 'sprite ' + group + ',' + number + ' (physical row ' + matches[0].index + ')' };
        } else {
          if (!actions) return no('No readable AIR is assigned.');
          const count = parsedActions.filter(number => number === item.value).length;
          if (count !== 1) return no(count ? 'Action ' + item.value + ' appears ' + count + ' times in the AIR.' : 'The AIR has no Action ' + item.value + '.');
          targets.anim = { kind: 'anim', filename: context.airPath, action: item.value, label: 'AIR Action ' + item.value };
        }
        return { target: TARGETS[field], enabled: true, reason: '' };
      };
      state.fields = (definition ? FIELDS : [SCALE]).map(field => {
        let item;
        if (!definition) item = { ...catalog.portraitScale, status: catalog.portraitScale.raw === null ? 'absent' : catalog.portraitScale.status };
        else item = entry ? entry.fields[field] : { status: 'absent', raw: null, value: null, warnings: [], editSafe: true };
        const unread = field === 'anim' && !definition.readsAnim;
        const editable = !state.blocked && !unread && (item.status === 'absent' || item.editSafe);
        let status = unread ? 'The engine does not read an animation for this role.' : fieldStatus(item);
        const value = item.status === 'valid' || item.status === 'declared' ? item.value : null;
        if (field === 'anim' && !unread && !actions) status += ' No readable AIR is assigned, so an animation cannot be added.';
        if (value !== null && field === 'spr' && !sprites.some(sprite => sprite.group === value[0] && sprite.number === value[1])) status += ' Missing: the SFF has no such sprite.';
        if (value !== null && field === 'anim' && actions && !actions.has(value)) status += ' Missing: the AIR has no such action.';
        const jump = !definition || !TARGETS[field] || item.status === 'absent' ? undefined : resolveJump(field, item, unread);
        return { field, status, ...(jump ? { jump } : {}), inputs: value === null ? LABELS[field].map(() => '') : (Array.isArray(value) ? value : [value]).map(String),
          canEdit: editable && !(field === 'anim' && !actions), canRemove: editable && item.status !== 'absent' };
      });
      state.canEdit = !state.blocked;
      // The preview shows only what a jump would open, so it is refused for the same reasons.
      if (definition) {
        const item = field => entry ? entry.fields[field] : { status: 'absent', warnings: [] };
        const resource = field => {
          const found = state.fields.find(candidate => candidate.field === field), value = item(field);
          const authored = value.status !== 'absent', usable = value.status === 'valid' && !value.warnings.length;
          let reason = found.jump?.reason || '';
          if (authored && !usable && !stale) reason = fieldStatus(value) + ' ' + reason;
          // An Action is drawn from the SFF, so the SFF must be current too.
          if (field === 'anim' && found.jump?.enabled && sffBlocked) reason = sffBlocked;
          if (field === 'anim' && definition && !definition.readsAnim) reason = 'The engine does not read an animation for this role.';
          // A fallback is only claimed about an AIR that is current.
          return { authored, usable: usable && !(field === 'anim' && airBlocked), value: value.value, target: reason ? undefined : targets[TARGETS[field]], reason };
        };
        const stale = defBlocked || roleBlocked;
        const declared = ['offset', 'scale'].filter(field => item(field).status !== 'absent').map(field => definition.role + '.' + field + ' ' + item(field).raw);
        if (catalog.portraitScale.raw !== null) declared.push('portraitscale ' + catalog.portraitScale.raw);
        state.preview = picture.preview({ archive, air: airText, actions: authoredActions, definition,
          authored: defBlocked ? [] : declared, unavailable: defBlocked || (!entry && roleBlocked),
          resources: { spr: resource('spr'), anim: resource('anim') } });
      }
    } catch {
      state.blocked = 'Portrait data is unavailable. Verify the exact DEF and assigned files, then Refresh.';
    }
    return state;
  }

  // Everything a jump was approved against: the tree binding, the owner it had captured, the engine language and target.
  function approval(context, defPath, target) {
    return JSON.stringify([getBinding(), context.owner.defPath, context.owner.defHash, context.filename, context.expectedArchiveHash,
      context.airPath, context.expectedAirHash, context.language, engineTargetFor(defPath), target.kind, target.filename]);
  }

  // A Viewer that opens later asks again before it selects anything. The approved inputs must be exactly the ones still
  // shown, and the files must still hold them; refreshing to a newer state does not renew an old approval. Pending edits
  // are checked before this, by the inspection and by the Viewer itself: a Viewer handling its own ready message counts
  // as busy and would withdraw its own selection.
  function stillApproved(defPath, target, approved) {
    try {
      const context = getContext();
      if (context.unavailable || approval(context, defPath, target) !== approved) return false;
      const dirty = filename => (vscode.workspace.textDocuments || []).some(item => !item.isClosed && item.isDirty && identity(item.fileName) === identity(filename));
      if (dirty(defPath) || dirty(target.filename) || hash(fs.readFileSync(defPath)) !== context.owner.defHash) return false;
      return hash(fs.readFileSync(target.filename)) === (target.kind === 'sprite' ? context.expectedArchiveHash : context.expectedAirHash);
    } catch { return false; }
  }

  async function jumpTo(message) {
    const targets = {}, state = inspect(message, '', targets), target = targets[message.target];
    const reply = notice => post({ ...state, notice, reviewed: true });
    if (!target) {
      const field = state.fields.find(item => TARGETS[item.field] === message.target);
      await reply('Not opened: ' + (field?.jump?.reason || state.blocked || 'that value is not declared.'));
      return false;
    }
    const context = getContext(), defPath = context.owner.defPath;
    const approved = approval(context, defPath, target);
    const guard = () => stillApproved(defPath, target, approved);
    let viewer;
    try {
      if (guard()) viewer = await openers[target.kind]({ ...target, defPath, archiveHash: context.expectedArchiveHash, guard });
    } catch (error) { viewer = undefined; }
    if (message.binding === getBinding()) await reply(viewer ? 'Opened ' + target.label + '.' :
      'Not opened. The Viewer kept its current state; finish any pending edits there, or Refresh, and try again.');
    return Boolean(viewer);
  }

  async function handle(raw) {
    const message = checkedMessage(raw);
    if (!message || message.binding !== getBinding()) return false;
    view.role = message.role; view.open = true;
    if (message.action === 'inspect') { await post(inspect(message)); return true; }
    if (message.action === 'open') return jumpTo(message);
    const before = inspect(message);
    if (!before.canEdit) { await post({ ...before, notice: before.blocked, reviewed: true }); return false; }
    const filename = getContext().filename;
    // Live on every call: a new binding, another SFF or an unavailable host answers with no owner.
    const current = () => {
      const context = message.binding === getBinding() ? getContext() : null;
      return context && !context.unavailable && context.filename === filename ? context : null;
    };
    const change = message.role === SCALE ? { portraitScale: message.value } : { fields: [{ role: message.role, field: message.field, value: message.value }] };
    let notice, applied = false;
    try {
      const result = await reviewCharacterPortraitEdit(vscode, { filename, getContext: current, change });
      applied = result.status === 'applied';
      notice = applied ? 'Applied to the open DEF; this review did not save it. Save it (unless Auto Save has), then Refresh.' : 'Cancelled. Nothing changed.';
    } catch (error) { notice = 'Not applied: ' + error.message; }
    view.notice = applied ? notice : '';
    if (message.binding !== getBinding()) return applied;
    await post({ ...inspect(message, notice), applied, reviewed: true });
    return applied;
  }

  return { handle };
}

// The Viewers' own entry points, always with the exact DEF as owner.
function viewerOpeners(vscode) {
  return {
    sprite: ({ filename, reference, defPath, archiveHash, guard }) => require('./sff_viewer').openSffViewer(vscode.Uri.file(filename), undefined, reference,
      { ownerDef: defPath, ownerDefs: [defPath], sourceFingerprint: archiveHash, sourceGuard: guard, preserveFocus: false }),
    anim: ({ filename, action, defPath, guard }) => require('./air_viewer').openAirPreview(vscode.Uri.file(filename),
      { ownerDef: defPath, ownerDefs: [defPath], action, sourceReturnGuard: guard, preserveFocus: false })
  };
}

const escape = value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function style() {
  return '.po{margin-top:10px}.po fieldset{border:1px solid var(--vscode-panel-border);margin:8px 0;min-width:0;padding-inline:4px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}' +
    '.po input{width:9ch}.po select,.po input,.po button,.po label{max-width:100%;box-sizing:border-box;white-space:normal}.po ul,.po p{overflow-wrap:anywhere}' +
    '.po fieldset p{flex-basis:100%;margin:0}.po p:empty,.po ul:empty{display:none}.po [hidden]{display:none!important}' + picture.style();
}

function markup(view = {}) {
  const role = view.role === SCALE || PORTRAIT_ROLES.some(item => item.role === view.role) ? view.role : PORTRAIT_ROLES[0].role;
  const option = (value, label) => `<option value="${value}"${value === role ? ' selected' : ''}>${label}</option>`;
  const options = Object.entries(GROUPS).map(([family, label]) =>
    `<optgroup label="${label}">${PORTRAIT_ROLES.filter(item => item.family === family).map(item => option(item.role, item.role)).join('')}</optgroup>`).join('') +
    `<optgroup label="Character">${option(SCALE, SCALE)}</optgroup>`;
  const fieldset = field => `<fieldset id="po-${field}" hidden><legend>${field}</legend><p id="po-${field}-status"></p>` +
    LABELS[field].map((label, index) => `<label>${label} <input id="po-${field}-${index}" type="text" inputmode="decimal" autocomplete="off"></label>`).join('') +
    `<button type="button" id="po-${field}-apply" disabled>Review change…</button><button type="button" id="po-${field}-remove" disabled>Review removal…</button>` +
    (TARGETS[field] ? `<button type="button" id="po-${field}-jump" hidden disabled>Open ${field === 'spr' ? 'sprite' : 'AIR Action'}</button><p id="po-${field}-reason"></p>` : '') + '</fieldset>';
  return `<details id="portraitEdit" class="po"${view.open ? ' open' : ''}><summary>Portraits</summary>` +
    `<div><label>Portrait role <select id="po-role">${options}</select></label></div>` +
    `<p id="po-status" role="status" aria-live="polite"></p><p id="po-blocked"></p><p id="po-notice" role="status" aria-live="polite">${escape(view.notice || '')}</p>` +
    '<ul id="po-lines"></ul>' + picture.markup() + [...FIELDS, SCALE].map(fieldset).join('') + '<ul id="po-guidance"></ul>' +
    '<details id="po-all"><summary>All current assignments</summary><ul id="po-overview"></ul></details></details>';
}

// Runs in the page.
function mount(host, api, binding, messageType, stateType, fields, show) {
  if (!host) return;
  const $ = id => host.querySelector('#po-' + id);
  const inputs = field => [...$(field).querySelectorAll('input')];
  let requestId = 0, waiting = false, last = null, pressed = null;
  const lock = () => {
    for (const field of fields) {
      const item = last && last.fields.find(entry => entry.field === field);
      $(field + '-apply').disabled = waiting || !item || !item.canEdit;
      $(field + '-remove').disabled = waiting || !item || !item.canRemove;
      inputs(field).forEach(input => { input.disabled = waiting || !item || !item.canEdit; });
      if ($(field + '-jump')) { $(field + '-jump').hidden = !item?.jump; $(field + '-jump').disabled = waiting || !item?.jump?.enabled; }
    }
    $('role').disabled = waiting;
  };
  const clear = () => {
    requestId++; waiting = false; last = null;
    show(null);
    for (const id of ['status', 'blocked', 'notice', 'lines', 'guidance', 'overview']) $(id).textContent = '';
    for (const field of fields) { $(field).hidden = true; inputs(field).forEach(input => { input.value = ''; }); $(field + '-status').textContent = ''; }
    lock();
  };
  const send = (action, extra) => {
    requestId++; waiting = action !== 'inspect'; lock();
    api.postMessage({ type: messageType, binding, requestId, action, role: $('role').value, ...extra });
  };
  const review = (field, remove) => {
    const button = $(field + (remove ? '-remove' : '-apply'));
    if (button.disabled) return;
    let value = null;
    if (!remove) {
      const whole = field === 'anim' || field === 'spr';
      const pattern = whole ? /^[+-]?\d+$/ : /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
      const texts = inputs(field).map(input => input.value.trim());
      const parsed = texts.map(Number);
      if (!texts.every((text, index) => pattern.test(text) && Number.isFinite(parsed[index]))) {
        $('notice').textContent = whole ? 'Enter whole numbers.' : 'Enter finite numbers.';
        return;
      }
      value = parsed.length === 1 ? parsed[0] : parsed;
    }
    pressed = document.activeElement;
    send('review', { field, value });
  };
  for (const field of fields) {
    const jump = $(field + '-jump');
    if (jump) jump.onclick = () => { if (jump.disabled) return; pressed = jump; send('open', { target: field === 'spr' ? 'sprite' : 'anim' }); };
    $(field + '-apply').onclick = () => review(field, false);
    $(field + '-remove').onclick = () => review(field, true);
    inputs(field).forEach(input => input.addEventListener('keydown', event => { if (event.key !== 'Enter') return; event.preventDefault(); review(field, false); }));
  }
  $('role').addEventListener('change', () => { clear(); send('inspect'); });
  host.addEventListener('toggle', () => { if (host.open && !$('status').textContent) send('inspect'); });
  addEventListener('message', event => {
    const data = event.data;
    if (data?.type !== stateType || data.binding !== binding || data.requestId !== requestId) return;
    waiting = false; last = data;
    $('status').textContent = data.summary;
    $('notice').textContent = data.notice;
    // A refusal arrives as both the blocked reason and the notice: show it once.
    $('blocked').textContent = data.notice === data.blocked ? '' : data.blocked;
    const list = (id, lines) => $(id).replaceChildren(...(lines || []).map(line => Object.assign(document.createElement('li'), { textContent: line })));
    list('lines', data.lines); list('guidance', data.guidance); list('overview', data.overview);
    show(data.preview || null);
    for (const field of fields) {
      const item = data.fields.find(entry => entry.field === field);
      $(field).hidden = !item;
      $(field + '-status').textContent = item ? item.status : '';
      if ($(field + '-reason')) $(field + '-reason').textContent = item?.jump?.reason || '';
      // A review reply keeps what was typed, so a cancelled or refused value can be corrected.
      if (item && (!data.reviewed || data.applied)) inputs(field).forEach((input, index) => { input.value = item.inputs[index] || ''; });
    }
    lock();
    if (data.reviewed && pressed && !pressed.disabled && document.activeElement === document.body) pressed.focus();
  });
  if (host.open) send('inspect');
}

// Script to run after markup() in a page that already has `vscode`.
function client(binding) {
  return `(${mount.toString()})(document.getElementById('portraitEdit'),vscode,${Number(binding)},${JSON.stringify(MESSAGE)},${JSON.stringify(STATE)},${JSON.stringify([...FIELDS, SCALE])},${picture.client()});`;
}

module.exports = { MESSAGE, STATE, snapshotPortraitOwner, engineLanguage, checkedMessage, createPortraitHost, markup, style, client };
