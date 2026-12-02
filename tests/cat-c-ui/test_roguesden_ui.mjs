// CAT-C-UI-1201 Rogues' Den interface hooks (N425 inter_279 mosaic door; N476
// inter_70 and N487 place_a_gear_here closed as unplaced 377 content).
// Run from the built sibling engine with NODE_MEMBERS=true NODE_XPRATE=1.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  World, types, id, obj, inv, worn, player, count, inventory, execute, ScriptProvider, ScriptState,
  ServerTriggerType, PlayerStat, engineModule, map, tile, environmentTick, contentRoot
} from '../swamp-caves/runtime.mjs';

const ScriptRunner = (await engineModule('engine/script/ScriptRunner.ts')).default;
const OpLoc = (await engineModule('network/game/client/model/OpLoc.ts')).default;
const locOpHandler = new (await engineModule('network/game/client/handler/OpLocHandler.ts')).default();
const IfButton = (await engineModule('network/game/client/model/IfButton.ts')).default;
const buttonHandler = new (await engineModule('network/game/client/handler/IfButtonHandler.ts')).default();
const CloseModal = (await engineModule('network/game/client/model/CloseModal.ts')).default;
const closeHandler = new (await engineModule('network/game/client/handler/CloseModalHandler.ts')).default();

const tiles = [1, 2, 3, 4].map(n => `roguesden_puzzle_mosaic_tile${n}`);
const gears = [1, 2, 3, 4, 5, 6].map(n => `roguesden_gear${n}`);
const com = name => id('Component', name);
const active = p => execute('[proc,roguesden_active]', p).popInt() === 1;

// --- Revision-377 maps: the gear door and its gears are never placed. ---
{
  const gearDoor = String(id('LocType', 'roguesden_puzzle_door_gears'));
  const mosaicDoor = String(id('LocType', 'roguesden_puzzle_door_mosaic'));
  const gearIds = new Set(gears.map(name => String(obj(name))));
  const tileIds = new Set(tiles.map(name => String(obj(name))));
  let gearDoors = 0, gearSpawns = 0, mosaicDoors = 0, tileSpawns = 0;
  for (const file of readdirSync(path.join(contentRoot, 'maps')).filter(name => name.endsWith('.jm2'))) {
    const raw = readFileSync(path.join(contentRoot, 'maps', file), 'utf8');
    const section = name => {
      const start = raw.indexOf(`==== ${name} ====`);
      if (start < 0) return '';
      const end = raw.indexOf('====', start + name.length + 10);
      return raw.slice(start, end < 0 ? raw.length : end);
    };
    for (const match of section('LOC').matchAll(/^\d+ \d+ \d+: (\d+)/gm)) {
      if (match[1] === gearDoor) gearDoors++;
      if (match[1] === mosaicDoor) mosaicDoors++;
    }
    for (const match of section('OBJ').matchAll(/^\d+ \d+ \d+: (\d+)/gm)) {
      if (gearIds.has(match[1])) gearSpawns++;
      if (tileIds.has(match[1])) tileSpawns++;
    }
  }
  assert.equal(gearDoors, 0, 'roguesden_puzzle_door_gears has no 377 map placement (N476/N487 unreachable)');
  assert.equal(gearSpawns, 0, 'the six gears have no 377 ground spawn');
  assert.equal(mosaicDoors, 1, 'the mosaic door is placed once');
  assert.equal(tileSpawns, 4, 'the four mosaic tiles are placed on the ground');
  console.log('PASS 377 map census: gear door and gears unplaced; one mosaic door and four tiles placed');
}

// --- Revision-377 interface: inter_279's bottom-right corner shows tile1. ---
{
  const corners = ['inter_279:com_4', 'inter_279:com_5', 'inter_279:com_6', 'inter_279:com_7'];
  const root = types.Component.get(types.Component.get(com(corners[0])).rootLayer);
  const position = name => {
    const index = Array.from(root.childId).indexOf(com(name));
    assert(index >= 0, `${name} is a child of the inter_279 root`);
    return [root.childX[index], root.childY[index]];
  };
  const placed = corners.map(position);
  const right = Math.max(...placed.map(([x]) => x)), bottom = Math.max(...placed.map(([, y]) => y));
  const bottomRight = corners.filter((_, i) => placed[i][0] > right - 50 && placed[i][1] > bottom - 50);
  assert.deepEqual(bottomRight, ['inter_279:com_4'], 'com_4 is the bottom right-hand corner');
  for (const [i, name] of corners.entries()) {
    const config = types.Component.get(com(name));
    assert.notEqual(config.buttonType, 0, `${name} is a clickable button`);
    assert(Array.from(config.scripts?.[0] ?? []).includes(obj(tiles[i])), `${name} draws only while ${tiles[i]} is carried`);
  }
  console.log('PASS inter_279 corners: com_4 bottom-right shows tile1; com_5/6/7 show tiles 2/3/4');
}

