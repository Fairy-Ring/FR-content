import assert from 'node:assert/strict';
import {
  BlockWalk, EntityLifeCycle, IfSetText, MessageGame, Npc, Player,
  ScriptProvider, ScriptRunner, ScriptState, ServerTriggerType, World, requiredId, types
} from '../regicide-travel/runtime.mjs';

const packets = new WeakMap();
const id = (kind, name) => requiredId(types[kind], name);
const component = name => id('Component', name);
const invId = id('InvType', 'inv');
const wornId = id('InvType', 'worn');
let serial = 0;
let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push({ name, error: String(error.stack ?? error) });
    console.error(`FAIL ${name}: ${error}`);
  }
}

function makePlayer(x = 3222, z = 3222, level = 0) {
  const n = ++serial;
  const hash = BigInt(10000 + n);
  const p = new Player(`slice2_test_${n}`, hash, hash);
  p.slot = n;
  p.pid = n;
  p.uid = ((Number(hash & 0x1fffffn) << 11) | n) >>> 0;
  p.vars.fill(0);
  p.levels.fill(99);
  p.baseLevels.fill(99);
  p.level = level;
  p.x = x;
  p.z = z;
  p.buildArea.originX = Math.floor(p.x / 8) * 8;
  p.buildArea.originZ = Math.floor(p.z / 8) * 8;
  World.players[n] = p;
  World.playerLoop.add(hash, p);
  packets.set(p, []);
  p.write = packet => packets.get(p).push(packet);
  return p;
}

function makeNpc(debugname, x = 3223, z = 3222, level = 0) {
  const type = types.NpcType.get(id('NpcType', debugname));
  const npc = new Npc(level, x, z, 1, 1, EntityLifeCycle.RESPAWN, World.getNextNid(), type.id, BlockWalk.NONE);
  npc.isActive = true;
  npc.lastMovement = -100;
  return npc;
}

function text(p) {
  return packets.get(p)
    .filter(packet => packet instanceof IfSetText || packet instanceof MessageGame)
    .map(packet => packet instanceof MessageGame ? packet.msg : packet.text)
    .join(' ')
    .replace(/\s+/g, ' ');
}

function runTrigger(p, npc, trigger) {
  p.target = npc;
  let script;
  if (trigger === ServerTriggerType.OPNPC3) {
    p.targetOp = ServerTriggerType.OPNPC3 - 7;
    script = p.getOpTrigger();
  } else if (trigger === ServerTriggerType.APNPC3) {
    p.targetOp = ServerTriggerType.OPNPC3 - 7;
    script = p.getApTrigger();
  } else if (trigger === ServerTriggerType.OPNPC1) {
    p.targetOp = ServerTriggerType.OPNPC1 - 7;
    script = p.getOpTrigger();
  } else {
    throw new Error(`Unsupported trigger ${trigger}`);
  }
  assert.ok(script, `missing trigger ${trigger} for ${types.NpcType.get(npc.type).debugname}`);
  const state = ScriptRunner.init(script, p, npc);
  p.executeScript(state, true);
  assert.notEqual(state.execution, ScriptState.ABORTED, `script aborted: ${script.name}`);
  return state;
}

function assertShopOpened(p, expected) {
  assert.equal(p.modalMain, component('shop_template'), `shop_template open for ${expected.npc}`);
  assert.equal(p.modalSide, component('shop_template_side'), `shop_template_side open for ${expected.npc}`);
  assert.ok(text(p).includes(expected.title), `expected title "${expected.title}", got "${text(p)}"`);
  assert.equal(p.getVar(id('VarPlayerType', 'shop')), id('InvType', expected.inv), `${expected.npc} inv`);
  assert.equal(p.getVar(id('VarPlayerType', 'shop_buy')), expected.buy, `${expected.npc} buy`);
  assert.equal(p.getVar(id('VarPlayerType', 'shop_sell')), expected.sell, `${expected.npc} sell`);
  assert.equal(p.getVar(id('VarPlayerType', 'shop_haggle')), expected.delta, `${expected.npc} delta`);
}

