'use strict';

const fields = [
  ['numbering.group','Sprite group','optional-number'], ['numbering.startIndex','First sprite index','number'], ['numbering.step','Frame index step','number'],
  ['numbering.collisionPolicy','Sprite conflict','select',[['stop','Stop for review'],['skip','Skip conflicting frames'],['next-free','Use next free index']]],
  ['registration.anchor','Anchor','select',['top-left','top-center','top-right','center-left','center','center-right','bottom-left','bottom-center','bottom-right']],
  ['registration.offsetX','Sprite X offset','number'], ['registration.offsetY','Sprite Y offset','number'], ['registration.cropMode','Crop','select',[['none','Do not crop'],['before-axis','Before axis'],['after-axis','After axis']]],
  ['palette.mode','Palette','select',[['own','Own exact palette'],['shared','One shared palette'],['master','Exact embedded master'],['true-color','True Color']]],
  ['palette.masterId','Master palette','palettes'], ['palette.order','Index order','select',['first-occurrence','hue','hexadecimal','brightness','frequency']],
  ['palette.group','New palette group','optional-number'], ['palette.index','New palette index','optional-number'], ['palette.name','New palette name','text'],
  ['transparency.mode','Transparency','select',[['alpha','Preserve transparency'],['corner','Sample a corner'],['explicit','Pick a color'],['background','Use the assigned PSD background color as a key']]],
  ['transparency.corner','Sampled corner','select',['top-left','top-right','bottom-left','bottom-right']], ['transparency.sourceId','Sample from','sources'],
  ['transparency.color','Transparency key','color'], ['transparency.scope','Key applies to','select',[['global','All matching pixels'],['edge-connected','Edge-connected background']]],
  ['transparency.tolerance','RGB distance','number'], ['preview.enabled','Preview indexed images before import','boolean'],
  ['air.enabled','Add this layer to AIR','boolean'], ['air.target','Connected AIR file','air-targets'], ['air.operation','AIR action operation','select',[['create','Create action'],['append','Append to action']]],
  ['air.action','AIR action number','optional-number'], ['air.name','AIR action name','text'], ['air.duration','Frame duration, ticks','number'],
  ['air.x','AIR X offset','number'], ['air.y','AIR Y offset','number'], ['air.loopAt','Loop frame (zero-based)','optional-number'],
  ['bake.enabled','Review silhouette bake after import','boolean']
];

