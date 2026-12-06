'use strict';

const { createPreviewPlayback, updatePreviewPlayback, currentPreviewFrame } = require('./sff_intake_preview_sequence');
const quickIndexControls = require('./sff_quick_index_controls');

function html(prefix) {
  const id = name => prefix + 'Conversion' + name;
  return `<fieldset id="${id('Root')}" class="quick-index conversion-preview" hidden><legend>Indexed conversion preview</legend>
    <label><input id="${id('Enabled')}" type="checkbox"> Preview indexed images before import</label>
    <label id="${id('DestinationField')}" hidden>Review destination <select id="${id('Destination')}"><option value="write">Write SFF</option><option value="stage">Stage for Creator</option></select></label>
    <button id="${id('Review')}" type="button" hidden>Review conversion</button>
    <p id="${id('Status')}" role="status"></p>
    <p id="${id('MaskSummary')}" class="muted" hidden></p>
    <label id="${id('MaskApprovalField')}" hidden><input id="${id('MaskApproval')}" type="checkbox" disabled> Approve making these partially transparent pixels fully transparent</label>
    <section id="${id('Comparison')}" aria-label="Conversion comparison" hidden>
      <div class="quick-index-fields"><label>View <select id="${id('Mode')}"><option value="original">Original</option><option value="indexed">Indexed</option><option value="side-by-side" selected>Side-by-side</option></select></label>
        <label>Zoom <input id="${id('Zoom')}" type="range" min="25" max="800" step="25" value="100"></label>
        <label>Background <select id="${id('Background')}"><option value="checker">Checkerboard</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      </div>
      <div class="quick-index-navigation">
        <button id="${id('Previous')}" type="button">Previous image</button><button id="${id('Next')}" type="button">Next image</button>
        <label><input id="${id('MarkedOnly')}" type="checkbox"> Review marked images</label>
        <label><input id="${id('Mark')}" type="checkbox"> Mark this image</label>
        <label id="${id('TimingField')}" hidden>Playback timing <select id="${id('Timing')}"><option value="uniform">Uniform</option><option value="gif">Source GIF</option></select></label>
        <button id="${id('Play')}" type="button" hidden>Play preview</button>
        <output id="${id('Name')}"></output>
      </div>
      <div id="${id('Panes')}" class="quick-index-comparison" data-background="checker">
        <div id="${id('OriginalPane')}" tabindex="0" aria-label="Original image viewport"><div><img id="${id('Original')}" alt="Original image" draggable="false"></div></div>
        <div id="${id('IndexedPane')}" tabindex="0" aria-label="Indexed image viewport"><div><img id="${id('Indexed')}" alt="Staged indexed output" draggable="false"></div></div>
      </div>
      <details id="${id('Palette')}" hidden><summary>Palette for this image</summary><div id="${id('Swatches')}" class="quick-index-swatches" role="list" aria-label="Indexed output palette"></div></details>
      <details id="${id('Gallery')}"><summary>Browse and mark images</summary>
        <div class="quick-index-navigation"><button id="${id('PreviousPage')}" type="button">Previous page</button><output id="${id('Page')}" aria-live="polite"></output><button id="${id('NextPage')}" type="button">Next page</button></div>
        <div id="${id('Items')}" class="quick-index-items conversion-preview-items"></div>
      </details>
    </section>
  </fieldset>`;
}

function styles() {
  return quickIndexControls.styles() + `
  .conversion-preview .quick-index-comparison>div>div{position:relative;min-width:100%;min-height:100%}
  .conversion-preview .quick-index-comparison img{position:absolute;max-height:none}
  .conversion-preview-items>div{display:grid;gap:3px;justify-items:center;max-width:120px}
  .conversion-preview-items label{white-space:nowrap}.conversion-preview output{overflow-wrap:anywhere}
  `;
}

