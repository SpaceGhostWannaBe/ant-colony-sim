import './ui/styles.css';
import pkg from '../package.json';
import { checkChallenges } from './app/challenges';
import { History, cloneState, noteLoadedGen } from './app/history';
import { leave } from './app/leave';
import { Narrator } from './app/narrator';
import { remembered } from './app/prefs';
import { colonyName, follow, loadColony, loadRewind, saveColony, saveRewind, worthKeeping, type Saved } from './app/save';
import { canRewind, linkStart, maxPickIdx, maxSpeedIdx, settings } from './app/settings';
import { Story } from './app/story';
import { artURL } from './render/art';
import { Renderer, MAX_ZOOM, type ViewOptions } from './render/renderer';
import { SPEEDS, TICKS_PER_DAY, TICKS_PER_SECOND } from './sim/constants';
import {
  canDrop, canGuide, dropFood, endGuide, guideStep, line as adventureLine, onGuideEvent, setGuideTarget, setWeather, startGuide, updateFalling, type GuideEvent,
} from './sim/interact';
import { roleName, rooms } from './sim/nest';
import {
  ageDays, antById, antXY, bigColony, dayOf, invalidateDerived, isDormant, newColony, seasonRest, tick, type Habitat,
} from './sim/sim';
import { sp, SPECIES_LIST, type SpeciesId } from './sim/species';
import { PathKind, Task, type SimState } from './sim/types';
import { groundY } from './sim/world';
import { antName, InfoCard, Selection } from './ui/card';
import { taskInfo } from './ui/content';
import { ask, closeDialog, dialog, dialogOpen, initDialogs, questionOpen } from './ui/dialog';
import { h } from './ui/dom';
import { installFonts } from './ui/fonts';
import { openHelp } from './ui/help';
import { Hud, type HudCallbacks } from './ui/hud';
import { icon } from './ui/icons';
import { keepArranged } from './ui/layout';
import { openNotebook } from './ui/notebook';
import { openTeacher } from './ui/teacher';
import { TitleScreen, type StartKind } from './ui/title';
import { Toasts } from './ui/toasts';
import { Toolbar, whereToLook } from './ui/toolbar';
import { Tools, type ToolMode } from './ui/tools';

installFonts();

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
ui.style.setProperty('--kit-panel', `url(${artURL('ui/stats_panel.png')})`);
const renderer = new Renderer(canvas);
const narrator = new Narrator(ui, settings().sound);
const history = new History();

let sim: SimState = bigColony(Date.now() % 100000);
let running = false; // false while on the start screen
/** The colony on screen is the class's own, not the start screen's backdrop. */
let inUse = false;
let paused = false;
let speedIdx = 1;
let actualSpeed = 1;
const sel = new Selection();
let hoverRoom = -1;
/** The ant under the mouse, for her name tag. */
let hoverAnt: { id: number; text: string } | null = null;
/** 'food' while Drop food waits for a click; 'guide' while the Lead an ant tool is on. */
let tool: ToolMode = 'none';
let pointer: { x: number; y: number } | null = null;
const view = { labels: true, trails: false };

renderer.cam = { x: 0, y: 380, zoom: 1.2 };
canvas.tabIndex = 0;
canvas.setAttribute('role', 'application');
canvas.setAttribute('aria-roledescription', 'ant colony view');
canvas.setAttribute('aria-label', 'Ant colony. Press N for the next ant, M for the next room, Enter to follow, E to lead an ant, Q to find the queen. Arrow keys look around.');
/** Spoken by screen readers when the class picks an ant or room from the keyboard. */
const said = h('div', { class: 'sr-only', 'aria-live': 'polite' });
ui.appendChild(said);
function announce(text: string): void {
  said.textContent = '';
  window.setTimeout(() => (said.textContent = text), 30);
}
const card = new InfoCard(ui, sel);
const toasts = new Toasts(ui);
/** Where an ant is, for a moment (see antXY). */
const spot = { x: 0, y: 0, ang: 0 };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function goFullscreen(): void {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
}

/** The Exit button: save the class's colony, then leave. */
async function exitApp(): Promise<void> {
  if (running) {
    if (!(await ask('Leave the ant colony?', 'Your colony saves itself. You can come back to it any time.', 'Yes, leave', 'Stay'))) return;
    paused = true;
  }
  let kept = '';
  if (inUse && worthKeeping(liveSim())) {
    if (await saveAll()) kept = 'Your colony is saved on this computer. ';
    else if (!(await ask('Leave without saving?', `${NOT_SAVED} If you leave now, it is gone.`, 'Yes, leave', 'Stay'))) return;
  }
  narrator.clear();
  if (await leave()) return;
  await toMenu();
  dialog('You can close Ant Colony now', `<p>${kept}To leave, close this tab or window.</p>`);
}

