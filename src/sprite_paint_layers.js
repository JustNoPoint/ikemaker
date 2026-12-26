'use strict';
const {exactIndexedPixels}=require('./sprite_floating_paste');

function compositeIndexedPaintLayers(layers, width, height, colors) {
  const count=width*height,rgba=new Uint8ClampedArray(count*4),indices=new Int16Array(count).fill(-1);
  for(const layer of layers){
    if(!layer.visible||!(layer.opacity>0))continue;
    const opacity=Math.min(1,layer.opacity);
    for(let pixel=0;pixel<count;pixel++){
      const index=layer.pixels[pixel];if(index<=0)continue;
      const color=colors[index]||[0,0,0,255],sourceAlpha=(color[3]??255)/255*opacity;if(!sourceAlpha)continue;
      const at=pixel*4,destinationAlpha=rgba[at+3]/255,alpha=sourceAlpha+destinationAlpha*(1-sourceAlpha);
      for(let channel=0;channel<3;channel++)rgba[at+channel]=Math.round((color[channel]*sourceAlpha+rgba[at+channel]*destinationAlpha*(1-sourceAlpha))/alpha);
      rgba[at+3]=Math.round(alpha*255);indices[pixel]=index;
    }
  }
  return {rgba,indices};
}
function planIndexedPaintMerge(layers, width, height, colors, includeHidden) {
  const input = layers.filter(layer => includeHidden || layer.visible);
  if (input.length < 2) throw new Error(includeHidden ? 'Add another paint layer to merge.' : 'Show at least two paint layers to merge them.');
  for (const layer of input) {
    if (layer.pixels.length !== width * height || !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1 ||
        layer.pixels.some(index => !Number.isInteger(index) || index < -1 || index >= colors.length)) {
      throw new Error('A paint layer has invalid dimensions, opacity or indexes.');
    }
  }
  // The masks limit editing. The existing paint compositor renders the whole layer.
  const appearance = compositeIndexedPaintLayers(includeHidden ? input.map(layer=>({...layer,visible:true})) : input,width,height,colors);
  const pixels = exactIndexedPixels(appearance.rgba, appearance.indices, colors, null, 'composited');
  return { input, pixels, rgba:appearance.rgba };
}
function clientScript(){return [compositeIndexedPaintLayers,planIndexedPaintMerge].map(fn=>fn.toString()).join('\n');}
module.exports={compositeIndexedPaintLayers,planIndexedPaintMerge,clientScript};
