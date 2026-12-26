'use strict';

const presentation = require('./viewer_presentation');
const contextHelp = require('./viewer_context_help');
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const model = require('./snd_audio_processing');
const auditionView = require('./snd_audio_audition');
const waveformReview = require('./snd_waveform_review');
const { fileStamp } = require('./sff_workspace_destinations');
const { rangeValid } = require('./snd_waveform_actions');
const {
    soundBuffer,
    wavInfo
} = require('./snd_reader');

const SETTINGS_KEY = 'ikemen.snd.effectPreferences';
const OPERATION_GROUPS = [
    ['Level', ['volume','normalize','loudness','fadeIn','fadeOut']],
    ['Time & Pitch', ['pitch','tempo','speed','reverse']],
    ['Effects', ['echo']],
    ['Trim', ['trimSilence','trimSelection','removeSelection','fillSilence','insertSilence']],
    ['Format', ['resample','bitDepth','mono','downsample']]
];
const effectDefaults = {
    volume:{percent:125,crossfadeMilliseconds:5}, normalize:{crossfadeMilliseconds:5},
    reverse:{crossfadeMilliseconds:5}, loudness:{amount:50,crossfadeMilliseconds:5},
    pitch:{semitones:3,crossfadeMilliseconds:5}, tempo:{percent:125,crossfadeMilliseconds:5},
    speed:{percent:125,crossfadeMilliseconds:5}, fadeIn:{seconds:.1,equalPower:0}, fadeOut:{seconds:.1,equalPower:0},
    echo:{seconds:.25,decayPercent:50,repeats:3,autoRepeats:0,echoThresholdDb:-40}, trimSilence:{thresholdDb:-40,leadingSeconds:0,trailingSeconds:0},
    insertSilence:{leadingSeconds:.1,trailingSeconds:.1}, resample:{rate:22050,resampleDither:0},
    downsample:{rate:44100}, bitDepth:{bits:16,dither:0}
};

function numericSettings(operation, options) {
    const values = {};
    for (const [key, fallback] of Object.entries(effectDefaults[operation] || {})) {
        const value = options?.[key];
        values[key] = value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : fallback;
    }
    return values;
}

function availableEncoder(command) {
    if (typeof command !== 'string' || !command) return false;
    const direct = path.isAbsolute(command) || command.includes('/') || command.includes(path.sep);
    const directories = direct ? [''] : (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const names = process.platform === 'win32' && !path.extname(command) ? [command + '.exe', command] : [command];
    return directories.some(dir => names.some(name => {
        const file = dir ? path.join(dir, name) : name;
        try {
            fs.accessSync(file, fs.constants.X_OK);
            return fs.statSync(file).isFile();
        } catch { return false; }
    }));
}

function targetRows(archive, indices, edited) {
    return [...new Set(indices)].map(index=>{
        const entry=archive.entries[index], bytes=edited?.get(index), format=bytes ? wavInfo(bytes) : entry.wav;
        return { index, identity:entry.identity, rate:format.sampleRate, integerPcm:(format.effectiveFormat??format.format)===1 };
    });
}

function html(archive, indices, range = {}, preferences = {}, encoderReady = true, markedScope = false, activeIndex, preselection = null) {
    const remembered = Object.fromEntries(Object.keys(effectDefaults).map(operation => [operation, numericSettings(operation, preferences[operation])]));
    const selectedRange = ['start','end'].map(id=>Number.isFinite(range[id]) ? String(range[id]) : '');
    const escape = value => String(value).replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    } [c]));
    return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
${presentation.style()}${contextHelp.style()}
*{box-sizing:border-box}html{scroll-padding-block-end:58px}body{margin:0;padding:8px;font:var(--vscode-font-size,13px) var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);background:var(--vscode-editor-background)}
body:is(.vscode-dark,.vscode-high-contrast){color-scheme:dark}body:is(.vscode-light,.vscode-high-contrast-light){color-scheme:light}
h1{font-size:17px;margin:0}h2{font-size:13px;margin:0 0 6px}h3{font-size:12px;margin:9px 0 4px}p{margin:5px 0}
button,input,select{font:inherit;min-width:0;max-width:100%;padding:4px 6px;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}
button{cursor:pointer;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
button:disabled{cursor:default;opacity:.6}button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}
button:not(:disabled):hover{background:var(--vscode-button-secondaryHoverBackground,var(--vscode-list-hoverBackground))}
.process-header,.audio-actions,.sound-presentation,.process-footer{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.process-header{justify-content:space-between}
.process-layout{display:grid;grid-template-columns:minmax(165px,.8fr) minmax(220px,1.25fr) minmax(235px,1fr);grid-template-areas:"operations audition properties";gap:6px;align-items:start;margin-top:6px}
.process-pane{min-width:0;padding:7px;border:1px solid var(--vscode-panel-border)}
.operations{grid-area:operations}.properties{grid-area:properties}.audition{grid-area:audition}
#operation details{margin:0;border:0}
#operation summary{cursor:pointer;padding:2px 6px;font-size:12px;font-weight:600;line-height:1.2;background:var(--vscode-sideBarSectionHeader-background,var(--vscode-button-secondaryBackground));color:var(--vscode-sideBarSectionHeader-foreground,var(--vscode-foreground))}
.operation-rows{display:block}
#operation .operation-rows button{display:flex;align-items:center;justify-content:space-between;gap:4px;width:100%;min-height:19px;padding:1px 6px 1px 20px;border:0;text-align:left;line-height:1.2;overflow-wrap:anywhere;background:transparent;color:var(--vscode-foreground)}
#operation .operation-rows button:not(:disabled):not([aria-checked=true]):hover{background:var(--vscode-list-hoverBackground,var(--vscode-button-secondaryHoverBackground))}
#operation .operation-rows [aria-checked=true]{background:var(--vscode-list-activeSelectionBackground,var(--vscode-list-hoverBackground));color:var(--vscode-list-activeSelectionForeground,var(--vscode-foreground));box-shadow:inset 3px 0 var(--vscode-focusBorder)}
.operation-engine{flex:none;white-space:nowrap;font-size:10px;color:var(--vscode-descriptionForeground)}
@media(min-height:720px){#operation .operation-rows button,#operation summary{min-height:21px}}
@media(pointer:coarse){#operation .operation-rows button,#operation summary{min-height:34px}}
.audio-settings{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,115px),1fr));gap:5px;margin-block:5px}
.audio-settings label,.audition > label{display:grid;gap:3px;align-content:start}
.check{display:flex!important;align-items:flex-start;gap:4px;grid-column:1/-1}
.check input{margin:2px 0 0;flex:none}
.process-pane audio{display:block;width:100%;max-width:100%;min-width:0;height:38px;margin:4px 0}
.audition-wave{display:block;width:100%;height:clamp(48px,9vh,92px);background:var(--vscode-editor-background);border:1px solid var(--vscode-panel-border)}
.audition-meta,.audition-range{font-size:11px;color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}
.audio-actions label{display:inline-flex;align-items:center;gap:3px}
.process-footer{position:sticky;z-index:2;bottom:0;padding:6px 0;background:var(--vscode-editor-background);border-top:1px solid var(--vscode-panel-border);margin-top:6px}
#preview,#apply:not(:disabled){background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
#status{max-height:14rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:8px 0 0;color:var(--vscode-descriptionForeground)}
.operation-note,.process-note{color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}
[hidden]{display:none!important}
@media(max-width:760px){.process-layout{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:"operations properties" "audition audition"}}
@media(max-width:360px){.process-layout{grid-template-columns:minmax(0,1fr);grid-template-areas:"operations" "properties" "audition"}}
</style></head><body>
<header class="process-header"><h1>Process Audio · Review</h1><div class="sound-presentation" role="group" aria-label="Viewer display">${presentation.chooserHtml()}</div></header>
<p id="selectedSoundIds">Selected IDs: ${indices.map(i=>escape(archive.entries[i].identity)).join(' · ')}</p>
<p class="process-note">Preview creates derived WAV samples. Apply changes this SND binary. Source WAVs and build manifests stay unchanged.</p>
<main class="process-layout">
<section class="process-pane operations" aria-labelledby="operationTitle">
  <h2 id="operationTitle">Operation</h2>
  ${encoderReady?'':'<p class="operation-note" id="encoderStatus">FFmpeg operations are unavailable. Set the FFmpeg path in IKeMaker settings and reopen Process Audio.</p>'}
  <div id="operation" role="radiogroup" aria-labelledby="operationTitle">
    ${OPERATION_GROUPS.map(([group,ids])=>`<details open><summary>${escape(group)}</summary><div class="operation-rows">${ids.map(id=>{
        const external=model.FFMPEG_OPERATIONS.includes(id), unavailable=external&&!encoderReady;
        return `<button type="button" role="radio" aria-checked="${id==='volume'}" aria-controls="operationProperties" data-operation="${id}" data-label="${escape(model.OPERATIONS[id])}" tabindex="${id==='volume'?0:-1}"${unavailable?' disabled aria-describedby="encoderStatus"':''}>${escape(model.OPERATIONS[id])}${external?'<span class="operation-engine">FFmpeg</span>':''}</button>`;
    }).join('')}</div></details>`).join('')}
  </div>
