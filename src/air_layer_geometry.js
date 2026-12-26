'use strict';
function installLayerGeometry(split, panel, installDivider, save) {
  var preview = split.querySelector('.air-shell-preview-column');
  var reopen = split.querySelector('button[data-pane-reopen="airPreview"]');
  var side = 'left';
  var width = 230;
  var height = 180;
  var widthAt, heightAt;
  var temp = null;

  function fitLayerPanel(length, horizontal, preferred, explicitLength, headerHeight) {
    const MIN = 32, DIV = 6;
    const usable = Math.max(0, (Number.isFinite(length) ? length : 0) - DIV);
    const lo = MIN;
    const hi = Math.max(lo, usable - MIN);       // keep >=32 stage whenever feasible
    const pref = Number.isFinite(preferred) ? preferred : (horizontal ? 230 : 180);
    let size;
    if (Number.isFinite(explicitLength) && explicitLength === length) {
      size = pref;                               // deliberate at this exact length: stage may shrink to 32
    } else {
      const target = horizontal ? 320 : Math.max(160, headerHeight + 90);
      const floor = horizontal ? 0 : Math.min(headerHeight + 90, usable - 50);
      const reserve = Math.min(target, Math.max(floor, Math.floor(usable * 0.63)));
      size = Math.min(pref, usable - reserve);   // usable preview, never grow a small preferred
    }
    return Math.round(Math.min(hi, Math.max(lo, size)));
  }


  var divider = null;
  var sync = function () {};
  var origDir = split.style.flexDirection;
  var origPanelOrder = panel.style.order;
  var origPreviewOrder = preview ? preview.style.order : '';
  var origReopenOrder = reopen ? reopen.style.order : '';

  // The transfer row also consumes vertical space above the stage.
  const stage = preview?.querySelector('#stage');
  function fit(preferred, explicitLength) {
    return fitLayerPanel(axisLength(), horizontal(), preferred, explicitLength, Math.max(0, (preview?.clientHeight || 0) - (stage?.offsetHeight || 0)));
  }
  function horizontal() { return side === 'left' || side === 'right'; }
  function startEdge() { return side === 'left' || side === 'top'; }
  function axisLength() { return horizontal() ? split.clientWidth : split.clientHeight; }
  function maxSize() { return Math.max(32, axisLength() - 6 - 32); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function baseSize() { return horizontal() ? width : height; }
  function measure() {
    var r = panel.getBoundingClientRect();
    return horizontal() ? r.width : r.height;
  }

  function paint() {
    if (panel.hidden) {
      split.style.flexDirection = origDir;
      panel.style.order = origPanelOrder;
      if (preview) preview.style.order = origPreviewOrder;
      if (reopen) reopen.style.order = origReopenOrder;
      if (divider) divider.style.display = 'none';
      return;
    }
    var h = horizontal();
    var max = maxSize();
    var size = temp == null
      ? fit(baseSize(), h ? widthAt : heightAt)
      : clamp(temp, 32, max);
    split.style.flexDirection = h ? 'row' : 'column';
    panel.style.order = startEdge() ? '1' : '3';
    if (preview) preview.style.order = startEdge() ? '3' : '1';
    if (reopen) reopen.style.order = startEdge() ? '3' : '1';
    if (divider) { divider.style.display = ''; divider.style.order = '2'; }
    panel.style.flex = 'none';
    panel.style.resize = 'none';
    if (h) {
      panel.style.height = '';
      panel.style.minHeight = '';
      panel.style.maxHeight = '';
      panel.style.minWidth = '32px';
      panel.style.maxWidth = max + 'px';
      panel.style.width = size + 'px';
    } else {
      panel.style.width = '';
      panel.style.minWidth = '';
      panel.style.maxWidth = '';
      panel.style.minHeight = '32px';
      panel.style.maxHeight = max + 'px';
      panel.style.height = size + 'px';
    }
  }

  function read() {
    if (panel.hidden) return null;
    var max = maxSize();
    var measured = Math.round(measure());
    var size = clamp(measured > 0 ? measured : baseSize(), 32, max);
    return {
      axis: horizontal() ? 'x' : 'y',
      edge: startEdge() ? 'end' : 'start',
      size: size,
      min: 32,
      max: max,
      initial: fit()
    };
  }

  function change(size, phase) {
    if (panel.hidden && phase !== "cancel") return;
    var value = clamp(size, 32, maxSize());
    if (phase === 'cancel') {
      temp = null;
      paint();
      sync();
      return;
    }
    if (phase === 'commit') {
      temp = null;

      if (horizontal()) { width = value; widthAt = axisLength(); save({ layerWidth: value, layerWidthAt:widthAt }); }
      else { height = value; heightAt = axisLength(); save({ layerHeight: value, layerHeightAt:heightAt }); }
      paint();
      sync();
      return;
    }

    temp = value;
    paint();
    sync();
  }

  sync = installDivider(split, 'layerSplit', 'preview layers', read, change) || function () {};
  divider = split.querySelector('[data-pane-divider="layerSplit"]');
  panel.style.resize = 'none';
  paint();

  var mo = new MutationObserver(function () { paint(); sync(); });
  mo.observe(panel, { attributes: true, attributeFilter: ['hidden', 'class'] });
  if (typeof ResizeObserver === 'function') {
    var ro = new ResizeObserver(function () { paint(); sync(); });
    ro.observe(split);
    if (stage) ro.observe(stage);
  } else {
    window.addEventListener('resize', function () { paint(); sync(); });
  }

  function update(layout) {
    layout = layout || {};
    var s = layout.layerSide;
    side = (s === 'right' || s === 'top' || s === 'bottom') ? s : 'left';
    widthAt = layout.layerWidthAt;
    heightAt = layout.layerHeightAt;
    width = Number.isFinite(layout.layerWidth) ? layout.layerWidth : 230;
    height = Number.isFinite(layout.layerHeight) ? layout.layerHeight : 180;
    temp = null;
    paint();
    sync();
    return update;
  }
  return update;
}
module.exports={installLayerGeometry};
