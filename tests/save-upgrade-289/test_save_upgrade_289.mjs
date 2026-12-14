#!/usr/bin/env node
// Run in the sibling engine after npm run build:
// node --import tsx ../content/tests/save-upgrade-289/test_save_upgrade_289.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const contentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engineRoot = process.env.HARNESS_ENGINE_DIR ?? path.resolve(contentRoot, '../engine');
const packDir = path.join(engineRoot, 'data/pack');
assert(fs.existsSync(path.join(packDir, 'server/script.dat')), 'build the sibling engine first');

const loadMod = async rel => import(pathToFileURL(path.join(engineRoot, rel)).href);
const World = (await loadMod('src/engine/World.ts')).default;
const Packet = (await loadMod('src/io/Packet.ts')).default;
const VarPlayerType = (await loadMod('src/cache/config/VarPlayerType.ts')).default;
const VarBitType = (await loadMod('src/cache/config/VarBitType.ts')).default;
const InvType = (await loadMod('src/cache/config/InvType.ts')).default;
const ObjType = (await loadMod('src/cache/config/ObjType.ts')).default;
const ScriptProvider = (await loadMod('src/engine/script/ScriptProvider.ts')).default;
const ScriptRunner = (await loadMod('src/engine/script/ScriptRunner.ts')).default;
const ScriptState = (await loadMod('src/engine/script/ScriptState.ts')).default;
const { PlayerLoading } = await loadMod('src/engine/entity/PlayerLoading.ts');
const { PlayerStat } = await loadMod('src/engine/entity/PlayerStat.ts');
const { CoordGrid } = await loadMod('src/engine/CoordGrid.ts');

for (const cfg of [VarPlayerType, VarBitType, InvType, ObjType]) cfg.load(packDir);
World.currentTick = 1;
assert(ScriptProvider.load(packDir) > 0, 'compiled scripts missing');

const countQuestPointsScript = ScriptProvider.getByName('[proc,count_questpoints]');
assert(countQuestPointsScript, 'missing [proc,count_questpoints]');

function countQuestPoints(player) {
  player.uid = 1;
  player.pid = 1;
  player.write = () => {};
  const state = ScriptRunner.init(countQuestPointsScript, player);
  const rc = ScriptRunner.execute(state);
  assert.equal(rc, ScriptState.FINISHED, 'count_questpoints should finish synchronously');
  return state.popInt();
}

function build289Sav({ version = 7, x = 3222, z = 3218, level = 0, vars = new Map(), invs = [] }) {
  const sav = Packet.alloc(2);
  sav.p2(PlayerLoading.SAV_MAGIC);
  sav.p2(version);
  sav.p2(x);
  sav.p2(z);
  sav.p1(level);
  for (const b of [0, 10, 18, 26, 33, 36, 42]) sav.p1(b);
  for (let i = 0; i < 5; i++) sav.p1(0);
  sav.p1(0);
  sav.p2(10000);
  sav.p4(50000);
  for (let i = 0; i < 21; i++) {
    sav.p4(i === PlayerStat.HITPOINTS ? 11540 : 0);
    sav.p1(i === PlayerStat.HITPOINTS ? 10 : 1);
  }
  const entries = [...vars.entries()].filter(([, v]) => v !== 0).sort((a, b) => a[0] - b[0]);
  sav.p2(entries.length);
  for (const [id, val] of entries) {
    sav.p2(id);
    sav.pVarInt(val);
  }
  sav.p1(invs.length);
  for (const inv of invs) {
    sav.p2(inv.type);
    sav.p2(inv.capacity);
    for (let slot = 0; slot < inv.capacity; slot++) {
      const item = inv.items.get(slot);
      if (!item) {
        sav.p2(0);
        continue;
      }
      sav.p2(item.id + 1);
      if (item.count >= 255) {
        sav.p1(255);
        sav.p4(item.count);
      } else {
        sav.p1(item.count);
      }
    }
  }
  sav.p1(2); sav.p4(0); sav.p4(0); sav.p2(0); // afk zones
  sav.p1(0); // chat modes
  sav.p8(1700000000000n); // last login
  sav.p4(Packet.getcrc(sav.data, 0, sav.pos));
  return Uint8Array.from(sav.data.subarray(0, sav.pos));
}

// 1. Verify pack/varp.pack alignment preserves 289 Eadgar slots and isolates Bank PIN / random-event origin
assert.equal(VarPlayerType.getId('eadgar_grain'), 337);
assert.equal(VarPlayerType.getId('eadgar_chickens'), 338);
assert.equal(VarPlayerType.getId('bankpin_map_lo'), 736);
assert.equal(VarPlayerType.getId('bankpin_map_hi'), 737);
assert.equal(VarPlayerType.getId('macro_event_origin_coord'), 762);
assert.equal(VarPlayerType.get(59).debugname, null);
assert.equal(VarPlayerType.getId('phoenixgang'), 145);
assert.equal(VarPlayerType.getId('blackarmgang'), 146);

