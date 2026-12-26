'use strict';

function visualTemplateOrderClient(colorIds, order, paletteColors) {
  const values = [...colorIds];
  if (order === 'palette-index' && Array.isArray(paletteColors)) {
    const colors=paletteColors.map(color=>color.join(','));
    const position=value=>{const index=colors.indexOf(value);return index>=0?index:256};
    return values.sort((a,b)=>position(a)-position(b));
  }
  if (order !== 'hue') return values;
  const key=value=>{
    const [r,g,b,a]=value.split(',').map(Number),max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min, light=(max+min)/510;
    let hue=0;
    if(delta) {
      hue=max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4;
      hue=(hue+6)%6;
    }
    return {neutral:delta===0,hue,light,saturation:delta?delta/(255*(1-Math.abs(2*light-1))):0,a};
  };
  return values.map(value=>({value,...key(value)})).sort((a,b)=>Number(a.neutral)-Number(b.neutral)||a.hue-b.hue||a.light-b.light||
    a.saturation-b.saturation||a.a-b.a||a.value.localeCompare(b.value)).map(row=>row.value);
}

module.exports={visualTemplateOrderClient};
