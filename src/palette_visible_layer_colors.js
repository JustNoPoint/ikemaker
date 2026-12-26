'use strict';
// Collect contributing slots rather than guessing a slot from blended RGB.
function visibleLayerSwatchIndexes(layers,width,height,colors,indexMap){
 const found=new Set(),count=width*height;
 for(let pixel=0;pixel<count;pixel++){
  for(let n=layers.length-1;n>=0;n--){
   const layer=layers[n];if(!layer.visible||!(layer.opacity>0))continue;
   const index=layer.pixels[pixel];if(index<=0)continue;
   if(!Number.isInteger(index)||index>255||!colors[index])throw new Error('A visible layer has an unresolved palette index.');
   const alpha=(colors[index][3]??255)/255*Math.min(1,layer.opacity);if(!(alpha>0))continue;
   const mapped=indexMap?indexMap[index]:index;
   if(!Number.isInteger(mapped)||mapped<0||mapped>255)throw new Error('A visible layer has an unresolved palette mapping.');
   if(mapped)found.add(mapped);
   if(alpha>=1)break;
  }
 }
 return [...found].sort((a,b)=>a-b);
}
module.exports={visibleLayerSwatchIndexes};