</section>
<section class="process-pane properties" aria-labelledby="propertiesTitle" id="operationProperties">
  <h2 id="propertiesTitle"></h2>
  <p class="operation-note" id="operationNote" hidden></p>
  <p class="operation-note" id="markedRangeScope" hidden>The same A–B elapsed times apply to all listed target IDs, including marks hidden by Viewer filters.</p>
  <div class="audio-settings">
    <label><span data-field-label="percent">Percent</span><input id="percent" type="number" value="125" min="0" max="1000"></label>
    <label>Loudness amount<input id="amount" type="number" value="50" min="1" max="100"></label>
    <label>Pitch semitones<input id="semitones" type="number" value="3" min="-24" max="24" step=".1"></label>
    <label><span data-field-label="seconds">Seconds</span><input id="seconds" type="number" value=".1" step=".01" min="0" max="30"></label>
    <label>Fade curve<select id="equalPower"><option value="0">Linear</option><option value="1">Equal power</option></select></label>
    <label>Echo decay percent<input id="decayPercent" type="number" value="50" min="0" max="100"></label>
    <label>Repeat mode<select id="autoRepeats"><option value="0">Fixed count</option><option value="1">Until quiet (up to 16)</option></select></label>
    <label>Echo cutoff (dBFS)<input id="echoThresholdDb" type="number" min="-100" max="0" value="-40"></label>
    <label>Echo repeats<input id="repeats" type="number" value="3" min="1" max="16"></label>
    <label><span data-field-label="rate">Sample rate (Hz)</span><input id="rate" type="number" value="22050" min="4000" max="192000"></label>
    <label>Bit depth<select id="bits"><option>8</option><option selected>16</option><option>24</option></select></label>
    <label>Resample dither<select id="resampleDither" aria-describedby="operationNote"><option value="0">Off</option><option value="1">Triangular (TPDF)</option></select></label>
    <label>Dither when reducing bit depth<select id="dither"><option value="0">Off</option><option value="1">Triangular (TPDF)</option></select></label>
    <label>Silence threshold (dB)<input id="thresholdDb" type="number" value="-50" min="-100" max="0"></label>
    <label><span data-field-label="leadingSeconds">Leading silence (seconds)</span><input id="leadingSeconds" type="number" value=".1" min="0" max="60" step=".01"></label>
    <label><span data-field-label="trailingSeconds">Trailing silence (seconds)</span><input id="trailingSeconds" type="number" value=".1" min="0" max="60" step=".01"></label>
    <label class="check"><input id="all" type="checkbox">Inspect every sound in the archive</label>
    <label class="check"><input id="range" type="checkbox">Apply effect only to selected range</label>
    <label>Selection start (seconds)<input id="start" type="number" value="${Number(range.start)||0}" step=".000001" min="0"></label>
    <label>Selection end (seconds)<input id="end" type="number" value="${Number(range.end)||archive.entries[indices[0]].wav.durationSeconds}" step=".000001" min="0"></label>
    <label>Edge crossfade (milliseconds)<input id="crossfadeMilliseconds" type="number" value="5" min="0" max="100" step=".1"></label>
  </div>
  <p data-ikm-help="Audio processing operations">Pitch preserves duration. Tempo preserves pitch. Speed changes both. Loudness uses linked attack/release envelope gain with the original peak preserved. LUFS is gated K-weighted integrated loudness. Silent or below-gate audio is reported separately. The range uses floor(start) and ceil(end) sample boundaries. Range effects preserve outside samples. Tempo and speed relocate the unchanged suffix. Edge crossfade defaults to 5 ms, skips file boundaries and does not apply to fades. Echo mixes selected repeats into the underlying sound. Gain and echo can clip. Format conversions, Trim Silence and Insert Silence affect the whole entry.</p>
  <div class="audio-actions"><button id="preview">Preview operation</button><button id="keep" disabled>Keep preview in edit chain</button></div>
  <h3>Edit chain</h3>
  <div class="audio-actions"><button id="commitChain" disabled>Commit kept edits</button><button id="resetChain" disabled>Reset kept edits</button></div>
  <pre id="status" role="status">Choose an operation, then Preview.</pre>
