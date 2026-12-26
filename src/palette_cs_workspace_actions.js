'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const { captureTemplateExportDestinations, writeExclusiveTemplateExport } = require('./palette_template_export_writer');
const { spriteIndexPlane, resolvedSprite, paletteRgba, rgbaPng } = require('./sff_reader');
const { rewriteArchiveRows } = require('./sff_direct_delete');
const { encodeIndexedPng } = require('./palette_indexed_png');
const { auditUsedColorsAsync } = require('./palette_used_color_scope');
const { namedRemapSet, parseRemapSet, normalizePairs, remapPlane } = require('./palette_cs_remap_set');
const { namedMask, parseMask } = require('./palette_cs_mask');

const actions = new Set(['spriteCsScopedRemap', 'spriteCsExportRemap', 'spriteCsImportRemap',
  'spriteCsExportMask', 'spriteCsImportMask']);
const isCsWorkspaceAction = action => actions.has(action);
const escape = value => String(value).replace(/[&<>"']/g, match =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[match]));
const hashColors = colors => hash(Buffer.from(colors.flat()));
const MAX_SIDECAR_BYTES = 710 * 1024;

function data(archive, offset, length) {
  if (!length) return null;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset + length > archive.buffer.length) {
    throw Error('An archive entry refers to data outside its file.');
  }
  return archive.buffer.subarray(offset, offset + length);
}

function thumbnail(plane, indices, colors) {
  const ratio = Math.min(1, 96 / Math.max(plane.width, plane.height));
  const width = Math.max(1, Math.round(plane.width * ratio)), height = Math.max(1, Math.round(plane.height * ratio));
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; ++y) for (let x = 0; x < width; ++x) {
    const source = Math.floor(y * plane.height / height) * plane.width + Math.floor(x * plane.width / width);
    pixels.set(indices[source] ? colors[indices[source]] : [0, 0, 0, 0], (y * width + x) * 4);
  }
  return 'data:image/png;base64,' + rgbaPng(width, height, pixels).toString('base64');
}

async function reviewScopedRemap(context, scope, pairs, allowTransparency = false, options = {}) {
  const { archive, scopePalette } = context;
  if (archive?.header.version?.[0] !== 2 || archive.header.legacy || ![0, 1].includes(archive.header.version?.[2])) {
    throw Error('A scoped candidate requires SFF v2.0 or v2.1.');
  }
  pairs = normalizePairs(pairs, allowTransparency);
  if (!pairs.some(Boolean)) throw Error('Enter at least one complete remap pair.');
  const audit = await auditUsedColorsAsync({ archive, palette: scopePalette, scope }, options);
  if (options.signal?.aborted || audit.cancelled) return null;
  if (!audit.complete || !audit.auditedSprites) throw Error('Resolve all missing or undecodable scope evidence before building a scoped candidate.');
  const memberIndexes = new Set(audit.auditMembership.map(row => row[0]));
  const changes = new Map(), unused = new Set(pairs.filter(Boolean).map(pair => pair[0]));
  const colors = paletteRgba(archive, scopePalette.physicalIndex), rows = [];
  for (const [physicalIndex, , ownerIndex] of audit.auditMembership) {
    if (rows.length % 16 === 0) {
      await new Promise(resolve => setImmediate(resolve));
      if (options.signal?.aborted) return null;
    }
    let entry = changes.get(ownerIndex);
    if (!entry) {
      const source = archive.sprites[ownerIndex], plane = spriteIndexPlane(archive, source);
      const result = remapPlane(plane.indices, pairs, allowTransparency);
      const hole = new Set(result.unusedOldIndexes);
      for (const old of unused) if (!hole.has(old)) unused.delete(old);
      entry = { plane, result };
      changes.set(ownerIndex, entry);
    }
    const { group, number } = archive.sprites[physicalIndex];
    rows.push({ physicalIndex, group, number, ownerIndex,
      changed: entry.result.changedPixels, transparent: entry.result.transparentPixels });
  }
  const revised = new Set(rows.filter(row => row.changed).map(row => row.ownerIndex));
  if (!revised.size) throw Error('No indexed pixels in this scope change with the supplied pairs.');
  for (const sprite of archive.sprites) {
    const owner = resolvedSprite(archive, sprite);
    if (revised.has(owner.index) && !memberIndexes.has(sprite.index)) {
      throw Error('Image data owner #' + owner.index + ' also serves sprite ' + sprite.group + ',' + sprite.number +
        ' outside this exact palette scope. Include the full linked image cluster or detach it in Creator.');
    }
  }
  const revisedRows = rows.filter(row => row.changed);
  return { archive, audit, revised, changes, rows: revisedRows, excluded: audit.excluded, unusedOldIndexes: [...unused].sort((a, b) => a - b),
    preview(index) {
      const row = revisedRows[index], change = row && changes.get(row.ownerIndex);
      if (!change) throw Error('That reviewed sprite is unavailable.');
      return { before: thumbnail(change.plane, change.plane.indices, colors),
        after: thumbnail(change.plane, change.result.indices, colors), row };
    } };
}