function setSim(s: SimState, opts: { keepCamera?: boolean } = {}): void {
  if (sim.guide) endGuide(sim);
  renderer.changeWorld(sim.world, s.world);
  sim = s;
  if (sim.guide) endGuide(sim);
  invalidateDerived(sim);
  if (!opts.keepCamera) {
    renderer.cam.x = sim.entranceX;
    renderer.cam.y = sim.founded ? 300 : -80;
    renderer.cam.zoom = sim.founded ? 1.0 : 3;
    // Ant farm: show the whole farm on its desk.
    const fit = renderer.farmFit(sim);
    if (fit && sim.founded) Object.assign(renderer.cam, fit);
    renderer.clampFarmCamera(sim);
  }
  // On another day, the ant or room that was picked may not be there.
  if ((sel.ant && !antById(sim, sel.ant)) || (sel.room >= 0 && !sim.paths[sel.room]?.dug)) sel.clear();
}

/** Put a brand-new colony on screen. */
function startColony(kind: StartKind, species: SpeciesId, habitat: Habitat): void {
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  // An ant farm starts on today's date, shown on the desk clock.
  const today = habitat === 'farm' ? new Date() : undefined;
  follow();
  useColony(kind === 'big' ? bigColony(seed, species, undefined, habitat, today) : newColony(seed, species, habitat, today));
  if (kind !== 'big') sel.pickAnt(sim.queenId);
  if (kind === 'story') {
    story.start();
    storyBar.hidden = false;
  } else {
    const e = sim.events[sim.events.length - 1];
    if (e) toasts.event(e);
  }
  enterColony();
}

/** Carry on with a colony that was saved. */
function resumeColony(saved: Saved): void {
  const s = saved.state;
  noteLoadedGen(s);
  follow(saved);
  useColony(s);
  // Rewind days kept from the last lesson.
  void loadRewind(s).then((snaps) => {
    if (sim !== s || !snaps.length) return;
    history.restore([...snaps.filter((sn) => sn.tick < s.tick), ...history.snaps]);
  });
  enterColony();
}

/** Everything that starts afresh with another colony. */
function useColony(s: SimState): void {
  past = null;
  skipping = null;
  story.stop();
  storyBar.hidden = true;
  narrator.clear();
  card.close();
  setSim(s);
  renderer.farm.automaticLight();
  toasts.follow(s);
  history.clear();
  history.record(s);
  speedIdx = Math.min(1, maxPickIdx());
  inUse = true;
  warnedUnsaved = false;
  void saveAll();
}

/** From the start screen into the colony that is loaded. */
function enterColony(): void {
  running = true;
  paused = false;
  title.close();
  goFullscreen();
}

// ---------------------------------------------------------------------------
// Time controls
// ---------------------------------------------------------------------------

let rewindTimer = 0;
/**
 * Looking at a past day. The newest state is kept until the class either goes
 * back to it or chooses (and confirms) to carry on from the past day, so one
 * stray drag of the slider can never erase the colony. Autosave keeps saving
 * the newest state meanwhile.
 */
let past: { live: SimState; wasPaused: boolean } | null = null;
/** Skip the resting season (see startSkip). */
let skipping: { until: number } | null = null;

function enterPast(): void {
  if (past) return;
  past = { live: cloneState(sim), wasPaused: paused };
  paused = true;
}

function showPastTick(t: number): void {
  if (!canRewind()) return;
  const snap = history.nearest(t);
  if (!snap) return;
  if (past && snap.tick >= history.lastTick && snap.tick >= past.live.tick - TICKS_PER_DAY) {
    backToNow();
    return;
  }
  if (snap.tick === sim.tick) return;
  enterPast();
  setSim(cloneState(snap.state), { keepCamera: true });
}

function rewindOnce(): void {
  if (!canRewind()) return;
  const snap = history.before(sim.tick);
  if (!snap || snap.tick === sim.tick) return;
  enterPast();
  setSim(cloneState(snap.state), { keepCamera: true });
}

function backToNow(): void {
  if (!past) return;
  const p = past;
  past = null;
  setSim(p.live, { keepCamera: true });
  paused = p.wasPaused;
}

/** Ask before carrying on from a past day, because the later days are then lost. */
async function keepPast(): Promise<boolean> {
  if (!past) return true;
  const from = dayOf(sim);
  const to = dayOf(past.live);
  const lost = to > from + 1 ? `days ${from + 1} to ${to}` : to > from ? `day ${to}` : `the rest of day ${from}`;
  const ok = await ask(`Go back to day ${from}?`, `If you carry on from here, ${lost} will be lost.`, `Yes, carry on from day ${from}`, to > from ? `No, back to day ${to}` : 'No, back to now');
  if (!ok) {
    backToNow();
    return false;
  }
  past = null;
  history.dropAfter(sim.tick);
  leaveStory();
  void saveAll();
  return true;
}

/** Play, fast forward or a speed choice while looking back first asks to carry on from there. */
async function resume(then: () => void): Promise<void> {
  if (past && !(await keepPast())) return;
  then();
}

/** A teacher checkpoint: on the chosen day, pause so the class can look together. */
function checkpoint(): void {
  const stop = settings().stopDay;
  if (!stop || dayOf(sim) !== stop) return;
  paused = true;
  toasts.say(`Day ${stop}! Your teacher asked the colony to stop here. Look closely, then press play to go on.`, 'milestone');
}
/**
 * Skip the resting season: run the sim as fast as the computer can until the
 * colony wakes up. Nothing happens while ants rest, so this only saves waiting.
 */
