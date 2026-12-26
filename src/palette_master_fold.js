'use strict';
const styles = `#sections#sections .palette-desk>.layout-master-dock{overflow:auto;overscroll-behavior:auto}
#sections#sections .palette-desk>.layout-master-dock>h4{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:6px;margin:0;padding:4px 6px;background:var(--vscode-editorWidget-background,var(--vscode-editor-background));border-bottom:1px solid var(--vscode-widget-border,transparent)}
#sections#sections .palette-desk>.layout-master-dock[data-pw-folded]>:not(h4){display:none!important}
#sections#sections .palette-desk>*>[data-pane-swap]{cursor:grab;touch-action:none;user-select:none}
#sections#sections .palette-desk>[data-pane-target=swap]{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px;background:var(--vscode-list-dropBackground,rgba(127,127,127,.3))}
#sections#sections .palette-desk>.layout-master-dock>h4 .pw-master-fold{margin-left:auto;display:inline-flex;align-items:center;gap:4px;padding:0 6px;font-size:11px;line-height:18px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:1px solid var(--vscode-button-border,transparent);border-radius:2px;cursor:pointer}
#sections#sections .palette-desk>.layout-master-dock>h4 .pw-master-fold:hover{background:var(--vscode-button-hoverBackground)}
#sections#sections .palette-desk>.layout-master-dock>h4 .pw-master-fold:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}
#sections#sections .palette-desk>.layout-master-dock>h4 .pw-master-fold .chev{font-size:9px;transition:transform .12s ease}
#sections#sections .palette-desk>.layout-master-dock>h4 .pw-master-fold[aria-expanded="false"] .chev{transform:rotate(-90deg)}`;
function masterFold(doc, bridge) {
  const DOCK = '.palette-desk>.layout-master-dock', MARK = 'data-pw-master-fold', FOLD = 'data-pw-folded';
  let dock = null, btn = null, applied = null, top = 0;
  const read = () => { try { return bridge.getState()?.pwMasterFold === true; } catch { return false; } };
  const write = v => { try { bridge.setState({ ...(bridge.getState() || {}), pwMasterFold: !!v }); } catch {} };
  const strip = () => { btn?.remove(); btn = null; dock?.removeAttribute(FOLD); dock = null; applied = null; top = 0; };
  const apply = () => {
    const want = read();
    if (applied === false && want) top = dock.scrollTop;
    dock.toggleAttribute(FOLD, want);
    if (applied === true && !want) dock.scrollTop = top;
    applied = want;
    const label = want ? 'Expand master candidate' : 'Collapse master candidate';
    btn.title = label; btn.setAttribute('aria-expanded', String(!want)); btn.setAttribute('aria-label', label);
  };
  const make = () => {
    btn = doc.createElement('button');
    btn.type = 'button'; btn.className = 'pw-master-fold'; btn.setAttribute(MARK, '');
    const chev = doc.createElement('span');
    chev.className = 'chev'; chev.textContent = '▾'; chev.setAttribute('aria-hidden', 'true');
    btn.append(chev);
    btn.addEventListener('click', () => { write(!read()); apply(); });
    return btn;
  };
  const project = active => {
    const d = active ? doc.querySelector(DOCK) : null;
    const h4 = d?.querySelector(':scope>h4');
    if (!h4) return strip();
    if (d !== dock) { strip(); dock = d; }
    const dupes = h4.querySelectorAll(`button[${MARK}]`);
    dupes.forEach((b, i) => { if (i) b.remove(); });
    btn = dupes[0] || make();
    if (!btn.parentNode) h4.append(btn);
    apply();
  };
  return { project, reset() { write(false); if(dock && btn)apply(); } };
}

function masterPosition(doc, bridge, installMove, showZones, reset, sync, makeBtn) {
  var desk = null;
  var btn = null;

  function read() {
    if (!desk || !desk.isConnected) return { panes: [] };
    var below = !!bridge.getState()?.pwMasterBelow;
    return {
      panes: [{ id: 'pwMaster', zone: below ? 'bottom' : 'top' }],
      relative: { pwMaster: 'Scratch' }
    };
  }

  function commit(move) {
    if (!move || move.id !== 'pwMaster' || !desk || !['top','bottom'].includes(move.zone)) return;
    bridge.setState({ ...bridge.getState(), pwMasterBelow: move.zone === 'bottom' });
    sync();
  }

  function clear() {
    var state = { ...bridge.getState() };
    delete state.pwMasterBelow;
    bridge.setState(state);
  }

  // Direct header swap: the Master candidate and Sprite & Palette Editor headers are each other's only target.
  const PEER = { pwMaster: 'palMain', palMain: 'pwMaster' };
  const HEADER = { pwMaster: ':scope > .layout-master-dock > h4', palMain: ':scope > details[data-section="live-edit"] > summary' };
  function header(id) {
    const node = desk && desk.isConnected ? desk.querySelector(HEADER[id]) : null;
    return node && node.getClientRects().length ? node : null;
  }
  const PANE = { pwMaster: ':scope > .layout-master-dock', palMain: ':scope > details[data-section="live-edit"]' };
  function pane(id) { return header(id) ? desk.querySelector(PANE[id]) : null; }
  const swap = {
    handle(target) {
      if (!header('pwMaster') || !header('palMain')) return null;
      for (const id of Object.keys(PEER)) {
        const node = header(id);
        if (!node.contains(target)) continue;
        const control = target.closest('button,input,select,textarea,a,label,[role=button],[contenteditable]');
        if (!control || !node.contains(control)) return { id, el: node };
        return control.getAttribute('data-pane-move') === id ? { id, el: control } : null;
      }
      return null;
    },
    over(x, y, id) {
      const peer = pane(PEER[id]), hit = doc.elementFromPoint(x, y);
      return peer && hit && peer.contains(hit) ? peer : null;
    },
    commit() {
      bridge.setState({ ...bridge.getState(), pwMasterBelow: !bridge.getState()?.pwMasterBelow });
      sync();
    }
  };

  function project(next) {
    if (desk) desk.querySelectorAll('[data-pane-swap]').forEach(node => node.removeAttribute('data-pane-swap'));
    if (desk && desk !== next) desk.removeAttribute('data-master-below');
    desk = next || null;
    if (!desk) {
      if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
      return;
    }
    var h4 = desk.querySelector('.layout-master-dock > h4');
    if (h4) {
      if (!btn) {
        btn = makeBtn();
        btn.type = 'button';
        btn.setAttribute('data-pane-move', 'pwMaster');
        btn.title = 'Move master candidate';
        btn.setAttribute('aria-label',btn.title);
        btn.style.touchAction = 'none';
      }
      var fold = h4.querySelector('[data-fold], button:not([data-pane-move="pwMaster"])');
      if (fold) {
        if (btn.nextSibling !== fold) h4.insertBefore(btn, fold);
      } else if (btn.parentNode !== h4) {
        h4.appendChild(btn);
      }
    }
    for (const id of Object.keys(PEER)) header(id)?.setAttribute('data-pane-swap', id);
    if (bridge.getState()?.pwMasterBelow) desk.setAttribute('data-master-below', '');
    else desk.removeAttribute('data-master-below');
  }

  installMove(doc.body, read, commit, () => showZones(['top', 'bottom']), reset, null, ['top', 'bottom'], swap);

  return { project: project, reset: clear };
}

module.exports = { masterFold, masterPosition, styles };
