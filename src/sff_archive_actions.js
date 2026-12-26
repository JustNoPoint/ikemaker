'use strict';

const archiveActionGroups = [
  ['Geometry', [['Transform selected…', 'transform'], ['Crop archive…', 'cropArchive'], ['Suggest axes…', 'suggestAxes']], 'browserArchiveGeometry'],
  ['Order and storage', [['Sort / link / unlink…', 'archiveStorage']], 'browserArchiveStorage'],
  ['INI manifest', [['Import INI…', 'importMediaIni'], ['Export INI…', 'exportMediaIni']], 'browserArchiveIni', true],
  ['Copy and assembly', [['SprMaker-compatible copy…', 'sprmakerCopy'], ['Two-SFF assembly…', 'assembly']], 'browserArchiveCopy', true],
  ['Image exports', [['Export sprites…', 'exportSprites'], ['Export aligned…', 'saveAligned'], ['Export cropped…', 'cropImages']], 'browserSpriteExport']
];

function inspectorHtml() {
  return `<section id="archiveBatchPanel" class="panel sff-inspector-archive">
    <div id="sffInspectorArchiveStatus" role="status"></div>
    ${archiveActionGroups.map(([name, actions]) => `<fieldset><legend>${name}</legend>
      ${actions.map(([label, id]) => `<button class="tool" type="button" data-sff-archive-action="${id}" aria-label="${label}">${label}</button>`).join('')}
    </fieldset>`).join('')}
  </section>`;
}

function inspectorStyles() {
  return `
#right1 .sff-inspector-archive{padding:4px;min-width:0}
#right1 .sff-inspector-archive fieldset{display:flex;flex-wrap:wrap;gap:4px;border:0;border-bottom:1px solid var(--vscode-panel-border);min-width:0;margin:0 0 4px;padding:2px 0 6px}
#right1 .sff-inspector-archive legend{font-weight:600;padding:0}
#right1 .sff-inspector-archive button{white-space:normal;text-align:start;min-width:0;max-width:100%}
#right1 #sffInspectorArchiveStatus:not(:empty){margin:0 0 4px;color:var(--vscode-errorForeground,var(--vscode-foreground))}
`;
}

function inspectorArchiveScope(archive, snapshot) {
  const reference = snapshot?.reference;
  const selected = archive.sprites[reference?.physicalIndex];
  const marked = snapshot?.state?.selectedIndices;
  if (!selected || selected.index !== reference.physicalIndex || selected.group !== reference.group || selected.number !== reference.number ||
      !Array.isArray(marked) || marked.some(index => !Number.isSafeInteger(index) || !archive.sprites[index]) ||
      new Set(marked).size !== marked.length)
    throw Error('Select the exact physical sprites in this Viewer before opening the archive action.');
  return { selectedIndex: selected.index, selectedIndices: marked, group: selected.group };
}

module.exports = { archiveActionGroups, inspectorHtml, inspectorStyles, inspectorArchiveScope };
