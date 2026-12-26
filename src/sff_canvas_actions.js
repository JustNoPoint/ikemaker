'use strict';

const actions = [
  ['Fit', 'fit'],
  ['100%', 'actual'],
  ['Center view', 'resetView'],
  ['Axis', 'axisToggle', 'showAxis'],
  ['Axis Front', 'axisLayerToggle', 'axisLayer', 'front'],
  ['Grid', 'showGrid', 'showGrid'],
  ['Transparency', 'showTransparency', 'showTransparency'],
  ['Canvas appearance…', 'canvasAppearance'],
  ['Thumbnails', 'sffStripToggle', 'sffStripToggle', 'expanded'],
  ['Pin current', 'pinCurrent'],
  ['Align with onion skin…', 'alignWithOnionSkin'],
  ['Export preview PNG', 'exportPreviewPng'],
  ['Sprite actions\u2026', 'spriteContext'],
];

function html() {
  const items = actions.map(([label, target, state]) =>
    '<button type="button" role="' + (state ? 'menuitemcheckbox" aria-checked="false' : 'menuitem') +
    '" data-canvas-target="' + target + '" tabindex="-1">' + label + '</button>').join('');
  return '<div class="sff-canvas-heading"><div class="sff-canvas-title"><b id="sffCanvasArchive"></b>' +
    '<span id="sffCanvasSprite"></span></div><button type="button" id="sffCanvasActions" class="tool" ' +
    'aria-haspopup="menu" aria-expanded="false" aria-controls="sffCanvasMenu">Canvas actions…</button></div>' +
    '<div id="sffCanvasMenu" role="menu" aria-labelledby="sffCanvasActions" popover="auto">' + items + '</div>';
}

const styles = () => `
  .sff-canvas-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;flex:none;padding:1px 0}
  .sff-canvas-title{display:flex;align-items:baseline;gap:5px;min-width:0}
  .sff-canvas-title > *{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .sff-canvas-title b{flex:none;max-width:45%}
  #sffCanvasActions{flex:none;padding:2px 5px;min-height:22px;white-space:nowrap}
  #sffCanvasMenu{position:fixed;inset:auto;margin:0;box-sizing:border-box;min-width:min(170px,calc(100vw - 8px));overflow:auto;
    padding:3px;border:1px solid var(--vscode-menu-border,var(--vscode-panel-border));background:var(--vscode-menu-background,var(--vscode-editor-background));
    color:var(--vscode-menu-foreground,var(--vscode-foreground));box-shadow:0 3px 12px #0005}
  #sffCanvasMenu button{display:block;width:100%;padding:3px 8px;text-align:left;white-space:nowrap;background:transparent;color:inherit;border:0}
  #sffCanvasMenu button:focus,#sffCanvasMenu button:hover{background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground));
    color:var(--vscode-menu-selectionForeground,var(--vscode-list-activeSelectionForeground));outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
  #sffCanvasMenu [aria-disabled="true"]{opacity:.55}
  #sffCanvasMenu [role="menuitemcheckbox"]::before,#sffCanvasMenu [role="menuitem"]::before{content:"";display:inline-block;width:1em;margin-right:4px}
  #sffCanvasMenu [aria-checked="true"]::before{content:"✓"}
`;

function installCanvasActions(actions, model, currentSprite, nameOf, hasImage) {
  const byId = id => document.getElementById(id);
  const archive = byId('sffCanvasArchive'), spriteTitle = byId('sffCanvasSprite');
  archive.textContent = model.filename;
  archive.title = model.fullPath;
  const updateTitle = () => {
    const sprite = currentSprite();
    const identity = sprite ? sprite.group + ',' + sprite.number : '';
    const name = sprite ? nameOf(sprite) : '';
    const caption = sprite ? identity + (name && name !== 'Sprite ' + identity ? ' · ' + name : '') : 'No sprite selected';
    if (spriteTitle.textContent !== caption) {
      spriteTitle.textContent = caption;
      spriteTitle.title = caption;
    }
  };
  updateTitle();

  const trigger = byId('sffCanvasActions'), menu = byId('sffCanvasMenu');
  const items = [...menu.querySelectorAll('button')];
  const open = () => menu.matches(':popover-open');
  function sync() {
    actions.forEach(([, id, stateId, value], index) => {
      const item = items[index], target = byId(id), state = byId(stateId);
      let unavailable = document.body.inert || (id === 'spriteContext' ? !globalThis.ikemenOpenSffSpriteContext : id === 'canvasAppearance' ? !canvasAppearance : !target || target.disabled);
      if (id === 'pinCurrent' || id === 'alignWithOnionSkin') unavailable ||= !currentSprite();
      if (id === 'exportPreviewPng') unavailable ||= !hasImage();
      item.setAttribute('aria-disabled', String(unavailable));
      if (state) {
        const checked = value === 'expanded' ? state.getAttribute('aria-expanded') === 'true' :
          value !== undefined ? state.value === value : state.checked;
        item.setAttribute('aria-checked', String(checked));
      }
    });
  }

  function place() {
    const bounds = trigger.getBoundingClientRect(), roomBelow = innerHeight - bounds.bottom - 4;
    const below = roomBelow >= 170 || roomBelow >= bounds.top;
    menu.style.maxHeight = Math.max(0, below ? roomBelow : bounds.top - 4) + 'px';
    menu.style.left = Math.max(4, bounds.right - menu.offsetWidth) + 'px';
    menu.style.top = (below ? bounds.bottom : bounds.top - menu.offsetHeight) + 'px';
  }

  function show(last = false) {
    sync();
    menu.showPopover();
    trigger.setAttribute('aria-expanded', 'true');
    place();
    items[last ? items.length - 1 : 0].focus();
  }

  function dismiss() {
    if (open()) menu.hidePopover();
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus({ preventScroll: true });
  }

  trigger.onclick = () => { if (open()) dismiss(); else show(); };
  trigger.onkeydown = event => {
    if (open() || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    show(event.key === 'ArrowUp');
  };
  menu.addEventListener('toggle', () => trigger.setAttribute('aria-expanded', String(open())));
  addEventListener('resize', () => { if (open()) place(); });
  menu.onfocusout = event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget) && event.relatedTarget !== trigger && open()) menu.hidePopover();
  };
  menu.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
    if (event.key === 'Tab') { dismiss(); return; }
    const next = {
      ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length,
      Home: 0, End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  };
  for (const item of items) item.onclick = () => {
    sync();
    if (item.getAttribute('aria-disabled') === 'true') return;
    dismiss();
    if(item.dataset.canvasTarget==='spriteContext')globalThis.ikemenOpenSffSpriteContext?.(trigger);
    else if(item.dataset.canvasTarget==='canvasAppearance')canvasAppearance?.open(trigger);
    else byId(item.dataset.canvasTarget).click();
  };
  return updateTitle;
}

const clientScript = () => '(' + installCanvasActions.toString() + ')(' +
  JSON.stringify(actions) + ',model,()=>selected,spriteLabel,()=>Boolean(image))';

module.exports = { html, styles, clientScript };
