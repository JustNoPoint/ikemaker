'use strict';
function normalizeSffPaneLayout(value, createPaneModel) {
  const IDS = ['rail', 'preview', 'drawer', 'tools', 'strip'];
  const ZONES = ['left', 'right', 'top', 'bottom', 'center'];
  const valid = (list) => {
    if (!Array.isArray(list) || ![4,5].includes(list.length)) return false;
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!Object.hasOwn(list,i) || !p || typeof p !== 'object' || Array.isArray(p)) return false;
      if (typeof p.id !== 'string' || !IDS.includes(p.id) || seen.has(p.id)) return false;
      if (!ZONES.includes(p.zone) || typeof p.collapsed !== 'boolean') return false;
      if (!Number.isInteger(p.width) || p.width < 40 || p.width > 4096) return false;
      if (!Number.isInteger(p.height) || p.height < 56 || p.height > 4096) return false;
      seen.add(p.id);
    }
    return ['rail', 'preview', 'drawer', 'tools'].every((id) => seen.has(id));
  };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (value.version !== 1 || value.viewer !== 'sff' || value.mode !== 'workspace') return undefined;
  if (value.stripMoved !== undefined && typeof value.stripMoved !== 'boolean') return undefined;
  if (!valid(value.panes)) return undefined;
  const hasStrip = value.panes.some((p) => p.id === 'strip');
  const defaults = [
    { id: 'rail', zone: 'left', width: 300, height: 320, collapsed: false },
    { id: 'preview', zone: 'center', width: 300, height: 240, collapsed: false },
    { id: 'drawer', zone: 'right', width: 300, height: 240, collapsed: false },
    { id: 'strip', zone: 'bottom', width: 300, height: 100, collapsed: false },
    { id: 'tools', zone: 'bottom', width: 280, height: 240, collapsed: false }
  ];
  const restored = createPaneModel('sff', 'workspace', defaults).restore(value);
  const list = restored.panes;
  if (!valid(list)) return undefined;
  const panes = Object.freeze(list.map((p) => Object.freeze({
    id: p.id,
    zone: p.zone,
    width: p.width,
    height: p.height,
    collapsed: p.id === 'strip' || p.id === 'drawer' ? false : p.collapsed
  })));
  const out = { version: 1, viewer: 'sff', mode: 'workspace', panes };
  if (value.stripMoved === true && hasStrip) out.stripMoved = true;
  return Object.freeze(out);
}
module.exports={normalizeSffPaneLayout};
