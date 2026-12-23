import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/600.css';
import './ui/styles.css';
import { installFonts } from './ui/fonts';
installFonts();
import { SPEEDS, TICKS_PER_DAY, TICKS_PER_SECOND } from './sim/constants';
import { chambers, isLobe, roleName } from './sim/nest';
import {
  ageDays, antById, antXY, bigColony, dayOf, invalidateDerived, isDormant, newColony, tick, timeOfDay, type Habitat,
} from './sim/sim';
import { Carry, Caste, PathKind, Stage, Task, type Path, type SimState } from './sim/types';
import { groundY } from './sim/world';
import { Renderer, MAX_ZOOM } from './render/renderer';
import { History, cloneState, noteLoadedGen } from './app/history';
import { archiveCurrent, loadColony, loadRewind, saveColony, saveRewind } from './app/save';
import { Narrator } from './app/narrator';
import { Story } from './app/story';
import { checkChallenges } from './app/challenges';
import { line as adventureLine } from './sim/interact';
import pkg from '../package.json';
import { linkStart, maxSpeedIdx, settings } from './app/settings';
import { closeDialog, dialogOpen, ask, initDialogs, questionOpen } from './ui/dialog';
import { esc, h } from './ui/dom';
import { openHelp } from './ui/help';
import { Hud } from './ui/hud';
import { icon, kitIcon } from './ui/icons';
import { openNotebook } from './ui/notebook';
import { openTeacher } from './ui/teacher';
import { TitleScreen } from './ui/title';
import { artURL } from './render/art';
import { Tools, type ToolMode } from './ui/tools';
import { canGuide, dropFood, endGuide, guideStep, onGuideEvent, setGuideTarget, setWeather, startGuide, updateFalling, type GuideEvent } from './sim/interact';
import { casteInfo, roomInfo, taskInfo } from './ui/content';
import { antIconURL } from './render/sprites';
import { sp, SPECIES, SPECIES_LIST, type SpeciesId } from './sim/species';
import { closeMore, keepArranged } from './ui/layout';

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
let selected = 0;
let follow = false;
let selectedRoom = -1;
let hoverRoom = -1;
/** The ant under the mouse, for her name tag. */
let hoverAnt: { id: number; text: string } | null = null;
/** 'food' while Drop food waits for a click; 'guide' while the Lead an ant tool is on. */
let tool: ToolMode = 'none';
let pointer: { x: number; y: number } | null = null;
const view = { labels: true, trails: false };
let lastSaveDay = -1;

