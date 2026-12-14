/** Wave 2B traversal & interactive locs regression suite (revision 377).
 *  Dispatches real OpLoc packets (OpLocHandler + OpLoc) against the built pack & loaded GameMap.
 *
 *  Run from the sibling built engine:
 *    NODE_MEMBERS=true NODE_XPRATE=1 node --import tsx ../content/tests/wave2-locs/test_wave2_locs.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = path.resolve(content, '../engine');
process.chdir(engine);

const load = async rel => (await import(pathToFileURL(path.join(engine, 'src', rel)).href)).default;
const World = await load('engine/World.ts');
const Player = await load('engine/entity/Player.ts');
const { getExpByLevel } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/Player.ts')).href);
const { PlayerStat } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/PlayerStat.ts')).href);
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const OpLocHandler = await load('network/game/client/handler/OpLocHandler.ts');
const OpLoc = await load('network/game/client/model/OpLoc.ts');
const ResumePauseButtonHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const MessageGame = await load('network/game/server/model/MessageGame.ts');
const map = await import(pathToFileURL(path.join(engine, 'src/engine/GameMap.ts')).href);

const cfg = {};
for (const name of [
    'VarPlayerType', 'VarBitType', 'VarNpcType', 'VarSharedType', 'ParamType', 'NpcType', 'LocType',
    'SeqType', 'SpotanimType', 'InvType', 'ObjType', 'FontType', 'Component', 'DbRowType',
    'DbTableType', 'EnumType', 'CategoryType', 'StructType', 'MesanimType',
]) {
    cfg[name] = await load(`cache/config/${name}.ts`);
    cfg[name].load('data/pack');
}
(await load('cache/config/DbTableIndex.ts')).init();
assert(ScriptProvider.load('data/pack') > 0, 'packed scripts must load');
World.currentTick = 200;
World.gameMap.init();

const { LocType, SeqType, ObjType, InvType, Component } = cfg;
const INV = InvType.getId('inv');
const SEQ_CLIMB_UP = SeqType.getId('human_reachforladder');
const SEQ_CLIMB_DOWN = SeqType.getId('human_pickupfloor');
const SEQ_OPEN_CHEST = SeqType.getId('human_openchest');
const SEQ_CLOSE_CHEST = SeqType.getId('human_closechest');
const SEQ_PICKLOCK_CAGE = SeqType.getId('human_picklock_cagedoor');
assert(SEQ_CLIMB_UP > 0 && SEQ_CLIMB_DOWN > 0 && SEQ_OPEN_CHEST > 0 && SEQ_CLOSE_CHEST > 0 && SEQ_PICKLOCK_CAGE > 0, 'expected 377 SeqTypes exist');

// Parse all .jm2 map floors and static loc placements for ground-truth walkability & inventory checks.
const locPack = new Map(
    readFileSync(path.join(content, 'pack/loc.pack'), 'utf8')
        .trim()
        .split('\n')
        .map(line => {
            const i = line.indexOf('=');
            return [Number(line.slice(0, i)), line.slice(i + 1)];
        })
);
const floors = new Set();
const placementsByName = new Map();
for (const name of readdirSync(path.join(content, 'maps')).filter(n => /^m\d+_\d+\.jm2$/.test(n)).sort()) {
    const [, mx, mz] = /^m(\d+)_(\d+)\.jm2$/.exec(name).map(Number);
    let section = '';
    for (const line of readFileSync(path.join(content, 'maps', name), 'utf8').split('\n')) {
        if (line.startsWith('====')) {
            section = line.split(' ')[1];
            continue;
        }
        const m = /^([0-3]) (\d+) (\d+): (.*)$/.exec(line);
        if (!m) continue;
        const level = Number(m[1]);
        const x = mx * 64 + Number(m[2]);
        const z = mz * 64 + Number(m[3]);
        if (section === 'MAP' && /(?:^| )(?:u\d+|o-?\d+)(?:[; ]|$)/.test(m[4])) {
            floors.add(`${level},${x},${z}`);
        } else if (section === 'LOC') {
            const [id, shape = 10, angle = 0] = m[4].split(' ').map(Number);
            const lname = locPack.get(id);
            if (!placementsByName.has(lname)) placementsByName.set(lname, []);
            placementsByName.get(lname).push({ name: lname, id, level, x, z, shape, angle });
        }
    }
}

function isWalkable(level, x, z) {
    return !map.isMapBlocked(x, z, level) && floors.has(`${level},${x},${z}`);
}

function findApproach(loc, allowNoForce = false) {
    const type = LocType.get(loc.type);
    const found = [];
    for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
            const x = loc.x + dx;
            const z = loc.z + dz;
            if (!isWalkable(loc.level, x, z)) continue;
            const reached = map.reachedLoc(
                loc.level, x, z, loc.x, loc.z,
                type.width, type.length, 1, loc.angle, loc.shape,
                allowNoForce ? 0 : type.forceapproach
            );
            if (reached) found.push([loc.level, x, z]);
        }
    }
    found.sort((a, b) => (Math.abs(a[1] - loc.x) + Math.abs(a[2] - loc.z)) - (Math.abs(b[1] - loc.x) + Math.abs(b[2] - loc.z)));
    assert(found.length > 0, `no walkable approach for ${type.debugname} at (${loc.level},${loc.x},${loc.z})`);
    return found[0];
}

const opLocHandler = new OpLocHandler();
const pauseHandler = new ResumePauseButtonHandler();
let nextSlot = 1;

function makePlayer(level, x, z, agility = 99) {
    const slot = nextSlot++;
    const hash = BigInt(9000 + slot);
    const p = new Player(`w2p${slot}`, hash, hash);
    p.slot = slot;
    p.pid = slot;
    p.uid = ((Number(hash & 0x1fffffn) << 11) | slot) >>> 0;
    p.isActive = true;
    p.level = level;
    p.x = x;
    p.z = z;
    p.originX = x;
    p.originZ = z;
    p.vars.fill(0);
    p.baseLevels.fill(75);
    p.levels.fill(75);
    p.stats.fill(getExpByLevel(75));
    p.baseLevels[PlayerStat.AGILITY] = agility;
    p.levels[PlayerStat.AGILITY] = agility;
    p.stats[PlayerStat.AGILITY] = getExpByLevel(agility);
    p._messages = [];
    p._anims = [];
    p.write = msg => {
        if (msg instanceof MessageGame) p._messages.push(msg.msg);
    };
    const origAnim = p.playAnimation.bind(p);
    p.playAnimation = (anim, delay) => {
        if (anim !== -1) p._anims.push(anim);
        origAnim(anim, delay);
    };
    p.messageGame = text => p._messages.push(text);
    return p;
}

function dispatchOpLoc(p, loc, op = 1, { choices = [], maxTicks = 12 } = {}) {
    p.originX = p.x;
    p.originZ = p.z;
    p._messages.length = 0;
    p._anims.length = 0;
    const accepted = opLocHandler.handle(new OpLoc(op, loc.x, loc.z, loc.type), p);
    assert.equal(accepted, true, `OpLoc(${op}) rejected for ${LocType.get(loc.type).debugname} at (${loc.level},${loc.x},${loc.z}) from (${p.level},${p.x},${p.z})`);

    let choiceIdx = 0;
    for (let t = 0; t < maxTicks; t++) {
        World.currentTick++;
        if (p.delayed && World.currentTick >= p.delayedUntil) {
            p.delayed = false;
        }
        if (p.activeScript) {
            const state = p.activeScript;
            if (state.execution === ScriptState.PAUSEBUTTON && choiceIdx < choices.length) {
                const choice = choices[choiceIdx++];
                const com = Component.getId(`multi2:com_${choice}`);
                assert(p.resumeButtons.includes(com), `choice ${choice} not in resumeButtons`);
                p.lastCom = com;
                pauseHandler.handle(new ResumePauseButton(com), p);
            }
            if (!p.delayed && state.execution !== ScriptState.FINISHED && state.execution !== ScriptState.ABORTED) {
                const res = p.runScript(state, true, true);
                if (res === ScriptState.FINISHED) {
                    p.activeScript = null;
                } else if (res === ScriptState.ABORTED) {
                    assert.fail(`Script aborted on ${LocType.get(loc.type).debugname} op${op}`);
                }
            }
        }
        if (p.target && !p.activeScript && !p.delayed) {
            p.processInteraction();
        }
        if (!p.target && !p.activeScript && !p.delayed) break;
    }
    if (p.activeScript) {
        assert.notEqual(p.activeScript.execution, ScriptState.ABORTED, `Script aborted on ${LocType.get(loc.type).debugname} op${op}`);
    }
    return {
        pos: [p.level, p.x, p.z],
        messages: [...p._messages],
        anims: [...p._anims],
    };
}

function getRuntimeLoc(name, level, x, z) {
    const id = LocType.getId(name);
    assert(id !== -1, `LocType exists: ${name}`);
    const loc = World.getLoc(x, z, level, id);
    assert(loc, `World.getLoc missing ${name} at (${level},${x},${z})`);
    return loc;
}

function testRoundTripPair(bottomName, topName, upLevelDelta, expectedPairs, { allowNoForceBottom = false } = {}) {
    const bottoms = placementsByName.get(bottomName) || [];
    const tested = [];
    for (const b of bottoms) {
        const bLoc = World.getLoc(b.x, b.z, b.level, b.id);
        if (!bLoc) continue;
        // Skip unreachable decorative middle shafts (e.g. watchtower L1)
        const bType = LocType.get(b.id);
        let hasApp = false;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                if (isWalkable(b.level, b.x + dx, b.z + dz) && map.reachedLoc(b.level, b.x + dx, b.z + dz, b.x, b.z, bType.width, bType.length, 1, b.angle, b.shape, allowNoForceBottom ? 0 : bType.forceapproach)) {
                    hasApp = true;
                }
            }
        }
        if (!hasApp) continue;

        const start = findApproach(bLoc, allowNoForceBottom);
        const p = makePlayer(start[0], start[1], start[2]);
        const up = dispatchOpLoc(p, bLoc, 1);
        assert.equal(up.pos[0], b.level + upLevelDelta, `${bottomName}@(${b.level},${b.x},${b.z}) should climb to L${b.level + upLevelDelta}, got ${up.pos}`);
        assert(isWalkable(...up.pos), `${bottomName} landing ${up.pos} must be walkable with floor`);
        assert(up.anims.includes(SEQ_CLIMB_UP), `${bottomName} must play human_reachforladder (${SEQ_CLIMB_UP}), got ${up.anims}`);

        const topLoc = getRuntimeLoc(topName, b.level + upLevelDelta, b.x, b.z);
        const down = dispatchOpLoc(p, topLoc, 1);
        assert.equal(down.pos[0], b.level, `${topName}@(${topLoc.level},${topLoc.x},${topLoc.z}) should climb down to L${b.level}, got ${down.pos}`);
        assert(isWalkable(...down.pos), `${topName} landing ${down.pos} must be walkable with floor`);
        assert(down.anims.includes(SEQ_CLIMB_DOWN), `${topName} must play human_pickupfloor (${SEQ_CLIMB_DOWN}), got ${down.anims}`);
        tested.push(b);
    }
    assert.equal(tested.length, expectedPairs, `${bottomName}<->${topName}: expected ${expectedPairs} tested pairs, got ${tested.length}`);
}

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log(`PASS ${name}`);
}

// 1. Ladders, Ship Ladders & Ropes
test('Ape Atoll + Mos Le Harmless mm_bamboo_ladder <-> top (20 pairs)', () => {
    testRoundTripPair('mm_bamboo_ladder', 'mm_bamboo_ladder_top', 1, 20);
});

test('Ape Atoll mm_bamboo_ladder_reverse <-> top_reverse (3 pairs)', () => {
    testRoundTripPair('mm_bamboo_ladder_reverse', 'mm_bamboo_ladder_top_reverse', 1, 3);
});

test('Ape Atoll watchtower east & west ladders (L0 <-> L2)', () => {
    testRoundTripPair('mm_bamboo_ladder_watchtower_east', 'mm_bamboo_ladder_top_watchtower_east', 2, 1);
    testRoundTripPair('mm_bamboo_ladder_watchtower_west', 'mm_bamboo_ladder_top_watchtower_west', 2, 1);
});

test('Ape Atoll bridge ladder (L0 <-> L2)', () => {
    testRoundTripPair('mm_bridge_ladder', 'mm_bridge_ladder_top', 2, 1);
});

test('Ape Atoll dungeon entrance <-> exit ladder', () => {
    const ent = getRuntimeLoc('mm_bamboo_ladder_dungeon_entrance', 0, 2763, 2703);
    const start = findApproach(ent);
    const p = makePlayer(...start);
    const down = dispatchOpLoc(p, ent, 1);
    assert.deepEqual(down.pos, [0, 2764, 9103]);
    assert(isWalkable(...down.pos), 'Ape Atoll dungeon landing walkable');
    assert(down.anims.includes(SEQ_CLIMB_DOWN), 'dungeon entrance plays climb-down anim');

    const exit = getRuntimeLoc('mm_bamboo_ladder_dungeon_exit', 0, 2763, 9103);
    const up = dispatchOpLoc(p, exit, 1);
    assert.deepEqual(up.pos, [0, 2764, 2703]);
    assert(isWalkable(...up.pos), 'Ape Atoll surface return walkable');
    assert(up.anims.includes(SEQ_CLIMB_UP), 'dungeon exit plays climb-up anim');
});

test('Cabin Fever & Ghosts Ahoy angled ship ladders (8 + 2 pairs)', () => {
    testRoundTripPair('fever_shipladder_angled', 'fever_shipladder_top_angled', 1, 8);
    testRoundTripPair('ahoy_ghostshipladder_angled', 'ahoy_ghostshipladder_top_angled', 1, 2);
});

test('Lletya elf_village_ladder / mid (op1/op2/op3) / top', () => {
    // 3 two-story buildings (L0 <-> L1)
    for (const [x, z] of [[2335, 3160], [2335, 3183], [2352, 3180]]) {
        const bot = getRuntimeLoc('elf_village_ladder', 0, x, z);
        const p = makePlayer(...findApproach(bot));
        const up = dispatchOpLoc(p, bot, 1);
        assert.equal(up.pos[0], 1);
        assert(isWalkable(...up.pos));
        assert(up.anims.includes(SEQ_CLIMB_UP));
        const top = getRuntimeLoc('elf_village_ladder_top', 1, x, z);
        const dn = dispatchOpLoc(p, top, 1);
        assert.equal(dn.pos[0], 0);
        assert(isWalkable(...dn.pos));
        assert(dn.anims.includes(SEQ_CLIMB_DOWN));
    }
    // 2 three-story towers (L0 <-> L1 mid <-> L2 top)
    for (const [x, z] of [[2328, 3168], [2328, 3175]]) {
        const bot = getRuntimeLoc('elf_village_ladder', 0, x, z);
        const mid = getRuntimeLoc('elf_village_ladder_mid', 1, x, z);
        const top = getRuntimeLoc('elf_village_ladder_top', 2, x, z);
        const p = makePlayer(...findApproach(bot));

        const up1 = dispatchOpLoc(p, bot, 1);
        assert.equal(up1.pos[0], 1);
        assert(isWalkable(...up1.pos));

        // op2 Climb-up -> L2
        const up2 = dispatchOpLoc(p, mid, 2);
        assert.equal(up2.pos[0], 2);
        assert(isWalkable(...up2.pos));
        assert(up2.anims.includes(SEQ_CLIMB_UP));

        // top op1 Climb-down -> L1
        const dn1 = dispatchOpLoc(p, top, 1);
        assert.equal(dn1.pos[0], 1);
        assert(isWalkable(...dn1.pos));
        assert(dn1.anims.includes(SEQ_CLIMB_DOWN));

        // op3 Climb-down -> L0
        const dn0 = dispatchOpLoc(p, mid, 3);
        assert.equal(dn0.pos[0], 0);
        assert(isWalkable(...dn0.pos));
        assert(dn0.anims.includes(SEQ_CLIMB_DOWN));

        // op1 menu choices (1 = Up, 2 = Down)
        dispatchOpLoc(p, bot, 1);
        const menuUp = dispatchOpLoc(p, mid, 1, { choices: [1] });
        assert.equal(menuUp.pos[0], 2);
        assert(isWalkable(...menuUp.pos));
        assert(menuUp.anims.includes(SEQ_CLIMB_UP));

        dispatchOpLoc(p, top, 1);
        const menuDown = dispatchOpLoc(p, mid, 1, { choices: [2] });
        assert.equal(menuDown.pos[0], 0);
        assert(isWalkable(...menuDown.pos));
    }
});

test('Burgh de Rott burgh_ladder_hatch_up <-> burgh_floorboard_hatch (2 pairs)', () => {
    testRoundTripPair('burgh_ladder_hatch_up', 'burgh_floorboard_hatch', 1, 2);
});

test('Standalone ladders & ropes (boardgames, Diango workshop, Phasmatys brewery, Skullball, Waterbirth exit, Evil Chicken rope)', () => {
    testRoundTripPair('boardgames_ladderup', 'boardgames_ladderdown', 1, 2, { allowNoForceBottom: true });
    testRoundTripPair('ladder_10707', 'ladder_10708', 1, 2);

    const oneWays = [
        ['trapdoor_steps', 1, 2004, 4426, [0, 3082, 3249]],
        ['phasmatys_brewery_ladder', 0, 3682, 9962, [0, 3681, 3497]],
        ['ladder_5130', 0, 3549, 9864, [0, 3543, 3463]],
        ['dagexp_exit_ladder', 3, 1975, 4408, [0, 2523, 3739]],
        ['chickenquest_chamber_exit', 0, 2441, 4381, [0, 2452, 4477]],
    ];
    for (const [name, l, x, z, expected] of oneWays) {
        const loc = getRuntimeLoc(name, l, x, z);
        const p = makePlayer(...findApproach(loc));
        const res = dispatchOpLoc(p, loc, 1);
        assert.deepEqual(res.pos, expected, `${name} should land at ${expected}, got ${res.pos}`);
        assert(isWalkable(...res.pos), `${name} landing ${res.pos} must be walkable`);
        assert(res.anims.includes(SEQ_CLIMB_UP), `${name} must play climb-up anim`);
    }
});

// 2. Slayer Tower Spikey Chains (61 & 71 Agility)
test('Slayer Tower spikey chains enforce 61 & 71 Agility both up and down', () => {
    const chain61Up = getRuntimeLoc('spikey_chain', 0, 3422, 3550);
    const chain61Dn = getRuntimeLoc('spikey_chain_9320', 1, 3422, 3550);
    const chain71Up = getRuntimeLoc('spikey_chain', 1, 3447, 3576);
    const chain71Dn = getRuntimeLoc('spikey_chain_9320', 2, 3447, 3576);

    // Fail at 60 up & down
    const p60 = makePlayer(0, 3422, 3549, 60);
    const f60Up = dispatchOpLoc(p60, chain61Up, 1);
    assert.deepEqual(f60Up.pos, [0, 3422, 3549]);
    assert(f60Up.messages.some(m => m.includes('61')), `expected 61 agility refusal: ${f60Up.messages}`);
    assert.equal(f60Up.anims.length, 0);

    const p60Top = makePlayer(1, 3422, 3549, 60);
    const f60Dn = dispatchOpLoc(p60Top, chain61Dn, 1);
    assert.deepEqual(f60Dn.pos, [1, 3422, 3549]);
    assert(f60Dn.messages.some(m => m.includes('61')));

    // Succeed at 61 up & down
    const p61 = makePlayer(0, 3422, 3549, 61);
    const s61Up = dispatchOpLoc(p61, chain61Up, 1);
    assert.deepEqual(s61Up.pos, [1, 3422, 3549]);
    assert(isWalkable(...s61Up.pos));
    assert(s61Up.anims.includes(SEQ_CLIMB_UP));
    const s61Dn = dispatchOpLoc(p61, chain61Dn, 1);
    assert.deepEqual(s61Dn.pos, [0, 3422, 3549]);
    assert(isWalkable(...s61Dn.pos));
    assert(s61Dn.anims.includes(SEQ_CLIMB_DOWN));

    // Fail at 70 up & down
    const p70 = makePlayer(1, 3447, 3575, 70);
    const f70Up = dispatchOpLoc(p70, chain71Up, 1);
    assert.deepEqual(f70Up.pos, [1, 3447, 3575]);
    assert(f70Up.messages.some(m => m.includes('71')));

    const p70Top = makePlayer(2, 3447, 3575, 70);
    const f70Dn = dispatchOpLoc(p70Top, chain71Dn, 1);
    assert.deepEqual(f70Dn.pos, [2, 3447, 3575]);
    assert(f70Dn.messages.some(m => m.includes('71')));

    // Succeed at 71 up & down
    const p71 = makePlayer(1, 3447, 3575, 71);
    const s71Up = dispatchOpLoc(p71, chain71Up, 1);
    assert.deepEqual(s71Up.pos, [2, 3447, 3575]);
    assert(isWalkable(...s71Up.pos));
    assert(s71Up.anims.includes(SEQ_CLIMB_UP));
    const s71Dn = dispatchOpLoc(p71, chain71Dn, 1);
    assert.deepEqual(s71Dn.pos, [1, 3447, 3575]);
    assert(isWalkable(...s71Dn.pos));
    assert(s71Dn.anims.includes(SEQ_CLIMB_DOWN));
});

// 3a. Hardwood Grove doors (Quick-Pay 100 & Open)
test('tbwcu_bamboo_door_l/r Quick-Pay(100) consumes 100 sticks & refuses <100', () => {
    const sticksId = ObjType.getId('village_trade_sticks');
    const doorL = getRuntimeLoc('tbwcu_bamboo_door_l', 0, 2817, 3083);

    // Refuse with 99 sticks
    const poor = makePlayer(0, 2816, 3083);
    poor.invAdd(INV, sticksId, 99);
    const ref = dispatchOpLoc(poor, doorL, 2);
    assert.deepEqual(ref.pos, [0, 2816, 3083]);
    assert.equal(poor.invTotal(INV, sticksId), 99);
    assert(ref.messages.some(m => m.includes('100 trading sticks')));

    // Succeed with 150 sticks on left door
    const rich = makePlayer(0, 2816, 3083);
    rich.invAdd(INV, sticksId, 150);
    const enter = dispatchOpLoc(rich, doorL, 2);
    assert.deepEqual(enter.pos, [0, 2817, 3083]);
    assert(isWalkable(...enter.pos));
    assert.equal(rich.invTotal(INV, sticksId), 50);

    // Advance 5 ticks so temporary inviswall reverts back to tbwcu_bamboo_door_l/r
    for (let i = 0; i < 5; i++) {
        World.currentTick++;
        for (const ev of World.locObjTracker.all()) {
            if (ev.check()) ev.entity.turn();
        }
    }

    // Free exit from inside via right door
    const doorR = getRuntimeLoc('tbwcu_bamboo_door_r', 0, 2817, 3084);
    rich.x = 2817; rich.z = 3084;
    const exit = dispatchOpLoc(rich, doorR, 1);
    assert.deepEqual(exit.pos, [0, 2816, 3084]);
    assert(isWalkable(...exit.pos));
    assert.equal(rich.invTotal(INV, sticksId), 50, 'exiting grove is free');
});

// 3b. Ship Gangplanks
test('Pest Control & Arhein ship gangplanks board & disembark cleanly', () => {
    // Port Sarim <-> Void ship
    const sarimOn = getRuntimeLoc('pest_ship_sarim_on', 0, 3041, 3201);
    const sarimOff = getRuntimeLoc('pest_ship_sarim_off', 1, 3041, 3200);
    const p1 = makePlayer(0, 3041, 3202);
    const b1 = dispatchOpLoc(p1, sarimOn, 1);
    assert.deepEqual(b1.pos, [1, 3041, 3199]);
    assert(isWalkable(...b1.pos));
    const d1 = dispatchOpLoc(p1, sarimOff, 1);
    assert.deepEqual(d1.pos, [0, 3041, 3202]);
    assert(isWalkable(...d1.pos));

    // Void Outpost <-> Void ship
    const islOn = getRuntimeLoc('pest_ship_island_on', 0, 2660, 2676);
    const islOff = getRuntimeLoc('pest_ship_island_off', 1, 2661, 2676);
    const p2 = makePlayer(0, 2659, 2676);
    const b2 = dispatchOpLoc(p2, islOn, 1);
    assert.deepEqual(b2.pos, [1, 2662, 2676]);
    assert(isWalkable(...b2.pos));
    const d2 = dispatchOpLoc(p2, islOff, 1);
    assert.deepEqual(d2.pos, [0, 2659, 2676]);
    assert(isWalkable(...d2.pos));

    // Arhein ship disembark
    const arhOff = getRuntimeLoc('arhein_ship_off', 1, 2807, 3421);
    const p3 = makePlayer(1, 2808, 3421);
    const d3 = dispatchOpLoc(p3, arhOff, 1);
    assert.deepEqual(d3.pos, [0, 2804, 3421]);
    assert(isWalkable(...d3.pos));
});

// 3c. Prospect Rocks
test('Prospect rocks (tog_blue_stone_rocks1/2/3 & swamp_rock1)', () => {
    for (const [name, expectedMsg] of [
        ['tog_blue_stone_rocks1', 'This rock contains magic stone.'],
        ['tog_blue_stone_rocks2', 'This rock contains magic stone.'],
        ['tog_blue_stone_rocks3', 'This rock contains magic stone.'],
        ['swamp_rock1', 'There is no ore in this rock.'],
    ]) {
        const recs = placementsByName.get(name) || [];
        let picked = null;
        let app = null;
        for (const r of recs) {
            const loc = World.getLoc(r.x, r.z, r.level, r.id);
            if (!loc) continue;
            const type = LocType.get(loc.type);
            for (let dx = -1; dx <= 1 && !app; dx++) {
                for (let dz = -1; dz <= 1 && !app; dz++) {
                    if (isWalkable(loc.level, loc.x + dx, loc.z + dz) && map.reachedLoc(loc.level, loc.x + dx, loc.z + dz, loc.x, loc.z, type.width, type.length, 1, loc.angle, loc.shape, type.forceapproach)) {
                        picked = loc;
                        app = [loc.level, loc.x + dx, loc.z + dz];
                    }
                }
            }
            if (picked) break;
        }
        assert(picked && app, `reachable placement exists for ${name}`);
        const p = makePlayer(...app);
        const res = dispatchOpLoc(p, picked, 2);
        assert(res.messages.includes('You examine the rock for ores...'), `${name} should start prospecting`);
        assert(res.messages.includes(expectedMsg), `${name} expected "${expectedMsg}", got ${res.messages}`);
    }
});

// 3d. Trees (pest_tree, pest_tree2, wom_tree)
test('Pest Control trees chop via standard woodcutting & wom_tree handles op1/op2', () => {
    const axeId = ObjType.getId('bronze_axe');
    for (const [name, x, z] of [['pest_tree', 2637, 2609], ['pest_tree2', 2635, 2611]]) {
        const loc = getRuntimeLoc(name, 0, x, z);
        const p = makePlayer(...findApproach(loc));
        p.invAdd(INV, axeId, 1);
        const res = dispatchOpLoc(p, loc, 1, { maxTicks: 6 });
        assert(res.messages.some(m => m.includes('You swing your axe at the tree.')), `${name} should swing axe, got ${res.messages}`);
    }

    const wom = getRuntimeLoc('wom_tree', 0, 3085, 3243);
    const p = makePlayer(...findApproach(wom));
    const r1 = dispatchOpLoc(p, wom, 1);
    assert(r1.messages.length > 0, 'wom_tree op1 gives refusal message');
    const r2 = dispatchOpLoc(p, wom, 2);
    assert(r2.messages.length > 0, 'wom_tree op2 gives talk response');
});

// 3e. Doors & Chests
test('High-visibility doors & chests (mm_bamboo_door, fairy_mushroom_gate, port_sarim_jaildoor, prisonbarsdoor_locked, chests)', () => {
    // mm_bamboo_door
    const mmDoor = getRuntimeLoc('mm_bamboo_door', 0, 2744, 2767);
    const pMm = makePlayer(...findApproach(mmDoor));
    const rMm = dispatchOpLoc(pMm, mmDoor, 1);
    assert(rMm.messages.includes('The door is locked.'));

    // fairy_mushroom_gate_door_l/r open & close
    const gateL = getRuntimeLoc('fairy_mushroom_gate_door_l', 0, 2466, 4434);
    const pGate = makePlayer(0, 2466, 4433);
    dispatchOpLoc(pGate, gateL, 1);
    const openL = getRuntimeLoc('fairy_mushroom_gate_door_l_open', 0, 2466, 4433);
    const openR = getRuntimeLoc('fairy_mushroom_gate_door_r_open', 0, 2465, 4433);
    assert(openL && openR, 'both fairy gate leaves opened');
    dispatchOpLoc(pGate, openL, 1);
    assert(getRuntimeLoc('fairy_mushroom_gate_door_l', 0, 2466, 4434), 'left leaf closed back');
    assert(getRuntimeLoc('fairy_mushroom_gate_door_r', 0, 2465, 4434), 'right leaf closed back');

    // port_sarim_jaildoor op1 locked + op5 lockpick
    const jail = getRuntimeLoc('port_sarim_jaildoor', 0, 3014, 3182);
    const pJail = makePlayer(0, 3014, 3182);
    const rLock = dispatchOpLoc(pJail, jail, 1);
    assert(rLock.messages.includes('The door is locked.'));
    const rNoPick = dispatchOpLoc(pJail, jail, 5);
    assert(rNoPick.messages.some(m => m.includes('lockpick')));
    pJail.invAdd(INV, ObjType.getId('lockpick'), 1);
    const rPick = dispatchOpLoc(pJail, jail, 5);
    assert(rPick.anims.includes(SEQ_PICKLOCK_CAGE), `expected human_picklock_cagedoor anim, got ${rPick.anims}`);
    assert.deepEqual(rPick.pos, [0, 3014, 3181]);
    assert(isWalkable(...rPick.pos));

    // prisonbarsdoor_locked
    const cell = getRuntimeLoc('prisonbarsdoor_locked', 0, 2988, 3343);
    const pCell = makePlayer(...findApproach(cell));
    const rCell = dispatchOpLoc(pCell, cell, 1);
    assert(rCell.messages.some(m => m.includes('locked')));

    // goblin_outpost_chest_closed -> open -> search -> close (standing south of railing at 2955,3511)
    const gobChest = getRuntimeLoc('goblin_outpost_chest_closed', 0, 2955, 3512);
    const pGob = makePlayer(0, 2955, 3511);
    assert(isWalkable(0, 2955, 3511));
    const rGobOpen = dispatchOpLoc(pGob, gobChest, 1);
    assert(rGobOpen.anims.includes(SEQ_OPEN_CHEST));
    const gobOpen = getRuntimeLoc('goblin_outpost_chest_open', 0, 2955, 3512);
    const rGobSearch = dispatchOpLoc(pGob, gobOpen, 2);
    assert(rGobSearch.messages.some(m => m.includes('nothing')));
    const rGobClose = dispatchOpLoc(pGob, gobOpen, 1);
    assert(rGobClose.anims.includes(SEQ_CLOSE_CHEST));
    assert(getRuntimeLoc('goblin_outpost_chest_closed', 0, 2955, 3512));

    // wild_chest_closed -> open -> search -> close
    const wildChest = getRuntimeLoc('wild_chest_closed', 0, 3288, 3931);
    const pWild = makePlayer(...findApproach(wildChest));
    const rWildOpen = dispatchOpLoc(pWild, wildChest, 1);
    assert(rWildOpen.anims.includes(SEQ_OPEN_CHEST));
    const wildOpen = getRuntimeLoc('wild_chest_open', 0, 3288, 3931);
    const rWildSearch = dispatchOpLoc(pWild, wildOpen, 1);
    assert(rWildSearch.messages.some(m => m.includes('nothing')));
    const rWildClose = dispatchOpLoc(pWild, wildOpen, 2);
    assert(rWildClose.anims.includes(SEQ_CLOSE_CHEST));
    assert(getRuntimeLoc('wild_chest_closed', 0, 3288, 3931));
});

console.log(`\nALL ${passed} Wave 2B test groups PASSED!`);
process.exit(0);
