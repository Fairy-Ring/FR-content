// Offline 377: route real inventory/NPC/button packets to the compiled hooks.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { engine } from '../regicide-travel/runtime.mjs';
import {
  World, ScriptState, com, id, inv, obj, load, nativeNpc, stand, showNpc,
  position, give, count, setVar, setBit, bit, run, finish, text
} from '../rfd-s1/runtime.mjs';

const { NetworkPlayer } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/NetworkPlayer.ts')).href);
const rsbuf = await import(pathToFileURL(path.join(engine, 'src/network/rsbuf/index.ts')).href);
const OpHeld = await load('network/game/client/model/OpHeld.ts');
const held = new (await load('network/game/client/handler/OpHeldHandler.ts'))();
const OpNpc = await load('network/game/client/model/OpNpc.ts');
const npc = new (await load('network/game/client/handler/OpNpcHandler.ts'))();
const IfButton = await load('network/game/client/model/IfButton.ts');
const buttons = new (await load('network/game/client/handler/IfButtonHandler.ts'))();
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const pauses = new (await load('network/game/client/handler/ResumePauseButtonHandler.ts'))();
const CloseModal = await load('network/game/client/model/CloseModal.ts');
const close = new (await load('network/game/client/handler/CloseModalHandler.ts'))();
const IfOpenOverlay = await load('network/game/server/model/IfOpenOverlay.ts');
const IfSetText = await load('network/game/server/model/IfSetText.ts');
const IfSetNpcHead = await load('network/game/server/model/IfSetNpcHead.ts');
const IfSetObject = await load('network/game/server/model/IfSetObject.ts');
const UpdateInvFull = await load('network/game/server/model/UpdateInvFull.ts');

let serial = 0;
function player() {
  const slot = ++serial;
  const p = new NetworkPlayer(`quest_ui_${slot}`, BigInt(slot), BigInt(slot), { uuid: `offline-quest-ui-${slot}` });
  Object.assign(p, { pid: slot, slot, uid: (slot << 11) | slot, isActive: true, lastMovement: 0 });
  p.packets = [];
  p.messages = [];
  p.write = packet => p.packets.push(packet);
  p.messageGame = message => p.messages.push(message);
  p.wrappedMessageGame = p.messageGame;
  setVar(p, 'tutorial', 1000);
  setVar(p, 'follower_obj', -1);
  setVar(p, 'follower_uid', -1);
  World.players[slot] = p;
  World.playerLoop.add(p.hash64, p);
  rsbuf.addPlayer(slot);
  position(p, [0, 3207, 3216]);
  run(p, '[proc,initalltabs]');
  return p;
}
function read(p, item, root) {
  const object = obj(item);
  const slot = p.getInventory(inv).getItemIndex(object);
  assert.notEqual(slot, -1, `${item} is carried`);
  assert(held.handle(new OpHeld(1, object, slot, com('inventory:inv')), p));
  assert.equal(root === 'multi4' ? p.modalChat : p.modalMain, com(root));
}
function click(p, component) {
  assert(buttons.handle(new IfButton(com(component)), p), `${component} is visible`);
}
function dismiss(p) {
  assert(close.handle(new CloseModal(), p));
  p.processQueues();
  assert.equal(p.modalMain, -1);
  assert.equal(p.modalChat, -1);
}
function talk(p, actor) {
  stand(p, actor);
  showNpc(p, actor);
  assert(npc.handle(new OpNpc(1, actor.nid), p));
  assert(p.tryInteract(true));
  assert(p.activeScript, 'the native menu opens a compiled interaction');
  return p.activeScript;
}
function continueChat(p) {
  assert(pauses.handle(new ResumePauseButton(0), p));
}
function finishDelay(p) {
  const state = p.activeScript;
  assert.equal(state.execution, ScriptState.SUSPENDED);
  World.currentTick = Math.max(World.currentTick + 1, p.delayedUntil);
  p.delayed = false;
  p.executeScript(state, true, true);
  return state;
}
function assertOverlay(p, root = null) {
  p.encodeOut();
  const events = p.packets.filter(packet => packet instanceof IfOpenOverlay);
  assert.equal(events.at(-1)?.component, root === null ? -1 : com(root));
}
function lastText(p, component) {
  return p.packets.findLast(packet => packet instanceof IfSetText && packet.component === com(component))?.text;
}
function nextInput(p) {
  p.resetEntity(false);
  World.currentTick++;
}

test('Brooch Look-at and Music scroll Read open their cached views and close', () => {
  const p = player();
  give(p, 'lost_tribe_brooch');
  give(p, 'ratcatchers_music');
  read(p, 'lost_tribe_brooch', 'inter_271');
  dismiss(p);
  nextInput(p);
  read(p, 'ratcatchers_music', 'inter_323');
  dismiss(p);
  assert.equal(count(p, 'lost_tribe_brooch'), 1);
  assert.equal(count(p, 'ratcatchers_music'), 1);
  assert.equal(p.activeScript, null);
});

