'use strict';

const path = require('path');
const { hash } = require('./mutation_safety');
const { MAX_PIXELS } = require('./palette_image_template_layout');

function summarizeTemplateExport({ finalized, display, settings, completion, writes, indexed, dispositions, inventoryHash, overwriteCount=0, replaced=null, kept=[] }) {
  const { width, height } = finalized.finalization.canvas;
  const pixels = width * height;
  if (!Number.isSafeInteger(pixels) || width < 1 || height < 1 || pixels > MAX_PIXELS) throw Error('The final template canvas exceeds its reviewed pixel limit.');
  const groups = settings.groups.filter(group=>group.colorIds.length).map(group=>({
    id:group.id,name:group.name,order:group.order,colors:group.colorIds.length
  }));
  const files = writes.map(([filename,bytes])=>({filename:path.resolve(filename),bytes:bytes.length,sha256:hash(bytes),...(replaced?{replaces:replaced.get(path.resolve(filename))||''}:{})}));
  return {
    width,height,pixels,maximumPixels:MAX_PIXELS,padding:finalized.finalization.padding,
    canvasBackground:display.canvasBackground,indexedBackground:indexed?.backgroundEntry || null,indexZeroChoice:indexed?completion.transparentIndexZero:undefined,
    finalizationHash:finalized.finalization.finalizationHash,inventoryHash,
    groups,swatchGap:settings.gap,groupGap:settings.effectiveGroupGap,fillerEnabled:settings.fillerEnabled,
    unlisted:settings.unassignedColorIds||[],intentionallyUnlisted:Object.keys(dispositions||{}).filter(id=>dispositions[id]==='ignore').sort(),
    files,overwriteCount,kept:kept.map(filename=>path.resolve(filename)),totalBytes:files.reduce((sum,file)=>sum+file.bytes,0),resetWorkshop:completion.resetWorkshop
  };
}

function reviewText(review) {
  const limit = review.pixels.toLocaleString('en-US')+' / '+review.maximumPixels.toLocaleString('en-US')+' pixels';
  const colorList = colors=>colors.length?colors.slice(0,12).join(' · ')+(colors.length>12?' · …':''):'None';
  return [
    review.width+' × '+review.height+' · '+limit+' · '+review.padding+'px padding',
    'Canvas background '+review.canvasBackground+(review.indexedBackground?' · stored index 0 RGBA '+review.indexedBackground.join(', '):''),
    ...(typeof review.indexZeroChoice==='boolean'?['Make index 0 transparent in PNG: '+(review.indexZeroChoice?'ON · slot 0 alpha 0, RGB '+review.indexedBackground.slice(0,3).join(', ')+' kept':'OFF · slot 0 stays opaque RGB '+review.indexedBackground.slice(0,3).join(', '))]:[]),
    'Swatch gap '+review.swatchGap+'px · group gap '+review.groupGap+(review.fillerEnabled?' padding slots':' layout positions'),
    'Group order '+(review.groups.length?review.groups.map(group=>group.name+' ('+group.colors+')').join(' → '):'None'),
    'Unlisted retained colors ('+review.unlisted.length+') '+colorList(review.unlisted),
    'Intentionally excluded colors ('+review.intentionallyUnlisted.length+') '+colorList(review.intentionallyUnlisted),
    review.files.length+' file(s) · '+review.totalBytes+' bytes · '+(review.overwriteCount?review.overwriteCount+' reviewed replacements':'zero overwrites'),
    ...review.files.map(file=>(file.replaces===undefined?'':file.replaces?'Replace ':'Create ')+file.filename+' · '+file.bytes+' bytes'),
    ...(review.kept||[]).map(filename=>'Not changed, from an earlier save: '+filename),
    review.resetWorkshop?'Close and reset after all writes verify.':'Keep the current template open after export.'
  ].join('\n');
}

module.exports={summarizeTemplateExport,reviewText};