// 1. Unconditional Trade shops (titles, inventories, multipliers)
const unconditionalShops = [
  { npc: 'magic_store_owner2', inv: 'magicguildshop2', buy: 600, sell: 1000, delta: 1, title: 'Magic Guild Store' },
  { npc: 'mourning_stores_man', inv: 'lletyageneralshop1', buy: 400, sell: 1300, delta: 30, title: 'Lletya General Store' },
  { npc: 'mourning_bow_seller', inv: 'lletyaarcheryshop1', buy: 400, sell: 1300, delta: 30, title: 'Lletya Archery Shop' },
  { npc: 'mourning_elven_cook', inv: 'lletyafoodshop1', buy: 400, sell: 1300, delta: 30, title: 'Lletya Food Store' },
  { npc: 'elid_shield_seller', inv: 'armourshopnardah', buy: 650, sell: 950, delta: 20, title: "Seddu's Adventurer's Store." },
  { npc: 'elid_general_seller', inv: 'generalshopnardah', buy: 400, sell: 1300, delta: 30, title: 'Nardah General Store.' },
  { npc: 'merchant_pies', inv: 'shop_pies', buy: 550, sell: 1000, delta: 10, title: 'Pie Shop' },
  { npc: 'pest_squire_rangeshop', inv: 'pest_archery_store', buy: 600, sell: 1000, delta: 1, title: 'Void Knight Archery Store' },
  { npc: 'pest_squire_runeshop', inv: 'pest_rune_store', buy: 600, sell: 1000, delta: 1, title: 'Void Knight Magic Store' },
  { npc: 'pest_squire_storemaster', inv: 'pest_general_store', buy: 400, sell: 1300, delta: 3, title: 'Void Knight General Store' }
];

for (const shop of unconditionalShops) {
  check(`${shop.npc}: opnpc3 opens ${shop.inv} with sourced title and multipliers`, () => {
    const p = makePlayer();
    const npc = makeNpc(shop.npc);
    runTrigger(p, npc, ServerTriggerType.OPNPC3);
    assertShopOpened(p, shop);
  });
}

// 2. Ape Atoll shops: monkey form only (no m'speak amulet required for Trade), upstream params + Daga post-MM + Tutab title
const apeShops = [
  { npc: 'mm_solihib', inv: 'mm_food_shop', buy: 500, sell: 1000, delta: 20, title: "Solihib's Food Stall" },
  { npc: 'mm_daga', inv: 'mm_scimitar_shop', buy: 500, sell: 1000, delta: 20, title: "Daga's Scimitar Smithy" },
  { npc: 'mm_tutab', inv: 'mm_magic_shop', buy: 600, sell: 1000, delta: 1, title: "Tutab's Magical Market" },
  { npc: 'mm_ifaba', inv: 'mm_general_shop', buy: 500, sell: 1000, delta: 20, title: "Ifaba's General Store" },
  { npc: 'mm_hamab', inv: 'mm_crafting_shop', buy: 500, sell: 1000, delta: 20, title: "Hamab's Crafting Emporium" }
];

const greegree = id('ObjType', 'mm_monkey_greegree_for_normal_monkey');
const mmMainVar = id('VarPlayerType', 'mm_main');

for (const shop of apeShops) {
  check(`${shop.npc}: refused in human form, opens in monkey form without m'speak amulet`, () => {
    const human = makePlayer();
    const npc = makeNpc(shop.npc);
    runTrigger(human, npc, ServerTriggerType.OPNPC3);
    assert.notEqual(human.modalMain, component('shop_template'), `${shop.npc} must refuse human form`);

    const monkey = makePlayer();
    monkey.invAdd(wornId, greegree, 1);
    runTrigger(monkey, npc, ServerTriggerType.OPNPC3);
    assertShopOpened(monkey, shop);
  });
}

check('mm_daga: unlocks mm_scimitar_shop2 (Dragon scimitar) when Monkey Madness is complete', () => {
  const monkey = makePlayer();
  monkey.invAdd(wornId, greegree, 1);
  monkey.setVar(mmMainVar, 9);
  const npc = makeNpc('mm_daga');
  runTrigger(monkey, npc, ServerTriggerType.OPNPC3);
  assertShopOpened(monkey, {
    npc: 'mm_daga',
    inv: 'mm_scimitar_shop2',
    buy: 500,
    sell: 1000,
    delta: 20,
    title: "Daga's Scimitar Smithy"
  });
});

