'use strict';

const remap = require('./palette_cs_remap_set');
const masks = require('./palette_cs_mask');
const { compileRemap } = remap;

function reviewedLayerRemap(indices, pairs, allowTransparency, displayIndex, storageIndex, eligible) {
  const mapping = compileRemap(pairs, allowTransparency);
  const next = Int16Array.from(indices), changed = [];
  const encountered = new Set();
  let transparentPixels = 0;
  for (let pixel = 0; pixel < indices.length; pixel++) {
    const stored = indices[pixel];
    if (stored <= 0 || !eligible(pixel)) continue;
    const source = displayIndex(stored), destination = mapping[source];
    if (!Number.isInteger(destination)) throw Error('A layer index has no exact palette mapping.');
    encountered.add(source);
    if (source === destination) continue;
    next[pixel] = storageIndex(destination);
    changed.push(pixel);
    if (!destination) ++transparentPixels;
  }
  const absent = [...new Set(pairs.filter(pair => pair && !encountered.has(pair[0])).map(pair => pair[0]))];
  return { next, changed, transparentPixels, absent };
}

function installCsControls(env) {
  const { dock, maskPanel, width, height } = env;
  if (!dock || !maskPanel) return;
  const count = width * height;
  const remapBox = document.createElement('details');
  remapBox.innerHTML = '<summary>Named remap sets and review</summary><label>Set name <input maxlength="80" data-remap-name></label> ' +
    '<button type="button" data-save-remap>Save named set</button> <label>Saved remap sets <select data-remap-list></select></label> ' +
    '<button type="button" data-load-remap>Load set</button><p>Sets are kept in this editor and bound to the exact displayed palette.</p>' +
    '<label>Import pair CSV (old,new) <textarea data-remap-csv rows="3" maxlength="16000"></textarea></label> ' +
    '<button type="button" data-import-remap>Import pairs</button> ' +
    '<label><input type="checkbox" data-remap-clear> Allow pixels to become transparent (destination 0)</label>' +
    '<p>Review uses the active layer, current pixel selection, and active layer mask. Changed pixels are marked in red.</p>' +
    '<button type="button" data-preview-remap>Review active-layer remap</button> ' +
    '<button type="button" data-apply-remap disabled>Apply reviewed layer edit</button> ' +
    '<button type="button" data-clear-unused-pairs disabled>Clear pairs unused in reviewed selection</button> ' +
    '<button type="button" data-restore-unused-pairs disabled>Restore cleared pairs</button> ' +
    '<canvas data-remap-diff hidden aria-label="Active-layer changed pixels marked in red" style="display:block;max-width:100%;max-height:180px;image-rendering:pixelated"></canvas>' +
    '<p data-remap-status role="status"></p>';
  dock.prepend(remapBox);
  const maskBox = document.createElement('section');
  maskBox.innerHTML = '<button type="button" data-mask-swatches>Select swatches inside active mask</button> ' +
    '<button type="button" data-swatches-mask>Mask active-layer pixels matching selected swatches</button><p></p>' +
    '<label>Mask name <input maxlength="80" data-mask-name></label> <button type="button" data-save-mask>Save named mask</button> ' +
    '<label>Saved masks <select data-mask-list></select></label> <button type="button" data-load-mask>Load mask</button>' +
    '<p>Named masks stay with the exact sprite, layer, and layer pixels in this editor.</p><p data-mask-status role="status"></p>';
  maskPanel.append(maskBox);
  const q = selector => remapBox.querySelector(selector), m = selector => maskBox.querySelector(selector);
  const allow = () => q('[data-remap-clear]').checked;
  const currentPairs = () => normalizePairs(env.getPairs(), allow());
  const name = input => {
    const value = input.value.trim();
    if (!value || /[\x00-\x1f\x7f]/.test(value)) throw Error('Enter a name first.');
    return value;
  };
  const status = (node, value) => { node.textContent = value; };
  const action = (button, readout, run) => {
    button.onclick = async () => {
      try { await run(); }
      catch (error) { status(readout, error.message); }
    };
  };
  const report = q('[data-remap-status]'), maskReport = m('[data-mask-status]');
  const saved = () => vscode.getState()?.paletteCsAssets || {};
  const persist = patch => vscode.setState({ ...vscode.getState(), paletteCsAssets: { ...saved(), ...patch } });
  function options(select, items, title) {
    select.replaceChildren(...items.map(item => {
      const option = document.createElement('option');
      option.value = item.name;
      option.textContent = item.name;
      return option;
    }));
    if (title) select.value = title;
  }
  function retain(field, item, limit) {
    const items = saved()[field] || [];
    if (items.some(other => other.name === item.name)) throw Error('This name already exists. Choose another name.');
    if (items.length >= limit) throw Error('This editor reached the named asset limit.');
    const next = [...items, item];
    persist({ [field]: next });
    return next;
  }
  async function hashBytes(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  const textBytes = value => new TextEncoder().encode(value);
  const paletteKey = () => JSON.stringify(env.paletteAuthority());
  const layerKey = async layer => {
    const pixels = new Uint8Array(count * 2), view = new DataView(pixels.buffer);
    layer.pixels.forEach((value, at) => view.setInt16(at * 2, value, true));
    const hash = await hashBytes(pixels);
    if (layer.pixels.some((value, at) => value !== view.getInt16(at * 2, true))) {
      throw Error('The layer pixels changed. Try the mask action again.');
    }
    return JSON.stringify([env.spriteToken, layer.id, width, height, hash]);
  };
  const encodeMask = value => {
    const packed = new Uint8Array(Math.ceil(count / 8));
    value.forEach((bit, pixel) => { if (bit) packed[pixel >> 3] |= 1 << (pixel & 7); });
    let text = '';
    for (let start = 0; start < packed.length; start += 16000) text += String.fromCharCode(...packed.subarray(start, start + 16000));
    return btoa(text);
  };
  const decodeMask = bits => {
    const packed = atob(bits);
    if (packed.length !== Math.ceil(count / 8)) throw Error('The retained mask dimensions changed.');
    return Uint8Array.from({ length: count }, (_, pixel) => (packed.charCodeAt(pixel >> 3) >> (pixel & 7)) & 1);
  };
  const remapList = q('[data-remap-list]'), maskList = m('[data-mask-list]');
  options(remapList, saved().pairs || []);
  options(maskList, saved().masks || []);
  action(q('[data-save-remap]'), report, async () => {
    const title = name(q('[data-remap-name]')), pairs = currentPairs();
    if (!pairs.some(Boolean)) throw Error('Enter at least one complete pair before saving.');
    const source = paletteKey(), allowTransparency = allow(), sourceHash = await hashBytes(textBytes(source));
    if (!dock.isConnected || paletteKey() !== source) throw Error('The displayed palette changed. Save the set again.');
    options(remapList, retain('pairs', { name: title, pairs, allowTransparency, sourceHash }, 30), title);
    status(report, 'Saved remap set ' + title + ' for this exact palette in the editor.');
  });
  action(q('[data-load-remap]'), report, async () => {
    const item = (saved().pairs || []).find(entry => entry.name === remapList.value);
    if (!item) throw Error('Choose a named remap set first.');
    const current = paletteKey(), hash = await hashBytes(textBytes(current));
    if (!dock.isConnected || current !== paletteKey() || item.sourceHash !== hash) throw Error('The set belongs to a different displayed palette or index map.');
    q('[data-remap-clear]').checked = item.allowTransparency === true;
    q('[data-remap-name]').value = item.name;
    env.setPairs(normalizePairs(item.pairs, allow()));
    status(report, 'Loaded ' + item.name + '. Review its pixel changes before applying.');
  });
  action(q('[data-import-remap]'), report, () => {
    const pairs = parsePairsCsv(q('[data-remap-csv]').value, allow());
    if (!pairs.length) throw Error('Paste at least one old,new pair.');
    env.setPairs(pairs);
    status(report, 'Imported ' + pairs.length + ' pairs into this editor. Review before applying.');
  });
  let review, cleared;
  const diff = q('[data-remap-diff]'), apply = q('[data-apply-remap]');
  const clearUnused = q('[data-clear-unused-pairs]'), restoreUnused = q('[data-restore-unused-pairs]');
  function plan(pairs = currentPairs()) {
    if (!pairs.some(Boolean)) throw Error('Enter at least one complete remap pair.');
    const layer = env.activeLayer();
    const scope = Uint8Array.from({ length: count }, (_, pixel) => env.eligible(pixel) ? 1 : 0);
    const change = reviewedLayerRemap(layer.pixels, pairs, allow(), env.displayIndex, env.storageIndex, pixel => scope[pixel]);
    return { ...change, pairs, allowTransparency: allow(), layer, pixels: Int16Array.from(layer.pixels), scope, palette: paletteKey() };
  }
  function resetReview() {
    review = null; apply.disabled = true; clearUnused.disabled = true; diff.hidden = true;
  }
  function exactReview() {
    const fresh = plan();
    if (!review || fresh.layer !== review.layer || fresh.palette !== review.palette || fresh.allowTransparency !== review.allowTransparency ||
        JSON.stringify(fresh.pairs) !== JSON.stringify(review.pairs) ||
        fresh.pixels.some((value, index) => value !== review.pixels[index] || fresh.scope[index] !== review.scope[index])) {
      throw Error('The layer, palette, selection, or pairs changed. Review the active layer again.');
    }
    return fresh;
  }
  action(q('[data-preview-remap]'), report, () => {
    resetReview();
    const next = plan(), context = diff.getContext('2d');
    diff.width = width; diff.height = height;
    const image = context.createImageData(width, height);
    for (const pixel of next.changed) image.data.set([255, 43, 60, 255], pixel * 4);
    context.putImageData(image, 0, 0);
    review = next; diff.hidden = !next.changed.length; apply.disabled = !next.changed.length;
    clearUnused.disabled = !next.absent.length;
    const unusedPairCount = next.pairs.filter(pair => pair && next.absent.includes(pair[0])).length;
    status(report, next.changed.length + ' changed pixels on ' + next.layer.name + '. ' +
      next.transparentPixels + ' become transparent.' +
      (unusedPairCount ? ' ' + unusedPairCount + (unusedPairCount === 1 ? ' pair' : ' pairs') +
        ' unused in this selection. Old indexes: ' + next.absent.join(', ') + '.' : ''));
  });
  action(apply, report, () => {
    const fresh = exactReview();
    env.patchLayer({ pixels: fresh.next });
    resetReview();
    status(report, 'Applied ' + fresh.changed.length + ' pixel changes to this editor layer. Undo is available.');
  });
  action(clearUnused, report, () => {
    const fresh = exactReview(), absent = new Set(fresh.absent);
    const next = fresh.pairs.map(pair => pair && absent.has(pair[0]) ? null : pair);
    const removed = fresh.pairs.filter((pair, index) => pair && next[index] === null).length;
    if (!removed) throw Error('No pairs are unused in this reviewed selection.');
    env.setPairs(next);
    cleared = { previous: fresh.pairs, remaining: JSON.stringify(currentPairs()), palette: fresh.palette,
      allowTransparency: fresh.allowTransparency, count: removed };
    restoreUnused.disabled = false;
    resetReview();
    status(report, 'Cleared ' + removed + ' pairs unused in the reviewed active-layer selection. Other pair slots kept their positions.');
  });
  action(restoreUnused, report, () => {
    if (!cleared || cleared.palette !== paletteKey() || cleared.allowTransparency !== allow() ||
        cleared.remaining !== JSON.stringify(currentPairs())) throw Error('The palette or pairs changed after clearing.');
    env.setPairs(cleared.previous);
    status(report, 'Restored ' + cleared.count + ' pairs to their prior slots.');
    cleared = null;
    restoreUnused.disabled = true;
    resetReview();
  });
  action(m('[data-mask-swatches]'), maskReport, () => {
    const layer = env.activeLayer();
    if (!layer.mask) throw Error('The active layer has no mask.');
    const indexes = swatchesInsideMask(env.layers(), width, height, env.paintColors(), env.indexMap(), layer.mask);
    env.selectSwatches(indexes);
    status(maskReport, 'Selected ' + indexes.length + ' visible swatches inside the active mask.');
  });
  action(m('[data-swatches-mask]'), maskReport, () => {
    const layer = env.activeLayer(), indexes = env.selectedSwatches();
    if (!indexes?.some(index => index > 0)) throw Error('Select nonzero swatches in the displayed bank first.');
    const mask = maskFromSwatches(layer.pixels, width, height, indexes, env.indexMap());
    if (!mask.some(Boolean)) throw Error('No active-layer pixels match the selected swatches. Existing mask unchanged.');
    env.patchLayer({ mask });
    status(maskReport, 'Masked ' + mask.reduce((sum, bit) => sum + bit, 0) + ' matching active-layer pixels. Undo is available.');
  });
  action(m('[data-save-mask]'), maskReport, async () => {
    const title = name(m('[data-mask-name]')), layer = env.activeLayer();
    if (!layer.mask) throw Error('The active layer has no mask to name.');
    const bits = encodeMask(layer.mask), binding = await layerKey(layer);
    if (!dock.isConnected || env.activeLayer() !== layer || binding !== await layerKey(layer) || !layer.mask ||
        bits !== encodeMask(layer.mask)) throw Error('The active mask changed. Save it again.');
    options(maskList, retain('masks', { name: title, binding, bits }, 8), title);
    status(maskReport, 'Saved ' + title + ' for these exact sprite and layer pixels.');
  });
  action(m('[data-load-mask]'), maskReport, async () => {
    const item = (saved().masks || []).find(entry => entry.name === maskList.value), layer = env.activeLayer();
    if (!item) throw Error('Choose a named mask first.');
    const binding = await layerKey(layer);
    if (!dock.isConnected || env.activeLayer() !== layer || item.binding !== binding || binding !== await layerKey(layer)) {
      throw Error('This mask belongs to a different sprite, layer, or set of pixels. Exact mapping is required.');
    }
    env.patchLayer({ mask: decodeMask(item.bits) });
    m('[data-mask-name]').value = item.name;
    status(maskReport, 'Loaded ' + item.name + ' into the exact active layer.');
  });
  if (env.portable) {
    const pending = new Map();
    let listening = false;
    function listen(event) {
      const asset = event.data;
      if (asset?.type !== 'paletteCsAsset') return;
      const request = pending.get(asset.requestId);
      if (!request) return;
      pending.delete(asset.requestId);
      void acceptAsset(asset, request);
    }
    async function acceptAsset(asset, request) {
      try {
        if (!dock.isConnected) return;
        if (['export', 'cancelled', 'error'].includes(asset.kind)) {
          status(request.report, asset.status);
          return;
        }
        const current = env.portable();
        if (Object.keys(current).some(key => current[key] !== asset[key]) || request.palette !== paletteKey()) {
          throw Error('The displayed palette changed during load. Load the asset again.');
        }
        if (asset.kind === 'mask') {
          const layer = env.activeLayer();
          if (request.binding !== await layerKey(layer) || !dock.isConnected || env.activeLayer() !== layer ||
              request.mask !== (layer.mask ? encodeMask(layer.mask) : null) || request.palette !== paletteKey()) {
            throw Error('The active layer changed during load. Load the mask again.');
          }
          env.patchLayer({ mask: decodeMask(asset.bits) });
          m('[data-mask-name]').value = asset.name;
        } else if (asset.kind === 'remap') {
          const allowTransparency = asset.allowTransparency === true;
          const pairs = normalizePairs(asset.pairs, allowTransparency);
          q('[data-remap-clear]').checked = allowTransparency;
          q('[data-remap-name]').value = asset.name;
          env.setPairs(pairs);
        }
        status(request.report, 'Loaded ' + asset.name + (asset.kind === 'remap' ? '. Review its pixel changes before applying.' : ' into the exact active layer.'));
      } catch (error) { status(request.report, error.message); }
    }
    async function requestAsset(kind, exporting, readout) {
      env.portable();
      const palette = paletteKey(), requestId = crypto.randomUUID(), isMask = kind === 'Mask';
      const detail = { requestId };
      let binding = null, mask = null;
      if (isMask) {
        const layer = env.activeLayer();
        binding = await layerKey(layer);
        if (!dock.isConnected || env.activeLayer() !== layer || paletteKey() !== palette) {
          throw Error('The active layer changed. Try the asset action again.');
        }
        detail.layerId = layer.id;
        detail.layerPlaneHash = JSON.parse(binding).at(-1);
        mask = layer.mask ? encodeMask(layer.mask) : null;
        if (exporting) {
          if (mask === null) throw Error('The active layer has no mask to export.');
          detail.name = name(m('[data-mask-name]'));
          detail.bits = mask;
        }
      } else if (exporting) {
        detail.name = name(q('[data-remap-name]'));
        detail.pairs = currentPairs();
        detail.allowTransparency = allow();
      }
      if (!listening) {
        window.addEventListener('message', listen);
        new MutationObserver((_, observer) => {
          if (dock.isConnected) return;
          window.removeEventListener('message', listen);
          observer.disconnect();
        }).observe(document.body, { childList: true, subtree: true });
        listening = true;
      }
      pending.clear();
      pending.set(requestId, { report: readout, palette, binding, mask });
      try {
        env.portable('spriteCs' + (exporting ? 'Export' : 'Import') + kind, detail);
        status(readout, exporting ? 'Choose where to export the asset…' : 'Choose a portable asset to load…');
      } catch (error) {
        pending.delete(requestId);
        throw error;
      }
    }
    for (const [box, readout, kind, label] of [[remapBox, report, 'Remap', 'remap set'], [maskBox, maskReport, 'Mask', 'mask']]) {
      const controls = document.createElement('div');
      for (const [exporting, verb] of [[true, 'Export'], [false, 'Load portable']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = verb + ' ' + label + '…';
        controls.append(button);
        action(button, readout, () => requestAsset(kind, exporting, readout));
      }
      box.append(controls);
    }
  }
  if (env.scopedRemap) {
    const controls = document.createElement('div');
    controls.innerHTML = '<label>Saved sprite scope <select><option value="current">Current saved sprite</option><option value="selected">Chosen sprites</option><option value="animation">AIR action</option><option value="family">All sprites using this palette</option></select></label> <button type="button">Review scoped remap candidate…</button>';
    remapBox.append(controls);
    action(controls.querySelector('button'), report, () => env.scopedRemap(controls.querySelector('select').value, currentPairs(), allow()));
  }
}

function clientScript() {
  return 'const installCsControls=(()=>{' + remap.browserFunctions() + '\n' + masks.browserFunctions() + '\n' +
    reviewedLayerRemap + '\nreturn ' + installCsControls + '})();';
}

module.exports = { clientScript, reviewedLayerRemap };
