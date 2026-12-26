'use strict';
/*
 * The panes of Make / edit template on the shared dock (palette_dock.js), step by step.
 * Every pane is made of the page's own live controls. Controls that belong together get one wrapper inside their own parent, so each
 * handler, draft and lookup keeps working; nothing is copied. A control this file does not know goes to "Sprite bank & more", never away.
 * templateTask() runs in the webview, must stay self-contained, and uses these names of the page: activeMode, activeStep, session,
 * templateLayout, templateWorkspaceMode, templatePaletteOnly, templateSwatchDraft.
 */
function templateTask(doc, bridge) {
  const win = doc.defaultView, CELL = 'pwTemplateCell';
  const STEPS = {
    colors: ['tGroups', 'tRefs', 'tSource', 'tFilter', 'tImages', 'tTable'],
    image: ['tGroups', 'tRefs', 'tCanvas', 'tFilter', 'tImages', 'tPoses', 'tLines', 'tLook', 'tTable', 'tMore'],
    reviewImage: ['tCanvas', 'tFilter', 'tImages', 'tCheck', 'tLook', 'tColors', 'tInteg'],
    index: ['tGroups', 'tCanvas', 'tColors', 'tTable', 'tRows', 'tCheck', 'tPlan', 'tMaster', 'tOrganize'],
    finish: ['tCanvas', 'tSave', 'tCheck', 'tInteg', 'tPack'],
  };
  const PALETTE = {
    colors: STEPS.colors,
    index: ['tGroups', 'tRefs', 'tColors', 'tFilter', 'tImages', 'tTable', 'tRows', 'tPlan', 'tMaster', 'tOrganize'],
    finish: ['tFilter', 'tImages', 'tTable', 'tSave', 'tInteg', 'tPack'],
  };
  const only = () => templateWorkspaceMode === 'palette';
  const shown = id => ((only() ? PALETTE : STEPS)[activeStep] || []).includes(id);
  const contact = () => doc.getElementById('contact'), desk = () => contact()?.querySelector(':scope > .pw-template-desk'), section = () => desk()?.querySelector(':scope > [data-template-canvas]');
  const settings = () => section()?.querySelector('.template-swatch-settings'), panel = () => doc.querySelector('#sections > .workflow-panel');
  const visible = node => node && !node.hidden && node.getClientRects().length;

  // One wrapper for controls that stand side by side in their own parent.
  function box(parent, name, nodes, before) {
    nodes = nodes.filter(Boolean);
    let node = parent?.querySelector(':scope > .' + name);
    if (!node) {
      if (!parent || !nodes.length) return null;
      node = doc.createElement('div'); node.className = name;
      if (before) parent.insertBefore(node, before); else if (nodes[0].parentNode === parent) nodes[0].before(node); else parent.append(node);
    }
    const loose = nodes.filter(item => !node.contains(item));
    if (loose.length) node.append(...loose);
    return node;
  }
  function editor() {
    const fieldset = settings(), authoring = fieldset?.querySelector('.template-palette-authoring');
    if (!authoring) return;
    const groups = authoring.querySelector('.compact-template-groups'), side = authoring.querySelector('.template-organized-palette')?.closest('section'), bank = authoring.querySelector('.template-palette-bank')?.closest('section');
    if (side && !side.querySelector(':scope > .tp-groups')) {
      const all = [...side.children], first = all.findIndex(node => node.tagName === 'B' && node.textContent === 'Named groups'), last = all.findIndex(node => node.matches('.actions'));
      if (groups && first >= 0 && last > first) box(side, 'tp-groups', all.slice(first, last + 1));
    }
    if (side) {
      box(side, 'tp-table', [...side.children].filter(node => !node.matches('.tp-groups,.tp-table')));
      // The palette that guides the order, and its note, belong to the table. The drag hint belongs to the groups.
      for (const node of [...authoring.children]) if (node !== side && node !== bank) side.querySelector(':scope > ' + (/^Drag an exact color/.test(node.textContent) ? '.tp-groups' : '.tp-table'))?.append(node);
      tableBar(side.querySelector(':scope > .tp-table'), authoring);
      const groupBox = side.querySelector(':scope > .tp-groups'), create = authoring.querySelector('.template-palette-create');
      groupBox?.querySelector(':scope > .actions')?.classList.add('tp-foot');
      if (create && groupBox && create.parentElement !== groupBox) groupBox.querySelector(':scope > .tp-foot')?.before(create);
    }
    bank?.classList.add('tp-colors');
    // Swatch image settings: rows on the canvas and the padding color. The rest of the fieldset reports coverage and closes the project.
    const loose = [...fieldset.children].filter(node => node !== authoring && node.tagName !== 'LEGEND' && !node.matches('[data-template-swatch-draft-note],.tp-rows,.palette-only-output'));
    box(fieldset, 'tp-rows', loose.filter(node => !node.matches('.template-project-checkpoint,#templateSwatchCoverage')));
    for (const note of fieldset.querySelectorAll('.tp-rows .template-filler-settings > .muted')) { if (note.textContent) note.parentElement.title = note.textContent; note.hidden = true; }
    const look = fieldset.querySelector('.tp-rows > details');
    if (look && !look.dataset.tpOpen) { look.dataset.tpOpen = 'true'; look.open = true; }
  }

  // ---- the index table: cell size of its own, a slot to type, and arrow keys
  const cellSize = () => { let size = 0; try { size = Number(bridge.getState()?.[CELL]); } catch {} return size >= 8 && size <= 40 ? size : 14; };
  function sizeCells(node, size) { node.style.setProperty('--tp-cell', size + 'px'); }
  const say = (table, text) => { const note = table.parentElement.querySelector('[data-organized-palette-drag-status]'); if (note) note.textContent = text; };
  const label = cell => String(cell?.getAttribute('aria-label') || '').split(' · Drag')[0];
  // The same move the table's own drag makes. The color ends exactly at the slot that was asked for, unless its slot is retained.
  function moveTo(table, authoring, colorId, to, at = -1) {
    const cells = [...table.children], from = at > 0 ? at : cells.findIndex(cell => cell.dataset.colorId === colorId), goal = cells[to];
    if (from < 0 || !goal || to === from) return;
    if (to === 0) return say(table, 'Index 0 is the protected transparent/background color and cannot be replaced.');
    const own = authoring._ikemakerPlaceSlot?.(from, to);
    if (own) { win.setTimeout(() => { say(table, own); [...table.children][to]?.focus({ preventScroll: true }); }, 30); return; }
    if (!goal.dataset.colorId) return say(table, 'Slot ' + to + (goal.classList.contains('reserved-filler-cell') ? ' is padding.' : ' is free, outside every group.') + ' Nothing moved.');
    const target = goal.dataset.colorId;
    if (!authoring._ikemakerMoveOrganizedColor?.(colorId, to < from ? target : '', to < from ? '' : target)) return say(table, 'Create a named group before reordering colors.');
    win.setTimeout(() => {
      const now = [...table.children], at = now.findIndex(cell => cell.dataset.colorId === colorId);
      say(table, templateLayout?.indexDraft?.retainCompletedIndices ? 'Moved ' + colorId + ' in the group. Completed palette indices are retained, so its slot does not change.' : 'Slot ' + from + ' → ' + at + '. ' + label(now[at]).split(' · ')[1] + ' follows. Apply groups when the arrangement is ready.');
      now[at]?.focus({ preventScroll: true });
    }, 30);
  }
  function tableBar(host, authoring) {
    const table = host?.querySelector('.template-organized-palette');
    if (!table) return;
    let bar = host.querySelector(':scope > .tp-table-bar');
    if (!bar) {
      bar = doc.createElement('div'); bar.className = 'tp-table-bar';
      bar.innerHTML = '<label>Cells <input type="range" min="8" max="40" step="1" data-tp-cell aria-label="Palette table cell size"><output></output></label><label>Slot <input type="number" min="1" max="255" data-tp-slot aria-label="Move the selected color to slot" title="Type a slot and press Enter to move the selected color there"></label>';
      host.prepend(bar);
      const size = bar.querySelector('[data-tp-cell]'), slot = bar.querySelector('[data-tp-slot]');
      const set = value => { size.value = value; size.nextElementSibling.textContent = value + ' px'; sizeCells(host, value); };
      set(cellSize());
      size.oninput = () => set(Number(size.value));
      size.onchange = () => { try { bridge.setState({ ...(bridge.getState() || {}), [CELL]: Number(size.value) }); } catch {} };
      slot.onchange = () => {
        const chosen = table.querySelector('[data-tp-chosen]'), to = Number(slot.value);
        if (!chosen) return say(table, 'Select a color in the table first.');
        if (!Number.isInteger(to) || to < 0 || to > 255) return say(table, 'Type a slot from 1 to 255. Nothing moved.');
        moveTo(table, authoring, chosen.dataset.colorId, to, [...table.children].indexOf(chosen));
      };
      // Arrow keys walk the table; with Alt they move the color. Tab enters the table once.
      table.addEventListener('keydown', event => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }[event.key], cells = [...table.children], at = cells.indexOf(event.target);
        if (!step || at < 0 || event.ctrlKey || event.metaKey) return;
        event.preventDefault(); event.stopPropagation();
        if (event.altKey) { if (cells[at].dataset.colorId && cells[at + step]) moveTo(table, authoring, cells[at].dataset.colorId, at + step, at); return; }
        for (let to = at + step; cells[to]; to += step) if (!cells[to].disabled) { cells[to].focus({ preventScroll: false }); return; }
      });
      new win.MutationObserver(() => win.setTimeout(() => mark(authoring))).observe(table, { childList: true });
    }
    // The standing hint goes to the table's own title, so that the line under it is free for what just happened.
    const note = host.querySelector('[data-organized-palette-drag-status]'), load = [...host.querySelectorAll(':scope > button')].find(node => node.textContent.startsWith('Load palette for visual')), tip = load?.nextElementSibling;
    if (note && note.textContent.startsWith('Drag any color')) { table.title = note.textContent + ' Arrow keys walk the table, Alt with an arrow key moves the color.'; note.textContent = ''; }
    if (tip?.textContent.startsWith('Load an exact')) { load.title = tip.textContent; tip.hidden = true; }
    mark(authoring);
  }
  // The selected colors carry the same mark in the table, the groups and the source colors.
  function mark(authoring) {
    const table = authoring.querySelector('.template-organized-palette');
    if (!table?.isConnected) return;
    const chosen = new Set([...authoring.querySelectorAll('.template-palette-bank .selected')].map(node => node.dataset.colorId)), slot = authoring.querySelector('[data-tp-slot]');
    const slots = authoring._ikemakerTableSlots?.();
    let first = null;
    [...table.children].forEach((cell, index) => {
      const on = slots?.size ? slots.has(index) : chosen.has(cell.dataset.colorId);
      if (on !== cell.hasAttribute('data-tp-chosen')) cell.toggleAttribute('data-tp-chosen', on);
      if (on) first ||= cell;
    });
    const stop = first || [...table.children].find(cell => !cell.disabled);
    for (const cell of table.children) { const tab = cell === stop ? 0 : -1; if (cell.tabIndex !== tab) cell.tabIndex = tab; }
    if (slot && doc.activeElement !== slot) { slot.value = first ? [...table.children].indexOf(first) : ''; slot.disabled = !first; }
  }

  function canvas() {
    const root = section(), work = root?.querySelector(':scope > .template-canvas-workspace');
    if (!work) return;
    if (root.hidden) root.hidden = false;
    const board = root.querySelector('[data-layout-board]')?.parentElement;
    if (board && !board.closest('.tp-canvas')) {
      const place = doc.createElement('div'); place.className = 'tp-place';
      place.append(...[root.querySelector('.template-exact-fields'), doc.getElementById('templateImagePositionStatus'), root.querySelector('.template-float-open')].filter(Boolean));
      const shell = doc.createElement('div'); shell.className = 'tp-canvas'; board.before(shell); shell.append(place, board);
    }
    const loose = [...root.children].filter(node => node !== work && node.tagName !== 'H3' && !/(^| )tp-/.test(node.className)), take = test => { const found = loose.filter(test); for (const node of found) loose.splice(loose.indexOf(node), 1); return found; };
    const lines = take(node => node.matches('.template-border-tools'))[0];
    lines?.classList.add('tp-lines');
    const saves = ['saveTemplateSheet', 'saveTemplateLayeredPsd', 'saveTemplateMergedImage'].map(id => root.querySelector('#' + id));
    const look = take(node => node.querySelector?.('#templateBackgroundMode'));
    box(root, 'tp-save', [...saves.filter(node => node && !node.closest('.tp-save')), ...take(node => node.matches('.template-output-actions'))]);
    box(root, 'tp-look', look);
    box(root, 'tp-check', take(node => node.querySelector?.('#continueTemplatePaletteOrdering') || node.tagName === 'P' || node.matches('.ikm-help-trigger')));
    if (loose.length) box(root, 'tp-more', loose);
    const cover = settings()?.querySelector(':scope > #templateSwatchCoverage'), check = root.querySelector(':scope > .tp-check');
    if (cover && check) check.prepend(cover);
    // Finishing or closing the project belongs with saving it, on both routes.
    const keep = settings()?.querySelector('.template-project-checkpoint'), saves2 = only() ? root.querySelector('.palette-only-output') : root.querySelector(':scope > .tp-save');
    const done = keep?.querySelector('button');
    if (done && !done.dataset.tpExport) { done.dataset.tpExport = 'true'; done.textContent = 'Export…'; done.title = 'All formats and their options'; done.onclick = () => openTemplateExport(done); }
    if (keep && saves2 && !saves2.contains(keep)) saves2.append(keep);
    const go = root.querySelector('#continueTemplatePaletteOrdering');
    if (go && go.textContent === 'Continue to palette ordering') { go.textContent = 'Approve image & order'; go.title = 'Confirms this image and its named swatches as the ones to index. A later change to either asks again.'; }
  }
  // The gallery with its page buttons, and the filters above it.
  function gallery() {
    const host = desk(), grid = host?.querySelector('div.contact'), pager = host?.querySelector('nav.contact-pager-above');
    if (!grid || !pager) return;
    const shell = box(host, 'tp-images', [pager, grid]), tools = pager.querySelector('.pw-thumb-tools'), bank = contact().querySelector('.template-thumbnail-color-filter');
    if (tools || !host.querySelector(':scope > .tp-filter')) box(host, 'tp-filter', [tools, bank], shell); else if (bank) host.querySelector(':scope > .tp-filter').append(bank);
    if (bank && !bank.open) bank.open = true;
    const refs = shell.querySelector('section.pw-ref');
    if (refs) shell.before(refs);
    const starter = contact().querySelector(':scope > .template-image-starter');
    if (starter?.hidden) starter.hidden = false;
  }
  // Review colors: the source image with its cleanup, and the review of the contact sheet.
  function source() {
    const host = contact();
    let shell = host.querySelector(':scope > .tp-source');
    if (!shell) {
      const nodes = [...host.children].filter(node => node.dataset.sourceModeHidden === 'true');
      if (!nodes.length) return;
      shell = doc.createElement('div'); shell.className = 'tp-source'; host.prepend(shell); shell.append(...nodes);
    }
    for (const node of shell.children) if (node.hidden && node.dataset.sourceModeHidden) node.hidden = false;
  }
  // The session's own buttons and its status line stay in reach on every step. The live ones stay where the page looks for them;
  // these stand in for them, press them and show what they say.
  let watched = null, watcher = null;
  function sessionLine(line) {
    const seen = doc.querySelector('.tp-source > .large-preview'), told = doc.querySelector('.tp-source > .source-preview-explanation');
    if (seen && told && !seen.title) seen.title = told.textContent;
    const body = doc.querySelector('[data-body="sources-preflight"]');
    if (!line || !body) return;
    let holder = line.querySelector('.tp-session');
    if (!holder) { holder = doc.createElement('span'); holder.className = 'tp-session'; line.append(holder); }
    for (const [id, text] of [['saveImageSession', 'Save session…'], ['closeImageSession', 'Close…']]) {
      const live = body.querySelector('#' + id);
      let button = holder.querySelector('[data-tp-for=' + id + ']');
      if (!live) { button?.remove(); continue; }
      if (!button) { button = doc.createElement('button'); button.type = 'button'; button.dataset.tpFor = id; button.textContent = text; button.onclick = () => doc.getElementById(id)?.click(); holder.append(button); }
      if (button.disabled !== live.disabled) button.disabled = live.disabled;
      button.title = live.title || live.textContent.trim(); button.setAttribute('aria-label', live.textContent.trim());
    }
    const status = body.querySelector('#collectiveStatus'), guide = panel()?.querySelector('.step-guide');
    if (!status || !guide) return;
    let note = guide.querySelector('.tp-status');
    if (!note) { note = doc.createElement('p'); note.className = 'tp-status'; note.setAttribute('role', 'status'); guide.append(note); }
    const copy = () => { const text = status.hidden ? '' : status.textContent, shown = panel()?.querySelector('.step-guide > .tp-status'); if (shown && shown.textContent !== text) { shown.textContent = text; shown.title = text; } };
    copy();
    if (watched !== status) { watcher?.disconnect(); watched = status; watcher = new win.MutationObserver(copy); watcher.observe(status, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }
  }
  const part = name => () => { const node = panel()?.querySelector(':scope > details[data-section=' + name + ']'); return node && !node.hidden ? node : null; };
  const inside = (id, find) => () => shown(id) ? find() || null : null;
  const fold = null, LATER = ['tPlan', 'tMaster', 'tOrganize', 'tInteg', 'tPack'];
  // The height a pane's own content asks for.
  const content = node => {
    let end = 0; const top = node.getBoundingClientRect().top - node.scrollTop;
    for (const child of node.children) if (child.getClientRects().length && win.getComputedStyle(child).position !== 'absolute') end = Math.max(end, child.getBoundingClientRect().bottom - top);
    return Math.ceil(end) + 5;
  };
  const template = {
    route: 'template',
    host: node => node.parentElement,
    origin(host) {
      const above = [...host.querySelectorAll(':scope > .workflow-panel > :is(.step-guide,.tpl-choices,.ikm-catalog-switch)')].filter(visible).map(node => node.getBoundingClientRect().bottom);
      return { x: 10, y: Math.round(Math.max(0, ...above) - host.getBoundingClientRect().top) + 3, gap: 0 };
    },
    ready: () => activeMode === 'template' && activeStep !== 'source' && !panel()?.hasAttribute('data-catalog-shown') && Boolean(templateLayout && section() && (only() ? PALETTE : STEPS)[activeStep]) && doc.body.dataset.templateCanvasFloated !== 'true',
    panes: [
      { id: 'tGroups', title: 'Swatch groups', find: inside('tGroups', () => settings()?.querySelector('.tp-groups')) },
      { id: 'tRefs', title: 'Reference thumbnails', find: inside('tRefs', () => desk()?.querySelector('section.pw-ref')) },
      { id: 'tSource', title: 'Source image & cleanup', find: inside('tSource', () => contact()?.querySelector(':scope > .tp-source')) },
      { id: 'tCanvas', title: 'Image canvas', find: inside('tCanvas', () => section()?.querySelector('.tp-canvas')) },
      { id: 'tColors', title: 'Source colors', find: inside('tColors', () => settings()?.querySelector('.tp-colors')) },
      { id: 'tFilter', title: 'Color filters', find: inside('tFilter', () => desk()?.querySelector(':scope > .tp-filter')) },
      { id: 'tImages', title: 'Images', find: inside('tImages', () => desk()?.querySelector(':scope > .tp-images')) },
      { id: 'tPoses', title: 'Poses', find: inside('tPoses', () => contact()?.querySelector(':scope > .template-image-starter')) },
      { id: 'tLines', title: 'Separator lines', find: inside('tLines', () => section()?.querySelector(':scope > .tp-lines')) },
      { id: 'tLook', title: 'Canvas appearance', find: inside('tLook', () => section()?.querySelector(':scope > .tp-look')) },
      { id: 'tTable', title: 'Palette table', find: inside('tTable', () => settings()?.querySelector('.tp-table')) },
      { id: 'tRows', title: 'Swatch rows & padding', find: inside('tRows', () => settings()?.querySelector(':scope > .tp-rows')) },
      { id: 'tCheck', title: 'Image approval', find: inside('tCheck', () => section()?.querySelector(':scope > .tp-check')) },
      { id: 'tSave', title: 'Save & export', find: inside('tSave', () => only() ? section()?.querySelector('.palette-only-output') : section()?.querySelector(':scope > .tp-save')) },
      { id: 'tMore', title: 'Sprite bank & more', find: inside('tMore', () => section()?.querySelector(':scope > .tp-more')) },
      { id: 'tPlan', title: 'Review & build', find: inside('tPlan', part('plan-build')) },
      { id: 'tMaster', title: 'Master palette layout', find: inside('tMaster', part('topology-layout')) },
      { id: 'tOrganize', title: 'Organize color indexes', find: inside('tOrganize', part('organize')) },
      { id: 'tInteg', title: 'Integrity & master', find: inside('tInteg', part('integrity')) },
      { id: 'tPack', title: 'Export palette pack', find: inside('tPack', part('advanced-export')) },
    ],
    zones: { left: ['tGroups', 'tRefs'], center: ['tSource', 'tCanvas', 'tColors', 'tFilter', 'tImages'], right: ['tPoses', 'tLines', 'tLook', 'tCheck', 'tSave', 'tRows', 'tTable', 'tMore'], bottom: LATER },
    fixed: { tColors: content, tFilter: content, tPoses: node => Math.min(content(node), 100), tLines: content, tLook: content, tCheck: node => Math.min(content(node), 128), tRows: content, tTable: content, tSave: content },
    share: { tCanvas: 5, tImages: 3, tSource: 6, tGroups: 3, tRefs: 2 },
    keep: 'tTable',
    wide: { tGroups: 266, tRefs: 266, tPoses: () => cellSize() * 16 + 60, tLines: 284, tLook: 284, tTable: () => Math.max(250, cellSize() * 16 + 40), tRows: 284, tCheck: 284, tSave: 284, tMore: 284, tColors: 284 },
    low: 170,
    tall: { tCanvas: 440, tGroups: 320, tImages: 260, tFilter: 110, tTable: 340, tSource: 420 },
    shut: id => LATER.includes(id) || id === 'tMore' || id === 'tLook' && win.innerHeight < 1000 || ['tLines', 'tRows', 'tFilter'].includes(id) && win.innerHeight < 800,
    tray: { title: 'More index tools', ids: LATER },
    before() {
      const node = part('sources-preflight')();
      if (node && !node.open) node.open = true;
      doc.body.dataset.templateTask = 'true';
      editor(); canvas(); gallery(); source();
      if (typeof placeTemplateExport === 'function') placeTemplateExport();
      sessionLine(doc.querySelector('#sections > .tpl-steps'));
    },
    leave() { delete doc.body.dataset.templateTask; },
    names() {
      const facts = typeof templateStepFacts === 'function' ? templateStepFacts() : {}, swatches = templateLayout?.swatches || {}, count = settings()?.querySelectorAll('.compact-template-group').length;
      const table = settings()?.querySelector('.template-organized-palette'), used = table?.querySelectorAll('[data-color-id]').length || 0, pads = table?.querySelectorAll('.reserved-filler-cell').length || 0, chosen = table?.querySelector('[data-tp-chosen]');
      const canvasSize = templateLayout?.canvas, range = desk()?.querySelector('.contact-page-range')?.textContent.replace(/^Images /, '') || '', picked = settings()?.querySelectorAll('.template-palette-bank .selected').length;
      const draft = typeof templateDraftOpen === 'function' && Boolean(templateDraftOpen());
      return {
        tGroups: count ? count + (count === 1 ? ' group' : ' groups') + (draft ? ', not applied' : '') : '',
        tCanvas: canvasSize ? canvasSize.width + ' × ' + canvasSize.height + (facts.image?.text ? ', ' + facts.image.text + ' poses' : '') : '',
        tTable: chosen ? 'slot ' + [...table.children].indexOf(chosen) + ', ' + (label(chosen).split(' · ')[1] || '') : used + ' colors, ' + pads + ' padding, ' + Math.max(0, 255 - used - pads) + ' free',
        tColors: picked ? picked + ' selected' : (swatches.retainedColorCount || 0) + ' colors',
        tFilter: doc.querySelector('.tp-filter .pw-thumb-filter')?.textContent.replace(/^Filter:? ?/, '') || '',
        tImages: range,
        tRefs: (() => { const select = doc.querySelector('.pw-ref .pw-ref-page'); return select ? 'page ' + (Number(select.value) + 1) + ' of ' + select.options.length : ''; })(),
        tCheck: facts.reviewImage?.state === 'done' ? 'approved' : 'not approved',
        tSource: [doc.querySelector('.tp-source .current-image-name')?.textContent, (/^\d+×\d+ px/.exec(doc.querySelector('.tp-source .preview-caption .current-image-words')?.textContent.trim() || '') || [''])[0]].filter(Boolean).join(', '),
      };
    },
  };
  return { template };
}