renderer.cam = { x: 0, y: 380, zoom: 1.2 };
canvas.tabIndex = 0;
canvas.setAttribute('role', 'application');
canvas.setAttribute('aria-roledescription', 'ant colony view');
canvas.setAttribute('aria-label', 'Ant colony. Press N for the next ant, M for the next room, Enter to follow, E to lead an ant, Q to find the queen. Arrow keys look around.');
/** Spoken by screen readers when the class picks an ant or room from the keyboard. */
const said = document.createElement('div');
said.className = 'sr-only';
said.setAttribute('aria-live', 'polite');
ui.appendChild(said);
function announce(text: string): void {
  said.textContent = '';
  window.setTimeout(() => (said.textContent = text), 30);
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function groundYAt(x: number): number {
  return groundY(sim.world, Math.round(x));
}

function goFullscreen(): void {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
}

/** The teacher website the Exit button goes back to (the web build is served under it, at play/). */
const SITE_URL = 'https://spaceghostwannabe.github.io/ant-colony-sim/';

function exitTarget(): string {
  const { protocol, hostname, pathname, origin } = location;
  // On the teacher site (or a copy of it), go to that site's front page.
  if ((protocol === 'https:' || protocol === 'http:') && hostname.endsWith('.github.io')) {
    const first = pathname.split('/').filter(Boolean)[0];
    return `${origin}/${first ? `${first}/` : ''}`;
  }
  return SITE_URL;
}

/**
 * Leave the simulation: save, then quit the desktop app, or (in a browser)
 * leave full screen and go back to the teacher website.
 */
async function exitApp(): Promise<void> {
  const inApp = running;
  if (inApp && !(await ask('Leave the ant colony?', 'Your colony is saved. You can come back to it any time.', 'Yes, leave', 'Stay'))) return;
  narrator.clear();
  if (inApp) { paused = true; await saveAll(); }
  if (/\bElectron\//.test(navigator.userAgent)) { window.close(); return; }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  const url = exitTarget();
  try {
    if (window.top && window.top !== window) window.top.location.href = url;
    else location.href = url;
  } catch {
    // Some embeds do not allow leaving the page: open the site in a new tab instead.
    window.open(url, '_blank', 'noopener');
  }
}

function setSim(s: SimState, opts: { keepCamera?: boolean } = {}): void {
  if (sim.guide) endGuide(sim);
  sim = s;
  if (sim.guide) endGuide(sim);
  invalidateDerived(sim);
  renderer.invalidateAll();
  if (!opts.keepCamera) {
    renderer.cam.x = sim.entranceX;
    renderer.cam.y = sim.founded ? 300 : -80;
    renderer.cam.zoom = sim.founded ? 1.0 : 3;
    // Ant farm: show the whole farm on its desk.
    const fit = renderer.farmFit(sim);
    if (fit && sim.founded) Object.assign(renderer.cam, fit);
    renderer.clampFarmCamera(sim);
  }
  if (!antById(sim, selected)) {
    selected = 0;
    follow = false;
  }
}

function startColony(kind: 'new' | 'big' | 'continue' | 'story', loaded?: SimState, species: SpeciesId = 'harvester', habitat: Habitat = 'wild'): void {
  history.clear();
  past = null;
  skipping = null;
  diary = null;
  goneShown = false;
  story.stop();
  narrator.clear();
  if (kind === 'continue' && loaded) {
    noteLoadedGen(loaded);
    setSim(loaded);
  } else {
    const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    // An ant farm starts on today's date, shown on the desk clock.
    const today = habitat === 'farm' ? new Date() : undefined;
    setSim(kind === 'big' ? bigColony(seed, species, undefined, habitat, today) : newColony(seed, species, habitat, today));
    if (kind !== 'big') {
      selected = sim.queenId;
      follow = true;
    }
  }
  lastSaveDay = dayOf(sim);
  history.record(sim);
  if (kind === 'continue') {
    // Rewind days kept from the last lesson.
    const live = sim;
    void loadRewind(live).then((snaps) => {
      if (sim !== live || !snaps.length) return;
      history.restore([...snaps.filter((sn) => sn.tick < live.tick), ...history.snaps]);
    });
  }
  lastToastIndex = sim.events.length - 1;
  if (kind !== 'continue' && kind !== 'story') {
    const e = sim.events[sim.events.length - 1];
    if (e) eventToast(e);
  }
  speedIdx = Math.min(1, maxSpeedIdx());
  if (kind === 'story') story.start();
  storyBar.hidden = kind !== 'story';
  inUse = true;
  enterColony();
  void saveColony(sim);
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
  if (!settings().rewind) return;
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
  if (!settings().rewind) return;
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
  const ok = await ask('Go back to day ' + from + '?', `If you carry on from day ${from}, days ${from + 1} to ${to} will be lost.`, 'Yes, carry on from day ' + from, `No, back to day ${to}`);
  if (!ok) {
    backToNow();
    return false;
  }
  past = null;
  history.dropAfter(sim.tick);
  lastSaveDay = dayOf(sim);
  void saveColony(sim);
  return true;
}

/** Play, fast forward or a speed choice while looking back first asks to carry on from there. */
async function resume(then: () => void): Promise<void> {
  if (past && !(await keepPast())) return;
  then();
}

/**
 * Skip the resting season: run the sim as fast as the computer can until the
 * colony wakes up. Nothing happens while ants rest, so this only saves waiting.
 */
/** A teacher checkpoint: on the chosen day, pause so the class can look together. True if it paused. */
function checkpoint(): boolean {
  const stop = settings().stopDay;
  if (!stop || dayOf(sim) !== stop) return false;
  paused = true;
  toast(`Day ${stop}! Your teacher asked the colony to stop here. Look closely, then press play to go on.`, 'milestone');
  return true;
}
function startSkip(): void {
  if (skipping || past || !isDormant(sim) || sim.weather === 'cold') return;
  skipping = { until: sim.tick + 250 * TICKS_PER_DAY };
  paused = false;
  toast(`${restName()} is passing quickly…`, 'info', 4000);
}
function restName(): string {
  return sp(sim).id === 'winter' ? 'The summer rest' : 'Winter';
}

/** The colony to save: the newest one, even while looking at a past day. */
function liveSim(): SimState {
  return past ? past.live : sim;
}

/** Save the colony and the rewind days, so the next lesson can still look back. */
async function saveAll(): Promise<void> {
  const s = liveSim();
  await Promise.all([saveColony(s), settings().rewind && saveRewind(s, history.keepers().filter((sn) => sn.tick <= s.tick))]);
}

const hud = new Hud(ui, {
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
    leaveStory();
    void resume(() => {
      if (!paused) speedIdx = Math.min(maxSpeedIdx(), speedIdx + 1);
      paused = false;
    });
  },
  setSpeed(i) {
    leaveStory();
    void resume(() => {
      speedIdx = Math.min(maxSpeedIdx(), i);
      paused = false;
    });
  },
  scrub(t) {
    showPastTick(t);
  },
  keepPast() {
    void keepPast();
  },
  backToNow,
  skipRest() { leaveStoryIfDriving(); startSkip(); },
});
hud.showRewind(settings().rewind);

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

const toolbar = h('div', { id: 'toolbar' });
toolbar.innerHTML = `
  <button data-t="menu" class="pin" title="Go to the start screen. Your colony is saved">Menu</button>
  <button data-t="notebook" title="Ant facts, chart, diary and challenges">${icon('notebook')}Notebook</button>
  <button data-t="labels" title="Show room names [L]">Room names</button>
  <button data-t="trails" title="Show scent trails [T]">Scent trails</button>
  <button data-t="voice" class="mute"></button>
  <button data-t="help" title="How everything works">Help</button>
  <button data-t="full" class="square" title="Full screen" aria-label="Full screen">${icon('full')}</button>
  <button data-t="more" class="pin" title="More buttons" aria-haspopup="true" aria-expanded="false" hidden>More ▾</button>
  <button data-t="exit" class="pin exit" title="Leave the ant colony. Your colony is saved">✕ Exit</button>
  <div class="moremenu panel" role="group" aria-label="More buttons" hidden></div>
`;
ui.appendChild(toolbar);
const tb = (k: string) => toolbar.querySelector<HTMLButtonElement>(`[data-t=${k}]`)!;
toolbar.querySelectorAll<HTMLElement>('[data-t]').forEach((b, i) => (b.dataset.order = String(i)));
// Buttons that do not fit on the row live in the More menu (see ui/layout.ts).
const moreMenu = toolbar.querySelector<HTMLElement>('.moremenu')!;
tb('more').onclick = () => {
  const open = moreMenu.hidden;
  moreMenu.hidden = !open;
  tb('more').setAttribute('aria-expanded', String(open));
  if (open) {
    moreMenu.style.left = `${tb('more').offsetLeft}px`;
    moreMenu.querySelector<HTMLButtonElement>('button')?.focus();
  }
};
// A click on a menu button, or anywhere else, closes the menu.
moreMenu.addEventListener('click', () => closeMore(toolbar));
document.addEventListener('pointerdown', (e) => { if (!moreMenu.hidden && !toolbar.contains(e.target as Node)) closeMore(toolbar); });
moreMenu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMore(toolbar); tb('more').focus(); } });
tb('exit').onclick = () => void exitApp();
tb('notebook').onclick = () => openNotebook(notebook);
tb('labels').onclick = () => { view.labels = !view.labels; syncToolbar(); };
tb('trails').onclick = () => { view.trails = !view.trails; syncToolbar(); };
tb('help').onclick = () => openHelp(VERSION);
tb('voice').onclick = () => narrator.setMuted(!narrator.muted);
narrator.onMute = () => syncToolbar();
tb('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : goFullscreen());
tb('menu').onclick = () => void toMenu();
function syncToolbar(): void {
  // A mute toggle: pressed (highlighted, "Mute: ON") while the sound is off. The app launches muted.
  const muted = narrator.muted;
  const v = tb('voice');
  v.innerHTML = muted ? `${icon('mute')}Mute: ON` : `${icon('sound')}Mute: OFF`;
  v.setAttribute('aria-label', muted ? 'Mute is on. The sound is off.' : 'Mute is off. The sound is on.');
  v.title = muted ? 'Mute is on: click to turn the sound on' : 'Sound is on: click to mute';
  for (const [k, on] of [['voice', muted], ['labels', view.labels], ['trails', view.trails]] as const) {
    tb(k).classList.toggle('on', on);
    tb(k).setAttribute('aria-pressed', String(on));
  }
}
syncToolbar();

function findQueen(): void {
  const q = antById(sim, sim.queenId);
  if (!q) return;
  selected = q.id;
  selectedRoom = -1;
  follow = true;
  renderer.cam.zoom = Math.max(renderer.cam.zoom, 3);
}

function goToEntrance(): void {
  follow = false;
  Object.assign(renderer.cam, { x: sim.entranceX, y: 40, zoom: 3 });
}

// Where to look: places to go to, and closer or farther.
const zoomEl = h('div', { id: 'zoom', role: 'group', 'aria-label': 'Where to look' }, `
  <div class="goto">
    <button data-z="queen" title="Find the queen [Q]">${icon('crown')}Queen</button>
    <button data-z="home" title="Go to the nest entrance [H]">Entrance</button>
    <button data-z="all" title="See the whole nest [0]">Whole nest</button>
  </div>
  <div class="closer">
    <button data-z="in" aria-label="Zoom in" title="Zoom in [+]">${kitIcon('zoom_in_button', '+')}</button>
    <button data-z="out" aria-label="Zoom out" title="Zoom out [-]">${kitIcon('zoom_out_button', '−')}</button>
  </div>`);
ui.appendChild(zoomEl);
for (const [k, go] of [['queen', findQueen], ['home', goToEntrance], ['all', seeAll], ['in', () => zoomBy(1.4)], ['out', () => zoomBy(1 / 1.4)]] as const) {
  zoomEl.querySelector<HTMLButtonElement>(`[data-z=${k}]`)!.onclick = go;
}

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
  if (!follow) {
    renderer.cam.x += wx - wx2;
    renderer.cam.y += wy - wy2;
  }
}

