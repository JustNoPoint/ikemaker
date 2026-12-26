'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function integer(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number)) throw new Error(`PSD ${label} is not a whole number: ${value}`);
  return number;
}

function parseIdentifyOutput(text) {
  const records = String(text || '').split(/\r?\n/).filter(Boolean).map((line, ordinal) => {
    const fields = line.split('\t');
    if (fields.length < 5) throw new Error(`Unexpected ImageMagick PSD layer record ${ordinal + 1}.`);
    const visibleValue = fields.length >= 7 ? fields[6].trim().toLowerCase() : '';
    const opacityValue = fields.length >= 8 && fields[7].trim() !== '' ? Number(fields[7]) : NaN;
    const quantumRange = fields.length >= 10 ? Number(fields[9]) : 255;
    return {
      index: integer(fields[0], 'page index'), width: integer(fields[1], 'width'), height: integer(fields[2], 'height'),
      x: integer(fields[3], 'X offset'), y: integer(fields[4], 'Y offset'), name: (fields[5] || '').trim() || `Layer ${fields[0]}`,
      visible: visibleValue ? !['0', 'false', 'no', 'off'].includes(visibleValue) : true,
      opacity: Number.isFinite(opacityValue) ? Math.max(0, Math.min(1, opacityValue > 1 ? opacityValue / quantumRange : opacityValue)) : 1,
      compose: fields.length >= 9 ? fields[8].trim().toLowerCase() : '',
      metadataKnown: { visibility: /^(?:0|1|true|false|yes|no|on|off)$/.test(visibleValue), opacity: Number.isFinite(opacityValue) && Number.isFinite(quantumRange) && quantumRange > 0, blend: Boolean(fields[8]?.trim()) },
      rawLayerMetadata: { visibility: fields[6] || '', opacity: fields[7] || '', compose: fields[8] || '', quantumRange: fields[9] || '' }
    };
  });
  if (!records.length || records[0].index !== 0) throw new Error('The PSD did not expose a flattened composite page 0.');
  const indexes = new Set();
  for (const record of records) {
    if (record.index < 0 || record.width < 1 || record.height < 1) throw new Error(`PSD page ${record.index} has invalid dimensions.`);
    if (indexes.has(record.index)) throw new Error(`PSD page index ${record.index} occurs more than once.`);
    indexes.add(record.index);
  }
  return records;
}

function safeLabel(value, fallback) {
  return String(value || fallback).trim().replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '') || fallback;
}

function isLayerOneCandidate(record, base) {
  const name = String(record?.name || '').trim();
  if (/^(?:beard|beard[\s_.-]*layer|cosmetic[\s_.-]*(?:layer[\s_.-]*)?1)$/i.test(name)) return true;
  const layer = /^layer[\s_.-]*(\d+)$/i.exec(name), baseLayer = /^layer[\s_.-]*(\d+)$/i.exec(String(base?.name || '').trim());
  return Boolean(layer && baseLayer && Number(layer[1]) === Number(baseLayer[1]) + 1);
}

function detectPsdLayerRoles(records) {
  if(!Array.isArray(records)||!records.some(r=>r.index===0))throw Error('PSD composite page 0 is required.');
  const pages=records.filter(r=>r.index!==0),backgrounds=pages.filter(r=>/^(?:(?:solid[\s_.-]*)?(?:transparency|transparent)[\s_.-]*(?:background|bg)|(?:solid[\s_.-]*)?(?:background|bg)(?:[\s_.-]*(?:color|colour|transparency|key))?)$/i.test(r.name.trim()));
  if(backgrounds.length>1)throw Error('This PSD has multiple transparency background pages.');
  const candidates=pages.filter(r=>!backgrounds.includes(r)&&!/^(?:frame|timeline)[\s_.-]*\d+|^(?:reference|guide)(?:\b|[_.-])/i.test(r.name));
  const explicit=candidates.filter(r=>/(?:^|[\s_.-])(?:base|body)(?:$|[\s_.-])/i.test(r.name));
  if(explicit.length>1)throw Error('This PSD has multiple base/body pages.');
  const numeric=r=>/^layer[\s_.-]*(\d+)$/i.exec(r?.name.trim()||'');
  const numbered=candidates.filter(numeric).sort((a,b)=>Number(numeric(a)[1])-Number(numeric(b)[1]));
  const base=explicit[0]||numbered[0]||candidates.find(r=>!/(?:beard|overlay|cosmetic|fx|effect|accessory|weapon|aura|glow)/i.test(r.name));
  if(!base)throw Error('This PSD has no separate base artwork page.');
  const baseNumber=numeric(base),slots=new Map(),ignored=[];
  for(const record of pages){
    if(record===base||backgrounds.includes(record))continue;
    if(!candidates.includes(record)){ignored.push(record);continue;}
    let slot=null;const number=numeric(record),label=/^(?:artwork|overlay|cosmetic)(?:[\s_.-]*layer)?[\s_.-]*(\d+)$/i.exec(record.name.trim());
    if(number)slot=Number(number[1])-(baseNumber?Number(baseNumber[1]):0);
    else if(label)slot=Number(label[1]);
    else if(/^(?:beard|beard[\s_.-]*layer)$/i.test(record.name.trim()))slot=1;
    if(slot===null){ignored.push(record);continue;}
    if(slot<1||slot>4)throw Error('PSD artwork '+record.name+' is outside the four supported artwork slots.');
    if(slots.has(slot))throw Error('This PSD has multiple pages for artwork Layer '+slot+'.');
    slots.set(slot,record);
  }
  return {base,artwork:[...slots].sort((a,b)=>a[0]-b[0]).map(([slot,record])=>({slot,record})),background:backgrounds[0]||null,ignored};
}