// 3. Port Phasmatys General Store: ahoy_generalshop (100 pots, 100 buckets) + Ghostspeak gate
check('ahoy_ghost_shopkeeper: gated on Ghostspeak, opens ahoy_generalshop with 100 pots/buckets', () => {
  const noAmulet = makePlayer();
  const npc = makeNpc('ahoy_ghost_shopkeeper');
  runTrigger(noAmulet, npc, ServerTriggerType.OPNPC3);
  assert.notEqual(noAmulet.modalMain, component('shop_template'));

  const withAmulet = makePlayer();
  withAmulet.invAdd(wornId, id('ObjType', 'amulet_of_ghostspeak'), 1);
  runTrigger(withAmulet, npc, ServerTriggerType.OPNPC3);
  assertShopOpened(withAmulet, {
    npc: 'ahoy_ghost_shopkeeper',
    inv: 'ahoy_generalshop',
    buy: 400,
    sell: 1300,
    delta: 30,
    title: 'Port Phasmatys General Store'
  });
  const cfg = types.InvType.get(id('InvType', 'ahoy_generalshop'));
  assert.equal(cfg.stockobj[0], id('ObjType', 'pot_empty'));
  assert.equal(cfg.stockcount[0], 100);
  assert.equal(cfg.stockobj[1], id('ObjType', 'bucket_empty'));
  assert.equal(cfg.stockcount[1], 100);
});

// 4. Mos Le'Harmless shops: Book o' piracy gate + apnpc3 counter reach
const mosShops = [
  { npc: 'fever_pirate_two_feet_charley', inv: 'charleyshop', buy: 600, sell: 1000, delta: 20, title: "Two Feet Charley's Fish Shop.", counter: true },
  { npc: 'fever_smithing_smith', inv: 'smithsshop', buy: 600, sell: 1000, delta: 20, title: "Smithing Smith's Shop.", counter: false },
  { npc: 'fever_harpoon_joe', inv: 'joeshop', buy: 600, sell: 1000, delta: 20, title: "Harpoon Joe's House of 'Rum'.", counter: true },
  { npc: 'fever_mama_la_fiette', inv: 'joeshop', buy: 600, sell: 1000, delta: 20, title: 'The Other Inn.', counter: true },
  { npc: 'fever_dodgy_mike', inv: 'mikeshop', buy: 600, sell: 1000, delta: 20, title: "Dodgy Mike's Second Hand Clothing.", counter: true }
];
const piracyBook = id('ObjType', 'fever_piracy_book');

for (const shop of mosShops) {
  check(`${shop.npc}: requires Book o' piracy${shop.counter ? ' and supports apnpc3 across counter' : ''}`, () => {
    const noBook = makePlayer(3673, 2972);
    const npc = makeNpc(shop.npc, 3673, 2970);
    runTrigger(noBook, npc, shop.counter ? ServerTriggerType.APNPC3 : ServerTriggerType.OPNPC3);
    assert.notEqual(noBook.modalMain, component('shop_template'), `${shop.npc} must refuse without Book o' piracy`);

    const withBook = makePlayer(3673, 2972);
    withBook.invAdd(invId, piracyBook, 1);
    runTrigger(withBook, npc, shop.counter ? ServerTriggerType.APNPC3 : ServerTriggerType.OPNPC3);
    assertShopOpened(withBook, shop);
  });
}

// 5. Arnold's Eclectic Supplies: 12 stock rows + Swan Song gate + apnpc3 counter reach
check("swan_arnold: gated on Swan Song, 12 stock rows, apnpc3 across counter", () => {
  const pre = makePlayer(2330, 3689);
  const npc = makeNpc('swan_arnold', 2330, 3691);
  runTrigger(pre, npc, ServerTriggerType.APNPC3);
  assert.notEqual(pre.modalMain, component('shop_template'));

  const post = makePlayer(2330, 3689);
  post.setVar(id('VarPlayerType', 'swansong_quest'), 200);
  runTrigger(post, npc, ServerTriggerType.APNPC3);
  assertShopOpened(post, {
    npc: 'swan_arnold',
    inv: 'arnold_eclectic_supplies',
    buy: 550,
    sell: 1050,
    delta: 20,
    title: "Arnold's Eclectic Supplies."
  });
  const cfg = types.InvType.get(id('InvType', 'arnold_eclectic_supplies'));
  assert.equal(cfg.stockobj.filter(v => v >= 0).length, 12, 'Arnold has all 12 stock rows from r15318492');
});

