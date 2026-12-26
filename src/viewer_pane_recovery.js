'use strict';
function installPaneRecovery(root, entries, read, setCollapsed) {
  let seq = 0;
  const uid = base => { let x; do { x = base + '-' + (++seq); } while (document.getElementById(x)); return x; };
  const chev = d => '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const snapshot = node => {
    const out = [];
    for (const el of [node, ...node.querySelectorAll('*')])
      if (el.scrollTop || el.scrollLeft) out.push([el, el.scrollTop, el.scrollLeft]);
    return out;
  };

  const panes = entries.map(({ id, label, node, heading, initialFocus = null }) => {
    if (!node.id) node.id = uid('pane-' + id); // preserve any original id
    let collapse = heading.querySelector('[data-pane-collapse="' + id + '"]');
    let reopen = root.querySelector(':scope > [data-pane-reopen="' + id + '"]');
    const p = { id, node, collapse: null, reopen: null, was: undefined, focus: initialFocus, scrolls: null };

    if (!collapse) {
      collapse = document.createElement('button');
      collapse.type = 'button';
      collapse.id = uid('pane-collapse-' + id);
      collapse.dataset.paneCollapse = id;
      collapse.title = 'Collapse ' + label;
      collapse.setAttribute('aria-label', 'Collapse ' + label);
      collapse.setAttribute('aria-controls', node.id);
      collapse.innerHTML = chev('M4 6l4 4 4-4');
      const move = heading.querySelector('[data-pane-move]');
      if (move) move.after(collapse); else heading.appendChild(collapse);
      node.addEventListener('focusin', e => { if (e.target !== collapse) p.focus = e.target; });
      collapse.addEventListener('click', () => {
        if (read(id)) return;
        const hadFocus = node.contains(document.activeElement);
        p.scrolls = snapshot(node); // capture before the app hides content
        if (setCollapsed(id, true) === false) return;
        sync();
        if (hadFocus && !p.reopen.hidden &&
            (document.activeElement === document.body || node.contains(document.activeElement)))
          p.reopen.focus();
      });
    }
    if (!reopen) {
      reopen = document.createElement('button');
      reopen.type = 'button';
      reopen.id = uid('pane-reopen-' + id);
      reopen.dataset.paneReopen = id;
      reopen.style.gridArea = id;
      reopen.title = 'Expand ' + label;
      reopen.setAttribute('aria-label', 'Expand ' + label);
      reopen.setAttribute('aria-controls', node.id);
      const caption = document.createElement('span');
      caption.textContent = label;
      reopen.appendChild(caption);
      reopen.insertAdjacentHTML('beforeend', chev('M6 4l4 4-4 4'));
      root.appendChild(reopen);
      reopen.addEventListener('click', () => {
        if (!read(id)) return;
        if (setCollapsed(id, false) === false) return;
        sync(); // sync restores scroll + focus on the closed->open transition
      });
    }
    p.collapse = collapse;
    p.reopen = reopen;
    return p;
  });

  function sync() {
    for (const p of panes) {
      const closed = !!read(p.id);
      const restoreFocus = document.activeElement === p.reopen;
      p.node.toggleAttribute('data-pane-closed', closed);
      p.reopen.hidden = !closed; // only recovery buttons' hidden is touched
      p.collapse.setAttribute('aria-expanded', String(!closed));
      p.reopen.setAttribute('aria-expanded', String(!closed));
      if (closed && p.was === false) {
        if (!p.scrolls) p.scrolls = snapshot(p.node); // external collapse: best effort
        if (p.node.contains(document.activeElement)) p.reopen.focus();
      } else if (!closed && p.was === true) {
        if (p.scrolls) {
          for (const [el, t, l] of p.scrolls)
            if (el.isConnected) { el.scrollTop = t; el.scrollLeft = l; }
          p.scrolls = null;
        }
        const f = p.focus;
        const usable = f && f.isConnected && p.node.contains(f) && f.getClientRects().length > 0;
        if (restoreFocus) (usable && !f.disabled ? f : p.collapse).focus({ preventScroll: true });
      }
      p.was = closed;
    }
  }

  sync();
  return sync;
}
module.exports={installPaneRecovery};