// 2. Shield of Arrav Black Arm complete in 289 (varp 145 = 4, varp 146 = 0)
//    Without migration, 377 would interpret 145=4 as phoenixgang=spoken_baraek (0 QP!).
//    With migration, 146=4 (blackarmgang complete) -> 1 QP, and survives v8 reload!
const blackArm289 = build289Sav({
  vars: new Map([
    [145, 4], // 289 blackarmgang = ^blackarmgang_complete
    [146, 0]
  ])
});
const blackArmLoaded = PlayerLoading.load('arrav_blackarm', new Packet(blackArm289), null);
assert.equal(blackArmLoaded.getVar(VarPlayerType.getId('blackarmgang')), 4);
assert.equal(blackArmLoaded.getVar(VarPlayerType.getId('phoenixgang')), 0);
assert.equal(countQuestPoints(blackArmLoaded), 1, 'Upgraded 289 Black Arm completion must grant 1 QP in 377');

const blackArmReloaded = PlayerLoading.load('arrav_blackarm', new Packet(blackArmLoaded.save()), null);
assert.equal(blackArmReloaded.getVar(VarPlayerType.getId('blackarmgang')), 4, 'v8 reload must not double-swap Black Arm');
assert.equal(blackArmReloaded.getVar(VarPlayerType.getId('phoenixgang')), 0);
assert.equal(countQuestPoints(blackArmReloaded), 1);

// 3. Shield of Arrav Phoenix complete in 289 (varp 145 = 0, varp 146 = 10)
const phoenix289 = build289Sav({
  vars: new Map([
    [145, 0],
    [146, 10] // 289 phoenixgang = ^phoenixgang_complete
  ])
});
const phoenixLoaded = PlayerLoading.load('arrav_phoenix', new Packet(phoenix289), null);
assert.equal(phoenixLoaded.getVar(VarPlayerType.getId('phoenixgang')), 10);
assert.equal(phoenixLoaded.getVar(VarPlayerType.getId('blackarmgang')), 0);
assert.equal(countQuestPoints(phoenixLoaded), 1, 'Upgraded 289 Phoenix completion must grant 1 QP in 377');

const phoenixReloaded = PlayerLoading.load('arrav_phoenix', new Packet(phoenixLoaded.save()), null);
assert.equal(phoenixReloaded.getVar(VarPlayerType.getId('phoenixgang')), 10, 'v8 reload must not double-swap Phoenix');
assert.equal(countQuestPoints(phoenixReloaded), 1);

// 4. Combined 289 save: Waterfall complete + pillars, Eadgar progress, autocast 59, agility courses 264..266, Zanaris coord
const pillars = (1 << 2) | (1 << 7) | (1 << 15);
const combined289 = build289Sav({
  x: 3220, // 289 Zanaris shed (m50_149)
  z: 9592,
  vars: new Map([
    [59, 13], // 289 autocast_spell
    [65, 10], // ^waterfall_complete
    [66, pillars], // 289 pillar_waterfall_quest
    [209, CoordGrid.packCoord(0, 3176, 9497)], // 289 Cosmic Altar macro target
    [264, 6], // 289 gnome_course_progress
    [265, 4], // 289 barbarian_course_progress
    [266, 3], // 289 wilderness_course_progress
    [337, 8], // 289 eadgar_grain
    [338, 3]  // 289 eadgar_chickens
  ])
});
const combined = PlayerLoading.load('combined289', new Packet(combined289), null);
assert.equal(countQuestPoints(combined), 1, 'Waterfall completion grants 1 QP');
assert.equal(combined.getVar(VarPlayerType.getId('waterfall_golrie_and_puzzle')), pillars | 1);
assert.equal(combined.getVar(VarPlayerType.getId('eadgar_grain')), 8);
assert.equal(combined.getVar(VarPlayerType.getId('eadgar_chickens')), 3);
assert.equal(combined.getVar(VarPlayerType.getId('bankpin_map_lo')), 0);
assert.equal(combined.getVar(VarPlayerType.getId('bankpin_map_hi')), 0);
assert.equal(combined.getVar(VarPlayerType.getId('macro_event_origin_coord')), -1);
assert.equal(combined.getVar(59), 0);
assert.equal(combined.getVar(VarPlayerType.getId('gnome_course_progress')), 6);
assert.equal(combined.getVar(VarPlayerType.getId('barbarian_course_progress')), 4);
assert.equal(combined.getVar(VarPlayerType.getId('wilderness_course_progress')), 3);
assert.equal(combined.getVar(VarPlayerType.getId('if4')), 0);
assert.equal(combined.getVar(VarPlayerType.getId('if5')), 0);
assert.equal(combined.getVar(VarPlayerType.getId('if6')), 0);
assert.equal(combined.x, 2452);
assert.equal(combined.z, 4471);
assert.equal(combined.getVar(VarPlayerType.getId('macro_event_target_coord')), CoordGrid.packCoord(0, 2406, 4380));

console.log('PASS content save-upgrade-289: varp alignment, QP verification, coord relocation, and v8 idempotency');
process.exit(0);
