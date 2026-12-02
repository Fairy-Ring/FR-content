#!/usr/bin/env node
/**
 * CAT-C-UI-1201 Treasure Trails map pictures: the 19 map clues wired to the anonymous 377 map interfaces.
 * Compiled offline: reading each clue opens its paired picture, each clue is drawn from its tier enum,
 * every dig clue pays its casket on its packed 377 tile (and not two tiles away), every crate clue
 * advances through a native OpLoc search of the real crate, and every casket continues its own tier.
 */
import assert from 'node:assert/strict';
import {
  World, ScriptState, types, id, obj, inv, inventory, count, seed, held, resumeDialogue,
  player as makePlayer, map, engineModule, settle, tick
} from '../swamp-caves/runtime.mjs';

const OpLoc = (await engineModule('network/game/client/model/OpLoc.ts')).default;
const OpLocHandler = (await engineModule('network/game/client/handler/OpLocHandler.ts')).default;
const { CoordGrid } = await engineModule('engine/CoordGrid.ts');
const locHandler = new OpLocHandler();
const MoveClick = (await engineModule('network/game/client/model/MoveClick.ts')).default;
const moveHandler = new (await engineModule('network/game/client/handler/MoveClickHandler.ts')).default();

// obj, paired interface, tier, completion kind, packed 377 tile (level 0).
const CLUES = [
  ['trail_clue_easy_map004', 'inter_189', 'easy', 'dig', 2612, 3482],
  ['trail_clue_easy_map005', 'inter_191', 'easy', 'dig', 3109, 3153],
  ['trail_clue_easy_map006', 'inter_356', 'easy', 'dig', 2970, 3414],
  ['trail_clue_medium_map003', 'inter_89', 'medium', 'dig', 2907, 3295],
  ['trail_clue_medium_map004', 'inter_190', 'medium', 'crate', 2658, 3488],
  ['trail_clue_medium_map005', 'inter_195', 'medium', 'dig', 2650, 3231],
  ['trail_clue_medium_map006', 'inter_196', 'medium', 'crate', 2565, 3248],
  ['trail_clue_medium_map007', 'inter_197', 'medium', 'dig', 2924, 3209],
  ['trail_clue_medium_map008', 'inter_359', 'medium', 'dig', 2536, 3865],
  ['trail_clue_medium_map009', 'inter_360', 'medium', 'dig', 3434, 3266],
  ['trail_clue_medium_map010', 'inter_361', 'medium', 'dig', 2454, 3230],
  ['trail_clue_medium_map011', 'inter_362', 'medium', 'dig', 2578, 3597],
  ['trail_clue_medium_map012', 'inter_363', 'medium', 'dig', 2667, 3562],
  ['trail_clue_hard_map002', 'inter_188', 'hard', 'dig', 2616, 3077],
  ['trail_clue_hard_map003', 'inter_192', 'hard', 'dig', 2488, 3308],
  ['trail_clue_hard_map004', 'inter_193', 'hard', 'crate', 2459, 3179],
  ['trail_clue_hard_map005', 'inter_194', 'hard', 'crate', 3026, 3628],
  ['trail_clue_hard_map006', 'inter_357', 'hard', 'dig', 3021, 3912],
  ['trail_clue_hard_map007', 'inter_358', 'hard', 'dig', 2722, 3338]
].map(([name, iface, tier, kind, x, z]) => ({ name, iface, tier, kind, x, z }));

const statusVar = id('VarPlayerType', 'trail_status');
const coordParam = id('ParamType', 'trail_coord');
const casketParam = id('ParamType', 'trail_casket');
const clueCategory = tier => id('CategoryType', `trail_clue_${tier}`);
const casketCategory = tier => id('CategoryType', `trail_casket_${tier}`);
const objType = name => types.ObjType.get(obj(name));
const progress = p => p.getVar(statusVar) & 0xf;

assert.equal(new Set(CLUES.map(clue => clue.iface)).size, CLUES.length, 'each picture is used once');
for (const clue of CLUES) assert(types.Component.getId(clue.iface) >= 0, `${clue.iface} is packed`);

function cluesOfTier(p, tier) {
  return inventory(p).filter(Boolean).filter(item => objType(item.name).category === clueCategory(tier));
}

function finish(p) {
  for (let pages = 0; pages < 10; pages++) {
    settle(p);
    if (p.activeScript?.execution !== ScriptState.PAUSEBUTTON) return;
    resumeDialogue(p);
  }
  assert.fail('dialogue did not finish');
}

function fresh(names) {
  const p = seed(makePlayer(), names);
  p.setVar(statusVar, 0);
  return p;
}

