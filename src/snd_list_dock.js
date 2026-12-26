'use strict';
function installSoundListDock(root, nodes, redraw) {
  const strip = nodes.strip, preview = nodes.preview;
  const header = strip.querySelector('.snd-sound-bottom');
  const toggle = strip.querySelector('#sndSoundListToggle');
  const marker = document.createComment('soundsPane:home');
  preview.querySelector('.snd-transport').after(marker);

  const isVoice = () => document.body.classList.contains('voiceDrawerOpen');
  const isCol = () => !!toggle && toggle.getAttribute('aria-expanded') !== 'true';
  let voice = isVoice(), col = isCol();
  const mo = new MutationObserver(() => {
    const v = isVoice(), c = isCol();
    if (v !== voice || c !== col) { voice = v; col = c; redraw(); }
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (toggle) mo.observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] });

  // Single node is moved, never cloned -> no duplicate IDs.
  function move(el, parent, ref) {
    if (el === ref || (el.parentNode === parent && el.nextSibling === ref)) return;
    if (typeof parent.moveBefore === 'function') {
      try { parent.moveBefore(el, ref); return; } catch (e) {}
    }
    const act = el.contains(document.activeElement) ? document.activeElement : null;
    const sel = act && act.setSelectionRange ? [act.selectionStart, act.selectionEnd, act.selectionDirection] : null;
    const sc = [[el, el.scrollTop, el.scrollLeft]];
    el.querySelectorAll('*').forEach(n => { if (n.scrollTop || n.scrollLeft) sc.push([n, n.scrollTop, n.scrollLeft]); });
    parent.insertBefore(el, ref);
    sc.forEach(([n, t, l]) => { n.scrollTop = t; n.scrollLeft = l; });
    if (act) {
      act.focus({ preventScroll: true });
      if (sel) try { act.setSelectionRange(sel[0], sel[1], sel[2]); } catch (e) {}
    }
  }

  function sync(state) {
    const panes = state.panes || [];
    const sp = panes.find(p => p.id === 'strip');
    const pv = panes.find(p => p.id === 'preview');
    const collapsed = isCol();
    const dock = (sp && sp.zone && sp.zone !== 'bottom') || (pv && pv.collapsed);

    // Voice Cuts owns the strip while voiceDrawerOpen: absolutely no interference.
    if (!isVoice()) {
      if (dock) { if (strip.parentNode !== root) move(strip, root, null); }
      else if (strip.parentNode !== preview || strip.previousSibling !== marker)
        move(strip, preview, marker.nextSibling);
    }

    const atRoot = strip.parentNode === root;
    const hh = header ? header.getBoundingClientRect().height : 0;
    return { ...state, panes: panes.filter(p => p !== sp || atRoot).map(p =>
      p === sp && collapsed ? { ...p, height: Math.ceil(hh || 36) + 4 } : p) };
  }
  return sync;
}
module.exports={installSoundListDock};
