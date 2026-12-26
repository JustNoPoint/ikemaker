'use strict';
// palette_source_host.js — IKeMaker palette source preparation host (Node 22, CommonJS).
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Worker, isMainThread, workerData, parentPort } = require('node:worker_threads');

const TAG = 'ikemaker.palette-source-host/1';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---- Worker body (same file, guarded by workerData tag) ----
if (!isMainThread && workerData && workerData.tag === TAG) {
  try {
    const { filename, scratch, options } = workerData;
    const { decodeSource } = require('./palette_source_decode');
    const { decodePng } = require('./palette_index_organizer_model');
    const { thumbnail, encodeRgbaPng } = require('./palette_collective_model');
    const decoded = decodeSource(filename, scratch, options); // synchronous
    const rows = decoded.rows.map((row) => {
      const bytes = fs.readFileSync(row.filename);
      const full = decodePng(bytes, { maximumFileBytes: 33554432, maximumPixels: 256000000, maximumDimension: 8192 });
      const thumb = thumbnail(full, 256);
      const png = encodeRgbaPng(thumb.width, thumb.height, Buffer.from(thumb.rgba));
      return { ...row, byteHash: sha256(bytes), preview: 'data:image/png;base64,' + Buffer.from(png).toString('base64') };
    });
    parentPort.postMessage({ ok: true, source: decoded.source, sourceHash: decoded.sourceHash, rows, warnings: decoded.warnings || [] });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: String((err && err.message) || err) });
  }
}

function runWorker(filename, scratch, options, timeoutMs) {
  const worker = new Worker(__filename, { workerData: { tag: TAG, filename, scratch, options } });
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.removeAllListeners();
      worker.terminate().catch(() => {});
      fn(arg);
    };
    const timer = setTimeout(() => finish(reject, new Error('palette source decode timed out')), timeoutMs);
    worker.once('message', (msg) => (msg && msg.ok ? finish(resolve, msg) : finish(reject, new Error((msg && msg.error) || 'worker failed'))));
    worker.once('error', (err) => finish(reject, err));
    worker.once('exit', (code) => finish(reject, new Error(`palette source worker exited early (code ${code})`)));
  });
}

async function verifyFile(file, expectedHash, within) {
  const st = await fsp.lstat(file); // lstat: never follow symlinks
  if (st.isSymbolicLink() || !st.isFile()) throw new Error(`unsafe source file: ${file}`);
  if (within) {
    const rel = path.relative(within, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`derived file outside scratch: ${file}`);
  }
  if (sha256(await fsp.readFile(file)) !== expectedHash) throw new Error(`hash mismatch: ${file}`);
}

async function prepareSource(filename, storageRoot, options = {}) {
  const sourcePath = path.resolve(filename);
  const root = path.resolve(storageRoot);
  await fsp.mkdir(root, { recursive: true });
  const scratch = await fsp.mkdtemp(path.join(root, 'palette-source-'));
  const original = await fsp.lstat(scratch,{bigint:true});
  async function checkScratch(){
    const st=await fsp.lstat(scratch,{bigint:true});
    if(!st.isDirectory() || st.ino!==original.ino || st.dev!==original.dev) throw new Error('Import folder changed. Reopen the source.');
  }
  let result;
  try {
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 120000;
    result = await runWorker(sourcePath, scratch, options, timeoutMs);
    for (const row of result.rows) {
      const rel = path.relative(scratch, row.filename);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('decoder produced a path outside scratch');
    }
  } catch (err) {
    await checkScratch();
    await fsp.rm(scratch, { recursive: true, force: true });
    throw err;
  }

  const rows = result.rows;
  const { createSourceSelection } = require('./palette_source_selection');
  const selection = createSourceSelection();
  selection.initial(rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  let state = 'open'; // open | busy | committed | discarded

  const model = {
    file: path.basename(result.source),
    warnings: result.warnings,
    rows: rows.map(({ id, kind, visible, name, ordinal, colors, width, height, delayMs, preview }) =>
      ({ id, kind, visible, name, ordinal, colors, width, height, delayMs, preview })),
  };

  async function commit(request = {}, adoption) {
    if (state === 'committed') throw new Error('source already committed');
    if (state === 'discarded') throw new Error('source already discarded');
    if (state === 'busy') throw new Error('commit already in progress');
    const mode = request.mode;
    if (mode !== 'merged' && mode !== 'layers' && mode !== 'frames') throw new Error(`invalid selection mode: ${mode}`);
    const submitted = mode === 'merged' && request.ids == null ? [] : request.ids;
    const ids = Array.isArray(submitted) ? submitted.slice() : null;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) {
      throw new Error('malformed selection ids');
    }
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) throw new Error(`selection id not from this document: ${id}`);
      // merged carries retained SPLIT layer ids for future editing: they must be layers too.
      const want = mode === 'frames' ? 'frame' : 'layer';
      if (row.kind !== want) throw new Error(`selection id ${id} is not a ${want}`);
    }
    if (mode !== 'merged' && ids.length === 0) throw new Error('empty selection');
    state = 'busy';
    try {
      const { items } = selection.select(rows, mode, ids); // source order; merged ignores ids
      if (!Array.isArray(items) || items.length === 0) throw new Error('empty selection');
      // Preflight: rehash original + every selected derived PNG before any deletion.
      await checkScratch();
      await verifyFile(result.source, result.sourceHash);
      for (const row of items) await verifyFile(row.filename, row.byteHash, scratch);
      const keep = new Set(items.map((r) => r.id));
      const paths = items.map((r) => r.filename);
      const receipt = {
        source: result.source,
        sourceHash: result.sourceHash,
        mode,
        ids: [...ids],
        selected: items.map(({ id, ordinal, kind, name, filename, byteHash, delayMs }) =>
          ({ id, ordinal, kind, name, filename, byteHash, delayMs })),
      };
      await checkScratch();
      for (const row of rows) {
        if (!keep.has(row.id)) await fsp.rm(row.filename, { force: true }).catch(() => {});
      }
      adoption?.register({paths,receipt}, checkScratch);
      state = 'committed';
      return { paths, receipt };
    } catch (err) {
      state = 'open';
      throw err;
    }
  }

  async function discard() {
    if (state === 'committed' || state === 'discarded') return; // never delete after success; idempotent
    if (state === 'busy') throw new Error('commit in progress');
    state = 'discarded';
    await checkScratch();
    await fsp.rm(scratch, { recursive: true, force: true });
  }

  return { model, commit, discard };
}

if (isMainThread || !workerData || workerData.tag !== TAG) module.exports = { prepareSource };
