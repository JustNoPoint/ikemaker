'use strict';

const zss = require('../syntaxes/zss.tmLanguage.json').repository;
const cns = require('../syntaxes/cns.tmLanguage.json').repository;

// Selected single-line rules from the native grammars, plus trigger names from the language metadata. Full TextMate
// state, folding and language features belong to the native editor.
// A rule is [role, pattern, captured group, only after the line's first "="]. Earlier rules win at the same position.
const triggerNames = require('./live_coding_catalog').triggers.map(trigger => trigger.name)
  .filter(name => /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)).sort((a, b) => b.length - a.length)
  .map(name => name.replace(/\./g, '\\.')).join('|');
const bareTrigger = '(?i)(?<![A-Za-z0-9_.$])(?:' + triggerNames + ')(?![A-Za-z0-9_.])';
const call = '\\b[A-Za-z_][A-Za-z0-9_.]*(?=\\s*\\()';
const header = '(?i)^\\s*(\\[\\s*(?:StateDef|StatedefUnder|Function)\\b)';
const constants = zss.keywords.patterns[1].match;
const rules = {
  zss: [
    ['comment', zss.comments.patterns[0].match],
    ['header', header, 1],
    ['function', '(?i)^\\s*\\[\\s*Function\\s+([A-Za-z_][A-Za-z0-9_.]*)', 1],
    ['function', '(?i)\\bcall\\s+([A-Za-z_][A-Za-z0-9_.]*)', 1],
    ['keyword', zss.keywords.patterns[0].match],
    ['type', '(?i)^\\s*(?:(?:ignoreHitPause|persistent\\s*\\([^)]*\\))\\s+)*([A-Za-z_][A-Za-z0-9_.]*)(?=\\s*\\{)', 1],
    ...zss.variables.patterns.map(rule => ['variable', rule.match]),
    ['function', call],
    ['number', zss.numbers.patterns[0].match],
    ['constant', constants],
    ['function', bareTrigger + '(?!\\s*:(?!=))']
  ],
  'ikemen-cns': [
    ['comment', cns.comments.patterns[0].match],
    ['header', cns.sections.patterns[0].match],
    ['type', cns.assignments.patterns[1].match, 3],
    ['keyword', '(?i)^\\s*(trigger(?:all|\\d+))(?=\\s*=)', 1],
    ['keyword', cns.expression.patterns[2].match],
    ['function', cns.expression.patterns[0].match],
    ['function', cns.expression.patterns[1].match],
    ['function', cns.expression.patterns[3].match],
    ['number', cns.assignments.patterns[2].patterns.find(rule => rule.name?.startsWith('constant.numeric')).match],
    ['constant', constants, 0, true],
    ['function', bareTrigger, 0, true]
  ]
};
const icons = Object.freeze({
  Undo: '↶', Redo: '↷', Indent: '→', Outdent: '←', Comment: '//', Bracket: '{}',
  Find: '⌕', Replace: '⇄', Goto: '↪', Suggest: '✦', Hover: 'ⓘ', Signature: 'ƒ', NextProblem: '⚠'
});

