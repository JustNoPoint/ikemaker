'use strict';

// A compact, read-only status row. Position is measured in world pixels from the
// preview origin, with the same backing-canvas transform used by its renderer.
function worldPosition(canvas, point, camera) {
  if (!point) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height || point.x < rect.left || point.x >= rect.right ||
      point.y < rect.top || point.y >= rect.bottom || !(camera.zoom > 0)) return null;
  return {
    x: Math.round(((point.x - rect.left) * canvas.width / rect.width - canvas.width / 2 - camera.x) / camera.zoom),
    y: Math.round(((point.y - rect.top) * canvas.height / rect.height - canvas.height / 2 - camera.y) / camera.zoom)
  };
}

function html({guides=false}={}) {
  return '<div id="ikmViewerStatus" role="group" aria-label="Viewer status" class="ikm-viewer-status"><span data-status="position" title="Preview position in pixels relative to the origin">Position: —</span>' + (guides ? '<span data-status="guides" hidden></span>' : '') + '<span data-status="version"></span><span data-status="identity"></span><span data-status="context" hidden></span></div>';
}

function styles() {
  return `
#ikmViewerStatus{display:flex;align-items:center;flex:none;gap:0;min-width:0;max-width:100%;height:20px;overflow:hidden;box-sizing:border-box;font-size:11px;line-height:18px;background:var(--vscode-sideBar-background);color:var(--vscode-foreground);border-top:1px solid var(--vscode-panel-border);font-variant-numeric:tabular-nums}
#ikmViewerStatus>span{flex:0 1 auto;min-width:0;padding:0 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-right:1px solid var(--vscode-panel-border)}
#ikmViewerStatus>[data-status=position]{flex:0 0 24ch;max-width:52%}
#ikmViewerStatus>[data-status=guides]{flex:0 1 auto;min-width:0;max-width:45%}
#ikmViewerStatus>[data-status=version]{flex:none}
#ikmViewerStatus>[data-status=context]{flex:1 1 auto;min-width:0;border-right:0}
#ikmViewerStatus>[hidden]{display:none!important}
@media(forced-colors:active){#ikmViewerStatus{background:Canvas;color:CanvasText;border-color:CanvasText}#ikmViewerStatus>span{border-color:CanvasText}}
`;
}

// No live region: rapidly moving the pointer must not announce every coordinate.
// Text and title remain available for the current values, without new tab stops.
function install(canvas, read, positionFor, formatPosition = null) {
  const row = document.getElementById('ikmViewerStatus');
  if (!row) return null;
  const fields = Object.fromEntries([...row.querySelectorAll('[data-status]')].map(node => [node.dataset.status, node]));
  let point = null;
  function set(field, text, title = text) {
    const node = fields[field];
    // Text-node updates stay out of the shared toolbar's child-list observer.
    // Only change visibility when a field really appears or disappears.
    if (node.textContent !== text) {
      if (node.firstChild?.nodeType === 3) node.firstChild.data = text;
      else node.textContent = text;
    }
    if (node.title !== title) node.title = title;
    if (node.hidden !== !text) node.hidden = !text;
  }
  function update() {
    const data = read();
    const position = positionFor(canvas, point, data.camera);
    if (formatPosition) {
      const formatted = formatPosition(position, data);
      set('position', formatted.text, formatted.title);
    } else set('position', position ? 'Position: ' + position.x + ', ' + position.y : 'Position: —',
      position ? 'Preview position: ' + position.x + ', ' + position.y + ' pixels relative to the origin' : 'Preview position in pixels relative to the origin');
    if(fields.guides){const g=data.guides;set('guides',g?.visible?'H: '+g.y+' · V: '+g.x:'',g?.visible?'Horizontal guide Y: '+g.y+' · Vertical guide X: '+g.x:'');}
    set('version', data.version, data.versionTitle);
    set('identity', data.identity, data.identity);
    set('context', data.context, data.contextTitle);
  }
  const clear = () => { point = null; update(); };
  if (canvas) {
    canvas.addEventListener('pointermove', event => {
      point = { x: event.clientX, y: event.clientY };
      update();
    });
    canvas.addEventListener('pointerleave', clear);
    canvas.addEventListener('pointercancel', clear);
    window.addEventListener('blur', clear);
  }
  update();
  return { update, clear };
}

module.exports = { worldPosition, html, styles, install };
