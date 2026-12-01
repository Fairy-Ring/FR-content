// SLICE4-POLISH N496: skill guide integrity and the revision-377 additions.
// Every guide family opens from the stats tab, every category button renders its
// packed rows, and the new rows agree with the server data that enforces them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = process.env.HARNESS_ENGINE_DIR ?? path.resolve(content, '../engine');
const pack = path.join(engine, 'data/pack');
const load = async relative => import(pathToFileURL(path.join(engine, 'src', relative)).href);
const defaultExport = async relative => (await load(relative)).default;
const World = await defaultExport('engine/World.ts');
const Player = await defaultExport('engine/entity/Player.ts');
const ScriptProvider = await defaultExport('engine/script/ScriptProvider.ts');
const types = {};
for (const name of ['VarPlayerType', 'VarBitType', 'VarNpcType', 'VarSharedType', 'ParamType', 'ObjType', 'LocType', 'NpcType', 'InvType', 'CategoryType', 'EnumType', 'StructType', 'SeqType', 'SpotanimType', 'MesanimType', 'DbTableType', 'DbRowType', 'Component', 'FontType']) {
  types[name] = await defaultExport(`cache/config/${name}.ts`);
  types[name].load(pack);
}
(await defaultExport('cache/config/DbTableIndex.ts')).init();
assert(ScriptProvider.load(pack) > 0, 'build the full sibling engine pack first');
const IfButton = await defaultExport('network/game/client/model/IfButton.ts');
const buttonHandler = new (await defaultExport('network/game/client/handler/IfButtonHandler.ts'))();
const id = (kind, name) => {
  const value = types[kind].getId(name);
  assert(value >= 0, `missing packed ${kind} ${name}`);
  return value;
};
const col = (tableName, field) => {
  const table = types.DbTableType.get(id('DbTableType', tableName));
  const index = table.columnNames.indexOf(field);
  assert(index >= 0, `${tableName}:${field}`);
  return [table, index];
};
function field(row, tableName, name, index = 0) {
  const [table, column] = col(tableName, name);
  return row.columnValues[column] ? row.getValue(column, index) : table.getDefault(column);
}
function count(row, tableName, name) {
  const [, column] = col(tableName, name);
  return row.columnValues[column]?.length ?? 0;
}
const unlocks = row => Array.from({ length: count(row, 'skill_guides', 'unlock') / 2 }, (_, i) => field(row, 'skill_guides', 'unlock', i));
const row = name => {
  const value = types.DbRowType.getByName(name);
  assert(value, `dbrow ${name}`);
  return value;
};
const has = (guide, level, text) => assert(unlocks(row(guide)).some(([l, t]) => l === level && t === text), `${guide}: ${level} ${text}`);

// Tracked 377 identity maps: inventories must already exist (no new inventory id),
// icons must be original objects.
const tracked = file => new Map(fs.readFileSync(path.join(content, 'pack', file), 'utf8').trim().split('\n').map(line => {
  const split = line.indexOf('=');
  return [line.slice(split + 1), Number(line.slice(0, split))];
}));
const originalInventories = tracked('inv.pack');
const originalObjects = new Set(tracked('obj.pack').values());

// 1. Every guide family and category resolves, fits the cache interface and keeps icons aligned.
const families = types.DbRowType.getInTable(id('DbTableType', 'skill_guide_ops'));
let categories = 0;
for (const family of families) {
  const ops = count(family, 'skill_guide_ops', 'op') / 2;
  assert(ops >= 1 && ops <= 10, `${family.debugname}: 1..10 category buttons`);
  for (let i = 0; i < ops; i++) {
    const [caption, guideId] = field(family, 'skill_guide_ops', 'op', i);
    assert(caption.length > 0, `${family.debugname}: caption`);
    const guide = types.DbRowType.get(guideId);
    assert(guide && guide.tableId === id('DbTableType', 'skill_guides'), `${family.debugname} op ${i}: resolves to a guide row`);
    const rows = unlocks(guide);
    assert(rows.length >= 1 && rows.length <= 40, `${guide.debugname}: 1..40 rows`);
    let previous = 0;
    for (const [level] of rows) {
      if (level === -1) continue;
      assert(level >= previous && level >= 1 && level <= 99, `${guide.debugname}: ascending levels`);
      previous = level;
    }
    const [inventoryId] = field(guide, 'skill_guides', 'inv');
    if (inventoryId !== -1) {
      const inventory = types.InvType.get(inventoryId);
      assert(originalInventories.has(inventory.debugname), `${guide.debugname}: ${inventory.debugname} is an original 377 inventory identity`);
      for (let slot = 0; slot < (inventory.stockobj?.length ?? 0); slot++) {
        if (!inventory.stockcount[slot]) continue;
        assert(originalObjects.has(inventory.stockobj[slot]), `${guide.debugname} slot ${slot}: original object`);
        assert(slot < rows.length, `${guide.debugname}: icon ${slot} has a row`);
      }
    }
    categories++;
  }
}
console.log(`PASS ${families.length} guide families, ${categories} categories: resolved rows, <=10 buttons, <=40 rows, original inventories and icons`);