function seeAll(): void {
  follow = false;
  const fit = renderer.farmFit(sim);
  if (fit) {
    Object.assign(renderer.cam, fit);
    return;
  }
  let minX = sim.entranceX - 200, maxX = sim.entranceX + 200, maxY = 200;
  for (const p of sim.paths) {
    for (let i = 0; i < p.dug; i += 8) {
      minX = Math.min(minX, p.xs[i]);
      maxX = Math.max(maxX, p.xs[i]);
      maxY = Math.max(maxY, p.ys[i]);
    }
  }
  const top = -160;
  const zx = (renderer.W - 420) / (maxX - minX + 200);
  const zy = (renderer.H - 60) / (maxY - top + 80);
  renderer.cam.zoom = Math.max(renderer.minZoom(sim), Math.min(4, Math.min(zx, zy)));
  renderer.cam.x = (minX + maxX) / 2 + 150 / renderer.cam.zoom;
  renderer.cam.y = (top + maxY) / 2 + 20;
}

// ---------------------------------------------------------------------------
// Info card (selected ant or room)
// ---------------------------------------------------------------------------

const info = h('div', { id: 'info', class: 'panel', role: 'region', 'aria-label': 'The ant or room you picked' });
ui.appendChild(info);
const iconCache = new Map<string, string>();
function antIcon(c: Caste, callow: boolean): string {
  const id = sim.species ?? 'harvester';
  const k = `${id}${c}${callow}`;
  if (!iconCache.has(k)) iconCache.set(k, antIconURL(id, c, callow));
  return iconCache.get(k)!;
}

