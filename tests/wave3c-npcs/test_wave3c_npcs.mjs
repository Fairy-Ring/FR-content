/** Wave 3C Regional Talk-to NPC Dialogue Sweep (Part 2) regression suite (revision 377).
 *  Verifies all 155 manifest NPCs have compiled OPNPC1 triggers, and dispatches real OpNpc
 *  packets (OpNpcHandler + OpNpc + ResumePauseButtonHandler) against representative NPCs
 *  across every region to prove real dialogue / shop / training / amulet / item outcomes
 *  and zero "Nothing interesting happens." fallbacks.
 *
 *  Run from the sibling built engine:
 *    NODE_MEMBERS=true NODE_XPRATE=1 node --import tsx ../content/tests/wave3c-npcs/test_wave3c_npcs.mjs
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = path.resolve(content, '../engine');
process.chdir(engine);

const load = async rel => (await import(pathToFileURL(path.join(engine, 'src', rel)).href)).default;
const World = await load('engine/World.ts');
const Player = await load('engine/entity/Player.ts');
const Npc = await load('engine/entity/Npc.ts');
const { BlockWalk } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/BlockWalk.ts')).href);
const { EntityLifeCycle } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/EntityLifeCycle.ts')).href);
const { PlayerStat } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/PlayerStat.ts')).href);
const { getExpByLevel } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/Player.ts')).href);
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptRunner = await load('engine/script/ScriptRunner.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const ServerTriggerType = await load('engine/script/ServerTriggerType.ts');
const OpNpcHandler = await load('network/game/client/handler/OpNpcHandler.ts');
const OpNpc = await load('network/game/client/model/OpNpc.ts');
const ResumePauseButtonHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const MessageGame = await load('network/game/server/model/MessageGame.ts');
const IfSetText = await load('network/game/server/model/IfSetText.ts');
const IfOpenChat = await load('network/game/server/model/IfOpenChat.ts');
const IfOpenMain = await load('network/game/server/model/IfOpenMain.ts');
const IfOpenMainSide = await load('network/game/server/model/IfOpenMainSide.ts');
const rsbuf = await import(pathToFileURL(path.join(engine, 'src/network/rsbuf/index.ts')).href);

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

const { NpcType, InvType, ObjType, Component } = cfg;
const INV = InvType.getId('inv');
const WORN = InvType.getId('worn');

// All 155 NPC debugnames from track3c-npcs.json manifest.
const WAVE3C_NPCS = [
    // Kandarin / Ardougne / Gnome
    'mournerwatchtower', 'magic_store_owner2', 'zogre_dying1', 'zogre_dying2',
    'zogre_ogre_coffin_guard', 'ogre_hunter1', 'zogre_necromancers_assistant',
    'gnome_ball_coach', 'mourner_elena_guard', 'gnome_tortoise_commander', 'gnome_tortoise_trainer',
    // Dorgeshuun / Caves
    'goblin_red_soldier_1', 'cave_goblin', 'cave_goblin2', 'cave_goblin3', 'cave_goblin4',
    // Other
    'murphy_sunk', 'gnomecheerleader', 'kennith', 'roving_golrie', 'ogre_hunter2', 'ogre_hunter3',
    'roguesden_trader', 'macro_frog_noncombat', 'shipmonk2_b', 'shipmonk2_c', 'jb_viking_dude',
    'win05_pixie_rosie', 'win05_pixie_sorcha', 'win05_pixie_cait', 'win05_pixie_cormac',
    'win05_pixie_fionn', 'win05_pixie_donnacha', 'win05_pixie_ronan',
    // Asgarnia / Falador / Port Sarim / Draynor
    'grillknight', 'wom_bankguard', 'man4_for_musa_point',
    'sarim_pub_drinker_1', 'sarim_pub_drinker_2', 'sarim_pub_sitting_patron',
    'jail_guard_sleeping', 'jail_guard_lookout', 'shipmonk1_b', 'shipmonk1_c',
    'risingsun_barmaid3', 'falador_workman_young', 'falador_workman_fat',
    'falador_doric_area_man1', 'falador_doric_area_man2', 'falador_doric_area_man3',
    'falador_doric_area_man4', 'falador_doric_area_guard',
    // Tirannwn / Lletya
    'elf_overpass_guard', 'mourning_stores_man', 'mourning_bow_seller', 'mourning_elven_cook',
    'mourning_town_elf_1', 'mourning_town_elf_2', 'mourning_town_elf_3', 'mourning_town_elf_4',
    'mourning_town_elf_5', 'mourning_elf_kid_1', 'mourning_elf_kid_2',
    // Fremennik / Piscatoris / Mountain Camp
    'mdaughter_rockslide_guard', 'mdaughter_ancientrock_guard',
    'mdaughter_camp_male1', 'mdaughter_camp_male2',
    'mdaughter_camp_female1', 'mdaughter_camp_female2', 'mdaughter_camp_female3',
    'viking_askelapen_dagganoth_mountain', 'handsand_reeso',
    'swan_colonist_1', 'swan_colonist_2', 'swan_colonist_3',
    // Keldagrim / Rat Pits
    'dwarf_rock_actual_demon', 'vc_the_beast', 'vc_bellemorde', 'vc_bones',
    'vc_dwarf_rich2', 'vc_dwarf_poor1', 'vc_dwarf_poor2', 'vc_dwarf_poor3', 'vc_dwarf_poor4',
    'vc_gertrudescat', 'vc_gambler_rich4', 'vc_gambler_woman1', 'vc_gambler_woman2',
    'vc_gambler_woman3', 'vc_gambler_poor1', 'vc_gambler_poor2',
    // Burgh de Rott & Morytania
    'barrows_oldman', 'burgh_vilager_leader', 'burgh_villager_0',
    'burgh_vilager_1', 'burgh_vilager_2', 'burgh_vilager_3', 'burgh_vilager_4',
    'burgh_vilager_5', 'burgh_vilager_6', 'burgh_vilager_7',
    'burgh_villager_child1', 'burgh_villager_child2', 'burgh_villager_child3', 'burgh_villager_child4',
    'burgh_farmer', 'burgh_bed_man_wife',
    'burgh_vilager_sit1', 'burgh_vilager_sit2', 'burgh_vilager_sit3', 'burgh_vilager_sit4',
    'burgh_vilager_rat_1', 'burgh_vilager_rat_2', 'burgh_vilager_rat_3',
    // Mage Training Arena & Dorgeshuun Mine
    'cave_goblin_miner', 'cave_goblin_miner2', 'cave_goblin_miner3', 'cave_goblin_miner4',
    'cave_goblin_guard1', 'cave_goblin_guard2', 'cave_goblin_miner2_mining', 'cave_goblin_miner4_mining',
    'magictraining_guard_tele', 'magictraining_guard_alchem',
    'magictraining_guard_encha', 'magictraining_guard_grave',
    'magictraining_ghost_shoes', 'magictraining_ghost_shoes2',
    'magictraining_ghost_shoes3', 'magictraining_ghost_shoes4',
    // Misthalin / Lumbridge / Varrock
    'lumbridge_guide', 'merchant_pies', 'draul_leptoc', 'phillipa',
    'ali_leaflet_dropper', 'millie_the_miller', 'gillie_the_milkmaid',
    // TzHaar
    'tzhaar_merchant_equipment', 'tzhaar_merchant_oreandgem', 'tzhaar_merchant_rune',
    'tzhaar_guard_spawningpool', 'tzhaar_guard_border',
    // Pest Control
    'pest_voidknight_1', 'pest_voidknight_2', 'pest_voidknight_3', 'pest_voidknight_4',
    'pest_squire_1', 'pest_squire_2', 'pest_squire_3', 'pest_squire_4',
    'pest_squire_rangeshop', 'pest_squire_blacksmith', 'pest_squire_runeshop',
    'pest_squire_storemaster', 'pest_squire_lander',
];

assert.equal(new Set(WAVE3C_NPCS).size, 155, 'manifest must contain exactly 155 distinct NPCs');

// 1. Exhaustive compiled OPNPC1 trigger coverage check for all 155 NPCs.
for (const debugname of WAVE3C_NPCS) {
    const id = NpcType.getId(debugname);
    assert(id >= 0, `NpcType ${debugname} missing from pack`);
    const type = NpcType.get(id);
    assert.equal(type.op?.[0], 'Talk-to', `NpcType ${debugname} (${id}) op1 is not Talk-to`);
    const script = ScriptProvider.getByTrigger(ServerTriggerType.OPNPC1, id, type.category);
    assert(script !== null, `NpcType ${debugname} (${id}) missing compiled OPNPC1 handler`);
}
console.log(`PASS 1/3: All ${WAVE3C_NPCS.length} Wave 3C NPC types have compiled OPNPC1 triggers.`);

// 2. Real OpNpc packet dispatch + script execution across every region & mechanic.
const opNpcHandler = new OpNpcHandler();
const pauseHandler = new ResumePauseButtonHandler();
let nextSlot = 1;

function talkToNpc(debugname, opts = {}) {
    const { choices = [], setup = null, maxSteps = 30 } = opts;
    const npcTypeId = NpcType.getId(debugname);
    assert(npcTypeId >= 0, `unknown npc ${debugname}`);
    const slot = nextSlot++;
    const player = new Player(`w3cp${slot}`, BigInt(30000 + slot), BigInt(30000 + slot));
    player.pid = slot;
    player.uid = slot;
    player.slot = slot;
    player.x = 8;
    player.z = 8;
    player.level = 0;
    player.vars.fill(0);
    player.baseLevels.fill(99);
    player.levels.fill(99);
    for (let s = 0; s < player.stats.length; s++) {
        player.stats[s] = getExpByLevel(99);
    }
    if (setup) setup(player);

    const npc = new Npc(0, 8, 8, 1, 1, EntityLifeCycle.FOREVER, slot, npcTypeId, BlockWalk.NONE);
    npc.isActive = true;

    const packets = [];
    player.write = packet => {
        packets.push(packet);
    };

    const originalGetNpc = World.getNpc;
    let playerAdded = false;
    let npcAdded = false;
    try {
        World.getNpc = npcSlot => (npcSlot === npc.nid ? npc : null);
        rsbuf.addPlayer(player.slot);
        playerAdded = true;
        rsbuf.addNpc(npc.nid, npc.type);
        npcAdded = true;
        rsbuf.computeNpc(
            npc.x, npc.z, npc.level, npc.nid, npc.type,
            false, false, -1, -1, true, 0, -1, -1, -1, -1, -1,
            0, 0, 0, 0, 1, 1, -1, 0, null, -1, 0, 0
        );
        rsbuf.npcInfo(0, player.slot, 0, 0, false);
        assert.equal(rsbuf.hasNpc(player.slot, npc.nid), true, `${debugname} not visible to player`);

        const accepted = opNpcHandler.handle(new OpNpc(1, npc.nid), player);
        assert.equal(accepted, true, `OpNpcHandler rejected OP1 on ${debugname}`);

        const script = player.getOpTrigger();
        assert(script !== null, `OpNpcHandler did not resolve OP1 script for ${debugname}`);
        player.executeScript(ScriptRunner.init(script, player, npc), true);

        let choiceIdx = 0;
        let steps = 0;
        while (player.activeScript && steps < maxSteps) {
            steps++;
            const state = player.activeScript;
            if (state.execution === ScriptState.PAUSEBUTTON) {
                const buttons = player.resumeButtons;
                if (buttons.length > 0) {
                    const pick = choiceIdx < choices.length ? choices[choiceIdx++] : buttons.length;
                    assert(pick >= 1 && pick <= buttons.length, `${debugname}: choice ${pick} out of bounds (1..${buttons.length})`);
                    player.lastCom = buttons[pick - 1];
                }
                const resumed = pauseHandler.handle(new ResumePauseButton(), player);
                assert.equal(resumed, true, `${debugname}: ResumePauseButtonHandler rejected pause resume`);
            } else {
                break;
            }
        }
    } finally {
        World.getNpc = originalGetNpc;
        if (npcAdded) rsbuf.removeNpc(npc.nid);
        if (playerAdded) rsbuf.removePlayer(player.slot);
    }

    const texts = packets.filter(p => p instanceof IfSetText).map(p => p.text);
    const messages = packets.filter(p => p instanceof MessageGame).map(p => p.msg);
    const openedChats = packets.filter(p => p instanceof IfOpenChat).map(p => p.component);
    const openedMains = packets.filter(p => p instanceof IfOpenMain).map(p => p.component);
    const openedMainSides = packets.filter(p => p instanceof IfOpenMainSide).map(p => ({ main: p.main, side: p.side }));
    const allText = [...texts, ...messages].join(' ');

    assert(!messages.includes('Nothing interesting happens.'), `${debugname} fell back to "Nothing interesting happens."`);
    assert(
        texts.length > 0 || messages.length > 0 || openedChats.length > 0 || openedMains.length > 0 || openedMainSides.length > 0,
        `${debugname} produced zero dialogue/message/interface output`
    );
    return { player, npc, packets, texts, messages, openedChats, openedMains, openedMainSides, allText };
}

const SHOP_TEMPLATE = Component.getId('shop_template');
const VOID_TRAINING = Component.getId('void_knights_training');

let liveChecks = 0;
function check(label, fn) {
    fn();
    liveChecks++;
}

// --- Misthalin / Lumbridge / Varrock ---
check('lumbridge_guide', () => {
    const r = talkToNpc('lumbridge_guide', { choices: [1, 2] });
    assert(/Phileas|Lumbridge Guide/i.test(r.allText), `lumbridge_guide missing greeting: ${r.allText}`);
    assert(/Cook|Father Aereck|Duke Horacio/i.test(r.allText), `lumbridge_guide missing Lumbridge quests: ${r.allText}`);
    assert(!/Grand Exchange|Home Teleport/i.test(r.allText), `lumbridge_guide leaked post-2006 text: ${r.allText}`);
});

check('millie_the_miller', () => {
    const r = talkToNpc('millie_the_miller', { choices: [3] });
    assert(/Mill Lane Mill/i.test(r.allText), `millie missing mill intro: ${r.allText}`);
    assert(/hopper/i.test(r.allText) && /flour bin/i.test(r.allText) && /pot/i.test(r.allText), `millie missing milling steps: ${r.allText}`);
});

check('gillie_the_milkmaid', () => {
    const r = talkToNpc('gillie_the_milkmaid', { choices: [2] });
    assert(/Gillie/i.test(r.allText) && /dairy cow/i.test(r.allText) && /bucket/i.test(r.allText), `gillie missing milking advice: ${r.allText}`);
});

check('merchant_pies opens Pie Shop', () => {
    const r = talkToNpc('merchant_pies', { choices: [1] });
    assert.equal(r.player.modalMain, SHOP_TEMPLATE, 'merchant_pies did not open shop_template');
    assert(r.texts.includes('Pie Shop'), `merchant_pies missing Pie Shop title: ${r.texts}`);
});

check('ali_leaflet_dropper gives flyer', () => {
    const r = talkToNpc('ali_leaflet_dropper', { choices: [1] });
    const flyerId = ObjType.getId('leaflet_dropper_flyer');
    assert.equal(r.player.invTotal(INV, flyerId), 1, 'ali_leaflet_dropper did not add leaflet_dropper_flyer');
});

check('draul_leptoc and phillipa', () => {
    assert(/barging into my house/i.test(talkToNpc('draul_leptoc').allText));
    assert(/Draul/i.test(talkToNpc('phillipa').allText));
});

// --- Pest Control ---
check('pest_voidknight_1 opens void_knights_training', () => {
    const r = talkToNpc('pest_voidknight_1', { choices: [3] });
    assert.equal(r.player.modalMain, VOID_TRAINING, 'pest_voidknight_1 option 3 did not open void_knights_training');
});

check('pest_squire_1 and pest_squire_lander', () => {
    assert(/Void Knights/i.test(talkToNpc('pest_squire_1', { choices: [2] }).allText));
    assert(/combat level 40/i.test(talkToNpc('pest_squire_lander', { choices: [2] }).allText));
});

check('pest_squire_rangeshop opens archery store', () => {
    const r = talkToNpc('pest_squire_rangeshop', { choices: [1] });
    assert.equal(r.player.modalMain, SHOP_TEMPLATE, 'pest_squire_rangeshop did not open shop');
    assert(r.texts.includes('Void Knight Archery Store'));
});

// --- TzHaar ---
check('tzhaar_merchant_equipment opens equipment shop', () => {
    const r = talkToNpc('tzhaar_merchant_equipment', { choices: [1] });
    assert(/JalYt/i.test(r.allText), 'tzhaar_merchant_equipment missing JalYt greeting');
    assert.equal(r.player.modalMain, SHOP_TEMPLATE, 'tzhaar_merchant_equipment did not open shop');
});

check('tzhaar_guard_border and tzhaar_guard_spawningpool', () => {
    assert(/JalYt/i.test(talkToNpc('tzhaar_guard_border', { choices: [1] }).allText));
    assert(/birthing pools|eggs/i.test(talkToNpc('tzhaar_guard_spawningpool').allText));
});

// --- Mage Training Arena ---
check('MTA four room guardians explain their rooms', () => {
    assert(/Telekinetic Grab/i.test(talkToNpc('magictraining_guard_tele', { choices: [1] }).allText));
    assert(/cupboards/i.test(talkToNpc('magictraining_guard_alchem', { choices: [1] }).allText));
    assert(/Enchant/i.test(talkToNpc('magictraining_guard_encha', { choices: [1] }).allText));
    assert(/Bones to Bananas/i.test(talkToNpc('magictraining_guard_grave', { choices: [1] }).allText));
});

check('magictraining_ghost_shoes respects Ghostspeak amulet', () => {
    const without = talkToNpc('magictraining_ghost_shoes');
    assert(/Woooo wooo/i.test(without.allText), `expected Woooo wooo without ghostspeak: ${without.allText}`);

    const withAmulet = talkToNpc('magictraining_ghost_shoes', {
        setup: p => p.invAdd(WORN, ObjType.getId('amulet_of_ghostspeak'), 1),
    });
    assert(/Mage Training Arena/i.test(withAmulet.allText), `expected intelligible ghost text with ghostspeak: ${withAmulet.allText}`);
    assert(!/Woooo wooo/i.test(withAmulet.allText), 'should not say Woooo wooo when wearing ghostspeak');
});

// --- Tirannwn / Lletya ---
check('Lletya shopkeepers open their shops', () => {
    for (const [npc, title] of [
        ['mourning_stores_man', 'Lletya General Store'],
        ['mourning_bow_seller', 'Lletya Archery Shop'],
        ['mourning_elven_cook', 'Lletya Food Store'],
    ]) {
        const r = talkToNpc(npc, { choices: [1] });
        assert.equal(r.player.modalMain, SHOP_TEMPLATE, `${npc} did not open shop`);
        assert(r.texts.includes(title), `${npc} missing shop title ${title}`);
    }
});

check('elf_overpass_guard and mourning_town_elf_1', () => {
    assert(/Arandar|Tirannwn/i.test(talkToNpc('elf_overpass_guard', { choices: [1] }).allText));
    assert(/Lletya/i.test(talkToNpc('mourning_town_elf_1').allText));
});

// --- Burgh de Rott & Morytania ---
check('barrows_oldman and Burgh de Rott villagers', () => {
    assert(/Barrows|spade/i.test(talkToNpc('barrows_oldman', { choices: [1] }).allText));
    assert(/Burgh de Rott/i.test(talkToNpc('burgh_vilager_leader').allText));
    assert(/rats/i.test(talkToNpc('burgh_vilager_rat_1').allText));
});

// --- Dorgeshuun / Caves ---
check('cave_goblin, cave_goblin_miner, goblin_red_soldier_1', () => {
    assert(/Dorgeshuun|surface-dweller/i.test(talkToNpc('cave_goblin').allText));
    assert(/silver|Mistag|lantern/i.test(talkToNpc('cave_goblin_miner').allText));
    assert(/General Bentnoze/i.test(talkToNpc('goblin_red_soldier_1').allText));
});

// --- Asgarnia / Falador / Port Sarim / Draynor ---
check('wom_bankguard, jail_guard_sleeping, risingsun_barmaid3, shipmonk1_b', () => {
    assert(/Draynor Bank|partyhat/i.test(talkToNpc('wom_bankguard', { choices: [1] }).allText));
    assert(/fast asleep/i.test(talkToNpc('jail_guard_sleeping').allText));
    assert(/Asgarnian Ale/i.test(talkToNpc('risingsun_barmaid3', { choices: [4] }).allText));
    assert(/holy Entrana/i.test(talkToNpc('shipmonk1_b', { choices: [1] }).allText));
});

// --- Kandarin / Ardougne / Gnome ---
check('magic_store_owner2 opens Magic Guild Store', () => {
    const r = talkToNpc('magic_store_owner2', { choices: [1] });
    assert.equal(r.player.modalMain, SHOP_TEMPLATE, 'magic_store_owner2 did not open shop');
    assert(r.texts.includes('Magic Guild Store'));
});

check('mournerwatchtower, gnome_ball_coach, zogre_ogre_coffin_guard', () => {
    assert(/King Lathas|quarantine/i.test(talkToNpc('mournerwatchtower').allText));
    assert(/Gnome Ball/i.test(talkToNpc('gnome_ball_coach', { choices: [1] }).allText));
    assert(/Jiggig|zogres/i.test(talkToNpc('zogre_ogre_coffin_guard').allText));
});

// --- Keldagrim / Rat Pits ---
check('vc_gertrudescat respects Catspeak amulet', () => {
    const without = talkToNpc('vc_gertrudescat');
    assert(/Meow/i.test(without.allText), `expected Meow without catspeak: ${without.allText}`);

    const withAmulet = talkToNpc('vc_gertrudescat', {
        setup: p => p.invAdd(WORN, ObjType.getId('ics_little_amulet_of_catspeak'), 1),
    });
    assert(/Gertrude/i.test(withAmulet.allText), `expected intelligible cat speech with catspeak: ${withAmulet.allText}`);
});

check('vc_dwarf_poor1, vc_gambler_rich4, dwarf_rock_actual_demon', () => {
    assert(/rat keeper|Keldagrim/i.test(talkToNpc('vc_dwarf_poor1').allText));
    assert(/rat|cat|catch/i.test(talkToNpc('vc_gambler_rich4').allText));
    assert(/Arzinian Being/i.test(talkToNpc('dwarf_rock_actual_demon').allText));
});

// --- Fremennik / Piscatoris / Misc ---
check('roguesden_trader gates shop at 50 Agility & 50 Thieving', () => {
    const low = talkToNpc('roguesden_trader', {
        choices: [1],
        setup: p => {
            p.baseLevels[PlayerStat.AGILITY] = 40;
            p.levels[PlayerStat.AGILITY] = 40;
            p.baseLevels[PlayerStat.THIEVING] = 40;
            p.levels[PlayerStat.THIEVING] = 40;
        },
    });
    assert(/level 50 Agility and level 50 Thieving/i.test(low.allText), `expected 50/50 refusal: ${low.allText}`);
    assert.equal(low.player.modalMain, -1, 'low-level player should not open Martin Thwait shop');

    const high = talkToNpc('roguesden_trader', { choices: [1] });
    assert.equal(high.player.modalMain, SHOP_TEMPLATE, 'high-level player did not open Martin Thwait shop');
});

check('Fremennik, Piscatoris, Sea Slug, Entrana return, Frog, Pixies', () => {
    assert(/Chieftain Hamal/i.test(talkToNpc('mdaughter_rockslide_guard').allText));
    assert(/Piscatoris/i.test(talkToNpc('swan_colonist_1').allText));
    assert(/Askeladden|Waterbirth/i.test(talkToNpc('viking_askelapen_dagganoth_mountain').allText));
    assert(/interested in talking/i.test(talkToNpc('kennith').allText));
    assert(/Ribbit/i.test(talkToNpc('macro_frog_noncombat').allText));
    assert(/leave holy Entrana/i.test(talkToNpc('shipmonk2_b', { choices: [2] }).allText));
    assert(/Diango/i.test(talkToNpc('win05_pixie_rosie').allText));
});

console.log(`PASS 2/3: Executed ${liveChecks} targeted real-OpNpc scenario assertions across all Wave 3C regions.`);

// 3. Exhaustive live OpNpc(1) dispatch against ALL 155 manifest NPCs (every single one must respond with real output and zero "Nothing interesting happens.").
for (const debugname of WAVE3C_NPCS) {
    talkToNpc(debugname);
}
console.log(`PASS 3/3: Exhaustively dispatched real OpNpc(1) packets against all ${WAVE3C_NPCS.length}/155 Wave 3C NPCs with zero "Nothing interesting happens." fallbacks.`);
process.exit(0);
