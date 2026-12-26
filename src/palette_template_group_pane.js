'use strict';
// Images & Templates: the named swatch groups' compact rows and actions, in the Workshop and in the floated canvas.
// Presentation and focus only. Every button keeps the handler renderTemplateSwatchEditor gives it.
// second() shows the same editor on the other side of the canvas too, without a second editor.
const { paletteTools, spriteTools } = require('./sff_action_icons');

function art() {
  // The arrow already drawn on Export ACT, enlarged; its mirror image moves a group down.
  const arrow = /<path[^>]*>(?=<\/svg>)/.exec(paletteTools.exportAct)[0], open = paletteTools.exportAct.slice(0, paletteTools.exportAct.indexOf('>') + 1);
  const turned = matrix => open + '<g transform="' + matrix + '">' + arrow + '</g></svg>';
  return {
    table: paletteTools.assignPalette, add: paletteTools.addPalette, replace: paletteTools.replacePalette, up: turned('matrix(1.8 0 0 1.8 -28.1 .7)'), down: turned('matrix(1.8 0 0 -1.8 -28.1 31.3)'),
    remove: paletteTools.deletePalette, delete: Object.fromEntries(spriteTools).deleteGroup
  };
}

function client(pictures) {
  const doc = document, ROW = '.compact-template-group';
  // [attribute the existing handlers look for, picture, short name]
  const ACTIONS = [
    ['add-table', 'table', 'To table'],
    ['add-selected', 'add', 'Add'], ['replace-selected', 'replace', 'Replace'], ['move-up', 'up', '↑'], ['move-down', 'down', '↓'],
    ['remove-selected', 'remove', 'Remove'], ['remove-group', 'delete', 'Delete group']
  ];
  const HELP = 'Remove takes the selected colors out of a group; Delete group takes the group away. Colors stay in the template either way. Apply groups & repack updates the image.';
  const control = (row, name) => row.querySelector('[data-' + name + ']');
  const actions = () => ACTIONS.map(([name, picture, text]) => (name === 'remove-group' ? '<i aria-hidden="true"></i>' : '') +
    '<button type="button" data-' + name + (name === 'remove-selected' ? '="true" disabled' : '') + ' data-ikm-action-icon="">' + pictures[picture] +
    '<span data-ikm-action-label>' + text + '</span></button>').join('');
  const help = '<p class="muted" data-ikm-help="Named group actions" data-ikm-help-mode="popover">' + HELP + '</p>';

  // Names, tooltips and reasons follow the group's current name and the current selection.
  function describe(row) {
    const editor = row.closest('.template-palette-authoring'); if (!editor) return;
    const name = control(row, 'group-name').value.trim() || 'this group', count = editor.querySelectorAll('.template-palette-bank .selected').length;
    const own = row.querySelectorAll('.compact-template-group-swatches .selected').length, colors = n => n + ' selected color' + (n === 1 ? '' : 's');
    const total = row.querySelectorAll('.compact-template-group-swatches button').length, bank = editor.querySelector('.template-palette-bank button');
    const none = bank ? ' Select colors first.' : ' This window has no source colors to select.';
    const say = (action, label, title) => { const button = control(row, action); button.setAttribute('aria-label', label); button.title = title; };
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', name + ', ' + total + ' color' + (total === 1 ? '' : 's'));
    say('add-table', 'Add ' + name + ' to the index table', 'Add ' + name + ' to the index table in its shown order. Colors that are already there keep their indexes.');
    say('add-selected', 'Add selection to ' + name, 'Add ' + (count ? colors(count) : 'the selected colors') + ' to ' + name + '.' + (count ? '' : none));
    say('replace-selected', 'Replace colors in ' + name + ' with selection', 'Replace every color in ' + name + ' with ' + (count ? colors(count) : 'the selected colors') + '.' + (count ? '' : none));
    say('move-up', 'Move ' + name + ' up', 'Move ' + name + ' up' + (control(row, 'move-up').disabled ? '. It is already first.' : ''));
    say('move-down', 'Move ' + name + ' down', 'Move ' + name + ' down' + (control(row, 'move-down').disabled ? '. It is already last.' : ''));
    // The full wording is wider than the narrow docked pane.
    const visual = control(row, 'group-order').querySelector('option[value="palette-index"]');
    if (visual) { visual.textContent = 'Palette index'; visual.title = 'Current palette index order (visual)'; }
    control(row, 'remove-selected').disabled = !own;
    say('remove-selected', 'Remove selected colors from ' + name, own ? 'Remove ' + colors(own) + ' from ' + name + '. The group stays.' : 'Remove the selected colors from ' + name + '.' + (bank ? ' Select colors in this group first.' : none));
    say('remove-group', 'Delete group ' + name, 'Delete group ' + name + '. Its ' + total + ' color' + (total === 1 ? ' stays' : 's stay') + ' in the template, unassigned.');
  }

  // Every action redraws all rows. Focus returns to the same control of the same group, wherever that group now is.
  const NAMES = ['group-name', 'group-order', ...ACTIONS.map(entry => entry[0])];
  function hold(host) {
    const at = doc.activeElement, row = at?.closest?.(ROW); if (!row || !host.contains(row)) return null;
    return { key: row.dataset.groupKey, index: [...host.children].indexOf(row), color: at.dataset.colorId || '', name: NAMES.find(name => at.matches('[data-' + name + ']')) };
  }
  function restore(host, held) {
    if (!held) return false;
    const rows = [...host.children], same = rows.find(row => row.dataset.groupKey === held.key), row = same || rows[Math.min(held.index, rows.length - 1)];
    const wanted = same && (held.color ? [...row.querySelectorAll('[data-color-id]')].find(chip => chip.dataset.colorId === held.color) : held.name && control(row, held.name));
    // A control that is gone or now disabled hands focus to the group's name, never to another action.
    const target = wanted && !wanted.disabled ? wanted : row ? control(row, 'group-name') : host.closest('.template-palette-authoring')?.querySelector('[data-new-group-name]');
    target?.focus({ preventScroll: true }); if (target && target !== wanted) target.scrollIntoView({ block: 'nearest' });
    return Boolean(target);
  }
  // Gives focus back after a redraw. The mark tells the page's own focus reveal that nobody moved, so the page stays put.
  const quietly = node => { const mark = 'data-palette-viewport-restore-focus'; node.setAttribute(mark, ''); node.focus({ preventScroll: true }); node.removeAttribute(mark); };

  // Swatch groups on the other side as well. The editor above stays the only one: this is a view of it that follows every change
  // and hands each action to the editor's own control. It keeps no groups, colors or drafts, and has no ids. Only its scroll
  // position, focus, open details and help are its own. palette_compose_layout.js decides where it stands.
  function second() {
    const root = doc.createElement('aside'), source = new WeakMap(), HELP = '.ikm-help-trigger';
    root.className = 'pw-compose-list pw-compose-groups'; root.id = 'pw-compose-groups-second';
    let panel = null, top = 0, back = false, held = null;
    // What belongs to one side, or would tie the two together: ids and references, spoken status, open details, the help's own marks.
    const OWN = /^(id|for|open|aria-(controls|describedby|labelledby|live|owns)|data-ikm-help-(ready|open|refused)|data-palette-viewport-restore-focus)$/;
    const own = (node, name) => OWN.test(name) || name === 'role' && node.getAttribute(name) === 'status';
    const parts = node => [...node.childNodes].filter(item => item.nodeType === 3 || item.nodeType === 1 && !item.matches(HELP));
    function follow(from, to) {
      source.set(to, from);
      if (from.nodeType === 3) { if (to.data !== from.data) to.data = from.data; return; }
      for (const { name, value } of from.attributes) if (!own(from, name) && to.getAttribute(name) !== value) to.setAttribute(name, value);
      for (const name of to.getAttributeNames()) if (!OWN.test(name) && (!from.hasAttribute(name) || own(from, name))) to.removeAttribute(name);
      const now = parts(to), want = parts(from);
      want.forEach((item, at) => {
        let node = now[at];
        if (node?.nodeName !== item.nodeName) {
          const made = item.nodeType === 3 ? doc.createTextNode('') : doc.createElementNS(item.namespaceURI, item.localName);
          if (node) node.replaceWith(made); else to.append(made);
          node = made;
        }
        follow(item, node);
      });
      for (const node of now.slice(want.length)) node.remove();
      if (from.matches('input,select,textarea')) {
        if (to.value !== from.value) to.value = from.value;
        if (to.checked !== from.checked) to.checked = from.checked;
      }
    }
    function draw() {
      if (!panel?.isConnected || !root.isConnected) return;
      const now = parts(root), want = parts(panel);
      if (now.length !== want.length || want.some((item, at) => item.nodeName !== now[at].nodeName)) root.replaceChildren(...want.map(item => item.nodeType === 3 ? doc.createTextNode('') : doc.createElement(item.localName)));
      parts(root).forEach((node, at) => follow(want[at], node));
      // Dragging a group color asks the settings it started in to do the move.
      const settings = root.querySelector('.template-swatch-settings');
      if (settings) settings._ikemakerDropColor = (color, row) => { const from = source.get(settings), to = source.get(row); if (from?._ikemakerDropColor && to?.isConnected) from._ikemakerDropColor(color, to); };
    }
    const changes = new MutationObserver(draw), typed = () => queueMicrotask(draw);
    function watch(next) {
      if (next === panel) return;
      changes.disconnect();
      for (const type of ['input', 'change']) { panel?.removeEventListener(type, typed); next?.addEventListener(type, typed); }
      panel = next;
      if (panel) changes.observe(panel, { subtree: true, childList: true, attributes: true, characterData: true });
    }
    // The editor gives focus back after it redraws. That must find nothing of ours, or focus would jump to the other side.
    function pass(target, work) {
      const at = doc.activeElement, inside = root.contains(at) ? at : null, host = root.querySelector('.compact-template-groups'), group = host && hold(host);
      inside?.blur();
      work();
      draw(); changes.takeRecords();
      if (!inside || !root.isConnected || doc.activeElement && doc.activeElement !== doc.body) return;
      const rows = root.querySelector('.compact-template-groups');
      if (group && rows && restore(rows, group)) return;
      if (inside.isConnected && !inside.disabled) quietly(inside); else { const name = root.querySelector('[data-new-group-name]'); if (name) quietly(name); }
    }
    const twin = target => { const node = source.get(target); return node?.isConnected ? node : null; };
    root.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.matches(HELP)) return;
      event.preventDefault(); event.stopPropagation();
      const { shiftKey, ctrlKey, altKey, metaKey, detail } = event, to = twin(button);
      if (to) pass(button, () => to.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, shiftKey, ctrlKey, altKey, metaKey, detail })));
    });
    for (const type of ['input', 'change']) root.addEventListener(type, event => {
      const field = event.target, to = twin(field);
      event.stopPropagation();
      if (!to) return;
      const send = () => {
        if (field.matches('[type=checkbox],[type=radio]')) to.checked = field.checked; else to.value = field.value;
        to.dispatchEvent(new Event(type, { bubbles: true }));
      };
      // A text field keeps focus and caret while it is typed in, and lets focus go on when it is left.
      if (type === 'change' && !field.matches('input:not([type=checkbox],[type=radio])')) pass(field, send); else { send(); draw(); }
    });
    root.addEventListener('keydown', event => { if (event.repeat && event.key === 'Enter' && event.target.closest('.template-organized-palette')) event.preventDefault(); });
    for (const type of ['dragstart', 'dragover', 'dragleave', 'drop', 'dragend']) root.addEventListener(type, event => {
      const node = event.target.nodeType === 1 ? event.target : event.target.parentElement, to = twin(node);
      if (!to) return;
      event.stopPropagation();
      // The same spot in the same cell or row, where the editor has it.
      const here = node.getBoundingClientRect(), there = to.getBoundingClientRect();
      const sent = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: event.dataTransfer, relatedTarget: event.relatedTarget && source.get(event.relatedTarget) || null,
        clientX: there.left + (event.clientX - here.left) * (there.width / (here.width || 1)), clientY: there.top + (event.clientY - here.top) * (there.height / (here.height || 1)) });
      if (!to.dispatchEvent(sent)) event.preventDefault();
    });
    root.addEventListener('scroll', () => { if (root.clientHeight && !back) top = root.scrollTop; }, { passive: true });
    // A canvas redraw takes this out of the document for a moment. Remember what had focus in it.
    doc.addEventListener('focusin', event => { held = root.contains(event.target) ? event.target : null; }, true);
    doc.addEventListener('pointerdown', event => { if (!root.contains(event.target)) held = null; }, true);
    const shown = () => root.isConnected && !root.hidden && root.clientHeight > 0;
    return {
      root, shown,
      // Puts it beside the editor in "from", or takes it out of the page.
      place(parent, open, from) {
        if (!parent || !from) { watch(null); if (root.parentNode) root.remove(); return; }
        const moved = root.parentNode !== parent, opened = root.hidden && open, other = panel !== from;
        if (moved) { back = true; parent.append(root); }
        if (opened) back = true;
        root.hidden = !open;
        watch(from);
        if (moved || other) draw();
        // Only after the page's own redraw: it guards its scroll position while it draws, and focus moving then would end that.
        if (open && (moved || opened)) setTimeout(() => { if (held && shown() && root.contains(held) && !held.disabled && doc.activeElement === doc.body) quietly(held); });
      },
      // The side gets its height only after the arrangement is measured, so the scroll position is set again then.
      settle() { if (back && shown()) { root.scrollTop = top; back = false; } },
      top: () => top,
      restart() { top = 0; back = true; held = null; },
      focus() { const node = held && root.contains(held) && !held.disabled ? held : root.querySelector('[data-group-name],[data-new-group-name]'); node?.focus({ preventScroll: true }); }
    };
  }
  return { actions, help, describe, hold, restore, second };
}