function outputFormat(archive, sprite) {
  return archive.header.version[2] === 1 && sprite.format === 10 ? 10 : 0;
}

function materializeScopedRemap(review) {
  const { archive, changes, revised } = review;
  const sprites = archive.sprites.map(sprite => {
    const entry = revised.has(sprite.index) ? changes.get(sprite.index) : null;
    if (!entry) return { ...sprite, data: data(archive, sprite.dataOffset, sprite.dataSize) };
    const format = outputFormat(archive, sprite);
    let payload = entry.result.indices;
    if (format === 10) {
      const prefix = Buffer.alloc(4);
      prefix.writeUInt32LE(payload.length);
      payload = Buffer.concat([prefix, encodeIndexedPng(entry.plane, payload, paletteRgba(archive, sprite.paletteIndex))]);
    }
    return { ...sprite, format, colorDepth: 8, data: payload, dataSize: payload.length };
  });
  const palettes = archive.palettes.map(row => ({ ...row,
    data: data(archive, archive.header.literalDataOffset + row.dataOffset, row.dataSize) }));
  const result = rewriteArchiveRows(archive, sprites, palettes);
  if (result.archive.header.version.join('.') !== archive.header.version.join('.') ||
      result.archive.sprites.length !== archive.sprites.length || result.archive.palettes.length !== archive.palettes.length) {
    throw Error('The reopened candidate changed archive version or inventory.');
  }
  const formats = [];
  for (const source of archive.sprites) {
    const actual = result.archive.sprites[source.index];
    const planned = sprites[source.index];
    if (['group', 'number', 'width', 'height', 'axisX', 'axisY', 'link', 'paletteIndex', 'flags'].some(key => actual[key] !== source[key]) ||
        actual.format !== planned.format || actual.colorDepth !== planned.colorDepth || actual.dataSize !== planned.dataSize) {
      throw Error('The reopened candidate changed a stored sprite header outside the review.');
    }
    if (!revised.has(source.index) && source.dataSize &&
        !data(archive, source.dataOffset, source.dataSize).equals(data(result.archive, actual.dataOffset, actual.dataSize))) {
      throw Error('The reopened candidate changed an unaffected sprite payload.');
    }
    if (revised.has(source.index) && ['format', 'colorDepth', 'dataSize'].some(key => actual[key] !== source[key])) {
      formats.push({ physicalIndex: source.index, formatBefore: source.format, formatAfter: actual.format,
        depthBefore: source.colorDepth, depthAfter: actual.colorDepth, bytesBefore: source.dataSize, bytesAfter: actual.dataSize });
    }
  }
  for (const row of review.rows) {
    const actual = spriteIndexPlane(result.archive, result.archive.sprites[row.physicalIndex]);
    if (!actual.indices.equals(changes.get(row.ownerIndex).result.indices)) throw Error('Reopened candidate pixels differ from review.');
  }
  for (const row of palettes) {
    const out = result.archive.palettes[row.index];
    const same = ['group', 'number', 'colors', 'link', 'dataSize'].every(key => row[key] === out[key]);
    if (!same || row.data && !row.data.equals(data(result.archive, result.archive.header.literalDataOffset + out.dataOffset, out.dataSize))) {
      throw Error('Reopened candidate changed a palette table or link.');
    }
  }
  return { buffer: result.buffer, formats, sourceBytes: archive.buffer.length, resultBytes: result.buffer.length };
}
const buildScopedRemap = review => materializeScopedRemap(review).buffer;

