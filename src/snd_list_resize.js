'use strict';
function installInlineListResize(nodes, installDivider, change) {
  const DEFAULT = 185, MIN = 85, MAX = 1400, VAR = '--snd-inline-list-height';
  const strip = nodes.strip, preview = nodes.preview;

  // Inline only: connected, direct child of preview (not detached, not in Voice Cuts).
  const inline = () => !!strip && !!preview && strip.isConnected && strip.parentElement === preview;
  const resizable = () => {
    const t = document.getElementById('sndSoundListToggle');
    return inline() && !!t && t.getAttribute('aria-expanded') === 'true';
  };

  // Pointer/keyboard sizes are whole pixels. Reserve a half-step for Reset
  // so dragging through the natural-size sentinel does not snap the list shut.
  const sync = installDivider(preview, 'listInline', 'sound list',
    () => resizable() ? {
      axis: 'y', edge: 'end',
      size: Math.round(strip.getBoundingClientRect().height), // actual border-box height
      min: MIN, max: MAX, initial: DEFAULT + 0.5
    } : null,
    (size, phase) => change({ type: 'resize', id: 'strip', axis: 'height', size: size === DEFAULT + 0.5 ? DEFAULT : size === DEFAULT ? DEFAULT + 1 : size }, phase)
  );
  const dividerEl = preview.querySelector('div[data-pane-divider="listInline"]');

  return function render(state) {
    const pane = state && state.panes && state.panes.find(p => p.id === 'strip');
    const h = pane && Number.isFinite(pane.height) ? pane.height : DEFAULT;

    // Explicit nondefault heights only; 185 is the sentinel for natural CSS height.
    const want = resizable() && h !== DEFAULT ? h + 'px' : '';
    strip.toggleAttribute('data-list-sized',!!want);
    if (strip.style.getPropertyValue(VAR) !== want) {
      if (want) strip.style.setProperty(VAR, want);
      else strip.style.removeProperty(VAR);
    }

    // Separator just after strip when inline; otherwise leave it parked in
    // preview (read() returns null so sync hides it). Guarded to avoid
    // mutation loops; no removal/replacement, no absolute positioning.
    if (inline() && dividerEl && dividerEl.previousElementSibling !== strip) {
      preview.insertBefore(dividerEl, strip.nextSibling);
    }
    sync();
  };
}
module.exports={installInlineListResize};
