'use strict';

// Read-only preview of the sprite and AIR Action a portrait role authors, from the saved files only. It draws with the
// comparison viewer's frame builder and the AIR timing and drawing runtimes. It is not a game render: nothing from the
// screenpack, fight screen or match is read or applied.
const { build, bounds } = require('./viewer_animation_comparison');
const { spriteDataUri } = require('./sff_reader');
const { runtime: visualRuntime } = require('./air_visual');
const { runtime: playbackRuntime } = require('./air_playback');

const LIMITS = { side: 2048, pixels: 4000000, total: 8000000, sprites: 64, frames: 512 };
// Only roles whose documented order names the character sprite after the character animation.
const FALLBACK = /character animation, (then )?character sprite|else the character face\.spr/i;

// images is the list of distinct sprites a picture needs.
function tooLarge(images) {
  if (images.length > LIMITS.sprites) return 'More than ' + LIMITS.sprites + ' sprites; open it in its Viewer.';
  let total = 0;
  for (const sprite of images) {
    const pixels = sprite.width * sprite.height;
    if (!(sprite.width > 0 && sprite.height > 0)) return 'Sprite ' + sprite.group + ',' + sprite.number + ' is empty.';
    if (sprite.width > LIMITS.side || sprite.height > LIMITS.side || pixels > LIMITS.pixels) return 'Sprite ' + sprite.group + ',' + sprite.number + ' is too large to preview here.';
    total += pixels;
  }
  return total > LIMITS.total ? 'The sprites are too large to preview here.' : '';
}

function still(archive, reference, label) {
  const sprite = archive.sprites[reference.physicalIndex];
  const reason = tooLarge([sprite]);
  if (reason) return { reason };
  const identity = sprite.group + ',' + sprite.number;
  return { label, reason: '', model: { loopStart: 0,
    frames: [{ identity, group: sprite.group, x: 0, y: 0, rawTime: -1, flags: '', scaleX: 1, scaleY: 1, angle: 0, blend: '', interpolate: [], clsn1: [], clsn2: [] }],
    images: { [identity]: { media: spriteDataUri(archive, sprite), width: sprite.width, height: sprite.height, axisX: sprite.axisX, axisY: sprite.axisY } } } };
}

function moving(archive, air, actions, number, label) {
  const action = actions.find(item => item.number === number);
  if (!action.frames.length) return { reason: 'Action ' + number + ' has no frames.', noFrames: true };
  if (action.frames.length > LIMITS.frames) return { reason: 'More than ' + LIMITS.frames + ' frames; open it in the AIR Viewer.' };
  const bySprite = new Map();
  for (const sprite of archive.sprites) { const key = sprite.group + ',' + sprite.number; bySprite.set(key, [...(bySprite.get(key) || []), sprite]); }
  const used = [...new Set(action.frames.filter(frame => frame.group >= 0).map(frame => frame.group + ',' + frame.index))];
  const found = used.filter(key => bySprite.has(key));
  if (used.length && !found.length) return { reason: 'The SFF has none of the sprites Action ' + number + ' names: ' + used.slice(0, 8).join('; ') + '.' };
  const reason = tooLarge(found.map(key => bySprite.get(key)[0]));
  if (reason) return { reason };
  const model = build(air, number, archive, spriteDataUri);
  const notes = [];
  if (model.missing.length) notes.push('Frames naming sprites the SFF does not have are blank: ' + model.missing.slice(0, 8).join('; ') + '.');
  const repeated = found.filter(key => bySprite.get(key).length > 1);
  if (repeated.length) notes.push('Ambiguous: more than one sprite is numbered ' + repeated.slice(0, 8).join('; ') + '; the first is drawn.');
  return { label, reason: '', model, notes };
}

// resources: for each of spr and anim, { authored, value, target, reason }; target is what the matching jump would open
// and is absent whenever that jump is refused.
function preview({ archive, air, actions, definition, resources, authored, unavailable }) {
  const result = { empty: '', sprite: null, anim: null, notes: [] };
  const { spr, anim } = resources;
  if (!spr.authored && !anim.authored) {
    // Where the role cannot be read, say why instead of claiming nothing is authored.
    result.empty = unavailable || 'No authored spr or anim for this role, so there is nothing to show.';
    return result;
  }
  const attempt = make => { try { return make(); } catch (error) { return { reason: 'Could not decode: ' + error.message }; } };
  result.sprite = !spr.authored ? { reason: 'spr is not declared.' } : !spr.target ? { reason: spr.reason } :
    attempt(() => still(archive, spr.target.reference, spr.target.label));
  result.anim = !anim.authored ? { reason: 'anim is not declared.' } : !anim.target ? { reason: anim.reason } :
    attempt(() => moving(archive, air, actions, anim.target.action, anim.target.label));
  const absent = anim.authored && !anim.target && (actions === null || !actions.some(item => item.number === anim.value)) || result.anim.noFrames && definition.role === 'lifebar.face';
  if (absent && anim.usable && result.sprite.model && FALLBACK.test(definition.precedence))
    result.anim.reason += ' The documented order then falls back to the character sprite, shown as ' + spr.target.label + '.';
  delete result.anim.noFrames;
  result.notes = ['Saved files only, at the last inspection. This is not a game render.',
    'The screenpack or fight screen is not read: its offset, scale, layer, window, applypal and fallback portraits are unknown.',
    'Colours are the palette the SFF stores for each sprite. The palette used in a match is unknown here.',
    ...(authored.length ? ['Declared but not applied here: ' + authored.join('; ') + '.'] : []),
    ...(result.anim.notes || [])];
  delete result.anim.notes;
  return result;
}

