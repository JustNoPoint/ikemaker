'use strict';

/*
 * Keyboard-driven sprite placement for .pw-template-desk.
 *
 * keyboardPlacement(doc, read, place) is fully self-contained (safe to
 * serialize via Function.prototype.toString): every helper and the stylesheet
 * live inside the function body. It returns project(desk), which is
 * idempotent across redraws — one delegated keydown listener per desk, one
 * "Place…" button per nav, one dialog at a time.
 *
 * Contract:
 *   read(desk) -> null when stale/busy, else
 *     { token:string, width:number, height:number, items:[{id,label}] }
 *     (eligible, unplaced, visible primary+ref IDs, deduped).
 *   place(id, x, y) -> commits through the existing reviewed session queue.
 *
 * No source writes happen here; place() is the only commit path.
 */

const styles = `
dialog.pw-kbd-place{box-sizing:border-box;width:526px;height:auto;overflow:auto;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);margin:auto;padding:16px;border:1px solid var(--vscode-widget-border,var(--vscode-editorWidget-border,#454545));border-radius:6px;background:var(--vscode-editorWidget-background,var(--vscode-editor-background,#1e1e1e));color:var(--vscode-editor-foreground,#ccc);font-family:var(--vscode-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);font-size:var(--vscode-font-size,13px);line-height:1.4;}
@media(max-width:520px){dialog.pw-kbd-place .pw-kbd-place-fields{grid-template-columns:1fr 1fr} .pw-kbd-place-field:first-child{grid-column:1/-1}}
dialog.pw-kbd-place::backdrop{background:rgba(0,0,0,.45);}
dialog.pw-kbd-place *{box-sizing:border-box;}
.pw-kbd-place-form{display:flex;flex-direction:column;gap:12px;margin:0;}
.pw-kbd-place-title{margin:0;font-size:14px;font-weight:600;}
.pw-kbd-place-hint{margin:0;color:var(--vscode-descriptionForeground,#9d9d9d);font-size:12px;}
.pw-kbd-place-fields{display:grid;grid-template-columns:minmax(0,1fr) minmax(76px,90px) minmax(76px,90px);gap:12px;align-items:end;}
.pw-kbd-place-field{display:flex;flex-direction:column;gap:4px;min-width:0;}
.pw-kbd-place-field label{font-size:12px;color:var(--vscode-descriptionForeground,#9d9d9d);}
.pw-kbd-place select,.pw-kbd-place input{width:100%;padding:4px 6px;border:1px solid var(--vscode-input-border,transparent);border-radius:3px;background:var(--vscode-input-background,#3c3c3c);color:var(--vscode-input-foreground,#ccc);font:inherit;}
.pw-kbd-place select:disabled,.pw-kbd-place input:disabled,.pw-kbd-place button:disabled{opacity:.55;cursor:default;}
.pw-kbd-place select:focus-visible,.pw-kbd-place input:focus-visible,.pw-kbd-place button:focus-visible,.pw-kbd-place-btn:focus-visible{outline:1px solid var(--vscode-focusBorder,#007fd4);outline-offset:1px;}
.pw-kbd-place-msg{min-height:2.8em;margin:0;padding:8px;border-radius:4px;background:var(--vscode-textBlockQuote-background,rgba(127,127,127,.1));white-space:pre-wrap;}
.pw-kbd-place-msg.is-error{color:var(--vscode-errorForeground,#f48771);background:var(--vscode-inputValidation-errorBackground,rgba(244,135,113,.12));border:1px solid var(--vscode-inputValidation-errorBorder,#be1100);}
.pw-kbd-place-actions{margin-top:auto;display:flex;justify-content:flex-end;gap:8px;}
.pw-kbd-place button{padding:4px 12px;border:1px solid var(--vscode-button-border,transparent);border-radius:3px;font:inherit;cursor:pointer;}
.pw-kbd-place button[type=submit]{background:var(--vscode-button-background,#0e639c);color:var(--vscode-button-foreground,#fff);}
.pw-kbd-place button[type=submit]:hover:not(:disabled){background:var(--vscode-button-hoverBackground,#1177bb);}
.pw-kbd-place button.pw-kbd-place-cancel{background:var(--vscode-button-secondaryBackground,#3a3d41);color:var(--vscode-button-secondaryForeground,#fff);}
.pw-kbd-place button.pw-kbd-place-cancel:hover{background:var(--vscode-button-secondaryHoverBackground,#45494e);}
.pw-kbd-place-btn{margin-inline-start:8px;padding:1px 8px;border:1px solid var(--vscode-button-border,transparent);border-radius:3px;background:var(--vscode-button-secondaryBackground,#3a3d41);color:var(--vscode-button-secondaryForeground,#fff);font:inherit;font-size:11px;line-height:1.6;cursor:pointer;vertical-align:middle;}
.pw-kbd-place-btn:hover{background:var(--vscode-button-secondaryHoverBackground,#45494e);}
`;