const style = `
#draftEditor[data-code-range] { border-color:var(--vscode-panel-border); gap:4px!important; }
#draftEditor[data-code-range] #draftTitle { display:none; }
#draftEditor[data-code-range] button { min-height:25px;padding:2px 5px; }
#draftEditor[data-code-range] #draftMenu button { min-width:26px; }
#draftAutoSuggest[aria-pressed=true] { border-color:var(--vscode-focusBorder,Highlight); }
#draftAutoSuggest[aria-pressed=false] { opacity:.75; }
#draftEditor[data-code-range] #draftPos { color:var(--vscode-descriptionForeground,var(--vscode-foreground)); }
#draftEditor[data-code-range] #draftDiff { white-space:pre;overflow:auto;background:var(--vscode-editor-background); }
.draft-code-surface {
  --draft-padding: 6px; display:grid; grid-template-columns:max-content minmax(0,1fr);
  flex:1 1 150px; min-width:0; min-height:112px; overflow:hidden;
  border:1px solid var(--vscode-panel-border);
  font:var(--vscode-editor-font-size,13px)/1.45 var(--vscode-editor-font-family,monospace);
  font-variant-ligatures:none; font-kerning:none;
  color:var(--vscode-editor-foreground,var(--vscode-foreground));background:var(--vscode-editor-background);
}
.draft-code-surface:focus-within { border-color:var(--vscode-focusBorder); }
.draft-code-gutter,.draft-code-view { position:relative;min-height:0;min-width:0; }
.draft-code-gutter {
  min-width:calc(var(--draft-gutter-digits,2)*1ch + 12px); overflow:hidden;
  color:var(--vscode-editorLineNumber-foreground,var(--vscode-descriptionForeground));
  background:var(--vscode-editorGutter-background,var(--vscode-editor-background));
  border-inline-end:1px solid var(--vscode-panel-border);
}
.draft-code-gutter div { position:absolute;inset-inline:0;text-align:end;padding-inline:4px;white-space:pre; }
.draft-code-gutter [data-block] { box-shadow:inset -2px 0 0 var(--vscode-editorBracketMatch-border,var(--vscode-focusBorder)); }
.draft-code-gutter [data-current] {
  color:var(--vscode-editorLineNumber-activeForeground,var(--vscode-editor-foreground));
  background:var(--vscode-editor-lineHighlightBackground,var(--vscode-list-hoverBackground,color-mix(in srgb,var(--vscode-focusBorder,#007acc) 14%,transparent)));
}
.draft-code-ink { position:absolute;inset:0;overflow:hidden;pointer-events:none; }
/* Colored glyphs sit above the textarea, so its selection is painted behind them instead of washing them out. */
.draft-code-lines { position:absolute;white-space:pre;tab-size:4;pointer-events:none;z-index:1; }
.draft-code-view #draftCompletions { z-index:2; }
.draft-code-block { position:absolute;inset-inline:0;display:none;box-sizing:border-box;
  background:color-mix(in srgb,var(--vscode-focusBorder,#007acc) 6%,transparent);
  border-inline-start:2px solid var(--vscode-editorBracketMatch-border,var(--vscode-focusBorder)); }
.draft-code-block[data-current] { display:block; }
::highlight(draft-range) { background-color:color-mix(in srgb,var(--vscode-focusBorder,#007acc) 16%,transparent); }
::highlight(draft-match) { background-color:var(--vscode-editorBracketMatch-background,color-mix(in srgb,var(--vscode-focusBorder,#007acc) 30%,transparent));
  text-decoration:underline 2px var(--vscode-editorBracketMatch-border,var(--vscode-focusBorder)); }
.draft-code-line { position:absolute;inset-inline:0;height:1lh;display:none; }
.draft-code-line[data-current] { display:block;background:var(--vscode-editor-lineHighlightBackground,var(--vscode-list-hoverBackground,color-mix(in srgb,var(--vscode-focusBorder,#007acc) 14%,transparent))); }
#draftEditor[data-code-range] #draftText {
  position:absolute;inset:0;margin:0;padding:var(--draft-padding);resize:none;border:0;
  width:100%;height:100%;box-sizing:border-box;font:inherit;font-variant-ligatures:inherit;font-kerning:inherit;
  white-space:pre;overflow:auto;tab-size:4;direction:ltr;
  color:var(--vscode-editor-foreground,var(--vscode-foreground));background:transparent;
  caret-color:var(--vscode-editorCursor-foreground,var(--vscode-editor-foreground,var(--vscode-foreground)));
}
.draft-code-surface[data-syntax] #draftText { color:transparent; }
/* The textarea paints line ends; the highlight recolors the selected colored glyphs themselves, focused or not. Both use
   one opaque color worked out from the theme (see selectionColors). */
.draft-code-surface[data-syntax] #draftText::selection { color:transparent;background:var(--draft-selection-background,Highlight); }
::highlight(draft-selection) { color:var(--draft-selection-foreground,HighlightText);background-color:var(--draft-selection-background,Highlight); }
.draft-code-surface:not([data-syntax]) .draft-code-lines { visibility:hidden; }
/* Webviews get no token colors, and the symbol icon colors for keyword, number and string are plain text in the
   default themes, so these use the debug and terminal theme colors, which differ in every theme kind. */
.draft-token-comment { color:var(--vscode-descriptionForeground,var(--vscode-editorCodeLens-foreground)); }
.draft-token-number { color:var(--vscode-debugTokenExpression-number,var(--vscode-symbolIcon-numberForeground,var(--vscode-editor-foreground))); }
.draft-token-string { color:var(--vscode-debugTokenExpression-string,var(--vscode-symbolIcon-stringForeground,var(--vscode-editor-foreground))); }
.draft-token-keyword { color:var(--vscode-debugTokenExpression-name,var(--vscode-symbolIcon-keywordForeground,var(--vscode-editor-foreground))); }
.draft-token-constant { color:var(--vscode-debugTokenExpression-boolean,var(--vscode-symbolIcon-constantForeground,var(--vscode-editor-foreground))); }
.draft-token-header { color:var(--vscode-textLink-foreground,var(--vscode-editor-foreground)); }
.draft-token-type { color:color-mix(in srgb,var(--vscode-symbolIcon-classForeground,var(--vscode-editor-foreground)) 65%,var(--vscode-editor-foreground,var(--vscode-foreground))); }
.draft-token-function { color:color-mix(in srgb,var(--vscode-terminal-ansiYellow,var(--vscode-symbolIcon-functionForeground,var(--vscode-editor-foreground))) 65%,var(--vscode-editor-foreground,var(--vscode-foreground))); }
.draft-token-variable { color:var(--vscode-symbolIcon-variableForeground,var(--vscode-editor-foreground)); }
@media(forced-colors:active) {
  #draftEditor[data-code-range] #draftText { color:CanvasText; }
  .draft-code-surface .draft-code-lines { visibility:hidden; }
  .draft-code-surface[data-syntax] #draftText::selection { color:HighlightText;background:Highlight; }
  .draft-code-gutter [data-current] { outline:1px solid Highlight;outline-offset:-1px; }
  .draft-code-line[data-current] { outline:1px solid Highlight;outline-offset:-1px; }
  .draft-code-block { border-color:Highlight; }
  .draft-code-gutter [data-block] { border-inline-end:2px solid Highlight; }
}
/* LIVE warnings: the lost link and the kept text. A sign and a border as well as colour; the empty alternative text
   keeps the sign out of what is read aloud. */
#draftNotice[data-live-warning], #liveHeld:not([hidden]) {
  border:2px solid var(--vscode-inputValidation-warningBorder,var(--vscode-editorWarning-foreground,#cca700));
  border-inline-start-width:6px; padding:4px 8px;
  color:var(--vscode-inputValidation-warningForeground,var(--vscode-foreground));
  background:var(--vscode-inputValidation-warningBackground,transparent);
}
#draftNotice[data-live-warning]::before, #liveHeld:not([hidden])::before { content:"\\26A0" / ""; margin-inline-end:6px;font-weight:700; }
@media(forced-colors:active) {
  #draftNotice[data-live-warning], #liveHeld:not([hidden]) { border-color:CanvasText; }
}
`;