function html(prefix, { compact = false } = {}) {
  const id = suffix => `${prefix}Layered${suffix}`;
  return `<div id="${id('Root')}" class="advanced-layered${compact?' advanced-layered-compact':''}" hidden><label><input id="${id('Enable')}" type="checkbox"> Advanced Layered</label>
    <button id="${id('Configure')}" type="button" hidden>Layer settings…</button>
    <button id="${id('Review')}" type="button" hidden>Review all layers</button>
    <p id="${id('Status')}" role="status"></p><ul id="${id('Summary')}"></ul>
    <label id="${id('AlphaField')}" hidden><input id="${id('Alpha')}" type="checkbox"> I reviewed partial transparency for these layers</label>
    <div id="${id('ReviewHome')}"><section id="${id('Preview')}" hidden aria-label="Staged layer comparison"><div class="layer-preview-toolbar"><label>Preview scope <select id="${id('Scope')}"></select></label>
      <label id="${id('StackField')}" hidden>PSD stack order <select id="${id('Stack')}"><option value="">Choose page 1 position</option><option value="top-first">Page 1 is the top artwork layer</option><option value="bottom-first">Page 1 is the bottom artwork layer</option></select></label>
      <label>Staged image <select id="${id('Frame')}"></select></label>
      <button id="${id('PreviousFrame')}" type="button" aria-label="Previous image" title="Previous image">${compact?'‹':'Previous image'}</button><button id="${id('NextFrame')}" type="button" aria-label="Next image" title="Next image">${compact?'›':'Next image'}</button><output id="${id('FrameCount')}"></output>
      <button id="${id('Play')}" type="button" disabled>Play sequence</button>
      <label>View <select id="${id('View')}"><option value="original">Original</option><option value="indexed">Indexed</option><option value="compare"${compact?' selected':''}>Side-by-side</option></select></label>
      <label>Zoom <input id="${id('Zoom')}" type="range" min="25" max="800" step="25" value="100"></label></div>
      <div class="quick-index-comparison" data-background="checker"><div id="${id('OriginalPane')}" tabindex="0" aria-label="Original layer">${compact?'<span class="layer-preview-image-label" aria-hidden="true">Original</span>':''}<img id="${id('Original')}" alt="Original layer"></div><div id="${id('IndexedPane')}" tabindex="0" aria-label="Indexed layer">${compact?'<span class="layer-preview-image-label" aria-hidden="true">Indexed</span>':''}<img id="${id('Indexed')}" alt="Staged indexed layer"></div></div>
    </section></div>
    ${compact?`<dialog id="${id('Editor')}" aria-labelledby="${id('Title')}"><h2 id="${id('Title')}">Advanced Layered · Layer settings</h2>
      <div class="layer-settings-body">
        <div class="layer-settings-navigation"><label>Artwork layer <select id="${id('Layer')}"></select></label>
          <button id="${id('Previous')}" type="button" aria-label="Previous layer">${compact?'‹':'Previous layer'}</button>
          <button id="${id('Next')}" type="button" aria-label="Next layer">${compact?'›':'Next layer'}</button></div>
        <div id="${id('Fields')}" class="layer-editor-fields"></div>
        <details id="${id('CopyDetails')}"><summary>Copy overrides to selected layers</summary><div id="${id('CopyTargets')}"></div><button id="${id('Copy')}" type="button">Copy overrides</button></details>
        <button id="${id('Reset')}" type="button">Reset this layer to Base</button>
        <p id="${id('EditorStatus')}" role="status"></p>
      </div>
      <div class="layer-settings-footer"><button id="${id('Cancel')}" type="button">Revert page</button>
        <button id="${id('Keep')}" type="button">Keep layer settings</button></div>
    </dialog>`:`<dialog id="${id('Editor')}" aria-labelledby="${id('Title')}"><h3 id="${id('Title')}">Advanced Layered settings</h3>
      <button id="${id('Previous')}" type="button">Previous layer</button><label>Artwork layer <select id="${id('Layer')}"></select></label><button id="${id('Next')}" type="button">Next layer</button>
      <div id="${id('Fields')}" class="layer-editor-fields"></div>
      <details id="${id('CopyDetails')}"><summary>Copy overrides to selected layers</summary><div id="${id('CopyTargets')}"></div><button id="${id('Copy')}" type="button">Copy overrides</button></details>
      <p id="${id('EditorStatus')}" role="status"></p><button id="${id('Reset')}" type="button">Reset this layer to Base</button>
      <button id="${id('Keep')}" type="button">Keep settings</button><button id="${id('Cancel')}" type="button">Revert this layer page</button>
    </dialog>`}</div>`;
}

