const styles = `
body[data-palette-route=cs] #sections#sections .dual-bank-live > .live-controls[data-pane-closed]:not([data-pane-closed="false"]),
body[data-palette-route=cs] #sections#sections :is(#spriteViewport,#tcViewport)[data-pane-closed]:not([data-pane-closed="false"]) { display: none !important; }
body[data-palette-route=cs] #sections#sections .dual-bank-live.pw-cs-controls-closed { grid-template-columns: minmax(0,1fr) !important; }
body[data-palette-route=cs] #sections#sections .dual-bank-live.pw-cs-controls-closed > .live-preview { grid-column: 1 !important; }
body[data-palette-route=cs] #sections#sections .pw-cs-actions .pw-cs-heading { display: inline-flex; align-items: center; gap: 4px; }
body[data-palette-route=cs] #sections#sections .pw-cs-actions [hidden] { display: none !important; }
`;

const csDrawers = function (doc, bridge, installRecovery) {
  let cache = null;
  const saved=new WeakMap();

  function read(id) {
    var s = (bridge.getState && bridge.getState()) || {};
    return !!(s.pwCsClosed || {})[id];
  }
  function set(id, closed) {
    var s = (bridge.getState && bridge.getState()) || {};
    var flags = Object.assign({}, s.pwCsClosed);
    flags[id] = !!closed;
    bridge.setState(Object.assign({}, s, { pwCsClosed: flags }));
  }
  function findSummary(desk) {
    return desk.querySelector(':scope > details[data-section=live-edit] > summary');
  }
  function firstFocus(node) {
    return node.contains(doc.activeElement) ? doc.activeElement : null;
  }
  function teardown() {
    if (!cache) return;
    if (cache.bar && cache.bar.parentNode) cache.bar.parentNode.removeChild(cache.bar);
    if (cache.controls) cache.controls.removeAttribute('data-pane-closed');
    if (cache.viewport) cache.viewport.removeAttribute('data-pane-closed');
    if (cache.live) cache.live.classList.remove('pw-cs-controls-closed');
    cache = null;
  }
  function project(desk, active) {
    if (!active || !desk) { teardown(); return; }
    var controls = desk.querySelector('.dual-bank-live > .live-controls');
    var viewport = desk.querySelector(':is(#spriteViewport,#tcViewport)');
    var summary = findSummary(desk);
    if (!controls || !viewport || !summary) { teardown(); return; }
    if (cache && cache.controls === controls && cache.viewport === viewport) {
      if (cache.bar.parentNode !== summary) summary.appendChild(cache.bar);
      cache.sync();
      return;
    }
    teardown();
    const previous=saved.get(viewport);
    if(previous?.controls===controls){
      cache=previous;
      summary.appendChild(cache.bar);
      cache.sync();
      return;
    }
    var live = controls.parentNode;
    var bar = doc.createElement('span');
    bar.className = 'pw-pair-actions pw-cs-actions';
    var defs = [
      { id: 'csTools', label: 'Tools & banks', short: 'Tools', node: controls },
      { id: 'csCanvas', label: 'Canvas', short: 'Canvas', node: viewport }
    ];
    var entries = defs.map(function (d) {
      var heading = doc.createElement('span');
      heading.className = 'pw-cs-heading';
      heading.textContent = d.short;
      bar.appendChild(heading);
      return { id: d.id, label: d.label, node: d.node, heading: heading, initialFocus: firstFocus(d.node) };
    });
    summary.appendChild(bar);
    var recovery = installRecovery(bar, entries, read, set);
    function sync() {
      var activeEl = doc.activeElement;
      recovery();
      live.classList.toggle('pw-cs-controls-closed', read('csTools'));
      entries.forEach(function (e) {
        var closed = read(e.id);
        e.heading.hidden = closed;
        if (closed && activeEl && e.heading.contains(activeEl)) {
          var btn = bar.querySelector('button[data-pane-reopen="' + e.id + '"]');
          if (btn) btn.focus();
        }
      });
    }
    bar.addEventListener('click', function (ev) {
      var t = ev.target;
      var btn = t && t.closest ? t.closest('button[data-pane-reopen]') : null;
      if (!btn || !bar.contains(btn)) return;
      var id = btn.getAttribute('data-pane-reopen');
      var entry = null;
      entries.forEach(function (e) { if (e.id === id) entry = e; });
      if (!entry || !read(id)) return;

      var det = bar.closest('details');
      if (det && !det.open) det.open = true;
      entry.heading.hidden = false;
    }, true);
    bar.addEventListener('click',event=>{
      sync();
      if(!event.target.closest('[data-pane-reopen]'))return;
      const focused=doc.activeElement;
      if(!live.contains(focused) && !bar.contains(focused))return;
      const bounds=focused.getBoundingClientRect();
      if(bounds.bottom<=0 || bounds.top>=doc.defaultView.innerHeight){
        focused.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    });
    cache = { controls: controls, viewport: viewport, live: live, bar: bar, sync: sync };
    saved.set(viewport,cache);
    sync();
  }
  function reset(){
    const state={...bridge.getState()};
    delete state.pwCsClosed;
    bridge.setState(state);
    cache?.sync();
  }
  return {project,reset};
};

module.exports = { csDrawers, styles };
