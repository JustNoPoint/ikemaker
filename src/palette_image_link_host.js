'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { hash, transactionalWrite } = require('./mutation_safety');
const { parseSffBuffer, paletteRgba, resolvedPalette } = require('./sff_reader');
const { classifySffVersion } = require('./sff_version_profile');
const { LIMITS, readIndexedPng, encodeIndexedPng } = require('./palette_indexed_png');
const { planImageLink, materializeImageLink } = require('./palette_image_link');

const ACTION = 'paletteLinkImage';
const absoluteKey = value => {
  const filename = path.resolve(value);
  return process.platform === 'win32' ? filename.toLowerCase() : filename;
};
const stale = () => new Error('The source, destination or Workshop review changed. Cancel and start a fresh image-link review.');

function stamp(filename) {
  const stat = fs.lstatSync(filename, { bigint: true });
  if (!stat.isFile() || absoluteKey(fs.realpathSync(filename)) !== absoluteKey(filename)) {
    throw new Error('Choose a regular local file without a symbolic link or junction.');
  }
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

function witness(filename, maximumBytes = Infinity) {
  const before = stamp(filename);
  if (fs.statSync(filename).size > maximumBytes) throw new Error('The selected image exceeds the indexed-PNG size limit.');
  const bytes = fs.readFileSync(filename);
  if (before !== stamp(filename)) throw stale();
  return { bytes, file: before, byteHash: hash(bytes) };
}

function captureDestination(archive, version, row, archiveIdentity) {
  const owner = resolvedPalette(archive, row.index);
  const count = row.colors;
  const stored = owner?.colorsRgba?.length ?? ((owner?.dataSize || 0) / 4);
  if (!Number.isInteger(count) || count < 1 || count > 256 || !Number.isInteger(stored) ||
      stored < count || !Number.isInteger(owner?.colors) || owner.colors < count) {
    throw new Error('The palette length could not be verified from its declared entries and stored table.');
  }
  const colors = paletteRgba(archive, row.index).slice(0, count);
  return { version, colors, identity: JSON.stringify([archiveIdentity, row.index, row.group, row.number, owner.index]) };
}

function preview(bytes, plan) {
  const { width, height } = plan.source;
  const scale = Math.min(1, 320 / Math.max(width, height));
  if (scale === 1 && bytes.length <= 512 * 1024) return 'data:image/png;base64,' + bytes.toString('base64');
  const image = readIndexedPng(bytes);
  const thumb = { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
  const indices = Buffer.alloc(thumb.width * thumb.height);
  for (let y = 0; y < thumb.height; y++) {
    for (let x = 0; x < thumb.width; x++) {
      indices[y * thumb.width + x] = image.indices[Math.floor(y * height / thumb.height) * width + Math.floor(x * width / thumb.width)];
    }
  }
  return 'data:image/png;base64,' + encodeIndexedPng(thumb, indices, image.colors,
    { bitDepth: image.bitDepth, paletteCount: image.entries }).toString('base64');
}

function checkOutput(uri) {
  if (uri?.scheme !== 'file' || !path.isAbsolute(uri.fsPath || '') || !/\.png$/i.test(uri.fsPath)) {
    throw new Error('Choose a new local PNG filename.');
  }
  const filename = path.resolve(uri.fsPath), folder = path.dirname(filename);
  if (!fs.statSync(folder).isDirectory() || absoluteKey(fs.realpathSync(folder)) !== absoluteKey(folder)) {
    throw new Error('Choose an existing local directory without a symbolic link or junction.');
  }
  try { fs.lstatSync(filename); } catch (error) {
    if (error.code === 'ENOENT') return filename;
    throw error;
  }
  throw new Error('Choose a new PNG filename. The existing file was preserved.');
}

function createImageLinkHost({ vscode, filename, isCurrent, ownerPaths, post, lockedIndexes = () => [] }) {
  let active = null, bankRevision = 0, bankRenderer = '';
  const bankCurrent = bank => bank.revision === bankRevision && bank.renderer === bankRenderer;

  function checkCurrent() {
    if (!isCurrent() || vscode.workspace.isTrusted === false) throw new Error('Focus this trusted, exact Palette Workshop again.');
  }

  function archiveWitness({ open = false } = {}) {
    checkCurrent();
    const owners = ownerPaths().map(owner => path.resolve(owner)).sort();
    const inputs = new Set([filename, ...owners].map(absoluteKey));
    if (vscode.workspace.textDocuments?.some(document => document?.isDirty && !document.isClosed &&
        inputs.has(absoluteKey(document.uri?.fsPath || document.fileName || '.')))) {
      throw new Error('Save or revert the bound Character DEF or SFF before linking an image.');
    }
    const archiveFile = witness(filename);
    const ownerEvidence = owners.map(owner => {
      const current = witness(owner, 2 * 1024 * 1024);
      if (open) {
        const verified = require('./palette_workshop_owner_open').inspect(owner, vscode.workspace.textDocuments);
        if (verified.defFile !== current.file || verified.defHash !== current.byteHash ||
            verified.sffKey !== absoluteKey(filename) || verified.archiveHash !== archiveFile.byteHash || verified.sffFile !== archiveFile.file) {
          throw new Error('The bound character no longer assigns this exact SFF. Reopen its Palette Workshop.');
        }
      }
      return [absoluteKey(owner), current.file, current.byteHash];
    });
    const identity = hash(JSON.stringify([absoluteKey(filename), archiveFile.file, archiveFile.byteHash, ownerEvidence]));
    const archive = parseSffBuffer(archiveFile.bytes, filename);
    const version = classifySffVersion(archive).version;
    if (!['2.0', '2.1'].includes(version)) throw new Error('The archive needs a verified SFF 2.0 or 2.1 profile.');
    return { archive, identity, version, archiveHash: archiveFile.byteHash };
  }

  function freshDraft(draft, revision) {
    if (draft !== active || draft.revision !== revision || (draft.bank && !bankCurrent(draft.bank))) throw stale();
    const fresh = archiveWitness();
    if (fresh.identity !== draft.archiveIdentity) throw stale();
    return fresh;
  }

  function input(draft, revision) {
    const fresh = freshDraft(draft, revision);
    const palette = draft.targets.get(draft.destinationId);
    if (!draft.source || !draft.mode || !palette) return null;
    const source = witness(draft.source.filename, LIMITS.maximumBytes);
    if (source.file !== draft.source.file || source.byteHash !== draft.source.byteHash) throw stale();
    const row = fresh.archive.palettes[palette.physicalIndex];
    const destination = captureDestination(fresh.archive, fresh.version, row, fresh.identity);
    const settings = { sourceBytes: source.bytes, destination, mode: draft.mode, choices: draft.choices };
    if (!draft.bank) return settings;
    const permutation = draft.bank.permutation;
    assertBankLocks(permutation);
    const base = destination.colors;
    const reordered = Array(base.length);
    permutation.forEach((slot, origin) => { reordered[slot] = base[origin]; });
    const identity = hash(JSON.stringify([destination.identity, draft.bank.revision, permutation]));
    // The host derives all destination colors from the live table and checked
    // permutation. A different source table goes through the exact RGBA review.
    const sourceTable = draft.source.palette;
    const sameTable = sourceTable.length === base.length && base.every((color, slot) => {
      const expected = fresh.version === '2.0' ? [...color.slice(0, 3), slot === 0 ? 0 : 255] : color;
      return expected.every((channel, at) => channel === sourceTable[slot][at]);
    });
    return { ...settings, destination: { ...destination, colors: reordered, identity },
      permutation: sameTable ? permutation : undefined };
  }

  function assertBankLocks(permutation) {
    if ([0, ...lockedIndexes()].some(slot => slot < permutation.length && permutation[slot] !== slot)) {
      throw new Error('The Bank B reorder would move index 0 or a locked palette slot.');
    }
  }

  function captureBank(staged, live) {
    if (!staged?.renderer || !bankCurrent(staged) || staged.archiveHash !== live.archiveHash ||
        !Number.isInteger(staged.physicalIndex) || !live.archive.palettes[staged.physicalIndex]) throw stale();
    const row = live.archive.palettes[staged.physicalIndex];
    const original = captureDestination(live.archive, live.version, row, live.identity);
    const { layout, colors } = staged, size = original.colors.length;
    if (!Array.isArray(layout) || layout.length !== 256 || new Set(layout).size !== 256 || layout[0] !== 0 ||
        !Array.from(layout).every(slot => Number.isInteger(slot) && slot >= 0 && slot < 256) ||
        !Array.isArray(colors) || colors.length !== 256) throw new Error('Only a verified Bank B swatch permutation can be linked.');
    const permutation = layout.slice(0, size);
    if (permutation.some(slot => slot >= size)) throw new Error('The reorder crosses the actual palette length. Keep moves inside its declared slots.');
    if (!original.colors.every((rgba, slot) => {
      const after = colors[permutation[slot]];
      return Array.isArray(after) && after.length === 4 && rgba.every((channel, at) => channel === after[at]);
    })) throw new Error('Bank B also contains color edits. Start with the exact embedded palette and reorder its slots.');
    assertBankLocks(permutation);
    return { revision: bankRevision, renderer: bankRenderer, physicalIndex: row.index, permutation,
      label: `Bank B reorder · ${row.group},${row.number} · physical palette #${row.index}` };
  }

  function send(draft, extra = {}) {
    if (draft !== active) return;
    post({ type: 'paletteImageLinkModel', openId: draft.openId, token: draft.token, revision: draft.revision,
      mode: draft.mode, destinationId: draft.destinationId, fixedDestination: Boolean(draft.bank), targets: [...draft.targets.values()],
      source: draft.source ? { label: draft.source.filename, preview: draft.source.preview } : null,
      ...extra });
  }

  function projection(plan, candidate) {
    return { rows: plan.rows, outputPreview: candidate ? preview(candidate.bytes, plan) : '',
      canReview: plan.canMaterialize, knownReorder: Boolean(plan.permutation),
      notice: plan.canMaterialize ? '' : 'Resolve every blocked slot before review.' };
  }

  function display(draft, revision, extra = {}) {
    const admitted = input(draft, revision);
    if (!admitted) return send(draft, extra);
    const plan = planImageLink(admitted);
    const candidate = plan.canMaterialize ? materializeImageLink(plan.planHash, admitted) : null;
    send(draft, { ...projection(plan, candidate), ...extra });
  }

  async function handle(message) {
    const { step, openId, revision } = message;
    if (step === 'bankRevision') {
      if (typeof message.bankRenderer === 'string' && message.bankRenderer.length < 80 &&
          Number.isSafeInteger(message.bankRevision) && message.bankRevision > 0 &&
          (message.bankRenderer !== bankRenderer || message.bankRevision > bankRevision)) {
        bankRenderer = message.bankRenderer;
        bankRevision = message.bankRevision;
        if (active?.bank) {
          active.review = null;
          send(active, { error: 'Bank B changed. Cancel and reopen from its current reorder.' });
        }
      }
      return;
    }
    if (step === 'open') {
      if (!Number.isSafeInteger(openId) || openId < 1) return;
      active = null;
      try {
        const source = archiveWitness({ open: true });
        const targets = new Map();
        const bank = message.bank ? captureBank(message.bank, source) : null;
        const fixed = bank ? randomUUID() : '';
        if (bank) targets.set(fixed, { id: fixed, label: bank.label, physicalIndex: bank.physicalIndex });
        for (const row of bank ? [] : source.archive.palettes) {
          const id = randomUUID();
          const label = `${row.group},${row.number} · physical palette #${row.index}`;
          try {
            captureDestination(source.archive, source.version, row, source.identity);
            targets.set(id, { id, label, physicalIndex: row.index });
          } catch (error) {
            targets.set(id, { id, label, physicalIndex: row.index, reason: error.message });
          }
        }
        active = { token: randomUUID(), openId, revision: 0, archiveIdentity: source.identity, targets, mode: ['index', 'color'].includes(message.mode) ? message.mode : '',
          destinationId: fixed, bank, source: null, choices: [], review: null, writePending: false };
        if (!targets.size) send(active, { error: 'This archive has no embedded palettes.' });
        else send(active, [...targets.values()].some(target => !target.reason) ? {} : { error: 'No embedded palette has a verified stored table.' });
      } catch (error) { post({ type: 'paletteImageLinkModel', openId, revision: 0, error: error.message }); }
      return;
    }
    const draft = active;
    if (!draft || message.token !== draft.token || openId !== draft.openId) return;
    if (step === 'cancel') { active = null; return; }
    try {
      if (step === 'settings' || step === 'choose') {
        if (!Number.isSafeInteger(revision) || revision <= draft.revision) return;
        draft.revision = revision;
        draft.review = null;
        if (step === 'settings') {
          const { destinationId, mode, choices } = message;
          if (draft.bank && destinationId !== draft.destinationId) throw stale();
          if (destinationId !== '' && (!draft.targets.has(destinationId) || draft.targets.get(destinationId).reason)) throw stale();
          if (!['', 'color', 'index'].includes(mode) || !Array.isArray(choices) || choices.length > 256) throw stale();
          draft.destinationId = destinationId;
          draft.mode = mode;
          draft.choices = choices;
        } else {
          freshDraft(draft, revision);
          const selected = await vscode.window.showOpenDialog({ title: 'Choose one indexed PNG to link',
            canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'Indexed PNG': ['png'] } });
          if (draft !== active || revision !== draft.revision) return;
          freshDraft(draft, revision);
          if (!selected?.length) return display(draft, revision, { notice: 'Image selection canceled.' });
          const uri = selected[0];
          if (selected.length !== 1 || uri.scheme !== 'file' || !path.isAbsolute(uri.fsPath || '') || !/\.png$/i.test(uri.fsPath)) {
            throw new Error('Choose exactly one local indexed PNG.');
          }
          const admitted = witness(uri.fsPath, LIMITS.maximumBytes);
          let decoded;
          try { decoded = readIndexedPng(admitted.bytes); }
          catch (error) { throw new Error('Image linking requires indexed PNG. Explicitly index true-color artwork first. ' + error.message); }
          draft.source = { filename: uri.fsPath, file: admitted.file, byteHash: admitted.byteHash,
            palette: decoded.colors.slice(0, decoded.entries), preview: preview(admitted.bytes, { source: decoded }) };
          draft.choices = [];
        }
        display(draft, revision);
      } else if (step === 'review' && revision === draft.revision && !draft.writePending) {
        draft.review = null;
        const admitted = input(draft, revision);
        if (!admitted) throw new Error('Choose an indexed image, one destination and a link rule.');
        const plan = planImageLink(admitted);
        const candidate = materializeImageLink(plan.planHash, admitted);
        const view = projection(plan, candidate);
        draft.review = { token: randomUUID(), planHash: plan.planHash, byteHash: candidate.byteHash, view };
        send(draft, { ...view, reviewed: draft.review.token, notice: 'Reviewed working copy. Choose a new PNG filename to write it.' });
      } else if (step === 'write' && revision === draft.revision && !draft.writePending) {
        const approved = draft.review;
        if (!approved || message.review !== approved.token) return;
        draft.review = null;
        draft.writePending = true;
        try {
          const verify = () => {
            const admitted = input(draft, revision);
            if (!admitted) throw stale();
            const candidate = materializeImageLink(approved.planHash, admitted);
            if (candidate.byteHash !== approved.byteHash) throw stale();
            return candidate;
          };
          verify();
          send(draft, { notice: 'Choose a new PNG in the Save dialog.' });
          const stem = path.parse(draft.source.filename).name;
          const selected = await vscode.window.showSaveDialog({ title: 'Write reviewed linked PNG copy',
            defaultUri: vscode.Uri.file(path.join(path.dirname(draft.source.filename), stem + '-linked-' + draft.mode + '.png')),
            filters: { 'Indexed PNG': ['png'] } });
          if (draft !== active || revision !== draft.revision) return;
          if (!selected) return display(draft, revision, { notice: 'Save canceled. Review again before writing a copy.' });
          const candidate = verify();
          freshDraft(draft, revision);
          if (stamp(draft.source.filename) !== draft.source.file) throw stale();
          const output = checkOutput(selected);
          transactionalWrite(fs, output, candidate.bytes, { allowExisting: false, exclusiveNew: true, label: 'palette-image-link-copy' });
          try {
            if (witness(output).byteHash !== approved.byteHash) throw new Error('The installed PNG no longer matches the reviewed bytes.');
          } catch (error) {
            send(draft, { error: 'A PNG was installed, but its readback failed. Check ' + output + ' before retrying. ' + error.message });
            return;
          }
          send(draft, { ...approved.view, saved: output });
        } finally { draft.writePending = false; }
      }
    } catch (error) {
      if (draft === active && revision === draft.revision) {
        draft.review = null;
        const report = { error: error.committed ? 'A PNG was saved, but cleanup failed. Check the output before retrying. ' + error.message : error.message };
        try { display(draft, revision, report); }
        catch (_) { send(draft, report); }
      }
    }
  }

  return { handle, isOpen: () => Boolean(active), dispose: () => { active = null; } };
}

module.exports = { ACTION, createImageLinkHost };