function startSkip(): void {
  if (skipping || past || !seasonRest(sim)) return;
  skipping = { until: sim.tick + 250 * TICKS_PER_DAY };
  paused = false;
  toasts.say(`${passing()} quickly…`, 'info', 4000);
}
function passing(): string {
  return `The ${sp(sim).season.restName} is passing`;
}

/** The colony to save: the newest one, even while looking at a past day. */
function liveSim(): SimState {
  return past ? past.live : sim;
}

const NOT_SAVED = 'Your colony could not be saved on this computer: its storage is full or switched off.';
let warnedUnsaved = false;
/** Save the colony, and with `days` also the rewind days, so the next lesson can still look back. False if it could not be stored. */
async function saveAll(days = canRewind()): Promise<boolean> {
  const s = liveSim();
  savedAt = performance.now();
  savedTick = s.tick;
  const [ok] = await Promise.all([saveColony(s), days && saveRewind(s, history.keepers().filter((sn) => sn.tick <= s.tick))]);
  if (!ok && running && !warnedUnsaved) {
    warnedUnsaved = true;
    toasts.say(`${NOT_SAVED} To keep it, press Menu, then Saved colonies, then Save to a file.`, 'warn', 20_000);
  }
  return ok;
}

/** The colony saves itself this often while it lives, so closing the window loses next to nothing. */
const SAVE_MS = 20_000;
let savedAt = 0;
let savedTick = 0;
let saves = 0;
function autosave(now: number): void {
  if (now - savedAt < SAVE_MS || liveSim().tick === savedTick) return;
  void saveAll(canRewind() && ++saves % 6 === 0); // the rewind days are bigger: every other minute
}

/** The time controls, for the clock panel and the keyboard. Choosing a speed ends the story. */
const time: HudCallbacks & { slower(): void } = {
  togglePause() {
    if (paused) void resume(() => { paused = false; });
    else paused = true;
  },
  rewindStart() {
    rewindOnce();
    clearInterval(rewindTimer);
    rewindTimer = window.setInterval(rewindOnce, 320);
  },
  rewindStop() {
    clearInterval(rewindTimer);
  },
  fastForward() {
    leaveStory(); // before the next speed is worked out: the story sets its own
    time.setSpeed(paused ? speedIdx : speedIdx + 1);
  },
  slower() {
    leaveStory();
    speedIdx = Math.max(0, speedIdx - 1);
  },
  setSpeed(i) {
    leaveStory();
    void resume(() => {
      speedIdx = Math.min(maxPickIdx(), i);
      paused = false;
    });
  },
  scrub: showPastTick,
  keepPast: () => void keepPast(),
  backToNow,
  skipRest() {
    leaveStory();
    startSkip();
  },
};
const hud = new Hud(ui, time);

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

const toolbar = new Toolbar(ui, {
  menu: () => void toMenu(),
  notebook: () => openNotebook({ sim: () => sim, k2: () => settings().k2, tools: () => settings().tools }),
  labels: () => toggleView('labels'),
  trails: () => toggleView('trails'),
  voice() { narrator.setMuted(!narrator.muted); syncToolbar(); },
  help: () => openHelp(VERSION),
  full: () => (document.fullscreenElement ? void document.exitFullscreen() : goFullscreen()),
  exit: () => void exitApp(),
});
function syncToolbar(): void {
  toolbar.sync({ muted: narrator.muted, ...view });
}
function toggleView(what: keyof typeof view): void {
  view[what] = !view[what];
  syncToolbar();
}
syncToolbar();

function findQueen(): void {
  const q = antById(sim, sim.queenId);
  if (!q) return;
  sel.pickAnt(q.id);
  renderer.cam.zoom = Math.max(renderer.cam.zoom, 3);
}

function goToEntrance(): void {
  sel.follow = false;
  Object.assign(renderer.cam, { x: sim.entranceX, y: 40, zoom: 3 });
}

const zoomEl = whereToLook(ui, {
  queen: findQueen, home: goToEntrance, all: seeAll, in: () => zoomBy(1.4), out: () => zoomBy(1 / 1.4),
});

// "Try it" panel: drop food, change the weather.
const tools = new Tools(ui, {
  setFoodMode(on) { setTool(on ? 'food' : 'none'); },
  setGuideMode(on) { setTool(on ? 'guide' : 'none'); },
  setWeather(w) { setWeather(sim, w); tools.update(sim, tool); },
});
function setTool(t: ToolMode): void {
  if (tool === 'guide' && t !== 'guide' && sim.guide) stopGuide();
  tool = t;
  canvas.classList.toggle('food-mode', t === 'food');
  canvas.classList.toggle('guide-mode', t === 'guide');
  tools.update(sim, t);
}

function zoomBy(f: number, sx = renderer.W / 2, sy = renderer.H / 2): void {
  const [wx, wy] = renderer.toWorld(sx, sy);
  renderer.cam.zoom = Math.max(renderer.minZoom(sim), Math.min(MAX_ZOOM, renderer.cam.zoom * f));
  const [wx2, wy2] = renderer.toWorld(sx, sy);
  if (!sel.follow) {
    renderer.cam.x += wx - wx2;
    renderer.cam.y += wy - wy2;
  }
}

