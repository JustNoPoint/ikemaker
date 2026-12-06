'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { createSffV21Png8Bytes } = require('../src/sff_v21_png8_writer');
const { encodeIndexedPng, readIndexedPng } = require('../src/palette_indexed_png');
const { paletteRgba, parseSffBuffer, rgbaPng, spriteIndexPlane } = require('../src/sff_reader');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function existingArchive() {
  const colors = Array.from({ length: 256 }, (_, index) => [index,index,index,index ? 255 : 0]);
  const plane = Buffer.from([1]), image = encodeIndexedPng({ width:1, height:1 }, plane, colors);
  const source = { relativePath: 'source.png', byteHash:sha(image), decodedHash:sha(plane), width:1, height:1 };
  const spec = createSffBuildSpecification({ planId:'layered-intake', sourceRoot:'input', target:{ archiveIdentity:'archive.sff', archiveFingerprint:null, sffVersion:'2.1' },
    requirements:['sff-v2.1','preserve-authored-physical-order','immutable-source-snapshots','candidate-before-adoption','sprite-png8','embedded-palettes'],
    sprites:[{ entryId:'sprite:0', group:70, number:1, axisX:0, axisY:0, colorDepth:8, format:'png8', compression:'png8', paletteId:'palette:0', duplicatePolicy:'preserve-separate', crop:{ mode:'none', axisDeltaX:0, axisDeltaY:0 }, source }],
    palettes:[{ entryId:'palette:0', group:1, number:1, tableOrder:'sff', duplicatePolicy:'preserve-separate', colors, source }], decisions:[], options:{ shared:{ fullRebuild:true }, backends:{} } });
  return createSffV21Png8Bytes(spec, { sources:new Map([['source.png', image]]) });
}

function createPsd(root, name, swatch = [255,0,0,255]) {
  const files = [[255,0,0,255],[255,0,0,255],[0,0,255,255],swatch].map((color, index) => {
    const filename = path.join(root, `${name}-${index}.png`);
    fs.writeFileSync(filename, rgbaPng(2,2,Buffer.from([...color,...color,...color,...color])));
    return filename;
  });
  const psd = path.join(root, `${name}.psd`);
  const built = spawnSync('magick',[files[0],'(',files[1],'-set','label','Base',')','(',files[2],'-set','label','Layer 1',')','(',files[3],'-set','label','Background',')','-type','TrueColorAlpha',psd], { encoding:'utf8' });
  assert.equal(built.status, 0, built.stderr);
  return psd;
}