let infoKey = '';
/** "Her day": what the picked ant has been doing, and what happened if she is gone. */
let diary: { id: number; title: string; age: number; winged: boolean; scale: number; died: number; log: { when: string; text: string }[]; last: string } | null = null;
function partOfDay(): string {
  const t = timeOfDay(sim);
  return t < 0.22 ? 'night' : t < 0.5 ? 'morning' : t < 0.75 ? 'afternoon' : t < 0.88 ? 'evening' : 'night';
}
function noteDiary(id: number, title: string, age: number, job: string, where: string, winged: boolean): void {
  if (!diary || diary.id !== id) diary = { id, title, age, winged, scale: sim.scale ?? 1, died: -1, log: [], last: '' };
  diary.age = age;
  diary.title = title;
  const what = `${job}, ${where}`;
  if (what === diary.last) return;
  diary.last = what;
  diary.log.push({ when: `Day ${dayOf(sim)}, ${partOfDay()}`, text: what });
  if (diary.log.length > 6) diary.log.shift();
}
function diaryHtml(): string {
  if (!diary || diary.log.length < 2) return '';
  return `<details class="herday"><summary>Her day so far</summary><ul>${[...diary.log].reverse().map((e) => `<li><b>${esc(e.when)}:</b> ${esc(e.text)}</li>`).join('')}</ul></details>`;
}
function goneHtml(): string {
  if (!diary) return '';
  const d = diary;
  const why = d.died >= 0
    ? `${esc(d.title)} died when she was ${d.died} day${d.died === 1 ? '' : 's'} old. Worker ants of this kind live about ${Math.round(sp(sim).life.workerLife[0])} days. An undertaker ant will carry her body out of the nest.`
    : (sim.scale ?? 1) !== d.scale
      ? `The colony grew so big that each ant you see now stands for ${sim.scale} real ants, so ${esc(d.title)} is not shown any more.`
      : d.winged
        ? `${esc(d.title)} flew away from the nest on a mating flight.`
        : `${esc(d.title)} died when she was about ${d.age} days old. Her sisters carried her body out of the nest.`;
  return `<button class="x" data-i="close" title="Close [Esc]">✕</button><h3>${esc(d.title)}</h3><p>${why}</p>${diaryHtml()}<div class="btns"><button data-i="close2">Pick another ant</button></div>`;
}
let goneShown = false;
function updateInfo(): void {
  let html = '';
  if (goneShown && diary) html = goneHtml();
  if (selected) {
    const a = antById(sim, selected);
    if (!a || a.task === Task.Dead) {
      if (diary && diary.id === selected && a && diary.died < 0) diary.died = Math.floor(ageDays(sim, a));
      if (diary && diary.id === selected) { goneShown = true; html = goneHtml(); }
      selected = 0;
      follow = false;
    } else {
      const age = ageDays(sim, a);
      const callow = a.caste !== Caste.Queen && age < 4;
      const species = sim.species ?? 'harvester';
      const job = sim.guide?.id === a.id
        ? { name: 'Following you', text: 'You are leading her. She can only walk where the ants have dug tunnels, or on the ground outside. Let go of the mouse and she goes back to work.' }
        : taskInfo(species, a.task);
      const caste = casteInfo(species, a.caste);
      const item = sp(sim).food.item;
      const carry = ['', 'a load of sand', `${/^[aeiou]/.test(item) ? 'an' : 'a'} ${item}`, 'an egg', 'a larva', 'a pupa', 'an ant that died'][a.carry];
      const where = a.path < 0 ? 'in the air' : a.path === 0 ? 'outside, on the ground' : sim.paths[a.path].kind === 2 ? `in the ${roleName(sim, sim.paths[a.path].role).toLowerCase()}` : 'in a tunnel';
      const ageText = a.caste === Caste.Queen && !sim.founded ? 'young queen'
        : a.caste === Caste.Queen && age < 365 ? `started this colony ${Math.floor(age)} day${Math.floor(age) === 1 ? '' : 's'} ago`
        : age >= 365 ? `about ${Math.round(age / 365)} year${Math.round(age / 365) === 1 ? '' : 's'} old` : `${Math.floor(age)} day${Math.floor(age) === 1 ? '' : 's'} old`;
      const title = a.caste === Caste.Queen ? 'The Queen' : `${caste.name} #${a.id}`;
      goneShown = false;
      noteDiary(a.id, title, Math.floor(age), job.name, where, a.caste === Caste.Male || a.caste === Caste.Gyne);
      html = `
        <button class="x" data-i="close" title="Close [Esc]">✕</button>
        <h3><img alt="" src="${antIcon(a.caste, callow)}">${esc(title)}</h3>
        <div class="row"><span class="chip">${ageText}</span><span class="chip">Job: ${job.name}</span>${carry ? `<span class="chip">Carrying ${carry}</span>` : ''}</div>
        <p>${job.text}</p>
        ${caste.text ? `<p class="small">${caste.text}${callow ? ' This ant is new, so her body is still pale and soft.' : ''}${a.nanitic ? ' She is one of the first, extra-small "nanitic" workers.' : ''}</p>` : ''}
        <p class="small">Now ${where}.</p>
        ${diaryHtml()}
        <div class="btns"><button data-i="follow" class="${follow ? 'on' : ''}">${follow ? 'Following' : 'Follow'}</button></div>`;
    }
  } else if (selectedRoom >= 0) {
    goneShown = false;
    const p = sim.paths[selectedRoom];
    let eggs = 0, larvae = 0, pupae = 0, ants = 0;
    for (const b of sim.brood) if (b.path === p.id && !b.carried) b.stage === Stage.Egg ? eggs++ : b.stage === Stage.Larva ? larvae++ : pupae++;
    for (const a of sim.ants) if (a.path === p.id && a.task !== Task.Dead) ants += sim.scale ?? 1;
    const sc = sim.scale ?? 1;
    eggs *= sc; larvae *= sc; pupae *= sc;
    const food = sp(sim).food;
    const stored = p.seeds ? (food.living ? `${p.seeds.toLocaleString()} loads of food stored in fat ants` : food.garden ? `fungus garden: ${p.seeds.toLocaleString()} loads` : `${p.seeds.toLocaleString()} ${food.kind === 'seed' ? 'seeds' : 'loads of food'}`) : '';
    html = `
      <button class="x" data-i="close" title="Close [Esc]">✕</button>
      <h3>${roleName(sim, p.role)}</h3>
      <div class="row"><span class="chip">${Math.round(p.ys[0] / 10)} cm deep</span><span class="chip">${(p.dug / 10).toFixed(1)} cm long</span><span class="chip">${ants} ants here</span></div>
      <p>${roomInfo(sim.species ?? 'harvester', p.role)}</p>
      <div class="row">${stored ? `<span class="chip">${stored}</span>` : ''}${eggs ? `<span class="chip">${eggs} eggs</span>` : ''}${larvae ? `<span class="chip">${larvae} larvae</span>` : ''}${pupae ? `<span class="chip">${pupae} pupae</span>` : ''}</div>`;
  }
  if (html !== infoKey) {
    infoKey = html;
    info.innerHTML = html;
    info.classList.toggle('show', !!html);
    info.querySelector<HTMLButtonElement>('[data-i=close]')?.addEventListener('click', clearSelection);
    info.querySelector<HTMLButtonElement>('[data-i=close2]')?.addEventListener('click', clearSelection);
    const det = info.querySelector<HTMLDetailsElement>('details.herday');
    if (det) { det.open = herDayOpen; det.addEventListener('toggle', () => (herDayOpen = det.open)); }
    info.querySelector<HTMLButtonElement>('[data-i=follow]')?.addEventListener('click', () => { follow = !follow; });
  }
}

