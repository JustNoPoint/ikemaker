'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { candidates, contains, createPlan, hash, inspectOwner, pathKey, safeMediaPath } = require('./gif_video_attachment');
const { storyboardGameRoot } = require('./storyboard_resource_path');
const { transactionalWriteSet, optionsFromConfig } = require('./mutation_safety');

const cancelled = { status: 'cancelled' };
const maxVideoBytes = 128 * 1024 * 1024;

function assertClean(api, ...filenames) {
  const targets = filenames.map(filename => pathKey(path.resolve(filename)));
  if (api.workspace.textDocuments.some(doc => doc.isDirty && doc.uri.scheme === 'file' &&
      targets.includes(pathKey(path.resolve(doc.uri.fsPath))))) {
    throw Error('Save or close the unsaved destination document before attaching video.');
  }
}

function checkedSaved(saved, io) {
  if (saved?.format !== 'webm' || saved.codec !== 'vp9' || !/^[a-f0-9]{64}$/.test(saved.outputHash || '')) {
    throw Error('Attachment requires a saved and verified VP9 WebM export.');
  }
  const filename = path.resolve(saved.filename);
  const basename = path.basename(filename);
  const useAsciiCopy = /[^\x20-\x7e]/.test(basename) && /\.webm$/i.test(basename) &&
    !/["';:\\*?<>|[\]\x00-\x1f]/.test(basename);
  if (!safeMediaPath(basename) && !useAsciiCopy) throw Error('Save the WebM with a safe filename before attaching it.');
  const bytes = checkedRead(io, filename, maxVideoBytes);
  if (hash(bytes) !== saved.outputHash) throw Error('The saved WebM changed. Review and save the generated video again.');
  const copyName = useAsciiCopy ? 'ikemaker-video-' + saved.outputHash.slice(0, 16) + '.webm' : basename;
  return { filename, bytes, copyName };
}

function checkedRead(io, filename, maximum) {
  const stat = io.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maximum) throw Error('Choose a regular file within the attachment size limit: ' + filename);
  const bytes = io.readFileSync(filename);
  if (bytes.length !== stat.size) throw Error('The file changed while it was being read: ' + filename);
  return bytes;
}

