// Compiled native-map course proof. Run from the sibling engine after a full pack:
//   node --import tsx ../content/tests/agility-pyramid/test_course.mjs
// VERIFIED map/course XP: revision-377 maps and Tip.It Agility guide (27 Apr 2006),
// docs/research/sources/ape-atoll-agility/tip-agil-20060427104002.text:146-228.
// CANDIDATE failure outcomes/damage: OSRS pre-buff Agility Pyramid, revision 302441.
// UNKNOWN: exact movement timings and the inherited random-pass interpolation.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CollisionType, World, ScriptProvider, ScriptState, types, map,
  nativeLocRows, locFor, walkable, player, skill, bit, setBit, count, give,
  operate, position, tile, load, finish
} from '../rfd-s1/runtime.mjs';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = process.env.HARNESS_ENGINE_DIR ?? path.resolve(content, '../engine');
const Environment = await load('util/Environment.ts');
const JavaRandom = await load('util/JavaRandom.ts');
const Packet = await load('io/Packet.ts');
const { PlayerLoading } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/PlayerLoading.ts')).href);
const { PlayerStat } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/PlayerStat.ts')).href);
const routefinder = await import(pathToFileURL(path.join(engine, 'src/engine/routefinder/index.ts')).href);
const { MoveSpeed } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/MoveSpeed.ts')).href);
const SeqType = await load('cache/config/SeqType.ts');
const OpLoc = await load('network/game/client/model/OpLoc.ts');
const OpLocHandler = await load('network/game/client/handler/OpLocHandler.ts');

assert.equal(Environment.NODE_XPRATE, 1, 'the packed course uses unscaled experience');
assert.equal(Environment.NODE_MEMBERS, true, 'the full members map is loaded');
World.currentTick = 100;

let checks = 0;
function check(label, action) {
  action();
  checks++;
  console.log(`PASS ${label}`);
}

function withRandom(value, action) {
  const original = JavaRandom.nextDouble;
  let calls = 0;
  JavaRandom.nextDouble = function () {
    calls++;
    return value;
  };
  try {
    action();
    return calls;
  } finally {
    JavaRandom.nextDouble = original;
  }
}

function dispose(p) {
  p.clearInteraction();
  p.activeScript = null;
  p.delayed = false;
  p.isActive = false;
  if (Number.isInteger(p.pid) && p.pid >= 0) World.players[p.pid] = null;
  p.unlink();
}

function withPlayer(action, level = 30) {
  const p = player();
  try {
    skill(p, 'AGILITY', level);
    skill(p, 'HITPOINTS', 50);
    return action(p);
  } finally {
    dispose(p);
  }
}

function animations(p, action) {
  const played = new Set();
  const original = p.playAnimation;
  p.playAnimation = function (anim, delay) {
    original.call(this, anim, delay);
    if (anim >= 0 && this.animProtect === 0 && this.animId === anim) played.add(anim);
  };
  try {
    action();
    return played;
  } finally {
    p.playAnimation = original;
  }
}

function worldCoord(coord) {
  const match = /^(\d+)_(\d+)_(\d+)_(\d+)_(\d+)$/.exec(coord);
  assert(match, `valid map coordinate ${coord}`);
  const [, level, mapX, mapZ, localX, localZ] = match.map(Number);
  return [level, mapX * 64 + localX, mapZ * 64 + localZ];
}

function distanceSquared(a, b) {
  const dx = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dz * dz + (a[0] === b[0] ? 0 : 1_000_000);
}

function pathBetween(from, to) {
  if (from[0] !== to[0]) return new Uint32Array();
  if (from[1] === to[1] && from[2] === to[2]) return new Uint32Array([0]);
  return routefinder.findPath(
    from[0], from[1], from[2], to[1], to[2],
    1, 1, 1, 0, -1, false, 0, 25, CollisionType.NORMAL
  );
}

function assertWalk(from, to, label) {
  walkable(from, `${label}: source`);
  walkable(to, `${label}: destination`);
  assert(pathBetween(from, to).length > 0, `${label}: ordinary collision-aware walking path connects the tiles`);
}

function standNear(row, target, preferred, label) {
  const type = types.LocType.get(row.id);
  const native = locFor(row);
  const candidates = [];
  for (let dx = -2; dx <= type.width + 1; dx++) {
    for (let dz = -2; dz <= type.length + 1; dz++) {
      const candidate = [row.level, row.x + dx, row.z + dz];
      if (!map.isZoneAllocated(candidate[0], candidate[1], candidate[2]) || map.isMapBlocked(candidate[1], candidate[2], candidate[0])) continue;
      if (!map.reachedLoc(candidate[0], candidate[1], candidate[2], native.x, native.z, native.width, native.length, 1, native.angle, native.shape, type.forceapproach)) continue;
      if (preferred && pathBetween(preferred, candidate).length === 0) continue;
      candidates.push(candidate);
    }
  }
  candidates.sort((a, b) => preferred
    ? distanceSquared(a, preferred) - distanceSquared(b, preferred)
    : distanceSquared(a, target) - distanceSquared(b, target));
  assert(candidates.length, `${label}: a walkable native interaction stand is reachable`);
  if (preferred) assertWalk(preferred, candidates[0], `${label} walk connector`);
  return candidates[0];
}


const COURSE_COUNTS = {
  agility_pyramid_climbing_rocks: 8,
  agility_pyramid_steps1: 5,
  agility_pyramid_steps_top_hotspot: 5,
  agility_pyramid_jump_hotspot: 6,
  agility_pyramid_low_wall: 4,
  agility_pyramid_plank_start: 2,
  agility_pyramid_plank_end: 2,
  agility_pyramid_ledge_hotspot: 4,
  agility_pyramid_wallhang_start_hotspot_ground: 1,
  agility_pyramid_wallhang_end_hotspot_ground: 1,
  agility_pyramid_wallhang_start_hotspot: 3,
  agility_pyramid_wallhang_end_hotspot: 3,
  agility_pyramid_wallhang_start_south_hotspot: 1,
  agility_pyramid_wallhang_end_south_hotspot: 1,
  agility_pyramid_wallhang_start_west_hotspot: 1,
  agility_pyramid_wallhang_end_west_hotspot: 1,
  agility_pyramid_ledgebalance_start_south_hotspot: 1,
  agility_pyramid_ledgebalance_end_south_hotspot: 1,
  agility_pyramid_ledgebalance_start_west_hotspot: 1,
  agility_pyramid_ledgebalance_end_west_hotspot: 1,
  agility_pyramid_wall_rocks: 2,
  agility_pyramid_door_hotspot: 1,
  agility_pyramid_door_hotspot_mirror: 1
};

