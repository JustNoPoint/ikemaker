'use strict';

const fileIcons = require('./viewer_file_icons');
const zoomIcons = require('./viewer_zoom_icons');
const FILE_ICONS = [
  ['New SFF…', 'newFile', fileIcons.new],
  ['Open SFF…', 'openFile', fileIcons.open],
  ['Save SFF', 'saveFile', fileIcons.save],
  ['Save SFF As…', 'copyFile', fileIcons.copy]
];

const VIEW_ICONS = [
  ['Undo', 'sff.element.undoAsset', '<path fill="#ff6863" stroke="#162737" d="M2 11 11 3v5q11 0 11 13-4-7-11-7v5z"/>'],
  ['Redo', 'sff.element.redoAsset', '<path fill="#ffb947" stroke="#162737" d="m22 11-9-8v5Q2 8 2 21q4-7 11-7v5z"/>'],
  ['Previous sprite', 'sff.element.previous', '<path d="m15 5-8 7 8 7"/>'],
  ['Next sprite', 'sff.element.next', '<path d="m9 5 8 7-8 7"/>'],
  ['Fit', 'sff.element.fit', zoomIcons.fit],
  ['100%', 'sff.element.actual', zoomIcons.actual],
  ['Zoom out', 'sff.element.sffZoomOut', zoomIcons.out],
  ['Zoom in', 'sff.element.sffZoomIn', zoomIcons.in],
  ['Center view', 'sff.element.resetView', '<circle cx="12" cy="12" r="7"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/>'],
  ['Axis', 'sff.element.axisToggle', '<path d="M3 12h18M12 3v18" stroke="#9ec7f0"/><circle cx="12" cy="12" r="3" fill="#ffb947" stroke="#162737"/>', 'showAxis'],
  ['Grid', 'sff.element.showGrid', '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M9 3v18m6 0V3M3 9h18m0 6H3"/>', 'showGrid'],
  ['Guide lines', 'sff.view.guides', require('./preview_guides').icon, 'previewGuidesToggle'],
  ['Transparency', 'sff.element.showTransparency', '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path fill="currentColor" d="M3 3h9v9H3zM12 12h9v9h-9z"/>', 'showTransparency'],
  ['Reset layout', 'shared.special.reset-layout', '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>']
];

const GROUPS = [
  ['File & source', [
    ['Open Entity…', null, 'entity'], ['New SFF…', 'command.sff.createNew'], ['Open SFF…', 'command.sff.openViewer'],
    ['Save SFF', null, 'saveFile'], ['Save SFF As…', null, 'copyFile'], ['Recovery / History', null, 'recovery'],
    ['Create backup…', 'shared.backup'], ['Asset Auto Save', 'shared.autosave'],
    ['Choose Character DEF…', null, 'owner'], ['Open connected AIR', null, 'animationViewer'], ['Restore Closed Entity…', null, 'restore']
  ]],
  ['Proof & palette', [
    ['Transparency proof', 'sff.element.showTransparency'], ['Pin Current Sprite', null, 'pin'],
    ['Align With Onion Skin…', null, 'onion'], ['Export proof preview PNG…', 'sff.element.exportPreviewPng'],
    ['Apply Palette Preview', 'sff.element.applyPalettePreview'], ['Use Selected Sprite Palette', 'sff.element.useSpritePalette'],
    ['Compare ACT…', 'sff.element.compareAct'], ['Audit Palette Setup', 'sff.element.auditPalettes'],
    ['Palette Workshop…', null, 'paletteWorkshop']
  ]]
];
const CAPTIONS = { 'New SFF…': 'New', 'Open SFF…': 'Open', 'Save SFF': 'Save', 'Save SFF As…': 'Save As', 'Previous sprite': 'Previous', 'Next sprite': 'Next', 'Center view': 'Center' };