test('Arena book chapters, arrows, bone art and First Page display real content', () => {
  const p = player();
  give(p, 'magictraining_arenalorebook');
  read(p, 'magictraining_arenalorebook', 'inter_314');
  assert.equal(lastText(p, 'inter_314:com_4'), 'Magic Training Arena Lore Book');
  assert.equal(lastText(p, 'inter_314:com_99'), '1');
  assert.match(lastText(p, 'inter_314:com_116'), /Creature Graveyard/);
  assert.match(text(p), /runestones intensified at the/);
  click(p, 'inter_314:com_97');
  assert.equal(lastText(p, 'inter_314:com_99'), '3');
  click(p, 'inter_314:com_95');
  assert.equal(lastText(p, 'inter_314:com_99'), '1');
  p.packets.length = 0;
  click(p, 'inter_314:com_116');
  assert.match(text(p).replace(/@\w{3}@/g, ''), /Bones to Bananas/);
  for (let spread = 0; spread < 4 && !text(p).includes('Good luck!'); spread++) {
    click(p, 'inter_314:com_97');
  }
  assert.match(text(p), /Good luck!/);
  const bones = new Set(p.packets.filter(packet => packet instanceof IfSetObject).map(packet => packet.obj));
  for (const value of [1, 2, 3, 4]) assert(bones.has(obj(`magictraining_bones${value}`)), `shows bone ${value}`);
  const lastPage = lastText(p, 'inter_314:com_99');
  click(p, 'inter_314:com_97');
  assert.equal(lastText(p, 'inter_314:com_99'), lastPage, 'no blank spread beyond the end');
  click(p, 'inter_314:com_161');
  assert.equal(lastText(p, 'inter_314:com_99'), '1');
  click(p, 'inter_314:com_3');
  assert.equal(p.modalMain, -1);
  assert.equal(buttons.handle(new IfButton(com('inter_314:com_97')), p), false);
});

test('Wise Old Man books use native reading and the Strange book section picker', () => {
  const p = player();
  for (const item of ['wom_book_1', 'wom_book_2', 'wom_chicken_book']) give(p, item);
  read(p, 'wom_book_1', 'multi4');
  assert.equal(lastText(p, 'multi4:com_0'), 'Pick a section to read:');
  click(p, 'multi4:com_3');
  assert.equal(p.modalMain, com('book'));
  assert.match(text(p), /x \+ 3y = 5/);
  click(p, 'book:close');
  assert.equal(p.modalMain, -1);
  nextInput(p);
  read(p, 'wom_book_2', 'book');
  assert.match(text(p), /Myth of the Elder-dragons/);
  dismiss(p);
  assert.equal(p.activeScript, null);
  nextInput(p);
  read(p, 'wom_chicken_book', 'book');
  const first = lastText(p, 'book:page_left_text_1');
  assert.match(first, /Many are the rumours/);
  click(p, 'book:com_86');
  assert.notEqual(lastText(p, 'book:page_left_text_1'), first);
  click(p, 'book:com_84');
  assert.equal(lastText(p, 'book:page_left_text_1'), first);
  click(p, 'book:close');
  assert.equal(p.modalMain, -1);
  assert.equal(p.activeScript, null);
});

function guideFixture() {
  const p = player();
  setBit(p, 'hundred_main_quest_var', 3); // feast frozen before this interaction
  setBit(p, '100guidevisible', 1);
  setBit(p, '100guide_prog', 1); // guest already examined; no quiz outcomes seeded
  for (const item of ['egg', 'pot_flour', 'bucket_milk']) give(p, item);
  return p;
}
const traiborn = () => nativeNpc('traiborn', rows => rows.find(row => row.level === 1 && row.x === 3112 && row.z === 3162));

test('Guide egg and flour show native UI, preserve wrong answers and release the overlay/grid', () => {
  const p = guideFixture();
  const actor = traiborn();
  let state = talk(p, actor);
  assertOverlay(p, 'inter_374');
  dismiss(p); // A close during the protected animation must not strand the overlay.
  assert.equal(p.activeScript, state);
  finishDelay(p);
  assertOverlay(p);
  assert(p.packets.some(packet => packet instanceof IfSetNpcHead && packet.npc === id('NpcType', '100guide_ahoy_velorina')));
  finish(p, state, [2]);
  assert.equal(count(p, 'egg'), 1);
  assert.equal(bit(p, '100guide_q1'), 1);
  nextInput(p);
  state = talk(p, actor);
  finish(p, state, [2]);
  assert.equal(count(p, '100guide_egg'), 1);
  nextInput(p);
  talk(p, actor);
  assert.equal(p.modalMain, com('inter_375'));
  p.updateInvs();
  const grid = p.packets.findLast(packet => packet instanceof UpdateInvFull && packet.component === com('inter_375:com_48'));
  assert(grid, 'the memory grid receives actual inventory slots');
  assert.deepEqual(grid.inv.items.map(item => item.id), [
    'ball', 'murderpaper', '100guide_potato_seed_dum', '100guide_onion_seed_dum', 'cadavaberries',
    'jangerberries', 'herring', 'salmon', 'dwellberries', '100guide_mithril_arrow_dum'
  ].map(obj));
  continueChat(p);
  assert.equal(p.modalMain, com('inter_375'), 'a chatbox Continue does not dismiss a memory grid');
  dismiss(p);
  assert.equal(p.activeScript, null);
  assert.equal(bit(p, '100guide_q2'), 0);
  assert.equal(count(p, 'pot_flour'), 1);
  nextInput(p);
  state = talk(p, actor);
  click(p, 'inter_375:com_73');
  assert.equal(p.modalMain, -1);
  assertOverlay(p, 'inter_373');
  finishDelay(p);
  assertOverlay(p);
  finish(p, state, [2]);
  assert.equal(bit(p, '100guide_tot'), 0);
  assert.equal(bit(p, '100guide_q2'), 1);
  assert.equal(count(p, 'pot_flour'), 1);
});

