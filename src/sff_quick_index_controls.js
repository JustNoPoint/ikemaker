'use strict';

const options = rows => rows.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');

function html(prefix) {
  const field = name => `${prefix}QuickIndex${name}`;
  return `<div id="${field('Master')}" hidden><label><input type="checkbox" id="${field('MasterCarry')}"> Use Quick Index transparency settings for exact master mapping</label><p id="${field('MasterNote')}" class="muted"></p></div><fieldset id="${field('Root')}" class="quick-index" hidden><legend>Quick Index</legend>
    <div class="quick-index-fields">
      <label id="${field('DestinationField')}" hidden>Review destination <select id="${field('Destination')}">${options([['write','Write SFF'],['stage','Stage for Creator']])}</select></label>
      <label>Palette order <select id="${field('Order')}">${options([['first-occurrence','First occurrence'],['hue','Hue'],['hexadecimal','Hexadecimal'],['brightness','Brightness'],['frequency','Frequency']])}</select></label>
      <label title="Use the source alpha mask alone. With color keying, fully transparent source pixels also stay transparent and visible colors use slots above index 0."><input type="checkbox" id="${field('Preserve')}"> Preserve transparency</label>
      <label id="${field('KeyField')}">Transparency key <select id="${field('Key')}">${options([['top-left','Top left'],['top-right','Top right'],['bottom-left','Bottom left'],['bottom-right','Bottom right'],['explicit','Pick color']])}</select></label>
      <label id="${field('SourceField')}">Sample from <select id="${field('Source')}"></select></label>
      <label id="${field('ColorField')}" hidden>Key color <input type="color" id="${field('Color')}" value="#ff00ff"></label>
      <label id="${field('ScopeField')}">Apply key <select id="${field('Scope')}">${options([['global','Every matching pixel'],['edge-connected','Edge-connected background']])}</select></label>
      <label id="${field('ToleranceField')}">RGB distance <input id="${field('Tolerance')}" value="0" min="0" max="441" type="number"></label>
    </div>
    <label><input type="checkbox" id="${field('Preview')}"> Preview indexed images before import</label>
    <button type="button" id="${field('Review')}">Review shared palette</button>
    <button type="button" id="${field('Workshop')}" hidden>Edit shared palette in Palette Workshop…</button>
    <button type="button" id="${field('ClearWorkshop')}" hidden>Discard Workshop palette changes</button>
    <p id="${field('Status')}" role="status" aria-live="polite"></p>
    <ul id="${field('Warnings')}"></ul>
    <label id="${field('ReviewAlphaField')}" hidden><input type="checkbox" id="${field('ReviewAlpha')}"> I reviewed the partial transparency effects shown above</label>
    <details id="${field('RecolorDetails')}" hidden><summary id="${field('RecolorSummary')}">RGB changes</summary><ul id="${field('RecolorColors')}"></ul><ul id="${field('RecolorFrames')}"></ul></details>
    <label id="${field('ReviewRecolorField')}" hidden><input type="checkbox" id="${field('ReviewRecolor')}" disabled> Approve these reviewed RGB changes</label>
    <details id="${field('Palette')}" hidden><summary>Shared palette</summary><div id="${field('Swatches')}" class="quick-index-swatches"></div></details>
    <section id="${field('Comparison')}" aria-label="Staged indexed preview" hidden>
      <div class="quick-index-fields"><label>View <select id="${field('Mode')}">${options([['original','Original'],['indexed','Indexed'],['side-by-side','Side-by-side']])}</select></label><label>Zoom <input id="${field('Zoom')}" type="range" min="25" max="800" value="100" step="25"></label>
      <label>Background <select id="${field('Background')}">${options([['checker','Checkerboard'],['light','Light'],['dark','Dark']])}</select></label>
      <label><input type="checkbox" id="${field('MarkedOnly')}"> Show marked images</label></div>
      <div class="quick-index-navigation"><button type="button" id="${field('Play')}" disabled>Play sequence</button>
      <label>Timing <select id="${field('Timing')}">${options([['uniform','Uniform'],['gif','GIF source delays']])}</select></label>
      <label id="${field('DelayField')}">Frame duration (ms) <input type="number" id="${field('Delay')}" min="16" max="10000" value="100"></label>
      <label><input type="checkbox" id="${field('Loop')}"> Loop</label><output id="${field('PlaybackStatus')}" aria-live="polite"></output></div>
      <div class="quick-index-navigation"><button type="button" id="${field('Previous')}">Previous image</button><output id="${field('Name')}"></output><button type="button" id="${field('Next')}">Next image</button><label><input type="checkbox" id="${field('Mark')}"> Mark this image</label></div>
      <div class="quick-index-comparison" id="${field('Panes')}"><div id="${field('OriginalPane')}" tabindex="0" aria-label="Original image viewport"><img id="${field('Original')}" alt="Original image"></div><div id="${field('IndexedPane')}" tabindex="0" aria-label="Indexed image viewport"><img id="${field('Indexed')}" alt="Staged indexed image"></div></div>
      <details><summary>Browse images</summary><button type="button" id="${field('PreviousPage')}">Previous page</button><output id="${field('Page')}" aria-live="polite"></output><button type="button" id="${field('NextPage')}">Next page</button><div id="${field('Items')}" class="quick-index-items"></div></details>
    </section>
  </fieldset>`;
}