</section>
<section class="process-pane audition" aria-label="Original and processed audio">
  <label>Audition sound<select id="sound"></select></label>
  <h3>Original</h3><p class="audition-meta" id="originalInfo"></p>
  <canvas class="audition-wave" id="originalWave" width="480" height="88" role="img" aria-label="Original waveform" aria-describedby="originalInfo auditionRange"></canvas>
  <p class="audition-range" id="auditionRange" hidden></p>
  <audio id="original" aria-label="Original audio" controls preload="metadata"></audio>
  <div class="audio-actions"><button data-play="original" aria-label="Play original audio" title="Play original audio" data-ikm-action-icon="▶" disabled><span data-ikm-action-label>Play</span></button>
  <button data-stop="original" aria-label="Stop original audio" title="Stop original audio" data-ikm-action-icon="■" disabled><span data-ikm-action-label>Stop</span></button><label><input data-loop="original" type="checkbox">Loop original</label></div>
  <h3>Processed WAV</h3><p class="audition-meta" id="processedInfo">Preview an operation to compare audio.</p>
  <canvas class="audition-wave" id="processedWave" width="480" height="88" role="img" aria-label="Processed waveform" aria-describedby="processedInfo"></canvas>
  <audio id="processed" aria-label="Processed audio" controls preload="metadata"></audio>
  <div class="audio-actions"><button data-play="processed" aria-label="Play processed audio" title="Play processed audio" data-ikm-action-icon="▶" disabled><span data-ikm-action-label>Play</span></button>
  <button data-stop="processed" aria-label="Stop processed audio" title="Stop processed audio" data-ikm-action-icon="■" disabled><span data-ikm-action-label>Stop</span></button><label><input data-loop="processed" type="checkbox">Loop processed</label></div>
</section>
</main>
<footer class="process-footer"><button id="apply" disabled>Apply reviewed audio to SND</button><button id="saveDerived" disabled>Save derived WAV…</button><button id="cancel">Cancel</button></footer>
<script>
const vscode=acquireVsCodeApi();
${presentation.clientScript({vscodeVariable:'vscode'})}${contextHelp.clientScript()}
${auditionView.clientScript()}
const q=id=>document.getElementById(id);
const operations=[...q('operation').querySelectorAll('[data-operation]')];
const settings=${JSON.stringify(remembered)};
const markedScope=${markedScope===true};
const preselection=${JSON.stringify(preselection)};
const explicitRangeOperations=new Set(${JSON.stringify([...model.EXPLICIT_RANGE_OPERATIONS])});
const operationFields={
  volume:['percent','range','start','end','crossfadeMilliseconds'],
  normalize:['range','start','end','crossfadeMilliseconds'],
  loudness:['amount','range','start','end','crossfadeMilliseconds'],
  fadeIn:['seconds','equalPower','range','start','end'],
  fadeOut:['seconds','equalPower','range','start','end'],
  pitch:['semitones','range','start','end','crossfadeMilliseconds'],
  tempo:['percent','range','start','end','crossfadeMilliseconds'],
  speed:['percent','range','start','end','crossfadeMilliseconds'],
  reverse:['range','start','end','crossfadeMilliseconds'],
  echo:['seconds','decayPercent','autoRepeats','echoThresholdDb','repeats','range','start','end'],
  trimSilence:['thresholdDb','leadingSeconds','trailingSeconds'],trimSelection:['start','end'],removeSelection:['start','end'],fillSilence:['start','end'],
  insertSilence:['leadingSeconds','trailingSeconds'],resample:['rate','resampleDither'],bitDepth:['bits','dither'],
  mono:[],downsample:['rate','all']
};
const fields=[...new Set(Object.values(operationFields).flat())];
let operation=operations[0],revision=0,review=null,chainRevision=0,chainCount=0,previewInFlight=null;
let targets=${JSON.stringify(targetRows(archive,indices))}, keptTargets=[], currentClip=null, currentRequest=null, auditionSequence=0;
let preferredIndex=${Number.isSafeInteger(activeIndex) ? activeIndex : 'null'};
let reviewKept=false;
const rangeFields=['start','end'];
let explicitRange=${JSON.stringify(selectedRange)}, otherRange=rangeFields.map(id=>q(id).value);

function setAuditionActions(id,ready){
  for (const control of document.querySelectorAll('[data-play="'+id+'"],[data-stop="'+id+'"]')) control.disabled=!ready;
}

function syncChainActions(){
  const disabled=chainCount===0 || previewInFlight!==null;
  q('commitChain').disabled=disabled;
  q('resetChain').disabled=disabled;
}

function invalidate(){
  revision++;
  vscode.postMessage({type:'processAudioRevision',revision});
  review=null;
  for (const id of ['apply','keep','saveDerived']) q(id).disabled=true;
  setTargets();
  q('status').textContent=previewInFlight===null ?
    'Settings changed. Preview again before Apply.' : 'Settings changed. Waiting for the previous preview to finish.';
}

