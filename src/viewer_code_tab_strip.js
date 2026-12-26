'use strict';
function mountTabs(vscode) {
  const nav = document.getElementById('codeTabs');
  if (!nav || nav.dataset.mounted) return;
  nav.dataset.mounted = '1';
  let epoch = -1, items = [], active = null, ctx = null, ctxTarget = null;
  const post = (action, token) => {
    if (action === 'previous' || action === 'next' || action === 'unhide' ||
        (action === 'select' && token !== active) || (action === 'hide' && token === active))
      document.dispatchEvent(new Event('viewerCodeNavigate'));
    vscode.postMessage({ type: 'viewerCodeTab', epoch, action, token });
  };
  const base = p => String(p || '').split(/[\\/]/).pop() || String(p || '');
  function owner(item) {
    const parts = item.owner.split(/[\\/]/);
    const peers = items.filter(other => other !== item && base(other.file) === base(item.file));
    for (let n = 1; n <= parts.length; n++) {
      const text = parts.slice(-n).join('/');
      if (!peers.some(other => other.owner.split(/[\\/]/).slice(-n).join('/') === text)) return text;
    }
    return item.owner + ' · ' + item.file;
  }
  const vis = () => items.filter(i => !i.hidden);
  const act = () => items.find(i => i.token === active) || null;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

function issues(it) {
  const counts=[];
  if(it.errors) counts.push(it.errors+' error'+(it.errors===1?'':'s'));
  if(it.warnings) counts.push(it.warnings+' warning'+(it.warnings===1?'':'s'));
  return counts.length?', '+counts.join(', '):'';
}
function refreshMarkers(){
  const by=Object.create(null);items.forEach(i=>by[i.token]=i);
  nav.querySelectorAll('.file-tab').forEach(b=>{
    const it=by[b.dataset.token];if(!it)return;
    const n=b.querySelector('.tab-name');
    if(n)n.textContent=base(it.file)+(it.native?' ↗':'')+(it.dirty?' •':'');
    let count=b.querySelector('.tab-diagnostics');
    if(it.errors || it.warnings){
      if(!count){count=mk('span','tab-diagnostics');b.appendChild(count);}
      count.textContent=[it.errors?'E '+it.errors:'',it.warnings?'W '+it.warnings:''].filter(Boolean).join(' ');
      count.classList.toggle('has-error',!!it.errors);
    }else count?.remove();
    b.title=(it.native?'Switch to native VS Code editor\n':'')+it.file+'\n'+it.owner+issues(it);
    b.setAttribute('aria-label',owner(it)+', '+base(it.file)+(it.native?', native editor':'')+(it.pinned?', pinned':'')+(it.dirty?', unsaved':'')+issues(it));
  });
  const a=act(),c=document.getElementById('codeTabOwner');
  if(c&&a){
    c.textContent=owner(a)+(a.hidden?' (hidden)':'')+(a.dirty?' •':'');
    c.title=a.file+'\n'+a.owner;
    c.setAttribute('aria-label',owner(a)+(a.hidden?', hidden':'')+(a.dirty?', unsaved':''));
  }
  nav.querySelectorAll('select option').forEach(o=>{
    if(o.value.indexOf('unhide|')!==0)return;
    const it=by[o.value.slice(7)];if(!it)return;
    o.textContent='Unhide: '+(it.dirty?'• ':'')+owner(it)+' — '+base(it.file)+issues(it);
  });
}
  function opts(t) {
    const o = [], a = t || act();
    if (a && !a.hidden) {
      o.push([a.pinned ? 'unpin' : 'pin', a.pinned ? 'Unpin tab' : 'Pin tab', a.token]);
      o.push(a.hidden ? ['unhide', 'Unhide tab', a.token] : ['hide', 'Hide tab', a.token]);
      o.push(['copy-path','Copy Path',a.token], ['copy-relative-path','Copy Relative Path',a.token],
        ['copy-breadcrumbs-path','Copy Breadcrumbs Path',a.token]);
      const p = vis().filter(i => i.pinned === a.pinned), k = p.findIndex(i => i.token === a.token);
      if (k > 0) o.push(['left', 'Move left', a.token]);
      if (k > -1 && k < p.length - 1) o.push(['right', 'Move right', a.token]);
      if (!a.native) o.push(['split-right','Split Native Editor Right',a.token],
        ['split-move-right','Move Native Editor to Next Group',a.token],
        ['split-move-left','Move Native Editor to Previous Group',a.token],
        ['move-new-window','Move Native Editor to New Window',a.token],
        ['copy-new-window','Copy Native Editor to New Window',a.token]);
      if (!a.native) o.push(['keep-open','Keep Open',a.token], ['close','Close Viewer',a.token],
        ['close-others','Close Other Viewers in Group',a.token],
        ['close-right','Close Viewers to Right in Group',a.token],
        ['close-saved','Close Saved Viewers in Group',a.token],
        ['close-all','Close All Visible Viewers in Group',a.token]);
    }
    items.filter(i => i.hidden).forEach(i => o.push(['unhide', 'Unhide: ' + owner(i) + ' · ' + base(i.file), i.token]));
    if (items.some(i => i.hidden)) o.push(['unhideAll', 'Unhide all', active]);
    return o;
  }
  function fill(sel, list) {
    list.forEach(([a, l, t]) => { const op = mk('option', '', l); op.value = a + '|' + (t == null ? '' : t); sel.appendChild(op); });
  }
  function run(v) { const i = v.indexOf('|'); post(v.slice(0, i), v.slice(i + 1) || null); }
  function closeCtx(refocus) {
    if (!ctx) return;
    const t = ctxTarget, old = ctx;
    ctx = null; ctxTarget = null;
    old.onblur = null;
    old.remove();
    if (refocus && t && t.isConnected) t.focus({ preventScroll: true });
  }
  function openCtx(btn) {
    closeCtx(false);
    const it = items.find(i => i.token === btn.dataset.token);
    if (!it) return;
    const s = mk('select', 'tab-ctx');
    s.setAttribute('aria-label', 'Actions for ' + owner(it) + ' · ' + base(it.file));
    const ph = mk('option', '', 'Actions…'); ph.value = ''; s.appendChild(ph);
    fill(s, opts(it));
    ctx = s; ctxTarget = btn; nav.appendChild(s);
    refreshMarkers();
    s.focus({ preventScroll: true });
    if (s.showPicker) { try { s.showPicker(); } catch (e) {} }
    s.onchange = () => { const v = s.value; closeCtx(true); if (v) run(v); };
    s.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); closeCtx(true); } };
    s.onblur = () => closeCtx(false);
  }
  let drag = null;
  function sendBefore(token,before,epoch) {
    vscode.postMessage({type:'viewerCodeTab',action:'before',token,before,epoch});
  }