function seeAll(): void {
  sel.follow = false;
  Object.assign(renderer.cam, renderer.wholeNest(sim));
}

// ---------------------------------------------------------------------------
// Dialogs and the start screen
// ---------------------------------------------------------------------------

initDialogs(ui, () => {
  const wasPaused = paused;
  paused = true;
  return () => { paused = wasPaused; };
});

const VERSION = pkg.version;

const title = new TitleScreen(ui, {
  version: VERSION,
  async create(kind, species, habitat) {
    if (await mayReplace()) startColony(kind, species, habitat);
  },
  resume(saved) {
    // Back from the Menu button: the colony is still here, exactly as it was left.
    if (inUse) enterColony();
    else resumeColony(saved);
  },
  async openColony(saved) {
    if (!(await mayReplace())) return;
    resumeColony(saved);
    toasts.say(`Opened ${colonyName(saved.state)}.`, 'info');
  },
  say(text) {
    if (running || narrator.muted) return false;
    void narrator.say(text, 'ui');
    return true;
  },
  help: () => openHelp(VERSION),
  teacher: () => openTeacher(VERSION, applySettings),
  exit: () => void exitApp(),
});

/** Another colony is about to take the place of the one in use, which is then in "Saved colonies". If it could not be saved, ask first. */
async function mayReplace(): Promise<boolean> {
  if (!inUse || !worthKeeping(sim) || (await saveAll())) return true;
  return ask('Lose your colony?', `${NOT_SAVED} To keep it, go back, then press Saved colonies and Save to a file.`, 'Go on without it', 'Go back');
}

/** Leave the colony for the start screen. It is saved first, and Continue carries on from here. */
async function toMenu(): Promise<void> {
  if (!running) return;
  backToNow();
  setTool('none');
  running = false;
  skipping = null;
  story.stop();
  narrator.clear();
  toasts.clear();
  await saveAll();
  title.show({ savedAt: Date.now(), state: sim } satisfies Saved);
}

/** Apply teacher settings to the screen (K-2 look, hidden tools and rewind). */
function applySettings(): void {
  const st = settings();
  document.body.classList.toggle('k2', st.k2);
  hud.showRewind(canRewind());
  tools.el.classList.toggle('off', !st.tools);
  title.refresh();
  speedIdx = Math.min(speedIdx, maxPickIdx());
  if (!st.tools && tool !== 'none') setTool('none');
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; ant: number; t0: number; steer: boolean } | null = null;
/** Press and hold an ant (or press and drag from her) to lead her. */
const HOLD_MS = 220;
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0) return; // one finger, or the main mouse button
  canvas.setPointerCapture(e.pointerId);
  pointer = { x: e.clientX, y: e.clientY };
  // Ant farm desk: the wall light switch and the desk lamp sit in front of everything.
  const deskHit = farmDeskHit(e.clientX, e.clientY);
  if (deskHit === 'switch') {
    flipLight();
    drag = null;
    return;
  }
  if (deskHit) {
    const [wx, wy] = renderer.toWorld(e.clientX, e.clientY);
    renderer.farm.beginDrag(deskHit, wx, wy);
    canvas.style.cursor = 'grabbing';
    drag = null;
    return;
  }
  let ant = 0;
  let steer = false;
  if (running && tool === 'guide') {
    if (sim.guide) {
      // Lead an ant tool: a click (or drag) tells the chosen ant where to go.
      steer = true;
      pointHer(e.clientX, e.clientY);
    } else {
      const a = renderer.pickAnt(sim, e.clientX, e.clientY);
      if (a && canGuide(sim, a)) {
        beginGuide(a.id, false);
        drag = null;
        return;
      }
    }
  } else if (running && tool === 'none' && settings().tools) {
    const a = renderer.pickAnt(sim, e.clientX, e.clientY);
    if (a && canGuide(sim, a)) ant = a.id;
  }
  drag = { x: e.clientX, y: e.clientY, cx: renderer.cam.x, cy: renderer.cam.y, moved: false, ant, t0: performance.now(), steer };
});

/** What on the desk (switch, lamp part, circle of light) is under the pointer, if anything. */
function farmDeskHit(sx: number, sy: number): ReturnType<typeof renderer.farm.pick> {
  if (!running || !sim.world.farm || sim.guide) return null;
  const [wx, wy] = renderer.toWorld(sx, sy);
  const hit = renderer.farm.pick(wx, wy);
  // The circle of light is only grabbed when nothing else wants the click: no tool, no ant under it.
  if (hit === 'spot' && (tool !== 'none' || renderer.pickAnt(sim, sx, sy))) return null;
  return hit;
}

let lampTipShown = false;
/** The wall switch: the ceiling light and the desk lamp swap. */
function flipLight(): void {
  const on = renderer.farm.toggleLight();
  announce(on ? 'Room light on. The desk lamp is off.' : 'Room light off. The desk lamp is on.');
  if (!on && !lampTipShown) {
    lampTipShown = true;
    toasts.say('Lights off! The desk lamp is on. Drag its arm or head, or drag the circle of light, to look at part of the farm.', 'info', 8000);
  }
}