// --- Live packet flow on the real placed door and ground tiles. ---
function fixture() {
  const p = player();
  p.setLevel(PlayerStat.AGILITY, 50);
  p.setLevel(PlayerStat.THIEVING, 50);
  p.setLevel(PlayerStat.PRAYER, 43);
  return p;
}
function finish(p) {
  for (let step = 0; step < 40 && p.activeScript && p.activeScript.execution === ScriptState.SUSPENDED; step++) environmentTick(p);
  assert(!p.activeScript || p.activeScript.execution === ScriptState.PAUSEBUTTON, 'script settles or waits for a button');
}
function opLoc(p, name, x, z, level) {
  const type = id('LocType', name);
  const target = World.getLoc(x, z, level, type);
  assert(target, `${name} exists at ${x},${z},${level} in the packed world`);
  p.originX = p.x; p.originZ = p.z;
  assert(locOpHandler.handle(new OpLoc(1, x, z, type), p), `${name} OPLOC1 packet accepted`);
  assert(p.inOperableDistance(target), `${name} is operable from ${p.x},${p.z}`);
  p.processInteraction();
  finish(p);
}
function pickup(p, name, x, z) {
  const target = World.getObj(x, z, 1, obj(name), p.username37);
  assert(target, `${name} is a real ground object at ${x},${z}`);
  p.teleport(x, z, 1); // Setup travel inside the room, not under test.
  p.target = target; p.targetOp = ServerTriggerType.APOBJ3;
  const script = p.getOpTrigger();
  assert(script, `${name} resolves production ground pickup`);
  const state = ScriptRunner.init(script, p, target);
  p.executeScript(state, true, true);
  p.clearInteraction();
  assert.equal(count(p, name), 1, `${name} was picked up from the ground`);
}
function click(p, name) {
  return buttonHandler.handle(new IfButton(com(name)), p);
}
const root279 = types.Component.get(com('inter_279:com_4')).rootLayer;
const door = { x: 3023, z: 5082, level: 1 };
const stand = [1, 3023, 5082], beyond = [1, 3024, 5082];

function enterMaze() {
  const p = fixture();
  const entrance = World.getLoc(3056, 4991, 1, id('LocType', 'roguesden_mazeentrance'));
  assert(entrance, 'the maze entrance is placed');
  // Setup travel: the first walkable lobby-side tile with native operable reach
  // (the doorway is a north-facing wall on its own anchor tile).
  const stands = [[0, 0], [0, -1], [-1, 0], [1, 0]].map(([dx, dz]) => [3056 + dx, 4991 + dz])
    .filter(([x, z]) => !map.isMapBlocked(x, z, 1) && (p.teleport(x, z, 1), p.inOperableDistance(entrance)));
  assert(stands.length, 'the entrance has a walkable lobby-side operation tile');
  p.teleport(stands[0][0], stands[0][1], 1);
  execute('[proc,roguesden_brian_handover]', p);
  assert.equal(count(p, 'roguesden_gem'), 1, "Brian's product handover gives the jewel");
  opLoc(p, 'roguesden_mazeentrance', 3056, 4991, 1);
  assert(active(p), 'the real maze entrance starts the session');
  assert.equal(p.levels[PlayerStat.PRAYER], 0, 'entering the maze reduces Prayer to zero');
  return p;
}
function openMosaic(p) {
  p.teleport(door.x, door.z, door.level); // Setup travel to the door's west stand.
  environmentTick(p);
  assert(active(p), 'the session survives arrival at the door');
  opLoc(p, 'roguesden_puzzle_door_mosaic', door.x, door.z, door.level);
  assert.equal(p.modalMain, root279, 'Open shows the native inter_279 mosaic puzzle');
  assert.equal(p.activeScript?.execution, ScriptState.PAUSEBUTTON, 'the door waits for a tile click');
  assert.deepEqual(tile(p), stand, 'opening the puzzle does not move the player');
}

