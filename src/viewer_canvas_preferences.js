'use strict';

function normalize(value = {}) {
  if (!value || typeof value !== 'object') value = {};
  const styles = ['studio', 'full', 'outlined', 'short', 'dashed', 'none'];
  return {
    style: styles.includes(value.style) ? value.style : 'full',
    color: /^#[0-9a-f]{6}$/i.test(value.color || '') ? value.color.toLowerCase() : '',
    width: Number.isFinite(Number(value.width)) ? Math.max(.5, Math.min(8, Number(value.width))) : 1
  };
}

function read(vscode, filename, defaultStyle) {
  if (defaultStyle) {
    const config = vscode.workspace?.getConfiguration?.('ikemenZss', filename && vscode.Uri?.file ? vscode.Uri.file(filename) : undefined);
    const setting = config?.inspect?.('viewer.crosshair');
    const explicit = setting && [setting.globalValue, setting.workspaceValue, setting.workspaceFolderValue].some(v => v?.style);
    const value = normalize(config?.get('viewer.crosshair', {}));
    if (setting && !explicit) value.style = defaultStyle;
    if (!setting && !config?.get('viewer.crosshair')?.style) value.style = defaultStyle;
    return value;
  }
  return normalize(vscode.workspace?.getConfiguration?.('ikemenZss', filename && vscode.Uri?.file ? vscode.Uri.file(filename) : undefined)?.get('viewer.crosshair', {}));
}

function drawCrosshair(ctx, width, height, x, y, preferences, fallbackColor) {
  if (preferences.style === 'none') return;
  ctx.save();
  ctx.strokeStyle = preferences.color || fallbackColor;
  ctx.lineWidth = preferences.width;
  ctx.setLineDash(preferences.style === 'dashed' ? [6, 4] : []);
  ctx.beginPath();
  if (preferences.style === 'studio') {
    // Fixed screen size. The light outer stroke stays visible over dark sprites.
    ctx.moveTo(x - 13, y); ctx.lineTo(x + 13, y);
    ctx.moveTo(x, y - 13); ctx.lineTo(x, y + 13);
    ctx.lineCap = 'square';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = preferences.width + 5;
    ctx.stroke();
    ctx.strokeStyle = preferences.color || '#080808';
    ctx.lineWidth = preferences.width + 1;
  } else if (preferences.style === 'outlined' || preferences.style === 'short') {
    ctx.moveTo(x - 12, y); ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12); ctx.lineTo(x, y + 12);
  } else {
    ctx.moveTo(x, 0); ctx.lineTo(x, height);
    ctx.moveTo(0, y); ctx.lineTo(width, y);
  }
  if (preferences.style === 'outlined') {
    ctx.lineCap = 'square';
    ctx.strokeStyle = '#141a20';
    ctx.lineWidth = preferences.width + 3;
    ctx.stroke();
    ctx.strokeStyle = preferences.color || '#f9fbff';
    ctx.lineWidth = preferences.width;
  }
  ctx.stroke();
  ctx.restore();
}

function normalizeAppearance(value) {
  const source = value && typeof value === 'object' ? value : {};
  const style = ['studio', 'full', 'outlined', 'short', 'dashed', 'none'].includes(source.originStyle) ? source.originStyle : '';
  return { originStyle: style, grid: source.grid === true, bounds: typeof source.bounds === 'boolean' ? source.bounds : undefined,
    outline: source.outline === 'fixed' ? 'fixed' : 'auto', sheet: source.sheet === true, solid: source.solid === true };
}

