// N004: compiled native loc-option traversal against the checked-out map pack.
// After a full pack, run from the sibling engine:
//   node --import tsx ../content/tests/slice3-unknowns/test_n004_shortcuts.mjs
// --pack <directory> optionally selects a separately compiled server script pack.
// CANDIDATE levels/XP: Shortcuts oldid=176879 and oldid=2464237; the
// source script cites the individual quest gates and pre-rebalance revisions.
// UNKNOWN failure mechanics deliberately use the approved favourable default.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = process.env.HARNESS_ENGINE_DIR ?? path.resolve(content, '../engine');
const pack = path.resolve(process.env.HARNESS_PACK_DIR ?? path.join(engine, 'data/pack'));
const packArg = process.argv.indexOf('--pack');
assert.ok(packArg === -1 || process.argv[packArg + 1], '--pack requires a directory');
const requestedPack = packArg === -1 ? pack : path.resolve(process.argv[packArg + 1]);
const scriptPack = path.basename(requestedPack) === 'server' ? path.dirname(requestedPack) : requestedPack;
process.chdir(engine);

function scriptFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory() ? scriptFiles(file) : entry.name.endsWith('.rs2') ? [file] : [];
    });
}
const triggers = new Map();
for (const file of scriptFiles(path.join(content, 'scripts'))) {
    const source = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [index, line] of source.split('\n').entries()) {
        const match = /^\s*\[(oploc1|aploc1),\s*([^\]]+)\]/.exec(line.split('//')[0]);
        if (!match) continue;
        const key = `${match[1]},${match[2].trim()}`;
        const locations = triggers.get(key) ?? [];
        locations.push(`${path.relative(content, file)}:${index + 1}`);
        triggers.set(key, locations);
    }
}
assert.deepEqual([...triggers].filter(([, locations]) => locations.length > 1), [], 'duplicate oploc1/aploc1 triggers');