test('Guide milk overlay is gone before the timed prompt can be answered', () => {
  const p = guideFixture();
  setBit(p, '100guide_eggdone', 1);
  setBit(p, '100guide_flourdone', 1);
  give(p, '100guide_egg');
  give(p, '100guide_pot_flour');
  const state = talk(p, traiborn());
  assertOverlay(p, 'inter_376');
  finishDelay(p);
  assertOverlay(p);
  finish(p, state, [1]);
  assert.equal(count(p, '100guide_bucket_milk'), 1);
});

test('Wanderer dismissal keeps supplies; completed hypnosis covers teleport then clears', () => {
  const p = player();
  setBit(p, 'ics_little_var', 1);
  give(p, 'water_skin4');
  give(p, 'tinderbox');
  const wanderer = nativeNpc('ics_little_multi_wanderer');
  talk(p, wanderer);
  dismiss(p);
  assert.equal(p.overlay, -1);
  assert.equal(count(p, 'water_skin4'), 1);
  assert.equal(bit(p, 'ics_little_var'), 1);
  nextInput(p);
  const state = talk(p, wanderer);
  for (let line = 0; line < 3; line++) continueChat(p);
  assertOverlay(p, 'inter_97');
  assert.equal(bit(p, 'ics_little_var'), 1, 'no progress is committed before travel');
  dismiss(p);
  assert.equal(p.activeScript, state);
  const before = [p.x, p.z];
  finishDelay(p);
  assert.notDeepEqual([p.x, p.z], before);
  assert.equal(p.overlay, com('inter_97'), 'overlay covers the map change');
  finishDelay(p);
  assertOverlay(p);
  finish(p, state);
  assert.equal(count(p, 'water_skin4'), 0);
  assert.equal(count(p, 'tinderbox'), 0);
  assert.equal(bit(p, 'ics_little_var'), 2);
  assert.match(text(p), /wake in Sophanem/);
});

function ratOffer(lobby, catType) {
  const trainers = Array.from({ length: 2 }, () => {
    const p = player();
    run(p, '[proc,cat_spawn]', { args: [id('NpcType', catType)] });
    setBit(p, 'ratcatch_var', 127);
    run(p, '[proc,ratpits_login]');
    position(p, lobby);
    give(p, 'coins', 250);
    return p;
  });
  const [a, b] = trainers;
  // Establish the offer through the existing compiled challenge, then use only
  // incoming interface packets for the confirmation behavior under test.
  run(a, '[opplayer1,_]', { target: b });
  run(b, '[opplayer1,_]', { target: a });
  const uid = a.getVar(id('VarPlayerType', 'varp283_unused')) >>> 0;
  const host = World.getNpc(uid & 0xffff);
  assert.equal(host?.uid, uid);
  return [a, b, name => host.getVar(id('VarNpcType', `ratpits_${name}`))];
}

test('Rat Pits confirms the shown stake, rejects stale offers and honors No/close', () => {
  const [a, b, readHost] = ratOffer([0, 2660, 9622], 'kittenpet1');
  click(a, 'players_cat:com_6');
  assert.equal(a.modalMain, com('inter_372'));
  assert.match(lastText(a, 'inter_372:com_5'), /100/);
  continueChat(a);
  assert.equal(readHost('accept_a'), 0, 'a chatbox Continue cannot accept coins');
  click(b, 'players_cat:com_20');
  click(a, 'inter_372:com_1');
  assert.equal(readHost('accept_a'), 0, 'an unseen higher offer cannot be accepted');
  assert.equal(a.modalMain, com('players_cat'));
  click(a, 'players_cat:com_6');
  assert.match(lastText(a, 'inter_372:com_5'), /200/);
  click(a, 'inter_372:com_1');
  assert.equal(readHost('accept_a'), 1);
  assert.equal(count(a, 'coins'), 250, 'acceptance is not escrow');
  click(b, 'players_cat:com_6');
  click(b, 'inter_372:com_2');
  assert.equal(readHost('phase'), 3);
  assert.equal(b.modalMain, -1);
  assert.equal(count(b, 'coins'), 250);

  const [c, , closeHost] = ratOffer([0, 2909, 5076], 'growncat');
  click(c, 'players_cat:com_6');
  dismiss(c);
  assert.equal(closeHost('phase'), 3);
  assert.equal(closeHost('accept_a'), 0);
  assert.equal(count(c, 'coins'), 250);
});