function isAccessibleCourseRow(row) {
  return (row.mx === 52 && row.mz === 44) || (row.mx === 47 && row.mz === 73 && row.level >= 2);
}

const courseRows = new Map();
for (const [name, expected] of Object.entries(COURSE_COUNTS)) {
  const rows = nativeLocRows(name).filter(isAccessibleCourseRow);
  assert.equal(rows.length, expected, `${name}: every physically accessible revision-377 placement is inventoried`);
  for (const row of rows) {
    assert(locFor(row), `${name} ${row.coord}: packed map loc resolves`);
  }
  courseRows.set(name, rows);
}

const CROSS_CASES = [
  { key: 'low wall L1', loc: '1_52_44_26_33', a: '1_52_44_26_32', b: '1_52_44_26_34', xp: 80, fall: 'start' },
  { key: 'low wall L2', loc: '2_52_44_42_17', a: '2_52_44_43_17', b: '2_52_44_41_17', xp: 80, fall: 'start' },
  { key: 'low wall L3', loc: '3_52_44_30_23', a: '3_52_44_30_22', b: '3_52_44_30_24', xp: 80, fall: 'start' },
  { key: 'low wall upper map', loc: '2_47_73_39_21', a: '2_47_73_40_21', b: '2_47_73_38_21', xp: 80, fall: 'start' },
  { key: 'jump L2 north', loc: '2_52_44_28_31', a: '2_52_44_28_30', b: '2_52_44_28_33', xp: 220, fall: '1_52_44_26_31' },
  { key: 'jump L2 south', loc: '2_52_44_36_17', a: '2_52_44_38_17', b: '2_52_44_35_17', xp: 220, fall: '1_52_44_36_16' },
  { key: 'jump L3', loc: '3_52_44_42_25', a: '3_52_44_42_27', b: '3_52_44_42_24', xp: 220, fall: '2_52_44_44_25' },
  { key: 'jump upper map L2 north', loc: '2_47_73_32_25', a: '2_47_73_32_24', b: '2_47_73_32_27', xp: 220, fall: '3_52_44_30_25' },
  { key: 'jump upper map L2 south', loc: '2_47_73_40_23', a: '2_47_73_40_25', b: '2_47_73_40_22', xp: 220, fall: '3_52_44_42_23' },
  { key: 'jump upper map L3', loc: '3_47_73_38_25', a: '3_47_73_38_27', b: '3_47_73_38_24', xp: 220, fall: '2_47_73_40_25' },
  { key: 'plank L1', kind: 'plank', level: 1, x: 3375, a: '1_52_44_47_30', b: '1_52_44_47_23', xp: 564, fall: '0_52_44_48_27' },
  { key: 'plank L3', kind: 'plank', level: 3, z: 2835, a: '3_52_44_43_19', b: '3_52_44_36_19', xp: 564, fall: '2_52_44_40_17' },
  { key: 'ledge L1 east', kind: 'ledge', level: 1, z: 2851, a: '1_52_44_35_35', b: '1_52_44_40_35', xp: 520, fall: '0_52_44_36_37' },
  { key: 'ledge L1 west', kind: 'ledge', level: 1, z: 2831, a: '1_52_44_36_16', b: '1_52_44_31_16', xp: 520, fall: '0_52_44_34_14' },
  { key: 'ledge L2', kind: 'ledge', level: 2, mx: 52, mz: 44, a: '2_52_44_44_25', b: '2_52_44_44_20', xp: 520, fall: '1_52_44_46_22' },
  { key: 'ledge L3', kind: 'ledge', level: 3, mx: 52, mz: 44, a: '3_52_44_30_26', b: '3_52_44_30_31', xp: 520, fall: '2_52_44_28_27' },
  { key: 'wall hang L1', kind: 'gap', level: 1, a: '1_52_44_44_16', b: '1_52_44_39_16', xp: 564, fall: '0_52_44_42_14' },
  { key: 'wall hang L2 west', kind: 'gap', level: 2, mx: 52, mz: 44, west: true, a: '2_52_44_28_20', b: '2_52_44_28_25', xp: 564, fall: '1_52_44_26_22' },
  { key: 'wall hang L2 east', kind: 'gap', level: 2, mx: 52, mz: 44, west: false, a: '2_52_44_31_33', b: '2_52_44_36_33', xp: 564, fall: '1_52_44_34_35' }
];

function crossCase(row) {
  if (row.name === 'agility_pyramid_low_wall' || row.name === 'agility_pyramid_jump_hotspot') {
    return CROSS_CASES.find(test => test.loc === row.coord) ?? null;
  }
  if (row.name === 'agility_pyramid_plank_start' || row.name === 'agility_pyramid_plank_end') {
    return CROSS_CASES.find(test => test.kind === 'plank' && row.level === test.level && (test.x === undefined || row.x === test.x) && (test.z === undefined || row.z === test.z)) ?? null;
  }
  if (row.name === 'agility_pyramid_ledge_hotspot' || row.name.startsWith('agility_pyramid_ledgebalance_')) {
    return CROSS_CASES.find(test => test.kind === 'ledge' && row.level === test.level && (test.z === undefined || row.z === test.z) && (test.mx === undefined || (row.mx === test.mx && row.mz === test.mz))) ?? null;
  }
  if (row.name.includes('agility_pyramid_wallhang_')) {
    if (row.level === 1) return CROSS_CASES.find(test => test.kind === 'gap' && test.level === 1) ?? null;
    if (row.level === 2 && row.mx === 52 && row.mz === 44) {
      return CROSS_CASES.find(test => test.kind === 'gap' && test.level === 2 && test.west === (row.localZ < 30)) ?? null;
    }
  }
  return null;
}