function escapeHtml(value) {
  return value.replace(/[&"]/g, character => character === '&' ? '&amp;' : '&quot;');
}

function html(menuDefinitions) {
  const canonical = new Set(menuDefinitions.flatMap(group => group.items.map(item => item.id)));
  const icons = [...FILE_ICONS.map(([label, option, icon]) => [label, '', icon, '', option]), ...VIEW_ICONS].map(([label, key, icon, toggle, option]) => {
    const action = key ? `data-toolbar-icon-action="${key}"` : `data-sff-viewer-option="${option}"`;
    return `<button type="button" ${action} data-viewer-color-swatch="true" aria-label="${label}" title="${label}"${toggle ? ` data-sff-proof-toggle="${toggle}" aria-pressed="false"` : ''}><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true" focusable="false">${icon}</svg><span data-sff-viewer-caption>${CAPTIONS[label] || label}</span></button>`;
  }).join('');
  const disclosures = GROUPS.map(([label, entries]) => {
    const name = escapeHtml(label);
    const commands = entries.flatMap(([text, key, operation]) => {
      if (key && !canonical.has(key)) return [];
      const route = operation ? `data-sff-viewer-option="${operation}"` : `data-toolbar-action-alias="${key}"`;
      return `<button type="button" role="menuitem" ${route} aria-disabled="true">${escapeHtml(text)}</button>`;
    }).join('');
    return `<details class="viewer-dropdown"><summary aria-haspopup="menu">${name}</summary><div role="menu" aria-label="${name}">${commands}</div></details>`;
  }).join('');
  return `<div data-sff-viewer-toolbar role="toolbar" aria-label="SFF Viewer tools"><span data-sff-viewer-label>Viewer</span><span data-sff-viewer-icons>${icons}</span><span data-sff-viewer-disclosures>${disclosures}</span><span data-sff-viewer-status class="ikm-sr-only" role="status"></span></div>`;
}

function client(doc) {
  const row = doc.querySelector('[data-sff-viewer-toolbar]');
  if (!row) return;
  const selectors = {
    newFile: '[data-toolbar-action-id="command.sff.createNew"]',
    openFile: '[data-toolbar-action-id="command.sff.openViewer"]',
    saveFile: '[data-sff-file-action="save"]',
    copyFile: '[data-sff-file-action="copy"]',
    entity: '[data-sff-header-entities] [data-entity-open]',
    owner: '#chooseCharacterOwner', restore: '[data-sff-header-entities] [data-entity-restore]',
    recovery: '[data-universal-slot="recovery"]', pin: '#pinCurrent', onion: '#alignWithOnionSkin'
  };
  globalThis.ikemakerSffRowRoute = action => {
    if (!Object.hasOwn(selectors, action)) return globalThis.ikemakerSffDestination?.option(action);
    const node = doc.querySelector(selectors[action]);
    const reason = !node || node.hidden || node.disabled || node.getAttribute('aria-disabled') === 'true'
      ? node?.getAttribute('aria-description') || node?.title || 'This control is unavailable in the current SFF Viewer.' : '';
    return { reason, title: ['saveFile', 'copyFile'].includes(action) ? node?.title : '', run: () => {
      if (reason) return;
      if (action === 'restore') {
        const details = node.closest('details');
        if (!details) return;
        details.open = true;
        node.focus();
        try { node.showPicker?.(); } catch (_) { /* The focused select still works from the keyboard. */ }
      } else node.click();
    } };
  };
  const syncPressed = () => {
    for (const button of row.querySelectorAll('[data-sff-proof-toggle]')) {
      const input = doc.getElementById(button.dataset.sffProofToggle);
      if (input) button.setAttribute('aria-pressed', String(input.checked));
    }
  };
  doc.addEventListener('change', syncPressed);
  doc.addEventListener('click', () => queueMicrotask(syncPressed), true);
  row.addEventListener('click', event => {
    const control = event.target.closest('[data-toolbar-icon-action]');
    if (globalThis.ikemenSffRequestHistory ||
        !['sff.element.undoAsset', 'sff.element.redoAsset'].includes(control?.dataset.toolbarIconAction) ||
        globalThis.ikemenSffBindingCanChange?.(false) !== false) return;
    event.stopImmediatePropagation();
    row.querySelector('[data-sff-viewer-status]').textContent = 'Save or discard pending SFF edits before using saved history.';
  }, true);
  queueMicrotask(() => {
    syncPressed();
    const observer = new MutationObserver(() => doc.dispatchEvent(new Event('ikemaker-toolbar-state-changed')));
    for (const id of ['previous', 'next', 'fit', 'actual', 'resetView', 'axisToggle', 'showGrid', 'showTransparency']) {
      const native = doc.getElementById(id);
      if (native) observer.observe(native, { attributes: true, attributeFilter: ['disabled', 'title'] });
    }
  });
}

module.exports = { html, client };
