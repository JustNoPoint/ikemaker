'use strict';

// Palette Management area of Palette Editing. Nothing here writes: each task
// runs in the owner that already reviews, writes and can undo it.
const TASKS = Object.freeze([
  Object.freeze({ title: 'Sharing', help: 'Link or unlink palettes with exactly matching colors. Reviewed in the SFF Viewer, which owns the write and Undo.', tasks: [
    Object.freeze({ id: 'sharing-duplicates', label: 'Find duplicate palettes…', control: 'paletteSharingDuplicates' }),
    Object.freeze({ id: 'sharing-unlink', label: 'Unlink palettes…', control: 'paletteSharingUnlink' })
  ] }),
  Object.freeze({ title: 'Combine & merge', help: 'Combine into a new palette, or merge and update indexed sprites. Reviewed in the SFF Viewer.', tasks: [
    Object.freeze({ id: 'combine', label: 'Combine into new…', control: 'paletteCombineTables' }),
    Object.freeze({ id: 'merge', label: 'Merge and update sprites…', control: 'paletteMergeTables' })
  ] }),
  Object.freeze({ title: 'Unused palettes', help: 'Audit sprite, link and character-file references before anything is deleted.', tasks: [
    Object.freeze({ id: 'unused', label: 'Review unused palettes…' })
  ] }),
  Object.freeze({ title: 'Character-folder sync', help: 'Import, export or two-way sync palette images. Reviewed in the SFF Viewer.', tasks: [
    Object.freeze({ id: 'folder-sync', label: 'Palette Image Sync…', control: 'paletteSync' })
  ] }),
  Object.freeze({ title: 'Records, names & order', help: 'Names, comments, numbering gaps and catalog order in the full palette browser.', tasks: [
    Object.freeze({ id: 'catalog', label: 'Open palette browser…' })
  ] })
]);

function find(id) {
  for (const group of TASKS) { const task = group.tasks.find(item => item.id === id); if (task) return task; }
  return null;
}

// Read-only: which indexed sprites use each embedded palette record.
function users(archive, limit = 3) {
  const { associations } = require('./palette_sprite_associations');
  return archive.palettes.map(palette => {
    try {
      const found = associations(archive, { physicalIndex: palette.index, group: palette.group, number: palette.number });
      return { physicalIndex: palette.index, directCount: found.directCount, sharedCount: found.sharedCount,
        sprites: found.rows.filter(row => row.kind === 'direct').slice(0, limit).map(row => row.group + ',' + row.number) };
    } catch (error) { return { physicalIndex: palette.index, error: error.message }; }
  });
}

async function run({ vscode, filename, task, marks, sffViewer, readArchive }) {
  if (task === 'users') return { task, users: users(readArchive()), message: '' };
  const entry = find(task);
  if (!entry) throw new Error('Unknown palette management task.');
  const uri = vscode.Uri.file(filename);
  if (task === 'unused') {
    await vscode.commands.executeCommand('ikemen.palette.reviewUnusedPalettes', uri);
    return { task, message: 'Unused palette review finished or was cancelled.' };
  }
  if (task === 'catalog') {
    await vscode.commands.executeCommand('ikemen.palette.openCompanion', uri, { tab: 'palettes' });
    return { task, message: 'Palette browser opened.' };
  }
  const viewer = sffViewer();
  // Marked catalog rows arrive preselected in the Viewer's review picker.
  if (Array.isArray(marks)) viewer.setPaletteReviewMarks?.(filename, marks.filter(Number.isInteger).slice(0, 4096));
  if (viewer.controlSffViewer(filename, { kind: 'click', id: entry.control })) {
    viewer.revealSffViewer?.(filename);
    return { task, message: 'Sent "' + entry.label + '" to the open SFF Viewer. Continue in its review.' };
  }
  // A new webview is not listening yet: keep the chosen task until it is.
  viewer.queueSffViewerControl(filename, { kind: 'click', id: entry.control });
  try { await viewer.openSffViewer(uri); }
  catch (error) { viewer.queueSffViewerControl(filename, null); throw error; }
  return { task, message: 'Opening the SFF Viewer. "' + entry.label + '" starts its review there once the viewer is ready.' };
}

module.exports = { TASKS, find, users, run };