const obstacleRows = [];
for (const name of Object.keys(COURSE_COUNTS)) {
  if (!name.includes('low_wall') && !name.includes('jump_hotspot') && !name.includes('plank_') && !name.includes('ledge') && !name.includes('wallhang_')) continue;
  for (const row of courseRows.get(name)) obstacleRows.push(row);
}
assert(obstacleRows.length > 0, 'all mapped course obstacle families were discovered');

function outcomeStand(row, route, side) {
  const target = locFor(row);
  const start = worldCoord(side === 0 ? route.a : route.b);
  const type = types.LocType.get(row.id);
  const candidates = [];
  for (let dx = -2; dx <= type.width + 1; dx++) {
    for (let dz = -2; dz <= type.length + 1; dz++) {
      const candidate = [row.level, row.x + dx, row.z + dz];
      if (!map.isZoneAllocated(candidate[0], candidate[1], candidate[2]) || map.isMapBlocked(candidate[1], candidate[2], candidate[0])) continue;
      if (!map.reachedLoc(candidate[0], candidate[1], candidate[2], target.x, target.z, target.width, target.length, 1, target.angle, target.shape, type.forceapproach)) continue;
      if (pathBetween(start, candidate).length === 0) continue;
      candidates.push(candidate);
    }
  }
  candidates.sort((a, b) => distanceSquared(a, start) - distanceSquared(b, start));
  if (candidates.length === 0) return null;
  assertWalk(start, candidates[0], `${route.key} ${row.coord} bank walk`);
  return { target, from: candidates[0], start };
}

const successfulCrossings = [];
const testedOutcomes = new Set();
for (const row of obstacleRows) {
  const route = crossCase(row);
  assert(route, `${row.name} ${row.coord}: mapped obstacle has an authored route case`);
  const sides = [0, 1].filter(side => outcomeStand(row, route, side));
  assert(sides.length > 0, `${row.name} ${row.coord}: the mapped option has a native walk-reachable bank`);
  for (const [side, success] of [[0, true], [0, false], [1, true], [1, false]].filter(([side]) => sides.includes(side))) {
    const { target, from, start } = outcomeStand(row, route, side);
    const end = worldCoord(side === 0 ? route.b : route.a);
    const expectedFall = route.fall === 'start' ? start : worldCoord(route.fall);
    const p = player();
    try {
      skill(p, 'AGILITY', 30);
      enterCourse(p, from);
      const beforeHp = p.levels[PlayerStat.HITPOINTS];
      const beforeXp = p.stats[PlayerStat.AGILITY];
      const randomCalls = withRandom(success ? 0 : 0.999, () => operate(p, target, 1, { from }));
      assert.equal(randomCalls, side === 1 ? 0 : success ? 1 : 2, `${route.key}: reverse refusal never rolls; forward damage adds one shared hit sound`);
      if (side === 1) {
        assert.deepEqual(tile(p), from, `${route.key}: reverse crossing is silently refused`);
        assert.equal(p.stats[PlayerStat.AGILITY], beforeXp, `${route.key}: reverse crossing awards zero XP`);
        assert.equal(p.levels[PlayerStat.HITPOINTS], beforeHp, `${route.key}: reverse refusal causes no damage`);
      } else if (success) {
        assert.deepEqual(tile(p), end, `${route.key} success reaches the opposite bank`);
        assert.equal(p.stats[PlayerStat.AGILITY] - beforeXp, route.xp, `${route.key} success awards source-backed tenths XP`);
        walkable(end, `${route.key} successful landing`);
        assert.equal(p.levels[PlayerStat.HITPOINTS], beforeHp, `${route.key} success causes no damage`);
        successfulCrossings.push({ row, route, from, landing: end });
      } else {
        assert.deepEqual(tile(p), expectedFall, `${route.key} failure reaches its authored landing`);
        assert.equal(p.stats[PlayerStat.AGILITY], beforeXp, `${route.key} failure awards no XP`);
        walkable(expectedFall, `${route.key} failure landing`);
        const damage = row.name === 'agility_pyramid_low_wall' ? 4 : route.kind === 'ledge' || route.kind === 'plank' ? 10 : 8;
        assert.equal(beforeHp - p.levels[PlayerStat.HITPOINTS], damage, `${route.key} failure applies candidate damage`);
      }
      const landing = side === 1 ? from : success ? end : expectedFall;
      assert.equal(bit(p, 'agility_pyramid_level'), landing[1] >> 6 === 47 ? landing[0] + 2 : landing[0], `${route.key} landing restores the rendered course layer`);
      testedOutcomes.add(`${route.key}:${side}:${success}`);
      assert.equal(p.animProtect, 0, `${route.key}: native outcome leaves ordinary animations unprotected`);
      check(`${row.name} ${row.coord}: native ${side === 1 ? 'reverse refusal' : success ? 'success' : 'failure'} from bank ${side}`, () => {});
    } finally {
      dispose(p);
    }
  }
}
for (const route of CROSS_CASES) {
  for (const side of [0, 1]) for (const success of [true, false]) {
    assert(testedOutcomes.has(`${route.key}:${side}:${success}`), `${route.key}: both outcomes are covered from bank ${side} through its reachable mapped option`);
  }
}

check('Agility 75 bypasses the random roll and succeeds on the real option', () => {
  const row = courseRows.get('agility_pyramid_low_wall').find(candidate => candidate.coord === '1_52_44_26_33');
  const route = crossCase(row);
  const { target, from } = outcomeStand(row, route, 0);
  withPlayer(p => {
    const before = p.stats[PlayerStat.AGILITY];
    assert.equal(withRandom(0.999, () => operate(p, target, 1, { from })), 0, 'no random value is consumed at the no-fail threshold');
    assert.deepEqual(tile(p), worldCoord(route.b));
    assert.equal(p.stats[PlayerStat.AGILITY] - before, route.xp);
  }, 75);
});

