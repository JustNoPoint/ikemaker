'use strict';
function installStripDock(root, strip, preview, redraw) {
  const doc = strip.ownerDocument;
  const home = doc.createComment('strip-home');
  strip.parentNode.insertBefore(home, strip);
  const expanded = () => {
    const t = strip.querySelector('#sffStripToggle');
    return !t || t.getAttribute('aria-expanded') !== 'false';
  };
  let last = expanded();
  new MutationObserver(ms => {
    if (!ms.some(m => m.target.id === 'sffStripToggle')) return;
    const e = expanded();
    if (e !== last) { last = e; if (redraw) redraw(); }
  }).observe(strip, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
  function sync(detached, height) {
    detached = !!detached;
    const size = expanded() ? Math.min(420, Math.max(90, +height || 0)) : 28;
    const flag = String(detached);
    if (root.getAttribute('data-strip-detached') !== flag) root.setAttribute('data-strip-detached', flag);
    const px = size + 'px';
    if (root.style.getPropertyValue('--strip-size') !== px) root.style.setProperty('--strip-size', px);
    if (!detached && !home.parentNode) preview.appendChild(home);
    const parent = detached ? root : preview;
    const ref = detached ? null : home.nextSibling;
    if (strip.parentNode === parent && (detached || strip.previousSibling === home)) return;
    const active = doc.activeElement;
    const focused = strip.contains(active) ? active : null;
    const saved = [];
    for (const el of [strip, ...strip.querySelectorAll('*')]) {
      if (el.scrollTop || el.scrollLeft) saved.push(el, el.scrollTop, el.scrollLeft);
    }
    if (typeof parent.moveBefore === 'function') parent.moveBefore(strip, ref);
    else parent.insertBefore(strip, ref);
    for (let i = 0; i < saved.length; i += 3) {
      saved[i].scrollTop = saved[i + 1];
      saved[i].scrollLeft = saved[i + 2];
    }
    if (focused && focused.isConnected && doc.activeElement !== focused) focused.focus({ preventScroll: true });
  }
  sync.expanded = expanded;
  return sync;
}
module.exports={installStripDock};
