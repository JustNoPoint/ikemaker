'use strict';

const crypto = require('crypto');
const { rgbToHsl } = require('./color_control_model');

const SCHEMA = 'ikemaker.palette-template-sidecar';
const VERSION = 1;
const DEFAULT_GROUP_ID = 'swatches';

const stable = value => Array.isArray(value) ? `[${value.map(stable).join(',')}]` : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}` : JSON.stringify(value);
const hash = value => crypto.createHash('sha256').update(stable(value)).digest('hex');
const cleanName = (value, fallback) => String(value || '').trim().slice(0, 80) || fallback;
const rgba = colorId => String(colorId || '').split(',').map(Number);
function channel(value) { const normalized=Math.max(0,Math.min(255,Number(value)||0))/255;return normalized<=0.04045?normalized/12.92:Math.pow((normalized+0.055)/1.055,2.4); }
function luminance(colorId) { const color=rgba(colorId);return channel(color[0])*0.2126+channel(color[1])*0.7152+channel(color[2])*0.0722; }
const ORDERS = Object.freeze(['manual', 'light-to-dark', 'dark-to-light', 'hue', 'palette-index']);
function hueKey(colorId) {
  const [r,g,b,a] = rgba(colorId);
  return rgbToHsl({r,g,b,a});
}

function orderColors(colorIds, order = 'manual', paletteColors, { preserveIndexIdentity = false } = {}) {
  const colors = [...colorIds];
  if(order === 'light-to-dark') return colors.sort((left,right) => luminance(right)-luminance(left) || left.localeCompare(right));
  if(order === 'dark-to-light') return colors.sort((left,right) => luminance(left)-luminance(right) || left.localeCompare(right));
  if(order === 'hue') return colors.map(colorId => ({colorId, ...hueKey(colorId)}))
    .sort((left,right) => Number(left.s === 0)-Number(right.s === 0) || left.h-right.h || left.l-right.l ||
      left.s-right.s || left.a-right.a || left.colorId.localeCompare(right.colorId))
    .map(item => item.colorId);
  if(order === 'palette-index') {
    if(!Array.isArray(paletteColors) || paletteColors.length !== 256) throw Error('Review the exact current 256-slot palette before ordering by index.');
    const indexes = new Map(), duplicates = new Set();
    for(const [index, color] of paletteColors.entries()) {
      const colorId = String(color), channels = rgba(colorId);
      if(channels.length !== 4 || channels.some(value => !Number.isInteger(value) || value < 0 || value > 255) ||
          channels.join(',') !== colorId) throw Error('The current palette contains a slot without exact RGBA.');
      if(indexes.has(colorId)) duplicates.add(colorId);
      else indexes.set(colorId,index);
    }
    if(colors.some(colorId => !indexes.has(colorId))) throw Error('This group includes colors missing from the reviewed current palette.');
    if(preserveIndexIdentity && colors.some(colorId => duplicates.has(colorId))) {
      throw Error('Equal RGBA slots need an explicit index map before indexed assignment.');
    }
    return colors.sort((left,right) => indexes.get(left)-indexes.get(right));
  }
  return colors;
}
function effectiveGroupGap(retainedColorCount, groupCount, requested = 5) {
  const colors=Math.max(0,Math.min(256,Math.trunc(Number(retainedColorCount)||0))),boundaries=Math.max(0,Math.trunc(Number(groupCount)||0)-1),wanted=Math.max(0,Math.min(64,Math.trunc(Number(requested)||0)));
  if(!boundaries)return 0;
  const available=Math.max(0,255-colors);
  return Math.min(wanted,Math.floor(available/boundaries));
}
function normalizedId(value, index, used) { let base=String(value||'').trim().replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64)||`group-${index+1}`,id=base,suffix=2;while(used.has(id))id=`${base}-${suffix++}`;used.add(id);return id; }
function normalize(settings = {}, retainedColorIds = [], options = {}) {
  const retained=[...new Set(retainedColorIds.map(String))],known=new Set(retained),usedIds=new Set(),assigned=new Set();
  let source=Array.isArray(settings.groups)?settings.groups:[];
  if(!source.length&&options.createDefault!==false)source=[{id:DEFAULT_GROUP_ID,name:'Swatches',order:'manual',colorIds:retained}];
  const groups=source.map((group,index)=>{const id=normalizedId(group.id,index,usedIds),order=ORDERS.includes(group.order)?group.order:'manual',colorIds=[];for(const colorId of Array.isArray(group.colorIds)?group.colorIds:[]){const exact=String(colorId);if(known.has(exact)&&!assigned.has(exact)){assigned.add(exact);colorIds.push(exact)}}return{id,name:cleanName(group.name,`Swatch group ${index+1}`),order,colorIds:order==='palette-index'&&options.paletteColors===undefined&&!options.preserveIndexIdentity?colorIds:orderColors(colorIds,order,options.paletteColors,options)}});
  const unassignedColorIds=retained.filter(colorId=>!assigned.has(colorId));
  const gap=Number.isFinite(Number(settings.gap))?Math.trunc(Number(settings.gap)):1,groupGap=Number.isFinite(Number(settings.groupGap))?Math.trunc(Number(settings.groupGap)):5,requestedGroupGap=Math.max(0,Math.min(64,groupGap)),appliedGroupGap=effectiveGroupGap(retained.length,groups.filter(group=>group.colorIds.length).length,requestedGroupGap);
  const fillerEnabled=settings.fillerEnabled===true,fillerColorId=String(settings.fillerColorId||'').trim(),fillerChannels=fillerColorId.split(',').map(Number),validFiller=fillerChannels.length===4&&fillerChannels.every(value=>Number.isInteger(value)&&value>=0&&value<=255)&&fillerChannels[3]===255;
  if(fillerEnabled&&!validFiller)throw new Error('Choose an exact opaque padding color before enabling group separators.');
  if(fillerEnabled&&known.has(fillerColorId))throw new Error('The padding color is already used by a retained sprite color. Choose a color that the sprites do not use.');
  const indexZeroAlpha = settings.indexZeroAlpha ?? 0;
  if (!Number.isInteger(indexZeroAlpha) || indexZeroAlpha < 0 || indexZeroAlpha > 255) {
    throw new Error('SFF 2.1 index 0 alpha must be a whole number from 0 to 255.');
  }
  const indexZeroRgb = settings.indexZeroRgb;
  if (indexZeroRgb != null && (!Array.isArray(indexZeroRgb) || indexZeroRgb.length !== 3 ||
    !indexZeroRgb.every(value => Number.isInteger(value) && value >= 0 && value <= 255))) {
    throw new Error('Choose three valid RGB channels for index 0.');
  }
  return{...(indexZeroAlpha ? {indexZeroAlpha} : {}),...(indexZeroRgb ? {indexZeroRgb: [...indexZeroRgb]} : {}),enabled:settings.enabled!==false,showLabels:settings.showLabels!==false,cellSize:Math.max(2,Math.min(64,Math.trunc(Number(settings.cellSize)||12))),gap:Math.max(0,Math.min(16,gap)),columns:Math.max(1,Math.min(64,Math.trunc(Number(settings.columns)||16))),groupGap:requestedGroupGap,effectiveGroupGap:appliedGroupGap,groupGapReduced:appliedGroupGap<requestedGroupGap,groups,unassignedColorIds,retainedColorCount:retained.length,assignedColorCount:assigned.size,complete:unassignedColorIds.length===0,fillerEnabled,fillerColorId:fillerEnabled?fillerColorId:'',fillerPolicy:fillerEnabled?{purpose:'named-group-separator',transparentIndex:false,preferredIndex:'nonzero-unused',requestedGap:requestedGroupGap,effectiveGap:appliedGroupGap}:null};
}
function sidecar(input) {
  const body={schema:SCHEMA,version:VERSION,createdAt:String(input.createdAt||new Date().toISOString()),inventoryHash:String(input.inventoryHash||''),pngFilename:String(input.pngFilename||''),sourceFiles:(input.sourceFiles||[]).map(String),display:input.display||{},layout:input.layout||{},swatches:input.swatches||{},finalization:input.finalization||null,indexedOutput:input.indexedOutput||null};
  return{...body,sidecarHash:hash(body)};
}
function parseSidecar(value) { const parsed=Buffer.isBuffer(value)?JSON.parse(value.toString('utf8')):typeof value==='string'?JSON.parse(value):value;if(!parsed||parsed.schema!==SCHEMA||parsed.version!==VERSION)throw new Error('This is not a supported IKEMaker palette-template sidecar.');const body={...parsed};delete body.sidecarHash;if(parsed.sidecarHash&&parsed.sidecarHash!==hash(body))throw new Error('The IKEMaker palette-template sidecar failed its integrity check.');return parsed; }

module.exports = { SCHEMA, VERSION, DEFAULT_GROUP_ID, ORDERS, luminance, orderColors, effectiveGroupGap, normalize, sidecar, parseSidecar, hash };
