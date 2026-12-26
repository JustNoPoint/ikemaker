'use strict';

// Images & Templates: which index each color of the named swatch groups has in the palette table.
// Without a placement the table follows the groups. A placement fixes chosen slots; it is part of the one swatch group draft
// and of the session's index draft, so the table, the groups, the canvas and every export read the same numbers.
// Slots are 1 to 255: index 0 stays the transparent/background color. A color is an exact RGBA id. The same color may stand at
// more than one index; each of those indexes is kept.
function tablePlace() {
  const LAST = 255, slot = value => Number.isInteger(value) && value >= 1 && value <= LAST;
  const make = (cells = [], pads = [], gaps = [], own = true) => ({ cells, pads, gaps, own });
  const taken = place => new Set([...place.cells.map(cell => cell[0]), ...place.pads, ...place.gaps]);
  const key = place => place ? JSON.stringify([[...place.cells].sort((a, b) => a[0] - b[0]), [...place.pads].sort((a, b) => a - b), [...place.gaps].sort((a, b) => a - b), place.own]) : '';
  const ranges = list => {
    const sorted = [...new Set(list)].sort((a, b) => a - b), out = [];
    for (const at of sorted) { const last = out[out.length - 1]; if (last && last[1] === at - 1) last[1] = at; else out.push([at, at]); }
    return out.map(([a, b]) => a === b ? String(a) : a + '–' + b).join(', ');
  };
  function fromDraft(draft, inventory) {
    if (!draft || !inventory || draft.inventoryHash !== inventory || !Array.isArray(draft.assigned)) return null;
    const own = draft.placed === true, follows = new Set(own ? draft.follows || [] : []), seen = new Set(), cells = [];
    const free = value => { const at = Number(value); if (!slot(at) || seen.has(at)) return false; seen.add(at); return true; };
    for (const item of draft.assigned) { const id = String(item?.colorId || ''); if (id && !follows.has(id) && free(Math.trunc(Number(item?.index)))) cells.push([Math.trunc(Number(item.index)), id]); }
    return make(cells, (draft.fillerIndexes || []).map(Number).filter(free), (draft.reservedIndexes || []).map(Number).filter(free), own);
  }
  // The table as it stands, every slot fixed.
  const freeze = slots => {
    const place = make();
    slots.forEach((item, at) => { if (at >= LAST || !item) return; if (item.kind === 'color') place.cells.push([at + 1, item.colorId]); else (item.kind === 'reserved-filler' ? place.pads : place.gaps).push(at + 1); });
    return place;
  };
  // Colors that left every group give their slots back.
  const prune = (place, ids) => make(place.cells.filter(cell => ids.has(cell[1])), [...place.pads], [...place.gaps], true);
  const at = (place, colors) => place.cells.filter(cell => colors.includes(cell[1])).map(cell => cell[0]);
  // A free run with the padding on both sides. After everything first; a slot fixed near the end only moves the search forward.
  function run(place, count, gap) {
    const used = taken(place), colors = place.cells.map(cell => cell[0]), last = Math.max(0, ...used), color = Math.max(0, ...colors);
    const fits = start => {
      const end = start + count - 1;
      if (end > LAST) return false;
      for (let index = start; index <= end; index++) if (used.has(index)) return false;
      return colors.every(index => index < start ? start - index > gap : index - end > gap);
    };
    const after = Math.max(last + 1, color ? color + gap + 1 : 1);
    if (fits(after)) return after;
    for (let start = 1; start <= LAST; start++) if (fits(start)) return start;
    return 0;
  }
  function put(place, start, colors, gap, padded) {
    const used = taken(place), have = place.cells.map(cell => cell[0]), next = make([...place.cells], [...place.pads], [...place.gaps]), kept = padded ? next.pads : next.gaps;
    const end = start + colors.length - 1, keep = index => { if (slot(index) && !used.has(index)) { used.add(index); kept.push(index); } };
    colors.forEach((id, index) => next.cells.push([start + index, id]));
    if (have.some(index => index < start)) for (let index = start - gap; index < start; index++) keep(index);
    if (have.some(index => index > end)) for (let index = end + 1; index <= end + gap; index++) keep(index);
    return next;
  }
  function add(place, group, gap, padded) {
    if (!group.colors.length) return { state: 'empty', place };
    const have = new Set(place.cells.map(cell => cell[1])), missing = group.colors.filter(id => !have.has(id)), own = at(place, group.colors);
    if (!missing.length) return { state: 'already', place, at: own };
    if (own.length) {
      const start = Math.max(...own) + 1, used = taken(place), end = start + missing.length - 1;
      const others = place.cells.filter(cell => !group.colors.includes(cell[1])).map(cell => cell[0]);
      if (end <= LAST && missing.every((id, index) => !used.has(start + index)) && others.every(index => index < start || index - end > gap)) {
        const next = make([...place.cells, ...missing.map((id, index) => [start + index, id])], [...place.pads], [...place.gaps]);
        return { state: 'added', place: next, at: missing.map((id, index) => start + index), before: own };
      }
    }
    const start = run(place, missing.length, gap);
    if (!start) return { state: 'full', place, need: missing.length, gap: place.cells.length ? gap : 0, free: LAST - taken(place).size };
    return { state: 'added', place: put(place, start, missing, gap, padded), at: missing.map((id, index) => start + index), before: own };
  }
  // All or nothing: a group that does not fit leaves the table as it was.
  function addAll(place, groups, gap, padded) {
    let next = place; const added = [], already = [];
    for (const group of groups) {
      const result = add(next, group, gap, padded);
      if (result.state === 'full') {
        const have = new Set(place.cells.map(cell => cell[1]));
        return { state: 'full', place, group, gap, need: groups.reduce((sum, item) => sum + item.colors.filter(id => !have.has(id)).length, 0), free: LAST - taken(place).size };
      }
      if (result.state === 'added') { added.push({ group, at: result.at }); next = result.place; }
      if (result.state === 'already') already.push(group);
    }
    return { state: added.length ? 'added' : already.length ? 'already' : 'empty', place: next, added, already };
  }
  // The index that pixels use is the last one listed for a color; other indexes of the same color never move.
  function main(place) { const last = new Map(); place.cells.forEach((cell, index) => last.set(cell[1], index)); return new Set(last.values()); }
  function packed(place, groups, gap, padded) {
    const lead = main(place), others = place.cells.filter((cell, index) => !lead.has(index)), fixed = new Set(others.map(cell => cell[0]));
    const next = make([...others]), kept = padded ? next.pads : next.gaps, full = groups.filter(group => group.colors.length); let index = 0;
    const step = () => { do index++; while (fixed.has(index)); return index; };
    full.forEach((group, nth) => {
      if (nth) for (let count = 0; count < gap; count++) kept.push(step());
      for (const id of group.colors) next.cells.push([step(), id]);
    });
    return index > LAST ? { state: 'full', need: index } : { state: 'packed', place: next };
  }
  // The group's colors in its own slots, in the order the group shows.
  function sorted(place, group) {
    const lead = main(place), mine = place.cells.map((cell, index) => index).filter(index => lead.has(index) && group.colors.includes(place.cells[index][1]));
    const slots = mine.map(index => place.cells[index][0]).sort((a, b) => a - b), have = new Set(mine.map(index => place.cells[index][1])), cells = place.cells.filter((cell, index) => !mine.includes(index));
    group.colors.filter(id => have.has(id)).forEach((id, index) => cells.push([slots[index], id]));
    return make(cells, [...place.pads], [...place.gaps]);
  }
  const moved = (a, b) => { const was = new Set(a.cells.map(cell => cell.join())); return b.cells.filter(cell => !was.has(cell.join())).length; };
  function swap(place, from, to) {
    const cells = place.cells.map(cell => cell[0] === from ? [to, cell[1]] : cell[0] === to ? [from, cell[1]] : cell);
    return make(cells, [...place.pads], [...place.gaps]);
  }
  const wire = place => place?.own ? { cells: place.cells, pads: place.pads, gaps: place.gaps } : undefined;
  return { make, taken, key, ranges, fromDraft, freeze, prune, at, add, addAll, packed, sorted, moved, swap, wire };
}

