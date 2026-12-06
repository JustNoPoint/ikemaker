'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { createSffBuildSpecification } = require('../src/sff_build_specification');
const { encodeIndexedPng, readIndexedPng } = require('../src/palette_indexed_png');
const { createSffV21Png8Bytes } = require('../src/sff_v21_png8_writer');
const { createSffV21Bytes } = require('../src/sff_v21_writer');
const { parseSffBuffer, rgbaPng, paletteRgba, spriteIndexPlane } = require('../src/sff_reader');

const sha = value => crypto.createHash('sha256').update(value).digest('hex');

test('compact review stages two exact sprites and writes one shared palette in a real SFF candidate', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-quick-index-intake-route-'));
  const api = { Uri: { file: fsPath => ({ fsPath, toString: () => fsPath }) }, ViewColumn: { Active: 1 }, window: {},
    workspace: { workspaceFolders: [{ uri: { fsPath: root } }], getConfiguration: () => ({ get: (_key, fallback) => fallback }) }, commands: { executeCommand: async () => true } };
  let retainedHandoff;
  api.commands.executeCommand = async (name, _uri, options) => {
    if (name === 'ikemen.palette.openWorkspace') retainedHandoff = options.handoff;
    return true;
  };
  const originalLoad = Module._load;
  let workspace, creator;
  try {
    Module._load = function(request, ...args) { return request === 'vscode' ? api : originalLoad.call(this, request, ...args); };
    workspace = require('../src/sff_add_sprites_workspace');
    creator = require('../src/sff_creator_workspace');
    require('../src/sff_assigned_air');
  } finally { Module._load = originalLoad; }
  require('../src/sff_private_storage').register({ globalStorageUri: { fsPath: root } });
  const writerPreference = require('../src/sff_writer_preference'), preferences = new Map();
  const writerRegistration = writerPreference.register({ workspaceState: {
    get: (key, fallback) => preferences.get(key) ?? fallback,
    update: async (key, value) => { preferences.set(key, value); },
  } });
  try {
    const target = path.join(root, 'active.sff'), plane = Buffer.from([1]);
    const colors = Array.from({ length: 256 }, (_, i) => [i, i, i, i ? 255 : 0]);
    const original = encodeIndexedPng({ width: 1, height: 1 }, plane, colors);
    const source = { relativePath: 'original.png', byteHash: sha(original), decodedHash: sha(plane), width: 1, height: 1 };
    const specification = createSffBuildSpecification({ planId: 'quick-index-route', sourceRoot: 'input', target: { archiveIdentity: 'active.sff', archiveFingerprint: null, sffVersion: '2.1' },
      requirements: ['sff-v2.1','preserve-authored-physical-order','immutable-source-snapshots','candidate-before-adoption','sprite-png8','embedded-palettes'],
      sprites: [{ entryId: 'sprite:0', group: 70, number: 12, axisX: 0, axisY: 0, colorDepth: 8, format: 'png8', compression: 'png8', paletteId: 'palette:0', duplicatePolicy: 'preserve-separate', crop: { mode: 'none', axisDeltaX: 0, axisDeltaY: 0 }, source }],
      palettes: [{ entryId: 'palette:0', group: 1, number: 1, tableOrder: 'sff', duplicatePolicy: 'preserve-separate', colors, source }],
      decisions: [], options: { shared: { fullRebuild: true }, backends: {} } });
    const originalArchive = createSffV21Png8Bytes(specification, { sources: new Map([['original.png', original]]) });
    fs.writeFileSync(target, originalArchive);
    const retainedSource = path.join(root, 'retained-before-quick.png');
    fs.writeFileSync(retainedSource, original);
    await creator.stageCompactIntake(target, [retainedSource], { group: 90, startIndex: 0, paletteChoice: 'image', preferredWriter: 'ikemaker' });
    const pathFor = (name, rgba) => { const filename = path.join(root, name); fs.writeFileSync(filename, rgbaPng(1, 1, Buffer.from(rgba))); return filename; };
    const files = [pathFor('70-11.png', [255,0,0,255]), pathFor('70-12.png', [0,255,0,255]), pathFor('70-13.png', [0,0,255,255])];
    const session = workspace.createEmbeddedSession(target, api);
    try {
      assert.equal(session.model.quickIndex, true);
      const shown = await session.seedSources(files);
      assert.equal(shown.length, 3);
      const choices = { sourceIds: shown.map(row => row.id), group: 70, startIndex: 11, numberingMode: 'consecutive', collisionPolicy: 'skip',
        anchor: 'top-left', offsetX: 0, offsetY: 0, cropMode: 'none', palette: 'quick-index',
        quickIndexDestination: 'stage', quickIndexSettings: { order: 'hexadecimal', transparency: { mode: 'alpha' } } };
      const reply = await session.handle({ ...choices, action: 'quickIndexReview', revision: 1 });
      assert.ifError(reply.error ? Error(reply.error) : null);
      assert.deepEqual(reply.state.items.map(item => [item.identity, item.label]), [['70,13', '70-12.png'], ['70,14', '70-13.png']]);
      assert.equal(reply.state.review.uniqueColorCount, 2);
      assert.equal(reply.state.palette.some(color => color[0] === 255), false);
      const wrongAction = await session.handle({ ...choices, action: 'buildNow', quickIndexApproval: { token: reply.state.token } });
      assert.equal(wrongAction.type, 'result');
      assert.match(wrongAction.message, /Review Quick Index for this destination/);
      assert.equal(session.consumed, false);
      const result = await session.handle({ ...choices, action: 'openAdvanced', quickIndexApproval: { token: reply.state.token } });
      assert.equal(result.type, 'close', result.message);
      const { draft } = creator.compactIntakeBaseDraft(target);
      assert.deepEqual(draft.sources.map(row => row.name), ['retained-before-quick.png', '70-11.png · image 0', '70-12.png · image 0', '70-13.png · image 0']);
      assert.ok(draft.sources.every(row => fs.existsSync(row.path)));
      assert.equal(draft.configuration.importedPalettes.length, 1);
      const packaged = await creator.createReviewedPackage(root, draft, false);
      const spec = packaged.build.specification, packageSources = new Map(spec.sprites.map(entry => [entry.source.relativePath, fs.readFileSync(path.resolve(packaged.build.outputDirectory, entry.source.relativePath))]));
      const candidate = parseSffBuffer(createSffV21Bytes(spec, { sources: packageSources }), target);
      assert.equal(candidate.palettes.length, 3);
      const sprites = candidate.sprites.filter(sprite => sprite.group === 70 && sprite.number >= 13);
      assert.deepEqual(sprites.map(sprite => sprite.number), [13,14]);
      assert.equal(sprites[0].paletteIndex, sprites[1].paletteIndex);
      const stored = paletteRgba(candidate, sprites[0].paletteIndex);
      assert.deepEqual(stored.slice(0,3), [[0,0,0,0],[0,0,255,255],[0,255,0,255]]);
      assert.deepEqual(sprites.map(sprite => [...spriteIndexPlane(candidate, sprite).indices]), [[2],[1]]);
      assert.deepEqual(fs.readFileSync(target), originalArchive);
      const model = { draft, plan: creator.draftToPlan(draft), applyState: { enabled: true } };
      for (const html of [workspace.html({ ...session.model, sources: shown }), creator.html(model)]) {
        const client = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1];
        assert.ok(client);
        new vm.Script(client);
      }
      const conversion = workspace.createEmbeddedSession(target, api);
      try {
        const conversionRows = await conversion.seedSources(files);
        const choices = { sourceIds: conversionRows.map(row => row.id), group: 82, startIndex: 0,
          numberingMode: 'consecutive', collisionPolicy: 'stop', anchor: 'top-left', offsetX: 0, offsetY: 0,
          cropMode: 'none', palette: 'image', previewConversion: true, conversionDestination: 'write' };
        const reviewed = await conversion.handle({ ...choices, action: 'conversionReview', revision: 1 });
        assert.ifError(reviewed.error ? Error(reviewed.error) : null);
        assert.equal(reviewed.state.items.length, 3);
        assert.deepEqual(reviewed.state.items.map(row => row.identity), ['82,0', '82,1', '82,2']);
        const unviewed = await conversion.handle({ ...choices, action: 'buildNow', conversionApproval: { token: reviewed.state.token } });
        assert.equal(unviewed.type, 'result');
        assert.equal(conversion.consumed, false);
        const opened = await conversion.handle({ ...choices, action: 'conversionFrame', revision: 1, token: reviewed.state.token, index: 0 });
        assert.ifError(opened.error ? Error(opened.error) : null);
        assert.ok(opened.frame);
        await assert.rejects(conversion.handle({ ...choices, action: 'stage', conversionApproval: { token: reviewed.state.token } }), /destination/i);
        assert.deepEqual(fs.readFileSync(target), originalArchive);
      } finally { conversion.dispose(); }
      const writer = workspace.createEmbeddedSession(target, api);
      try {
        const writeRows = await writer.seedSources(files);
        const writeChoices = { ...choices, sourceIds: writeRows.map(row => row.id), quickIndexDestination: 'write' };
        const review = await writer.handle({ ...writeChoices, action: 'quickIndexReview', revision: 2 });
        assert.ifError(review.error ? Error(review.error) : null);
        assert.deepEqual(review.state.items.map(item => item.identity), ['70,11', '70,13']);
        assert.equal(review.state.palette.some(color => color[1] === 255), false);
        const paletteRoute = require('../src/sff_needs_palette_handoff');
        const workshop = await writer.handle({ ...writeChoices, action: 'quickIndexWorkshop', quickIndexApproval: { token: review.state.token } });
        assert.equal(workshop.type, 'close', workshop.message);
        assert.equal(retainedHandoff.workshopReview.token, review.state.token);
        let context = { needsPaletteHandoff: retainedHandoff };
        const service = { snapshot: () => ({ context }), mutate: (_filename, patch) => ({ context: context = { ...context, ...patch.context } }) };
        const edit = { handoffHash: retainedHandoff.handoffHash, order: [0,2,1], placement: { group: 1, number: 1 } };
        await assert.rejects(paletteRoute.returnToIntake(service, target, assert.fail, edit), /already exists/);
        await assert.rejects(paletteRoute.returnToIntake(service, target, assert.fail, { ...edit, order: [1,0,2] }), /transparent index 0/);
        await assert.rejects(paletteRoute.returnToIntake(service, target, assert.fail, { ...edit, handoffHash: 'stale' }), /handoff changed/);
        assert.equal(context.needsPaletteHandoff.handoffHash, retainedHandoff.handoffHash);
        const receiver = workspace.createEmbeddedSession(target, api);
        const restored = await paletteRoute.returnToIntake(service, target, handoff => receiver.restoreRetained(handoff), { ...edit, placement: { group: 4, number: 22 }, label: 'Fixture review' });
        assert.equal(context.needsPaletteHandoff, null);
        assert.deepEqual(restored.sources.map(row => row.id), writeChoices.sourceIds);
        assert.deepEqual(restored.choices.quickIndex, { settings: writeChoices.quickIndexSettings, destination: 'write' });
        assert.deepEqual(fs.readFileSync(target), originalArchive);
        const after = await receiver.handle({ ...writeChoices, action: 'quickIndexReview', revision: 3 });
        assert.ifError(after.error ? Error(after.error) : null);
        assert.notEqual(after.state.token, review.state.token);
        assert.deepEqual(after.state.placement, { group: 4, number: 22 });
        assert.equal(after.state.paletteLabel, 'Fixture review');
        assert.deepEqual(after.state.palette, [review.state.palette[0],review.state.palette[2],review.state.palette[1]]);
        const stale = await receiver.handle({ ...writeChoices, action: 'buildNow', quickIndexApproval: { token: review.state.token } });
        assert.match(stale.message, /changed/);
        const written = await receiver.handle({ ...writeChoices, action: 'buildNow', quickIndexApproval: { token: after.state.token } });
        receiver.dispose();
        assert.equal(written.type, 'written', written.message);
        assert.equal(written.built.verified, true);
        const final = parseSffBuffer(fs.readFileSync(target), target);
        assert.deepEqual(final.sprites.map(sprite => sprite.number), [12,11,13]);
        assert.equal(final.palettes.length, 2);
        assert.equal(final.sprites[1].paletteIndex, final.sprites[2].paletteIndex);
        const entry = final.palettes[final.sprites[1].paletteIndex];
        assert.deepEqual([entry.group, entry.number], [4,22]);
        assert.deepEqual(paletteRgba(final, entry.index).slice(0,3), after.state.palette);
        const metadata = new (require('../src/palette_domain_registry').PaletteDomainRegistry)(root).snapshot(target);
        const reconciled = require('../src/palette_domain_model').reconcileArchive(metadata.archive, require('../src/palette_matrix_model').inventory(final));
        assert.deepEqual(reconciled.paletteNames.map(row=>[row.key,row.metadata.name,row.resolved,row.stale]), [['4,22','Fixture review',true,false]]);
        assert.deepEqual(final.sprites.slice(1).map(sprite => [...spriteIndexPlane(final,sprite).indices]), [[1],[2]]);
        assert.equal(creator.compactIntakeBaseDraft(target).draft.sources.length, 4, 'direct Write preserves all retained Creator rows');
      } finally { writer.dispose(); }
      const paletteRoute = require('../src/sff_needs_palette_handoff');
      const rgbSender = workspace.createEmbeddedSession(target,api);
      try {
        const chosen = await rgbSender.seedSources([files[0],files[2]]);
        const choices = { sourceIds:chosen.map(row=>row.id), group:75, startIndex:0, numberingMode:'consecutive',
          collisionPolicy:'stop', anchor:'top-left', offsetX:0, offsetY:0, cropMode:'none', palette:'quick-index',
          quickIndexDestination:'write', quickIndexSettings:{ order:'first-occurrence', transparency:{ mode:'alpha' } } };
        const review = await rgbSender.handle({ ...choices, action:'quickIndexReview', revision:1 });
        const opened = await rgbSender.handle({ ...choices, action:'quickIndexWorkshop', quickIndexApproval:{ token:review.state.token } });
        assert.equal(opened.type,'close',opened.message);
        let context = { needsPaletteHandoff:retainedHandoff };
        const service = { snapshot:()=>({ context }), mutate:(_filename,patch)=>({ context:context={ ...context,...patch.context } }) };
        const edit = { handoffHash:retainedHandoff.handoffHash, order:[0,2,1], placement:{ group:4, number:23 } };
        await assert.rejects(paletteRoute.returnToIntake(service,target,assert.fail,{ ...edit, edits:[{slot:0,rgb:[2,3,4]}] }), /above 0/);
        await assert.rejects(paletteRoute.returnToIntake(service,target,assert.fail,{ ...edit, edits:[{slot:1,rgb:[2,3,4,17]}] }), /three color channels/);
        const receiver = workspace.createEmbeddedSession(target,api);
        try {
          await paletteRoute.returnToIntake(service,target,record=>receiver.restoreRetained(record),{ ...edit, edits:[{ slot:1,rgb:[35,17,90] }] });
          const returned = await receiver.handle({ ...choices, action:'quickIndexReview', revision:2 });
          assert.ifError(returned.error ? Error(returned.error) : null);
          assert.deepEqual(returned.state.items.map(row=>row.recoloredPixels),[1,0]);
          const frame = await receiver.handle({ action:'quickIndexFrame', revision:2, token:returned.state.token,index:0 });
          const reviewed = readIndexedPng(Buffer.from(frame.frame.indexed.split(',')[1],'base64'));
          const previous = fs.readFileSync(target);
          const withoutApproval = await receiver.handle({ ...choices, action:'buildNow', quickIndexApproval:{ token:returned.state.token } });
          assert.match(withoutApproval.message,/Explicitly approve/);
          assert.deepEqual(fs.readFileSync(target),previous);
          const wrote = await receiver.handle({ ...choices, action:'buildNow', quickIndexApproval:{ token:returned.state.token,recolorToken:returned.state.recolor.token } });
          assert.equal(wrote.type,'written',wrote.message);
          const final = parseSffBuffer(fs.readFileSync(target),target), sprites=final.sprites.filter(row=>row.group===75);
          assert.equal(sprites.length,2);
          assert.equal(sprites[0].paletteIndex,sprites[1].paletteIndex);
          const stored = final.palettes[sprites[0].paletteIndex], colors=paletteRgba(final,stored.index);
          assert.deepEqual([stored.group,stored.number],[4,23]);
          assert.deepEqual(spriteIndexPlane(final,sprites[0]).indices,reviewed.indices);
          assert.deepEqual(colors.slice(0,3),[[0,0,0,0],[0,0,255,255],[35,17,90,255]]);
        } finally { receiver.dispose(); }
      } finally { rgbSender.dispose(); }
      const externalRoot = path.join(root,'external-project');
      fs.mkdirSync(externalRoot);
      const priorFolders = api.workspace.workspaceFolders;
      api.workspace.workspaceFolders = [{ uri:{ fsPath:externalRoot } }];
      const externalTarget = path.join(externalRoot,'named-external.sff');
      fs.writeFileSync(externalTarget,originalArchive);
      const sender = workspace.createEmbeddedSession(externalTarget,api), receiver = workspace.createEmbeddedSession(externalTarget,api);
      try {
        const chosen = await sender.seedSources([files[0],files[2]]);
        const choices = { sourceIds:chosen.map(row=>row.id), group:79, startIndex:0, numberingMode:'consecutive',
          collisionPolicy:'stop', anchor:'top-left', offsetX:0, offsetY:0, cropMode:'none', palette:'quick-index',
          quickIndexDestination:'stage', quickIndexSettings:{ order:'first-occurrence', transparency:{ mode:'alpha' } } };
        const review = await sender.handle({ ...choices, action:'quickIndexReview', revision:1 });
        assert.ifError(review.error ? Error(review.error) : null);
        assert.equal((await sender.handle({ ...choices, action:'quickIndexWorkshop', quickIndexApproval:{ token:review.state.token } })).type,'close');
        let context = { needsPaletteHandoff:retainedHandoff };
        const service = { snapshot:()=>({ context }), mutate:(_filename,patch)=>({ context:context={ ...context,...patch.context } }) };
        await paletteRoute.returnToIntake(service,externalTarget,record=>receiver.restoreRetained(record),{
          handoffHash:retainedHandoff.handoffHash, order:[0,1,2], placement:{ group:8, number:7 }, label:'External indexed artwork'
        });
        const returned = await receiver.handle({ ...choices, action:'quickIndexReview', revision:2 });
        assert.ifError(returned.error ? Error(returned.error) : null);
        assert.equal((await receiver.handle({ ...choices, action:'openAdvanced', quickIndexApproval:{ token:returned.state.token } })).type,'close');
        const { draft } = creator.compactIntakeBaseDraft(externalTarget);
        const packaged = await creator.createReviewedPackage(externalRoot,draft,false);
        const { prepareImportedPaletteNames, creatorBuildRoute } = require('../src/sff_imported_palette_names');
        assert.equal(creatorBuildRoute(draft,'ikemaker',packaged.plan.ready),'buildDirectAirBuiltIn');
        const withUnnamedOnly = { ...draft, sources:[creator.sourceFromFile(retainedSource)] };
        const unnamedReady = creator.draftToPlan(withUnnamedOnly).ready;
        assert.equal(unnamedReady.length,1);
        assert.equal(creatorBuildRoute(withUnnamedOnly,'ikemaker',unnamedReady),'startProductionBuiltIn');
        assert.equal(prepareImportedPaletteNames(api,externalTarget,withUnnamedOnly,unnamedReady),undefined);
        const { executeGeneratedBuild } = require('../src/sff_commands');
        const registry = new (require('../src/palette_domain_registry').PaletteDomainRegistry)(externalRoot);
        const previous = registry.snapshot(externalTarget);
        const oldInventory = require('../src/palette_matrix_model').inventory(parseSffBuffer(originalArchive,externalTarget));
        const oldName = { name:'Existing palette name', aliases:['Retained alias'], confirmedColorHash:oldInventory.palettes[0].effectiveColorHash,
          reviewedPhysicalIndex:0, reviewedInventoryHash:oldInventory.inventoryHash, updatedAt:'2026-01-01T00:00:00.000Z' };
        const capture = () => prepareImportedPaletteNames(api,externalTarget,draft,packaged.plan.ready);
        const stale = capture();
        await assert.rejects(executeGeneratedBuild(packaged.build,{ companionArtifacts:stale, confirmAdoption:async () => {
          registry.update(externalTarget, { byteHash:previous.byteHash, revision:previous.document.revision }, { kind:'putPaletteName', coordinate:{ group:1, number:1 }, value:oldName });
          return true;
        } }), /Palette metadata changed/i);
        assert.deepEqual(fs.readFileSync(externalTarget),originalArchive);
        const coordinate = { group:8, number:7 };
        const writeMetadata = operation => {
          const current = registry.snapshot(externalTarget);
          return registry.update(externalTarget,{ byteHash:current.byteHash, revision:current.document.revision },operation);
        };
        writeMetadata({ kind:'putPaletteName', coordinate, value:{ name:'Reserved by another review' } });
        assert.throws(capture,/already has a stored palette or name/);
        assert.equal(registry.snapshot(externalTarget).archive.paletteNames['8,7'].name,'Reserved by another review');
        writeMetadata({ kind:'deletePaletteName', coordinate });
        const spec = packaged.build.specification;
        const stagedBytes = new Map(spec.sprites.map(row=>[row.source.relativePath,fs.readFileSync(path.resolve(packaged.build.outputDirectory,row.source.relativePath))]));
        const candidate = createSffV21Bytes(spec,{ sources:stagedBytes });
        const rejectedInstallation = capture()({ targetPath:externalTarget, byteHash:sha(candidate), bytes:candidate });
        const metadataBefore = fs.readFileSync(previous.filename);
        const { adoptCandidateWithArtifacts, captureTarget } = require('../src/sff_build_safety');
        const faultyFs = { ...fs, renameSync(from,to) {
          if (from.endsWith('.tmp') && to === previous.filename) throw Error('injected palette metadata install failure');
          fs.renameSync(from,to);
        } };
        assert.throws(()=>adoptCandidateWithArtifacts(faultyFs,candidate,captureTarget(fs,externalTarget),rejectedInstallation),/injected palette metadata install failure/);
        assert.deepEqual(fs.readFileSync(externalTarget),originalArchive);
        assert.deepEqual(fs.readFileSync(previous.filename),metadataBefore);
        const fresh = capture();
        const applied = await executeGeneratedBuild(packaged.build,{ companionArtifacts:fresh, confirmAdoption:async()=>true });
        assert.equal(applied.cancelled,false);
        const saved = registry.snapshot(externalTarget);
        assert.equal(saved.archive.paletteNames['1,1'].name,'Existing palette name');
        const active = parseSffBuffer(fs.readFileSync(externalTarget),externalTarget);
        const named = require('../src/palette_domain_model').reconcileArchive(saved.archive,require('../src/palette_matrix_model').inventory(active)).paletteNames;
        assert.deepEqual(named.map(row=>[row.key,row.metadata.name,row.resolved,row.stale]),[['1,1','Existing palette name',true,false],['8,7','External indexed artwork',true,false]]);
        assert.deepEqual(saved.archive.paletteNames['1,1'].aliases,oldName.aliases);
        assert.equal(saved.archive.paletteNames['1,1'].updatedAt,oldName.updatedAt);
      } finally { sender.dispose(); receiver.dispose(); api.workspace.workspaceFolders = priorFolders; }
      const conversionTarget = path.join(root, 'conversion.sff');
      fs.writeFileSync(conversionTarget, originalArchive);
      const sourcePaths = [pathFor('gray-12.png', [12,12,12,255]), pathFor('gray-41.png', [41,41,41,255])];
      const conversions = [['image', false, 'ikemaker'], ['master:1,1', true, 'ikemaker'],
        ['image', true, 'ikemaker'], ['image', true, 'sprmake2']];
      for (const [index, [palette, reversed, mode]] of conversions.entries()) {
        await writerPreference.handle({ type:'sffWriterPreferenceChange', mode }, api);
        const conversion = workspace.createEmbeddedSession(conversionTarget, api);
        assert.equal(conversion.model.writerMode, mode);
        try {
          const sources = await conversion.seedSources(sourcePaths);
          const choices = { sourceIds:sources.map(row=>row.id), group:80+index, startIndex:0, numberingMode:'consecutive',
            collisionPolicy:'stop', anchor:'top-left', offsetX:0, offsetY:0, cropMode:'none', palette, reversed,
            previewConversion:true, conversionDestination:'write' };
          const review = await conversion.handle({ ...choices, action:'conversionReview', revision:1 });
          assert.ifError(review.error ? Error(review.error) : null);
          const frames = [];
          for (const position of [0,1]) {
            const reply = await conversion.handle({ action:'conversionFrame', revision:1, token:review.state.token, index:position });
            assert.ifError(reply.error ? Error(reply.error) : null);
            frames.push(readIndexedPng(Buffer.from(reply.frame.indexed.split(',')[1], 'base64')));
          }
          if (palette === 'image' && reversed) {
            const before = fs.readFileSync(conversionTarget);
            assert.deepEqual(frames[0].colors[1], [0,0,0,255], 'reversed RGB uses slot 254 and keeps the alpha of used slot 1');
            const stale = await conversion.handle({ ...choices, reversed:false, action:'buildNow', conversionApproval:{ token:review.state.token } });
            assert.match(stale.message, /Open the current staged indexed output/);
            assert.deepEqual(fs.readFileSync(conversionTarget), before);
          }
          const written = await conversion.handle({ ...choices, action:'buildNow', conversionApproval:{ token:review.state.token } });
          assert.equal(written.type, 'written', written.message);
          const final = parseSffBuffer(fs.readFileSync(conversionTarget), conversionTarget);
          const imports = final.sprites.filter(sprite => sprite.group === choices.group);
          assert.equal(imports.length, frames.length);
          imports.forEach((sprite, position) => {
            const plane = spriteIndexPlane(final, sprite);
            assert.deepEqual(plane.indices, frames[position].indices);
            const stored = paletteRgba(final, sprite.paletteIndex);
            for (const slot of new Set(plane.indices)) assert.deepEqual(stored[slot], frames[position].colors[slot]);
          });
        } finally {
          conversion.dispose();
          await writerPreference.handle({ type:'sffWriterPreferenceChange', mode:'ikemaker' }, api);
        }
      }
      const maskPath = path.join(root,'corner-mask.png');
      fs.writeFileSync(maskPath,rgbaPng(2,1,Buffer.from([235,1,100,128,12,12,12,255])));
      const masked = workspace.createEmbeddedSession(conversionTarget,api);
      try {
        const chosen = await masked.seedSources([maskPath]);
        const choices = { sourceIds:chosen.map(row=>row.id), group:86, startIndex:0, numberingMode:'consecutive',
          collisionPolicy:'stop', anchor:'top-left', offsetX:0, offsetY:0, cropMode:'none', palette:'master:1,1',
          masterTransparency:{ mode:'corner', corner:'top-left', sourceId:chosen[0].id, tolerance:0, scope:'global' },
          conversionDestination:'write', previewConversion:true };
        assert.equal((await masked.handle({ ...choices, masterTransparency:undefined, action:'preflightMaster' })).enabled,false);
        assert.equal((await masked.handle({ ...choices, action:'preflightMaster' })).enabled,true);
        const before = fs.readFileSync(conversionTarget);
        const bypass = await masked.handle({ ...choices, action:'buildNow', previewConversion:false });
        assert.match(bypass.message,/Review the exact master output/);
        const review = await masked.handle({ ...choices, action:'conversionReview', revision:1 });
        assert.ifError(review.error ? Error(review.error) : null);
        assert.deepEqual(review.state.masterMask.key,[235,1,100]);
        assert.equal(review.state.masterMask.keyedPartialAlphaPixels,1);
        const frame = await masked.handle({ action:'conversionFrame', revision:1, index:0, token:review.state.token });
        assert.equal(frame.frame.masterMask.keyedPixels,1);
        const staged = readIndexedPng(Buffer.from(frame.frame.indexed.split(',')[1],'base64'));
        assert.deepEqual([...staged.indices],[0,12]);
        const approval = { token:review.state.token, reviewedMaskPartialAlpha:true };
        const unapproved = await masked.handle({ ...choices, action:'buildNow', conversionApproval:{ token:review.state.token } });
        assert.match(unapproved.message,/Approve the reviewed partially transparent pixels/);
        const stale = await masked.handle({ ...choices, masterTransparency:{...choices.masterTransparency,tolerance:1},
          action:'buildNow', conversionApproval:approval });
        assert.match(stale.message,/Open the current staged indexed output/);
        assert.deepEqual(fs.readFileSync(conversionTarget),before);
        const result = await masked.handle({ ...choices, action:'buildNow', conversionApproval:approval });
        assert.equal(result.type,'written',result.message);
        const archive = parseSffBuffer(fs.readFileSync(conversionTarget),conversionTarget);
        const sprite = archive.sprites.find(row=>row.group===86);
        assert.deepEqual(spriteIndexPlane(archive,sprite).indices,staged.indices);
        assert.equal(paletteRgba(archive,sprite.paletteIndex)[0][3],0);
      } finally { masked.dispose(); }
      const previousMaskFolders = api.workspace.workspaceFolders;
      const maskedCreatorRoot = path.join(root,'masked-creator-workspace');
      fs.mkdirSync(maskedCreatorRoot);
      api.workspace.workspaceFolders = [{ uri:{ fsPath:maskedCreatorRoot } }];
      const creatorMask = workspace.createEmbeddedSession(conversionTarget,api);
      try {
        const chosen = await creatorMask.seedSources([maskPath]);
        const choices = { sourceIds:chosen.map(row=>row.id), group:87, startIndex:0, numberingMode:'consecutive',
          collisionPolicy:'stop', anchor:'top-left', offsetX:0, offsetY:0, cropMode:'none', palette:'master:1,1',
          masterTransparency:{ mode:'explicit',color:[235,1,100],tolerance:0,scope:'edge-connected' },
          conversionDestination:'stage',previewConversion:true };
        const before = fs.readFileSync(conversionTarget);
        const review = await creatorMask.handle({ ...choices,action:'conversionReview',revision:1 });
        assert.ifError(review.error ? Error(review.error) : null);
        const frame = await creatorMask.handle({ action:'conversionFrame',revision:1,index:0,token:review.state.token });
        assert.equal(frame.frame.masterMask.keyedPartialAlphaPixels,1);
        const result = await creatorMask.handle({ ...choices,action:'openAdvanced',
          conversionApproval:{token:review.state.token,reviewedMaskPartialAlpha:true} });
        assert.equal(result.type,'close',result.message);
        const { draft } = creator.compactIntakeBaseDraft(conversionTarget);
        assert.equal(draft.addedSpritePaletteId,'1,1');
        assert.deepEqual([...readIndexedPng(fs.readFileSync(draft.sources[0].path)).indices],[0,12]);
        assert.deepEqual(draft.sources[0].provenance.exactMaster.transparency.key,[235,1,100]);
        assert.deepEqual(fs.readFileSync(conversionTarget),before);
      } finally { creatorMask.dispose(); api.workspace.workspaceFolders = previousMaskFolders; }
    } finally { session.dispose(); }
  } finally {
    writerRegistration.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
