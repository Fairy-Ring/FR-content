// SLICE4-POLISH N287: rune thrownaxe Chainhit bypass of the three Waterbirth door supports,
// on the packed m39_158 map with native collision, sight and combat.
// CANDIDATE mechanic: Old School Door-support r14822004, Rune thrownaxe r15365448 and
// Waterbirth Island Dungeon r15369952 ("special attack on the western (middle) door").
import assert from 'node:assert/strict';
import { World, types, id, player, execute, ScriptProvider, ServerTriggerType, engineModule, worn, map } from '../swamp-caves/runtime.mjs';
import { proveFootpath } from '../waterbirth/footpath.mjs';
import { advanceSupportTicks as advance } from '../waterbirth/support-route.mjs';

const JavaRandom = (await engineModule('util/JavaRandom.ts')).default;
const { CoordGrid } = await engineModule('engine/CoordGrid.ts');
const { CollisionFlag } = await engineModule('engine/routefinder/index.ts');
const Npc = (await engineModule('engine/entity/Npc.ts')).default;
const { EntityLifeCycle } = await engineModule('engine/entity/EntityLifeCycle.ts');
const { BlockWalk } = await engineModule('engine/entity/BlockWalk.ts');

// Fixed seed for the native hit rolls. A miss or a zero hit ends the chain or leaves a
// support standing, as for any Chainhit; seed 2 lands all three rolls (receipt
// probe-seeds.mjs in the SLICE4-POLISH-1201 evidence directory).
const SEED = 2;
const [south, west, north] = ['south', 'west', 'north'].map(direction => {
  const npc = [...World.npcs].find(n => n.baseType === id('NpcType', `dagannoth_weak_door_${direction}`));
  assert(npc, `natural ${direction} support exists`);
  return npc;
});
const supports = [south, west, north];
const closed = id('LocType', 'dagcave_invisibleblocking');
const open = id('LocType', 'trollrescue_blankmodel_8968');
const barrier = n => World.getLoc(n.x, n.z, n.level, closed) ?? World.getLoc(n.x, n.z, n.level, open);
const damage = n => [...n.queue.all()].filter(q => q.queueId === ServerTriggerType.AI_QUEUE2).map(q => q.lastInt);
const vp = name => id('VarPlayerType', name);
const rune = types.ObjType.get(id('ObjType', 'rune_thrownaxe'));

// Engine facts this unit works around without changing the engine.
assert.equal(types.LocType.get(closed).blockrange, false, 'the closed door loc has blockrange=no');
for (const n of supports) {
  assert.equal(barrier(n).type, closed, 'each support stands on its closed door loc');
  assert(map.isFlagged(n.x, n.z, n.level, CollisionFlag.LOC), 'the closed door loc sets walk LOC collision');
  assert.equal(World.gameMap.isMulti(CoordGrid.packCoord(n.level, n.x, n.z)), false, 'the support room stays single-combat (multiway unchanged)');
}
assert.equal(map.isLineOfSight(0, west.x, west.z, north.x, north.z), false, 'native sight from a LOC-flagged start tile is refused');
assert.equal(map.isLineOfSight(0, west.x, west.z, south.x, south.z), false);
console.log('PASS engine facts: blockrange=no, LOC walk flag, single-combat room, native sight refused from the support tile');

const p = player();
function arm(x, z, special) {
  p.invSet(worn, rune.id, 100, rune.wearpos);
  execute('[proc,player_combat_stat]', p);
  p.teleport(x, z, 0);
  p.setVar(vp('sa_energy'), 1000);
  p.setVar(vp('sa_attack'), special ? 1 : 0);
  p.setVar(vp('action_delay'), 0);
  p.clearInteraction();
  p.messages.length = 0;
}
function attack(target) {
  const script = ScriptProvider.getByTrigger(ServerTriggerType.OPNPC2, target.type, types.NpcType.get(target.type).category);
  assert(script, 'the visible Destroy operation dispatches into compiled combat');
  JavaRandom.setSeed(SEED);
  execute(script.name, p, [], { target });
}
function restored() {
  advance(150);
  assert(supports.every(n => n.type === n.baseType), 'every support resets');
  assert(supports.every(n => barrier(n).type === closed), 'every door barrier resets');
}