// What the page sent, checked against the session. The rest of the group colors keep following in free slots.
function acceptPlacement(value, groups, fillerEnabled) {
  const fail = text => { throw new Error(text); };
  if (!value || !Array.isArray(value.cells) || !Array.isArray(value.pads) || !Array.isArray(value.gaps)) fail('The table arrangement is incomplete. Nothing was applied.');
  const assignedIds = new Set(groups.flatMap(group => group.colorIds)), used = new Set();
  const take = index => {
    if (!Number.isInteger(index) || index < 1 || index > 255) fail('The table arrangement names an index outside 1 to 255. Nothing was applied.');
    if (used.has(index)) fail(`Index ${index} was given twice in the table arrangement. Nothing was applied.`);
    used.add(index); return index;
  };
  const cells = value.cells.filter(cell => assignedIds.has(String(cell?.[1]))).map(cell => ({ colorId: String(cell[1]), index: take(cell[0]) }));
  const pads = value.pads.map(take), gaps = value.gaps.map(take);
  return { placed: true, assigned: cells, follows: [], fillerIndexes: fillerEnabled ? pads : [], reservedIndexes: fillerEnabled ? gaps : [...pads, ...gaps] };
}

function tableUi(editor, api) {
  const { groups, selected, draft } = api, doc = document, model = templateTablePlaces, plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
  const table = editor.querySelector('.template-organized-palette'), host = editor.querySelector('.compact-template-groups');
  let picked = new Set(), anchor = 0, review = null, menu = null;
  const slots = () => api.slots().slots, colorAt = index => { const item = slots()[index - 1]; return item?.kind === 'color' ? item.colorId : ''; };
  const name = (group, index = groups.indexOf(group)) => String(group.name || '').trim() || 'Group ' + (index + 1);
  const view = (group, index) => ({ group, name: name(group, index), colors: [...new Set(api.shown(group))] });
  const views = () => groups.map(view), ids = () => new Set(groups.flatMap(group => group.colorIds));
  // The table's own selection counts indexes. It ends when the colors are chosen elsewhere.
  const current = () => { const colors = [...picked].map(colorAt); return picked.size && colors.every(Boolean) && new Set(colors).size === selected.length && colors.every(id => selected.includes(id)) ? picked : new Set(); };
  const bar = doc.createElement('div'); bar.className = 'tp-place-bar';
  bar.innerHTML = '<button type="button" data-add-all-table title="Adds every group to the index table, in the order shown here, with the padding between groups. Colors that are already in the table keep their indexes.">Add all to table</button><p class="muted" role="status" data-place-status></p>';
  host.before(bar);
  function say(text) { bar.querySelector('[data-place-status]').textContent = text; const note = table.parentElement.querySelector('[data-organized-palette-drag-status]'); if (note) note.textContent = text; }
  function closeReview(back = true) { const open = review; review = null; open?.box.remove(); if (back && open?.from?.isConnected) open.from.focus({ preventScroll: true }); }
  function ask(place, text, action, run, field) {
    closeReview(false); closeMenu(false);
    const box = doc.createElement('div'); box.className = 'tp-review'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Review before the table changes');
    const words = doc.createElement('p'); words.textContent = text; words.setAttribute('role', 'status');
    const go = doc.createElement('button'), cancel = doc.createElement('button'); go.type = cancel.type = 'button'; go.dataset.placeGo = 'true'; cancel.dataset.placeCancel = 'true'; go.textContent = action; cancel.textContent = 'Cancel';
    box.append(...(field ? [field] : []), words, go, cancel);
    review = { box, from: doc.activeElement };
    go.onclick = () => { closeReview(false); run(); };
    cancel.onclick = () => { closeReview(); say('Nothing changed.'); };
    box.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel.click(); } else if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); go.click(); } };
    place.after(box); (field?.querySelector('input') || go).focus({ preventScroll: true }); field?.querySelector('input')?.select(); box.scrollIntoView({ block: 'nearest' });
  }
  function commit(place, text) { draft.place = place; editor.closest('.template-swatch-settings').dataset.activeLocalDraft = 'true'; api.render(); say(text + ' Apply groups when the arrangement is ready.'); }
  // Fixed slots only. Without any, the first group added starts at index 1 and the others follow it.
  const start = () => draft.place ? model.prune(draft.place, ids()) : model.make();
  const between = gap => gap ? ' with ' + gap + ' between groups' : '';
  function full(result, who) {
    const each = result.gap ? ' and ' + result.gap + ' padding' : '';
    say(who + ' does not fit: it needs ' + plural(result.need, 'slot') + ' in one run' + each + '; ' + plural(result.free, 'slot') + (result.free === 1 ? ' is' : ' are') + ' free. Nothing was added. Use less padding or rearrange the groups.');
  }
  function addGroup(index) {
    const group = view(groups[index], index), place = start(), result = model.add(place, group, api.gap(), api.padded());
    closeReview(false);
    if (result.state === 'empty') return say(group.name + ' has no colors to add.');
    if (result.state === 'full') return full(result, group.name);
    if (result.state === 'added') return commit(result.place, group.name + ': ' + plural(result.at.length, 'color') + ' added at ' + model.ranges(result.at) + '.' + (result.before.length ? ' ' + result.before.length + ' were already there and stay.' : ''));
    const order = model.sorted(place, group), changes = model.moved(place, order), where = group.name + ' is already in the table at ' + model.ranges(result.at) + '.';
    if (!changes) return say(where + ' Nothing changed.');
    ask(bar, where + ' Sorting it as shown changes ' + plural(changes, 'index').replace('indexs', 'indexes') + ' within these slots. Other groups stay.', 'Sort in the table', () => commit(order, group.name + ' is sorted in its own slots.'));
  }
  function addAll() {
    const place = start(), list = views(), gap = api.gap(), result = model.addAll(place, list, gap, api.padded());
    closeReview(false);
    if (result.state === 'empty') return say('No group has colors to add.');
    if (result.state === 'full') return say('The groups do not fit: ' + plural(result.need, 'color') + between(gap) + ' for ' + plural(result.free, 'free slot') + '; there is no room for ' + result.group.name + '. Nothing was added. Use less padding or rearrange the groups.');
    if (result.state === 'added') return commit(result.place, result.added.map(item => item.group.name + ' at ' + model.ranges(item.at)).join(', ') + between(gap) + '.' + (result.already.length ? ' Already there, unchanged: ' + result.already.map(group => group.name).join(', ') + '.' : ''));
    const next = model.packed(place, list, gap, api.padded());
    if (next.state === 'full') return say('Every group is already in the table. This order' + between(gap) + ' would need ' + next.need + ' of 255 slots. Nothing changed.');
    if (model.key(next.place) === model.key(place)) return say('Every group is already in the table in this order. Nothing changed.');
    ask(bar, 'Every group is already in the table. Arranging them in this order' + between(gap) + ' changes ' + plural(model.moved(place, next.place), 'color') + (place.pads.length || place.gaps.length || gap ? ' and the padding' : '') + '.', 'Rearrange the table', () => commit(next.place, 'The table now has the groups in the order shown' + between(gap) + '.'));
  }
  // ---- selecting in the table
  function pick(index, { ctrl = false, shift = false } = {}) {
    if (!colorAt(index)) return;
    let next = current();
    if (shift && anchor && colorAt(anchor)) {
      next = ctrl ? new Set(next) : new Set();
      for (let at = Math.min(anchor, index); at <= Math.max(anchor, index); at++) if (colorAt(at)) next.add(at);
    } else {
      next = ctrl ? new Set(next.size ? next : selected.length ? slots().map((item, at) => item?.kind === 'color' && selected.includes(item.colorId) ? at + 1 : 0).filter(Boolean) : []) : new Set();
      if (ctrl && next.has(index)) next.delete(index); else next.add(index);
      anchor = index;
    }
    closeReview(false); choose(next);
  }
  function choose(next) {
    picked = new Set([...next].sort((a, b) => a - b));
    selected.splice(0, selected.length, ...new Set([...picked].map(colorAt)));
    api.render();
    if (picked.size > 1) { const ends = [...picked], skipped = ends[ends.length - 1] - ends[0] + 1 - picked.size; say(plural(picked.size, 'index').replace('indexs', 'indexes') + ' selected: ' + model.ranges(ends) + '.' + (skipped ? ' ' + plural(skipped, 'slot') + ' in between ' + (skipped === 1 ? 'is' : 'are') + ' not selected.' : '')); }
  }
  const slotOf = cell => cell?.parentElement === table ? [...table.children].indexOf(cell) : -1;
  const focusSlot = index => setTimeout(() => table.children[index]?.focus({ preventScroll: true }));
  table.addEventListener('click', event => {
    const index = slotOf(event.target.closest('button'));
    if (armed === 'table' && index >= 0) {
      target(index);
      return;
    }
    if (index === 0 || (index > 0 && slots()[index - 1] && !colorAt(index))) {
      editSpecialSlot(index);
      return;
    }
    if (index > 0 && event.isTrusted !== undefined) { pick(index, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey }); if (event.detail) focusSlot(index); } });
  table.addEventListener('keydown', event => {
    const index = slotOf(event.target), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }[event.key];
    if (index < 1 || event.altKey) return;
    if (step && event.shiftKey) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (!anchor || !colorAt(anchor) || !current().size) anchor = index;
      for (let to = index + step; to >= 1 && to <= 255; to += step) if (colorAt(to)) { pick(to, { shift: true, ctrl: event.ctrlKey || event.metaKey }); focusSlot(to); return; }
    } else if (event.key === ' ' && (event.ctrlKey || event.metaKey || event.shiftKey)) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (!event.repeat) { pick(index, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey }); focusSlot(index); }
    }
  }, true);
  // ---- from the table to the groups
  function closeMenu(back = true) { const open = menu; menu = null; if (!open) return; open.node.remove(); doc.removeEventListener('pointerdown', open.away, true); if (back) focusSlot(open.index); }
  function leaving(target) {
    const from = groups.map((group, index) => [name(group, index), group === target ? 0 : group.colorIds.filter(id => selected.includes(id)).length]).filter(item => item[1]);
    return from.map(item => item[1] + ' from ' + item[0]).join(', ');
  }
  // Naming or regrouping never changes an index: the table is fixed as it stands first.
  function hold() { if (!draft.place?.own) draft.place = model.freeze(slots()); }
  function take(colors, target) { for (const group of groups) if (group !== target) group.colorIds = group.colorIds.filter(id => !colors.includes(id)); }
  function create() {
    const chosen = [...current()], colors = [...selected], again = colors.length < slots().filter(item => item?.kind === 'color' && colors.includes(item.colorId)).length;
    const field = doc.createElement('label'); field.textContent = 'Group name '; const input = doc.createElement('input'); input.type = 'text'; input.maxLength = 80; input.value = 'Group ' + (groups.length + 1); input.dataset.placeName = 'true'; field.append(input);
    ask(table, plural(chosen.length, 'index').replace('indexs', 'indexes') + ' (' + model.ranges(chosen) + '), in index order. Moves ' + leaving() + '. No index changes.' + (again ? ' A color that stands at more than one index moves with all of them.' : ''), 'Create group', () => {
      const title = input.value.trim() || 'Group ' + (groups.length + 1);
      hold(); take(colors); groups.push({ id: 'group-' + Date.now().toString(36), name: title, order: 'manual', colorIds: colors }); selected.splice(0); picked = new Set();
      commit(draft.place, title + ' has ' + plural(colors.length, 'color') + '. Every index stays.');
      const row = host.lastElementChild; row?.scrollIntoView({ block: 'nearest' }); row?.querySelector('[data-group-name]')?.focus({ preventScroll: true });
    }, field);
  }
  function join(target) {
    const colors = [...selected], from = leaving(target);
    hold(); take(colors, target); target.colorIds = [...target.colorIds, ...colors.filter(id => !target.colorIds.includes(id))]; selected.splice(0); picked = new Set();
    commit(draft.place, name(target) + ' now also has ' + from + '. Every index stays.');
  }
  table.addEventListener('contextmenu', event => {
    const cell = event.target.closest('button'), index = slotOf(cell);
    if (index === 0 || (index > 0 && slots()[index - 1] && !colorAt(index))) {
      event.preventDefault();
      editSpecialSlot(index);
      return;
    }
    if (index < 1 || !colorAt(index)) { event.preventDefault(); say('Select a color first.'); return; }
    event.preventDefault(); closeMenu(false); closeReview(false);
    if (!current().has(index)) { anchor = index; choose(new Set([index])); }
    const node = doc.createElement('div'); node.className = 'tp-menu'; node.setAttribute('role', 'menu'); node.setAttribute('aria-label', plural(current().size, 'selected index').replace('indexs', 'indexes'));
    const entry = (text, run, off) => { const button = doc.createElement('button'); button.type = 'button'; button.setAttribute('role', 'menuitem'); button.tabIndex = -1; button.textContent = text; button.disabled = Boolean(off); button.onclick = () => { closeMenu(false); run(); }; node.append(button); };
    entry('Create named swatch group…', create);
    groups.forEach((group, at) => entry('Add to ' + name(group, at), () => join(group), selected.every(id => group.colorIds.includes(id))));
    doc.body.append(node);
    const box = (table.children[index] || table).getBoundingClientRect(), x = event.clientX || box.left, y = event.clientY || box.bottom;
    node.style.left = Math.max(4, Math.min(x, innerWidth - node.offsetWidth - 4)) + 'px'; node.style.top = Math.max(4, Math.min(y, innerHeight - node.offsetHeight - 4)) + 'px';
    const away = action => { if (!node.contains(action.target)) closeMenu(false); };
    menu = { node, away, index }; doc.addEventListener('pointerdown', away, true);
    node.onkeydown = action => {
      const items = [...node.querySelectorAll('button:not(:disabled)')], at = items.indexOf(doc.activeElement);
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[action.key];
      if (to !== undefined) { action.preventDefault(); items[(to + items.length) % items.length].focus(); }
      if (action.key === 'Escape' || action.key === 'Tab') { action.preventDefault(); action.stopPropagation(); closeMenu(); }
    };
    node.onblur = null; node.querySelector('button').focus({ preventScroll: true });
  });
  // ---- one color to another slot, once the table has its own arrangement
  editor._ikemakerPlaceSlot = (from, to) => {
    if (!draft.place?.own || !colorAt(from)) return '';
    const item = slots()[to - 1];
    if (to < 1 || to > 255) return 'Index 0 is the protected transparent/background color and cannot be replaced.';
    if (item && item.kind !== 'color') return 'Slot ' + to + ' is kept as padding. Nothing moved.';
    const next = model.swap(model.freeze(slots()), from, to);
    picked = new Set([to]); anchor = to; const colorId = colorAt(from), other = item?.colorId; draft.place = next; selected.splice(0, selected.length, colorId);
    commit(next, other ? 'Slots ' + from + ' and ' + to + ' changed places.' : 'Slot ' + from + ' → ' + to + '.');
    return bar.querySelector('[data-place-status]').textContent;
  };
  // ---- two eyedroppers on the sprites: one collects colors for a swatch group, one places a color at a slot of the table
  const icon = extra => '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M9.5 3.5l3 3M11 1.8a1.6 1.6 0 0 1 3.2 3.2L12.5 6.7 9.3 3.5zM9.8 5L4 10.8 3 13l2.2-1L11 6.2"/>' + extra + '</svg>';
  function dropper(kind, text, title, glyph) {
    const button = doc.createElement('button'); button.type = 'button'; button.className = 'tp-drop'; button.dataset.tpDrop = kind; button.title = title; button.setAttribute('aria-label', title); button.setAttribute('aria-pressed', 'false');
    button.innerHTML = icon(glyph) + '<span>' + text + '</span>'; return button;
  }
  const groupDrop = dropper('group', 'Pick group colors', 'Pick colors for a swatch group from the sprites', '');
  const tableDrop = dropper('table', 'Pick into a slot', 'Pick a sprite color into a table slot', '<path d="M9 9.5h6v6H9zM12 9.5v6M9 12.5h6" stroke-width="1"/>');
  bar.querySelector('[data-add-all-table]').after(groupDrop);
  const dropRow = doc.createElement('div'); dropRow.className = 'tp-drop-row';
  dropRow.innerHTML = '<label hidden>Into slot <input type="number" min="0" max="255" data-tp-dest-slot aria-label="Destination slot for the picked color"></label>';
  dropRow.prepend(tableDrop); table.before(dropRow);
  const field = dropRow.querySelector('[data-tp-dest-slot]'), board = () => doc.querySelector('[data-template-canvas] [data-layout-board]');
  let armed = '', dest = 0, swallow = false;
  function mark() {
    const choosing = armed === 'table' && !api.retained();
    const currentSlots = slots();
    [...table.children].forEach((cell, at) => {
      const empty = at > 0 && !currentSlots[at-1];
      if (empty) cell.disabled = !choosing;
      cell.toggleAttribute('data-tp-target', choosing && at > 0);
      cell.toggleAttribute('data-tp-dest', choosing && at > 0 && at === dest);
    });
  }
  function arm(kind) {
    armed = kind; dest = 0;
    if (kind === 'table') { const chosen = current(); if (chosen.size === 1) dest = [...chosen][0]; }
    groupDrop.setAttribute('aria-pressed', String(kind === 'group')); tableDrop.setAttribute('aria-pressed', String(kind === 'table'));
    field.parentElement.hidden = kind !== 'table'; field.value = dest || ''; mark(); if (board()) board().style.cursor = kind ? 'crosshair' : '';
  }
  function editSpecialSlot(index) {
    const zero = index === 0;
    const slot = slots()[index - 1];
    if (!zero && (!slot || slot.kind === 'color')) return;
    if (api.retained()) return say('This table retains completed indexes. Edit a working copy to change them.');
    const rgb = zero ? api.indexZeroRgb() : (slot.colorId || '32,32,32,255').split(',').slice(0,3).map(Number);
    let field = doc.createElement('label');
    field.textContent = zero ? 'Index 0 RGB ' : 'Padding color ';
    const input = doc.createElement('input');
    input.type = 'color';
    input.value = '#' + rgb.map(value => value.toString(16).padStart(2,'0')).join('');
    field.append(input);
    const alpha = doc.createElement('input');
    if (zero) {
      const options = doc.createElement('div');
      options.append(field);
      const caption = doc.createElement('label');
      caption.textContent = 'SFF 2.1 alpha ';
      alpha.type = 'number'; alpha.min = '0'; alpha.max = '255'; alpha.step = '1';
      alpha.value = String(draft.cellColors.indexZeroAlpha || 0);
      caption.append(alpha); options.append(caption);
      const preview = doc.createElement('canvas');
      preview.setAttribute('aria-label','Index 0 preview on the selected sprite');
      preview.style.cssText='max-width:128px;max-height:96px;image-rendering:pixelated';
      options.append(preview);
      const image = board()?.querySelector('img[data-image-id][aria-selected=true]') || board()?.querySelector('img[data-image-id]');
      if (image) api.read(image, (pixels, source) => {
        const redraw = () => {
          const rgba = input.value.slice(1).match(/../g).map(pair => parseInt(pair,16));
          const data = new Uint8ClampedArray(pixels.data);
          const fill = api.sourceBackground.split(',').map(Number);
          for (let pos=0;pos<data.length;pos+=4) {
            if (data[pos+3]===0 || fill.every((v,i)=>data[pos+i]===v)) data.set([...rgba,Number(alpha.value)],pos);
          }
          preview.width = source.width; preview.height = source.height;
          preview.getContext('2d').putImageData(new ImageData(data,source.width,source.height),0,0);
        };
        input.addEventListener('input',redraw);
        alpha.addEventListener('input',redraw);
        redraw();
      });
      field = options;
    }
    const description = zero
      ? '0 is transparent (recommended), 255 is opaque. Only a new SFF 2.1 candidate uses this alpha. PNG has its own export choice. The preview shows one sprite.'
      : 'Slot ' + index + ' is padding. Changing its color affects all padding and unused slots. Freeing this slot leaves other indexes in place.';
    ask(table, description, zero ? 'Change index 0' : 'Change padding color', () => {
      const values = input.value.slice(1).match(/../g).map(pair => parseInt(pair,16));
      const padding = [...values,255].join(',');
      if (zero && (!alpha.value || !alpha.validity.valid)) return say('Enter an alpha from 0 to 255.');
      if (!zero && (api.colors.includes(padding) || padding === api.sourceBackground)) {
        return say('Choose a padding color unused by the sprites and background.');
      }
      arm('');
      api.applyColors(zero ? {indexZeroRgb: values, indexZeroAlpha: Number(alpha.value)} : {padding});
      say((zero ? 'Index 0' : 'Padding') + ' updated. Apply groups when ready.');
      focusSlot(index);
    }, field);
    if (!zero) {
      const free = doc.createElement('button');
      free.type = 'button';
      free.textContent = 'Free slot ' + index;
      free.onclick = () => {
        closeReview(false);
        const current = model.freeze(slots());
        const without = items => items.filter(value => value !== index);
        commit(model.make(current.cells, without(current.pads), without(current.gaps)), 'Slot ' + index + ' is free.');
        if (armed === 'table') target(index);
        else arm('');
      };
      review.box.querySelector('[data-place-cancel]').before(free);
    }
  }
  function target(index) {
    closeReview(false);
    if (api.retained()) return say('This table retains completed indexes. Edit a working copy to change them.');
    if (index === 0) { dest = 0; field.value = ""; mark(); return editSpecialSlot(0); }
    const item = slots()[index - 1];
    if (item && item.kind !== 'color') { dest = 0; field.value = ''; mark(); return editSpecialSlot(index); }
    dest = index; field.value = String(index); mark(); say('Slot ' + index + ' is the destination. Now click a sprite pixel.');
  }
  function place(colorId) {
    if (!dest) return say('Choose the destination first: click a slot of the table or type its number.');
    if (api.retained()) return say('Completed palette indices are retained, so no slot changes. Nothing moved.');
    if (!ids().has(colorId)) return say('That color is not in a swatch group yet. Collect it with the group eyedropper first. Nothing changed.');
    let from = 0; slots().forEach((item, at) => { if (item?.kind === 'color' && item.colorId === colorId) from = at + 1; });
    const to = dest, item = slots()[to - 1];
    if (item?.kind === 'color' && item.colorId === colorId) return say('That color is already at slot ' + to + '. Nothing changed.');
    if (item && item.kind !== 'color') return say('Slot ' + to + ' is kept as padding. Nothing moved.');
    const fixed = model.freeze(slots()), other = item?.colorId || '';
    const next = from ? model.swap(fixed, from, to) : model.make([...fixed.cells, [to, colorId]], [...fixed.pads], [...fixed.gaps]);
    if (other && !from) return say('Slot ' + to + ' already holds another color. Nothing was replaced.');
    const words = 'Color ' + colorId + (from ? ' is at slot ' + from + '.' : ' has no slot.') + (other ? ' Slot ' + to + ' holds ' + other + ': the two change places.' : from ? ' It moves to the free slot ' + to + ' and slot ' + from + ' becomes free.' : ' It is put at slot ' + to + '.') + ' No other index changes.';
    ask(table, words, other ? 'Exchange the two' : 'Move it there', () => { picked = new Set([to]); anchor = to; selected.splice(0, selected.length, colorId); arm(''); commit(next, other ? 'Slots ' + from + ' and ' + to + ' changed places.' : from ? 'Slot ' + from + ' → ' + to + '.' : 'Color placed at slot ' + to + '.'); });
  }
  function collect(colorId) {
    if (!api.colors.includes(colorId)) return say('That pixel is transparent or is not a retained template color.');
    const at = selected.indexOf(colorId); if (at >= 0) selected.splice(at, 1); else selected.push(colorId);
    picked = new Set(); api.render();
    const home = groups.findIndex(group => group.colorIds.includes(colorId));
    say((at >= 0 ? 'Removed ' : 'Selected ') + colorId + (home >= 0 ? ' (now in ' + name(groups[home], home) + ')' : '') + '. ' + plural(selected.length, 'color') + ' selected. Click more pixels, then Create named group.');
  }
  function sample(image, event) {
    const box = image.getBoundingClientRect(), x = event.clientX, y = event.clientY;
    api.read(image, (pixels, canvas) => {
      let left = box.left, top = box.top, width = box.width, height = box.height;
      if (getComputedStyle(image).objectFit === 'contain') { const scale = Math.min(box.width / canvas.width, box.height / canvas.height); width = canvas.width * scale; height = canvas.height * scale; left += (box.width - width) / 2; top += (box.height - height) / 2; }
      const col = Math.floor((x - left) / width * canvas.width), row = Math.floor((y - top) / height * canvas.height);
      if (!(col >= 0 && row >= 0 && col < canvas.width && row < canvas.height)) return say('That point is outside the sprite.');
      const at = (row * canvas.width + col) * 4, rgba = [...pixels.data.slice(at, at + 4)];
      if (!rgba[3]) return say('That pixel is transparent. Nothing changed.');
      if (armed === 'group') collect(rgba.join(',')); else if (armed === 'table') place(rgba.join(','));
    });
  }
  groupDrop.onclick = () => { closeReview(false); arm(armed === 'group' ? '' : 'group'); say(armed ? 'Group eyedropper on: click sprite pixels to select their colors. Escape ends it.' : 'Eyedropper off.'); };
  tableDrop.onclick = () => { closeReview(false); arm(armed === 'table' ? '' : 'table'); say(!armed ? 'Eyedropper off.' : dest ? 'Slot ' + dest + ' is the destination. Click a sprite pixel, or another slot. Escape ends it.' : 'Table eyedropper on: click the destination slot, then a sprite pixel. Escape ends it.'); };
  field.onchange = () => { const value = Number(field.value); if (Number.isInteger(value) && value >= 0 && value <= 255) target(value); else say('Type a slot from 0 to 255.'); };
  const outside = () => { if (editor.isConnected) return false; for (const [type, fn] of listeners) doc.removeEventListener(type, fn, true); return true; };
  const listeners = [['pointerdown', event => {
    swallow = false; if (outside() || !armed || event.button) return;
    const image = event.target.closest?.('[data-template-canvas] img[data-image-id], #contact .contact article img');
    // Resolve the exact table cell, including free slots and reserved entries.
    const cell = armed === 'table' ? (doc.elementFromPoint(event.clientX, event.clientY) || event.target).closest?.('button') : null;
    if (!image && cell?.parentElement !== table) return;
    event.preventDefault(); event.stopImmediatePropagation(); swallow = true;
    if (image) sample(image, event); else target([...table.children].indexOf(cell));
  }], ['click', event => { if (!outside() && swallow) { swallow = false; event.preventDefault(); event.stopImmediatePropagation(); } }],
  ['keydown', event => { if (!outside() && armed && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeReview(false); arm(''); say('Eyedropper off.'); } }]];
  for (const [type, fn] of listeners) doc.addEventListener(type, fn, true);
  // The table and the board are redrawn under an armed eyedropper.
  new MutationObserver(() => { if (armed) { mark(); if (board()) board().style.cursor = 'crosshair'; } }).observe(table, { childList: true });
  editor._ikemakerTableSlots = () => current();
  editor.addEventListener('click', event => {
    const button = event.target.closest?.('button'); if (!button) return;
    if (button.matches('[data-add-all-table]')) addAll();
    else if (button.matches('[data-add-table]')) { const index = [...host.children].indexOf(button.closest('.compact-template-group')); if (index >= 0) addGroup(index); }
    else if (button.matches('[data-move-up],[data-move-down]') && draft.place?.own) say('The table keeps its indexes. Add all to table arranges them in the new group order.');
  });
  editor.addEventListener('change', event => { if (event.target.matches?.('[data-group-order]') && draft.place?.own) say('The table keeps its indexes. Use To table on the group to sort it there too.'); });
  return { state: () => ({ picked: [...picked], anchor }), restore(state) { closeReview(false); picked = new Set(state?.picked || []); anchor = state?.anchor || 0; } };
}