check('Agility 29 cannot cross the VERIFIED level-30 low-wall gate', () => {
  const row = courseRows.get('agility_pyramid_low_wall').find(candidate => candidate.coord === '1_52_44_26_33');
  const route = crossCase(row);
  const { target, from, start } = outcomeStand(row, route, 0);
  withPlayer(p => {
    const before = p.stats[PlayerStat.AGILITY];
    operate(p, target, 1, { from });
    assert.deepEqual(tile(p), start, 'under-level native click does not cross or move the player');
    assert.equal(p.stats[PlayerStat.AGILITY], before, 'under-level click awards no XP');
  }, 29);
});

check('alternating plank options cannot return to the paying bank or farm XP', () => {
  const route = CROSS_CASES.find(candidate => candidate.key === 'plank L1');
  const forwardRow = obstacleRows.find(row => crossCase(row) === route && outcomeStand(row, route, 0));
  const reverseRow = obstacleRows.find(row => crossCase(row) === route && outcomeStand(row, route, 1));
  const forward = outcomeStand(forwardRow, route, 0);
  const reverse = outcomeStand(reverseRow, route, 1);
  const handler = new OpLocHandler();
  withPlayer(p => {
    const before = p.stats[PlayerStat.AGILITY];
    operate(p, forward.target, 1, { from: forward.from });
    assert.equal(p.stats[PlayerStat.AGILITY] - before, route.xp, 'the first forward crossing pays once');
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt % 2 === 0) {
        assertWalk(tile(p), reverse.from, 'plank reverse option remains reachable on the exit bank');
        operate(p, reverse.target, 1, { from: reverse.from });
      } else {
        assert(handler.handle(new OpLoc(1, forwardRow.x, forwardRow.z, forwardRow.id), p), 'native client accepts the distant forward-option request');
        for (let tick = 0; tick < 8; tick++) {
          Object.assign(p, { walkDir: -1, runDir: -1, stepsTaken: 0, moveSpeed: MoveSpeed.WALK });
          p.processInteraction();
          completeActive(p);
        }
      }
      assert.equal(p.stats[PlayerStat.AGILITY] - before, route.xp, 'alternating requests cannot repeat the forward reward');
      assert.equal(pathBetween(tile(p), worldCoord(route.a)).length, 0, 'the refused return leaves the paying bank unreachable by ordinary walking');
    }
  }, 75);
});

function stairCoords(row, up) {
  if (up && row.coord === '3_52_44_32_21') {
    return { start: worldCoord('3_52_44_32_20'), end: worldCoord('2_47_73_32_23') };
  }
  if (!up && row.coord === '2_47_73_32_21') {
    return { start: worldCoord('2_47_73_32_23'), end: worldCoord('3_52_44_32_20') };
  }
  if (up) return { start: [row.level, row.x, row.z - 1], end: [row.level + 1, row.x, row.z + 2] };
  return { start: [row.level, row.x, row.z + 2], end: [row.level - 1, row.x, row.z - 1] };
}

const stairTransitions = [];
for (const [name, up] of [['agility_pyramid_steps1', true], ['agility_pyramid_steps_top_hotspot', false]]) {
  for (const row of courseRows.get(name)) {
    const { start, end } = stairCoords(row, up);
    walkable(start, `${name} ${row.coord}: authored stair start`);
    const target = locFor(row);
    const from = standNear(row, start, start, `${name} ${row.coord}: native stair stand`);
    const p = player();
    try {
      skill(p, 'AGILITY', up ? 30 : 29);
      const beforeXp = p.stats[PlayerStat.AGILITY];
      operate(p, target, 1, { from });
      assert.deepEqual(tile(p), end, `${name} ${row.coord}: real option completes the mapped stair link`);
      assert.equal(p.stats[PlayerStat.AGILITY], beforeXp, 'stairs award no Agility XP');
      walkable(end, `${name} ${row.coord}: stair arrival`);
      stairTransitions.push({ from: start, to: end, row });
      check(`${name} ${row.coord}: native stair link ${start}→${end}`, () => {});
    } finally {
      dispose(p);
    }
  }
}

check('Agility 29 cannot climb the VERIFIED pyramid stair gate', () => {
  const row = courseRows.get('agility_pyramid_steps1')[0];
  const { start } = stairCoords(row, true);
  const target = locFor(row);
  const from = standNear(row, start, start, 'under-level stair stand');
  withPlayer(p => {
    operate(p, target, 1, { from });
    assert.deepEqual(tile(p), from, 'the under-level upward stair does not move');
  }, 29);
});

const rockRows = courseRows.get('agility_pyramid_climbing_rocks');
for (const row of rockRows) {
  const entry = row.x === 3344;
  const start = [0, entry ? 3343 : 3349, 2844];
  const end = [0, entry ? 3349 : 3343, 2844];
  const target = locFor(row);
  const from = standNear(row, start, start, `${row.coord}: native rock stand`);
  withPlayer(p => {
    const beforeXp = p.stats[PlayerStat.AGILITY];
    operate(p, target, 1, { from });
    assert.deepEqual(tile(p), end, `${row.coord}: native rock option reaches the opposite walkable face`);
    assert.equal(p.stats[PlayerStat.AGILITY], beforeXp, 'rock climbing awards no Agility XP');
    walkable(end, `${row.coord}: rock-climb landing`);
  }, entry ? 30 : 29);
  check(`${row.coord}: native climbing-rock interaction`, () => {});
}

check('Agility 29 cannot climb the gated western rock face', () => {
  const row = rockRows.find(candidate => candidate.x === 3344);
  const start = [0, 3343, 2844];
  const target = locFor(row);
  const from = standNear(row, start, start, 'under-level rock stand');
  withPlayer(p => {
    operate(p, target, 1, { from });
    assert.deepEqual(tile(p), from, 'under-level west-face attempt remains at its start');
  }, 29);
});

function attachLoaded(p) {
  const slot = World.players.findIndex((candidate, index) => index > 0 && candidate == null);
  assert(slot > 0, 'the loaded test player receives a free world slot');
  p.slot = slot;
  p.pid = slot;
  p.uid = ((slot << 11) | slot) >>> 0;
  p.isActive = true;
  World.players[slot] = p;
  World.playerLoop.add(p.hash64, p);
  position(p, [0, 3207, 3216]);
}