function installConversionPreview(prefix, { send, changed = () => {} }) {
  const get = name => document.getElementById(prefix + 'Conversion' + name);
  if (!get('Root')) return null;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let active = false, chooseDestination = false, fixedDestination, required = false, contextKey, revision = 0, stage = null, viewed = false;
  let frame = null, current = -1, frameRequest = 0, pendingFrame = false, maskPartialViewed = false, page = 0, pageRows = [], requestedPage = -1;
  let plan = null, playback = createPreviewPlayback(motion.matches), animationRequest = 0, tickId = 0, lastTick = null, desired = -1;
  const marked = new Set();
  const inspected = new Set();
  const shown = () => Boolean(active && get('Enabled').checked && stage?.items.length);
  const visible = () => stage.items.map((item, index) => ({ item, index })).filter(({ item }) => !get('MarkedOnly').checked || marked.has(item.id));
  const post = (action, fields = {}) => send({ action, revision, ...(stage ? { token: stage.token } : {}), ...fields });
  const status = message => { get('Status').textContent = message; };
  const destination = () => chooseDestination ? { conversionDestination: get('Destination').value } : fixedDestination ? { conversionDestination: fixedDestination } : {};

  function stop(preference) {
    playback = updatePreviewPlayback(plan, playback, preference === undefined ? { type: 'pause' } : { type: 'reduced-motion', enabled: preference });
    cancelAnimationFrame(tickId);
    tickId = 0;
    lastTick = null;
    desired = -1;
    animationRequest++;
    get('Play').textContent = 'Play preview';
    get('Play').setAttribute('aria-pressed', 'false');
  }

  function invalidate(message = '') {
    stop();
    revision++;
    frameRequest++;
    stage = frame = null;
    pendingFrame = viewed = maskPartialViewed = false;
    current = -1;
    page = 0;
    pageRows = [];
    requestedPage = -1;
    marked.clear();
    inspected.clear();
    get('MarkedOnly').checked = false;
    get('Review').disabled = false;
    get('Comparison').hidden = true;
    get('MaskSummary').hidden = get('MaskApprovalField').hidden = true;
    get('MaskApproval').checked = false;
    get('MaskApproval').disabled = true;
    for (const side of ['Original', 'Indexed']) get(side).removeAttribute('src');
    status(message);
  }

  function drawPalette() {
    const details = get('Palette');
    details.hidden = !frame?.palette?.length;
    if (details.hidden || !details.open) {
      get('Swatches').replaceChildren();
      return;
    }
    get('Swatches').replaceChildren(...frame.palette.map((color, index) => {
      const swatch = document.createElement('span');
      swatch.title = 'Index ' + index + ': RGBA ' + color.join(', ') + (color[3] === 0 ? ' (transparent)' : color[3] < 255 ? ' (partial opacity)' : '');
      swatch.setAttribute('role', 'listitem');
      swatch.setAttribute('aria-label', swatch.title);
      swatch.style.backgroundColor = 'rgba(' + color.slice(0, 3).join(',') + ',' + color[3] / 255 + ')';
      return swatch;
    }));
  }

  function drawFrame() {
    const mode = get('Mode').value, factor = Number(get('Zoom').value) / 100;
    get('OriginalPane').hidden = mode === 'indexed';
    get('IndexedPane').hidden = mode === 'original';
    get('Panes').dataset.background = get('Background').value;
    for (const side of ['Original', 'Indexed']) {
      const img = get(side), surface = img.parentElement;
      img.hidden = !frame;
      if (!frame) continue;
      // Both panes retain the full original coordinate space, including crop.
      const bounds = side === 'Indexed' ? frame.indexedBounds : null;
      surface.style.width = frame.width * factor + 'px';
      surface.style.height = frame.height * factor + 'px';
      img.style.width = (bounds?.width ?? frame.width) * factor + 'px';
      img.style.height = (bounds?.height ?? frame.height) * factor + 'px';
      img.style.left = (bounds?.x ?? 0) * factor + 'px';
      img.style.top = (bounds?.y ?? 0) * factor + 'px';
      const pixels = frame[side.toLowerCase()];
      if (img.getAttribute('src') !== pixels) img.src = pixels;
    }
  }

  function drawNavigation() {
    const items = visible(), position = items.findIndex(row => row.index === current);
    const item = items[position]?.item;
    get('Previous').disabled = position <= 0;
    get('Next').disabled = position < 0 || position + 1 >= items.length;
    get('Mark').disabled = !item;
    get('Mark').checked = Boolean(item && marked.has(item.id));
    get('Play').hidden = !stage.animation || items.length < 2;
    get('TimingField').hidden = !stage.animation?.gif || items.length < 2;
    const shownPosition = frame ? items.findIndex(row => row.item.id === frame.id) : position;
    const shownItem = items[shownPosition]?.item;
    const crop = frame?.indexedBounds;
    get('Name').textContent = shownItem ? (shownPosition + 1) + ' of ' + items.length + ' · ' + shownItem.label
      + (shownItem.identity ? ' → ' + shownItem.identity : '')
      + (crop ? ' · Indexed crop ' + crop.width + '×' + crop.height + ' at ' + crop.x + ', ' + crop.y : '')
      : 'No marked images';
    for (const button of get('Items').querySelectorAll('button[data-index]')) button.setAttribute('aria-current', String(Number(button.dataset.index) === current));
  }

  function drawPage() {
    const size = stage.pageSize, count = stage.pageCount;
    get('Page').textContent = 'Page ' + (page + 1) + ' of ' + count;
    get('PreviousPage').disabled = page === 0;
    get('NextPage').disabled = page + 1 >= count;
    const focus = get('Items').contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const end = Math.min((page + 1) * size, stage.items.length);
    const entries = [];
    for (let index = page * size; index < end; index++) {
      const item = stage.items[index], entry = document.createElement('div'), button = document.createElement('button');
      button.type = 'button';
      button.dataset.index = String(index);
      button.dataset.focusKey = 'open-' + index;
      button.textContent = item.label;
      const thumbnail = pageRows.find(row => row.index === index)?.image;
      if (thumbnail) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = thumbnail;
        button.prepend(img);
      }
      button.onclick = () => {
        stop();
        if (!marked.has(item.id)) get('MarkedOnly').checked = false;
        select(index);
      };
      const label = document.createElement('label'), mark = document.createElement('input');
      mark.type = 'checkbox';
      mark.checked = marked.has(item.id);
      mark.dataset.focusKey = 'mark-' + index;
      mark.setAttribute('aria-label', 'Mark ' + item.label);
      mark.onchange = () => setMarked(item.id, mark.checked);
      label.append(mark, ' Mark');
      entry.append(button, label);
      entries.push(entry);
    }
    get('Items').replaceChildren(...entries);
    drawNavigation();
    if (focus) [...get('Items').querySelectorAll('[data-focus-key]')].find(control => control.dataset.focusKey === focus)?.focus();
    if (get('Gallery').open && page !== requestedPage) {
      requestedPage = page;
      post('conversionPage', { page });
    }
  }

  function select(index, keepFrame = false) {
    current = index;
    if (!keepFrame) {
      frame = null;
      drawFrame();
      drawPalette();
    }
    drawNavigation();
    const nextRequest = ++frameRequest;
    pendingFrame = index >= 0;
    get('Panes').setAttribute('aria-busy', String(pendingFrame));
    if (pendingFrame) post('conversionFrame', { frameRequest: nextRequest, index });
  }

  function setMarked(id, checked) {
    stop();
    if (checked) marked.add(id);
    else marked.delete(id);
    const items = visible();
    if (!items.some(row => row.index === current)) select(items[0]?.index ?? -1);
    drawPage();
  }

  function tick(now) {
    if (!playback.playing) return;
    playback = updatePreviewPlayback(plan, playback, { type: 'tick', deltaMs: lastTick === null ? 0 : now - lastTick });
    lastTick = now;
    desired = currentPreviewFrame(plan, playback).position;
    if (!pendingFrame && desired !== current) select(desired, true);
    if (playback.playing) tickId = requestAnimationFrame(tick);
    else stop();
  }

  function step(delta) {
    stop();
    const items = visible(), from = items.findIndex(row => row.index === current);
    select(items[from + delta]?.index ?? current);
  }

  function movePage(next) {
    page = next;
    pageRows = [];
    drawPage();
  }

  get('Enabled').onchange = () => {
    if (required) get('Enabled').checked = true;
    const checked = get('Enabled').checked;
    invalidate(checked ? 'Review the prepared indexed output before importing.' : '');
    get('Review').hidden = !checked;
    get('DestinationField').hidden = !checked || !chooseDestination;
    changed();
  };
  get('Destination').onchange = () => {
    invalidate('Review conversion for the selected destination.');
    changed();
  };
  get('MaskApproval').onchange = changed;
  get('Review').onclick = () => {
    invalidate('Preparing the conversion preview…');
    get('Review').disabled = true;
    post('conversionReview', destination());
    changed();
  };
  for (const name of ['Mode', 'Zoom', 'Background']) get(name).oninput = drawFrame;
  get('Palette').ontoggle = drawPalette;
  get('Mark').onchange = () => setMarked(stage.items[current].id, get('Mark').checked);
  get('MarkedOnly').onchange = () => {
    stop();
    if (!visible().some(row => row.index === current)) select(visible()[0]?.index ?? -1);
    drawNavigation();
  };
  get('Previous').onclick = () => step(-1);
  get('Next').onclick = () => step(1);
  get('PreviousPage').onclick = () => movePage(page - 1);
  get('NextPage').onclick = () => movePage(page + 1);
  get('Gallery').ontoggle = () => { if (shown() && get('Gallery').open) drawPage(); };
  get('Timing').onchange = () => stop();
  get('Play').onclick = () => {
    if (playback.playing) return stop();
    post('conversionAnimation', { animationRequest: ++animationRequest, timing: get('TimingField').hidden ? 'uniform' : get('Timing').value, selectedIds: visible().map(row => row.item.id) });
  };
  const motionChanged = event => stop(event.matches);
  motion.addEventListener('change', motionChanged);
  for (const [side, other] of [['Original', 'Indexed'], ['Indexed', 'Original']]) {
    const pane = get(side + 'Pane'), peer = get(other + 'Pane');
    const sync = () => {
      if (get('Mode').value !== 'side-by-side') return;
      if (peer.scrollLeft !== pane.scrollLeft) peer.scrollLeft = pane.scrollLeft;
      if (peer.scrollTop !== pane.scrollTop) peer.scrollTop = pane.scrollTop;
    };
    pane.onscroll = sync;
    pane.onkeydown = event => {
      const offsets = { ArrowLeft: [-32, 0], ArrowRight: [32, 0], ArrowUp: [0, -32], ArrowDown: [0, 32] };
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      const [x, y] = offsets[event.key];
      pane.scrollLeft += x;
      pane.scrollTop += y;
      sync();
    };
  }
  return {
    update(options) {
      active = options.active === true;
      required = active && options.required === true;
      if (required) get('Enabled').checked = true;
      get('Enabled').disabled = required;
      chooseDestination = options.reviewDestinations === true;
      fixedDestination = options.fixedDestination;
      const key = JSON.stringify([active, chooseDestination, fixedDestination, required, options.bindingKey]);
      if (contextKey !== key) {
        contextKey = key;
        invalidate(active && get('Enabled').checked ? 'Review the current conversion before importing.' : '');
      }
      get('Root').hidden = !active;
      get('MaskApproval').disabled = !maskPartialViewed;
      get('Review').hidden = !get('Enabled').checked;
      get('DestinationField').hidden = !chooseDestination || !get('Enabled').checked;
    },
    ready(action) {
      if (!active || !get('Enabled').checked) return true;
      const expected = destination().conversionDestination;
      const matches = !expected || !action || expected === (['buildNow', 'write'].includes(action) ? 'write' : 'stage');
      return matches && Boolean(viewed || stage?.notRequired) &&
        (!stage?.masterMask?.keyedPartialAlphaPixels || maskPartialViewed && get('MaskApproval').checked);
    },
    intent: () => active ? { previewConversion: get('Enabled').checked, ...destination(), conversionApproval: viewed ? { token: stage.token, ...(stage.masterMask?.keyedPartialAlphaPixels ? { reviewedMaskPartialAlpha: maskPartialViewed && get('MaskApproval').checked } : {}) } : null } : {},
    reset() {
      required = false;
      get('Enabled').checked = false;
      get('Enabled').disabled = false;
      get('Destination').value = 'write';
      get('Review').hidden = get('DestinationField').hidden = true;
      invalidate();
    },
    dispose() { stop(); motion.removeEventListener('change', motionChanged); },
    receive(message) {
      if (!['conversionReview', 'conversionFrame', 'conversionPage', 'conversionAnimation'].includes(message.type)) return false;
      if (message.revision !== revision || !active || !get('Enabled').checked) return true;
      if (message.type === 'conversionReview') {
        get('Review').disabled = false;
        if (!message.error && message.state?.notRequired === true && message.state.items?.length === 0) {
          stage = message.state;
          get('Comparison').hidden = true;
          status('No images require indexed-conversion preview.');
          changed();
          return true;
        }
        if (message.error || !message.state?.items?.length) {
          status(message.error || 'There are no converted images to preview.');
          changed();
          return true;
        }
        stage = message.state;
        const mask = stage.masterMask;
        if (mask) {
          get('MaskSummary').hidden = false;
          get('MaskSummary').textContent = (mask.key ? 'Transparency key RGB ' + mask.key.join(', ') + ' · ' + mask.scope + ' · distance ' + mask.tolerance + '. ' : '') +
            mask.keyedPixels + ' pixels made transparent, including ' + mask.keyedPartialAlphaPixels + ' with partial opacity. ' + mask.warnings.join(' ');
          get('MaskApprovalField').hidden = !mask.keyedPartialAlphaPixels;
        }
        get('Comparison').hidden = false;
        status(stage.items.length + ' indexed output' + (stage.items.length === 1 ? '' : 's') + ' ready for review.');
        drawPage();
        select(Math.max(0, mask?.startPosition ?? 0));
        changed();
        return true;
      }
      if (message.token !== stage?.token) return true;
      if (message.type === 'conversionFrame' && message.frameRequest === frameRequest) {
        pendingFrame = false;
        get('Panes').setAttribute('aria-busy', 'false');
        if (message.error || message.frame?.id !== stage.items[current]?.id) {
          invalidate(message.error || 'The staged image changed. Review the conversion again.');
          changed();
          return true;
        }
        frame = message.frame;
        viewed = true;
        if (frame.masterMask?.keyedPartialAlphaPixels) {
          maskPartialViewed = true;
          get('MaskApproval').disabled = false;
        }
        inspected.add(frame.id);
        const alpha = frame.transparency;
        status('Viewed ' + inspected.size + ' of ' + stage.items.length + '. ' +
          (frame.reindexed ? 'Indexed source shown with its output palette. ' : '') +
          (frame.masterMask ? frame.masterMask.keyedPixels + ' pixels made transparent by the key. ' : '') +
          (alpha ? alpha.transparentPixels + ' transparent pixels; ' + alpha.partialAlphaPixels + ' pixels with partial opacity in this output. Index 0 alpha: ' + alpha.index0Alpha + '.' : ''));
        drawFrame();
        drawPalette();
        drawNavigation();
        changed();
      }
      if (message.type === 'conversionPage' && message.page === page) {
        if (message.error) status(message.error);
        else { pageRows = message.rows; drawPage(); }
      }
      if (message.type === 'conversionAnimation' && message.animationRequest === animationRequest) {
        if (message.error) { status(message.error); return true; }
        plan = message.plan;
        if (!plan?.frames?.length || plan.frames.length < 2) return true;
        playback = createPreviewPlayback(motion.matches);
        const start = plan.frames.findIndex(row => row.position === current);
        if (start >= 0) playback = updatePreviewPlayback(plan, playback, { type: 'seek', frame: start });
        playback = updatePreviewPlayback(plan, playback, { type: 'play', explicit: true });
        get('Play').textContent = 'Pause preview';
        get('Play').setAttribute('aria-pressed', 'true');
        tickId = requestAnimationFrame(tick);
      }
      return true;
    },
  };
}

function clientScript() {
  const functions = [createPreviewPlayback, updatePreviewPlayback, currentPreviewFrame, installConversionPreview].map(fn => fn.toString()).join('\n');
  return 'const installConversionPreview = (() => {\n' + functions + '\nreturn installConversionPreview;\n})();';
}

module.exports = { html, styles, clientScript };