let herDayOpen = false;
function clearSelection(): void {
  goneShown = false;
  diary = null;
  selected = 0;
  selectedRoom = -1;
  follow = false;
}

// ---------------------------------------------------------------------------
// Toasts (diary events)
// ---------------------------------------------------------------------------

const toasts = h('div', { id: 'toasts', 'aria-live': 'polite' });
ui.appendChild(toasts);
let lastToastIndex = -1;
let lastEventsRef: unknown = null;

function toast(text: string, kind: string, ms = kind === 'milestone' || kind === 'warn' ? 12000 : 6500): void {
  addToast(esc(text), kind, ms);
}
/** Something that happened in the colony: the message says on which day. */
function eventToast(e: { day: number; text: string; kind: string }): void {
  addToast(`<b>Day ${e.day}:</b> ${esc(e.text)}`, e.kind, e.kind === 'milestone' || e.kind === 'warn' ? 12000 : 6500);
}
function addToast(html: string, kind: string, ms: number): void {
  const t = h('div', { class: `toast panel ${kind}` }, `<span>${html}</span><button class="x" aria-label="Close" title="Close">✕</button>`);
  toasts.appendChild(t);
  while (toasts.children.length > 3) toasts.firstElementChild!.remove();
  holdOnHover(t, ms);
}

/** Remove a message after `ms`, but never while the mouse rests on it, so slow readers can finish. */
function holdOnHover(t: HTMLElement, ms: number): void {
  let left = ms;
  let hover = false;
  t.onpointerenter = () => (hover = true);
  t.onpointerleave = () => (hover = false);
  t.querySelector<HTMLButtonElement>('.x')?.addEventListener('click', () => t.remove());
  const iv = window.setInterval(() => {
    if (!t.isConnected) { clearInterval(iv); return; }
    if (!hover) left -= 250;
    if (left <= 0) { t.remove(); clearInterval(iv); }
  }, 250);
}

function checkEvents(): void {
  if (lastEventsRef !== sim.events) {
    lastEventsRef = sim.events;
    lastToastIndex = sim.events.length - 1;
    return;
  }
  while (lastToastIndex < sim.events.length - 1) {
    lastToastIndex++;
    const e = sim.events[lastToastIndex];
    // In story mode the narrator tells the milestones; the diary still has them.
    if (story.active && e.kind === 'milestone') continue;
    eventToast(e);
  }
}

// ---------------------------------------------------------------------------
// Dialogs (ui/dialog.ts) and the Notebook (ui/notebook.ts)
// ---------------------------------------------------------------------------

initDialogs(ui, () => {
  const wasPaused = paused;
  paused = true;
  return () => { paused = wasPaused; };
});

const notebook = {
  sim: () => sim,
  k2: () => settings().k2,
};

// ---------------------------------------------------------------------------
// Title screen
// ---------------------------------------------------------------------------

const VERSION = pkg.version;

const title = new TitleScreen(ui, {
  version: VERSION,
  async create(kind, species, habitat) {
    await archiveCurrent();
    startColony(kind, undefined, species, habitat);
  },
  resume(saved) {
    // Back from the Menu button: the colony is still here, exactly as it was left.
    if (inUse) enterColony();
    else startColony('continue', saved.state);
  },
  async openColony(s) {
    await archiveCurrent();
    startColony('continue', s);
  },
  say(text) { if (!running) void narrator.say(text, 'ui'); },
  help: () => openHelp(VERSION),
  teacher: () => openTeacher(VERSION, applySettings),
  exit: () => void exitApp(),
});

/** Leave the colony for the start screen. It is saved first, and Continue carries on from here. */
async function toMenu(): Promise<void> {
  if (!running) return;
  backToNow();
  setTool('none');
  running = false;
  skipping = null;
  story.stop();
  narrator.clear();
  toasts.replaceChildren();
  await saveAll();
  title.show(await loadColony());
}