const topVarbit = types.VarBitType.get(types.VarBitType.getId('agility_pyramid_top'));
const topVarp = types.VarPlayerType.get(topVarbit.basevar);
assert.equal(topVarp.scope, types.VarPlayerType.SCOPE_PERM, 'claimed-top state is in the native permanent save scope');
assert.equal(topVarp.transmit, true, 'the durable course varp keeps its original client transmission');
const movementVarp = types.VarPlayerType.getByName('varp747_unused');
assert(movementVarp, 'the compiled server-only movement history exists');
assert.equal(movementVarp.id, 747, 'movement history reuses the original reserved slot without growing the client varp table');
assert.equal(movementVarp.scope, types.VarPlayerType.SCOPE_TEMP, 'movement direction is session-only');
assert.equal(movementVarp.transmit, false, 'movement history never adds a client varp');
const [firstRock, secondRock] = courseRows.get('agility_pyramid_wall_rocks');
const topStand = row => {
  const authored = [3, 3042, row.z];
  return standNear(row, authored, authored, 'summit climbing-rock stand');
};
const doorRows = [...courseRows.get('agility_pyramid_door_hotspot'), ...courseRows.get('agility_pyramid_door_hotspot_mirror')];

check('claimed-top state survives native Player.save/PlayerLoading.load and blocks duplicate pickup until a doorway reset', () => {
  const original = player();
  let restored;
  try {
    skill(original, 'AGILITY', 30);
    const firstStand = topStand(firstRock);
    const claimXp = original.stats[PlayerStat.AGILITY];
    position(original, firstStand);
    operate(original, locFor(firstRock), 1, { from: firstStand });
    assert.equal(bit(original, 'agility_pyramid_top'), 1, 'native pickup claims the top varbit');
    assert.equal(count(original, 'agility_pyramid_gold_pyramid'), 1, 'native pickup awards one pyramid artifact');
    assert.equal(original.stats[PlayerStat.AGILITY], claimXp, 'claiming the artifact awards no Agility XP');

    const saved = original.save();
    dispose(original);
    restored = PlayerLoading.load(original.username, new Packet(saved), null);
    assert.equal(bit(restored, 'agility_pyramid_top'), 1, 'the loaded save retains the claimed-top varbit');
    assert.equal(count(restored, 'agility_pyramid_gold_pyramid'), 1, 'the loaded save retains the artifact');
    attachLoaded(restored);

    const secondStand = topStand(secondRock);
    position(restored, secondStand);
    operate(restored, locFor(secondRock), 1, { from: secondStand });
    assert.equal(bit(restored, 'agility_pyramid_top'), 1, 'duplicate pickup cannot clear the claim');
    assert.equal(count(restored, 'agility_pyramid_gold_pyramid'), 1, 'duplicate pickup awards no second artifact');

    const exitRow = doorRows.find(row => row.name === 'agility_pyramid_door_hotspot');
    const exitStand = standNear(exitRow, [exitRow.level, exitRow.x, exitRow.z], null, 'doorway exit');
    position(restored, exitStand);
    const xpBefore = restored.stats[PlayerStat.AGILITY];
    operate(restored, locFor(exitRow), 1, { from: exitStand });
    assert.equal(bit(restored, 'agility_pyramid_top'), 0, 'the real doorway resets the claimed-top varbit');
    assert.equal(count(restored, 'agility_pyramid_gold_pyramid'), 1, 'doorway reset does not consume the artifact');
    assert.equal(restored.stats[PlayerStat.AGILITY] - xpBefore, 3000, 'the doorway grants the source-backed 300 XP in internal tenths');
    assert.deepEqual(tile(restored), worldCoord('0_52_44_36_13'), 'the doorway returns to the mapped pyramid base');

    position(restored, secondStand);
    operate(restored, locFor(secondRock), 1, { from: secondStand });
    assert.equal(bit(restored, 'agility_pyramid_top'), 1, 'a doorway reset permits a later native pickup');
    assert.equal(count(restored, 'agility_pyramid_gold_pyramid'), 2, 'the later pickup is a new ordinary artifact');
    assert.equal(restored.stats[PlayerStat.AGILITY], xpBefore + 3000, 'neither pickup adds to the doorway XP');
  } finally {
    dispose(original);
    if (restored) dispose(restored);
  }
});

check('a full inventory neither grants an artifact nor marks the summit claimed', () => {
  withPlayer(p => {
    give(p, 'agility_pyramid_gold_pyramid', 28);
    const before = p.stats[PlayerStat.AGILITY];
    const stand = topStand(firstRock);
    operate(p, locFor(firstRock), 1, { from: stand });
    assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 28);
    assert.equal(bit(p, 'agility_pyramid_top'), 0);
    assert.equal(p.stats[PlayerStat.AGILITY], before);
  });
});

check('the mirrored doorway option also awards 300 XP and resets the claim', () => {
  const mirror = doorRows.find(row => row.name === 'agility_pyramid_door_hotspot_mirror');
  withPlayer(p => {
    setBit(p, 'agility_pyramid_top', 1);
    give(p, 'agility_pyramid_gold_pyramid');
    const stand = standNear(mirror, [mirror.level, mirror.x, mirror.z], null, 'mirrored doorway');
    position(p, stand);
    const before = p.stats[PlayerStat.AGILITY];
    operate(p, locFor(mirror), 1, { from: stand });
    assert.equal(bit(p, 'agility_pyramid_top'), 0);
    assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 1);
    assert.equal(p.stats[PlayerStat.AGILITY] - before, 3000);
    assert.deepEqual(tile(p), worldCoord('0_52_44_36_13'));
  });
});