function regularOrMissing(io, filename) {
  try {
    const stat = io.lstatSync(filename);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Error('A video search candidate is occupied by a directory or link: ' + filename);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

function unshadowed(io, owner, root, declared, destination) {
  const lists = [candidates(owner, root, declared), candidates(owner, root, declared, true)];
  return lists.every(list => list.some(filename => pathKey(filename) === pathKey(destination)) &&
    !list.some(filename => pathKey(filename) !== pathKey(destination) && regularOrMissing(io, filename)));
}

function mediaPlacement(io, owner, root, source, copyName) {
  const real = io.realpathSync(source);
  if (contains(root, real) && pathKey(real) === pathKey(source)) {
    const declarations = [path.dirname(owner), root].filter(base => contains(base, source))
      .map(base => path.relative(base, source).split(path.sep).join('/'));
    const safe = declarations.filter(safeMediaPath);
    for (const declared of safe) {
      if (unshadowed(io, owner, root, declared, source)) return { declared, destination: source, copy: false };
    }
  }
  const declared = 'video/' + copyName;
  const destination = path.join(root, declared);
  if (!unshadowed(io, owner, root, declared, destination) || regularOrMissing(io, destination)) {
    throw Error('An existing video shadows the attachment path. Save the export under a different name and review it again.');
  }
  const folder = path.dirname(destination);
  if (io.existsSync(folder) && pathKey(io.realpathSync(folder)) !== pathKey(folder)) {
    throw Error('Choose a game root with a local video directory.');
  }
  return { declared, destination, copy: true };
}

function prepareAttachment(io, saved, ownerFilename, gameRoot, choice) {
  const owner = path.resolve(ownerFilename);
  const root = io.realpathSync(gameRoot);
  const makerRoot = storyboardGameRoot(owner);
  if (!io.statSync(root).isDirectory() || !contains(root, owner) || pathKey(io.realpathSync(owner)) !== pathKey(owner)) {
    throw Error('Choose a DEF inside the exact game root.');
  }
  if (!makerRoot || pathKey(io.realpathSync(makerRoot)) !== pathKey(root)) {
    throw Error('Select the game root that Maker resolves from this DEF.');
  }
  const before = checkedRead(io, owner, 8 * 1024 * 1024);
  const video = checkedSaved(saved, io);
  const placement = mediaPlacement(io, owner, root, video.filename, video.copyName);
  const plan = createPlan(before, owner, placement.declared, choice, saved.durationMs, saved.outputHash);
  const token = hash(JSON.stringify([plan.beforeHash, plan.afterHash, root, placement, saved.outputHash, saved.durationMs]));
  return { ...plan, ...placement, root, before, videoBytes: video.bytes, token };
}

function commitAttachment(io, saved, review, choice, settings = {}) {
  const fresh = prepareAttachment(io, saved, review.ownerFilename, review.root, choice);
  if (fresh.token !== review.token) throw Error('The reviewed attachment changed. Review the exact destination again.');
  const writes = fresh.copy ? [[fresh.destination, fresh.videoBytes]] : [];
  writes.push([fresh.ownerFilename, fresh.after]);
  return writeAttachment(io, writes, fresh, settings, 'Attach reviewed WebM');
}

function undoAttachment(io, review, settings = {}) {
  if (pathKey(io.realpathSync(review.ownerFilename)) !== pathKey(review.ownerFilename)) {
    throw Error('The attached DEF moved. Review its location before restoring a backup.');
  }
  const current = checkedRead(io, review.ownerFilename, 8 * 1024 * 1024);
  if (hash(current) !== review.afterHash) throw Error('The attached DEF has changed. Reload and review it before restoring a backup.');
  return writeAttachment(io, [[review.ownerFilename, review.before]], { ...review, beforeHash: review.afterHash },
    settings, 'Undo video attachment');
}

function writeAttachment(io, writes, review, settings, label) {
  let stagedMedia;
  // A no-replace link claims the unused media filename even if another writer
  // creates it between the transaction's prepare and install phases.
  const transactionFs = writes.length > 1 ? Object.assign(Object.create(io), {
    renameSync(from, to) {
      if (pathKey(to) !== pathKey(review.destination)) return io.renameSync(from, to);
      try {
        io.linkSync(from, to);
      } catch (error) {
        if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV'].includes(error.code)) throw error;
        throw Error('This video folder cannot make a safe exclusive copy. Save the reviewed WebM inside the game root and attach the saved file.', { cause: error });
      }
      stagedMedia = from;
    }
  }) : io;
  try {
    const entries = transactionalWriteSet(transactionFs, writes, {
      ...settings, label, journal: true, backup: true, journalRoot: review.root, aggregateJournal: true,
      expectedHashes: { [review.ownerFilename]: review.beforeHash },
      allowExisting: filename => pathKey(filename) === pathKey(review.ownerFilename),
      preserveFirstOnCompanionFailure: writes.length > 1
    });
    return { entries, warning: removeStagedMedia() };
  } catch (error) {
    if (error.name === 'MutationRecoveryError') {
      error.message = error.message.replace('The installed SFF was retained because a companion AIR could still reference it.',
        'The installed WebM was retained because the DEF could still reference it.');
      const cleanup = removeStagedMedia();
      if (cleanup) error.message += '\n' + cleanup;
      throw error;
    }
    // Journal writes can fail after data installation. Report the actual content state.
    const installed = writes.every(([filename, bytes]) => {
      try { return io.readFileSync(filename).equals(bytes); }
      catch { return false; }
    });
    if (error.committed || installed) return { warning: [error.message, removeStagedMedia()].filter(Boolean).join('\n') };
    throw error;
  }

  function removeStagedMedia() {
    if (!stagedMedia) return '';
    try { io.unlinkSync(stagedMedia); }
    catch (error) {
      if (error.code !== 'ENOENT') return 'The temporary video copy could not be removed: ' + stagedMedia;
    }
    return '';
  }
}

async function pickFile(api, title, folder = false, defaultUri) {
  const picked = await api.window.showOpenDialog({ title, defaultUri, canSelectFiles: !folder,
    canSelectFolders: folder, canSelectMany: false, openLabel: folder ? 'Select Game Root' : 'Select DEF' });
  const target = picked?.[0];
  if (target && target.scheme !== 'file') throw Error('Choose a local filesystem destination.');
  return target?.fsPath;
}

async function pairInput(api, label, fallback, valid) {
  const parse = value => {
    const parts = value.split(',').map(piece => piece.trim());
    return parts.length === 2 && parts.every(piece => piece.length && valid(Number(piece))) ? parts.map(Number) : undefined;
  };
  const input = await api.window.showInputBox({ title: label, value: fallback.join(', '), ignoreFocusOut: true,
    validateInput: value => parse(value) ? undefined : 'Enter two numbers separated by a comma.' });
  return input === undefined ? undefined : parse(input);
}

async function chooseSettings(api) {
  const layer = await api.window.showQuickPick(['0', '1'], { title: 'Video layerno',
    placeHolder: 'The background family startlayer can offset this value.' });
  if (!layer) return;
  const scaleMode = await api.window.showQuickPick(['none', 'stretch', 'fit', 'fitwidth', 'fitheight', 'zoomfill'], { title: 'Video scaling mode' });
  if (!scaleMode) return;
  const position = await pairInput(api, 'Video position (X, Y)', [0, 0], number => Number.isFinite(number) && Math.abs(number) <= 100000);
  if (!position) return;
  const scale = await pairInput(api, 'Video scale (X, Y)', [1, 1], number => number >= 0.001 && number <= 1000);
  if (!scale) return;
  const loop = await api.window.showQuickPick(['Play once', 'Loop'], { title: 'Video playback' });
  if (!loop) return;
  return { layer: Number(layer[0]), scaleMode, x: position[0], y: position[1], scaleX: scale[0], scaleY: scale[1], loop: loop === 'Loop' };
}

async function attachReviewedVideo(api, saved, context = {}) {
  if (api.workspace.isTrusted === false) throw Error('Video attachment requires a trusted workspace.');
  checkedSaved(saved, fs);
  const ownerFilename = await pickFile(api, 'Choose a Stage, Motif, or Storyboard DEF', false,
    context.ownerFilename ? api.Uri.file(context.ownerFilename) : undefined);
  if (!ownerFilename) return cancelled;
  assertClean(api, ownerFilename);
  const detected = storyboardGameRoot(ownerFilename);
  const gameRoot = await pickFile(api, 'Confirm the game root used to resolve the video path', true,
    detected ? api.Uri.file(detected) : undefined);
  if (!gameRoot) return cancelled;
  const ownerBytes = checkedRead(fs, ownerFilename, 8 * 1024 * 1024);
  const owner = inspectOwner(ownerBytes, ownerFilename);
  const matchedOwner = context.ownerFilename && pathKey(path.resolve(context.ownerFilename)) === pathKey(path.resolve(ownerFilename));
  const options = owner.kind === 'storyboard' ? owner.scenes.map(scene => ({
    label: scene.name, description: scene.family + ' at line ' + (scene.line + 1), scene
  })) : owner.families.map(family => ({ label: family, family }));
  if (matchedOwner && Number.isInteger(context.sceneLine)) {
    options.sort((a, b) => Number(b.scene?.line === context.sceneLine) - Number(a.scene?.line === context.sceneLine));
  }
  if (!options.length) throw Error('The selected DEF has no supported background family.');
  const selection = await api.window.showQuickPick(options, { title: 'Choose the exact ' + owner.kind + ' background' });
  if (!selection) return cancelled;
  const settings = await chooseSettings(api);
  if (!settings) return cancelled;
  const choice = { ...settings, kind: owner.kind, family: selection.scene?.family || selection.family,
    sceneLine: selection.scene?.line, shared: true };
  const review = prepareAttachment(fs, saved, ownerFilename, gameRoot, choice);
  if (review.beforeHash !== hash(ownerBytes)) throw Error('The selected DEF changed while you chose attachment options. Start a fresh review.');
  const impact = review.affected.map(scene => scene.name + ' at line ' + (scene.line + 1) + ' · ' +
    (scene.endTime === null ? 'no explicit end.time' : 'end.time ' + scene.endTime + ' ticks (~' +
      (scene.endTime / 60).toFixed(2) + ' seconds at 60 ticks/s)'));
  const detail = [
    review.ownerFilename, 'Game root: ' + review.root,
    (review.copy ? 'Copy saved video to: ' : 'Use saved video at: ') + review.destination,
    'VP9 WebM · ' + (review.durationMs / 1000).toFixed(2) + ' seconds',
    'Playback requires a compatible Ikemen GO runtime.',
    ...(review.startLayer ? ['Family startlayer: ' + review.startLayer + ' (offsets layerno)'] : []),
    ...(review.controls ? ['Existing background controllers may also affect this video.'] : []),
    ...impact, '', 'Append these lines to the DEF:', review.addedText
  ].join('\n');
  const action = await api.window.showWarningMessage(review.affected.length > 1 ?
    'Attach this video to all listed scenes?' : 'Attach this reviewed video?', { modal: true, detail }, 'Attach Video');
  if (action !== 'Attach Video') return cancelled;
  await context.assertCurrent?.();
  assertClean(api, ownerFilename, review.destination);
  const config = optionsFromConfig(api, ownerFilename, 'Attach reviewed WebM');
  const result = commitAttachment(fs, saved, review, choice, config);
  const undo = 'Undo attachment (keep video file)';
  // The active attachment review owns exact original bytes for this undo.
  const open = 'Open DEF';
  api.window.showInformationMessage('Video attached.' + (result.warning ? ' ' + result.warning : ''), undo, open)
    .then(async answer => {
      if (answer === open) {
        await api.window.showTextDocument(api.Uri.file(ownerFilename));
        return;
      }
      if (answer !== undo) return;
      assertClean(api, ownerFilename);
      const restored = undoAttachment(fs, review, config);
      await api.window.showInformationMessage('Attachment undone. The video file was kept.' + (restored.warning ? ' ' + restored.warning : ''));
    }).catch(error => api.window.showErrorMessage(error.message));
  return { status: 'attached', ownerFilename, mediaFilename: review.destination, section: review.section };
}

module.exports = { attachReviewedVideo, prepareAttachment, commitAttachment, undoAttachment };