function exactBasis(context, message) {
  const { session, archive, scopePalette } = context;
  const selected = session.selection.sprite;
  const sprite = archive.sprites[selected?.physicalIndex];
  if (!sprite || sprite.group !== selected.group || sprite.number !== selected.number ||
      session.stale || session.preview?.dirty || session.target?.byteHash !== message.expectedHash ||
      hash(archive.buffer) !== message.expectedHash || session.revision !== message.revision ||
      !scopePalette || typeof message.pixelToken !== 'string' || typeof context.pixelToken !== 'function' ||
      context.pixelToken(sprite) !== message.pixelToken) {
    throw Error('The saved sprite, palette, or archive changed. Refresh the editor and review again.');
  }
  return { sprite, colors: paletteRgba(archive, scopePalette.physicalIndex), plane: spriteIndexPlane(archive, sprite) };
}

function readSidecar(filename) {
  const stat = fs.lstatSync(filename);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SIDECAR_BYTES) throw Error('Choose a regular bounded CS sidecar.');
  const contents = fs.readFileSync(filename);
  if (contents.length !== stat.size) throw Error('The sidecar changed during read.');
  return contents;
}

function packMask(mask) {
  const packed = Buffer.alloc(Math.ceil(mask.length / 8));
  mask.forEach((value, at) => { if (value) packed[at >> 3] |= 1 << (at & 7); });
  return packed.toString('base64');
}

function unpackMask(encoded, length) {
  if (typeof encoded !== 'string' || encoded.length > MAX_SIDECAR_BYTES) throw Error('Invalid packed mask.');
  const packed = Buffer.from(encoded, 'base64');
  if (packed.toString('base64') !== encoded || packed.length !== Math.ceil(length / 8) ||
      length % 8 && packed.at(-1) >> (length % 8)) throw Error('Invalid packed mask.');
  return Uint8Array.from({ length }, (_, at) => (packed[at >> 3] >> (at & 7)) & 1);
}

async function handleCsWorkspaceAction(deps) {
  const { vscode, state, message, readContext, resolveScope } = deps;
  const action = message.action;
  if (!isCsWorkspaceAction(action)) return false;
  const fresh = () => {
    if (vscode.workspace.isTrusted !== true) throw Error('Use a trusted local workspace for CS candidate and asset files.');
    if (state.closed || state.disposed) throw Error('The sprite editor was closed.');
    const context = readContext();
    return { context, ...exactBasis(context, message) };
  };
  const reply = body => state.post({ type: 'paletteCsAsset', requestId: message.requestId,
    pixelToken: message.pixelToken, expectedHash: message.expectedHash, revision: message.revision, ...body });
  if (action === 'spriteCsScopedRemap') {
    const initial = fresh();
    const selection = await resolveScope(initial.context, message.scope);
    if (!selection) return true;
    selection.recheck();
    const { context } = fresh();
    const runReview = async (progress, token) => {
      const abort = new AbortController();
      if (token?.isCancellationRequested) abort.abort();
      const cancel = token?.onCancellationRequested(() => abort.abort());
      try {
        const review = await reviewScopedRemap(context, selection.scope, message.pairs, message.allowTransparency,
          { signal: abort.signal, onProgress: ({ processedSprites, totalSprites }) =>
            progress?.report({ message: processedSprites + ' of ' + totalSprites + ' sprite rows checked' }) });
        if (!review || abort.signal.aborted) return null;
        progress?.report({ message: 'Preparing and verifying exact candidate bytes' });
        return { review, candidate: materializeScopedRemap(review) };
      } finally { cancel?.dispose(); }
    };
    const prepared = typeof vscode.window.withProgress === 'function'
      ? await vscode.window.withProgress({ title: 'Reviewing scoped sprite remap',
        location: vscode.ProgressLocation?.Notification ?? 15, cancellable: true }, runReview)
      : await runReview();
    if (!prepared) return true;
    selection.recheck();
    fresh();
    openReview(vscode, prepared.review, prepared.candidate, initial.sprite, async filename => {
      selection.recheck();
      fresh();
      return writeNew(filename, prepared.candidate.buffer, state.filename, '.sff');
    });
    return true;
  }
  if (typeof message.requestId !== 'string' || !/^[a-z0-9-]{1,100}$/i.test(message.requestId)) throw Error('Invalid CS asset request.');
  try {
    await handleAsset({ vscode, state, message, action, fresh, reply });
  } catch (error) { reply({ kind: 'error', status: error.message }); }
  return true;
}

