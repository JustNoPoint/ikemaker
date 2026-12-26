'use strict';

const {spriteTools, shader} = require('./sff_action_icons');

function style() {
  return `
[data-sff-sprite-inspector] { padding: 5px 6px; --inspector-border: var(--vscode-input-border,var(--vscode-panel-border)); }
.sff-inspector-top { display: grid; min-width: 0; gap: 4px; margin-bottom: 6px; }
.sff-inspector-top h3 {
  margin: 0; padding: 3px; text-align: center; font-size: 12px; font-weight: 600;
  background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
  border-bottom: 1px solid var(--vscode-panel-border);
}
[data-sff-sprite-inspector] #sffQuickIconBar { display:flex; flex-wrap:wrap; gap:3px; min-width:0; max-width:100%; margin:0; }
[data-sff-sprite-inspector] #sffQuickIconBar button,
.sff-inspector-top .sff-sprite-navigation>button, .sff-inspector-axis .axis-pad>button {
  display:inline-flex; justify-content:center; align-items:center; min-height:25px; min-width:25px;
  padding:1px 4px!important; margin:0; font:11px var(--vscode-font-family,"Segoe UI",sans-serif)!important;
  border:1px solid var(--inspector-border)!important;
  color:var(--vscode-input-foreground,var(--vscode-foreground)); background:var(--vscode-input-background);
}
[data-sff-sprite-inspector] #sffQuickIconBar button:hover, .sff-inspector-top .sff-sprite-navigation>button:hover,
.sff-inspector-axis .axis-pad>button:hover { background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground)); }
[data-sff-sprite-inspector] #sffQuickIconBar button[disabled], .sff-inspector-top button[disabled] { opacity:.55; }
[data-sff-sprite-inspector] .sff-sprite-navigation { justify-content:stretch; gap:4px; margin:0; }
.sff-inspector-count { margin:0; text-align:center; flex:none; font-size:11px; font-variant-numeric:tabular-nums; color:var(--vscode-descriptionForeground); }
.sff-inspector-field { display:grid; gap:2px; min-width:0; font-size:11px; color:var(--vscode-descriptionForeground); }
.sff-inspector-top>.sff-inspector-field,.sff-inspector-values .sff-inspector-field {
  grid-template-columns:max-content minmax(0,1fr);align-items:center;gap:5px;
}
.sff-inspector-top .sff-inspector-values .sff-inspector-field { grid-template-columns:33px minmax(0,1fr); }
.sff-inspector-field>input {
  box-sizing:border-box; width:100%; min-width:0; height:23px; min-height:23px; padding:1px 4px!important; margin:0!important;
  border:1px solid var(--inspector-border); font:12px var(--vscode-font-family,"Segoe UI",sans-serif);
}
.sff-inspector-pair, .sff-inspector-axis { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:4px; align-items:center; }
.sff-inspector-axis>.sff-inspector-values { display:grid; gap:4px; }
.sff-inspector-axis>.axis-pad { justify-self:end; grid-template-columns:repeat(3,20px); grid-template-rows:repeat(3,20px); gap:2px; }
.sff-inspector-axis>.axis-pad>button { min-width:0; min-height:0; width:20px; height:20px; }
.sff-inspector-pair.sff-inspector-stepped { grid-template-columns:22px minmax(0,1fr) 22px minmax(0,1fr); gap:2px; align-items:end; }
[data-sff-sprite-inspector] :is(.sff-group-step,.sff-axis-step):not(#ikm-a):not(#ikm-b):not(#ikm-c) { display:inline-flex; align-items:center; justify-content:center; box-sizing:border-box; padding:0!important; margin:0; border:1px solid transparent!important; border-radius:3px; background:transparent!important; box-shadow:none!important; cursor:pointer; }
[data-sff-sprite-inspector] .sff-group-step:not(#ikm-a):not(#ikm-b):not(#ikm-c) { width:22px!important; min-width:22px!important; max-width:22px!important; height:23px!important; min-height:23px!important; }
[data-sff-sprite-inspector] :is(.sff-group-step,.sff-axis-step):not(#ikm-a):not(#ikm-b):not(#ikm-c):hover:not(:disabled) { background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))!important; }
[data-sff-sprite-inspector] :is(.sff-group-step,.sff-axis-step):not(#ikm-a):not(#ikm-b):not(#ikm-c):focus-visible { outline:2px solid var(--vscode-focusBorder,Highlight); outline-offset:-1px; }
[data-sff-sprite-inspector] :is(.sff-group-step,.sff-axis-step):disabled { opacity:.4; cursor:default; }
[data-sff-sprite-inspector] .sff-arrow-art { display:block; width:20px; height:20px; pointer-events:none; }
body[data-viewer-colors="off"] .sff-arrow-art { filter:grayscale(1); }
@media(forced-colors:active) { [data-sff-sprite-inspector] .sff-arrow-art .edge { stroke:Canvas; } [data-sff-sprite-inspector] .sff-arrow-art .face { fill:ButtonText; stroke:ButtonText; } [data-sff-sprite-inspector] button:disabled .sff-arrow-art .face { fill:GrayText; stroke:GrayText; } }
.sff-inspector-save { display:flex; flex-wrap:wrap; align-items:center; gap:3px; }
.sff-inspector-lower{display:grid;gap:4px;margin:0 0 6px;min-width:0}
.sff-inspector-lower label{display:flex;line-height:1.15;align-items:center;gap:4px;min-width:0;font-size:11px}
.sff-inspector-lower :is(.sff-inspector-flags,.sff-inspector-toggles){display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}
.sff-inspector-flags #nextUnresolved{margin-left:auto}
.sff-inspector-lower .sff-inspector-info{font-size:11px;margin:0;overflow-wrap:anywhere}
.sff-inspector-lower .sff-onion-reference{display:grid;grid-template-columns:24px minmax(0,1fr) 24px;gap:4px;align-items:center;margin:0}
.sff-inspector-lower .sff-onion-reference button{width:auto!important;max-width:none;min-width:0!important;height:24px;font-size:11px}
.sff-inspector-lower .sff-onion-reference span{grid-column:1/-1;white-space:normal;line-height:1.2}
.sff-inspector-lower .sff-onion-readout{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:baseline;gap:3px 5px;min-width:0;font-size:11px}
.sff-inspector-lower .sff-onion-readout span{overflow-wrap:anywhere}
.sff-inspector-lower input[type=checkbox]{min-height:0;margin-block:1px}
.sff-inspector-lower #nextUnresolved{font-size:11px;padding:2px 4px;min-height:24px}
.sff-inspector-save>#sffShaderPreview{margin:0;min-width:0}
.sff-inspector-occasionals{margin:4px 0;border:1px solid var(--vscode-panel-border);padding:3px}
.sff-inspector-occasionals>summary{cursor:pointer;font-size:12px;padding:2px}
.sff-inspector-occasionals>summary:focus-visible { outline:1px solid var(--vscode-focusBorder);outline-offset:1px; }
.sff-inspector-subsection{display:grid;gap:4px;margin:5px 0;min-width:0}
.sff-inspector-subsection h4{font-size:11px;color:var(--vscode-descriptionForeground);margin:2px 0}
.sff-inspector-subsection .sff-inspector-panel{display:block;padding:0;font-size:12px;min-width:0}
.sff-inspector-subsection .sff-inspector-panel[hidden]{display:none}
.sff-inspector-subsection .sff-inspector-panel .options{grid-template-columns:minmax(65px,1fr) minmax(0,1fr)}
.sff-inspector-subsection .sff-inspector-panel textarea{box-sizing:border-box}
.sff-inspector-subsection .sff-inspector-panel p{margin:4px 0}
.sff-inspector-subsection #layersPanel .options>span:has(input[id^=layerBank]){
  display:grid;grid-template-columns:18px repeat(2,minmax(0,1fr));align-items:center;gap:4px;
}
.sff-inspector-subsection #layersPanel .options>span:has(#axisMoveTarget){display:flex;align-items:center;gap:4px}
.sff-inspector-subsection #layersPanel :is(input[type=number],select){box-sizing:border-box;width:100%;min-height:22px;height:22px;padding:1px 4px;font-size:11px}
.sff-inspector-subsection #layersPanel input[type=checkbox]{margin:0;min-height:0}
.sff-inspector-extra-actions{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.sff-inspector-extra-actions>*{font-size:11px;min-height:22px}
.sff-inspector-extra-actions>[id=axisSaveStatus]{width:100%}
#left1[data-sff-sprite-inspector]>.sff-inspector-occasionals:not([open]) > :not(summary){display:none}
.sff-inspector-occasionals #quickFields{margin:4px 0 0}
.sff-inspector-save>button { padding:2px 5px; font:11px var(--vscode-font-family,"Segoe UI",sans-serif); min-height:24px; }
.sff-inspector-top [data-sff-inspector-status]:empty { display:none; }
.sff-inspector-top [data-sff-inspector-status] { font-size:11px; color:var(--vscode-descriptionForeground); overflow-wrap:anywhere; }
.sff-inspector-more { margin:5px 0; padding:3px; border:1px solid var(--vscode-panel-border); }
.sff-inspector-more summary { cursor:pointer; white-space:normal; }
.sff-inspector-more>div { display:flex; gap:3px; align-items:center; flex-wrap:wrap; padding-block-start:3px; min-width:0; }
.sff-inspector-more :is(button,select) { max-width:100%; white-space:normal; }
.sff-inspector-more>#connectedSffHost:empty { display:none; }
@media(forced-colors:active) { [data-sff-sprite-inspector] { --inspector-border:ButtonText; } }
`;
}