/** Apply teacher settings to the screen (K-2 look, hidden tools and rewind). */
function applySettings(): void {
  const st = settings();
  document.body.classList.toggle('k2', st.k2);
  hud.showRewind(st.rewind);
  tools.el.classList.toggle('off', !st.tools);
  title.refresh();
  speedIdx = Math.min(speedIdx, maxSpeedIdx());
  if (!st.tools && tool !== 'none') setTool('none');
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; ant: number; t0: number; steer: boolean } | null = null;
/** Press and hold an ant (or press and drag from her) to lead her. */
const HOLD_MS = 220;
canvas.addEventListener('pointerdown', (e) => {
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
      const [wx, wy] = renderer.toWorld(e.clientX, e.clientY);
      setGuideTarget(sim, wx, wy);
    } else {
      const a = renderer.pickAnt(sim, e.clientX, e.clientY);
      if (a && canGuide(sim, a)) {
        beginGuide(a.id, false);
        drag = null;
        return;
      }
    }
  } else if (running && tool === 'none') {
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
    toast('Lights off! The desk lamp is on. Drag its arm or head, or drag the circle of light, to look at part of the farm.', 'info', 8000);
  }
}

let tipShown = false;
function beginGuide(id: number, followPointer = true): void {
  const a = antById(sim, id);
  if (!a || !startGuide(sim, a)) return;
  selected = id;
  selectedRoom = -1;
  follow = tool === 'guide';
  canvas.classList.add('guiding');
  if (followPointer && pointer) { const [wx, wy] = renderer.toWorld(pointer.x, pointer.y); setGuideTarget(sim, wx, wy); }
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
  setSpeed(i) { speedIdx = Math.min(i, maxSpeedIdx()); },
  fastIdx: () => maxSpeedIdx(),
  paused: () => paused || !!past || dialogOpen(),
  followAnt(id, zoom) {
    if (!antById(sim, id) || sim.guide) return;
    selected = id;
    selectedRoom = -1;
    follow = true;
    renderer.cam.zoom = Math.max(renderer.minZoom(sim), Math.min(MAX_ZOOM, zoom));
  },
  showNest() { if (!sim.guide) { selected = 0; seeAll(); } },
  skipRest() { startSkip(); },
  skipping: () => !!skipping,
  ended(finished) {
    storyBar.hidden = true;
    speedIdx = Math.min(1, maxSpeedIdx());
    if (finished) toast('The end of the story, and the start of your colony! You are in charge now.', 'milestone');
  },
}, narrator);
storyBar.querySelector<HTMLButtonElement>('[data-sb=stop]')!.onclick = () => leaveStory();
/** The class took the controls: end the story and say so. */
function leaveStoryIfDriving(): void {
  if (story.active) leaveStory();
}
function leaveStory(): void {
  if (!story.active) return;
  story.stop();
  toast('Story stopped. You are in charge now!', 'info', 5000);
}

canvas.addEventListener('pointermove', (e) => {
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
    const [wx, wy] = renderer.toWorld(e.clientX, e.clientY);
    setGuideTarget(sim, wx, wy);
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
      follow = false;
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
    hoverAnt = a ? { id: a.id, text: a.caste === Caste.Queen ? 'The queen' : casteInfo(sim.species ?? 'harvester', a.caste).name } : null;
  }
});
canvas.addEventListener('pointerleave', () => { hoverAnt = null; if (!drag && !sim.guide) pointer = null; });
canvas.addEventListener('pointerup', (e) => {
  canvas.classList.remove('dragging');
  if (renderer.farm.dragging) {
    renderer.farm.endDrag();
    canvas.style.cursor = '';
    drag = null;
    return;
  }
  if (sim.guide && tool !== 'guide') {
    // Held mouse: letting go ends the adventure.
    stopGuide();
    drag = null;
    return;
  }
  if (drag?.steer) {
    drag = null;
    return;
  }
  if (drag && !drag.moved && running) {
    if (tool === 'food') {
      const [wx, wy] = renderer.toWorld(e.clientX, e.clientY);
      const r = dropFood(sim, wx, wy);
      const why = {
        ok: '',
        underground: 'Drop food on the ground, not underground. Click just above the ground line.',
        far: 'That is farther than these ants go to look for food. Try closer to the nest.',
        nest: 'That is right on the nest entrance. Try a little to the side.',
      }[r];
      if (why) toast(why, 'warn', 5000);
      else setTool('none');
    } else if (tool === 'guide') {
      // Clicked empty ground while picking: nothing to do.
    } else {
      const a = renderer.pickAnt(sim, e.clientX, e.clientY);
      if (a) {
        selected = a.id;
        selectedRoom = -1;
        // Clicking an ant follows her, so a child sees who was picked.
        follow = true;
      } else {
        const r: Path | null = renderer.pickRoom(sim, e.clientX, e.clientY);
        selectedRoom = r ? r.id : -1;
        if (r) { selected = 0; follow = false; }
      }
    }
  }
  drag = null;
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomBy(Math.pow(1.0015, -e.deltaY), e.clientX, e.clientY);
}, { passive: false });

function hud_toggle(): void {
  if (paused) void resume(() => { paused = false; });
  else paused = true;
}

