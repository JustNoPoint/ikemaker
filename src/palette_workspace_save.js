'use strict';
function paletteDraftSaveAvailability(session={}, catalog){
 if(session.context?.kind!=='existing-sff'||!session.target?.filename)return{enabled:false,reason:'Choose an exact SFF target before saving embedded palette colors.'};
 if(session.candidate?.active||session.candidate?.baseline)return{enabled:false,reason:'Finish or restore the reviewed candidate before saving an embedded palette draft.'};
 if(session.context.needsPaletteHandoff||session.selectiveTransfer||session.externalConflict)return{enabled:false,reason:'Finish this palette operation through its own review before saving an embedded palette draft.'};
 if(session.stale||session.preview?.stale||session.applyAllowed===false)return{enabled:false,reason:'Refresh the exact current palette before saving its draft.'};
 if(!Number.isInteger(session.selection?.palette?.physicalIndex)||!session.preview?.dirty||!Array.isArray(session.preview.colors))return{enabled:false,reason:'There are no retained palette color changes to save.'};
 if (catalog) {
  const selection=session.selection.palette;
  const palette=catalog.find(item=>item.physicalIndex===selection.physicalIndex && item.group===selection.group && item.number===selection.number);
  if (!palette || !Array.isArray(palette.colors)) return{enabled:false,reason:'Refresh the exact current palette before saving its draft.'};
  if (palette.linked) return{enabled:false,reason:'This palette is linked. Select its stored palette before saving a color draft.'};
  if (palette.colors.some((rgba,index)=>rgba[3]!==session.preview.colors[index]?.[3])) {
   return{enabled:false,reason:'This draft changes opacity. Review it through a palette workflow that supports opacity.'};
  }
 }
 return{enabled:true,reason:'Review the RGB draft for the exact selected embedded palette.'};
}
function paletteDraftSaveIdentity(session){
 const {physicalIndex,group,number}=session.selection.palette;
 return {sessionId:session.sessionId, revision:session.revision, filename:session.target.filename,
  byteHash:session.target.byteHash, physicalIndex, group, number};
}
module.exports={paletteDraftSaveAvailability,paletteDraftSaveIdentity};
