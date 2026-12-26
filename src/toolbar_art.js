'use strict';

// Toolbar buttons that drew a text glyph as their picture show the viewers' own art when it is the same action,
// and short words otherwise. Only attributes and an art span are added: ids, labels, text and handlers stay.

// [picture, label pattern, action id pattern]. Menu art rules apply after these.
const RULES = [
  ['view:Undo', '^Undo\\b', '(\\.element\\.undo(Asset)?|^command\\.undo)$'],
  ['view:Redo', '^Redo\\b', '(\\.element\\.redo(Asset)?|^command\\.redo)$'],
  ['animation:Play / Pause', '^(Play|Play animation|Play / Pause)$', ''],
  ['animation:Stop', '^Stop( playback)?$', ''],
  ['view:Fit', '^Fit$', ''], ['view:100%', '^100%$', ''], ['view:Axis', '^Axis$', ''], ['view:Grid', '^Grid$', ''],
  ['project', '^Project / Manager$', ''], ['sff', '^Sprites / SFF$', ''], ['air', '^Animations / AIR$', ''], ['snd', '^Sounds / SND$', ''],
  ['cmd', '^Commands / Movelist$', ''], ['palettes', '^Palettes$', ''], ['stage', '^Stage$', ''], ['link', '^Connected Resources$', ''],
  ['nav', '^Code Structure / Navigator$', ''], ['browser', '^(Viewer Browser\\b|Browse (sprite|animation|sound) lists)', ''],
  ['run', '^(Run Game|Training|Infinite Quick VS)$', ''], ['code', '^Open / Focus Text Editor$', ''], ['shader', '^Shader Workshop', '']
];
// Short words for buttons with no matching picture.
const SHORT = [
  ['^Search', 'Search'], ['^Right Browser', 'Browser'], ['^Pinned Sources', 'Pinned'], ['^Viewer layout', 'Layout'], ['^Reset viewer layout', 'Reset layout'],
  ['^Use preview settings', 'Use preview'], ['^Add one AIR frame', 'Add frame'], ['^Show adjacent', 'Adjacent'], ['^Open pinned AIR Transfer', 'Transfer'],
  ['^Hold to show embedded original', 'Original'], ['^Arm or apply random', 'Random'], ['^Check Elecbyte', 'Updates'], ['^Help\\b', 'Help'],
  ['^Find and replace', 'Replace'], ['^Find in', 'Find'], ['^Go to draft line', 'Go to line'], ['^Go to matching', 'Match bracket'],
  ['^Show suggestions', 'Suggest'], ['^Show information', 'Info'], ['^Show parameter', 'Parameters'], ['^Select the next problem', 'Next problem'],
  ['^Toggle line comment', 'Comment'], ['^Zoom waveform out', 'Zoom out'], ['^Zoom waveform in', 'Zoom in'],
  ['^Decrease waveform height', 'Shorter'], ['^Increase waveform height', 'Taller'], ['^Open full list', 'Full list'], ['^Restart IKEMEN', 'Restart'],
  ['^Recovery / History', 'History'], ['^Switch Suite', 'Suite'], ['^Actions Search', 'Actions']
];

function style() {
  const button = 'html body button[data-ikm-art]:not(#ikm-a):not(#ikm-b):not(#ikm-c)';
  const bare = button + ':not([data-ikm-art="words"])';
  const captions = ':is([data-ikm-action-label],[data-air-viewer-caption],.ikm-icon-text)';
  return [
    // font-size 0 hides a bare glyph without touching the button's text.
    bare + '{font-size:0!important}',
    button + '::before{content:none!important}',
    bare + '>span[aria-hidden]:not(.ikm-art):not(' + captions + '){display:none!important}',
    bare + '>' + captions + '{font-size:12px}',
    button + '>.ikm-art{display:inline-flex;vertical-align:middle;width:16px;height:16px;pointer-events:none}',
    button + '>.ikm-art svg{display:block!important;width:16px;height:16px}',
    'body[data-viewer-colors="off"] ' + button + '>.ikm-art svg{filter:grayscale(1)}',
    button + '[data-ikm-art="text"]{width:auto!important;min-width:28px!important;max-width:none!important;flex-shrink:0!important;padding-inline:5px!important;white-space:nowrap;flex:0 0 auto!important}',
    // A row of fixed icon squares wraps once one of them needs words.
    ':has(>button[data-ikm-art="text"]):not(.ikm-fit-group):not(#ikm-a){flex-wrap:wrap!important}',
    button + '[data-ikm-art="text"]::before{content:attr(data-ikm-text)!important;font:12px/16px var(--vscode-font-family,sans-serif)!important;position:static!important}',
    button + '[data-ikm-art="words"]>span[aria-hidden]:not(.ikm-art):not(' + captions + '){display:none!important}',
    // Menu headings are words in every viewer.
    'summary[data-ikm-art-heading]:not(#ikm-a):not(#ikm-b)::before{content:none!important}',
    'summary[data-ikm-art-heading]>[data-ikm-action-label]:not(#ikm-a):not(#ikm-b){display:inline!important}'
  ].join('');
}