function styles() {
  return `.advanced-layered{padding:.5rem 0}.advanced-layered [hidden]{display:none!important}.advanced-layered dialog{max-height:85vh;width:min(660px,92vw);overflow:auto;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border)}.layer-editor-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,212px),1fr));gap:8px;margin:10px 0}.layer-editor-fields fieldset{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:4px;min-width:0}.layer-editor-fields input,.layer-editor-fields select{max-width:100%;min-width:0}.layer-editor-fields input[type=checkbox]{justify-self:start;width:auto;height:auto;min-height:initial}
.advanced-layered-compact dialog{box-sizing:border-box;width:min(620px,calc(100vw - 28px));max-height:calc(100dvh - 30px);padding:0;overflow:hidden;border-color:var(--vscode-focusBorder)}
.advanced-layered-compact dialog[open]{display:flex;flex-direction:column}
.advanced-layered-compact dialog::backdrop{background:rgba(0,0,0,.5)}
.advanced-layered-compact h2{font-size:16px;margin:0;padding:10px 13px 4px}
.layer-settings-body{overflow:auto;min-height:0;padding:2px 13px 7px}
.layer-settings-navigation,.layer-settings-footer{display:flex;align-items:end;gap:6px}
.layer-settings-navigation select{display:block;max-width:100%;min-height:24px}
.layer-settings-navigation button{min-width:30px}
.layer-settings-navigation label{min-width:0}
.layer-settings-footer{justify-content:flex-end;border-top:1px solid var(--vscode-panel-border);padding:7px 13px}
.advanced-layered-compact .layer-editor-fields{display:block;margin:4px 0}
.advanced-layered-compact fieldset{border:1px solid var(--vscode-panel-border);padding:4px 7px 6px;margin:4px 0;min-width:0}
.advanced-layered-compact .layer-editor-fields fieldset.layer-setting-group{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;align-items:start}
.layer-setting-group legend{font-weight:600}
.advanced-layered-compact fieldset.layer-setting{display:flex;flex-direction:column;gap:2px;border:0;padding:0;margin:0;min-width:0}
.advanced-layered-compact fieldset.layer-setting legend{padding:0;font-size:11px;font-weight:400;overflow-wrap:anywhere}
.advanced-layered-compact dialog :is(select,input:not([type=checkbox],[type=range])){box-sizing:border-box;min-height:24px;padding:1px 3px;font-size:12px;color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}
.advanced-layered-compact dialog :is(input,select):disabled{opacity:.75}
.layer-setting :is(input,select):not([type=checkbox]){width:100%}
.advanced-layered-compact .layer-setting button{font-size:10px;padding:0 3px;min-height:16px;align-self:flex-start;max-width:100%;white-space:normal;border-color:transparent;background:var(--vscode-button-secondaryBackground,transparent);color:var(--vscode-button-secondaryForeground,var(--vscode-foreground))}
.advanced-layered-compact .layer-setting button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}
.advanced-layered-compact .layer-setting-group .layer-setting-wide{grid-column:span 2}
.layer-settings-preview{grid-column:1/-1}
.layer-settings-preview [id$="LayeredPreview"]{margin-top:5px}
.layer-settings-preview .quick-index-comparison>div{min-height:48px;max-height:92px}
.layer-settings-preview .layer-preview-toolbar{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:4px;font-size:11px}
.layer-settings-preview .layer-preview-toolbar label{display:flex;align-items:center;gap:4px;max-width:100%}
.layer-settings-preview .layer-preview-toolbar select{max-width:min(192px,64vw)}
.layer-settings-preview .layer-preview-toolbar input[type=range]{width:80px}
.layer-settings-preview .layer-preview-toolbar button{padding:1px 5px;min-height:24px}
.layer-settings-preview .quick-index-comparison img{image-rendering:pixelated}
.layer-preview-image-label{display:block;width:max-content;padding:1px 4px;margin-bottom:2px;color:var(--vscode-foreground);background:var(--vscode-editor-background);font-size:11px}
.layer-settings-preview-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.layer-settings-preview-tools p,.advanced-layered-compact p:empty{margin:0}
.layer-settings-more summary{cursor:pointer}
.layer-settings-more [id$="LayeredCopyTargets"] label{display:inline-block;margin-inline-end:6px}
@media(max-width:540px){.advanced-layered-compact .layer-editor-fields fieldset.layer-setting-group{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:360px){.advanced-layered-compact .layer-editor-fields fieldset.layer-setting-group{grid-template-columns:repeat(2,minmax(0,1fr))}}`;
}

