'use strict';

// CNS to ZSS inside the Text Editor Viewer. The converter is the one the full workspace uses. Nothing changes in the CNS
// file or in the DEF: chosen sections become an unsaved ZSS draft, a whole file becomes a new ZSS file after Save As.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { convertCnsToZss, parseCnsSections, convertedFilename } = require('./cns_to_zss');

const toLf = text => text.replace(/\r\n?/g, '\n');
const same = (a, b) => process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
const catalog = () => require('./engine_names').complete(require('../data/sctrl.json'));

// The whole [State] and [Statedef] sections that a range of lines touches.
function sectionLines(text, first, last) {
  const { lines, sections } = parseCnsSections(text);
  const touched = sections.filter(section => section.line <= last && section.endLine >= first);
  if (!touched.length) return null;
  let end = touched[touched.length - 1].endLine;
  while (end > touched[0].line && !lines[end].trim()) end -= 1;
  return { first: touched[0].line, last: end };
}

// `text` is the whole file with LF line breaks; offsets are in it.
function preview(text, scope, start, end) {
  if (scope === 'file') return { first: 0, source: text, converted: convertCnsToZss(text, { catalog: catalog() }) };
  const lineAt = offset => text.slice(0, offset).split('\n').length - 1;
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const range = sectionLines(text, lineAt(start), lineAt(last));
  if (!range) throw Error('Put the caret inside a [State …] section, or select the sections to convert.');
  const source = text.split('\n').slice(range.first, range.last + 1).join('\n') + '\n';
  return { ...range, source, converted: convertCnsToZss(source, { catalog: catalog(), fragment: true }) };
}

function createConverter({ vscode, binding, live, post, createFile }) {
  let offer = null;
  const document = () => {
    const found = vscode.workspace.textDocuments.find(doc => doc.fileName && !doc.isClosed && same(doc.fileName, binding.filename));
    if (!found) throw Error('The CNS file is not open any more. Reopen the Text Editor Viewer.');
    return found;
  };
  async function receive(message) {
    const keys = Object.keys(message).length;
    if (message.type === 'viewerCnsPreview') {
      if (keys !== 6 || !['selection', 'file'].includes(message.scope) || !Number.isSafeInteger(message.request) || typeof message.text !== 'string' ||
          !Number.isSafeInteger(message.start) || !Number.isSafeInteger(message.end) || message.start < 0 || message.end < message.start || message.end > message.text.length) return false;
      offer = null;
      try {
        live();
        const doc = document(), full = doc.getText(), text = toLf(full), origin = toLf(full.slice(0, binding.range.start)).length;
        if (text.slice(origin, origin + message.text.length) !== message.text) throw Object.assign(Error('This text is not in the file yet. Resolve the message above the code, then try again.'), { pending: true });
        const found = preview(text, message.scope, origin + message.start, origin + message.end), { converted } = found;
        offer = { token: randomUUID(), scope: message.scope, document: doc, version: doc.version, text: converted.text, canApply: converted.canWrite };
        return await post({ type: 'viewerCnsPreviewed', request: message.request, token: offer.token, scope: message.scope, name: path.basename(binding.filename),
          first: found.first + 1, last: message.scope === 'file' ? text.split('\n').length : found.last + 1, source: found.source, result: converted.text, counts: converted.counts, canApply: converted.canWrite,
          findings: converted.findings.map(row => ({ level: row.level, line: found.first + (Number(row.line) || 0) + 1, message: String(row.message) })) });
      } catch (error) { return post({ type: 'viewerCnsPreviewed', request: message.request, scope: message.scope, reason: error.message, pending: error.pending === true }); }
    }
    if (message.type === 'viewerCnsCancel') { offer = null; return true; }
    if (message.type === 'viewerCnsCharacter' && keys === 1) {
      live(); offer = null;
      return vscode.commands.executeCommand('ikemen.cnsConverter.character', vscode.Uri.file(binding.defPath));
    }
    if (message.type !== 'viewerCnsApply' || keys !== 2) return false;
    const held = offer, reply = (ok, text) => post({ type: 'viewerCnsApplied', token: message.token, ok, text });
    if (!held || held.token !== message.token) return reply(false, 'Preview the conversion again first.');
    const check = () => {
      live();
      if (offer !== held || held.document.isClosed || held.document.version !== held.version) throw Error('The CNS text changed after this preview. Preview it again. Nothing was created.');
    };
    try {
      check();
      if (!held.canApply) throw Error('Resolve the unsupported lines first. Nothing was created.');
      if (held.scope === 'selection') {
        const draft = await vscode.workspace.openTextDocument({ language: 'zss', content: held.text });
        check(); offer = null;
        await vscode.window.showTextDocument(draft, { viewColumn: vscode.ViewColumn.Beside, preview: false });
        return reply(true, 'The ZSS draft is open in VS Code and is not saved. The CNS file was not changed.');
      }
      const target = await vscode.window.showSaveDialog({ title: `Save the ZSS version of ${path.basename(binding.filename)}`, saveLabel: 'Create',
        defaultUri: vscode.Uri.file(convertedFilename(binding.filename)), filters: { 'IKEMEN ZSS': ['zss'] } });
      if (!target) return reply(false, 'Cancelled. Nothing was created.');
      check();
      if (target.scheme !== 'file' || path.extname(target.fsPath).toLowerCase() !== '.zss') throw Error('Use a name that ends in .zss. Nothing was created.');
      const eol = held.document.eol === 2 ? '\r\n' : '\n';
      try { fs.writeFileSync(target.fsPath, held.text.replace(/\n/g, eol), { flag: 'wx' }); }
      catch (error) { throw Error(error.code === 'EEXIST' ? path.basename(target.fsPath) + ' already exists and was not changed. Choose a new name.' : 'The file could not be created. ' + error.message); }
      offer = null;
      await createFile({ filename: target.fsPath, end: held.text.replace(/\n/g, eol).replace(/[\r\n]+$/, '').length });
      return reply(true, `${path.basename(target.fsPath)} was created. ${path.basename(binding.defPath)} still uses ${path.basename(binding.filename)}. Whole character… reviews a DEF change.`);
    } catch (error) { return reply(false, error.message); }
  }
  return { receive, open: () => post({ type: 'viewerCnsOpen' }) };
}

