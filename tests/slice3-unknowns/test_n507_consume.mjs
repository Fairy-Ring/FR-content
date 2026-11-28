// Packed opheld1 checks for the revision-377 foods in consume_377.rs2.
// Run after the orchestrator packs:
//   node --import tsx tests/slice3-unknowns/test_n507_consume.mjs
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
const ScriptProvider = await load('engine/script/ScriptProvider.ts');
const ScriptRunner = await load('engine/script/ScriptRunner.ts');
const ScriptState = await load('engine/script/ScriptState.ts');
const ServerTriggerType = await load('engine/script/ServerTriggerType.ts');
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
const eatDelayVarp = id('VarPlayerType', 'eat_delay');
const actionDelayVarp = id('VarPlayerType', 'action_delay');
const humanEat = id('SeqType', 'human_eat');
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
const asgoldianAle = obj('hundred_dwarf_asgarnian_ale');
const hotRockCake = obj('hundred_dwarf_hot_rockcake');
const coolRockCake = obj('hundred_dwarf_cool_rockcake');
const superKebab = obj('super_kebab');

World.currentTick = 100;
World.gameMap.init();
let serial = 0;
let clock = 100;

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
    p.uid = ((slot << 11) | slot) >>> 0;
    p.pid = slot;
    p.slot = slot;
    p.isActive = true;
    World.players[slot] = p;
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
for (const skill of [ATTACK, DEFENCE, PRAYER, MAGIC, AGILITY, HERBLORE]) {
    assert.equal(level(rumEater, skill), 38, 'fever rum 5% drain (2013 oldid 175220)');
}
assert.equal(level(rumEater, RANGED), 40, 'fever rum 2013 oldid 175220 does not drain Ranged');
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

const aleRefusal = player('asgoldian-ale');
inventory(aleRefusal).add(asgoldianAle.id, 1);
freshTick();
eat(aleRefusal, asgoldianAle);
assert.deepEqual(contents(aleRefusal), [[asgoldianAle.id, 1]], 'Asgoldian ale is not consumed');
assert.equal(aleRefusal.messages.at(-1), "I don't think I'd like gold in beer thanks. Leave it for the dwarves.");

for (const cake of [hotRockCake, coolRockCake]) {
    const above2 = player(`${cake.name}-above2`);
    above2.levels[HITPOINTS] = 10;
    inventory(above2).add(cake.id, 1);
    freshTick();
    eat(above2, cake);
    assert.equal(level(above2, HITPOINTS), 9, `${cake.name} damages 1 above 2 HP`);
    assert.deepEqual(contents(above2), [[cake.id, 1]], `${cake.name} is kept after bite`);

    const at2 = player(`${cake.name}-at2`);
    at2.levels[HITPOINTS] = 2;
    inventory(at2).add(cake.id, 1);
    freshTick();
    eat(at2, cake);
    assert.equal(level(at2, HITPOINTS), 2, `${cake.name} does not damage at 2 HP`);
    assert.deepEqual(contents(at2), [[cake.id, 1]], `${cake.name} is kept at 2 HP`);
}

const kebabEater = player('super-kebab');
inventory(kebabEater).add(superKebab.id, 1);
freshTick();
eat(kebabEater, superKebab);
assert.deepEqual(contents(kebabEater), [], 'super kebab is consumed');
assert.ok(kebabEater.messages.includes('You eat the extra-hot kebab.'), 'super kebab opening line');
assert.equal(kebabEater.animations.length, 1, 'super kebab eat animation');

console.log('PASS no duplicate opheld1 triggers');
console.log('PASS summer pie chain, wild/garden/admiral boosts, tuna potato, chilli bowl, bandit brew, 2013 fever rum, watermelon, crab bites, rock cakes, super kebab, refusals');
console.log('RESULT PASS n507 consume');
process.exit(0);