{
  const p = enterMaze();
  assert.equal(click(p, 'inter_279:com_4'), false, 'a closed puzzle refuses a forged corner click');

  // Empty corners draw nothing; clicking one keeps the puzzle open.
  openMosaic(p);
  const empty = inventory(p);
  assert(click(p, 'inter_279:com_4'), 'IF_BUTTON on the empty bottom-right corner is accepted');
  finish(p);
  assert.equal(p.modalMain, root279, 'an empty corner keeps the puzzle open');
  assert.deepEqual(tile(p), stand, 'an empty corner does not open the door');

  // Close Window: the native CLOSE_MODAL packet ends the wait, nothing else.
  assert(closeHandler.handle(new CloseModal(), p), 'CLOSE_MODAL packet accepted');
  environmentTick(p);
  assert.equal(p.modalMain, -1, 'Close Window closes the puzzle');
  assert.equal(p.activeScript, null, 'Close Window cancels the waiting door action');
  assert.deepEqual(tile(p), stand, 'Close Window leaves the player at the door');
  assert.deepEqual(inventory(p), empty, 'Close Window keeps every item');
  assert(active(p), 'Close Window keeps the maze session');

  // Wrong carried tiles: each closes the puzzle with no crossing or loss.
  pickup(p, tiles[1], 3011, 5082);
  pickup(p, tiles[2], 3013, 5090);
  pickup(p, tiles[3], 3018, 5086);
  for (const corner of ['inter_279:com_5', 'inter_279:com_6', 'inter_279:com_7']) {
    openMosaic(p);
    const before = inventory(p);
    assert(click(p, corner), `IF_BUTTON ${corner} accepted`);
    finish(p);
    assert.equal(p.modalMain, -1, `${corner} (a wrong tile) closes the puzzle`);
    assert.equal(p.activeScript, null, `${corner} ends the door action`);
    assert.deepEqual(tile(p), stand, `${corner} does not open the door`);
    assert.deepEqual(inventory(p), before, `${corner} keeps every tile`);
    assert(active(p), `${corner} keeps the maze session`);
  }
  // The bottom-right corner stays empty without tile1, even with the others carried.
  openMosaic(p);
  assert(click(p, 'inter_279:com_4'));
  finish(p);
  assert.equal(p.modalMain, root279, 'without tile1 the bottom-right corner is empty');
  assert(closeHandler.handle(new CloseModal(), p));
  environmentTick(p);

  // Correct answer: tile1 in the bottom right-hand corner opens the door.
  pickup(p, tiles[0], 3018, 5080);
  openMosaic(p);
  const before = inventory(p);
  assert(click(p, 'inter_279:com_4'), 'IF_BUTTON bottom-right accepted');
  finish(p);
  assert.equal(p.activeScript, null, 'the crossing completes');
  assert.equal(p.modalMain, -1, 'the correct tile closes the puzzle');
  assert.deepEqual(tile(p), beyond, 'the correct tile takes the player through the door');
  assert.equal(map.isMapBlocked(p.x, p.z, p.level), false, 'the far side is walkable');
  assert.deepEqual(inventory(p), before, 'the correct tile is kept until the session ends');
  assert(active(p), 'the crossing keeps the maze session');

  // Leaving strips every maze tile and restores Prayer.
  execute('[proc,roguesden_leave]', p, [0]);
  assert.equal(active(p), false, 'leaving ends the session');
  for (const name of tiles) assert.equal(count(p, name) + count(p, name, worn), 0, `${name} is removed on exit`);
  assert.equal(p.levels[PlayerStat.PRAYER], p.baseLevels[PlayerStat.PRAYER], 'leaving restores Prayer');
  console.log('PASS native mosaic door: OPLOC1 opens inter_279; empty corner, CLOSE_MODAL and three wrong tiles keep items and position; tile1 bottom-right crosses');
}

// The door is maze-only: outside a session OPLOC1 opens nothing.
{
  const p = fixture();
  p.teleport(door.x, door.z, door.level);
  const type = id('LocType', 'roguesden_puzzle_door_mosaic');
  p.originX = p.x; p.originZ = p.z;
  assert(locOpHandler.handle(new OpLoc(1, door.x, door.z, type), p));
  p.processInteraction();
  assert.equal(p.modalMain, -1, 'no puzzle outside an active session');
  assert(ScriptProvider.getByName('[oploc1,roguesden_puzzle_door_mosaic]'), 'the door handler is packed');
  console.log('PASS mosaic door is inert outside a maze session');
}
console.log('PASS Rogues Den interface contracts');
process.exit(0);
