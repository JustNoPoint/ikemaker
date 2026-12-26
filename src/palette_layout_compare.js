'use strict';

const styles = `
#sections#sections [data-body=topology-layout]:has(>.layout-compare[data-pane-id=pwMap]){
  grid-template-columns:minmax(0,1fr)!important;
  position:relative;row-gap:8px;
  &>*{grid-column:1!important;grid-row:auto!important}
  &>.layout-compare{min-width:0;align-self:start;box-sizing:border-box;margin:0;height:var(--map-height,auto);overflow:auto}
  &>[data-pane-divider=pwMapSplit]{grid-area:auto!important;z-index:4;box-sizing:border-box;cursor:col-resize}
  &>[data-pane-divider=pwMapSplit][data-axis=y]{cursor:row-resize}
  &>[data-pane-divider=pwMapSplit]:is(:hover,:focus-visible){background:var(--vscode-focusBorder,Highlight);outline:1px solid var(--vscode-focusBorder,Highlight)}
  &>[data-pane-divider=pwMapSplit][hidden]{display:none!important}
  &>.layout-compare>h4{display:flex;align-items:center;gap:4px;margin:0;flex-wrap:wrap}
  & .pw-map-grip{margin-inline-start:auto;cursor:grab;touch-action:none}
  &>.layout-compare:is([data-pane-zone=top],[data-pane-zone=left],[data-pane-folded]){order:-1!important}
  &>.layout-compare[data-pane-folded]>*:not(h4){display:none!important}
  &:not(.pw-map-narrow):has(>.layout-compare:is([data-pane-zone=left],[data-pane-zone=right]):not([data-pane-folded])){
    grid-template-columns:minmax(0,1fr) var(--map-width,1fr)!important;
    &>.layout-compare{grid-column:2!important;grid-row:1/span 12!important}
    &:has(>.layout-compare[data-pane-zone=left]){
      grid-template-columns:var(--map-width,1fr) minmax(0,1fr)!important;
      &>*{grid-column:2!important}
      &>.layout-compare{grid-column:1!important}
    }
  }
}
`;