function showProperties(){
  const op=operation.dataset.operation, visible=operationFields[op];
  const enforcedRange=preselection?.operation===op && preselection.range;
  if (enforcedRange) q('range').checked=true;
  q('range').disabled=Boolean(enforcedRange);
  const range=q('range').checked;
  const rangeRequired=op==='trimSelection' || explicitRangeOperations.has(op);
  q('propertiesTitle').textContent=operation.dataset.label;
  q('markedRangeScope').hidden=!markedScope || !(rangeRequired || range && visible.includes('range'));
  for (const id of fields) {
    let show=visible.includes(id);
    if ((id==='echoThresholdDb' && q('autoRepeats').value!=='1') || (id==='repeats' && q('autoRepeats').value==='1')) show=false;
    if (['start','end','crossfadeMilliseconds'].includes(id) && !rangeRequired && !range) show=false;
    if (id==='seconds' && range && ['fadeIn','fadeOut'].includes(op)) show=false;
    q(id).closest('label').hidden=!show;
  }
  const labels={percent:{volume:'Volume percent',tempo:'Tempo percent',speed:'Speed percent'},
    seconds:{echo:'Delay (seconds)'},rate:{downsample:'Downsample threshold (Hz)'},
    leadingSeconds:{trimSilence:'Keep leading silence (seconds)'},
    trailingSeconds:{trimSilence:'Keep trailing silence (seconds)'}};
  const defaults={percent:'Percent',seconds:'Fade duration (seconds)',rate:'Sample rate (Hz)',
    leadingSeconds:'Leading silence (seconds)',trailingSeconds:'Trailing silence (seconds)'};
  for (const [id,names] of Object.entries(labels)) document.querySelector('[data-field-label="'+id+'"]').textContent=names[op] || defaults[id];
  q('percent').min=op==='volume'?0:25;
  q('percent').max=op==='volume'?1000:400;
  let note={trimSilence:'Keep up to the requested original silence at each end, in whole sample frames.',trimSelection:'Keep the selected samples.',removeSelection:'Set A and B. Remove those samples and join the audio before A to the audio after B.',
    fillSilence:'Set A and B. Silence those samples on every channel without changing the duration.',
    insertSilence:'Add silent samples at the beginning, end, or both.',
    mono:'Preview a mono mix of the selected sounds.'}[op] || '';
  if(op==='resample'){
    const rate=Number(q('rate').value), validRate=Number.isInteger(rate) && rate>=4000 && rate<=192000;
    const scope=targets.map(target=>keptTargets.find(row=>row.index===target.index) || target);
    const changing=scope.filter(row=>row.rate!==rate);
    const eligible=changing.filter(row=>row.integerPcm);
    q('resampleDither').disabled=!validRate || !eligible.length;
    note=!validRate ? 'Enter a whole sample rate from 4000 to 192000 Hz.' :
      !changing.length ? 'All targets already use this sample rate. No conversion or dither is needed.' :
      !eligible.length ? 'The targets changing rate are floating point. Dither applies only to integer PCM output.' :
      'Resample each entire clip that changes rate. Triangular dither applies only to integer PCM output.';
  }
  q('operationNote').textContent=note;
  q('operationNote').hidden=!note;
  drawAudition();
}

function loadEffectSettings(){
  for(const [id,value] of Object.entries(settings[operation.dataset.operation] || {})) q(id).value=String(value);
}