const button = '<button type="button" id="draftConvert" data-ikm-action-icon="⇢" title="Preview this CNS code as ZSS, then choose where it goes"><span data-ikm-action-label>Convert to ZSS…</span></button>';
const markup = `<dialog id="cnsConvert" aria-labelledby="cnsConvertTitle"><h2 id="cnsConvertTitle">Convert CNS to ZSS</h2>
<div id="cnsConvertScope" role="radiogroup" aria-label="What to convert"><label><input type="radio" name="cnsScope" value="selection" checked> Selected sections</label><label><input type="radio" name="cnsScope" value="file"> Whole file</label><span id="cnsConvertLines"></span></div>
<div id="cnsConvertPanes"><section aria-label="CNS now"><h3>CNS now</h3><pre id="cnsConvertBefore" tabindex="0"></pre></section><section aria-label="ZSS result"><h3>ZSS result</h3><pre id="cnsConvertAfter" tabindex="0"></pre></section></div>
<ul id="cnsConvertFindings" aria-label="Lines to check"></ul><p id="cnsConvertStatus" role="status" aria-live="polite"></p>
<div class="cns-convert-actions"><button type="button" id="cnsConvertApply" disabled>Apply</button><button type="button" id="cnsConvertCharacter" title="Convert every state file of this character and review the DEF change">Whole character…</button><button type="button" id="cnsConvertCancel">Cancel</button></div></dialog>`;
const style = `
#cnsConvert { box-sizing:border-box;width:min(1100px,calc(100vw - 24px));height:min(760px,calc(100vh - 24px));padding:10px 12px;color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder,Highlight); }
#cnsConvert[open] { display:flex;flex-direction:column;gap:8px; }
#cnsConvert::backdrop { background:rgba(0,0,0,.45); }
#cnsConvert h2 { margin:0;font-size:15px; } #cnsConvert h3 { margin:0 0 3px;font-size:12px; }
#cnsConvertScope,.cns-convert-actions { display:flex;flex-wrap:wrap;gap:12px;align-items:center;flex:none; } .cns-convert-actions { gap:6px; }
#cnsConvertPanes { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;flex:1 1 auto;min-height:120px; }
#cnsConvertPanes section { display:flex;flex-direction:column;min-height:0;min-width:0; }
#cnsConvertPanes pre { flex:1;margin:0;padding:6px;overflow:auto;white-space:pre;tab-size:4;border:1px solid var(--vscode-panel-border);font:var(--vscode-editor-font-size,13px)/1.4 var(--vscode-editor-font-family,monospace);user-select:text; }
#cnsConvertFindings { flex:0 1 auto;max-height:26%;overflow:auto;margin:0;padding-inline-start:18px; } #cnsConvertFindings:empty { display:none; }
#cnsConvertStatus { margin:0;min-height:1.3em; }
@media(max-width:620px) { #cnsConvertPanes { grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(2,minmax(90px,1fr)); } }
`;

