'use strict';
/*
 * Images & Templates > Image Canvas: the approved "swatch groups left" arrangement.
 *   left   Swatch groups at first
 *   center the template canvas
 *   right  Tools at first: separator line and template tools, the canvas section's own controls
 *   below  the existing reference thumbnails, with their own page
 * Either side can show Swatch groups, Tools, Thumbnails or List. Swatch groups and Tools can stand on both sides: each exists once, and
 * the side that asked last shows a second view of it (palette_template_group_pane.js). Swap sides exchanges left and right as they are,
 * with the desk's own order handling.
 *
 * Without room for three columns, the view in the canvas section stands below the canvas. A strip between the two says so and goes there and back.
 *
 * Presentation only. The live nodes are moved, never copied, and every control keeps its handler.
 * Order, closed drawers, widths, the thumbnail strip and the views of the two sides stay in the existing desk preferences (prefs).
 * The two List views come from palette_compose_lists.js.
 * Thumbnails on the left is the original gallery with all its commands. On the right it is the right list shown as a grid. Swap exchanges them.
 * composeLayout() returns the page's dockTemplate(host). It runs inside the webview, so it must stay self-contained.
 * It uses one thing of that page by name: templateGroupPane.
 */
function composeLayout(doc, dock, installRecovery, installDivider, prefs, reorder, bridge, lists) {
  const win = doc.defaultView, ORDER = ['thumbnails', 'swatches', 'canvas'], SWAPPED = ['canvas', 'swatches', 'thumbnails'], KEY = 'pwComposeToolsV1';
  const VIEWS = { swatches: 'Swatch groups', tools: 'Tools', thumbnails: 'Thumbnails', list: 'List' };
  const APPROVED = () => ({ order: ORDER.slice(), closed: { thumbnails: true, canvas: false, swatches: false }, references: true });
  const TOOLS_MIN = 200, TOOLS_MAX = 640, BOARD_MIN = 240, GAP = 5;
  const inner = { read: prefs.read, patch: prefs.patch, reset: prefs.reset };
  let current = null;
  const seconds = { swatches: null, tools: null }; // the second views, once asked for

  // The two views, and the width and closed state of the side in the canvas section. This page's own state comes first, so a reload
  // shows what this page showed. A new page has none and starts from the saved preferences.
  const stored = (() => { let own; try { own = bridge.getState()?.[KEY]; } catch { /* no page state */ } return own || inner.read().compose || {}; })();
  const tools = { closed: stored.closed === true, width: Number.isInteger(stored.width) && stored.width >= TOOLS_MIN && stored.width <= TOOLS_MAX ? stored.width : null };
  function saveTools() {
    const now = { left, right, crossed, twin, galleryHidden, ...tools };
    try { bridge.setState({ ...bridge.getState(), [KEY]: now }); } catch { /* no page state */ }
    // The approved arrangement is saved as null, which is also what Reset leaves.
    const views = left === 'swatches' && right === 'tools' && !crossed && !galleryHidden && !tools.closed && tools.width === null ? null : now;
    const saved = inner.read().compose;
    if (views ? !saved || Object.keys(now).some(name => saved[name] !== now[name]) : saved) write({ compose: views });
  }

  // Untouched preferences get the approved arrangement. A layout someone changed is kept as it is.
  // Nothing is saved until the person changes something; then the whole arrangement is saved with it.
  const first = inner.read();
  let fresh = first.order.join() === 'thumbnails,canvas,swatches' && !Object.values(first.closed).some(Boolean) && !first.references &&
    first.contact === null && first.palette === null && first.canvasFloor === 280 && first.referenceHeight === 128 && first.referenceSide === 'below';
  let compose = fresh || first.order[2] === 'canvas' && (first.closed.thumbnails || first.closed.swatches);
  // "left" and "right" name the two pickers by their approved side, and hold the view each shows. Crossed, each stands on the other side.
  // Thumbnails on "left" is the original gallery, on "right" the right list as a grid. So each picker keeps its own images, page and filter.
  const drawerOpen = first.closed.thumbnails !== first.closed.swatches ? (first.closed.swatches ? 'thumbnails' : 'swatches') : fresh ? 'swatches' : null;
  let left = drawerOpen || (stored.left === 'thumbnails' ? 'thumbnails' : 'swatches');
  if (left === 'thumbnails' && stored.leftList === true) left = 'list'; // page state from before both pickers had every view
  let right = VIEWS[stored.right] && stored.right !== 'swatches' ? stored.right : 'tools';
  // With Swatch groups or Tools on both sides: whose side shows the second view. The real one stays on the other side.
  let twin = stored.twin === 'left' ? 'left' : 'right';
  const side = group => (group === 'left') === crossed ? 'Right' : 'Left';
  const viewOf = group => group === 'left' ? left : right;
  // The swap is a desk preference of its own. It says nothing about an own layout, which is shown as it was made.
  let crossed = compose && first.composeSwapped, galleryHidden = false, at = plan();
  // Swatch groups on the right beside Tools look the same crossed or not. On a new page, Thumbnails on the left is then the original gallery.
  if (crossed && left === 'swatches' && right === 'tools') { left = 'tools'; right = 'swatches'; crossed = false; at = plan(); }
  // This page's own state counts when it agrees with the saved desk. A new page starts with the saved drawer, and Tools beside it.
  if (compose && typeof stored.crossed === 'boolean' && VIEWS[stored.left] && VIEWS[stored.right]) {
    const before = [left, right, crossed];
    left = stored.left; right = stored.right; crossed = stored.crossed; at = plan();
    if (at.mirror === first.composeSwapped && (!drawerOpen || drawerOpen === (at.both ? 'swatches' : at.drawer))) galleryHidden = stored.galleryHidden === true;
    else { [left, right, crossed] = before; at = plan(); }
  }
  // The view both sides show with one real pane between them, or ''. Two lists or grids are two real ones.
  function twins() { return left === right && (left === 'swatches' || left === 'tools') ? left : ''; }
  // Where the two views stand. Tools can only stand in the canvas section, Swatch groups and the gallery only in their desk drawers, a list in either.
  // So the second view of Swatch groups stands in the section, and the second view of Tools in the thumbnails drawer's place.
  // holder: whose view is in the section. drawer: the desk drawer in use for the other one. mirror: that drawer is on the right.
  // The gallery beside Swatch groups uses both desk drawers (both), and nothing beside the canvas in the section.
  function plan() {
    const both = left === 'thumbnails' && right === 'swatches';
    const holder = both ? null : twins() === 'swatches' ? twin : twins() ? (twin === 'left' ? 'right' : 'left') : left === 'tools' || right === 'swatches' ? 'left' : 'right';
    const desk = both || holder === 'left' ? 'right' : 'left', mirror = side(desk) === 'Right';
    const order = both ? (mirror ? ['thumbnails', 'canvas', 'swatches'] : ['swatches', 'canvas', 'thumbnails']) : mirror ? SWAPPED : ORDER;
    return { both, holder, desk, mirror, order: order.join(' '), drawer: viewOf(desk) === 'swatches' ? 'swatches' : 'thumbnails' };
  }
  const listOf = group => twins() ? (group === twin ? second(twins()) : null) : viewOf(group) === 'list' || group === 'right' && viewOf(group) === 'thumbnails' ? lists[group] : null;
  const second = view => seconds[view] ||= view === 'tools' ? secondTools() : templateGroupPane.second();
  const drawerOf = group => at.holder === group ? null : at.both && group === 'left' ? 'thumbnails' : at.drawer === 'swatches' || at.both ? 'swatches' : 'thumbnails';
  prefs.read = () => {
    const now = inner.read();
    if (fresh) return { ...now, ...APPROVED() };
    return compose && at.both ? { ...now, closed: { ...now.closed, thumbnails: galleryHidden } } : now;
  };
  prefs.patch = change => {
    // Saved as an order, the swap would read as an own layout. So the order is saved as before the swap, with the swap beside it.
    if (change?.order && compose && at.both && change.order.join(' ') === at.order) return;
    if (change?.order) {
      const composeSwapped = compose && !at.both && at.mirror && change.order[0] === 'canvas';
      // Moved by a grip with both desk drawers in use: that is an own layout, saved as it is seen.
      const closed = compose && at.both ? { closed: { thumbnails: galleryHidden, swatches: inner.read().closed.swatches } } : null;
      change = { ...change, ...closed, composeSwapped, order: composeSwapped ? change.order.slice().reverse() : change.order };
    } else if (compose && at.both && typeof change?.closed?.thumbnails === 'boolean') {
      // Saved, both drawers open would read as an own layout. So the saved desk has Swatch groups on its side, and this page knows the rest.
      const { thumbnails, ...closed } = change.closed;
      galleryHidden = thumbnails; saveTools();
      if (!Object.keys(closed).length) return;
      change = { ...change, closed };
    }
    return write(change);
  };
  function write(change) {
    if (!fresh) return inner.patch(change);
    fresh = false;
    const base = APPROVED();
    return inner.patch({ ...base, ...change, closed: { ...base.closed, ...change?.closed } });
  }
  prefs.reset = () => {
    const result = inner.reset();
    fresh = false; compose = true; left = 'swatches'; right = 'tools'; crossed = galleryHidden = false; twin = 'right'; toolsTop = 0; for (const view of Object.values(seconds)) view?.restart(); at = plan(); tools.closed = false; tools.width = null; place = { below: false, off: 0 }; saveTools();
    // The desk's own reset runs to its end first; then the approved arrangement takes its place.
    win.queueMicrotask(() => { inner.patch(APPROVED()); if (current) arrange(current.desk); });
    return result;
  };

  const control = (desk, id) => desk.querySelector('[data-template-drawer-control="' + id + '"]');
  const pane = (desk, id) => desk.querySelector('[data-template-drawer="' + id + '"]');
  const isOpen = (desk, id) => Boolean(pane(desk, id)) && !pane(desk, id).hasAttribute('data-pane-closed');
  // Uses the drawers' own buttons, so scroll, focus and preferences are handled where they already are.
  function setOpen(desk, id, open) {
    if (pane(desk, id) && isOpen(desk, id) !== open) control(desk, id)?.querySelector(open ? '[data-pane-reopen]' : '[data-pane-collapse]')?.click();
  }
  const isHidden = (desk, group) => at.holder === group ? tools.closed : !isOpen(desk, drawerOf(group));
  // Puts the desk in the arrangement the two views ask for. A hidden side stays hidden, except the one just asked for.
  function apply(desk, change, asked) {
    const hidden = compose ? { left: isHidden(desk, 'left'), right: isHidden(desk, 'right') } : { left: false, right: false };
    if (asked) hidden[asked] = false;
    change(); compose = true; at = plan();
    desk.dataset.templateOrder = at.order;
    reorder(desk);
    if (at.both) galleryHidden = hidden.left;
    tools.closed = at.holder ? hidden[at.holder] : false;
    saveTools();
    for (const group of ['left', 'right']) if (at.holder !== group) setOpen(desk, drawerOf(group), !hidden[group]);
    if (!at.both) setOpen(desk, at.drawer === 'swatches' ? 'thumbnails' : 'swatches', false);
    const now = prefs.read(), want = { composeSwapped: at.mirror, closed: { thumbnails: at.both || !isOpen(desk, 'thumbnails'), swatches: !isOpen(desk, 'swatches') } };
    const saved = at.both ? inner.read().closed : now.closed;
    if (now.composeSwapped !== want.composeSwapped || saved.thumbnails !== want.closed.thumbnails || saved.swatches !== want.closed.swatches || now.order[2] !== 'canvas') write(now.order[2] === 'canvas' ? want : { ...want, order: ORDER.slice() });
    current.syncTools?.();
    sync();
  }
  function arrange(desk) {
    apply(desk, () => {});
    setOpen(desk, 'canvas', true);
    const strip = desk.querySelector('.pw-ref-toggle[aria-expanded="false"]');
    if (strip) strip.click();
  }
  const swap = (desk, asked) => apply(desk, () => { crossed = !crossed; }, asked);

  // A picker was changed. Only its own side changes; what stands on the other side stays, with its page, filter and place.
  function choose(desk, group, select) {
    const view = select.value;
    if (view === 'own') return;
    const set = () => { if (group === 'left') left = view; else right = view; if (twins()) twin = group; };
    if (compose) {
      // The side that showed the second view gets the real one, at the place the view was at.
      const pair = twins(), top = pair && group !== twin && view !== pair ? seconds[pair]?.top() ?? null : null;
      if (view !== viewOf(group)) seconds[view]?.restart();
      if (top !== null && pair === 'tools') toolsTop = top;
      apply(desk, set, group); showAsked(group);
      const real = pair === 'tools' ? current.box : pane(desk, 'swatches');
      if (top !== null && real) real.scrollTop = top;
      return;
    }
    // From an own layout: the right side has no picker yet, so it gives way.
    crossed = false; set();
    if (twins()) right = left === 'tools' ? 'swatches' : 'tools';
    arrange(desk);
  }
  // The names follow the sides: the picker called Left always changes what stands on the left, and comes first.
  function nameSides(desk, on) {
    const pager = desk.querySelector(':scope > nav.contact-pager-above'), strip = pager?.querySelector('.pw-template-drawer-strip');
    const labels = { left: desk.querySelector('.pw-compose-left:not(.pw-compose-right-view)'), right: desk.querySelector('.pw-compose-right-view') };
    for (const group of ['left', 'right']) {
      const label = labels[group], name = side(group);
      if (!label || label.dataset.side === name) continue;
      label.dataset.side = name;
      label.firstChild.data = name + ' ';
      const select = label.querySelector('select');
      select.setAttribute('aria-label', name + ' side view');
      select.title = 'Choose what the ' + name.toLowerCase() + ' side shows. The template canvas stays as it is.';
    }
    let button = desk.querySelector('.pw-compose-swap');
    if (!on || !strip) button?.remove();
    else if (!button) {
      button = doc.createElement('button');
      button.type = 'button'; button.className = button.id = 'pw-compose-swap';
      button.setAttribute('aria-label', 'Swap sides');
      button.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h14l-4-4m7 12H6l4 4"/></svg>';
      button.onclick = () => swap(desk);
    }
    // Beside the drawer buttons. The pager's first control stays its page selector, which receives focus on entry.
    if (strip) {
      const first = crossed && labels.right || labels.left, second = first === labels.left ? labels.right : labels.left;
      const row = [first, on ? button : null].filter(Boolean);
      if (row.some((node, i) => node.nextElementSibling !== (row[i + 1] || strip))) keepFocus(() => strip.before(...row));
      if (second && pager.lastElementChild !== second) keepFocus(() => pager.append(second));
    }
    if (on && button) {
      const now = 'Left is ' + VIEWS[crossed ? right : left] + ', right is ' + VIEWS[crossed ? left : right] + '.';
      if (button.getAttribute('aria-description') !== now) { button.title = 'Swap sides. ' + now; button.setAttribute('aria-description', now); }
    }
  }

  // Moves a live node and leaves a marker, so the earlier arrangement can be put back exactly.
  let moved = [];
  function put(node, parent, before) {
    const marker = doc.createComment('');
    node.before(marker);
    moved.push([node, marker]);
    parent.insertBefore(node, before);
  }
  function putBack() {
    for (const [node, marker] of moved.reverse()) if (marker.isConnected) marker.replaceWith(node);
    moved = [];
  }
  function keepFocus(work) {
    const at = doc.activeElement;
    work();
    if (at && at !== doc.body && at.isConnected && doc.activeElement !== at) at.focus({ preventScroll: true });
  }

  const FIRST = ['.template-border-tools', '.template-exact-fields', '#templateImagePositionStatus'];
  function gatherTools(section, workspace) {
    let box = section.querySelector(':scope > .pw-compose-tools');
    const rank = node => { const at = FIRST.findIndex(name => node.matches(name)); return at < 0 ? FIRST.length : at; };
    const loose = [...section.children].filter(node => node !== workspace && node !== box && node !== lists.left.root && node !== lists.right.root && node !== seconds.swatches?.root && !node.matches('.pw-compose-jump') && node.tagName !== 'H3').sort((a, b) => rank(a) - rank(b));
    if (!box) {
      box = doc.createElement('aside');
      box.className = 'pw-compose-tools';
      box.setAttribute('aria-label', 'Separator line and template tools');
      section.append(box);
      box.addEventListener('scroll', () => { if (box.clientHeight) toolsTop = box.scrollTop; }, { passive: true });
    }
    for (const node of loose) put(node, box, null);
    return box;
  }
  let toolsTop = 0;
  // Tools on the other side as well: the same kind of second view as for Swatch groups. The controls in the section stay the only ones.
  // What changes the canvas on this screen works from either side, through the real control. Every other command opens something else (a file
  // dialog, a review, another window or step), so from here it only leads to its real button.
  const HERE = ['resetTemplateAnnotationColor', 'drawTemplateBorder', 'undoTemplateBorders', 'redoTemplateBorders', 'clearTemplateBorders', 'applyTemplateImagePosition', 'applyTemplateDisplay'];
  function secondTools() {
    const view = templateGroupPane.second(), root = view.root, buttons = node => [...node?.querySelectorAll('button:not(.ikm-help-trigger)') || []];
    root.className = 'pw-compose-list pw-compose-second-tools'; root.id = 'pw-compose-tools-second';
    const real = button => { const to = buttons(current?.box)[buttons(root).indexOf(button)]; return to?.textContent === button.textContent ? to : null; };
    const put = (node, name, value) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };
    // The page finds the real controls by these class names, so the second view must not carry them.
    function tidy() {
      for (const node of root.querySelectorAll('[class*="template-"]')) if (/(^| )template-/.test(node.className)) node.className = node.className.replace(/(^| )template-/g, '$1second-template-');
      const there = side(twin === 'left' ? 'right' : 'left');
      for (const button of buttons(root)) {
        const to = real(button);
        if (!to || HERE.includes(to.id)) continue;
        const text = 'Goes to this command in Tools on the ' + there.toLowerCase() + '. Nothing runs yet.';
        put(button, 'data-compose-go', there); put(button, 'aria-description', text);
        if (!button.disabled) put(button, 'title', text);
      }
    }
    new win.MutationObserver(tidy).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'title', 'disabled', 'data-compose-go'] });
    root.addEventListener('click', event => {
      const button = event.target.closest('button'), to = button && !button.matches('.ikm-help-trigger') && real(button);
      if (button && !button.matches('.ikm-help-trigger') && !(to && HERE.includes(to.id))) { event.preventDefault(); event.stopImmediatePropagation(); if (to) leadTo(to); }
    }, true);
    // The canvas section's own keys, as they work in the real pane.
    root.addEventListener('keydown', event => {
      const { key, code, ctrlKey, metaKey, shiftKey, altKey } = event;
      if (!(ctrlKey || metaKey) || altKey || !/^[yz]$/i.test(key) || event.target.matches('input,textarea,select')) return;
      if (!current?.section?.dispatchEvent(new win.KeyboardEvent('keydown', { key, code, ctrlKey, metaKey, shiftKey, cancelable: true }))) { event.preventDefault(); event.stopPropagation(); }
    });
    return {
      ...view,
      place(...args) { view.place(...args); if (root.isConnected) tidy(); },
      focus() { view.focus(); if (!root.contains(doc.activeElement)) root.querySelector(':is(input,select,button):not(:disabled)')?.focus({ preventScroll: true }); }
    };
  }
  // Shows a command in the real Tools and gives it focus. It runs only when it is pressed there.
  function leadTo(button) {
    const { desk } = current;
    if (tools.closed) control(desk, 'tools')?.querySelector('[data-pane-reopen]')?.click();
    // The key that led here may still be down; it must not press the button too.
    const wait = event => { if (event.repeat) { event.preventDefault(); event.stopImmediatePropagation(); } }, done = () => { doc.removeEventListener('keydown', wait, true); doc.removeEventListener('keyup', done, true); };
    doc.addEventListener('keydown', wait, true); doc.addEventListener('keyup', done, true);
    win.queueMicrotask(() => {
      const { section, box } = current, scroller = desk.hasAttribute('data-compose-stacked') ? section : box;
      if (!button.isConnected || !box.contains(button)) return;
      const here = scroller.getBoundingClientRect(), at = button.getBoundingClientRect();
      scroller.scrollTop += at.top - here.top - (here.height - at.height) / 2;
      const mark = 'data-palette-viewport-restore-focus';
      button.setAttribute(mark, ''); button.focus({ preventScroll: true }); button.removeAttribute(mark);
      button.setAttribute('data-compose-asked', '');
      button.addEventListener('blur', () => button.removeAttribute('data-compose-asked'), { once: true });
    });
  }
  // Named groups first in the swatch pane, then the organized table, source colors and image options.
  function groupsFirst(section) {
    const groups = section.querySelector('.template-palette-authoring .compact-template-groups'), organized = groups?.parentElement;
    if (!groups || !organized.parentElement.matches('.template-palette-authoring')) return;
    let start = groups;
    while (start && start.tagName !== 'B') start = start.previousElementSibling;
    if (!start || start === organized.firstElementChild) return;
    const run = [], end = groups.nextElementSibling?.matches('.actions') ? groups.nextElementSibling : groups, authoring = organized.parentElement;
    for (let node = start; node; node = node === end ? null : node.nextElementSibling) run.push(node);
    const top = organized.firstChild;
    for (const node of run) put(node, organized, top);
    if (authoring.firstElementChild !== organized) put(organized, authoring, authoring.firstChild);
    const options = [];
    for (let node = authoring.previousElementSibling; node && node.tagName !== 'LEGEND'; node = node.previousElementSibling) options.unshift(node);
    const after = authoring.nextSibling;
    for (const node of options) put(node, authoring.parentElement, after);
  }

  function leftSelect(desk) {
    const pager = desk.querySelector(':scope > nav.contact-pager-above');
    let label = desk.querySelector('.pw-compose-left:not(.pw-compose-right-view)');
    if (!label && pager) {
      label = doc.createElement('label');
      label.className = 'pw-compose-left';
      label.append('Left ', doc.createElement('select'));
      const select = label.lastElementChild;
      select.append(new win.Option('Own layout', 'own'), ...Object.entries(VIEWS).map(([value, name]) => new win.Option(name, value)));
      select.onchange = () => choose(desk, 'left', select);
      select.onkeydown = event => enterJumps(event, 'left');
      pager.append(label);
    }
    if (!label) return;
    const select = label.querySelector('select');
    select.options[0].hidden = select.options[0].disabled = compose;
    select.value = compose ? left : 'own';
    // A list on the desk's side stands in the thumbnails drawer's place, so that drawer's buttons speak for it.
    const list = compose && listOf(at.desk);
    nameDrawer(control(desk, 'thumbnails'), list ? VIEWS[viewOf(at.desk)] : 'Thumbnails', list ? list.root : pane(desk, 'thumbnails'));
  }
  // Renames a drawer's own two buttons without replacing them.
  function nameDrawer(span, label, node) {
    for (const [name, verb] of [['paneCollapse', 'Collapse '], ['paneReopen', 'Expand ']]) {
      const button = [...span?.querySelectorAll('button') || []].find(item => item.dataset[name]);
      if (!button || button.getAttribute('aria-label') === verb + label) continue;
      const text = doc.createTreeWalker(button, 4).nextNode();
      if (text) text.data = label;
      button.title = verb + label;
      button.setAttribute('aria-label', verb + label);
      if (node?.id) button.setAttribute('aria-controls', node.id);
    }
  }
  function rightSelect(desk, on) {
    const pager = desk.querySelector(':scope > nav.contact-pager-above');
    let label = desk.querySelector('.pw-compose-right-view');
    if (!on || !pager) { label?.remove(); return; }
    if (!label) {
      label = doc.createElement('label');
      label.className = 'pw-compose-left pw-compose-right-view';
      label.append('Right ', doc.createElement('select'));
      const select = label.lastElementChild;
      select.append(...Object.entries(VIEWS).map(([value, name]) => new win.Option(name, value)));
      select.onchange = () => choose(desk, 'right', select);
      select.onkeydown = event => enterJumps(event, 'right');
      pager.append(label);
    }
    label.querySelector('select').value = right;
  }
  // The view in the canvas section: Tools, or a list in front of them.
  const sectionList = () => at.holder && listOf(at.holder);
  const nameTools = (span, box) => { if (at.holder) nameDrawer(span, VIEWS[viewOf(at.holder)], sectionList()?.root || box); };
  function toolsControl(desk, box) {
    const strip = desk.querySelector('.pw-template-drawer-strip'), old = control(desk, 'tools');
    if (!strip || current.box === box && old?.parentElement === strip) return;
    const focused = old?.contains(doc.activeElement);
    old?.remove();
    const span = doc.createElement('span');
    span.className = 'pw-template-drawer';
    span.dataset.templateDrawerControl = 'tools';
    strip.append(span);
    current.box = box;
    current.syncTools = installRecovery(span, [{ id: 'tools', label: 'Tools', node: box, heading: span }], () => tools.closed, (id, closed) => {
      const held = span.contains(doc.activeElement);
      tools.closed = closed; saveTools();
      win.queueMicrotask(() => { placeLists(); layout(); settleLists(); if (closed && held && (doc.activeElement === doc.body || span.contains(doc.activeElement))) span.querySelector('[data-pane-reopen]').focus({ preventScroll: true }); });
    });
    span.querySelector('[data-pane-collapse]').append('Tools');
    nameTools(span, box);
    if (focused) span.querySelector(tools.closed ? '[data-pane-reopen]' : '[data-pane-collapse]').focus({ preventScroll: true });
  }

  // Each list shows only while its side is open and set to List. Out of view, it keeps its page, filter and scroll.
  function placeLists() {
    if (!current) return;
    const { desk, section } = current, on = desk.hasAttribute('data-compose');
    if (right !== 'tools' && right !== 'swatches') lists.right.show(right === 'thumbnails');
    for (const group of ['left', 'right']) {
      const inside = at.holder === group;
      lists[group].place(on && listOf(group) === lists[group] ? (inside ? section : desk) : null, inside ? !tools.closed : isOpen(desk, 'thumbnails'));
    }
    const both = on && twins(), box = section?.querySelector(':scope > .pw-compose-tools');
    if (both) listOf(twin).root.setAttribute('aria-label', side(twin) + (both === 'tools' ? ' tools' : ' swatch groups'));
    seconds.swatches?.place(both === 'swatches' ? section : null, !tools.closed, pane(desk, 'swatches'));
    seconds.tools?.place(both === 'tools' ? desk : null, isOpen(desk, 'thumbnails'), box);
    if (box && at.holder && !sectionList() && box.scrollTop !== toolsTop) box.scrollTop = toolsTop;
    lists.left.root.setAttribute('aria-label', side('left') + ' list');
    lists.right.root.setAttribute('aria-label', side('right') + (right === 'thumbnails' ? ' thumbnails' : ' list'));
  }

  const settleLists = () => { lists.left.settle(); lists.right.settle(); seconds.swatches?.settle(); seconds.tools?.settle(); };

  // Tools stay beside the canvas while the canvas keeps a usable width. Otherwise they follow it in the same scrolling section.
  function room() {
    const { desk, section, box } = current;
    if (!section?.isConnected || !box?.isConnected) return null;
    const palette = pane(desk, 'swatches'), taken = palette?.offsetWidth ? palette.offsetWidth + GAP : 0;
    // Beside the canvas the section has no scroll bar of its own, so the one it has below must not count.
    const width = section.offsetWidth - 2 * section.clientLeft;
    const max = Math.min(TOOLS_MAX, width - taken - GAP - BOARD_MIN);
    const initial = width >= 1000 ? 300 : 230;
    return { max, initial, size: Math.max(TOOLS_MIN, Math.min(max, current.preview ?? tools.width ?? initial)) };
  }
  // Below the canvas: where the canvas section stands. off counts from the start of the part in view, so it holds when sizes change.
  let place = { below: false, off: 0 }, chosenAt = 0;
  const jumpOf = section => section?.querySelector(':scope > .pw-compose-jump');
  function startBelow(section) {
    const workspace = section.querySelector(':scope > .template-canvas-workspace');
    return workspace.offsetTop - section.clientTop + workspace.offsetHeight + GAP;
  }
  function scrolled(section) {
    if (current?.section !== section || !jumpOf(section) || !section.clientHeight) return;
    const start = startBelow(section), top = section.scrollTop, below = top * 2 > Math.min(start, section.scrollHeight - section.clientHeight);
    place = { below, off: below ? top - start : top, low: below ? top - start : place.low };
    nameJump();
  }
  // Only the canvas section scrolls. The page, the canvas itself and the other side stay.
  function show(below, off = 0) {
    const section = current?.section;
    if (!jumpOf(section)) return;
    section.scrollTop = below ? startBelow(section) + off : off;
    scrolled(section);
  }
  const jump = () => show(!place.below, place.below ? 0 : place.low || 0);
  // Only a view the person asked for by name is brought into view.
  function showAsked(group) {
    chosenAt = Date.now();
    if (at.holder === group) show(true);
    else if (at.drawer === 'swatches') {
      // Swatch groups scroll away with the canvas. They stand beside it, or in a very narrow window under it.
      const palette = pane(current.desk, 'swatches'), board = pane(current.desk, 'canvas');
      const under = palette && board?.offsetHeight ? palette.getBoundingClientRect().top - board.getBoundingClientRect().top : 0;
      show(false, under >= board?.offsetHeight ? under : 0);
    }
  }
  // Enter does nothing on a closed picker otherwise. The one that also picks from the open list is not counted.
  function enterJumps(event, group) {
    if (event.key !== 'Enter' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (at.holder !== group || Date.now() - chosenAt < 250 || !jumpOf(current?.section)) return;
    event.preventDefault(); jump();
  }
  function nameJump() {
    const button = jumpOf(current?.section);
    for (const group of ['left', 'right']) {
      const select = current.desk.querySelector('select[aria-label="' + side(group) + ' side view"]'), hint = button && at.holder === group ? 'Below the canvas. Enter goes there and back.' : '';
      if (!select || (select.getAttribute('aria-description') || '') === hint) continue;
      const title = select.title.replace(/ Below the canvas\..*$/, '');
      if (hint) { select.setAttribute('aria-description', hint); select.title = title + ' ' + hint; } else { select.removeAttribute('aria-description'); select.title = title; }
    }
    if (!button) return;
    const text = side(at.holder) + ': ' + VIEWS[viewOf(at.holder)] + (place.below ? '. Back to the canvas ' : ', below the canvas ');
    if (button.firstChild.data !== text) { button.firstChild.data = text; button.lastChild.textContent = place.below ? '↑' : '↓'; }
  }
  function layoutBelow(stacked) {
    const { desk, section } = current, workspace = section?.querySelector(':scope > .template-canvas-workspace');
    const on = Boolean(stacked && !tools.closed && workspace?.offsetHeight);
    let button = jumpOf(section);
    if (!on && button) {
      const held = button === doc.activeElement;
      button.remove(); button = null;
      const picker = held && desk.querySelector('select[aria-label="' + side(at.holder || 'left') + ' side view"]');
      // The mark tells the page's own focus reveal that nobody moved, so the page stays put.
      if (picker) { const mark = 'data-palette-viewport-restore-focus'; picker.setAttribute(mark, ''); picker.focus({ preventScroll: true }); picker.removeAttribute(mark); }
    }
    desk.toggleAttribute('data-compose-below', on);
    if (on && !button) {
      button = doc.createElement('button');
      button.type = 'button'; button.className = 'pw-compose-jump'; button.dataset.buttonTone = 'neutral';
      const arrow = doc.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      button.append(' ', arrow);
      button.onclick = jump;
      workspace.after(button);
      if (!section.composeScroll) { section.composeScroll = true; section.addEventListener('scroll', () => scrolled(section), { passive: true }); }
      current.start = null;
    }
    nameJump();
    if (!on) return;
    // A new size, or the view shown again: the same part stays in view, at the same place in it.
    const start = startBelow(section);
    if (start === current.start) return;
    current.start = start;
    section.scrollTop = place.below ? start + place.off : place.off;
  }
  function layout() {
    if (!current) return;
    const { desk, box, bar } = current, space = compose && at.holder ? room() : null, stacked = Boolean(space && space.max < TOOLS_MIN);
    desk.toggleAttribute('data-compose-stacked', stacked);
    if (space && !stacked) desk.style.setProperty('--pw-compose-tools', space.size + 'px');
    layoutBelow(stacked);
    bar();
    const line = desk.querySelector(':scope > [data-pane-divider="pw-compose-tools"]');
    if (!line || line.hidden) return;
    const outer = desk.getBoundingClientRect(), here = (sectionList()?.root || box).getBoundingClientRect();
    line.style.left = Math.round(at.mirror ? here.right - outer.left : here.left - outer.left - GAP) + 'px';
    line.style.top = Math.round(here.top - outer.top) + 'px';
    line.style.height = Math.round(here.height) + 'px';
  }

  function sync(reattached = false) {
    const desk = current?.desk;
    if (!desk?.isConnected) return;
    const section = desk.querySelector(':scope > [data-template-canvas]'), workspace = section?.querySelector(':scope > .template-canvas-workspace');
    // Without both drawers in use, the canvas stands last, or first when mirrored. Any other order was made with the grips and is an own layout.
    const order = desk.dataset.templateOrder;
    if (compose && order && order !== at.order && (at.both || !(at.mirror ? order.startsWith('canvas ') : order.endsWith(' canvas')))) {
      if (!at.both && order.endsWith(' canvas')) crossed = !crossed;
      else { compose = false; crossed = false; }
      at = plan(); saveTools();
    }
    const on = Boolean(compose && workspace && !section.hidden && !section.classList.contains('palette-only-workspace'));
    if (on && control(desk, 'swatches')) {
      const spare = at.both ? null : at.drawer === 'swatches' ? 'thumbnails' : 'swatches';
      if (spare && isOpen(desk, spare)) { setOpen(desk, at.drawer, true); setOpen(desk, spare, false); }
    }
    desk.toggleAttribute('data-compose', on);
    desk.dataset.composeLeft = at.both ? 'both' : at.drawer;
    desk.toggleAttribute('data-compose-swapped', on && at.mirror && !at.both);
    desk.toggleAttribute('data-compose-left-list', Boolean(on && listOf(at.desk)));
    desk.toggleAttribute('data-compose-right-list', Boolean(on && sectionList()));
    leftSelect(desk);
    rightSelect(desk, on);
    nameSides(desk, on);
    if (!on) {
      placeLists();
      keepFocus(putBack);
      control(desk, 'tools')?.remove(); section?.querySelector(':scope > .pw-compose-tools')?.remove();
      current.box = null; current.section = section; layout();
      return;
    }
    if (current.section !== section) { moved = moved.filter(([node]) => node.isConnected); current.sizes.disconnect(); current.sizes.observe(desk); current.sizes.observe(section); }
    current.section = section;
    let box;
    keepFocus(() => { box = gatherTools(section, workspace); groupsFirst(section); });
    // Drawing or re-attaching the section resets its scroll positions.
    const redrawn = reattached || current.box !== box;
    if (redrawn) current.start = null;
    toolsControl(desk, box);
    nameTools(control(desk, 'tools'), box);
    placeLists();
    layout();
    settleLists();
    if (redrawn && box.scrollTop !== toolsTop) box.scrollTop = toolsTop;
    const palette = pane(desk, 'swatches');
    if (palette) current.sizes.observe(palette);
  }

  function attach(desk) {
    if (current?.desk === desk) return;
    if (current) { current.changes.disconnect(); current.sizes.disconnect(); }
    current = { desk, section: null, box: null, preview: null, syncTools: null };
    moved = [];
    current.bar = installDivider(desk, 'pw-compose-tools', 'line and template tools', () => {
      const space = compose && at.holder && current?.desk === desk && !tools.closed ? room() : null;
      return space && space.max >= TOOLS_MIN ? { axis: 'x', edge: at.mirror ? 'end' : 'start', min: TOOLS_MIN, max: space.max, size: space.size, initial: space.initial } : null;
    }, (size, phase) => {
      current.preview = phase === 'preview' ? size : null;
      if (phase === 'commit') { tools.width = size; saveTools(); }
      layout();
    });
    // A canvas redraw replaces the section, the drawers mark closed panes, and the grips change the order.
    current.changes = new win.MutationObserver(list => {
      if (list.some(({ type, target }) => type === 'attributes' || target === desk || target === current.section || target.matches?.('.contact-pager-above'))) sync(list.some(({ type, target }) => type === 'childList' && target === desk));
    });
    // A side that shows a list gives focus to the list when its edge button opens it.
    desk.addEventListener('click', event => {
      const side = event.target.closest?.('[data-pane-reopen]')?.closest('[data-template-drawer-control]')?.dataset.templateDrawerControl;
      const list = side === 'tools' ? sectionList() : side === 'thumbnails' ? listOf(at.desk) : null;
      // Choosing a view presses the same button from code; focus then stays on the picker.
      if (list && event.isTrusted) win.queueMicrotask(() => win.queueMicrotask(() => { if (list.shown()) list.focus(); }));
    });
    current.changes.observe(desk, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-pane-closed', 'data-template-order'] });
    current.sizes = new win.ResizeObserver(() => layout());
    current.sizes.observe(desk);
  }

  return host => {
    const desk = dock(host);
    if (!desk) return desk;
    if (compose && !desk.dataset.templateOrder) desk.dataset.templateOrder = at.both || at.mirror ? at.order : prefs.read().order.join(' ');
    attach(desk);
    sync();
    return desk;
  };
}

const desk = '.pw-template-desk.pw-template-desk[data-compose]', beside = desk + ':not([data-compose-stacked])';
const styles = `
.pw-compose-left{display:inline-flex;align-items:center;gap:4px;margin-inline-start:auto;font-size:12px;white-space:nowrap}
#contact .pw-template-desk :is(.pw-compose-left,.pw-compose-swap)+.pw-template-drawer-strip{margin-inline-start:4px}
#contact .pw-template-desk .pw-compose-swap{display:inline-flex;align-items:center;justify-content:center;flex:0 0 26px;width:26px;min-width:0;height:24px;min-height:24px;margin:0;padding:0}
/* Right shares the second bar row, under the drawer buttons, so the bar stays two rows high. */
#contact ${desk} .pw-thumb-tools{flex:1 1 calc(100% - 156px);min-width:0}
.pw-compose-left[data-side="Right"]{order:3}
#contact .pw-template-desk .pw-compose-left select{height:24px;min-height:24px;margin:0;padding:0 4px;font-size:12px}
${desk}{height:clamp(460px,calc(100vh - 64px),900px)}
/* The desk's two drawers share one side unless both are in use, so only the one in use has a drawer button. */
${desk}[data-compose-left="swatches"] [data-template-drawer-control="thumbnails"],${desk}[data-compose-left="thumbnails"] [data-template-drawer-control="swatches"]{display:none}
${desk} [data-template-drawer-control="tools"] [data-pane-reopen]:not([hidden]){position:absolute;z-index:7;top:45%;right:0;writing-mode:vertical-rl;padding:6px 2px}
${desk}[data-compose-swapped] [data-template-drawer-control="tools"] [data-pane-reopen]:not([hidden]){right:auto;left:0}
${desk}[data-compose-swapped] [data-template-drawer-control="tools"]{order:-1}
${desk} .pw-compose-tools{display:flex;flex-direction:column;gap:6px;min-width:0;box-sizing:border-box;padding:2px 4px;font-size:13px;border:1px solid var(--vscode-panel-border,#80808059);background:var(--vscode-sideBar-background)}
${desk} .pw-compose-tools[data-pane-closed]{display:none!important}
${desk}[data-compose-left="both"] :is(.pw-compose-tools,[data-template-drawer-control="tools"]){display:none}
${desk} :is(.pw-compose-tools,.pw-compose-second-tools)>*{flex-shrink:0;min-width:0;max-width:100%;margin-block:0;box-sizing:border-box}
${beside}>[data-template-canvas]{display:grid;grid-template-columns:minmax(0,1fr) var(--pw-compose-tools,300px);grid-template-rows:minmax(0,1fr);gap:5px;overflow:hidden;position:relative}
${beside}>[data-template-canvas]:has(>.pw-compose-tools[data-pane-closed]){grid-template-columns:minmax(0,1fr)}
${beside}[data-compose-left="both"]>[data-template-canvas]{grid-template-columns:minmax(0,1fr)}
${beside}>[data-template-canvas]>h3{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
/* A list stands in front of the view it replaces, which keeps its size, scroll and controls. */
${desk}>.pw-compose-list{grid-area:contact;grid-row:2;z-index:1}
${desk}[data-compose-left-list]>div.contact{visibility:hidden}
${desk}[data-compose-right-list] .pw-compose-tools{visibility:hidden}
${beside}>[data-template-canvas]>.template-canvas-workspace{grid-column:1;grid-row:1}
${beside}>[data-template-canvas]>:is(.pw-compose-tools,.pw-compose-list){grid-column:2;grid-row:1}
${beside}[data-compose-swapped]>[data-template-canvas]{grid-template-columns:var(--pw-compose-tools,300px) minmax(0,1fr)}
${beside}[data-compose-swapped]>[data-template-canvas]>.template-canvas-workspace{grid-column:2}
${beside}[data-compose-swapped]>[data-template-canvas]>:is(.pw-compose-tools,.pw-compose-list){grid-column:1}
${beside}[data-compose-swapped]>[data-template-canvas]:has(>.pw-compose-tools[data-pane-closed])>.template-canvas-workspace{grid-column:1}
${desk}[data-compose-stacked][data-compose-right-list] .pw-compose-tools{display:none}
${desk}[data-compose-stacked]>[data-template-canvas]>.pw-compose-list{flex:0 0 360px}
/* Below the canvas: the strip stays at the edge the other part is behind, and the canvas leaves it its height. */
${desk}[data-compose-below]>[data-template-canvas]{position:relative;scroll-padding:32px 0}
${desk}[data-compose-below]>[data-template-canvas]>h3{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#contact ${desk}>[data-template-canvas]>.pw-compose-jump{order:-1;position:sticky;top:0;bottom:0;z-index:3;flex:0 0 26px;box-sizing:border-box;width:100%;height:26px;min-height:26px;margin:0;padding:0 8px;overflow:hidden;font-size:12px;text-align:start;white-space:nowrap;text-overflow:ellipsis}
#contact ${desk}>[data-template-canvas]>.pw-compose-jump:focus-visible{outline-offset:-2px}
${desk}[data-compose-below]>[data-template-canvas]>.pw-compose-list{flex-basis:max(360px,calc(100% - 31px))}
@media (min-width:561px){${desk}[data-compose-below]>[data-template-canvas]>.template-canvas-workspace{height:calc(100% - 31px)}}
${beside} .pw-compose-tools{overflow:auto;overscroll-behavior:contain;overflow-anchor:none}
:is(${beside} .pw-compose-tools,${desk} .pw-compose-second-tools) :is(label,button,select,input,span,p){max-width:100%;min-width:0;box-sizing:border-box;overflow-wrap:anywhere}
:is(${beside} .pw-compose-tools,${desk} .pw-compose-second-tools) button{white-space:normal;height:auto}
:is(${beside} .pw-compose-tools,${desk} .pw-compose-second-tools) :is(.template-exact-fields,.second-template-exact-fields)>div{display:flex;flex-wrap:wrap;gap:3px 8px}
:is(${beside} .pw-compose-tools,${desk} .pw-compose-second-tools) :is(.template-exact-fields,.second-template-exact-fields) input{width:72px}
:is(${beside} .pw-compose-tools,${desk} .pw-compose-second-tools) fieldset{padding:4px 6px;margin-inline:0}
/* The second view of Tools reads like the real one at the same width. */
#contact ${desk}>.pw-compose-second-tools:not([hidden]){display:flex;flex-direction:column;gap:6px;padding:2px 4px;overflow:auto;overscroll-behavior:contain;overflow-anchor:none;container-type:normal;font-size:13px;border:1px solid var(--vscode-panel-border,#80808059);background:var(--vscode-sideBar-background)}
${desk} .pw-compose-second-tools .second-template-exact-fields{display:grid;gap:3px}
${desk} .pw-compose-second-tools .second-template-float-open{display:flex!important;gap:5px}
html:not(#ikm-a):not(#ikm-b):not(#ikm-c) .pw-compose-second-tools [data-compose-go]::before{content:"\\2192\\a0"/""!important}
html:not(#ikm-a):not(#ikm-b):not(#ikm-c) .pw-compose-second-tools [data-compose-go="Left"]::before{content:"\\2190\\a0"/""!important}
#contact ${desk} .pw-compose-tools [data-compose-asked]{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:1px}
`;

module.exports = { composeLayout, styles };
