function referenceGallery(doc, request, openImage, canUse, galleryState, prefs, refreshReferences, bindPose, isStale, sizes) {
  let edgeButton = null;
  let filterControls = null;
  var seq = 0, on = false, model = null, pager = null, btn = null, sec = null, page = 0, key = null, pending = 0, data = null, last = null;
  function el(t, c, x) { var n = doc.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function attached() { return !!(model && pager && pager.isConnected); }
  function ok() { return attached() && sec && sec.isConnected && canUse(model); }
  function drop() { galleryState?.snapshot('reference'); if (sec) {sec.remove();refreshReferences?.();} sec = null; data = null; pending = 0; }
  function forget() { last = null; }
  function render() {
    if (!sec) return;
    var f = doc.activeElement && sec.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-ref-nav') : null;
    // While a page is being read again, or cannot be because the source changed, keep the thumbnails last drawn for it: shown, not usable.
    var kept = !data && last && last.inventoryHash === model.inventoryHash && last.generation === model.generation && last.page === page ? last : null;
    var shown = data || kept, stale = !!isStale?.();
    var count = shown ? shown.pageCount : model.pageCount;
    galleryState?.snapshot('reference');
    sec.textContent = '';
    var bar = el('div', 'pw-ref-bar'), prev = el('button', 'pw-ref-nav', '\u2039 Prev'), next = el('button', 'pw-ref-nav', 'Next \u203a');
    var sel = el('select', 'pw-ref-page'); sel.setAttribute('aria-label', 'Reference page'); sel.setAttribute('data-ref-nav', 'page');
    for (var i = 0; i < count; i++) { var o = el('option', '', 'Page ' + (i + 1)); o.value = String(i); sel.appendChild(o); }
    sel.value = String(page);
    prev.type = next.type = 'button'; prev.disabled = page <= 0; next.disabled = page >= count - 1;
    prev.setAttribute('data-ref-nav', 'prev'); next.setAttribute('data-ref-nav', 'next');
    prev.addEventListener('click', function () { go(page - 1); });
    next.addEventListener('click', function () { go(page + 1); });
    sel.addEventListener('change', function () { go(Number(sel.value)); });
    bar.append(prev, sel, next, el('span', 'pw-ref-cap', 'References \u00b7 page ' + (page + 1) + ' of ' + count));
    // The size of these thumbnails, apart from the Images pane's. At the minimum each layout keeps the size it had.
    var px = sizes ? sizes.get('references', 56, 240) : 56;
    var box = el('label', 'pw-thumb-px', 'Size '), range = el('input'), text = el('span', 'pw-thumb-px-value'), sized = sec;
    range.type = 'range'; range.min = '56'; range.max = '240'; range.step = '4'; range.setAttribute('aria-label', 'Reference thumbnail size'); range.setAttribute('data-ref-nav', 'size');
    var applySize = function (value) { text.textContent = value + ' px'; if (value > 56) { sized.setAttribute('data-sized', ''); sized.style.setProperty('--pw-ref-size', value + 'px'); } else { sized.removeAttribute('data-sized'); sized.style.removeProperty('--pw-ref-size'); } };
    range.addEventListener('input', function () { var value = Number(range.value); sizes?.set('references', value); applySize(value); });
    range.value = String(px); applySize(px); box.append(range, text); bar.append(box);
    var status = el('div', 'pw-ref-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    var grid = el('div', 'pw-ref-grid');
    if (shown) {
      shown.images.forEach(function (item) {
        var b = el('button', 'pw-ref-item'); b.type = 'button';
        // An earlier thumbnail is not an image to act on: placement, pose and highlight code all find thumbnails by data-ref-image.
        b.setAttribute(kept ? 'data-ref-kept' : 'data-ref-image', item.imageId);
        b.dataset.included=String(!!item.selected); b.title=(item.name || item.imageId)+(item.selected?' · Included':'');
        var img = el('img'); img.src = item.dataUri; img.alt = ''; img.draggable = true; img.setAttribute('draggable', 'true');
        const name = item.name || item.imageId;
        const card = el('article', 'pw-ref-card');
        const caption = el('button', 'pw-ref-caption', '▸ ' + name);
        caption.type = 'button';
        caption.setAttribute('aria-label', 'Details for ' + name);
        const details = el('div', 'pw-ref-details');
        details.popover = 'auto';
        caption.popoverTargetElement = details;
        const coverage = item.requiredColorCount ? 'Required for ' + item.requiredColorCount + ' retained colors' : 'Replaceable without losing retained colors';
        details.append(el('strong', '', name), el('div', '', item.width + '×' + item.height + ' · ' + item.colorCount + ' colors'), el('div', '', coverage));
        details.addEventListener('toggle', function () {
          const open = details.matches(':popover-open');
          caption.textContent = (open ? '▾ ' : '▸ ') + name;
          if (!open) return;
          const rect = caption.getBoundingClientRect();
          details.style.left = Math.max(4, Math.min(rect.left, doc.documentElement.clientWidth - details.offsetWidth - 4)) + 'px';
          details.style.top = Math.max(4, rect.top - details.offsetHeight - 4) + 'px';
        });
        b.append(img);
        if (kept) { b.setAttribute('aria-disabled', 'true'); img.draggable = false; img.setAttribute('draggable', 'false'); }
        const check = el('span', 'pw-ref-included', '✓');
        check.setAttribute('aria-hidden', 'true');
        check.title = 'Included';
        b.append(check);
        b.setAttribute('aria-label', name + (item.selected ? ' · Included' : ''));
        card.append(b, caption, details);
        if (kept) {} else if (!bindPose?.(b,item,model.page)) b.addEventListener('click', function () { if (ok() && sec.contains(b)) openImage(item, model.page); });
        b.addEventListener('dragstart', function (e) {
          if (kept || !ok() || !sec.contains(b)) { e.preventDefault(); return; }
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('application/x-ikemaker-template-image', item.imageId);
          e.dataTransfer.setData('text/plain', item.imageId);
        });
        grid.appendChild(card);
      });
      status.textContent = kept && stale ? 'Source changed. These are the earlier thumbnails; review the source again.' : 'Reference page ' + (page + 1) + ' of ' + count + ': ' + shown.images.length + ' images';
    } else status.textContent = stale ? 'Source changed. Review the source again to see thumbnails.' : 'Loading reference page ' + (page + 1) + '\u2026';
    sec.append(bar, status, grid);
    refreshReferences?.();
    if(data && sec.closest(".pw-template-desk"))galleryState?.reference(grid,data);
    if (f) { var t = sec.querySelector('[data-ref-nav="' + f + '"]'); if (t && !t.disabled) t.focus(); else sel.focus(); }
  }
  function ask() {
    if (!attached()) return;
    data = null; pending = ++seq; render();
    // The host refuses reads of a changed source, so none is asked for.
    if (isStale?.()) { pending = 0; return; }
    request({ page: page, referenceId: pending, inventoryHash: model.inventoryHash, generation: model.generation });
  }
  function go(n) {
    if (!ok()) return;
    var count = data ? data.pageCount : model.pageCount;
    n = Math.max(0, Math.min(n, count - 1));
    if (n !== page) { page = n; ask(); }
  }
  prefs?.onReset(()=>{ if(on&&templateWorkspaceMode==='sources') setOn(false); });
  function setOn(v) {
    on = v;
    if (btn) btn.setAttribute('aria-expanded', String(on));
    if (edgeButton) edgeButton.setAttribute('aria-expanded', String(on));
    if (filterControls) filterControls.hidden = !on;
    if (!on) { drop(); return; }
    sec = el('section', 'pw-ref'); sec.setAttribute('aria-label', 'Reference thumbnails');
    pager.parentNode.insertBefore(sec, pager.nextSibling); ask();
  }
  return {
    project: function (topPager, m) {
      drop(); if (btn) btn.remove();
      model = m; pager = topPager;
      if (m.inventoryHash !== key) { on=templateWorkspaceMode!=='sources'||!!prefs?.read().references; key = m.inventoryHash; page = m.page + 1 < m.pageCount ? m.page + 1 : 0; }
      page = Math.max(0, Math.min(page, m.pageCount - 1));
      btn = el('button', 'pw-ref-toggle', 'Reference thumbnails'); btn.type = 'button';
      btn.setAttribute('aria-expanded', String(on));
      btn.addEventListener('click', function () { if (attached() && canUse(model)) {setOn(!on);prefs?.patch({references:on});} });
      topPager.appendChild(btn);
      if (templateWorkspaceMode!=='sources') on=true;
      if (on) setOn(true);
    },
    attachEdge: function (desk) {
      if (!btn || !desk.contains(btn)) return;
      if (edgeButton && edgeButton.previousElementSibling !== desk) edgeButton.remove();
      if (!edgeButton || !edgeButton.isConnected) {
        edgeButton = el('button', 'pw-ref-toggle pw-ref-edge', 'Thumbnail drawer');
        edgeButton.type = 'button';
        edgeButton.setAttribute('aria-label', 'Thumbnail drawer');
        edgeButton.title = 'Show or hide the paged reference thumbnails';
        edgeButton.addEventListener('click', () => btn?.click());
        desk.after(edgeButton);
      }
      edgeButton.setAttribute('aria-expanded', String(on));
      filterControls = desk.closest('#contact')?.querySelector('.template-thumbnail-color-filter');
      if (filterControls) {
        edgeButton.after(filterControls);
        filterControls.hidden = !on;
      }
    },
    placementPage: function () {
      return on && data && !pending && ok() ? data : null;
    },
    accept: function (msg) {
      if (!msg || !ok() || !pending || msg.referenceId !== pending || !on || !sec || !sec.isConnected || !attached()) return;
      if (msg.inventoryHash !== model.inventoryHash || msg.generation !== model.generation || msg.page !== page) return;
      pending = 0;
      var c = Math.max(0, Math.min(page, msg.pageCount - 1));
      if (c !== page) { page = c; ask(); return; }
      data = last = msg; render();
    },
    clear: function () { filterControls = null; edgeButton?.remove(); edgeButton = null; drop(); forget(); if (btn) btn.remove(); btn = null; on = false; model = null; pager = null; key = null; page = 0; }
  };
}
const styles = `
.pw-ref-toggle{margin-left:6px;padding:2px 8px;font:inherit;cursor:pointer;border-radius:3px;border:1px solid var(--vscode-panel-border,#3c3c3c);background:var(--vscode-button-secondaryBackground,#3a3d41);color:var(--vscode-button-secondaryForeground,#fff)}
.pw-ref-toggle[aria-expanded="true"]{background:var(--vscode-button-background,#0e639c);color:var(--vscode-button-foreground,#fff)}
.pw-ref{display:flex;flex-direction:column;gap:6px;margin:6px 0;padding:8px;font:12px/1.4 var(--vscode-font-family,sans-serif);color:var(--vscode-foreground,#ccc);background:var(--vscode-editorWidget-background,#252526);border:1px solid var(--vscode-panel-border,#3c3c3c);border-radius:4px}
.pw-ref-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pw-ref-nav,.pw-ref-page{padding:2px 8px;font:inherit;cursor:pointer;border-radius:3px;border:1px solid var(--vscode-panel-border,#3c3c3c);background:var(--vscode-button-secondaryBackground,#3a3d41);color:var(--vscode-button-secondaryForeground,#fff)}
.pw-ref-nav:disabled{opacity:.45;cursor:default}
.pw-ref-toggle:focus-visible,.pw-ref-nav:focus-visible,.pw-ref-page:focus-visible,.pw-ref-item:focus-visible{outline:1px solid var(--vscode-focusBorder,#007fd4);outline-offset:1px}
.pw-ref-cap{opacity:.8}
.pw-ref-status{min-height:1em;font-size:11px;opacity:.75}
.pw-ref-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px;max-height:220px;overflow:auto;padding:2px;scrollbar-gutter:stable}
.pw-ref.pw-docked{scrollbar-gutter:stable}
.pw-thumb-px{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}.pw-thumb-px input{width:90px;margin:0}.pw-thumb-px-value{min-width:6ch;font-variant-numeric:tabular-nums}
/* A size above the minimum wins over every layout's own card size. */
#sections section.pw-ref.pw-ref[data-sized]>.pw-ref-grid.pw-ref-grid.pw-ref-grid{grid-template-columns:repeat(auto-fill,minmax(var(--pw-ref-size),1fr))!important;grid-auto-columns:var(--pw-ref-size)!important}
#sections section.pw-ref.pw-ref[data-sized]>.pw-ref-grid>*{width:auto!important}
#sections section.pw-ref.pw-ref[data-sized] .pw-ref-item img{height:calc(var(--pw-ref-size) - 10px)!important}
.pw-ref-card{min-width:0;display:flex;flex-direction:column;align-items:stretch}
.pw-ref-card button.pw-ref-item{position:relative;flex:1;min-height:0;padding:2px}
.pw-ref-item[data-included="false"] .pw-ref-included{display:none}
.pw-ref-card .pw-ref-included{position:absolute;right:2px;top:2px;color:white;background:#255e38;padding:0 2px}
.pw-ref-card button.pw-ref-caption{width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px;font-size:10px;text-align:left}
.pw-ref-card .pw-ref-details:popover-open{position:fixed;inset:auto;margin:0;max-width:min(280px,90vw);padding:6px 8px;background:var(--vscode-editorWidget-background,#252526);color:var(--vscode-foreground,#eee);border:1px solid var(--vscode-widget-border,#777)}
.pw-ref-item{display:flex;flex-direction:column;align-items:center;gap:3px;padding:4px;font:inherit;color:inherit;cursor:pointer;border-radius:3px;border:1px solid transparent;background:var(--vscode-list-inactiveSelectionBackground,#37373d)}
.pw-ref-item:hover{border-color:var(--vscode-focusBorder,#007fd4)}
.pw-ref-item[data-included="true"]{border-color:var(--vscode-focusBorder,#007fd4);background:var(--vscode-list-activeSelectionBackground,#04395e)}
.pw-ref-item img{width:100%;height:64px;object-fit:contain;image-rendering:pixelated;cursor:grab;background:var(--vscode-editor-background,#1e1e1e)}

@media (max-width:480px){.pw-ref-grid{grid-template-columns:repeat(auto-fill,minmax(64px,1fr));max-height:160px}}
`;
module.exports = { referenceGallery, styles };
