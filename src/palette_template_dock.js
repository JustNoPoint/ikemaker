function dockTemplate(host) {
  if (!host || host.nodeType !== 1) return null;
  var doc = host.ownerDocument;
  var canvas = host.querySelector(':scope > [data-template-canvas]');
  var desk = host.querySelector(':scope > .pw-template-desk');
  var canvasHidden = !canvas || canvas.hidden || canvas.hasAttribute('hidden') ||
    (doc.defaultView && doc.defaultView.getComputedStyle(canvas).display === 'none');
  if (!desk) {
    if (canvasHidden) return null;
    desk = doc.createElement('div');
    desk.className = 'pw-template-desk';
    host.insertBefore(desk, canvas);
  }
  var children = Array.prototype.slice.call(host.children);
  for (var i = 0; i < children.length; i++) {
    var node = children[i];
    if (node === desk) continue;
    if (node === canvas) {
      if (!canvasHidden && node.parentNode !== desk) desk.appendChild(node);
      continue;
    }
    if (node.matches('nav.contact-pager-above, div.contact')) {
      if (node.parentNode !== desk) desk.appendChild(node);
      continue;
    }
    if (node.matches('section.pw-ref')) {
      var pager = desk.querySelector(':scope > nav.contact-pager-above');
      if (pager) desk.insertBefore(node, pager.nextSibling);
      else desk.appendChild(node);
    }
  }
  const pagingIcons = {first: '⇤', previous: '←', next: '→', last: '⇥'};
  for (const button of desk.querySelectorAll('nav.contact-pager-above button[data-page]')) {
    const icon = pagingIcons[button.dataset.page];
    if (icon) {
      button.dataset.ikmActionIcon = icon;
      if (button.textContent !== icon) button.textContent = icon;
    }
  }
  return desk;
}

