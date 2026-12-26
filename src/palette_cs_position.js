'use strict';

function csPosition(bridge, makeBtn, csDivider, installDivider) {
  let divider;
  const KEY = 'pwCsToolsZone';
  const ZONES = ['left', 'right', 'top', 'bottom'];
  const OPP = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
  const IDS = ['csTools', 'csCanvas'];
  let cur = null;

  function getState() {
    try {
      return (bridge && typeof bridge.getState === 'function' && bridge.getState()) || {};
    } catch (e) {
      return {};
    }
  }

  function zoneOf(s) {
    const z = s && s[KEY];
    return ZONES.indexOf(z) >= 0 ? z : 'left';
  }

  function persist(zone) {
    if (bridge && typeof bridge.setState === 'function') {
      bridge.setState({ ...getState(), [KEY]: zone });
    }
  }

  function find(desk) {
    const grid = desk && desk.querySelector ? desk.querySelector('.dual-bank-live') : null;
    if (!grid) return null;
    let tools = null;
    let canvas = null;
    for (const el of grid.children) {
      if (!tools && el.classList && el.classList.contains('live-controls')) tools = el;
      else if (!canvas && el.classList && el.classList.contains('live-preview')) canvas = el;
    }
    return tools && canvas ? { grid, tools, canvas } : null;
  }

  function strip() {
    if (!cur) return;
    divider?.dispose(); divider=null;
    delete cur.grid.dataset.csTools;
    for (const el of [cur.tools, cur.canvas]) {
      if(!IDS.includes(el.dataset.paneId))continue;
      delete el.dataset.paneId;
      delete el.dataset.paneLabel;
      delete el.dataset.paneZone;
    }
    cur = null;
  }

  function paint(zone) {
    if (!cur) return;
    cur.grid.dataset.csTools = zone;
    cur.tools.dataset.paneZone = zone;
    cur.canvas.dataset.paneZone = OPP[zone];
  }

  function grip(pane, id, label) {
    const head = pane.closest('details[data-section=live-edit]')?.querySelector('.pw-cs-actions .pw-cs-heading:has([data-pane-collapse='+id+'])');
    if (!head) return;
    let btn = head.querySelector('button[data-pane-move="' + id + '"]');
    if (!btn) {
      btn = typeof makeBtn === 'function' ? makeBtn() : null;
      if (!btn) return;
      btn.type = 'button';
      btn.classList.add('pw-cs-move');
      btn.dataset.paneMove = id;
      const doc = pane.ownerDocument || document;
      const tag = doc.createElement('span');
      tag.className = 'pw-cs-move-label';
      tag.textContent = label;
      btn.appendChild(tag);
      let text = null;
      let any = null;
      for (let n = head.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) {
          if (!any) any = n;
          if (n.nodeValue && n.nodeValue.trim()) { text = n; break; }
        }
      }
      text = text || any;
      if (text) head.replaceChild(btn, text);
      else head.insertBefore(btn, head.firstChild);
    }
    btn.title = 'Move ' + label;
    btn.setAttribute('aria-label', 'Move ' + label);
  }

  function project(desk, active) {
    if (!active) { strip(); return; }
    const next = find(desk);
    if (!next) { strip(); return; }
    if (cur && (cur.grid !== next.grid || cur.tools !== next.tools || cur.canvas !== next.canvas || !divider?.el.isConnected)) strip();
    cur = next;
    cur.tools.dataset.paneId = 'csTools';
    cur.tools.dataset.paneLabel = 'Tools';
    cur.canvas.dataset.paneId = 'csCanvas';
    cur.canvas.dataset.paneLabel = 'Canvas';
    paint(zoneOf(getState()));
    grip(cur.tools, 'csTools', 'Tools');
    grip(cur.canvas, 'csCanvas', 'Canvas');
    divider ??= csDivider(cur.grid,cur.tools,cur.canvas,bridge,installDivider);
    divider.refresh();
  }

  function read() {
    if (!cur) return {panes:[],relative:{}};
    const z = cur.grid.dataset.csTools;
    const zone = ZONES.indexOf(z) >= 0 ? z : 'left';
    return {
      panes: [
        { id: 'csTools', zone },
        { id: 'csCanvas', zone: OPP[zone] }
      ],
      relative: { csTools: 'Canvas', csCanvas: 'Tools' }
    };
  }

  function commit(m) {
    if (!cur || !m || m.type !== 'move') return false;
    if (IDS.indexOf(m.id) < 0 || ZONES.indexOf(m.zone) < 0) return false;
    if (m.peer != null && IDS.indexOf(m.peer) < 0) return false;
    if (m.sibling != null && IDS.indexOf(m.sibling) < 0) return false;
    const zone = m.id === 'csTools' ? m.zone : OPP[m.zone];
    paint(zone);
    persist(zone);
    return true;
  }

  function reset() {
    if (bridge && typeof bridge.setState === 'function') {
      const next = { ...getState() };
      delete next[KEY];
      bridge.setState(next);
    }
    paint('left');
    divider?.reset();
  }

  return { project, read, commit, reset };
}

