'use strict';

// Turns IKEMEN's wiki Markdown and IKEMaker's own guides into HTML for the offline reader. The result is not trusted:
// the reader keeps only known elements and attributes when it builds the page.
const TAG = /^<\/?(?:a|b|br|center|code|dd|del|details|div|dl|dt|em|h[1-6]|hr|i|img|kbd|li|ol|p|pre|q|small|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|tt|u|ul)(?=[\s/>])[^<>]*>/i;
const escape = text => String(text).replace(/&(?!(?:#\d+|#x[\da-f]+|\w+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = text => text.replace(/<[^>]*>/g, '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

function inline(source) {
  const kept = [], keep = html => `\u0000${kept.push(html) - 1}\u0000`, text = String(source).replace(/\u0000/g, '');
  let out = '';
  for (let at = 0; at < text.length;) {
    const rest = text.slice(at), code = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest), tag = TAG.exec(rest);
    if (code) { out += keep(`<code>${escape(code[2].trim())}</code>`); at += code[0].length; }
    else if (/^<!--/.test(rest)) { const end = rest.indexOf('-->'); at += end < 0 ? rest.length : end + 3; }
    else if (tag) { out += keep(tag[0]); at += tag[0].length; }
    else if (/^<https?:\/\/[^\s<>]+>/.test(rest)) { const url = rest.slice(1, rest.indexOf('>')); out += keep(`<a href="${escape(url)}">${escape(url)}</a>`); at += url.length + 2; }
    else if (/^\\[\\`*_{}[\]()#+.!|<>~-]/.test(rest)) { out += keep(escape(rest[1])); at += 2; }
    else { out += escape(text[at]); at += 1; }
  }
  const target = value => value.replace(/\s+(?:&quot;|').*$/, '').replace(/^&lt;|&gt;$/g, '');
  out = out.replace(/!\[([^\]]*)\]\(((?:[^()\s]|\([^()]*\))+(?:\s+&quot;.*?&quot;)?)\)/g, (_, alt, url) => keep(`<img alt="${alt}" src="${target(url)}">`))
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(((?:[^()\s]|\([^()]*\))+(?:\s+&quot;.*?&quot;)?)\)/g, (_, label, url) => `${keep(`<a href="${target(url)}">`)}${label}${keep('</a>')}`)
    .replace(/(^|[\s(])(https?:\/\/[^\s<>()\u0000]+[^\s<>().,;:!?\u0000])/g, (_, before, url) => `${before}${keep(`<a href="${url}">${url}</a>`)}`)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/\*(?=[^\s*])([\s\S]*?[^\s*])\*/g, '<em>$1</em>').replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>').replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
    .replace(/ {2,}\n/g, '<br>\n');
  while (/\u0000\d+\u0000/.test(out)) out = out.replace(/\u0000(\d+)\u0000/g, (_, index) => kept[index]);
  return out;
}

const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/, FENCE = /^\s{0,3}(`{3,}|~{3,})/, RULE = /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/, HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/, DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const width = line => /^\s*/.exec(line.replace(/\t/g, '    '))[0].length;
function cells(line) { return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|')); }

function blocks(lines, used, depth = 0) {
  const out = [];
  for (let at = 0; at < lines.length;) {
    const line = lines[at];
    if (!line.trim()) { at += 1; continue; }
    const fence = FENCE.exec(line), head = HEAD.exec(line), item = ITEM.exec(line);
    if (fence) {
      const body = []; at += 1;
      while (at < lines.length && !lines[at].trim().startsWith(fence[1])) body.push(lines[at++]);
      at += 1; out.push(`<pre><code>${escape(body.join('\n'))}</code></pre>`); continue;
    }
    if (head) {
      const html = inline(head[2]), base = slug(html), count = used.get(base) || 0; used.set(base, count + 1);
      out.push(`<h${head[1].length} id="${escape(count ? `${base}-${count}` : base)}">${html}</h${head[1].length}>`); at += 1; continue;
    }
    if (RULE.test(line)) { out.push('<hr>'); at += 1; continue; }
    if (line.includes('|') && DIVIDER.test(lines[at + 1] || '') && lines[at + 1].includes('-')) {
      const top = cells(line), rows = []; at += 2;
      while (at < lines.length && lines[at].trim() && lines[at].includes('|')) rows.push(cells(lines[at++]));
      out.push(`<table><thead><tr>${top.map(cell => `<th>${inline(cell)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${top.map((_, index) => `<td>${inline(row[index] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const body = []; while (at < lines.length && lines[at].trim() && (/^\s{0,3}>/.test(lines[at]) || body.length && !HEAD.test(lines[at]) && !ITEM.test(lines[at]))) body.push(lines[at++].replace(/^\s{0,3}> ?/, ''));
      out.push(`<blockquote>${depth < 12 ? blocks(body, used, depth + 1) : escape(body.join('\n'))}</blockquote>`); continue;
    }
    if (item && depth < 12) {
      const base = width(line), ordered = /\d/.test(item[2]), entries = []; let loose = false;
      while (at < lines.length) {
        const next = ITEM.exec(lines[at]);
        if (!next || width(lines[at]) > base + 1 || width(lines[at]) < base || /\d/.test(next[2]) !== ordered || RULE.test(lines[at])) break;
        const body = [next[4]], inner = base + next[2].length + 1; at += 1;
        while (at < lines.length) {
          const row = lines[at];
          if (!row.trim()) { if (at + 1 < lines.length && lines[at + 1].trim() && width(lines[at + 1]) > base + 1) { body.push(''); at += 1; loose = true; continue; } if (ITEM.test(lines[at + 1] || '') && width(lines[at + 1]) === base) at += 1; break; }
          if (width(row) <= base + 1 && (ITEM.test(row) || HEAD.test(row) || FENCE.test(row) || RULE.test(row))) break;
          body.push(row.replace(/\t/g, '    ').slice(Math.min(width(row), inner))); at += 1;
        }
        entries.push(body);
      }
      if (!entries.length) { out.push(`<p>${inline(line)}</p>`); at += 1; continue; }
      const start = ordered ? Number.parseInt(item[2], 10) : 1;
      out.push(`<${ordered ? 'ol' : 'ul'}${ordered && start !== 1 ? ` start="${start}"` : ''}>${entries.map(body => { const html = blocks(body, used, depth + 1); return `<li>${loose ? html : html.replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`; }).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    if (/^(?: {4}|\t)/.test(line)) { const body = []; while (at < lines.length && (/^(?: {4}|\t)/.test(lines[at]) || !lines[at].trim() && /^(?: {4}|\t)/.test(lines[at + 1] || ''))) body.push(lines[at++].replace(/^(?: {4}|\t)/, '')); out.push(`<pre><code>${escape(body.join('\n'))}</code></pre>`); continue; }
    if (/^\s{0,3}<(?:\/?(?:details|div|table|center|dl|ul|ol|p|pre|h[1-6])[\s>]|!--)/i.test(line)) { const body = []; while (at < lines.length && lines[at].trim()) body.push(lines[at++]); out.push(inline(body.join('\n'))); continue; }
    const body = [line]; at += 1;
    while (at < lines.length && lines[at].trim() && !HEAD.test(lines[at]) && !FENCE.test(lines[at]) && !RULE.test(lines[at]) && !/^\s{0,3}>/.test(lines[at]) && !ITEM.test(lines[at]) && !(lines[at].includes('|') && DIVIDER.test(lines[at + 1] || ''))) {
      if (/^\s{0,3}=+\s*$/.test(lines[at])) break;
      body.push(lines[at++]);
    }
    if (/^\s{0,3}=+\s*$/.test(lines[at] || '')) { at += 1; const html = inline(body.join('\n')); out.push(`<h1 id="${escape(slug(html))}">${html}</h1>`); }
    else out.push(`<p>${inline(body.join('\n'))}</p>`);
  }
  return out.join('\n');
}
const toHtml = text => blocks(String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/), new Map());
module.exports = { toHtml, inline, slug, escape };