const clientScript = () => `const templateTablePlaces=(${tablePlace.toString()})(),templateTableUi=${tableUi.toString()};`;
const styles = () => `
.tp-place-bar{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px;margin:2px 0}
.tp-place-bar>button{width:auto;margin:0;min-height:24px}
.tp-place-bar>p{flex:1 1 150px;min-width:0;margin:0}
.tp-place-bar>p:empty{display:none}
.tp-drop{display:inline-flex;align-items:center;justify-content:center;gap:4px;width:auto;margin:0;min-height:24px}
.tp-drop>svg{display:none}
html[data-ikm-action-labels="icons"] .tp-drop{min-width:28px}
html[data-ikm-action-labels="icons"] .tp-drop>svg{display:block}
html[data-ikm-action-labels="icons"] .tp-drop>span{display:none}
.tp-drop[aria-pressed="true"]{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
.tp-drop-row{display:flex;flex-wrap:wrap;align-items:center;gap:3px 8px;margin:2px 0}
.tp-drop-row input{width:56px}
.template-organized-palette button[data-tp-target]{cursor:crosshair!important}
.template-organized-palette button[data-tp-dest]{outline:2px dashed var(--vscode-focusBorder,Highlight)!important;outline-offset:-1px;box-shadow:inset 0 0 0 2px #fff}
.tp-review{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin:4px 0;padding:6px;border:1px solid var(--vscode-focusBorder,Highlight);background:var(--vscode-editorWidget-background,Canvas)}
.tp-review>p{flex:1 1 100%;margin:0}
.tp-review>label{flex:1 1 100%}
.tp-review button{width:auto;margin:0;min-height:24px}
.template-organized-palette button.reserved-gap-cell:disabled{opacity:1!important;background-image:linear-gradient(135deg,transparent 44%,var(--vscode-descriptionForeground,GrayText) 45% 55%,transparent 56%)!important}
.template-organized-palette button[data-follows]{outline:1px dashed var(--vscode-editor-foreground,CanvasText);outline-offset:-1px}
.template-organized-palette button[data-follows][data-tp-chosen]{outline-style:solid}
.tp-menu{position:fixed;z-index:10000;display:grid;min-width:170px;max-width:320px;max-height:calc(100vh - 8px);overflow:auto;padding:4px;border:1px solid var(--vscode-menu-border,var(--vscode-panel-border,GrayText));background:var(--vscode-menu-background,var(--vscode-editorWidget-background,Canvas));color:var(--vscode-menu-foreground,var(--vscode-foreground,CanvasText));box-shadow:0 2px 8px #0006}
.tp-menu>button{width:100%;margin:0;padding:4px 10px;border:0;text-align:left;background:transparent;color:inherit;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tp-menu>button:is(:focus,:hover):not(:disabled){background:var(--vscode-menu-selectionBackground,Highlight);color:var(--vscode-menu-selectionForeground,HighlightText);outline:1px solid var(--vscode-menu-selectionBorder,transparent);outline-offset:-1px}
.tp-menu>button:disabled{opacity:.6}
@media(forced-colors:active){.tp-menu>button:is(:focus,:hover):not(:disabled){forced-color-adjust:none}}
`;

module.exports = { ...tablePlace(), acceptPlacement, clientScript, styles };