// 6. Ali the Camel Man Trade refusal
check('feud_ali_the_discount_camel_seller: Trade prints Nothing interesting happens.', () => {
  const p = makePlayer();
  const npc = makeNpc('feud_ali_the_discount_camel_seller');
  runTrigger(p, npc, ServerTriggerType.OPNPC3);
  assert.ok(text(p).includes('Nothing interesting happens.'), `expected refusal, got "${text(p)}"`);
});

// 7. Canoe NPCs Hari & Barfy Bill Talk-To
for (const npcName of ['canoeing_hari', 'canoeing_bill']) {
  check(`${npcName}: opnpc1 opens dialogue cleanly`, () => {
    const p = makePlayer();
    const npc = makeNpc(npcName);
    const state = runTrigger(p, npc, ServerTriggerType.OPNPC1);
    assert.equal(state.execution, ScriptState.PAUSEBUTTON, `${npcName} pauses on chat dialogue`);
    assert.ok(text(p).includes('Hello there.'), `${npcName} opens with greeting`);
  });
}

// 8. N588 Miscellania subject death penalty on ai_queue3 (and not Etceteria)
check('N588: killing misc_man_1 subtracts 6 approval and sets misc_killed; misc_etc_man_1 does not', () => {
  const miscVar1 = id('VarPlayerType', 'misc_varbit_1');
  const miscVar3 = id('VarPlayerType', 'misc_varbit_3');

  const p1 = makePlayer(2517, 3859);
  p1.setVar(miscVar1, 100 << 18);
  p1.setVar(miscVar3, 0);
  const ragnar = makeNpc('misc_man_1', 2518, 3859);
  World.addNpc(ragnar, -1);
  ragnar.heroPoints.addHero(p1.hash64, 10);
  const deathScript = ScriptProvider.getByTrigger(ServerTriggerType.AI_QUEUE3, ragnar.type, -1);
  assert.ok(deathScript, 'ai_queue3,misc_man_1 must be compiled');
  const st1 = ScriptRunner.init(deathScript, ragnar);
  ragnar.executeScript(st1);
  for (let tick = 0; st1.execution === ScriptState.NPC_SUSPENDED && tick < 20; tick++) {
    World.currentTick = Math.max(World.currentTick + 1, ragnar.delayedUntil ?? 0);
    ragnar.delayed = false;
    ragnar.executeScript(st1);
  }
  p1.processQueues();
  assert.equal(st1.execution, ScriptState.FINISHED);
  const approvalAfter = (p1.getVar(miscVar1) >>> 18) & 0x7f;
  const killedAfter = (p1.getVar(miscVar3) >>> 30) & 1;
  assert.equal(approvalAfter, 94, `expected approval 94 (-6), got ${approvalAfter}`);
  assert.equal(killedAfter, 1, `expected misc_killed 1, got ${killedAfter}`);

  const p2 = makePlayer(2610, 3890);
  p2.setVar(miscVar1, 100 << 18);
  p2.setVar(miscVar3, 0);
  const arnor = makeNpc('misc_etc_man_1', 2611, 3890);
  World.addNpc(arnor, -1);
  arnor.heroPoints.addHero(p2.hash64, 10);
  const etcDeath = ScriptProvider.getByTrigger(ServerTriggerType.AI_QUEUE3, arnor.type, -1);
  assert.ok(etcDeath, 'ai_queue3,misc_etc_man_1 must be compiled');
  const st2 = ScriptRunner.init(etcDeath, arnor);
  arnor.executeScript(st2);
  for (let tick = 0; st2.execution === ScriptState.NPC_SUSPENDED && tick < 20; tick++) {
    World.currentTick = Math.max(World.currentTick + 1, arnor.delayedUntil ?? 0);
    arnor.delayed = false;
    arnor.executeScript(st2);
  }
  p2.processQueues();
  assert.equal(st2.execution, ScriptState.FINISHED);
  assert.equal((p2.getVar(miscVar1) >>> 18) & 0x7f, 100, 'Etceteria kill must not reduce approval');
  assert.equal((p2.getVar(miscVar3) >>> 30) & 1, 0, 'Etceteria kill must not set misc_killed');
});

console.log(`\nSlice2 compiled tests: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