function install(doc, tools, shaderArt, current, sprites, select, setMark, marked, unresolvedCount, reviewDraftPending, organizeDisclosures) {
  const get = id => doc.getElementById(id);
  const rail = get('left1'), fields = get('quickFields'), bar = get('sffQuickIconBar'), scroll = get('spritePosition');
  if (!rail || !fields || !bar || !scroll) return;
  const heading = rail.querySelector('h3'), pad = fields.querySelector('.axis-pad');
  const name = get('customSpriteName'), group = get('quickSpriteGroup'), index = get('quickSpriteIndex');
  const x = get('axisXInput'), y = get('axisYInput'), count = get('quickSpritePosition');
  if (!heading || !pad || !name || !group || !index || !x || !y || !count) return;
  rail.dataset.sffSpriteInspector = '';
  heading.textContent = 'Sprites';
  const make = (tag, cls) => { const node = doc.createElement(tag); if (cls) node.className = cls; return node; };
  const top = make('section', 'sff-inspector-top');
  top.setAttribute('aria-label', 'Selected sprite controls');
  const label = (input, caption) => {
    const prior = input.previousElementSibling;
    if (prior?.tagName === 'LABEL' && prior.parentElement === fields) prior.remove();
    const field = make('label', 'sff-inspector-field');
    input.setAttribute('aria-label', caption);
    field.append(caption, input);
    return field;
  };
  const pair = make('div', 'sff-inspector-pair'), axes = make('div', 'sff-inspector-axis'), values = make('div', 'sff-inspector-values');
  const nameField = label(name, 'Name or comment');
  // The group arrows sit immediately before Group and before Index, as in Fighter Factory.
  const previousGroup = get('sffGroupPrevious'), nextGroup = get('sffGroupNext');
  previousGroup?.remove(); nextGroup?.remove();
  pair.append(label(group, 'Group'), label(index, 'Index'));
  if (previousGroup && nextGroup) {
    pair.classList.add('sff-inspector-stepped');
    pair.firstElementChild.before(previousGroup);
    pair.lastElementChild.before(nextGroup);
  }
  values.append(label(x, 'X axis'), label(y, 'Y axis'));
  if (pad.previousSibling?.nodeType === 3 && pad.previousSibling.textContent.trim() === 'Move axis') pad.previousSibling.remove();
  axes.append(values, pad);

  for (const input of [group, index, x, y]) {
    input.min = input === x || input === y ? '-32768' : '0';
    input.max = input === x || input === y ? '32767' : '65535';
    input.step = '1';
  }
  const more = make('details', 'sff-inspector-more'), summary = make('summary');
  summary.textContent = 'More sprite tools';
  const extras = make('div');
  more.append(summary, extras);
  const exportProof = get('exportPreviewPng');
  // The overlay proof PNG is not "Save image" (that is the sprite export); keep it as an extra with its own art.
  function action_exportProof(button, art, create) {
    if (!button) return false;
    button.setAttribute('aria-label', 'Export preview PNG');
    const caption = create('span');
    caption.dataset.ikmActionLabel = '';
    caption.textContent = 'Export proof';
    button.replaceChildren(caption);
    button.dataset.ikmActionIcon = '';
    button.classList.add('sff-action-art');
    button.insertAdjacentHTML('afterbegin', art.get('exportPreviewPng') || '');
    return true;
  }
  const frequent = new Set();
  // Primary strip: the installed Fighter Factory Studio order. Everything else stays reachable under "More sprite tools".
  const toolArt = new Map(tools);
  for (const action of ['addSprites', 'deleteSprite', 'duplicateSprite', 'deleteGroup', 'renameGroup', 'changeImage', 'exportSprites', 'openImageEditor']) {
    const button = bar.querySelector('[data-sff-quick-action="' + action + '"]'), art = toolArt.get(action);
    if (!button || !art) continue;
    button.dataset.ikmActionIcon = '';
    button.classList.add('sff-action-art');
    button.insertAdjacentHTML('afterbegin', art);
    frequent.add(button);
  }
  for (const node of [...bar.children]) if (!frequent.has(node)) extras.append(node);
  if (action_exportProof(exportProof, toolArt, make)) extras.append(exportProof);
  bar.append(...frequent);
  bar.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...bar.querySelectorAll('button:not(:disabled)')].filter(button => button.getClientRects().length);
    const at = buttons.indexOf(event.target);
    if (at < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (at + (event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
  });
  // The old compact builder leaves a secondary copy of these same tool buttons.
  rail.querySelector('[data-sff-quick]')?.closest('.palette-workshop-actions')?.remove();
  const connected = get('connectedSffHost');
  if (connected) more.append(connected);
  const previewTools = make('div', 'sff-inspector-save');
  const shader = extras.querySelector('#sffShaderPreview');
  if (shader) {
    shader.querySelector('[data-ikm-action-label]').textContent = 'Shader';
    shader.classList.add('sff-action-art');
    shader.insertAdjacentHTML('afterbegin', shaderArt);
    previewTools.append(shader);
  }
  const archiveMore = make('details', 'sff-inspector-occasionals'), archiveTitle = make('summary');
  archiveTitle.textContent = 'Archive, batch & review';
  archiveMore.append(archiveTitle);
  const status = make('div');
  status.dataset.sffInspectorStatus = '';
  status.setAttribute('role', 'status');
  count.classList.add('sff-inspector-count');
  scroll.setAttribute('aria-label', 'Sprite position');
  const lower = make('div', 'sff-inspector-lower'), toggles = make('div', 'sff-inspector-toggles');
  const flags = make('div', 'sff-inspector-flags');
  const transparency = get('showTransparency');
  if (transparency) {
    if (transparency.previousElementSibling?.tagName === 'LABEL' && transparency.previousElementSibling.parentElement === fields)
      transparency.previousElementSibling.remove();
    get('displayPanel')?.querySelector('label[for="showTransparency"]')?.remove();
    const choice = make('label');
    transparency.setAttribute('aria-label', 'Show transparency color');
    choice.append(transparency, ' Show transparency color');
    toggles.append(choice);
  }
  const onionOptions = fields.querySelector('.onion-controls');
  const onionToggle = get('onionSkin'), onionRange = get('onionSprite');
  const onionReference = onionRange?.closest('.compact-range-stepper');
  if (onionToggle?.parentElement?.tagName === 'LABEL') toggles.append(onionToggle.parentElement);
  if (onionReference) {
    onionReference.classList.add('sff-onion-reference');
    onionReference.removeAttribute('aria-labelledby');
    onionReference.setAttribute('aria-label', 'Onion reference');
    const value = get('onionReadout');
    if (value?.parentElement === onionReference) {
      const readout = make('div', 'sff-onion-readout'), label = make('span');
      readout.setAttribute('role', 'group');
      readout.setAttribute('aria-label', 'Onion reference readout');
      label.setAttribute('aria-hidden', 'true');
      label.textContent = 'Onion ref:';
      value.before(readout);
      readout.append(label, value);
    }
  }
  onionRange?.setAttribute('aria-label', 'Onion reference sprite');
  const info = get('quickSpriteInfo');
  info.classList.add('sff-inspector-info');
  const mark = make('input'), markLabel = make('label');
  mark.type = 'checkbox';
  markLabel.append(mark, ' Mark sprite');
  mark.onchange = () => { if (current()) setMark(current(), mark.checked); };
  const nextFlag = get('nextUnresolved'), flagButton = nextFlag?.onclick;
  if (nextFlag) {
    flags.append(markLabel, nextFlag);
    nextFlag.onclick = () => {
      if (!canNavigate()) return;
      if (reviewDraftPending()) { status.textContent = 'Save or clear the pending review flags and note before choosing another sprite.'; return; }
      if (unresolvedCount() === 1 && nextFlag.dataset.currentFlagged === 'true') { status.textContent = 'The current sprite has the only unresolved flag.'; return; }
      flagButton?.();
    };
  }
  lower.append(toggles);
  if (onionReference) lower.append(onionReference);
  lower.append(info, flags);
  let onionMore;
  if (onionOptions) {
    onionMore = make('details', 'sff-inspector-occasionals');
    const onionTitle = make('summary');
    onionTitle.textContent = 'Onion skin options';
    onionOptions.querySelector('#onionReferenceLabel')?.remove();
    onionMore.append(onionTitle, onionOptions);
  }
  scroll.after(count);
  top.append(heading, bar, scroll.parentElement, nameField, pair, axes, previewTools, status, lower);
  rail.prepend(top, more, archiveMore);
  if (onionMore) more.before(onionMore);
  archiveMore.append(fields);
  organizeDisclosures(doc, archiveMore, fields, extras);
  queueMicrotask(() => {
    // Palette setup finishes its initial relocation in a microtask. Keep its
    // real trigger available below the sprite fields and disclosure.
    const palette = get('openPaletteIndexOperations');
    if (palette?.parentElement === rail) extras.append(palette);
  });

  const valid = input => input.value !== '' && Number.isInteger(input.valueAsNumber) && input.validity.valid;
  const axesReady = action => {
    if (!current() || valid(x) && valid(y)) return true;
    status.textContent = 'Finish the X and Y axis values before ' + action + '.';
    return false;
  };
  const canNavigate = () => axesReady('choosing another sprite');
  const identityCounts = new Map();
  for (const item of sprites) {
    const identity = item.group + ',' + item.number;
    identityCounts.set(identity, (identityCounts.get(identity) || 0) + 1);
  }
  let lastSprite;
  const sync = () => {
    const sprite = current(), count = unresolvedCount();
    if (sprite !== lastSprite) status.textContent = '';
    lastSprite = sprite;
    const sameId = sprite && identityCounts.get(sprite.group + ',' + sprite.number);
    const nameScope = sameId > 1 ? 'Name is shared by all ' + sameId + ' sprites at ' + sprite.group + ',' + sprite.number + '.' :
      'Name applies to the selected Group and Index.';
    name.title = nameScope;
    name.setAttribute('aria-description', nameScope);
    mark.checked = !!sprite && marked(sprite);
    mark.disabled = !sprite;
    if (nextFlag) {
      nextFlag.disabled = !count;
      nextFlag.textContent = '⚑ ' + count + ' · Next flag';
      nextFlag.setAttribute('aria-label', 'Next flag');
      nextFlag.dataset.currentFlagged = String(!!sprite && unresolvedCount(sprite) > 0);
    }
  };
  globalThis.ikemenSyncSffInspector = sync;
  globalThis.ikemenSffInspectorStatus = message => {
    const scope = name.getAttribute('aria-description');
    status.textContent = message + (scope.startsWith('Name is shared') ? ' ' + scope : '');
  };
  globalThis.ikemenSffInspectorAxisStatus = message => { status.textContent = message; };
  sync();
  pad.addEventListener('click', event => {
    if (event.target.closest('button') && !axesReady('nudging the axis')) event.stopImmediatePropagation();
  }, true);
  const restorePair = () => {
    const sprite = current();
    if (!sprite) return;
    group.value = sprite.group;
    index.value = sprite.number;
    group.removeAttribute('aria-invalid');
    index.removeAttribute('aria-invalid');
  };
  const reject = (reason, commit) => {
    const sprite = current();
    status.textContent = reason + (sprite ? ' Current sprite: ' + sprite.group + ',' + sprite.number + ' (physical ' + sprite.index + ').' : '');
    if (commit) restorePair();
    else for (const field of [group, index]) field.setAttribute('aria-invalid', 'true');
  };
  const jump = commit => {
    if (!valid(group) || !valid(index)) {
      return reject('Enter a whole-number Group and Index from 0 through 65535.', commit);
    }
    const matches = sprites.filter(sprite => sprite.group === group.valueAsNumber && sprite.number === index.valueAsNumber);
    if (matches.length !== 1) {
      return reject(matches.length ? 'This Group and Index match multiple sprites. Use the physical sprite position or the sprite list.' :
        'No sprite has this Group and Index.', commit);
    }
    if (matches[0] !== current() && !canNavigate()) return reject(status.textContent, commit);
    status.textContent = '';
    if (matches[0] !== current()) select(matches[0]);
    restorePair();
  };
  for (const field of [group, index]) {
    field.onchange = () => jump(false);
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); jump(true); }
      if (event.key === 'Escape') { event.preventDefault(); restorePair(); status.textContent = ''; }
    });
  }
  pair.addEventListener('focusout', event => {
    if (!pair.contains(event.relatedTarget) && group.getAttribute('aria-invalid') === 'true') restorePair();
  });
  for (const event of ['input', 'change']) scroll.addEventListener(event, message => {
    if (!canNavigate()) {
      message.stopImmediatePropagation();
      const position = sprites.indexOf(current());
      scroll.value = position;
      scroll.setAttribute('aria-valuetext', (position + 1) + ' of ' + sprites.length);
      count.textContent = (position + 1) + ' / ' + sprites.length;
      get('spritePositionReadout').textContent = count.textContent;
    } else status.textContent = '';
  }, true);
  for (const [quickId, sourceId] of [['quickPrevious', 'previous'], ['quickNext', 'next']]) {
    const button = get(quickId), source = get(sourceId);
    if (!button || !source) continue;
    button.onclick = () => {
      if (!source.disabled && canNavigate()) { status.textContent = ''; source.click(); }
    };
    const sync = () => { button.disabled = source.disabled; button.title = source.title; };
    new MutationObserver(sync).observe(source, { attributes: true, attributeFilter: ['title', 'disabled'] });
    sync();
  }
  for (const [button, step] of [[previousGroup, -1], [nextGroup, 1]]) {
    if (!button) continue;
    button.onclick = () => {
      if (!canNavigate()) return;
      status.textContent = '';
      const focused = doc.activeElement === button;
      globalThis.ikemenSffStepGroup(step);
      // An arrow disabled at the last group hands keyboard focus to the other one.
      if (focused && button.disabled) (step > 0 ? previousGroup : nextGroup).focus();
    };
  }
  for (const field of [x, y]) field.addEventListener('input', () => {
    if (valid(x) && valid(y) && status.textContent.startsWith('Finish the X and Y')) status.textContent = '';
  });
}

