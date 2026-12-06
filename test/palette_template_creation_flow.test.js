'use strict';
const assert=require('assert'),Module=require('module'),originalLoad=Module._load;
Module._load=function(request,parent,main){if(request==='vscode')return{Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1,Beside:2},ConfigurationTarget:{WorkspaceFolder:1},commands:{executeCommand:async()=>false},workspace:{getConfiguration:()=>({get:(_key,fallback)=>fallback,update:async()=>{}})},window:{}};return originalLoad.call(this,request,parent,main)};
const {templateShowcaseSelection,templateUniqueSelection,buildTemplateSwatchLayer,buildTemplateSwatchLayers}=require('../src/palette_workspace_controller');
const red='255,0,0,255',green='0,255,0,255',blue='0,0,255,255',background='248,0,248,255';
const collective={schema:'ikemaker.palette-collective',version:1,inventoryHash:'inventory',entries:[red,green,blue,background].map((colorId,index)=>({colorId,rgba:colorId.split(',').map(Number),count:100-index})),images:[
 {imageId:'red-green',filename:'red-green.png',name:'red-green.png',order:0,width:10,height:10,colorCounts:[{colorId:red,count:45},{colorId:green,count:40},{colorId:background,count:15}]},
 {imageId:'blue-best',filename:'blue-best.png',name:'blue-best.png',order:1,width:10,height:10,colorCounts:[{colorId:blue,count:70},{colorId:background,count:30}]},
 {imageId:'red-only',filename:'red-only.png',name:'red-only.png',order:2,width:8,height:8,colorCounts:[{colorId:red,count:60},{colorId:background,count:4}]}
]};
const state={cleanupFillColorId:background,dispositions:{}};
const two=templateShowcaseSelection(collective,state,2);assert.deepStrictEqual(two.selectedImageIds,['red-green','blue-best']);assert.strictEqual(two.complete,true);assert.deepStrictEqual(two.missingColorIds,[]);
const one=templateShowcaseSelection(collective,state,1);assert.deepStrictEqual(one.selectedImageIds,['red-green','blue-best']);assert.strictEqual(one.complete,true);assert.strictEqual(one.requestedCount,1);assert.strictEqual(one.finalCount,2,'the requested count is a minimum and coverage may select more sprites');assert.deepStrictEqual(one.missingColorIds,[]);
const three=templateShowcaseSelection(collective,state,3);assert.deepStrictEqual(three.selectedImageIds,['red-green','blue-best','red-only'],'after coverage, the remaining minimum slots improve representation of the least-represented colors');
const decodedSprite=(width,height,points)=>{const rgba=Buffer.alloc(width*height*4);for(let at=0;at<rgba.length;at+=4)rgba.set([248,0,248,255],at);for(const[x,y,color]of points)rgba.set(color,(y*width+x)*4);return{width,height,rgba}},visualCollective={schema:'ikemaker.palette-collective',version:1,inventoryHash:'visual-inventory',entries:[{colorId:red,rgba:[255,0,0,255],count:4},{colorId:background,rgba:[248,0,248,255],count:30}],images:[
 {imageId:'same-tight',name:'same-tight.png',order:0,width:3,height:3,decoded:decodedSprite(3,3,[[1,1,[255,0,0,255]]]),colorCounts:[{colorId:red,count:1},{colorId:background,count:8}]},
 {imageId:'same-copy',name:'same-copy.png',order:1,width:3,height:3,decoded:decodedSprite(3,3,[[1,1,[255,0,0,255]]]),colorCounts:[{colorId:red,count:1},{colorId:background,count:8}]},
 {imageId:'different-pose',name:'different-pose.png',order:2,width:3,height:3,decoded:decodedSprite(3,3,[[1,1,[255,0,0,255]],[2,1,[255,0,0,255]]]),colorCounts:[{colorId:red,count:2},{colorId:background,count:7}]}
]};
const diverse=templateShowcaseSelection(visualCollective,{cleanupFillColorId:background,dispositions:{}},3);assert.deepStrictEqual(diverse.selectedImageIds,['different-pose','same-tight'],'pixel-identical sprites are represented once');assert.strictEqual(diverse.duplicateOmittedCount,1);assert.strictEqual(diverse.poseDiversityApplied,true);assert.strictEqual(diverse.finalCount,2,'the minimum count never forces an exact duplicate onto the template');
const manualUnique=templateUniqueSelection(visualCollective,{cleanupFillColorId:background,dispositions:{}},['same-tight','same-copy','different-pose']);assert.deepStrictEqual(manualUnique.selectedImageIds,['same-tight','different-pose'],'manual Included-image creation also omits exact duplicates');assert.strictEqual(manualUnique.duplicateOmittedCount,1);
const poseCollective={schema:'ikemaker.palette-collective',version:1,inventoryHash:'pose-inventory',entries:[{colorId:red,rgba:[255,0,0,255],count:5},{colorId:blue,rgba:[0,0,255,255],count:1},{colorId:background,rgba:[248,0,248,255],count:21}],images:[
 {imageId:'all-colors',name:'all-colors.png',order:0,width:3,height:3,decoded:decodedSprite(3,3,[[1,1,[255,0,0,255]],[2,1,[0,0,255,255]]]),colorCounts:[{colorId:red,count:1},{colorId:blue,count:1},{colorId:background,count:7}]},
 {imageId:'same-silhouette-red',name:'same-silhouette-red.png',order:1,width:3,height:3,decoded:decodedSprite(3,3,[[1,1,[255,0,0,255]],[2,1,[255,0,0,255]]]),colorCounts:[{colorId:red,count:2},{colorId:background,count:7}]},
 {imageId:'varied-red',name:'varied-red.png',order:2,width:3,height:3,decoded:decodedSprite(3,3,[[0,0,[255,0,0,255]],[2,2,[255,0,0,255]]]),colorCounts:[{colorId:red,count:2},{colorId:background,count:7}]}
]};
const poseChoice=templateShowcaseSelection(poseCollective,{cleanupFillColorId:background,dispositions:{}},2);assert.deepStrictEqual(poseChoice.selectedImageIds,['all-colors','varied-red'],'equally strong color representatives use silhouette diversity before source order');assert.strictEqual(poseChoice.duplicateOmittedCount,0,'different RGB content with a similar silhouette is not treated as an exact duplicate');

