/** BETA-BUGS-1201 compost-bin animation regression (live report: "the animation for placing items
 * in the compost bin is missing"). Compiled, native OpLocU / OpLoc packets against the real map.
 * Run from the sibling built engine:
 *   NODE_MEMBERS=true node --import tsx ../content/tests/beta-bugs/test_compost_animation.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { World, Runner, ScriptOpcode, types, id, player, add, count, use, click, load } from '../farming/runtime.mjs';

const gameMap = await load('engine/GameMap.ts');
const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Original map placement of the first compost bin parent form (never edited).
const parentId = types.LocType.getByName('farming_compost_bin_1').id;
let binLoc = null;
for (const filename of fs.readdirSync(path.join(content, 'maps')).filter(name => /^m\d+_\d+\.jm2$/.test(name)).sort()) {
  const [, mapX, mapZ] = /^m(\d+)_(\d+)\.jm2$/.exec(filename).map(Number);
  let section;
  for (const line of fs.readFileSync(path.join(content, 'maps', filename), 'utf8').split(/\r?\n/)) {
    if (line.startsWith('====')) { section = line.split(' ')[1]; continue; }
    if (section !== 'LOC') continue;
    const match = /^([0-3]) (\d+) (\d+): (\d+)(?: (\d+))?(?: (\d+))?$/.exec(line);
    if (!match || Number(match[4]) !== parentId) continue;
    binLoc ??= World.getLoc(mapX * 64 + Number(match[2]), mapZ * 64 + Number(match[3]), Number(match[1]), parentId);
  }
}
assert(binLoc, 'original map contains a packed farming_compost_bin_1');
const selector = types.VarBitType.get(types.LocType.get(parentId).multivarbit);
assert(selector, 'bin keeps its original varp511 selector');
const binState = p => p.getVarBit(selector.id);

function fixture() {
  const p = player();
  const config = types.LocType.get(binLoc.type);
  const approach = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dz]) => [binLoc.x + dx, binLoc.z + dz]).find(([x, z]) =>
    !gameMap.isMapBlocked(x, z, binLoc.level)
    && gameMap.reachedLoc(binLoc.level, x, z, binLoc.x, binLoc.z, config.width, config.length, 1, binLoc.angle, binLoc.shape, config.forceapproach));
  assert(approach, 'collision-valid approach tile');
  [p.x, p.z, p.level] = [...approach, binLoc.level];
  p.setVar(id('VarPlayerType', 'action_delay'), 0);
  return p;
}

// Record the real RuneScript effects the client would be sent.
const seqName = n => types.SeqType.get(n).debugname;
const spotName = n => types.SpotanimType.get(n).debugname;
const synthNames = new Map();
for (const line of fs.readFileSync(path.join(content, 'pack/synth.pack'), 'utf8').split(/\r?\n/)) {
  const [num, name] = line.split('=');
  if (name) synthNames.set(Number(num), name);
}
function observe(action) {
  const effects = [];
  const handlers = Runner.HANDLERS;
  const saved = { a: handlers[ScriptOpcode.ANIM], s: handlers[ScriptOpcode.SPOTANIM_PL], y: handlers[ScriptOpcode.SOUND_SYNTH] };
  handlers[ScriptOpcode.ANIM] = state => { effects.push(`anim:${seqName(state.intStack[state.isp - 2])}`); saved.a(state); };
  handlers[ScriptOpcode.SPOTANIM_PL] = state => { effects.push(`spot:${spotName(state.intStack[state.isp - 3])}@${state.intStack[state.isp - 2]}+${state.intStack[state.isp - 1]}`); saved.s(state); };
  handlers[ScriptOpcode.SOUND_SYNTH] = state => { effects.push(`sound:${synthNames.get(state.intStack[state.isp - 3])}`); saved.y(state); };
  try { action(); } finally { handlers[ScriptOpcode.ANIM] = saved.a; handlers[ScriptOpcode.SPOTANIM_PL] = saved.s; handlers[ScriptOpcode.SOUND_SYNTH] = saved.y; }
  return effects;
}
// UNKNOWN engineering height (^farming_compost_sprinkle_height = 92) and delay 0, asserted so a change is deliberate.
const sprinkleSpot = 'spot:farming_ingredients_sprinkle_spot@92+0';


let cases = 0;
function test(name, fn) { fn(); cases++; console.log(`PASS ${name}`); }

test('putting an ingredient in the bin plays the sprinkle animation, its spotanim and the put-in sound', () => {
  const p = fixture();
  p.setVarBit(selector.id, 0);
  add(p, 'weeds');
  const effects = observe(() => assert(use(p, 'weeds', binLoc), 'native weeds-on-bin accepted'));
  assert.equal(count(p, 'weeds'), 0, 'ingredient consumed');
  assert.equal(binState(p), 1, 'bin holds one ingredient');
  assert.deepEqual(effects, ['anim:farming_ingredient_sprinkle', sprinkleSpot, 'sound:farming_putin']);
});

test('every ingredient class (normal, super, tomato) animates; the 15th item still animates and the 16th is refused silently', () => {
  for (const [item, base] of [['weeds', 0], ['oak_roots', 32], ['tomato', 128]]) {
    const p = fixture();
    p.setVarBit(selector.id, base + 14);
    add(p, item, 2);
    const first = observe(() => assert(use(p, item, binLoc)));
    assert.deepEqual(first, ['anim:farming_ingredient_sprinkle', sprinkleSpot, 'sound:farming_putin'], `${item} 15th`);
    assert.equal(binState(p), base + 15);
    const refused = observe(() => use(p, item, binLoc));
    assert.deepEqual(refused, [], `${item} refused into a full bin plays nothing`);
    assert.equal(count(p, item), 1, 'refused ingredient is kept');
    assert.equal(binState(p), base + 15);
  }
});

test('a non-ingredient used on the bin plays no compost gesture and keeps the item', () => {
  const p = fixture();
  add(p, 'coins', 5);
  const effects = observe(() => use(p, 'coins', binLoc));
  assert.deepEqual(effects, []);
  assert.equal(count(p, 'coins'), 5);
  assert.equal(binState(p), 0);
});

test('scooping finished compost with an empty bucket plays the pickup gesture and the scoop sound', () => {
  const p = fixture();
  p.setVarBit(selector.id, 30); // normal compost, full ready batch (offline fixture state)
  add(p, 'bucket_empty');
  const effects = observe(() => assert(use(p, 'bucket_empty', binLoc)));
  assert.equal(count(p, 'bucket_compost'), 1);
  assert.equal(count(p, 'bucket_empty'), 0);
  assert.deepEqual(effects, ['anim:human_pickuptable', 'sound:farming_scoop']);
});

test('an empty bucket on a bin with nothing to scoop plays nothing', () => {
  const p = fixture();
  add(p, 'bucket_empty');
  const effects = observe(() => use(p, 'bucket_empty', binLoc));
  assert.deepEqual(effects, []);
  assert.equal(count(p, 'bucket_empty'), 1);
});

test('taking a rotten tomato plays the pickup gesture; a full inventory is refused without it', () => {
  const p = fixture();
  p.setVarBit(selector.id, 158); // rotten tomatoes ready (offline fixture state)
  const effects = observe(() => assert(click(p, binLoc, 1), 'native Take-tomato accepted'));
  assert.equal(count(p, 'rotten_tomato'), 1);
  assert.deepEqual(effects, ['anim:human_pickuptable']);
  const q = fixture();
  q.setVarBit(selector.id, 158);
  add(q, 'bucket_empty', types.InvType.get(id('InvType', 'inv')).size); // non-stackable: fills every slot
  assert.equal(q.invFreeSpace(id('InvType', 'inv')), 0, 'inventory is full');
  const refused = observe(() => click(q, binLoc, 1));
  assert.deepEqual(refused, []);
  assert.equal(count(q, 'rotten_tomato'), 0);
  assert.equal(binState(q), 158);
});

test('Close and Open of the bin keep their state transitions and add only the cache-named sounds', () => {
  const p = fixture();
  p.setVarBit(selector.id, 15);
  assert.deepEqual(observe(() => assert(click(p, binLoc, 1))), ['sound:compost_close']);
  assert.equal(binState(p), 64);
  const q = fixture();
  q.setVarBit(selector.id, 91); // normal-compost batch rotted, ready to open
  assert.deepEqual(observe(() => assert(click(q, binLoc, 1))), ['sound:compost_open']);
  assert.equal(binState(q), 30);
  const early = fixture();
  early.setVarBit(selector.id, 64);
  assert.deepEqual(observe(() => click(early, binLoc, 1)), [], 'early Open stays refused and silent');
  assert.equal(binState(early), 64);
});

console.log(`Compost animation compiled checks: ${cases} passed`);
process.exit(0);