// Keyboard picking, for children who use a keyboard or switch instead of a mouse.
// N / Shift+N step through the ants nearest the one picked (or the middle of the
// screen); M / Shift+M step through the rooms from the top down.
const kbTrail: number[] = [];
const kbPos = { x: 0, y: 0, ang: 0 };
function describeAnt(id: number): string {
  const a = antById(sim, id);
  if (!a) return '';
  const species = sim.species ?? 'harvester';
  const who = a.caste === Caste.Queen ? 'The queen' : casteInfo(species, a.caste).name;
  return `${who}. Job: ${taskInfo(species, a.task).name}. ${Math.floor(ageDays(sim, a))} days old.`;
}
function pickAntByKey(id: number): void {
  selected = id;
  selectedRoom = -1;
  follow = true;
  renderer.cam.zoom = Math.max(renderer.cam.zoom, 3);
  announce(describeAnt(id));
}
function nextAnt(back: boolean): void {
  if (back) {
    kbTrail.pop();
    while (kbTrail.length && !antById(sim, kbTrail[kbTrail.length - 1])) kbTrail.pop();
    if (kbTrail.length) pickAntByKey(kbTrail[kbTrail.length - 1]);
    return;
  }
  const cur = selected ? antById(sim, selected) : undefined;
  let fx = renderer.cam.x, fy = renderer.cam.y;
  if (cur) { antXY(sim, cur, kbPos); fx = kbPos.x; fy = kbPos.y; }
  const seen = new Set(kbTrail.slice(-40));
  let best = 0, bd = Infinity;
  for (const a of sim.ants) {
    if (a.task === Task.Dead || a.id === selected || seen.has(a.id) || a.path < 0) continue;
    antXY(sim, a, kbPos);
    const d = (kbPos.x - fx) ** 2 + (kbPos.y - fy) ** 2;
    if (d < bd) { bd = d; best = a.id; }
  }
  if (!best) return;
  kbTrail.push(best);
  if (kbTrail.length > 200) kbTrail.shift();
  pickAntByKey(best);
}
function nextRoom(back: boolean): void {
  const rooms = chambers(sim).filter((p) => !isLobe(sim, p)).sort((a, b) => a.ys[0] - b.ys[0] || a.xs[0] - b.xs[0]);
  if (!rooms.length) return;
  const i = rooms.findIndex((p) => p.id === selectedRoom);
  const p = rooms[(i < 0 ? (back ? rooms.length - 1 : 0) : i + (back ? rooms.length - 1 : 1)) % rooms.length];
  selected = 0;
  follow = false;
  selectedRoom = p.id;
  const mid = Math.floor(p.dug / 2);
  renderer.cam.x = p.xs[mid];
  renderer.cam.y = p.ys[mid];
  renderer.cam.zoom = Math.max(renderer.cam.zoom, 2.5);
  announce(`${roleName(sim, p.role)}, ${Math.round(p.ys[0] / 10)} centimeters deep.`);
}
/** E: lead the picked ant with the arrow keys, or let her go. */
function toggleKeyLead(): void {
  if (sim.guide) { setTool('none'); announce('You let her go.'); return; }
  const a = selected ? antById(sim, selected) : undefined;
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
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (sim.guide && tool === 'guide' && k.startsWith('arrow')) {
    // Lead the ant with the arrow keys: each press points her a few ant-lengths that way.
    const a = antById(sim, sim.guide.id);
    if (a) {
      antXY(sim, a, kbPos);
      const step = 12 * sp(sim).len.minor;
      setGuideTarget(sim, kbPos.x + (k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0), kbPos.y + (k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0));
    }
    e.preventDefault();
    return;
  }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
    keys.add(k);
    follow = false;
    e.preventDefault();
    return;
  }
  switch (k) {
    case ' ': hud_toggle(); e.preventDefault(); break;
    case 'f': leaveStory(); void resume(() => { if (!paused) speedIdx = Math.min(maxSpeedIdx(), speedIdx + 1); paused = false; }); break;
    case 'g': leaveStory(); speedIdx = Math.max(0, speedIdx - 1); break;
    case 'r': rewindOnce(); break;
    case '+': case '=': zoomBy(1.4); break;
    case '-': case '_': zoomBy(1 / 1.4); break;
    case '0': seeAll(); break;
    case 'l': view.labels = !view.labels; syncToolbar(); break;
    case 't': view.trails = !view.trails; syncToolbar(); break;
    case 'q': findQueen(); break;
    case 'h': goToEntrance(); break;
    case 'n': nextAnt(e.shiftKey); break;
    case 'm': nextRoom(e.shiftKey); break;
    case 'e': toggleKeyLead(); break;
    case 'u': hud.setFolded(!hud.folded); break;
    case 'o': if (sim.world.farm) flipLight(); break;
    case 'enter':
      if (e.target === canvas || e.target === document.body) {
        if (selected) { follow = !follow; announce(follow ? 'Following her.' : 'Stopped following.'); }
        e.preventDefault();
      }
      break;
    case 'escape': if (tool !== 'none') setTool('none'); else clearSelection(); break;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('resize', () => renderer.resize());
// Keep every control on screen and uncovered (ui/layout.ts).
const relayout = keepArranged({
  toolbar, hud: hud.el, zoom: zoomEl, tools: tools.el, info, narrator: narrator.el, storybar: storyBar, toasts,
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
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (dt > 0) fps = fps * 0.95 + (1 / dt) * 0.05;

  // Keyboard panning
  const panSpeed = 600 / renderer.cam.zoom;
  if (keys.has('arrowleft') || keys.has('a')) renderer.cam.x -= panSpeed * dt;
  if (keys.has('arrowright') || keys.has('d')) renderer.cam.x += panSpeed * dt;
  if (keys.has('arrowup') || keys.has('w')) renderer.cam.y -= panSpeed * dt;
  if (keys.has('arrowdown') || keys.has('s')) renderer.cam.y += panSpeed * dt;

  // Press and hold on an ant to start leading her.
  if (running && drag && drag.ant && !drag.moved && !sim.guide && performance.now() - drag.t0 > HOLD_MS) {
    beginGuide(drag.ant);
    drag = null;
  }
  // Falling food and the led ant move in real time, even when paused or fast-forwarded,
  // so the ant always walks at her natural pace.
  if (running) {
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
      const v = 500 / renderer.cam.zoom * dt;
      if (pointer.x < m) renderer.cam.x -= v;
      if (pointer.x > renderer.W - m) renderer.cam.x += v;
      if (pointer.y < m) renderer.cam.y -= v;
      if (pointer.y > renderer.H - m) renderer.cam.y += v;
      const [wx, wy] = renderer.toWorld(pointer.x, pointer.y);
      setGuideTarget(sim, wx, wy);
    }
  }

  let ticks = 0;
  if (running && skipping && !paused) {
    const t0 = performance.now();
    while (performance.now() - t0 < 40) {
      let hitStop = false;
      for (let k = 0; k < 50; k++) {
        tick(sim);
        if (sim.tick % TICKS_PER_DAY === 0) {
          history.record(sim);
          if (checkpoint()) { hitStop = true; break; }
        }
      }
      if (hitStop || !isDormant(sim) || sim.tick >= skipping.until) {
        skipping = null;
        lastSaveDay = dayOf(sim);
        void saveColony(sim);
        break;
      }
    }
  } else if (running && !paused) {
    acc += dt * TICKS_PER_SECOND * SPEEDS[speedIdx];
    const t0 = performance.now();
    while (acc >= 1) {
      tick(sim);
      acc -= 1;
      ticks++;
      if (sim.tick % TICKS_PER_DAY === 0) {
        history.record(sim);
        const day = dayOf(sim);
        checkpoint();
        if (day - lastSaveDay >= 3) {
          lastSaveDay = day;
          if (day % 15 < 3) void saveAll(); // rewind days now and then; they are bigger
          else void saveColony(sim);
        }
        if (paused) break;
      }
      // Keep the screen smooth: never spend more than ~14 ms a frame simulating.
      if (performance.now() - t0 > 14) {
        acc = 0;
        break;
      }
    }
  } else if (!running && !inUse) {
    // Start screen backdrop: a made-up colony ticks along slowly. The class's own colony waits.
    tick(sim);
  }
  if (running && !paused && dt > 0) {
    speedSamples.push(ticks / dt / TICKS_PER_SECOND);
    if (speedSamples.length > 30) speedSamples.shift();
    actualSpeed = speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length;
  }

  if (follow && selected) {
    const a = antById(sim, selected);
    if (a) {
      const p = { x: 0, y: 0, ang: 0 };
      antXY(sim, a, p);
      const ease = reducedMotion.matches ? 1 : Math.min(1, dt * 6);
      renderer.cam.x += (p.x - renderer.cam.x) * ease;
      renderer.cam.y += (p.y - renderer.cam.y) * ease;
    }
  }

  renderer.clampFarmCamera(sim);
  // A calm screen: day and night would flash every few seconds at high speed.
  renderer.calm = settings().calm || reducedMotion.matches || (running && !paused && (SPEEDS[speedIdx] >= 15 || !!skipping));
  let dropAt: { x: number; y: number; ok: boolean } | null = null;
  if (running && tool === 'food' && pointer) {
    const [wx, wy] = renderer.toWorld(pointer.x, pointer.y);
    dropAt = { x: wx, y: wy, ok: wy <= groundYAt(wx) + 30 };
  }
  let guideTo: { x: number; y: number } | null = null;
  if (sim.guide) {
    const p = sim.paths[sim.guide.tp];
    guideTo = p.kind === PathKind.Surface ? { x: sim.guide.ti, y: groundYAt(sim.guide.ti) } : { x: p.xs[sim.guide.ti], y: p.ys[sim.guide.ti] };
  }
  renderer.draw(sim, { labels: view.labels, trails: view.trails, selected, hoverRoom: selectedRoom >= 0 ? selectedRoom : hoverRoom, guided: sim.guide?.id ?? 0, guideTo, dropAt, outline: settings().outline, hover: hoverAnt && !drag ? hoverAnt : null });

  if (running) {
    story.update(now);
    checkEvents();
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.2;
      hud.update(sim, paused, speedIdx, actualSpeed, history.firstTick, history.lastTick, maxSpeedIdx());
      hud.setPast(past ? dayOf(sim) : null, past ? dayOf(past.live) : 0);
      const resting = sim.founded && isDormant(sim) && sim.weather !== 'cold' && !past && !story.active;
      hud.setSkip(skipping ? `${restName()} is passing…` : resting ? `Skip ${sp(sim).id === 'winter' ? 'the summer rest' : 'winter'}` : null);
      tools.update(sim, tool);
      updateInfo();
      for (const c of checkChallenges(sim, { selected, room: selectedRoom, nearQueen })) toast(`Challenge done: ${c.text.replace(/ \(.*\)/, '')} Open the Notebook to see what's next.`, 'milestone', 9000);
      nearQueen = false;
    }
  }
  if (running !== wasRunning) {
    wasRunning = running;
    document.body.classList.toggle('playing', running);
    relayout();
  }
  requestAnimationFrame(frame);
}

applySettings();
// A teacher's link can skip the start screen.
const ls = linkStart();
if (ls.start) {
  const spc = (SPECIES_LIST as string[]).includes(ls.species ?? '') ? (ls.species as SpeciesId) : ((localStorage.getItem('antSpecies') as SpeciesId) || 'harvester');
  void archiveCurrent().then(() => startColony(ls.start!, undefined, SPECIES[spc] ? spc : 'harvester', ls.habitat ?? 'wild'));
} else {
  void loadColony().then((saved) => title.show(saved));
}
requestAnimationFrame(frame);

// Handy for teachers and debugging from the browser console.
(window as unknown as { antSim: unknown }).antSim = { get state() { return sim; }, cam: renderer.cam, setCam(x: number, y: number, z: number) { follow = false; Object.assign(renderer.cam, { x, y, zoom: z }); }, carryNone: Carry.None, advanceDays(n: number) { for (let i = 0; i < n * TICKS_PER_DAY; i++) { tick(sim); if (sim.tick % TICKS_PER_DAY === 0) history.record(sim); } }, get actualSpeed() { return actualSpeed; }, get fps() { return fps; }, onGuideEvent, get story() { return story; } };