function style() {
  return '.po-pv{display:flex;flex-wrap:wrap;gap:8px}.po-pv figure{margin:0;width:200px;max-width:100%}.po-pv canvas{width:100%;background:#132033;display:block}' +
    '.po-pv figcaption,.po-pv p{overflow-wrap:anywhere;margin:2px 0}';
}

function markup() {
  const figure = (key, title, controls) => `<figure id="po-pv-${key}" aria-label="${title}"><figcaption></figcaption>` +
    `<canvas width="200" height="200" role="img" hidden></canvas>${controls}<p></p></figure>`;
  return '<section id="po-pv" aria-label="Portrait preview" hidden><p id="po-pv-empty"></p><div class="po-pv">' + figure('sprite', 'Authored sprite', '') +
    figure('anim', 'Authored AIR Action', '<button type="button" id="po-pv-play" hidden>Play</button><button type="button" id="po-pv-restart" hidden>Restart</button><span id="po-pv-tick"></span>') +
    '</div><ul id="po-pv-notes"></ul></section>';
}

// Runs in the page. show(null) removes every picture and stops playback.
function view(host, visual, playback, bounds) {
  if (!host) return () => {};
  const $ = id => host.querySelector('#po-pv-' + id);
  const root = host.querySelector('#po-pv'), play = $('play'), restart = $('restart');
  let shown = '', epoch = 0, side = null, tick = 0, playing = false, last = 0, request = 0;
  const draw = (canvas, model, images, at) => {
    const context = canvas.getContext('2d'), position = playback.locate(model, at), box = bounds(model, visual);
    const scale = Math.min(180 / Math.max(1, box.right - box.left), 180 / Math.max(1, box.bottom - box.top), 4);
    const frame = visual.sample(model, position.index, position.elapsed), image = images[frame.identity];
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.translate(100 - (box.left + box.right) * scale / 2, 100 - (box.top + box.bottom) * scale / 2);
    context.scale(scale, scale);
    context.imageSmoothingEnabled = false;
    if (image) visual.drawSprite(context, image, model.images[frame.identity], frame);
    context.restore();
    return position.index;
  };
  const stop = () => { playing = false; play.textContent = 'Play'; cancelAnimationFrame(request); };
  const paint = () => {
    if (side) $('tick').textContent = 'Frame ' + (draw(side.canvas, side.model, side.images, tick) + 1) + ' of ' + side.model.frames.length;
  };
  const step = now => {
    if (!playing) return;
    if (!host.open || !side) { stop(); return; }
    tick += Math.min(250, Math.max(0, now - last)) * 60 / 1000;
    last = now;
    paint();
    request = requestAnimationFrame(step);
  };
  play.onclick = () => {
    if (playing) { stop(); return; }
    playing = true; play.textContent = 'Pause'; last = performance.now(); request = requestAnimationFrame(step);
  };
  restart.onclick = () => { stop(); tick = 0; paint(); };
  host.addEventListener('toggle', () => { if (!host.open) stop(); });
  return function show(data) {
    const key = data ? JSON.stringify(data) : '';
    // The same content again (after a jump or a review) keeps the current frame.
    if (key === shown) return;
    shown = key;
    const current = ++epoch;
    stop(); side = null; tick = 0;
    root.hidden = !data;
    $('empty').textContent = data?.empty || '';
    $('notes').replaceChildren(...(data?.notes || []).map(line => Object.assign(document.createElement('li'), { textContent: line })));
    play.hidden = restart.hidden = true;
    $('tick').textContent = '';
    for (const which of ['sprite', 'anim']) {
      const figure = $(which), item = data?.[which], canvas = figure.querySelector('canvas');
      figure.hidden = !item;
      canvas.hidden = true;
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      figure.querySelector('figcaption').textContent = item?.label || (which === 'sprite' ? 'Sprite' : 'AIR Action');
      figure.querySelector('p').textContent = item?.reason || '';
      if (!item?.model) continue;
      canvas.setAttribute('aria-label', 'Preview of ' + item.label);
      const images = {};
      Promise.all(Object.entries(item.model.images).map(([id, info]) => new Promise(resolve => {
        const image = new Image();
        image.onload = () => { images[id] = image; resolve(); };
        image.onerror = () => { figure.querySelector('p').textContent = 'Sprite ' + id + ' could not be decoded.'; resolve(); };
        image.src = info.media;
      }))).then(() => {
        if (current !== epoch) return;
        canvas.hidden = false;
        if (which === 'sprite') { draw(canvas, item.model, images, 0); return; }
        side = { canvas, model: item.model, images };
        play.hidden = restart.hidden = false;
        paint();
      });
    }
  };
}

// The arguments view() needs, as page source.
function client() {
  return `(${view.toString()})(document.getElementById('portraitEdit'),(${visualRuntime.toString()})(),(${playbackRuntime.toString()})(),${bounds.toString()})`;
}

module.exports = { preview, markup, style, client, LIMITS };
