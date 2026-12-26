'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {readIndexedPng}=require('./palette_indexed_png');
const {readSff,paletteRgba,spritePng,resolvedPalette}=require('./sff_reader');
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const key=v=>process.platform==='win32'?v.toLowerCase():v;
function spriteOwner(archive,index,seen=new Set()){const sprite=archive.sprites[index];if(!sprite)throw new Error(`Sprite link references missing physical index ${index}.`);if(sprite.dataSize!==0)return sprite;if(seen.has(index))throw new Error(`Circular linked sprite at physical index ${index}.`);seen.add(index);return spriteOwner(archive,sprite.link,seen)}
function exactFile(filename){const resolved=path.resolve(filename);if(!fs.existsSync(resolved)||fs.lstatSync(resolved).isSymbolicLink()||!fs.statSync(resolved).isFile())throw new Error(`Migration source must be a regular non-symlink file: ${resolved}`);const real=fs.realpathSync(resolved);if(key(real)!==key(resolved))throw new Error(`Migration source may not traverse a link: ${resolved}`);const bytes=fs.readFileSync(real);return{filename:real,bytes,byteHash:sha(bytes),byteLength:bytes.length}}
function pngFamily(filenames,limits={}){if(!Array.isArray(filenames)||!filenames.length||filenames.length>256)throw new Error('Choose 1 through 256 indexed PNG sources.');const seen=new Set(),images=[];let total=0,paletteHash='';for(const filename of filenames){const file=exactFile(filename),identity=key(file.filename);if(seen.has(identity))throw new Error(`Duplicate migration source: ${file.filename}`);seen.add(identity);total+=file.byteLength;if(total>(limits.maximumAggregateBytes||256*1024*1024))throw new Error('Indexed PNG migration sources exceed the 256 MiB aggregate limit.');const decoded=readIndexedPng(file.bytes,limits);if(paletteHash&&decoded.paletteHash!==paletteHash)throw new Error('Selected PNGs do not share one exact PLTE+tRNS palette family. Create separate migration operations.');paletteHash=decoded.paletteHash;images.push({filename:file.filename,byteHash:file.byteHash,byteLength:file.byteLength,width:decoded.width,height:decoded.height,bitDepth:decoded.bitDepth,paletteHash,indexPlaneHash:decoded.indexPlaneHash,histogram:decoded.histogram})}const used=Array.from({length:256},(_,i)=>i).filter(i=>images.some(image=>image.histogram[i]>0));if(!used.includes(0))used.unshift(0);const authority={schema:'ikemaker.palette-index-source-authority',version:1,kind:'standalone-indexed-png-family',paletteHash,colors:readIndexedPng(exactFile(images[0].filename).bytes).colors,images,usedSourceIndexes:used};authority.authorityHash=sha(Buffer.from(JSON.stringify(authority)));return authority}
function effectiveGroupOwners(topology, group, selectedOwner) {
  return new Set([selectedOwner,...topology.filter(row=>row.group===group).map(row=>row.effectiveOwnerPhysicalIndex)]);
}
function sffCluster(filename,paletteSelection,{legacyOwner=false}={}) {
  const file=exactFile(filename),archive=readSff(file.filename);
  const major=Number(archive.header.version?.[0]),minor=Number(archive.header.version?.[2]);
  if(major!==2||![0,1].includes(minor)) throw Error('Palette index migration supports embedded SFF v2.0/v2.1 only.');
  const physical=Number(paletteSelection?.physicalIndex),palette=archive.palettes[physical];
  if(!palette||palette.group!==Number(paletteSelection.group)||palette.number!==Number(paletteSelection.number)) throw Error('The exact physical SFF palette selection changed.');
  const owner=resolvedPalette(archive,physical);
  if(!owner) throw Error('The selected SFF palette link is unresolved.');
  const topology=archive.palettes.map(item=>{
    let resolved;
    try { resolved=resolvedPalette(archive,item.index); }
    catch(error) { throw Error('SFF palette link resolution failed: '+error.message); }
    return {physicalIndex:item.index,group:item.group,number:item.number,link:item.link,dataSize:item.dataSize,effectiveOwnerPhysicalIndex:resolved?.index??null};
  });
  const owners=legacyOwner?new Set([owner.index]):effectiveGroupOwners(topology,palette.group,owner.index);
  owners.delete(null);
  const clusters=new Map();
  for(const sprite of archive.sprites) {
    try {
      const source=spriteOwner(archive,sprite.index);
      if([24,32].includes(Number(source.colorDepth)))continue;
      const effective=resolvedPalette(archive,sprite.paletteIndex);
      if(!clusters.has(source.index))clusters.set(source.index,[]);
      clusters.get(source.index).push({sprite,effectiveOwner:effective?.index??null});
    } catch(error){throw Error('SFF link resolution failed: '+error.message);}
  }
  const affected=[];
  for(const [dataOwner,members] of clusters) {
    if(!members.some(item=>owners.has(item.effectiveOwner)))continue;
    if(members.some(item=>!owners.has(item.effectiveOwner)))throw Error('Linked image cluster owned by physical sprite '+dataOwner+' is shared with a different effective palette outside the reviewed group. Partial remap is unsafe.');
    let decoded;
    for(const {sprite} of members) {
      if(![5,8].includes(Number(sprite.colorDepth)))throw Error('Affected sprite '+sprite.group+','+sprite.number+' is truecolor or has no supported indexed header.');
      try { decoded ||= readIndexedPng(spritePng(archive,sprite,null,true)); }
      catch(error){throw Error('Affected sprite '+sprite.group+','+sprite.number+' could not preserve exact indexes: '+error.message);}
      affected.push({physicalIndex:sprite.index,dataOwnerPhysicalIndex:dataOwner,group:sprite.group,number:sprite.number,
        link:sprite.link,paletteIndex:sprite.paletteIndex,width:sprite.width,height:sprite.height,
        indexPlaneHash:decoded.indexPlaneHash,histogram:decoded.histogram});
    }
  }
  if(!affected.length)throw Error('No indexed sprites use the reviewed effective palette group.');
  const used=Array.from({length:256},(_,i)=>i).filter(i=>i===0||affected.some(sprite=>sprite.histogram[i]>0));
  const colors=paletteRgba(archive,physical),authority={schema:'ikemaker.palette-index-source-authority',version:1,kind:'embedded-sff-palette-cluster',
    ...(!legacyOwner?{coverageScope:'same-stored-palette-group'}:{}),
    sff:{filename:file.filename,byteHash:file.byteHash,byteLength:file.byteLength,version:'2.'+minor,physicalPaletteIndex:physical,
      group:palette.group,number:palette.number,effectiveOwnerPhysicalIndex:owner.index,
      paletteHash:sha(Buffer.from(colors.flat())),paletteLinkTopology:topology},
    colors,sprites:affected,usedSourceIndexes:used};
  authority.authorityHash=sha(Buffer.from(JSON.stringify(authority)));
  return authority;
}
function revalidate(authority){if(authority.kind==='standalone-indexed-png-family'){const observed=pngFamily(authority.images.map(x=>x.filename));if(observed.authorityHash!==authority.authorityHash)throw new Error('Standalone indexed PNG source evidence changed.');return observed}if(authority.kind==='embedded-sff-palette-cluster'){const observed=sffCluster(authority.sff.filename,{physicalIndex:authority.sff.physicalPaletteIndex,group:authority.sff.group,number:authority.sff.number},{legacyOwner:!authority.coverageScope});if(observed.authorityHash!==authority.authorityHash)throw new Error('Embedded SFF migration evidence changed.');return observed}throw new Error('Unknown palette index migration authority kind.')}
module.exports={exactFile,pngFamily,sffCluster,revalidate,spriteOwner,effectiveGroupOwners};