// 2. Real stats-tab dispatch and every category button for every enabled skill.
let serial = 0;
function player() {
  const slot = ++serial;
  const p = new Player(`slice4guide${slot}`, BigInt(slot), BigInt(slot));
  p.pid = slot; p.slot = slot; p.uid = ((slot << 11) | slot) >>> 0;
  p.isActive = true; p.level = 0; p.x = 3222; p.z = 3218;
  p.vars.fill(0); p.baseLevels.fill(99); p.levels.fill(99);
  p.setVar(id('VarPlayerType', 'tutorial'), 1000);
  p.packets = []; p.messages = [];
  p.write = packet => p.packets.push(packet);
  p.messageGame = text => p.messages.push(String(text));
  p.wrappedMessageGame = p.messageGame;
  World.players[slot] = p;
  return p;
}
function press(p, component) {
  p.packets.length = 0;
  assert.equal(buttonHandler.handle(new IfButton(id('Component', component)), p), true, component);
  assert.equal(p.activeScript, null, `${component}: no script left suspended`);
}
const sentTexts = p => new Map(p.packets.filter(packet => packet.constructor.name === 'IfSetText').map(packet => [packet.component, packet.text]));
// The engine repeats the row colour after each embedded line break; compare plain text.
const stripColour = text => text.replace(/@\w{3}@/g, '');
const buttons = { attack: 'attack', ranged: 'ranged', magic: 'magic', prayer: 'prayer', agility: 'agility', herblore: 'herblore', thieving: 'thieving', crafting: 'crafting', runecraft: 'runecrafting', mining: 'mining', smithing: 'smithing', fishing: 'fishing', cooking: 'cooking', firemaking: 'firemaking', woodcutting: 'woodcutting', fletching: 'fletching', slayer: 'slayer', farming: 'farming' };
let pages = 0;
for (const [family, stat] of Object.entries(buttons)) {
  const familyRow = row(family === 'runecraft' ? 'skill_guide_runecrafting' : `skill_guide_${family === 'attack' ? 'combat' : family}`);
  const ops = count(familyRow, 'skill_guide_ops', 'op') / 2;
  const p = player();
  p.tabs[1] = types.Component.get(id('Component', `stats:${stat}`)).rootLayer;
  press(p, `stats:${stat}`);
  for (let page = 0; page < ops; page++) {
    if (page > 0) press(p, `skill_guide:op${page + (ops < 7 ? 2 : 1)}`);
    const guide = types.DbRowType.get(field(familyRow, 'skill_guide_ops', 'op', page)[1]);
    const sent = sentTexts(p);
    assert.equal(sent.get(id('Component', 'skill_guide:skill_name')), `@dre@${field(guide, 'skill_guides', 'name')}`, `${guide.debugname}: header`);
    for (const [index, [level, text]] of unlocks(guide).entries()) {
      assert.equal(stripColour(sent.get(id('Component', `skill_guide:text${index + 1}`))), text, `${guide.debugname}: text ${index}`);
      assert.equal(stripColour(sent.get(id('Component', `skill_guide:level${index + 1}`))), level === -1 ? '' : String(level), `${guide.debugname}: level ${index}`);
    }
    assert.equal(p.modalMain, id('Component', 'skill_guide'), `${guide.debugname}: guide modal open`);
    assert.equal(p.messages.length, 0, `${guide.debugname}: no fallback message`);
    pages++;
  }
}
console.log(`PASS ${Object.keys(buttons).length} stats buttons open and all ${pages} category pages render their packed rows`);

