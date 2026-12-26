'use strict';

const row = require('./viewer_status_row');

function mount(install) {
  // Image Canvas colors belong to the image collection, not to an SFF palette slot.
  let templateShown = false;
  const templateCanvas = () => {
    const canvas = document.querySelector('#contact [data-template-canvas]');
    return canvas?.getClientRects().length ? canvas : null;
  };
  function readTemplate() {
    const canvas = templateCanvas(), inventory = session.collective?.inventoryHash;
    const editor = canvas?.querySelector('.template-palette-authoring');
    if (!editor || session.context.kind !== 'collective-source' || !templateLayout || !inventory ||
        collectiveContact?.inventoryHash !== inventory ||
        // The open editor must have been drawn for this same session.
        typeof templateSwatchDraft !== 'undefined' && templateSwatchDraft?.source !== templateSwatchSource(session)) return null;
    const retained = new Set((collectiveContact.colors || []).map(item => item.colorId));
    const selected = templatePaletteSelectedColorIds.filter(id => retained.has(id));
    if (!selected.length) return { position: 'No template color selected', positionTitle: 'No color is selected in the template palette' };
    // The table and group rows show the groups as arranged now, applied or not.
    const cells = [...editor.querySelectorAll('.template-organized-palette > *')];
    const rows = [...editor.querySelectorAll('.compact-template-group')];
    const describe = id => {
      const [r, g, b, a] = id.split(',').map(Number);
      const color = '#' + [r, g, b].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase() + (a === 255 ? '' : ' alpha ' + a);
      const index = cells.findIndex(cell => cell.dataset.groupKey !== undefined && ((cell.getAttribute('aria-label') || '') + ' · ').includes(' · ' + id + ' · '));
      if (index < 0) return { color, group: 'Unassigned', place: 'not in the organized table' };
      const row = rows.find(item => item.dataset.groupKey === cells[index].dataset.groupKey);
      return { color, group: row?.querySelector('[data-group-name]')?.value.trim() || 'Unnamed group', place: 'index ' + index + ' in the organized table' };
    };
    const line = item => item.group + ' ' + item.color + ', ' + item.place;
    if (selected.length === 1) {
      const item = describe(selected[0]);
      return { position: 'Template color: ' + item.group + ' ' + item.color, positionTitle: 'Selected template color: ' + line(item) };
    }
    const listed = selected.slice(0, 8).map(describe).map(line), more = selected.length - listed.length;
    return { position: selected.length + ' template colors selected',
      positionTitle: 'Selected template colors, in order:\n' + listed.join('\n') + (more ? '\nand ' + more + ' more' : '') };
  }
  function read() {
    const route = document.body.dataset.paletteRoute;
    const management = document.body.dataset.paletteGroup === 'management';
    const area = management ? 'Palette management' : paletteRouteSpec(route)?.label || 'Palette Workshop';
    const target = session.target?.filename;
    const source = session.sources?.length === 1 ? session.sources[0]?.filename : '';
    const filename = target || source || '';
    const readout = {
      position: 'No current swatch',
      positionTitle: 'No active palette swatch in this area',
      version: '', versionTitle: '', identity: area,
      context: filename ? filename.split(/[\\/]/).at(-1) : '',
      contextTitle: filename ? (target ? 'Target: ' : 'Source: ') + filename : ''
    };
    if (session.stale || session.candidate?.stale) {
      readout.position = 'Stale source';
      readout.positionTitle = 'Palette authority changed; inspect or reload the exact source';
      return readout;
    }
    const template = management ? null : readTemplate();
    templateShown = Boolean(template);
    if (template) return { ...readout, ...template };
    if (management || !['editing', 'layout', 'cs'].includes(route) ||
        session.context.kind !== 'existing-sff' || !live?.available || live.candidateReadOnly ||
        !Number.isInteger(live.spriteProofRevision) || live.spriteProofRevision < session.revision) return readout;
    const evidence = live.constraints?.evidence, selected = session.selection?.palette;
    if (!target || !session.target.byteHash || evidence?.resource?.filename !== target ||
        evidence.resource.byteHash !== session.target.byteHash ||
        selected?.physicalIndex !== live.palette?.physicalIndex ||
        selected?.group !== live.palette?.group || selected?.number !== live.palette?.number) return readout;
    const bank = sections.querySelector('[data-body="live-edit"] .bank-editor');
    if (!bank?.getClientRects().length || !bank.ikemakerReadStatus) return readout;
    return { ...readout, ...bank.ikemakerReadStatus() };
  }
  const status = install(null, read, () => null, (_, data) => ({ text: data.position, title: data.positionTitle }));
  globalThis.ikemakerRefreshPaletteStatus = status.update;
  new MutationObserver(status.update).observe(document.body, {
    attributes: true, attributeFilter: ['data-palette-route', 'data-palette-group']
  });
  // Every selection, clear, group change and canvas switch redraws part of the sections.
  new MutationObserver(() => { if (templateShown || templateCanvas()) status.update(); }).observe(sections, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']
  });
  sections.addEventListener('input', event => {
    if (templateShown && event.target.matches?.('.compact-template-group [data-group-name]')) status.update();
  });
  document.addEventListener('toggle', event => {
    if (event.target.matches?.('[data-section="live-edit"]')) status.update();
  }, true);
  window.addEventListener('message', event => {
    if (['paletteWorkspaceSession', 'paletteWorkspaceModel', 'paletteLiveInteraction',
      'paletteLibraryList', 'paletteUsefulAnimation', 'paletteUsefulAnimationApplied'].includes(event.data?.type)) {
      status.update();
    }
  });
}

const styles = () => row.styles() + `
body[data-template-companion="false"]:has(>#ikmViewerStatus){padding-bottom:20px}
#ikmViewerStatus{position:fixed;inset:auto 0 0;z-index:9;background:linear-gradient(var(--vscode-sideBar-background,transparent) 0 0),var(--vscode-editor-background,Canvas);color:var(--vscode-foreground,CanvasText)}
@media(forced-colors:active){#ikmViewerStatus{background:Canvas;color:CanvasText}}
#ikmViewerStatus>[data-status=position]{flex:0 1 auto;max-width:52%}
`;
const script = () => '\n;(' + mount.toString() + ')(' + row.install.toString() + ');\n';
module.exports = { html: row.html, styles, script };