// Walkable neighbour at exact Chebyshev distance `ring` from a tile.
function walkableAt(x, z, ring) {
  for (let dx = -ring; dx <= ring; dx++) {
    for (let dz = -ring; dz <= ring; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
      if (!map.isMapBlocked(x + dx, z + dz, 0)) return { x: x + dx, z: z + dz };
    }
  }
  return null;
}

function reachableFrom(x, z) {
  for (const radius of [10, 20, 30]) {
    for (let dx = -radius; dx <= radius; dx += 5) {
      for (let dz = -radius; dz <= radius; dz += 5) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius || map.isMapBlocked(x + dx, z + dz, 0)) continue;
        const route = map.findPath(0, x + dx, z + dz, x, z);
        if (route.length === 0) continue;
        const end = CoordGrid.unpackCoord(route[route.length - 1]);
        if (end.x === x && end.z === z) return { x: x + dx, z: z + dz };
      }
    }
  }
  return null;
}

function locDims(loc) {
  const type = types.LocType.get(loc.type);
  const [w, l] = (loc.angle & 1) === 1 ? [type.length, type.width] : [type.width, type.length];
  return { w, l, forceapproach: type.forceapproach };
}

function routeToLoc(loc, from) {
  const { w, l, forceapproach } = locDims(loc);
  return [...map.findPathToLoc(0, from.x, from.z, loc.x, loc.z, 1, w, l, loc.angle, loc.shape, forceapproach)]
    .map(value => CoordGrid.unpackCoord(value));
}

// A walkable tile 5-10 tiles away whose packed route ends where the crate can be operated.
function approachFor(loc) {
  const { w, l, forceapproach } = locDims(loc);
  for (let radius = 5; radius <= 10; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius || map.isMapBlocked(loc.x + dx, loc.z + dz, 0)) continue;
        const from = { x: loc.x + dx, z: loc.z + dz };
        const route = routeToLoc(loc, from);
        if (route.length === 0) continue;
        const end = route[route.length - 1];
        if (map.reachedLoc(0, end.x, end.z, loc.x, loc.z, w, l, 1, loc.angle, loc.shape, forceapproach)) return from;
      }
    }
  }
  return null;
}

// Client order: MOVE_OPCLICK with the approach route, then OPLOC1; the engine walks and operates.
function searchCrate(p, loc, from) {
  [p.level, p.x, p.z] = [0, from.x, from.z];
  p.originX = p.x; p.originZ = p.z;
  assert(moveHandler.handle(new MoveClick(routeToLoc(loc, from).map(({ x, z }) => ({ x, z })), 0, true), p), 'MOVE_OPCLICK accepted');
  assert(locHandler.handle(new OpLoc(1, loc.x, loc.z, loc.type), p), 'native OpLoc accepted');
  for (let n = 0; n < 40 && (p.target || p.activeScript); n++) {
    if (p.activeScript?.execution === ScriptState.PAUSEBUTTON) resumeDialogue(p);
    tick(p);
    p.processInteraction();
    p.resetEntity(false);
  }
  if (p.activeScript) finish(p);
  assert(!p.messages.includes("I can't reach that!"), 'crate reached');
}

