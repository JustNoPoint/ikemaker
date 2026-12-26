'use strict';
/*
 * The panes of each Workshop task that uses palette_dock.js. dockTasks() returns { task: cfg }.
 * Color Separation: Tools & banks, Canvas, Palette list, Masks & layers, Remap pairs.
 * Masks & layers stand beside Remap pairs below the canvas and the list takes the full height on the right, until someone moves them.
 * dockTasks() runs in the webview and must stay self-contained.
 */
function dockTasks(doc) {
  const live = desk => desk.querySelector(':scope > details[data-section=live-edit]'), view = desk => live(desk)?.querySelector('.dual-bank-live > .live-preview');
  // Masks and layers share one pane: one wrapper in their own place, taken away again on the other tasks.
  function wrap(desk) {
    const shell = view(desk)?.querySelector('.sprite-stage-shell'), parts = ['masks', 'layers'].map(name => shell?.querySelector(':scope > [data-editor-section=' + name + ']')).filter(Boolean);
    if (!parts.length) return;
    let box = shell.querySelector(':scope > .pw-masks-pane');
    if (!box) { box = doc.createElement('div'); box.className = 'pw-masks-pane'; shell.append(box); }
    box.append(...parts);
  }
  function unwrap(desk) {
    for (const box of desk.querySelectorAll('.pw-masks-pane')) { const at = name => box.querySelector(':scope > [data-editor-section=' + name + ']'); box.replaceWith(...[at('layers'), at('masks')].filter(Boolean)); }
  }
  // Which sprite to show, and the saved original beside the draft, belong to the canvas.
  function lead(desk) {
    const body = live(desk)?.querySelector(':scope > .body'), canvas = view(desk);
    if (!canvas) return;
    const parts = [['.palette-associated-sprites', body], ['#paletteReturnOrigin', body], ['.live-ab-dock', canvas.parentElement]];
    const fresh = parts.map(([sel, from]) => [sel, from.querySelector(':scope > ' + sel)]).filter(part => part[1]);
    if (!fresh.length) return;
    let box = canvas.querySelector(':scope > .pw-canvas-lead');
    if (box) fresh.forEach(([sel]) => box.querySelector(':scope > ' + sel)?.remove()); else { box = doc.createElement('div'); box.className = 'pw-canvas-lead'; canvas.prepend(box); }
    for (const [sel, node] of fresh) if (sel === '.live-ab-dock') box.append(node); else box.insertBefore(node, box.querySelector(':scope > .live-ab-dock'));
  }
  function unlead(desk) {
    const box = view(desk)?.querySelector(':scope > .pw-canvas-lead');
    if (!box) return;
    const original = box.querySelector(':scope > .live-ab-dock');
    if (original) view(desk).before(original);
    live(desk).querySelector(':scope > .body').prepend(...box.children); box.remove();
  }
  // The drawing area takes the height its pane has left.
  function fit(desk) {
    const canvas = view(desk), port = canvas?.querySelector(':is(#spriteViewport,#tcViewport)');
    if (!port || canvas.classList.contains('sprite-viewer-expanded') || !port.getClientRects().length) return;
    const top = port.getBoundingClientRect().top - canvas.getBoundingClientRect().top + canvas.scrollTop;
    let end = port.getBoundingClientRect().bottom;
    for (const node of port.parentElement.children) if (!node.classList.contains('pw-masks-pane') && node.getClientRects().length) end = Math.max(end, node.getBoundingClientRect().bottom);
    const value = Math.max(200, Math.floor(canvas.clientHeight - top - (end - port.getBoundingClientRect().bottom) - 6)) + 'px';
    if (canvas.style.getPropertyValue('--dk-port') !== value) canvas.style.setProperty('--dk-port', value);
  }
  // While images stand in the SFF's place there is nothing to dock.
  const free = () => !doc.body.hasAttribute('data-palette-parked');
  const cs = {
    route: 'cs',
    ready: free,
    panes: [
      { id: 'csTools', title: 'Tools & banks', find: desk => live(desk)?.querySelector('.dual-bank-live > .live-controls') },
      { id: 'csCanvas', title: 'Canvas', flow: true, find: view },
      { id: 'palList', title: 'Palette list', find: desk => desk.querySelector(':scope > details[data-section=embedded]'), fold: { get: node => !node.open, set: (node, value) => { node.open = !value; } } },
      { id: 'csMasks', title: 'Masks & layers', find: desk => desk.querySelector('.pw-masks-pane') },
      { id: 'csRemap', title: 'Remap pairs', find: desk => { const node = desk.querySelector('#spriteRemapPrimaryHome'); return node?.querySelector('#spriteRemapPrimaryDock') ? node : null; } },
    ],
    zones: { left: ['csTools'], center: ['csCanvas'], right: ['palList'], bottom: ['csMasks', 'csRemap'] },
    wide: { csTools: () => (parseInt(getComputedStyle(doc.body).getPropertyValue('--pw-grid'), 10) || 160) + 224, csCanvas: 420, palList: 210, csMasks: 220, csRemap: 230 },
    low: 230,
    tall: { csCanvas: 440, csTools: 420, palList: 260 },
    before(desk) { const node = live(desk); if (node && !node.open) node.open = true; wrap(desk); lead(desk); },
    after: fit,
    leave(desk) { unwrap(desk); unlead(desk); view(desk)?.style.removeProperty('--dk-port'); },
    names(desk) {
      const text = sel => desk.querySelector(sel)?.textContent.trim() || '', pairs = [...desk.querySelectorAll('#spriteRemapPairsPrimary > .remap-pair')], pair = pairs.findIndex(node => node.classList.contains('active'));
      const rows = desk.querySelectorAll('.embedded-palette-row').length, tool = desk.querySelector('#bankImageToolsSlot button[data-tool][aria-pressed=true]');
      return {
        csTools: tool ? (tool.getAttribute('aria-label') || tool.textContent).trim() : '',
        csCanvas: desk.querySelector('#spriteBack')?.parentElement.querySelector(':scope > span:last-child')?.textContent.replace(/^Sprite /, '') || '',
        palList: rows ? rows + (rows === 1 ? ' palette' : ' palettes') : '',
        csRemap: pair >= 0 ? 'pair ' + (pair + 1) + ' of ' + pairs.length : '',
        csMasks: text('.pw-masks-pane [data-layer-active] , .pw-masks-pane .sprite-layer.active') .slice(0, 40),
      };
    },
  };
  const inBody = sel => desk => live(desk)?.querySelector(':scope > .body > ' + sel), short = () => doc.defaultView.innerHeight < 820;
  const TOOLS = ['ptVariations', 'ptUsed', 'ptUsage', 'ptHue'];
  const editing = {
    route: 'editing',
    ready: free,
    panes: [
      cs.panes[2],
      { id: 'pwBanks', title: 'Palette banks & color editor', find: cs.panes[0].find },
      { id: 'pwProof', title: 'Sprite preview', find: view },
      { id: 'ptVariations', title: 'Grouped palette variations', find: inBody('#groupedPaletteVariations') },
      { id: 'ptUsed', title: 'Used-color scope', find: inBody('section:has(#usedColorScope)') },
      { id: 'ptUsage', title: 'Alternate palette usage', find: inBody('.palette-usage-variations > [data-usage-review]') },
      { id: 'ptHue', title: 'Coordinated group hue', find: inBody('.palette-usage-variations > [data-hue-relationships]') },
    ],
    zones: { left: ['palList'], center: ['pwBanks', 'pwProof'], bottom: TOOLS },
    across: true, rest: 'pwProof',
    wide: { palList: 180, // Room for both color editors side by side, until someone sizes this pane.
      pwBanks: () => (parseInt(getComputedStyle(doc.body).getPropertyValue('--pw-grid'), 10) || 160) + (doc.querySelector('.bank-color-editor[data-both="true"]') ? 480 : 250), pwProof: 420, ptVariations: 260, ptUsed: 260, ptUsage: 300, ptHue: 300 },
    low: 150,
    tall: { palList: 260, pwBanks: 420, pwProof: 460, ptVariations: 150, ptUsed: 130, ptUsage: 190, ptHue: 220 },
    // On a short window the tools start as one bar; the person's own choice then holds.
    shut: id => TOOLS.includes(id) && short(),
    tray: { title: 'Palette tools', ids: TOOLS },
    before(desk) { const node = live(desk); if (node && !node.open) node.open = true; lead(desk); },
    after: fit,
    leave(desk) { unlead(desk); view(desk)?.style.removeProperty('--dk-port'); },
    names(desk) {
      const { csCanvas, palList } = cs.names(desk), used = desk.querySelector('#usedColorScope');
      const bank = typeof dualBankUi === 'object' && dualBankUi?.selection?.bank, picked = bank ? dualBankUi.selection.indices : [], index = picked.length ? picked[0] : null;
      return { palList, pwProof: csCanvas, pwBanks: (bank ? 'bank ' + bank + ', ' : '') + (picked.length > 1 ? picked.length + ' swatches' : Number.isInteger(index) ? 'index ' + index : 'no swatch'), ptUsed: used?.selectedOptions[0]?.textContent.replace('…', '').toLowerCase() || '' };
    },
  };
  const panel = desk => desk.parentElement?.querySelector(':scope > .workflow-panel'), part = name => desk => { const node = panel(desk)?.querySelector(':scope > details[data-section=' + name + ']'); return node && !node.hidden ? node : null; };
  const LATER = ['lyOrganize', 'lyGroups'], grid = () => parseInt(getComputedStyle(doc.body).getPropertyValue('--pw-grid'), 10) || 160;
  // Palette Layout: its panes come from the desk and from the workflow panel, so they stand in the element that holds both.
  const layout = {
    route: 'layout',
    host: desk => desk.parentElement,
    origin(host) {
      const top = host.querySelector(':scope > .workflow-panel > .ikm-catalog-switch') || host.querySelector(':scope > .route-bar');
      return { x: 10, y: top ? Math.round(top.getBoundingClientRect().bottom - host.getBoundingClientRect().top) + 4 : 10, gap: 4 };
    },
    ready: desk => { const node = panel(desk); return Boolean(free() && node && !node.hidden && !node.hasAttribute('data-catalog-shown') && part('topology-layout')(desk)); },
    panes: [
      cs.panes[2],
      { id: 'lyBank', title: 'Palette banks', find: live, fold: cs.panes[2].fold },
      { id: 'lyMaster', title: 'Master palette candidate', find: desk => desk.querySelector(':scope > .layout-master-dock:not([hidden])') },
      { id: 'lyIndex', title: 'Master index layout', flow: true, find: part('topology-layout') },
      { id: 'lyMap', title: 'Sprite-index mapping', find: desk => panel(desk)?.querySelector('[data-body=topology-layout] > .layout-compare') },
      { id: 'lyOrganize', title: 'Organize color indexes', find: part('organize') },
      { id: 'lyGroups', title: 'Palette groups & bindings', find: part('domains-matrix') },
    ],
    zones: { left: ['palList', 'lyBank'], center: ['lyMaster', 'lyIndex'], right: ['lyMap'], bottom: LATER },
    across: true, rest: 'lyIndex',
    wide: { palList: 200, lyBank: () => grid() + 30, lyMaster: () => grid() * 2 + 70, lyIndex: 440, lyMap: 300, lyOrganize: 420, lyGroups: 420 },
    low: 190,
    tall: { palList: 260, lyBank: 320, lyMaster: 360, lyIndex: 420, lyMap: 420, lyOrganize: 240, lyGroups: 280 },
    shut: id => LATER.includes(id),
    tray: { title: 'Layout tools', ids: LATER },
    names(desk) {
      const { csCanvas, palList } = cs.names(desk), chosen = typeof session === 'object' ? session?.migration?.selectedSourceIndexes?.length : 0, revision = /Revision \d+/i.exec(desk.querySelector('.palette-index-info')?.textContent || '')?.[0];
      return { palList, lyMap: csCanvas, lyMaster: revision?.toLowerCase() || '', lyIndex: Number.isInteger(chosen) && revision ? chosen + ' selected' : '' };
    },
  };
  return { cs, editing, layout };
}