/** Show the led ant where to go: a point on the screen. */
function pointHer(sx: number, sy: number): void {
  setGuideTarget(sim, ...renderer.toWorld(sx, sy));
}

let tipShown = false;
function beginGuide(id: number, followPointer = true): void {
  const a = antById(sim, id);
  if (!a || !startGuide(sim, a)) return;
  sel.pickAnt(id, tool === 'guide');
  canvas.classList.add('guiding');
  if (followPointer && pointer) pointHer(pointer.x, pointer.y);
  if (!tipShown) {
    tipShown = true;
    void narrator.say(adventureLine(sim, 'tip'), 'story');
  }
  tools.update(sim, tool);
}

function stopGuide(): void {
  endGuide(sim);
  canvas.classList.remove('guiding');
  tools.update(sim, tool);
}

/** Is the led ant steered by the pointer right now (held mouse, or a drag in the tool)? */
function steering(): boolean {
  return !!sim.guide && (tool !== 'guide' || !!drag?.steer);
}

// The narrator reads the led ant's adventure (and story mode, below). The same
// events are available to other code as window.antSim.onGuideEvent.
let nearQueen = false;
onGuideEvent((e: GuideEvent) => {
  void narrator.say(e.text, 'reaction');
  if (e.type === 'nearQueen') nearQueen = true;
});

// Story mode: a new colony told by the narrator, fast between beats.
const storyBar = h('div', { id: 'storybar', class: 'panel', role: 'status' }, `${icon('book')}<span>Story mode: the colony speeds up between chapters.</span><button data-sb="stop">Stop the story</button>`);
storyBar.hidden = true;
ui.appendChild(storyBar);
const story = new Story({
  sim: () => sim,
  setSpeed(i) { speedIdx = i; },
  fastIdx: maxSpeedIdx,
  paused: () => paused || !!past || dialogOpen(),
  followAnt(id, zoom) {
    if (!antById(sim, id) || sim.guide) return;
    sel.pickAnt(id);
    renderer.cam.zoom = Math.max(renderer.minZoom(sim), Math.min(MAX_ZOOM, zoom));
  },
  showNest() { if (!sim.guide) { sel.clear(); seeAll(); } },
  skipRest: startSkip,
  skipping: () => !!skipping,
  ended(finished) {
    storyBar.hidden = true;
    speedIdx = Math.min(1, maxPickIdx());
    if (finished) toasts.say('The end of the story, and the start of your colony! You are in charge now.', 'milestone');
  },
}, narrator);
storyBar.querySelector<HTMLButtonElement>('[data-sb=stop]')!.onclick = leaveStory;
/** The class took the controls: end the story and say so. */
function leaveStory(): void {
  if (!story.active) return;
  story.stop();
  toasts.say('Story stopped. You are in charge now!', 'info', 5000);
}

