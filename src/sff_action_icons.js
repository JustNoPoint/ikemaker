'use strict';

const {ICONS} = require('./air_destination_strip');

const svg = picture => '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="none" stroke="#162737" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + picture + '</svg>';
const existing = picture => picture.replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
const pictureBadge = badge => existing(ICONS.sff).replace('</svg>', badge + '</svg>');
const swatches = '<rect x="4" y="6" width="24" height="20" rx="2" fill="#f3f7ff"/><path fill="#479aff" d="M7 9h8v6H7z"/><path fill="#55d5b4" d="M17 9h8v6h-8z"/><path fill="#ffb947" d="M7 17h8v6H7z"/><path fill="#b397ff" d="M17 17h8v6h-8z"/>';

const spriteTools = [
  ['addSprites', pictureBadge('<circle cx="24" cy="23" r="7" fill="#55d5b4" stroke="#162737"/><path d="M24 19v8m-4-4h8" stroke="#162737" stroke-width="2"/>')],
  ['deleteSprite', svg('<path d="m8 11 1 17h14l1-17" fill="#ff7770"/><path d="M5 7h22v5H5zM12 7V4h8v3" fill="#f3f7ff"/><path d="M13 15v9m6-9v9" stroke-width="2"/>')],
  ['duplicateSprite', svg('<rect x="3" y="3" width="19" height="18" rx="1" fill="#479aff"/><rect x="10" y="10" width="19" height="18" rx="1" fill="#addefc"/><circle cx="23" cy="15" r="2" fill="#ffb947"/><path d="m11 25 5-8 5 6 3-3 4 4v3H11z" fill="#55d5b4"/>')],
  ['changeImage', pictureBadge('<rect x="14" y="16" width="17" height="14" rx="3" fill="#ffcf73" stroke="#162737"/><path d="M17 20h10l-3-2m4 8H17l3 2" fill="none" stroke="#162737" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>')],
  ['deleteGroup', svg('<path d="M3 7h10l3 4h12v15H3z" fill="#ffcf73"/><path d="M6 14h7m-7 5h7" stroke-width="2"/><circle cx="23" cy="21" r="7" fill="#ff7770"/><path d="m20 18 6 6m0-6-6 6" stroke="#162737" stroke-width="2"/>')],
  ['exportSprites', pictureBadge('<rect x="13" y="15" width="17" height="15" rx="2" fill="#479aff" stroke="#162737" stroke-width="1.5"/><path d="M16 15v5h8v-5M17 30v-6h10v6" fill="#f3f7ff" stroke="#162737" stroke-width="1.5" stroke-linejoin="round"/>')],
  ['renameGroup', svg('<path d="M3 7h10l3 4h12v15H3z" fill="#ffcf73"/><path d="M6 14h7m-7 5h7m-7 4h4" stroke-width="2"/><path d="m15 23 11-13 4 4-11 12-5 2z" fill="#f3f7ff"/>')],
  ['exportPreviewPng', pictureBadge('<path d="M14 20h9v-4l8 7-8 7v-4h-9z" fill="#ffcf73" stroke="#162737" stroke-width="1.5" stroke-linejoin="round"/>')],
  ['openImageEditor', pictureBadge('<path d="m14 25 12-15 4 4-12 15-6 1z" fill="#ffcf73" stroke="#162737" stroke-width="1.5" stroke-linejoin="round"/><path d="m24 12 4 4" stroke="#162737" stroke-width="1.5"/>')],
  ['advancedSffCreator', svg('<path d="M4 9h24v19H4z" fill="#b397ff"/><path d="M11 9V4h10v5M4 16h24" fill="#dceaf4"/><path d="M11 20h10m-5-5v10" stroke="#162737" stroke-width="2.5"/>')]
];

const shader = svg('<path d="m5 26 14-15 4 4L9 30z" fill="#addefc"/><path d="m23 2 1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4L17 8l4.4-1.6z" fill="#ffb947"/><path d="M6 8v7m-3-3h6" stroke="#6daeea" stroke-width="2"/>');