function mount(vscode) {
  const get = id => document.getElementById(id), area = get('draftText'), dialog = get('cnsConvert'), before = get('cnsConvertBefore'), after = get('cnsConvertAfter'), apply = get('cnsConvertApply');
  const scopes = [...dialog.querySelectorAll('[name=cnsScope]')];
  let request = 0, token = '', applying = false, at = null, tries = 0;
  const scope = () => scopes.find(item => item.checked).value;
  const say = text => { get('cnsConvertStatus').textContent = text; };
  function clear() { token = ''; apply.disabled = true; before.textContent = after.textContent = ''; get('cnsConvertFindings').replaceChildren(); get('cnsConvertLines').textContent = ''; }
  function ask(again) {
    tries = again === true ? tries + 1 : 0;
    clear(); applying = false;
    apply.textContent = scope() === 'file' ? 'Create ZSS file…' : 'Open as ZSS draft';
    say('Preparing the preview…');
    vscode.postMessage({ type: 'viewerCnsPreview', scope: scope(), start: at.start, end: at.end, text: area.value, request: ++request });
  }
  function open() {
    if (dialog.open) return;
    at = { start: area.selectionStart, end: area.selectionEnd };
    scopes[0].checked = true; dialog.showModal(); ask(); scopes[0].focus();
  }
  get('draftConvert').onclick = open;
  for (const item of scopes) item.onchange = () => ask();
  document.addEventListener('viewerCnsConvert', open);
  get('cnsConvertCancel').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { request += 1; clear(); vscode.postMessage({ type: 'viewerCnsCancel' }); area.focus(); area.setSelectionRange(at.start, at.end); });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  get('cnsConvertCharacter').onclick = () => { dialog.close(); vscode.postMessage({ type: 'viewerCnsCharacter' }); };
  apply.onclick = () => { if (!token || applying) return; applying = true; apply.disabled = true; say('Working…'); vscode.postMessage({ type: 'viewerCnsApply', token }); };
  area.addEventListener('input', () => { if (dialog.open && token) { clear(); say('The text changed. Choose what to convert again.'); } });
  addEventListener('message', ({ data }) => {
    if (data?.type === 'viewerCnsOpen') return open();
    if (data?.type === 'viewerCnsPreviewed' && dialog.open && data.request === request) {
      if (data.pending && tries < 5) { const held = request; setTimeout(() => { if (dialog.open && request === held) ask(true); }, 200); return; }
      if (data.reason) return say(data.reason);
      token = data.token; before.textContent = data.source; after.textContent = data.result; apply.disabled = !data.canApply;
      get('cnsConvertLines').textContent = data.name + ' · lines ' + data.first + '–' + data.last;
      get('cnsConvertFindings').replaceChildren(...data.findings.map(row => { const item = document.createElement('li'); item.dataset.level = row.level; item.textContent = (row.level === 'unsupported' ? 'Not supported' : 'Check') + ', line ' + row.line + ': ' + row.message; return item; }));
      say(!data.canApply ? 'Some lines cannot be converted. Change them in the CNS text, then try again.' : data.counts.review ? data.counts.review + ' to check before you use the result.' : 'Everything here was converted.');
    }
    if (data?.type === 'viewerCnsApplied' && dialog.open && data.token === token) {
      applying = false; say(data.text);
      if (data.ok) token = ''; else apply.disabled = !after.textContent;
    }
  });
}
const clientScript = () => '(' + mount.toString() + ')(vscode);';

module.exports = { createConverter, preview, sectionLines, button, markup, style, clientScript };