const visibleOperations=()=>operations.filter(row=>!row.disabled && row.closest('details').open);
function syncOperationFocus(){
  const visible=visibleOperations();
  const anchor=visible.includes(operation) ? operation : visible[0];
  for (const row of operations) {
    row.tabIndex=row===anchor ? 0 : -1;
    row.setAttribute('aria-checked',String(row===operation));
  }
}
function chooseOperation(row){
  if(row.disabled || row===operation) return;
  const explicit=explicitRangeOperations.has(row.dataset.operation), wasExplicit=explicitRangeOperations.has(operation.dataset.operation);
  if(explicit && !wasExplicit){
    otherRange=rangeFields.map(id=>q(id).value);
    rangeFields.forEach((id,index)=>{q(id).value=explicitRange[index];});
  }else if(wasExplicit && !explicit){
    explicitRange=rangeFields.map(id=>q(id).value);
    rangeFields.forEach((id,index)=>{q(id).value=otherRange[index];});
  }
  operation=row;
  syncOperationFocus();
  loadEffectSettings();
  invalidate();
  showProperties();
}
for (const row of operations) {
  row.onclick=()=>chooseOperation(row);
  row.onkeydown=event=>{
    const direction={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[event.key];
    if(!direction && event.key!=='Home' && event.key!=='End') return;
    const visible=visibleOperations(), index=visible.indexOf(row);
    if(index<0) return;
    event.preventDefault();
    const next=event.key==='Home'?visible[0]:event.key==='End'?visible.at(-1):visible[(index+direction+visible.length)%visible.length];
    chooseOperation(next);
    next.focus();
  };
}
for (const group of q('operation').querySelectorAll('details')) group.addEventListener('toggle',syncOperationFocus);
for (const id of fields) {
  const update=()=>{
    if (Object.hasOwn(settings[operation.dataset.operation] || {},id)) settings[operation.dataset.operation][id]=q(id).value;
    invalidate();
    showProperties();
  };
  if(q(id).type==='number') q(id).oninput=update;
  else q(id).onchange=update;
}
const initialOperation=operations.find(row=>row.dataset.operation===preselection?.operation && !row.disabled);
if (initialOperation) {
  operation=initialOperation;
  if (explicitRangeOperations.has(operation.dataset.operation)) rangeFields.forEach((id,index)=>{q(id).value=explicitRange[index];});
  syncOperationFocus();
}
loadEffectSettings();
showProperties();

q('keep').onclick=()=>vscode.postMessage({type:'keep',revision});
q('commitChain').onclick=()=>{
  if(!q('commitChain').disabled) vscode.postMessage({type:'commitChain',chainRevision,revision});
};
q('resetChain').onclick=()=>{
  if(q('resetChain').disabled)return;
  invalidate();
  vscode.postMessage({type:'resetChain',revision});
};
q('saveDerived').onclick=()=>{
  if(!q('saveDerived').disabled && currentClip) vscode.postMessage({type:'saveDerived',revision,index:currentClip.index,requestId:currentClip.requestId});
};
q('apply').onclick=()=>{q('apply').disabled=true;vscode.postMessage({type:'apply',revision});};
q('cancel').onclick=()=>vscode.postMessage({type:'cancel'});
q('preview').onclick=()=>{
  invalidate();
  previewInFlight=revision;
  q('preview').disabled=true;
  syncChainActions();
  q('status').textContent='Preparing '+operation.dataset.label+' preview…';
  const options={operation:operation.dataset.operation};
  for (const id of fields) options[id]=['all','range'].includes(id)?q(id).checked:q(id).value;
  if (q('resampleDither').disabled) options.resampleDither='0';
  vscode.postMessage({type:'preview',revision,options});
};
function setTargets(){
  const rows=review?.items || [...new Map([...targets,...keptTargets].map(target=>[target.index,target])).values()];
  const selected=rows.some(target=>target.index===preferredIndex) ? preferredIndex : rows[0]?.index;
  q('sound').replaceChildren(...rows.map(target=>new Option(target.identity+' · archive row '+(target.index+1),String(target.index))));
  q('sound').disabled=!rows.length;
  q('sound').value=String(selected);
  requestAudition();
}

function syncReviewActions(){
  const matched=review && currentClip?.reviewRevision===review.revision &&
    currentClip.index===Number(q('sound').value) && currentClip.processed;
  q('apply').disabled=!matched;
  q('saveDerived').disabled=!matched;
  q('keep').disabled=!matched || reviewKept;
}

function loadPlayer(id,clip){
  const audio=q(id);
  audio.pause();
  if (clip?.uri) audio.src=clip.uri;
  else {
    audio.removeAttribute('src');
    audio.load();
  }
  setAuditionActions(id,Boolean(clip?.uri));
}

function requestAudition(){
  if (!q('sound').value) return;
  const index=Number(q('sound').value);
  preferredIndex=index;
  const reviewRevision=review?.revision ?? null;
  const keptRevision=reviewRevision===null && keptTargets.some(target=>target.index===index) ? chainRevision : null;
  if(currentRequest?.index===index && currentRequest.reviewRevision===reviewRevision && currentRequest.keptRevision===keptRevision) return;
  currentRequest={index,reviewRevision,keptRevision,requestId:++auditionSequence};
  currentClip=null;
  for(const id of ['original','processed']){
    loadPlayer(id,null);
    q(id+'Info').textContent=id==='original'?'Loading original audio…':
      reviewRevision!==null || keptRevision!==null?'Loading processed audio…':'Preview an operation to compare audio.';
  }
  drawAudition();
  syncReviewActions();
  vscode.postMessage({type:'auditionClip',...currentRequest});
}

function drawAudition(){
  const source=currentClip?.original, result=currentClip?.processed, note=q('auditionRange');
  const op=operation.dataset.operation, a=q('start').value, b=q('end').value;
  const useRange=explicitRangeOperations.has(op) || op==='trimSelection' ||
    q('range').checked && operationFields[op].includes('range');
  const onKept=currentClip?.keptRevision!=null;
  const base=onKept ? result : source;
  let range;
  note.hidden=true;
  if (useRange && a!=='' && b!=='' && Number(b)>Number(a) && base) {
    if (review?.items.find(target=>target.index===currentClip.index)?.fromKept) {
      note.textContent='A–B '+a+'–'+b+' s applies to the kept input of this preview.';
      note.hidden=false;
    } else try {
      range=auditionSampleRange(base,{start:a,end:b});
      note.textContent='A–B '+a+'–'+b+' s · frames '+range.start+'–'+range.end+' (end exclusive) on '+(onKept?'kept audio':'original');
      note.hidden=false;
    } catch (_) { /* Out-of-bounds ranges are reported by Preview. */ }
  }
  paintAuditionWave(q('originalWave'),source,onKept?null:range,q('original').currentTime,false);
  paintAuditionWave(q('processedWave'),result,onKept?range:null,q('processed').currentTime,true);
}

function showClip(message){
  if(!currentRequest || message.requestId!==currentRequest.requestId || message.index!==currentRequest.index ||
      message.reviewRevision!==currentRequest.reviewRevision || message.keptRevision!==currentRequest.keptRevision ||
      currentClip?.requestId===message.requestId) return;
  currentClip=message;
  for(const id of ['original','processed']){
    const clip=message[id];
    const identity=(id==='processed' && message.keptRevision!==null?'Kept result · ':'')+
      message.identity+' · archive row '+(message.index+1);
    q(id+'Info').textContent=message.error || (clip ? identity+' · '+clip.sampleRate+' Hz · '+clip.bitsPerSample+
      '-bit · '+clip.channels+' ch · '+clip.durationSeconds.toFixed(3)+' s · '+clip.frames+' frames'+
      (clip.audioUnavailable?' · '+clip.audioUnavailable:'')+(!clip.peaks.length?' · Waveform unavailable.':'') :
      id==='original'?'Original audio is unavailable.':'Preview an operation to compare audio.');
    loadPlayer(id,clip);
  }
  drawAudition();
  syncReviewActions();
  if (review && !q('apply').disabled) vscode.postMessage({type:'processAudioReviewDisplayed',revision:review.revision,index:message.index,requestId:message.requestId});
}
q('sound').onchange=requestAudition;
for(const id of ['original','processed']){
  q(id).addEventListener('play',()=>q(id==='original'?'processed':'original').pause());
  q(id).addEventListener('timeupdate',drawAudition);
}
for(const button of document.querySelectorAll('[data-play]')) button.onclick=()=>q(button.dataset.play).play();
for(const button of document.querySelectorAll('[data-stop]')) button.onclick=()=>{
  const audio=q(button.dataset.stop);
  audio.pause();
  audio.currentTime=0;
};
for(const input of document.querySelectorAll('[data-loop]')) input.onchange=()=>q(input.dataset.loop).loop=input.checked;

addEventListener('message',event=>{
  const message=event.data;
  if(message.type==='auditionClipResult'){showClip(message);return;}
  if(message.type==='previewSettled'){
    if(previewInFlight===null || message.revision!==previewInFlight)return;
    previewInFlight=null;
    q('preview').disabled=false;
    syncChainActions();
    if(message.revision!==revision) q('status').textContent=chainCount ?
      'Settings changed. Preview them again, or commit or reset the kept edits.' :
      'Settings changed. Preview again before Apply.';
    else if(message.error) q('status').textContent=message.error;
    return;
  }
  if(message.revision!==revision) return;
  if(message.type==='chain'){
    chainRevision=message.chainRevision;
    chainCount=message.count;
    keptTargets=message.targets || [];
    reviewKept=Boolean(chainCount && review);
    syncChainActions();
    q('keep').disabled=true;
    q('status').textContent=chainCount ?
      chainCount+' kept operation(s). Preview another operation on the kept result, commit, or reset.' :
      'Kept edits cleared. Preview an operation to review a new result.';
    if(!review) setTargets();
    if (operation.dataset.operation==='resample') showProperties();
  }
  if(message.type==='saved') q('status').textContent='Saved derived WAV: '+message.path;
  if(message.type==='error') q('status').textContent=message.message;
  if(message.type==='review'){
    if(message.selectedIds) q('selectedSoundIds').textContent='Selected IDs: '+message.selectedIds.join(' · ');
    if(message.targets) targets=message.targets;
    review=message;
    reviewKept=false;
    q('status').textContent=message.summary;
    setTargets();
  }
});
vscode.postMessage({type:'recoveryReady'});
setTargets();
</script></body></html>`;
}

function open({
    archive,
    indices,
    activeIndex,
    range,
    markedScope,
    preselection,
    origin,
    storage,
    apply
}) {
    const encoder = vscode.workspace.getConfiguration('ikemenZss', vscode.Uri?.file?.(archive.filename)).get('ffmpegPath', 'ffmpeg') || 'ffmpeg';
    const encoderReady = availableEncoder(encoder);
    const sourceStamp = fileStamp(archive.filename);
    if (preselection && model.FFMPEG_OPERATIONS.includes(preselection.operation) && !encoderReady) {
        throw Error(model.OPERATIONS[preselection.operation]+' requires FFmpeg. Set the FFmpeg path in IKeMaker settings before opening this Waveform action.');
    }
    const panel = vscode.window.createWebviewPanel('ikemenSndAudioProcessing', 'Process Audio · Review', vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true
    });
    require('./viewer_group').trackViewerPanel(panel);
    async function remember(result) {
        if (!storage || !result?.preferences) return;
        try {
            await storage.update(SETTINGS_KEY, {...storage.get(SETTINGS_KEY), ...result.preferences});
        } catch (error) {
            vscode.window.showWarningMessage('Audio saved. IKeMaker could not remember the effect settings: '+error.message);
        }
    }
    let pending = null,
        kept = null,
        unkept = null,
        clientRevision = 0,
        displayed = null,
        audition = null,
        chainRevision = 0,
        chainCount = 0,
        disposed = false,
        cancellation = new AbortController(),
        busy = false;
    const recovery=require('./media_recovery_snapshots');
    const recoveryEnabled=recovery.enabled(vscode,archive.filename);
    const recoveryStore=recovery.current();
    let recoveryHash=null,recoveryOffered=false,recoveryPaused=false;
    function snapshot(result,count){
        if(recoveryPaused||!recoveryEnabled||!recovery.enabled(vscode,archive.filename)||!result)return;
        try {
        recoveryHash=recoveryStore.save(archive.filename,'snd-audio',model.hash(archive.buffer),{
            replacements:[...result.replacements].map(([index,bytes])=>[index,bytes.toString('base64')]),
            indices,count,operation:result.operation,preferences:result.preferences||{}
        },recoveryHash);
        } catch(error) { recoveryPaused=true;vscode.window.showWarningMessage('Audio recovery snapshot unavailable: '+error.message+' Automatic recovery is paused in this panel; save or export edits explicitly then close and reopen Process Audio to review recovery.'); }
    }
    function clearSnapshot(){if(recoveryEnabled&&recoveryHash)recoveryStore.clear(archive.filename,'snd-audio',recoveryHash);recoveryHash=null;}
    async function applyReviewed(reviewed) {
        if (model.hash(fs.readFileSync(archive.filename)) !== reviewed.sourceHash) throw Error('The SND changed. Close this review and reopen Process Audio.');
        model.verifyCandidate(archive, reviewed.bytes, reviewed.replacements);
        await apply(reviewed);
        model.verifyCandidate(archive, fs.readFileSync(archive.filename), reviewed.replacements);
        await remember(reviewed);
        try { clearSnapshot(); }
        catch(error) { vscode.window.showWarningMessage('Audio saved; recovery snapshot cleanup failed: '+error.message); }
        panel.dispose();
    }
    const publish = ()=>waveformReview.publish(archive.filename);
    const currentPreview=()=>pending && pending===unkept && pending===displayed && pending.revision===clientRevision ? pending : null;
    const reason=action=>{
        if (disposed || busy) return 'Wait for the current Process Audio operation to finish.';
        if (action==='discard') return kept || unkept ? '' : 'There is no waveform draft to discard.';
        if (unkept && !currentPreview()) return 'Preview the current settings again before saving this waveform.';
        if (!currentPreview() && !kept) return 'Preview an operation before saving this waveform.';
        return '';
    };
    const describe=result=>[...result.replacements.keys()].map(index=>archive.entries[index].identity+
        ' (archive row '+(index+1)+')').join(' · ');
    const retire = waveformReview.register(archive.filename,{
        origin,reason,
        plan(action){
            const reviewed=action==='save' ? currentPreview() || kept : null;
            const details=[];
            if (action==='save') {
                details.push(reviewed===kept?'Save the kept edit chain. Settings without a fresh preview are excluded.':
                    'Save the reviewed '+(model.OPERATIONS[reviewed.operation] || reviewed.operation)+' preview'+(kept?' and its kept edits.':'.'));
                details.push('Affected sounds: '+describe(reviewed));
            } else {
                if (kept) details.push('Kept edits: '+describe(kept));
                if (unkept) details.push('Unkept preview: '+describe(unkept));
                details.push('The SND archive stays unchanged.');
            }
            return {action,reviewed,kept:reviewed===kept,details,keptResult:kept,unkept,revision:clientRevision,recoveryHash};
        },
        current(plan){
            return !reason(plan.action) && plan.revision===clientRevision && plan.keptResult===kept &&
                plan.unkept===unkept && plan.recoveryHash===recoveryHash &&
                (plan.action==='discard' || plan.reviewed===(currentPreview() || kept));
        },
        async apply(plan){
            busy=true;
            publish();
            try {
                if (plan.action==='save') await applyReviewed(plan.reviewed);
                else {
                    if (recoveryEnabled && recoveryHash && !recoveryStore.clear(archive.filename,'snd-audio',recoveryHash)) {
                        throw Error('The retained recovery draft changed. Open Process Audio to review the current recovery.');
                    }
                    recoveryHash=null;
                    panel.dispose();
                }
            } finally {
                busy=false;
                if(!disposed)publish();
            }
        }
    });
    panel.onDidDispose(() => {
        disposed = true;
        cancellation.abort();
        pending = null;
        retire();
    });
    panel.webview.onDidReceiveMessage(async message => {
        if (disposed) return;
        if (presentation.isMessage(message)) return presentation.handle(message, panel);
        if (message.type==='processAudioRevision' || message.type==='processAudioReviewDisplayed') {
            if (!Number.isSafeInteger(message.revision) || message.revision<clientRevision) return;
            if (message.type==='processAudioRevision' && message.revision>clientRevision) {
                clientRevision=message.revision;
                displayed=null;
                publish();
            } else if (message.type==='processAudioReviewDisplayed' && audition?.reviewed && audition.reviewed===pending &&
                audition.requestId===message.requestId && audition.index===message.index && pending.revision===clientRevision &&
                message.revision===clientRevision) {
                audition.displayed=true;
                if(displayed!==pending){
                    displayed=pending;
                    publish();
                }
            }
            return;
        }
        if (message.type === 'cancel') {
            try { clearSnapshot(); } catch(error) { vscode.window.showWarningMessage('Could not discard audio recovery: '+error.message); return; }
            panel.dispose();
            return;
        }
        if (message.type==='auditionClip') {
            const { index, requestId, reviewRevision, keptRevision } = message;
            if (!Number.isSafeInteger(index) || !Number.isSafeInteger(requestId) || requestId<1 ||
                !(reviewRevision===null || Number.isSafeInteger(reviewRevision)) ||
                !(keptRevision===null || Number.isSafeInteger(keptRevision)) ||
                (reviewRevision!==null && keptRevision!==null)) return;
            const retained=reviewRevision!==null && pending?.revision===reviewRevision ? pending :
                keptRevision!==null && chainRevision===keptRevision ? kept : null;
            const entry=archive.entries[index], derived=retained?.replacements.get(index);
            const envelope={type:'auditionClipResult',requestId,index,reviewRevision,keptRevision,identity:entry?.identity};
            if (!entry || !(indices.includes(index) || derived) ||
                ((reviewRevision!==null || keptRevision!==null) && !derived)) {
                return panel.webview.postMessage({...envelope,error:'This audition target or preview changed.'});
            }
            try {
                const original=auditionView.clip(soundBuffer(archive,entry)),processed=derived ? auditionView.clip(derived) : null;
                if(!audition || requestId>audition.requestId) audition={requestId,index,reviewed:reviewRevision===clientRevision?retained:null,displayed:false};
                return await panel.webview.postMessage({...envelope,original,processed});
            } catch (error) {
                if (!disposed) return panel.webview.postMessage({...envelope,error:'Audio for this target is unavailable: '+error.message});
            }
            return;
        }
        if (busy) {
            if(message.type==='preview') await panel.webview.postMessage({type:'previewSettled',revision:message.revision,
                error:'Wait for the current Process Audio operation to finish, then Preview again.'});
            return;
        }
        busy = true;
        publish();
        try {
            if(message.type==='recoveryReady'&&recoveryEnabled&&recovery.enabled(vscode,archive.filename)&&!recoveryOffered){
                recoveryOffered=true;
                const saved=recoveryStore.read(archive.filename,'snd-audio',model.hash(archive.buffer));
                if(!saved)return;
                const answer=await vscode.window.showWarningMessage(saved.stale?'An audio recovery draft belongs to an older SND. It cannot be restored.':'Restore the retained Process Audio draft?',{modal:true,detail:saved.stale ? 'Discard Recovery removes the older draft. Cancel keeps it for later.' : 'Restore returns auditionable derived samples. Commit still requires review.'},...(saved.stale?['Discard Recovery']:['Restore Draft','Discard Recovery']));
                if(disposed)return;
                if(answer==='Restore Draft'||answer==='Discard Recovery'){
                    const latest=recoveryStore.read(archive.filename,'snd-audio',model.hash(archive.buffer));
                    if(latest?.snapshotHash!==saved.snapshotHash){
                        recoveryPaused=true;
                        vscode.window.showWarningMessage('The recovery draft changed while this prompt was open. Reopen the viewer to review the current draft.');
                        return;
                    }
                }
                if(answer==='Discard Recovery'){recoveryStore.clear(archive.filename,'snd-audio',saved.snapshotHash);return;}
                if(answer!=='Restore Draft'||saved.stale){recoveryPaused=true;vscode.window.showWarningMessage('The retained audio draft was kept. Automatic recovery is paused in this panel; save or export new edits explicitly. Close and reopen Process Audio to restore or discard the retained draft.');return;}
                if(model.hash(fs.readFileSync(archive.filename))!==saved.sourceHash)throw Error('The SND changed during recovery review.');
                const rows=saved.payload?.replacements;
                if(!Array.isArray(rows)||!rows.length||rows.length>archive.entries.length)throw Error('Invalid audio recovery entries.');
                const replacements=new Map();
                for(const row of rows){
                    if(!Array.isArray(row)||row.length!==2||!Number.isInteger(row[0])||!archive.entries[row[0]]||replacements.has(row[0])||typeof row[1]!=='string')throw Error('Invalid audio recovery entry.');
                    const bytes=Buffer.from(row[1],'base64');
                    if(bytes.toString('base64')!==row[1])throw Error('Invalid recovered WAV encoding.');
                    model.pcm(bytes);
                    replacements.set(row[0],bytes);
                }
                const bytes=model.replacePayloads(archive,replacements);model.verifyCandidate(archive,bytes,replacements);
                const restoredSelection=saved.payload.indices??[...replacements.keys()];
                if(!Array.isArray(restoredSelection)||!restoredSelection.length||restoredSelection.length>archive.entries.length||new Set(restoredSelection).size!==restoredSelection.length||restoredSelection.some(i=>!Number.isInteger(i)||!archive.entries[i]))throw Error('Invalid recovered sound selection.');
                kept={bytes,replacements,sourceHash:saved.sourceHash,operation:saved.payload.operation||'recovered',preferences:saved.payload.preferences||{},revision:0};
                indices=restoredSelection;pending=kept;chainCount=Math.max(1,Number(saved.payload.count)||1);chainRevision=1;recoveryHash=saved.snapshotHash;recoveryPaused=false;
                const formats = require('./wav_sample_formats');
                const items = [...replacements].map(([index, bytes]) => {
                    const entry = archive.entries[index];
                    return {
                        index, identity:entry.identity, info:wavInfo(bytes)
                    };
                });
                const notices = items.map(item => {
                    const warning = formats.engineNotice(item.info);
                    return item.identity + ' · ' + formats.label(item.info) + (warning ? ' · ' + warning : '');
                });
                await panel.webview.postMessage({
                    type:'review', revision:0, selectedIds:indices.map(index=>archive.entries[index].identity),targets:targetRows(archive,indices),
                    summary:['Recovered derived audio. Audition before Commit.', ...notices].join('\n'), items
                });
                await panel.webview.postMessage({type:'chain',revision:0,chainRevision,count:chainCount,targets:targetRows(archive,replacements.keys(),replacements)});return;
            }
            if (message.type === 'keep') {
                if (!pending || pending.revision !== message.revision || clientRevision!==message.revision) throw Error('Preview current settings before keeping edits.');
                if (kept === pending) return;
                kept = pending;
                unkept = null;
                chainCount++;
                snapshot(kept,chainCount);
                chainRevision++;
                await panel.webview.postMessage({
                    type: 'chain',
                    revision: message.revision,
                    chainRevision,
                    count: chainCount,
                    targets:targetRows(archive,kept.replacements.keys(),kept.replacements)
                });
            }
            if (message.type === 'resetChain') {
                clearSnapshot();
                kept = null;
                pending = null;
                unkept = null;
                displayed = null;
                chainCount = 0;
                chainRevision++;
                await panel.webview.postMessage({
                    type: 'chain',
                    revision: message.revision,
                    chainRevision,
                    count: 0
                });
            }
            if (message.type === 'preview') {
                if (!Number.isSafeInteger(message.revision) || message.revision<clientRevision) throw Error('Preview the current settings.');
                clientRevision=message.revision;
                pending = null;
                displayed = null;
                const options = {
                        ...message.options,
                        ffmpeg: encoder,
                        signal: cancellation.signal
                    },
                    operation = String(options.operation),
                    chosen = operation === 'downsample' && options.all === true ? archive.entries.map(e => e.archiveIndex) : indices;
                const waveformRange=preselection?.operation===operation && preselection.range && model.RANGE_OPERATIONS.has(operation);
                if (waveformRange) {
                    const time = value => typeof value==='number' || typeof value==='string' && value.trim() ? Number(value) : NaN;
                    const start=time(options.start), end=time(options.end);
                    if (!Number.isFinite(start) || !Number.isFinite(end) || start<0 || end<=start) {
                        throw Error('Set a valid A–B range before previewing this Waveform action.');
                    }
                    options.range=true;
                }
                if (!encoderReady && model.FFMPEG_OPERATIONS.includes(operation)) throw Error('Set the FFmpeg path in IKeMaker settings and reopen Process Audio.');
                const working = kept ? require('./snd_reader').parseSndBuffer(kept.bytes, archive.filename) : archive;
                if (waveformRange) {
                    const range={start:Number(options.start),end:Number(options.end)};
                    const invalid=chosen.find(index=>!rangeValid(range,working.entries[index]?.wav.durationSeconds));
                    if (invalid!==undefined) throw Error((working.entries[invalid]?.identity || 'Selected sound')+' · Selection time is outside the sound.');
                }
                const result = await model.prepare(working, chosen, operation, options);
                const combined = new Map(kept?.replacements || []);
                for (const [index, bytes] of result.replacements) combined.set(index, bytes);
                result.replacements = combined;
                result.bytes = model.replacePayloads(archive, combined);
                result.sourceHash = model.hash(archive.buffer);
                if (disposed) return;
                if (clientRevision!==message.revision) throw Error('Settings changed. Preview again before Apply.');
                pending = {
                    ...result,
                    preferences: {...kept?.preferences, [operation]: numericSettings(operation, options)},
                    operation,
                    revision: message.revision
                };
                unkept = pending;
                snapshot(pending,chainCount+1);
                const items = [...result.replacements].map(([index, bytes]) => {
                    const entry = archive.entries[index],
                        info = wavInfo(bytes);
                    return {
                        index, identity: entry.identity, fromKept:kept?.replacements.has(index)===true,
                        info
                    }
                });
                await panel.webview.postMessage({
                    type: 'review',
                    revision: message.revision,
                    items,
                    summary: `${chainCount} kept operation(s) + ${model.OPERATIONS[operation]}\nAffected IDs: ${items.map(x=>x.identity).join(' · ')}\n${archive.entries.length-items.length} excluded WAV payloads verified byte-for-byte after candidate reopen.\n${items.map(x=>`${x.identity}: ${x.info.sampleRate} Hz, ${x.info.bitsPerSample}-bit, ${x.info.channels} channel(s), ${x.info.durationSeconds.toFixed(6)} s`).join('\n')}\nLatest operation measurements:\n${result.reports.map(row=>`${row.identity}: ${row.status}${row.engineNotice?' · ENGINE: '+row.engineNotice:''} · ${row.inputEncoding} → ${row.outputEncoding}${/float|Extensible|32-bit/.test(row.outputEncoding)?' (audition uses a PCM16 preview copy; saved samples retain the displayed encoding)':''} · ${row.expectedFrames===undefined?row.frames+' frames':'expected '+row.expectedFrames+' frames, actual '+row.frames} · LUFS ${row.inputLufs===null?'silent/below gate':row.inputLufs.toFixed(2)} → ${row.outputLufs===null?'silent/below gate':row.outputLufs.toFixed(2)} · peak ${row.inputPeak.toFixed(5)} → ${row.outputPeak.toFixed(5)} · ${row.clippedSamples} clipped samples${row.overFullScaleSamples?' · '+row.overFullScaleSamples+' float samples over full scale (PCM conversion/playback may clip)':''}`).join('\n')}`
                });
            }
            if (message.type === 'saveDerived') {
                const selection=audition,reviewed=pending;
                const assertCurrentExport=()=>{
                    if(!reviewed || pending!==reviewed || displayed!==reviewed || reviewed.revision!==clientRevision ||
                       reviewed.revision!==message.revision || audition!==selection || !selection?.displayed ||
                       selection.reviewed!==reviewed || selection.index!==message.index || selection.requestId!==message.requestId) {
                        throw Error('Preview the current settings before exporting the selected sound.');
                    }
                    if(!sourceStamp || fileStamp(archive.filename)!==sourceStamp ||
                       model.hash(fs.readFileSync(archive.filename))!==reviewed.sourceHash || fileStamp(archive.filename)!==sourceStamp) {
                        throw Error('The SND changed. Close this review and reopen Process Audio.');
                    }
                };
                assertCurrentExport();
                const entry = archive.entries[selection.index],
                    bytes = reviewed.replacements.get(selection.index),
                    target = await vscode.window.showSaveDialog({
                        title: 'Save derived WAV',
                        defaultUri: vscode.Uri.file(path.join(path.dirname(archive.filename), entry.group + '_' + entry.index + '-' + reviewed.operation + (chainCount ? '-chain' : '') + '-derived.wav')),
                        filters: {
                            'Wave audio': ['wav']
                        }
                    });
                if (!target || disposed) return;
                assertCurrentExport();
                fs.writeFileSync(target.fsPath, bytes, {
                    flag: 'wx'
                });
                if (!fs.readFileSync(target.fsPath).equals(bytes)) throw Error('Derived WAV failed reopen verification.');
                await remember(reviewed);
                await panel.webview.postMessage({
                    type: 'saved',
                    revision: message.revision,
                    path: target.fsPath
                });
            }
            if (message.type === 'commitChain') {
                if (!kept || message.chainRevision !== chainRevision || clientRevision!==message.revision) throw Error('Kept edits changed. Review them before Commit.');
                await applyReviewed(kept);
            } else if (message.type === 'apply') {
                if (!pending || pending.revision !== message.revision || clientRevision!==message.revision) throw Error('Preview the current settings before Apply.');
                await applyReviewed(pending);
            }
        } catch (error) {
            if (message.type!=='saveDerived') pending = null;
            if (disposed) return;
            await panel.webview.postMessage({
                type: 'error',
                revision: message.type==='saveDerived'?clientRevision:message.revision,
                message: error.message
            })
        } finally {
            busy = false;
            if (!disposed) {
                publish();
                if(message.type==='preview') await panel.webview.postMessage({type:'previewSettled',revision:message.revision});
            }
        }
    });
    panel.webview.html = require('./webview_policy').protect(html(archive, indices, range, storage?.get(SETTINGS_KEY) || {}, encoderReady, markedScope, activeIndex, preselection), panel.webview.cspSource);
    return panel;
}
module.exports = {
    html,
    open
};