async function handleAsset({ vscode, state, message, action, fresh, reply }) {
  const initial = fresh();
  const mask = action.endsWith('Mask'), suffix = mask ? '.ikmask.json' : '.ikremap.json';
  const binding = mask ? { archiveHash: message.expectedHash,
    sprite: { physicalIndex: initial.sprite.index, group: initial.sprite.group, number: initial.sprite.number },
    dataOwnerPhysicalIndex: initial.plane.sourcePhysicalIndex, width: initial.plane.width, height: initial.plane.height,
    indexPlaneHash: hash(initial.plane.indices), layerId: message.layerId, layerPlaneHash: message.layerPlaneHash } : null;
  const sourcePaletteHash = hashColors(initial.colors);
  if (action.startsWith('spriteCsExport')) {
    const asset = mask ? namedMask({ name: message.name, binding,
      mask: unpackMask(message.bits, initial.plane.indices.length) }) : namedRemapSet({
      name: message.name, sourcePaletteHash, pairs: message.pairs, allowTransparency: message.allowTransparency
    });
    const safeName = asset.name.replace(/[^a-z0-9_. -]/gi, '_').replace(/[. ]+$/g, '') || 'palette-cs';
    const target = await vscode.window.showSaveDialog({ title: 'Export named CS asset', saveLabel: 'Export CS Asset',
      defaultUri: vscode.Uri.file(path.join(path.dirname(state.filename), safeName + suffix)), filters: { 'CS JSON sidecar': ['json'] } });
    if (!target) return reply({ kind: 'cancelled', status: 'Asset export cancelled.' });
    fresh();
    writeNew(target, Buffer.from(JSON.stringify(asset, null, 2) + '\n'), state.filename, suffix);
    reply({ status: 'Exported ' + asset.name + '.', kind: 'export' });
  } else {
    const picked = await vscode.window.showOpenDialog({ title: 'Load an exact CS asset', canSelectMany: false, filters: { 'CS JSON sidecar': ['json'] } });
    const target = picked?.[0];
    if (!target) return reply({ kind: 'cancelled', status: 'Asset load cancelled.' });
    if (target.scheme !== 'file' || !target.fsPath.toLowerCase().endsWith(suffix)) throw Error('Choose a local ' + suffix + ' file.');
    fresh();
    const bytes = readSidecar(target.fsPath);
    if (mask) {
      const loaded = parseMask(bytes, binding);
      reply({ kind: 'mask', name: loaded.name, bits: packMask(loaded.mask), layerId: binding.layerId, layerPlaneHash: binding.layerPlaneHash });
    } else {
      const loaded = parseRemapSet(bytes);
      if (loaded.sourcePaletteHash !== sourcePaletteHash) throw Error('The sidecar was reviewed against a different saved palette table.');
      reply({ kind: 'remap', name: loaded.name, pairs: loaded.pairs, allowTransparency: loaded.allowTransparency });
    }
  }
}

function writeNew(target, bytes, activeFile, suffix) {
  if (target.scheme !== 'file' || !target.fsPath.toLowerCase().endsWith(suffix)) throw Error('Choose a local ' + suffix + ' destination.');
  const filename = path.resolve(target.fsPath);
  const source = path.resolve(activeFile);
  if (filename.toLowerCase() === source.toLowerCase() || fs.existsSync(filename)) throw Error('Choose a new file. Existing files are kept.');
  const writes = [[filename, bytes]], destinations = captureTemplateExportDestinations(fs, writes);
  return writeExclusiveTemplateExport(fs, writes, destinations)[0];
}