function mount(area, grammar, ops) {
  const surface = area.closest('.draft-code-surface');
  const gutter = surface.querySelector('.draft-code-gutter');
  const ink = surface.querySelector('.draft-code-ink');
  const text = surface.querySelector('.draft-code-lines');
  const currentLine = surface.querySelector('.draft-code-line');
  const block = surface.querySelector('.draft-code-block');
  const stringRule = { role:'string', regex:/"(?:\\.|[^"\\])*($|")/gd, group:0 };
  const compiled = Object.fromEntries(Object.entries(grammar).map(([language, patterns]) => [language,
    [stringRule,...patterns.map(([role,match,group=0,afterEquals]) => ({
      role,group,afterEquals,regex:new RegExp(match.replace(/^\(\?i\)/,''),match.startsWith('(?i)')?'gid':'gd')
    }))]]));
  let from, draft, value, lines = [], lineAt = 0, language, rendered = '', scheduled = false,
      incompatible = false, composing = false, masked = null, headers = [], starts = [];
  const px = number => number + 'px';

  function appendLine(parent, line, number) {
    const syntax = compiled[language];
    // A partial first source line has no reliable left-hand grammar context.
    if (!syntax || line.length > 8192 || number === 0 && draft.sourceColumn > 0) {
      parent.append(document.createTextNode(line));
      return;
    }
    const equals = line.indexOf('=');
    const matches = syntax.flatMap(({role,group,afterEquals,regex}) => [...line.matchAll(regex)]
      .filter(match=>match[group]&&(!afterEquals||equals>=0&&match.index>equals))
      .map(match=>({ from:match.indices[group][0], value:match[group], role })));
    matches.sort((a,b)=>a.from-b.from);
    let at = 0;
    for (const {from,value,role} of matches) {
      if (from < at) continue;
      if (from > at) parent.append(document.createTextNode(line.slice(at,from)));
      const span = document.createElement('span');
      span.className = 'draft-token-' + role;
      span.textContent = value;
      parent.append(span);
      at = from + value.length;
    }
    if (at < line.length) parent.append(document.createTextNode(line.slice(at)));
  }

  // Comments and strings blanked, and the section header rows.
  function scan() {
    masked = ops.maskCode(value,language);
    const isHeader = language === 'zss' ? /^\s*\[\s*(?:statedef|statedefunder|function)\b/i : /^\s*\[\s*state(?:def)?\b/i;
    starts = [0];
    headers = [];
    lines.forEach((line,i)=>{ starts.push(starts[i]+line.length+1); if (isHeader.test(line)) headers.push(i); });
  }
  const rowOf = offset => { let low=0,high=lines.length-1; while(low<high){const mid=(low+high+1)>>1;if(starts[mid]<=offset)low=mid;else high=mid-1;} return low; };
  // Rows of the innermost ZSS brace block around the caret, else of its [StateDef] or [State] section.
  function currentBlock() {
    const caret = area.selectionDirection==='backward' ? area.selectionStart : area.selectionEnd;
    if (language === 'zss') {
      let depth = 0;
      for (let i=caret-1;i>=0;i--) {
        if (masked[i]==='}') depth++;
        else if (masked[i]==='{') {
          if (depth) { depth--; continue; }
          const close = ops.bracketPairs(value,language).get(i);
          return [rowOf(i), close === undefined ? lines.length-1 : rowOf(close)];
        }
      }
    }
    const row = rowOf(caret), first = headers.filter(i=>i<=row).pop();
    if (first === undefined) return null;
    let last = (headers.find(i=>i>row) ?? lines.length)-1;
    while (last>row && !lines[last].trim()) last--;
    return [first,last];
  }
  // The theme's selection colors, kept when legible (4.5:1) and otherwise given a readable foreground. Translucent
  // backgrounds are flattened onto the editor background. Recomputed only when a theme color changes.
  const probe = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  let themed = '';
  function selectionColors(focused) {
    const root = getComputedStyle(area), read = name => root.getPropertyValue('--vscode-'+name).trim();
    const raw = [getComputedStyle(surface).backgroundColor,read('editor-selectionBackground'),read('editor-selectionForeground'),
      read('editor-inactiveSelectionBackground'),root.color,focused];
    const key = raw.join('|');
    if (key === themed) return;
    themed = key;
    const [base,selection,foreground,inactive,text] = raw;
    const flat = (...colors) => {
      probe.fillStyle='#000';
      probe.fillRect(0,0,1,1);
      for (const color of colors) if (color && CSS.supports('color',color)) { probe.fillStyle=color; probe.fillRect(0,0,1,1); }
      return [...probe.getImageData(0,0,1,1).data].slice(0,3);
    };
    const light = rgb => rgb.map(v=>v/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
    const ratio = (a,b) => (Math.max(light(a),light(b))+0.05)/(Math.min(light(a),light(b))+0.05);
    const active = flat(base,selection||'rgba(90,155,219,0.45)');
    let back = active;
    if (!focused) {
      back = flat(base,inactive||selection||'rgba(90,155,219,0.45)');
      // An inactive selection must still look different from an active one.
      if (!inactive || back.join()===active.join()) back = flat(base,'rgba('+active.join()+',0.55)');
    }
    const ink = [foreground,text].filter(color=>color&&CSS.supports('color',color)).map(color=>flat('rgb('+back.join()+')',color))
      .find(color=>ratio(color,back)>=4.5) || (ratio([0,0,0],back)>=ratio([255,255,255],back)?[0,0,0]:[255,255,255]);
    document.documentElement.style.setProperty('--draft-selection-background','rgb('+back.join()+')');
    document.documentElement.style.setProperty('--draft-selection-foreground','rgb('+ink.join()+')');
  }
  // Highlight ranges over the colored rows: no element is added or moved, so text metrics cannot change.
  function highlight(first, rows) {
    if (typeof Highlight !== 'function' || !CSS.highlights) return;
    CSS.highlights.delete('draft-match');
    CSS.highlights.delete('draft-range');
    CSS.highlights.delete('draft-selection');
    if (!rows.length) return;
    const selected = area.selectionStart !== area.selectionEnd;
    const pair = selected ? null : ops.matchBracket(value,area.selectionStart,language);
    if (!selected && !pair) return;
    const point = (row, column) => {
      const walker = document.createTreeWalker(rows[row],NodeFilter.SHOW_TEXT);
      let node, left = column;
      while ((node = walker.nextNode())) { if (left <= node.length) return [node,left]; left -= node.length; }
      return [rows[row],rows[row].childNodes.length];
    };
    const ranges = (from, to) => {
      const found = [];
      for (let i=Math.max(first,rowOf(from));i<first+rows.length&&starts[i]<to;i++) {
        const a = Math.max(0,from-starts[i]), b = Math.min(lines[i].length,to-starts[i]);
        if (a >= b) continue;
        const range = document.createRange();
        range.setStart(...point(i-first,a));
        range.setEnd(...point(i-first,b));
        found.push(range);
      }
      return found;
    };
    if (selected) {
      CSS.highlights.set('draft-selection',new Highlight(...ranges(area.selectionStart,area.selectionEnd)));
      return;
    }
    const low = Math.min(pair.from,pair.to), high = Math.max(pair.from,pair.to);
    CSS.highlights.set('draft-match',new Highlight(...ranges(low,low+1),...ranges(high,high+1)));
    CSS.highlights.set('draft-range',new Highlight(...ranges(low+1,high)));
  }

  function paint() {
    scheduled = false;
    if (!draft || !area.clientHeight) { highlight(0,[]); return; }
    const css = getComputedStyle(area), height = parseFloat(css.lineHeight), top = parseFloat(css.paddingTop), left = parseFloat(css.paddingLeft);
    if (!(height > 0)) return;
    const y = top - area.scrollTop;
    const first = Math.max(0,Math.floor(-y/height)), last = Math.min(lines.length,Math.ceil((area.clientHeight-y)/height)+1);
    const markup = Boolean(compiled[language]&&!incompatible&&!composing);
    surface.toggleAttribute('data-syntax',markup);
    ink.style.width=px(area.clientWidth);
    ink.style.height=px(area.clientHeight);
    gutter.style.maxHeight=px(area.clientHeight);
    currentLine.style.top=px(y+lineAt*height);
    currentLine.toggleAttribute('data-current',lineAt>=first&&lineAt<last);
    if (masked === null) scan();
    const around = compiled[language] && !incompatible ? currentBlock() : null;
    block.toggleAttribute('data-current',Boolean(around));
    if (around) { block.style.top=px(y+around[0]*height); block.style.height=px((around[1]-around[0]+1)*height); }
    text.style.top=px(y+first*height);
    text.style.left=px(left-area.scrollLeft);
    const key = [first,last,markup].join(':');
    if (rendered !== key) {
      rendered = key;
      const glyphs = document.createDocumentFragment(), numbers = document.createDocumentFragment();
      for (let i=first;i<last;i++) {
        const number = document.createElement('div');
        number.dataset.draftRow = String(i);
        number.textContent = String(draft.line+i+1);
        numbers.append(number);
        if (markup) {
          const row = document.createElement('div');
          row.style.height=px(height);
          appendLine(row,lines[i],i);
          glyphs.append(row);
        }
      }
      gutter.replaceChildren(numbers);
      text.replaceChildren(glyphs);
    }
    for (const node of gutter.children) {
      const i=Number(node.dataset.draftRow);
      node.style.top=px(y+i*height);
      node.toggleAttribute('data-current',i===lineAt);
      node.toggleAttribute('data-block',Boolean(around)&&i>=around[0]&&i<=around[1]);
    }
    selectionColors(document.activeElement===area&&document.hasFocus());
    highlight(first,markup?[...text.children]:[]);
  }
  function schedule() { if (!scheduled) { scheduled=true; requestAnimationFrame(paint); } }
  for (const type of ['scroll','keyup','click','select','selectionchange']) area.addEventListener(type,schedule);
  area.addEventListener('compositionstart',()=>{composing=true;surface.removeAttribute('data-syntax');schedule();});
  area.addEventListener('compositionend',()=>{composing=false;schedule();});
  new ResizeObserver(schedule).observe(area);
  for (const type of ['focus','blur']) { area.addEventListener(type,schedule); window.addEventListener(type,schedule); }
  // A theme change rewrites the root's variables or the body's class.
  const themeChange = new MutationObserver(schedule);
  themeChange.observe(document.documentElement,{attributes:true,attributeFilter:['style','class']});
  themeChange.observe(document.body,{attributes:true,attributeFilter:['style','class']});
  return function update(next, position, reveal) {
    // Live lines can move in the file without the draft or its text changing.
    if (value !== area.value || draft !== next || from !== next.line) {
      from = next.line;
      value=area.value;
      draft=next;
      lines=value.split('\n');
      language=next.languageId;
      rendered='';
      masked=null;
      incompatible=/[\u0590-\u08FF\u200E\u200F\u2028-\u202E\u2066-\u2069]/u.test(value);
      surface.style.setProperty('--draft-gutter-digits',String(next.line+lines.length).length);
    }
    lineAt=position.line;
    if (reveal && area.clientHeight) {
      const css=getComputedStyle(area),height=parseFloat(css.lineHeight);
      const top=parseFloat(css.paddingTop)+lineAt*height,bottom=top+height;
      if (top<area.scrollTop) area.scrollTop=top;
      else if (bottom>area.scrollTop+area.clientHeight) area.scrollTop=bottom-area.clientHeight;
      if (position.column===0) area.scrollLeft=0;
    }
    const sourceColumn=(position.line===0 ? next.sourceColumn||0 : 0)+position.column+1;
    schedule();
    return 'Draft line '+(position.line+1)+' of '+lines.length+', column '+(position.column+1)+
      ' · source position '+(next.line+position.line+1)+':'+sourceColumn+
      (value!==(next.originalText??next.text)?' (with draft changes)':'');
  };
}

function clientScript() {
  return '(' + mount.toString() + ')(area,' + JSON.stringify(rules) + ',ops)';
}

module.exports = { style, icons, clientScript };

