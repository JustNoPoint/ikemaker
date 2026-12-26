'use strict';
function installSoundGrid(root, nodes, paneGrid) {
  var ROOT_PROPS = ['grid-template-columns', 'grid-template-rows', 'grid-template-areas'];
  var keys = Object.keys(nodes);
  var applied = new Map(); // key -> last value WE wrote; reset only touches these

  function snap(el, prop) {
    return { value: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) };
  }

  var origRoot = {};
  ROOT_PROPS.forEach(function (p) { origRoot[p] = snap(root, p); });
  var origNodes = {};
  keys.forEach(function (k) {
    var el = nodes[k];
    if (!el) return;
    origNodes[k] = { area: snap(el, 'grid-area'), zone: el.dataset.paneZone };
  });
  var origAttr = {
    had: root.hasAttribute('data-snd-rearranged'),
    value: root.getAttribute('data-snd-rearranged')
  };

  function setProp(el, prop, value, priority, key) {
    var s = el.style;
    if (s.getPropertyValue(prop) === value && s.getPropertyPriority(prop) === priority) return;
    s.setProperty(prop, value, priority);
    applied.set(key, snap(el, prop));
  }

  function restoreProp(el, prop, orig, key) {
    var a = applied.get(key);
    if (!a) return;
    applied.delete(key);
    var s = el.style;
    var cv = s.getPropertyValue(prop), cp = s.getPropertyPriority(prop);
    if (cv !== a.value || cp !== a.priority) return; // someone else changed it; leave it
    if (cv === orig.value && cp === orig.priority) return; // already original
    if (orig.value) s.setProperty(prop, orig.value, orig.priority);
    else s.removeProperty(prop);
  }

  function setZone(el, zone, key) {
    if (el.dataset.paneZone === zone) return;
    el.dataset.paneZone = zone;
    applied.set(key, zone);
  }

  function restoreZone(el, orig, key) {
    if (!applied.has(key)) return;
    var a = applied.get(key);
    applied.delete(key);
    if (el.dataset.paneZone !== a) return;
    if (orig === undefined) delete el.dataset.paneZone;
    else if (el.dataset.paneZone !== orig) el.dataset.paneZone = orig;
  }

  function markRearranged() {
    if (root.hasAttribute('data-snd-rearranged')) return;
    root.setAttribute('data-snd-rearranged', '');
    applied.set('root:attr', '');
  }

  function restoreAttr() {
    if (!applied.has('root:attr')) return;
    var a = applied.get('root:attr');
    applied.delete('root:attr');
    if (root.getAttribute('data-snd-rearranged') !== a) return;
    if (origAttr.had) root.setAttribute('data-snd-rearranged', origAttr.value);
    else root.removeAttribute('data-snd-rearranged');
  }

  function reset() {
    ROOT_PROPS.forEach(function (p) { restoreProp(root, p, origRoot[p], 'root:' + p); });
    keys.forEach(function (k) {
      var el = nodes[k];
      if (!el || !origNodes[k]) return;
      restoreProp(el, 'grid-area', origNodes[k].area, k + ':grid-area');
      restoreZone(el, origNodes[k].zone, k + ':paneZone');
    });
    restoreAttr();
  }

  return function render(state, moved) {
    if(!moved)root.removeAttribute('data-snd-folded');
    if (!moved || !state || !Array.isArray(state.panes)) { reset(); return; }

    var cs = getComputedStyle(root);
    var width = Math.max(0, root.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
    var rect = root.getBoundingClientRect();
    var height = Math.max(260, Math.floor(window.innerHeight - Math.max(0,rect.top + window.scrollY) - 26));

    var visible = [];
    var paneById = {};
    for (var i = 0; i < state.panes.length; i++) {
      var p = state.panes[i];
      var el = p && nodes[p.id];
      if (!el || el.hidden || el.hasAttribute('data-layout-hidden')) continue;
      visible.push(p);
      paneById[p.id] = p;
    }

    // Shared pure grid handles narrow widths itself; pass the actual width through.
    const folded = visible.length>0 && visible.every(p=>p.collapsed);
    root.toggleAttribute('data-snd-folded',folded);
    const flexible=width>=620 && visible.some(p=>p.id==='preview'&&!p.collapsed);
    // The waveform fills spare space. Don't charge its current size against
    // the requested width/height of its neighbours before distributing slack.
    // A full-width list sizes against the middle band as a whole. Its
    // single-pane columns fill the band and shouldn't compete with the drag.
    const list=visible.find(p=>p.id==='strip');
    const adjusted=list && state.heightAt===window.innerHeight;
    const band=adjusted && ['top','bottom'].includes(list.zone);
    const projected=flexible?visible.map(p=>{
      if(p.id==='preview')return {...p,width:40,height:56};
      if(p.collapsed || p===list || !adjusted)return p;
      const side=p.zone==='left'||p.zone==='right';
      if((band && (p.zone==='center'||(side && visible.filter(q=>q.zone===p.zone).length===1))) ||
          (side && p.zone===list.zone && visible.filter(q=>q.zone===p.zone).length===2))return {...p,height:56};
      return p;
    }):visible;
    const min=flexible?{
      width:state.widthAt===root.clientWidth?40:Math.min(280,Math.floor(width*.48)),
      height:state.heightAt===window.innerHeight?56:Math.min(230,Math.floor(height*.56))
    }:undefined;
    var grid = folded ? {
      columns: visible.map(()=> 'minmax(0,1fr)').join(' '),
      rows:'34px',
      areas:'"'+visible.map(p=>p.id).join(' ')+'"'
    } : paneGrid(projected, width, height, min);
    if (window.matchMedia('(max-width:650px)').matches && root.querySelector('.compact-section-nav')) {
      const nav = grid.columns.split(/\s+/).map(()=>'soundNav').join(' ');
      grid.rows = 'auto ' + grid.rows;
      grid.areas = '"' + nav + '" ' + grid.areas;
    }
    setProp(root, 'grid-template-columns', grid.columns, 'important', 'root:grid-template-columns');
    setProp(root, 'grid-template-rows', grid.rows, 'important', 'root:grid-template-rows');
    setProp(root, 'grid-template-areas', grid.areas, 'important', 'root:grid-template-areas');
    markRearranged();

    keys.forEach(function (k) {
      var el = nodes[k];
      if (!el || !origNodes[k]) return;
      var p = paneById[k];
      if (p) {
        setProp(el, 'grid-area', p.id, 'important', k + ':grid-area');
        setZone(el, p.zone, k + ':paneZone');
      } else {
        // No longer visible: drop only our own stale overrides, touch nothing else.
        restoreProp(el, 'grid-area', origNodes[k].area, k + ':grid-area');
        restoreZone(el, origNodes[k].zone, k + ':paneZone');
      }
    });
  };
}
module.exports={installSoundGrid};