test('Named PSD intake writes reviewed Advanced Layered and compact conversions with exact palettes', { skip: spawnSync('magick',['-version']).status !== 0 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-layered-route-'));
  const api = { Uri:{ file:fsPath=>({fsPath}) }, ViewColumn:{ Active:1 }, window:{showQuickPick:async (choices, options)=>options?.canPickMany?choices.filter(choice=>choice.picked):choices.find(choice=>choice.mode==='layers')},
    workspace:{ workspaceFolders:[{ uri:{ fsPath:root } }], getConfiguration:()=>({ get:(_key, fallback)=>fallback }) }, commands:{executeCommand:async()=>true} };
  const previous = Module._load;
  let workspace;
  try {
    Module._load = function(request,...rest){ return request==='vscode'?api:previous.call(this,request,...rest); };
    workspace = require('../src/sff_add_sprites_workspace');
    require('../src/related_work');
  } finally { Module._load = previous; }
  require('../src/sff_private_storage').register({ globalStorageUri:{ fsPath:root } });
  try {
    const target=path.join(root,'archive.sff'), airPath=path.join(root,'archive.air'), original=existingArchive();
    fs.writeFileSync(target, original);
    const initialAir='[Begin Action 1]\n70, 1, 0, 0, 5\n';
    fs.writeFileSync(airPath, initialAir);
    const psd=createPsd(root,'pose'), other=createPsd(root,'different',[0,255,0,255]);
    const session=workspace.createEmbeddedSession(target,api);
    function request(sources) {
      const groups = require('../src/sff_layer_intake_controls').groupLayerSources(sources);
      const layerPlan = groups.map(group=>({ key:group.key, name:group.name, slot:group.sources[0].suggestedSlot, sourceIds:group.sources.map(source=>source.id), palette:'own' }));
      const overrides = layerPlan.filter(row=>typeof row.slot==='number').map(row=>({ key:row.key, fields:{
        'palette.mode':'shared', 'palette.group':8, 'palette.index':2, 'palette.order':'hexadecimal', 'preview.enabled':true,
        'air.enabled':true, 'air.target':airPath, 'air.action':20+row.slot, 'air.duration':4,
        ...(row.slot?{'numbering.group':999,'air.frameOverrides':{[row.sourceIds[0]]:{duration:7,x:-4}}}:{})
      } }));
      return { group:5, startIndex:3, anchor:'top-left', cropMode:'none', numberingMode:'consecutive', collisionPolicy:'stop',
        revision:1, palette:'image', sourceIds:sources.map(source=>source.id), layerPlan, advancedLayered:{ overrides } };
    }
    try {
      const mismatched=await session.seedSources([psd,other]);
      const rejected=await session.handle({ ...request(mismatched), action:'layeredIntakeReview' });
      assert.match(rejected.error, /different transparency background swatches/);
      const sources=await session.seedSources([psd]), choices=request(sources);
      const overlapping = structuredClone(choices);
      overlapping.advancedLayered.overrides[1].fields['numbering.group'] = 5;
      const overlap = await session.handle({ ...overlapping, action:'layeredIntakeReview' });
      assert.match(overlap.error, /Layer 1 and Base both request sprite 5,3/);
      const review=await session.handle({ ...choices, action:'layeredIntakeReview' });
      assert.ifError(review.error?Error(review.error):null);
      assert.deepEqual(review.state.items.map(row=>[row.identity,row.paletteId]), [['5,3','8,2'],['999,3','8,2']]);
      const approval={ token:review.state.token };
      const unviewed=await session.handle({ ...choices, action:'buildNow', layeredApproval:approval });
      assert.match(unviewed.message, /actual staged indexed preview/);
      assert.equal(review.state.composites.length,1);
      const compositeRequest={action:'layeredIntakeFrame',revision:1,token:approval.token,sourceId:review.state.composites[0].id};
      assert.match((await session.handle(compositeRequest)).error,/page 1 is the top or bottom/);
      const composite=await session.handle({...compositeRequest,stackDirection:'bottom-first'});
      assert.ifError(composite.error?Error(composite.error):null);
      const compositeBytes=Buffer.from(composite.frame.indexed.split(',')[1],'base64');
      assert.deepEqual([...require('../src/palette_index_organizer_model').decodePng(compositeBytes).rgba.subarray(0,4)],[0,0,255,255]);
      for(const item of review.state.items){
        const response=await session.handle({ action:'layeredIntakeFrame', revision:1, token:approval.token, sourceId:item.id });
        assert.ifError(response.error?Error(response.error):null);
        const decoded=readIndexedPng(Buffer.from(response.frame.indexed.split(',')[1],'base64'));
        assert.deepEqual(decoded.colors[0],[255,0,0,0]);
        assert.ok(decoded.indices.every(index=>index>0), 'the PSD background swatch never removes same-colored opaque artwork');
      }
      assert.deepEqual(fs.readFileSync(target), original);
      assert.equal(fs.readFileSync(airPath,'utf8'), initialAir);
      fs.appendFileSync(airPath,'; external edit\n');
      const stale=await session.handle({ ...choices, action:'buildNow', layeredApproval:approval });
      assert.match(stale.message, /preview|changed/);
      assert.deepEqual(fs.readFileSync(target), original);
      fs.writeFileSync(airPath, initialAir);
      const written=await session.handle({ ...choices, action:'buildNow', layeredApproval:approval });
      assert.equal(written.type,'written',written.message);
      const final=parseSffBuffer(fs.readFileSync(target),target);
      assert.deepEqual(final.sprites.map(row=>[row.group,row.number]),[[70,1],[5,3],[999,3]]);
      assert.equal(final.palettes.length,2);
      assert.equal(final.sprites[1].paletteIndex,final.sprites[2].paletteIndex);
      assert.deepEqual(paletteRgba(final,final.sprites[1].paletteIndex).slice(0,3),[[255,0,0,0],[0,0,255,255],[255,0,0,255]]);
      assert.deepEqual([...spriteIndexPlane(final,final.sprites[1]).indices],[2,2,2,2]);
      assert.match(fs.readFileSync(airPath,'utf8'),/\[Begin Action 20\]\s*5, 3, 0, 0, 4/);
      assert.match(fs.readFileSync(airPath,'utf8'),/\[Begin Action 21\]\s*999, 3, -4, 0, 7/);
    } finally { session.dispose(); }
    const compact = workspace.createEmbeddedSession(target, api);
    try {
      const sources = await compact.seedSources([psd]);
      const layerPlan = require('../src/sff_layer_intake_controls').groupLayerSources(sources).map(group => ({
        key:group.key, name:group.name, slot:group.sources[0].suggestedSlot === 1 ? 'skip' : group.sources[0].suggestedSlot,
        sourceIds:group.sources.map(source => source.id), palette:'own'
      }));
      const choices = { group:6, startIndex:12, anchor:'top-left', cropMode:'none', numberingMode:'stepped', collisionPolicy:'stop',
        revision:3, palette:'image', sourceIds:sources.map(source => source.id), layerPlan, previewConversion:true, conversionDestination:'write' };
      const before = fs.readFileSync(target);
      const review = await compact.handle({ ...choices, action:'conversionReview' });
      assert.ifError(review.error ? Error(review.error) : null);
      assert.deepEqual(review.state.items.map(row => row.identity), ['6,12']);
      assert.equal(review.state.items[0].label, 'pose.psd · Base');
      const conversionApproval = { token:review.state.token };
      assert.match((await compact.handle({ ...choices, action:'buildNow', conversionApproval })).message, /open|look|view/i);
      const response = await compact.handle({ action:'conversionFrame', revision:3, token:conversionApproval.token, index:0 });
      assert.ifError(response.error ? Error(response.error) : null);
      const preview = readIndexedPng(Buffer.from(response.frame.indexed.split(',')[1], 'base64'));
      assert.deepEqual(preview.colors.slice(0,2), [[255,0,0,0],[255,0,0,255]]);
      assert.match((await compact.handle({ ...choices, startIndex:13, action:'buildNow', conversionApproval })).message, /current staged indexed output/i);
      assert.deepEqual(fs.readFileSync(target), before);
      const written = await compact.handle({ ...choices, action:'buildNow', conversionApproval });
      assert.equal(written.type, 'written', written.message);
      const final = parseSffBuffer(fs.readFileSync(target), target);
      const sprite = final.sprites.at(-1);
      assert.deepEqual([sprite.group,sprite.number], [6,12]);
      assert.deepEqual(spriteIndexPlane(final,sprite).indices, preview.indices);
      assert.deepEqual(paletteRgba(final,sprite.paletteIndex), preview.colors);
    } finally { compact.dispose(); }
  } finally { fs.rmSync(root,{ recursive:true,force:true }); }
});
