'use strict';

// Some pages were drawn with fixed dark colors, while the shared header and controls on them follow the VS Code theme.
// In a light theme that gave dark text on dark buttons. Each fixed color becomes a variable: the same color in a dark
// theme, and in a light theme the color with the same contrast to white as the original has to the page's dark background.
const BASE = 0.006;
const channel = value => (value /= 255) <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const light = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);

function partner(rgb) {
  const target = Math.max(0, Math.min(1, 1.05 * (BASE + 0.05) / (light(rgb) + 0.05) - 0.05));
  // Mix toward black or white until the brightness fits. This keeps the hue.
  const end = light(rgb) > target ? 0 : 255;
  let low = 0, high = 1;
  for (let step = 0; step < 20; step += 1) {
    const part = (low + high) / 2, now = light(rgb.map(value => value + (end - value) * part));
    if (end ? now < target : now > target) low = part; else high = part;
  }
  return rgb.map(value => Math.round(value + (end - value) * high));
}

function follow(css) {
  const names = new Map();
  const text = css.replace(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b(?=[^{}]*\})/gi, found => {
    const name = '--fixed-' + found.slice(1).toLowerCase();
    names.set(name, found);
    return 'var(' + name + ')';
  }).replace(/:root\{color-scheme:dark;?/, ':root{');
  const digits = found => found.length < 6 ? [...found.slice(1)].map(digit => digit + digit).join('') : found.slice(1);
  const hex = rgb => '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('');
  const lightOf = found => { const all = digits(found); return hex(partner([0, 2, 4].map(at => parseInt(all.slice(at, at + 2), 16)))) + all.slice(6); };
  const list = pick => [...names].map(([name, found]) => name + ':' + pick(found)).join(';');
  return `:root{color-scheme:dark;${list(found => found)}}\n:root:has(>body:is(.vscode-light,.vscode-high-contrast-light)){color-scheme:light;${list(lightOf)}}\n${text}`;
}

// For a page whose fixed colors arrive in several steps: converts the style block from `start` to its end.
function followPage(html, start) {
  const from = html.indexOf(start), to = html.indexOf('</style>', from);
  return from < 0 || to < 0 ? html : html.slice(0, from) + follow(html.slice(from, to)) + html.slice(to);
}

module.exports = { follow, followPage, partner };
