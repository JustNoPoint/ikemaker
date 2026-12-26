'use strict';

// Explorer files dropped on a webview. VS Code 1.151.1 (Electron 43) hands a webview
// the file contents, never a path: File.path no longer exists there. Paths, when a
// drag does carry them, keep using the existing path-based intake.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_LIMITS, detectedHeaderFormat } = require('./desktop_drop_intake_contract');

const RULES = Object.freeze({
  sff: Object.freeze({ format: 'png', types: ['image/png'], maxItems: 512, maxFileBytes: 64 * 1024 * 1024, maxAggregateBytes: 128 * 1024 * 1024 }),
  snd: Object.freeze({ format: 'wav', types: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'], maxItems: 512, maxFileBytes: 64 * 1024 * 1024, maxAggregateBytes: 128 * 1024 * 1024 })
});

// Runs in the page. Returns the reader used by that page's drop zones.
//
// VS Code's own webview listeners sit on `window`. An uncancelled file `dragenter`
// makes the workbench set pointer-events:none on the webview, and so does every file
// `dragover` that reaches `window`, cancelled or not. So claim both on `document`,
// for drags made up entirely of this page's file type. Everything else is untouched.
function installExplorerFileDrop(rule, root) {
  const claims = event => {
    const items = event.dataTransfer?.items;
    return Boolean(items?.length) && Array.prototype.every.call(items, item => item.kind === 'file' && rule.types.includes(item.type));
  };
  root.addEventListener('dragenter', event => { if (claims(event)) event.preventDefault(); });
  root.addEventListener('dragover', event => {
    if (!claims(event)) return;
    // A drop zone has already accepted the event; anywhere else shows "no drop".
    if (!event.defaultPrevented) { event.preventDefault(); event.dataTransfer.dropEffect = 'none'; }
    event.stopPropagation();
  });
  const label = rule.format.toUpperCase(), size = bytes => Math.floor(bytes / 1048576) + ' MiB';
  const encode = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read ' + file.name + '. Nothing was added.'));
    reader.onload = () => resolve({ name: file.name, size: file.size, bytes: String(reader.result || '').split(',').pop() || '' });
    reader.readAsDataURL(file);
  });
  return async function readExplorerFiles(transfer) {
    // The file list is only readable during the drop event, so copy it before waiting.
    const files = [...(transfer?.files || [])];
    if (!files.length) throw new Error('This drop contained no files. Nothing was added.');
    if (files.length > rule.maxItems) throw new Error('Drop up to ' + rule.maxItems + ' files at a time. Nothing was added.');
    if (files.some(file => !file.name.toLowerCase().endsWith('.' + rule.format) || !file.size))
      throw new Error('VS Code shared no folder path for this drop, so only ' + label + ' files can be added this way. Use the Add buttons instead. Nothing was added.');
    if (files.some(file => file.size > rule.maxFileBytes) || files.reduce((total, file) => total + file.size, 0) > rule.maxAggregateBytes)
      throw new Error('Dropped files are limited to ' + size(rule.maxFileBytes) + ' each and ' + size(rule.maxAggregateBytes) + ' together. Use the Add buttons instead. Nothing was added.');
    const encoded = [];
    for (const file of files) encoded.push(await encode(file));
    return encoded;
  };
}