// The bypass from each outer path: special on the middle (west) support.
for (const [label, x, z] of [['north', 2545, 10146], ['south', 2545, 10140]]) {
  proveFootpath(x, z);
  assert(map.isLineOfSight(0, x, z, west.x, west.z), `${label} path tile has native sight to the middle support`);
  assert(Math.max(Math.abs(x - west.x), Math.abs(z - west.z)) <= 4, 'within rune thrownaxe range 4');
  arm(x, z, true);
  attack(west);
  assert.deepEqual(p.messages.filter(m => m.includes('openable')), [], 'no side refusal for the middle support');
  for (const n of supports) assert.equal(damage(n).length, 1, `${types.NpcType.get(n.type).debugname} is hit exactly once`);
  assert(supports.every(n => damage(n)[0] > 0), 'all three native hit rolls land with the fixed seed');
  assert.equal(p.getVar(vp('sa_energy')), 700, 'three Chainhit hits use three special costs');
  assert(p.invTotal(worn, rune.id) < 100, 'the special throws real ammunition');
  advance(10);
  assert(supports.every(n => barrier(n).type === open), `${label}: all three door barriers open`);
  for (const n of supports) proveFootpath(n.x, n.z, n.level);
  console.log(`PASS ${label} path: Chainhit on the middle support destroys all three and opens every door path`);
  restored();
}

// Directional protection still holds for the support in front of the player.
for (const special of [false, true]) {
  arm(2545, 10146, special);
  attack(north);
  assert(p.messages.includes('This door does not seem to be openable from this side...'), 'front support refuses');
  assert(supports.every(n => damage(n).length === 0), 'no support damage is scheduled');
  assert.equal(p.getVar(vp('sa_energy')), 1000, 'no special energy is spent');
  arm(2545, 10140, special);
  attack(south);
  assert(p.messages.includes('This door does not seem to be openable from this side...'), 'front support refuses');
  assert(supports.every(n => damage(n).length === 0));
}
console.log('PASS wrong-side normal and special attacks on the front support are still refused');

// A normal ranged attack on the middle support hits only that support.
arm(2545, 10146, false);
attack(west);
assert(damage(west).length === 1 && damage(north).length === 0 && damage(south).length === 0, 'no chain without the special');
advance(10);
assert.equal(barrier(west).type, open);
assert.equal(barrier(north).type, closed);
assert.equal(barrier(south).type, closed);
restored();
console.log('PASS a normal attack opens only the middle support');

// Outside Waterbirth the single-combat chain rule is unchanged: no bounce in single combat.
const man = id('NpcType', 'man');
const victims = [[3222, 3240], [3223, 3240]].map(([x, z], index) => {
  const n = new Npc(0, x, z, 1, 1, EntityLifeCycle.DESPAWN, World.getNextNid(), man, BlockWalk.NPC);
  World.addNpc(n, 500);
  return n;
});
assert.equal(World.gameMap.isMulti(CoordGrid.packCoord(0, 3222, 3240)), false, 'fixture tiles are single-combat');
arm(3222, 3237, true);
const manScript = ScriptProvider.getByTrigger(ServerTriggerType.OPNPC2, man, types.NpcType.get(man).category);
JavaRandom.setSeed(SEED);
execute(manScript.name, p, [], { target: victims[0] });
assert.equal(damage(victims[0]).length, 1, 'the target is hit');
assert.equal(damage(victims[1]).length, 0, 'no bounce in single combat');
console.log('PASS ordinary single-combat Chainhit still does not bounce');
process.exit(0);