const paletteTools = {
  addPalette: svg(swatches+'<circle cx="24" cy="23" r="7" fill="#55d5b4"/><path d="M20 23h8m-4-4v8" stroke-width="2"/>'),
  deletePalette: svg(swatches+'<circle cx="24" cy="23" r="7" fill="#ff8f8f"/><path d="M20 23h8" stroke-width="2"/>'),
  importAct: svg(swatches+'<path d="M21 2h7v8h3l-6.5 7-6.5-7h3z" fill="#55d5b4"/>'),
  exportAct: svg(swatches+'<path d="m24.5 1 6.5 7h-3v8h-7V8h-3z" fill="#ffcf73"/>'),
  compareAct: svg('<rect x="3" y="5" width="12" height="22" rx="2" fill="#dceaf4"/><rect x="17" y="5" width="12" height="22" rx="2" fill="#dceaf4"/><path d="M6 9h6v6H6zM20 9h6v6h-6z" fill="#479aff"/><path d="M6 17h6v6H6z" fill="#55d5b4"/><path d="M20 17h6v6h-6z" fill="#ffb947"/>'),
  replacePalette: svg('<path d="M3 6h14v13H3z" fill="#addefc"/><path d="M15 14h14v13H15z" fill="#b397ff"/><path d="M5 22h6v-4l7 7-7 6v-4H5zm22-12h-6v4l-7-7 7-6v4h6z" fill="#ffcf73"/>'),
  previewReversedPalette: svg('<rect x="3" y="8" width="26" height="16" rx="2" fill="#f3f7ff"/><path d="M6 12h7v8H6z" fill="#479aff"/><path d="M19 12h7v8h-7z" fill="#ffb947"/><path d="M8 5h13l-3-3m6 25H11l3 3" stroke="#479aff" stroke-width="2.3"/><path d="M16 9v14" stroke-dasharray="2 2"/>'),
  auditPalettes: svg(swatches+'<circle cx="23" cy="23" r="7" fill="#55d5b4"/><path d="m19.5 23 2.3 2.6 4.4-5" stroke-width="2"/>'),
  protectMaster: svg('<path d="M16 3 27 7v8q0 9-11 14Q5 24 5 15V7z" fill="#ffcf73"/><path d="M12 14v-2a4 4 0 0 1 8 0v2" stroke-width="2"/><rect x="11" y="14" width="10" height="8" rx="2" fill="#addefc"/><path d="M16 17v2" stroke-width="2"/>'),
  workshop: existing(ICONS.palettes),
  editColor: svg('<rect x="3" y="6" width="14" height="14" rx="2" fill="#b397ff"/><rect x="5" y="8" width="10" height="4" fill="#479aff"/><path d="m13 27 2-7 11-12 5 5L20 25z" fill="#ffcf73"/><path d="m26 8 3-3 3 3-3 3z" fill="#ff8f8f"/>'),
  setSelectedRgb: svg('<rect x="3" y="8" width="13" height="13" rx="1" fill="#ff8f8f"/><rect x="16" y="16" width="13" height="13" rx="1" fill="#dc6c6c"/><path d="M8 5h12v6m-4-4 4 4 4-4" stroke="#55d5b4" stroke-width="2"/><path d="M7 11v7h6M19 19v7h7" stroke="#f3f7ff" stroke-width="1.5"/>'),
  remap: svg('<rect x="3" y="4" width="11" height="23" rx="1" fill="#addefc"/><rect x="19" y="4" width="11" height="23" rx="1" fill="#b397ff"/><path d="M6 8h5v5H6zM6 18h5v5H6zM22 8h5v5h-5zM22 18h5v5h-5z" fill="#55d5b4"/><path d="M10 15h12l-3-3m3 3-3 3" stroke="#ffcf73" stroke-width="2"/>'),
  exchangeRgb: svg('<rect x="3" y="8" width="10" height="10" rx="1" fill="#479aff"/><rect x="19" y="14" width="10" height="10" rx="1" fill="#ffb947"/><path d="M8 5h15l-4-3m4 3-4 3M24 27H9l4-3m-4 3 4 3" stroke="#55d5b4" stroke-width="2"/>'),
  assignPalette: svg('<rect x="2" y="4" width="12" height="12" rx="2" fill="#f3f7ff"/><path fill="#479aff" d="M4 6h4v4H4z"/><path fill="#55d5b4" d="M8 10h4v4H8z"/><path d="M14 10h5m-3-3 3 3-3 3" stroke-width="2"/><rect x="19" y="3" width="11" height="11" rx="1.5" fill="#addefc"/><rect x="19" y="18" width="11" height="11" rx="1.5" fill="#addefc"/><path d="M22 6h5v5h-5zm0 15h5v5h-5z" fill="#b397ff"/>'),
  applyPalettePreview: svg('<path d="M2 16q14-20 28 0-14 20-28 0z" fill="#addefc"/><circle cx="16" cy="16" r="5" fill="#479aff"/><circle cx="16" cy="16" r="2" fill="#f3f7ff"/>'),
  reset: pictureBadge('<circle cx="24" cy="23" r="7" fill="#b397ff" stroke="#162737"/><path d="m21 19-2 4h4m-3 0q1 5 5 3 5-3 1-6" fill="none" stroke="#162737" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>')
};

const styles = () => `
.sff-action-art>svg{display:none;width:18px;height:18px;flex:none;pointer-events:none}
html[data-ikm-action-labels="icons"] .sff-action-art>svg{display:block}
html[data-ikm-action-labels="icons"] .sff-action-art::before{content:none!important}
body[data-viewer-colors="off"] .sff-action-art>svg{filter:grayscale(1)}
@media(forced-colors:active){.sff-action-art svg[stroke],.sff-action-art svg [stroke]:not([stroke="none"]){stroke:ButtonText}.sff-action-art svg [fill]:not([fill="none"]){fill:Canvas}}
`;

module.exports = { spriteTools, shader, paletteTools, styles };