const styles = `
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools]:has(> .live-controls:not([data-pane-closed]):not([hidden])) {
  display: grid !important;
  align-items: stretch !important;
  justify-items: stretch !important;
  min-height: 0 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="left"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) {
  grid-template-columns: var(--cs-tools-width, calc(var(--pw-grid, 160px) + 202px)) minmax(0, 1fr) !important;
  grid-template-rows: minmax(0, 1fr) !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="left"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-controls {
  grid-column: 1 !important;
  grid-row: 1 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="left"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-preview:not(.sprite-viewer-expanded) {
  grid-column: 2 !important;
  grid-row: 1 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="right"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) {
  grid-template-columns: minmax(0, 1fr) var(--cs-tools-width, calc(var(--pw-grid, 160px) + 202px)) !important;
  grid-template-rows: minmax(0, 1fr) !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="right"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-controls {
  grid-column: 2 !important;
  grid-row: 1 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="right"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-preview:not(.sprite-viewer-expanded) {
  grid-column: 1 !important;
  grid-row: 1 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="top"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) {
  grid-template-columns: minmax(0, 1fr) !important;
  grid-template-rows: auto minmax(0, 1fr) !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="top"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-controls {
  grid-column: 1 !important;
  grid-row: 1 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="top"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-preview:not(.sprite-viewer-expanded) {
  grid-column: 1 !important;
  grid-row: 2 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="bottom"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) {
  grid-template-columns: minmax(0, 1fr) !important;
  grid-template-rows: minmax(0, 1fr) auto !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="bottom"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-controls {
  grid-column: 1 !important;
  grid-row: 2 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools="bottom"]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-preview:not(.sprite-viewer-expanded) {
  grid-column: 1 !important;
  grid-row: 1 !important;
}
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-controls,
body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools]:has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-preview:not(.sprite-viewer-expanded) {
  min-width: 0 !important;
  min-height: 0 !important;
  overflow: auto !important;
}
@media (max-width: 900px) {
  body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools]:not([data-cs-tools=bottom],[data-cs-tools=right]):has(> .live-controls:not([data-pane-closed]):not([hidden])) {
    grid-template-columns: minmax(0, 1fr) !important;
    grid-template-rows: auto minmax(0, 1fr) !important;
  }
  body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools]:not([data-cs-tools=bottom],[data-cs-tools=right]):has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-controls {
    grid-column: 1 !important;
    grid-row: 1 !important;
  }
  body[data-palette-route="cs"] #sections#sections .dual-bank-live[data-cs-tools]:not([data-cs-tools=bottom],[data-cs-tools=right]):has(> .live-controls:not([data-pane-closed]):not([hidden])) > .live-preview:not(.sprite-viewer-expanded) {
    grid-column: 1 !important;
    grid-row: 2 !important;
  }
}
@media(max-width:900px){
body[data-palette-route=cs] #sections#sections .dual-bank-live:is([data-cs-tools=bottom],[data-cs-tools=right]):has(>.live-controls:not([data-pane-closed]):not([hidden])){
  grid-template-columns:minmax(0,1fr)!important;grid-template-rows:auto auto!important;
  &>.live-controls{grid-column:1!important;grid-row:2!important}
  &>.live-preview:not(.sprite-viewer-expanded){grid-column:1!important;grid-row:1!important}
}}
@media(min-width:901px){
body[data-palette-route=cs] #sections#sections>.palette-desk:has(>[data-pane-zone=right][data-pane-id=palList]):has(.dual-bank-live:is([data-cs-tools=right],[data-cs-tools=top],[data-cs-tools=bottom])){
  &>[data-section=live-edit]{grid-column:1!important}
  &>[data-section=embedded]{transform:none!important}
  & .sprite-stage-shell{--pw-cs-offset:0px!important}
}
body[data-palette-route=cs] #sections#sections .palette-desk>details[data-section=live-edit][open]>.body>.dual-bank-live:is([data-cs-tools=top],[data-cs-tools=bottom]):not(.pw-cs-controls-closed){
  gap:6px!important;
  &>.live-controls{height:var(--cs-tools-height,calc((var(--cs-fit-height,400px) - 6px)/2))!important}
  &>.live-preview:not(.sprite-viewer-expanded){height:var(--cs-preview-height,calc((var(--cs-fit-height,400px) - 6px)/2))!important}
}
}
@media(max-width:900px){
body[data-palette-route=cs] #sections#sections .dual-bank-live[data-cs-tools]>:is(.live-controls,.live-preview:not(.sprite-viewer-expanded)){max-height:none!important;overflow:auto!important}
body[data-palette-route=cs] #sections#sections .palette-desk>[data-section=embedded]{transform:none!important}
}
body[data-palette-route=cs] #sections#sections .dual-bank-live[data-cs-tools]{
  position:relative;gap:6px!important;
  &:not([data-cs-tools=left]){--pw-cs-right:180px}
  @media(min-width:901px){
    & .sprite-stage-shell{grid-template-columns:minmax(0,1fr) max(180px,var(--pw-cs-right,180px))!important}
  }
  &>[data-pane-divider=pwCsSplit]{grid-area:auto!important;cursor:col-resize;z-index:4;box-sizing:border-box}
  &>[data-pane-divider=pwCsSplit][data-axis=y]{cursor:row-resize}
  &>[data-pane-divider=pwCsSplit][hidden]{display:none!important}
  &>[data-pane-divider=pwCsSplit]:is(:hover,:focus-visible){background:var(--vscode-focusBorder,Highlight);outline:1px solid var(--vscode-focusBorder,Highlight)}
  @media(max-width:900px){
    &>.live-controls{height:var(--cs-tools-height,auto)!important}
    &>.live-preview:not(.sprite-viewer-expanded){height:var(--cs-preview-height,max(260px,calc(100vh - 160px)))!important}
  }
}
`;

module.exports = { csPosition, styles };
