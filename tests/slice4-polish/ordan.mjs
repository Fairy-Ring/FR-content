// SLICE4-POLISH: Ordan's Blast Furnace ore shop (smithing_guild_ore_seller).
// Runs against the packed server scripts and the original map placement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BlockWalk, EntityLifeCycle, IfSetText, InvButton, InvButtonHandler, MessageGame, Npc,
  Player, ResumePauseButton, ResumePauseButtonHandler, ScriptRunner, ScriptState,
  ServerTriggerType, World, nativeNpcRows, requiredId, types, walkable
} from '../regicide-travel/runtime.mjs';

const id = (kind, name) => requiredId(types[kind], name);
const component = name => id('Component', name);
const invId = id('InvType', 'inv');
const coins = id('ObjType', 'coins');
const packets = new WeakMap();
const pause = new ResumePauseButtonHandler();
const inventoryButton = new InvButtonHandler();
let serial = 0;

// Expected values come from the cited sources, not from the compiled pack.
// CANDIDATE multipliers: OSRS Wiki Ordan r14250508 (1 Mar 2022). VERIFIED ore list and
// 100 maximum: Tip.it Blast Furnace guide, 4 Nov 2005.
const expected = {
  title: 'Ore seller.', buy: 400, sell: 1500, delta: 30,
  stock: ['copper_ore', 'tin_ore', 'iron_ore', 'mithril_ore', 'silver_ore', 'gold_ore', 'coal']
};
const constants = readFileSync(new URL('../../scripts/minigames/game_blast_furnace/configs/bf.constant', import.meta.url), 'utf8');
for (const [name, value] of [['buy', expected.buy], ['sell', expected.sell], ['delta', expected.delta]]) {
  assert.match(constants, new RegExp(`\\^bf_ordan_${name}(_multiplier)? = ${value}\\n`), `labelled ${name} constant`);
}

function player(row) {
  const n = ++serial;
  const p = new Player(`ordan_test_${n}`, BigInt(5000 + n), 0n);
  p.slot = n; p.pid = n;
  p.uid = ((Number(p.username37 & 0x1fffffn) << 11) | n) >>> 0;
  p.vars.fill(0); p.levels.fill(99); p.baseLevels.fill(99);
  p.level = row.level; p.x = row.x + 1; p.z = row.z;
  p.buildArea.originX = Math.floor(p.x / 8) * 8;
  p.buildArea.originZ = Math.floor(p.z / 8) * 8;
  World.players[n] = p;
  packets.set(p, []); p.write = packet => packets.get(p).push(packet);
  return p;
}
const text = p => packets.get(p).filter(packet => packet instanceof IfSetText || packet instanceof MessageGame)
  .map(packet => packet instanceof MessageGame ? packet.msg : packet.text).join(' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');

function run(p, npc, operation, choices = []) {
  p.target = npc; p.targetOp = operation - 7;
  const script = p.getOpTrigger();
  assert.ok(script, 'production NPC dispatch resolves the visible option');
  assert.equal(script.name, `[opnpc${operation === ServerTriggerType.OPNPC1 ? 1 : 3},smithing_guild_ore_seller]`);
  const state = ScriptRunner.init(script, p, npc);
  p.executeScript(state, true);
  const remaining = [...choices];
  for (let step = 0; state.execution !== ScriptState.FINISHED && step < 50; step++) {
    assert.equal(state.execution, ScriptState.PAUSEBUTTON, `unexpected script state ${state.execution}`);
    let selected = 0;
    const menu = [2, 3, 4, 5].find(count => p.modalChat === component(`multi${count}`));
    if (menu) {
      const wanted = remaining.shift();
      const option = packets.get(p).filter(packet => packet instanceof IfSetText)
        .findLast(packet => packet.text === wanted && types.Component.get(packet.component).rootLayer === component(`multi${menu}`));
      assert.ok(option, `missing choice ${wanted}`);
      selected = option.component; p.lastCom = selected;
    }
    assert.ok(pause.handle(new ResumePauseButton(selected), p));
  }
  assert.equal(state.execution, ScriptState.FINISHED);
  assert.deepEqual(remaining, []);
}