check('entrance, stairs, crossings, summit and doorway preserve ordinary on-course and off-course animations', () => {
  withPlayer(p => {
    const use = (row, from, expectedAnimation) => {
      assert.equal(p.animProtect, 0, 'ordinary player begins each action unprotected');
      const played = animations(p, () => withRandom(0, () => operate(p, locFor(row), 1, { from })));
      assert.equal(p.animProtect, 0, `${row.name}: action preserves ordinary animation state`);
      if (expectedAnimation) assert(played.has(SeqType.getId(expectedAnimation)), `${row.name}: ${expectedAnimation} actually plays`);
    };
    const entrance = rockRows.find(row => row.x === 3344 && row.z === 2844);
    use(entrance, worldCoord('0_52_44_15_28'), 'human_reachforladder');
    const stair = courseRows.get('agility_pyramid_steps1').find(row => row.coord === '0_52_44_26_15');
    const { start } = stairCoords(stair, true);
    use(stair, standNear(stair, start, start, 'animation stair stand'), 'human_reachforladder');
    const wall = courseRows.get('agility_pyramid_low_wall').find(row => row.coord === '1_52_44_26_33');
    use(wall, outcomeStand(wall, crossCase(wall), 0).from, 'human_walk_crumbledwall');
    use(firstRock, topStand(firstRock), 'agility_pyramid_top_climb');
    const door = doorRows.find(row => row.name === 'agility_pyramid_door_hotspot');
    use(door, standNear(door, [door.level, door.x, door.z], null, 'animation doorway'), 'human_reachforladder');
    p.teleport(3207, 3216, 0);
    drainQueues(p);
    const punch = SeqType.getId('human_unarmedpunch');
    assert(punch >= 0, 'the original unarmed punch sequence resolves');
    const played = animations(p, () => p.playAnimation(punch, 0));
    assert.equal(p.animProtect, 0, 'leaving the course never disables combat or skilling animations');
    assert(played.has(punch), 'the off-course human_unarmedpunch actually plays');
  });
});

function timerScript(name) {
  const script = ScriptProvider.getByName(`[timer,${name}]`);
  assert(script, `compiled timer ${name} is present`);
  return script;
}


function enterCourse(p, destination, clock = 100) {
  World.currentTick = clock;
  p.teleport(destination[1], destination[2], destination[0]);
  drainQueues(p);
}

function completeActive(p) {
  if (p.activeScript && p.activeScript.execution !== ScriptState.FINISHED) {
    finish(p, p.activeScript);
  }
  p.processEngineQueue();
  drainQueues(p);
}

function drainQueues(p) {
  for (let step = 0; step < 20; step++) {
    p.processQueues();
    p.processEngineQueue();
    if (p.activeScript?.execution === ScriptState.SUSPENDED) {
      finish(p, p.activeScript);
      continue;
    }
    const queued = [...p.queue.all(), ...p.weakQueue.all(), ...p.engineQueue.all()].length;
    if (queued === 0 && !p.activeScript && !p.delayed) return;
  }
  assert.fail(`native zone/mapzone triggers did not drain at ${tile(p)}`);
}

function processDueTimers(p, tick) {
  World.currentTick = tick;
  const timerTypes = new Set([...p.timers.values()].map(timer => timer.type));
  for (const type of timerTypes) p.processTimers(type);
  completeActive(p);
}

function fireTimer(p, name, randomValue) {
  const script = timerScript(name);
  const timer = p.timers.get(script.id);
  assert(timer, `${name}: native trigger armed its timer`);
  const tick = Math.max(World.currentTick + 1, timer.clock + timer.interval);
  const calls = withRandom(randomValue, () => processDueTimers(p, tick));
  return { timer, calls };
}

for (const route of CROSS_CASES) {
  const a = worldCoord(route.a);
  const b = worldCoord(route.b);
  walkable(a, `${route.key}: first obstacle bank`);
  walkable(b, `${route.key}: second obstacle bank`);
  assert.equal(pathBetween(a, b).length, 0, `${route.key}: ordinary walking cannot bypass its fixed obstacle`);
}


const ROLLERS = [
  { key: 'main L1 north roller', tile: [1, 3354, 2841], direction: [0, 1], end: [1, 3354, 2843], fall: [0, 3353, 2841], level: 1 },
  { key: 'main L1 east roller', tile: [1, 3374, 2835], direction: [0, -1], end: [1, 3374, 2834], fall: [0, 3376, 2835], level: 3 },
  { key: 'main L2 roller', tile: [2, 3368, 2849], direction: [1, 0], end: [2, 3370, 2849], fall: [1, 3368, 2851], level: 2 },
  { key: 'upper map L2 roller', tile: [2, 3048, 4699], direction: [0, -1], end: [2, 3048, 4698], fall: [3, 3370, 2843], level: 4 },
  { key: 'upper map L3 roller', tile: [3, 3044, 4699], direction: [1, 0], end: [3, 3046, 4699], fall: [2, 3044, 4701], level: 5 }
];
const hazardScript = timerScript('agility_pyramid_hazards');

function rollingApproach(roller, steps, reverse = false) {
  const [dx, dz] = roller.direction;
  const entry = [...roller.tile];
  if (dx > 0 && reverse) entry[1]++;
  if ((dz > 0 && reverse) || (dz < 0 && !reverse)) entry[2]++;
  const sign = reverse ? -1 : 1;
  const start = [entry[0], entry[1] - sign * steps * dx, entry[2] - sign * steps * dz];
  return { entry, start };
}

function moveOntoRoller(p, roller, steps, reverse = false, clock = 100) {
  const { entry, start } = rollingApproach(roller, steps, reverse);
  assertWalk(start, entry, `${roller.key}: ordinary ${reverse ? 'backward' : 'forward'} entry`);
  enterCourse(p, start, clock);
  fireTimer(p, 'agility_pyramid_hazards', 0); // Sample the genuine approach tile before movement.
  Object.assign(p, { walkDir: -1, runDir: -1, stepsTaken: 0, moveSpeed: steps === 2 ? MoveSpeed.RUN : MoveSpeed.WALK });
  p.queueWaypoint(entry[1], entry[2]);
  assert(p.processMovement(), `${roller.key}: native movement advances`);
  assert.equal(p.stepsTaken, steps, `${roller.key}: ${steps === 2 ? 'running takes two tiles in one tick' : 'walking takes one tile'}`);
  assert.deepEqual(tile(p), entry, `${roller.key}: native movement reaches the entry floor`);
}

