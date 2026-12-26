'use strict';
const { projectCamera } = require('./camera_catalog');
const { maskSource } = require('./state_transfer_model');
const { matchingBrace, fields } = require('./controller_source_fields');

function cameraIssues(text, languageId, snapshot) {
  const syntax = languageId === 'zss' ? 'zss' : languageId === 'ikemen-cns' ? 'cns' : null;
  if (!syntax) return [];

  if (!/\bcamera\b/i.test(text)) return [];
  const { params } = projectCamera({name:'Camera',params:[]},snapshot);
  if (!params.length) return [];
  const supported = new Set(params.map(p=>p.name));
  const needView = params.some(p=>p.name==='view' && p.required);
  const EXTRA = new Set(['scale', 'lag', 'endlag', 'time', 'stagebound', 'camerabound']);
  const NUM = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  const VIEW = /^(Fighting|Free|Follow)$/i;

  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  const locate = (off) => {
    let lo = 0, hi = lineStarts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= off) lo = mid; else hi = mid - 1; }
    return { line: lo, start: off - lineStarts[lo] };
  };

  const masked = maskSource(text, syntax);
  const out = [];
  const push = (off, len, severity, code, message) => {
    const p = locate(off);
    out.push({ line: p.line, start: p.start, length: Math.max(1,len), severity, code, message });
  };
  const num = (e) => (NUM.test(e) ? parseFloat(e) : null);

  const inspect = (map, nameOff, nameLen) => {
    if (needView && !map.has('view')) {
      push(nameOff, nameLen, 'error', 'camera-missing-view', "Nightly Camera requires a 'view' parameter.");
    }
    if (supported.has('time') && !map.has('time')) {
      const v = map.get('view');
      if (v?.length === 1 && VIEW.test(v[0].expression)) {
        const form = syntax === 'zss' ? 'time: -1' : 'time = -1';
        push(nameOff, nameLen, 'information', 'camera-default-time',
          `Camera lasts one tick per execution when time is omitted. Use '${form}' to hold it indefinitely.`);
      }
    }
    for (const [name, entries] of map) {
      if (name === 'type' || name.startsWith('trigger')) continue; // ignore trigger lines
      if (EXTRA.has(name) && !supported.has(name)) {
        const e = entries[0];
        push(e.start, e.end - e.start, 'warning', 'camera-unsupported-param',
          `'${name}' is not supported by the stable Camera controller.`);
        continue;
      }
      if (!supported.has(name)) continue;
      for (const e of entries) {
        const expr = e.expression, len = e.end - e.start;
        if (name === 'view') {
          if (!VIEW.test(expr)) push(e.start, len, 'error', 'camera-invalid-view',
            'Use Fighting, Free or Follow without quotes.');
        } else if (name === 'scale') {
          const v = num(expr);
          if (v !== null && v <= 0) push(e.start, len, 'warning', 'camera-scale-range', 'scale must be greater than 0.');
        } else if (name === 'lag' || name === 'endlag') {
          const v = num(expr);
          if (v !== null && (v < 0 || v >= 1)) push(e.start, len, 'warning', 'camera-lag-range', `${name} must be in [0, 1).`);
        } else if (name === 'time') {
          const v = num(expr);
          if (v !== null && v < -1) push(e.start, len, 'warning', 'camera-time-range', 'time must be -1 or greater.');
        }
      }
    }
  };

  if (syntax === 'zss') {
    const re = /\bcamera\s*\{/gi;
    let m;
    while ((m = re.exec(masked))) {
      const open = m.index + m[0].length - 1;
      const close = matchingBrace(masked, open);
      if (close < 0) break;
      inspect(fields(text, masked, open + 1, close, ':', syntax), m.index, 6);
    }
  } else {
    const heads = [];
    const hre = /^\s*\[[^\]\r\n]*\]/gm;
    let h;
    while ((h = hre.exec(masked))) heads.push({ index: h.index, end: h.index + h[0].length, text: h[0] });
    for (let i = 0; i < heads.length; i++) {
      const hd = heads[i];
      if (!/^\s*\[\s*State\b/i.test(hd.text)) continue;
      const bodyEnd = i + 1 < heads.length ? heads[i + 1].index : text.length;
      const map = fields(text, masked, hd.end, bodyEnd, '=', syntax);
      const t = map.get('type');
      if (!t || !/^camera$/i.test(t[0].expression)) continue; // only type=Camera, no Zoom
      inspect(map, t[0].start, t[0].end - t[0].start);
    }
  }
  return out;
}
module.exports = {cameraIssues};