function opened(p) {
  assert.equal(p.modalMain, component('shop_template'), 'shop interface opens');
  assert.equal(p.modalSide, component('shop_template_side'));
  assert.ok(text(p).includes(expected.title), 'shop title');
  assert.equal(p.getVar(id('VarPlayerType', 'shop')), id('InvType', 'smithing_guild_ore_seller'));
  assert.equal(p.getVar(id('VarPlayerType', 'shop_buy')), expected.buy);
  assert.equal(p.getVar(id('VarPlayerType', 'shop_sell')), expected.sell);
  assert.equal(p.getVar(id('VarPlayerType', 'shop_haggle')), expected.delta);
  const listener = (type, com) => p.invListeners.find(entry => entry.type === type && entry.com === com);
  const shopCom = component('shop_template:inv'), playerCom = component('shop_template_side:inv');
  const stock = p.getInventoryFromListener(listener(id('InvType', 'smithing_guild_ore_seller'), shopCom));
  const held = p.getInventoryFromListener(listener(invId, playerCom));
  return { stock, held, shopCom, playerCom };
}
function button(p, com, expression, obj, slot) {
  const op = types.Component.get(com).iop.findIndex(option => expression.test(option ?? '')) + 1;
  assert.ok(op > 0, `interface option ${expression}`);
  assert.ok(inventoryButton.handle(new InvButton(op, obj, slot, com), p));
}

const rows = nativeNpcRows('smithing_guild_ore_seller');
assert.equal(rows.length, 1, 'one original Ordan placement');
const row = rows[0];
walkable([row.level, row.x, row.z], 'smithing_guild_ore_seller');
const type = types.NpcType.get(id('NpcType', 'smithing_guild_ore_seller'));
assert.equal(type.op[0], 'Talk-to'); assert.equal(type.op[2], 'Trade');
const npc = new Npc(row.level, row.x, row.z, 1, 1, EntityLifeCycle.RESPAWN, 9000, type.id, BlockWalk.NONE);
npc.isActive = true; npc.lastMovement = -100;

const config = types.InvType.get(id('InvType', 'smithing_guild_ore_seller'));
assert.deepEqual(Array.from(config.stockobj), expected.stock.map(name => id('ObjType', name)), 'seven period ores');
assert.ok(Array.from(config.stockcount).every(count => count === 100), 'stock of 100 each');

// Trade opens the shop directly.
const trader = player(row);
run(trader, npc, ServerTriggerType.OPNPC3);
const { stock, held, shopCom, playerCom } = opened(trader);
console.log('PASS Ordan Trade opens Ore seller. with 400/1500/30 and the seven ores');

// Buy one coal: the coins removed equal the shop's own quoted price, above the base value.
const coal = id('ObjType', 'coal');
held.add(coins, 100000);
packets.get(trader).length = 0;
button(trader, shopCom, /value/i, coal, stock.getItemIndex(coal));
const quoted = Number(/currently costs (\d+) gp/.exec(text(trader))?.[1]);
assert.ok(quoted > types.ObjType.get(coal).cost, `Ordan sells above base value (quoted ${quoted})`);
const before = held.getItemCount(coins);
button(trader, shopCom, /buy[^\d]*1\b/i, coal, stock.getItemIndex(coal));
assert.equal(held.getItemCount(coal), 1, 'one coal bought');
assert.equal(stock.getItemCount(coal), 99, 'shared stock drops to 99');
assert.equal(held.getItemCount(coins), before - quoted, 'charged the quoted price');

// Sell noted ore back (the period un-noting use): the shop accepts certificates of its stock.
const certCoal = id('ObjType', 'cert_coal');
held.add(certCoal, 5);
const coinsBeforeSale = held.getItemCount(coins);
button(trader, playerCom, /sell[^\d]*1\b/i, certCoal, held.getItemIndex(certCoal));
assert.equal(held.getItemCount(certCoal), 4, 'one noted coal sold');
assert.equal(stock.getItemCount(coal), 100, 'stock returns to 100');
assert.ok(held.getItemCount(coins) > coinsBeforeSale, 'paid for the noted ore');
// An item outside Ordan's stock is refused (specialist shop).
const logs = id('ObjType', 'logs');
held.add(logs, 1);
button(trader, playerCom, /sell[^\d]*1\b/i, logs, held.getItemIndex(logs));
assert.equal(held.getItemCount(logs), 1, 'logs are refused');
console.log(`PASS Ordan buy (quoted ${quoted} gp), noted-ore sale and specialist refusal`);

// Talk-to: both branches.
const talker = player(row);
run(talker, npc, ServerTriggerType.OPNPC1, ['Yes please.']);
assert.ok(text(talker).includes('Are you here to smith? Do you want to buy some ore?'));
assert.equal(opened(talker).stock, stock, 'Talk-to opens the same shared stock');
const refuser = player(row);
run(refuser, npc, ServerTriggerType.OPNPC1, ['No thanks.']);
assert.ok(text(refuser).includes("Well don't waste my time then!"));
assert.notEqual(refuser.modalMain, component('shop_template'), 'No thanks does not open the shop');
console.log('PASS Ordan Talk-to: Yes please opens the shop; No thanks ends the chat');
process.exit(0);
