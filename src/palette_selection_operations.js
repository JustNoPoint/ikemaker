'use strict';

function byte(value) { return Math.max(0, Math.min(255, Math.round(Number(value) || 0))); }
function normalizePalette(colors) {
  if (!Array.isArray(colors) || colors.length !== 256) throw new Error('A palette must contain exactly 256 colors.');
  return colors.map((color, index) => [byte(color?.[0]), byte(color?.[1]), byte(color?.[2]), color?.length > 3 ? byte(color[3]) : (index === 0 ? 0 : 255)]);
}
function normalizeIndices(indices) { return [...new Set((indices || []).map(Number).filter((value) => Number.isInteger(value) && value >= 0 && value <= 255))].sort((a, b) => a - b); }
function mapSelected(colors, indices, transform) {
  const output = normalizePalette(colors), selected = normalizeIndices(indices);
  if (!selected.length) throw new Error('Select at least one palette index.');
  for (const index of selected) { const next = transform(output[index].slice(), index); output[index] = [byte(next[0]), byte(next[1]), byte(next[2]), output[index][3]]; }
  return output;
}
function rgbToHsl(color) {
  const r = byte(color[0]) / 255, g = byte(color[1]) / 255, b = byte(color[2]) / 255, max = Math.max(r, g, b), min = Math.min(r, g, b); let h = 0, s = 0; const l = (max + min) / 2, d = max - min;
  if (d) { s = l > .5 ? d / (2 - max - min) : d / (max + min); if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6; else if (max === g) h = ((b - r) / d + 2) / 6; else h = ((r - g) / d + 4) / 6; }
  return [h * 360, s * 100, l * 100];
}
function hslToRgb(hsl) {
  let h = ((Number(hsl[0]) % 360) + 360) % 360 / 360; const s = Math.max(0, Math.min(100, Number(hsl[1]) || 0)) / 100, l = Math.max(0, Math.min(100, Number(hsl[2]) || 0)) / 100;
  if (!s) { const value = byte(l * 255); return [value, value, value]; }
  const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, hue = (t) => { t = (t + 1) % 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return [byte(hue(h + 1 / 3) * 255), byte(hue(h) * 255), byte(hue(h - 1 / 3) * 255)];
}
function adjustRgb(colors, indices, delta = {}) { return mapSelected(colors, indices, (color) => [color[0] + Number(delta.r || 0), color[1] + Number(delta.g || 0), color[2] + Number(delta.b || 0)]); }
function adjustHsl(colors, indices, delta = {}) { return mapSelected(colors, indices, (color) => { const hsl = rgbToHsl(color); return hslToRgb([hsl[0] + Number(delta.h || 0), hsl[1] + Number(delta.s || 0), hsl[2] + Number(delta.l || 0)]); }); }
function applyPreset(colors, indices, preset) {
  if (preset === 'lighten') return adjustHsl(colors, indices, { l: 15 });
  if (preset === 'darken') return adjustHsl(colors, indices, { l: -15 });
  if (preset === 'hue-positive') return adjustHsl(colors, indices, { h: 120 });
  if (preset === 'hue-negative') return adjustHsl(colors, indices, { h: -120 });
  if (preset === 'grayscale') return mapSelected(colors, indices, (color) => { const value = byte(color[0] * .2126 + color[1] * .7152 + color[2] * .0722); return [value, value, value]; });
  if (preset === 'invert') return mapSelected(colors, indices, (color) => [255 - color[0], 255 - color[1], 255 - color[2]]);
  throw new Error('Choose a palette transformation preset.');
}
function gradientByte(value) {
  const floor = Math.floor(value), fraction = value - floor;
  return byte(fraction === .5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(value));
}
function fillGradient(colors, indices, channels = [true, true, true]) {
  const selected = normalizeIndices(indices); if (selected.length < 2) throw new Error('Select at least two indexes for a gradient.'); const output = normalizePalette(colors), first = output[selected[0]].slice(), last = output[selected[selected.length - 1]].slice();
  if (!channels.some(Boolean)) throw new Error('Choose at least one gradient channel.');
  selected.forEach((index, position) => { const amount = position / (selected.length - 1); output[index] = [0, 1, 2, 3].map((channel) => channels[channel] && !(channel===3 && index===0) ? gradientByte(first[channel] + (last[channel] - first[channel]) * amount) : output[index][channel]); }); return output;
}
function swapSelected(colors, indices) { const selected = normalizeIndices(indices); if (selected.length !== 2) throw new Error('Select exactly two indexes to swap.'); const output = normalizePalette(colors), a = output[selected[0]].slice(0, 3), b = output[selected[1]].slice(0, 3); output[selected[0]].splice(0, 3, ...b); output[selected[1]].splice(0, 3, ...a); return output; }
function reverseSelected(colors, indices) { const selected = normalizeIndices(indices); if (selected.length < 2) throw new Error('Select at least two indexes to reverse.'); const output = normalizePalette(colors), rgb = selected.map((index) => output[index].slice(0, 3)).reverse(); selected.forEach((index, position) => output[index].splice(0, 3, ...rgb[position])); return output; }
function duplicateGroups(colors) { const groups = new Map(); normalizePalette(colors).forEach((color, index) => { const key = color.slice(0, 3).join(','); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(index); }); return [...groups].filter(([, indices]) => indices.length > 1).map(([rgb, indices]) => ({ rgb, indices })); }

function selectionHtml() {
  return '<hr><details><summary><b>Selected Index Operations</b></summary><p class="muted">Click an index normally to select one. Ctrl-click selects specific indexes; Shift-click selects a range. Every operation updates the preview only. Use Save Color Edits separately after reviewing the sprite.</p><div class="palette-toolbar"><button id="paletteSelectAll" class="tool">Select All 256</button><button id="paletteClearSelection" class="tool">Clear</button><span id="paletteSelectionStatus" class="muted">0 indexes selected</span></div><div class="palette-color-editor"><label>Red ±</label><input id="paletteDeltaR" type="number" value="0"><label>Green ±</label><input id="paletteDeltaG" type="number" value="0"><label>Blue ±</label><input id="paletteDeltaB" type="number" value="0"><span></span><button id="paletteApplyRgb" class="tool">Preview RGB</button><label>Hue °</label><input id="paletteDeltaH" type="number" value="0"><label>Saturation ±</label><input id="paletteDeltaS" type="number" value="0"><label>Lightness ±</label><input id="paletteDeltaL" type="number" value="0"><span></span><button id="paletteApplyHsl" class="tool">Preview HSL</button></div><div class="palette-toolbar"><select id="palettePreset" title="Transform only the selected indexes"><option value="lighten">Lighten</option><option value="darken">Darken</option><option value="grayscale">Grayscale</option><option value="invert">Invert RGB</option><option value="hue-positive">Hue +120°</option><option value="hue-negative">Hue −120°</option></select><button id="paletteApplyPreset" class="tool">Preview Preset</button><button id="paletteGradient" class="tool" title="Interpolate between the first and last selected colors across the selected indexes">Create Gradient</button><button id="paletteSwap" class="tool" title="Exchange RGB values between exactly two selected indexes">Swap Two</button><button id="paletteReverseSelection" class="tool" title="Reverse RGB order only across selected indexes">Reverse Selection</button><button id="paletteAnalyzeDuplicates" class="tool" title="Report identical RGB entries without merging or reindexing them">Find Exact Duplicates</button></div><div id="paletteSelectionReport" class="status-list muted">No analysis run. Duplicate-looking indexes are never merged automatically because CS materials may require separate identities.</div></details>';
}

function mountSetRgbDialog(button, selection) {
  const dialog=document.createElement('dialog');
  dialog.id='paletteSetRgbDialog';dialog.setAttribute('aria-labelledby','paletteSetRgbHeading');dialog.setAttribute('aria-describedby','paletteSetRgbHint');
  dialog.style.cssText='box-sizing:border-box;width:360px;max-width:calc(100vw - 28px);max-height:calc(100vh - 28px);overflow:auto;padding:12px;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border);';
  dialog.innerHTML='<h3 id="paletteSetRgbHeading" style="margin:0 0 8px">Set selected colors (RGB)</h3><p id="paletteSetRgbHint" style="margin:4px 0">Set one RGB color for all selected indexes. Every alpha value, including index 0, stays unchanged. Preview only; save separately after review.</p><p id="paletteSetRgbScope" style="margin:8px 0 4px"></p><div id="paletteSetRgbIndexes" style="max-height:64px;overflow:auto;overflow-wrap:anywhere;margin-bottom:8px"></div><label id="paletteSetRgbMode" hidden><input type="checkbox" id="paletteSetRgbApplyRgb" checked> Set RGB values</label><div id="paletteSetRgbFields" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:5px;align-items:center"><label for="paletteSetRgbPicker">Color</label><input id="paletteSetRgbPicker" type="color" style="width:100%;height:28px;box-sizing:border-box"><label for="paletteSetRgbR">Red</label><input id="paletteSetRgbR" type="number" min="0" max="255" step="1" required><label for="paletteSetRgbG">Green</label><input id="paletteSetRgbG" type="number" min="0" max="255" step="1" required><label for="paletteSetRgbB">Blue</label><input id="paletteSetRgbB" type="number" min="0" max="255" step="1" required><label for="paletteSetRgbHex">HTML / Hex</label><input id="paletteSetRgbHex" type="text" maxlength="7" required></div><div id="paletteSetRgbAlphaBlock" hidden style="margin:8px 0 0"><label><input type="checkbox" id="paletteSetRgbApplyAlpha"> Set alpha (nonzero indexes only)</label><label style="display:flex;gap:8px;align-items:center;margin-top:4px">Alpha <input id="paletteSetRgbAlpha" type="number" min="0" max="255" step="1" required style="width:85px"></label><p id="paletteSetRgbAlphaNote" style="margin:4px 0;overflow-wrap:anywhere;max-height:64px;overflow:auto"></p></div><p role="alert" id="paletteSetRgbError" style="margin:6px 0;min-height:1em"></p><div style="display:flex;justify-content:flex-end;gap:7px"><button type="button" class="tool" id="paletteSetRgbCancel">Cancel</button><button type="button" class="tool" id="paletteSetRgbPreview">Preview</button></div>';
  document.body.append(dialog);
  const get=id=>dialog.querySelector('#paletteSetRgb'+id);
  const picker=get('Picker'),hex=get('Hex'),fields=['R','G','B'].map(get),preview=get('Preview'),error=get('Error');
  const rgbMode=get('ApplyRgb'),alphaMode=get('ApplyAlpha'),alpha=get('Alpha'),alphaNote=get('AlphaNote');
  let opened=null,rgb=null;
  const colorHex=values=>'#'+values.map(value=>value.toString(16).padStart(2,'0')).join('');
  const parseHex=value=>{const match=/^#?([0-9a-f]{6})$/i.exec(value.trim());return match?[0,2,4].map(offset=>parseInt(match[1].slice(offset,offset+2),16)):null};
  function check() {
    const reason=opened&&(selection.reason()||(!selection.current(opened)?'The selected palette, sprite or colors changed. Cancel and reopen the dialog.':''));
    const alphaValue=alpha.value!==''&&alpha.validity.valid&&Number.isInteger(Number(alpha.value))?Number(alpha.value):null;
    const changeAlpha=alphaMode.checked,changeRgb=rgbMode.checked;
    for(const input of [...fields,picker,hex])input.disabled=!changeRgb;
    alpha.disabled=!changeAlpha;
    if(opened?.alphaAllowed){
      const affected=opened.indices.map((index,offset)=>({index,before:opened.colors[offset][3]})).filter(item=>item.index!==0&&item.before!==alphaValue);
      alphaNote.textContent=changeAlpha&&alphaValue!==null ? (affected.length?'Alpha changes: '+affected.map(item=>item.index+': '+item.before+' → '+alphaValue).join(', '):'No selected alpha values change.')+' Index 0 stays locked.' : 'Each selected index retains its own alpha. Index 0 stays locked.';
    }
    const invalid=reason||(!changeRgb&&!changeAlpha?'Choose RGB, alpha, or both.':changeRgb&&!rgb?'Enter integer RGB values 0–255 or a six-digit hex color.':changeAlpha&&(!opened?.alphaAllowed||alphaValue===null)?'Enter an integer alpha value 0–255 for supported nonzero indexes.':'');
    error.textContent=invalid;preview.disabled=Boolean(invalid);
  }
  function setRgb(values,source) {
    rgb=values;
    if(rgb){const value=colorHex(rgb);if(source!=='picker')picker.value=value;if(source!=='hex')hex.value=value;if(source!=='fields')fields.forEach((field,index)=>field.value=String(rgb[index]));}
    check();
  }
  for(const field of fields)field.oninput=()=>setRgb(fields.every(value=>value.value!==''&&value.validity.valid&&Number.isInteger(Number(value.value)))?fields.map(value=>Number(value.value)):null,'fields');
  hex.oninput=()=>setRgb(parseHex(hex.value),'hex');picker.oninput=()=>setRgb(parseHex(picker.value),'picker');
  rgbMode.onchange=alphaMode.onchange=alpha.oninput=check;
  button.onclick=()=>{
    const reason=selection.reason();if(reason){selection.report(reason);return;}
    opened=selection.snapshot();const {palette,sprite,indices,colors}=opened;
    get('Scope').textContent='Palette '+palette.group+','+palette.number+' (archive slot '+palette.index+') · Sprite '+sprite.group+','+sprite.number+' (physical #'+sprite.index+')';
    get('Indexes').textContent=indices.length+' selected '+(indices.length===1?'index: ':'indexes: ')+indices.join(', ');
    get('Heading').textContent=opened.version==='2.1'?'Set selected colors (RGB / alpha)':'Set selected colors (RGB)';
    get('Hint').textContent=opened.version==='2.1'?'RGB and alpha are independent. Alpha stays unchanged unless explicitly selected; index 0 stays locked. Preview only; save separately after review.':'Set one RGB color for all selected indexes. Every alpha value, including index 0, stays unchanged. Preview only; save separately after review.';
    get('Mode').hidden=!opened.alphaAllowed;get('AlphaBlock').hidden=opened.version!=='2.1';
    rgbMode.checked=true;alphaMode.checked=false;alphaMode.disabled=!opened.alphaAllowed;
    alpha.value=String(colors[indices.findIndex(index=>index!==0)]?.[3]??255);
    alphaNote.textContent=opened.alphaAllowed?'Each selected index retains its own alpha. Index 0 stays locked.':opened.alphaReason;
    dialog.showModal();setRgb(colors[0].slice(0,3));hex.focus();hex.select();
  };
  get('Cancel').onclick=()=>dialog.close();
  preview.onclick=()=>{check();if(preview.disabled)return;try{selection.apply(opened,rgbMode.checked?rgb.slice():null,alphaMode.checked?Number(alpha.value):null);dialog.close();}catch(failure){error.textContent=failure.message;preview.disabled=true;}};
  dialog.addEventListener('close',()=>{opened=null;rgb=null;if(!button.disabled&&button.getClientRects().length)button.focus({preventScroll:true});});
  const title='Set selected colors. RGB preview retains alpha unless legal nonzero SFF 2.1 alpha is explicitly selected; pixel indexes stay unchanged.';
  return {sync(){const reason=selection.reason(),description=reason||title,changed=button.disabled!==Boolean(reason)||button.title!==description;button.disabled=Boolean(reason);button.title=description;button.setAttribute('aria-description',description);if(dialog.open)check();return changed;}};
}

function selectionClientScript(retainInspector = false) {
  const functions = [byte, normalizePalette, normalizeIndices, mapSelected, rgbToHsl, hslToRgb, adjustRgb, adjustHsl, applyPreset, gradientByte, fillGradient, swapSelected, reverseSelected, duplicateGroups].map((fn) => fn.toString()).join('\n');
  return `${functions}
  const paletteBatchSelection=new Set();let paletteBatchAnchor=null,exchangeBinding=null;
  const paletteOperationsDialog=document.createElement('dialog');
  paletteOperationsDialog.setAttribute('aria-label','Palette Index Operations');
  paletteOperationsDialog.style.cssText='width:min(1050px,90vw);height:84vh;max-height:90vh;overflow:auto;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border);padding:14px';
  const closePaletteOperations=document.createElement('button');closePaletteOperations.textContent='Close Palette Index Operations';closePaletteOperations.className='tool';closePaletteOperations.onclick=()=>paletteOperationsDialog.close();
  const paletteOperationsHeading=document.createElement('h2');paletteOperationsHeading.textContent='Palette Index Operations';
  paletteOperationsDialog.append(closePaletteOperations,paletteOperationsHeading);
  const paletteOperationsPanel=document.getElementById('palettePanel');
  if(!${retainInspector}){paletteOperationsPanel.hidden=false;paletteOperationsPanel.classList.add('active');paletteOperationsDialog.append(paletteOperationsPanel);document.body.append(paletteOperationsDialog);}
  const openPaletteOperations=document.createElement('button');openPaletteOperations.id='openPaletteIndexOperations';openPaletteOperations.className='tool';openPaletteOperations.textContent='Palette Index Operations…';openPaletteOperations.title=${retainInspector}?'Open the embedded palette and its selected-index operations in the Inspector.':'Open a focused palette dialog for selected-color gradients, sort and sprite remap, combine, merge, links and duplicate cleanup.';
  openPaletteOperations.onclick=()=>{
    if(${retainInspector}){
      if(!visibility.right1)globalThis.ikemenToggleSffInspector?.();
      document.querySelector('[data-panel="palettePanel"]')?.click();
      queueMicrotask(()=>inspectorPalette?.openOperations());
      return;
    }
    paletteOperationsDialog.showModal();requestPaletteData(Number(document.getElementById('paletteSelect').value));
  };
  document.getElementById('left1').prepend(openPaletteOperations);
  queueMicrotask(()=>{
    document.getElementById('left1').prepend(openPaletteOperations);
    const focused=document.createElement('section');
    if(!${retainInspector})focused.append(document.getElementById('paletteSelect'),document.getElementById('paletteInfo'),document.getElementById('paletteGrid'),document.getElementById('paletteColorIndex').closest('.palette-color-editor'),document.getElementById('savePaletteEdits').parentElement);
    const rangeControls=document.createElement('div');rangeControls.className='palette-toolbar';
    const rangeFields=['First selected slot','Last selected slot'].map((text,index)=>{const label=document.createElement('label'),input=document.createElement('input');input.type='number';input.min='0';input.max='255';input.value=index?'3':'1';input.setAttribute('aria-label',text);input.style.width='70px';label.append(document.createTextNode(text+' '),input);rangeControls.append(label);return input});
    const selectRange=document.createElement('button');selectRange.className='tool';selectRange.textContent='Select Slot Range';selectRange.onclick=()=>{const first=Number(rangeFields[0].value),last=Number(rangeFields[1].value);if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last>255||first>last){operationError(new Error('Choose an ordered slot range from 0 through 255.'));return;}captureExchangeBinding();paletteBatchSelection.clear();for(let index=first;index<=last;index++)paletteBatchSelection.add(index);paletteBatchAnchor=first;renderPaletteBatchSelection();};rangeControls.append(selectRange);
    if(${retainInspector}){document.getElementById('paletteSelectionStatus').closest('details').querySelector('summary').after(rangeControls);return;}
    const focusedGrid=focused.querySelector('#paletteGrid');focusedGrid.before(rangeControls);focusedGrid.style.maxWidth='512px';
    const operations=document.getElementById('paletteSelectionStatus').closest('details');operations.open=true;focused.append(operations,document.getElementById('paletteStatus'));
    document.body.append(paletteOperationsPanel);paletteOperationsPanel.hidden=true;paletteOperationsPanel.style.display='none';
    paletteOperationsDialog.replaceChildren(closePaletteOperations,paletteOperationsHeading,focused);
  });
  function paletteBatchIndices(){return normalizeIndices([...paletteBatchSelection])}
  function currentExchangeBinding(){return {colors:displayedPaletteColors,slot:document.getElementById('paletteSelect').value,sprite:selected?.index,generation:model.bindingGeneration,fingerprint:model.sourceFingerprint}}
  function exchangeBindingMatches(){if(!exchangeBinding)return false;const current=currentExchangeBinding();return Object.keys(current).every(key=>current[key]===exchangeBinding[key])}
  function captureExchangeBinding(){if(!${retainInspector})return;if(!exchangeBindingMatches()){paletteBatchSelection.clear();paletteBatchAnchor=null}exchangeBinding=currentExchangeBinding()}
  const exchangeButton=document.getElementById('paletteSwap');
  const exchangeTitle='Exchange RGB between exactly two selected colors; alpha and sprite pixel indexes stay unchanged.';
  function selectionRgbReason(exchange){
    if(document.body.inert)return 'Wait for the current SFF action to finish.';
    if(!visibility.right1||inspectorSection!=='palettePanel')return 'Open the Palettes Inspector and select '+(exchange?'two':'one or more')+' visible colors first.';
    if(!selected||![5,8].includes(Number(selected.colorDepth))||!model.palettes[selected.paletteIndex])return 'Select an indexed sprite before '+(exchange?'exchanging':'setting')+' embedded palette colors.';
    if(!inspectorPaletteReady||!Array.isArray(displayedPaletteColors)||displayedPaletteColors.length!==256)return 'Wait for a complete selected palette color table to load.';
    if(importedPaletteColors&&!inspectorPaletteEditing)return 'Return to an embedded palette before '+(exchange?'exchanging':'setting')+' colors.';
    const indices=paletteBatchIndices();
    if(exchange&&indices.length!==2)return 'Select exactly two colors (Ctrl-click or Ctrl+Space).';
    if(!indices.length)return 'Select one or more colors (Ctrl-click or Ctrl+Space).';
    const value=document.getElementById('paletteSelect').value;
    if(value===''||!model.palettes[Number(value)]||!exchangeBindingMatches())return 'The palette or sprite changed. Select '+(exchange?'two':'the')+' colors in the current palette again.';
    if(indices.some(index=>index>=displayedPaletteCount))return (exchange?'Both':'All')+' selected indexes must exist in the declared palette.';
    if(indices.some(index=>index>=gridView.visible()))return 'Reveal '+(exchange?'both':'all')+' selected indexes in the palette grid before '+(exchange?'exchanging.':'setting colors.');
    return '';
  }
  const exchangeReason=()=>selectionRgbReason(true);
  let setRgbControl=null;
  function syncExchange(notify=false){
    if(!${retainInspector})return;
    const reason=exchangeReason(),title=reason||exchangeTitle,changed=exchangeButton.disabled!==Boolean(reason)||exchangeButton.title!==title;
    exchangeButton.disabled=Boolean(reason);exchangeButton.title=title;exchangeButton.setAttribute('aria-description',title);
    const setChanged=setRgbControl?.sync()||false;
    if(notify&&(changed||setChanged))document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'));
  }
  if(${retainInspector}){
    exchangeButton.ikemakerToolbarSync=()=>syncExchange();
    const setButton=document.createElement('button');setButton.type='button';setButton.id='paletteSetSelectedRgb';setButton.className='tool';setButton.textContent='Set selected colors…';exchangeButton.after(setButton);
    setRgbControl=(${mountSetRgbDialog.toString()})(setButton,{
      reason:()=>selectionRgbReason(false),
      snapshot:()=>{const indices=paletteBatchIndices(),palette=model.palettes[Number(document.getElementById('paletteSelect').value)],alphaReason=paletteAlphaEditReason(palette,indices);return {binding:exchangeBinding,indices,version:model.alphaVersion,alphaAllowed:!alphaReason,alphaReason,palette:{index:palette.index,group:palette.group,number:palette.number},sprite:{index:selected.index,group:selected.group,number:selected.number},colors:indices.map(index=>displayedPaletteColors[index].slice())}},
      current:opened=>exchangeBinding===opened.binding&&exchangeBindingMatches()&&JSON.stringify(paletteBatchIndices())===JSON.stringify(opened.indices)&&opened.colors.every((color,offset)=>JSON.stringify(color)===JSON.stringify(displayedPaletteColors[opened.indices[offset]])),
      apply:(opened,rgb,alpha)=>{const colors=operationBase().map(color=>color.slice());for(const index of opened.indices){if(rgb)colors[index].splice(0,3,...rgb);if(alpha!==null&&index!==0)colors[index][3]=alpha}const message=previewPaletteRgbBatch(colors,opened.indices,'set',alpha!==null);operationError({message});inspectorPalette?.reportExchange(message);syncExchange(true)},
      report:message=>{operationError({message});inspectorPalette?.reportExchange(message)}
    });
    setButton.ikemakerToolbarSync=()=>syncExchange();
  }
  function renderPaletteBatchSelection(){for(const swatch of document.querySelectorAll('#paletteGrid .palette-swatch'))swatch.classList.toggle('batch-selected',paletteBatchSelection.has(Number(swatch.dataset.index)));const indices=paletteBatchIndices(),status=document.getElementById('paletteSelectionStatus');status.textContent=indices.length+' index'+(indices.length===1?'':'es')+' selected'+(indices.length&&indices.length<12?' · '+indices.join(', '):'');syncExchange(true)}
  function previewPaletteOperation(colors,label){if(${retainInspector})inspectorPaletteEditing=true;importedPaletteColors=colors.map(color=>color.slice());previewPaletteIndex=null;vscode.postMessage({type:'paletteDraft',colors:importedPaletteColors,label});showPalette(importedPaletteColors,label);renderPaletteBatchSelection();requestCurrentSprite();requestLayers();requestOnion()}
  function operationBase(){if(!displayedPaletteColors)throw new Error('Choose an embedded palette first.');if(${retainInspector}&&!inspectorPaletteReady)throw new Error('Wait for the selected palette colors to load.');return displayedPaletteColors}
  function operationError(error){document.getElementById('paletteSelectionReport').textContent=error.message}
  const paletteGridTarget=document.getElementById('paletteGrid');
  paletteGridTarget.addEventListener('click',event=>{const swatch=event.target.closest('.palette-swatch');if(!swatch)return;const index=Number(swatch.dataset.index);captureExchangeBinding();if(event.shiftKey&&paletteBatchAnchor!==null){event.preventDefault();event.stopImmediatePropagation();for(let at=Math.min(index,paletteBatchAnchor);at<=Math.max(index,paletteBatchAnchor);at++)paletteBatchSelection.add(at);selectPaletteColor(index)}else if(event.ctrlKey||event.metaKey){event.preventDefault();event.stopImmediatePropagation();paletteBatchSelection.has(index)?paletteBatchSelection.delete(index):paletteBatchSelection.add(index);paletteBatchAnchor=index;selectPaletteColor(index)}else{paletteBatchSelection.clear();paletteBatchSelection.add(index);paletteBatchAnchor=index}renderPaletteBatchSelection()},true);
  if(${retainInspector})paletteGridTarget.addEventListener('keydown',event=>{
    const swatch=event.target.closest('.palette-swatch');if(!swatch||!['Enter',' '].includes(event.key))return;
    const index=Number(swatch.dataset.index);captureExchangeBinding();event.preventDefault();event.stopImmediatePropagation();
    if(event.shiftKey&&paletteBatchAnchor!==null){for(let at=Math.min(index,paletteBatchAnchor);at<=Math.max(index,paletteBatchAnchor);at++)paletteBatchSelection.add(at)}
    else if(event.ctrlKey||event.metaKey){paletteBatchSelection.has(index)?paletteBatchSelection.delete(index):paletteBatchSelection.add(index);paletteBatchAnchor=index}
    else{paletteBatchSelection.clear();paletteBatchSelection.add(index);paletteBatchAnchor=index}
    selectPaletteColor(index);renderPaletteBatchSelection();
  },true);
  paletteGridTarget.addEventListener('dragover',event=>{if(event.dataTransfer.types.includes('application/x-ikemaker-palette-colors'))event.preventDefault()});
  paletteGridTarget.addEventListener('drop',event=>{const swatch=event.target.closest('.palette-swatch');if(!swatch)return;try{const payload=JSON.parse(event.dataTransfer.getData('application/x-ikemaker-palette-colors'));if(!Array.isArray(payload.colors)||!payload.colors.length)return;event.preventDefault();const start=Number(swatch.dataset.index),output=normalizePalette(operationBase());paletteBatchSelection.clear();payload.colors.forEach((color,offset)=>{const index=start+offset;if(index>255)return;output[index]=[byte(color[0]),byte(color[1]),byte(color[2]),output[index][3]];paletteBatchSelection.add(index)});paletteBatchAnchor=start;previewPaletteOperation(output,'Reference selection copied to indexes '+start+'–'+Math.min(255,start+payload.colors.length-1))}catch(error){operationError(error)}});
  new MutationObserver(renderPaletteBatchSelection).observe(paletteGridTarget,{childList:true});
  document.getElementById('paletteSelectAll').onclick=()=>{captureExchangeBinding();for(let index=0;index<256;index++)paletteBatchSelection.add(index);renderPaletteBatchSelection()};
  document.getElementById('paletteClearSelection').onclick=()=>{paletteBatchSelection.clear();renderPaletteBatchSelection()};
  document.getElementById('paletteApplyRgb').onclick=()=>{try{previewPaletteOperation(adjustRgb(operationBase(),paletteBatchIndices(),{r:document.getElementById('paletteDeltaR').value,g:document.getElementById('paletteDeltaG').value,b:document.getElementById('paletteDeltaB').value}),'Selected-index RGB adjustment')}catch(error){operationError(error)}};
  document.getElementById('paletteApplyHsl').onclick=()=>{try{previewPaletteOperation(adjustHsl(operationBase(),paletteBatchIndices(),{h:document.getElementById('paletteDeltaH').value,s:document.getElementById('paletteDeltaS').value,l:document.getElementById('paletteDeltaL').value}),'Selected-index HSL adjustment')}catch(error){operationError(error)}};
  document.getElementById('paletteApplyPreset').onclick=()=>{try{previewPaletteOperation(applyPreset(operationBase(),paletteBatchIndices(),document.getElementById('palettePreset').value),'Selected-index '+document.getElementById('palettePreset').selectedOptions[0].textContent)}catch(error){operationError(error)}};
  const gradientChannels=[0,1,2,3].map(channel=>{const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=channel<3;input.disabled=channel===3&&model.alphaVersion!=='2.1';input.setAttribute('aria-label','Gradient '+['Red','Green','Blue','Alpha'][channel]);label.append(input,document.createTextNode(['R','G','B','A'][channel]));if(input.disabled)label.title='Palette alpha gradients require SFF2.1. Older SFF versions support RGB gradients only.';document.getElementById('paletteGradient').before(label);return input});
  const saveGradientRgba=document.createElement('button');saveGradientRgba.className='tool';saveGradientRgba.textContent='Save Reviewed RGBA Colors…';saveGradientRgba.disabled=model.alphaVersion!=='2.1';saveGradientRgba.title=model.alphaVersion==='2.1'?'Review RGB and alpha changes together; slot0 alpha stays locked.':'RGBA color writes require SFF2.1; use Save Color Edits for RGB.';document.getElementById('paletteGradient').after(saveGradientRgba);saveGradientRgba.onclick=()=>{if(${retainInspector})postSelectedPaletteRgbaReview();else vscode.postMessage({type:'savePaletteRgbaEdits',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:displayedPaletteColors})};
  document.getElementById('savePaletteEdits').textContent='Save RGB Color Edits…';
  document.getElementById('savePaletteEdits').title='Save RGB only; existing alpha values stay unchanged. To save an alpha gradient in SFF2.1 use Save Reviewed RGBA Colors.';
  document.getElementById('paletteGradient').title='Interpolate checked channels by selected index order. Slot0 alpha stays locked. Use the separate reviewed RGBA save for alpha changes.';
  document.getElementById('paletteGradient').onclick=()=>{try{previewPaletteOperation(fillGradient(operationBase(),paletteBatchIndices(),gradientChannels.map(input=>input.checked)),'Selected-index gradient'+(gradientChannels[3].checked?' (RGBA; use reviewed RGBA save)':' (RGB)'))}catch(error){operationError(error)}};
    exchangeButton.onclick=()=>{try{
    if(!${retainInspector}){previewPaletteOperation(swapSelected(operationBase(),paletteBatchIndices()),'Two selected indexes swapped');return}
    const reason=exchangeReason();if(reason)throw new Error(reason);
    const indices=paletteBatchIndices(),colors=swapSelected(operationBase(),indices);
    const message=previewPaletteRgbBatch(colors,indices,'exchange');operationError({message});inspectorPalette?.reportExchange(message);syncExchange(true);
  }catch(error){operationError(error);inspectorPalette?.reportExchange(error.message)}};
  document.getElementById('paletteReverseSelection').onclick=()=>{try{previewPaletteOperation(reverseSelected(operationBase(),paletteBatchIndices()),'Selected index order reversed')}catch(error){operationError(error)}};
  document.getElementById('paletteAnalyzeDuplicates').onclick=()=>{try{const groups=duplicateGroups(operationBase()),report=document.getElementById('paletteSelectionReport');report.textContent=groups.length?groups.slice(0,24).map(group=>'RGB '+group.rgb+' → indexes '+group.indices.join(', ')).join('\\n')+(groups.length>24?'\\n…and '+(groups.length-24)+' more group(s).':''):'No exact duplicate RGB entries were found.'}catch(error){operationError(error)}};
  window.paletteSelectionApi={indices:paletteBatchIndices,syncExchange:()=>syncExchange(true),copyReferenceColors(colors,sourceIndices){const targets=paletteBatchIndices(),source=normalizeIndices(sourceIndices);if(!source.length)throw new Error('Select reference colors first.');if(!targets.length)throw new Error('Select target indexes first.');if(source.length!==targets.length&&source.length!==1)throw new Error('Select the same number of source and target indexes, or one source color for every target.');const output=normalizePalette(operationBase());targets.forEach((target,position)=>{const color=colors[source.length===1?source[0]:source[position]];output[target]=[byte(color[0]),byte(color[1]),byte(color[2]),output[target][3]]});previewPaletteOperation(output,'Copied '+source.length+' reference color selection into '+targets.length+' target index(es)')}};
  const orderLabel=document.createElement('label');orderLabel.textContent='Sort order ';
  const orderSelect=document.createElement('select');
  orderSelect.add(new Option('Ascending','ascending'));orderSelect.add(new Option('Descending','descending'));
  orderLabel.append(orderSelect);document.getElementById('paletteReverseSelection').after(orderLabel);
  for(const [criterion,label] of [['hue','Sort Selected by Hue…'],['brightness','Sort Selected by Brightness…']]) {
    const button=document.createElement('button');button.className='tool';button.textContent=label;
    button.title='Review the selected colors in this order. Sprite indices follow the colors. Slot 0 stays locked.';
    button.onclick=()=>vscode.postMessage({type:'sortPaletteSlots',paletteIndex:Number(document.getElementById('paletteSelect').value),slots:paletteBatchIndices().filter(index=>index!==0),criterion,descending:orderSelect.value==='descending'});
    orderLabel.parentNode.insertBefore(button,orderLabel.nextSibling);
  }
  for(const [mode,label] of [['combine','Combine Into New…'],['merge','Merge and Update Sprites…']]) {
    const button=document.createElement('button');button.className='tool';button.textContent=label;
    button.id='palette'+(mode==='combine'?'CombineTables':'MergeTables');
    button.onclick=()=>vscode.postMessage({type:'mergePaletteTables',mode});
    document.getElementById('paletteAnalyzeDuplicates').after(button);
  }
  for(const [action,label] of [['duplicates','Find Duplicate Palettes…'],['unlink','Unlink Palettes…']]) {
    const button=document.createElement('button');button.className='tool';button.textContent=label;
    button.id='palette'+(action==='unlink'?'SharingUnlink':'SharingDuplicates');
    button.onclick=()=>vscode.postMessage({type:'paletteSharing',action});
    document.getElementById('paletteAnalyzeDuplicates').after(button);
  }
  renderPaletteBatchSelection();`;
}

module.exports = { byte, normalizePalette, normalizeIndices, adjustRgb, adjustHsl, applyPreset, fillGradient, swapSelected, reverseSelected, duplicateGroups, selectionHtml, selectionClientScript };