// Runs in the page. One look and one rule for every place that takes files: a blue dashed border, solid while a file is
// over it. Drags that start inside this page keep their own meaning.
function fileDropTarget(node, { drop, border = node, tint = true }) {
  // Blue mixed with the theme's text color stays readable on dark, light and high contrast backgrounds.
  const blue = 'color-mix(in srgb,#1f8bff 72%,var(--vscode-foreground,#888))';
  let inside = false, depth = 0;
  addEventListener('dragstart', () => { inside = true; }, true);
  addEventListener('dragend', () => { inside = false; }, true);
  const files = event => !inside && [...(event.dataTransfer?.types || [])].some(type => type === 'Files' || type === 'text/uri-list');
  const show = on => {
    if (border) { border.style.borderColor = blue; border.style.borderStyle = on ? 'solid' : 'dashed'; }
    else { node.style.outline = on ? '3px solid ' + blue : ''; node.style.outlineOffset = on ? '-3px' : ''; }
    if (tint) node.style.backgroundColor = on ? 'color-mix(in srgb,#1f8bff 28%,transparent)' : '';
    node.toggleAttribute('data-file-over', on);
  };
  node.addEventListener('dragenter', event => { if (files(event)) { event.preventDefault(); depth += 1; show(true); } });
  node.addEventListener('dragover', event => { if (files(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  node.addEventListener('dragleave', event => { if (files(event) && (depth = Math.max(0, depth - 1)) === 0) show(false); });
  node.addEventListener('drop', event => { if (!files(event)) return; event.preventDefault(); event.stopPropagation(); depth = 0; show(false); drop(event); });
  if (border) show(false);
  return { blue, idle: () => { if (border) show(false); } };
}

// Runs in the page. Full paths, when a drag carries them.
function droppedPaths(transfer) {
  const uris = String(transfer.getData('text/uri-list') || '').split(/[\r\n]+/).map(value => value.trim()).filter(value => value.startsWith('file:///')).map(value => {
    try { const decoded = decodeURIComponent(value.slice(8)); return /^[A-Za-z]:\//.test(decoded) ? decoded.replace(/\//g, '\\') : ''; } catch { return ''; }
  });
  return [...new Set([...[...transfer.files].map(file => file.path), ...uris].filter(Boolean))];
}

function clientScript(surface) {
  return `(${installExplorerFileDrop.toString()})(${JSON.stringify(RULES[surface])},document)`;
}

function safeName(value, format) {
  const name = typeof value === 'string' ? value : '';
  if (!name || name.length > 200 || /[\0-\x1f<>:"/\\|?*]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
      || path.extname(name).toLowerCase() !== `.${format}`) throw new Error(`A dropped file does not have a usable .${format} name. Nothing was added.`);
  return name;
}

// Checks everything in memory; the first bad file rejects the whole drop.
function admitDroppedFiles(surface, files, inspect = () => {}) {
  const rule = RULES[surface];
  if (!rule) throw new Error('Unknown drop surface.');
  if (!Array.isArray(files) || !files.length || files.length > rule.maxItems) throw new Error(`Drop from 1 through ${rule.maxItems} files. Nothing was added.`);
  let total = 0, pixels = 0;
  const items = files.map(file => {
    const name = safeName(file?.name, rule.format), encoded = typeof file.bytes === 'string' ? file.bytes : '';
    if (encoded.length > Math.ceil(rule.maxFileBytes / 3) * 4) throw new Error(`${name} is larger than a drop allows. Nothing was added.`);
    const bytes = Buffer.from(encoded, 'base64');
    total += bytes.length;
    if (!bytes.length || bytes.length !== file.size) throw new Error(`${name} did not arrive complete. Drop it again. Nothing was added.`);
    if (bytes.length > rule.maxFileBytes || total > rule.maxAggregateBytes) throw new Error('The dropped files are larger than a drop allows. Nothing was added.');
    if (detectedHeaderFormat(bytes.subarray(0, 64)) !== rule.format) throw new Error(`${name} is not a ${rule.format.toUpperCase()} file. Nothing was added.`);
    if (rule.format === 'png') {
      const { pixelCount } = require('./desktop_drop_host_evidence').inspectImageDimensions(name, 'png', { readFileSync: () => bytes });
      pixels += pixelCount;
      if (pixelCount > DEFAULT_LIMITS.maxDecodedPixels || pixels > DEFAULT_LIMITS.maxAggregateDecodedPixels) throw new Error('The dropped images exceed the pixel limit. Nothing was added.');
    }
    inspect(bytes, name);
    return Object.freeze({ name, bytes, hash: crypto.createHash('sha256').update(bytes).digest('hex') });
  });
  return Object.freeze(items);
}

// Short-lived WAV copies for the path-based SND review. The review reads and re-hashes
// them, then keeps its own copy beside the build manifest; dispose removes these.
function stageDroppedWavs(items) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ikemen-snd-drop-')));
  const written = [];
  const dispose = () => {
    // A virus scanner can briefly hold a new file. A leftover TEMP copy must not fail the intake.
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch (_) { /* Left for TEMP cleanup. */ }
  };
  try {
    for (const [index, item] of items.entries()) {
      // One folder per file keeps the original name even when two dropped files share it.
      const filename = path.join(root, String(index), item.name);
      fs.mkdirSync(path.dirname(filename));
      written.push(filename);
      fs.writeFileSync(filename, item.bytes, { flag: 'wx' });
    }
  } catch (error) { dispose(); throw error; }
  return { paths: written.slice(), dispose };
}

module.exports = { RULES, installExplorerFileDrop, fileDropTarget, droppedPaths, clientScript, admitDroppedFiles, stageDroppedWavs };
