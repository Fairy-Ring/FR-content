#!/usr/bin/env node
/**
 * Run from the sibling engine after a full pack:
 *   node --import tsx ../content/tests/slice3-unknowns/test_n103_n211_slayer_drops.mjs
 * Offline production bytecode/config proof. No server, client, packer or file writes.
 * Family membership is CANDIDATE, not period-verified:
 * https://oldschool.runescape.wiki/w/Ghoul?oldid=15406499
 * https://oldschool.runescape.wiki/w/Slayer_task/Elves?oldid=15357159
 * https://oldschool.runescape.wiki/w/Slayer_task/Trolls?oldid=15418012
 * https://oldschool.runescape.wiki/w/Slayer_task/Shades?oldid=15355228
 * https://oldschool.runescape.wiki/w/Slayer_task/Vampyres?oldid=15373747
 * https://oldschool.runescape.wiki/w/Count_Draynor?oldid=15403555
 * Infernal Mage and Otherworldly being membership follows the assigned task repair.
 * Drop provenance/era adjustments live beside each production table.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CONTENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENGINE = process.env.HARNESS_ENGINE_DIR ?? path.resolve(CONTENT, '../engine');
const PACK = path.join(ENGINE, 'data/pack');
const load = async file => import(pathToFileURL(path.join(ENGINE, file)).href);
const World = (await load('src/engine/World.ts')).default;
const ScriptProvider = (await load('src/engine/script/ScriptProvider.ts')).default;
const ScriptRunner = (await load('src/engine/script/ScriptRunner.ts')).default;
const ScriptState = (await load('src/engine/script/ScriptState.ts')).default;
const { ScriptOpcode } = await load('src/engine/script/ScriptOpcode.ts');
const ServerTriggerType = (await load('src/engine/script/ServerTriggerType.ts')).default;
const Player = (await load('src/engine/entity/Player.ts')).default;
const Npc = (await load('src/engine/entity/Npc.ts')).default;
const { EntityLifeCycle } = await load('src/engine/entity/EntityLifeCycle.ts');
const { NpcStat } = await load('src/engine/entity/NpcStat.ts');
const JavaRandom = (await load('src/util/JavaRandom.ts')).default;
const Environment = (await load('src/util/Environment.ts')).default;
assert.equal(Environment.NODE_PRODUCTION, false, 'run with the ordinary non-production error policy');
assert.equal(Environment.NODE_MEMBERS, true, 'drop and clue fixtures require a members world');
const types = {};
for (const name of ['VarPlayerType', 'VarBitType', 'VarNpcType', 'ParamType', 'ObjType',
    'LocType', 'NpcType', 'InvType', 'CategoryType', 'EnumType', 'StructType', 'SeqType',
    'MesanimType', 'DbTableType', 'DbRowType', 'Component', 'FontType']) {
    types[name] = (await load(`src/cache/config/${name}.ts`)).default;
    types[name].load(PACK);
}
(await load('src/cache/config/DbTableIndex.ts')).default.init();
assert(ScriptProvider.load(PACK) > 0, 'full sibling engine pack required');
const { unzipSync } = createRequire(path.join(ENGINE, 'package.json'))('fflate');
const id = (type, name) => {
    const value = types[type].getId(name);
    assert(value >= 0, `missing packed ${type}: ${name}`);
    return value;
};
const ids = {
    target: id('VarPlayerType', 'slayer_target'), count: id('VarPlayerType', 'slayer_count'),
    attacker: id('VarNpcType', 'npc_aggressive_player'), category: id('ParamType', 'slayer_category')
};
const constants = new Map([...fs.readFileSync(path.join(CONTENT, 'scripts/skill_slayer/configs/slayer.constant'), 'utf8')
    .matchAll(/^\^(slayer_\w+)\s*=\s*(\d+)/gm)].map(([, name, value]) => [name, Number(value)]));
function* sourceFiles(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* sourceFiles(file);
        else if (entry.isFile() && entry.name.endsWith('.rs2')) yield file;
    }
}
// Check the whole production trigger namespace, not just the new files.
const queues = new Map();
for (const file of sourceFiles(path.join(CONTENT, 'scripts'))) {
    const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, key] of text.matchAll(/^\s*\[ai_queue3,([^\]]+)\]/gm)) {
        assert(!queues.has(key), `duplicate ai_queue3,${key}: ${queues.get(key)} and ${file}`);
        queues.set(key, file);
    }
}
const DROP_FILES = ['iron_dragon', 'steel_dragon', 'slayer_dustdevil', 'slayer_turoth',
    'slayer_minor_drops', 'tzhaar_mej', 'tzhaar_hur'];
const sourceObjects = new Set(fs.readFileSync(path.join(CONTENT, 'pack/obj.pack'), 'utf8')
    .split(/\r?\n/).filter(line => /^\d+=/.test(line)).map(line => line.slice(line.indexOf('=') + 1).trim()));
const dropObjects = new Set();
for (const name of DROP_FILES) {
    const text = fs.readFileSync(path.join(CONTENT, `scripts/drop_tables/scripts/${name}.rs2`), 'utf8');
    for (const [, obj] of text.matchAll(/obj_add\(npc_coord, (\w+),|return \((\w+), 1\);/g)) {
        // Seed-return rows are checked separately below, because they use capture 2.
        if (obj) dropObjects.add(obj);
    }
    for (const [, obj] of text.matchAll(/return \((\w+), 1\);/g)) dropObjects.add(obj);
}
for (const name of dropObjects) {
    assert(sourceObjects.has(name), `drop name absent from pack/obj.pack: ${name}`);
    id('ObjType', name);
}

// Decode the actual server spawn archive. A config existing alone is not reachability.
const mapped = new Set();
for (const [name, data] of Object.entries(unzipSync(fs.readFileSync(path.join(PACK, '.cache/maps-server.zip'))))) {
    if (!/^n\d+_\d+$/.test(name)) continue;
    let pos = 0;
    const g1 = () => { assert(pos < data.length, `${name}: truncated NPC map`); return data[pos++]; };
    const g2 = () => (g1() << 8) | g1();
    while (pos < data.length) {
        g2(); // packed tile
        const count = g1();
        for (let i = 0; i < count; i++) mapped.add(g2());
    }
}
assert(mapped.size > 0, 'packed NPC placements required');
const reachable = new Set(mapped);
for (const npcId of reachable) {
    for (const variant of types.NpcType.get(npcId)?.multinpc ?? []) if (variant >= 0) reachable.add(variant);
}
function hasProducer(scriptName, npcName, opcode) {
    const script = ScriptProvider.getByName(scriptName);
    assert(script, `missing dynamic producer ${scriptName}`);
    const npcId = id('NpcType', npcName);
    // Literal type is the penultimate argument to these native instructions.
    assert(script.opcodes.some((op, pc) => op === opcode && pc >= 2 &&
        script.opcodes[pc - 2] === ScriptOpcode.PUSH_CONSTANT_INT && script.intOperands[pc - 2] === npcId),
    `${scriptName} no longer produces ${npcName}`);
    reachable.add(npcId);
}
// Structural dynamic routes: prove mapped origin plus the real packed native producer.
for (const cap of ['slayer_mutated_zygomite_adolescent_cap', 'slayer_mutated_zygomite_adult_capt']) {
    assert(mapped.has(id('NpcType', cap)), `missing mapped fungus ${cap}`);
}
for (const form of ['slayer_mutated_zygomite_adolescent', 'slayer_mutated_zygomite_adult']) {
    hasProducer('[opnpc1,_slayer_zygomite_fungus]', form, ScriptOpcode.NPC_CHANGETYPE_KEEPALL);
}
assert(mapped.has(id('NpcType', 'swamp_wallbeast')), 'wall beast hole must be mapped');
hasProducer('[ai_queue4,swamp_wallbeast]', 'swamp_wallbeast_combat', ScriptOpcode.NPC_CHANGETYPE);
const fishingSpot = id('LocType', 'ominous_fishing_spot_a');
let mappedFishingSpot = false;
for (const file of fs.readdirSync(path.join(CONTENT, 'maps')).filter(name => name.endsWith('.jm2'))) {
    let section = '';
    for (const line of fs.readFileSync(path.join(CONTENT, 'maps', file), 'utf8').split(/\r?\n/)) {
        const heading = /^==== (\w+) ====$/.exec(line);
        if (heading) { section = heading[1]; continue; }
        const row = section === 'LOC' && /^\d+ \d+ \d+: (\d+)(?:\s|$)/.exec(line);
        if (row && Number(row[1]) === fishingSpot) mappedFishingSpot = true;
    }
}
assert(mappedFishingSpot, 'mogre producer requires a mapped ominous fishing spot');
hasProducer('[label,mogre_throw]', 'mudskipper_ogre', ScriptOpcode.NPC_ADD);

const sourceRows = fs.readFileSync(path.join(CONTENT, 'scripts/skill_slayer/configs/slayer_tasks.dbrow'), 'utf8');
const assigned = new Set();
const taskTable = id('DbTableType', 'slayer_master_task');
const taskColumn = types.DbTableType.get(taskTable).columnNames.indexOf('task');
assert(taskColumn >= 0);
for (const [, rowName, body] of sourceRows.matchAll(/^\[([^\]]+)\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm)) {
    const category = /^data=task,\^(slayer_\w+)$/m.exec(body)?.[1];
    if (!category) continue;
    const expected = constants.get(category);
    assert(Number.isInteger(expected), `unresolved task constant ${category}`);
    const row = types.DbRowType.get(id('DbRowType', rowName));
    assert.equal(row.tableId, taskTable, rowName);
    const value = row.getValue(taskColumn, 0);
    assert.equal(Array.isArray(value) ? value[0] : value, expected, `${rowName}: stale packed task`);
    assigned.add(expected);
}
assert.equal(assigned.size, 73, 'all 73 assignable categories must be read from the checked-out rows');
for (const category of assigned) {
    const candidates = [...reachable].map(npcId => types.NpcType.get(npcId)).filter(type =>
        type?.op?.[1]?.toLowerCase() === 'attack' && type.params?.get(ids.category) === category);
    assert(candidates.length > 0, `uncompletable task ${[...constants].find(([, value]) => value === category)?.[0]}`);
    assert(candidates.some(type => ScriptProvider.getByTrigger(ServerTriggerType.AI_QUEUE3, type.id, type.category)),
        `no packed death dispatch for task ${category}`);
}
const REPAIRED = {
  "slayer_elf": [
    "mourning_guard_melee",
    "mourning_guard_melee2",
    "mourning_guard_range",
    "mourning_guard_range2",
    "regicide_darkelf",
    "regicide_darkelf2"
  ],
  "slayer_ghoul": [
    "ghoul"
  ],
  "slayer_infernalmage": [
    "slayer_infernal_mage_1",
    "slayer_infernal_mage_2",
    "slayer_infernal_mage_3",
    "slayer_infernal_mage_4",
    "slayer_infernal_mage_5"
  ],
  "slayer_otherworldlybeing": [
    "otherworldly_being"
  ],
  "slayer_shade": [
    "shade_level1",
    "shade_level2",
    "shade_level3",
    "shade_level4",
    "shade_level5",
    "shadeshadow_level1",
    "shadeshadow_level2",
    "shadeshadow_level3",
    "shadeshadow_level4",
    "shadeshadow_level5",
    "templetrek_shade_1",
    "templetrek_shade_2",
    "templetrek_shade_3"
  ],
  "slayer_troll": [
    "death_troll_commander",
    "death_troll_guard1",
    "death_troll_guard2",
    "death_troll_leuitanant",
    "death_troll_melee1",
    "death_troll_melee2",
    "death_troll_melee3",
    "death_troll_melee4",
    "death_troll_melee5",
    "death_troll_melee6",
    "death_troll_melee7",
    "death_troll_thrower1",
    "death_troll_thrower2",
    "death_troll_thrower3",
    "death_troll_thrower4",
    "death_troll_thrower5",
    "troll_champion",
    "troll_general",
    "troll_general2",
    "troll_general3",
    "troll_melee1",
    "troll_prison_guard1",
    "troll_prison_guard1_awake",
    "troll_prison_guard2",
    "troll_prison_guard2_awake",
    "troll_spectator1",
    "troll_spectator2",
    "troll_spectator3",
    "troll_spectator4",
    "troll_spectator5",
    "troll_spectator6",
    "troll_spectator7",
    "troll_thrower1",
    "troll_thrower2",
    "troll_thrower3",
    "troll_thrower4",
    "troll_thrower5",
    "trollrescue_icetroll_melee1",
    "trollrescue_icetroll_melee2",
    "trollrescue_icetroll_melee3",
    "trollrescue_icetroll_melee4",
    "trollrescue_icetroll_melee5",
    "trollrescue_icetroll_melee6",
    "trollrescue_icetroll_melee7",
    "trollromance_arrg_attackable",
    "trollromance_icetroll_melee1",
    "trollromance_icetroll_melee2",
    "trollromance_icetroll_melee3",
    "trollromance_icetroll_melee4",
    "trollromance_icetroll_melee5",
    "trollromance_icetroll_melee6",
    "trollromance_icetroll_melee7"
  ],
  "slayer_vampire": [
    "blooddiamond_vampirewarrior",
    "burgh_ivan_temple_vampire_juve_1",
    "burgh_ivan_temple_vampire_juve_2",
    "burgh_vampire_juve_1",
    "burgh_vampire_juve_1_attackable",
    "burgh_vampire_juve_2",
    "burgh_vampire_juve_2_attackable",
    "burgh_vampire_juve_3",
    "burgh_vampire_juve_4",
    "burgh_vampire_juve_angry",
    "burgh_vampire_juve_held",
    "burgh_vampire_juvenile_1",
    "burgh_vampire_juvenile_2",
    "burgh_vampire_juvenile_3",
    "burgh_vampire_juvenile_held",
    "templetrek_vampire_1",
    "templetrek_vampire_2",
    "templetrek_vampire_3",
    "vampire_count",
    "vampire_flyer",
    "vampire_juve"
  ]
};
for (const [category, names] of Object.entries(REPAIRED)) {
    for (const name of names) {
        const type = types.NpcType.get(id('NpcType', name));
        assert.equal(type.op?.[1]?.toLowerCase(), 'attack', `${name}: mapping is only for attackable forms`);
        assert.equal(type.params?.get(ids.category), constants.get(category), `${name}: wrong packed task family`);
    }
}
assert.equal(types.NpcType.get(id('NpcType', 'highwayman')).params?.get(ids.category) ?? 0, 0,
    'the existing npc-death negative fixture must remain outside Slayer categories');

const runeShop = types.InvType.get(id('InvType', 'tzhaar_shop_rune'));
const runeNames = ['firerune', 'waterrune', 'airrune', 'earthrune', 'mindrune', 'bodyrune', 'chaosrune', 'deathrune'];
assert.equal(runeShop.stockobj?.length, 8, 'all eight stock rows must be packed in inv.dat');
assert.deepEqual([...runeShop.stockobj], runeNames.map(name => id('ObjType', name)));
assert.deepEqual([...runeShop.stockcount], [5000, 5000, 5000, 5000, 5000, 5000, 250, 250]);
assert.deepEqual([...runeShop.stockrate], [20, 20, 20, 20, 20, 20, 95, 105]);
assert.equal(runeShop.restock, true);

World.currentTick = 10;
let serial = 0;
let killCases = 0;
function kill(name, { category, guaranteed = [], expected = [], rolls } = {}) {
    const type = types.NpcType.get(id('NpcType', name));
    const slot = ++serial;
    const hash = BigInt(100000 + slot);
    const actor = new Player(`s3slay${slot}`, hash, hash);
    actor.slot = slot; actor.pid = slot;
    actor.uid = ((Number(hash & 0x1fffffn) << 11) | slot) >>> 0;
    actor.vars.fill(0); actor.baseLevels.fill(99); actor.levels.fill(99);
    actor.write = () => {}; // Transport sink only: gameplay still runs through the real interpreter.
    const target = category ? constants.get(category) : 0;
    actor.setVar(ids.target, target); actor.setVar(ids.count, 5);
    World.players[slot] = actor;
    World.playerLoop.add(hash, actor);
    const npc = new Npc(0, 3200 + slot * 3, 3200, type.size, type.size,
        EntityLifeCycle.RESPAWN, slot, type.id, type.blockwalk);
    World.addNpc(npc, -1);
    const spawn = ScriptProvider.getByTrigger(ServerTriggerType.AI_SPAWN, type.id, type.category);
    assert(spawn, `${name}: missing spawn`);
    const spawned = ScriptRunner.init(spawn, npc);
    npc.executeScript(spawned);
    assert.equal(spawned.execution, ScriptState.FINISHED, `${name}: spawn script error`);
    npc.lastMovement = -100;
    npc.setVar(ids.attacker, actor.uid);
    npc.heroPoints.addHero(hash, npc.baseLevels[NpcStat.HITPOINTS]);
    const script = ScriptProvider.getByTrigger(ServerTriggerType.AI_QUEUE3, type.id, type.category);
    assert(script, `${name}: missing death dispatch`);
    const state = ScriptRunner.init(script, npc);
    const objects = [];
    const originalAdd = World.addObj;
    const originalRandom = JavaRandom.nextDouble;
    let randomIndex = 0;
    World.addObj = function (obj, receiver, duration) {
        objects.push({ type: obj.type, count: obj.count, receiver });
        return originalAdd.call(this, obj, receiver, duration);
    };
    JavaRandom.nextDouble = () => {
        if (!rolls) return 0.5;
        assert(randomIndex < rolls.length, `${name}: unexpected extra random draw`);
        return rolls[randomIndex++];
    };
    try {
        npc.applyDamage(npc.levels[NpcStat.HITPOINTS], 1);
        npc.executeScript(state);
        for (let tick = 0; state.execution === ScriptState.NPC_SUSPENDED && tick < 20; tick++) {
            actor.processQueues();
            World.currentTick = Math.max(World.currentTick + 1, npc.delayedUntil);
            npc.delayed = false;
            npc.executeScript(state);
        }
        actor.processQueues();
        assert.equal(state.execution, ScriptState.FINISHED,
            `${name}: ${state.script.name} aborted/suspended, operand ${state.intOperand}`);
        assert.equal(npc.isActive, false, `${name}: death did not remove NPC`);
        assert.equal(actor.getVar(ids.count), category ? 4 : 5, `${name}: Slayer kill credit`);
        if (rolls) assert.equal(randomIndex, rolls.length, `${name}: unused forced random draw`);
        for (const [obj, count] of [...guaranteed, ...expected]) {
            const objId = id('ObjType', obj);
            assert.equal(objects.filter(item => item.type === objId).reduce((sum, item) => sum + item.count, 0),
                count, `${name}: ${obj} quantity`);
        }
        assert(objects.every(obj => obj.count > 0 && obj.receiver === hash), `${name}: loot owner/count`);
        killCases++;
    } finally {
        World.addObj = originalAdd;
        JavaRandom.nextDouble = originalRandom;
        World.players[slot] = null;
        actor.unlink();
    }
}
for (const [name, category] of [
    ['ghoul', 'slayer_ghoul'], ['slayer_infernal_mage_1', 'slayer_infernalmage'],
    ['otherworldly_being', 'slayer_otherworldlybeing'], ['regicide_darkelf', 'slayer_elf'],
    ['death_troll_melee1', 'slayer_troll'], ['shade_level1', 'slayer_shade'], ['vampire_juve', 'slayer_vampire']
]) kill(name, { category });
const guarantees = {
    iron_dragon: [['dragon_bones', 1], ['iron_bar', 5]],
    steel_dragon: [['dragon_bones', 1], ['steel_bar', 5]],
    slayer_dustdevil: [['bones', 1]], slayer_turoth_dad: [['bones', 1]],
    slayer_killerwatt: [['ashes', 1]], slayer_killerwatt_ball: [['ashes', 1]],
    swamp_cave_slime: [['swamp_tar', 4]], ics_little_croc: [['bones', 1]]
};
for (const name of ['iron_dragon', 'steel_dragon', 'slayer_dustdevil',
    'slayer_turoth_baby', 'slayer_turoth_child', 'slayer_turoth_dad', 'slayer_turoth_dad2', 'slayer_turoth_dad3', 'slayer_turoth_mum',
    'slayer_harpiebugswarm', 'slayer_killerwatt_ball', 'slayer_killerwatt', 'swamp_cave_bug', 'swamp_cave_slime', 'ics_little_croc',
    ...Array.from({ length: 7 }, (_, i) => `tzhaar_mej${i + 1}`),
    ...Array.from({ length: 6 }, (_, i) => `tzhaar_hur${i + 1}`)]) {
    const type = types.NpcType.get(id('NpcType', name));
    assert.equal(ScriptProvider.getByTrigger(ServerTriggerType.AI_QUEUE3, type.id, type.category)?.name,
        `[ai_queue3,${name}]`, `${name}: must dispatch the new table, not generic death`);
    kill(name, { guaranteed: guarantees[name] ?? [] });
}
// Deterministic RNG fixtures exercise uniques, not a statistical live search.
kill('iron_dragon', { rolls: [0.5, 0, 0.25], guaranteed: guarantees.iron_dragon, expected: [['dragon_platelegs', 1]] });
kill('steel_dragon', { rolls: [0.5, 0, 0.75], guaranteed: guarantees.steel_dragon, expected: [['dragon_plateskirt', 1]] });
kill('slayer_dustdevil', { rolls: [121.5 / 128, 0], guaranteed: guarantees.slayer_dustdevil, expected: [['dragon_chainbody', 1]] });
kill('slayer_turoth_dad', { rolls: [0.5, 0], guaranteed: guarantees.slayer_turoth_dad, expected: [['mystic_robe_bottom_light', 1]] });
kill('slayer_killerwatt', { rolls: [0], guaranteed: guarantees.slayer_killerwatt, expected: [['mystic_fire_staff', 1]] });
kill('tzhaar_mej1', { rolls: [0, 0.75], expected: [['tzhaar_staff', 1]] });
console.log(`PASS N103/N211/N258: 73 reachable task categories, ${killCases} compiled deaths, ${dropObjects.size} object names, eight rune stocks, no duplicate ai_queue3 triggers`);
process.exit(0);
