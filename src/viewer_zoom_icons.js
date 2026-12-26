'use strict';

// Same magnifier silhouette and blue lens as Fit and actual size in the media toolbar.
const magnifier = '<circle cx="10" cy="10" r="8" fill="#addefc"/><path d="m16 16 6 6" stroke="#4d6684"/>';
const minus = '<path d="M6 10h8" stroke="#4d6684" stroke-width="2"/>';
module.exports = {
  fit: '<circle cx="10" cy="10" r="8" fill="#addefc"/><path d="m16 16 6 6M6 8V6h2m4 0h2v2m0 4v2h-2m-4 0H6v-2" stroke="#4d6684"/>',
  actual: '<circle cx="10" cy="10" r="8" fill="#addefc"/><path d="m16 16 6 6M8 8l2-2v8m-2 0h4" stroke="#4d6684"/>',
  selection: magnifier + '<path d="M5 6h10v8H5z" stroke="#4d6684" stroke-dasharray="2 1.5"/><path d="M8 6v8m4-8v8" stroke="#4d6684"/>',
  out: magnifier + minus,
  in: magnifier + minus + '<path d="M10 6v8" stroke="#4d6684"/>'
};
