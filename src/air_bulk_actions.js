'use strict';
const path = require('node:path');
const { actionSourceRanges, parseAir } = require('./air_preview_model');
const { parseDef, sections, unquote } = require('./def_model');
const { assignedPath } = require('./character_dependency_model');
const { hash } = require('./mutation_safety');
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_DEF_BYTES = 4 * 1024 * 1024;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

const localKey = filename => process.platform === 'win32' ? filename.toLowerCase() : filename;
const sameFilePath = (left, right) => localKey(path.resolve(left)) === localKey(path.resolve(right));
const fileStamp = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.nlink].join(':');

function safeComponent(part) {
  return Boolean(part && part !== '..' && !/[<>:"|?*\x00-\x1f\x7f]|[. ]$/.test(part) && !WINDOWS_DEVICE.test(part));
}

function localFile(io, filename, maximum, label) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename) || /^[\\/]{2}/.test(filename)) {
    throw Error(label + ' must be a local file.');
  }
  const exact = path.resolve(filename), root = path.parse(exact).root;
  const components = path.relative(root, exact).split(path.sep);
  let current = root, stat;
  for (const [index, component] of components.entries()) {
    if (!safeComponent(component)) throw Error(label + ' contains an unsupported path component.');
    current = path.join(current, component);
    stat = io.lstatSync(current, { bigint: true });
    if (stat.isSymbolicLink() || (index < components.length - 1 && !stat.isDirectory())) {
      throw Error(label + ' must use a direct path without links.');
    }
  }
  if (!stat?.isFile() || stat.nlink !== 1n || stat.size > BigInt(maximum) || !sameFilePath(exact, io.realpathSync(exact))) {
    throw Error(label + ' must be a bounded, regular local file without links.');
  }
  return { filename: exact, stamp: fileStamp(stat), physical: `${stat.dev}:${stat.ino}`, size: Number(stat.size) };
}

function readProjectFile(io, filename, maximum, label, expected) {
  const file = localFile(io, filename, maximum, label);
  const changed = () => { throw Error(label + ' changed during AIR import. Start a fresh review.'); };
  if (expected && file.stamp !== expected.stamp) changed();
  const fd = io.openSync(file.filename, io.constants.O_RDONLY | (io.constants.O_NOFOLLOW || 0));
  try {
    if (fileStamp(io.fstatSync(fd, { bigint: true })) !== file.stamp) changed();
    const bytes = Buffer.alloc(file.size);
    for (let offset = 0; offset < bytes.length;) {
      const count = io.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!count) changed();
      offset += count;
    }
    if (fileStamp(io.fstatSync(fd, { bigint: true })) !== file.stamp ||
        localFile(io, file.filename, maximum, label).stamp !== file.stamp) changed();
    const digest = hash(bytes);
    if (expected?.digest && digest !== expected.digest) changed();
    return { ...file, digest, bytes };
  } finally {
    io.closeSync(fd);
  }
}

function projectText(bytes, label) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw Error(label + ' must be saved as UTF-8 text.'); }
  if (text.includes('\0')) throw Error(label + ' contains binary data.');
  return text;
}

function requireSavedSource(vscode, filename, label) {
  if (vscode.workspace.textDocuments?.some(doc => doc.isDirty && !doc.isClosed && typeof doc.fileName === 'string' &&
      sameFilePath(doc.fileName, filename))) throw Error(label + ' has unsaved changes. Save or revert it before importing.');
}

