'use strict';

// The editable review of one dragged sound: choose a destination group, index and name, hear both sides, see
// conflicts, then copy after a confirmation (snd_gesture_apply.js), or cancel. Only a free ID is offered.
const path = require('path');
const crypto = require('crypto');
const vscode = require('vscode');
const { soundBuffer, soundDataUri, soundPeaks } = require('./snd_reader');
const names = require('./snd_names');

const escapeHtml = value => String(value).replace(/[&<>"]/g, mark => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[mark]);
const script = value => JSON.stringify(value).replace(/</g, '\\u003c');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const storedName = (document, group, index) => document.sounds[group + ',' + index]?.name || '';

// What one physical entry is: position, which copy of its ID, format and the digest of its WAV bytes.
function facts(archive, entry) {
  const same = archive.entries.filter(other => other.group === entry.group && other.index === entry.index);
  const copy = same.findIndex(other => other.archiveIndex === entry.archiveIndex) + 1, wav = entry.wav, bytes = soundBuffer(archive, entry);
  const format = wav?.valid ? wav.sampleRate + ' Hz · ' + wav.channels + ' channel(s) · ' + wav.bitsPerSample + '-bit' +
    (wav.byteRate ? ' · ' + (wav.dataSize / wav.byteRate).toFixed(3) + ' s' : '') : 'not a readable WAV';
  return { text: entry.group + ',' + entry.index + ' · physical ' + entry.archiveIndex + ' · copy ' + copy + ' of ' + same.length +
    (same.length > 1 ? (copy === 1 ? ' · IKEMEN plays this one' : ' · IKEMEN plays copy 1, not this one') : ''),
    detail: format + ' · ' + bytes.length + ' bytes · SHA-256 ' + sha(bytes) };
}
const audio = (archive, entry) => { try { return soundDataUri(archive, entry); } catch (_) { return ''; } };
const peaks = (archive, entry) => { try { return soundPeaks(archive, entry, 300); } catch (_) { return []; } };

// The staged target against the destination as it was dropped on.
function judge(content, staged) {
  const { source, destination, analysis } = content, item = analysis.items[0], archive = destination.archive, lines = [], occupants = [];
  const whole = text => /^\d{1,10}$/.test(text.trim()) && Number(text) <= 2147483647 ? Number(text) : null;
  const group = whole(staged.group), index = whole(staged.index);
  if (group === null || index === null) return { lines: ['Enter a whole group and index from 0 to 2147483647.'], occupants, ready: false };
  let valid = true, free = false;
  try { names.setSound(names.empty(), group, index, staged.name); } catch (error) { valid = false; lines.push(error.message); }
  const taken = archive.entries.filter(entry => entry.group === group && entry.index === index);
  if (taken.length) {
    let next = index;
    while (archive.entries.some(entry => entry.group === group && entry.index === next)) next += 1;
    lines.push('Conflict: the destination already has sound ' + group + ',' + index + ' at physical ' + taken.map(entry => entry.archiveIndex).join(', ') +
      '. Next free index in group ' + group + ': ' + next + '.');
    for (const entry of taken.slice(0, 4)) occupants.push({ ...facts(archive, entry), audio: audio(archive, entry), peaks: peaks(archive, entry) });
  } else {
    // The existing planner is the authority on whether this identity can be taken.
    try {
      require('./snd_transfer_resolution_model').planSndTransferResolution({ analysis, destinationArchive: archive,
        decisions: [{ id: item.id, action: 'manual-identity', group, index }] });
      lines.push('Sound ' + group + ',' + index + ' is free in the destination.');
      free = true;
    } catch (error) { lines.push(error.message); }
  }
  // A stored name is never overwritten or inherited unnoticed: it must be typed as it is, or another ID chosen.
  const there = storedName(destination.namesDocument, group, index), sameName = there === staged.name.trim();
  if (there) lines.push((sameName ? 'The destination names list already has “' : 'Conflict: the destination names list already calls ' + group + ',' + index + ' “') + there + '”.');
  const bytes = sha(soundBuffer(source.archive, source.archive.entries[item.physicalIndex]));
  const twins = archive.entries.filter(entry => sha(soundBuffer(archive, entry)) === bytes);
  if (twins.length) lines.push('The destination already holds these exact WAV bytes: ' + twins.map(entry => entry.group + ',' + entry.index + ' at physical ' + entry.archiveIndex).join('; ') + '.');
  const gate = require('./snd_transfer_host').sndDestinationDuplicateGate(archive);
  if (gate) lines.push(gate.summary);
  if (destination.namesProblem) lines.push('Destination names could not be read: ' + destination.namesProblem);
  const ready = valid && free && !gate && !destination.namesProblem && (!there || sameName);
  if (taken.length) lines.push('Replacing is not available. Choose a free ID to copy.');
  return { lines, occupants, ready, group, index, name: staged.name, writeName: ready && !there && Boolean(staged.name.trim()) };
}

// Everything fixed at the moment of the drop.
function describe(content) {
  const { source, destination, analysis } = content, item = analysis.items[0], entry = source.archive.entries[item.physicalIndex];
  const short = require('./sff_gesture_service').shortLabels;
  const fileNames = short(source.filename, destination.filename);
  const defNames = source.ownerDef.toLowerCase() === destination.ownerDef.toLowerCase()
    ? [path.basename(source.ownerDef) + ' (the same file for both)', path.basename(destination.ownerDef) + ' (the same file for both)'] : short(source.ownerDef, destination.ownerDef);
  if (!fileNames || !defNames) throw new Error('The source and destination paths look the same in short form. Rename a folder so they differ.');
  return { item, entry, fileNames, defNames, name: storedName(source.namesDocument, entry.group, entry.index),
    sound: { ...facts(source.archive, entry), audio: audio(source.archive, entry), peaks: peaks(source.archive, entry) } };
}

function html(content, data, nonce) {
  const { source, destination } = content;
  const owner = (label, binding, at) => '<p><b>' + label + '</b> ' + escapeHtml(data.fileNames[at]) + ' · DEF ' + escapeHtml(data.defNames[at]) +
    '</p><p class="path">' + escapeHtml(binding.filename) + '<br>' + escapeHtml(binding.ownerDef) + '</p>';
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; media-src data:; style-src \'nonce-' + nonce + '\'; script-src \'nonce-' + nonce + '\'">' +
    '<style nonce="' + nonce + '">body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:0 12px}.path,.detail{font-size:smaller;opacity:.8;overflow-wrap:anywhere}label{display:inline-block;margin:0 12px 8px 0}canvas{display:block;width:100%;max-width:600px;height:60px;border:1px solid var(--vscode-panel-border,#777)}audio{display:block;margin:4px 0}</style></head><body>' +
    '<h2>Review SND sound transfer</h2><p role="note"><b>Nothing changes until you confirm. A confirmed copy writes the destination SND to disk at once.</b></p>' +
    owner('Source', source, 0) + owner('Destination', destination, 1) +
    '<h3>Source sound</h3><div id="source"></div>' +
    '<h3>Destination</h3><label>Group <input id="group" inputmode="numeric" value="' + data.entry.group + '"></label>' +
    '<label>Index <input id="index" inputmode="numeric" value="' + data.entry.index + '"></label>' +
    '<label>Sound name <input id="name" maxlength="160" value="' + escapeHtml(data.name) + '"></label>' +
    '<p class="detail">SND has no comment field. The name is kept beside the archive, not inside it.</p>' +
    '<ul id="verdict" role="status"></ul><div id="occupants"></div>' +
    '<ul id="result" role="alert"></ul><p><button id="copy" type="button" disabled>Copy sound…</button> <button id="undo" type="button" hidden>Undo copy</button> <button id="cancel" type="button">Cancel</button></p>' +
    '<script nonce="' + nonce + '">const vscode=acquireVsCodeApi(),group=document.getElementById("group"),index=document.getElementById("index"),name=document.getElementById("name"),copy=document.getElementById("copy"),undo=document.getElementById("undo"),cancel=document.getElementById("cancel");let rev=0,written=false;' +
    'const el=(tag,props)=>Object.assign(document.createElement(tag),props);' +
    'const draw=(canvas,peaks)=>{const ctx=canvas.getContext("2d");ctx.fillStyle=getComputedStyle(document.body).color;peaks.forEach((peak,at)=>{const tall=Math.max(1,peak*canvas.height);ctx.fillRect(at*canvas.width/peaks.length,(canvas.height-tall)/2,Math.max(1,canvas.width/peaks.length),tall)})};' +
    'const card=sound=>{const box=el("section",{});box.append(el("p",{textContent:sound.text}),el("p",{className:"detail",textContent:sound.detail}));' +
    'if(sound.peaks.length){const canvas=el("canvas",{width:600,height:60});canvas.setAttribute("aria-label","Waveform");box.append(canvas);draw(canvas,sound.peaks)}else box.append(el("p",{textContent:"No waveform can be drawn for this data."}));' +
    'if(sound.audio){const player=el("audio",{controls:true,src:sound.audio});box.append(player)}return box};' +
    'document.getElementById("source").append(card(' + script(data.sound) + '));' +
    'const send=type=>vscode.postMessage({type,rev,group:group.value,index:index.value,name:name.value});' +
    'for(const box of [group,index,name])box.addEventListener("input",()=>{rev++;copy.disabled=true;send("sndReviewChange")});' +
    'copy.addEventListener("click",()=>{copy.disabled=true;send("sndReviewCopy")});' +
    'undo.addEventListener("click",()=>{undo.disabled=true;send("sndReviewUndo")});' +
    'document.getElementById("cancel").addEventListener("click",()=>vscode.postMessage({type:"sndReviewCancel"}));' +
    'addEventListener("keydown",event=>{if(event.key==="Escape"&&!written)vscode.postMessage({type:"sndReviewCancel"})});' +
    'addEventListener("message",({data})=>{if(data.type!=="sndReviewState"||data.rev!==rev)return;document.getElementById("verdict").replaceChildren(...data.lines.map(text=>el("li",{textContent:text})));' +
    'document.getElementById("occupants").replaceChildren(...data.occupants.map(card));group.disabled=index.disabled=name.disabled=data.locked;' +
    'document.getElementById("result").replaceChildren(...data.result.map(text=>el("li",{textContent:text})));' +
    'written=data.written;copy.disabled=!data.ready;copy.hidden=written;undo.hidden=!data.undoReady;undo.disabled=!data.undoReady;cancel.textContent=written?"Close":"Cancel"});send("sndReviewReady");</script></body></html>';
}

// `changed()` says why the two Viewers or their files are no longer what was dropped, or ''; `strict()` also refuses
// a working source. `closed(outcome)` runs once with 'cancelled', 'closed', 'copied' or 'undone'.
function open(content, { changed, strict, wrote = () => {}, closed }) {
  const data = describe(content), nonce = crypto.randomBytes(16).toString('base64');
  const panel = vscode.window.createWebviewPanel('ikemakerSndTransferReview', 'Review SND sound ' + data.entry.group + ',' + data.entry.index, vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
  const staged = { group: String(data.entry.group), index: String(data.entry.index), name: data.name };
  let why = '', rev = 0, gone = false, outcome = 'closed', busy = false, result = [];
  // Once something was written the review only reports it; it is never judged or copied again.
  let written = null;
  const send = state => { if (!gone) Promise.resolve(panel.webview.postMessage({ type: 'sndReviewState', rev, result, ...state })).catch(() => {}); };
  const refresh = () => {
    if (gone) return;
    if (written) return send({ lines: written.lines, occupants: [], locked: true, ready: false, written: true, undoReady: Boolean(written.undo) && !busy });
    // The first change seen is final, so a later one cannot make the review look current again.
    why = why || changed();
    const shown = why ? { lines: ['The source, destination or a character DEF changed, or a Viewer closed. Cancel and drag again.', 'Reason: ' + why], occupants: [], ready: false } : judge(content, staged);
    send({ lines: shown.lines, occupants: shown.occupants, locked: Boolean(why) || busy, ready: shown.ready && !busy, written: false, undoReady: false });
  };
  const copy = async () => {
    why = why || changed();
    const plan = why ? null : judge(content, staged), approved = JSON.stringify(staged);
    if (!plan?.ready) return refresh();
    busy = true; result = []; refresh();
    try {
      const apply = require('./snd_gesture_apply'), viewer = require('./snd_viewer');
      await viewer.holdSndViewer(content.destination.panel, async () => {
        const done = await apply.copy(content, plan, { facts: data, still: () => gone ? 'The review was closed.' : JSON.stringify(staged) !== approved ? 'The reviewed values changed.' : (why = why || strict()) });
        if (done.cancelled) { result = ['Not copied. Nothing was written.']; return; }
        written = { lines: done.lines, undo: viewer.recordSndCopy(content.destination.panel, done.files) };
        outcome = 'copied';
        viewer.refreshSndViewersOf(content.destination.filename);
        wrote(outcome);
      });
    } catch (error) { result = [error.message]; }
    finally { busy = false; refresh(); }
  };
  const undo = async () => {
    if (!written?.undo) return;
    busy = true; result = []; refresh();
    try {
      const apply = require('./snd_gesture_apply');
      apply.assertPlainFile(content.destination.filename, 'destination SND');
      await written.undo();
      written = { lines: ['Undone: the destination SND is as it was before the copy.'], undo: null };
      outcome = 'undone';
      wrote(outcome);
    } catch (error) { result = ['Undo refused, nothing was restored: ' + error.message]; }
    finally { busy = false; refresh(); }
  };
  const listener = panel.webview.onDidReceiveMessage(message => {
    if (message?.type === 'sndReviewCancel') { if (!written) outcome = 'cancelled'; panel.dispose(); return undefined; }
    if (!['sndReviewReady', 'sndReviewChange', 'sndReviewCopy', 'sndReviewUndo'].includes(message?.type)) return undefined;
    if (!Number.isSafeInteger(message.rev) || message.rev < rev || ![message.group, message.index, message.name].every(value => typeof value === 'string' && value.length <= 400)) return undefined;
    if (message.type === 'sndReviewUndo') return busy ? undefined : undo();
    const same = message.group === staged.group && message.index === staged.index && message.name === staged.name;
    // A copy is only for the values this page was last judged on.
    if (message.type === 'sndReviewCopy') return !busy && !written && same && message.rev === rev ? copy() : undefined;
    rev = message.rev;
    Object.assign(staged, { group: message.group, index: message.index, name: message.name });
    return refresh();
  });
  panel.onDidDispose(() => { gone = true; listener.dispose(); closed(outcome); });
  panel.webview.html = html(content, data, nonce);
  return { panel, refresh };
}

module.exports = { open, judge };
