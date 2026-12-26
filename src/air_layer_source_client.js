'use strict';

function client(api, overlayIndices) {
  const panel = document.getElementById('layerPanel');
  if (typeof HTMLElement === 'undefined' || !(panel instanceof HTMLElement)) return;
  const details = document.createElement('details');
  details.className = 'overlay-source-editor';
  details.innerHTML = '<summary>Edit this layer’s AIR elements…</summary><p class="overlay-source-target" role="status"></p>' +
    '<div class="overlay-source-fields"><label>Scope<select data-scope aria-label="Scope"><option value="following">Current and following</option>' +
    '<option value="current">Current element</option><option value="matching">Matching sprite in this Action</option><option value="marked">Marked source elements</option>' +
    '<option value="range">Source element range</option><option value="all">All source elements</option></select></label>' +
    '<label data-start-label>Start element<input data-start type="number" min="1" step="1"></label>' +
    '<label data-end-label hidden>Last element<input data-end type="number" min="1" step="1"></label>' +
    '<label data-marked-label hidden>Marked elements (e.g. 1, 3, 5)<input data-marked inputmode="text"></label>' +
    '<label>Property<select data-property aria-label="Property"><option value="offset">X / Y offset</option><option value="time">Time</option>' +
    '<option value="flip">Flip</option><option value="blend">Transparency / blend</option><option value="scale">X / Y scale</option>' +
    '<option value="angle">Angle</option><option value="directives">Interpolation / LoopStart</option></select></label></div>' +
    '<div class="overlay-source-fields" data-values></div><label data-operation>Operation<select data-mode></select></label>' +
    '<button type="button" data-review>Review source edit…</button>';
  panel.append(details);
  const get = name => details.querySelector('[data-' + name + ']');
  const status = details.querySelector('[role="status"]');
  const scope = get('scope'), start = get('start'), end = get('end'), marked = get('marked');
  const property = get('property'), values = get('values'), mode = get('mode'), review = get('review');
  const specs = {
    offset: [['X offset','x'],['Y offset','y']], time: [['Time (ticks)','time']], flip: [['Flip (H, V, HV)','flags']],
    blend: [['Blend (A, S, AS128D128…)','blend']], scale:[['X scale','scaleX'],['Y scale','scaleY']], angle:[['Angle','angle']]
  };
  let loaded = '';
  function target() {
    const rendered = globalThis.ikemenPreviewLayers?.authoredTarget?.();
    const state = rendered?.state, layer = state?.layers.find(item => item.id === state.primary), model = api.model();
    const matches = model.actions.filter(item => item.number === Number(layer?.source?.action)), action = matches[0];
    let reason = '';
    if (model.sourceKind === 'stage' || model.transfer) reason = 'Open a standalone writable AIR viewer to edit authored source elements.';
    else if (!state || state.selected.length !== 1 || state.selected[0] !== state.primary) reason = 'Select one animation layer to edit its exact source.';
    else if (!layer || layer.id === 'base' || layer.source.kind !== 'animation') reason = 'Select an independent AIR animation layer.';
    else if (matches.length !== 1 || !action?.frames.length || action.readOnly) reason = 'This layer source Action is missing, duplicated, empty, or read-only.';
    return { rendered, layer, action, model, reason };
  }
  function selection(action) {
    const result = { scope: scope.value, frameIndex: Number(start.value) - 1 };
    if (scope.value === 'range') result.endFrameIndex = Number(end.value) - 1;
    if (scope.value === 'marked') {
      if (!/^\s*\d+(?:\s*,\s*\d+)*\s*$/.test(marked.value)) throw Error('Enter distinct source element numbers separated by commas.');
      result.markedIndices = marked.value.split(',').map(value => Number(value) - 1);
    }
    return { result, indices: overlayIndices(action.frames.length, result, 512, action.frames) };
  }
  function labeled(label, input) {
    const wrapper = document.createElement('label');
    wrapper.textContent = label;
    input.setAttribute('aria-label',label);
    wrapper.append(input);
    values.append(wrapper);
    return input;
  }
  function fill(preserveDirectives = true) {
    const current = target();
    if (current.reason) return;
    const { action } = current;
    let first = Math.max(0, Math.min(action.frames.length - 1, Number(start.value) - 1));
    try { first = selection(action).indices[0]; } catch { /* Keep a valid seed while the scope is being edited. */ }
    const frame = action.frames[first];
    const remembered = preserveDirectives ? new Map([...values.querySelectorAll('select[data-directive]')]
      .map(input=>[input.dataset.directive,input.value])) : new Map();
    values.replaceChildren();
    mode.replaceChildren();
    const directives = property.value === 'directives';
    get('operation').hidden = directives;
    if (directives) {
      for (const [name, label, choices] of [
        ['loop','LoopStart',[['keep','Keep'],['set','Move here'],['clear','Clear here']]],
        ...['offset','blend','scale','angle'].map(key => [key,'Interpolate '+key,[['keep','Keep'],['on','Enable'],['off','Disable']]])
      ]) {
        const select = labeled(label, document.createElement('select'));
        select.dataset.directive = name;
        for (const [key, title] of choices) select.append(new Option(title, key));
        if (remembered.has(name)) select.value = remembered.get(name);
      }
      const note = document.createElement('p');
      note.textContent = 'Interpolation applies when entering an element. The last element returns to LoopStart or element 1.';
      values.append(note);
      return;
    }
    for (const operation of ['set', ...(['offset','time','angle'].includes(property.value) ? ['add'] : property.value === 'scale' ? ['multiply'] : [])]) {
      mode.append(new Option(({set:'Set shown values',add:'Add shown values',multiply:'Multiply by shown values'})[operation],operation));
    }
    for (const [label,key] of specs[property.value]) {
      const input = labeled(label,document.createElement('input'));
      input.dataset.property = key;
      input.type = ['flags','blend'].includes(key) ? 'text' : 'number';
      input.step = ['x','y','time'].includes(key) ? '1' : 'any';
      input.value = key === 'time' ? frame.rawTime : frame[key] ?? (key.startsWith('scale') ? 1 : '');
    }
  }
  function sync() {
    const current = target();
    if (current.reason) {
      review.disabled = true;
      status.textContent = current.reason;
      loaded = '';
      return;
    }
    const { action, layer, rendered, model } = current;
    const signature = [layer.id,action.number,model.sourceFingerprint,model.sourceReturnContext].join(':');
    if (signature !== loaded) {
      loaded = signature;
      start.max = end.max = action.frames.length;
      start.value = Math.min(action.frames.length,(rendered?.frameIndex || 0)+1);
      end.value = start.value;
      marked.value = '';
      fill(false);
    }
    get('end-label').hidden = scope.value !== 'range';
    get('marked-label').hidden = scope.value !== 'marked';
    get('start-label').hidden = ['marked','all'].includes(scope.value);
    let info;
    try {
      info = selection(action);
      review.disabled = false;
    } catch (error) {
      review.disabled = true;
      status.textContent = error.message;
      return;
    }
    status.textContent = layer.label + ' · Action ' + action.number + ' · ' + info.indices.length + ' source element(s) · ' + model.airPath;
  }
  for (const input of [scope,start,end,marked]) input.oninput = sync;
  for (const input of [scope,start,marked]) input.onchange = () => { fill(); sync(); };
  property.onchange = () => fill(false);
  details.addEventListener('toggle', () => { if (details.open) sync(); });
  const layerRows = document.getElementById('previewLayerRows');
  if (layerRows) new MutationObserver(sync).observe(layerRows, { childList:true,subtree:true });
  window.addEventListener('message',event=>{
    if (event.data?.type==='model') sync();
    else if(event.data?.type==='error' && event.data.operation==='applyOverlaySourceProperties') status.textContent=event.data.message;
  });
  review.onclick = () => {
    const { model,layer,action,reason } = target();
    if (reason) { status.textContent = reason; return; }
    try {
      const { result,indices } = selection(action);
      const properties = [...values.querySelectorAll('input[data-property]')].map(input=>({property:input.dataset.property,value:input.value}));
      const directive = property.value === 'directives' ? {
        loop: values.querySelector('[data-directive="loop"]').value,
        interpolation: Object.fromEntries([...values.querySelectorAll('select[data-directive]')].filter(input=>input.dataset.directive!=='loop')
          .map(input=>[input.dataset.directive,input.value]))
      } : undefined;
      api.post({type:'applyOverlaySourceProperties',airPath:model.airPath,sffPath:model.sffPath||'',ownerContext:model.sourceReturnContext,
        layerId:layer.id,action:action.number,sourceFingerprint:model.sourceFingerprint,...result,
        batchTokens:indices.map(index=>action.frames[index].batchToken),propertyGroup:property.value,properties,mode:mode.value,directive});
    } catch (error) { status.textContent = error.message; }
  };
  sync();
}

module.exports = { client };
