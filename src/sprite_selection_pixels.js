'use strict';

function maskSelection(width, height, mask) {
  let left=width,top=height,right=-1,bottom=-1;
  for(let pixel=0;pixel<mask.length;pixel++)if(mask[pixel]){const x=pixel%width,y=Math.floor(pixel/width);left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  return right<left?null:{x:left,y:top,w:right-left+1,h:bottom-top+1,mask};
}

function wandPixelSelection(width, height, pixels, channels, x, y, contiguous = true) {
  const count=width*height,mask=new Uint8Array(count),origin=y*width+x;
  const matches=pixel=>{for(let channel=0;channel<channels;channel++)if(pixels[pixel*channels+channel]!==pixels[origin*channels+channel])return false;return true;};
  if(!contiguous){for(let pixel=0;pixel<count;pixel++)if(matches(pixel))mask[pixel]=1;return maskSelection(width,height,mask);}
  const visited=new Uint8Array(count),queue=[origin];visited[origin]=1;
  while(queue.length){const pixel=queue.pop();if(!matches(pixel))continue;mask[pixel]=1;const px=pixel%width,py=Math.floor(pixel/width);
    for(const next of [pixel-1,pixel+1,pixel-width,pixel+width])if(next>=0&&next<count&&!visited[next]&&(next%width===px||Math.floor(next/width)===py)){visited[next]=1;queue.push(next);}
  }
  return maskSelection(width,height,mask);
}

function movePixelSelection(source, width, height, channels, selection, dx, dy, clear) {
  const pixels=source.slice(),mask=new Uint8Array(width*height),selected=[];
  for(let y=selection.y;y<selection.y+selection.h;y++)for(let x=selection.x;x<selection.x+selection.w;x++){
    const from=y*width+x;if(!selection.mask||selection.mask[from])selected.push({from,x:x+dx,y:y+dy});
  }
  for(const pixel of selected)for(let channel=0;channel<channels;channel++)pixels[pixel.from*channels+channel]=clear[channel];
  for(const pixel of selected){if(pixel.x<0||pixel.y<0||pixel.x>=width||pixel.y>=height)continue;const to=pixel.y*width+pixel.x;mask[to]=1;for(let channel=0;channel<channels;channel++)pixels[to*channels+channel]=source[pixel.from*channels+channel];}
  return {pixels,selection:maskSelection(width,height,mask)};
}

function pixelSelectionContains(selection, x, y, width) {
  return !selection || (x >= selection.x && y >= selection.y &&
    x < selection.x + selection.w && y < selection.y + selection.h &&
    (!selection.mask || Boolean(selection.mask[y * width + x])));
}

function indexedMaskSelection(width, height, mask, pixelCount) {
  if (!pixelCount) return {x:0,y:0,w:0,h:0,mask:null,pixelCount};
  if (pixelCount === width * height) return {x:0,y:0,w:width,h:height,mask:null,pixelCount};
  return {...maskSelection(width,height,mask),pixelCount};
}

function invertPixelSelection(width, height, selection) {
  const mask=new Uint8Array(width*height);
  let pixelCount=0;
  for(let at=0;at<mask.length;at++){
    if(pixelSelectionContains(selection,at%width,Math.floor(at/width),width))continue;
    mask[at]=1;
    pixelCount++;
  }
  return indexedMaskSelection(width,height,mask,pixelCount);
}

function planIndexedPixelTransform(layer, width, height, selection, operation) {
  const bounds=selection||{x:0,y:0,w:width,h:height};
  const {x,y,w,h}=bounds;
  if(!w||!h)throw new Error('No pixels are selected. Select pixels or deselect to use the entire layer.');
  const swapSize=operation==='rotate-cw'||operation==='rotate-ccw';
  const outputWidth=swapSize?h:w,outputHeight=swapSize?w:h;
  const destinations={
    'rotate-cw':(sx,sy)=>[h-1-sy,sx],
    'rotate-ccw':(sx,sy)=>[sy,w-1-sx],
    'rotate-180':(sx,sy)=>[w-1-sx,h-1-sy],
    'flip-x':(sx,sy)=>[w-1-sx,sy],
    'flip-y':(sx,sy)=>[sx,h-1-sy]
  };
  if(!Object.hasOwn(destinations,operation)){
    throw new Error('Choose an exact 90° or 180° rotation or flip.');
  }
  const destination=destinations[operation];
  if(x+outputWidth>width||y+outputHeight>height){
    throw new Error('The transformed bounds would extend outside this artwork. Select a smaller area or choose another transform.');
  }
  const original=layer.pixels,pixels=original.slice();
  const mask=new Uint8Array(width*height);
  let pixelCount=0;
  for(let sy=0;sy<h;sy++)for(let sx=0;sx<w;sx++){
    if(pixelSelectionContains(selection,x+sx,y+sy,width))pixels[(y+sy)*width+x+sx]=-1;
  }
  for(let sy=0;sy<h;sy++)for(let sx=0;sx<w;sx++){
    if(!pixelSelectionContains(selection,x+sx,y+sy,width))continue;
    const [dx,dy]=destination(sx,sy),tx=x+dx,ty=y+dy,to=ty*width+tx;
    if(!pixelSelectionContains(selection,tx,ty,width)&&original[to]>=0){
      throw new Error('This transform would overwrite a pixel outside the current selection.');
    }
    pixels[to]=original[(y+sy)*width+x+sx];
    mask[to]=1;
    pixelCount++;
  }
  if(!pixelCount)throw new Error('No pixels are selected.');
  let changedPixels=0;
  for(let at=0;at<pixels.length;at++)if(original[at]!==pixels[at]){
    if(layer.mask&&!layer.mask[at])throw new Error('This transform would change pixels protected by the layer’s edit mask.');
    changedPixels++;
  }
  return {pixels,selection:selection?indexedMaskSelection(width,height,mask,pixelCount):null,
    pixelCount,changedPixels,beforeSize:[w,h],afterSize:[outputWidth,outputHeight]};
}

function clientScript(){return [maskSelection,wandPixelSelection,movePixelSelection,pixelSelectionContains,indexedMaskSelection,invertPixelSelection,planIndexedPixelTransform].map(fn=>fn.toString()).join('\n');}
module.exports={maskSelection,wandPixelSelection,movePixelSelection,pixelSelectionContains,indexedMaskSelection,invertPixelSelection,planIndexedPixelTransform,clientScript};