function styles() {
  return `.quick-index{margin:10px 0;min-width:0}.quick-index [hidden]{display:none!important}.quick-index-fields,.quick-index-navigation,.quick-index-items{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}.quick-index input[type=number]{width:6em}.quick-index-swatches{display:grid;grid-template-columns:repeat(auto-fit,16px);gap:2px}.quick-index-swatches span{width:16px;height:16px;border:1px solid var(--vscode-panel-border)}.quick-index-comparison{display:grid;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column;gap:6px}.quick-index-comparison>div{height:clamp(140px,32vh,360px);overflow:auto;border:1px solid var(--vscode-panel-border);background-color:#606060}.quick-index-comparison[data-background=checker]>div{background-image:conic-gradient(#777 25%,#555 0 50%,#777 0 75%,#555 0);background-size:16px 16px}.quick-index-comparison[data-background=light]>div{background-color:#ddd}.quick-index-comparison[data-background=dark]>div{background-color:#161616}.quick-index-comparison img,.quick-index-items img{image-rendering:pixelated;display:block;max-width:none}.quick-index-items button{display:grid;gap:3px;justify-items:center;max-width:120px;overflow:hidden}.quick-index-items img{width:48px;height:48px;object-fit:contain}`;
}

function installQuickIndexControls(prefix, { send, changed, workshop, masterChanged }) {
  const get = name => document.getElementById(prefix + 'QuickIndex' + name);
  if (!get('Root')) return null;
  const pixelCount = count => count + (count === 1 ? ' pixel' : ' pixels');
  const pageSize = 12;
  let sources = [], context = '', enabled = false, chooseDestination = false, revision = 0, frameRequest = 0, reviewed = null, frame = null, current = 0, page = 0, viewed = false;
  let masterActive = false, carryMaster = false;
  let playbackRequest = 0, playbackTimer, playback = null, playbackPending = false, recolorViewed = false;
  const marked = new Set(), thumbnails = new Map(), pendingThumbnails = new Set();
  const settings = () => {
    const corner = get('Key').value;
    const transparency = get('Preserve').checked ? { mode: 'alpha' } : {
      mode: corner === 'explicit' ? 'explicit' : 'corner', scope: get('Scope').value, tolerance: Number(get('Tolerance').value),
      ...(corner === 'explicit' ? { color: get('Color').value.slice(1).match(/../g).map(value => parseInt(value, 16)) } : { corner, ...(get('Source').value ? { sourceId: get('Source').value } : {}) })
    };
    return { order: get('Order').value, transparency };
  };
  const destination = () => chooseDestination ? { quickIndexDestination: get('Destination').value } : {};
  const visible = () => (reviewed?.items || []).map((item, index) => ({ item, index })).filter(({ item }) => !get('MarkedOnly').checked || marked.has(item.id));
  function stopPlayback(status = '') {
    clearTimeout(playbackTimer);
    playbackRequest++;
    playbackPending = false;
    playback = null;
    get('Play').textContent = 'Play sequence';
    get('PlaybackStatus').textContent = status;
  }
  function updatePlayback() {
    const items = visible(), group = items[0]?.item.gifPreviewGroup;
    const gif = items.length > 1 && group && items.every(({ item }) => item.gifPreviewGroup === group);
    const timing = get('Timing');
    timing.options[1].disabled = !gif;
    if (timing.value === 'gif' && !gif) timing.value = 'uniform';
    get('DelayField').hidden = timing.value === 'gif';
    get('Play').disabled = items.length < 2;
  }
  function drawSettings() {
    const alpha = get('Preserve').checked, explicit = get('Key').value === 'explicit';
    for (const name of ['KeyField','ScopeField','ToleranceField']) get(name).hidden = alpha;
    get('SourceField').hidden = alpha || explicit;
    get('ColorField').hidden = alpha || !explicit;
  }
  function invalidate(message = '') {
    stopPlayback();
    revision++;
    frameRequest++;
    reviewed = frame = null;
    viewed = recolorViewed = false;
    current = page = 0;
    thumbnails.clear();
    pendingThumbnails.clear();
    get('ReviewAlpha').checked = false;
    get('ReviewRecolor').checked = false;
    get('ReviewRecolor').disabled = true;
    get('ReviewRecolorField').hidden = get('RecolorDetails').hidden = true;
    get('ReviewAlphaField').hidden = get('Comparison').hidden = get('Palette').hidden = true;
    get('Warnings').replaceChildren();
    get('Status').textContent = message;
    get('Review').disabled = !sources.length;
    get('Workshop').hidden = true;
  }
  function drawFrame() {
    const mode = get('Mode').value;
    get('OriginalPane').hidden = mode === 'indexed';
    get('IndexedPane').hidden = mode === 'original';
    get('Panes').dataset.background = get('Background').value;
    for (const name of ['Original','Indexed']) {
      const image = get(name);
      image.hidden = !frame;
      if (frame) {
        const beforeRecolor = name === 'Original' && mode === 'side-by-side' && frame.beforeRecolor;
        const source = beforeRecolor || frame[name.toLowerCase()];
        if (image.getAttribute('src') !== source) image.src = source;
        image.alt = name === 'Indexed' ? 'Staged indexed image' : beforeRecolor ? 'Indexed image before RGB changes' : 'Original image';
        const factor = Number(get('Zoom').value) / 100;
        const bounds = name === 'Indexed' ? frame.indexedBounds : null;
        image.style.width = (bounds?.width || frame.width) * factor + 'px';
        image.style.marginLeft = mode === 'side-by-side' && bounds ? bounds.x * factor + 'px' : '';
        image.style.marginTop = mode === 'side-by-side' && bounds ? bounds.y * factor + 'px' : '';
      }
    }
  }
  function drawPage() {
    const items = visible(), pages = Math.max(1, Math.ceil(items.length / pageSize));
    page = Math.min(page, pages - 1);
    const start = page * pageSize, slice = items.slice(start, start + pageSize);
    const restoreFocus = get('Items').contains(document.activeElement) ? document.activeElement.dataset.index : undefined;
    get('PreviousPage').disabled = page === 0;
    get('NextPage').disabled = page + 1 >= pages;
    get('Page').textContent = `Page ${page + 1} of ${pages}`;
    get('Items').replaceChildren(...slice.map(({ item, index }, offset) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.index = String(index);
      button.textContent = `${start + offset + 1}. ${item.label}`;
      button.setAttribute('aria-current', index === current ? 'true' : 'false');
      button.onclick = () => { stopPlayback(); select(index); };
      const thumbnail = thumbnails.get(index);
      if (thumbnail) { const image = document.createElement('img'); image.alt = ''; image.src = thumbnail; button.prepend(image); }
      return button;
    }));
    if (restoreFocus !== undefined) [...get('Items').children].find(button => button.dataset.index === restoreFocus)?.focus();
    const missing = slice.map(item => item.index).filter(index => !thumbnails.has(index) && !pendingThumbnails.has(index));
    if (missing.length && get('Items').parentElement.open) {
      for (const index of missing) pendingThumbnails.add(index);
      send({ action: 'quickIndexThumbnails', token: reviewed.token, revision, indices: missing });
    }
  }
  function select(index) {
    const items = visible(), position = items.findIndex(entry => entry.index === index);
    current = index;
    frame = null;
    get('Previous').disabled = position <= 0;
    get('Next').disabled = position < 0 || position + 1 >= items.length;
    const item = items[position]?.item;
    get('Mark').disabled = !item;
    get('Mark').checked = item ? marked.has(item.id) : false;
    get('Name').textContent = item ? `${position + 1} of ${items.length} · ${item.label}${item.identity ? ' → ' + item.identity : ''}${item.recoloredPixels === undefined ? '' : ' · ' + pixelCount(item.recoloredPixels) + ' recolored'}` : 'No marked images';
    page = Math.max(0, Math.floor(position / pageSize));
    drawFrame();
    drawPage();
    if (item) send({ action: 'quickIndexFrame', token: reviewed.token, revision, frameRequest: ++frameRequest, index });
  }
  function drawPreview() {
    stopPlayback();
    const show = Boolean(reviewed && get('Preview').checked && !reviewed.review.overflow);
    get('Comparison').hidden = !show;
    if (show) {
      updatePlayback();
      select(visible().some(item => item.index === current) ? current : visible()[0]?.index ?? -1);
    }
  }
  for (const name of ['Destination','Order','Preserve','Key','Source','Color','Scope','Tolerance']) get(name).onchange = () => {
    if (!['Destination','Order'].includes(name)) carryMaster = settings().transparency.mode !== 'alpha';
    drawSettings(); invalidate('Review the shared palette with these settings.'); changed();
  };
  get('MasterCarry').onchange = () => { carryMaster = get('MasterCarry').checked; masterChanged?.(); };
  get('Preview').onchange = () => { if (reviewed?.recolor) get('Preview').checked = true; drawPreview(); changed(); };
  get('ReviewAlpha').onchange = changed;
  get('ReviewRecolor').onchange = changed;
  get('Workshop').onclick = () => workshop?.('quickIndexWorkshop');
  get('ClearWorkshop').onclick = () => {
    invalidate('Review the shared palette with the preset order.');
    get('ClearWorkshop').hidden = true;
    workshop?.('quickIndexClearWorkshop');
  };
  get('Review').onclick = () => {
    carryMaster = settings().transparency.mode !== 'alpha';
    invalidate('Checking the selected images…');
    get('Review').disabled = true;
    send({ action: 'quickIndexReview', revision, quickIndexSettings: settings(), ...destination() });
    changed();
  };
  for (const name of ['Mode','Zoom','Background']) get(name).oninput = drawFrame;
  get('MarkedOnly').onchange = drawPreview;
  get('Mark').onchange = () => {
    stopPlayback();
    const id = reviewed.items[current]?.id;
    if (get('Mark').checked) marked.add(id); else marked.delete(id);
    if (get('MarkedOnly').checked) drawPreview();
    else updatePlayback();
  };
  const step = by => { stopPlayback(); const items = visible(), position = items.findIndex(item => item.index === current); select(items[position + by]?.index ?? current); };
  get('Play').onclick = () => {
    if (playbackPending || playback) { stopPlayback(); return; }
    const delay = Number(get('Delay').value), timing = get('Timing').value;
    if (timing === 'uniform' && (!Number.isInteger(delay) || delay < 16 || delay > 10000)) {
      get('PlaybackStatus').textContent = 'Enter a frame duration from 16 to 10000 ms.';
      return;
    }
    playbackPending = true;
    const request = ++playbackRequest;
    get('Play').textContent = 'Cancel playback';
    get('PlaybackStatus').textContent = 'Preparing sequence…';
    send({ action:'quickIndexSequence', revision, playbackRequest:request, token:reviewed.token,
      selectedIds:visible().map(({ item })=>item.id), timing, durationMs:delay, loop:get('Loop').checked });
  };
  for (const name of ['Timing','Delay','Loop']) get(name).onchange = () => { stopPlayback(); updatePlayback(); };
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  reducedMotion?.addEventListener('change', event => { if (event.matches) stopPlayback('Paused for reduced motion.'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlayback(); });
  get('Previous').onclick = () => step(-1);
  get('Next').onclick = () => step(1);
  get('PreviousPage').onclick = () => { page--; drawPage(); };
  get('NextPage').onclick = () => { page++; drawPage(); };
  get('Items').parentElement.ontoggle = () => { if (reviewed && !get('Comparison').hidden) drawPage(); };
  for (const [source, target] of [['OriginalPane','IndexedPane'],['IndexedPane','OriginalPane']]) {
    get(source).onscroll = () => {
      if (get('Mode').value !== 'side-by-side') return;
      const from = get(source), to = get(target);
      if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
      if (to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
    };
  }
  return {
    update({ active, master = false, sourceRows, destinationKey, reviewDestinations = false }) {
      chooseDestination = reviewDestinations;
      masterActive = master === true && Boolean(masterChanged);
      get('DestinationField').hidden = !chooseDestination;
      const next = sourceRows.filter(item => !item.indexed), key = JSON.stringify([active, destinationKey, next.map(item => item.id)]);
      if (context !== key) {
        context = key;
        const prior = get('Source').value;
        sources = next;
        get('Source').replaceChildren(new Option('First admitted image', ''), ...sources.map(item => new Option(item.name, item.id)));
        if (sources.some(item => item.id === prior)) get('Source').value = prior;
        enabled = active;
        invalidate(active ? 'Review the shared palette before importing.' : '');
      }
      get('Root').hidden = !enabled;
      const transparency = settings().transparency;
      get('Master').hidden = !masterActive;
      get('MasterCarry').parentElement.hidden = transparency.mode === 'alpha';
      get('MasterCarry').checked = carryMaster;
      if (masterActive) {
        const source = sources.find(row => row.id === transparency.sourceId)?.name || 'first admitted conversion image';
        const key = transparency.mode === 'explicit' ? `RGB ${transparency.color.join(', ')}` : `${transparency.corner} corner of ${source}`;
        get('MasterNote').textContent = carryMaster ? `Apply ${key} before exact master matching. Review the resulting pixels before importing.` : 'Exact master matching uses existing source alpha.';
      }
      get('ReviewRecolor').disabled = !recolorViewed;
      drawSettings();
    },
    reset() { context = ''; masterActive = carryMaster = false; marked.clear(); get('ClearWorkshop').hidden = true; get('Destination').value = 'write'; get('Key').value = 'top-left'; get('Order').value = 'first-occurrence'; get('Scope').value = 'global'; get('Tolerance').value = '0'; get('Preview').checked = get('Preserve').checked = get('MarkedOnly').checked = false; invalidate(); },
    restoreWorkshop({ settings, destination }, preview, sourceRows) {
      const { transparency } = settings;
      get('Destination').value = destination;
      get('Order').value = settings.order;
      get('Preserve').checked = transparency.mode === 'alpha';
      get('Key').value = transparency.mode === 'explicit' ? 'explicit' : transparency.corner || 'top-left';
      get('Scope').value = transparency.scope || 'global';
      get('Tolerance').value = transparency.tolerance ?? 0;
      if (transparency.color) get('Color').value = '#' + transparency.color.map(channel => channel.toString(16).padStart(2, '0')).join('');
      if (transparency.sourceId) {
        const source = sourceRows.find(row => row.id === transparency.sourceId);
        if (source) get('Source').replaceChildren(new Option(source.name, source.id, true, true));
      }
      get('Preview').checked = preview === true;
      get('ClearWorkshop').hidden = false;
    },
    settings,
    masterIntent(active = masterActive) { const transparency = settings().transparency; return active && carryMaster && transparency.mode !== 'alpha' ? { masterTransparency: transparency } : {}; },
    intent() { return enabled ? { ...destination(), quickIndexSettings: settings(), previewIndexed: get('Preview').checked, quickIndexApproval: reviewed ? { token: reviewed.token, reviewedPartialAlpha: get('ReviewAlpha').checked, ...(reviewed.recolor && recolorViewed && get('ReviewRecolor').checked ? { recolorToken: reviewed.recolor.token } : {}) } : null } : {}; },
    ready(action) {
      if (chooseDestination && action && destination().quickIndexDestination !== (action === 'buildNow' ? 'write' : 'stage')) return false;
      return !enabled || Boolean(reviewed?.canApply && (!reviewed.review.partialAlphaPixels || get('ReviewAlpha').checked) && (!get('Preview').checked || viewed) &&
        (!reviewed.recolor || recolorViewed && get('ReviewRecolor').checked));
    },
    receive(message) {
      if (message.revision !== revision) return false;
      if (message.type === 'quickIndexReview') {
        get('Review').disabled = false;
        if (message.error) { get('Status').textContent = message.error; changed(); return true; }
        reviewed = message.state;
        get('Workshop').hidden = !workshop || !reviewed.canApply;
        const recolor = reviewed.recolor;
        get('ReviewRecolorField').hidden = get('RecolorDetails').hidden = !recolor;
        if (recolor) {
          const listItem = text => { const item = document.createElement('li'); item.textContent = text; return item; };
          get('Preview').checked = true;
          get('Mode').value = 'side-by-side';
          get('MarkedOnly').checked = false;
          current = reviewed.items.findIndex(item => item.recoloredPixels > 0);
          get('RecolorDetails').open = true;
          get('RecolorSummary').textContent = `RGB changes affect ${pixelCount(recolor.affectedPixels)}. Compare the indexed before and after views below.`;
          get('RecolorColors').replaceChildren(...recolor.changes.map(change => listItem(`Index ${change.index} · RGB ${change.before.slice(0,3).join(', ')} → ${change.after.slice(0,3).join(', ')}`)));
          get('RecolorFrames').replaceChildren(...reviewed.items.map(item => listItem(`${item.label}${item.identity ? ' → ' + item.identity : ''} · ${pixelCount(item.recoloredPixels)}`)));
        }
        const { transparency, imageStats, slotUse, uniqueColorCount, visibleCapacity, warnings, partialAlphaPixels, retainedPartialAlphaPixels } = reviewed.review;
        const sample = transparency.sourceLabel ? ` · ${transparency.sourceLabel}, ${transparency.corner}, RGBA ${transparency.swatch.join(', ')}` : transparency.key ? ` · key RGB ${transparency.key.join(', ')}` : '';
        const affected = imageStats.reduce((total, row) => total + row.keyedPixels, 0);
        const partial = partialAlphaPixels ? ` · ${retainedPartialAlphaPixels} of ${partialAlphaPixels} partial-alpha pixels retained` : '';
        const retained = reviewed.review.existingIndexedCount ? ` · ${reviewed.review.existingIndexedCount} already-indexed images retain their existing slots` : '';
        const placement = reviewed.placement ? ` · Workshop palette ${reviewed.placement.group},${reviewed.placement.number}` : '';
  const label = reviewed.paletteLabel ? ` · ${reviewed.paletteLabel}` : '';
        get('Status').textContent = `${uniqueColorCount} visible colors across ${reviewed.items.length} conversion images · ${slotUse} of ${visibleCapacity + 1} slots requested · ${affected} visible pixels keyed${partial}${sample}${retained}${placement}${label}`;
        const mismatches = transparency.cornerMismatches.map(item => `${item.label}: corner RGBA ${item.swatch.join(', ')}`);
        get('Warnings').replaceChildren(...[...warnings, ...mismatches].map(text => { const item = document.createElement('li'); item.textContent = text; return item; }));
        get('ReviewAlphaField').hidden = !reviewed.review.partialAlphaPixels || reviewed.review.overflow;
        get('Palette').hidden = !reviewed.palette.length;
        get('Swatches').replaceChildren(...reviewed.palette.map((color, index) => {
          const swatch = document.createElement('span');
          swatch.title = `Index ${index}: ${color.join(', ')}`;
          swatch.style.background = `rgba(${color[0]},${color[1]},${color[2]},${color[3] / 255})`;
          return swatch;
        }));
        drawPreview(); changed(); return true;
      }
      if (message.token !== reviewed?.token) return false;
      if (message.type === 'quickIndexSequence' && message.playbackRequest === playbackRequest && playbackPending) {
        playbackPending = false;
        if (message.error) { stopPlayback(message.error); return true; }
        const cursor = message.sequence.frames.findIndex(frame => frame.position === current);
        playback = { sequence:message.sequence, cursor:cursor >= 0 && cursor < message.sequence.frames.length - 1 ? cursor : 0 };
        get('Play').textContent = 'Pause sequence';
        get('PlaybackStatus').textContent = '';
        select(playback.sequence.frames[playback.cursor].position);
        return true;
      }
      if (message.type === 'quickIndexFrame' && message.frameRequest === frameRequest) {
        if (message.error) { stopPlayback(); get('Name').textContent = message.error; return true; }
        frame = message.frame; viewed = true;
        if (frame.recoloredPixels > 0) {
          recolorViewed = true;
          get('ReviewRecolor').disabled = false;
        }
        if (frame.indexedBounds) get('Name').textContent += ` · indexed crop ${frame.indexedBounds.width}×${frame.indexedBounds.height}`;
        drawFrame(); changed();
        if (playback) {
          const step = playback, currentFrame = step.sequence.frames[step.cursor];
          playbackTimer = setTimeout(() => {
            if (playback !== step) return;
            const next = step.cursor + 1;
            if (!step.sequence.loop && next >= step.sequence.frames.length) { stopPlayback('Playback finished.'); return; }
            step.cursor = next % step.sequence.frames.length;
            select(step.sequence.frames[step.cursor].position);
          }, currentFrame.durationMs);
        }
        return true;
      }
      if (message.type === 'quickIndexThumbnails' && Array.isArray(message.rows)) {
        for (const row of message.rows) { thumbnails.set(row.index, row.image); pendingThumbnails.delete(row.index); }
        drawPage(); return true;
      }
      return false;
    }
  };
}

function clientScript() { return installQuickIndexControls.toString(); }
module.exports = { html, styles, clientScript, installQuickIndexControls };