async function pickProjectAir({ vscode, fs }, destination, assertTarget) {
  const picked = await vscode.window.showOpenDialog({
    title: 'Choose the source project DEF', canSelectFiles: true, canSelectMany: false, filters: { DEF: ['def'] }
  });
  if (!picked?.length) return null;
  const def = picked[0];
  if (picked.length !== 1 || def.scheme !== 'file' || typeof def.fsPath !== 'string' || path.extname(def.fsPath).toLowerCase() !== '.def') {
    throw Error('Choose one local project DEF.');
  }
  assertTarget();
  const defLabel = 'The source project DEF';
  requireSavedSource(vscode, def.fsPath, defLabel);
  const owner = readProjectFile(fs, def.fsPath, MAX_DEF_BYTES, defLabel);
  const root = path.dirname(owner.filename);
  const entries = sections(parseDef(projectText(owner.bytes, defLabel)), 'files').flatMap(section => section.entries)
    .filter(entry => ['anim', 'air'].includes(entry.normalized));
  if (entries.length > 256) throw Error('The project DEF has too many AIR assignments to review.');
  const candidates = new Map();
  let excluded = 0;
  for (const entry of entries) {
    const raw = unquote(entry.value).trim();
    const parts = raw.split(/[\\/]/);
    if (!raw || path.win32.isAbsolute(raw) || path.posix.isAbsolute(raw) ||
        parts.some(part => part !== '.' && !safeComponent(part))) { excluded++; continue; }
    const filename = assignedPath(owner.filename, entry.value, entry.normalized, fs);
    const relative = path.relative(root, filename);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) { excluded++; continue; }
    try {
      const file = localFile(fs, filename, MAX_BYTES, 'The assigned AIR');
      if (sameFilePath(file.filename, owner.filename) || sameFilePath(file.filename, destination.filename) ||
          file.physical === destination.physical) { excluded++; continue; }
      const key = localKey(file.filename), prior = candidates.get(key);
      if (prior) prior.roles.add(entry.normalized);
      else candidates.set(key, { file, roles: new Set([entry.normalized]) });
    } catch { excluded++; }
  }
  if (!candidates.size) throw Error('The chosen project has no readable AIR assignment within its DEF folder. You can choose an AIR file directly.');
  const items = [...candidates.values()].map(({ file, roles }) => ({
    label: path.relative(root, file.filename), description: '[Files] ' + [...roles].join(', '), file
  }));
  const source = await vscode.window.showQuickPick(items, {
    title: 'Choose assigned AIR from ' + path.basename(owner.filename),
    placeHolder: excluded ? `Choose one assigned AIR. ${excluded} missing or unsafe assignments are unavailable.` : 'Choose the exact assigned AIR file'
  });
  if (!items.includes(source)) return null;
  const airLabel = 'The assigned source AIR';
  assertTarget();
  requireSavedSource(vscode, owner.filename, defLabel);
  readProjectFile(fs, owner.filename, MAX_DEF_BYTES, defLabel, owner);
  requireSavedSource(vscode, source.file.filename, airLabel);
  const air = readProjectFile(fs, source.file.filename, MAX_BYTES, airLabel, source.file);
  return {
    text: projectText(air.bytes, airLabel), defPath: owner.filename, airPath: air.filename,
    assertCurrent() {
      requireSavedSource(vscode, owner.filename, defLabel);
      readProjectFile(fs, owner.filename, MAX_DEF_BYTES, defLabel, owner);
      requireSavedSource(vscode, air.filename, airLabel);
      readProjectFile(fs, air.filename, MAX_BYTES, airLabel, air);
    }
  };
}
function hasAuthoredElements(action) {
  return action && !action.readOnly && !Number.isInteger(action.copyAction) &&
    action.fallthroughAction === undefined && action.frames.length > 0;
}
function exactRanges(text, numbers) {
  if (!Array.isArray(numbers) || !numbers.length || numbers.length > 4096 || numbers.some(number => !Number.isSafeInteger(number))) {
    throw Error('Choose between 1 and 4096 exact AIR Actions.');
  }
  const wanted = new Set(numbers);
  const ranges = actionSourceRanges(text).filter(range => wanted.has(range.number));
  const actions = new Map(parseAir(text).map(action => [action.number, action]));
  const found = new Set();
  for (const range of ranges) {
    if (found.has(range.number)) throw Error('Action ' + range.number + ' is duplicated. Resolve its ID in AIR Source first.');
    found.add(range.number);
    const action = actions.get(range.number);
    if (!hasAuthoredElements(action)) {
      throw Error('Action ' + range.number + ' is inherited or has no authored elements. Materialize the Action in AIR Source before importing or exporting it.');
    }
  }
  for (const number of wanted) {
    if (!found.has(number)) throw Error('Action ' + number + ' is missing. Refresh the selection.');
  }
  return ranges;
}
function joinActions(ranges, eol) {
  return ranges.map(item => item.text.replace(/[\r\n]+$/, '').replace(/\r\n|\n/g, eol)).join(eol + eol) + eol;
}
function exportActions(text, numbers) {
  return joinActions(exactRanges(text, numbers), text.includes('\r\n') ? '\r\n' : '\n');
}
function importActionsPatch(text, incoming, numbers) {
  if (Buffer.byteLength(incoming, 'utf8') > MAX_BYTES) throw Error('The AIR import exceeds 8 MB.');
  const existing = new Set(actionSourceRanges(text).map(item => item.number));
  const ranges = exactRanges(incoming, numbers);
  const conflicts = ranges.filter(item => existing.has(item.number));
  if (conflicts.length) throw Error('Action IDs already exist: ' + conflicts.map(item => item.number).join(', ') + '. Remove those IDs from the selection.');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const gap = text.length ? (text.endsWith('\n') ? eol : eol + eol) : '';
  return { start: text.length, end: text.length, text: gap + joinActions(ranges, eol) };
}
async function handle(env) {
  const { session, message, vscode, fs } = env;
  const { airPath, panel, bindingGeneration, activeOwner, connectedAirBinding, defPath, uiOwner, sffPath, archive, byKey } = session;
  const document = await vscode.workspace.openTextDocument(airPath), baseline = env.actionMutationBaseline(document);
  if (message.type === 'bulkExportActions') {
    const contents = exportActions(baseline.text, message.actions || []), target = await vscode.window.showSaveDialog({ title: 'Export selected AIR Actions', filters: { AIR: ['air'] } });
    if (!target) return;
    env.requireActionMutationBaseline(await vscode.workspace.openTextDocument(session.airPath), baseline);
    if (require('path').resolve(target.fsPath).toLowerCase() === require('path').resolve(session.airPath).toLowerCase()) throw Error('Choose a separate AIR export file.');
    const samePath = value => require('path').resolve(value).toLowerCase() === require('path').resolve(target.fsPath).toLowerCase();
    if ((vscode.workspace.textDocuments || []).some(doc => doc.isDirty && samePath(doc.fileName))) throw Error('The export destination has unsaved edits. Save or revert that document, or choose a new destination.');
    const exists = fs.existsSync(target.fsPath), safety = require('./mutation_safety');
    if (exists && fs.statSync(target.fsPath).size > MAX_BYTES) throw Error('The export destination exceeds 8 MB. Choose a new destination.');
    const expectedHash = safety.hash(exists ? fs.readFileSync(target.fsPath) : Buffer.alloc(0));
    if (exists) {
      const answer = await vscode.window.showWarningMessage('Replace the existing AIR export?', { modal: true, detail: target.fsPath + '\nOnly the selected Actions will be written to this separate file.' }, 'Replace Export');
      if (answer !== 'Replace Export') return;
      env.requireActionMutationBaseline(await vscode.workspace.openTextDocument(session.airPath), baseline);
      if ((vscode.workspace.textDocuments || []).some(doc => doc.isDirty && samePath(doc.fileName))) throw Error('The export destination now has unsaved edits. Nothing was written.');
    }
    (env.transactionalWrite || safety.transactionalWrite)(fs, target.fsPath, contents, { label: 'export-air-actions', allowExisting: exists, expectedHash });
    await vscode.window.showInformationMessage('Exported ' + message.actions.length + ' AIR Actions.'); return;
  }
  const cancel = () => session.panel.webview.postMessage({
    type: 'actionMutationCancelled', actionRequestId: message.actionRequestId
  });
  const source = await vscode.window.showQuickPick([
    { label: 'AIR file…', sourceKind: 'file' },
    { label: 'Paste AIR actions from clipboard', description: 'Include each [Begin Action …] header', sourceKind: 'clipboard' },
    { label: 'Another project (DEF)…', sourceKind: 'project' }
  ], { title: 'Import AIR Actions', placeHolder: 'Choose where to import AIR action text from' });
  if (!source) return cancel();

  let incoming, project, assertTarget;
  if (source.sourceKind === 'clipboard') {
    incoming = await vscode.env.clipboard.readText();
  } else if (source.sourceKind === 'project') {
    const label = 'The destination AIR';
    const maximum = 16 * 1024 * 1024;
    const destination = readProjectFile(fs, airPath, maximum, label);
    if (document.isDirty !== true && projectText(destination.bytes, label).replace(/\r\n/g, '\n') !== baseline.text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')) {
      throw Error('The destination AIR buffer differs from its saved file. Reopen it before importing.');
    }
    assertTarget = () => {
      if (session.disposed || session.unavailable || session.panel !== panel || session.bindingGeneration !== bindingGeneration ||
          session.airPath !== airPath || session.activeOwner !== activeOwner || session.connectedAirBinding !== connectedAirBinding ||
          session.defPath !== defPath || session.uiOwner !== uiOwner || session.sffPath !== sffPath || session.archive !== archive ||
          session.byKey !== byKey || document.isClosed || !document.fileName || !sameFilePath(document.fileName, airPath)) {
        throw Error('The destination AIR or its owner changed during project import.');
      }
      env.requireActionMutationBaseline(document, baseline);
      env.assertProjectImportOwner?.(session);
      readProjectFile(fs, airPath, maximum, label, destination);
    };
    assertTarget();
    project = await pickProjectAir(env, destination, assertTarget);
    if (!project) return cancel();
    incoming = project.text;
  } else {
    const picked = await vscode.window.showOpenDialog({
      title: 'Import AIR Actions', canSelectFiles: true, canSelectMany: false, filters: { AIR: ['air'] }
    });
    if (!picked?.length) return cancel();
    if (fs.statSync(picked[0].fsPath).size > MAX_BYTES) throw Error('The AIR import exceeds 8 MB.');
    incoming = fs.readFileSync(picked[0].fsPath, 'utf8');
  }
  if (Buffer.byteLength(incoming, 'utf8') > MAX_BYTES) throw Error('The AIR import exceeds 8 MB.');
  incoming = incoming.replace(/^\uFEFF/, '');
  const incomingRanges = actionSourceRanges(incoming);
  if (!incomingRanges.length) throw Error('Include at least one [Begin Action …] header and its AIR elements.');
  if (incomingRanges.length > 4096) throw Error('The AIR import contains more than 4096 Action headers.');
  const existing = new Set(actionSourceRanges(baseline.text).map(item => item.number));
  const counts = new Map();
  for (const { number } of incomingRanges) counts.set(number, (counts.get(number) || 0) + 1);
  const actions = new Map(parseAir(incoming).map(action => [action.number, action]));
  const choices = [], unavailable = [];
  for (const [number, count] of counts) {
    const label = 'Action ' + number;
    const reason = count > 1 ? 'duplicate ID in import' : !hasAuthoredElements(actions.get(number)) ? 'inherited or no authored elements' : '';
    if (reason) unavailable.push(label + ' · ' + reason);
    else choices.push({ label, number, picked: !existing.has(number), description: existing.has(number) ? 'ID already in use' : undefined });
  }
  const notes = unavailable.slice(0, 8);
  if (unavailable.length > notes.length) notes.push((unavailable.length - notes.length) + ' further unavailable Actions');
  if (!choices.length) throw Error('No importable AIR Actions. ' + notes.join('; '));
  const pickerItems = [...choices, ...notes.map(label => ({ label: 'Unavailable: ' + label, kind: vscode.QuickPickItemKind.Separator }))];
  const pickedActions = await vscode.window.showQuickPick(pickerItems, {
    title: 'Choose AIR Actions to import', canPickMany: true,
    placeHolder: 'Unused IDs are selected. Existing actions are kept.'
  });
  const eligible = new Set(choices.map(item => item.number));
  const chosen = (pickedActions || []).filter(item => eligible.has(item.number));
  if (!chosen.length) return cancel();
  const conflicts = chosen.filter(item => existing.has(item.number));
  const numbers = chosen.filter(item => !existing.has(item.number)).map(item => item.number);
  if (!numbers.length) {
    await vscode.window.showInformationMessage('All selected IDs already exist in this AIR.');
    return cancel();
  }
  if (conflicts.length) {
    const skipped = await vscode.window.showWarningMessage('Skip existing Action IDs?', {
      modal: true, detail: 'Keep existing Actions ' + conflicts.map(item => item.number).join(', ') +
        ' and continue with ' + numbers.length + ' unused IDs.'
    }, 'Skip Existing IDs');
    if (skipped !== 'Skip Existing IDs') return cancel();
  }
  const patch = importActionsPatch(baseline.text, incoming, numbers);
  const actionSet = new Set(numbers);
  const missing = new Set();
  for (const action of parseAir(incoming)) {
    if (!actionSet.has(action.number) || !session.byKey) continue;
    for (const frame of action.frames) {
      const key = frame.group + ',' + frame.index;
      if (frame.group >= 0 && frame.index >= 0 && !session.byKey.has(key)) missing.add(key);
    }
  }
  const spriteReview = !session.sffPath || !session.byKey ? 'No attached SFF is available to check sprite IDs.'
    : missing.size ? 'Missing in ' + session.sffPath + ': ' + [...missing].slice(0,32).join(' · ') +
      (missing.size > 32 ? ' (+' + (missing.size - 32) + ' more)' : '') + '. Those frames will need sprites.'
    : 'All referenced sprites were found in ' + session.sffPath + '.';
  if (project) {
    assertTarget();
    project.assertCurrent();
  }
  const answer = await vscode.window.showWarningMessage('Import ' + numbers.length + ' AIR Actions?', {
    modal: true, detail: (project ? 'Project DEF: ' + project.defPath + '\nSource AIR: ' + project.airPath + '\nDestination AIR: ' + airPath + '\n\n' : '') +
      'Action IDs: ' + numbers.join(', ') + '\n' + spriteReview +
      '\n\nImport copies AIR text only. Use AIR Quick Transfer to include sprites. One Undo removes the import.'
  }, 'Import Actions');
  if (answer !== 'Import Actions') return cancel();
  const current = await vscode.workspace.openTextDocument(project ? airPath : session.airPath);
  env.requireActionMutationBaseline(current, baseline);
  const mutation = {
    actionRequestId: message.actionRequestId, action: numbers[0], status: 'Imported ' + numbers.length + ' AIR Actions.'
  };
  if (project) {
    if (current !== document) throw Error('The destination AIR document changed during project import.');
    await env.applyActionMutation(session, current, [patch], mutation, () => {
      assertTarget();
      project.assertCurrent();
    }, true);
  } else {
    await env.applyActionMutation(session, current, [patch], mutation);
    await env.autoSaveAirDocument(session, current);
  }
}
function install(page) {
  return page.replace('</script></body>', `(()=>{
    const tools=document.getElementById('newAction')?.parentElement,standalone=model.sourceKind!=='stage';
    for(const [id,label] of [['bulkImportActions','Import AIR Actions…'],['bulkExportActions','Export Selected Actions…']]){const button=document.createElement('button');button.id=id;button.textContent=label;tools?.append(button);button.onclick=()=>{if(id==='bulkImportActions'){if(!standalone){document.getElementById('frameEditStatus').textContent='Import Actions is available in a standalone AIR file.';return}beginActionMutation({type:id})}else{const actions=selectedActions.size?[...selectedActions]:action?[action.number]:[];if(!actions.length)return;vscode.postMessage({type:id,actions})}}}
    const split=document.createElement('button'),ticks=document.createElement('input'),label=document.createElement('label');split.id='timelineSplit';split.textContent='Split Element…';split.title='Repeat the element and its collision boxes while preserving total duration';ticks.id='timelineSplitTicks';ticks.type='number';ticks.min='1';ticks.step='1';ticks.value='1';ticks.style.width='5em';ticks.setAttribute('aria-label','Ticks before AIR element split');label.textContent='Split at tick ';label.append(ticks);document.getElementById('timelineDuplicate')?.after(label,split);
    split.onclick=()=>{if(!allowFrameMutation('split')||!navigationAllowed())return;const frame=current();if(!frame||frame.rawTime<2||!Number.isInteger(Number(ticks.value))||Number(ticks.value)<1||Number(ticks.value)>=frame.rawTime){document.getElementById('timelineStatus').textContent='Choose a split tick from 1 to '+Math.max(0,(frame?.rawTime||0)-1)+' within an element lasting at least two finite ticks.';return}beginActionMutation({type:'splitElement',action:action.number,frameIndex,firstTicks:Number(ticks.value)})};
    function syncBulkControls(){const readOnly=model.transfer?.role==='source',busy=actionMutationBusy;document.getElementById('bulkImportActions').disabled=!standalone||readOnly||busy;document.getElementById('bulkExportActions').disabled=!standalone||busy||!model.actions.length;const restriction=sourceFrameRestriction('split');split.disabled=Boolean(restriction)||busy||!current()||current().rawTime<2||action?.readOnly;ticks.disabled=split.disabled;for(const control of [split,ticks]){if(restriction)control.setAttribute('aria-description',restriction);else control.removeAttribute('aria-description')}for(const control of [document.getElementById('bulkImportActions'),document.getElementById('bulkExportActions')])if(!standalone)control.title='Available in a standalone AIR file.'}
    const originalUpdateSelection=updateActionSelection;updateActionSelection=()=>{const result=originalUpdateSelection();syncBulkControls();return result};const originalStrip=renderStrip;renderStrip=()=>{const result=originalStrip();syncBulkControls();return result};syncBulkControls();
  })();</script></body>`);
}
module.exports = { exactRanges, exportActions, importActionsPatch, handle, install };
