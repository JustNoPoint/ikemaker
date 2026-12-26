'use strict';

// Numbered switcher for a viewer's right sidebar sections. It holds no section state of its own: the
// viewer's adapter reports the sections and the current one, and performs every change.
//   adapter = { sections() -> [{id, name}], current() -> id, activate(id), isOpen() -> bool, open(), watch(refresh) }

function client(doc, adapter, anchor) {
  if (!anchor || anchor.parentElement.querySelector('[data-ikm-section-switch]')) return;
  const button = doc.createElement('button');
  button.type = 'button';
  button.dataset.ikmSectionSwitch = '';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-keyshortcuts', 'Shift+F10 Alt+ArrowDown');
  const arrow = (turn, x) => '<g transform="translate(' + x + ' 0) rotate(' + turn + ' 6.5 11)" stroke-linejoin="round"><path class="edge" d="M6.500 2L12.500 9.500H9.200V20H3.800V9.500H.500Z" fill="none" stroke="#0d1f6e" stroke-width="3.200"/><path class="face" d="M6.500 2L12.500 9.500H9.200V20H3.800V9.500H.500Z" fill="url(#ikmSectionArrow)" stroke="#fff" stroke-width="1.200"/></g>';
  button.innerHTML = '<svg viewBox="-1 0 29 22" aria-hidden="true" focusable="false"><defs><linearGradient id="ikmSectionArrow" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dcff"/><stop offset=".5" stop-color="#3b97f7"/><stop offset="1" stop-color="#0b3fae"/></linearGradient></defs>' + arrow(0, 0) + arrow(180, 13) + '</svg><span data-ikm-section-caption>Section</span><span data-ikm-section-number aria-hidden="true"></span>';
  anchor.after(button);
  const number = button.querySelector('[data-ikm-section-number]');
  let menu = null;

  const position = () => {
    const sections = adapter.sections(), at = sections.findIndex(section => section.id === adapter.current());
    return { sections, at };
  };
  function refresh() {
    const { sections, at } = position();
    const text = at < 0 ? '' : String(at + 1);
    if (number.textContent !== text) number.textContent = text;
    button.disabled = !sections.length;
    const where = at < 0 ? 'No section' : 'Section ' + (at + 1) + ' of ' + sections.length + ': ' + sections[at].name;
    const next = adapter.isOpen() ? 'Next section' : 'Show this section';
    button.setAttribute('aria-label', where + '. ' + next);
    button.title = where + '\n' + next + ' · right-click or Shift+F10 for the list';
    if (menu) for (const item of menu.children) item.setAttribute('aria-checked', String(item.dataset.section === adapter.current()));
  }
  // Opening the sidebar moves focus into it; a keyboard user of this button stays here to keep cycling.
  function reveal() {
    const held = doc.activeElement === button;
    adapter.open();
    if (held) setTimeout(() => button.focus({ preventScroll: true }), 0);
  }
  function close(returnFocus) {
    if (!menu) return;
    menu.remove();
    menu = null;
    button.setAttribute('aria-expanded', 'false');
    doc.removeEventListener('pointerdown', outside, true);
    removeEventListener('resize', dismiss);
    removeEventListener('blur', dismiss);
    if (returnFocus) button.focus({ preventScroll: true });
  }
  const dismiss = () => close(false);
  const outside = event => { if (!menu.contains(event.target) && !button.contains(event.target)) close(false); };
  function choose(id) {
    close(true);
    if (id !== adapter.current()) adapter.activate(id);
    if (!adapter.isOpen()) reveal();
    refresh();
  }
  function showMenu() {
    close(false);
    const { sections, at } = position();
    if (!sections.length) return;
    menu = doc.createElement('div');
    menu.dataset.ikmSectionMenu = '';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Right sidebar sections');
    sections.forEach((section, index) => {
      const item = doc.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(index === at));
      item.tabIndex = -1;
      item.dataset.section = section.id;
      const order = doc.createElement('span');
      order.textContent = String(index + 1);
      item.append(order, ' ', section.name);
      item.onclick = () => choose(section.id);
      menu.append(item);
    });
    menu.addEventListener('keydown', event => {
      const items = [...menu.children], here = items.indexOf(event.target);
      const to = { ArrowDown: here + 1, ArrowUp: here - 1, Home: 0, End: items.length - 1 }[event.key];
      if (to !== undefined) items[(to + items.length) % items.length].focus();
      else if (event.key === 'Escape') close(true);
      else if (event.key === 'Tab') { close(true); return; }
      else if (event.key !== 'Enter' && event.key !== ' ') return;
      else event.target.click();
      event.preventDefault();
      event.stopPropagation();
    });
    menu.addEventListener('contextmenu', event => event.preventDefault());
    doc.body.append(menu);
    // Anchored to the button, kept inside the window.
    const at_ = button.getBoundingClientRect(), box = menu.getBoundingClientRect(), edge = 4;
    const below = innerHeight - at_.bottom - edge, above = at_.top - edge;
    const down = below >= box.height || below >= above;
    menu.style.maxHeight = Math.max(60, down ? below : above) + 'px';
    menu.style.left = Math.max(edge, Math.min(at_.right - box.width, innerWidth - box.width - edge)) + 'px';
    menu.style.top = (down ? at_.bottom : Math.max(edge, at_.top - Math.min(box.height, above))) + 'px';
    button.setAttribute('aria-expanded', 'true');
    doc.addEventListener('pointerdown', outside, true);
    addEventListener('resize', dismiss);
    addEventListener('blur', dismiss);
    menu.children[Math.max(0, at)].focus();
  }

  button.addEventListener('click', event => {
    event.stopPropagation();
    if (menu) { close(true); return; }
    if (!adapter.isOpen()) reveal();
    else {
      const { sections, at } = position();
      if (sections.length) adapter.activate(sections[(at + 1) % sections.length].id);
    }
    refresh();
  });
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    showMenu();
  });
  button.addEventListener('keydown', event => {
    const list = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') || (event.key === 'ArrowDown' && !event.ctrlKey && !event.metaKey);
    if (!list && !(event.key === 'Escape' && menu)) return;
    event.preventDefault();
    event.stopPropagation();
    if (list) showMenu(); else close(true);
  });
  adapter.watch(refresh);
  refresh();
}