function appearanceRuntime(normalizeAppearance) {
  function paintPreset(ctx, mode) {
    const { width, height } = ctx.canvas;
    if (mode === 'ff-blue') {
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, '#384755');
      gradient.addColorStop(1, '#5d83a5');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
    } else if (mode === 'checker') {
      ctx.fillStyle = '#303030';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#3c3c3c';
      for (let y = 0; y < height; y += 20) {
        for (let x = y % 40; x < width; x += 40) ctx.fillRect(x, y, 20, 20);
      }
    }
  }

  // Fighter Factory Studio Dark preview: only the normal dark theme while viewer color coding is unset.
  function studioTheme() {
    const theme = document.body.classList;
    return theme.contains('vscode-dark') && !theme.contains('vscode-high-contrast') && !matchMedia('(forced-colors: active)').matches
      && !document.querySelector('.viewer-toolbar-options[data-viewer-colors-chosen]');
  }

  function watchStudio(redraw) {
    let was = studioTheme();
    const sync = () => { if (studioTheme() !== was) { was = !was; redraw(); } };
    new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    matchMedia('(forced-colors: active)').addEventListener('change', sync);
    // The header's Theme choice.
    document.addEventListener('ikmPresentationChanged', sync);
  }

  // Sky below the 22px ruler, then a darker ground from 29px above the origin that fades into the sky color.
  function paintStudioBackdrop(ctx, originY) {
    const { width, height } = ctx.canvas;
    const fade = (top, fillTop, stops, end = '#6092c7') => {
      const gradient = ctx.createLinearGradient(0, top, 0, height);
      for (const [at, color] of stops) gradient.addColorStop(at, color);
      gradient.addColorStop(1, end);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, fillTop, width, height - fillTop);
    };
    fade(22, 0, [[0, '#3f4d5e'], [.221, '#465d78'], [.44, '#4f7196'], [.719, '#5985b5'], [.781, '#5a88b9']]);
    const ground = Math.round(originY) - 29;
    if (ground >= height) return;
    // Multiplied: the screenshot's #5a88b9 sky becomes #495f7f at the ground's edge and is unshaded at the bottom.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    fade(ground, ground, [[0, '#cfb2af'], [.19, '#d8bebb']], '#ffffff');
    ctx.restore();
  }

  // Same line positions as the viewers' own grids, two pixels wide and snapped to whole pixels.
  function paintStudioGrid(ctx, originX, originY, step) {
    const { width, height } = ctx.canvas;
    ctx.save();
    ctx.fillStyle = '#6193ca';
    for (let x = originX % step; x < width; x += step) ctx.fillRect(Math.round(x) - 1, 0, 2, height);
    for (let y = originY % step; y < height; y += step) ctx.fillRect(0, Math.round(y) - 1, width, 2);
    ctx.restore();
  }

  function sheetColor(fill) {
    const hex = /^#([0-9a-f]{6})$/i.exec(fill);
    const rgb = hex ? hex[1].match(/../g).map(channel => parseInt(channel,16)) : (/^rgb\(([\d ,]+)\)$/.exec(fill)?.[1] || '').split(',').map(Number);
    return rgb.length === 3 && rgb[0]*.2126 + rgb[1]*.7152 + rgb[2]*.0722 > 144 ? [26,36,51] : [215,231,248];
  }

  function corners(placement) {
    const { image, matrix, x, y } = placement;
    return [[x, y], [x + image.width, y], [x + image.width, y + image.height], [x, y + image.height]]
      .map(([px, py]) => ({ x: matrix.a * px + matrix.c * py + matrix.e, y: matrix.b * px + matrix.d * py + matrix.f }));
  }

  function drawBounds(ctx, placement, style, primary = true) {
    if (!placement) return;
    const points = corners(placement);
    ctx.save();
    ctx.setLineDash(primary ? [] : [5, 4]);
    ctx.beginPath();
    points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
    ctx.closePath();
    if (style === 'auto') {
      ctx.strokeStyle = '#111820';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = '#f6f8fa';
      ctx.lineWidth = 1;
    } else {
      ctx.strokeStyle = primary ? '#f0c94d' : '#42a5f5';
      ctx.lineWidth = 2;
    }
    ctx.stroke();
    ctx.restore();
  }

  let mask;
  function paintPadding(ctx, base, sprites, solid, sheetColor) {
    if (!base) return;
    const points = corners(base);
    if (!points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) return;
    const left = Math.max(0, Math.floor(Math.min(...points.map(point => point.x))));
    const top = Math.max(0, Math.floor(Math.min(...points.map(point => point.y))));
    const width = Math.min(ctx.canvas.width, Math.ceil(Math.max(...points.map(point => point.x)))) - left;
    const height = Math.min(ctx.canvas.height, Math.ceil(Math.max(...points.map(point => point.y)))) - top;
    if (width <= 0 || height <= 0) return;

    mask ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (mask.canvas.width !== width || mask.canvas.height !== height) {
      mask.canvas.width = width;
      mask.canvas.height = height;
    }
    const setTransform = ({ a, b, c, d, e, f }) => mask.setTransform(a, b, c, d, e - left, f - top);
    mask.resetTransform();
    mask.clearRect(0, 0, width, height);
    setTransform(base.matrix);
    mask.fillStyle = '#fff';
    mask.fillRect(base.x, base.y, base.image.width, base.image.height);
    const bounds = mask.getImageData(0, 0, width, height).data;
    mask.resetTransform();
    mask.clearRect(0, 0, width, height);
    mask.imageSmoothingEnabled = false;
    // The original scene already blended against its original background. Mask
    // the sheet through the union of sprite coverage, including fractional alpha.
    for (const sprite of sprites) {
      setTransform(sprite.matrix);
      mask.drawImage(sprite.image, sprite.x, sprite.y);
    }
    const coverage = mask.getImageData(0, 0, width, height).data;
    const color = solid ? [238, 57, 166] : sheetColor;
    ctx.save();
    ctx.resetTransform();
    ctx.fillStyle = 'rgba('+color.join(',')+','+(solid ? 1 : .19)+')';
    ctx.beginPath();
    for (let row = 0; row < height; row++) {
      let start = -1;
      for (let col = 0; col <= width; col++) {
        const alpha = (row * width + col) * 4 + 3;
        const padding = col < width && bounds[alpha] === 255 && coverage[alpha] === 0;
        if (padding && start < 0) start = col;
        if (!padding && start >= 0) {
          ctx.rect(left + start, top + row, col - start, 1);
          start = -1;
        }
      }
    }
    ctx.fill();
    ctx.restore();
  }

  function mount({ background, initial, origin, boundsDefault, grid, axis, redraw, save, sheetColor }) {
    const values = normalizeAppearance(initial);
    const dialog = document.createElement('dialog');
    dialog.id = 'canvasAppearanceDialog';
    dialog.setAttribute('aria-labelledby', 'canvasAppearanceTitle');
    dialog.style.cssText = 'width:min(360px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder);padding:12px 16px';
    const title = document.createElement('h2');
    title.id = 'canvasAppearanceTitle';
    title.textContent = 'Canvas appearance';
    title.style.margin = '0 0 8px';
    dialog.append(title);

    const field = (text, control) => {
      const label = document.createElement('label');
      label.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0';
      control.style.maxWidth = '62%';
      label.append(text, control);
      dialog.append(label);
      return control;
    };
    function pick(labels, value, name, update) {
      const select = document.createElement('select');
      select.style.cssText = 'color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));padding:3px';
      for (const [key, label] of labels) select.add(new Option(label, key));
      select.value = value;
      select.onchange = () => update(select.value);
      return field(name, select);
    }
    function check(name, update, tip) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      if (tip) input.title = tip;
      input.onchange = () => update(input.checked);
      return field(name, input);
    }
    const changed = () => { save({ ...values }); redraw(); };
    const bg = pick([...background.options].map(option => [option.value, option.textContent]), background.value, 'Background', value => {
      background.value = value;
      background.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const gridToggle = check('Grid', () => { grid.click(); });
    const originToggle = check('Show origin marker', () => { axis.click(); });
    const originStyle = pick([['', origin.style === 'studio' ? 'Default (Studio plus)' : 'Configured style'], ['studio', 'Studio plus'], ['full', 'SFF full axes'], ['outlined', 'Compact outlined plus'],
      ['short', 'Short lines'], ['dashed', 'Dashed axes'], ['none', 'Hidden']], values.originStyle, 'Origin style', value => {
      values.originStyle = value;
      changed();
    });
    const boundToggle = check('Sprite bounds', value => { values.bounds = value; changed(); });
    const outline = pick([['auto', 'Auto Contrast'], ['fixed', 'Fixed yellow']], values.outline, 'Bounds outline', value => {
      values.outline = value;
      changed();
    });
    const sheet = check('Padding sheet', value => { values.sheet = value; changed(); }, 'Shade fully transparent padding only, within the current sprite.');
    const solid = check('Show transparent pixels as solid', value => { values.solid = value; changed(); },
      'Mark fully transparent sprite pixels in magenta. This display proof preserves all covered pixels.');
    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Done';
    done.onclick = () => dialog.close();
    dialog.append(done);
    document.body.append(dialog);
    const active = control => typeof control.checked === 'boolean' ? control.checked : control.classList.contains('active');
    let returnFocus;
    const bounds = (fallback = boundsDefault()) => values.bounds ?? fallback;
    function open(opener) {
      if (dialog.open) return;
      bg.value = background.value;
      gridToggle.checked = active(grid);
      originToggle.checked = active(axis);
      originStyle.value = values.originStyle;
      boundToggle.checked = bounds();
      outline.value = values.outline;
      sheet.checked = values.sheet;
      solid.checked = values.solid;
      returnFocus = opener;
      dialog.showModal();
      bg.focus();
    }
    dialog.addEventListener('close', () => returnFocus?.focus());
    return {
      open, bounds, setBounds: value => { values.bounds = value; changed(); }, outline: () => values.outline,
      origin: () => ({ ...origin, style: values.originStyle || origin.style,
        color: origin.color || (values.originStyle === 'full' ? '#ff496c' : '') }),
      pads: () => values.solid || values.sheet,
      paintPadding: (ctx, base, sprites) => paintPadding(ctx, base, sprites, values.solid, sheetColor())
    };
  }

  return { paintPreset, studioTheme, watchStudio, paintStudioBackdrop, paintStudioGrid, sheetColor, drawBounds, mount };
}

module.exports = { normalize, read, drawCrosshair, normalizeAppearance, appearanceRuntime };
