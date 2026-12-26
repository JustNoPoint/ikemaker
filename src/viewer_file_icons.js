'use strict';

// Shared file-action artwork, using the same palette and outline as the media viewer tools.
const disk = '<path fill="#479aff" stroke="#162737" d="M3 3h15l3 3v15H3z"/><path fill="#dceaf4" stroke="#162737" d="M7 3h9v7H7zM7 14h10v7H7z"/><path stroke="#162737" d="M13 4v4"/>';
module.exports = {
  new: '<path fill="#dceaf4" stroke="#162737" d="M5 2h10l5 5v15H5zM15 2v6h5"/><circle cx="17" cy="17" r="6" fill="#55d5b4" stroke="#162737"/><path stroke="#162737" d="M17 14v6m-3-3h6"/>',
  open: '<path fill="#ffb947" stroke="#162737" d="M2 5h9l3 3h8v13H2z"/><path fill="#ffcf73" stroke="#162737" d="m2 21 4-11h17l-4 11z"/>',
  restore: '<path fill="#dceaf4" stroke="#162737" d="M5 3h15v18H5z"/><path stroke="#162737" d="M8 7h9M8 10h9"/><path fill="#55d5b4" stroke="#162737" d="M2 15l6-5v4h5q7 0 7 7-3-4-7-4H8v4z"/>',
  save: disk,
  copy: disk + '<path fill="#ffcf73" stroke="#162737" d="m12 21 2-5 7-8 3 3-8 8z"/>'
};