function style() {
  return `
[data-ikm-section-switch] { position:relative; display:inline-flex; align-items:center; gap:4px; min-width:38px; min-height:24px; padding:1px 11px 1px 4px; }
[data-ikm-section-switch]>svg { width:24px; height:19px; pointer-events:none; }
/* The arrows are the control's identity, so Names mode keeps them beside the word. */
html body [data-ikm-section-switch][data-ikm-section-switch]>svg { display:inline-block; }
[data-ikm-section-switch] [data-ikm-section-number] { position:absolute; right:2px; bottom:0; font-size:9px; line-height:10px; font-weight:700; font-variant-numeric:tabular-nums; pointer-events:none; }
html[data-ikm-action-labels="icons"] [data-ikm-section-caption] { display:none; }
[data-ikm-section-switch]:disabled { opacity:.45; }
[data-ikm-section-switch]:focus-visible, [data-ikm-section-menu]>button:focus-visible { outline:2px solid var(--vscode-focusBorder,Highlight); outline-offset:-2px; }
body[data-viewer-colors="off"] [data-ikm-section-switch]>svg { filter:grayscale(1); }
[data-ikm-section-menu] { position:fixed; z-index:1000; display:flex; flex-direction:column; min-width:170px; max-width:calc(100vw - 8px); overflow:auto; padding:3px; box-sizing:border-box; color:var(--vscode-menu-foreground,var(--vscode-foreground)); background:var(--vscode-menu-background,var(--vscode-editorWidget-background,var(--vscode-editor-background,Canvas))); border:1px solid var(--vscode-menu-border,var(--vscode-contrastBorder,var(--vscode-panel-border,#767676))); border-radius:3px; box-shadow:0 2px 8px rgba(0,0,0,.4); }
[data-ikm-section-menu]>button { display:flex; gap:8px; flex:none; align-items:center; min-height:22px; padding:2px 8px; border:0; background:transparent; color:inherit; font:12px var(--vscode-font-family,"Segoe UI",sans-serif); text-align:left; white-space:nowrap; cursor:pointer; }
[data-ikm-section-menu]>button>span { min-width:1.5em; text-align:right; font-variant-numeric:tabular-nums; }
[data-ikm-section-menu]>button[aria-checked="true"] { font-weight:700; }
[data-ikm-section-menu]>button[aria-checked="true"]::after { content:"✓"; margin-left:auto; }
[data-ikm-section-menu]>button:is(:hover,:focus) { color:var(--vscode-menu-selectionForeground,inherit); background:var(--vscode-menu-selectionBackground,var(--vscode-list-hoverBackground)); }
@media(forced-colors:active) { [data-ikm-section-switch]>svg .edge { stroke:Canvas; } [data-ikm-section-switch]>svg .face { fill:ButtonText; stroke:ButtonText; } [data-ikm-section-menu] { border-color:CanvasText; } }
`;
}

module.exports = { client, style };
