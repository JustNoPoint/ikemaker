'use strict';
/*
 * Palette Workshop: the shared "Pane headers" switch and Arrange menu (toolbar_access) for Editing, Layout and Color Separation.
 * With headers off, the header of an open pane goes away and a closed pane keeps its own (palette_dock.js). Images & Templates has no
 * such panes, so the switch is not shown there. Arrange offers what the panes allow right now.
 * workshopTitles() runs in the webview and must stay self-contained.
 */
const ON = 'body:is([data-palette-route=editing],[data-palette-route=layout],[data-palette-route=cs],[data-template-task]):not([data-palette-group=management])';
const room = (width, state) => `@media(max-width:${width}px){
${state}${ON} .palette-workshop-header-options{column-gap:4px}
${state}${ON} .palette-workshop-header-options>label[data-palette-header-button-labels]{font-size:0!important}
${state}${ON} .palette-workshop-header-options>label[data-palette-header-button-labels]>select{font-size:11px}
}
`;
const styles = `
body:not([data-palette-route=editing],[data-palette-route=layout],[data-palette-route=cs],[data-template-task]) .palette-workshop-header-options>:is(label[data-ikm-pane-headers],[data-ikm-pane-arrange]),
body[data-palette-group=management] .palette-workshop-header-options>:is(label[data-ikm-pane-headers],[data-ikm-pane-arrange]){display:none!important}
/* Room for the switch and Arrange in the main header, as in the Sound Viewer. The Buttons choice keeps its spoken name. */
${room(900, 'html[data-ikm-pane-headers=off] ')}${room(830, '')}`;

function workshopTitles(doc, workshop) {
  const root = doc.documentElement, host = doc.getElementById('sections'), win = doc.defaultView;
  if (!host) return;
  const off = () => root.dataset.ikmPaneHeaders === 'off', drawn = node => Boolean(node?.isConnected && node.getClientRects().length);
  const button = () => doc.querySelector('[data-ikm-pane-arrange]');
  const blocked = () => Boolean(doc.body.inert || host.closest('[inert]') || doc.querySelector('dialog[open]'));
  const situation = () => JSON.stringify([workshop.route(), workshop.dock()?.signature(), win.innerWidth, win.innerHeight, root.dataset.ikmPaneHeaders, blocked()]);

  let offered = null;
  const watchPanes = () => watch.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['open', 'inert', 'data-dock-closed', 'data-head-closed', 'data-palette-route', 'data-palette-group'] });
  host.ikemakerPaneArrange = () => {
    const dock = workshop.dock();
    if (blocked() || !dock) return { groups: [], reset: null };
    const now = offered = situation(), fresh = run => () => { if (situation() === now) run(); };
    watchPanes();
    return { groups: dock.arrange().map(([name, items]) => [name, items.map(([label, run]) => [label, fresh(run)])]).filter(group => group[1].length), reset: fresh(workshop.reset) };
  };
  host.dataset.paneHeaderHost = 'workshop';

  // An open menu describes the panes as they were; drop it when they change.
  const recheck = () => {
    const menu = doc.querySelector('[data-pane-arrange-dialog]');
    if (offered === null || menu && situation() === offered) return;
    offered = null; watch.disconnect();
    const held = menu?.contains(doc.activeElement);
    doc.dispatchEvent(new CustomEvent('ikmPaneArrangeClose'));
    if (held && drawn(button())) button().focus({ preventScroll: true });
  };
  const watch = new MutationObserver(recheck);
  win.addEventListener('resize', recheck);

  // The switch can also change from another viewer: a control that goes away hands its focus to Arrange, and Arrange to a pane grip.
  doc.addEventListener('ikmPresentationChanged', () => {
    const active = doc.activeElement;
    if (!active || active === doc.body || active.getClientRects().length) return;
    if (off() && host.contains(active)) button()?.focus({ preventScroll: true });
    else if (!off() && active === button()) [...host.querySelectorAll('.pw-head [data-dock-menu]')].find(drawn)?.focus({ preventScroll: true });
  });
}

module.exports = { workshopTitles, styles };
