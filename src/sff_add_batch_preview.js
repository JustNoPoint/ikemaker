'use strict';

// Quick Add: every chosen image beside the result that its chosen palette gives, in one scrolling list at the bottom of the
// box. It only reads. It uses the same palette code as Review and Write, asks no question and never counts as a review.
const MAX_ROWS = 12, MAX_PIXELS = 16_000_000, MAX_NATIVE = 1024;
const LATER = 'No result yet. ';

function resultOf(source, palette, context) {
  const { readIndexedPng } = require('./palette_indexed_png');
  const plane = (image, colors = image.colors) => ({ width: image.width, height: image.height, indices: image.indices, colors });
  if (palette === 'true-color') return { same: true, note: 'True color. The image is stored as it is.' };
  if (palette === 'needs-palette') return { note: LATER + 'Palette Workshop makes the palette for this image.' };
  if (palette === 'unresolved-base') return { note: LATER + 'Choose a valid Base palette for this run.' };
  if (palette === 'image') {
    const image = require('./sff_exact_image_palette').exactImagePalette(source, { writerMode: context.writerMode, materialize: false });
    const colors = context.reversed ? require('./act_palette_order').colorsForOrder(image.colors, 'reversed') : image.colors;
    return { ...plane(image, colors), label: 'Its own palette' + (context.reversed ? ', reversed order' : '') };
  }
  const [, kind, id] = /^([a-z-]+):(\d+,\d+)$/.exec(palette) || [];
  const rows = context.archive.palettes.filter(row => `${row.group},${row.number}` === id);
  if (rows.length !== 1) return { note: LATER + 'Choose one palette of this SFF.' };
  const colors = require('./sff_reader').paletteRgba(context.archive, rows[0].index), label = 'Palette ' + id;
  if (kind !== 'master') {
    if (source[25] !== 3) return { note: LATER + label + ' needs an indexed PNG. This image is true color.' };
    require('./sff_base_palette_host').assertEmbeddedSlot0Opacity({ buffers: [source], archive: context.archive, baseId: id, storedId: '' });
    return { ...plane(readIndexedPng(source), colors), label, exact: true };
  }
  const master = require('./sff_master_intake'), { transparency, nearest, order, sample } = context.master;
  const direct = !transparency && !nearest ? require('./sff_base_palette_host').indexedArchiveMapping({ buffers: [source], archive: context.archive, paletteIndex: rows[0].index, order }) : null;
  if (direct) return { ...plane(readIndexedPng(direct.buffers[0])), label };
  const plan = master.analyzeExactMaster(sample ? [sample, source] : [source], colors, master.nearestPolicy(context.archive, { transparency, nearest }));
  const at = sample ? 1 : 0, mine = plan.rows.filter(row => row.images.includes(at)), missing = mine.filter(row => !row.candidates.length).length;
  if (missing) return { note: LATER + missing + ' color' + (missing === 1 ? ' is' : 's are') + ' not in ' + label + '.' };
  // Equal colors look the same in any of their slots. Different nearest colors wait for the person's own choice.
  const decisions = {}, chosen = new Map((context.replacements || []).map(row => [row.source.join(','), row.slot]));
  for (const row of plan.ambiguities) {
    const looks = new Set(row.candidates.map(index => colors[index].join(',')));
    decisions[row.id] = chosen.get(row.id) ?? (looks.size === 1 ? row.candidates[0] : undefined);
    if (mine.includes(row) && decisions[row.id] === undefined) return { note: LATER + 'Choose which of the equally close colors of ' + label + ' to use first.' };
  }
  const own = { ...plan, images: [plan.images[at]], rows: mine, unmatched: [] };
  const replaced = mine.filter(row => row.nearest).length;
  return { ...plane(readIndexedPng(master.materializeExactMaster(own, decisions, { reviewedPartialAlpha: true })[0])), label: label + (replaced ? ', ' + replaced + ' nearest color' + (replaced === 1 ? '' : 's') : '') };
}

// Zoom needs the image's own pixels. A very large image is shown reduced, and its row says so.
function picture(image) {
  if (image.width > MAX_NATIVE || image.height > MAX_NATIVE) return require('./sff_intake_preview').sourcePreview(null, image);
  return 'data:image/png;base64,' + require('./sff_reader').rgbaPng(image.width, image.height, Buffer.from(image.rgba)).toString('base64');
}

