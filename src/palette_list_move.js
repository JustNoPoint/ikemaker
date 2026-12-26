'use strict';
/*
 * Workshop panes: Palette Editing, Palette Layout, Color Separation and Make / edit template each have their docked panes (palette_dock.js, palette_dock_tasks.js).
 * This keeps the panes of the current task in place while the page rebuilds its parts, names them, and feeds the shared Arrange menu.
 * mountWorkshopPanes() runs in the webview and must stay self-contained.
 */
function mountWorkshopPanes(doc, bridge, paneTitles, paneHead, paletteDock, dockTasks, templateTask) {
  const win = doc.defaultView, sections = doc.getElementById('sections');
  const docks = Object.fromEntries(Object.entries({ ...dockTasks(doc), ...templateTask(doc, bridge) }).map(([task, cfg]) => [task, paletteDock(doc, bridge, paneHead, cfg)]));
  const template = () => activeMode === 'template' && (doc.body.dataset.paletteGroup === 'template' || doc.body.dataset.paletteRoute === 'workflows');
  const task = () => template() ? 'template' : doc.body.dataset.paletteGroup !== 'management' && docks[doc.body.dataset.paletteRoute] ? doc.body.dataset.paletteRoute : null;
  const current = () => { const dock = docks[task()]; return dock?.active() ? dock : null; };
  let desk = null, naming = 0, late = 0;

  const watch = new win.MutationObserver(sync);
  function sync() {
    watch.disconnect(); // The panes' own changes need no answer.
    desk = sections?.querySelector(':scope > .palette-desk') || null;
    const now = task();
    for (const name in docks) if (name !== now || !desk) docks[name].project(null);
    if (now && desk) docks[now].project(desk);
    const see = (node, options) => { if (node) watch.observe(node, options); }, live = desk?.querySelector(':scope > [data-section=live-edit]'), body = live?.querySelector('[data-body=live-edit]');
    see(doc.body, { attributes: true, attributeFilter: ['data-palette-route', 'data-palette-group'] });
    see(sections, { childList: true });
    see(desk, { childList: true });
    for (const node of [desk?.querySelector(':scope > [data-section=embedded]'), live]) see(node, { attributes: true, attributeFilter: ['open', 'hidden'] });
    for (const node of [body, ...(body?.querySelectorAll('.dual-bank-live,.live-preview,#spriteEditorMount') || [])]) see(node, { childList: true });
    see(desk?.querySelector(':scope > .layout-master-dock'), { childList: true, attributes: true, attributeFilter: ['hidden'] });
    const panel = sections?.querySelector(':scope > .workflow-panel');
    see(panel, { childList: true, attributes: true, attributeFilter: ['hidden', 'data-catalog-shown'] });
    see(panel?.querySelector('[data-body=topology-layout]'), { childList: true });
  }

  // The headers name what their pane shows now.
  const nameNow = () => { if (!naming) naming = win.requestAnimationFrame(() => { naming = 0; current()?.names(); }); };
  const name = () => { clearTimeout(late); late = setTimeout(nameNow, 250); nameNow(); };
  for (const type of ['click', 'input', 'change', 'keyup']) sections?.addEventListener(type, name, true);
  win.addEventListener('message', name);

  win.refreshWorkshopPanes = () => { sync(); name(); };
  sync(); name();
  paneTitles(doc, { route: task, dock: current, reset: () => current()?.reset() });
}

function script() {
  const parts = [require('./palette_workshop_titles').workshopTitles, require('./palette_pane_head').paneHead, require('./palette_dock').paletteDock, require('./palette_dock_tasks').dockTasks, require('./palette_template_task').templateTask];
  return ';queueMicrotask(()=>(' + mountWorkshopPanes.toString() + ')(document,workshopPaneBridge,' + parts.map(String).join(',') + '));';
}
const styles = require('./palette_pane_head').styles + require('./palette_dock').styles + require('./palette_dock_tasks').styles + require('./palette_template_task').styles + require('./palette_workshop_titles').styles;
module.exports = { script, styles };
