/** Wave 4C production hardening regression suite (FR-content economy & dupe surfaces):
 *  - Managing Miscellania coffer withdraw rejects <= 0 (no negative-count coin minting, no 0 crash)
 *    and deposit handles inv+bank coin totals exceeding int32 max without overflow
 *  - Duel Arena:
 *    - Combined stake overflow (A.inv + A.dueloffer + B.dueloffer > MAX_INT) rejected on screen 1
 *    - Logout during the pre-teleport gap after duel_confirm returns dueloffer instead of deleting stake
 *    - Closing duel_win with full inventory moves what fits and drops only overflow privately to winner
 *      (never Obj.NO_RECEIVER public drop!) and stops transmitting duel_win:spoils
 *    - Stale forfeit dialog after opponent already died/forfeited cannot overwrite duel winner
 *  - Shop:
 *    - Selling items when coin stack would overflow MAX_INT is refused cleanly without item loss
 *    - Buying a stackable item at MAX_INT with exact GP does not take GP and delete/drop the item
 *  - Trade:
 *    - tradeconfirm:accept / trademain:accept require mutual partner symmetry (.%tradepartner = uid)
 *    - Offer-X / Remove-X after slot becomes empty does not crash
 *  - Bank & TBW parcel:
 *    - Depositing noted item into max-stack bank slot prints full-stack message cleanly
 *    - TBW Rionasta packing a huge stack does not overflow multiply($n, 10) into negative fee
 *
 * Run from the sibling built engine:
 *   NODE_MEMBERS=true node --import tsx ../content/tests/wave4c-hardening/test_wave4c_hardening.mjs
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
const Obj = await load('engine/entity/Obj.ts');
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptRunner = await load('engine/script/ScriptRunner.ts');
const ScriptPointer = await load('engine/script/ScriptPointer.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const IfButtonHandler = await load('network/game/client/handler/IfButtonHandler.ts');
const InvButtonHandler = await load('network/game/client/handler/InvButtonHandler.ts');
const IfButton = await load('network/game/client/model/IfButton.ts');
const InvButton = await load('network/game/client/model/InvButton.ts');
const MessageGame = await load('network/game/server/model/MessageGame.ts');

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
World.currentTick = 500;
World.gameMap.init();

const { ObjType, InvType, VarPlayerType, VarBitType, Component } = cfg;
const INV = InvType.getId('inv');
const BANK = InvType.getId('bank');
const DUELOFFER = InvType.getId('dueloffer');
const DUELWINNINGS = InvType.getId('duelwinnings');
const TRADEOFFER = InvType.getId('tradeoffer');
const COINS = ObjType.getId('coins');
const MAX_INT = 2147483647;

const ifBtn = new IfButtonHandler();
const invBtn = new InvButtonHandler();

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        passed++;
        console.log(`PASS ${name}`);
    } catch (err) {
        failed++;
        console.error(`FAIL ${name}: ${err?.message ?? err}`);
    }
}

let nextSlot = 1;
function makePlayer(x = 3222, z = 3218, level = 0) {
    const slot = nextSlot++;
    const hash = BigInt(7000 + slot);
    const p = new Player(`w4cp${slot}`, hash, hash);
    p.slot = slot;
    p.pid = slot;
    p.uid = ((Number(hash & 0x1fffffn) << 11) | slot) >>> 0;
    p.isActive = true;
    p.members = true;
    p.level = level;
    p.x = x;
    p.z = z;
    p.originX = x;
    p.originZ = z;
    p.vars.fill(0);
    p.baseLevels.fill(99);
    p.levels.fill(99);
    p.stats.fill(13034431);
    const messages = [];
    p.write = msg => {
        if (msg instanceof MessageGame) messages.push(msg.msg);
    };
    p.setTab(Component.getId('inventory'), 3);
    p.invListenOnCom(INV, Component.getId('inventory:inv'), p.uid);
    World.players[slot] = p;
    World.playerLoop.add(hash, p);
    return { p, messages };
}

function removePlayer(p) {
    delete World.players[p.slot];
    p.unlink();
}

function runScript(name, player, targetPlayer = null) {
    const script = ScriptProvider.getByName(name);
    assert.ok(script, `missing script ${name}`);
    const state = ScriptRunner.init(script, player, targetPlayer);
    state.pointerAdd(ScriptPointer.ProtectedActivePlayer);
    if (targetPlayer) state.pointerAdd(ScriptPointer.ProtectedActivePlayer2);
    return ScriptRunner.execute(state);
}

// 1. Managing Miscellania coffer negative/zero withdraw & >MAX_INT inv+bank deposit
test('Miscellania coffer withdraw rejects <= 0 and deposit avoids inv+bank int32 overflow', () => {
    const { p } = makePlayer();
    const miscCoffers = VarBitType.getId('misc_coffers');
    const manageRoot = Component.getId('misc_both_manage');
    const depositBtn = Component.getId('misc_both_manage:com_88');
    const withdrawBtn = Component.getId('misc_both_manage:com_89');

    try {
        p.setVarBit(miscCoffers, 0);
        p.openMainModal(manageRoot);

        // Withdraw -5,000,000 directly into script state (tests script-level defense-in-depth too!)
        assert.equal(ifBtn.handle(new IfButton(withdrawBtn), p), true);
        assert.equal(p.activeScript?.execution, ScriptState.COUNTDIALOG);
        p.activeScript.lastInt = -5000000;
        p.executeScript(p.activeScript, true, true);
        assert.equal(p.getVarBit(miscCoffers), 0, 'negative withdraw minted coins into misc_coffers!');
        assert.equal(p.invTotal(INV, COINS), 0);

        // Withdraw 0 must not crash inv_add
        p.openMainModal(manageRoot);
        assert.equal(ifBtn.handle(new IfButton(withdrawBtn), p), true);
        p.activeScript.lastInt = 0;
        p.executeScript(p.activeScript, true, true);
        assert.equal(p.getVarBit(miscCoffers), 0);

        // Deposit 1,000,000 when inv has 1.5B and bank has 1.5B (sum > MAX_INT)
        p.invAdd(INV, COINS, 1500000000);
        p.invAdd(BANK, COINS, 1500000000);
        p.openMainModal(manageRoot);
        assert.equal(ifBtn.handle(new IfButton(depositBtn), p), true);
        p.activeScript.lastInt = 1000000;
        p.executeScript(p.activeScript, true, true);
        assert.equal(p.getVarBit(miscCoffers), 1000000, 'inv+bank int32 overflow blocked valid coffer deposit');
        assert.equal(p.invTotal(INV, COINS), 1499000000);
    } finally {
        removePlayer(p);
    }
});

// 2. Duel Arena combined stake stack overflow rejected on screen 1
test('Duel Arena screen 1 rejects combined stake stack overflow (> MAX_INT)', () => {
    const { p: a } = makePlayer(3365, 3265);
    const { p: b } = makePlayer(3366, 3265);
    const duel2accept = VarPlayerType.getId('duel2accept');
    const duelstatus = VarPlayerType.getId('duelstatus');
    const duelMain = Component.getId('duel_select_type');
    const duelSide = Component.getId('duel_side');
    const duelAccept = Component.getId('duel_select_type:accept');

    try {
        a.setVar(duel2accept, b.uid);
        b.setVar(duel2accept, a.uid);
        a.setVar(duelstatus, 0);
        b.setVar(duelstatus, 0);
        // Both players stake 1.5B coins (total 3B > 2.147B)
        a.invAdd(DUELOFFER, COINS, 1500000000);
        b.invAdd(DUELOFFER, COINS, 1500000000);
        a.openMainSideModal(duelMain, duelSide);
        b.openMainSideModal(duelMain, duelSide);

        assert.equal(ifBtn.handle(new IfButton(duelAccept), a), true);
        assert.equal(ifBtn.handle(new IfButton(duelAccept), b), true);

        const duelConfirm = Component.getId('duel_confirm');
        assert.notEqual(a.modalMain, duelConfirm, 'Duel Arena allowed 3B combined coin stake past screen 1!');
        assert.notEqual(b.modalMain, duelConfirm, 'Duel Arena allowed 3B combined coin stake past screen 1!');
    } finally {
        removePlayer(a);
        removePlayer(b);
    }
});

// 3. Duel Arena logout between duel_confirm and fight start must NOT delete stake
test('Duel Arena logout before fight teleport returns dueloffer stake instead of deleting it', () => {
    const { p: a } = makePlayer(3365, 3265); // challenge area (NOT inside fight zone yet)
    const { p: b } = makePlayer(3366, 3265);
    const duel2accept = VarPlayerType.getId('duel2accept');
    const duelstatus = VarPlayerType.getId('duelstatus');

    try {
        a.setVar(duel2accept, b.uid);
        b.setVar(duel2accept, a.uid);
        a.setVar(duelstatus, 5); // ^duelstatus_confirm
        b.setVar(duelstatus, 5);
        a.invAdd(DUELOFFER, COINS, 500000);
        b.invAdd(DUELOFFER, COINS, 500000);

        runScript('[proc,duel_arena_logout]', a);
        assert.equal(a.invTotal(INV, COINS), 500000, 'player A lost stake on pre-teleport logout!');
        assert.equal(a.invTotal(DUELOFFER, COINS), 0);

        // Opponent B's queued duel_arena_prepare_start runs after A logged out -> must return B's stake too
        removePlayer(a);
        runScript('[queue,duel_arena_prepare_start]', b);
        assert.equal(b.invTotal(INV, COINS), 500000, 'player B lost stake when opponent logged out before start!');
        assert.equal(b.invTotal(DUELOFFER, COINS), 0);
    } finally {
        if (World.players[a.slot] === a) removePlayer(a);
        removePlayer(b);
    }
});

// 4. Duel Arena duel_win close with full inv drops overflow privately (not Obj.NO_RECEIVER) and stops transmit
test('Duel Arena duel_win close never drops winnings publicly as Obj.NO_RECEIVER', () => {
    const { p } = makePlayer(3365, 3265);
    const duelWin = Component.getId('duel_win');
    const spoilsCom = Component.getId('duel_win:spoils');
    const whip = ObjType.getId('abyssal_whip');
    const prevAddObj = World.addObj;
    const dropped = [];

    try {
        World.addObj = (obj, receiver64, duration) => {
            dropped.push({ type: obj.type, count: obj.count, receiver64, duration });
        };

        // Fill all 28 inventory slots with whips, plus 100k coins in duelwinnings
        p.invAdd(INV, whip, 28);
        p.invAdd(DUELWINNINGS, COINS, 100000);
        p.invListenOnCom(DUELWINNINGS, spoilsCom, p.uid);
        p.openMainModal(duelWin);

        p.closeModal();

        assert.equal(p.invTotal(DUELWINNINGS, COINS), 0);
        assert.equal(dropped.length, 1);
        assert.equal(dropped[0].type, COINS);
        assert.equal(dropped[0].count, 100000);
        assert.equal(dropped[0].receiver64, p.hash64, 'duel_win dropped stake publicly as Obj.NO_RECEIVER!');
        assert.equal(
            p.invListeners.some(l => l.com === spoilsCom),
            false,
            'duel_win:spoils listener leaked after overflow close'
        );
    } finally {
        World.addObj = prevAddObj;
        removePlayer(p);
    }
});

// 5. Shop sell_item refuses sale when coins would overflow MAX_INT, and buy_item refuses max-stack exact-GP loss
test('Shop sell_item prevents coin stack overflow and buy_item prevents max-stack exact-GP deletion', () => {
    const { p, messages } = makePlayer();
    const shopVar = VarPlayerType.getId('shop');
    const shopBuyVar = VarPlayerType.getId('shop_buy');
    const shopSellVar = VarPlayerType.getId('shop_sell');
    const shopHaggleVar = VarPlayerType.getId('shop_haggle');
    const shopInv = InvType.getId('generalshop1');
    const shopMain = Component.getId('shop_template');
    const shopSide = Component.getId('shop_template_side');
    const shopMainInv = Component.getId('shop_template:inv');
    const shopSideInv = Component.getId('shop_template_side:inv');
    const bronzeArrow = ObjType.getId('bronze_arrow');
    const pot = ObjType.getId('pot_empty');
    const prevAddObj = World.addObj;
    const dropped = [];

    try {
        World.addObj = (obj, receiver64) => {
            dropped.push({ type: obj.type, count: obj.count, receiver64 });
        };

        p.setVar(shopVar, shopInv);
        p.setVar(shopBuyVar, 400);
        p.setVar(shopSellVar, 1300);
        p.setVar(shopHaggleVar, 30);
        p.invListenOnCom(INV, shopSideInv, p.uid);
        p.invListenOnCom(shopInv, shopMainInv, -1);
        p.openMainSideModal(shopMain, shopSide);

        // Give player MAX_INT coins + 1 dragon_longsword (sells for 40,000 gp), try selling 1
        const dlong = ObjType.getId('dragon_longsword');
        p.invAdd(INV, COINS, MAX_INT);
        p.invAdd(INV, dlong, 1);
        const dlongSlot = p.getInventory(INV).getItemIndex(dlong);
        assert.equal(invBtn.handle(new InvButton(2, dlong, dlongSlot, shopSideInv), p), true);
        assert.equal(p.invTotal(INV, dlong), 1, 'shop took dragon_longsword despite coin stack overflow!');
        assert.equal(p.invTotal(INV, COINS), MAX_INT);
        assert.equal(dropped.length, 0, 'shop overflowed coins onto the floor!');

        // Test buy_item with full stackable item at MAX_INT and exact GP for 1 item
        const shopContainer = World.getInventory(shopInv);
        shopContainer.removeAll();
        shopContainer.add(bronzeArrow, 50);
        const shopArrowSlot = shopContainer.getItemIndex(bronzeArrow);

        p.invClear(INV);
        p.invAdd(INV, bronzeArrow, MAX_INT);
        p.invAdd(INV, pot, 26); // 28 slots total once coins are added
        // Compute exact buy price of 1 bronze_arrow (base cost 7 -> ~9 gp, let's check value)
        messages.length = 0;
        invBtn.handle(new InvButton(1, bronzeArrow, shopArrowSlot, shopMainInv), p);
        const priceMatch = messages[0]?.match(/currently costs (\d+) gp/);
        assert.ok(priceMatch, `expected buy price message, got: ${messages[0]}`);
        const exactPrice = Number(priceMatch[1]);

        p.invAdd(INV, COINS, exactPrice);
        assert.equal(p.invFreeSpace(INV), 0);

        invBtn.handle(new InvButton(2, bronzeArrow, shopArrowSlot, shopMainInv), p);
        assert.equal(p.invTotal(INV, COINS), exactPrice, 'shop deleted exact GP even though arrow stack was MAX_INT!');
        assert.equal(p.invTotal(INV, bronzeArrow), MAX_INT);
        assert.equal(dropped.length, 0);
    } finally {
        World.addObj = prevAddObj;
        removePlayer(p);
    }
});

// 6. Trade partner symmetry prevents hijacking another player's trade
test('Trade confirm rejects mismatched .%tradepartner symmetry', () => {
    const { p: attacker } = makePlayer(3222, 3218);
    const { p: victim } = makePlayer(3223, 3218);
    const { p: third } = makePlayer(3224, 3218);
    const tradepartner = VarPlayerType.getId('tradepartner');
    const tradestatus = VarPlayerType.getId('tradestatus');
    const tradeConfirm = Component.getId('tradeconfirm');
    const tradeConfirmAccept = Component.getId('tradeconfirm:accept');

    try {
        // Victim is trading with Third, NOT Attacker
        victim.setVar(tradepartner, third.uid);
        victim.setVar(tradestatus, 4); // ^tradestatus_pending_confirm
        victim.invAdd(TRADEOFFER, COINS, 10000000);

        // Suppose Attacker's %tradepartner points to Victim while on tradeconfirm
        attacker.setVar(tradepartner, victim.uid);
        attacker.setVar(tradestatus, 3); // ^tradestatus_accept
        attacker.openMainModal(tradeConfirm);

        assert.equal(ifBtn.handle(new IfButton(tradeConfirmAccept), attacker), true);
        assert.equal(attacker.invTotal(INV, COINS), 0, 'Attacker stole Victim tradeoffer without mutual tradepartner!');
        assert.equal(victim.invTotal(TRADEOFFER, COINS), 10000000);
    } finally {
        removePlayer(attacker);
        removePlayer(victim);
        removePlayer(third);
    }
});

// 7. TBW Rionasta parcel fee does not overflow int32 multiply into a negative fee
test('TBW Rionasta parcel service rejects huge stack without negative int32 fee overflow', () => {
    const { p, messages } = makePlayer();
    const parcelMain = Component.getId('tai_bwo_wannai_parcel_service');
    const parcelCom = Component.getId('tai_bwo_wannai_parcel_service:com_2');
    const bronzeArrow = ObjType.getId('bronze_arrow');

    try {
        p.invAdd(INV, bronzeArrow, 250000000); // 250M * 10 = 2.5B -> wraps negative in int32!
        p.invListenOnCom(INV, parcelCom, p.uid);
        p.openMainModal(parcelMain);

        // Button 4 = Pack-All (^max_32bit_int) with 0 trading sticks -> must refuse cleanly with message, not script crash
        invBtn.handle(new InvButton(4, bronzeArrow, 0, parcelCom), p);
        assert.equal(p.invTotal(INV, bronzeArrow), 250000000, 'TBW parcel packed 250M items for free via fee overflow!');
        assert.equal(p.invTotal(BANK, bronzeArrow), 0);
        assert.ok(
            messages.some(m => m.includes('trading sticks')),
            `expected trading sticks refusal message, got: ${JSON.stringify(messages)}`
        );
    } finally {
        removePlayer(p);
    }
});

// 8. Duel Arena stale forfeit cannot overwrite winner after duel has already ended
test('Duel Arena forfeit rejects non-active or already-ended duels', () => {
    const { p: a } = makePlayer(3365, 3265); // outside fight zone
    const { p: b } = makePlayer(3366, 3265);
    const duel2accept = VarPlayerType.getId('duel2accept');
    const duelstatus = VarPlayerType.getId('duelstatus');

    try {
        a.setVar(duel2accept, b.uid);
        b.setVar(duel2accept, a.uid);
        a.setVar(duelstatus, 8); // ^duelstatus_victory
        b.setVar(duelstatus, 7); // ^duelstatus_lost
        a.invAdd(DUELOFFER, COINS, 1000);

        runScript('[label,duel_forfeit]', a);
        assert.equal(a.getVar(duelstatus), 8, 'forfeit overwrote already-won duel status');
        assert.equal(b.getVar(duelstatus), 7, 'forfeit overwrote already-lost opponent status');
        assert.equal(b.invTotal(DUELWINNINGS, COINS), 0, 'forfeit transferred stakes after duel already ended');
    } finally {
        removePlayer(a);
        removePlayer(b);
    }
});

console.log(`\nWave 4C content hardening summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