function previewRow(id, source, palette, context) {
  const row = { id };
  try {
    const width = source.readUInt32BE(16), height = source.readUInt32BE(20), total = width * height;
    if (total > MAX_PIXELS) return { ...row, note: 'This image is too large for the preview. Import is not affected.' };
    const image = require('./palette_index_organizer_model').decodePng(source, { maximumPixels: MAX_PIXELS });
    if (source[25] === 3) require('./palette_indexed_png').readIndexedPng(source).indices.forEach((index, pixel) => { if (!index) image.rgba[pixel * 4 + 3] = 0; });
    row.source = picture(image);
    if (width > MAX_NATIVE || height > MAX_NATIVE) row.reduced = true;
    if (palette === 'quick-index') return { ...row, ...context.quickIndex(id) };
    const result = resultOf(source, palette, context);
    if (result.same) return { ...row, result: row.source, note: result.note };
    if (!result.indices) return { ...row, note: result.note };
    const rgba = Buffer.alloc(total * 4);
    let changed = 0, visible = 0;
    for (let pixel = 0; pixel < total; pixel++) {
      const index = result.indices[pixel], color = result.colors[index] || [0, 0, 0, 0], at = pixel * 4, alpha = index ? color[3] : 0;
      rgba[at] = color[0]; rgba[at + 1] = color[1]; rgba[at + 2] = color[2]; rgba[at + 3] = alpha;
      const before = image.rgba[at + 3];
      if (!before && !alpha) continue;
      visible++;
      if (before !== alpha || image.rgba[at] !== color[0] || image.rgba[at + 1] !== color[1] || image.rgba[at + 2] !== color[2]) changed++;
    }
    const facts = changed ? changed + ' of ' + visible + ' visible pixels change' + (result.exact ? '. The image must already match this palette' : '') : 'Colors stay the same';
    return { ...row, result: picture({ width: result.width, height: result.height, rgba }), changed, note: result.label + ' · ' + facts + '.' };
  } catch (error) { return { ...row, note: LATER + error.message }; }
}

// resolve(message, ids) checks the target and the source files again and returns their bytes and the current choices.
function createBatchPreview(resolve) {
  return {
    handle(message) {
      const reply = { type: 'batchPreview', revision: message.revision };
      try {
        const ids = Array.isArray(message.previewIds) ? message.previewIds : [];
        if (!ids.length || ids.length > MAX_ROWS || ids.some(id => !message.sourceIds?.includes(id))) throw Error('Choose current images to preview.');
        const { buffers, ...context } = resolve(message, ids), palettes = new Map(Array.isArray(message.previewPalettes) ? message.previewPalettes : []);
        return { ...reply, rows: ids.map((id, index) => previewRow(id, buffers[index], String(palettes.get(id) || message.palette || 'image'), context)) };
      } catch (error) { return { ...reply, ids: message.previewIds, error: error.message }; }
    }
  };
}