let checked = 0;
for (const clue of CLUES) {
  const type = objType(clue.name);
  // Server-side config: tier category, untradeable, packed coordinate.
  assert.equal(type.category, clueCategory(clue.tier), `${clue.name} carries its tier category`);
  assert.equal(type.tradeable, false, `${clue.name} is untradeable`);
  assert.equal(type.params.get(coordParam), CoordGrid.packCoord(0, clue.x, clue.z), `${clue.name} trail_coord`);

  // Read: the native held op opens exactly the paired picture.
  {
    const p = fresh([clue.name]);
    assert(held(p, clue.name, 1), `${clue.name} Read accepted`);
    assert.equal(types.Component.get(p.modalMain)?.comName, clue.iface, `${clue.name} opens ${clue.iface}`);
  }

  // Tier enum issues the clue.
  const tierEnum = types.EnumType.get(id('EnumType', `trail_${clue.tier}_enum`));
  assert([...tierEnum.values.values()].includes(obj(clue.name)), `${clue.name} is in trail_${clue.tier}_enum`);

  if (clue.kind === 'dig') {
    const casket = types.ObjType.get(type.params.get(casketParam)).debugname;
    assert.equal(objType(casket).category, casketCategory(clue.tier), `${casket} is a ${clue.tier} casket`);
    assert.equal(map.isMapBlocked(clue.x, clue.z, 0), false, `${clue.name} dig tile is walkable`);
    const start = reachableFrom(clue.x, clue.z);
    assert(start, `${clue.name} dig tile is reachable on the packed map`);

    // Two tiles off: nothing.
    const off = walkableAt(clue.x, clue.z, 2);
    assert(off, `${clue.name} has a walkable tile two away`);
    {
      const p = fresh([clue.name, 'spade']);
      [p.level, p.x, p.z] = [0, off.x, off.z];
      held(p, 'spade', 1);
      finish(p);
      assert.equal(count(p, clue.name), 1, `${clue.name} kept two tiles off`);
      assert.equal(count(p, casket), 0, `${clue.name} pays nothing two tiles off`);
    }
    // Exact tile: casket.
    {
      const p = fresh([clue.name, 'spade']);
      [p.level, p.x, p.z] = [0, clue.x, clue.z];
      held(p, 'spade', 1);
      finish(p);
      assert.equal(count(p, clue.name), 0, `${clue.name} consumed on its tile`);
      assert.equal(count(p, casket), 1, `${clue.name} pays ${casket}`);

      // The casket continues the same tier: at step 0 a trail never completes, so a new clue of that tier follows.
      held(p, casket, 1);
      finish(p);
      assert.equal(count(p, casket), 0, `${casket} opened`);
      assert.equal(progress(p), 1, `${casket} advances the trail by one step`);
      assert.equal(cluesOfTier(p, clue.tier).length, 1, `${casket} hands a ${clue.tier} clue`);
    }
    console.log(`dig ok: ${clue.name} -> ${clue.iface} at ${clue.x},${clue.z} (route from ${start.x},${start.z})`);
  } else {
    assert.equal(type.params.get(casketParam), undefined, `${clue.name} is a search clue with no casket`);
    const crate = World.getLoc(clue.x, clue.z, 0, types.LocType.getId(clue.x === 2658 || clue.x === 2459 ? 'crate2_old' : 'crate2'));
    assert(crate, `${clue.name} crate is placed on its packed tile`);
    const start = approachFor(crate);
    assert(start, `${clue.name} crate is reachable on the packed map`);
    {
      const p = fresh([clue.name]);
      searchCrate(p, crate, start);
      assert.equal(count(p, clue.name), 0, `${clue.name} consumed by searching its crate`);
      assert.equal(progress(p), 1, `${clue.name} advances the trail`);
      assert.equal(cluesOfTier(p, clue.tier).length, 1, `${clue.name} hands a new ${clue.tier} clue`);
      console.log(`crate ok: ${clue.name} -> ${clue.iface} via ${types.LocType.get(crate.type).debugname} at ${clue.x},${clue.z}, walked from ${start.x},${start.z}`);
    }
    // Without the clue the same crate is an ordinary search.
    {
      const p = fresh(['spade']);
      searchCrate(p, crate, start);
      assert.equal(progress(p), 0, `${clue.name} crate without the clue starts nothing`);
    }
  }
  checked++;
}
assert.equal(checked, 19);

// A crate other than the clue's own does not advance it (crate_old beside the Observatory crate).
{
  const other = World.getLoc(2460, 3179, 0, types.LocType.getId('crate_old'));
  assert(other, 'neighbouring crate_old is placed');
  const start = approachFor(other);
  assert(start, 'neighbouring crate_old is reachable');
  const p = fresh(['trail_clue_hard_map004']);
  searchCrate(p, other, start);
  assert.equal(count(p, 'trail_clue_hard_map004'), 1, 'wrong crate keeps the clue');
  assert.equal(progress(p), 0, 'wrong crate does not advance the trail');
}

// easy_map005's casket is an easy casket: it continues an easy trail and completes with the easy reward.
{
  assert.equal(objType('trail_clue_easy_map005_casket').category, casketCategory('easy'));
  const p = fresh(['trail_clue_easy_map005_casket']);
  held(p, 'trail_clue_easy_map005_casket', 1);
  finish(p);
  assert.equal(cluesOfTier(p, 'easy').length, 1, 'easy_map005 casket hands an easy clue');
  assert.equal(cluesOfTier(p, 'hard').length, 0, 'easy_map005 casket hands no hard clue');

  // Seeded trail state at the easy maximum: the casket completes the easy trail (hard needs six steps).
  const q = fresh(['trail_clue_easy_map005_casket']);
  q.setVar(statusVar, 4);
  held(q, 'trail_clue_easy_map005_casket', 1);
  finish(q);
  assert(q.messages.includes("Well done you've completed the Treasure Trail!"), 'easy casket completes at the easy step limit');
  assert.equal(progress(q), 0, 'completion clears the trail');
  assert.equal(cluesOfTier(q, 'easy').length + cluesOfTier(q, 'hard').length, 0, 'no further clue after completion');
}

console.log('test_trail_maps: 19 map clues ok');
process.exit(0);