const T = '#sections#sections[data-dock=template]';
const styles = `
${T}${T}{display:block!important;position:relative!important;height:var(--dk-desk,600px)!important;box-sizing:border-box!important;overflow:hidden!important}
${T}>.palette-desk{display:none!important}
${T}>.workflow-panel{display:flex!important;flex-wrap:wrap;align-items:center;align-content:flex-start;gap:0 6px;position:static!important;margin:0!important;padding:0!important;border:0!important;height:auto!important;overflow:visible!important}
${T}>.workflow-panel>.ikm-catalog-switch{display:flex;width:auto!important}
${T}>.workflow-panel>:is(.ikm-catalog-switch,.step-guide,.tpl-choices){flex:0 1 auto;margin:0!important;border:0!important;padding:1px 0!important}
${T}>.workflow-panel>.step-guide{order:9;flex:1 1 0!important;min-width:120px!important;height:26px;flex-wrap:nowrap!important;overflow:hidden}
${T}>.workflow-panel>.step-guide h2{display:none}
${T}>.workflow-panel>.step-guide>p{flex:0 1 auto;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${T}>.workflow-panel>.step-guide>.tp-status{flex:1 1 0;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${T}>.workflow-panel>details[data-section]{order:20;flex:1 1 100%;min-width:0}
${T}>.workflow-panel>details[data-section]:not([data-section=sources-preflight],.pw-docked){display:none!important}
${T} :is([data-section=sources-preflight],[data-body=sources-preflight],#contact,.pw-template-desk,[data-template-canvas],.template-canvas-workspace,.template-canvas-palette-panel,.template-swatch-settings,.template-palette-authoring,.template-palette-authoring>section:not(.pw-docked)){display:block!important;position:static!important;contain:none!important;container-type:normal!important;transform:none!important;overflow:visible!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;background:none!important}
${T} [data-section=sources-preflight]>summary,${T} [data-body=sources-preflight]>:not(#contact),${T} #contact>:not(.pw-template-desk,.pw-docked){display:none!important}
${T} .pw-template-desk>:not([data-template-canvas],.pw-docked),${T} [data-template-canvas]>:not(.template-canvas-workspace,.pw-docked),${T} .template-canvas-workspace>:not(.template-canvas-palette-panel,.pw-docked),${T} .template-canvas-palette-panel>:not(.template-swatch-settings,.pw-docked),${T} .template-swatch-settings>:not(.template-palette-authoring,.pw-docked),${T} .template-palette-authoring>section:not(.pw-docked)>:not(.pw-docked),${T} .template-palette-authoring>:not(section){display:none!important}
${T} .pw-docked{font-size:12px}
${T} .pw-docked :is(button,select,input:not([type=color],[type=range],[type=checkbox])){min-height:22px;font-size:12px}
${T} .pw-docked button:not([data-color-id],[data-highlight],.template-organized-cell,.pw-ref-item,.pw-ref-caption,.ikm-help-trigger){height:auto;padding:1px 6px}
${T} .tp-canvas.pw-docked{display:flex!important;flex-direction:column;overflow:hidden!important;gap:3px}
${T} .tp-canvas>:last-child{flex:1 1 0;min-height:0!important;max-height:none!important;height:auto!important;overflow:auto!important;width:auto!important;margin:0!important}
${T} .tp-place{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;flex:none}
${T} .tp-place>.template-float-open,${T} .tp-place>#templateExport{flex:none;width:auto;margin:0;white-space:nowrap}
${T} .tp-place>.template-float-open>button{flex:none;white-space:nowrap}
/* Keep the two appearances independent of the toolbar's fallback text. */
.template-float-open>button>.template-float-icon{display:none!important}
html[data-ikm-action-labels="icons"] .template-float-open>button>[data-ikm-action-label]:not(.template-float-icon){display:none!important}
html[data-ikm-action-labels="icons"] .template-float-open>button>.template-float-icon{display:inline-block!important;font-size:16px!important;line-height:1}
${T} .tp-place .template-exact-fields{display:flex!important;flex-wrap:wrap;align-items:center;gap:2px 6px;margin:0;padding:0;border:0;min-width:0}
${T} .tp-place .template-exact-fields>legend{display:none}
${T} .tp-place .template-exact-fields>div{display:flex;align-items:center;gap:4px}
${T} .tp-place input[type=number]{width:62px}
${T} .tp-place>p{flex:1 1 100px;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${T} .tp-images.pw-docked{display:flex!important;flex-direction:column;overflow:hidden!important;gap:3px}
${T} .tp-images>nav{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-start;gap:3px;padding:0;margin:0;border:0}
${T} .tp-images .pw-ref-toggle{display:none}
${T} .tp-images>.contact{flex:1 1 0;min-height:0;overflow:auto;display:grid!important;grid-template-columns:repeat(auto-fill,minmax(var(--tp-thumb,120px),1fr))!important;grid-auto-rows:max-content!important;gap:3px;align-content:start;margin:0;padding:0}
${T} section.pw-ref .pw-ref-card{min-width:0;width:auto!important}
#contact[data-thumb-size=small] .tp-images article{position:relative;min-width:0;padding:2px}
#contact[data-thumb-size=small] .tp-images article>img{display:block;width:100%!important;height:36px!important}
#contact[data-thumb-size=small] .tp-images article>.pw-thumb-counts{display:none}
#contact[data-thumb-size=small] .tp-images article>label{position:absolute;left:1px;top:1px;width:15px;height:15px;margin:0;overflow:hidden;font-size:0}
#contact[data-thumb-size=small] .tp-images article>label>input{width:13px;height:13px;margin:1px}
#contact[data-thumb-size=small] .tp-images article>details{margin:0;padding:0;border:0}
#contact[data-thumb-size=small] .tp-images article>details:not([open])>summary{position:absolute;right:1px;top:1px;box-sizing:border-box;width:15px;height:15px;min-height:0;margin:0;padding:0 0 0 2px;overflow:hidden;white-space:nowrap;font-size:11px;line-height:15px}
#contact[data-thumb-size=small] .tp-images article:has(>details[open]){grid-column:1/-1;display:grid;grid-template-columns:120px 1fr;gap:4px}
#contact[data-thumb-size=small] .tp-images article>details[open]>*{display:inline-block;margin:1px 3px}
#contact[data-thumb-size=medium] .tp-images{--tp-thumb:84px}
/* R87: the scrollbar's room is always reserved, and a size above the minimum applies to this pane only. */
.tp-images>.contact{scrollbar-gutter:stable}
#contact[data-thumb-px][data-thumb-size] .tp-images{--tp-thumb:var(--pw-thumb-px)}
#contact[data-thumb-px][data-thumb-size] .tp-images article>img{height:var(--pw-thumb-img)!important}
#contact[data-thumb-px] .pw-template-desk:not(:has(.tp-images))>div.contact{grid-template-columns:repeat(auto-fill,minmax(var(--pw-thumb-px),1fr));scrollbar-gutter:stable}#contact[data-thumb-size=small] .tp-images{--tp-thumb:52px}
${T} .tp-filter .pw-thumb-tools{display:flex;flex-wrap:wrap;align-items:center;gap:3px 8px;margin:0}
${T} .tp-filter .pw-thumb-tools>p{margin:0}
${T} .tp-filter .pw-thumb-tools :is(label,.pw-thumb-focus,.pw-thumb-filter){display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
${T} .tp-filter .pw-thumb-tools button[aria-pressed=true]{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px;font-weight:600}
${T} .tp-filter>details{margin:3px 0 0;border:0}
${T} .tp-filter .selected-color-focus,${T} .tp-filter #colorBank p.muted,${T} .tp-filter>details .ikm-help-trigger,${T} .tp-filter #colorBank>.color-inventory~.ikm-help-trigger{display:none!important}
${T} .tp-filter .compact-color-table{display:flex!important;flex-wrap:wrap;gap:2px;margin:0;padding:0}
${T} .tp-filter .compact-color-table>*{width:20px!important;height:20px!important;min-width:0!important;min-height:0!important;margin:0!important}
${T} .tp-filter>details>summary,${T} .tp-filter #colorBank>details>summary{display:none}
${T} .tp-filter #colorBank,${T} .tp-filter #colorBank>details{margin:0;padding:0;border:0}
${T} section.pw-ref.pw-docked{display:flex!important;flex-direction:column;overflow:hidden!important;gap:3px}
${T} section.pw-ref>.pw-ref-status{display:none}
${T} section.pw-ref>.pw-ref-bar{flex:none;gap:3px}
${T} section.pw-ref>.pw-ref-grid.pw-ref-grid{flex:1 1 0!important;width:auto!important;min-height:0;max-height:none!important;display:grid!important;grid-auto-flow:row!important;grid-template-columns:repeat(auto-fill,minmax(var(--pw-ref-size,56px),1fr))!important;grid-auto-columns:auto!important;grid-auto-rows:max-content!important;align-content:start!important;gap:3px;overflow:auto}
${T} section.pw-ref .pw-ref-item{min-width:0;max-width:none!important;width:auto!important}
${T} section.pw-ref .pw-ref-item img{height:calc(var(--pw-ref-size,56px) - 10px);max-width:100%}
${T} section.pw-ref .pw-ref-caption{max-width:100%;overflow:hidden}
${T} .tp-groups.pw-docked{display:flex!important;flex-direction:column;overflow:hidden auto!important}
${T} .tp-groups>b{display:none}
${T} .tp-groups>.compact-template-groups{flex:1 0 110px;min-height:0;overflow:auto;align-content:start}
${T} .tp-groups>.tp-foot{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:3px;padding-top:3px;border-top:1px solid var(--vscode-panel-border,GrayText)}
${T} .tp-groups input[type=number]{width:52px}
${T} .tp-table>b{display:none}
${T} .tp-table-bar{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;margin-bottom:3px}
${T} .tp-table-bar>label{display:inline-flex;align-items:center;gap:4px}
${T} .tp-table-bar [type=range]{width:90px}${T} .tp-table-bar [type=number]{width:56px}
${T} .tp-table .template-organized-palette{display:grid!important;grid-template-columns:repeat(16,var(--tp-cell,14px))!important;gap:1px!important;width:max-content!important;max-width:none!important;padding:1px}
${T} .tp-table .template-organized-palette>button{width:var(--tp-cell,14px)!important;height:var(--tp-cell,14px)!important;min-width:0!important;min-height:0!important;padding:0!important;margin:0!important}
${T} [data-tp-chosen]{outline:2px solid var(--vscode-editor-background,Canvas);outline-offset:-3px;box-shadow:0 0 0 2px var(--vscode-focusBorder,Highlight);z-index:1;position:relative}
${T} .tp-table>p{margin:3px 0 0}
${T} .tp-table>p:empty,${T} .tp-table>.template-index-zero-note,${T} .tp-colors>b{display:none}
${T} .pw-docked .ikm-help-trigger{min-width:20px!important;width:20px!important;height:20px!important;min-height:20px!important;padding:0!important;border-color:transparent!important;background:none!important;font-size:0!important;justify-content:center;vertical-align:middle}
${T} .pw-docked .ikm-help-trigger>*{display:none!important}
${T} .pw-docked .ikm-help-trigger::before{display:inline!important;content:"\\24D8"!important;font:14px/1 "Segoe UI Symbol",sans-serif!important}
${T} :is(.tp-table,.template-image-starter)>.ikm-help-trigger{position:absolute;right:2px;top:3px}
${T} .tp-groups>.ikm-help-trigger{position:absolute;right:2px;bottom:3px}
${T} .compact-template-group{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto) auto;gap:2px 4px;padding:3px}
${T} .compact-template-group select{max-width:104px}
${T} .compact-template-group-actions{display:flex;flex-wrap:nowrap!important;gap:2px;margin:0;padding:0;justify-content:flex-start}
${T} .compact-template-group-actions>button{width:26px!important;min-width:26px!important;height:20px!important;min-height:20px!important;padding:0!important}
${T} .compact-template-group-actions>button>[data-ikm-action-label]{display:none!important}
${T} .compact-template-group-actions>button svg{display:inline-block!important}
${T} .compact-template-group-actions>i{flex:1}
${T} .tp-groups>.template-palette-create{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:3px;margin:0;padding-top:3px;border-top:1px solid var(--vscode-panel-border,GrayText)}
${T} .tp-groups>.template-palette-create>label{display:contents;font-size:0}
${T} .tp-groups>.template-palette-create :is(input,select){flex:1 1 90px;width:90px;min-width:0}
${T} .template-palette-focus{display:flex;flex-wrap:wrap;gap:3px;max-width:none!important;width:auto!important}
${T} .tp-lines.pw-docked{display:flex!important;flex-wrap:wrap;align-items:center;align-content:flex-start;gap:3px 6px}
${T} .tp-lines>.template-annotation-color{display:contents}
${T} .tp-lines label{display:inline-flex;align-items:center;gap:4px}
${T} .tp-lines input[type=number]{width:46px}${T} .tp-lines input[type=color]{width:36px;height:22px;padding:0}
${T} .tp-lines select{max-width:150px}
${T} .template-image-starter.pw-docked label{display:inline-flex;align-items:center;gap:4px;margin:0}${T} .template-image-starter.pw-docked input[type=number]{width:52px}
${T} .template-image-starter.pw-docked>.actions{display:flex;flex-wrap:wrap;gap:3px 8px;margin:0;padding-right:20px}
${T} .tp-lines>legend,${T} .template-output-actions>legend,${T} .palette-only-output>legend{display:none}
${T} :is(.tp-look,.tp-rows,.tp-save)>*{margin-block:2px}
${T} .tp-look>.actions{display:flex;flex-wrap:wrap;gap:4px 8px;margin:0}
${T} .tp-save.pw-docked{display:flex!important;flex-direction:column;align-items:stretch;gap:3px}
${T} .tp-save .template-output-actions{border:0;padding:0;margin:0}
${T} .tp-save .template-output-actions>.actions{display:flex;flex-direction:column;align-items:stretch;gap:3px}
${T} .tp-check.pw-docked{display:flex!important;flex-direction:column}${T} .tp-check.pw-docked[data-dock-closed]{display:none!important}${T} .tp-check>section{order:-1}${T} .tp-check>*{flex:none;margin:0 0 4px!important}
${T} .tp-check>section{display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:3px 6px!important}${T} .tp-check>section>button:not(.ikm-help-trigger){order:-1}${T} .tp-check>section>b{order:-2}
${T} .template-image-starter.pw-docked>h3{display:none}
${T} .template-image-starter.pw-docked>*{margin-block:2px}
${T} .tp-source>.open-template-canvas{display:none}
${T} .tp-source.pw-docked{display:flex!important;flex-wrap:wrap;align-items:center;align-content:flex-start;gap:3px 10px}
${T} .tp-source>:is(#currentImageStatus,.preview-caption,p.muted),${T} .tp-source .template-cleanup-toolbar>strong{display:none!important}
${T} .tp-source>.actions{display:inline-flex;flex-wrap:wrap;align-items:center;gap:3px 6px;margin:0;width:auto}
${T} .tp-source>.actions .chip{width:20px;height:20px}
${T} .tp-source>label{display:inline-flex;align-items:center;gap:4px;margin:0}
${T} .tp-source>details{flex:0 1 auto;margin:0;padding:0;border:0}${T} .tp-source>details[open]{flex-basis:100%}
${T} .tp-source>details>summary{padding:1px 4px;font-weight:400;background:none;border:0;min-height:0}
${T} .tp-source>.large-preview{order:9;flex:0 0 auto;max-width:100%;max-height:none!important}
#sections .tpl-steps .tp-session{display:inline-flex;gap:3px;flex:none}
@media(max-width:900px){${T}{overflow:visible!important}}
`;

module.exports = { templateTask, styles };