canvas.addEventListener('pointermove', (e) => {
  if (!e.isPrimary) return;
  pointer = { x: e.clientX, y: e.clientY };
  if (renderer.farm.dragging) {
    const [wx, wy] = renderer.toWorld(e.clientX, e.clientY);
    renderer.farm.dragTo(wx, wy);
    return;
  }
  if (!drag) {
    const hit = farmDeskHit(e.clientX, e.clientY);
    canvas.style.cursor = hit === 'switch' ? 'pointer' : hit ? 'grab' : '';
  }
  if (steering()) {
    pointHer(e.clientX, e.clientY);
    return;
  }
  if (drag) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) {
      if (drag.ant) {
        // Dragging from an ant leads her instead of moving the view.
        beginGuide(drag.ant);
        drag = null;
        return;
      }
      drag.moved = true;
      sel.follow = false;
      canvas.classList.add('dragging');
    }
    if (drag.moved) {
      renderer.cam.x = drag.cx - dx / renderer.cam.zoom;
      renderer.cam.y = drag.cy - dy / renderer.cam.zoom;
    }
  } else if (running) {
    const r = renderer.pickRoom(sim, e.clientX, e.clientY);
    hoverRoom = r ? r.id : -1;
    const a = renderer.cam.zoom >= 1.6 ? renderer.pickAnt(sim, e.clientX, e.clientY) : null;
    hoverAnt = a ? { id: a.id, text: antName(sim, a) } : null;
  }
});
canvas.addEventListener('pointerleave', () => { hoverAnt = null; hoverRoom = -1; if (!drag && !sim.guide) pointer = null; });
/** The mouse button or finger is up. Returns the click it ends, if it was one on the colony. */
function letGo(): typeof drag {
  const click = drag && !drag.moved && !drag.steer ? drag : null;
  drag = null;
  canvas.classList.remove('dragging');
  if (renderer.farm.dragging) {
    renderer.farm.endDrag();
    canvas.style.cursor = '';
    return null;
  }
  if (sim.guide && tool !== 'guide') {
    // Held mouse: letting go ends the adventure.
    stopGuide();
    return null;
  }
  return click;
}
// The browser took the finger over (a system gesture): nothing was clicked.
canvas.addEventListener('pointercancel', (e) => { if (e.isPrimary) letGo(); });
canvas.addEventListener('pointerup', (e) => {
  if (e.isPrimary && letGo() && running) {
    if (tool === 'food') {
      const [wx, wy] = renderer.toWorld(e.clientX, e.clientY);
      const r = dropFood(sim, wx, wy);
      const why = {
        ok: '',
        underground: 'Drop food on the ground, not underground. Click just above the ground line.',
        far: 'That is farther than these ants go to look for food. Try closer to the nest.',
        nest: 'That is right on the nest entrance. Try a little to the side.',
      }[r];
      if (why) toasts.say(why, 'warn', 5000);
      else setTool('none');
    } else if (tool === 'guide') {
      // Clicked empty ground while picking: nothing to do.
    } else {
      // Clicking an ant follows her, so a child sees who was picked. A click on plain
      // soil closes a room's card, but keeps an ant: she may be hard to find again.
      const a = renderer.pickAnt(sim, e.clientX, e.clientY);
      const r = a ? null : renderer.pickRoom(sim, e.clientX, e.clientY);
      if (a) sel.pickAnt(a.id);
      else if (r) sel.pickRoom(r.id);
      else sel.room = -1;
    }
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomBy(Math.pow(1.0015, -e.deltaY), e.clientX, e.clientY);
}, { passive: false });

// Keyboard picking, for children who use a keyboard or switch instead of a mouse.
// N / Shift+N step through the ants nearest the one picked (or the middle of the
// screen); M / Shift+M step through the rooms from the top down.
const kbTrail: number[] = [];
function pickAntByKey(id: number): void {
  sel.pickAnt(id);
  renderer.cam.zoom = Math.max(renderer.cam.zoom, 3);
  const a = antById(sim, id);
  if (a) announce(`${antName(sim, a)}. Job: ${taskInfo(sim.species, a.task).name}. ${Math.floor(ageDays(sim, a))} days old.`);
}
function nextAnt(back: boolean): void {
  if (back) {
    kbTrail.pop();
    while (kbTrail.length && !antById(sim, kbTrail[kbTrail.length - 1])) kbTrail.pop();
    if (kbTrail.length) pickAntByKey(kbTrail[kbTrail.length - 1]);
    return;
  }
  const cur = sel.ant ? antById(sim, sel.ant) : undefined;
  let fx = renderer.cam.x, fy = renderer.cam.y;
  if (cur) { antXY(sim, cur, spot); fx = spot.x; fy = spot.y; }
  const seen = new Set(kbTrail.slice(-40));
  let best = 0, bd = Infinity;
  for (const a of sim.ants) {
    if (a.task === Task.Dead || a.id === sel.ant || seen.has(a.id) || a.path < 0) continue;
    antXY(sim, a, spot);
    const d = (spot.x - fx) ** 2 + (spot.y - fy) ** 2;
    if (d < bd) { bd = d; best = a.id; }
  }
  if (!best) return;
  kbTrail.push(best);
  if (kbTrail.length > 200) kbTrail.shift();
  pickAntByKey(best);
}
function nextRoom(back: boolean): void {
  const all = rooms(sim).sort((a, b) => a.ys[0] - b.ys[0] || a.xs[0] - b.xs[0]);
  if (!all.length) return;
  const i = all.findIndex((p) => p.id === sel.room);
  const p = all[(i < 0 ? (back ? all.length - 1 : 0) : i + (back ? all.length - 1 : 1)) % all.length];
  sel.pickRoom(p.id);
  const mid = Math.floor(p.dug / 2);
  renderer.cam.x = p.xs[mid];
  renderer.cam.y = p.ys[mid];
  renderer.cam.zoom = Math.max(renderer.cam.zoom, 2.5);
  announce(`${roleName(sim, p.role)}, ${Math.round(p.ys[0] / 10)} centimeters deep.`);
}
/** E: lead the picked ant with the arrow keys, or let her go. */
function toggleKeyLead(): void {
  if (!settings().tools) return;
  if (sim.guide) { setTool('none'); announce('You let her go.'); return; }
  const a = sel.ant ? antById(sim, sel.ant) : undefined;
  if (!a) { announce('Pick an ant first with N.'); return; }
  if (!canGuide(sim, a)) { announce('This ant cannot be led.'); return; }
  setTool('guide');
  beginGuide(a.id, false);
  announce('Leading her. Use the arrow keys to show her where to go. Press E to let her go.');
}

const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  // A yes/no question is open: leave keys to its buttons (it handles Escape itself).
  if (questionOpen()) return;
  if (dialogOpen()) {
    if (e.key === 'Escape') closeDialog();
    return;
  }
  if (!running) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return; // the browser's own shortcuts
  const at = e.target as HTMLElement;
  if (at.tagName === 'INPUT') return;
  // A button reached with the Tab key: Space presses it.
  if (e.key === ' ' && at.matches(':is(button, summary):focus-visible')) return;
  const k = e.key.toLowerCase();
  if (sim.guide && tool === 'guide' && k.startsWith('arrow')) {
    // Lead the ant with the arrow keys: each press points her a few ant-lengths that way.
    const a = antById(sim, sim.guide.id);
    if (a) {
      antXY(sim, a, spot);
      const step = 12 * sp(sim).len.minor;
      setGuideTarget(sim, spot.x + (k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0), spot.y + (k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0));
    }
    e.preventDefault();
    return;
  }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
    keys.add(k);
    sel.follow = false;
    e.preventDefault();
    return;
  }
  switch (k) {
    case ' ': time.togglePause(); e.preventDefault(); break;
    case 'f': time.fastForward(); break;
    case 'g': time.slower(); break;
    case 'r': rewindOnce(); break;
    case '+': case '=': zoomBy(1.4); break;
    case '-': case '_': zoomBy(1 / 1.4); break;
    case '0': seeAll(); break;
    case 'l': toggleView('labels'); break;
    case 't': toggleView('trails'); break;
    case 'q': findQueen(); break;
    case 'h': goToEntrance(); break;
    case 'n': nextAnt(e.shiftKey); break;
    case 'm': nextRoom(e.shiftKey); break;
    case 'e': toggleKeyLead(); break;
    case 'u': hud.setFolded(!hud.folded); break;
    case 'o': if (sim.world.farm) flipLight(); break;
    case 'enter':
      if (e.target === canvas || e.target === document.body) {
        if (sel.ant) { sel.follow = !sel.follow; announce(sel.follow ? 'Following her.' : 'Stopped following.'); }
        e.preventDefault();
      }
      break;
    case 'escape': if (tool !== 'none') setTool('none'); else card.close(); break;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear()); // a key let go in another window is not heard here
