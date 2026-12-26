'use strict';

// Standalone Text Editor only: View > Left panel / Right panel as checked rows over the panes that already exist.
// Each row means the pane on that side: Outline / Files (#codeOutline) left and Reference (#codeReference) right, or the
// other way round while the live page has them swapped (viewer_code_pane_swap). The hidden owners only report each pane's own state and forward to the header's existing toggle
// buttons, so the real handler runs (saved pane preference, narrow-width exclusivity, focus handling). Nothing here
// touches the draft, its buffer, Save/Auto Save, staged Apply or the attached native toolbar.
function mount(doc) {
  const win = doc.defaultView, body = doc.body;
  const note = () => doc.dispatchEvent(new win.CustomEvent('ikemaker-toolbar-state-changed'));
  const layout = doc.querySelector('.code-panes');
  const tools = [['codeOutline', 'codeOutlineToggle'], ['codeReference', 'codeReferenceToggle']]
    .map(([pane, toggle]) => ({ panel: doc.getElementById(pane), control: doc.getElementById(toggle) }));
  if (tools.some(tool => !tool.panel || !tool.control)) return;
  const own = (id, name, side) => {
    const at = () => tools[layout?.hasAttribute('data-panes-swapped') ? 1 - side : side];
    const button = doc.createElement('button');
    button.type = 'button';
    button.id = id;
    button.hidden = true;
    button.textContent = name;
    const shown = () => !at().panel.hidden;
    const reason = () => { const { control } = at(); return (body.inert === true || control.disabled || control.closest('[inert]') ? 'The pane is not available now.' : ''); };
    const sync = () => {
      const open = shown(), blocked = reason();
      button.disabled = !!blocked;
      button.setAttribute('aria-pressed', String(open));
      button.title = blocked || name + (open ? ' is shown. Choose to hide it.' : ' is hidden. Choose to show it.');
    };
    button.ikemakerToolbarSync = sync;
    button.ikemakerToolbarUnavailable = reason;
    // The real header toggle runs (saved preference, narrow exclusivity, focus into a newly shown pane). A menu click leaves
    // focus on the closing menu, so when nothing usable holds it the working surface (the draft) or the toggle takes it.
    button.onclick = () => {
      if (reason()) return;
      const { control } = at();
      control.click(); sync(); note();
      win.setTimeout(() => {
        const now = doc.activeElement;
        if (now && now !== body && now.getClientRects().length && !now.closest('details.viewer-dropdown')) return;
        const editor = doc.getElementById('draftText'), area = doc.getElementById('draftEditor');
        (editor && area && !area.hidden && editor.getClientRects().length ? editor : control).focus({ preventScroll: true });
      }, 0);
    };
    body.append(button);
    sync();
    const watch = new win.MutationObserver(() => { sync(); note(); });
    for (const { panel, control } of tools) {
      watch.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
      watch.observe(control, { attributes: true, attributeFilter: ['aria-expanded', 'disabled'] });
    }
    if (layout) watch.observe(layout, { attributes: true, attributeFilter: ['data-panes-swapped'] });
  };
  own('codeLeftPanelState', 'Left panel', 0);
  own('codeRightPanelState', 'Right panel', 1);
}

function clientScript() { return '(' + mount.toString() + ')(document);'; }

module.exports = { mount, clientScript };
