'use strict';

const inspectorSections = Object.freeze(['spritePanel', 'palettePanel', 'paletteCatalogPanel', 'spriteExplorerPanel', 'organizerPanel', 'inspectorGroupsPanel', 'archiveBatchPanel', 'reviewPanel', 'displayPanel', 'layersPanel', 'referencesPanel', 'spriteBrowserPanel']);

function styles() {
  return `
#right1 .sff-inspector-header{display:grid;gap:4px;justify-content:stretch;align-items:stretch;background:var(--vscode-sideBar-background,var(--vscode-editor-background,Canvas));overflow-wrap:anywhere}
#right1 .sff-inspector-header[data-pinned="true"]{position:sticky;top:0;z-index:4}
#right1 .sff-inspector-title{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0}
#right1 .sff-inspector-title strong{flex:1 0 auto;font-weight:600;white-space:nowrap;overflow-wrap:normal}
#right1 .sff-inspector-title::after{content:"";order:1;flex:0 0 100%;height:0;margin-top:-4px}
#right1 .sff-inspector-title .size-tool{order:2;white-space:nowrap}
#right1 .sff-inspector-title #closeSffInspector{padding:0 5px;font-size:16px;line-height:1.1}
#right1 .sff-inspector-section{display:flex;align-items:center;gap:4px;min-width:0;font-weight:normal}
#right1 .sff-inspector-section select{flex:1;min-width:0;width:100%;padding:2px 4px;border:1px solid var(--vscode-dropdown-border,var(--vscode-input-border));color:var(--vscode-dropdown-foreground,var(--vscode-foreground));background:var(--vscode-dropdown-background,var(--vscode-input-background))}
#right1 .sff-inspector-options{font-weight:normal;min-width:0}
#right1 .sff-inspector-options summary{cursor:pointer}
#right1 .sff-inspector-options .tabs{display:grid;gap:4px;margin-top:4px}
#right1 .sff-inspector-options .tabs button{white-space:normal}
#right1 .sff-inspector-options label{display:flex;align-items:center;gap:4px;margin-top:4px}
`;
}

function mountInspectorChrome(header, tabs, pinned, activate, changePin) {
  const rail = header.closest('#right1');
  const pad = () => {
    if (!rail) return;
    rail.style.scrollPaddingTop = header.dataset.pinned === 'true' ? header.offsetHeight + 8 + 'px' : '';
  };
  // Only keyboard focus needs moving out from under the header. After a press the person can see the
  // control, and scrolling would move it and the drop target (also when a repaint restores its focus).
  let pointing = false;
  window.addEventListener('pointerdown', () => { pointing = true; }, true);
  window.addEventListener('keydown', () => { pointing = false; }, true);
  const guard = event => {
    if (!header.isConnected) return rail.removeEventListener('focusin', guard);
    const target = event.target;
    if (pointing || header.dataset.pinned !== 'true' || header.contains(target)) return;
    const overlap = header.getBoundingClientRect().bottom - target.getBoundingClientRect().top;
    if (overlap > 0) rail.scrollTop -= Math.ceil(overlap) + 2;
  };
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const originalTabs = header.querySelector('.tabs');
  const close = header.querySelector('#closeSffInspector');
  const title = node('div', 'sff-inspector-title');
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close inspector');
  close.title = 'Close inspector';
  title.append(node('strong', '', 'Inspector'), ...header.querySelectorAll('.size-tool'), close);

  const section = node('label', 'sff-inspector-section', 'Section');
  const select = node('select');
  select.id = 'sffInspectorSection';
  for (const tab of tabs) {
    const option = node('option', '', tab.textContent.trim());
    option.value = tab.dataset.panel;
    select.append(option);
  }
  select.onchange = () => {
    const tab = tabs.find(item => item.dataset.panel === select.value);
    if (tab) activate(tab);
  };
  section.append(select);

  const options = node('details', 'sff-inspector-options');
  const lockLabel = node('label');
  const lock = node('input');
  lock.type = 'checkbox';
  lock.checked = pinned;
  lock.onchange = () => {
    header.dataset.pinned = String(lock.checked);
    pad();
    changePin(lock.checked);
  };
  lockLabel.append(lock, 'Keep header visible while scrolling');
  options.append(node('summary', '', 'Inspector options'), lockLabel, originalTabs);
  options.onkeydown = event => {
    if (event.key !== 'Escape' || !options.open) return;
    event.preventDefault();
    event.stopPropagation();
    options.open = false;
    options.querySelector('summary').focus();
  };

  header.classList.add('sff-inspector-header');
  header.dataset.pinned = String(pinned);
  header.replaceChildren(title, section, options);
  if (rail) {
    rail.addEventListener('focusin', guard);
    options.addEventListener('toggle', pad);
    if (typeof ResizeObserver === 'function') new ResizeObserver(pad).observe(header);
    pad();
  }
  return select;
}

module.exports = { inspectorSections, styles, mountInspectorChrome };