function openReview(vscode, review, candidate, startingSprite, write) {
  const panel = vscode.window.createWebviewPanel('ikemen.paletteCsReview', 'Scoped Remap Review', vscode.ViewColumn.Active, { enableScripts: true });
  const list = review.rows.map((row, index) => '<option value="' + index + '">' + row.group + ',' + row.number +
    ' (#' + row.physicalIndex + ') · ' + row.changed + ' changed · ' + row.transparent + ' to index 0</option>').join('');
  const first = review.preview(0);
  const { protect } = require('./webview_policy');
  const excluded = Object.entries(review.excluded).filter(([, count]) => count).map(([kind, count]) => kind + ': ' + count);
  const formats = candidate.formats.map(row => '<li>Image owner #' + row.physicalIndex + ' · format ' + row.formatBefore + ' → ' +
    row.formatAfter + ' · depth ' + row.depthBefore + ' → ' + row.depthAfter + ' · ' + row.bytesBefore + ' → ' + row.bytesAfter + ' bytes</li>').join('');
  panel.webview.html = protect('<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:var(--vscode-font-family);padding:16px}img{width:192px;height:192px;object-fit:contain;image-rendering:pixelated;background:#8884}figure{display:inline-block;margin:12px}button,select{margin:8px}</style></head><body>' +
    '<h1>Scoped Remap Review</h1><p>' + review.rows.length + ' changed saved sprites in the reviewed ' + escape(review.audit.kind) +
    ' scope. This review uses saved sprite pixels from the SFF.</p><p>Keep sprite ' + startingSprite.group + ',' + startingSprite.number +
    ' (physical #' + startingSprite.index + ') selected until you save the candidate. If the Workshop selection changes, start a new review.</p>' +
    (review.unusedOldIndexes.length ? '<p>Old indexes absent from the audited scope: ' + review.unusedOldIndexes.join(', ') + '</p>' : '') +
    (excluded.length ? '<p>Excluded from scope: ' + escape(excluded.join(', ')) + '.</p>' : '') +
    '<label>Compare affected sprite <select id="rows">' + list + '</select></label><div><figure><img id="before" src="' + first.before +
    '" alt="Before remap"><figcaption>Before</figcaption></figure><figure><img id="after" src="' + first.after +
    '" alt="After remap"><figcaption>After</figcaption></figure></div><p>The new SFF keeps all stored palettes and replaces the reviewed image planes. ' +
    'Alternate palettes and external ACTs display the destination index’s color.</p><p>Archive bytes ' +
    candidate.sourceBytes + ' → ' + candidate.resultBytes + '.</p>' +
    (formats ? '<details><summary>Image format and storage changes</summary><ul>' + formats + '</ul></details>' : '') +
    '<button id="build">Save separate verified candidate…</button><button id="open" hidden>Open candidate</button><p id="status" role="status"></p>' +
    '<script>const api=acquireVsCodeApi(),rows=document.getElementById("rows"),button=document.getElementById("build"),open=document.getElementById("open");rows.onchange=()=>api.postMessage({type:"preview",index:Number(rows.value)});button.onclick=()=>{button.disabled=true;api.postMessage({type:"build"})};open.onclick=()=>api.postMessage({type:"open"});addEventListener("message",event=>{const m=event.data;if(m.type==="preview"&&Number(rows.value)===m.index){document.getElementById("before").src=m.before;document.getElementById("after").src=m.after;}if(m.type==="status"){button.disabled=m.done===true;open.hidden=m.done!==true;document.getElementById("status").textContent=m.text;}});</script></body></html>');
  let busy = false, disposed = false, written;
  panel.onDidDispose(() => { disposed = true; });
  panel.webview.onDidReceiveMessage(async message => {
    try {
      if (message.type === 'preview') {
        const preview = review.preview(message.index);
        await panel.webview.postMessage({ type: 'preview', index: message.index, ...preview });
      } else if (message.type === 'open' && written) {
        const file = fs.lstatSync(written.filename);
        if (!file.isFile() || file.size !== written.byteLength || hash(fs.readFileSync(written.filename)) !== written.byteHash) {
          throw Error('The saved candidate changed. Review it again before opening.');
        }
        await vscode.commands.executeCommand('sff.openViewer', vscode.Uri.file(written.filename));
      } else if (message.type === 'build' && !busy && !written) {
        busy = true;
        try {
          const target = await vscode.window.showSaveDialog({ title: 'Save separate remapped SFF candidate',
            defaultUri: vscode.Uri.file(review.archive.filename.replace(/\.sff$/i, '') + '.cs-review.sff'), filters: { 'SFF archive': ['sff'] } });
          if (target && !disposed) {
            written = await write(target);
            await panel.webview.postMessage({ type: 'status', done: true, text: 'Verified candidate saved at ' + target.fsPath });
          } else if (!disposed) await panel.webview.postMessage({ type: 'status', text: 'Candidate save cancelled.' });
        } finally { busy = false; }
      }
    } catch (error) {
      if (!disposed) await panel.webview.postMessage({ type: 'status', text: error.message, done: Boolean(written) });
    }
  });
}

module.exports = { isCsWorkspaceAction, handleCsWorkspaceAction, reviewScopedRemap, buildScopedRemap };