window.addEventListener('resize', () => {
  // The whole ant farm was in view: keep it in view.
  const fit = renderer.farmFit(sim);
  const whole = !!fit && renderer.cam.zoom <= fit.zoom * 1.001;
  renderer.resize();
  if (whole) Object.assign(renderer.cam, renderer.farmFit(sim));
});
// Keep every control on screen and uncovered (ui/layout.ts).
const relayout = keepArranged({
  toolbar: toolbar.el, hud: hud.el, zoom: zoomEl, tools: tools.el, info: card.el, narrator: narrator.el, storybar: storyBar, toasts: toasts.el,
  autoFoldTools: (on, final) => tools.setAutoFold(on, final),
}, () => running);
let wasRunning = false;
window.addEventListener('pagehide', () => { if (running) void saveAll(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && running) void saveAll(); });

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

let last = performance.now();
let acc = 0;
let hudTimer = 0;
const speedSamples: number[] = [];
let fps = 60;
let realAcc = 0;

function frame(now: number): void {
  requestAnimationFrame(frame); // first, so that one bad frame cannot stop the colony for good
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (dt > 0) fps = fps * 0.95 + (1 / dt) * 0.05;

  panByKeys(dt);
  if (running) leadInRealTime(dt);
  if (running && !paused) {
    if (skipping) hurry(skipping.until);
    else measureSpeed(advance(dt), dt);
  }
  // Start screen backdrop: a made-up colony ticks along slowly. The class's own colony waits.
  if (!running && !inUse) tick(sim);
  followPicked(dt);
  draw();
  if (running) {
    story.update(now);
    autosave(now);
    // In story mode the narrator tells the milestones; the diary still has them.
    toasts.update(sim, (e) => story.active && e.kind === 'milestone');
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.2;
      updatePanels();
    }
  }
  if (running !== wasRunning) {
    wasRunning = running;
    document.body.classList.toggle('playing', running);
    relayout();
  }
}

function panByKeys(dt: number): void {
  const d = (600 / renderer.cam.zoom) * dt;
  if (keys.has('arrowleft') || keys.has('a')) renderer.cam.x -= d;
  if (keys.has('arrowright') || keys.has('d')) renderer.cam.x += d;
  if (keys.has('arrowup') || keys.has('w')) renderer.cam.y -= d;
  if (keys.has('arrowdown') || keys.has('s')) renderer.cam.y += d;
}

/**
 * Falling food and the led ant move in real time, even when paused or
 * fast-forwarded, so the ant always walks at her natural pace.
 */
function leadInRealTime(dt: number): void {
  // Press and hold on an ant to start leading her.
  if (drag && drag.ant && !drag.moved && !sim.guide && performance.now() - drag.t0 > HOLD_MS) {
    beginGuide(drag.ant);
    drag = null;
  }
  realAcc += dt * TICKS_PER_SECOND;
  let n = 0;
  while (realAcc >= 1 && n++ < 8) {
    realAcc -= 1;
    if (paused) updateFalling(sim); // otherwise the simulation moves it
    guideStep(sim);
  }
  if (realAcc > 1) realAcc = 0;
  // Lead an ant toward the screen edge and the view follows.
  if (steering() && pointer) {
    const m = 50;
    const v = (500 / renderer.cam.zoom) * dt;
    if (pointer.x < m) renderer.cam.x -= v;
    if (pointer.x > renderer.W - m) renderer.cam.x += v;
    if (pointer.y < m) renderer.cam.y -= v;
    if (pointer.y > renderer.H - m) renderer.cam.y += v;
    pointHer(pointer.x, pointer.y);
  }
}

