/** Wave 3A regression suite (falsifiable real-packet tests):
 *  1. Out-of-stage quest dialogue fixes:
 *     - Named gardeners (ft1_gag.rs2): normal 4-option menu when neither FT1 nor Garden is active;
 *       Garden-only menu when only Garden is active (never asks about GAG); FT1 menu when FT1 is active.
 *     - Rokuh (elid_rokuh.rs2): curse question only during active Spirits of the Elid (stages 10..50).
 *     - Charlie the Cook (charlie_the_cook.rs2): Phoenix gang options only when eligible; never advances
 *       %heroquest for unstarted/Black Arm players.
 *  2. Newly wired item ops (Empty: 94, Drink: 22, Eat: 17, Read: 19) via real OpHeld & IfButton packets.
 *  3. Player-facing TODO fixes:
 *     - skill_guide.rs2 never emits "TODO." on out-of-range tab clicks.
 *     - Lumbridge Castle range (cooksquestrange) cooks normal food post-Cook's Assistant.
 *     - Troll Romance journal renders full unstarted text and QUEST COMPLETE! entry.
 *     - Underground Pass journal renders post-Regicide progression line.
 *
 * Run from sibling built engine:
 *   NODE_MEMBERS=true node --import tsx ../content/tests/wave3a-quest-items/test_wave3a_quest_items.mjs
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = process.env.HARNESS_ENGINE_DIR ?? path.resolve(content, '../engine');
process.chdir(engine);

const load = async name => (await import(pathToFileURL(path.join(engine, 'src', name)).href)).default;
const Environment = await load('util/Environment.ts');
Environment.NODE_MEMBERS = true;

const World = await load('engine/World.ts');
const Player = await load('engine/entity/Player.ts');
const Npc = await load('engine/entity/Npc.ts');
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptRunner = await load('engine/script/ScriptRunner.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const Trigger = await load('engine/script/ServerTriggerType.ts');
const OpHeldHandler = await load('network/game/client/handler/OpHeldHandler.ts');
const OpHeld = await load('network/game/client/model/OpHeld.ts');
const IfButtonHandler = await load('network/game/client/handler/IfButtonHandler.ts');
const IfButton = await load('network/game/client/model/IfButton.ts');
const ResumePauseButtonHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const MessageGame = await load('network/game/server/model/MessageGame.ts');
const IfSetText = await load('network/game/server/model/IfSetText.ts');
const { EntityLifeCycle } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/EntityLifeCycle.ts')).href);
const { PlayerStat } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/PlayerStat.ts')).href);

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
assert(ScriptProvider.load('data/pack') > 0, 'compiled scripts loaded');
World.currentTick = 200;
World.gameMap.init();

const { NpcType, ObjType, LocType, InvType, VarPlayerType, VarBitType, Component } = cfg;
const INV = InvType.getId('inv');
const INV_COM = Component.getId('inventory:inv');
const opHeld = new OpHeldHandler();
const ifButton = new IfButtonHandler();
const pause = new ResumePauseButtonHandler();

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log(`PASS ${name}`);
}

let nextSlot = 1;
let nextNid = 15000;

function makePlayer(x = 3222, z = 3218, level = 0) {
    const slot = nextSlot++;
    const hash = BigInt(7000 + slot);
    const p = new Player(`w3ap${slot}`, hash, hash);
    p.slot = slot;
    p.pid = slot;
    p.uid = ((Number(hash & 0x1fffffn) << 11) | slot) >>> 0;
    p.isActive = true;
    p.level = level;
    p.x = x;
    p.z = z;
    p.vars.fill(0);
    p.baseLevels.fill(99);
    p.levels.fill(99);
    p.stats.fill(130344310);
    p.runenergy = 5000;
    const messages = [];
    const texts = [];
    p.write = msg => {
        if (msg instanceof MessageGame) messages.push(msg.msg);
        if (msg instanceof IfSetText) texts.push({ component: msg.component, text: msg.text });
    };
    p.messageGame = text => messages.push(String(text));
    p.wrappedMessageGame = p.messageGame;
    p.setTab(Component.getId('stats'), 1);
    p.setTab(Component.getId('questlist'), 2);
    p.setTab(Component.getId('inventory'), 3);
    p.invListenOnCom(INV, INV_COM, p.uid);
    World.players[slot] = p;
    World.playerLoop.add(hash, p);
    return { p, messages, texts };
}

function removePlayer(p) {
    World.players[p.slot] = null;
    p.unlink();
}

function makeNpc(debugname, x = 3223, z = 3218) {
    const type = NpcType.getByName(debugname);
    assert(type, `missing NpcType ${debugname}`);
    return new Npc(0, x, z, type.size, type.size, EntityLifeCycle.RESPAWN, nextNid++, type.id, type.blockwalk);
}

function runNpcTalk(p, texts, npcName, choices = []) {
    const npc = makeNpc(npcName);
    const type = NpcType.getByName(npcName);
    const script = ScriptProvider.getByTrigger(Trigger.OPNPC1, type.id, type.category);
    assert(script, `missing opnpc1 for ${npcName}`);
    const state = ScriptRunner.init(script, p, npc);
    p.executeScript(state, true, true);
    const seenMenus = [];
    for (let step = 0; state.execution !== ScriptState.FINISHED && step < 100; step++) {
        if (state.execution === ScriptState.SUSPENDED) {
            World.currentTick = Math.max(World.currentTick + 1, p.delayedUntil);
            p.delayed = false;
        } else {
            assert.equal(state.execution, ScriptState.PAUSEBUTTON, `${script.name} aborted`);
            const root = p.modalChat >= 0 ? Component.get(p.modalChat)?.comName ?? '' : '';
            if (/^multi[2-5]$/.test(root)) {
                const count = Number(root.slice(-1));
                const options = [];
                for (let i = 1; i <= count; i++) {
                    const comId = Component.getId(`${root}:com_${i}`);
                    const last = texts.filter(t => t.component === comId).at(-1);
                    options.push(last?.text ?? '');
                }
                seenMenus.push({ root, options });
                assert(choices.length > 0, `${npcName} unexpected menu ${root}: ${JSON.stringify(options)}`);
                p.lastCom = Component.getId(`${root}:com_${choices.shift()}`);
            }
        }
        p.executeScript(state, true, true);
    }
    assert.equal(state.execution, ScriptState.FINISHED, `${npcName} dialogue finished`);
    assert.equal(choices.length, 0, `${npcName} consumed all choices`);
    return { seenMenus, allText: texts.map(t => t.text).join(' ') };
}

function sendOpHeld(p, objName, op, slot = 0) {
    World.currentTick += 5;
    const objId = ObjType.getId(objName);
    assert(objId >= 0, `missing ObjType ${objName}`);
    p.getInventory(INV).set(slot, { id: objId, count: 1 });
    const handled = opHeld.handle(new OpHeld(op, objId, slot, INV_COM), p);
    assert(handled, `OpHeld(${op}, ${objName}) was accepted`);
    for (let i = 0; i < 20 && p.activeScript; i++) {
        const st = p.activeScript;
        assert.notEqual(st.execution, ScriptState.ABORTED, `OpHeld script aborted for ${objName}`);
        if (st.execution === ScriptState.FINISHED) {
            p.activeScript = null;
            break;
        }
        if (st.execution === ScriptState.SUSPENDED) {
            World.currentTick = Math.max(World.currentTick + 1, p.delayedUntil);
            p.delayed = false;
            p.executeScript(st, true, true);
        } else if (st.execution === ScriptState.PAUSEBUTTON) {
            pause.handle(new ResumePauseButton(0), p);
        } else {
            break;
        }
    }
}

// =========================================================================
// 1. Out-of-Stage Quest Dialogue Fixes
// =========================================================================

test('named gardeners offer ONLY normal 4-option menu when FT1=0 and Garden=0', () => {
    for (const gardener of ['elstan', 'lyra', 'kragen', 'dantaera', 'francis', 'farming_gardener_tree_1', 'farming_gardener_fruit_3']) {
        const { p, texts } = makePlayer();
        const { seenMenus } = runNpcTalk(p, texts, gardener, [4]);
        assert.equal(seenMenus.length, 1);
        assert.equal(seenMenus[0].root, 'multi4', `${gardener} uses multi4 when no quest active`);
        assert.deepEqual(seenMenus[0].options, [
            'Would you look after my crops for me?',
            'Can you give me any farming advice?',
            'Can you sell me something?',
            "I'll come back another time.",
        ]);
        assert(!seenMenus[0].options.some(o => o.includes('Group of Advanced Gardeners')));
        removePlayer(p);
    }
});

test('named gardeners hide GAG option after reporting to Martin (stage 7) and after FT1 completion (stage 90)', () => {
    const ft1 = VarBitType.getId('fairy_farmers_quest');
    for (const stage of [7, 90]) {
        const { p, texts } = makePlayer();
        p.setVarBit(ft1, stage);
        const { seenMenus } = runNpcTalk(p, texts, 'elstan', [4]);
        assert.equal(seenMenus[0].root, 'multi4', `elstan uses multi4 at FT1 stage ${stage}`);
        assert(!seenMenus[0].options.some(o => o.includes('Group of Advanced Gardeners')));
        removePlayer(p);
    }
});

test('named gardeners offer GAG option during active FT1 chase (stages 1..6)', () => {
    const ft1 = VarBitType.getId('fairy_farmers_quest');
    const { p, texts } = makePlayer();
    p.setVarBit(ft1, 1);
    const { seenMenus } = runNpcTalk(p, texts, 'elstan', [2]);
    assert.equal(seenMenus[0].root, 'multi5');
    assert.equal(seenMenus[0].options[0], 'Are you a member of the Group of Advanced Gardeners?');
    removePlayer(p);
});

test('Garden-only gardeners offer Garden topic directly without asking about GAG', () => {
    const garden = VarBitType.getId('garden_quest');
    const bernald = VarBitType.getId('garden_bernald_varbit');

    // Elstan during active Garden (FT1=0)
    {
        const { p, texts } = makePlayer();
        p.setVarBit(garden, 1);
        const { seenMenus } = runNpcTalk(p, texts, 'elstan', [5]);
        assert.equal(seenMenus[0].root, 'multi5');
        assert.equal(seenMenus[0].options[0], 'Queen Ellamaria sent me about some seeds.');
        assert(!seenMenus[0].options.some(o => o.includes('Group of Advanced Gardeners')));
        removePlayer(p);
    }
    // Alain (farming_gardener_tree_1) during Garden: only when garden_bernald_varbit=3
    {
        const { p, texts } = makePlayer();
        p.setVarBit(garden, 1);
        const { seenMenus } = runNpcTalk(p, texts, 'farming_gardener_tree_1', [4]);
        assert.equal(seenMenus[0].root, 'multi4', 'Alain stays normal 4-option before Bernald points to him');
        removePlayer(p);
    }
    {
        const { p, texts } = makePlayer();
        p.setVarBit(garden, 1);
        p.setVarBit(bernald, 3);
        const { seenMenus } = runNpcTalk(p, texts, 'farming_gardener_tree_1', [5]);
        assert.equal(seenMenus[0].root, 'multi5');
        assert.equal(seenMenus[0].options[0], 'I need to ask you about strong plant cures.');
        removePlayer(p);
    }
    // Completed Garden (stage 60) returns Elstan to normal 4-option menu
    {
        const { p, texts } = makePlayer();
        p.setVarBit(garden, 60);
        const { seenMenus } = runNpcTalk(p, texts, 'elstan', [4]);
        assert.equal(seenMenus[0].root, 'multi4');
        removePlayer(p);
    }
});

test('Rokuh (elid_choc_ice_seller) gates town curse option on active Spirits of the Elid', () => {
    const elid = VarBitType.getId('elidquest');
    for (const stage of [0, 60]) {
        const { p, texts } = makePlayer();
        p.setVarBit(elid, stage);
        const { seenMenus } = runNpcTalk(p, texts, 'elid_choc_ice_seller', [2]);
        assert.equal(seenMenus[0].root, 'multi3', `Rokuh uses multi3 at stage ${stage}`);
        assert(!seenMenus[0].options.some(o => o.includes('curse')));
        removePlayer(p);
    }
    {
        const { p, texts } = makePlayer();
        p.setVarBit(elid, 10);
        const { seenMenus } = runNpcTalk(p, texts, 'elid_choc_ice_seller', [4]);
        assert.equal(seenMenus[0].root, 'multi4');
        assert(seenMenus[0].options[3].includes('curse'));
        removePlayer(p);
    }
});

test('Charlie the Cook gates Phoenix gang options and never mutates %heroquest out of stage', () => {
    const hero = VarPlayerType.getId('heroquest');
    const phoenix = VarPlayerType.getId('phoenixgang');

    // Unstarted player: kicked out with no menu, heroquest stays 0
    {
        const { p, texts } = makePlayer();
        const { seenMenus, allText } = runNpcTalk(p, texts, 'charlie_the_cook', []);
        assert.equal(seenMenus.length, 0);
        assert(allText.includes('private establishment'));
        assert.equal(p.getVar(hero), 0);
        removePlayer(p);
    }
    // Eligible Phoenix gang player on Heroes' Quest stage 3: gets menu and advances to stage 4
    {
        const { p, texts } = makePlayer();
        p.setVar(phoenix, 10);
        p.setVar(hero, 3);
        const { seenMenus } = runNpcTalk(p, texts, 'charlie_the_cook', [1, 2]);
        assert.equal(seenMenus[0].root, 'multi3');
        assert.equal(p.getVar(hero), 4);
        removePlayer(p);
    }
});

// =========================================================================
// 2. Newly Wired Item Ops (Empty, Drink, Eat, Read) via real OpHeld packets
// =========================================================================

test('Empty ops replace exact slot with authentic empty container across all vessel types', () => {
    const cases = [
        ['bowl_egg_burnt', 1, 'bowl_empty'],
        ['bowl_nettletea', 3, 'bowl_empty'],
        ['bowl_water', 4, 'bowl_empty'],
        ['bucket_water', 4, 'bucket_empty'],
        ['bucket_compost', 4, 'bucket_empty'],
        ['bucket_ectoplasm', 4, 'bucket_empty'],
        ['deal_stagnant_bucket', 4, 'bucket_empty'],
        ['feud_camel_pooh_bucket', 4, 'bucket_empty'],
        ['chickenquest_milky_mixture', 4, 'bucket_empty'],
        ['pot_flour', 4, 'pot_empty'],
        ['pot_bonemeal_dragon', 2, 'pot_empty'],
        ['chickenquest_brulee_mixture_supreme', 4, 'pot_empty'],
        ['chinacup_of_nettletea', 3, 'chinacup_empty'],
        ['cup_guthix_rest_4', 4, 'cup_empty'],
        ['favour_cup_guam_marrentill', 4, 'cup_empty'],
        ['fishbowl_water_weed', 3, 'fishbowl_empty'],
        ['goldbowl_water', 4, 'goldbowl_empty'],
        ['goldbowlbless_pure', 4, 'goldbowlbless_empty'],
        ['jug_water', 4, 'jug_empty'],
        ['poh_chinacup_tea', 3, 'poh_chinacup_empty'],
        ['poh_teapot_giltporcelain_4', 4, 'poh_teapot_giltporcelain_empty'],
    ];
    for (const [full, op, empty] of cases) {
        const { p, messages } = makePlayer();
        sendOpHeld(p, full, op, 3);
        const slotItem = p.getInventory(INV).get(3);
        assert.equal(slotItem?.id, ObjType.getId(empty), `${full} op${op} -> ${empty}`);
        assert.equal(slotItem?.count, 1);
        assert(messages.some(m => m.includes('You empty')), `${full} prints empty message`);
        removePlayer(p);
    }
});

test('Drink ops heal/restore/refuse and return proper vessels via real OpHeld', () => {
    // Nettle tea bowl: +3 HP, +500 energy, returns bowl_empty
    {
        const { p, messages } = makePlayer();
        p.levels[PlayerStat.HITPOINTS] = 50;
        p.runenergy = 2000;
        sendOpHeld(p, 'bowl_nettletea', 2, 0);
        assert.equal(p.getInventory(INV).get(0)?.id, ObjType.getId('bowl_empty'));
        assert.equal(p.levels[PlayerStat.HITPOINTS], 53);
        assert.equal(p.runenergy, 2500);
        assert(messages.some(m => m.includes('nettle tea')));
        removePlayer(p);
    }
    // Cold nettle-water refused, item kept
    {
        const { p, messages } = makePlayer();
        sendOpHeld(p, 'bowl_nettlewater', 2, 0);
        assert.equal(p.getInventory(INV).get(0)?.id, ObjType.getId('bowl_nettlewater'));
        assert(messages.some(m => m.includes('cold nettle-water')));
        removePlayer(p);
    }
    // Cadava potion refused, quest item preserved
    {
        const { p, messages } = makePlayer();
        sendOpHeld(p, 'cadava', 2, 0);
        assert.equal(p.getInventory(INV).get(0)?.id, ObjType.getId('cadava'));
        assert(messages.some(m => m.includes('Juliet')));
        removePlayer(p);
    }
    // POH Asgarnian ale boosts strength and returns beer_glass
    {
        const { p } = makePlayer();
        p.baseLevels[PlayerStat.STRENGTH] = 50;
        p.levels[PlayerStat.STRENGTH] = 50;
        sendOpHeld(p, 'poh_asgarnian_ale', 1, 0);
        assert.equal(p.getInventory(INV).get(0)?.id, ObjType.getId('beer_glass'));
        assert(p.levels[PlayerStat.STRENGTH] > 50, 'poh_asgarnian_ale boosts Strength');
        removePlayer(p);
    }
    // Display tea heals 3 and returns cup_empty
    {
        const { p } = makePlayer();
        p.levels[PlayerStat.HITPOINTS] = 50;
        sendOpHeld(p, 'display_tea', 1, 0);
        assert.equal(p.getInventory(INV).get(0)?.id, ObjType.getId('cup_empty'));
        assert.equal(p.levels[PlayerStat.HITPOINTS], 53);
        removePlayer(p);
    }
});

test('Eat ops heal/consume or authentically refuse Evil Bob fish via real OpHeld', () => {
    {
        const { p } = makePlayer();
        p.levels[PlayerStat.HITPOINTS] = 50;
        sendOpHeld(p, 'chompy_cooked', 1, 0);
        assert.equal(p.getInventory(INV).get(0), null);
        assert.equal(p.levels[PlayerStat.HITPOINTS], 60);
        removePlayer(p);
    }
    {
        const { p } = makePlayer();
        p.levels[PlayerStat.HITPOINTS] = 50;
        sendOpHeld(p, 'banana_left', 1, 0);
        assert.equal(p.getInventory(INV).get(0), null);
        assert.equal(p.levels[PlayerStat.HITPOINTS], 52);
        removePlayer(p);
    }
    {
        const { p } = makePlayer();
        p.levels[PlayerStat.HITPOINTS] = 50;
        sendOpHeld(p, 'easter06_egg_01', 1, 0);
        assert.equal(p.getInventory(INV).get(0), null);
        assert.equal(p.levels[PlayerStat.HITPOINTS], 51);
        removePlayer(p);
    }
    {
        const { p } = makePlayer();
        p.levels[PlayerStat.HITPOINTS] = 50;
        p.runenergy = 2000;
        sendOpHeld(p, 'easter_egg_2005_darkblue', 1, 0);
        assert.equal(p.getInventory(INV).get(0), null);
        assert.equal(p.levels[PlayerStat.HITPOINTS], 51);
        assert.equal(p.runenergy, 2500);
        removePlayer(p);
    }
    for (const fish of ['evil_bob_cooked_fish_correct', 'evil_bob_cooked_fish_incorrect']) {
        const { p, messages } = makePlayer();
        sendOpHeld(p, fish, 1, 0);
        assert.equal(p.getInventory(INV).get(0)?.id, ObjType.getId(fish), `${fish} is preserved`);
        assert(messages.some(m => m.includes('vile')));
        removePlayer(p);
    }
});

test('Read ops open books with working page flips and mesboxes for scrolls/letters', () => {
    // Multi-page book + real IfButton page flip
    {
        const { p, texts } = makePlayer();
        sendOpHeld(p, 'castlewars_manual', 1, 0);
        assert.equal(p.modalMain, Component.getId('book'));
        assert(texts.some(t => t.text.includes('Objective:')), 'page 0 shows Objective');
        const beforeCount = texts.length;
        assert(ifButton.handle(new IfButton(Component.getId('book:com_86')), p));
        if (p.activeScript) p.executeScript(p.activeScript, true, true);
        const page1Text = texts.slice(beforeCount).map(t => t.text).join(' ');
        assert(page1Text.includes('Toolkit:'), 'flipping forward shows page 1 Toolkit');
        removePlayer(p);
    }
    // All remaining multi-page books open the book interface cleanly
    const books = [
        ['misc_ghrimbook', 'Managing Thine Kingdom'],
        ['cocktail_guide', 'Blurberry Special'],
        ['giannes_cook_book', 'Chocolate Bomb'],
        ['book_recipie_pie', 'Pie Shell'],
        ['barrows_book_history', 'six brothers'],
        ['burgh_efaritay_info_scroll', 'Ivandis'],
        ['fever_piracy_book', 'Ahoy'],
        ['mourning_book1', 'Prifddinas'],
        ['mourning_book2', 'Arandar'],
        ['mourning_book3', 'outpost'],
        ['mourning_book4', 'Lord Iorwerth'],
        ['poh_games_book', 'Party Pete'],
        ['roving_cadarn_book', 'Clan Cadarn'],
        ['roving_crystal_book', 'Elven crystal'],
    ];
    for (const [objName, snippet] of books) {
        const { p, texts } = makePlayer();
        sendOpHeld(p, objName, 1, 0);
        assert.equal(p.modalMain, Component.getId('book'), `${objName} opens book interface`);
        assert(texts.some(t => t.text.includes(snippet)), `${objName} renders "${snippet}"`);
        removePlayer(p);
    }
    // Single-sheet scrolls/letters open mesbox with authentic content
    const mesboxItems = [
        ['burgh_plaster_inscription_ivandis', 'Rod of Ivandis'],
        ['favour_weather_report', 'Clear skies ahead'],
        ['forget_gardener_letter', 'Elstan of Falador'],
        ['wom_message', 'Wise Old Man'],
    ];
    for (const [objName, snippet] of mesboxItems) {
        const { p, texts } = makePlayer();
        sendOpHeld(p, objName, 1, 0);
        assert(texts.some(t => t.text.includes(snippet)), `${objName} shows "${snippet}"`);
        removePlayer(p);
    }
});

// =========================================================================
// 3. Player-Facing TODO Fixes
// =========================================================================

test('skill_guide.rs2 closes cleanly on out-of-range tab instead of printing TODO.', () => {
    const { p, messages } = makePlayer();
    // Open Slayer skill guide (2 categories)
    assert(ifButton.handle(new IfButton(Component.getId('stats:slayer')), p));
    assert.equal(p.modalMain, Component.getId('skill_guide'));
    // Trigger an out-of-range tab button (op10)
    assert(ifButton.handle(new IfButton(Component.getId('skill_guide:op10')), p));
    assert(!messages.some(m => m.includes('TODO')), `skill guide must never emit TODO: ${JSON.stringify(messages)}`);
    removePlayer(p);
});

test('Lumbridge Castle range (cooksquestrange) cooks food after Cook\'s Assistant', () => {
    const cookQuest = VarPlayerType.getId('cookquest');
    const rangeId = LocType.getId('cooksquestrange');
    const script = ScriptProvider.getByTrigger(Trigger.OPLOCU, rangeId);
    assert(script, 'cooksquestrange has oplocu script');
    const { p } = makePlayer(3211, 3215, 0);
    p.setVar(cookQuest, 2); // ^cook_complete
    const rawId = ObjType.getId('raw_shrimps');
    p.getInventory(INV).set(0, { id: rawId, count: 1 });
    p.lastUseItem = rawId;
    p.lastUseSlot = 0;
    const rangeLoc = World.getLoc(3212, 3215, 0, rangeId);
    assert(rangeLoc, 'native Lumbridge range exists at 3212,3215');
    const state = ScriptRunner.init(script, p, rangeLoc);
    p.executeScript(state, true, true);
    // attempt_cook_item opens the cook-quantity chat modal (or cooks directly)
    assert.notEqual(state.execution, ScriptState.ABORTED);
    assert(p.modalChat >= 0 || p.invTotal(INV, rawId) === 0, 'Lumbridge range dispatches to cooking');
    removePlayer(p);
});

test('Troll Romance and Underground Pass journals render fixed entries', () => {
    // Troll Romance unstarted: preserves both lines
    {
        const { p, texts } = makePlayer();
        assert(ifButton.handle(new IfButton(Component.getId('questlist:troll_love')), p));
        const body = texts.map(t => t.text).join(' ');
        assert(body.includes('I can start this quest by speaking to'), 'Troll Romance unstarted keeps first line');
        assert(body.includes('Stronghold'), 'Troll Romance unstarted keeps second line');
        removePlayer(p);
    }
    // Troll Romance complete: shows QUEST COMPLETE!
    {
        const { p, texts } = makePlayer();
        p.setVar(VarPlayerType.getId('troll_love'), 45);
        assert(ifButton.handle(new IfButton(Component.getId('questlist:troll_love')), p));
        const body = texts.map(t => t.text).join(' ');
        assert(body.includes('QUEST COMPLETE!'), 'Troll Romance complete shows QUEST COMPLETE!');
        removePlayer(p);
    }
    // Underground Pass complete: shows Regicide teaser before and struck-through after
    {
        const { p, texts } = makePlayer();
        p.setVar(VarPlayerType.getId('upass'), 10);
        assert(ifButton.handle(new IfButton(Component.getId('questlist:upass')), p));
        assert(texts.map(t => t.text).join(' ').includes('stop Tyras'), 'UPass journal shows Regicide hook');
        removePlayer(p);
    }
    {
        const { p, texts } = makePlayer();
        p.setVar(VarPlayerType.getId('upass'), 10);
        p.setVar(VarPlayerType.getId('regicide_quest'), 1);
        assert(ifButton.handle(new IfButton(Component.getId('questlist:upass')), p));
        assert(texts.map(t => t.text).join(' ').includes('sent a messenger'), 'UPass journal updates after Regicide starts');
        removePlayer(p);
    }
});

console.log(`RESULT PASS Wave 3A quest dialogue, item ops, and TODO fixes: ${passed} checks`);
process.exit(0);
