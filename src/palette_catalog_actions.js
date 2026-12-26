'use strict';
const wb = require('./palette_workshop_browser');

const okAssert = (fn) => {
  if (typeof fn !== 'function') throw new Error('assertCurrent required');
  const v = fn();
  if (v === false || typeof v?.then === 'function') throw new Error('stale or async assertCurrent');
};
const identity = (row, rq) => !!row && row.stableId === rq.stableId &&
  rq.previousName === (row.comment || row.name || '');
const unique = (rows, row) => !!row &&
  rows.filter(r => r.group === row.group && r.number === row.number).length === 1;

async function runCatalogAction(filename, request, hooks) {
  const h = hooks || {};
  if (typeof filename !== 'string' || !filename || !request || typeof request !== 'object' || Array.isArray(request)) throw new Error('invalid input');
  okAssert(h.assertCurrent);
  const model = wb.modelFor(filename);
  if (!model || (model.metadataError && request.type==='savePaletteMetadata')) throw new Error('metadata unavailable');
  const verify = (m) => {
    if (request.expectedHash !== m.sourceHash || request.revision !== m.sessionRevision) throw new Error('The archive or selection changed. Reopen Palette Browser.');
  };
  verify(model);

  if (request.type === 'catalogDropFiles') {
    if(![request.group,request.beforeNumber].every(n=>Number.isInteger(n)&&n>=0&&n<=65535))
      throw Error('Use a whole palette group and starting index from 0 to 65535.');
    const check=async()=>{
      if(await h.checkReview()===false)throw Error('Finish the current edit before staging palettes.');
      okAssert(h.assertCurrent);
      verify(wb.modelFor(filename));
    };
    await check();
    const staged=await wb.stageCatalogDrop(filename,request,{beforeStage:check});
    return staged?'Reviewed palettes staged. The SFF is unchanged.':'No palettes staged.';
  }

  if (request.type === 'focusTool') {
    if (Object.keys(request).some(k => !['type', 'expectedHash', 'revision', 'focus', 'tool'].includes(k))) throw new Error('unexpected focusTool input');
    if (typeof h.focus !== 'function') throw new Error('missing focus hook');
    const live = request.focus === 'live-edit' && request.tool === '';
    const remap = request.focus === 'remap' && request.tool === 'palette-numbering';
    if (!live && !remap) throw new Error('invalid focus target');
    const res = await h.focus(filename, { focus: request.focus, tool: request.tool });
    return typeof res === 'string' && res ? res : 'focused';
  }

  if (request.type === 'savePaletteMetadata') {
    if (Object.keys(request).some(k => !['type', 'expectedHash', 'revision', 'physicalIndex', 'stableId', 'previousName', 'value'].includes(k))) throw new Error('unexpected save input');
    if (typeof h.checkReview !== 'function') throw new Error('missing checkReview hook');
    const idx = request.physicalIndex;
    if (!Number.isInteger(idx) || idx < 0) throw new Error('invalid physicalIndex');
    if (typeof request.value !== 'string' || request.value.length > 256) throw new Error('invalid value');
    const rows = Array.isArray(model.palettes) ? model.palettes : [];
    const sel = model.selection && model.selection.palette;
    if (!sel || sel.physicalIndex !== idx) throw new Error('physicalIndex not selected');
    const row = rows.find(r => r.physicalIndex === idx);
    if (!identity(row, request) || !unique(rows, row)) throw new Error('The palette name changed or its ID is ambiguous. Refresh and check the selected row.');
    if(await h.checkReview()===false)throw Error('Finish the current edit before saving this name.');
    okAssert(h.assertCurrent);
    const latest = wb.modelFor(filename);
    if (!latest || latest.metadataError) throw new Error('metadata unavailable after review');
    verify(latest);
    const aRows = Array.isArray(latest.palettes) ? latest.palettes : [];
    const aSel = latest.selection && latest.selection.palette;
    const aRow = aRows.find(r => r.physicalIndex === idx);
    if (!aSel || aSel.physicalIndex !== idx || !identity(aRow, request) || !unique(aRows, aRow)) throw new Error('identity changed after review');
    const res = wb.savePaletteMetadata(filename, idx, request.value);
    return typeof res === 'string' && res ? res : 'Palette comment saved to project metadata.';
  }

  throw new Error('unknown action');
}

module.exports = { runCatalogAction };