const moduleAt = relative => import(pathToFileURL(path.join(engine, 'src', relative)).href);
const load = async relative => (await moduleAt(relative)).default;
const World = await load('engine/World.ts');
const { NetworkPlayer } = await moduleAt('engine/entity/NetworkPlayer.ts');
const { getExpByLevel } = await moduleAt('engine/entity/Player.ts');
const ClientSocket = await load('server/ClientSocket.ts');
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const ServerTriggerType = await load('engine/script/ServerTriggerType.ts');
const { PlayerStat } = await moduleAt('engine/entity/PlayerStat.ts');
const map = await moduleAt('engine/GameMap.ts');
const { CollisionType } = await moduleAt('engine/routefinder/index.ts');
const OpLoc = await load('network/game/client/model/OpLoc.ts');
const opHandler = new (await load('network/game/client/handler/OpLocHandler.ts'))();
const types = {};
for (const name of ['VarPlayerType', 'VarBitType', 'VarNpcType', 'VarSharedType', 'ParamType', 'ObjType', 'LocType', 'NpcType', 'InvType', 'CategoryType', 'EnumType', 'StructType', 'SeqType', 'SpotanimType', 'MesanimType', 'DbTableType', 'DbRowType', 'HuntType', 'IdkType', 'Component', 'FontType']) {
    types[name] = await load(`cache/config/${name}.ts`);
    types[name].load(pack);
}
assert.ok(ScriptProvider.load(scriptPack) > 0, 'compiled scripts required');
const Environment = await load('util/Environment.ts');
assert.equal(Environment.NODE_MEMBERS, true, 'members-world map required');
assert.equal(Environment.NODE_XPRATE, 1, 'unscaled experience required');
World.currentTick = 100;
World.gameMap.init();
const id = (kind, name) => {
    const value = types[kind].getId(name);
    assert.ok(value >= 0, `missing ${kind} ${name}`);
    return value;
};
const tile = p => [p.level, p.x, p.z];
const point = (level, x, z) => [level, x, z];
const p0 = (x, z) => point(0, x, z);
const cases = [
    { name: 'obstacle_pipe_9293', level: 70, xp: 0, ap: true,
        banks: [p0(2886, 9799), p0(2892, 9799)], locs: [p0(2887, 9799), p0(2890, 9799)], approach: p0(2885, 9799) },
    { name: 'strange_floor', level: 80, xp: 125,
        banks: [p0(2878, 9813), p0(2880, 9813)], locs: [p0(2879, 9813)] },
    { name: 'obstacle_pipe_9295', level: 51, xp: 0, ap: true,
        banks: [p0(3149, 9906), p0(3155, 9906)], locs: [p0(3150, 9906), p0(3153, 9906)], approach: p0(3148, 9906) },
    { name: 'fence_9300', level: 13, xp: 0,
        banks: [p0(3240, 3334), p0(3240, 3335)], locs: [p0(3240, 3335)] },
    { name: 'weathered_wall', level: 58, xp: 0, oneWay: true,
        banks: [point(2, 3671, 9888), point(3, 3670, 9888)], locs: [point(2, 3670, 9888)] },
    { name: 'weathered_wall_9308', level: 58, xp: 0, oneWay: true,
        banks: [point(3, 3670, 9888), point(2, 3671, 9888)], locs: [point(3, 3670, 9888)] },
    ...[3150, 3151, 3152, 3153].map(x => ({ name: 'stepping_stone_9315', level: 31, xp: 30, ap: true,
        banks: [p0(3149, 3363), p0(3154, 3363)], locs: [p0(x, 3363)], approach: p0(3148, 3363), stones: true })),
    { name: 'crevice', level: 62, xp: 0,
        banks: [p0(2730, 10008), p0(2735, 10008)], locs: [p0(2731, 10008), p0(2734, 10008)] },
    ...['log_balance_9322', 'log_balance_9323', 'log_balance_9324'].map((name, index) => ({ name, level: 48, xp: 0, ap: true, log: true,
        banks: [p0(2722, 3592), p0(2722, 3596)], locs: [p0(2722, 3595 - index)], approach: p0(2722, 3591), bridge: 'm42_56' })),
    { name: 'crevice_9325', level: 42, xp: 0,
        banks: [p0(3028, 9806), p0(3035, 9806)], locs: [p0(3029, 9806), p0(3034, 9806)] },
    { name: 'strange_floor_9326', level: 81, xp: 0,
        banks: [p0(2768, 10002), p0(2770, 10002)], locs: [p0(2769, 10002)] },
    { name: 'strange_floor_9326', level: 81, xp: 0,
        banks: [p0(2773, 10003), p0(2775, 10003)], locs: [p0(2774, 10003)] },
    ...['log_balance_9328', 'log_balance_9329', 'log_balance_9330'].map((name, index) => ({ name, level: 33, xp: 40, ap: true, log: true,
        banks: [p0(2598, 3336), p0(2602, 3336)], locs: [p0(2599 + index, 3336)], approach: p0(2597, 3336), bridge: 'm40_52' })),
    { name: 'ornate_railing', level: 65, xp: 0, ap: true, quest: 'priestperil', stage: 'priestperil_complete',
        banks: [p0(3423, 3476), p0(3426, 3478)], locs: [p0(3424, 3476)] },
    { name: 'ornate_railing_9337', level: 65, xp: 0, quest: 'priestperil', stage: 'priestperil_complete',
        banks: [p0(3425, 3483), p0(3425, 3484)], locs: [p0(3425, 3484)] },
    { name: 'jutting_wall_12127', level: 46, xp: 100,
        banks: [p0(2400, 4402), p0(2400, 4404)], locs: [p0(2400, 4403)] },
    { name: 'jutting_wall_12127', level: 66, xp: 100,
        banks: [p0(2408, 4394), p0(2408, 4396)], locs: [p0(2408, 4395)] },
    { name: 'jutting_wall_12127', level: 66, xp: 100,
        banks: [p0(2415, 4401), p0(2415, 4403)], locs: [p0(2415, 4402)] },
    { name: 'burgh_agility_shortcut_fence', level: 25, xp: 0, quest: 'myreque_2_quest', stage: 'myreque2_admitted',
        banks: [p0(3473, 3221), p0(3474, 3221)], locs: [p0(3474, 3221)] }
];
const constants = new Map();
for (const [file, names] of [
    ['scripts/quests/quest_myreque_2/configs/myreque2.constant', ['myreque2_admitted']],
    ['scripts/general/configs/quest.constant', ['priestperil_complete']]
]) {
    const source = fs.readFileSync(path.join(content, file), 'utf8');
    for (const name of names) {
        const match = new RegExp(`^\\^${name}\\s*=\\s*(\\d+)`, 'm').exec(source);
        assert.ok(match, `missing quest constant ${name}`);
        constants.set(name, Number(match[1]));
    }
}
let serial = 0;
let checks = 0;
function check(name, fn) {
    fn();
    checks += 1;
    console.log(`PASS ${name}`);
}
function walkable(position) {
    const [level, x, z] = position;
    assert.ok(map.isZoneAllocated(level, x, z), `unloaded landing ${position}`);
    assert.equal(map.isMapBlocked(x, z, level), false, `blocked landing ${position}`);
    assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) =>
        map.canTravel(level, x, z, dx, dz, 1, 0, CollisionType.NORMAL)), `no walkable escape from ${position}`);
}
function fixture(shortcut, position, agility = shortcut.level) {
    const slot = ++serial;
    const hash = BigInt(slot);
    const p = new NetworkPlayer(`n004_${slot}`, hash, hash, new ClientSocket());
    p.pid = slot;
    p.slot = slot;
    p.uid = ((slot << 11) | slot) >>> 0;
    p.isActive = true;
    p.vars.fill(0);
    p.baseLevels.fill(99);
    p.levels.fill(99);
    p.stats.fill(getExpByLevel(99));
    p.levels[PlayerStat.AGILITY] = agility;
    p.runenergy = 0;
    [p.level, p.x, p.z] = position;
    p.messages = [];
    p.moves = [];
    p.animations = [];
    p.walkAnims = [];
    p.packets = [];
    p.write = packet => p.packets.push(packet);
    p.messageGame = text => p.messages.push(String(text));
    p.wrappedMessageGame = p.messageGame;
    const teleport = p.teleport;
    p.teleport = function (x, z, level) {
        this.moves.push([level, x, z]);
        return teleport.call(this, x, z, level);
    };
    const animate = p.playAnimation;
    p.playAnimation = function (sequence, delay) {
        this.animations.push([sequence, delay]);
        return animate.call(this, sequence, delay);
    };
    const buildApp = p.buildAppearance;
    p.buildAppearance = function (inv) {
        this.walkAnims.push(this.walkanim);
        return buildApp.call(this, inv);
    };
    World.players[slot] = p;
    World.playerLoop.add(hash, p);
    if (shortcut.quest) {
        const varp = types.VarPlayerType.getId(shortcut.quest);
        if (varp >= 0) p.setVar(varp, constants.get(shortcut.stage));
        else p.setVarBit(id('VarBitType', shortcut.quest), constants.get(shortcut.stage));
    }
    return p;
}
function release(p) {
    p.clearInteraction();
    p.activeScript = null;
    p.delayed = false;
    p.isActive = false;
    World.players[p.pid] = null;
    p.unlink();
}
function locFor(shortcut, side) {
    const [level, x, z] = shortcut.locs[Math.min(side, shortcut.locs.length - 1)];
    const loc = World.getLoc(x, z, level, id('LocType', shortcut.name));
    assert.ok(loc, `missing runtime loc ${shortcut.name} at ${[level, x, z]}`);
    return loc;
}
function click(p, loc) {
    p.originX = p.x;
    p.originZ = p.z;
    assert.equal(opHandler.handle(new OpLoc(1, loc.x, loc.z, loc.type), p), true, 'native loc option accepted');
    p.processInteraction();
}
function frame(p) {
    p.resetEntity(false);
    World.currentTick += 1;
    if (p.delayed && World.currentTick >= p.delayedUntil) p.delayed = false;
    if (!p.delayed && p.activeScript?.execution === ScriptState.SUSPENDED) p.executeScript(p.activeScript, true, true);
    p.processQueues();
    p.processEngineQueue();
    p.processInteraction();
    assert.notEqual(p.activeScript?.execution, ScriptState.ABORTED, 'shortcut script aborted');
}
function settle(p) {
    for (let tick = 0; tick < 80; tick += 1) {
        if (!p.activeScript && !p.delayed && !p.target && [...p.weakQueue.all()].length === 0) return;
        frame(p);
    }
    assert.fail(`shortcut did not settle at ${tile(p)}: ${p.activeScript?.script.name}`);
}
for (const shortcut of cases) {
    const label = `${shortcut.name}@${shortcut.locs[0].join(',')}`;
    check(`${label}: real loc, compiled trigger and walkable banks`, () => {
        for (const bank of shortcut.banks) walkable(bank);
        for (const side of shortcut.oneWay ? [0] : [0, 1]) {
            const loc = locFor(shortcut, side);
            const type = types.LocType.get(loc.type);
            const trigger = shortcut.ap ? ServerTriggerType.APLOC1 : ServerTriggerType.OPLOC1;
            const script = ScriptProvider.getByTrigger(trigger, type.id, type.category);
            assert.ok(script, `missing compiled trigger for ${label}`);
            assert.equal(script.name, `[${shortcut.ap ? 'aploc1' : 'oploc1'},${shortcut.name}]`);
            assert.ok(type.op[0], 'real cached first option');
        }
        if (shortcut.bridge) {
            const source = fs.readFileSync(path.join(content, 'maps', `${shortcut.bridge}.jm2`), 'utf8');
            for (const [, x, z] of shortcut.locs) {
                const match = new RegExp(`^1 ${x & 63} ${z & 63}:.*?\\bf(\\d+)\\b`, 'm').exec(source);
                assert.ok(match, 'raw level-one tile has explicit bridge flags');
                assert.equal(Number(match[1]) & 2, 2, 'LINK_BELOW moves raw level 1 to runtime level 0');
                assert.equal(World.getLoc(x, z, 1, id('LocType', shortcut.name)), null, 'no runtime plane-one duplicate');
            }
        }
    });
    for (const side of shortcut.oneWay ? [0] : [0, 1]) {
        check(`${label} side ${side}: current Agility below requirement refuses without motion or XP`, () => {
            const p = fixture(shortcut, shortcut.banks[side], shortcut.level - 1);
            const before = p.stats[PlayerStat.AGILITY];
            try {
                click(p, locFor(shortcut, side));
                settle(p);
                assert.deepEqual(tile(p), shortcut.banks[side]);
                assert.equal(p.stats[PlayerStat.AGILITY], before);
                assert.deepEqual(p.moves, []);
                assert.deepEqual(p.animations, []);
                assert.ok(p.messages.some(text => text.includes(`Agility level of ${shortcut.level}`)), p.messages.join('\n'));
            } finally { release(p); }
        });
        check(`${label} side ${side}: exact required current level traverses and awards ${shortcut.xp / 10} XP`, () => {
            const p = fixture(shortcut, shortcut.banks[side]);
            const before = p.stats[PlayerStat.AGILITY];
            const health = p.levels[PlayerStat.HITPOINTS];
            try {
                click(p, locFor(shortcut, side));
                settle(p);
                assert.deepEqual(tile(p), shortcut.banks[1 - side]);
                walkable(tile(p));
                assert.equal(p.stats[PlayerStat.AGILITY] - before, shortcut.xp);
                assert.equal(p.levels[PlayerStat.HITPOINTS], health, 'UNKNOWN favourable default does not invent damage');
                if (shortcut.log) {
                    const logWalk = id('SeqType', 'human_walk_logbalance');
                    assert.ok(p.walkAnims.includes(logWalk), 'log balance sets human_walk_logbalance BAS');
                    assert.notEqual(p.walkanim, logWalk, 'log balance restores normal BAS after crossing');
                } else {
                    assert.ok(p.animations.length > 0, 'production movement animation');
                }
                assert.deepEqual(p.moves.at(-1), shortcut.banks[1 - side]);
                if (shortcut.stones) {
                    assert.deepEqual(p.moves, (side === 0 ? [3150, 3151, 3152, 3153, 3154] : [3153, 3152, 3151, 3150, 3149]).map(x => p0(x, 3363)), 'all four original stones are crossed in order');
                }
            } finally { release(p); }
        });
        if (shortcut.quest) check(`${label} side ${side}: quest gate refuses immediately before admission/completion`, () => {
            const p = fixture(shortcut, shortcut.banks[side]);
            const before = p.stats[PlayerStat.AGILITY];
            const varp = types.VarPlayerType.getId(shortcut.quest);
            if (varp >= 0) p.setVar(varp, constants.get(shortcut.stage) - 1);
            else p.setVarBit(id('VarBitType', shortcut.quest), constants.get(shortcut.stage) - 1);
            try {
                click(p, locFor(shortcut, side));
                settle(p);
                assert.deepEqual(tile(p), shortcut.banks[side]);
                assert.equal(p.stats[PlayerStat.AGILITY], before);
                assert.deepEqual(p.moves, []);
                assert.ok(p.messages.length > 0, 'quest refusal message');
            } finally { release(p); }
        });
    }
    if (shortcut.approach) check(`${label}: native approach reaches its bank before crossing`, () => {
        const p = fixture(shortcut, shortcut.approach);
        const before = p.stats[PlayerStat.AGILITY];
        try {
            click(p, locFor(shortcut, 0));
            settle(p);
            assert.deepEqual(tile(p), shortcut.banks[1]);
            assert.equal(p.stats[PlayerStat.AGILITY] - before, shortcut.xp);
            walkable(tile(p));
        } finally { release(p); }
    });
}
console.log(`N004 shortcuts: ${checks}/${checks} passed; all placements and both crossing directions covered.`);
process.exit(0);
