/** BETA-BUGS-1201 Mime stranding regression (live report: "stuck in mine random area, can move
 * around", Mime arena 31_74 plane 1). The player must never be left in the Mime arena with the
 * answer buttons gone: every client input (walking, ordinary close, stray buttons) and every
 * interruption of the delayed answer script must leave either the sticky prompt, a queued prompt
 * that is about to open it, or a finished routine. Real World tick order (resume script, queues,
 * timers) is used, not the forced script-advance helper.
 * Run from the sibling built engine:
 *   NODE_MEMBERS=true node --import tsx ../content/tests/beta-bugs/test_mime_stranding.mjs
 */
import assert from 'node:assert/strict';
import { button, check, count, environmentTick, id, map, O, player, run, tile, v, World, engineModule } from '../random-events-arenas2/runtime.mjs';

const MoveClick = (await engineModule('network/game/client/model/MoveClick.ts')).default;
const moveHandler = new ((await engineModule('network/game/client/handler/MoveClickHandler.ts')).default)();
const CloseModal = (await engineModule('network/game/client/model/CloseModal.ts')).default;
const closeHandler = new ((await engineModule('network/game/client/handler/CloseModalHandler.ts')).default)();
const { ModalState } = await engineModule('engine/entity/ModalState.ts');

const event = 21;
const prompt = id('Component', 'macro_mime_emotes');
const answerButton = index => `macro_mime_emotes:com_${index + 2}`;
const inMime = p => p.getVar(v('macro_event')) === event;
const pendingQueue = p => [...p.queue.all()].length + [...p.weakQueue.all()].length;
const settled = p => !p.delayed && !p.activeScript && pendingQueue(p) === 0;

// Deterministic hostile client: each tick it may walk, send the ordinary close packet, or click a
// stray emote button, exactly the inputs a confused player produces next to the performer.
function hostileInput(p, rng) {
  const roll = rng() % 4;
  if (roll === 0) {
    const dx = (rng() % 3) - 1, dz = (rng() % 3) - 1;
    const dest = { x: p.x + dx, z: p.z + dz };
    if ((dx || dz) && !map.isMapBlocked(dest.x, dest.z, p.level)) moveHandler.handle(new MoveClick([dest], 0, false), p);
  } else if (roll === 1) {
    closeHandler.handle(new CloseModal(), p);
  } else if (roll === 2) {
    button(p, answerButton(rng() % 8));
  }
}

function assertNotStranded(p, where) {
  if (!inMime(p) || !settled(p)) return;
  assert.equal(p.modalTutorial, prompt, `${where}: settled Mime player holds the sticky prompt`);
  assert.equal(p.modalState & ModalState.TUT, ModalState.TUT, `${where}: sticky flag is set`);
}

function routine(p, rng, label) {
  run(p, '[proc,macro_event_general_spawn]', [event]);
  assert(inMime(p), `${label}: entered the Mime arena`);
  assert.equal(p.modalTutorial, prompt);
  for (let t = 0; t < 900 && inMime(p); t++) {
    // The player answers correctly about half the time and otherwise misbehaves.
    if (!p.delayed && p.modalTutorial === prompt && rng() % 2 === 0) {
      button(p, answerButton(p.getVar(v('macro_transmit'))));
    } else hostileInput(p, rng);
    environmentTick(p);
    assertNotStranded(p, `${label} tick ${t}`);
  }
  assert(!inMime(p), `${label}: routine completes instead of stranding`);
  assert.equal(p.modalTutorial, -1, `${label}: completion clears the sticky prompt`);
  assert.equal(p.modalState & ModalState.TUT, 0);
  assert.deepEqual(tile(p), O, `${label}: departure restored`);
}

let seed = 0x2545f491;
const rng = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8;

check('Mime survives 4 full routines of walking, ordinary close and stray buttons in real tick order', () => {
  const p = player();
  for (let n = 0; n < 4; n++) routine(p, rng, `routine ${n}`);
  assert(count(p, 'macro_mime_mask') + count(p, 'macro_mime_top') + count(p, 'macro_mime_boots') + count(p, 'macro_mime_gloves') + count(p, 'macro_mime_legs')
    + count(p, 'coins') + p.getVarBit(id('VarBitType', 'emote_glasswall')) + p.getVarBit(id('VarBitType', 'emote_glassbox'))
    + p.getVarBit(id('VarBitType', 'emote_lean')) + p.getVarBit(id('VarBitType', 'emote_climbrope')) >= 4, 'each routine paid a reward');
});

check('Mime correct answer walks, closes and re-clicks during the delay and still reopens the next prompt', () => {
  const p = player();
  run(p, '[proc,macro_event_general_spawn]', [event]);
  const want = p.getVar(v('macro_transmit'));
  assert(button(p, answerButton(want)));
  assert.equal(p.modalTutorial, -1, 'the answered prompt closes');
  assert(p.delayed, 'the answer is a delayed script');
  const origin = tile(p);
  let reopened = -1;
  for (let t = 0; t < 8 && reopened < 0; t++) {
    const dest = { x: p.x - 1, z: p.z };
    assert(!moveHandler.handle(new MoveClick([dest], 0, false), p) || !p.delayed, 'movement is refused while delayed');
    closeHandler.handle(new CloseModal(), p);
    button(p, answerButton(want));
    environmentTick(p);
    if (p.modalTutorial === prompt) reopened = t;
  }
  assert(reopened >= 0, 'next prompt opened');
  assert.equal(p.getVar(v('xplamp')), 1, 'exactly one copied action counted despite repeated clicks');
  assert.deepEqual(tile(p), origin, 'the delayed player could not wander');
  run(p, '[proc,macro_arena_return]', [event]);
});

