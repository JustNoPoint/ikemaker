'use strict';
/*
 * Images & Templates > Image Canvas: the List view. composeLists() makes two of them, one for each side.
 * Either one can stand in the thumbnails drawer's place or in the Tools drawer's; palette_compose_layout.js decides which.
 *
 * Both read the page's live session through the existing read-only reference page request, so nothing here
 * drafts or stores anything; edits go through the page's own actions. Each request carries the list's own color, order, dimming and name filter, and the host
 * orders every matching image before it cuts pages. The gallery, the reference strip and the other list keep theirs.
 * The right one can also show its images as a thumbnail grid; that is the same list in another shape.
 * Each list also keeps its own page and scroll position. Loaded pages are shared between the two.
 * Runs inside the webview, so it must stay self-contained.
 *
 * api.state()  { model, session, ready } of the page as it is now
 * api.ask()    sends one reference page request
 * api.color()  the first selected swatch, or ''
 * api.bind()   the page's own pose actions (inspect, add to canvas, menu)
 * api.about()  what the session and canvas say now about one image: selected, reviewed, current, placed, and whether the canvas is free
 * api.act()    the gallery's own action for one image: select, review, open or pose
 * api.mark()   brings the page's own On template and bank marks of these rows up to date
 */
function composeLists(doc, api) {
  const win = doc.defaultView, SIZE = 48, KEPT = 24, WAIT = 8000;
  const SORTS = [['source', 'Source order'], ['colors-most', 'Most colors'], ['colors-least', 'Fewest colors'], ['greatest', 'Most pixels'], ['least', 'Fewest pixels']];
  const pages = new Map(), totals = new Map(); // view and page -> images; view -> how many images match
  let key = '', inventory = '', names = [], pending = null, serial = 0, held = null, timer = 0;

  const failed = new Map(); // view and page -> 'late' (no answer yet) or 'bad' (an answer that does not fit)
  const el = (tag, name, text) => { const node = doc.createElement(tag); if (name) node.className = name; if (text != null) node.textContent = text; return node; };
  // Gives focus back after a redraw. The mark tells the page's own focus reveal that nobody moved, so the page stays put.
  const quietly = node => { const mark = 'data-palette-viewport-restore-focus'; node.setAttribute(mark, ''); node.focus({ preventScroll: true }); node.removeAttribute(mark); };
  const baseName = file => String(file || '').split(/[\\/]/).at(-1);

  // Pictures follow the cleanup and bank state of the session; a change there makes the loaded pages out of date.
  function follow() {
    const { model, session } = api.state(), state = session?.collective;
    if (!model || !state) return false;
    const next = JSON.stringify([model.inventoryHash, state.generation, state.dispositions, state.excludedRegions, state.cleanupFillColorId, state.hiddenIntakeImageIds, session.organizer?.templateBankDraft]);
    if (next !== key) { key = next; pages.clear(); totals.clear(); pending = null; failed.clear(); }
    if (model.inventoryHash !== inventory) {
      inventory = model.inventoryHash;
      names = (session.sources || []).map(source => baseName(source.filename));
      if (names.length !== model.totalImageCount) names = Array(model.totalImageCount || 0).fill('');
      for (const list of all) list.restart();
    }
    return true;
  }
  const plain = view => JSON.stringify({ ...JSON.parse(view), focusMode: 'none' }); // dimming never changes which images match
  const at = (view, page) => view + '|' + page;
  const hex = color => { const part = color.split(',').map(value => Number(value).toString(16).padStart(2, '0')); return '#' + (part[3] === 'ff' ? part.slice(0, 3) : part).join('').toUpperCase(); };

  function load() {
    if (pending && !pending.late || !all.some(list => list.shown()) || !follow()) return;
    const { model, session, ready } = api.state();
    if (!ready || session.stale) return;
    const want = all.map(list => list.missing()).find(item => item && !failed.has(at(item.view, item.page)));
    if (!want) return;
    const { view, page } = want, id = 'compose-list-' + (++serial);
    pending = { id, view, page, key };
    // No answer yet: offer Try again, but still take the answer if it comes. The other list's page gets its own try.
    win.setTimeout(() => { if (pending?.id !== id) return; pending.late = true; failed.set(at(view, page), 'late'); for (const list of all) list.paint(); load(); }, WAIT);
    api.ask({ page, view: JSON.parse(view), referenceId: id, inventoryHash: model.inventoryHash, generation: model.generation });
  }
  function later(ms) { win.clearTimeout(timer); timer = win.setTimeout(load, ms); }
  win.addEventListener('message', event => {
    const reply = event.data;
    // After the page has taken in a session or canvas change.
    if (reply?.type !== 'paletteReferenceContact') win.setTimeout(() => { for (const list of all) list.refresh(); });
    if (reply?.type !== 'paletteReferenceContact' || !pending || reply.referenceId !== pending.id) return;
    const asked = pending;
    pending = null;
    if (follow() && asked.key === key && reply.inventoryHash === inventory && Number.isSafeInteger(reply.total) && reply.page === Math.min(asked.page, reply.pageCount - 1) &&
        reply.pageCount === Math.max(1, Math.ceil(reply.total / SIZE)) && reply.images.length === Math.min(SIZE, reply.total - reply.page * SIZE)) {
      totals.set(plain(asked.view), reply.total);
      pages.delete(at(asked.view, reply.page)); pages.set(at(asked.view, reply.page), reply.images);
      while (pages.size > KEPT) pages.delete(pages.keys().next().value);
      failed.clear();
    } else if (asked.key === key) failed.set(at(asked.view, asked.page), 'bad');
    for (const list of all) list.paint();
    load();
  });

  function makeList(side) {
    let grid = false, seen = 0, anchor = -1, page = 0, query = '', found = null, color = '', sort = 'greatest', dim = 'none', top = 0, focusAt = 0, drawn = '', back = false, chosen = '', menu = null;
    const root = el('aside', 'pw-compose-list'), bar = el('div', 'pw-compose-list-bar'), search = el('input'), prev = el('button', '', '‹'), pick = el('select'), next = el('button', '', '›');
    const range = el('span', 'pw-compose-list-range'), note = el('p', 'pw-compose-list-note'), retry = el('button', '', 'Try again'), rows = el('div', 'pw-ref-grid pw-compose-list-rows');
    const find = el('div', 'pw-compose-list-bar'), tint = el('div', 'pw-compose-list-bar'), sorting = el('div', 'pw-compose-list-bar'), chip = el('span', 'pw-compose-list-chip'), use = el('button', 'pw-compose-list-word', 'Use selected color'), clear = el('button', 'pw-compose-list-word', 'Clear'), order = el('select', 'pw-compose-list-order'), others = el('select', 'pw-compose-list-others'), size = el('select', 'pw-compose-list-size'), help = el('p', 'muted pw-compose-list-help');
    root.id = 'pw-compose-list-' + side; root.dataset.composeList = side;
    root.setAttribute('aria-label', side === 'left' ? 'Left list' : 'Right list');
    search.type = 'search'; search.placeholder = 'Filter by name'; search.setAttribute('aria-label', 'Filter this list by file name'); search.spellcheck = false;
    search.title = 'Only this list is filtered';
    for (const [button, label] of [[prev, 'Previous page'], [next, 'Next page']]) { button.type = 'button'; button.title = label; button.setAttribute('aria-label', label + ' of this list'); }
    pick.setAttribute('aria-label', 'Page of this list');
    range.setAttribute('role', 'status');
    retry.type = 'button';
    rows.setAttribute('role', 'group'); rows.setAttribute('aria-label', 'Images');
    chip.setAttribute('role', 'img');
    use.type = clear.type = 'button';
    use.title = 'Show only images containing the first selected swatch, in this list';
    clear.title = 'Show every image in this list again'; clear.setAttribute('aria-label', 'Clear the color filter of this list');
    order.append(...SORTS.map(([value, label]) => new win.Option(label, value)));
    order.title = 'Order of this list'; order.setAttribute('aria-label', 'Order of this list');
    others.append(new win.Option('Normal', 'none'), new win.Option('Darken', 'darken'), new win.Option('Lighten', 'lighten'));
    others.setAttribute('aria-label', 'Other colors in this list');
    size.append(new win.Option('Small', 'small'), new win.Option('Medium', 'medium'), new win.Option('Large', 'large'));
    size.value = rows.dataset.size = 'medium'; size.hidden = true;
    size.title = 'Size of these thumbnails'; size.setAttribute('aria-label', 'Size of these thumbnails');
    help.dataset.ikmHelp = 'List tools'; help.dataset.ikmHelpMode = 'popover';
    help.textContent = 'These tools change only this list or thumbnail view. Click an image to inspect it, double-click it to add it to the template, or right-click it for more. In thumbnails, the Actions button below has the same choices as the gallery for the image it names: Include, reviewed, current image and placed pose. Include chooses the image for the template; a green check means a pose of it is placed on the canvas. Use selected color takes the first selected swatch and shows only images that contain it. Order covers every matching image before pages are split: colors is the number of different colors in an image, pixels is how many pixels use the filter color. Darken and Lighten dim every other color in the small pictures. Counts leave out ignored colors and cleanup areas. Filters, order, size and dimming leave images, template and session as they are.';
    tint.append(use, clear);
    sorting.append(order, others);
    find.append(search, size, help);
    bar.append(prev, pick, next, range, chip);
    // One button serves all thumbnails: it names the image it is for, and comes right after the images in Tab order.
    const acts = el('div', 'pw-compose-list-bar pw-compose-list-acts'), act = el('button', 'pw-compose-list-act'), said = el('span', 'pw-compose-list-said');
    act.type = 'button'; act.setAttribute('aria-haspopup', 'true'); said.setAttribute('role', 'status');
    acts.hidden = true; acts.append(act, said);
    root.append(find, bar, tint, sorting, note, rows, acts);

    // Pixel orders need a filter color; without one the list is in source order.
    const sorted = () => !color && (sort === 'greatest' || sort === 'least') ? 'source' : sort;
    const view = () => JSON.stringify({ activeColorId: color, matchSort: sorted(), focusMode: color ? dim : 'none', name: query.toLowerCase() });
    // In source order without a color, the session already tells which images match, so names can show before their pictures.
    const known = () => {
      if (color || sorted() !== 'source') return null;
      if (!query) return names;
      return found ||= names.filter(name => name.toLowerCase().includes(query.toLowerCase()));
    };
    const count = () => totals.get(plain(view())) ?? known()?.length ?? null;
    const pageCount = () => Math.max(1, Math.ceil((count() ?? 0) / SIZE));
    const loaded = () => pages.get(at(view(), page));

    function go(to) {
      to = Math.max(0, Math.min(to, count() === null ? page : pageCount() - 1));
      if (to === page) return;
      page = to; top = 0; seen = 0; focusAt = 0; failed.clear(); paint(); rows.scrollTop = 0; load();
      if (doc.activeElement === doc.body || doc.activeElement?.disabled) pick.focus({ preventScroll: true });
    }
    prev.onclick = () => go(page - 1);
    next.onclick = () => go(page + 1);
    pick.onchange = () => go(Number(pick.value));
    retry.onclick = () => { failed.clear(); pick.focus({ preventScroll: true }); load(); paint(); };
    // Another set or order of images starts at its first page. Dimming alone keeps the place.
    function change(wait = 0, stay = false) {
      if (!stay) { page = 0; top = 0; seen = 0; focusAt = 0; }
      failed.clear(); paint(); if (!stay) rows.scrollTop = 0; later(wait);
    }
    search.oninput = () => { query = search.value.trim(); found = null; change(200); };
    use.onclick = () => { const next = api.color(); if (!next) return; color = next; change(); };
    clear.onclick = () => { color = ''; change(); (use.disabled ? order : use).focus({ preventScroll: true }); };
    order.onchange = () => { sort = order.value; change(); };
    size.onchange = () => { anchor = seen; rows.dataset.size = size.value; settle(); };
    others.onchange = () => { dim = others.value; change(0, true); };
    rows.addEventListener('scroll', () => { if (rows.clientHeight && rows.children.length) { top = rows.scrollTop; seen = firstSeen(); } }, { passive: true });
    // One tab stop for the rows; the arrow keys move between them.
    rows.addEventListener('focusin', event => { const at = [...rows.children].indexOf(event.target.closest('.pw-compose-row')); if (at >= 0) { mark(at); choose(rows.children[at].dataset.refImage || ''); } });
    rows.addEventListener('keydown', event => {
      // In the grid, up and down go to the image above or below.
      const line = grid ? Math.max(1, [...rows.children].filter(row => row.offsetTop === rows.children[0].offsetTop).length) : 1;
      const step = { ArrowDown: line, ArrowUp: -line, ArrowRight: grid ? 1 : 0, ArrowLeft: grid ? -1 : 0, Home: -SIZE, End: SIZE }[event.key];
      if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      const at = Math.max(0, Math.min(rows.children.length - 1, focusAt + step));
      rows.children[at]?.focus({ preventScroll: true }); rows.children[at]?.scrollIntoView({ block: 'nearest' });
    });
    const firstSeen = () => { const edge = rows.getBoundingClientRect().top; return Math.max(0, [...rows.children].findIndex(row => row.getBoundingClientRect().bottom > edge + 4)); };
    // The side gets its final height only after the arrangement is measured, so the scroll position is set again then.
    // Another shape or size keeps the first image in view instead.
    function settle() {
      if (!shown()) return;
      const row = rows.children[anchor];
      if (row) { rows.scrollTop += row.getBoundingClientRect().top - rows.getBoundingClientRect().top - 2; top = rows.scrollTop; back = false; }
      else if (back) { back = false; rows.scrollTop = top; }
      anchor = -1;
    }
    // The chosen image goes by identity, never by position. It lasts while its page is shown.
    const picked = () => loaded()?.find(item => item.imageId === chosen) || null;
    function choose(id) { if (chosen !== id) { menu?.hidePopover(); said.textContent = ''; } chosen = id; refresh(); }
    function refresh() {
      if (loaded() && !picked()) chosen = '';
      const item = picked(), about = item && api.about(item.imageId);
      for (const row of rows.children) row.toggleAttribute('data-chosen', Boolean(grid && item && row.dataset.refImage === chosen));
      const text = item ? 'Actions: ' + item.name : 'Actions: choose an image';
      if (act.textContent !== text) act.textContent = text;
      act.disabled = !item;
      act.title = item ? [about.saving ? 'Saving Include…' : about.selected ? 'Included' : 'Not included', about.placed ? 'Placed on canvas' : 'Not placed', about.reviewed ? 'Reviewed' : 'Not reviewed', ...about.current ? ['Current image'] : []].join(' · ') : 'Click an image, or move to it with the arrow keys';
      // A menu that no longer tells the truth closes.
      if (menu && (!item || menu.dataset.state !== JSON.stringify([key, chosen, about]))) {
        const inside = menu.contains(doc.activeElement);
        menu.hidePopover();
        if (inside && !act.disabled) quietly(act);
      }
    }
    act.onclick = () => {
      if (menu) { menu.hidePopover(); return; }
      const item = picked();
      if (!item) return;
      said.textContent = '';
      const about = api.about(item.imageId), asked = key, box = menu = el('div', 'pw-compose-actions');
      box.popover = 'auto'; box.dataset.state = JSON.stringify([key, chosen, about]);
      box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Actions for ' + item.name);
      const option = (label, off, work) => {
        const button = el('button', '', label);
        button.type = 'button'; button.disabled = off;
        button.onclick = () => {
          box.hidePopover();
          // The page may have changed since the menu opened. Then nothing is done.
          const { ready, session } = api.state(), now = follow() && key === asked && chosen === item.imageId && picked();
          if (!now || !ready || session.stale || !shown()) { said.textContent = 'Not done: the images changed or are still loading. Choose the image again.'; later(0); return; }
          if (!api.about(now.imageId).free) { said.textContent = 'Not done: the canvas is still being updated. Try again in a moment.'; return; }
          work(now);
        };
        box.append(button);
        return button;
      };
      const on = option((about.selected ? '☑' : '☐') + ' Include' + (about.saving ? ' — saving…' : ''), false, now => { if (api.act('select', now, !about.selected) === false) said.textContent = 'Not changed: the last Include change for this image is still being saved. Try again in a moment.'; });
      if (about.saving) on.setAttribute('aria-disabled', 'true');
      on.title = 'Include this image in the template. This does not place a pose.';
      on.setAttribute('role', 'checkbox'); on.setAttribute('aria-checked', String(about.selected)); on.setAttribute('aria-label', 'Include' + (about.saving ? ', saving' : ''));
      option(about.reviewed ? 'Reviewed ✓' : 'Mark image reviewed', about.reviewed, now => api.act('review', now));
      option(about.current ? 'Current image' : 'Open image', about.current, now => api.act('open', now));
      option(about.placed ? 'Select placed pose' : 'Add pose to canvas', false, now => api.act('pose', now));
      // The page's own right-click menu, for its other commands.
      option('More pose actions…', false, now => {
        const row = [...rows.children].find(row => row.dataset.refImage === now.imageId), spot = act.getBoundingClientRect();
        row?.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: spot.left, clientY: spot.top }));
      });
      box.prepend(el('b', '', item.name));
      box.addEventListener('toggle', event => { if (event.newState === 'closed') { box.remove(); if (menu === box) menu = null; } });
      box.addEventListener('keydown', event => {
        const list = [...box.querySelectorAll('button:not(:disabled)')], step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        list[(list.indexOf(doc.activeElement) + step + list.length) % list.length].focus();
      });
      doc.body.append(box);
      box.showPopover({ source: act });
      const place = act.getBoundingClientRect();
      box.style.left = Math.max(0, Math.min(place.left, win.innerWidth - box.offsetWidth)) + 'px';
      box.style.top = Math.max(0, place.top - box.offsetHeight - 2) + 'px';
      on.focus();
    };
    const marks = () => { if (root.isConnected) api.mark([...rows.querySelectorAll('button[data-ref-image]')]); };
    // The page scrolls whatever takes focus into view, so focus goes to a row that is already in view.
    function focusRow() {
      const view = rows.getBoundingClientRect(), inside = row => { const at = row.getBoundingClientRect(); return at.top >= view.top - 1 && at.bottom <= view.bottom + 1; };
      const row = rows.children[focusAt];
      const target = row && inside(row) ? row : [...rows.children].find(inside) || row;
      quietly(target || pick);
    }
    function mark(at) { focusAt = at; [...rows.children].forEach((row, index) => { row.tabIndex = index === at ? 0 : -1; }); }

    function makeRow(item, name) {
      const row = el('button', 'pw-compose-row' + (item ? ' pw-ref-item' : ''));
      name = item?.name || name || 'Image';
      row.type = 'button'; row.dataset.buttonTone = 'neutral';
      const words = el('span', 'pw-compose-row-words');
      // A name too long for its line breaks before the file type first.
      const label = el('span', 'pw-compose-row-name'), dot = name.lastIndexOf('.');
      label.append(...dot > 0 ? [name.slice(0, dot), el('wbr'), name.slice(dot)] : [name]);
      words.append(label);
      if (!item) { row.setAttribute('aria-disabled', 'true'); row.append(el('span', 'pw-compose-row-image'), words); return row; }
      const facts = (color ? item.matches.toLocaleString('en-US') + ' px · ' : '') + item.colorCount + (item.colorCount === 1 ? ' color' : ' colors') + ' · ' + item.width + '×' + item.height;
      words.append(el('span', 'pw-compose-row-facts', facts));
      const image = el('img', 'pw-compose-row-image'), tick = el('span', 'pw-ref-included', '✓');
      image.src = item.dataUri; image.alt = ''; image.draggable = true;
      tick.setAttribute('aria-hidden', 'true');
      row.dataset.refImage = item.imageId;
      row.append(image, words, tick);
      const { model } = api.state();
      api.bind(row, item, model.page);
      row.title = name + ' · ' + facts + '\n' + row.title;
      row.addEventListener('dragstart', event => {
        if (!api.state().ready || !row.isConnected) { event.preventDefault(); return; }
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('application/x-ikemaker-template-image', item.imageId);
        event.dataTransfer.setData('text/plain', item.imageId);
      });
      return row;
    }
    function paint(force = false) {
      // Until the count is known again, the list stays on its page.
      const total = count();
      if (total !== null) page = Math.max(0, Math.min(page, pageCount() - 1));
      const images = loaded(), want = view(), names48 = images ? [] : known()?.slice(page * SIZE, (page + 1) * SIZE) || [], problem = failed.get(at(want, page));
      if (total !== null && pick.options.length !== pageCount()) pick.replaceChildren(...Array.from({ length: pageCount() }, (_, at) => new win.Option((at + 1) + ' of ' + pageCount(), at)));
      pick.value = String(page);
      const lost = doc.activeElement;
      prev.disabled = page <= 0; next.disabled = page >= pageCount() - 1;
      if (lost?.disabled && (lost === prev || lost === next)) pick.focus({ preventScroll: true });
      chip.hidden = !color; chip.style.background = color ? 'rgba(' + color.split(',').slice(0, 3).join(',') + ',1)' : '';
      if (color) { chip.title = 'Filter color ' + hex(color); chip.setAttribute('aria-label', chip.title); }
      clear.disabled = !color; use.disabled = !api.color();
      for (const option of order.options) if (option.value === 'greatest' || option.value === 'least') option.disabled = !color;
      order.value = sorted();
      others.disabled = !color; others.value = color ? dim : 'none';
      others.title = color ? 'How colors other than the filter color are drawn' : 'Choose a filter color first';
      range.textContent = (total === null ? 'Loading…' : total ? (page * SIZE + 1) + '–' + Math.min(total, (page + 1) * SIZE) + ' of ' + total : 'No matching images') + (color ? ' · ' + hex(color) : '');
      const message = images || !problem ? '' : problem === 'late' ? 'These images are taking longer than usual.' : 'Some images could not be loaded.';
      note.textContent = message;
      note.hidden = !message;
      if (message) note.append(' ', retry);
      rows.setAttribute('aria-busy', String(!images));
      if (images) { pages.delete(at(want, page)); pages.set(at(want, page), images); }
      refresh();
      const signature = JSON.stringify([key, api.state().model?.page, want, images ? images.map(item => item.imageId) : names48]);
      if (!force && signature === drawn) return;
      drawn = signature;
      const focused = rows.contains(doc.activeElement);
      rows.replaceChildren(...images ? images.map(item => makeRow(item)) : names48.map(name => makeRow(null, name)));
      mark(Math.max(0, Math.min(focusAt, rows.children.length - 1)));
      if (root.isConnected) rows.scrollTop = top;
      marks();
      refresh();
      if (focused) focusRow();
    }
    // What this list needs next, if it is in view and not loaded yet.
    const missing = () => shown() && !loaded() ? { view: view(), page } : null;
    const shown = () => root.isConnected && !root.hidden && rows.clientHeight > 0;
    return {
      root, paint, missing, shown, refresh,
      restart() { page = 0; query = ''; search.value = ''; found = null; color = ''; sort = 'greatest'; dim = 'none'; top = 0; seen = 0; focusAt = 0; drawn = ''; chosen = ''; said.textContent = ''; },
      // Puts the list in its place, or takes it out of the page. Page, filter and scroll stay either way.
      place(parent, open) {
        if (!parent) { menu?.hidePopover(); if (root.parentNode) root.remove(); return; }
        const moved = root.parentNode !== parent;
        // The two places differ in width, so a list that goes to the other one keeps its first image in view.
        if (moved && root.parentNode && root.parentNode.matches('.pw-template-desk') !== parent.matches('.pw-template-desk')) anchor = seen;
        if (moved) parent.append(root);
        const opened = root.hidden && open;
        root.hidden = !open;
        watchSwatches();
        if (!follow()) return;
        paint();
        if (moved || opened) marks();
        if (open && (moved || opened)) {
          rows.scrollTop = top; back = true;
          // Only after the redraw: the page guards its scroll position while it draws, and focus moving then would end that.
          win.setTimeout(() => { if (held && shown() && root.contains(held.node) && doc.activeElement === doc.body) { if (held.row) focusRow(); else quietly(held.node); } });
        }
        if (open) later(0);
      },
      settle,
      // List or thumbnail grid. Page, filter, order and dimming are the same list's either way.
      show(asGrid) {
        if (asGrid === grid) return;
        grid = asGrid; anchor = seen;
        rows.classList.toggle('pw-compose-list-grid', grid);
        size.hidden = acts.hidden = !grid; menu?.hidePopover(); refresh();
        root.setAttribute('aria-label', (side === 'left' ? 'Left ' : 'Right ') + (grid ? 'thumbnails' : 'list'));
      },
      focus() { if (held && !held.row && root.contains(held.node) && !held.node.disabled) held.node.focus({ preventScroll: true }); else focusRow(); }
    };
  }

  const all = [], left = makeList('left'), right = makeList('right');
  all.push(left, right);
  // The gallery's own Use selected color button is turned on and off with the swatch selection; the lists follow it.
  let gate = null;
  const swatches = new win.MutationObserver(() => { for (const list of all) list.paint(); });
  function watchSwatches() {
    const now = doc.querySelector('#contact .pw-thumb-tools [data-thumb-filter-selected]');
    if (now === gate) return;
    gate = now; swatches.disconnect();
    if (gate) swatches.observe(gate, { attributes: true, attributeFilter: ['disabled'] });
  }
  // A page or canvas redraw takes a list out of the document for a moment. Remember what had focus in it.
  doc.addEventListener('focusin', event => {
    const inside = event.target.closest?.('.pw-compose-list');
    held = inside ? { node: event.target, row: Boolean(event.target.closest('.pw-compose-row')) } : null;
  }, true);
  doc.addEventListener('pointerdown', event => { if (!event.target.closest?.('.pw-compose-list')) held = null; }, true);
  return { left, right };
}

