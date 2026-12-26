'use strict';

// The editable review of one dragged AIR Action: change the number or comment, copy it after a confirmation, or
// cancel. Judging and the editor edit are in air_gesture_apply.js; with imports, the paired save is in air_gesture_pair.js.
const path = require('path');
const crypto = require('crypto');
const vscode = require('vscode');

const escapeHtml = value => String(value).replace(/[&<>"]/g, mark => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[mark]);
const lineAt = (text, offset) => text.slice(0, offset).split(/\r\n|\r|\n/).length;
const { judge, apply } = require('./air_gesture_apply');

// Everything fixed at the moment of the drop.
function describe(content) {
  const { source, destination, analysis } = content, item = analysis.items[0];
  const { actionSourceRanges, parseAir } = require('./air_preview_model');
  const sourceRanges = actionSourceRanges(source.text), range = sourceRanges[item.physicalIndex], line = lineAt(source.text, range.start);
  const copies = sourceRanges.map((other, index) => ({ number: other.number, index })).filter(other => other.number === item.actionNumber);
  const comment = require('./air_authored_action_labels').authoredActionLabels(source.text).get(line) || '';
  const frames = parseAir(source.text)[item.physicalIndex]?.frames || [];
  const { spriteDataUri } = require('./sff_reader');
  // The first physical row of an ID is the one drawn.
  const byKey = new Map([...(content.sourceSff?.sprites || [])].reverse().map(sprite => [sprite.group + ',' + sprite.number, sprite]));
  const images = new Map();
  for (const frame of frames) {
    const key = frame.group + ',' + frame.index, sprite = byKey.get(key);
    if (images.size >= 24) break;
    if (!images.has(key) && sprite && sprite.width * sprite.height <= 4 * 1024 * 1024) {
      try { images.set(key, spriteDataUri(content.sourceSff, sprite)); } catch (_) { /* shown as text only */ }
    }
  }
  const short = require('./sff_gesture_service').shortLabels;
  const names = short(source.filename, destination.filename);
  const defNames = source.ownerDef.toLowerCase() === destination.ownerDef.toLowerCase()
    ? [path.basename(source.ownerDef) + ' (the same file for both)', path.basename(destination.ownerDef) + ' (the same file for both)'] : short(source.ownerDef, destination.ownerDef);
  if (!names || !defNames) throw new Error('The source and destination paths look the same in short form. Rename a folder so they differ.');
  return { item, range, line, comment, frames, images, names, defNames, copy: copies.findIndex(other => other.index === item.physicalIndex) + 1, copies: copies.length };
}

function dependencies(content) {
  const { analysis } = content, item = analysis.items[0], lines = [];
  if (item.copyDependency) {
    lines.push('Copies Action ' + item.copyDependency.targetNumber + ' (chain: ' + (item.copyDependency.chainIds.join(', ') || 'unresolved') + '). Only this block was chosen; referenced Actions are not included.');
  }
  // Differing SFF files get one decision row per sprite instead of these summary lines.
  const decided = !(content.source.sffFingerprint && content.source.sffFingerprint === content.destination.sffFingerprint);
  for (const sprite of decided ? [] : analysis.spriteDependencies) {
    const source = sprite.status === 'exact' ? '' : sprite.status === 'missing' ? ' · missing in the source SFF' : ' · repeated in the source SFF';
    const there = !content.destination.sffPath ? ' · destination SFF unknown' : sprite.destinationMatches.length ? ' · destination has that ID (pixels not compared)' : ' · missing in the destination SFF';
    lines.push('Sprite ' + sprite.id + ' · ' + sprite.frameCount + ' frame(s)' + source + there);
  }
  if (!lines.length && !(decided && analysis.spriteDependencies.length)) lines.push('No referenced Actions or sprites.');
  return lines;
}

function html(content, facts, nonce) {
  const { source, destination } = content, { item, range } = facts;
  const owner = (label, binding, index) => '<p><b>' + label + '</b> ' + escapeHtml(facts.names[index]) + ' · DEF ' + escapeHtml(facts.defNames[index]) +
    '</p><p class="path">' + escapeHtml(binding.filename) + '<br>' + escapeHtml(binding.ownerDef) + (binding.sffPath ? '<br>' + escapeHtml(binding.sffPath) : '') + '</p>';
  const frames = facts.frames.slice(0, 60).map(frame => '<li>sprite ' + frame.group + ',' + frame.index + ' · time ' + frame.time +
    (facts.images.has(frame.group + ',' + frame.index) ? ' <img alt="sprite ' + frame.group + ',' + frame.index + '" src="' + escapeHtml(facts.images.get(frame.group + ',' + frame.index)) + '">' : '') + '</li>').join('') +
    (facts.frames.length > 60 ? '<li>… ' + (facts.frames.length - 60) + ' more</li>' : '');
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'nonce-' + nonce + '\'; script-src \'nonce-' + nonce + '\'">' +
    '<style nonce="' + nonce + '">body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:0 12px}.path{font-size:smaller;opacity:.8;overflow-wrap:anywhere}pre{max-height:240px;overflow:auto;border:1px solid var(--vscode-panel-border,#777);padding:6px}img{max-height:48px;vertical-align:middle;image-rendering:pixelated}input{min-width:12em}input[type=checkbox]{min-width:0}fieldset{margin:8px 0}fieldset img{height:64px;max-height:none;min-width:32px;object-fit:contain;margin-right:12px;border:1px solid var(--vscode-panel-border,#777)}label{display:block;margin:6px 0}</style></head><body>' +
    '<h2>Review AIR Action transfer</h2><p role="note"><b>Nothing changes until you confirm. A confirmed copy is an edit in the destination AIR editor; VS Code Save or Auto Save applies to it afterwards.</b></p>' +
    owner('Source', source, 0) + owner('Destination', destination, 1) +
    '<p>Source Action ' + item.actionNumber + ' · block #' + item.physicalIndex + ' · copy ' + facts.copy + ' of ' + facts.copies + ' with that number · line ' + facts.line +
    (facts.copies > 1 && facts.copy > 1 ? ' · a later repeat: the source Viewer previews copy 1' : '') + '</p>' +
    '<label>Destination Action number <input id="number" inputmode="numeric" value="' + item.actionNumber + '"></label>' +
    '<label>Comment <input id="comment" maxlength="160" value="' + escapeHtml(facts.comment) + '"></label>' +
    '<ul id="verdict" role="status"></ul>' +
    '<h3>Destination before</h3><pre id="before"></pre><h3>Destination after</h3><pre id="after"></pre>' +
    '<h3>Dependencies</h3><ul>' + dependencies(content).map(text => '<li>' + escapeHtml(text) + '</li>').join('') + '</ul>' +
    '<div id="sprites"></div><div id="palettes"></div><ul id="mapping"></ul>' +
    '<p id="preparing" hidden><button id="prepare" type="button" disabled>Prepare both outputs for review</button></p><ul id="prepared" role="status"></ul>' +
    '<div id="pair" hidden><p><b>Save BOTH writes the destination SFF and AIR to disk at once, after a confirmation. It is not an editor edit. Undo both is offered only while this page stays open.</b></p>' +
    '<button id="save" type="button" disabled>Save BOTH: destination SFF and AIR…</button> <button id="undo" type="button" hidden>Undo both: restore original SFF and AIR…</button><ul id="pairStatus" role="alert"></ul></div>' +
    '<h3>Source preview</h3><pre>' + escapeHtml(source.text.slice(range.start, range.end)) + '</pre><ol>' + frames + '</ol>' +
    '<p><button id="apply" type="button" disabled>Copy into destination…</button> <button id="cancel" type="button">Cancel</button></p>' +
    '<script nonce="' + nonce + '">const vscode=acquireVsCodeApi(),number=document.getElementById("number"),comment=document.getElementById("comment"),verdict=document.getElementById("verdict"),apply=document.getElementById("apply");let rev=0;' +
    'const sprites=document.getElementById("sprites"),palettes=document.getElementById("palettes"),prepareButton=document.getElementById("prepare"),choices={};let acks=[];' +
    'const send=type=>vscode.postMessage({type,rev,number:number.value,comment:comment.value,sprites:choices,acks});' +
    'prepareButton.addEventListener("click",()=>{prepareButton.disabled=true;send("airReviewPrepare")});' +
    'const showPalettes=(rows,locked)=>{acks=acks.filter(key=>rows.some(row=>row.key===key));palettes.replaceChildren(...rows.map(row=>{const label=document.createElement("label"),box=document.createElement("input");box.type="checkbox";box.dataset.key=row.key;box.checked=acks.includes(row.key);box.disabled=locked;' +
    'box.addEventListener("change",()=>{acks=acks.filter(key=>key!==row.key);if(box.checked)acks.push(row.key);change()});label.append(box," I have checked this palette: "+row.text);return label}))};' +
    'const el=(tag,props)=>Object.assign(document.createElement(tag),props);' +
    'const spriteRow=row=>{const box=el("fieldset",{});box.dataset.sprite=row.id;box.append(el("legend",{textContent:"Sprite "+row.id+" · pictures: source, then destination"}),el("p",{className:"state"}),el("img",{className:"from",alt:"source "+row.id}),el("img",{className:"to",alt:"destination for "+row.id}));' +
    'const pick=el("select",{ariaLabel:"Decision for sprite "+row.id});for(const [value,text] of [["","Choose…"],["use","Use identical destination sprite"],["use-different","Use it although it differs"],["import","Import the source sprite (plan only)"]])pick.append(el("option",{value,textContent:text}));' +
    'const target=el("input",{value:row.target,maxLength:11,ariaLabel:"Destination ID for sprite "+row.id});' +
    'pick.addEventListener("change",()=>{choices[row.id]={choice:pick.value};change()});target.addEventListener("input",()=>{choices[row.id]={choice:pick.value,target:target.value};change()});' +
    'const label=el("label",{textContent:"Destination ID "});label.append(target);box.append(pick,label);sprites.append(box);return box};' +
    'const showSprites=(rows,locked)=>{for(const row of rows||[]){const box=sprites.querySelector(\'[data-sprite="\'+row.id+\'"]\')||spriteRow(row);box.querySelector(".state").textContent=row.text;' +
    'for(const [cls,uri] of [["from",row.sourceImage],["to",row.targetImage]]){const img=box.querySelector("."+cls);img.hidden=!uri;if(uri)img.src=uri}const pick=box.querySelector("select"),target=box.querySelector("input");pick.disabled=target.disabled=locked;if(choices[row.id]?.target===undefined)target.value=row.target}};' +
    '' +
    'const change=()=>{rev++;apply.disabled=true;document.getElementById("save").disabled=true;document.getElementById("prepare").disabled=true;document.getElementById("prepared").replaceChildren();send("airReviewChange")};number.addEventListener("input",change);comment.addEventListener("input",change);' +
    'apply.addEventListener("click",()=>{apply.disabled=true;send("airReviewApply")});' +
    'let saved=false;const cancelButton=document.getElementById("cancel"),saveButton=document.getElementById("save"),undoButton=document.getElementById("undo");' +
    'cancelButton.addEventListener("click",()=>vscode.postMessage({type:"airReviewCancel"}));' +
    'saveButton.addEventListener("click",()=>{saveButton.disabled=true;send("airReviewSave")});' +
    'undoButton.addEventListener("click",()=>{undoButton.disabled=true;send("airReviewUndo")});' +
    'addEventListener("keydown",event=>{if(event.key==="Escape"&&!saved)vscode.postMessage({type:"airReviewCancel"})});' +
    'addEventListener("message",({data})=>{if(data.type!=="airReviewState"||data.rev!==rev)return;verdict.replaceChildren(...data.lines.map(text=>{const item=document.createElement("li");item.textContent=text;return item}));' +
    'showSprites(data.sprites,data.locked);showPalettes(data.palettes,data.locked);for(const [id,lines] of [["mapping",data.mapping],["prepared",data.prepared]])document.getElementById(id).replaceChildren(...lines.map(text=>el("li",{textContent:text})));' +
    'document.getElementById("preparing").hidden=!data.importing;prepareButton.disabled=!data.prepareReady;' +
    'saved=data.saved;document.getElementById("pair").hidden=!data.importing;saveButton.disabled=!data.saveReady;saveButton.hidden=data.saved;undoButton.hidden=!data.undoReady;undoButton.disabled=!data.undoReady;cancelButton.textContent=data.saved?"Close":"Cancel";' +
    'document.getElementById("pairStatus").replaceChildren(...data.pairLines.map(text=>el("li",{textContent:text})));' +
    'document.getElementById("before").textContent=data.before;document.getElementById("after").textContent=data.after;' +
    'number.disabled=comment.disabled=data.locked;apply.disabled=!data.ready});send("airReviewReady");</script></body></html>';
}

// `current()` says whether both Viewers and their files are still what was dropped. `closed(outcome)` runs once with
// 'applied', 'cancelled', 'closed', 'saved', 'restored' or 'incomplete'.
function open(content, { current, reason, closed, wrote = () => {} }) {
  const facts = describe(content), nonce = crypto.randomBytes(16).toString('base64');
  const panel = vscode.window.createWebviewPanel('ikemakerAirTransferReview', 'Review AIR Action ' + facts.item.actionNumber, vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
  const staged = { number: String(facts.item.actionNumber), comment: facts.comment, sprites: {}, acks: [] };
  // The verified candidate of exactly the staged values. Any change discards it.
  const held = { prepared: null };
  const acksFrom = value => Array.isArray(value) ? [...new Set(value.filter(key => typeof key === 'string' && key.length <= 40))].slice(0, 64).sort() : [];
  const sameAs = message => message.number.trim() === staged.number && JSON.stringify(decisionsFrom(message.sprites)) === JSON.stringify(staged.sprites) && JSON.stringify(acksFrom(message.acks)) === JSON.stringify(staged.acks);
  const known = new Set(content.analysis.spriteDependencies.map(sprite => sprite.id));
  const CHOICES = new Set(['', 'use', 'use-different', 'import']);
  // Only decisions about referenced sprites, in the offered values, are kept.
  const decisionsFrom = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {})
    .filter(([id, item]) => known.has(id) && CHOICES.has(item?.choice) && (item.target === undefined || (typeof item.target === 'string' && item.target.length <= 11)))
    .map(([id, item]) => [id, { choice: item.choice, ...(item.target === undefined ? {} : { target: item.target }) }]));
  let stale = false, outcome = 'closed', busy = false, gone = false, rev = 0, problem = '', shown = null;
  // The first change seen is kept, so that a later one cannot replace what made the review stale.
  let why = '';
  const holds = () => {
    if (!stale && !current()) { stale = true; why = reason?.() || ''; }
    return !stale;
  };
  // Once a write was attempted the review only reports it; it is never judged or saved again.
  let after = null;
  const report = () => Promise.resolve(panel.webview.postMessage({ type: 'airReviewState', rev, locked: true, ready: false, before: shown.before, after: shown.after,
    lines: ['See the save result below.'], sprites: shown.sprites, palettes: shown.palettes, mapping: shown.mapping, importing: true, prepareReady: false, prepared: [],
    saved: true, saveReady: false, undoReady: Boolean(after.undo) && !busy, pairLines: after.lines })).catch(() => {});
  const refresh = () => {
    if (gone || outcome === 'applied') return;
    if (after) return report();
    if (!holds()) shown = { ready: false, lines: ['The source, destination or a character DEF changed, or a Viewer closed. Cancel and drag again.', ...(why ? ['Reason: ' + why] : [])], before: shown?.before || '', after: shown?.after || '' };
    else shown = judge(content, staged.number, staged.comment, facts.comment, staged.sprites);
    if (stale) held.prepared = null;
    const unchecked = (shown.palettes || []).filter(palette => !staged.acks.includes(palette.key)).length;
    const state = { type: 'airReviewState', rev, locked: stale || busy, ready: shown.ready && !busy, before: shown.before, after: shown.after,
      lines: problem ? [problem, ...shown.lines] : shown.lines, sprites: shown.sprites || null, palettes: shown.palettes || [], mapping: shown.mapping || [],
      importing: Boolean(shown.importing), prepareReady: Boolean(shown.importPlan && shown.plan && !unchecked && !busy && !stale),
      prepared: held.prepared ? held.prepared.lines : shown.importing && unchecked ? ['Check each palette box above to enable Prepare.'] : [],
      saved: false, saveReady: Boolean(held.prepared) && !busy && !stale, undoReady: false, pairLines: problem && shown.importing ? [problem] : [] };
    Promise.resolve(panel.webview.postMessage(state)).catch(() => {});
  };
  const copy = async () => {
    busy = true; problem = ''; refresh();
    const decision = shown;
    try {
      if (!decision.ready) return;
      // While the confirmation is open the staged values are locked; a closed review or a changed file refuses.
      if (await apply(vscode, content, { ...decision, comment: staged.comment, names: facts.names, defNames: facts.defNames }, () => holds() && !gone)) { outcome = 'applied'; panel.dispose(); }
    } catch (error) { problem = error.message; }
    finally { busy = false; refresh(); }
  };
  // Only on request: build the destination SFF candidate, verify it, and keep it in memory beside the AIR text.
  const build = async () => {
    busy = true; problem = ''; held.prepared = null; refresh();
    const decision = shown;
    try {
      if (!decision.importPlan || !decision.plan || decision.palettes.some(palette => !staged.acks.includes(palette.key))) return;
      const built = await require('./air_gesture_candidate').prepare(content, decision.importPlan, () => holds() && !gone);
      if (!holds() || gone) return;
      const short = value => String(value).slice(0, 12);
      const air = decision.plan.outputText, pair = require('./air_gesture_candidate');
      held.prepared = Object.freeze({ rev, bytes: built.bytes, air, sha: built.sha, imports: built.imports, newPalettes: built.newPalettes, plan: decision.importPlan,
        sffKey: pair.fileKey(content.destination.sffPath), airKey: pair.fileKey(content.destination.filename), lines: [
        'Prepared and verified. Nothing is written yet; Save BOTH below writes it.',
        'Destination SFF candidate ' + short(built.sha) + ' (was ' + short(content.destination.sffFingerprint) + '): ' + built.originals + ' original sprites and ' + built.originalPalettes +
          ' original palettes unchanged in decoded pixels, palette, axis and order; ' + built.imports + ' imported; ' + built.newPalettes + ' new palette(s).',
        'Destination AIR text ' + short(crypto.createHash('sha256').update(air).digest('hex').toUpperCase()) + ': Action ' + decision.number + ' appended with the frame mapping above.',
        'Bound to these decisions and to the current AIR, DEF and SFF revisions. Any change discards it.'] });
    } catch (error) { problem = error.message; }
    finally { busy = false; refresh(); }
  };
  const pairFailed = error => {
    if (error.incomplete) { outcome = 'incomplete'; after = { lines: [error.message], undo: null }; wrote(outcome, ''); }
    else problem = error.message + ' Nothing was saved.';
  };
  const save = async () => {
    busy = true; problem = ''; refresh();
    const decision = shown, prepared = held.prepared;
    try {
      const result = await require('./air_gesture_pair').save(vscode, content, prepared, { decision: { ...decision, comment: staged.comment }, names: facts.names, defNames: facts.defNames,
        current: () => holds() && !gone && held.prepared === prepared });
      if (result) { outcome = 'saved'; held.prepared = null; after = { lines: [result.message, ...(result.refresh ? [result.refresh] : [])], undo: result.undo }; wrote(outcome, result.refresh); }
    } catch (error) { pairFailed(error); }
    finally { busy = false; refresh(); }
  };
  const restore = async () => {
    busy = true; refresh();
    try {
      const result = await after.undo(() => !gone);
      if (result) { outcome = 'restored'; after = { lines: [result.message, ...(result.refresh ? [result.refresh] : [])], undo: null }; wrote(outcome, result.refresh); }
    } catch (error) {
      if (error.incomplete) pairFailed(error);
      // Refused or rolled back: the saved pair is still in place, and Undo stays available to try again.
      else after = { ...after, lines: ['Undo was not done. ' + error.message, after.lines[0]] };
    } finally { busy = false; refresh(); }
  };
  const watch = vscode.workspace.onDidChangeTextDocument?.(() => refresh());
  panel.webview.onDidReceiveMessage(message => {
    if (message?.type === 'airReviewCancel') { if (!busy) { if (!after) outcome = 'cancelled'; panel.dispose(); } return undefined; }
    if (after) return message?.type === 'airReviewUndo' && !busy && after.undo ? restore() : undefined;
    if (busy || !Number.isSafeInteger(message?.rev) || typeof message.number !== 'string' || typeof message.comment !== 'string') return undefined;
    const number = message.number.trim(), comment = message.comment.replace(/[\r\n\0]/g, ' ').slice(0, 160);
    if (message.type === 'airReviewApply') {
      // Only the values whose preview was shown can be copied.
      return message.rev === rev && comment === staged.comment && sameAs(message) ? copy() : undefined;
    }
    if (message.type === 'airReviewSave') return held.prepared && held.prepared.rev === rev && message.rev === rev && comment === staged.comment && sameAs(message) ? save() : undefined;
    if (message.type === 'airReviewPrepare') return message.rev === rev && comment === staged.comment && sameAs(message) ? build() : undefined;
    if (message.type !== 'airReviewChange' && message.type !== 'airReviewReady') return undefined;
    if (message.type === 'airReviewChange') held.prepared = null;
    rev = message.rev; problem = ''; staged.number = number; staged.comment = comment; staged.sprites = decisionsFrom(message.sprites); staged.acks = acksFrom(message.acks);
    refresh();
    return undefined;
  });
  panel.onDidDispose(() => { gone = true; held.prepared = null; watch?.dispose(); closed(outcome); });
  panel.webview.html = html(content, facts, nonce);
  return { panel, refresh, staged, held };
}

module.exports = { open };
