// Run from sibling engine: node --import tsx ../content/tests/agility-pyramid/test_simon.mjs
// Shared production fixture: real mapped NPC, native packets, Continue and choice packets.
import assert from 'node:assert/strict';
import {
  World, PlayerStat, player, nativeNpc, stand, showNpc, capture, load,
  bit, setBit, count, give, inv, obj, com, text
} from '../rfd-s1/runtime.mjs';

const OpNpc = await load('network/game/client/model/OpNpc.ts');
const OpNpcHandler = await load('network/game/client/handler/OpNpcHandler.ts');
const OpNpcU = await load('network/game/client/model/OpNpcU.ts');
const OpNpcUHandler = await load('network/game/client/handler/OpNpcUHandler.ts');
const talkHandler = new OpNpcHandler();
const useHandler = new OpNpcUHandler();
const simon = nativeNpc('agility_pyramid_simon');
let checks = 0;
function check(name, fn) { fn(); checks++; console.log(`PASS ${name}`); }
function fixture() {
  const p = player();
  setBit(p, 'agility_pyramid_level', 3);
  setBit(p, 'agility_pyramid_top', 1);
  setBit(p, 'agility_pyramid_tilt_2', 1);
  return p;
}
function interact(p, item, choices = []) {
  stand(p, simon);
  showNpc(p, simon);
  p.clearPendingAction();
  if (item) {
    const slot = p.getInventory(inv).getItemIndex(obj(item));
    assert(slot >= 0, 'used object is genuinely carried');
    assert.equal(useHandler.handle(new OpNpcU(simon.nid, obj(item), slot, com('inventory:inv')), p), true);
  } else {
    assert.equal(talkHandler.handle(new OpNpc(1, simon.nid), p), true);
  }
  capture(p, () => p.processInteraction(), choices);
  assert.equal(bit(p, 'agility_pyramid_level'), 3, 'dialogue preserves course layer');
  assert.equal(bit(p, 'agility_pyramid_top'), 1, 'dialogue cannot respawn the top');
  assert.equal(bit(p, 'agility_pyramid_tilt_2'), 1, 'dialogue preserves unrelated packed bits');
}
function dispose(p) {
  p.clearInteraction(); p.activeScript = null; p.delayed = false; p.isActive = false;
  World.players[p.pid] = null; p.unlink();
}
check('first Talk-to names Simon and offers the period job without an unsolicited reward', () => {
  const p = fixture(); const xp = p.stats[PlayerStat.AGILITY];
  interact(p);
  assert.equal(bit(p, 'agility_pyramid_simon_named'), 1);
  assert.equal(bit(p, 'agility_pyramid_simon_job'), 1);
  assert.equal(bit(p, 'agility_pyramid_simon_job_done'), 0);
  assert.equal(count(p, 'coins'), 0);
  assert.equal(p.stats[PlayerStat.AGILITY], xp);
  assert.match(text(p), /1,000 coins/);
  assert.doesNotMatch(text(p), /10,000 coins/);
  interact(p);
  assert.match(text(p), /Try harder/);
  dispose(p);
});
for (const method of ['talk', 'use']) {
  check(`${method} sells every carried top for exactly 1,000 coins each, with no sale XP`, () => {
    const p = fixture();
    if (method === 'talk') interact(p);
    give(p, 'agility_pyramid_gold_pyramid', 3);
    give(p, 'coins', 17);
    const xp = p.stats[PlayerStat.AGILITY];
    interact(p, method === 'use' ? 'agility_pyramid_gold_pyramid' : null, [1]);
    assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 0);
    assert.equal(count(p, 'coins'), 3017);
    for (const name of ['named', 'job', 'job_done']) assert.equal(bit(p, `agility_pyramid_simon_${name}`), 1);
    assert.equal(p.stats[PlayerStat.AGILITY], xp);
    interact(p);
    assert.match(text(p), /keep my offer in mind/);
    assert.equal(count(p, 'coins'), 3017, 'empty repeat Talk-to cannot pay twice');
    dispose(p);
  });
  check(`${method} Keep choice preserves tops, coins and completion flag`, () => {
    const p = fixture();
    if (method === 'talk') interact(p);
    give(p, 'agility_pyramid_gold_pyramid');
    interact(p, method === 'use' ? 'agility_pyramid_gold_pyramid' : null, [2]);
    assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 1);
    assert.equal(count(p, 'coins'), 0);
    assert.equal(bit(p, 'agility_pyramid_simon_job_done'), 0);
    dispose(p);
  });
}
check('full inventory exchange frees the artifact slots before adding coins', () => {
  const p = fixture(); give(p, 'agility_pyramid_gold_pyramid', 28);
  assert.equal(p.invFreeSpace(inv), 0);
  interact(p, 'agility_pyramid_gold_pyramid', [1]);
  assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 0);
  assert.equal(count(p, 'coins'), 28000);
  dispose(p);
});
check('coin-stack overflow refuses the exchange without consuming an artifact', () => {
  const p = fixture(); give(p, 'agility_pyramid_gold_pyramid'); give(p, 'coins', 2147483647);
  interact(p, 'agility_pyramid_gold_pyramid', [1]);
  assert.equal(count(p, 'agility_pyramid_gold_pyramid'), 1);
  assert.equal(count(p, 'coins'), 2147483647);
  assert.equal(bit(p, 'agility_pyramid_simon_job_done'), 0);
  dispose(p);
});
check('unrelated item use cannot award coins or set Simon job flags', () => {
  const p = fixture(); give(p, 'coins', 1);
  interact(p, 'coins');
  assert.equal(count(p, 'coins'), 1);
  for (const name of ['named', 'job', 'job_done']) assert.equal(bit(p, `agility_pyramid_simon_${name}`), 0);
  dispose(p);
});
console.log(`Simon Templeton: ${checks}/${checks} passed`);
process.exit(0);