var styles = `
.pw-template-desk{
  display:grid;
  grid-template-columns:196px minmax(0,1fr);
  grid-template-rows:auto minmax(160px,1fr) auto;
  grid-template-areas:"pager pager" "contact canvas" "refs refs";
  gap:5px;
  align-items:stretch;
  height:clamp(460px, calc(100vh - 180px), 780px);
  min-height:460px;
  min-width:0;
  box-sizing:border-box;
}
/* Keep focused controls above Workshop's fixed status row. */
.pw-template-desk :is(button,select,[data-pane-divider]){scroll-margin-block:6px 32px}
.pw-template-desk [hidden]{display:none !important;}
.pw-template-desk > *{min-width:0;min-height:0;box-sizing:border-box;}
.pw-template-desk > nav.contact-pager-above{grid-area:pager;}
.pw-template-desk > nav.contact-pager-above {
  display:flex;flex-wrap:wrap;align-items:center;gap:3px;padding:2px 4px;
}
#contact .pw-template-desk > nav.contact-pager-above button[data-page] {
  flex:0 0 26px;box-sizing:border-box;width:26px;max-width:26px;min-width:0!important;height:24px;padding:0;text-align:center;
}
#contact .pw-template-desk > nav.contact-pager-above button[data-page]::before {content:none}
.pw-template-desk > div.contact{
  grid-area:contact;
  overflow-y:auto;
  overflow-x:auto;
  overscroll-behavior:contain;
  align-content:flex-start;
}
.pw-template-desk > [data-template-canvas]{
  grid-area:canvas;
  display:flex;
  flex-direction:column;
  gap:5px;
  overflow:auto;
  overscroll-behavior:contain;
}
.pw-template-desk > [data-template-canvas] > *{flex-shrink:0;min-width:0}
.pw-template-desk > [data-template-canvas] > .template-canvas-workspace{
  order:-1;
  width:100%;box-sizing:border-box;align-self:stretch;
  flex:0 0 auto;
  display:grid;
  grid-template-columns:minmax(0,1fr) 320px;
  gap:5px;
  align-items:start;
}
.pw-template-desk .template-canvas-workspace > div{
  max-height:clamp(240px, calc(100vh - 255px), 740px) !important;
}
.pw-template-desk .template-canvas-palette-panel{
  width:320px;
  max-width:320px;
  max-height:clamp(220px, calc(100vh - 420px), 520px);
  overflow:auto;
  overscroll-behavior:contain;
}

.pw-template-desk > section.pw-ref{
  grid-area:refs;display:grid;grid-template-columns:minmax(0,1fr) auto;
  gap:3px;padding:3px;margin:0;align-items:center;
}
.pw-template-desk .pw-ref-grid{
  grid-column:1/-1;min-width:0;display:flex;flex-wrap:nowrap;gap:4px;overflow:auto
}
.pw-template-desk .pw-ref-item{flex:0 0 88px;min-width:0}
.pw-template-desk .pw-ref-item img{height:56px}

.pw-template-desk .pw-ref-bar{min-width:0}
.pw-template-desk .pw-ref-cap{display:none}
@media(max-width:800px){
  .pw-template-desk{grid-template-columns:166px minmax(0,1fr)}
  .pw-template-desk > div.contact{grid-template-columns:minmax(0,1fr)}
  .pw-template-desk > [data-template-canvas] > .template-canvas-workspace{
    grid-template-columns:minmax(0,1fr) 196px
  }
  .pw-template-desk .template-canvas-palette-panel{width:196px;max-width:196px}
}
/* Side by side, each pane is as tall as the board row and scrolls inside it.
   Sizing them from the window instead put their ends behind the reference dock. */
@media (min-width:561px){
  .pw-template-desk > [data-template-canvas] > .template-canvas-workspace{
    height:100%;grid-template-rows:minmax(0,1fr);align-items:stretch
  }
  .pw-template-desk .template-canvas-workspace > div,
  .pw-template-desk .template-canvas-palette-panel{min-height:0;max-height:none !important}
}
@media (max-width:560px){
  .pw-template-desk > [data-template-canvas] > .template-canvas-workspace{
    grid-template-columns:minmax(0,1fr);
  }
  .pw-template-desk .template-canvas-palette-panel{
    width:auto;
    max-width:none;
    max-height:200px;
  }
}
.pw-ref-edge {display:block;margin:2px 0;padding:2px 8px}
.pw-ref-edge::before {content:'▸ '}
.pw-ref-edge[aria-expanded="true"]::before {content:'▾ '}
.pw-template-desk .contact article > details > summary {cursor:pointer;overflow-wrap:anywhere}
.pw-template-desk .contact article > details[open] > :not(summary) {margin-block:2px}
#templatePoseActions:popover-open {position:fixed;inset:auto;margin:0;padding:4px;display:grid;gap:2px;background:var(--vscode-menu-background,#252526);color:var(--vscode-menu-foreground,#eee);border:1px solid var(--vscode-panel-border,#666)}
#templatePoseActions button {text-align:start}
[data-intake-hidden="true"] {opacity:.5;filter:grayscale(.7)}
.pw-ref-card:has(.pw-ref-item[data-intake-hidden="true"]) .pw-ref-caption::before,
.contact article:has(img[data-intake-hidden="true"]) summary::before {content:'Hidden · '}
/* Thumbnail tools and per-sprite counts belong to the docked canvas only. */
.pw-thumb-tools,.pw-thumb-counts{display:none}
.pw-template-desk .pw-thumb-tools{display:flex;order:2;flex:1 1 100%;flex-wrap:wrap;align-items:center;gap:3px 8px;min-width:0;font-size:11px}
.pw-thumb-tools > p{margin:0}
.pw-thumb-tools label,.pw-thumb-focus,.pw-thumb-filter{display:inline-flex;align-items:center;gap:3px;margin:0;white-space:nowrap}
#contact .pw-template-desk .pw-thumb-tools :is(button,select){min-height:22px;height:22px;margin:0;padding:0 6px;font-size:11px}
#contact .pw-template-desk .pw-thumb-tools button[aria-pressed="true"]{outline:2px solid var(--vscode-focusBorder,#007fd4);outline-offset:-2px;font-weight:600}
.pw-thumb-chip{width:12px;height:12px;border:1px solid var(--vscode-panel-border,#888);background:transparent}
.pw-template-desk .pw-thumb-counts{display:flex;flex-wrap:wrap;justify-content:space-between;column-gap:4px;font-size:10px;line-height:13px}
#contact[data-thumb-size="medium"] .pw-template-desk > div.contact{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
#contact[data-thumb-size="small"] .pw-template-desk > div.contact{grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}
#contact[data-thumb-size="medium"] .pw-template-desk .contact article img{height:76px}
#contact[data-thumb-size="small"] .pw-template-desk .contact article img{height:48px}
#contact:is([data-thumb-size="small"],[data-thumb-size="medium"]) .pw-template-desk .contact article{min-width:0;padding:2px;overflow:hidden}
#contact:is([data-thumb-size="small"],[data-thumb-size="medium"]) .pw-template-desk .contact article > details > summary{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10px}
#contact[data-thumb-size="small"] .pw-template-desk .contact article > label{font-size:0;display:block}
`;

module.exports = { dockTemplate: dockTemplate, styles: styles };
