/** BETA-BUGS-1201 reports 3 and 4.
 *  Report 4 ("Donie's dialogue doesn't have chathead animations"): the production Donie conversation is walked
 *  through the real dialogue handlers on many seeds and random menu paths; every speech page must send a
 *  chat animation for its head and Donie's cache head model must carry the vertex groups that animation moves.
 *  Report 3 ("the bookcase with the search op to the northeast has a blocked tile", Draynor 3101,3280): the
 *  original-map facts are pinned so a later change cannot silently turn them into something else.
 * Run from the sibling built engine:
 *   NODE_MEMBERS=true node --import tsx ../content/tests/beta-bugs/test_donie_and_bookcase.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
const ResumePauseButtonHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const IfSetAnim = await load('network/game/server/model/IfSetAnim.ts');
const IfSetNpcHead = await load('network/game/server/model/IfSetNpcHead.ts');
const IfSetText = await load('network/game/server/model/IfSetText.ts');
const Model = await load('cache/graphics/Model.ts');
const map = await import(pathToFileURL(path.join(engine, 'src/engine/GameMap.ts')).href);
const { EntityLifeCycle } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/EntityLifeCycle.ts')).href);
const { BlockWalk } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/BlockWalk.ts')).href);
const cfg = {};
for (const name of ['VarPlayerType', 'VarBitType', 'VarNpcType', 'ParamType', 'NpcType', 'LocType', 'SeqType', 'InvType', 'ObjType', 'FontType', 'Component', 'DbRowType', 'DbTableType', 'EnumType', 'CategoryType', 'StructType', 'MesanimType']) {
  cfg[name] = await load(`cache/config/${name}.ts`);
  cfg[name].load('data/pack');
}
(await load('cache/config/DbTableIndex.ts')).init();
assert(ScriptProvider.load('data/pack') > 0);
World.currentTick = 100;
World.gameMap.init();
const { NpcType, SeqType, Component, LocType } = cfg;
const pause = new ResumePauseButtonHandler();
let cases = 0;
function test(name, fn) { fn(); cases++; console.log(`PASS ${name}`); }

// ---- Report 4: Donie ----
const source = fs.readFileSync(path.join(content, 'scripts/areas/area_lumbridge/scripts/gee_donie.rs2'), 'utf8');
test('every Donie/Gee speech call carries a configured <p,expression> chathead tag', () => {
  const calls = [...source.matchAll(/~chat(?:npc|player)\s*\(\s*"([^"]*)"/g)];
  assert(calls.length > 100, `parsed ${calls.length} speech calls`);
  const all = [...source.matchAll(/~chat(?:npc|player)\s*\(/g)].length;
  assert.equal(calls.length, all, 'every call has a literal string');
  for (const [, text] of calls) {
    const tag = /^<p,(\w+)>/.exec(text);
    assert(tag, `speech without a chathead tag: ${text}`);
    assert(cfg.MesanimType.getByName(tag[1]), `unknown mesanim ${tag[1]} in: ${text}`);
  }
});

const donie = NpcType.getByName('lumbridge_guide2_woman');
assert(donie, 'packed Donie');
test('Donie keeps the cache head model and it carries the vertex groups a chathead animation moves', () => {
  assert.equal(donie.name, 'Donie');
  assert.equal(donie.heads?.length, 1, 'Donie has one packed head model');
  const headName = fs.readFileSync(path.join(content, 'scripts/_unpack/377/all.npc'), 'utf8')
    .split(/\r?\n/).reduce((state, line) => {
      if (line.startsWith('[')) state.section = line.slice(1, -1);
      else if (state.section === 'lumbridge_guide2_woman' && line.startsWith('head1=')) state.head = line.slice(6);
      return state;
    }, { section: '', head: null }).head;
  assert.equal(headName, 'obj_pickpocket_guide_warrior');
  const reference = 'obj_pickpocket_guide_man'; // the head Gee uses; same body-rig labels expected
  const labelsOf = name => {
    const modelId = Number(fs.readFileSync(path.join(content, 'pack/model.pack'), 'utf8').split(/\r?\n/).map(l => l.split('=')).find(([, n]) => n === name)[0]);
    Model.unpack(modelId, fs.readFileSync(path.join(content, 'models/obj', `${name}.ob2`)));
    const model = Model.fromId(modelId);
    assert(model.vertexLabel, `${name} has vertex labels`);
    return new Set(model.vertexLabel);
  };
  const donieLabels = labelsOf(headName), geeLabels = labelsOf(reference);
  assert(donieLabels.size >= 20, 'the head is skinned into many animation groups');
  assert.deepEqual([...donieLabels].sort((a, b) => a - b), [...geeLabels].sort((a, b) => a - b), 'same label groups as the male head');
  const headId = Number(fs.readFileSync(path.join(content, 'pack/model.pack'), 'utf8').split(/\r?\n/).map(l => l.split('=')).find(([, n]) => n === headName)[0]);
  assert.equal(donie.heads[0], headId, 'the packed NPC config points at that exact cache head model');
});

function walk(seed, chooser) {
  const p = new Player('fixture_p', 1n, 0n);
  p.pid = 1; p.uid = 1; p.vars.fill(0); p.baseLevels.fill(99); p.levels.fill(99);
  const tile = { level: 0, x: 3222, z: 3218 };
  [p.level, p.x, p.z] = [0, tile.x, tile.z - 1];
  p.buildArea.originX = tile.x - 32; p.buildArea.originZ = tile.z - 32;
  const packets = [];
  p.write = message => packets.push(message);
  const n = new Npc(0, tile.x, tile.z, donie.size, donie.size, EntityLifeCycle.RESPAWN, 1, donie.id, BlockWalk.NONE);
  n.isActive = true; n.lastMovement = -100;
  p.target = n; p.targetOp = Trigger.OPNPC1 - 7;
  const script = p.getOpTrigger();
  assert.equal(script?.name, '[opnpc1,lumbridge_guide2_woman]');
  const state = ScriptRunner.init(script, p, n);
  p.executeScript(state, true);
  for (let steps = 0; steps < 220; steps++) {
    assert.notEqual(state.execution, ScriptState.ABORTED, 'Donie dialogue aborted');
    if (state.execution === ScriptState.FINISHED) return packets;
    if (state.execution === ScriptState.SUSPENDED) {
      World.currentTick = Math.max(World.currentTick + 1, p.delayedUntil);
      p.delayed = false; p.executeScript(state, true, true); continue;
    }
    assert.equal(state.execution, ScriptState.PAUSEBUTTON);
    const menu = Component.get(p.modalChat)?.comName;
    if (/^multi[2-5]$/.test(menu)) {
      const index = 1 + chooser(Number(menu.slice(5)));
      const component = Component.getId(`${menu}:com_${index}`);
      p.lastCom = component;
      assert(pause.handle(new ResumePauseButton(component), p));
    } else assert(pause.handle(new ResumePauseButton(0), p));
  }
  assert.fail('Donie conversation exceeded 220 resumes');
}

test('every page of 120 random Donie conversations sends a chat animation to a Donie head', () => {
  let seed = 12345;
  const rng = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8;
  const seen = new Set();
  let npcPages = 0, playerPages = 0;
  for (let run = 0; run < 120; run++) {
    const packets = walk(run, count => rng() % count);
    let pendingAnim = null, pendingHead = null;
    for (const message of packets) {
      if (message instanceof IfSetNpcHead) {
        assert.equal(message.npc, donie.id, 'head slot shows Donie');
        pendingHead = message.component;
      } else if (message instanceof IfSetAnim) {
        const name = SeqType.get(message.seq)?.debugname;
        assert(/^chat[a-z]+\d*$/.test(name ?? ''), `chathead sequence ${name}`);
        seen.add(name);
        pendingAnim = message.component;
      } else if (message instanceof IfSetText) {
        const com = Component.get(message.component)?.comName;
        const speech = /^(npcchat|chat)([1-4]):com_1$/.exec(com);
        if (speech) {
          assert.equal(pendingAnim, message.component - 1, `${com}: the page's head animation (com_0) precedes its name line`);
          if (speech[1] === 'npcchat') { assert.equal(pendingHead, pendingAnim, 'npc head set on the same slot'); npcPages++; } else playerPages++;
          pendingAnim = null; pendingHead = null;
        }
      }
    }
  }
  assert(npcPages > 300 && playerPages > 200, `covered ${npcPages} npc / ${playerPages} player pages`);
  assert(seen.size >= 5, `several distinct chat expressions used: ${[...seen].join(', ')}`);
});

// ---- Report 3: Draynor bookcase ----
const bookcase = LocType.getByName('bookcase2');
const chair = LocType.getByName('chair');
test('Draynor bookcase2 at 3102,3281 is original 377 map data whose only approach side is the chair tile', () => {
  const lines = fs.readFileSync(path.join(content, 'maps/m48_51.jm2'), 'utf8').split(/\r?\n/);
  assert(lines.includes(`0 30 17: ${bookcase.id} 10 1`), 'bookcase2 placement rotation 1 (3102,3281)');
  assert(lines.includes(`0 30 16: ${chair.id} 10`), 'chair placement directly south (3102,3280)');
  assert.equal(bookcase.forceapproach, 13, 'cache forceapproach: only one open side (north/west/south sides blocked)');
  assert.equal(chair.blockwalk, true, 'the cache chair blocks walking');
  assert(map.isMapBlocked(3102, 3280, 0), 'chair tile is blocked');
  // rotation 1 turns the single open side to the south: the chair tile. No other tile can search it.
  let reachable = 0;
  for (let x = 3098; x <= 3106; x++) for (let z = 3277; z <= 3285; z++) {
    if (map.isMapBlocked(x, z, 0)) continue;
    if (map.reachedLoc(0, x, z, 3102, 3281, bookcase.width, bookcase.length, 1, 1, 10, bookcase.forceapproach)) reachable++;
  }
  assert.equal(reachable, 0, 'no walkable tile can search this bookcase');
  assert.equal(map.reachedLoc(0, 3102, 3280, 3102, 3281, bookcase.width, bookcase.length, 1, 1, 10, bookcase.forceapproach), true, 'the chair tile would be the approach');
});

console.log(`Donie and bookcase compiled checks: ${cases} passed`);
process.exit(0);