// SYNTHETIC FIXTURE, not production logout order: production World.processLogouts() defers the logout until
// canAccess() (see the next check), so an in-flight answer normally finishes first. This models the remaining
// case of the player object and its suspended script being lost mid-delay (crash/forced drop after the logout
// trigger already ran), to prove login still restores the task.
check('Mime synthetic interrupted-object fixture: login restores the prompt, progress and performer', () => {
  const p = player();
  run(p, '[proc,macro_event_general_spawn]', [event]);
  assert(button(p, answerButton(p.getVar(v('macro_transmit')))));
  assert(p.delayed);
  const performer = p.getVar(v('macro_event_uid'));
  // Run the logout trigger's Mime cleanup, then discard the suspended script as a lost player object would.
  run(p, '[proc,macro_event_logout]', [], null);
  assert(!World.getNpcByUid(performer)?.isActive, 'logout removes the owned performer');
  p.activeScript = null; p.delayed = false; p.protect = false; p.closeModal(); p.timers.clear();
  World.currentTick += 500;
  assert.equal(p.modalTutorial, -1);
  run(p, '[queue,macro_event_login]');
  assert.equal(p.getVar(v('macro_event')), event, 'the task survives the interrupted answer');
  assert.equal(p.getVar(v('xplamp')), 0, 'the interrupted answer is not counted');
  assert.equal(p.modalTutorial, prompt, 'login reopens the sticky prompt');
  assert(World.getNpcByUid(p.getVar(v('macro_event_uid')))?.isActive, 'login recreates the performer');
  run(p, '[proc,macro_arena_return]', [event]);
});

check('Mime orderly production logout waits for the in-flight answer, counts it, then cleans up; login resumes at progress 1', () => {
  const p = player();
  run(p, '[proc,macro_event_general_spawn]', [event]);
  assert(button(p, answerButton(p.getVar(v('macro_transmit')))));
  assert(p.delayed);
  const performer = p.getVar(v('macro_event_uid'));
  p.loggingOut = true; // as after an accepted logout request; World.processLogouts() is the production path
  let loggedOutAt = -1;
  for (let t = 0; t < 8 && loggedOutAt < 0; t++) {
    World.processLogouts();
    if (World.players[p.pid] !== p) { loggedOutAt = t; break; }
    assert(World.getNpcByUid(performer)?.isActive, `tick ${t}: logout is deferred while the answer is in flight`);
    assert.equal(p.getVar(v('xplamp')), 0, `tick ${t}: the answer has not been counted yet`);
    environmentTick(p);
  }
  assert(loggedOutAt >= 0, 'logout completed once the player could be accessed');
  assert.equal(p.getVar(v('xplamp')), 1, 'the in-flight answer finished and was counted before logout completed');
  assert.equal(p.getVar(v('macro_event')), event, 'the task is retained for login');
  assert(!World.getNpcByUid(performer)?.isActive, 'logout removed the owned performer');
  assert.equal(p.modalTutorial, -1, 'logout closed the sticky prompt');
  // Login again as a fresh session of the same saved varps.
  World.players[p.pid] = p; World.playerLoop.add(BigInt(p.pid), p);
  p.loggingOut = false; p.isActive = true; p.timers.clear(); p.queue.clear();
  run(p, '[queue,macro_event_login]');
  assert.equal(p.getVar(v('xplamp')), 1, 'login resumes at progress 1');
  assert.equal(p.modalTutorial, prompt, 'login reopens the sticky prompt');
  assert(World.getNpcByUid(p.getVar(v('macro_event_uid')))?.isActive, 'login recreates the performer');
  run(p, '[proc,macro_arena_return]', [event]);
});

check('Mime next prompt waits behind an open main modal and opens as soon as the player closes it', () => {
  const p = player();
  run(p, '[proc,macro_event_general_spawn]', [event]);
  assert(button(p, answerButton(p.getVar(v('macro_transmit')))));
  p.openMainModal(id('Component', 'bank_main')); // any foreign main modal arriving during the delay
  for (let t = 0; t < 4; t++) environmentTick(p);
  assert.equal(p.modalTutorial, -1, 'the prompt is queued, not lost, while a main modal is open');
  assert(pendingQueue(p) > 0, 'the prompt remains queued');
  closeHandler.handle(new CloseModal(), p);
  environmentTick(p);
  assert.equal(p.modalTutorial, prompt, 'the ordinary close lets the queued prompt open at once');
  assert.equal(p.modalMain, -1);
  run(p, '[proc,macro_arena_return]', [event]);
});

check('Mime delayed completion closes a foreign chat modal and opens the next prompt in the same tick', () => {
  const p = player();
  run(p, '[proc,macro_event_general_spawn]', [event]);
  assert(button(p, answerButton(p.getVar(v('macro_transmit')))));
  p.openChatModal(id('Component', 'npcchat1'));
  for (let t = 0; t < 4 && p.modalTutorial !== prompt; t++) environmentTick(p);
  assert.equal(p.modalTutorial, prompt);
  assert.equal(p.modalChat, -1, 'script completion closed the chat modal');
  run(p, '[proc,macro_arena_return]', [event]);
});

console.log('Mime stranding compiled checks passed');
process.exit(0);
