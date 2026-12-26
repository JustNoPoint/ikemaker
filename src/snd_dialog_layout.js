'use strict';
function soundDialogLayout(base, fields) {
  var src = base || {};
  var f = fields || {};
  var out = {
    left: !!f.left,
    right: !!f.right,
    leftWidth: f.leftWidth,
    rightWidth: f.rightWidth,
    sndPanes: null
  };

  var sp = src.sndPanes;
  if (!sp || !Array.isArray(sp.panes)) return out;

  var clone = Object.assign({}, sp, {
    panes: sp.panes.map(function (p) { return Object.assign({}, p); })
  });
  var panes = clone.panes;
  var rail = null, tools = null;
  for (var i = 0; i < panes.length; i++) {
    if (panes[i] && panes[i].id === 'rail') rail = panes[i];
    if (panes[i] && panes[i].id === 'tools') tools = panes[i];
  }

  if (rail) {
    if (f.left) { out.left = true; if (rail.collapsed) rail.collapsed = false; }
    else { out.left = rail.collapsed ? !!src.left : false; }
  }
  if (tools) {
    if (f.right) { out.right = true; if (tools.collapsed) tools.collapsed = false; }
    else { out.right = tools.collapsed ? !!src.right : false; }
  }

  if (rail && tools) {
    const stack = rail.zone === tools.zone && ['left','right'].includes(rail.zone);
    const leftChanged = f.leftWidth !== rail.width;
    const rightChanged = f.rightWidth !== tools.width;
    if (leftChanged || rightChanged) {
      if (stack) rail.width = tools.width = leftChanged ? f.leftWidth : f.rightWidth;
      else { rail.width = f.leftWidth; tools.width = f.rightWidth; }
      delete clone.widthAt;
    }
    out.leftWidth = rail.width;
    out.rightWidth = tools.width;
  }
  out.sndPanes = clone;
  return out;
}
module.exports={soundDialogLayout};