function html(prefix) {
  return `<details id="${prefix}Batch" class="sff-add-disclosure" open><summary>Preview of all images</summary>
    <div class="sff-add-row"><label>Palette <select id="${prefix}BatchPalette" aria-label="Palette for the previewed images"></select></label><label>Zoom <select id="${prefix}BatchZoom" aria-label="Preview zoom"><option value="fit">Fit</option><option value="1">1:1</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option></select></label></div>
    <p id="${prefix}BatchStatus" class="muted" role="status"></p>
    <ul id="${prefix}BatchRows" class="sff-add-batch" tabindex="0" aria-label="Chosen images and their results"></ul></details>`;
}
function styles() {
  return `.sff-add-batch{box-sizing:border-box;list-style:none;margin:4px 0 0;padding:0;height:min(340px,46vh);min-height:120px;overflow:auto;overflow-anchor:none;overscroll-behavior:contain;resize:vertical;border:1px solid var(--vscode-panel-border)}
.sff-add-batch li{box-sizing:border-box;display:grid;grid-template-columns:104px 14px 104px minmax(0,1fr);gap:6px;align-items:center;height:112px;padding:4px 6px;border-bottom:1px solid var(--vscode-panel-border);overflow:hidden}
.sff-add-batch figure{margin:0;width:104px;text-align:center;font-size:11px}
.sff-add-batch figure>span{display:grid;place-items:center;height:84px;background:repeating-conic-gradient(#484848 0% 25%,#363636 0% 50%) 0 0/12px 12px}
.sff-add-batch img{max-width:100%;max-height:84px;image-rendering:pixelated}
.sff-add-batch li>div{min-width:0;max-height:100%;overflow:auto;overflow-wrap:anywhere;font-size:12px}
.sff-add-batch li>div p{margin:2px 0;font-size:12px}
.sff-add-batch li[aria-busy=true] .sff-add-batch-result img{opacity:.45}
/* A chosen zoom gives each image of a pair the same whole-number scale in its own scrolling frame. */
.sff-add-batch[data-zoom] li{height:auto;grid-template-columns:minmax(0,1fr) 14px minmax(0,1fr)}
.sff-add-batch[data-zoom] figure{width:auto;min-width:0}
.sff-add-batch[data-zoom] figure>span{display:flex;height:220px;overflow:auto}
.sff-add-batch[data-zoom] img{max-width:none;max-height:none;margin:auto;flex:none}
.sff-add-batch[data-zoom] li>div{grid-column:1/-1;max-height:none}
@media(max-width:420px){.sff-add-batch li{grid-template-columns:72px 10px 72px minmax(0,1fr);gap:3px}.sff-add-batch figure{width:72px}}
`;
}

