// Packed opheld1 checks for the revision-377 foods in consume_377.rs2, and
// Diango's holiday reclaim. Run after the orchestrator packs:
//   node --import tsx tests/slice3-unknowns/test_n507_n191_consume_holiday.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = process.env.HARNESS_ENGINE_DIR ?? path.resolve(content, '../engine');
const pack = path.resolve(process.env.HARNESS_PACK_DIR ?? path.join(engine, 'data/pack'));
const args = process.argv.slice(2);
const packOptionIndex = args.indexOf('--pack');
assert.ok(packOptionIndex === -1 || typeof args[packOptionIndex + 1] === 'string', '--pack requires a directory');
const requestedScriptPack = packOptionIndex === -1 ? pack : path.resolve(args[packOptionIndex + 1]);
const scriptPack = path.basename(requestedScriptPack) === 'server' ? path.dirname(requestedScriptPack) : requestedScriptPack;

function stripLineComment(line) {
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
        const character = line[index];
        if (character === '"' && line[index - 1] !== '\\') quoted = !quoted;
        if (!quoted && character === '/' && line[index + 1] === '/') return line.slice(0, index);
    }
    return line;
}

function walkRs2(dir, out) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkRs2(full, out);
        else if (entry.name.endsWith('.rs2')) out.push(full);
    }
}

const triggers = new Map();
const files = [];
walkRs2(path.join(content, 'scripts'), files);
for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
        const code = stripLineComment(line);
        for (const match of code.matchAll(/\[opheld1,[^\]]+\]/g)) {
            const key = match[0];
            const where = `${path.relative(content, file)}:${index + 1}`;
            const hits = triggers.get(key) ?? [];
            hits.push(where);
            triggers.set(key, hits);
        }
    });
}
const duplicates = [...triggers.entries()].filter(([, hits]) => hits.length > 1);
assert.deepEqual(duplicates, [], `duplicate opheld1 triggers:\n${duplicates.map(([key, hits]) => `${key} ${hits.join(', ')}`).join('\n')}`);

const diangoSource = fs.readFileSync(path.join(content, 'scripts/areas/area_draynor/scripts/diango.rs2'), 'utf8');
assert.match(diangoSource, /Want to see my toy horseys\?/);
assert.match(diangoSource, /\[label,aprilfoolshorsesalesman_option1\]/);
assert.match(diangoSource, /~openshop_activenpc/);
assert.match(diangoSource, /\[opheld1,horsey_brown\]/);

