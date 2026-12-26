'use strict';
function installSoundRecovery(root, nodes, hosts, defaults, installRecovery, send, redraw) {
  const collapsed = new Map();
  const entries = [];

  for (const d of defaults || []) {
    if (!d || !d.id) continue;
    const node = nodes && nodes[d.id];
    const heading = hosts && hosts[d.id];
    if (!node || !heading) continue;
    collapsed.set(d.id, false);
    entries.push({ id: d.id, label: d.label, node, heading });
  }

  const read = (id) => collapsed.get(id) === true;

  let redrawQueued = false;
  const queueRedraw = () => {
    if (redrawQueued) return;
    redrawQueued = true;
    queueMicrotask(() => { redrawQueued = false; redraw(); });
  };

  const setCollapsed = (id, closed) => {
    if (!collapsed.has(id)) return false;
    const next = !!closed;
    collapsed.set(id, next);                          // read(id) is correct immediately
    send({ type: 'collapse', id, collapsed: next });  // exactly one message per toggle
    queueRedraw();                                    // fires after the helper's internal sync()
    return true;                                      // true for expand as well as collapse
  };

  // Shared helper creates [data-pane-collapse] in each heading (after the grip)
  // and button[data-pane-reopen] as a direct child of root with gridArea = id.
  const sync = installRecovery(root, entries, read, setCollapsed);

  const reopenButton = (id) =>
    root.querySelector('button[data-pane-reopen="' + CSS.escape(id) + '"]');

  // External visibility (hidden / data-layout-hidden) is owned by the layout.
  // We never write it; we only mirror it onto the reopen button so caller CSS
  // ([data-snd-unavailable] { display: none }) suppresses orphan reopens.
  const refreshAvailability = () => {
    for (const e of entries) {
      const btn = reopenButton(e.id);
      if (!btn) continue;
      if (e.node.hidden || e.node.hasAttribute('data-layout-hidden')) {
        btn.setAttribute('data-snd-unavailable', '');
      } else {
        btn.removeAttribute('data-snd-unavailable');
      }
    }
  };

  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.attributeName === 'hidden' || r.attributeName === 'data-layout-hidden') {
        refreshAvailability();
        return;
      }
    }
  });
  for (const e of entries) {
    observer.observe(e.node, {
      attributes: true,
      attributeFilter: ['hidden', 'data-layout-hidden']
    });
  }

  refreshAvailability();

  function update(state) {
    const panes = state && Array.isArray(state.panes) ? state.panes : [];
    for (const p of panes) {
      if (!p || !collapsed.has(p.id)) continue; // authoritative, managed ids only
      collapsed.set(p.id, !!p.collapsed);
      const btn = reopenButton(p.id);
      if (btn) {
        if (p.zone != null && p.zone !== '') btn.setAttribute('data-pane-zone', String(p.zone));
        else btn.removeAttribute('data-pane-zone');
      }
    }
    sync();
    refreshAvailability();
    redraw();
  }

  return update;
}
module.exports={installSoundRecovery};