const many = {
  ...collective,
  images: Array.from({ length: 434 }, (_, order) => ({
    imageId: 'frame-' + order,
    order,
    width: 20,
    height: 20,
    colorCounts: [{ colorId: order === 4 ? blue : red, count: order === 433 ? 4 : 3 }],
  })),
};
const poseState = {
  pinnedPoseImageIds: ['frame-0', 'frame-1'],
  excludedPoseImageIds: ['frame-2'],
  selectedImageIds: many.images.map(image => image.imageId),
};
const spaced = templateShowcaseSelection(many, poseState, 6, 5);
const unspaced = templateShowcaseSelection(many, poseState, 6);
assert.deepStrictEqual(spaced.selectedImageIds, ['frame-0', 'frame-1', 'frame-4', 'frame-433', 'frame-26', 'frame-48']);
assert.deepStrictEqual(unspaced.selectedImageIds, ['frame-0', 'frame-1', 'frame-4', 'frame-433', 'frame-3', 'frame-5']);
assert.deepStrictEqual(spaced.spacing, { percent: 5, distance: 22, exceptions: [
  { imageId: 'frame-1', reason: 'pinned' },
  { imageId: 'frame-4', reason: 'retained-color coverage' },
] });
assert(spaced.complete && unspaced.complete);
assert.deepStrictEqual(templateShowcaseSelection(many, { ...poseState, excludedPoseImageIds: ['frame-4'] }, 5, 5).missingColorIds, [blue]);
const tight = templateShowcaseSelection(collective, state, 3, 90);
assert.deepStrictEqual(tight.selectedImageIds, three.selectedImageIds);
assert(tight.spacing.exceptions.some(item => item.reason === 'requested minimum'));
assert.deepStrictEqual(templateShowcaseSelection(visualCollective, { ...state, pinnedPoseImageIds: ['same-copy'] }, 3, 5).selectedImageIds, ['same-copy', 'different-pose']);
assert.deepStrictEqual(templateShowcaseSelection(visualCollective, { ...state, excludedPoseImageIds: ['same-tight'] }, 3, 5).selectedImageIds, ['different-pose', 'same-copy']);
const regionalDuplicate = { ...visualCollective, images: visualCollective.images.slice(0, 2) };
const regionalSelection = templateShowcaseSelection(regionalDuplicate, {
  ...state,
  excludedRegions: [{ imageId: 'same-tight', rect: { x: 1, y: 1, width: 1, height: 1 } }],
}, 1, 5);
assert.deepStrictEqual(regionalSelection.selectedImageIds, ['same-copy'], 'duplicate detection retains the variant with effective color coverage');
assert(regionalSelection.complete);

const layer=buildTemplateSwatchLayer(collective,state,{enabled:true,cellSize:4,gap:1,columns:2});assert.strictEqual(layer.image.imageId,'ikemaker:template-swatches');assert.deepStrictEqual([layer.sprite.width,layer.sprite.height],[9,9]);assert.strictEqual(layer.colors.length,3,'the chosen transparent/background color is not duplicated in the swatch layer');assert.deepStrictEqual([...layer.sprite.rgba.subarray(0,4)],[255,0,0,255]);
assert.strictEqual(buildTemplateSwatchLayer(collective,state,{enabled:false}),null);
const darkest='1,2,3,255',labelCollective={...collective,entries:[...collective.entries,{colorId:darkest,rgba:[1,2,3,255],count:1}]},named=buildTemplateSwatchLayers(labelCollective,state,{enabled:true,cellSize:4,gap:1,columns:2,groups:[{id:'fire',name:'Fire',order:'dark-to-light',colorIds:[red,green,blue]}]});assert.strictEqual(named.layers[0].image.name,'Fire');assert.strictEqual(named.layers[0].group.labelColorId,darkest,'every group name uses the darkest retained image color, including an unassigned retained color');assert(named.layers[0].sprite.height>9,'named swatch layers reserve raster space for their visible name');
const custom=buildTemplateSwatchLayers(labelCollective,state,{enabled:true,cellSize:4,gap:1,columns:2,annotationColorId:'12,34,56,255',groups:[{id:'fire',name:'Fire',order:'dark-to-light',colorIds:[red,green,blue]}]});assert.strictEqual(custom.layers[0].group.labelColorId,'12,34,56,255','the shared line/text override controls every group label');
Module._load=originalLoad;
console.log('Palette template creation auto-selection and draggable swatch layer tests passed');