function keyboardPlacement(doc, read, place) {
  'use strict';

  const states = new WeakMap();

  function make(tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* Normalize + defensively dedupe a read() result. */
  function snapshot(desk) {
    const raw = read(desk);
    if (!raw || typeof raw !== 'object' || typeof raw.token !== 'string' ||
        !Number.isFinite(raw.width) || !Number.isFinite(raw.height) ||
        !Array.isArray(raw.items)) return null;
    const ids = new Set();
    const items = [];
    for (let i = 0; i < raw.items.length; i++) {
      const it = raw.items[i];
      if (!it || typeof it.id !== 'string' || it.id === '' || ids.has(it.id)) continue;
      ids.add(it.id);
      items.push({ id: it.id, label: (typeof it.label === 'string' && it.label) ? it.label : it.id });
    }
    return { token: raw.token, width: Math.floor(raw.width), height: Math.floor(raw.height), items, ids };
  }

  function openDialog(desk, state, preselectId, opener) {
    /* One initiation only: per-desk flag plus a document-wide guard. */
    if (state.active || doc.querySelector('dialog.pw-kbd-place')) return;

    const snap = snapshot(desk);
    const uid = 'pw-kbd-place-' + Math.random().toString(36).slice(2);

    const dlg = make('dialog', 'pw-kbd-place');
    dlg.setAttribute('aria-labelledby', uid + '-title');

    const form = make('form', 'pw-kbd-place-form');
    form.noValidate = true; // manual validation so messages stay legible

    const title = make('h2', 'pw-kbd-place-title', 'Place sprite on template');
    title.id = uid + '-title';
    const hint = make('p', 'pw-kbd-place-hint',
      'Press Alt+Enter on a thumbnail to select it here.');

    const fields = make('div', 'pw-kbd-place-fields');

    const fImg = make('div', 'pw-kbd-place-field');
    const lImg = make('label', null, 'Image');
    const sel = doc.createElement('select');
    sel.id = uid + '-img'; sel.required = true; lImg.htmlFor = sel.id;
    fImg.append(lImg, sel);

    const fX = make('div', 'pw-kbd-place-field');
    const lX = make('label', null, 'X');
    const xIn = doc.createElement('input');
    xIn.type = 'number'; xIn.min = '0'; xIn.step = '1'; xIn.required = true;
    xIn.value = '0'; xIn.inputMode = 'numeric';
    xIn.id = uid + '-x'; lX.htmlFor = xIn.id;
    fX.append(lX, xIn);

    const fY = make('div', 'pw-kbd-place-field');
    const lY = make('label', null, 'Y');
    const yIn = doc.createElement('input');
    yIn.type = 'number'; yIn.min = '0'; yIn.step = '1'; yIn.required = true;
    yIn.value = '0'; yIn.inputMode = 'numeric';
    yIn.id = uid + '-y'; lY.htmlFor = yIn.id;
    fY.append(lY, yIn);

    fields.append(fImg, fX, fY);

    const msg = make('p', 'pw-kbd-place-msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');

    const actions = make('div', 'pw-kbd-place-actions');
    const cancelBtn = make('button', 'pw-kbd-place-cancel', 'Cancel');
    cancelBtn.type = 'button';
    const placeBtn = make('button', null, 'Place');
    placeBtn.type = 'submit';
    actions.append(cancelBtn, placeBtn);

    form.append(title, hint, fields, msg, actions);
    dlg.appendChild(form);

    const maxX = snap ? Math.max(0, snap.width - 1) : 0;
    const maxY = snap ? Math.max(0, snap.height - 1) : 0;
    const initialToken = snap ? snap.token : null;
    const initialIds = snap ? snap.ids : new Set();
    const usable = !!(snap && snap.width > 0 && snap.height > 0 && snap.items.length > 0);
    let blocked = false;

    function setMsg(text, isError) {
      msg.textContent = text;
      msg.classList.toggle('is-error', !!isError);
    }
    function lock() {
      sel.disabled = true; xIn.disabled = true; yIn.disabled = true; placeBtn.disabled = true;
    }

    if (snap) {
      for (let i = 0; i < snap.items.length; i++) {
        const o = doc.createElement('option');
        o.value = snap.items[i].id;          // stable ID is the value
        o.textContent = snap.items[i].label; // friendly label is the text
        o.title = snap.items[i].id;
        sel.appendChild(o);
      }
      xIn.max = String(maxX); yIn.max = String(maxY);
      lX.textContent = 'X (0\u2013' + maxX + ')';
      lY.textContent = 'Y (0\u2013' + maxY + ')';
    }

    if (!snap) {
      setMsg('Placement data is busy or stale right now. Nothing was placed \u2014 close this dialog and try again.', true);
      lock();
    } else if (!usable) {
      setMsg('No eligible unplaced images on the currently visible primary and reference pages.', true);
      lock();
    } else if (preselectId != null && !initialIds.has(preselectId)) {
      /* Never fall through to a different ID. */
      setMsg('This sprite is already placed or unavailable on the current pages.', true);
      sel.selectedIndex = -1;
      blocked = true;
      lock();
    } else {
      sel.value = preselectId != null ? preselectId : snap.items[0].id;
      setMsg('Enter the top-left position on the template in pixels.');
    }

    let submitting = false;
    let closed = false;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (submitting || closed || blocked || !usable) return;

      const id = sel.value;
      const x = Number(xIn.value);
      const y = Number(yIn.value);

      if (!id || !initialIds.has(id)) { setMsg('Choose an eligible image first.', true); sel.focus(); return; }
      if (xIn.value === '' || !Number.isInteger(x) || x < 0 || x > maxX) {
        setMsg('X must be an integer between 0 and ' + maxX + '.', true); xIn.focus(); return;
      }
      if (yIn.value === '' || !Number.isInteger(y) || y < 0 || y > maxY) {
        setMsg('Y must be an integer between 0 and ' + maxY + '.', true); yIn.focus(); return;
      }

      /* Fresh read immediately before commit: exact token + membership in
       * both the initial and current snapshots, or explain and never post. */
      const fresh = snapshot(desk);
      if (!fresh || fresh.token !== initialToken) {
        setMsg('The view changed since this dialog opened. Nothing was placed \u2014 close and reopen to retry.', true);
        placeBtn.disabled = true; return;
      }
      if (!initialIds.has(id) || !fresh.ids.has(id)) {
        setMsg('That image is no longer eligible (already placed or hidden). Nothing was placed.', true);
        placeBtn.disabled = true; return;
      }
      if (x > fresh.width - 1 || y > fresh.height - 1) {
        setMsg('The template bounds changed. Nothing was placed \u2014 close and reopen to retry.', true);
        placeBtn.disabled = true; return;
      }

      submitting = true;
      placeBtn.disabled = true;
      setMsg('Placing\u2026');
      try {
        place(id, x, y); // existing reviewed session queue; only commit path
      } catch (err) {
        submitting = false;
        placeBtn.disabled = false;
        setMsg('Placement failed: ' + (err && err.message ? err.message : String(err)), true);
        return;
      }
      dlg.close('place');
    });

    cancelBtn.addEventListener('click', function () { dlg.close('cancel'); });

    /* Explicit focus trap (in addition to native modal inertness). */
    dlg.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      const nodes = dlg.querySelectorAll('select,input,button,[href],[tabindex]');
      const f = [];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n.disabled && n.tabIndex !== -1) f.push(n);
      }
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], a = doc.activeElement;
      if (e.shiftKey && (a === first || a === dlg)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    });

    /* Escape fires native cancel -> close; Cancel button closes too.
     * Either way: restore focus, remove the dialog, release initiation. */
    function finish() {
      if (closed) return;
      closed = true;
      state.active = null;
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
      const t = (opener && opener.isConnected) ? opener : desk.querySelector('button.pw-kbd-place-btn');
      if (t && typeof t.focus === 'function') {
        try { t.focus({ preventScroll: true }); } catch (_) { try { t.focus(); } catch (__) { /* noop */ } }
      }
    }
    dlg.addEventListener('close', finish);

    desk.appendChild(dlg);
    state.active = dlg;
    try {
      dlg.showModal();
    } catch (err) {
      finish();
      return;
    }
    if (!sel.disabled) sel.focus(); else cancelBtn.focus();
  }

  return function project(desk) {
    if (!desk || desk.nodeType !== 1) return;


    let state = states.get(desk);
    if (!state) { state = { active: null, wired: false }; states.set(desk, state); }

    /* Delegated Alt+Enter: exactly one listener per desk, survives redraws.
     * Plain Enter (preview/selection) is never touched. */
    if (!state.wired) {
      state.wired = true;
      desk.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
            e.repeat || e.defaultPrevented || e.isComposing) return;
        const t = e.target;
        if (!t || t.nodeType !== 1 || typeof t.closest !== 'function') return;

        let id = null;
        const art = t.closest('.contact article[data-image-id]');
        if (art && desk.contains(art)) id = art.getAttribute('data-image-id');
        if (id == null || id === '') {
          const ref = t.closest('button[data-ref-image]');
          if (ref && desk.contains(ref)) id = ref.getAttribute('data-ref-image');
        }
        if (id == null || id === '') return; // no guesswork, no fallthrough

        e.preventDefault();
        e.stopPropagation();
        openDialog(desk, state, id, t);
      });
    }

    /* Compact accessible trigger; re-added only if a redraw removed it. */
    const nav = desk.querySelector('nav.contact-pager-above');
    if (nav && !nav.querySelector('button.pw-kbd-place-btn')) {
      const btn = make('button', 'pw-kbd-place-btn', 'Place\u2026');
      btn.type = 'button';
      btn.title = 'Place a sprite on the template (Alt+Enter on a thumbnail)';
      btn.setAttribute('aria-keyshortcuts', 'Alt+Enter');
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.addEventListener('click', function () { openDialog(desk, state, null, btn); });
      nav.appendChild(btn);
    }
  };
}

module.exports = { keyboardPlacement, styles };
