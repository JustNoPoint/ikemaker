'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseAir } = require('../src/air_preview_model');
const { applyIntakeAir } = require('../src/sff_intake_air_model');
const { reviewIntakeAir } = require('../src/sff_intake_air_review');
const { readAirTarget } = require('../src/sff_intake_air_artifacts');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-air-review-'));
  try {
    const sffPath = path.join(root, 'target.sff');
    const skippedAir = path.join(root, 'skipped.air');
    const chosenAir = path.join(root, 'chosen.animation');
    const original = '[Begin Action 0]\n0, 0, 0, 0, 1\n';
    fs.writeFileSync(skippedAir, original);
    fs.writeFileSync(chosenAir, original);
    const ready = [
      { sourceId: 'one', group: 9, number: 1, source: { name: 'one.png' } },
      { sourceId: 'two', group: 9, number: 7, source: { name: 'two.png' } }
    ];
    const targets = [{ filename: skippedAir }, { filename: chosenAir }];
    const answers = {
      'New AIR action number': '12', 'New AIR action name (optional)': 'Test walk',
      'Default AIR frame duration (ticks)': '4', 'Default AIR X offset': '2',
      'Default AIR Y offset': '-1', 'Frame duration (ticks)': '7', 'Frame X offset': '-2', 'Frame Y offset': '3'
    };
    let reviewed = false;
    const window = {
      async showQuickPick(items, { title }) {
        switch (title) {
          case 'AIR intake target': return items[1];
          case 'AIR intake action': return items.find(item => item.value === 'new');
          case 'AIR playback': return items.find(item => item.value === 'loop');
          case 'Choose the first frame in the loop': return items[1];
          case 'Review chosen.animation · Action 12': {
            assert.match(items[2].description, /Sprite 9,7/);
            const firstVisit = !reviewed;
            reviewed = true;
            return firstVisit ? items[2] : items[0];
          }
          default: throw new Error('Unexpected selection ' + title);
        }
      },
      async showInputBox({ title, validateInput }) {
        assert.ok(Object.hasOwn(answers, title), title);
        assert.equal(validateInput(answers[title]), undefined);
        return answers[title];
      }
    };
    const options = { sffPath, ready, targets };
    const plan = await reviewIntakeAir({ window }, options);
    assert.equal(plan.airPath, chosenAir);
    assert.equal(plan.action, 12);
    const result = applyIntakeAir(plan, original);
    assert.match(result, /\[Begin Action 12\] ; Test walk/);
    const next = parseAir(result).find(action => action.number === 12);
    assert.equal(next.loopStart, 1);
    assert.deepEqual(next.frames.map(frame => [frame.index, frame.x, frame.y, frame.rawTime]), [[1, 2, -1, 4], [7, -2, 3, 7]]);
    assert.equal(fs.readFileSync(chosenAir, 'utf8'), original);
    assert.equal(fs.readFileSync(skippedAir, 'utf8'), original);
    assert.equal(await reviewIntakeAir({ window: { showQuickPick: async () => undefined } }, options), null);
    assert.throws(() => applyIntakeAir(plan, original + '; edited'), /changed after review/);
    const looped = '[Begin Action 0]\n0,0,0,0,1\nLoopStart\n0,1,0,0,1\n';
    fs.writeFileSync(chosenAir, looped);
    const append = await reviewIntakeAir({ window: {
      async showQuickPick(items, { title }) {
        switch (title) {
          case 'AIR intake target': return items[1];
          case 'AIR intake action': return items.find(item => item.value === 'append');
          case 'Append to AIR action': return items[0];
          case 'AIR playback': return items.find(item => item.value === 'default');
          case 'Review chosen.animation · Action 0':
            assert.match(items[0].detail, /existing loop from frame 2/);
            return items[0];
          default: throw new Error('Unexpected selection ' + title);
        }
      },
      async showInputBox({ title }) { return answers[title]; }
    } }, options);
    assert.equal(append.existingLoopStart, 1);
    assert.equal(parseAir(applyIntakeAir(append, looped))[0].loopStart, 1);
    fs.writeFileSync(chosenAir, '; Reserved for the first action.\n');
    assert.match(readAirTarget(chosenAir).text, /first action/);
    fs.writeFileSync(chosenAir, '[Files]\nsprite = character.sff\n');
    assert.throws(() => readAirTarget(chosenAir), /no valid Begin Action/);
    fs.writeFileSync(chosenAir, original);
    const firstDef = path.join(root, 'first.def'), secondDef = path.join(root, 'second.def');
    fs.writeFileSync(firstDef, '[Files]\nsprite=target.sff\nanim=skipped.air\n');
    fs.writeFileSync(secondDef, '[Files]\nsprite=target.sff\nanim=chosen.animation\n');
    const Module = require('node:module'), load = Module._load;
    try {
      Module._load = function (request, parent, main) {
        if (request === 'vscode') return {};
        return load.call(this, request, parent, main);
      };
      const owned = await reviewIntakeAir({ window: {
        async showQuickPick(items, info) {
          if (info.title === 'AIR intake target') {
            assert.deepEqual(items.map(item => item.label), ['first.def → skipped.air', 'second.def → chosen.animation']);
          }
          return undefined;
        }
      } }, { sffPath, ready, ownerDefs: [firstDef, secondDef] });
      assert.equal(owned, null);
      fs.writeFileSync(secondDef, '[Files]\nsprite=target.sff\nanim=skipped.air\n');
      const { intakeAirArtifacts } = require('../src/sff_intake_air_artifacts');
      assert.throws(() => intakeAirArtifacts([{ ownerDef: secondDef, sffPath, airPath: chosenAir }], null, Buffer.alloc(0), { api: {} }), /no longer assigns this AIR/);
    } finally {
      Module._load = load;
    }
  } finally {
    fs.rmSync(root, { recursive: true });
  }
}

main().then(() => console.log('AIR intake host review, per-frame editing, and cancellation tests passed.')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