function organizeDisclosures(doc, archiveMore, fields, existingTools) {
  const select = (query, root = doc) => root.querySelector(query);
  const element = (tag, text, className) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const linked = element('details', '', 'sff-inspector-occasionals');
  linked.append(element('summary', 'Linked layers & references'));
  archiveMore.before(linked);
  const subsection = (section, title) => {
    const node = element('div', '', 'sff-inspector-subsection');
    node.append(element('h4', title));
    section.append(node);
    return node;
  };
  const layers = subsection(linked, 'Layers'), references = subsection(linked, 'References');
  const archive = subsection(archiveMore, 'Archive and batch');
  const review = subsection(archiveMore, 'Review');
  const tools = (section, queries) => {
    const row = element('div', '', 'sff-inspector-extra-actions');
    section.append(row);
    for (const query of queries) {
      const node = select(query);
      if (node) row.append(node);
    }
    return row;
  };
  const resources = tools(layers, ['#right2 [data-action="layers"]']);
  const importLayer = select('[data-action="layers"]', resources);
  if (importLayer) {
    importLayer.textContent = 'Import layer folder…';
    importLayer.setAttribute('aria-label', importLayer.textContent);
  }
  const nativeZss = select('#copySpriteBridge')?.parentElement;
  if (nativeZss) {
    nativeZss.open = false;
    select('#copySpriteBridge', nativeZss).setAttribute('aria-label', 'Copy Native ZSS Example');
    select('#spriteBridgeKind', nativeZss).setAttribute('aria-label', 'Native ZSS controller');
    for (const id of ['spriteBridgeA','spriteBridgeB']) {
      select('#'+id, nativeZss).previousElementSibling.htmlFor = id;
    }
    references.append(nativeZss);
  }

  // The normal menu owns the reviewed part-order workflow. Keep availability
  // and dispatch on that existing action instead of registering another command.
  const source = select('[data-toolbar-action-id="command.sff.reviewLayerParts"]');
  if (source) {
    const parts = element('button', 'Review interaction part ordering…', 'tool');
    parts.type = 'button';
    parts.dataset.command = 'sff.reviewLayerParts';
    const sync = () => {
      parts.disabled = source.disabled || source.getAttribute('aria-disabled') === 'true';
      parts.title = source.title;
    };
    parts.onclick = () => { if (!parts.disabled) source.click(); };
    new MutationObserver(sync).observe(source, { attributeFilter: ['disabled', 'aria-disabled', 'title'] });
    sync();
    resources.prepend(parts);
  }

  const archiveActions = tools(archive, [
    '#sffTransformSprites',
    '#sffArchiveStorage',
    '#sffIniImport',
    '#sffIniExport',
    '#sffSprmakerCopy',
    '#right2 [data-action="cropArchive"]',
    '#right2 [data-command="sff.openAssembly"]'
  ]);
  for (const action of ['exportSprites', 'saveAligned', 'cropImages', 'alignmentTool', 'deleteGroup']) {
    const button = select('[data-sff-quick-action="' + action + '"]', existingTools);
    if (button) archiveActions.append(button);
  }
  const suggest = select('#right2 [data-action="autoAxis"]');
  if (suggest) {
    suggest.hidden = false;
    suggest.textContent = 'Suggest axes…';
    suggest.setAttribute('aria-label', suggest.textContent);
    suggest.dataset.command = 'sff.suggestAxes';
    archiveActions.append(suggest);
  }
  tools(review, [
    '#right2 [data-command="sff.auditCharacterRequirements"]',
    '#right2 [data-command="sff.reviewUnassignedSprites"]'
  ]);
  if (fields.children.length) archive.prepend(fields);
  const organization = select('#sffViewOrganizationPanel'), organizeButton = select('#sffViewOrganizationToggle', existingTools);
  if (organization && organizeButton) {
    archive.append(organization);
    const toggleOrganization = organizeButton.onclick;
    organizeButton.onclick = () => {
      archiveMore.open = true;
      toggleOrganization?.();
    };
  }
  for (const [prefix, label] of [['layerEnabled','Enable layer'], ['layerBank','Layer bank'], ['layerOrder','Layer draw order']]) {
    for (let slot = 1; slot <= 4; slot++) doc.getElementById(prefix + slot)?.setAttribute('aria-label', label + ' ' + slot);
  }

  const inspector = select('#right1');
  const panels = [[layers, 'layersPanel', 'Layer Preview'], [references, 'referencesPanel', 'Animations'], [review, 'reviewPanel', 'Review']]
    .map(([section, id, label]) => {
      const panel = doc.getElementById(id), tab = select('[data-panel="' + id + '"]', inspector);
      const dock = doc.createComment(id);
      panel.before(dock);
      const jump = element('button', 'Show ' + label + ' in Inspector', 'tool');
      jump.type = 'button';
      jump.hidden = true;
      jump.onclick = () => { tab.click(); tab.focus(); };
      section.append(jump);
      return { section, panel, tab, dock, jump, label, labelledBy: panel.getAttribute('aria-labelledby') };
    });

  // A panel is mounted once. Moving the live nodes keeps unsaved controls,
  // handlers and IDs intact when the user opens or closes the right Inspector.
  const synchronize = () => {
    const right = !inspector.classList.contains('hidden') && !inspector.hidden;
    for (const { section, panel, tab, dock, jump, label, labelledBy } of panels) {
      const focused = panel.contains(doc.activeElement) ? doc.activeElement : null;
      if (right) {
        if (panel.parentElement !== inspector) dock.after(panel);
        panel.hidden = tab.getAttribute('aria-selected') !== 'true';
        panel.setAttribute('role', 'tabpanel');
        if (labelledBy) panel.setAttribute('aria-labelledby', labelledBy);
        panel.removeAttribute('aria-label');
      } else {
        if (panel.parentElement !== section) section.insertBefore(panel, jump);
        panel.hidden = false;
        panel.setAttribute('role', 'region');
        panel.removeAttribute('aria-labelledby');
        panel.setAttribute('aria-label', label);
      }
      panel.classList.toggle('sff-inspector-panel', !right);
      jump.hidden = !right;
      if (!focused) continue;
      if (!panel.hidden && (right || section.closest('details').open)) focused.focus({ preventScroll: true });
      else if (!right) select('summary', section.closest('details'))?.focus();
    }
  };
  new MutationObserver(synchronize).observe(inspector, { attributeFilter: ['class', 'hidden'] });
  synchronize();
}
function clientScript() {
  return ';(' + install.toString() + ')(document,' + JSON.stringify(spriteTools) + ',' + JSON.stringify(shader) + ',()=>selected,model.sprites,item=>selectSprite(item),(sprite,checked)=>toggleItems([sprite],checked),sprite=>selectedIndices.has(sprite.index),sprite=>sprite?Number(reviewMatches(sprite,"unresolved")):model.sprites.filter(item=>reviewMatches(item,"unresolved")).length,sffReviewDraftPending,(' + organizeDisclosures.toString() + '));';
}

module.exports = { style, clientScript };