function clientScript() {
  return 'const templateGroupPane=(' + client.toString() + ')(' + JSON.stringify(art()) + ');';
}

function styles() {
  // The never-matching ids outrank the shared icon rules, which would stretch 16px swatches to 24px.
  const top = 'html:not(#ikm-a):not(#ikm-b):not(#ikm-c)', act = top + ' .compact-template-group-actions>button', icons = top + '[data-ikm-action-labels="icons"]';
  const line = 'var(--vscode-panel-border,#80808059)', companion = 'body[data-template-companion="true"] .template-canvas-workspace';
  const second = '.pw-template-desk .pw-compose-list.pw-compose-groups';
  return [
    second + '{display:block;padding:0;overflow:auto;overscroll-behavior:contain;overflow-anchor:none;container-type:normal;font-size:inherit}',
    second + '[hidden]{display:none}',
    second + ' .template-swatch-settings{margin:0;border:0;min-width:0}',
    '.compact-template-groups.compact-template-groups{gap:3px}',
    '.compact-template-group.compact-template-group{display:flex;flex-wrap:wrap;align-items:center;gap:3px 4px;padding:3px 4px}',
    // Name, order and count share one line; swatches and actions share the next when they fit.
    '.compact-template-group::before{content:"";order:1;flex:0 0 100%;height:0;margin-bottom:-3px}',
    top + ' .compact-template-group>[data-group-name]{flex:1 1 60px;min-width:0;height:24px;box-sizing:border-box;margin:0}',
    top + ' .compact-template-group>[data-group-order]{flex:0 0 auto;width:auto;field-sizing:content;min-width:min(110px,40%);max-width:calc(100% - 24px);height:24px;box-sizing:border-box;margin:0 24px 0 0}',
    // The order field is as wide as its chosen text and wraps under the name when the pane is narrow.
    // Its right margin and the count's matching negative one keep the two on the same line.
    '.compact-template-group>span{flex:0 0 auto;min-width:16px;margin-left:-24px;text-align:right;font-size:12px}',
    top + ' .compact-template-group-swatches{order:2;display:flex!important;flex:0 1 auto;flex-wrap:wrap;gap:1px;width:auto;min-width:0;max-width:271px}',
    top + ' .compact-template-group-swatches>button{height:16px!important;min-height:16px!important;margin:0!important}',
    '.compact-template-group-swatches:empty::before{content:"No colors";color:var(--vscode-descriptionForeground);font-size:12px}',
    '.compact-template-group-actions.compact-template-group-actions{order:3;display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;gap:2px;margin-left:auto}',
    act + '{min-width:0;min-height:24px!important;margin:0!important;padding:1px 3px!important;font-size:12px!important;line-height:1.3;white-space:nowrap}',
    act + '>svg{display:none;width:18px;height:18px;flex:none;pointer-events:none}',
    act + '::before{content:none!important}',
    act + ':focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:-2px}',
    top + ' .compact-template-group-actions>:is([data-move-up],[data-move-down]){min-width:24px}',
    // Only deleting the group is drawn as destructive.
    top + '[data-ikm-action-labels="named"] .compact-template-group-actions>[data-remove-selected]{background:transparent!important;border-color:' + line + '!important}',
    icons + ' .compact-template-group-actions{gap:0}',
    icons + ' .compact-template-group-actions>i{flex:0 1 auto;width:6px}',
    icons + ' .compact-template-group-actions>button{display:inline-flex!important;align-items:center;justify-content:center;flex:0 0 24px!important;width:24px!important;min-width:24px!important;max-width:24px!important;height:24px!important;padding:0!important}',
    icons + ' .compact-template-group-actions>button>svg{display:block}',
    icons + ' .compact-template-group-actions>button>span{display:none!important}',
    'body[data-viewer-colors="off"] .compact-template-group-actions svg{filter:grayscale(1)}',
    '@media(forced-colors:active){.compact-template-group-actions svg,.compact-template-group-actions svg [stroke]:not([stroke="none"]){stroke:ButtonText}.compact-template-group-actions svg [fill]:not([fill="none"]){fill:Canvas}.compact-template-group-actions button:disabled svg{stroke:GrayText}' +
      top + ' .compact-template-group-swatches>button{forced-color-adjust:none}}',
    // Floated canvas: beside the board the pane is as tall as the window; stacked, the page is the only scrollbar.
    '@media(min-width:901px){' + companion + '>div,' + companion + '>.template-canvas-palette-panel{max-height:clamp(300px,calc(100vh - 16px),900px)!important}}',
    '@media(max-width:900px){' + companion + '>.template-canvas-palette-panel{max-height:none!important;overflow:visible}}',
    // Workshop, stacked: the canvas section already scrolls, so the pane no longer adds a 200px box inside it.
    '@media(max-width:560px){.pw-template-desk .template-canvas-workspace>.template-canvas-palette-panel{max-height:none!important;overflow:visible}}'
  ].join('\n');
}

module.exports = { clientScript, styles };
