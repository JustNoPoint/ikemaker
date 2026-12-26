'use strict';


const { hash } = require('./mutation_safety');
const { paletteWorkspaceService } = require('./palette_workspace_service');
const cleanup = require('./palette_table_cleanup');

const busy = new Set();
const ALLOWED = ['type', 'expectedHash', 'revision'];

async function reviewUnused({ vscode, filename, archive, defs, request, assertBinding, adopt }) {
  if (!request || request.type !== 'deleteUnusedPalettes') throw new Error('Palette cleanup: unsupported request');
  for (const key of Object.keys(request)) {
    if (!ALLOWED.includes(key)) throw new Error('Palette cleanup: request carries caller choice/hook: ' + key);
  }
  if (busy.has(filename)) throw new Error('Palette cleanup: review already in flight for this archive');
  busy.add(filename);

  let session;
  const assertCurrent = () => {
    if (assertBinding() !== true) throw new Error('Palette cleanup: stale session (binding lost)');
    const latest = paletteWorkspaceService().snapshot(filename);
    if (!latest || latest.stale) throw new Error('Palette cleanup: stale palette session. Refresh before reviewing.');
    if (latest.externalConflict) throw new Error('Palette cleanup: external conflict');
    if (latest.preview && latest.preview.dirty) throw new Error('Palette cleanup: preview dirty');
    if (((latest.interaction || {}).checkpoints || []).length) throw new Error('Palette cleanup: open checkpoints');
    if (latest.revision !== session.revision) throw new Error('Palette cleanup: revision moved');
    session = latest;
    return latest;
  };

  try {
    const before = archive.buffer;
    const latest = paletteWorkspaceService().snapshot(filename);
    if (!latest || latest.stale) throw new Error('Palette cleanup: stale palette session. Refresh before reviewing.');
    if (request.expectedHash !== hash(before)) throw new Error('Palette cleanup: archive hash mismatch');
    if (request.revision !== latest.revision) throw new Error('Palette cleanup: revision mismatch');
    session = latest;
    assertCurrent();

    const verifyWorkshop = async () => {
      assertCurrent();
      return session;
    };

    const result = await cleanup.run({ vscode, filename, archive, defs, tool: 'unused', verifyWorkshop, assertCurrent });
    if (!result) return 'No palettes deleted.';
    if (!result.saved) return result.message;
    return await adopt({ before, after: result.buffer, message: result.message });
  } finally {
    busy.delete(filename);
  }
}

module.exports = { reviewUnused };