function installBatchPreview(prefix, { send }) {
  const box = document.getElementById(prefix + 'Batch'), list = document.getElementById(prefix + 'BatchRows'), status = document.getElementById(prefix + 'BatchStatus');
  if (!box || !list || typeof IntersectionObserver !== 'function') return null;
  const rows = new Map(), seen = new Set();
  let revision = 0, sent = 0, timer = 0, waiting = false, choices = '', order = '', blocked = '';
  const watch = new IntersectionObserver(entries => {
    for (const entry of entries) { if (entry.isIntersecting) seen.add(entry.target.dataset.batchId); else seen.delete(entry.target.dataset.batchId); }
    ask(0);
  }, { rootMargin: '120px 0px' });
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  const zoom = document.getElementById(prefix + 'BatchZoom'), choice = document.getElementById(prefix + 'BatchPalette'), main = document.getElementById(prefix + 'Palette');
  const size = img => { const scale = Number(zoom?.value); img.style.width = scale && img.naturalWidth ? img.naturalWidth * scale + 'px' : ''; img.style.height = scale && img.naturalHeight ? img.naturalHeight * scale + 'px' : ''; };
  const picture = (img, src) => { if (!src) img.removeAttribute('src'); else if (img.getAttribute('src') !== src) img.src = src; img.hidden = !src; };
  // Neither control is an import setting, so neither retires a reviewed plan: the palette list speaks through the real one.
  for (const node of [zoom, choice]) for (const type of ['input', 'change']) node?.addEventListener(type, event => event.stopPropagation());
  zoom?.addEventListener('change', () => { if (Number(zoom.value)) list.dataset.zoom = zoom.value; else delete list.dataset.zoom; for (const img of list.querySelectorAll('img')) size(img); });
  choice?.addEventListener('change', () => { main.value = choice.value; main.dispatchEvent(new Event('input', { bubbles: true })); main.dispatchEvent(new Event('change', { bubbles: true })); });
  function mirror() {
    if (!choice || !main?.options) return;
    if (choice.innerHTML !== main.innerHTML) choice.innerHTML = main.innerHTML;
    choice.value = main.value; choice.disabled = main.disabled;
  }
  if (main) main.addEventListener('change', mirror);
  function ask(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (waiting || blocked || !box.open) return;
      const ids = [...rows].filter(([id, row]) => seen.has(id) && row.revision !== revision).slice(0, 12).map(([id]) => id);
      if (!ids.length) return;
      waiting = true;
      sent = revision;
      send({ action: 'batchPreview', revision, previewIds: ids });
    }, delay);
  }
  function make(source) {
    const item = document.createElement('li'), row = { item, revision: -1 };
    item.dataset.batchId = source.id;
    item.innerHTML = '<figure><span><img alt="" hidden></span><figcaption>Selected</figcaption></figure><span aria-hidden="true">→</span><figure class="sff-add-batch-result"><span><img alt="" hidden></span><figcaption>Result</figcaption></figure><div><strong></strong><p class="muted"></p><p></p></div>';
    [row.source, row.result] = item.querySelectorAll('img');
    [row.size, row.note] = item.querySelectorAll('p');
    const frames = [row.source.parentElement, row.result.parentElement];
    for (const img of [row.source, row.result]) img.addEventListener('load', () => size(img));
    // The two frames of a pair scroll together, so that the same pixels stay side by side.
    frames.forEach((frame, at) => frame.addEventListener('scroll', () => { const other = frames[1 - at]; if (other.scrollLeft !== frame.scrollLeft) other.scrollLeft = frame.scrollLeft; if (other.scrollTop !== frame.scrollTop) other.scrollTop = frame.scrollTop; }));
    row.name = item.querySelector('strong');
    watch.observe(item);
    return row;
  }
  box.addEventListener('toggle', () => ask(0));
  // Notes above and below may change their height. The list stays where it is on the screen while it is being used.
  const body = box.closest('.sff-add-body'), used = () => list.matches(':hover') || document.activeElement === list;
  if (body) {
    let top = null;
    const place = () => list.getBoundingClientRect().top, note = () => { top = box.open && used() ? place() : null; };
    for (const type of ['scroll', 'pointerover', 'focusin']) body.addEventListener(type, note, { passive: true });
    const hold = new ResizeObserver(() => {
      if (top === null || !used()) { box.style.marginBottom = ''; return; }
      const move = place() - top;
      if (Math.abs(move) < 1) return;
      const room = body.scrollHeight - body.clientHeight - body.scrollTop;
      if (move > room) box.style.marginBottom = (parseFloat(box.style.marginBottom) || 0) + move - room + 'px';
      body.scrollTop += move;
    });
    for (const node of [body, ...body.querySelectorAll('.sff-add-layout,#' + prefix + 'Options')]) hold.observe(node);
  }
  return {
    update(sources, state) {
      mirror();
      const nextOrder = JSON.stringify(sources.map(source => source.id)), nextChoices = JSON.stringify([nextOrder, state.key]);
      if (nextOrder !== order) {
        order = nextOrder;
        const keep = new Set(sources.map(source => source.id)), scroll = list.scrollTop;
        for (const [id, row] of rows) if (!keep.has(id)) { watch.unobserve(row.item); row.item.remove(); rows.delete(id); seen.delete(id); }
        for (const source of sources) {
          const row = rows.get(source.id) || make(source);
          rows.set(source.id, row);
          text(row.name, source.name);
          text(row.size, source.width + '×' + source.height);
          row.source.alt = 'Selected image ' + source.name;
          row.result.alt = 'Result for ' + source.name;
          picture(row.source, source.previewImage || row.source.getAttribute('src'));
          list.append(row.item);
        }
        list.scrollTop = scroll;
      }
      if (nextChoices !== choices) {
        choices = nextChoices;
        blocked = state.blocked || '';
        revision++;
        for (const row of rows.values()) {
          row.item.setAttribute('aria-busy', String(!blocked));
          if (blocked) { picture(row.result, ''); text(row.note, blocked); }
        }
        ask(180);
      }
      text(status, sources.length ? sources.length + ' image' + (sources.length === 1 ? '' : 's') + '. Selected image on the left, stored result on the right.' + (state.crop ? ' Crop is applied when the SFF is written.' : '') : '');
    },
    receive(message) {
      if (message.type !== 'batchPreview') return false;
      if (message.revision === sent) waiting = false;
      if (message.revision === revision) {
        for (const item of message.rows || (message.ids || []).map(id => ({ id, note: message.error }))) {
          const row = rows.get(item.id);
          if (!row) continue;
          row.revision = revision;
          picture(row.source, item.source || row.source.getAttribute('src'));
          picture(row.result, item.result);
          text(row.note, (item.note || '') + (item.reduced ? ' Shown reduced: larger than 1024 pixels.' : ''));
          row.item.setAttribute('aria-busy', 'false');
        }
      }
      ask(0);
      return true;
    }
  };
}

module.exports = { createBatchPreview, html, styles, clientScript: () => installBatchPreview.toString() };
