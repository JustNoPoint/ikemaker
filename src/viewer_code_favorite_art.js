'use strict';
function paintFavorite(button, selected, art) {
  const doc = button.ownerDocument;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = art;
  if (!selected) {
    const paths = svg.querySelectorAll('path');
    for (let i = 0; i < paths.length; i++) {
      paths[i].setAttribute('fill', 'none');
      paths[i].setAttribute('stroke', 'currentColor');
      paths[i].setAttribute('stroke-width', '1.6');
    }
  }
  button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  button.replaceChildren(svg);
}
exports.client = () => {
  const art = require('./air_character_shell').ANIMATION_ICONS['New animation'];
  return '(button,selected)=>(' + paintFavorite.toString() + ')(button,selected,' + JSON.stringify(art) + ')';
};
