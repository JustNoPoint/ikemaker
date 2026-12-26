'use strict';
function installAirRecovery(root, rail, heading, previewHeading, installRecovery, send, redraw) {
  // Local closed flags so read(id) answers synchronously during user clicks,
  // letting the shared helper restore focus/scroll without waiting on layout.
  const closed = { airRail: false, airPreview: false };
  const read = (id) => !!closed[id];

  let syncRail = () => {};
  let syncPreview = () => {};
  let redrawQueued = false;

  const preview = previewHeading ? previewHeading.closest('.air-shell-preview-column') : null;
  const previewContainer = preview ? preview.parentElement : null;

  // Layout is owned by caller CSS; drop the gridArea the helper stamps on reopen buttons.
  const clearReopenAreas = () => {
    const spots = [[root, 'airRail'], [previewContainer, 'airPreview']];
    for (const [container, id] of spots) {
      if (!container) continue;
      const btn = container.querySelector('button[data-pane-reopen="' + id + '"]');
      if (btn) btn.style.gridArea = '';
    }
  };

  // Runs after the helper's synchronous post-click sync.
  const queueRedraw = () => {
    if (redrawQueued) return;
    redrawQueued = true;
    queueMicrotask(() => {
      redrawQueued = false;
      syncRail();
      syncPreview();

      redraw();
    });
  };

  const setCollapsed = (id, next) => {
    const value = !!next;
    closed[id] = value; // optimistic local state
    if (id === 'airRail') send({ railClosed: value });
    else if (id === 'airPreview') send({ previewClosed: value });
    queueRedraw();
    return true;
  };

  if (root && rail && heading) {
    syncRail = installRecovery(
      root,
      [{ id: 'airRail', label: 'Animation editor', node: rail, heading }],
      read,
      setCollapsed
    ) || syncRail;
  }

  // Scope recovery to the preview pane's own parent so timing/center stay intact.
  if (previewContainer && previewHeading) {
    syncPreview = installRecovery(
      previewContainer,
      [{ id: 'airPreview', label: 'Preview', node: preview, heading: previewHeading }],
      read,
      setCollapsed
    ) || syncPreview;
  }

  clearReopenAreas();

  // Called whenever external state arrives.
  return function update(layout) {
    closed.airRail = !!(layout && layout.railClosed);
    closed.airPreview = !!(layout && layout.previewClosed);
    syncRail();
    syncPreview();

    redraw();
  };
}
module.exports={installAirRecovery};
