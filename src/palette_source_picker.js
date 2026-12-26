function mountSourcePicker(root, model, selection, finish) {
  'use strict';
  const $ = (id) => root.getElementById(id);
  const rows = (model && model.rows) || [];
  const warnings = (model && model.warnings) || [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const isGif = rows.some((r) => r.kind === 'frame');
  const composite = rows.find((r) => r.kind === 'composite') || null;
  const listRows = rows.filter((r) => (isGif ? r.kind === 'frame' : r.kind === 'layer'));

  const initial = selection.initial(rows) || [];
  const defLayers = new Set(initial.filter((id) => byId.get(id) && byId.get(id).kind === 'layer'));
  const defFrames = new Set(initial.filter((id) => byId.get(id) && byId.get(id).kind === 'frame'));
  if (isGif && defFrames.size === 0) rows.forEach((r) => { if (r.kind === 'frame') defFrames.add(r.id); });
  const defMode = isGif ? 'frames' : (model.mode === 'layers' ? 'layers' : 'merged');

  let mode = isGif ? 'frames' : (model.mode === 'layers' || model.mode === 'merged' ? model.mode : defMode);
  let layerIds = new Set(defLayers);
  let frameIds = new Set(defFrames);
  if (Array.isArray(model.ids)) {
    const target = mode === 'frames' ? frameIds : layerIds;
    target.clear();
    model.ids.forEach((id) => { if (byId.get(id)?.kind === (isGif ? 'frame' : 'layer')) target.add(id); });
  }

  let solo = null; // Preview only. Never modify the chosen sources.
  let done = false;           // finish() may fire once only
  let seq = 0;                // stale async preview guard
  let failed = false;         // a selected preview failed to decode
  let last = { items: [], colors: [], pixels: 0 };
  const checks = new Map();   // row id -> checkbox (list rebuilt only on mode change)
  const imgCache = new Map(); // preview data URL -> Promise<Image>

  const modeSel = $('mode'), hero = $('hero'), ctx = hero.getContext('2d');
  const accept = $('accept'), msg = $('msg'), hint = $('hint');

  $('file').textContent = model.file || '';
  const info = $('info');
  info.style.whiteSpace = 'pre-line';
  info.textContent = warnings.length ? warnings.join('\n') : 'No source warnings.';

  if (isGif) {
    modeSel.disabled = true;
    modeSel.options[0].textContent = 'Frames';
    modeSel.selectedIndex = 0;
  } else {
    modeSel.selectedIndex = mode === 'layers' ? 0 : 1;
  }

  const activeSet = () => (mode === 'frames' ? frameIds : layerIds);
  const mergedAuto = () => mode === 'merged' && !!composite;
  const activeIds = () => (mergedAuto() ? [composite.id] : Array.from(activeSet()));
  const rgbCss = (v) => 'rgb(' + ((v >> 16) & 255) + ',' + ((v >> 8) & 255) + ',' + (v & 255) + ')';

  function load(src) {
    if (!imgCache.has(src)) {
      imgCache.set(src, new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => rej(new Error('Preview decode failed'));
        im.src = src;
      }));
    }
    return imgCache.get(src);
  }

  function el(tag, text, styles) {
    const n = root.ownerDocument.createElement(tag);
    if (text != null) n.textContent = text;
    if (styles) Object.assign(n.style, styles);
    return n;
  }

  function buildList() {
    const list = $('list');
    list.textContent = '';
    checks.clear();
    $('bulk').style.display=mergedAuto()?'none':'flex';
    if(mergedAuto()){list.append(el('p','Using the saved composition. Choose Separate layers to exclude individual images.',{padding:'8px'}));return;}
    listRows.forEach((r) => {
      const label = el('label', null, { display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 6px' });
      const box = root.ownerDocument.createElement('input');
      box.type = 'checkbox';
      box.name = String(r.id);
      box.checked = activeSet().has(r.id);
      box.addEventListener('change', () => {
        const set = activeSet();
        if (box.checked) set.add(r.id); else set.delete(r.id);
        solo = null;
        update();
      });
      checks.set(r.id, box);
      const thumb = root.ownerDocument.createElement('img');
      thumb.src = r.preview;
      thumb.alt = r.name;
      Object.assign(thumb.style, { width: '40px', height: 'auto', flex: 'none' });
      label.appendChild(box);
      label.appendChild(thumb);
      label.className='layer';
      thumb.className='thumb';
      thumb.style.height='42px';
      const caption=el('span',r.name);
      caption.title=r.name;
      caption.appendChild(el('small',r.colors.length+(r.colors.length===1?' color':' colors')+(isGif?' · '+r.delayMs+' ms':!r.visible?' · Hidden':''),{display:'block'}));
      label.appendChild(caption);
      list.appendChild(label);
    });
    if (!listRows.length) list.appendChild(el('p', 'No selectable images in this source.', { padding: '6px' }));
  }

  function syncChecks() {
    const lock = mergedAuto();
    checks.forEach((box, id) => {
      box.checked = activeSet().has(id);
      box.disabled = lock;
    });
    $('all').disabled = lock || !listRows.length;
    $('none').disabled = lock || !listRows.length;
  }

  function toggleSolo(id) {
    if (mergedAuto()) return;
    solo = solo === id ? null : id;
    const buttons = $('tray').querySelectorAll('button');
    buttons.forEach((btn,i)=>btn.setAttribute('aria-pressed', String(solo === last.items[i].id)));
    hint.textContent = solo ? byId.get(solo).name : isGif ? 'First selected frame' : 'Overlaid for preview only';
    renderPreview();
  }

  function renderLineup() {
    const tray = $('tray');
    tray.textContent = '';
    last.items.forEach((r) => {
      const btn = root.ownerDocument.createElement('button');
      btn.type = 'button';
      btn.setAttribute('title', r.name);
      Object.assign(btn.style, { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', margin: '2px' });
      btn.className = 'tile';
      btn.disabled = mergedAuto();
      btn.setAttribute('aria-pressed', 'false');
      const im = root.ownerDocument.createElement('img');
      im.src = r.preview;
      im.alt = r.name;
      Object.assign(im.style, { width: '56px', height: '46px',objectFit:'contain' });
      btn.appendChild(im);
      btn.appendChild(el('span', r.name, { fontSize: '10px', maxWidth: '72px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }));
      btn.addEventListener('click', () => toggleSolo(r.id));
      tray.appendChild(btn);
    });
    $('number').textContent = last.items.length + ' selected';
  }

  function renderColors() {
    const colors = (last.colors || []).slice().sort((a, b) => b.count - a.count);
    $('unique').textContent = colors.length + ' unique color' + (colors.length === 1 ? '' : 's');
    const inks = $('inks');
    inks.textContent = '';
    colors.slice(0, 64).forEach((c) => {
      const sw = el('span', null, {
        display: 'inline-block', width: '14px', height: '14px', margin: '2px',
        borderRadius: '2px', border: '1px solid rgba(0,0,0,.3)', background: rgbCss(c.rgb)
      });
      sw.setAttribute('title', rgbCss(c.rgb) + ' × ' + c.count);
      inks.appendChild(sw);
    });
    $('counts').textContent = (colors.length > 64 ? '+' + (colors.length - 64) + ' more · ' : '') +
      last.pixels + ' pixels from selection';
    const notice = $('notice');
    notice.textContent = '';
    if(!mergedAuto()){
      const omitted = listRows.filter(r=>!activeSet().has(r.id));
      if(omitted.length) notice.append(el('p',(omitted.length===1?omitted[0].name:omitted.length+' items')+' excluded from images and colors.'));
    }
    notice.appendChild(el('p', last.items.length + ' image' + (last.items.length === 1 ? '' : 's') +
      ' · ' + last.pixels + ' pixels · ' + colors.length + ' colors', { padding: '4px 6px', margin: '0' }));
  }

  function setAccept() {
    const n = last.items.length;
    accept.textContent = n ? 'Use ' + n + ' image' + (n === 1 ? '' : 's') : 'Use selection';
    accept.disabled = done || n === 0 || failed;
  }

  function renderPreview() {
    const my = ++seq;
    const items = last.items;
    if (!items.length) {
      failed = false;
      ctx.clearRect(0, 0, hero.width, hero.height);
      $('scale').textContent = 'Fit';
      setAccept();
      return;
    }
    accept.disabled=true;
    Promise.all(items.map((r) => load(r.preview).then((im) => im, () => null))).then((imgs) => {
      if (my !== seq) return; // a newer selection superseded this render
      failed = imgs.some((im) => !im);
      const first = imgs.find(Boolean);
      if (first && first.naturalWidth && first.naturalHeight) {
        const stage = $('stage');
        const aw = Math.max(32, (stage.clientWidth || 132) - 8);
        const ah = Math.max(32, (stage.clientHeight || 84) - 8);
        const s = Math.min(aw / first.naturalWidth, ah / first.naturalHeight);
        hero.width = Math.max(1, Math.round(first.naturalWidth * s));
        hero.height = Math.max(1, Math.round(first.naturalHeight * s));
        ctx.clearRect(0, 0, hero.width, hero.height);
        const draw = solo ? [imgs[items.findIndex(r=>r.id===solo)]] : isGif ? imgs.slice(0,1) : imgs; // PSD: source order, later on top
        ctx.imageSmoothingEnabled=false;
        draw.forEach((im) => { if (im) ctx.drawImage(im, 0, 0, hero.width, hero.height); });
        $('scale').textContent = Math.round(s * 100) + '%';
      }
      setAccept();
      msg.textContent = failed ? 'Preview failed. Deselect the affected image or cancel.' : warnings.length ? 'Raw layer details available under Source details.' : model.file;
    });
  }

  function update() {
    last = selection.select(rows, mode, activeIds()) || { items: [], colors: [], pixels: 0 };
    hint.textContent = mode === 'merged' ? 'Combined view' : mode === 'layers' ? 'Overlaid for preview only' : 'First selected frame';
    hint.style.fontWeight = '600';
    $('pick').textContent = isGif ? 'Choose frames' : mergedAuto() ? 'Merged image' : 'Choose layers';
    $('fraction').textContent = mergedAuto() ? '1 image' : last.items.length + ' / ' + listRows.length;
    $('total').textContent = last.items.length + ' selected';
    syncChecks();
    renderLineup();
    renderColors();
    setAccept();
    renderPreview();
  }

  modeSel.addEventListener('change', () => {
    if (isGif) return;
    mode = modeSel.selectedIndex === 0 ? 'layers' : 'merged';
    solo = null; // split choices live in layerIds/frameIds and survive the switch
    buildList();
    update();
  });
  $('all').addEventListener('click', () => {
    listRows.forEach((r) => activeSet().add(r.id));
    solo = null;
    update();
  });
  $('none').addEventListener('click', () => {
    activeSet().clear();
    solo = null;
    update();
  });
  $('reset').addEventListener('click', () => {
    mode = defMode;
    layerIds = new Set(defLayers);
    frameIds = new Set(defFrames);
    solo = null;
    if (!isGif) modeSel.selectedIndex = mode === 'layers' ? 0 : 1;
    buildList();
    update();
    msg.textContent = 'Defaults restored.';
  });
  $('cancel').addEventListener('click', () => {
    if (done) return;
    done = true;
    finish(null);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !done) {
      e.preventDefault(); e.stopPropagation();
      done = true;
      finish(null);
    }
  });
  accept.addEventListener('click', () => {
    if (done || accept.disabled) return;
    done = true;
    finish({ mode, ids: Array.from(activeSet()) });
  });

  buildList();
  update();
  if (warnings.length) msg.textContent = warnings.length + ' source warning' + (warnings.length === 1 ? '' : 's') + ' — see Source details.';
}

module.exports = { mountSourcePicker };