// 3. Key revision-377 additions and their agreement with the enforcing server data.
assert.deepEqual(unlocks(row('skill_guide_agility_courses')).map(([level]) => level), [1, 30, 35, 48, 52, 60], 'Tip.It 27 Apr 2006 course levels');
has('skill_guide_agility_courses', 30, 'Members: Agility Pyramid.');
has('skill_guide_agility_courses', 48, 'Members: Ape Atoll agility course.');
has('skill_guide_agility_courses', 60, 'Members: Werewolf agility course.');
const ape = fs.readFileSync(path.join(content, 'scripts/skill_agility/configs/ape_atoll_course.constant'), 'utf8');
assert.match(ape, /\^ape_atoll_level = 48\n/, 'guide matches the Ape Atoll gate');
const shortcutLevels = unlocks(row('skill_guide_agility_shortcuts')).map(([level]) => level);
assert.deepEqual(shortcutLevels, [5, 10, 12, 15, 16, 20, 21, 22, 26, 29, 30, 31, 33, 34, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 51, 58, 59, 61, 62, 64, 65, 66, 68, 70, 71, 80, 81, 85], 'the 38 Tip.It shortcut levels');
has('skill_guide_combat_attack', 70, 'Members: Abyssal whip.');
has('skill_guide_combat_attack', 70, 'Members: Barrows weapons.');
has('skill_guide_combat_attack', 50, 'Members: Granite maul.');
has('skill_guide_combat_defence', 70, 'Members: Barrows armour.');
has('skill_guide_ranged_bows', 70, 'Members: Crystal bow.');
// Packed guide strings keep the literal \n escape that the client renders as a break.
has('skill_guide_magic_armour', 50, 'Members: Infinity robes\\n     (with defence 25).');
has('skill_guide_fishing_catches', 62, 'Members: Monkfish - Net fishing.');
has('skill_guide_cooking_meat', 62, 'Members: Monkfish.');
const level = (file, pattern) => Number(pattern.exec(fs.readFileSync(path.join(content, file), 'utf8'))?.[1]);
assert.equal(level('scripts/quests/quest_swansong/scripts/swan_fishing.rs2', /stat\(fishing\) < (\d+)/), 62, 'server monkfish Fishing gate');
// Death runes: the guide row matches the server's runecraft altar row.
has('skill_guide_runecrafting_runecrafting', 65, 'Members: Death runes.');
const scalar = (dbrow, tableName, name) => field(dbrow, tableName, name)[0];
assert.equal(scalar(row('runecraft_death'), 'runecraft_table', 'level'), 65, 'server death altar level');
// Brewing, canoes and trees: rows equal the enforcing dbrows in order.
const brewing = ['cider', 'dwarven_stout', 'asgarnian_ale', 'greenmans_ale', 'wizards_mind_bomb', 'dragon_bitter', 'moonlight_mead', 'axemans_folly', 'chefs_delight', 'slayers_respite'];
assert.deepEqual(unlocks(row('skill_guide_cooking_brewing')).map(([l]) => l), brewing.map(name => scalar(row(`brewing_${name}`), 'brewing_recipe', 'level')), 'brewing guide equals server recipes');
const canoes = types.DbRowType.getInTable(id('DbTableType', 'canoe_hulls')).map(hull => scalar(hull, 'canoe_hulls', 'level'));
assert.deepEqual(unlocks(row('skill_guide_woodcutting_canoes')).map(([l]) => l), canoes, 'canoe guide equals server hull levels');
for (const [tree, text] of [['teak', 'Members: Teak trees.'], ['mahogany', 'Members: Mahogany trees.'], ['hollow', 'Members: Hollow trees.'], ['achey', 'Members: Achey trees.']]) {
  // Achey trees have no level gate (0); the guide shows the first usable level, 1.
  has('skill_guide_woodcutting_trees', Math.max(1, scalar(row(`${tree}_tree_table`), 'woodcutting_trees', 'levelrequired')), text);
}
assert.deepEqual(unlocks(row('skill_guide_cooking_vegetables')).map(([l]) => l), [7, 39, 47], 'Tip.It 5 Nov 2005 vegetables');
assert.deepEqual(unlocks(row('skill_guide_cooking_dairy')).map(([l]) => l), [21, 38, 48], 'Tip.It 5 Nov 2005 dairy');
const churn = fs.readFileSync(path.join(content, 'scripts/skill_cooking/scripts/churn.rs2'), 'utf8');
for (const levelValue of [21, 38, 48]) assert(churn.includes(`, ${levelValue}, "`), `server churn level ${levelValue}`);
assert.equal(count(row('skill_guide_cooking'), 'skill_guide_ops', 'op') / 2, 10, 'cooking fills the ten buttons');
console.log('PASS key 377 rows (courses, 38 shortcuts, Barrows/whip/granite, crystal bow, robes, monkfish, death runes, brewing, canoes, trees, vegetables, dairy) agree with server data');
process.exit(0);