const styles = `
.pw-template-desk .pw-compose-list{display:flex;flex-direction:column;gap:3px;min-width:0;min-height:0;box-sizing:border-box;padding:3px;overflow:hidden;container-type:inline-size;border:1px solid var(--vscode-panel-border,#80808059);background:var(--vscode-sideBar-background);font-size:12px}
.pw-compose-list-bar{display:flex;flex-wrap:wrap;align-items:center;gap:3px;flex:none}
.pw-compose-list-bar input{flex:1 1 60px;min-width:0;width:0;height:24px;box-sizing:border-box;margin:0;padding:0 5px;font-size:12px}
#contact .pw-template-desk .pw-compose-list-bar :is(button,select){height:24px;min-height:24px;margin:0;font-size:12px}
#contact .pw-template-desk .pw-compose-list-bar button{flex:0 0 26px;width:26px;min-width:0;padding:0;white-space:nowrap}
#contact .pw-template-desk .pw-compose-list-bar button.pw-compose-list-word{flex:0 1 auto;width:auto;padding:0 6px}
#contact .pw-template-desk .pw-compose-list-bar .ikm-help-trigger{flex:none;width:auto;margin:0;padding:0 6px}
.pw-compose-list-help{flex:1 1 100%;max-height:4.5em;margin:0;overflow:auto}
#contact .pw-template-desk .pw-compose-list-bar .pw-compose-list-size{flex:none;padding:0 2px}
#contact .pw-template-desk .pw-compose-list-bar .pw-compose-list-size[hidden]{display:none}
#contact .pw-template-desk .pw-compose-list-bar.pw-compose-list-acts[hidden]{display:none}
#contact .pw-template-desk .pw-compose-list-acts button.pw-compose-list-act{flex:1 1 100%;width:100%;height:auto;padding:0 6px;white-space:normal;overflow-wrap:anywhere;text-align:left}
.pw-compose-list-said{flex:1 1 100%}
.pw-compose-list-said:empty{display:none}
.pw-compose-actions:popover-open{position:fixed;inset:auto;margin:0;padding:4px;display:grid;gap:2px;max-width:min(320px,100vw);box-sizing:border-box;font-size:12px;background:var(--vscode-menu-background,#252526);color:var(--vscode-menu-foreground,#eee);border:1px solid var(--vscode-panel-border,#888)}
.pw-compose-actions>b{padding:2px 4px;overflow-wrap:anywhere}
.pw-compose-actions>button{margin:0;text-align:start}
#contact .pw-template-desk .pw-compose-list-grid>.pw-compose-row[data-chosen]:not(:focus-visible){outline:2px dashed var(--vscode-focusBorder,#007fd4);outline-offset:-2px}
.pw-compose-list-chip{flex:0 0 14px;width:14px;height:14px;box-sizing:border-box;border:1px solid var(--vscode-foreground,#808080)}
.pw-compose-list-chip[hidden]{display:none}
#contact .pw-template-desk .pw-compose-list-bar select{min-width:0}
#contact .pw-template-desk .pw-compose-list-bar .pw-compose-list-order{flex:1 1 90px}
#contact .pw-template-desk .pw-compose-list-bar .pw-compose-list-others{flex:1 1 70px}
.pw-compose-list-range{white-space:nowrap}
.pw-compose-list-note{margin:0;flex:none}
.pw-template-desk .pw-compose-list>.pw-compose-list-rows{display:flex;flex-direction:column;flex-wrap:nowrap;gap:2px;flex:1 1 0;min-height:0;max-height:none;padding:2px;overflow:hidden auto;overscroll-behavior:contain;overflow-anchor:none}
#contact .pw-template-desk .pw-compose-list .pw-compose-row{display:flex;flex-direction:row;align-items:center;gap:6px;flex:0 0 auto;width:100%;height:auto;min-height:36px;margin:0;padding:1px 5px 1px 2px;box-sizing:border-box;position:relative;text-align:left;font-size:12px;font-weight:400}
#contact .pw-template-desk .pw-compose-list .pw-compose-row:focus-visible{outline:2px solid var(--vscode-focusBorder,#007fd4);outline-offset:-2px}
.pw-compose-row[aria-disabled="true"]{opacity:.65;cursor:default}
.pw-template-desk .pw-compose-list .pw-compose-row-image{flex:0 0 40px;width:40px;height:32px;object-fit:contain;image-rendering:pixelated}
.pw-compose-row-words{display:flex;flex-direction:column;flex:1 1 0;min-width:0;line-height:15px}
/* Names are never cut: a long one takes another line. */
.pw-compose-row-name{overflow-wrap:anywhere;white-space:normal}
.pw-compose-row-facts{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pw-compose-row-facts{font-size:11px;opacity:.85}
/* In a narrow side the controls stay on as few lines as possible, so the images keep the height. */
@container (max-width:180px){
  .pw-compose-list-bar{gap:2px}
  #contact .pw-template-desk .pw-compose-list-bar :is(.pw-compose-list-word,select){font-size:11px;padding-inline:2px}
  .pw-compose-list-chip{flex-basis:12px;width:12px;height:12px}
  #contact .pw-template-desk .pw-compose-list-bar .pw-compose-list-order{flex-basis:80px}
  #contact .pw-template-desk .pw-compose-list-bar .pw-compose-list-others{flex-basis:60px}
  #contact .pw-template-desk .pw-compose-list .pw-compose-row{gap:4px;padding-inline:1px 2px}
  .pw-template-desk .pw-compose-list .pw-compose-row-image{flex-basis:32px;width:32px}
}
.pw-template-desk .pw-compose-list>.pw-compose-list-rows.pw-compose-list-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--pw-thumb,90px)),1fr));grid-auto-rows:max-content;align-content:start;gap:4px}
.pw-compose-list-grid[data-size="small"]{--pw-thumb:60px;--pw-thumb-height:48px}
.pw-compose-list-grid[data-size="large"]{--pw-thumb:180px;--pw-thumb-height:144px}
#contact .pw-template-desk .pw-compose-list .pw-compose-list-grid>.pw-compose-row{flex-direction:column;align-items:stretch;justify-content:flex-start;gap:2px;padding:2px}
.pw-template-desk .pw-compose-list .pw-compose-list-grid .pw-compose-row-image{flex:none;width:100%;height:var(--pw-thumb-height,76px)}
.pw-compose-list-grid .pw-compose-row-words{flex:none}
#contact .pw-template-desk .pw-compose-list [data-size="small"].pw-compose-list-grid .pw-compose-row-words{font-size:10px;line-height:12px}
[data-size="small"].pw-compose-list-grid .pw-compose-row-facts{font-size:inherit}
.pw-compose-list-grid .pw-compose-row-facts{white-space:normal}
.pw-template-desk .pw-compose-row>.pw-ref-included{position:absolute;inset:1px auto auto 1px;color:#fff;background:#255e38;padding:0 2px;line-height:14px}
`;

module.exports = { composeLists, styles };