function installAdvancedLayeredControls(prefix, config, fields) {
  const get = suffix => document.getElementById(prefix + 'Layered' + suffix);
  if (!get('Root')) return null;
  const compact = get('Root').classList.contains('advanced-layered-compact');
  const eligible = () => config.eligible && (!compact || config.targetVersion==='2.1');
  const stores = globalThis.ikemenAdvancedLayered || (globalThis.ikemenAdvancedLayered = new Map());
  let state = stores.get(prefix);
  if (!state) { state = { overrides: new Map(), revision: 0, frameRequest: 0, viewed: new Set() }; stores.set(prefix, state); }
  const artwork = () => config.entries.filter(entry => typeof entry.slot === 'number');
  const active = () => eligible() && get('Enable').checked;
  const overrides = key => state.overrides.get(key) || {};
  const snapshot = () => ({ overrides: artwork().map(entry => ({ key: entry.group.key, fields: overrides(entry.group.key) })).filter(item => Object.keys(item.fields).length) });
  const seenPreview = () => !state.review?.items.some(item => item.preview && item.mode !== 'true-color' && !state.viewed.has(item.layerKey));
  function stopPlayback() {
    state.playing = false;
    clearTimeout(state.timer);
    get('Play').textContent = 'Play sequence';
  }
  function invalidate() {
    stopPlayback();
    state.revision++; state.frameRequest++; state.review = state.frame = null; state.viewed.clear();
    const count = snapshot().overrides.length;
    get('Status').textContent = active() ? 'Review all layers to confirm the complete sprite and palette mapping.' : count ? `${count} artwork layer(s) retain overrides while Advanced Layered is off.` : '';
    get('Summary').replaceChildren();
    if (compact && get('Editor').open) get('EditorStatus').textContent = '';
    get('Alpha').checked = false; get('AlphaField').hidden = get('Preview').hidden = true;
  }
  const signature = JSON.stringify([config.entries.map(entry => [entry.group.key, entry.slot, entry.palette, entry.group.sources.map(row => row.id)]), config.base, config.writerMode]);
  if (signature !== state.signature) { state.signature = signature; invalidate(); }
  get('Root').hidden = !eligible();
  get('Configure').hidden = get('Review').hidden = !active();
  get('Configure').disabled = !artwork().length;
  get('Review').disabled = !artwork().length || config.writerMode !== 'ikemaker';
  function inherited(field) {
    const [section, key] = field.split('.'), value = config.base[section]?.[key];
    if (field === 'numbering.group') return Number(value || 0) + (artwork().find(entry => entry.group.key === state.editing)?.slot || 0) * 10000;
    return value ?? null;
  }
  const options = (select, values) => select.replaceChildren(...values.map(value => {
    const [key, text] = Array.isArray(value) ? value : [value, value];
    return new Option(text, key ?? '');
  }));
  function drawPage(key) {
    const entries = artwork(), index = entries.findIndex(entry => entry.group.key === key);
    if (index < 0) return;
    state.editing = key; state.initial = { ...overrides(key) };
    options(get('Layer'), entries.map(entry => [entry.group.key, entry.group.name]));
    get('Layer').value = key; get('Previous').disabled = index === 0; get('Next').disabled = index === entries.length - 1;
    get('EditorStatus').textContent = '';
    const controlsByField = new Map(fields.map(([field, label, type, choices]) => {
      const title = compact && field==='air.duration' ? 'Layer duration, ticks' : label;
      const box = document.createElement('fieldset'), legend = document.createElement('legend'); legend.textContent = title; box.append(legend);
      const choice = document.createElement('select'); choice.setAttribute('aria-label', title + ' inheritance');
      options(choice, [['inherit','Inherit from Base'],['override','Override']]);
      const select = ['select','palettes','sources','air-targets'].includes(type), input = document.createElement(select ? 'select' : 'input');
      input.setAttribute('aria-label', title);
      const values = entries.flatMap(entry => entry.group.sources);
      if (select) options(input, choices || (type === 'palettes' ? [['','Choose a palette'], ...config.palettes.map(row => [row.id, row.id])] : type === 'air-targets' ? [['','Choose connected AIR'], ...config.airTargets.map(row => [row.filename, row.label])] : [['','First admitted image'], ...values.map(source => [source.id, source.name])]));
      else input.type = type === 'optional-number' ? 'number' : type === 'boolean' ? 'checkbox' : type;
      const value = Object.hasOwn(overrides(key), field) ? overrides(key)[field] : inherited(field);
      function setValue(value) {
        if (type === 'boolean') input.checked = Boolean(value);
        else if (type === 'color') input.value = Array.isArray(value) ? '#' + value.map(channel => channel.toString(16).padStart(2,'0')).join('') : '#ff00ff';
        else input.value = value ?? '';
      }
      function readValue() {
        if (type === 'boolean') return input.checked;
        if (type === 'color') return input.value.slice(1).match(/../g).map(hex => parseInt(hex,16));
        if (type === 'number' || type === 'optional-number') return input.value === '' ? null : Number(input.value);
        if (['palettes','sources','air-targets'].includes(type)) return input.value || null;
        return input.value;
      }
      const overridden = Object.hasOwn(overrides(key), field);
      setValue(value); choice.value = overridden ? 'override' : 'inherit'; input.disabled = !overridden;
      const write = () => {
        const current = { ...overrides(key) };
        if (choice.value === 'override') current[field] = readValue(); else delete current[field];
        state.overrides.set(key, current);
        invalidate();
        if (compact) syncFields();
      };
      choice.onchange = () => { input.disabled = choice.value !== 'override'; if (input.disabled) setValue(inherited(field)); write(); };
      input.onchange = write;
      if (compact) {
        box.className = 'layer-setting';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        function labelOverride() {
          toggle.textContent = input.disabled ? 'Override' : 'Use Base';
          toggle.setAttribute('aria-label', toggle.textContent+' · '+title);
        }
        toggle.onclick = () => {
          choice.value = input.disabled ? 'override' : 'inherit';
          choice.onchange();
          labelOverride();
        };
        labelOverride();
        box.append(input, toggle);
      } else box.append(choice,input);
      return [field,{ box,input,readValue }];
    }));
    const frameEditor = document.createElement('fieldset'), frameTitle = document.createElement('legend'), frame = document.createElement('select');
    frameTitle.textContent = 'AIR per-frame overrides'; frame.setAttribute('aria-label', 'AIR frame source');
    options(frame, entries[index].group.sources.map(source => [source.id, source.name]));
    const controls = [['duration','Frame duration, ticks'],['x','Frame X offset'],['y','Frame Y offset']].map(([key, title]) => {
      const input = document.createElement('input'); input.type = 'number'; input.placeholder = 'Use layer default'; input.setAttribute('aria-label', title);
      const label = document.createElement('label'); label.append(document.createTextNode(title), input); return { key, input, label };
    });
    function useFrame() {
      const current = overrides(key)['air.frameOverrides']?.[frame.value] || {};
      for (const control of controls) control.input.value = current[control.key] ?? '';
    }
    for (const control of controls) control.input.onchange = () => {
      const current = { ...overrides(key) }, editedFrames = { ...current['air.frameOverrides'] }, edited = { ...editedFrames[frame.value] };
      if (control.input.value === '') delete edited[control.key]; else edited[control.key] = Number(control.input.value);
      if (Object.keys(edited).length) editedFrames[frame.value] = edited; else delete editedFrames[frame.value];
      if (Object.keys(editedFrames).length) current['air.frameOverrides'] = editedFrames; else delete current['air.frameOverrides'];
      state.overrides.set(key, current); invalidate();
    };
    frame.onchange = useFrame; useFrame(); frameEditor.append(frameTitle, frame, ...controls.map(control => control.label));
    get('CopyTargets').replaceChildren(...entries.filter(entry => entry.group.key !== key).map(entry => { const label = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.value = entry.group.key; label.append(input, document.createTextNode(entry.group.name)); return label; }));
    const field = name => controlsByField.get(name).box;
    if (!compact) {
      get('Fields').replaceChildren(...fields.map(([name])=>field(name)),frameEditor);
      return;
    }
    function group(title, names) {
      const section=document.createElement('fieldset'), legend=document.createElement('legend');
      section.className='layer-setting-group';
      legend.textContent=title;
      section.append(legend,...names.map(field));
      return section;
    }
    const registration=group('Registration and palette',[
      'numbering.group','numbering.startIndex','numbering.step','registration.anchor','registration.offsetX','registration.offsetY',
      'registration.cropMode','palette.mode','palette.masterId'
    ]);
    const appearance=group('Transparency and preview',[
      'transparency.mode','preview.enabled','transparency.corner','transparency.sourceId','transparency.color'
    ]);
    const air=group('AIR and Bake for this layer',['air.enabled','bake.enabled','air.target','air.operation','air.action','air.duration']);
    for (const name of ['registration.cropMode','palette.mode','palette.masterId','transparency.mode','preview.enabled',
      'transparency.corner','transparency.sourceId','transparency.color','air.enabled','bake.enabled','air.target','air.operation']) {
      field(name).classList.add('layer-setting-wide');
    }
    const preview=document.createElement('div'), previewTools=document.createElement('div'), previewButton=document.createElement('button');
    preview.className='layer-settings-preview';
    previewTools.className='layer-settings-preview-tools';
    previewButton.textContent='Review preview';
    previewButton.type='button';
    previewButton.onclick=reviewLayers;
    previewTools.append(previewButton);
    preview.append(previewTools,get('Preview'));
    appearance.append(preview);
    const more=document.createElement('details'), moreTitle=document.createElement('summary');
    more.className='layer-settings-more';
    moreTitle.textContent='More layer settings';
    const airExtras=group('AIR timing and placement',['air.name','air.x','air.y','air.loopAt']);
    more.append(moreTitle,group('Ordering, palettes and transparency',[
      'numbering.collisionPolicy','palette.order','palette.group','palette.index','palette.name','transparency.scope','transparency.tolerance'
    ]),airExtras,frameEditor,get('CopyDetails'),get('Reset'));
    get('Fields').replaceChildren(registration,appearance,air,more);
    function syncFields() {
      const current = name => controlsByField.get(name).readValue();
      const show = (names,visible) => { for (const name of names) field(name).hidden=!visible; };
      const palette=current('palette.mode'), transparency=current('transparency.mode'), airEnabled=current('air.enabled');
      show(['palette.masterId'],palette==='master');
      show(['palette.order','palette.group','palette.index','palette.name'],palette==='own'||palette==='shared');
      show(['transparency.corner','transparency.sourceId'],transparency==='corner');
      show(['transparency.color'],transparency==='explicit');
      show(['transparency.scope','transparency.tolerance'],Boolean(transparency&&transparency!=='alpha'));
      show(['air.target','air.operation','air.action','air.duration'],airEnabled);
      airExtras.hidden=frameEditor.hidden=!airEnabled;
      preview.hidden=!current('preview.enabled')||palette==='true-color';
      if (!preview.hidden) previewButton.disabled=config.writerMode!=='ikemaker';
    }
    syncFields();
    if (state.review && !preview.hidden) {
      const scope='layer:'+key;
      if ([...get('Scope').options].some(option=>option.value===scope)) {
        get('Scope').value=scope;
        selectScope();
      }
    }
  }
  function close(cancel) {
    if (cancel) { state.overrides.set(state.editing, state.initial); invalidate(); }
    get('ReviewHome').append(get('Preview'));
    get('Editor').close(); state.editing = null; config.changed(); get('Configure').focus();
  }
  get('Enable').onchange = () => { invalidate(); config.changed(); };
  get('Configure').onclick = () => {
    if (!active() || !artwork().length || get('Editor').open) return;
    drawPage(artwork()[0].group.key);
    get('Editor').showModal();
    get('Layer').focus();
  };
  get('Keep').onclick = () => close(false); get('Cancel').onclick = () => close(true);
  get('Editor').oncancel = event => { event.preventDefault(); event.stopPropagation(); close(true); };
  get('Layer').onchange = () => drawPage(get('Layer').value);
  function step(amount) { const next = artwork()[get('Layer').selectedIndex + amount]; if (next) { drawPage(next.group.key); get('Layer').focus(); } }
  get('Previous').onclick = () => step(-1); get('Next').onclick = () => step(1);
  get('Reset').onclick = () => { state.overrides.set(state.editing, {}); const initial = state.initial; drawPage(state.editing); state.initial = initial; invalidate(); };
  get('Copy').onclick = () => {
    const selected = [...get('CopyTargets').querySelectorAll('input:checked')];
    const { 'air.frameOverrides': ownFrames, ...common } = overrides(state.editing);
    for (const target of selected) {
      const retained = overrides(target.value)['air.frameOverrides'];
      state.overrides.set(target.value, retained ? { ...common, 'air.frameOverrides':retained } : { ...common });
    }
    if (selected.length) invalidate();
    get('EditorStatus').textContent = selected.length ? `Copied the overrides to ${selected.length} artwork layer(s).` : 'Choose at least one artwork layer.';
  };
  function reviewLayers() {
    invalidate();
    const status=get('Editor').open ? get('EditorStatus') : get('Status');
    status.textContent='Checking all selected layers…';
    config.send({ action:'layeredIntakeReview', revision:state.revision, advancedLayered:snapshot() });
    config.changed();
  }
  get('Review').onclick=reviewLayers;
  get('Alpha').onchange = config.changed;
  function drawFrame() {
    const mode = get('View').value; get('OriginalPane').hidden = mode === 'indexed'; get('IndexedPane').hidden = mode === 'original';
    for (const name of ['Original','Indexed']) {
      const image = get(name), frame = state.frame; image.hidden = !frame;
      if (!frame) continue;
      const bounds = name === 'Indexed' ? frame.indexedBounds : null, factor = Number(get('Zoom').value) / 100;
      if (image.getAttribute('src') !== frame[name.toLowerCase()]) image.src = frame[name.toLowerCase()];
      image.style.width = (bounds?.width || frame.width) * factor + 'px';
      image.style.marginLeft = mode === 'compare' && bounds ? bounds.x * factor + 'px' : '';
      image.style.marginTop = mode === 'compare' && bounds ? bounds.y * factor + 'px' : '';
    }
  }
  function requestFrame() {
    const field = get('Frame'); state.frame = null; drawFrame();
    const frameRequest = ++state.frameRequest;
    get('PreviousFrame').disabled = field.selectedIndex <= 0; get('NextFrame').disabled = field.selectedIndex >= field.options.length - 1;
    get('FrameCount').textContent = `${field.selectedIndex + 1} of ${field.options.length}`;
    const composite = get('Scope').value === 'composite';
    get('Play').disabled = !(state.review.playback[get('Scope').value]?.length && (!composite || get('Stack').value));
    if (composite && !get('Stack').value) { get('FrameCount').textContent = 'Choose the PSD stack order to compare composited artwork.'; return; }
    if (field.value) config.send({ action:'layeredIntakeFrame', revision:state.revision, token:state.review.token, sourceId:field.value, stackDirection:composite ? get('Stack').value : undefined, frameRequest });
  }
  function selectScope() {
    stopPlayback();
    const scope = get('Scope').value;
    const composite = scope === 'composite'; get('StackField').hidden = !composite;
    const rows = composite ? state.review.composites : state.review.items.filter(row => row.preview && row.mode !== 'true-color' && (scope === 'all' || `layer:${row.layerKey}` === scope));
    options(get('Frame'), rows.map(row => [row.id, row.identity ? `${row.label} · ${row.identity}` : row.label])); requestFrame();
  }
  get('Scope').onchange = selectScope;
  get('Stack').onchange = () => { stopPlayback(); requestFrame(); };
  get('Frame').onchange = () => { stopPlayback(); requestFrame(); };
  get('PreviousFrame').onclick = () => { stopPlayback(); get('Frame').selectedIndex--; requestFrame(); };
  get('NextFrame').onclick = () => { stopPlayback(); get('Frame').selectedIndex++; requestFrame(); };
  get('Play').onclick = () => {
    if (state.playing) { stopPlayback(); return; }
    state.playing = true; get('Play').textContent = 'Pause sequence'; requestFrame();
  };
  get('View').oninput = drawFrame; get('Zoom').oninput = drawFrame;
  for (const [first, second] of [['OriginalPane','IndexedPane'],['IndexedPane','OriginalPane']]) get(first).onscroll = () => {
    if (get('View').value !== 'compare') return;
    if (get(second).scrollTop !== get(first).scrollTop) get(second).scrollTop = get(first).scrollTop;
    if (get(second).scrollLeft !== get(first).scrollLeft) get(second).scrollLeft = get(first).scrollLeft;
  };
  return { active, ready: () => !active() || Boolean(state.review && seenPreview() && (!state.review.requiresPartialAlphaReview || get('Alpha').checked)),
    intent: () => active() ? { advancedLayered: snapshot(), layeredApproval: { token:state.review?.token, reviewedPartialAlpha:get('Alpha').checked } } : {},
    receive(message) {
      if (message.revision !== state.revision) return false;
      if (message.type === 'layeredIntakeReview') {
        if (message.error) {
          (get('Editor').open ? get('EditorStatus') : get('Status')).textContent = message.error;
          return true;
        }
        get('EditorStatus').textContent = '';
        const review = state.review = message.state;
        get('Status').textContent = `${review.items.length} artwork frames ready${review.skipped.length ? ` · ${review.skipped.length} skipped` : ''}.`;
        const lines = [...review.artwork.map(row => `${row.name} · ${row.palette}${row.air ? ` · ${row.air.operation} AIR Action ${row.air.action} in ${row.air.target.split(/[\\/]/).at(-1)}` : ''}${row.bake ? ' · silhouette review' : ''}`),
          ...review.items.map(row => `${row.label} → ${row.identity}${row.paletteId ? ' · palette ' + row.paletteId : ''}`), ...review.warnings];
        get('Summary').replaceChildren(...lines.map(text => { const item=document.createElement('li'); item.textContent=text; return item; }));
        const preview = review.items.filter(row => row.preview && row.mode !== 'true-color');
        get('AlphaField').hidden = !review.requiresPartialAlphaReview; get('Preview').hidden = !preview.length;
        if (preview.length) {
          options(get('Scope'), [...review.artwork.filter(layer => preview.some(row => row.layerKey === layer.key)).map(layer => [`layer:${layer.key}`,layer.name]), ['all','All staged artwork'], ...(review.composites.length ? [['composite','Composite of admitted artwork']] : [])]);
          const scope='layer:'+state.editing;
          if (get('Editor').open && [...get('Scope').options].some(option=>option.value===scope)) get('Scope').value=scope;
          selectScope();
        }
        config.changed(); return true;
      }
      if (message.type === 'layeredIntakeFrame' && message.frameRequest === state.frameRequest) {
        if (message.error) { stopPlayback(); get('FrameCount').textContent = message.error; }
        else {
          state.frame=message.frame; for (const key of state.frame.layerKeys) state.viewed.add(key); drawFrame(); config.changed();
          if (state.playing) {
            const sequence = state.review.playback[get('Scope').value], index = sequence.findIndex(row => row.id === state.frame.id);
            state.timer = setTimeout(() => { if (!state.playing) return; get('Frame').value = sequence[(index + 1) % sequence.length].id; requestFrame(); }, sequence[index].durationMs);
          }
        }
        return true;
      }
      return false;
    },
    reset() {
      get('ReviewHome').append(get('Preview'));
      if (get('Editor').open) get('Editor').close();
      state.editing=null;
      get('Enable').checked = false; state.overrides.clear(); state.signature=null; invalidate();
    }
  };
}

function clientScript() { return `const installAdvancedLayeredControls=(prefix,config)=>(${installAdvancedLayeredControls.toString()})(prefix,config,${JSON.stringify(fields)});`; }
module.exports = { html, styles, clientScript };