const load = async rel => (await import(pathToFileURL(path.join(engine, 'src', rel)).href)).default;
const World = await load('engine/World.ts');
const Player = await load('engine/entity/Player.ts');
const { NetworkPlayer } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/NetworkPlayer.ts')).href);
const Npc = await load('engine/entity/Npc.ts');
const { EntityLifeCycle } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/EntityLifeCycle.ts')).href);
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptRunner = await load('engine/script/ScriptRunner.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const ServerTriggerType = await load('engine/script/ServerTriggerType.ts');
const PauseHandler = await load('network/game/client/handler/ResumePauseButtonHandler.ts');
const ResumePauseButton = await load('network/game/client/model/ResumePauseButton.ts');
const { PlayerStatMap } = await import(pathToFileURL(path.join(engine, 'src/engine/entity/PlayerStat.ts')).href);
const types = {};
for (const name of ['VarPlayerType', 'VarBitType', 'VarNpcType', 'VarSharedType', 'NpcType', 'LocType', 'SeqType', 'SpotanimType', 'InvType', 'ObjType', 'FontType', 'Component', 'DbRowType', 'DbTableType', 'EnumType', 'ParamType', 'CategoryType', 'StructType', 'MesanimType']) {
    types[name] = await load(`cache/config/${name}.ts`);
    types[name].load(pack);
}
assert.ok(fs.existsSync(path.join(scriptPack, 'server/script.dat')), `full compiled server pack required at ${scriptPack}`);
assert.ok(ScriptProvider.load(scriptPack) > 0, 'ScriptProvider.load returned no compiled scripts');

const stat = name => {
    const id = PlayerStatMap.get(name);
    assert.ok(Number.isInteger(id), `missing PlayerStat ${name}`);
    return id;
};
const HITPOINTS = stat('HITPOINTS');
const FARMING = stat('FARMING');
const FISHING = stat('FISHING');
const AGILITY = stat('AGILITY');
const SLAYER = stat('SLAYER');
const RANGED = stat('RANGED');
const ATTACK = stat('ATTACK');
const STRENGTH = stat('STRENGTH');
const DEFENCE = stat('DEFENCE');
const THIEVING = stat('THIEVING');
const PRAYER = stat('PRAYER');
const MAGIC = stat('MAGIC');
const HERBLORE = stat('HERBLORE');
const MINING = stat('MINING');
const id = (kind, name) => {
    const value = types[kind].getId(name);
    assert.ok(value >= 0, `missing packed ${kind} ${name}`);
    return value;
};
const invId = id('InvType', 'inv');
const bankId = id('InvType', 'bank');
const wornId = id('InvType', 'worn');
const eatDelayVarp = id('VarPlayerType', 'eat_delay');
const actionDelayVarp = id('VarPlayerType', 'action_delay');
const yoyoUnlock = id('VarPlayerType', 'xmas_yoyo_unlocked');
const easter2005 = id('VarPlayerType', 'easter_2005');
const humanEat = id('SeqType', 'human_eat');
const multi2 = id('Component', 'multi2');
const multi3 = id('Component', 'multi3');
const diangoId = id('NpcType', 'aprilfoolshorsesalesman');
const soundIds = new Map([...fs.readFileSync(path.join(content, 'pack/synth.pack'), 'utf8').matchAll(/^(\d+)=(.+)$/gm)].map(match => [match[2].trim(), Number(match[1])]));
const eatSound = soundIds.get('eat');
const liquidSound = soundIds.get('liquid');
assert.ok(Number.isInteger(eatSound) && Number.isInteger(liquidSound), 'missing eat or liquid synth');

const obj = name => {
    const objectId = id('ObjType', name);
    const type = types.ObjType.get(objectId);
    assert.ok(type, `missing object ${name}`);
    return { name, id: objectId, type };
};
const summer = obj('summer_pie');
const halfSummer = obj('half_summer_pie');
const pieDish = obj('piedish');
const wild = obj('wild_pie');
const halfWild = obj('half_wild_pie');
const garden = obj('garden_pie');
const halfGarden = obj('half_garden_pie');
const admiral = obj('admiral_pie');
const halfAdmiral = obj('half_admiral_pie');
const tunaPotato = obj('potato_tuna+sweetcorn');
const chilliBowl = obj('bowl_chilli+carne');
const emptyBowl = obj('bowl_empty');
const bandit = obj('bandit_brew');
const rum = obj('fever_rum');
const melon = obj('watermelon');
const melonSlice = obj('watermelon_slice');
const cheese = obj('ratcatchers_poisonedcheese');
const crab = [5, 4, 3, 2, 1].map(stage => obj(`hundred_pirate_giant_crab_meat_${stage}`));
const yoyo = obj('xmas_yoyo');
const yoyoWorn = obj('xmas_yoyoworn');
const chicken = obj('rubber_chicken');

World.currentTick = 100;
World.gameMap.init();
let serial = 0;
let clock = 100;
let npcSerial = 0;
const pauseHandler = new PauseHandler();

function setTick(tick) {
    clock = tick;
    World.currentTick = tick;
}
function freshTick() {
    setTick(clock + 10);
    return clock;
}
function player(name) {
    const slot = ++serial;
    const p = new Player(`${name}_${slot}`, BigInt(slot), BigInt(slot));
    p.uid = slot;
    p.pid = slot;
    p.slot = slot;
    p.vars.fill(0);
    p.packets = [];
    p.messages = [];
    p.animations = [];
    p.write = packet => p.packets.push(packet);
    p.messageGame = text => p.messages.push(text);
    p.wrappedMessageGame = p.messageGame;
    const playAnimation = p.playAnimation;
    p.playAnimation = function (anim, delay) {
        this.animations.push({ anim, delay });
        return playAnimation.call(this, anim, delay);
    };
    p.baseLevels.fill(40);
    p.levels.fill(40);
    p.baseLevels[HITPOINTS] = 99;
    p.levels[HITPOINTS] = 40;
    p.runenergy = 0;
    p.getInventory(invId);
    return p;
}
function inventory(p, container = invId) {
    return p.getInventory(container);
}
function contents(p, container = invId) {
    return inventory(p, container).itemsFiltered.map(({ id: itemId, count }) => [itemId, count]).sort((left, right) => left[0] - right[0]);
}
function eat(p, item) {
    const script = ScriptProvider.getByTrigger(ServerTriggerType.OPHELD1, item.id, item.type.category);
    assert.ok(script, `missing packed opheld1 for ${item.name}`);
    const slot = inventory(p).getItemIndex(item.id);
    assert.notEqual(slot, -1, `${item.name} is not in the inventory`);
    p.lastItem = item.id;
    p.lastSlot = slot;
    const tick = World.currentTick;
    const result = p.runScript(ScriptRunner.init(script, p), true);
    assert.equal(result, ScriptState.FINISHED, `${item.name} opheld1 did not finish (${script.name})`);
    return { script, tick };
}
function assertPresentation(p, { sound, loops, message, count }) {
    assert.equal(p.animations.length, count, 'eat animation count');
    assert.ok(p.animations.every(entry => entry.anim === humanEat && entry.delay === 0), 'human_eat delay 0');
    const sounds = p.packets.filter(packet => packet.constructor?.name === 'SynthSound');
    assert.equal(sounds.length, count, 'consumption sound count');
    assert.ok(sounds.every(packet => packet.synth === sound && packet.loops === loops && packet.delay === 0), 'consumption sound identity');
    if (message) assert.equal(p.messages.at(-1), message);
}
function level(p, skill) {
    return p.levels[skill];
}

const summerEater = player('summer');
inventory(summerEater).add(summer.id, 1);
const firstTick = freshTick();
eat(summerEater, summer);
assert.equal(level(summerEater, HITPOINTS), 51, 'summer pie first bite heals 11');
assert.equal(level(summerEater, AGILITY), 45, 'summer pie boosts Agility by 5');
assert.equal(summerEater.runenergy, 1000, 'summer pie restores 10% run energy');
assert.deepEqual(contents(summerEater), [[halfSummer.id, 1]], 'summer pie becomes the half');
assert.equal(summerEater.vars[eatDelayVarp], firstTick, 'full pie eat delay is 0');
assert.equal(summerEater.vars[actionDelayVarp], 3, 'pie action delay is 3');
assertPresentation(summerEater, { sound: eatSound, loops: 0, message: 'You eat the summer pie.', count: 1 });
const secondTick = freshTick();
eat(summerEater, halfSummer);
assert.equal(level(summerEater, HITPOINTS), 62, 'summer pie second bite heals 11');
assert.equal(level(summerEater, AGILITY), 45, 'Agility boost does not stack past +5');
assert.equal(summerEater.runenergy, 2000, 'second bite restores another 10% run energy');
assert.deepEqual(contents(summerEater), [[pieDish.id, 1]], 'half summer pie becomes a pie dish');
assert.equal(summerEater.vars[eatDelayVarp], secondTick + 1, 'half pie eat delay is 1');
assert.equal(summerEater.vars[actionDelayVarp], 6, 'second bite adds another 3 action delay');
assert.equal(summerEater.messages.at(-1), 'You eat the half a summer pie.');

function oneBite(item, next, skill, boost, heal, message, expectedDelay = 2) {
    const p = player(item.name);
    if (skill) {
        p.baseLevels[skill] = 40;
        p.levels[skill] = 40;
    }
    inventory(p).add(item.id, 1);
    const tick = freshTick();
    eat(p, item);
    assert.equal(level(p, HITPOINTS), 40 + heal, `${item.name} heal`);
    if (skill) assert.equal(level(p, skill), 40 + boost, `${item.name} boost`);
    assert.deepEqual(contents(p), next ? [[next.id, 1]] : [], `${item.name} replacement`);
    assert.equal(p.vars[eatDelayVarp], tick + expectedDelay, `${item.name} eat delay`);
    assert.equal(p.vars[actionDelayVarp], 3, `${item.name} action delay`);
    assertPresentation(p, { sound: eatSound, loops: 0, message, count: 1 });
}

oneBite(wild, halfWild, SLAYER, 5, 11, 'You eat the wild pie.', 0);
const wildEater = player('wild-both');
inventory(wildEater).add(wild.id, 1);
freshTick();
eat(wildEater, wild);
assert.equal(level(wildEater, SLAYER), 45, 'wild pie Slayer +5');
assert.equal(level(wildEater, RANGED), 44, 'wild pie Ranged +4');
oneBite(garden, halfGarden, FARMING, 3, 6, 'You eat the garden pie.', 0);
oneBite(admiral, halfAdmiral, FISHING, 5, 8, 'You eat the admiral pie.', 0);
oneBite(tunaPotato, null, null, 0, 22, 'You eat the tuna potato.');

const bowlEater = player('bowl');
inventory(bowlEater).add(chilliBowl.id, 1);
freshTick();
eat(bowlEater, chilliBowl);
assert.equal(level(bowlEater, HITPOINTS), 45, 'chilli con carne heals 5');
assert.deepEqual(contents(bowlEater), [[emptyBowl.id, 1]], 'bowl food returns an empty bowl');
assert.equal(bowlEater.messages.at(-1), 'You eat the chilli con carne.');

const brewEater = player('brew');
brewEater.baseLevels[STRENGTH] = 50;
brewEater.levels[STRENGTH] = 50;
brewEater.baseLevels[DEFENCE] = 50;
brewEater.levels[DEFENCE] = 50;
brewEater.baseLevels[ATTACK] = 20;
brewEater.levels[ATTACK] = 20;
brewEater.baseLevels[THIEVING] = 20;
brewEater.levels[THIEVING] = 20;
inventory(brewEater).add(bandit.id, 1);
freshTick();
eat(brewEater, bandit);
assert.equal(level(brewEater, HITPOINTS), 41, 'bandit brew heals 1');
assert.equal(level(brewEater, THIEVING), 21, 'bandit brew Thieving +1');
assert.equal(level(brewEater, ATTACK), 21, 'bandit brew Attack +1');
assert.equal(level(brewEater, STRENGTH), 44, 'bandit brew Strength drain');
assert.equal(level(brewEater, DEFENCE), 44, 'bandit brew Defence drain');
assert.deepEqual(contents(brewEater), [], 'bandit brew is consumed');
assertPresentation(brewEater, { sound: liquidSound, loops: 1, message: "You drink the bandit's brew.", count: 1 });

const rumEater = player('rum');
for (const skill of [ATTACK, DEFENCE, PRAYER, RANGED, MAGIC, AGILITY, HERBLORE, STRENGTH, MINING]) {
    rumEater.baseLevels[skill] = 40;
    rumEater.levels[skill] = 40;
}
inventory(rumEater).add(rum.id, 1);
freshTick();
eat(rumEater, rum);
assert.equal(level(rumEater, HITPOINTS), 40, 'fever rum heal is not invented');
assert.equal(level(rumEater, DEFENCE), 36, 'fever rum Defence -10%');
for (const skill of [ATTACK, PRAYER, RANGED, MAGIC, AGILITY, HERBLORE]) {
    assert.equal(level(rumEater, skill), 38, 'fever rum 5% drain');
}
assert.equal(level(rumEater, STRENGTH), 43, 'fever rum Strength +3');
assert.equal(level(rumEater, MINING), 41, 'fever rum Mining +1');
assert.deepEqual(contents(rumEater), [], 'fever rum is consumed');
assertPresentation(rumEater, {
    sound: eatSound,
    loops: 0,
    message: "With a sense of impending doom you drink the 'rum'. You try very hard not to die.",
    count: 1
});

const sliceEater = player('slice');
sliceEater.baseLevels[HITPOINTS] = 80;
sliceEater.levels[HITPOINTS] = 40;
inventory(sliceEater).add(melonSlice.id, 1);
freshTick();
eat(sliceEater, melonSlice);
assert.equal(level(sliceEater, HITPOINTS), 45, 'watermelon slice heals 1+5% at 80');
assert.deepEqual(contents(sliceEater), [], 'watermelon slice is consumed');
assert.equal(sliceEater.messages.at(-1), 'You eat the slice of watermelon.');

const whole = player('whole');
inventory(whole).add(melon.id, 1);
const beforeWhole = level(whole, HITPOINTS);
freshTick();
eat(whole, melon);
assert.equal(level(whole, HITPOINTS), beforeWhole, 'a whole watermelon does not heal');
assert.deepEqual(contents(whole), [[melon.id, 1]], 'a whole watermelon is not eaten');
assert.equal(whole.animations.length, 0, 'a whole watermelon plays no eat animation');

const poisoned = player('cheese');
inventory(poisoned).add(cheese.id, 1);
freshTick();
eat(poisoned, cheese);
assert.deepEqual(contents(poisoned), [[cheese.id, 1]], 'poisoned cheese is not eaten');
assert.equal(poisoned.messages.at(-1), 'Um... let me think about this one. No! That would be stupid.');

const crabEater = player('crab');
inventory(crabEater).add(crab[0].id, 1);
for (let stage = 0; stage < crab.length; stage += 1) {
    freshTick();
    eat(crabEater, crab[stage]);
    assert.equal(level(crabEater, HITPOINTS), 42 + stage * 2, `crab stage ${5 - stage} heals 2`);
    if (stage < crab.length - 1) {
        assert.deepEqual(contents(crabEater), [[crab[stage + 1].id, 1]], `crab ${5 - stage} becomes ${4 - stage}`);
    }
}
assert.deepEqual(contents(crabEater), [], 'last crab bite is consumed');
assert.equal(crabEater.messages.at(-1), 'You eat the cooked crab meat.');

function dialoguePlayer(name) {
    const slot = ++serial;
    const p = new NetworkPlayer(name, BigInt(slot), BigInt(10000 + slot), { uuid: `offline-diango-${slot}` });
    p.pid = slot;
    p.slot = slot;
    p.uid = slot;
    p.level = 0;
    p.x = 3093;
    p.z = 3245;
    p.isActive = true;
    p.vars.fill(0);
    p.packets = [];
    p.messages = [];
    p.write = packet => p.packets.push(packet);
    p.messageGame = text => p.messages.push(String(text));
    p.wrappedMessageGame = p.messageGame;
    p.getInventory(invId);
    p.getInventory(bankId);
    p.getInventory(wornId);
    World.players[slot] = p;
    return p;
}
function startDiango(p) {
    const type = types.NpcType.get(diangoId);
    const npc = new Npc(0, 3094, 3245, type.size, type.size, EntityLifeCycle.RESPAWN, ++npcSerial, diangoId, type.blockwalk);
    npc.isActive = true;
    npc.lastMovement = -100;
    p.target = npc;
    p.targetOp = ServerTriggerType.OPNPC1 - 7;
    const script = p.getOpTrigger();
    assert.equal(script?.name, '[opnpc1,aprilfoolshorsesalesman]');
    const state = ScriptRunner.init(script, p, npc);
    p.executeScript(state, true);
    assert.notEqual(state.execution, ScriptState.ABORTED, 'Diango talk aborted on entry');
    return state;
}
function resume(p, state, choice) {
    assert.equal(state.execution, ScriptState.PAUSEBUTTON, 'expected a dialogue pause');
    if (p.modalChat === multi2 || p.modalChat === multi3) {
        const menu = p.modalChat === multi2 ? 'multi2' : 'multi3';
        p.lastCom = id('Component', `${menu}:com_${choice}`);
        assert.ok(pauseHandler.handle(new ResumePauseButton(p.lastCom), p), 'choice was rejected');
    } else {
        assert.equal(choice, null, 'a choice was supplied for a Continue pause');
        assert.ok(pauseHandler.handle(new ResumePauseButton(0), p), 'Continue was rejected');
    }
    assert.notEqual(state.execution, ScriptState.ABORTED, 'dialogue aborted after resume');
}
function advance(p, state) {
    if (state.execution === ScriptState.SUSPENDED || state.execution === ScriptState.NPC_SUSPENDED) {
        World.currentTick = Math.max(World.currentTick + 1, p.delayedUntil ?? 0);
        p.delayed = false;
        p.executeScript(state, true, true);
        return;
    }
    assert.equal(state.execution, ScriptState.PAUSEBUTTON, `unexpected dialogue state ${state.execution}`);
    resume(p, state, null);
}
function menuOf(p, state) {
    for (let steps = 0; steps < 20; steps += 1) {
        if (state.execution === ScriptState.PAUSEBUTTON && (p.modalChat === multi2 || p.modalChat === multi3)) return p.modalChat;
        advance(p, state);
    }
    assert.fail('Diango did not open a menu');
}
function finishAfterChoice(p, state, choice) {
    resume(p, state, choice);
    for (let steps = 0; state.execution !== ScriptState.FINISHED && steps < 30; steps += 1) {
        assert.notEqual(state.execution, ScriptState.ABORTED, 'Diango dialogue aborted');
        if (state.execution === ScriptState.PAUSEBUTTON && (p.modalChat === multi2 || p.modalChat === multi3)) {
            assert.fail('a second menu was not part of this case');
        }
        advance(p, state);
    }
    assert.equal(state.execution, ScriptState.FINISHED, 'Diango dialogue did not finish');
}

const ineligible = dialoguePlayer('ineligible');
const ineligibleState = startDiango(ineligible);
assert.equal(menuOf(ineligible, ineligibleState), multi2, 'a player with no holiday unlock keeps the two-option horsey menu');
finishAfterChoice(ineligible, ineligibleState, 2);
assert.deepEqual(contents(ineligible), [], 'ineligible talk gives no holiday item');

const yoyoReclaim = dialoguePlayer('yoyo');
yoyoReclaim.setVar(yoyoUnlock, 1);
const yoyoState = startDiango(yoyoReclaim);
assert.equal(menuOf(yoyoReclaim, yoyoState), multi3, 'a lost yo-yo adds the holiday check');
finishAfterChoice(yoyoReclaim, yoyoState, 3);
assert.deepEqual(contents(yoyoReclaim), [[yoyo.id, 1]], 'Diango returns the yo-yo');

function assertSkip(name, place) {
    const p = dialoguePlayer(name);
    p.setVar(yoyoUnlock, 1);
    place(p);
    const state = startDiango(p);
    assert.equal(menuOf(p, state), multi2, `${name} already owns a yo-yo, so reclaim is skipped`);
    finishAfterChoice(p, state, 2);
    assert.equal(inventory(p).getItemIndex(yoyo.id) === -1 ? 0 : 1, name === 'owned-inv' ? 1 : 0, `${name} does not receive another yo-yo`);
    if (name === 'owned-inv') assert.deepEqual(contents(p), [[yoyo.id, 1]]);
}
assertSkip('owned-inv', p => inventory(p).add(yoyo.id, 1));
assertSkip('owned-bank', p => p.invSet(bankId, yoyo.id, 1, 0));
assertSkip('owned-worn-form', p => p.invSet(wornId, yoyoWorn.id, 1, 0));

const chickenReclaim = dialoguePlayer('chicken');
chickenReclaim.setVar(easter2005, 1);
const chickenState = startDiango(chickenReclaim);
assert.equal(menuOf(chickenReclaim, chickenState), multi3, 'a lost rubber chicken adds the holiday check');
finishAfterChoice(chickenReclaim, chickenState, 3);
assert.deepEqual(contents(chickenReclaim), [[chicken.id, 1]], 'Diango returns the rubber chicken');

const chickenOwned = dialoguePlayer('chicken-owned');
chickenOwned.setVar(easter2005, 2);
inventory(chickenOwned).add(chicken.id, 1);
const chickenOwnedState = startDiango(chickenOwned);
assert.equal(menuOf(chickenOwned, chickenOwnedState), multi2, 'easter_2005 > 0 with the chicken already owned skips reclaim');
finishAfterChoice(chickenOwned, chickenOwnedState, 2);
assert.deepEqual(contents(chickenOwned), [[chicken.id, 1]], 'an owned rubber chicken is not duplicated');

console.log('PASS no duplicate opheld1 triggers');
console.log('PASS summer pie chain, wild/garden/admiral boosts, tuna potato, chilli bowl, bandit brew, fever rum, watermelon, crab bites');
console.log('PASS Diango yo-yo and rubber chicken reclaim, including owned skips');
console.log('RESULT PASS n507 n191 consume and holiday reclaim');
process.exit(0);