for (const roller of ROLLERS) {
  for (const steps of [1, 2]) {
    for (const reverse of [false, true]) {
      for (const success of [true, false]) {
        withPlayer(p => {
          moveOntoRoller(p, roller, steps, reverse);
          assert(p.timers.has(hazardScript.id), `${roller.key}: actual zone entry arms the course hazard timer`);
          const beforeXp = p.stats[PlayerStat.AGILITY];
          const beforeHp = p.levels[PlayerStat.HITPOINTS];
          const { calls } = fireTimer(p, 'agility_pyramid_hazards', success ? 0 : 0.999);
          assert.equal(calls, reverse ? 1 : success ? 1 : 2, `${roller.key}: backward entry never makes an Agility roll; actual damage consumes a hit-sound draw`);
          const landing = !reverse && success ? roller.end : roller.fall;
          assert.deepEqual(tile(p), landing, `${roller.key}: timer outcome lands correctly`);
          assert.equal(p.stats[PlayerStat.AGILITY] - beforeXp, !reverse && success ? 120 : 0, `${roller.key}: only forward success earns 12 XP`);
          assert.equal(beforeHp - p.levels[PlayerStat.HITPOINTS], reverse ? 1 : success ? 0 : 6, `${roller.key}: reverse always loses 1 HP; forward failure loses 6`);
          assert.equal(bit(p, `agility_pyramid_tilt_${roller.level}`), 0, `${roller.key}: timer clears its tilt varbit`);
          assert.equal(p.animProtect, 0, `${roller.key}: rolling never changes ordinary animation protection`);
          walkable(landing, `${roller.key}: timer landing`);
          check(`${roller.key}: native ${steps === 2 ? 'run' : 'walk'} ${reverse ? 'backward fall' : success ? 'forward success' : 'forward failure'} at RNG ${success ? 0 : 0.999}`, () => {});
        }, reverse ? 75 : 30);
      }
    }
  }
}

const MOVING_BLOCKS = [
  { key: 'main L1 moving block', tile: [1, 3374, 2847], fall: [0, 3376, 2847] },
  { key: 'main L3 moving block', tile: [3, 3366, 2847], fall: [2, 3366, 2849] }
];
for (const block of MOVING_BLOCKS) {
  for (const active of [true, false]) {
    check(`${block.key}: native ${active ? 'extended' : 'retracted'} phase`, () => {
      withPlayer(p => {
        enterCourse(p, block.tile, active ? 104 : 100);
        const beforeXp = p.stats[PlayerStat.AGILITY];
        const beforeHp = p.levels[PlayerStat.HITPOINTS];
        const { calls } = fireTimer(p, 'agility_pyramid_hazards', 0.5);
        assert.equal(calls, active ? 1 : 0, `${block.key}: only an actual hit consumes a shared hit-sound draw, never an Agility roll`);
        assert.deepEqual(tile(p), active ? block.fall : block.tile, `${block.key}: the global phase controls collision`);
        assert.equal(p.stats[PlayerStat.AGILITY], beforeXp, `${block.key}: moving block awards no Agility XP`);
        assert.equal(beforeHp - p.levels[PlayerStat.HITPOINTS], active ? 8 : 0, `${block.key}: only an extended block deals candidate damage`);
        walkable(active ? block.fall : block.tile, `${block.key}: timed outcome landing`);
      });
    });
  }
}

const HEAT_FLOORS = [
  [0, 3364, 2829],
  [1, 3354, 2833],
  [2, 3356, 2835],
  [3, 3358, 2837],
  [2, 3040, 4695],
  [3, 3042, 4697]
];
const heatScript = timerScript('desert_heat');

for (const destination of HEAT_FLOORS) {
  const p = player();
  try {
    give(p, 'water_skin4');
    skill(p, 'AGILITY', 30);
    walkable(destination, `desert heat floor ${destination[0]}`);
    setBit(p, 'agility_pyramid_level', 0);
    setBit(p, 'agility_pyramid_top', 1);
    for (let index = 1; index <= 5; index++) setBit(p, `agility_pyramid_tilt_${index}`, 1);
    enterCourse(p, destination);
    const layer = destination[1] >> 6 === 47 ? destination[0] + 2 : destination[0];
    assert.equal(bit(p, 'agility_pyramid_level'), layer, 'native zone entry rebuilds the rendered layer from the player position');
    assert.equal(bit(p, 'agility_pyramid_top'), 1, 'layer recovery preserves the claimed summit');
    for (let index = 1; index <= 5; index++) assert.equal(bit(p, `agility_pyramid_tilt_${index}`), 0, 'native zone entry clears stale tilting-floor animation');
    const heat = p.timers.get(heatScript.id);
    assert(heat, `floor ${destination[0]} ${destination[1]},${destination[2]}: native course zone starts real desert heat`);
    assert.equal(heat.interval, 150, 'the retained period heat timer keeps its 150-tick interval');
    assert(p.timers.has(hazardScript.id), 'the same native course-zone entry starts the hazard timer');
    const hpBefore = p.levels[PlayerStat.HITPOINTS];
    processDueTimers(p, heat.clock + heat.interval - 1);
    assert.equal(count(p, 'water_skin4'), 1, 'waterskin is unchanged before real heat expiry');
    processDueTimers(p, heat.clock + heat.interval);
    assert.equal(count(p, 'water_skin4'), 0, 'real heat timer consumes one waterskin dose');
    assert.equal(count(p, 'water_skin3'), 1, 'real heat timer changes four-dose skin to three-dose skin');
    assert.equal(p.levels[PlayerStat.HITPOINTS], hpBefore, 'a carried waterskin prevents heat damage');
    check(`real waterskin timer at course floor ${destination[0]} ${destination[1]},${destination[2]}`, () => {});
  } finally {
    dispose(p);
  }
}