function validateSolidBackground(pngBuffer) {
  const {width,height,rgba}=require('./palette_index_organizer_model').decodePng(pngBuffer),color=[...rgba.subarray(0,4)];
  if(color[3]!==255)throw Error('The optional transparency background must be one solid opaque color.');
  for(let at=4;at<rgba.length;at+=4)for(let c=0;c<4;c++)if(rgba[at+c]!==color[c])throw Error('The optional transparency background must be one solid opaque color.');
  return {width,height,color,transparencyKey:color.slice(0,3),pixelCount:width*height};
}

function planPsdExports(records, mode = 'composite') {
  if (!Array.isArray(records) || !records.length) throw new Error('PSD inspection records are required.');
  const canvas = records.find(record => record.index === 0), layers = records.filter(record => record.index !== 0);
  const timeline = layers.filter(record => /^(?:frame|timeline)[\s_.-]*\d+/i.test(record.name));
  const authored = layers.filter(record => !timeline.includes(record));
  const overlayPattern = /(?:beard|overlay|fx|effect|accessory|weapon|aura|glow)/i;
  const base = authored.find(record => !overlayPattern.test(record.name)) || authored[0] || canvas;
  const overlays = authored.filter(record => record !== base && overlayPattern.test(record.name));
  const result = [];
  const add = (label, pages, role, sourceOrdinal) => result.push({ label, filename: `${String(result.length).padStart(5, '0')}_${safeLabel(label, `frame_${result.length}`)}.png`, pages, role, sourceOrdinal });
  let roles=null;
  if(mode==='base-and-optional-layers'){
    roles=detectPsdLayerRoles(records);add(roles.base.name,[roles.base],'base',roles.base.index);
    for(const {slot,record} of roles.artwork)add(record.name,[record],'layer-'+slot,record.index);
  }
  else if (mode === 'composite') add('Composite', [canvas], 'composite', 0);
  else if (mode === 'base') add(base.name, [base], 'base', base.index);
  else if (mode === 'layers') for (const layer of authored) add(layer.name, [layer], layer === base ? 'base' : 'layer', layer.index);
  else if (mode === 'base-and-layer1') {
    if (authored.length < 2) throw new Error('This PSD does not expose both a base page and a separate Layer 1 page.');
    add(authored[0].name, [authored[0]], 'base', authored[0].index);
    add(authored[1].name, [authored[1]], 'layer-1', authored[1].index);
  }
  else if (mode === 'base-and-optional-layer1') {
    add(authored[0]?.name || canvas.name, [authored[0] || canvas], 'base', (authored[0] || canvas).index);
    const layerOne = authored.slice(1).filter(record => isLayerOneCandidate(record, authored[0] || canvas));
    if (layerOne.length > 1) throw new Error(`This PSD exposes ${layerOne.length} pages labelled as Layer 1 artwork; choose the intended page explicitly.`);
    if (layerOne.length === 1) add(layerOne[0].name, [layerOne[0]], 'layer-1', layerOne[0].index);
  }
  else if (mode === 'base-with-overlays') {
    add(base.name, [base], 'base', base.index);
    for (const overlay of overlays) add(`${base.name} + ${overlay.name}`, [base, overlay], 'composited-variant', overlay.index);
  } else if (mode === 'timeline') {
    if (!timeline.length) throw new Error('No explicitly named timeline/frame pages were exposed by this PSD. Use Photoshop timeline export or another PSD mode.');
    for (const frame of timeline.sort((left, right) => left.index - right.index)) add(frame.name, [frame], 'timeline-frame', frame.index);
  } else throw new Error(`Unknown PSD intake mode ${mode}.`);
  return { canvas: { width: canvas.width, height: canvas.height }, base:roles?.base||base, overlays, timeline, exports: result,...(roles?{background:roles.background,artwork:roles.artwork,ignored:roles.ignored}: {}) };
}