function bindTab(button, item) {
  const M = 'application/x-ikemaker-viewer-tab';
  const clear = () => button.classList.remove('drop-before');
  const local = () => drag && drag.nav === nav && drag.epoch === epoch;
  const valid = e => local() && drag.token !== item.token &&
    drag.pinned === item.pinned && e.dataTransfer?.types.includes(M);
  button.draggable = true;
  button.setAttribute('aria-keyshortcuts','Alt+P Shift+ArrowLeft Shift+ArrowRight Shift+F10');
  button.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey) return;
    const k = e.key, L = vis(), i = L.findIndex(v => v.token === item.token);
    if (i < 0) return;
    if (e.altKey) {
      if (!e.shiftKey && k.toLowerCase() === 'p') {
        e.preventDefault(); e.stopPropagation();
        post(item.pinned ? 'unpin' : 'pin', item.token);
      }
      return;
    }
    if (e.shiftKey) {
      if (k !== 'ArrowLeft' && k !== 'ArrowRight') return;
      const n = L[i + (k === 'ArrowLeft' ? -1 : 1)];
      if (n && n.pinned === item.pinned) {
        e.preventDefault(); e.stopPropagation();
        post(k === 'ArrowLeft' ? 'left' : 'right', item.token);
      }
      return;
    }
    let j = k === 'ArrowLeft' ? i - 1 : k === 'ArrowRight' ? i + 1 :
      k === 'Home' ? 0 : k === 'End' ? L.length - 1 : NaN;
    if (isNaN(j)) return;
    j = Math.max(0, Math.min(L.length - 1, j));
    e.preventDefault(); e.stopPropagation();
    const t = L[j].token;
    nav.querySelector('[data-token="' + CSS.escape(t) + '"]')?.focus();
    post('select', t);
  });
  button.addEventListener('dragstart', e => {
    drag = { nonce:crypto.getRandomValues(new Uint32Array(4)).join('-'), nav, epoch, token: item.token, pinned: item.pinned };
    e.dataTransfer.setData(M, drag.nonce);
    e.dataTransfer.effectAllowed = 'move';
    e.stopPropagation();
  });
  button.addEventListener('dragover', e => {
    if (!valid(e)) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    button.classList.add('drop-before');
  });
  button.addEventListener('dragleave', clear);
  button.addEventListener('drop', e => {
    clear();
    if (!valid(e) || e.dataTransfer.getData(M) !== drag.nonce) return;
    e.preventDefault(); e.stopPropagation();
    sendBefore(drag.token, item.token, epoch);
    drag = null;
  });
  button.addEventListener('dragend', e => {
    for (const tab of nav.querySelectorAll('.drop-before')) tab.classList.remove('drop-before');
    drag = null; e.stopPropagation();
  });
}

  function installTabScroll(nav, strip) {
    const row = mk('div', 'tab-scroll');
    const arrow = (dir, label, fk) => {
      const b = mk('button');
      b.type = 'button';
      b.textContent = dir < 0 ? '◀' : '▶';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.dataset.fk = fk;
      b.addEventListener('click', () => {
        strip.scrollBy({ left: dir * Math.max(80, strip.clientWidth * 0.8), behavior: 'instant' });
        sync(); // Opposite arrow must work before the deferred scroll event.
      });
      return b;
    };
    const left = arrow(-1, 'Pan text tabs left', 'tab-scroll-left');
    const right = arrow(1, 'Pan text tabs right', 'tab-scroll-right');
    const range = mk('input');
    range.type = 'range'; range.min = '0'; range.max = '0'; range.step = '1'; range.value = '0';
    range.title = 'Scroll text tabs';
    range.setAttribute('aria-label', 'Scroll text tabs');
    range.dataset.fk = 'tab-scroll-range';
    range.addEventListener('input', () => { strip.scrollLeft = +range.value; sync(); });
    const pos = mk('span', 'tab-position');
    const visible = vis(), index = visible.findIndex(i => i.token === active);
    const hidden = items.length - visible.length;
    pos.textContent = (index < 0 ? '–' : index + 1) + ' / ' + visible.length + (hidden ? ' (+' + hidden + ' hidden)' : '');
    row.append(left, range, right, pos);
    nav.appendChild(row);

    const sync = () => {
      const max = Math.max(0, strip.scrollWidth - strip.clientWidth);
      if (!max && row.contains(document.activeElement)) {
        const fallback = strip.querySelector('[aria-current]') || nav.querySelector('.tab-actions');
        fallback?.focus({preventScroll:true});
      }
      row.hidden = max <= 0;
      range.max = String(max);
      const sl = Math.max(0, Math.min(max, strip.scrollLeft));
      range.value = String(Math.round(sl));
      range.setAttribute('aria-description', range.value + ' px of ' + max + ' px');
      left.disabled = max <= 0 || sl <= 0;
      right.disabled = max <= 0 || sl >= max - 1;
    };

    let lastWidth = strip.clientWidth;
    const ro = new ResizeObserver(() => {
      const width = strip.clientWidth;
      const selected = strip.querySelector('[aria-current]');
      if (selected && width > 0 && width < lastWidth) {
        const start = selected.offsetLeft;
        const end = start + selected.offsetWidth;
        const viewLeft = strip.scrollLeft;
        // Preserve a deliberate scroll away from the current file.
        const wasFullyVisible = start >= viewLeft - 1 && end <= viewLeft + lastWidth + 1;
        if (wasFullyVisible && end > viewLeft + width) {
          strip.scrollLeft = Math.min(start, end - width);
        }
      }
      if (width > 0) lastWidth = width;
      sync();
    });
    ro.observe(strip);
    for (const tab of strip.children) ro.observe(tab);
    strip.addEventListener('scroll', sync, { passive: true });
    sync();

    return () => {
      ro.disconnect();
      strip.removeEventListener('scroll', sync);
      row.remove();
    };
  }
  let disposeScroll;
  function render() {
    drag = null;
    const ae = document.activeElement;
    const fk = nav.contains(ae) ? (ctxTarget || ae).dataset.fk : null;
    closeCtx(false);
    disposeScroll?.();
    nav.textContent = '';
    nav.hidden = !items.length;
    if (!items.length) return;
    const arrow = (glyph, label, action, key) => {
      const b = mk('button', 'tab-arrow', glyph);
      b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.dataset.fk = key;
      b.disabled = vis().length < (act()?.hidden ? 1 : 2); b.onclick = () => post(action, active);
      return b;
    };
    const strip = mk('div', 'file-strip');
    vis().forEach(i => {
      const b = mk('button', 'file-tab');
      b.type = 'button'; b.dataset.token = i.token; b.dataset.fk = 'tab:' + i.token;
      b.title = i.file + '\n' + i.owner;
      b.appendChild(mk('span', 'tab-owner', owner(i)));
      b.appendChild(mk('span', 'tab-name', base(i.file)));
      if (i.pinned) b.appendChild(mk('span', 'tab-pin', 'Pinned'));
      if (i.token === active) b.setAttribute('aria-current', 'true');
      b.onclick = () => post('select', i.token);
      bindTab(b,i);
      strip.appendChild(b);
    });
    const sel = mk('select', 'tab-actions');
    sel.dataset.fk = 'actions'; sel.setAttribute('aria-label', 'Tab actions');
    const ph = mk('option', '', 'Tab actions…'); ph.value = ''; sel.appendChild(ph);
    fill(sel, opts());
    sel.onchange = () => { if (sel.value) { run(sel.value); sel.value = ''; } };
    const add = mk('button', 'tab-arrow', '+');
    add.type = 'button'; add.dataset.fk = 'connected';
    add.title = 'Open connected code file…'; add.setAttribute('aria-label', add.title);
    add.onclick = () => {
      document.dispatchEvent(new Event('viewerCodeNavigate'));
      vscode.postMessage({type:'viewerCodeConnected'});
    };
    nav.append(add, arrow('‹', 'Previous tab', 'previous', 'prev'), arrow('›', 'Next tab', 'next', 'next'), strip, sel);
    refreshMarkers();
    const selected = strip.querySelector('[aria-current]');
    if (selected) strip.scrollLeft = Math.max(0, selected.offsetLeft - (strip.clientWidth - selected.offsetWidth)/2);
    disposeScroll = installTabScroll(nav, strip);
    if (fk && nav.contains(ae) === false) {
      for (const el of nav.querySelectorAll('[data-fk]')) {
        if (el.dataset.fk === fk && !el.disabled && !el.closest('[hidden]')) { el.focus({ preventScroll: true }); el.scrollIntoView({block:'nearest',inline:'nearest'}); return; }
      }
      sel.focus({preventScroll:true});
    }
  }
  nav.addEventListener('contextmenu', e => {
    const b = e.target.closest('.file-tab');
    if (b) { e.preventDefault(); openCtx(b); }
  });
  nav.addEventListener('keydown', e => {
    if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
      const b = e.target.closest('.file-tab');
      if (b) { e.preventDefault(); openCtx(b); }
    }
  });
  window.addEventListener('message', e => {
    const d = e.data;
    if (d?.type === 'viewerCodeTabDiagnostics' && d.epoch === epoch) {
      const changes = new Map(d.updates.map(v=>[v.token,v]));
      for(const item of items) {
        const update=changes.get(item.token);
        if(update){item.errors=update.errors;item.warnings=update.warnings;}
      }
      refreshMarkers();
      return;
    }
    if (d?.type === 'viewerCodeTabDirty' && d.epoch === epoch) {
      const item = items.find(i => i.token === d.token);
      if (item) { item.dirty = d.dirty; refreshMarkers(); }
      return;
    }
    if (d?.type === 'viewerCodeTabs' && d.epoch === epoch && d.active === active) {
      items = d.items;
      refreshMarkers();
      return;
    }
    if (!d || d.type !== 'viewerCodeTabs' || typeof d.epoch !== 'number' || d.epoch <= epoch) return;
    epoch = d.epoch; active = d.active;
    items = Array.isArray(d.items) ? d.items : [];
    render();
  });
  render();
}
module.exports = {style: `
#codeTabOwner{max-width:100%;white-space:normal;overflow-wrap:anywhere}
#codeTabs[hidden]{display:none}
#codeTabs .tab-scroll:not([hidden]){display:flex;flex:0 0 100%;min-width:0;align-items:center;gap:4px}
#codeTabs .tab-scroll input{flex:1;min-width:0;margin:0;accent-color:var(--vscode-focusBorder)}
#codeTabs .tab-position{font-size:11px;color:var(--vscode-descriptionForeground)}
#codeTabs{position:relative;display:flex;flex-wrap:wrap;flex:none;align-items:center;gap:2px;padding:2px 4px;min-width:0;border-block-end:1px solid var(--vscode-panel-border)}
#codeTabs .file-strip{position:relative;display:flex;flex:1;min-width:0;overflow-x:auto;scrollbar-width:thin}
#codeTabs button,#codeTabs select{font:inherit;line-height:19px;min-height:23px;flex:none}
#codeTabs .file-tab{display:flex;align-items:center;gap:6px;background:var(--vscode-tab-inactiveBackground);color:var(--vscode-tab-inactiveForeground);border-bottom:2px solid transparent;white-space:nowrap}
#codeTabs .file-tab[aria-current]{background:var(--vscode-tab-activeBackground);color:var(--vscode-tab-activeForeground);border-bottom-color:var(--vscode-focusBorder)}
#codeTabs .file-tab.drop-before{border-inline-start:3px solid var(--vscode-focusBorder,Highlight)}
#codeTabs .tab-diagnostics{color:var(--vscode-list-warningForeground,inherit);font-size:11px}
#codeTabs .tab-diagnostics.has-error{color:var(--vscode-list-errorForeground,inherit)}
#codeTabs .file-tab:hover{background:var(--vscode-list-hoverBackground)}
#codeTabs .tab-owner,#codeTabs .tab-pin{font-size:11px;color:var(--vscode-descriptionForeground)}
#codeTabs :focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-2px}
#codeTabs select{max-width:min(128px,32vw);color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border))}
#codeTabs .tab-ctx{position:absolute;right:4px;z-index:3}
`, html: '<nav id="codeTabs" hidden aria-label="Open code files"></nav>', script: () => '(' + mountTabs.toString() + ')(vscode);'};
