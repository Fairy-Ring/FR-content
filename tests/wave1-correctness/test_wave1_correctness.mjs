/** Wave 1 correctness regression suite:
 *  - All 19 previously missing-HP placed attackable NPCs have real combat stats
 *  - No-bones NPCs (Shadows, Leeches, Locusts, Plague Frogs, Tortured Souls, Baby Tanglefoots,
 *    Death wings, Burgh Vampyres, Pest Control monsters, Ice Warriors, Jellies, Shadow Warriors,
 *    Death spawns, Cave bugs) drop zero bones on real ai_queue3 execution
 *  - Special bone/ash/289 drop tables (Baby black dragon, DT Mummies, Giant frog, Ice giant,
 *    Ice/Dire wolves, Zogres/Skogres, Rabbits, Thrower trolls, Burthorpe archers, Cows, Chickens,
 *    Rockslug baby salt finisher)
 *  - Farming baskets (Fill/Remove-one/Use) and Vegetable sacks (Fill/Remove-one/Use) via real OpHeld/OpHeldU
 *  - Broken item ops: trail_clue_hard_riddle029_casket, zogre_bow Check kills, book_of_binding Enchant-Vials,
 *    templetrek reward token Look-at, mm_monkey_in_backpack Poke, vc_rat_pole Remove-rat
 *
 * Run from the sibling built engine:
 *   NODE_MEMBERS=true node --import tsx ../content/tests/wave1-correctness/test_wave1_correctness.mjs
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = path.resolve(content, '../engine');
process.chdir(engine);

const load = async name => (await import(pathToFileURL(path.join(engine, 'src', name)).href)).default;
const World = await load('engine/World.ts');
const Player = await load('engine/entity/Player.ts');
const Npc = await load('engine/entity/Npc.ts');
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptRunner = await load('engine/script/ScriptRunner.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const Trigger = await load('engine/script/ServerTriggerType.ts');
const OpHeldHandler = await load('network/game/client/handler/OpHeldHandler.ts');
const OpHeldUHandler = await load('network/game/client/handler/OpHeldUHandler.ts');
const OpHeld = await load('network/game/client/model/OpHeld.ts');
const OpHeldU = await load('network/game/client/model/OpHeldU.ts');
const ResumePauseButtonHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const MessageGame = await load('network/game/server/model/MessageGame.ts');
const { EntityLifeCycle } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/EntityLifeCycle.ts')).href);
const { BlockWalk } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/BlockWalk.ts')).href);
const { NpcStat } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/NpcStat.ts')).href);

const cfg = {};
for (const name of [
    'VarPlayerType', 'VarBitType', 'VarNpcType', 'ParamType', 'NpcType', 'LocType',
    'SeqType', 'InvType', 'ObjType', 'FontType', 'Component', 'DbRowType',
    'DbTableType', 'EnumType', 'CategoryType', 'StructType', 'MesanimType',
]) {
    cfg[name] = await load(`cache/config/${name}.ts`);
    cfg[name].load('data/pack');
}
(await load('cache/config/DbTableIndex.ts')).init();
assert(ScriptProvider.load('data/pack') > 0);
World.currentTick = 200;
World.gameMap.init();

const { NpcType, ObjType, InvType, VarPlayerType, Component } = cfg;
const INV = InvType.getId('inv');
const INV_COM = Component.getId('inventory:inv');
const opHeld = new OpHeldHandler();
const opHeldU = new OpHeldUHandler();
const pause = new ResumePauseButtonHandler();

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log(`PASS ${name}`);
}

let nextSlot = 1;
let nextNid = 14000;

function makePlayer(x = 3222, z = 3218, level = 0) {
    const slot = nextSlot++;
    const hash = BigInt(5000 + slot);
    const p = new Player(`w1p${slot}`, hash, hash);
    p.slot = slot;
    p.pid = slot;
    p.uid = ((Number(hash & 0x1fffffn) << 11) | slot) >>> 0;
    p.isActive = true;
    p.level = level;
    p.x = x;
    p.z = z;
    p.vars.fill(0);
    p.baseLevels.fill(50);
    p.levels.fill(50);
    p.stats.fill(101333);
    const messages = [];
    p.write = msg => {
        if (msg instanceof MessageGame) messages.push(msg.msg);
    };
    p.setTab(Component.getId('inventory'), 3);
    p.invListenOnCom(INV, INV_COM, p.uid);
    World.players[slot] = p;
    World.playerLoop.add(hash, p);
    return { p, messages };
}

function removePlayer(p) {
    World.players[p.slot] = null;
    p.unlink();
}

function drainScript(p, maxSteps = 20) {
    for (let i = 0; i < maxSteps && p.activeScript; i++) {
        const st = p.activeScript;
        assert.notEqual(st.execution, ScriptState.ABORTED, `script aborted: ${st.script?.name}`);
        if (st.execution === ScriptState.FINISHED) {
            p.activeScript = null;
            break;
        }
        if (st.execution === ScriptState.SUSPENDED) {
            World.currentTick = Math.max(World.currentTick + 1, p.delayedUntil);
            p.delayed = false;
            p.executeScript(st, true, true);
        } else if (st.execution === ScriptState.PAUSEBUTTON) {
            assert(pause.handle(new ResumePauseButton(0), p));
        } else {
            break;
        }
    }
}

function runNpcDeath(npcDebugName) {
    const type = NpcType.getByName(npcDebugName);
    assert(type, `missing NpcType ${npcDebugName}`);
    const { p } = makePlayer(3222, 3218, 0);
    const nid = nextNid++;
    const n = new Npc(0, 3223, 3218, type.size, type.size, EntityLifeCycle.RESPAWN, nid, type.id, type.blockwalk);
    World.addNpc(n, -1);
    n.lastMovement = -100;
    n.heroPoints.addHero(p.hash64, 10);

    const dropped = [];
    const origAddObj = World.addObj;
    World.addObj = function (obj, receiverId, duration) {
        dropped.push({ id: obj.type, name: ObjType.get(obj.type).debugname, count: obj.count });
    };
    try {
        const script = ScriptProvider.getByTrigger(Trigger.AI_QUEUE3, type.id, type.category);
        assert(script, `no AI_QUEUE3 trigger for ${npcDebugName}`);
        const state = ScriptRunner.init(script, n);
        n.applyDamage(n.levels[NpcStat.HITPOINTS], 1);
        n.executeScript(state);
        for (let tick = 0; state.execution === ScriptState.NPC_SUSPENDED && tick < 20; tick++) {
            World.currentTick++;
            n.delayed = false;
            n.executeScript(state);
        }
        assert.notEqual(state.execution, ScriptState.ABORTED, `AI_QUEUE3 aborted for ${npcDebugName}`);
        return { dropped, npc: n };
    } finally {
        World.addObj = origAddObj;
        World.removeNpc(n, -1);
        removePlayer(p);
    }
}

// 1. All 19 previously missing-HP placed attackable NPCs now have real HP
test('all 19 previously 1-HP placed attackable NPCs have real hitpoints', () => {
    const fixed = [
        'death_man_indoors1', 'misc_etc_man_1', 'misc_etc_man_2', 'misc_etc_man_3',
        'misc_etc_woman_1', 'misc_etc_woman_2', 'misc_etc_woman_3',
        'etc_guard1', 'etc_guard2', 'misc_woman_4', 'misc_woman_5', 'misc_woman_6',
        'misc_man_4', 'misc_man_5', 'misc_man_6', 'misc_man_7',
        'jb_viking_dude', 'falador_doric_area_man1', 'chickenquest_baby_black_dragon',
    ];
    for (const name of fixed) {
        const t = NpcType.getByName(name);
        assert(t, `missing NpcType ${name}`);
        assert(t.stats[NpcStat.HITPOINTS] >= 7, `${name} still has hitpoints=${t.stats[NpcStat.HITPOINTS]}`);
    }
    const bbd = NpcType.getByName('chickenquest_baby_black_dragon');
    assert.equal(bbd.stats[NpcStat.HITPOINTS], 80);
    assert.equal(bbd.stats[NpcStat.ATTACK], 70);
    assert.equal(bbd.stats[NpcStat.STRENGTH], 70);
    assert.equal(bbd.stats[NpcStat.DEFENCE], 70);
});

// 2. No-bones NPCs drop zero bones on real ai_queue3 execution
test('no-bones NPCs drop zero bones on death', () => {
    const noBonesNpcs = [
        'mourning_shadow_beast', 'vampire_leech', 'ics_little_locust', 'ics_little_plague_frog',
        'ahoy_tortured_soul', 'fairy_tanglefoot_sml1', 'fairy_tanglefoot_sml2', 'deathwing',
        'burgh_vampire_juve_1', 'burgh_vampire_juvenile_1',
        'pest_shifter_1a', 'pest_ravager_1', 'pest_spinner_1', 'pest_torcher_1a', 'pest_defiler_1a', 'pest_brawler_1',
        'slayer_jelly_1', 'slayer_nechryael_spawn',
        'icewarrior', 'icewarrior_low_wanderrange', 'shadow_warrior', 'cave_littlebug',
    ];
    for (const name of noBonesNpcs) {
        const { dropped } = runNpcDeath(name);
        assert(!dropped.some(d => d.name === 'bones'), `${name} unexpectedly dropped bones: ${JSON.stringify(dropped)}`);
    }
});

// 3. Special bones, ashes, and ported 289 drop tables
test('special bones, ashes, and 289 drop tables fire properly on death', () => {
    const expectDrop = (npcName, objName) => {
        const { dropped } = runNpcDeath(npcName);
        assert(dropped.some(d => d.name === objName), `${npcName} expected ${objName}, got ${JSON.stringify(dropped)}`);
    };
    expectDrop('chickenquest_baby_black_dragon', 'babydragon_bones');
    expectDrop('deserttreasure_mummy_2', 'ashes');
    expectDrop('deserttreasure_mummy_2_on_fire', 'ashes');
    expectDrop('giant_frog', 'big_bones');
    expectDrop('icegiant_low_wanderrange', 'big_bones');
    expectDrop('direwolf', 'wolf_bones');
    expectDrop('ice_wolf_1', 'wolf_bones');
    expectDrop('zogre_1', 'zogre_bones');
    expectDrop('zogre_skele', 'zogre_bones');
    expectDrop('regicide_rabbit', 'raw_rabbit');
    expectDrop('regicide_rabbit', 'bones');
    expectDrop('viking_bunny_1', 'raw_rabbit');
    expectDrop('cow2_calf', 'cow_hide');
    expectDrop('fairy_cow', 'raw_beef');
    expectDrop('farm_chicken_brown', 'raw_chicken');
    expectDrop('death_troll_thrower1', 'big_bones');
    expectDrop('death_archer1', 'bones');

    // slayer_rockslug_baby must heal to 1 HP without salt (not die and drop bones!)
    const { dropped, npc } = runNpcDeath('slayer_rockslug_baby');
    assert.equal(dropped.length, 0, 'slayer_rockslug_baby should not drop anything without salt');
    assert(npc.levels[3] >= 1, 'slayer_rockslug_baby should heal back to >=1 HP without salt');
});

// 4. Farming baskets: Fill, Remove-one, full-inv refusal, OpHeldU add & mismatch refusal
test('farming fruit baskets support Fill, Remove-one, and OpHeldU cleanly', () => {
    const { p, messages } = makePlayer();
    const basketEmpty = ObjType.getId('basket_empty');
    const apple = ObjType.getId('cooking_apple');
    const orange = ObjType.getId('orange');
    const tomato = ObjType.getId('tomato');

    p.invAdd(INV, basketEmpty, 1); // slot 0
    p.invAdd(INV, apple, 7);       // slots 1..7

    assert(opHeld.handle(new OpHeld(1, basketEmpty, 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('basket_apple_5'));
    assert.equal(p.invTotal(INV, apple), 2);

    // Fill when already full refuses
    messages.length = 0;
    assert(opHeld.handle(new OpHeld(1, ObjType.getId('basket_apple_5'), 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('basket_apple_5'));
    assert(messages.some(m => m.includes('already full')));

    // Remove-one decrements 5 -> 4 and gives 1 apple
    assert(opHeld.handle(new OpHeld(2, ObjType.getId('basket_apple_5'), 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('basket_apple_4'));
    assert.equal(p.invTotal(INV, apple), 3);

    // OpHeldU: orange on basket_empty -> basket_orange_1; tomato on basket_orange_1 refused
    p.invClear(INV);
    p.invAdd(INV, basketEmpty, 1); // slot 0
    p.invAdd(INV, orange, 2);      // slot 1, 2
    p.invAdd(INV, tomato, 1);      // slot 3
    assert(opHeldU.handle(new OpHeldU(basketEmpty, 0, INV_COM, orange, 1, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('basket_orange_1'));
    assert.equal(p.invTotal(INV, orange), 1);

    messages.length = 0;
    assert(opHeldU.handle(new OpHeldU(ObjType.getId('basket_orange_1'), 0, INV_COM, tomato, 3, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('basket_orange_1'));
    assert.equal(p.invTotal(INV, tomato), 1);
    assert(messages.some(m => m.includes("can't put")));

    // Remove-one from 1 -> basket_empty
    assert(opHeld.handle(new OpHeld(2, ObjType.getId('basket_orange_1'), 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, basketEmpty);
    assert.equal(p.invTotal(INV, orange), 2);

    // Full inventory refuses Remove-one
    p.invClear(INV);
    p.invAdd(INV, ObjType.getId('basket_banana_2'), 1); // slot 0
    p.invAdd(INV, tomato, 27); // fills remaining 27 slots
    messages.length = 0;
    assert(opHeld.handle(new OpHeld(2, ObjType.getId('basket_banana_2'), 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('basket_banana_2'));
    assert(messages.some(m => m.includes('inventory space')));
    removePlayer(p);
});

// 5. Vegetable sacks: Fill (max 10), Remove-one, OpHeldU
test('farming vegetable sacks support Fill (10), Remove-one, and OpHeldU cleanly', () => {
    const { p } = makePlayer();
    const sackEmpty = ObjType.getId('sack_empty');
    const potato = ObjType.getId('potato');
    const cabbage = ObjType.getId('cabbage');

    p.invAdd(INV, sackEmpty, 1); // slot 0
    p.invAdd(INV, potato, 12);
    assert(opHeld.handle(new OpHeld(1, sackEmpty, 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('sack_potato_10'));
    assert.equal(p.invTotal(INV, potato), 2);

    assert(opHeld.handle(new OpHeld(2, ObjType.getId('sack_potato_10'), 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('sack_potato_9'));
    assert.equal(p.invTotal(INV, potato), 3);

    p.invClear(INV);
    p.invAdd(INV, sackEmpty, 1); // slot 0
    p.invAdd(INV, cabbage, 4);   // slots 1..4
    assert(opHeldU.handle(new OpHeldU(sackEmpty, 0, INV_COM, cabbage, 1, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('sack_cabbage_1'));
    assert(opHeld.handle(new OpHeld(1, ObjType.getId('sack_cabbage_1'), 0, INV_COM), p));
    assert.equal(p.invGetSlot(INV, 0)?.id, ObjType.getId('sack_cabbage_4'));
    assert.equal(p.invTotal(INV, cabbage), 0);
    removePlayer(p);
});

// 6. Broken item ops: hard casket 029, zogre_bow, book_of_binding, templetrek tokens, monkey poke, rat pole
test('broken Wave 1B item ops dispatch cleanly via OpHeld', () => {
    // trail_clue_hard_riddle029_casket
    {
        const { p } = makePlayer();
        const casket = ObjType.getId('trail_clue_hard_riddle029_casket');
        p.invAdd(INV, casket, 1);
        assert(opHeld.handle(new OpHeld(1, casket, 0, INV_COM), p));
        drainScript(p);
        assert.equal(p.invTotal(INV, casket), 0, 'riddle029 casket should be consumed on Open');
        removePlayer(p);
    }

    // zogre_bow Check kills
    {
        const { p, messages } = makePlayer();
        const bow = ObjType.getId('zogre_bow');
        p.setVar(VarPlayerType.getId('chompybird'), 65);
        p.setVar(VarPlayerType.getId('chompybird_kills'), 42);
        p.invAdd(INV, bow, 1);
        assert(opHeld.handle(new OpHeld(3, bow, 0, INV_COM), p));
        drainScript(p);
        assert(messages.some(m => m.includes('42 chompy bird kills')), `expected kill count message, got ${JSON.stringify(messages)}`);
        removePlayer(p);
    }

    // book_of_binding Enchant-Vials
    {
        const { p } = makePlayer();
        const book = ObjType.getId('book_of_binding');
        const vialEmpty = ObjType.getId('vial_empty');
        const vialEnchanted = ObjType.getId('vial_enchanted');
        p.invAdd(INV, book, 1);
        p.invAdd(INV, vialEmpty, 1);
        assert(opHeld.handle(new OpHeld(2, book, 0, INV_COM), p));
        drainScript(p);
        assert.equal(p.invTotal(INV, vialEmpty), 0, 'vial_empty should be consumed');
        assert.equal(p.invTotal(INV, vialEnchanted), 1, 'vial_enchanted should be granted');
        assert.equal(p.levels[5], 45, 'prayer drained by 5');
        assert.equal(p.levels[6], 45, 'magic drained by 5');
        removePlayer(p);
    }

    // templetrek reward tokens Look-at
    for (const [tokName, word] of [
        ['templetrek_blue_token', 'blue'],
        ['templetrek_yellow_token', 'yellow'],
        ['templetrek_red_token', 'red'],
    ]) {
        const { p, messages } = makePlayer();
        const tok = ObjType.getId(tokName);
        p.invAdd(INV, tok, 1);
        assert(opHeld.handle(new OpHeld(1, tok, 0, INV_COM), p));
        assert(messages.some(m => m.includes(word) && m.includes('Burgh de Rott')), `missing Look-at msg for ${tokName}`);
        removePlayer(p);
    }

    // mm_monkey_in_backpack Poke
    {
        const { p, messages } = makePlayer();
        const mon = ObjType.getId('mm_monkey_in_backpack');
        p.invAdd(INV, mon, 1);
        assert(opHeld.handle(new OpHeld(1, mon, 0, INV_COM), p));
        assert(messages.some(m => m.includes('pokes you back')));
        removePlayer(p);
    }

    // vc_rat_pole_3 Remove-rat
    {
        const { p, messages } = makePlayer();
        const pole3 = ObjType.getId('vc_rat_pole_3');
        const pole2 = ObjType.getId('vc_rat_pole_2');
        p.setVar(VarPlayerType.getId('ratcatch_var'), 4);
        p.setVar(VarPlayerType.getId('vc_raton_off1'), 1);
        p.setVar(VarPlayerType.getId('vc_raton_off2'), 1);
        p.setVar(VarPlayerType.getId('vc_raton_off3'), 1);
        p.invAdd(INV, pole3, 1);
        assert(opHeld.handle(new OpHeld(1, pole3, 0, INV_COM), p));
        assert.equal(p.invGetSlot(INV, 0)?.id, pole2);
        assert.equal(p.getVar(VarPlayerType.getId('vc_raton_off3')), 0);
        assert(messages.some(m => m.includes('remove a rat')));
        removePlayer(p);
    }
});

console.log(`ALL ${passed} WAVE 1 CORRECTNESS TESTS PASSED`);
process.exit(0);
