'use strict';

function previewIndices(frames, time) {
  function find(field) {
    let low = 0, high = frames.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (frames[middle][field] <= time) low = middle + 1;
      else high = middle;
    }
    return Math.max(0, low - 1);
  }
  return { original: find('startMs'), encoded: find('encodedStartMs') };
}

function client(window, document, vscode, previewIndices) {
  const get = id => document.getElementById('gif-' + id);
  const settingsFields = ['preset', 'timing', 'uniform', 'fps', 'matte', 'scale', 'filter', 'quality'];
  let source, presets = {}, attachmentAllowed = true, candidate, saved, pending, requested, active, revision = 0, request = 0;
  let elapsed = 0, started = 0, playing = false, tick = 0;

  const settings = () => ({ preset: get('preset').value, timing: get('timing').value,
    uniformMs: Number(get('uniform').value), fps: Number(get('fps').value), matte: get('matte').value,
    scalePercent: Number(get('scale').value), scaleFilter: get('filter').value, quality: get('quality').value });
  const send = (type, fields = {}) => vscode.postMessage({ type: 'gifVideo.' + type, revision, ...fields });
  function say(message) { get('status').textContent = message; }
  function stop() { playing = false; window.cancelAnimationFrame(tick); get('play').textContent = 'Play'; }

  function render() {
    const available = presets[settings().preset], uniform = settings().timing === 'uniform';
    const uniformValid = !uniform || Number.isInteger(settings().uniformMs) && settings().uniformMs >= 10 && settings().uniformMs <= 10000;
    const scaleValid = Number.isInteger(settings().scalePercent) && settings().scalePercent >= 25 && settings().scalePercent <= 200;
    get('uniform-row').hidden = !uniform;
    get('tool-status').textContent = available?.available ? '' : available?.reason || 'Checking FFmpeg and FFprobe…';
    get('choose').disabled = Boolean(pending);
    for (const key of settingsFields) get(key).disabled = Boolean(pending);
    const settingsProblem = !uniformValid ? 'Choose a uniform delay from 10 to 10,000 ms.'
      : !scaleValid ? 'Choose a whole-number scale from 25 to 200%.' : '';
    get('settings-status').textContent = settingsProblem;
    get('generate').disabled = Boolean(pending || !source || !available?.available || settingsProblem);
    get('cancel').hidden = pending !== 'generate';
    get('preview').hidden = !candidate;
    get('save').disabled = Boolean(pending || !candidate || !active);
    get('attach').hidden = candidate?.report.preset !== 'engine-webm-vp9';
    get('attach').disabled = Boolean(pending || !saved || !attachmentAllowed);
    get('action-reason').textContent = !candidate ? '' : pending ? ''
      : !active ? 'Wait for the first decoded comparison frame to enable saving.'
      : candidate.report.preset !== 'engine-webm-vp9' ? 'MP4 is available for sharing. Choose WebM for a game background.'
      : !attachmentAllowed ? 'Attaching a video needs a trusted workspace.'
      : !saved ? 'Save the WebM before reviewing an attachment.' : '';
    get('source').textContent = source ? `${source.name} · ${source.width} × ${source.height} · ${source.frameCount} GIF frame(s)` : 'Choose a GIF to convert.';
    get('saved').textContent = saved || '';
  }

  function clear() {
    stop(); candidate = saved = requested = active = undefined; elapsed = 0;
    for (const name of ['original', 'encoded']) get(name).removeAttribute('src');
    render();
  }

  function showTime(sought = false) {
    if (!candidate) return;
    const frames = candidate.report.frames;
    const pair = previewIndices(frames, elapsed);
    const frame = frames[pair.original];
    const output = frames[pair.encoded];
    get('time').value = String(Math.round(elapsed));
    get('time').setAttribute('aria-valuetext', `${Math.round(elapsed)} milliseconds, GIF frame ${pair.original + 1} of ${frames.length}`);
    const declared = frame.declaredMs == null ? 'missing' : frame.declaredMs + ' ms';
    get('position').textContent = `${Math.round(elapsed)} ms · GIF frame ${pair.original + 1}/${frames.length} · declared ${declared} · effective ${frame.effectiveMs} ms · sampled output frame ${output.outputIndex + 1}${Number.isFinite(output.encodedMs) ? ' (encoded interval ' + output.encodedMs.toFixed(2) + ' ms)' : ''}`;
    const key = pair.original + ':' + pair.encoded;
    if (sought && requested?.key !== key && key === active) {
      if (requested) send('cancelFrame', { token: candidate.token });
      requested = undefined;
    }
    if (key === active || requested && (!sought || requested.key === key)) return;
    requested = { id: ++request, key };
    send('frame', { token: candidate.token, request, ...pair });
  }

  function animate(now) {
    if (!playing || !candidate) return;
    const end = Number(get('time').max);
    elapsed = Math.min(end, now - started);
    showTime();
    if (elapsed < end) tick = window.requestAnimationFrame(animate);
    else stop();
  }
  get('play').onclick = () => {
    if (!candidate) return;
    if (playing) { stop(); return; }
    if (elapsed >= Number(get('time').max)) elapsed = 0;
    playing = true; get('play').textContent = 'Pause';
    started = window.performance.now() - elapsed;
    tick = window.requestAnimationFrame(animate);
  };
  get('time').oninput = () => { stop(); elapsed = Number(get('time').value); showTime(true); };
  get('choose').onclick = () => { stop(); pending = 'choose'; send('choose'); render(); };
  for (const key of settingsFields) get(key).onchange = () => {
    revision++; clear(); send('invalidate'); say('Settings changed. Generate a new preview.');
  };
  get('generate').onclick = () => {
    revision++; clear(); pending = 'generate'; render(); say('Encoding and verifying the preview…');
    send('generate', { settings: settings() });
  };
  get('cancel').onclick = () => { send('cancel'); get('cancel').disabled = true; say('Cancelling conversion…'); };
  get('save').onclick = () => { stop(); pending = 'save'; render(); send('save', { token: candidate.token }); };
  get('attach').onclick = () => { stop(); pending = 'attach'; render(); send('attach', { token: candidate.token }); };
  window.addEventListener('blur', stop);
  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'gifVideo.tools') { presets = data.presets || {}; attachmentAllowed = data.attachmentAllowed !== false; render(); return; }
    if (!data?.type?.startsWith('gifVideo.') || data.revision !== revision) return;
    if (data.type === 'gifVideo.frame') {
      if (!candidate || candidate.token !== data.token || requested?.id !== data.request) return;
      const frame = requested; requested = undefined;
      if (data.error) { stop(); say(data.error); return; }
      active = frame.key;
      get('original').src = data.original;
      get('encoded').src = data.encoded;
      showTime();
      render();
      return;
    }
    pending = undefined; get('cancel').disabled = false;
    if (data.type === 'gifVideo.source' && data.source) { clear(); source = data.source; }
    if (data.clear) clear();
    if (data.candidate) {
      candidate = data.candidate;
      const report = candidate.report;
      const dimensions = `${report.width} × ${report.height} → ${report.outputWidth} × ${report.outputHeight}`;
      const padding = report.padRight || report.padBottom ? ` · padded ${report.padRight} px right, ${report.padBottom} px bottom` : '';
      const authoredLoop = report.loopCount == null ? 'no loop declared' : report.loopCount === 0 ? 'infinite GIF loop' : `GIF repeat count ${report.loopCount}`;
      const declared = report.declaredMs == null ? (report.declaredKnownMs + ' ms known; ' + report.missingDelayFrames + ' delays missing') : report.declaredMs + ' ms declared';
      const scaled = report.scalePercent && report.scalePercent !== 100 ? (' Scaled to ' + report.scaledWidth + ' x ' + report.scaledHeight + ' before padding.') : '';
      const adjustment = report.maxTimingErrorMs ? (' Maximum timing drift ' + report.maxTimingErrorMs.toFixed(2) + ' ms.') : '';
      get('report').textContent = `${dimensions}${padding} · ${report.format}/${report.codec} · ${report.fps} fps · ${report.byteLength.toLocaleString()} bytes · flattened on ${report.matte}. GIF ${report.inputFrames} frames, ${declared}, ${report.effectiveMs} ms effective. Output ${report.outputFrames} frames, ${report.encodedMs} ms, one cycle (${authoredLoop}).${scaled}${adjustment}`;
      get('disposal-note').textContent = report.opaqueDisposal2Frames
        ? 'Some GIF frames restore the logical background after display. Other GIF viewers may render that background differently.' : '';
      get('disposal-note').hidden = !report.opaqueDisposal2Frames;
      get('time').max = String(Math.max(report.encodedMs, report.effectiveMs));
      showTime();
    }
    if (data.saved) saved = data.saved;
    say(data.message || '');
    render();
  });
  render();
  send('ready');
}