/** Run the colony for one frame, at the chosen speed. Returns how many steps it took. */
function advance(dt: number): number {
  acc += dt * TICKS_PER_SECOND * SPEEDS[speedIdx];
  const t0 = performance.now();
  let ticks = 0;
  while (acc >= 1) {
    tick(sim);
    acc -= 1;
    ticks++;
    if (sim.tick % TICKS_PER_DAY === 0) {
      dayDone();
      if (paused) break;
    }
    // Keep the screen smooth: never spend more than ~14 ms a frame simulating.
    if (performance.now() - t0 > 14) {
      acc = 0;
      break;
    }
  }
  return ticks;
}

/** Hurry through the resting season: as many steps as fit in 40 ms a frame. */
function hurry(until: number): void {
  const t0 = performance.now();
  while (performance.now() - t0 < 40) {
    for (let k = 0; k < 50 && !paused; k++) {
      tick(sim);
      if (sim.tick % TICKS_PER_DAY === 0) dayDone();
    }
    if (paused || !isDormant(sim) || sim.tick >= until) {
      skipping = null;
      return;
    }
  }
}

/** A day has passed: keep it for looking back, and stop if the teacher asked for this day. */
function dayDone(): void {
  history.record(sim);
  checkpoint();
}

function measureSpeed(ticks: number, dt: number): void {
  if (dt <= 0) return;
  speedSamples.push(ticks / dt / TICKS_PER_SECOND);
  if (speedSamples.length > 30) speedSamples.shift();
  actualSpeed = speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length;
}

function followPicked(dt: number): void {
  const a = sel.follow && sel.ant ? antById(sim, sel.ant) : undefined;
  if (!a) return;
  antXY(sim, a, spot);
  const ease = reducedMotion.matches ? 1 : Math.min(1, dt * 6);
  renderer.cam.x += (spot.x - renderer.cam.x) * ease;
  renderer.cam.y += (spot.y - renderer.cam.y) * ease;
}

function draw(): void {
  renderer.clampFarmCamera(sim);
  // A calm screen: day and night would flash every few seconds at high speed.
  renderer.calm = settings().calm || reducedMotion.matches || (running && !paused && (SPEEDS[speedIdx] >= 15 || !!skipping));
  let dropAt: ViewOptions['dropAt'] = null;
  if (running && tool === 'food' && pointer) {
    const [x, y] = renderer.toWorld(pointer.x, pointer.y);
    dropAt = { x, y, ok: canDrop(sim, x, y) === 'ok' };
  }
  let guideTo: ViewOptions['guideTo'] = null;
  if (sim.guide) {
    const { tp, ti } = sim.guide;
    const p = sim.paths[tp];
    guideTo = p.kind === PathKind.Surface ? { x: ti, y: groundY(sim.world, ti) } : { x: p.xs[ti], y: p.ys[ti] };
  }
  renderer.draw(sim, {
    ...view, paused: running && paused, selected: sel.ant, hoverRoom: sel.room >= 0 ? sel.room : hoverRoom, guided: sim.guide?.id, guideTo, dropAt,
    outline: settings().outline, hover: drag ? null : hoverAnt,
  });
}

/** The panels beside the colony, a few times a second. */
function updatePanels(): void {
  hud.update(sim, { paused, speedIdx, maxSpeedIdx: maxPickIdx(), actualSpeed, firstTick: history.firstTick, lastTick: history.lastTick });
  hud.setPast(past && { day: dayOf(sim), now: dayOf(past.live) });
  const resting = sim.founded && seasonRest(sim) && !past && !story.active;
  hud.setSkip(skipping ? `${passing()}…` : resting ? `Skip the ${sp(sim).season.restName}` : null);
  tools.update(sim, tool);
  card.update(sim, steering() && tool !== 'guide');
  // (Not while looking back: a past day is only a copy.)
  if (!past) for (const c of checkChallenges(sim, { selected: sel.ant, room: sel.room, nearQueen })) {
    toasts.say(`Challenge done: ${c.text.replace(/ \(.*\)/, '')} Open the Notebook to see what's next.`, 'milestone', 9000);
  }
  nearQueen = false;
}

applySettings();
// A teacher's link can skip the start screen.
const link = linkStart();
if (link.start) {
  const { start, species, habitat = 'wild' } = link;
  startColony(start, SPECIES_LIST.find((id) => id === species) ?? remembered('antSpecies', SPECIES_LIST), habitat);
} else {
  void loadColony().then((saved) => title.show(saved));
}
requestAnimationFrame(frame);

// Handy for teachers and debugging from the browser console.
Object.assign(window, {
  antSim: {
    get state() { return sim; },
    get story() { return story; },
    get actualSpeed() { return actualSpeed; },
    get fps() { return fps; },
    /** Save now; the desktop app waits for this before it closes. */
    save: async () => { if (running) await saveAll(); },
    cam: renderer.cam,
    setCam(x: number, y: number, zoom: number) { sel.follow = false; Object.assign(renderer.cam, { x, y, zoom }); },
    advanceDays(n: number) { for (let i = 0; i < n * TICKS_PER_DAY; i++) { tick(sim); if (sim.tick % TICKS_PER_DAY === 0) history.record(sim); } },
    onGuideEvent,
  },
});