function client(config) {
  'use strict';
  if (globalThis.ikemakerToolbarArtBound) return;
  if (typeof document === 'undefined' || typeof MutationObserver !== 'function' || !document.documentElement || typeof document.documentElement.closest !== 'function') return;
  globalThis.ikemakerToolbarArtBound = true;
  if (!document.body) { document.addEventListener('DOMContentLoaded', () => { globalThis.ikemakerToolbarArtBound = false; client(config); }, { once: true }); return; }
  const doc = document, { ART, RULES, SHORT } = config;
  const compile = list => list.map(([picture, label, id]) => [picture, label && new RegExp(label), id && new RegExp(id)]);
  const rules = compile(RULES.concat(ART.rules)), short = SHORT.map(([label, text]) => [new RegExp(label), text]);
  const CAPTION = '[data-ikm-action-label],[data-air-viewer-caption]';
  // Text that is only for screen readers or the optional label mode is not what the button shows.
  const UNSEEN = CAPTION + ',.ikm-icon-text,.ikemaker-universal-toolbar__sr,.ikm-art';
  // Arrows that point somewhere are controls, not stand-in pictures.
  const ARROW = /^[←→↑↓◀▶▴▾▸‹›«»]+$/, DIRECTION = /^(Previous|Next|Back|Forward|Move|Pan|Collapse|Expand|Run options|Indent|Outdent)\b/i;
  const words = label => {
    const found = short.find(([re]) => re.test(label)); if (found) return found[1];
    const plain = label.replace(/\s*\([^)]*\)|…| · .*$|:\s.*$/g, '').replace(/\b(the|selected|active|current|retained|embedded|viewer|AIR|all)\b/gi, '').replace(/\s+/g, ' ').trim();
    const text = plain.split(' ').slice(0, 3).join(' ') || label;
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const clear = button => {
    if (!button.dataset.ikmArt) return;
    delete button.dataset.ikmArt; delete button.dataset.ikmText; button.querySelector(':scope>.ikm-art')?.remove();
  };
  // What is drawn as the button's picture, or '' when it has real art or ordinary words.
  const glyphOf = button => {
    if ([...button.querySelectorAll('svg,img,canvas')].some(node => !node.closest('.ikm-art'))) return '';
    const rest = button.cloneNode(true);
    for (const node of rest.querySelectorAll(UNSEEN)) node.remove();
    const spans = [...rest.querySelectorAll(':scope>span[aria-hidden]')], spanText = spans.map(node => node.textContent).join('').trim();
    for (const node of spans) node.remove();
    const text = rest.textContent.trim(), attribute = (button.dataset.ikmActionIcon || '').trim();
    // A button already showing its own words only loses the glyph in front of them.
    if (attribute && /[A-Za-z]{2}/.test(text)) return 'words';
    const picture = attribute || spanText || text;
    if (!picture || (/[A-Za-z]{2}|[0-9]/.test(picture) && picture !== '1:1' && !attribute)) return '';
    if (!attribute && spanText && /[A-Za-z]{2}/.test(text)) return '';
    return picture;
  };
  // A caption the current label mode paints already says what the button does.
  const captioned = button => [...button.querySelectorAll(CAPTION + ',.ikm-icon-text')].some(node => { const style = getComputedStyle(node); return style.display !== 'none' && style.position !== 'absolute' && node.textContent.trim(); });
  const decorate = button => {
    if (button.matches('.ikm-overflow-button,.ikm-help-trigger') || button.closest('.viewer-dropdown>div')) return clear(button);
    const caption = button.querySelector(CAPTION)?.textContent.trim() || '';
    const label = (button.getAttribute('aria-label') || button.title.split(' · ')[0] || caption).trim();
    const glyph = label && glyphOf(button);
    const pageBoundary = (glyph === '⇤' || glyph === '⇥') && /^(First|Last) sprite thumbnail page$/i.test(label);
    if (!glyph || pageBoundary || (ARROW.test(glyph) && DIRECTION.test(label)) || (/^[×✕]$/.test(glyph) && /^Close \S/.test(label) && !/^Close (frame|selected)/i.test(label))) return clear(button);
    if (glyph === 'words') {
      button.querySelector(':scope>.ikm-art')?.remove(); delete button.dataset.ikmText;
      if (button.dataset.ikmArt !== 'words') button.dataset.ikmArt = 'words';
      return;
    }
    const id = button.dataset.toolbarIconAction || button.dataset.toolbarActionId || '';
    const rule = rules.find(([picture, byLabel, byId]) => ART.pictures[picture] && ((byId && byId.test(id)) || (byLabel && byLabel.test(label))));
    let art = button.querySelector(':scope>.ikm-art');
    if (captioned(button)) {
      art?.remove(); delete button.dataset.ikmText;
      if (button.dataset.ikmArt !== 'words') button.dataset.ikmArt = 'words';
    } else if (rule) {
      if (!art) { art = doc.createElement('span'); art.className = 'ikm-art'; art.setAttribute('aria-hidden', 'true'); button.prepend(art); }
      if (art.dataset.picture !== rule[0]) { art.dataset.picture = rule[0]; art.innerHTML = ART.pictures[rule[0]]; }
      if (button.dataset.ikmArt !== 'art') button.dataset.ikmArt = 'art';
      delete button.dataset.ikmText;
    } else {
      art?.remove();
      const text = words(label);
      if (button.dataset.ikmArt !== 'text') button.dataset.ikmArt = 'text';
      if (button.dataset.ikmText !== text) button.dataset.ikmText = text;
    }
  };
  const update = () => {
    for (const button of doc.querySelectorAll('button')) decorate(button);
    for (const summary of doc.querySelectorAll('.viewer-dropdown>summary[data-ikm-action-icon]')) if (summary.querySelector('[data-ikm-action-label]')) summary.dataset.ikmArtHeading = 'true';
  };
  update();
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; update(); }); };
  // Which captions are painted depends on Icons or Named.
  new MutationObserver(later).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-ikm-action-labels', 'class'] });
  new MutationObserver(later).observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'data-ikm-action-icon'] });
}

function clientScript() { return `(${client.toString()})(${JSON.stringify({ ART: require('./menu_icons').art(), RULES, SHORT }).replace(/<\//g, '<\\/')});`; }

module.exports = { RULES, SHORT, style, clientScript };
