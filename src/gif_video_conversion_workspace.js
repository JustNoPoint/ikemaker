'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { html } = require('./gif_video_conversion_view');
const header = require('./standalone_review_header');
const COMMAND = 'ikemen.video.openConversion';

async function hashFile(filename) {
  const digest = createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) digest.update(chunk);
  return digest.digest('hex');
}

function createSession(api, webview, service, attach, context, toolSetting) {
  let source, candidate, saved, settings, toolIdentity, task, toolTask, frameTask, disposed = false, viewed = false, revision = 0;
  const send = (kind, values, requestRevision = revision) => {
    if (!disposed) return webview.postMessage({ type: 'gifVideo.' + kind, revision: requestRevision, ...values });
  };
  async function clearCandidate() {
    frameTask?.abort();
    const previous = candidate;
    candidate = saved = settings = toolIdentity = undefined;
    viewed = false;
    await previous?.dispose();
  }
  async function tools(signal, configured = toolSetting()) {
    return service.probeTools(configured, { signal });
  }
  async function sendToolStatus(signal) {
    try {
      const { presets } = await tools(signal);
      if (!signal.aborted) await send('tools', { presets, attachmentAllowed: api.workspace?.isTrusted !== false });
    } catch (error) {
      if (!signal.aborted) await send('tools', { attachmentAllowed: api.workspace?.isTrusted !== false, presets: Object.fromEntries(
        ['engine-webm-vp9', 'share-mp4-h264'].map(preset => [preset, { available: false, reason: error.message }])
      ) });
    }
  }
  async function checkCandidate(token) {
    if (!candidate || token !== candidate.token) throw Error('Generate and inspect the current video preview first.');
    const checked = candidate;
    try {
      if (toolIdentity !== toolSetting()) throw Error('The configured FFmpeg changed. Generate a fresh preview.');
      await checked.assertCurrent(token, settings);
    }
    catch (error) {
      if (candidate !== checked) return false;
      await clearCandidate();
      await send('result', { clear: true, message: error.message });
      return false;
    }
    return !disposed && candidate === checked;
  }
  async function save() {
    const extension = candidate.report.preset === 'engine-webm-vp9' ? 'webm' : 'mp4';
    const sourceParts = path.parse(source.filename);
    const target = await api.window.showSaveDialog({ title: 'Save verified video', saveLabel: 'Save Video',
      defaultUri: api.Uri.file(path.join(sourceParts.dir, sourceParts.name + '.' + extension)), filters: { [extension.toUpperCase()]: [extension] } });
    if (!target || disposed) return { message: 'Save cancelled.' };
    if (target.scheme && target.scheme !== 'file' || path.extname(target.fsPath).toLowerCase() !== '.' + extension) {
      throw Error('Choose a local .' + extension + ' destination.');
    }
    let expectedHash;
    let existing;
    try { existing = await fs.promises.lstat(target.fsPath); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (existing) {
      if (!existing.isFile() || existing.isSymbolicLink()) throw Error('Choose a regular video file or an unused name.');
      expectedHash = await hashFile(target.fsPath);
      const after = await fs.promises.lstat(target.fsPath);
      if (!['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every(key => existing[key] === after[key])) {
        throw Error('The selected destination changed. Choose it again before replacing it.');
      }
      const answer = await api.window.showWarningMessage('Replace this existing video?', { modal: true,
        detail: [target.fsPath, existing.size + ' bytes', 'Modified ' + existing.mtime.toISOString()].join('\n') }, 'Replace Video');
      if (answer !== 'Replace Video' || disposed) return { message: 'Save cancelled.' };
    }
    const token = candidate.token;
    if (!await checkCandidate(token)) return;
    saved = await service.saveCandidate(candidate, token, settings, target.fsPath, { expectedHash, signal: task.controller.signal });
    return { saved: saved.filename, message: 'Saved the verified video.' };
  }
  async function handle(message) {
    if (disposed || !message?.type?.startsWith('gifVideo.') || !Number.isSafeInteger(message.revision) || message.revision < revision) return;
    const action = message.type.slice('gifVideo.'.length);
    if (action === 'cancel') {
      if (message.revision === revision && task?.action === 'generate') task.controller.abort();
      return;
    }
    if (action === 'ready' && !toolTask) {
      const controller = new AbortController();
      toolTask = controller;
      try { await sendToolStatus(controller.signal); }
      finally { if (toolTask === controller) toolTask = undefined; }
      return;
    }
    if (action === 'invalidate' && !task) {
      revision = message.revision;
      await clearCandidate();
      return;
    }
    if (action === 'cancelFrame') {
      if (candidate && message.token === candidate.token && message.revision === revision) frameTask?.abort();
      return;
    }
    if (action === 'frame') {
      if (!candidate || message.token !== candidate.token || message.revision !== revision ||
          ![message.original, message.encoded].every(index => Number.isInteger(index) && index >= 0 && index < candidate.report.frames.length)) return;
      frameTask?.abort();
      const controller = new AbortController();
      frameTask = controller;
      const current = candidate;
      const { token, request } = message;
      try {
        const original = await current.frame(message.original, { signal: controller.signal });
        const encoded = message.original === message.encoded ? original : await current.frame(message.encoded, { signal: controller.signal });
        if (!controller.signal.aborted && candidate === current) {
          if (frameTask === controller) frameTask = undefined;
          viewed = true;
          await send('frame', { token, request, original: original.original, encoded: encoded.encoded });
        }
      } catch (error) {
        if (!controller.signal.aborted && candidate === current) await send('frame', { token, request, error: error.message });
      } finally { if (frameTask === controller) frameTask = undefined; }
      return;
    }
    if (task || !['choose', 'generate', 'save', 'attach'].includes(action)) return;
    if (action !== 'generate' && message.revision !== revision) return;
    revision = message.revision;
    const controller = new AbortController();
    task = { controller, action };
    try {
      if (action === 'choose') {
        const [picked] = await api.window.showOpenDialog({ title: 'Choose an animated GIF', canSelectMany: false, filters: { GIF: ['gif'] } }) || [];
        if (!picked || disposed) { await send('source', { message: 'File selection cancelled.' }); return; }
        const next = await service.inspectGif(picked.fsPath);
        if (disposed) return;
        await clearCandidate();
        source = next;
        const { width, height, frames } = next.metadata;
        await send('source', { source: { name: path.basename(next.filename), width, height, frameCount: frames.length }, message: 'GIF ready for conversion.' });
        return;
      }
      if (action === 'generate') {
        if (!source) throw Error('Choose a GIF first.');
        await clearCandidate();
        const configured = toolSetting();
        const next = await service.encodeCandidate(source, message.settings, await tools(controller.signal, configured), { signal: controller.signal });
        if (disposed || controller.signal.aborted) { await next.dispose(); throw Error('Conversion cancelled.'); }
        if (configured !== toolSetting()) { await next.dispose(); throw Error('The configured FFmpeg changed. Generate a fresh preview.'); }
        candidate = next; settings = { ...message.settings }; toolIdentity = configured;
        await send('result', { candidate: { token: next.token, report: next.report }, message: 'Verified output ready. Use Play or scrub to inspect it.' });
        return;
      }
      if (!viewed) throw Error('Generate and inspect the current video preview first.');
      if (!await checkCandidate(message.token)) return;
      if (action === 'save') {
        const result = await save();
        if (result) await send('result', result);
      } else {
        if (!saved || candidate.report.preset !== 'engine-webm-vp9') throw Error('Save the verified WebM before reviewing an attachment.');
        const { format, codec, encodedMs: durationMs } = candidate.report;
        const receipt = saved;
        const result = await attach(api, { filename: receipt.filename, outputHash: receipt.outputHash, format, codec, durationMs }, {
          ...context,
          async assertCurrent() {
            const valid = await checkCandidate(message.token);
            if (!valid || saved !== receipt) throw Error('The conversion changed during the attachment review.');
          }
        });
        await send('result', { message: result.status === 'attached'
          ? 'Attached ' + result.mediaFilename + ' to ' + result.ownerFilename + ' [' + result.section + ']. Use the game to check playback.'
          : 'Attachment cancelled. The saved WebM is still available.' });
      }
    } catch (error) { await send('result', { message: controller.signal.aborted ? 'Conversion cancelled.' : error.message }); }
    finally { if (task?.controller === controller) task = undefined; }
  }
  return {
    handle,
    async toolChanged() {
      if (disposed) return;
      if (!task && candidate) await checkCandidate(candidate.token).catch(() => {});
      toolTask?.abort();
      toolTask = undefined;
      await handle({ type: 'gifVideo.ready', revision });
    },
    async checkFocus() {
      if (!disposed && !task && candidate) await checkCandidate(candidate.token).catch(() => {});
    },
    async dispose() {
      disposed = true;
      task?.controller.abort();
      toolTask?.abort();
      await clearCandidate();
    }
  };
}

function openConversion(api, hint = {}) {
  const browserKind = api.UIKind?.Web;
  if (browserKind !== undefined && api.env?.uiKind === browserKind) {
    return api.window.showInformationMessage('GIF to Video needs desktop VS Code to run FFmpeg. Open this workspace in desktop VS Code to convert a GIF.');
  }
  const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
  const panel = trackViewerPanel(api.window.createWebviewPanel('ikemen.videoConversion', 'GIF to Video',
    preferredViewerColumn(api.ViewColumn.Active), { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }));
  require('./shared_workspace_header').attachObserver(panel, 'video.conversion');
  const context = ['stage', 'motif', 'storyboard'].includes(hint?.kind) ? { ...hint } : {};
  const toolSetting = () => {
    const configuration = api.workspace.getConfiguration('ikemenZss');
    if (api.workspace.isTrusted === false) return configuration.inspect?.('ffmpegPath')?.globalValue || 'ffmpeg';
    return configuration.get('ffmpegPath', 'ffmpeg');
  };
  const session = createSession(api, panel.webview, require('./gif_video_service'),
    (...args) => require('./gif_video_attachment_host').attachReviewedVideo(...args), context, toolSetting);
  const configChanges = api.workspace.onDidChangeConfiguration?.(event => {
    if (event.affectsConfiguration('ikemenZss.ffmpegPath')) session.toolChanged();
  });
  const trustChanges = api.workspace.onDidGrantWorkspaceTrust?.(() => session.toolChanged());
  panel.onDidDispose(() => {
    configChanges?.dispose();
    trustChanges?.dispose();
    session.dispose().catch(() => {});
  });
  panel.onDidChangeViewState?.(event => { if (event.webviewPanel.active) session.checkFocus(); });
  panel.webview.onDidReceiveMessage(message => {
    if (header.isMessage(message)) return header.handle(message, context.ownerFilename, panel);
    return session.handle(message);
  });
  panel.webview.html = html(panel.webview, 'a stage, motif, or storyboard');
  return panel;
}

function register(context, api = require('vscode')) {
  context.subscriptions.push(api.commands.registerCommand(COMMAND, hint => openConversion(api, hint)));
}

module.exports = { COMMAND, createSession, openConversion, register };