function inspectPsd(filename, executable = 'magick') {
  const absolute = path.resolve(filename);
  if (!fs.existsSync(absolute)) throw new Error(`PSD source is missing: ${absolute}`);
  const result = spawnSync(executable, ['identify', '-limit', 'memory', '256MiB', '-limit', 'map', '512MiB', '-limit', 'disk', '512MiB', '-format', '%p\t%w\t%h\t%X\t%Y\t%[label]\t%[psd:layer.visible]\t%[psd:layer.opacity]\t%[compose]\t%[fx:quantumrange]\n', absolute], { windowsHide: true, encoding: 'utf8', timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw result.error || new Error(result.stderr || `ImageMagick identify exited with ${result.status}.`);
  return { filename: absolute, records: parseIdentifyOutput(result.stdout), executable };
}

function geometry(record) { return `${record.x >= 0 ? '+' : ''}${record.x}${record.y >= 0 ? '+' : ''}${record.y}`; }

function exportPsdPlan(inspection, plan, outputDirectory) {
  if (!inspection?.filename || !Array.isArray(plan?.exports) || !plan.exports.length) throw new Error('A reviewed PSD export plan is required.');
  fs.mkdirSync(outputDirectory, { recursive: true });
  const outputs = [];
  for (const item of plan.exports) {
    for (const page of item.pages) if (page.index !== 0 && !plan.rawLayerSnapshots && (!page.metadataKnown?.visibility || !page.metadataKnown?.opacity || !page.metadataKnown?.blend || page.visible === false || page.opacity !== 1 || (page.compose && !['over', 'normal'].includes(page.compose)))) throw new Error(`PSD page ${page.name} has unknown or unsupported visibility, opacity or blend settings. Choose the authored flattened composite instead.`);
    const output = path.join(outputDirectory, item.filename), args = ['-limit', 'memory', '256MiB', '-limit', 'map', '512MiB', '-limit', 'disk', '512MiB', '-size', `${plan.canvas.width}x${plan.canvas.height}`, 'canvas:none'];
    for (const page of item.pages) args.push(`${inspection.filename}[${page.index}]`, '-geometry', geometry(page), '-composite');
    args.push(output);
    const result = spawnSync(inspection.executable || 'magick', args, { windowsHide: true, encoding: 'utf8', timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error || result.status !== 0 || !fs.existsSync(output)) throw result.error || new Error(result.stderr || `ImageMagick PSD export exited with ${result.status}.`);
    outputs.push({ filename: output, label: item.label, role: item.role, sourceOrdinal: item.sourceOrdinal, pages: item.pages.map(page => ({ index: page.index, name: page.name })) });
  }
  return outputs;
}

function collectTimelineSequence(directory) {
  const absolute = path.resolve(directory);
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isDirectory()) throw new Error(`Photoshop timeline export folder is missing: ${absolute}`);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const frames = fs.readdirSync(absolute, { withFileTypes: true })
    .filter(entry => entry.isFile() && path.extname(entry.name).toLowerCase() === '.png')
    .sort((left, right) => collator.compare(left.name, right.name))
    .map((entry, ordinal) => ({ filename: path.join(absolute, entry.name), name: entry.name, ordinal }));
  if (!frames.length) throw new Error('No PNG timeline frames were found. In Photoshop Render Video, choose Photoshop Image Sequence, PNG, All Frames, and this exact folder.');
  return frames;
}

module.exports = { parseIdentifyOutput, planPsdExports, inspectPsd, exportPsdPlan, collectTimelineSequence, safeLabel, isLayerOneCandidate,detectPsdLayerRoles,validateSolidBackground };
