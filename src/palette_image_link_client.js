'use strict';

function mount(post) {
  const dialog = document.createElement('dialog');
  dialog.id = 'paletteImageLinkDialog';
  dialog.setAttribute('aria-labelledby', 'paletteImageLinkTitle');
  dialog.innerHTML = `<div class="image-link-title"><h2 id="paletteImageLinkTitle">Link indexed image</h2>
    <button type="button" data-close aria-label="Cancel image link">Cancel</button></div>
    <div class="image-link-selection"><button type="button" data-choose>Choose indexed PNG…</button>
    <span data-source-name></span><label>Destination palette<select data-destination><option value="">Choose exact palette…</option></select></label>
    <fieldset><legend>Link rule</legend>
    <label><input type="radio" name="image-link-mode" value="color"> Link by Color</label>
    <label><input type="radio" name="image-link-mode" value="index"> Link by Index</label></fieldset><p data-policy></p></div>
    <div class="image-link-previews" hidden><figure><figcaption>Source</figcaption><img alt="Source indexed image"></figure>
    <figure><figcaption>Linked preview</figcaption><img alt="Linked working copy" hidden><p data-no-preview hidden>Resolve blocked slots to preview the linked image.</p></figure></div>
    <div class="image-link-impact" data-rows hidden></div>
    <p role="alert" data-error hidden></p><p role="status" data-status></p>
    <div class="image-link-footer"><button type="button" data-review>Review linked copy</button>
    <button type="button" data-write hidden>Write new PNG…</button></div>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const choose = find('[data-choose]'), destination = find('[data-destination]');
  const review = find('[data-review]'), write = find('[data-write]');
  const radios = [...dialog.querySelectorAll('input[type=radio]')], choices = new Map();
  let openId = 0, revision = 0, token = '', reviewed = '', opener = null, focusSourceSlot;
  const emit = (step, extra = {}) => post('paletteLinkImage', { step, openId, revision, token, ...extra });
  const problems = {
    'missing-color': 'No exact destination RGBA',
    'ambiguous-color': 'Choose one exact match',
    'missing-slot': 'Destination slot is missing',
    'opacity-change': 'This slot would change opacity'
  };
  const rgba = value => {
    const span = document.createElement('span');
    span.className = 'image-link-rgba';
    if (!value) { span.textContent = '—'; return span; }
    const swatch = document.createElement('i');
    swatch.setAttribute('aria-hidden', 'true');
    swatch.style.backgroundColor = 'rgba(' + value.slice(0,3).join(',') + ',' + value[3]/255 + ')';
    span.append(swatch, 'RGBA ' + value.join(', '));
    return span;
  };
  function pending(step, extra) {
    reviewed = '';
    review.disabled = true;
    write.hidden = true;
    find('[data-error]').hidden = true;
    if (step === 'settings' || step === 'choose') {
      revision++;
      focusSourceSlot = document.activeElement?.dataset?.sourceSlot;
      find('[data-rows]').hidden = true;
      find('[data-rows]').replaceChildren();
      find('.image-link-previews figure:last-child img').hidden = true;
      find('[data-no-preview]').hidden = true;
    }
    emit(step, extra);
  }
  function settings() {
    pending('settings', { destinationId: destination.value, mode: radios.find(radio => radio.checked)?.value || '',
      choices: [...choices].map(([sourceSlot, destinationSlot]) => ({ sourceSlot, destinationSlot })) });
  }
  destination.onchange = () => { choices.clear(); settings(); };
  for (const radio of radios) radio.onchange = () => { choices.clear(); settings(); };
  choose.onclick = () => pending('choose');
  review.onclick = () => pending('review');
  write.onclick = () => pending('write', { review: reviewed });
  find('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    emit('cancel');
    token = '';
    if (opener?.isConnected) opener.focus();
    else document.getElementById('linkIndexedImage')?.focus();
  });

  function render(model) {
    token = model.token || '';
    reviewed = model.reviewed || '';
    const currentChooser = focusSourceSlot ?? document.activeElement?.dataset?.sourceSlot;
    focusSourceSlot = undefined;
    const targets = model.targets || [];
    const allowed = targets.some(target => !target.reason);
    if (model.source?.label !== find('[data-source-name]').title) choices.clear();
    choose.disabled = !token || !allowed;
    destination.disabled = !token || !allowed || model.fixedDestination;
    radios.forEach(radio => { radio.checked = radio.value === model.mode; radio.disabled = !token || !allowed; });
    destination.replaceChildren(new Option('Choose exact palette…', ''));
    for (const target of targets) {
      const option = new Option(target.label + (target.reason ? ' · unavailable' : ''), target.id);
      option.disabled = Boolean(target.reason);
      option.title = target.reason || '';
      destination.append(option);
    }
    destination.value = model.destinationId || '';
    find('[data-policy]').textContent = model.mode==='index' ? 'Keep pixel slots and use the destination colors.' :
      model.mode==='color' ? (model.knownReorder?'Use the verified slot order to preserve exact RGBA.':'Remap pixel slots to preserve exact RGBA.') :
        'Choose how to link the image to the destination palette.';
    const sourceName = find('[data-source-name]');
    sourceName.title = model.source?.label || '';
    sourceName.textContent = model.source?.label || 'No image selected';
    const previews = find('.image-link-previews');
    const [original, candidate] = previews.querySelectorAll('img');
    previews.hidden = !model.source?.preview;
    if (model.source?.preview) original.src = model.source.preview;
    else original.removeAttribute('src');
    if (model.outputPreview) candidate.src = model.outputPreview;
    else candidate.removeAttribute('src');
    candidate.hidden = !model.outputPreview;
    find('[data-no-preview]').hidden = Boolean(model.outputPreview) || !model.rows?.length;
    if (Array.isArray(model.rows)) {
      choices.clear();
      for (const row of model.rows) {
        if (row.candidates.length > 1 && row.destinationSlot !== null) choices.set(row.sourceSlot, row.destinationSlot);
      }
    }
    const rows = find('[data-rows]');
    rows.replaceChildren();
    rows.hidden = !model.rows?.length;
    for (const row of model.rows || []) {
      const article = document.createElement('article');
      article.dataset.sourceSlot = row.sourceSlot;
      article.append('Slot ' + row.sourceSlot + ' · ' + row.pixels + (row.pixels === 1 ? ' pixel' : ' pixels'), rgba(row.sourceRgba),
        row.destinationSlot === null ? '→' : '→ slot ' + row.destinationSlot, rgba(row.destinationRgba));
      if (row.problem) {
        const problem = document.createElement('span');
        problem.textContent = row.problem === 'shared-destination'
          ? 'Source slots ' + row.sharedSourceSlots.join(', ').replace(/, ([^,]+)$/, ' and $1') +
            ' share destination slot ' + row.destinationSlot + '. Each needs a distinct exact match.'
          : problems[row.problem] || row.problem;
        article.append(problem);
      }
      if (model.mode === 'color' && row.candidates.length > 1) {
        const label = document.createElement('label'), select = document.createElement('select');
        select.dataset.sourceSlot = row.sourceSlot;
        select.append(new Option('Choose exact slot…', ''));
        for (const slot of row.candidates) select.append(new Option('Slot ' + slot, String(slot)));
        select.value = row.destinationSlot === null ? '' : String(row.destinationSlot);
        select.onchange = () => {
          if (select.value === '') choices.delete(row.sourceSlot);
          else choices.set(row.sourceSlot, Number(select.value));
          settings();
        };
        label.append('Destination for source slot ' + row.sourceSlot + ' ', select);
        article.append(label);
      }
      rows.append(article);
    }
    review.disabled = !model.canReview;
    write.hidden = !reviewed;
    const alert = find('[data-error]');
    alert.hidden = !model.error;
    alert.textContent = model.error || '';
    find('[data-status]').textContent = model.saved || model.notice || '';
    if (currentChooser !== undefined) rows.querySelector('select[data-source-slot="' + currentChooser + '"]')?.focus();
  }

  window.addEventListener('message', event => {
    const next = event.data;
    if (dialog.open && next?.type === 'paletteImageLinkModel' && next.openId === openId && next.revision === revision) render(next);
  });

  function open(button, scope = {}) {
    if (dialog.open) return;
    opener = button;
    openId++;
    revision = 0;
    choices.clear();
    render({});
    dialog.showModal();
    emit('open', scope);
  }

  function bind(card) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'linkIndexedImage';
    button.textContent = 'Link indexed image…';
    card.querySelector('[aria-label="Palette image registration"]')?.append(button);
    button.onclick = () => open(button);
  }
  return { bind, open };
}

const styles = () => `
    #paletteImageLinkDialog{box-sizing:border-box;width:min(690px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;
      color:var(--vscode-foreground,#ddd);background:var(--vscode-editor-background,#202329);border:1px solid var(--vscode-panel-border,#50545e);padding:12px}
    body[data-palette-route="editing"] #bankLinkIndexedImage{display:none}
    #paletteImageLinkDialog [hidden]{display:none!important}
    #paletteImageLinkDialog h2,#paletteImageLinkDialog p,#paletteImageLinkDialog figure{margin:0}
    #paletteImageLinkDialog [data-status],#paletteImageLinkDialog [data-error]{margin:7px 0;overflow-wrap:anywhere}
    #paletteImageLinkDialog [data-error]{color:var(--vscode-errorForeground,#ff9d9d)}
    #paletteImageLinkDialog button:focus-visible,#paletteImageLinkDialog select:focus-visible{outline:2px solid var(--vscode-focusBorder,#8bb8ff);outline-offset:2px}
    .image-link-title,.image-link-footer,.image-link-selection{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px}
    .image-link-title{justify-content:space-between}
    .image-link-selection [data-source-name]{min-width:0;overflow-wrap:anywhere;flex:1}
    .image-link-selection>label{display:grid;width:100%;gap:3px}
    .image-link-selection fieldset{margin:0;border:1px solid var(--vscode-panel-border,#50545e);display:flex;flex-wrap:wrap;gap:5px 12px;width:100%}
    .image-link-previews{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:6px 0}
    .image-link-previews img{image-rendering:pixelated;width:100%;height:100px;object-fit:contain;display:block;
      background:repeating-conic-gradient(#555 0 25%,#383838 0 50%) 0 0/16px 16px}
    .image-link-impact{display:grid;gap:5px;max-height:180px;overflow:auto}
    .image-link-impact article{display:flex;flex-wrap:wrap;align-items:center;gap:3px 8px;
      border-bottom:1px solid var(--vscode-panel-border,#50545e);min-width:0;padding:3px}
    .image-link-impact label{width:100%}
    #paletteImageLinkDialog select{max-width:100%;min-width:0;color:var(--vscode-input-foreground,var(--vscode-foreground));
      background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));padding:3px}
    .image-link-rgba{display:inline-flex;align-items:center;gap:4px}
    .image-link-rgba i{width:13px;height:13px;display:inline-block;border:1px solid #858585}
    `;

module.exports = { styles, clientScript: () => '(' + mount.toString() + ')(post)' };