check('native mapzone exits preserve desert exposure and clear timers outside the desert', () => {
  const p = player();
  try {
    const start = HEAT_FLOORS[5];
    enterCourse(p, start);
    assert(p.timers.has(heatScript.id), 'course entry starts desert heat');
    assert(p.timers.has(hazardScript.id), 'course entry starts course hazards');
    p.teleport(3392, 2844, 0);
    drainQueues(p);
    assert(p.timers.has(heatScript.id), 'leaving the course for another desert map preserves heat');
    p.teleport(3207, 3216, 0);
    drainQueues(p);
    assert.equal(p.timers.has(heatScript.id), false, 'actual mapzone exit clears the desert heat timer');
    assert(p.timers.has(hazardScript.id), 'the hazard timer is cleared on its own next real tick');
    fireTimer(p, 'agility_pyramid_hazards', 0.5);
    assert.equal(p.timers.has(hazardScript.id), false, 'the out-of-course timer self-clears after its map check');
  } finally {
    dispose(p);
  }
});

check('every scored exit and failure landing can walk to a forward interaction or ground exit', () => {
  const approaches = [
    ...successfulCrossings.map(crossing => crossing.from),
    ...stairTransitions.filter(transition => transition.row.name === 'agility_pyramid_steps1').map(transition => transition.from),
    ...ROLLERS.map(roller => rollingApproach(roller, 1).entry),
    standNear(doorRows.find(row => row.name === 'agility_pyramid_door_hotspot'),
      worldCoord('3_47_73_38_24'), worldCoord('3_47_73_38_24'), 'summit ground-exit approach'),
    worldCoord('0_52_44_21_28')
  ];
  const landings = [
    ...CROSS_CASES.map(route => worldCoord(route.b)),
    ...CROSS_CASES.flatMap(route => route.fall === 'start' ? [worldCoord(route.a), worldCoord(route.b)] : [worldCoord(route.fall)]),
    ...ROLLERS.map(roller => roller.fall),
    ...MOVING_BLOCKS.map(block => block.fall)
  ];
  for (const landing of landings) {
    walkable(landing, 'failure escape source');
    assert([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) =>
      map.canTravel(landing[0], landing[1], landing[2], dx, dz, 1, 0, CollisionType.NORMAL)),
    `failure landing ${landing} permits an ordinary step away`);
    assert(approaches.some(approach => pathBetween(landing, approach).length > 0),
      `failure landing ${landing} has a collision-aware walk back to a course interaction`);
  }
});

check('one sequential native lap connects every obstacle and awards exactly 1,014 XP', () => {
  withPlayer(p => {
    const beforeXp = p.stats[PlayerStat.AGILITY];
    const use = (row, from, label) => {
      assertWalk(tile(p), from, `${label}: previous landing reaches next native option`);
      withRandom(0, () => operate(p, locFor(row), 1, { from }));
    };
    const cross = key => {
      const route = CROSS_CASES.find(candidate => candidate.key === key);
      assert(route, `lap route ${key}`);
      const row = obstacleRows.find(candidate => crossCase(candidate) === route && outcomeStand(candidate, route, 0));
      assert(row, `${key}: native forward option`);
      const { from } = outcomeStand(row, route, 0);
      use(row, from, key);
      assert.deepEqual(tile(p), worldCoord(route.b), `${key}: sequential lap crossing`);
    };
    const stair = coord => {
      const row = courseRows.get('agility_pyramid_steps1').find(candidate => candidate.coord === coord);
      assert(row, `lap stair ${coord}`);
      const { start, end } = stairCoords(row, true);
      use(row, standNear(row, start, start, `${coord}: native lap stair stand`), coord);
      assert.deepEqual(tile(p), end, `${coord}: sequential stair transition`);
    };
    const roll = index => {
      const roller = ROLLERS[index];
      const { start } = rollingApproach(roller, 1);
      assertWalk(tile(p), start, `${roller.key}: sequential approach reaches the forward bank`);
      moveOntoRoller(p, roller, 1, false, World.currentTick);
      fireTimer(p, 'agility_pyramid_hazards', 0);
      assert.deepEqual(tile(p), roller.end, `${roller.key}: sequential crossing`);
    };
    position(p, worldCoord('0_52_44_15_28'));
    const entrance = rockRows.find(candidate => candidate.x === 3344 && candidate.z === 2844);
    use(entrance, worldCoord('0_52_44_15_28'), 'entrance rock');
    stair('0_52_44_26_15');
    roll(0);
    cross('low wall L1');
    cross('ledge L1 east');
    cross('plank L1');
    roll(1);
    cross('wall hang L1');
    cross('ledge L1 west');
    stair('1_52_44_28_17');
    cross('wall hang L2 west');
    cross('jump L2 north');
    cross('wall hang L2 east');
    roll(2);
    cross('ledge L2');
    cross('low wall L2');
    cross('jump L2 south');
    stair('2_52_44_30_19');
    cross('low wall L3');
    cross('ledge L3');
    cross('jump L3');
    cross('plank L3');
    stair('3_52_44_32_21');
    cross('jump upper map L2 north');
    roll(3);
    cross('jump upper map L2 south');
    cross('low wall upper map');
    stair('2_47_73_34_23');
    use(firstRock, topStand(firstRock), 'summit claim');
    assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 1, 'the sequential lap claims its artifact');
    roll(4);
    cross('jump upper map L3');
    const door = doorRows.find(row => row.name === 'agility_pyramid_door_hotspot');
    const stand = standNear(door, [door.level, door.x, door.z], tile(p), 'lap doorway');
    use(door, stand, 'lap completion');
    assert.deepEqual(tile(p), worldCoord('0_52_44_36_13'), 'the sequential lap returns to the base');
    assert.equal(bit(p, 'agility_pyramid_top'), 0, 'lap completion resets the claimed top');
    assert.equal(bit(p, 'agility_pyramid_level'), 0, 'lap completion renders the base');
    assert.equal(p.stats[PlayerStat.AGILITY] - beforeXp, 10140, '19 fixed crossings + five rollers + doorway equal 1,014 source-backed XP');
    assert.equal(p.animProtect, 0, 'the complete lap leaves combat, skilling and emote animations enabled');
  });
});

console.log(`Agility Pyramid course: ${checks}/${checks} passed`);
process.exit(0);
