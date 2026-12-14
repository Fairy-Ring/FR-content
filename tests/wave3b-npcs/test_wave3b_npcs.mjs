/** Wave 3B regional Talk-to NPC dialogue suite (Part 1, Major Hubs — revision 377).
 *  Verifies all 110 target NPC types have compiled OPNPC1 handlers and dispatches
 *  real OpNpc packets across all 5 hubs (Ape Atoll, Mos Le'Harmless & Braindeath,
 *  H.A.M. Hideout, Zanaris, and Kharidian Desert).
 *
 *  Run from the sibling built engine:
 *    NODE_MEMBERS=true NODE_XPRATE=1 node --import tsx ../content/tests/wave3b-npcs/test_wave3b_npcs.mjs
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
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const ServerTriggerType = await load('engine/script/ServerTriggerType.ts');
const OpNpcHandler = await load('network/game/client/handler/OpNpcHandler.ts');
const OpNpc = await load('network/game/client/model/OpNpc.ts');
const ResumePauseButtonHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const MessageGame = await load('network/game/server/model/MessageGame.ts');
const IfSetText = await load('network/game/server/model/IfSetText.ts');
const IfOpenChat = await load('network/game/server/model/IfOpenChat.ts');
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
World.gameMap.init();

const { NpcType, ObjType, InvType, Component, VarPlayerType } = cfg;
const INV = InvType.getId('inv');
const WORN = InvType.getId('worn');
const SHOP_TEMPLATE = Component.getId('shop_template');

// All 110 target NPC debugnames from Wave 3B manifest (5 major hubs).
const WAVE3B_NPCS = [
    // Zanaris (7)
    'fairy', 'handsand_blaec', 'fairy_coordinator', 'fairy_mindslayer',
    'fairy_cow', 'fairy_sheep', 'fairy_chef',
    // Mos Le'Harmless & Braindeath (47)
    'pirate_irate_gardener', 'deal_50luke',
    'deal_zombie_protester_1', 'deal_zombie_protester_2', 'deal_zombie_protester_3',
    'deal_zombie_protester_4', 'deal_zombie_protester_5', 'deal_zombie_protester_6',
    'deal_pirate_a', 'deal_pirate_b', 'deal_pirate_c',
    'deal_pirate_d', 'deal_pirate_e', 'deal_pirate_f',
    'deal_brewer_1', 'deal_brewer_2', 'deal_brewer_3', 'deal_brewer_4',
    'deal_brewer_5', 'deal_brewer_6', 'deal_brewer_7', 'deal_brewer_8',
    'fever_pirate_two_feet_charley', 'fever_smithing_smith', 'fever_harpoon_joe',
    'fever_mama_la_fiette', 'fever_dodgy_mike',
    'fever_pirate_island_01', 'fever_pirate_island_02', 'fever_pirate_island_03',
    'fever_pirate_island_04', 'fever_pirate_island_05', 'fever_pirate_island_06',
    'fever_pirate_island_07', 'fever_pirate_island_08', 'fever_pirate_island_09',
    'fever_pirate_island_10',
    'fever_pirate_millitia_01', 'fever_pirate_millitia_02', 'fever_pirate_millitia_03',
    'fever_pirate_millitia_04', 'fever_pirate_millitia_05', 'fever_pirate_millitia_06',
    'fever_pirate_millitia_07', 'fever_pirate_millitia_08', 'fever_pirate_millitia_09',
    'fever_pirate_millitia_10',
    // H.A.M. Hideout (8)
    'favour_guard_male_no_beard', 'favour_guard_male_bearded', 'favour_guard_long_beard',
    'favour_male_ham_civilian', 'favour_female_ham_civilian',
    'favour_npc_floor', 'favour_npc_chair', 'favour_jimmy',
    // Kharidian Desert (15)
    'bedabin_fighter',
    'fourdiamonds_sword_bandit_1', 'fourdiamonds_sword_bandit_sitsouth',
    'fourdiamonds_sword_bandit_sitnorth', 'fourdiamonds_sword_bandit_siteast',
    'fourdiamonds_sword_bandit_sitwest', 'fourdiamonds_sword_bandit_free',
    'ics_little_worker1', 'ics_little_worker2', 'ics_little_priestdoorman',
    'neferti_the_camel',
    'elid_herbalist', 'elid_shield_seller', 'elid_general_seller',
    'enakh_aristarchus',
    // Ape Atoll (33)
    'mm_waydar_cutscene', 'mm_lumo', 'mm_bunkdo', 'mm_carado',
    'mm_karam', 'mm_karam_talker', 'mm_bunkwicket', 'mm_waymottin',
    'mm_caranock_cutscene', 'mm_dugopul', 'mm_trefaji', 'mm_aberab',
    'mm_solihib', 'mm_daga', 'mm_tutab', 'mm_ifaba', 'mm_hamab',
    'mm_hafuba', 'mm_denadu', 'mm_lofu', 'mm_kruk', 'mm_padulah',
    'mm_awowogei_cutscene', 'mm_uwogo', 'mm_murowoi', 'mm_sleeping_monkey_guard',
    'mm_monkey_child', 'mm_monkeys_uncle', 'mm_monkeys_aunt',
    'mm_elder_guard_1', 'mm_elder_guard_2', 'mm_bonzara', 'mm_monkey_minder',
];

assert.equal(WAVE3B_NPCS.length, 110, 'manifest must contain exactly 110 NPC types');

// 1. Verify EVERY NPC type in manifest has a compiled OPNPC1 handler and op1 === Talk-to.
let missingHandlers = [];
for (const debugname of WAVE3B_NPCS) {
    const id = NpcType.getId(debugname);
    assert(id !== -1, `NpcType missing: ${debugname}`);
    const type = NpcType.get(id);
    assert.equal(type.op?.[0], 'Talk-to', `${debugname} op1 must be Talk-to`);
    const script = ScriptProvider.getByTriggerSpecific(ServerTriggerType.OPNPC1, id);
    if (!script) missingHandlers.push(debugname);
}
assert.deepEqual(missingHandlers, [], `Missing OPNPC1 handlers: ${missingHandlers.join(', ')}`);
console.log(`PASS: All ${WAVE3B_NPCS.length}/110 Wave 3B NPCs have compiled OPNPC1 handlers.`);

// 2. Helper for real OpNpc packet dispatch + multi-page dialogue stepping.
const opNpcHandler = new OpNpcHandler();
const pauseHandler = new ResumePauseButtonHandler();
let nextSlot = 1;
let nextNid = 15000;

function dispatchTalk(npcDebugname, { worn = [], inv = [], varps = {}, choices = [], maxSteps = 20 } = {}) {
    const typeId = NpcType.getId(npcDebugname);
    assert(typeId !== -1, `unknown NPC ${npcDebugname}`);

    const slot = nextSlot++;
    const nid = nextNid++;
    const hash = BigInt(30000 + slot);
    const player = new Player(`w3b_${slot}`, hash, hash);
    player.slot = slot;
    player.pid = slot;
    player.uid = ((Number(hash & 0x1fffffn) << 11) | slot) >>> 0;
    player.isActive = true;
    // Open walkable tile in Lumbridge courtyard (safe collision-free tile for NPC+player adjacency)
    player.level = 0;
    player.x = 3222;
    player.z = 3218;
    player.originX = player.x;
    player.originZ = player.z;
    player.vars.fill(0);
    player.baseLevels.fill(75);
    player.levels.fill(75);

    for (const [k, v] of Object.entries(varps)) {
        const vid = VarPlayerType.getId(k);
        assert(vid !== -1, `unknown varp ${k}`);
        player.vars[vid] = v;
    }
    for (const itemName of worn) {
        const oid = ObjType.getId(itemName);
        assert(oid !== -1, `unknown worn item ${itemName}`);
        player.invAdd(WORN, oid, 1);
    }
    for (const itemName of inv) {
        const oid = ObjType.getId(itemName);
        assert(oid !== -1, `unknown inv item ${itemName}`);
        player.invAdd(INV, oid, 1);
    }

    const npc = new Npc(0, 3222, 3219, 1, 1, EntityLifeCycle.FOREVER, nid, typeId, BlockWalk.NONE);
    npc.isActive = true;

    const messages = [];
    const texts = [];
    const chats = [];
    let openedShop = false;

    player.write = packet => {
        if (packet instanceof MessageGame) messages.push(packet.msg);
        else if (packet instanceof IfSetText) texts.push(packet.text);
        else if (packet instanceof IfOpenChat) chats.push(packet.component);
        else if (packet instanceof IfOpenMainSide) openedShop = true;
    };
    player.messageGame = text => messages.push(text);

    const origGetNpc = World.getNpc;
    let playerAdded = false;
    let npcAdded = false;
    try {
        World.getNpc = (id => (id === npc.nid ? npc : origGetNpc.call(World, id)));
        rsbuf.addPlayer(player.slot);
        playerAdded = true;
        rsbuf.addNpc(npc.nid, npc.type);
        npcAdded = true;
        rsbuf.computeNpc(
            8, 0, 8, npc.nid, npc.type,
            false, false, -1, -1, true, 0, -1, -1, -1, -1, -1,
            0, 0, 0, 0, 1, 1, -1, 0, null, -1, 0, 0,
        );
        rsbuf.npcInfo(0, player.slot, 0, 0, false);
        assert.equal(rsbuf.hasNpc(player.slot, npc.nid), true, `NPC ${npcDebugname} not visible in rsbuf`);

        const accepted = opNpcHandler.handle(new OpNpc(1, npc.nid), player);
        assert.equal(accepted, true, `OpNpc(1) rejected for ${npcDebugname}`);

        // Trigger the interaction and step through dialogue pages/choices.
        let choiceIdx = 0;
        for (let step = 0; step < maxSteps; step++) {
            World.currentTick++;
            if (player.delayed && World.currentTick >= player.delayedUntil) {
                player.delayed = false;
            }
            if (player.target && !player.activeScript && !player.delayed) {
                player.processInteraction();
            }
            if (player.activeScript) {
                const state = player.activeScript;
                if (state.execution === ScriptState.PAUSEBUTTON) {
                    const buttons = player.resumeButtons;
                    let com = 0;
                    if (buttons.length > 0) {
                        com = buttons[0];
                        if (buttons.length > 1 && choiceIdx < choices.length) {
                            const picked = choices[choiceIdx++];
                            const candidate = Component.getId(`multi${buttons.length}:com_${picked}`);
                            if (buttons.includes(candidate)) {
                                com = candidate;
                            } else {
                                com = buttons[picked - 1] ?? buttons[0];
                            }
                        }
                        player.lastCom = com;
                    }
                    pauseHandler.handle(new ResumePauseButton(com), player);
                    if (player.activeScript && player.activeScript.execution === ScriptState.FINISHED) {
                        player.activeScript = null;
                    }
                } else if (!player.delayed && state.execution !== ScriptState.FINISHED && state.execution !== ScriptState.ABORTED) {
                    const res = player.runScript(state, true, true);
                    if (res === ScriptState.FINISHED) {
                        player.activeScript = null;
                    } else if (res === ScriptState.ABORTED) {
                        assert.fail(`Script aborted on ${npcDebugname}`);
                    }
                }
            }
            if (!player.target && !player.activeScript && !player.delayed) break;
        }
        if (player.activeScript) {
            assert.notEqual(player.activeScript.execution, ScriptState.ABORTED, `Script aborted on ${npcDebugname}`);
        }
    } finally {
        World.getNpc = origGetNpc;
        if (npcAdded) rsbuf.removeNpc(npc.nid);
        if (playerAdded) rsbuf.removePlayer(player.slot);
    }

    assert(!messages.includes('Nothing interesting happens.'), `${npcDebugname} fell back to "Nothing interesting happens."`);
    openedShop = openedShop || player.modalMain === SHOP_TEMPLATE;
    return { messages, texts, chats, openedShop, allText: [...texts, ...messages].join(' ') };
}

// --- Hub 1: Ape Atoll ---
{
    const rNoAmulet = dispatchTalk('mm_solihib', { worn: ['mm_monkey_greegree_for_normal_monkey'] });
    assert(/Ook|Ah/i.test(rNoAmulet.allText), `mm_solihib without amulet should chatter monkeyspeak, got: ${rNoAmulet.allText}`);
    assert(rNoAmulet.allText.includes('You cannot understand what he is saying.'), `expected cannot-understand mesbox, got: ${rNoAmulet.allText}`);

    const rWithAmulet = dispatchTalk('mm_solihib', {
        worn: ['mm_monkey_greegree_for_normal_monkey', 'mm_amulet_of_monkey_speak'],
        choices: [1],
    });
    assert(rWithAmulet.allText.includes('Would you like to buy or sell some food?'), `mm_solihib English mismatch: ${rWithAmulet.allText}`);
    assert.equal(rWithAmulet.openedShop, true, 'mm_solihib option 1 should open shop');

    const rHuman = dispatchTalk('mm_solihib', { worn: ['mm_amulet_of_monkey_speak'] });
    assert(rHuman.allText.includes('Guards! Guards! A human!'), `mm_solihib human warning mismatch: ${rHuman.allText}`);

    const rDaga = dispatchTalk('mm_daga', {
        worn: ['mm_monkey_greegree_for_normal_monkey', 'mm_amulet_of_monkey_speak'],
        choices: [1],
    });
    assert(rDaga.allText.includes('scimitars'), `mm_daga mismatch: ${rDaga.allText}`);
    assert.equal(rDaga.openedShop, true, 'mm_daga option 1 should open shop');

    const rChildNoAmulet = dispatchTalk('mm_monkey_child');
    assert(rChildNoAmulet.allText.includes('You cannot understand what he is saying.'), `mm_monkey_child no-amulet mismatch: ${rChildNoAmulet.allText}`);

    const rChildAmulet = dispatchTalk('mm_monkey_child', { worn: ['mm_amulet_of_monkey_speak'] });
    assert(rChildAmulet.allText.includes('Aunty told me not to talk to strangers'), `mm_monkey_child amulet mismatch: ${rChildAmulet.allText}`);

    const rHafuba = dispatchTalk('mm_hafuba', {
        worn: ['mm_monkey_greegree_for_normal_monkey', 'mm_amulet_of_monkey_speak'],
    });
    assert(rHafuba.allText.includes('temple of Marimbo'), `mm_hafuba mismatch: ${rHafuba.allText}`);

    const rSleepy = dispatchTalk('mm_sleeping_monkey_guard');
    assert(rSleepy.allText.includes('too sleepy to talk'), `mm_sleeping_monkey_guard mismatch: ${rSleepy.allText}`);

    const rLumo = dispatchTalk('mm_lumo', { varps: { mm_main: 3 } });
    assert(rLumo.allText.includes('10th squad'), `mm_lumo mismatch: ${rLumo.allText}`);

    const rMinder = dispatchTalk('mm_monkey_minder', { choices: [1] });
    assert(rMinder.allText.includes('Monkey Minders'), `mm_monkey_minder mismatch: ${rMinder.allText}`);

    const rBonzara = dispatchTalk('mm_bonzara', { choices: [2] });
    assert(rBonzara.allText.includes('trying to escape'), `mm_bonzara mismatch: ${rBonzara.allText}`);
    console.log('PASS: Hub 1 (Ape Atoll) real OpNpc checks.');
}

// --- Hub 2: Mos Le'Harmless & Braindeath ---
{
    const rCharleyNoBook = dispatchTalk('fever_pirate_two_feet_charley');
    assert(rCharleyNoBook.allText.includes("Book o' piracy"), `Charley without book should mention Book o' piracy: ${rCharleyNoBook.allText}`);
    assert.equal(rCharleyNoBook.openedShop, false, 'Charley without book must not open shop');

    const rCharleyBook = dispatchTalk('fever_pirate_two_feet_charley', {
        inv: ['fever_piracy_book'],
        choices: [1],
    });
    assert(rCharleyBook.allText.includes('Two Feet Charley'), `Charley with book mismatch: ${rCharleyBook.allText}`);
    assert.equal(rCharleyBook.openedShop, true, 'Charley with book option 1 should open shop');

    const rIsland = dispatchTalk('fever_pirate_island_01', { inv: ['fever_piracy_book'] });
    assert(rIsland.allText.length > 0 && !rIsland.allText.includes("Book o' piracy"), `Mos island pirate with book mismatch: ${rIsland.allText}`);

    const rMilitia = dispatchTalk('fever_pirate_millitia_01', { inv: ['fever_piracy_book'] });
    assert(rMilitia.allText.length > 0 && !rMilitia.allText.includes("Book o' piracy"), `Mos militia pirate with book mismatch: ${rMilitia.allText}`);

    const rLuke = dispatchTalk('deal_50luke');
    assert(rLuke.allText.includes('50% Luke'), `deal_50luke mismatch: ${rLuke.allText}`);

    const rProtester = dispatchTalk('deal_zombie_protester_1');
    assert(rProtester.allText.includes("'Rum'") || rProtester.allText.includes("'rum'"), `deal_zombie_protester_1 mismatch: ${rProtester.allText}`);

    const rSwab = dispatchTalk('deal_pirate_a');
    assert(rSwab.allText.length > 0, 'deal_pirate_a produced no text');

    const rBrewer = dispatchTalk('deal_brewer_1');
    assert(rBrewer.allText.length > 0, 'deal_brewer_1 produced no text');

    const rGardener = dispatchTalk('pirate_irate_gardener');
    assert(rGardener.allText.includes('flowerbeds'), `pirate_irate_gardener mismatch: ${rGardener.allText}`);
    console.log("PASS: Hub 2 (Mos Le'Harmless & Braindeath) real OpNpc checks.");
}

// --- Hub 3: H.A.M. Hideout ---
{
    const rGuardNoRobes = dispatchTalk('favour_guard_male_no_beard');
    assert(/outsider|not wearing|look like one of us/i.test(rGuardNoRobes.allText), `H.A.M. guard without robes mismatch: ${rGuardNoRobes.allText}`);

    const rGuardRobes = dispatchTalk('favour_guard_male_no_beard', { worn: ['ham_hood', 'ham_shirt'] });
    assert(/brother|sister|Humans Against Monsters|Johanhus/i.test(rGuardRobes.allText), `H.A.M. guard with robes mismatch: ${rGuardRobes.allText}`);

    const rMemberNoRobes = dispatchTalk('favour_male_ham_civilian');
    assert(/robes|recognise|Outsiders/i.test(rMemberNoRobes.allText), `H.A.M. member without robes mismatch: ${rMemberNoRobes.allText}`);

    const rMemberRobes = dispatchTalk('favour_female_ham_civilian', { worn: ['ham_robe', 'ham_cloak'] });
    assert(/fellow member|Johanhus|robes|monsters/i.test(rMemberRobes.allText), `H.A.M. member with robes mismatch: ${rMemberRobes.allText}`);

    const rChair = dispatchTalk('favour_npc_chair');
    assert(rChair.allText.includes('H.A.M.'), `favour_npc_chair mismatch: ${rChair.allText}`);

    const rJimmy = dispatchTalk('favour_jimmy');
    assert(rJimmy.allText.includes('Jimmy the Chisel'), `favour_jimmy mismatch: ${rJimmy.allText}`);
    console.log('PASS: Hub 3 (H.A.M. Hideout) real OpNpc checks.');
}

// --- Hub 4: Zanaris ---
{
    const rFairy = dispatchTalk('fairy');
    assert(rFairy.allText.length > 0, 'fairy produced no text');

    const rCoord = dispatchTalk('fairy_coordinator');
    assert(rCoord.allText.includes('nexus of the worlds'), `fairy_coordinator mismatch: ${rCoord.allText}`);

    const rGate = dispatchTalk('fairy_mindslayer');
    assert(/market|gate/i.test(rGate.allText), `fairy_mindslayer mismatch: ${rGate.allText}`);

    const rChef = dispatchTalk('fairy_chef');
    assert(rChef.allText.includes('toadstool stew'), `fairy_chef mismatch: ${rChef.allText}`);

    const rCow = dispatchTalk('fairy_cow');
    assert(/Moo/i.test(rCow.allText), `fairy_cow mismatch: ${rCow.allText}`);

    const rSheep = dispatchTalk('fairy_sheep');
    assert(/Baa/i.test(rSheep.allText), `fairy_sheep mismatch: ${rSheep.allText}`);

    const rBlaec = dispatchTalk('handsand_blaec');
    assert(rBlaec.allText.includes('sand'), `handsand_blaec mismatch: ${rBlaec.allText}`);
    console.log('PASS: Hub 4 (Zanaris) real OpNpc checks.');
}

// --- Hub 5: Kharidian Desert ---
{
    const rBedabin = dispatchTalk('bedabin_fighter');
    assert(rBedabin.allText.includes('Effendi') || rBedabin.allText.includes('Bedabin'), `bedabin_fighter mismatch: ${rBedabin.allText}`);

    const rBanditNeutral = dispatchTalk('fourdiamonds_sword_bandit_1');
    assert(rBanditNeutral.allText.length > 0 && !rBanditNeutral.allText.includes('Saradominist') && !rBanditNeutral.allText.includes('Zamorakian'),
        `neutral bandit mismatch: ${rBanditNeutral.allText}`);

    const rBanditSara = dispatchTalk('fourdiamonds_sword_bandit_1', { worn: ['monkrobetop'] });
    assert(rBanditSara.allText.includes('Saradominist filth'), `Saradomin bandit mismatch: ${rBanditSara.allText}`);

    const rBanditZam = dispatchTalk('fourdiamonds_sword_bandit_1', { worn: ['zamrobetop'] });
    assert(rBanditZam.allText.includes('Zamorakian scum'), `Zamorak bandit mismatch: ${rBanditZam.allText}`);

    const rBanditSit = dispatchTalk('fourdiamonds_sword_bandit_sitsouth');
    assert(rBanditSit.allText.length > 0, 'seated bandit produced no text');

    const rSlave = dispatchTalk('ics_little_worker1');
    assert(/labour|plague|Sophanem|High Priest/i.test(rSlave.allText), `ics_little_worker1 mismatch: ${rSlave.allText}`);

    const rPriest = dispatchTalk('ics_little_priestdoorman');
    assert(/temple|Sophanem/i.test(rPriest.allText), `ics_little_priestdoorman mismatch: ${rPriest.allText}`);

    const rNefertiNo = dispatchTalk('neferti_the_camel');
    assert(rNefertiNo.allText.includes("can't understand"), `neferti without camulet mismatch: ${rNefertiNo.allText}`);

    const rNefertiYes = dispatchTalk('neferti_the_camel', { worn: ['camulet'] });
    assert(rNefertiYes.allText.includes('speaks camel'), `neferti with camulet mismatch: ${rNefertiYes.allText}`);

    const rZahur = dispatchTalk('elid_herbalist');
    assert(rZahur.allText.includes('Zahur'), `elid_herbalist mismatch: ${rZahur.allText}`);

    const rSeddu = dispatchTalk('elid_shield_seller', { choices: [1] });
    assert(rSeddu.allText.includes("Seddu's Adventurer's Store"), `elid_shield_seller mismatch: ${rSeddu.allText}`);
    assert.equal(rSeddu.openedShop, true, 'Seddu option 1 should open shop');

    const rKazemde = dispatchTalk('elid_general_seller', { choices: [1] });
    assert(rKazemde.allText.includes('Nardah General Store'), `elid_general_seller mismatch: ${rKazemde.allText}`);
    assert.equal(rKazemde.openedShop, true, 'Kazemde option 1 should open shop');

    const rAristarchus = dispatchTalk('enakh_aristarchus');
    assert(rAristarchus.allText.includes('Aristarchus'), `enakh_aristarchus mismatch: ${rAristarchus.allText}`);
    console.log('PASS: Hub 5 (Kharidian Desert) real OpNpc checks.');
}

// --- Exhaustive real OpNpc(1) dispatch across all 110 NPC types ---
for (const debugname of WAVE3B_NPCS) {
    const res = dispatchTalk(debugname);
    assert(res.allText.length > 0, `${debugname} produced empty dialogue/message output on real OpNpc(1)`);
}
console.log(`PASS: Exhaustive real OpNpc(1) dispatch across all ${WAVE3B_NPCS.length}/110 Wave 3B NPCs (0 fallbacks, 0 aborts).`);
console.log('ALL WAVE 3B TESTS PASSED (110/110 NPCs wired, all 5 hubs verified via real OpNpc packets).');
process.exit(0);