function layoutCompare(doc, bridge, makeBtn, mapDivider, installDivider) {
  let divider;
  var ID = 'pwMap';
  var LABEL = 'Mapping preview';
  var ZONES = ['left', 'right', 'top', 'bottom'];
  var DEFAULT_ZONE = 'right';
  var BODY_SEL = '[data-body="topology-layout"]';
  var NARROW_CLASS = 'pw-map-narrow';
  var NARROW_PX = 490;

  var active = false;
  var body = null;
  var section = null;
  var head = null;
  var grip = null;
  var foldBtn = null;
  var ro = null;
  var applying = false;
  var narrow = false;
  var zone = DEFAULT_ZONE;
  var folded = false;

  function getState() {
    try {
      var s = bridge && typeof bridge.getState === 'function' ? bridge.getState() : null;
      return s && typeof s === 'object' ? s : {};
    } catch (e) {
      return {};
    }
  }

  function loadState() {
    var raw = getState().pwMapping;
    var z = DEFAULT_ZONE;
    var f = false;
    if (raw && typeof raw === 'object') {
      if (ZONES.indexOf(raw.zone) !== -1) z = raw.zone;
      f = raw.folded === true;
    }
    zone = z;
    folded = f;
  }

  function persist() {
    if (!bridge || typeof bridge.setState !== 'function') return;
    if (ZONES.indexOf(zone) === -1) zone = DEFAULT_ZONE;
    folded = folded === true;
    var next = {};
    var cur = getState();
    for (var k in cur) {
      if (Object.prototype.hasOwnProperty.call(cur, k) && k !== 'pwMapping') next[k] = cur[k];
    }
    next.pwMapping = { zone: zone, folded: folded };
    try { bridge.setState(next); } catch (e) {}
  }

  function findBody() {
    return doc ? doc.querySelector(BODY_SEL) : null;
  }

  function findSection(b) {
    if (!b) return null;
    var kids = b.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el.tagName === 'SECTION' && el.classList && el.classList.contains('layout-compare')) return el;
    }
    return null;
  }

  function findHead(sec) {
    if (!sec) return null;
    var kids = sec.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].tagName === 'H4') return kids[i];
    }
    return null;
  }

  function setNarrowClass(w) {
    var n = typeof w === 'number' && w > 0 && w < NARROW_PX;
    if (n === narrow && body && body.classList.contains(NARROW_CLASS) === n) return;
    narrow = n;
    if (!body) return;
    applying = true;
    try { body.classList.toggle(NARROW_CLASS, n); } finally { applying = false; }
  }

  function measure() {
    if (!body) return;
    var w = 0;
    try { w = body.getBoundingClientRect().width; } catch (e) { w = 0; }
    setNarrowClass(w);
    divider?.refresh();
  }

  function updateFoldBtn() {
    if (!foldBtn) return;
    var label = folded ? 'Expand ' + LABEL : 'Collapse ' + LABEL;
    foldBtn.setAttribute('aria-expanded', folded ? 'false' : 'true');
    foldBtn.setAttribute('aria-label', label);
    foldBtn.title = label;
    foldBtn.textContent = folded ? '+' : '−';
  }

  function applyAttrs() {
    if (!section) return;
    applying = true;
    try {
      section.setAttribute('data-pane-id', ID);
      section.setAttribute('data-pane-label', LABEL);
      section.setAttribute('data-pane-zone', zone);
      if (folded) section.setAttribute('data-pane-folded', 'true');
      else section.removeAttribute('data-pane-folded');
      divider?.refresh();
      updateFoldBtn();
    } finally {
      applying = false;
    }
  }

  function onFoldClick(ev) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    if (!active) return;
    folded = !folded;
    applyAttrs();
    persist();
    if (foldBtn && typeof foldBtn.focus === 'function') {
      try { foldBtn.focus({ preventScroll: true }); } catch (e) { foldBtn.focus(); }
    }
  }

  function decorate() {
    if (!section || !head) return;
    applying = true;
    try {
      if (!grip || grip.parentNode !== head || !head.contains(grip)) {
        var old = head.querySelector('[data-pane-move="' + ID + '"]');
        if (old && old.parentNode) old.parentNode.removeChild(old);
        grip = makeBtn();
        grip.classList.add('pw-map-grip');
        grip.dataset.paneMove = ID;
        grip.title = 'Move ' + LABEL;
        grip.setAttribute('aria-label', 'Move ' + LABEL);
        grip.setAttribute('type', 'button');
        head.appendChild(grip);
      }
      if (!foldBtn || foldBtn.parentNode !== head || !head.contains(foldBtn)) {
        var oldFold = head.querySelector('.pw-map-fold');
        if (oldFold && oldFold.parentNode) oldFold.parentNode.removeChild(oldFold);
        foldBtn = doc.createElement('button');
        foldBtn.type = 'button';
        foldBtn.className = 'pw-map-fold';
        foldBtn.addEventListener('click', onFoldClick);
        head.appendChild(foldBtn);
      }
      updateFoldBtn();
    } finally {
      applying = false;
    }
  }

  function attachObservers() {
    if (!body || ro) return;
    ro = new ResizeObserver(measure);
    ro.observe(body);
    measure();
  }

  function detachObservers() {
    ro?.disconnect();
    ro=null;
  }

  function undecorate() {
    applying = true;
    try {
      if (grip && grip.parentNode) grip.parentNode.removeChild(grip);
      if (foldBtn) {
        foldBtn.removeEventListener('click', onFoldClick);
        if (foldBtn.parentNode) foldBtn.parentNode.removeChild(foldBtn);
      }
      if (section) {
        section.removeAttribute('data-pane-id');
        section.removeAttribute('data-pane-label');
        section.removeAttribute('data-pane-zone');
        section.removeAttribute('data-pane-folded');
      }
      if (body) body.classList.remove(NARROW_CLASS);
    } finally {
      applying = false;
    }
    grip = null;
    foldBtn = null;
    head = null;
    section = null;
    narrow = false;
  }

  function project(on) {
    active = !!on;
    if (divider && (!active || !divider.el.isConnected || section !== findSection(findBody()))) {
      divider.dispose();
      divider = null;
    }
    if (!active) {
      detachObservers();
      undecorate();
      body = null;
      return;
    }
    loadState();
    var b = findBody();
    var sec = findSection(b);
    var hd = findHead(sec);
    if (b !== body) {
      detachObservers();
      if (body) {
        applying = true;
        try { body.classList.remove(NARROW_CLASS); } finally { applying = false; }
      }
      body = b;
      narrow = false;
      grip = null;
      foldBtn = null;
    }
    section = sec;
    head = hd;
    if (!section) {
      detachObservers();
      return;
    }
    if (section.getAttribute('data-pane-id') !== ID) {
      grip = null;
      foldBtn = null;
    }
    decorate();
    applyAttrs();
    if (!divider) divider=mapDivider(body,section,bridge,installDivider);
    attachObservers();
    divider.refresh();
  }

  function read() {
    if (!active || !section || !section.isConnected) return {panes:[],relative:{}};
    var rel = {};
    rel[ID] = 'layout controls';
    return {
      panes: [{ id: ID, zone: zone }],
      relative: rel
    };
  }

  function commit(m) {
    if (!active || !m || typeof m !== 'object') return false;
    if (m.type !== 'move') return false;
    if (m.id !== ID || m.peer != null || m.sibling != null) return false;
    if (ZONES.indexOf(m.zone) === -1) return false;
    if (!section || !section.isConnected) return false;
    zone = m.zone;
    applyAttrs();
    persist();
    return true;
  }

  function reset() {
    zone = DEFAULT_ZONE;
    folded = false;
    if (bridge && typeof bridge.setState === 'function') {
      var cur = getState();
      var next = {};
      for (var k in cur) {
        if (Object.prototype.hasOwnProperty.call(cur, k) && k !== 'pwMapping') next[k] = cur[k];
      }
      try { bridge.setState(next); } catch (e) {}
    }
    divider?.reset();
    if (active && section) applyAttrs();
  }

  return { project: project, read: read, commit: commit, reset: reset };
}

module.exports = { layoutCompare: layoutCompare, styles: styles };