const styles = `
body[data-palette-route] #sections#sections .palette-desk[data-dock] .live-preview:not(.sprite-viewer-expanded) :is(#spriteViewport,#tcViewport){height:var(--dk-port,340px)!important;min-height:200px}
body[data-palette-route] #sections#sections .palette-desk[data-dock] .sprite-stage-shell{display:grid!important;grid-template-columns:minmax(0,1fr)!important}
body[data-palette-route] #sections#sections .palette-desk[data-dock] :is(#spriteEditorMount,.sprite-editor,.sprite-stage-shell){position:static!important}
body[data-palette-route] #sections#sections .palette-desk[data-dock] .live-preview{justify-items:start}
body[data-palette-route] #sections#sections .palette-desk[data-dock] .live-preview>#spriteEditorMount{justify-self:stretch}
body[data-palette-route=cs] #sections#sections .pw-masks-pane:not([data-dock-closed]){display:flex!important;flex-wrap:wrap;align-items:flex-start;gap:6px}
body[data-palette-route=cs] #sections#sections .pw-masks-pane>details{flex:1 1 170px;min-width:0;margin:0}
body[data-palette-route=cs] #sections#sections #spriteRemapPrimaryHome>#spriteRemapPrimaryDock{border:0;padding:0}
body[data-palette-route=cs] #sections#sections #spriteRemapPrimaryDock>h4{display:none}
body[data-palette-route] #sections#sections .palette-desk[data-dock] .live-preview>.pw-nav-under{display:flex!important;flex-wrap:wrap;gap:0 14px;width:auto!important;max-width:none!important;justify-self:stretch!important}
body[data-palette-route] #sections#sections .palette-desk[data-dock] .pw-nav-under>.nav-row{display:flex!important;flex-wrap:nowrap;width:auto!important;white-space:nowrap}
body[data-palette-route=cs] #sections#sections #spriteRemapPairsPrimary{width:auto!important;max-width:none!important;grid-template-columns:repeat(auto-fill,18px)!important}
body[data-palette-route] #sections#sections .palette-desk[data-dock] .live-preview:not(.sprite-viewer-expanded) .sprite-stage-shell>.pw-unselected-colors{margin-block:2px}
body[data-palette-route=cs] #sections#sections .palette-desk[data-dock]>[data-section=live-edit]>.body>:not(.dual-bank-live){display:none!important}
#sections#sections .palette-desk[data-dock=editing] .palette-usage-variations{display:contents!important}
#sections#sections .palette-desk[data-dock=editing] details.pw-docked>summary{display:none!important}
#sections#sections .palette-desk[data-dock=editing] .palette-usage-variations>[data-usage-job]:not([hidden]){position:absolute;right:8px;bottom:30px;z-index:5;padding:6px;background:var(--vscode-editorWidget-background,Canvas);border:1px solid var(--vscode-focusBorder,Highlight)}
#sections#sections .palette-desk[data-dock=editing] .bank-toolbar>b{display:none}
.pw-canvas-lead>.live-ab-dock{display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;gap:4px;padding:0;margin:0 0 0 auto;border:0}
body[data-palette-route] #sections#sections .pw-canvas-lead{justify-self:stretch!important;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-bottom:3px}
.pw-canvas-lead>.palette-associated-sprites{display:flex;flex:1 1 300px;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;margin:0}
.pw-canvas-lead>.palette-associated-sprites>label{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
.pw-canvas-lead>.palette-associated-sprites>label>input{width:auto;margin:0}
.pw-canvas-lead>.palette-associated-sprites>select{flex:0 1 150px;min-width:80px}
.pw-canvas-lead>.palette-associated-sprites>p{flex:1 1 60px;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sections#sections#sections[data-dock=layout]{display:block!important;position:relative!important;height:var(--dk-desk,600px)!important;box-sizing:border-box!important;overflow:hidden!important}
#sections#sections[data-dock=layout]>.palette-desk{display:contents!important}
#sections#sections[data-dock=layout]>.workflow-panel{display:block!important;position:static!important;margin:0!important;padding:0!important;border:0!important;height:auto!important;overflow:visible!important}
#sections#sections[data-dock=layout]>.workflow-panel>.ikm-catalog-switch{margin:4px 0 0!important}
#sections#sections[data-dock=layout] [data-body=topology-layout]{display:block!important;position:static!important;padding:4px!important;border:0!important}
#sections#sections[data-dock=layout] .layout-master-dock>h4,#sections#sections[data-dock=layout] .layout-compare>h4{display:none!important}
#sections#sections[data-dock=layout] .layout-master-dock .dual-palette-layout{grid-template-columns:repeat(auto-fit,minmax(min(100%,calc(var(--pw-grid,160px) + 14px)),1fr))!important}
#sections#sections[data-dock=layout] .layout-compare>figure{display:inline-block;width:min(100%,260px);margin:0 8px 6px 0;vertical-align:top}
`;

module.exports = { dockTasks, styles };