function html(webview, attachmentKinds = '') {
  const note = attachmentKinds ? ` After Save As, review an attachment for ${attachmentKinds}.` : '';
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    body{font:var(--vscode-font-size) var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background)}
    [hidden]{display:none!important}.gif-main{max-width:960px;margin:auto;padding:12px 16px}
    .gif-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}
    .gif-row :is(button,input,select){font:inherit;padding:4px;color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border)}
    .gif-row button{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
    .gif-row button:disabled{opacity:.55}.gif-row input[type=range]{flex:1;min-width:8rem}
    .gif-compare{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .gif-compare figure{margin:0;min-width:0}.gif-compare img{display:block;width:100%;height:clamp(114px,32vh,390px);object-fit:contain;image-rendering:pixelated;background:repeating-conic-gradient(#777 0% 25%,#444 0% 50%) 0/16px 16px}
    .gif-status{min-height:1.4em;overflow-wrap:anywhere}.gif-main p{max-width:76ch}
  </style></head><body><main class="gif-main"><h1>GIF to Video</h1>
    <div class="gif-row"><button id="gif-choose">Choose GIF…</button><span id="gif-source"></span></div>
    <div class="gif-row"><label>Format <select id="gif-preset"><option value="engine-webm-vp9">WebM (VP9, engine)</option><option value="share-mp4-h264">MP4 (H.264, sharing)</option></select></label>
    <label>GIF timing <select id="gif-timing"><option value="preserve">Use authored delays</option><option value="browser">Use browser delay rule</option><option value="uniform">Uniform duration</option></select></label>
    <label id="gif-uniform-row" hidden>Frame duration (ms) <input id="gif-uniform" type="number" value="100" min="10" max="10000" step="1"></label>
    <label>Output timing <select id="gif-fps"><option value="100">100 fps</option><option value="60">60 fps (round boundaries, keep every frame)</option></select></label>
    <label>Flatten transparency on <input id="gif-matte" type="color" value="#000000"></label>
    <label>Scale (%) <input id="gif-scale" type="number" min="25" max="200" step="1" value="100"></label>
    <label>Scale filter <select id="gif-filter"><option value="nearest">Nearest (pixel art)</option><option value="smooth">Smooth</option></select></label>
    <label>Quality <select id="gif-quality"><option value="compact">Compact</option><option value="balanced" selected>Balanced</option><option value="high">High</option></select></label></div>
    <p>Authored timing uses 100 ms for zero or missing delays. Browser timing also replaces 10 ms delays with 100 ms. At 60 fps, each GIF frame keeps at least one video tick, so short delays can lengthen the clip. Both formats use 4:2:0 colour subsampling and may soften pixel-art edges. Transparency is flattened.</p>
    <p id="gif-tool-status" role="status"></p><p id="gif-settings-status"></p><div class="gif-row"><button id="gif-generate">Generate Preview</button><button id="gif-cancel" hidden>Cancel conversion</button></div>
    <p id="gif-status" class="gif-status" role="status" aria-live="polite"></p>
    <section id="gif-preview" aria-label="Encoded video preview" hidden><p id="gif-report"></p><p id="gif-disposal-note" hidden></p>
    <div class="gif-compare"><figure><figcaption>Original GIF (FFmpeg decode)</figcaption><img id="gif-original" alt="Decoded GIF frame"></figure>
    <figure><figcaption>Encoded video</figcaption><img id="gif-encoded" alt="Frame decoded from the encoded video"></figure></div>
    <div class="gif-row"><button id="gif-play">Play</button><label for="gif-time">Time</label><input id="gif-time" type="range" min="0" max="0" value="0" step="1"></div>
    <p id="gif-position"></p><p>Playback samples the decoded video at GIF frame boundaries. Use Time to inspect source and encoded timing.</p>
    <div class="gif-row"><button id="gif-save">Save As…</button><button id="gif-attach" hidden>Review WebM attachment…</button></div><p id="gif-saved"></p><p id="gif-action-reason"></p>
    <p>Opaque VP9 playback was verified on Windows Nightly 6a093924. Check playback on your selected runtime.${note}</p>
    </section></main><script>const vscode=acquireVsCodeApi();(${client.toString()})(window,document,vscode,(${previewIndices.toString()}));</script></body></html>`;
  const decorated = require('./standalone_review_header').enhance(page, 'video.conversion');
  return require('./webview_policy').protect(decorated, webview?.cspSource);
}

module.exports = { previewIndices, client, html };
