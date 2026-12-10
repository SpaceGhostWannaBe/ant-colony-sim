import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/600.css';
import './ui/styles.css';
import { installDigitFont } from './ui/fonts';
installDigitFont();
import { FARM_BIG_WORKERS, SPEEDS, TICKS_PER_DAY, TICKS_PER_SECOND } from './sim/constants';
import { chambers, isLobe, roleName } from './sim/nest';
import {
  ageDays, antById, antXY, bigColony, dayOf, invalidateDerived, isDormant, newColony, tick, timeOfDay, type Habitat,
} from './sim/sim';
import { Carry, Caste, PathKind, Stage, Task, type Path, type SimState } from './sim/types';
import { groundY } from './sim/world';
import { Renderer, MAX_ZOOM } from './render/renderer';
import { History, cloneState, noteLoadedGen } from './app/history';
import { archiveCurrent, colonyName, deleteSlot, downloadColony, fileSafe, listSlots, loadColony, loadRewind, loadSlot, readColonyFile, saveBlob, saveColony, saveRewind } from './app/save';
import { ANT_LINES, chartCSV, drawChart, markerIcon, restName as restSeasonName, viewLines, type ChartView, type Series } from './ui/chart';
import { Narrator } from './app/narrator';
import { Story } from './app/story';
import { activeChallenges, checkChallenges, isDone } from './app/challenges';
import { UI_LINES } from './narration/lines';
import { line as adventureLine } from './sim/interact';
import pkg from '../package.json';
import { linkStart, maxSpeedIdx, saveSettings, settings, settingsLink, DEFAULTS, type Settings } from './app/settings';
import { Hud, kitIcon } from './ui/hud';
import { artURL } from './render/art';
import { Tools, type ToolMode } from './ui/tools';
import { canGuide, dropFood, endGuide, guideStep, onGuideEvent, setGuideTarget, setWeather, startGuide, updateFalling, type GuideEvent } from './sim/interact';
import { casteInfo, factsFor, questionsFor, roomInfo, sourcesFor, STING_NOTE, taskInfo } from './ui/content';
import { SPECIES_NOTES } from './sim/species';
import { antIconURL, sizeIconURL } from './render/sprites';
import { sp, SPECIES, SPECIES_LIST, type SpeciesId } from './sim/species';
import { closeMore, keepArranged } from './ui/layout';

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const renderer = new Renderer(canvas);
const narrator = new Narrator(ui, settings().sound);
const history = new History();

let sim: SimState = bigColony(Date.now() % 100000);
let running = false; // false while on the title screen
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

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.innerHTML = html;
  return e;
}

function groundYAt(x: number): number {
  return groundY(sim.world, Math.round(x));
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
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
  if (inApp) { paused = true; saveAll(); }
  narrator.clear();
  // Give the save a moment to reach the browser's storage before the page goes away.
  await new Promise((r) => setTimeout(r, 250));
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
    if (e) toast(e.text, e.kind);
  }
  running = true;
  paused = false;
  speedIdx = Math.min(1, maxSpeedIdx());
  if (kind === 'story') story.start();
  storyBar.hidden = kind !== 'story';
  titleEl.remove();
  goFullscreen();
  void saveColony(sim);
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
function saveAll(): void {
  const s = liveSim();
  void saveColony(s);
  if (settings().rewind) void saveRewind(s, history.keepers().filter((sn) => sn.tick <= s.tick));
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
  <button class="title" tabindex="-1" aria-hidden="true">Ant Colony</button>
  <button data-t="facts" title="Learn about real ants">Ant facts</button>
  <button data-t="labels" title="Show room names [L]" aria-pressed="true">Room names</button>
  <button data-t="trails" title="Show scent trails [T]" aria-pressed="false">Scent trails</button>
  <button data-t="queen" title="Find the queen [Q]">👑 Find queen</button>
  <button data-t="home" title="Go to the nest entrance [H]">Entrance</button>
  <button data-t="chart" title="Colony chart">Chart</button>
  <button data-t="diary" title="Colony diary">Diary</button>
  <button data-t="goals" title="Challenges to try">Challenges</button>
  <button data-t="voice" class="mute on" title="Mute is on: click to turn the sound on" aria-pressed="true">🔇 Mute: ON</button>
  <button data-t="help" title="How to use">Help</button>
  <button data-t="full" title="Full screen" aria-label="Full screen">⛶</button>
  <button data-t="more" class="pin" title="More buttons" aria-haspopup="true" aria-expanded="false" hidden>More ▾</button>
  <button data-t="menu" class="pin" title="Main menu">Menu</button>
  <button data-t="exit" class="pin exit" title="Leave the ant colony">✕ Exit</button>
  <div class="moremenu panel" role="group" aria-label="More buttons" hidden></div>
`;
ui.appendChild(toolbar);
// The "Try it" panel sits under the toolbar, which can wrap to two rows on small screens.
new ResizeObserver(() => document.documentElement.style.setProperty('--toolbar-h', `${toolbar.offsetHeight}px`)).observe(toolbar);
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
tb('facts').onclick = () => openFacts(0);
tb('labels').onclick = () => { view.labels = !view.labels; syncToolbar(); };
tb('trails').onclick = () => { view.trails = !view.trails; syncToolbar(); };
tb('queen').onclick = findQueen;
tb('home').onclick = () => { follow = false; renderer.cam.x = sim.entranceX; renderer.cam.y = 40; renderer.cam.zoom = 3; };
tb('chart').onclick = openChart;
tb('diary').onclick = openDiary;
tb('goals').onclick = openChallenges;
tb('help').onclick = openHelp;
tb('voice').onclick = () => narrator.setMuted(!narrator.muted);
narrator.onMute = () => syncToolbar();
tb('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : goFullscreen());
tb('menu').onclick = () => { paused = true; saveAll(); showTitle(); };
function syncToolbar(): void {
  // A mute toggle: pressed (highlighted, "Mute: ON") while the sound is off. The app launches muted.
  const muted = narrator.muted;
  const v = tb('voice');
  v.textContent = muted ? '🔇 Mute: ON' : '🔊 Mute: OFF';
  v.classList.toggle('on', muted);
  v.setAttribute('aria-pressed', String(muted));
  v.setAttribute('aria-label', muted ? 'Mute is on. The sound is off.' : 'Mute is off. The sound is on.');
  v.title = muted ? 'Mute is on: click to turn the sound on' : 'Sound is on: click to mute';
  tb('labels').classList.toggle('on', view.labels);
  tb('trails').classList.toggle('on', view.trails);
  tb('labels').setAttribute('aria-pressed', String(view.labels));
  tb('trails').setAttribute('aria-pressed', String(view.trails));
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

// Zoom buttons
const zoomEl = h('div', { id: 'zoom' });
zoomEl.innerHTML = `<button data-z="in" aria-label="Zoom in" title="Zoom in [+]">${kitIcon('zoom_in_button', '+')}</button><button data-z="out" aria-label="Zoom out" title="Zoom out [-]">${kitIcon('zoom_out_button', '−')}</button><button data-z="all" title="See the whole nest [0]" style="font-size:14px">All</button>`;
if (artURL('ui/zoom_in_button.png')) zoomEl.classList.add('kitbuttons');
ui.appendChild(zoomEl);
zoomEl.querySelector<HTMLButtonElement>('[data-z=in]')!.onclick = () => zoomBy(1.4);
zoomEl.querySelector<HTMLButtonElement>('[data-z=out]')!.onclick = () => zoomBy(1 / 1.4);
zoomEl.querySelector<HTMLButtonElement>('[data-z=all]')!.onclick = seeAll;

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
  const t = h('div', { class: `toast panel ${kind}` }, `<b>Day ${dayOf(sim)}:</b> ${esc(text)}<button class="tx" aria-label="Close" title="Close">✕</button>`);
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
  t.querySelector<HTMLButtonElement>('.tx')?.addEventListener('click', () => t.remove());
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
    toast(e.text, e.kind);
  }
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------

let modalOpen: HTMLElement | null = null;
/** Whether the colony was paused before the first of a chain of dialogs opened. */
let modalPrevPaused = false;
/** Where keyboard focus goes back to when the dialog closes. */
let modalReturn: HTMLElement | null = null;

/** Keep Tab and Shift+Tab inside a dialog. */
function trapFocus(box: HTMLElement): void {
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...box.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hidden && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  });
}

function modal(html: string): HTMLElement {
  // A dialog that replaces another (a new fact, another chart view) keeps the
  // pause state from before the first one, so closing it restores that.
  if (!modalOpen) modalPrevPaused = paused;
  const ret = modalOpen ? modalReturn : (document.activeElement as HTMLElement | null);
  closeModal();
  modalReturn = ret;
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'modal panel', role: 'dialog', 'aria-modal': 'true' }, `<button class="close" title="Close [Esc]">✕ Close</button>${html}`);
  const title = box.querySelector('h2');
  if (title) { title.id = 'modaltitle'; box.setAttribute('aria-labelledby', 'modaltitle'); }
  trapFocus(box);
  back.appendChild(box);
  ui.appendChild(back);
  modalOpen = back;
  const prev = modalPrevPaused;
  paused = true;
  const close = () => { closeModal(); paused = prev; };
  box.querySelector<HTMLButtonElement>('.close')!.onclick = close;
  back.onclick = (e) => { if (e.target === back) close(); };
  (back as HTMLElement & { _close?: () => void })._close = close;
  box.querySelector<HTMLButtonElement>('.close')!.focus();
  return box;
}
function closeModal(): void {
  if (modalOpen) {
    modalOpen.remove();
    modalOpen = null;
    const r = modalReturn;
    modalReturn = null;
    if (r?.isConnected) r.focus({ preventScroll: true });
  }
}

function openFacts(i: number): void {
  const species = sim.species ?? 'harvester';
  const FACTS = factsFor(species);
  const SOURCES = sourcesFor(species);
  const box = modal(`
    <h2>Ant facts</h2>
    <div class="facts">
      <div class="list">${FACTS.map((f, k) => `<button data-f="${k}" class="${k === i ? 'on' : ''}">${esc(f.title)}</button>`).join('')}
        <button data-f="q" class="${i === -1 ? 'on' : ''}">Questions to explore</button>
        <button data-f="src" class="${i === -2 ? 'on' : ''}">Where these facts come from</button></div>
      <div class="page">${
        i >= 0
          ? `<h3>${esc(FACTS[i].title)}</h3>${factBody(FACTS[i].body)}`
          : i === -1
            ? `<h3>Questions to explore</h3><ol>${questionsFor(species).map((q) => `<li>${esc(q)}</li>`).join('')}</ol>`
            : `<h3>Sources: ${esc(SPECIES[species].common)}</h3><p class="small">Scientists who study ants wrote these. Your teacher can show you how to find them.</p><ul>${SOURCES.map((q) => `<li class="small">${esc(q.text)}</li>`).join('')}</ul><details class="small"><summary>For teachers: links, and which numbers are measured and which are estimates</summary><ul>${SOURCES.filter((q) => q.url).map((q) => `<li><a href="${q.url}" target="_blank" rel="noopener">${esc(q.text)}</a></li>`).join('')}</ul>${notesHtml(species)}</details>`
      }</div>
    </div>`);
  box.querySelectorAll<HTMLButtonElement>('[data-f]').forEach((b) => {
    b.onclick = () => {
      const f = b.dataset.f!;
      openFacts(f === 'q' ? -1 : f === 'src' ? -2 : Number(f));
    };
  });
}

/** Paragraphs, with lines that start with "- " grouped into a bullet list. */
function factBody(lines: string[]): string {
  let out = '';
  let list = '';
  for (const l of lines) {
    if (l.startsWith('- ')) { list += `<li>${esc(l.slice(2))}</li>`; continue; }
    if (list) { out += `<ul class="kidlist">${list}</ul>`; list = ''; }
    out += `<p>${esc(l)}</p>`;
  }
  return out + (list ? `<ul class="kidlist">${list}</ul>` : '');
}

function notesHtml(species: SpeciesId): string {
  const n = SPECIES_NOTES[species];
  const ul = (xs: string[]) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return `<p><b>Measured</b> (codes match the sources above)</p>${ul(n.sourced)}<p><b>Estimated</b></p>${ul(n.estimated)}<p><b>Not modelled</b></p>${ul(n.notModelled)}`;
}

function openChallenges(): void {
  const list = activeChallenges(sim);
  const done = list.filter((c) => isDone(sim, c)).length;
  modal(`<h2>Challenges</h2><p class="small">${done} of ${list.length} done. They save with your colony.</p>
    <ul class="goals">${list.map((c) => `<li class="${isDone(sim, c) ? 'done' : ''}"><span aria-hidden="true">${isDone(sim, c) ? '✅' : '⬜'}</span> ${esc(c.text)}${isDone(sim, c) ? ' <b>Done!</b>' : ''}</li>`).join('')}</ul>`);
}

function openDiary(): void {
  const items = [...sim.events].reverse().map((e) => `<li><span class="d">Day ${e.day}</span>${esc(e.text)}</li>`).join('');
  modal(`<h2>Colony diary</h2><p class="small">Everything important that has happened to this colony, newest first.</p><ul class="diary">${items || '<li>Nothing yet.</li>'}</ul>`);
}

let chartView: ChartView = 'ants';
const chartShow = new Set<Series>(['workers', 'eggs', 'larvae', 'pupae']);
function openChart(): void {
  const views: [ChartView, string][] = [['ants', 'Ants and young'], ['food', esc(sp(sim).food.storeName)], ['depth', 'Nest depth']];
  const box = modal(`<h2>Colony chart</h2>
    <div class="chartbar" role="group" aria-label="What to show">${views.map(([v, t]) => `<button data-cv="${v}" aria-pressed="${v === chartView}" class="${v === chartView ? 'on' : ''}">${t}</button>`).join('')}</div>
    <canvas class="chart" width="860" height="380" role="img"></canvas>
    <div class="legend">${chartView === 'ants'
      ? ANT_LINES.map((l) => `<label><input type="checkbox" data-cl="${l.key}" ${chartShow.has(l.key) ? 'checked' : ''}><img alt="" src="${markerIcon(l.mark, l.col)}"><span style="color:${l.col}">${l.name}</span></label>`).join('')
      : ''}<span class="restkey"><i></i>${restSeasonName(sim)} (the ants stay inside)</span></div>
    <p class="small">Each point is one day. ${chartView === 'ants' ? 'Turn lines on and off to compare them. When are there the most eggs? Does the number of workers go up right after the pupae?' : chartView === 'food' ? 'When does the store fill up? When do the ants eat it?' : 'When does the nest get deeper? Is it during the resting time?'}</p>
    <div class="btns"><button data-cx="csv">⬇ Download the numbers (spreadsheet)</button><button data-cx="png">⬇ Save the chart as a picture</button><button data-cx="print">🖨 Print</button></div>`);
  const c = box.querySelector('canvas')!;
  const ok = drawChart(c, sim, chartView, chartShow);
  const names = viewLines(sim, chartView, chartShow).map((l) => l.name).join(', ');
  c.setAttribute('aria-label', ok ? `Chart of ${names} for days ${sim.history[0].day} to ${sim.history[sim.history.length - 1].day}. Download the numbers to read them as a table.` : 'No chart yet: come back after a few days.');
  box.querySelectorAll<HTMLButtonElement>('[data-cv]').forEach((b) => (b.onclick = () => { chartView = b.dataset.cv as ChartView; openChart(); }));
  box.querySelectorAll<HTMLInputElement>('[data-cl]').forEach((cb) => (cb.onchange = () => {
    if (cb.checked) chartShow.add(cb.dataset.cl as Series); else chartShow.delete(cb.dataset.cl as Series);
    drawChart(c, sim, chartView, chartShow);
  }));
  const name = fileSafe(colonyName(sim), 'ant-colony-');
  box.querySelector<HTMLButtonElement>('[data-cx=csv]')!.onclick = () => void saveBlob(name + '.csv', new Blob([chartCSV(sim)], { type: 'text/csv' }));
  box.querySelector<HTMLButtonElement>('[data-cx=png]')!.onclick = () => c.toBlob((b) => { if (b) void saveBlob(`${name}-${chartView}.png`, b); });
  box.querySelector<HTMLButtonElement>('[data-cx=print]')!.onclick = () => {
    try { window.print(); } catch { toast('Printing is not allowed here. Save the chart as a picture and print that.', 'info'); }
  };
}

function openHelp(): void {
  modal(`<h2>How to use</h2>
    <table class="keys">
      <tr><td><b>Look around</b></td><td>Drag with the mouse, or use the arrow keys / <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>.</td></tr>
      <tr><td><b>Zoom</b></td><td>Mouse wheel, the <kbd>+</kbd> <kbd>−</kbd> buttons, or keys <kbd>+</kbd> <kbd>-</kbd>. <kbd>0</kbd> shows the whole nest.</td></tr>
      <tr><td><b>Ant farm</b></td><td>In an ant farm the view stays on the farm. Zoom in to look closer, and drag to look around inside it. <kbd>0</kbd> shows the whole farm again. Click the light switch on the wall (or press <kbd>O</kbd>) to turn the room light off: the desk lamp comes on. Drag the lamp's arm or head, or drag its circle of light, to light up part of the farm. Drag the lamp's base to slide it along the desk.</td></tr>
      <tr><td><b>Meet an ant</b></td><td>Click any ant to see her age and job. The view follows her until you drag the view or click <b>Following</b>.</td></tr>
      <tr><td><b>Rooms</b></td><td>Click a room to see what it is for and what is inside.</td></tr>
      <tr><td><b>Lead an ant</b></td><td>Click <b>Lead an ant</b> (left side), click an ant to pick her, then click where she should go. She walks at her own speed, only through tunnels or on the ground. Click <b>Let her go</b> when you are done. You can also press and hold on an ant and move the mouse. The narrator tells her adventure.</td></tr>
      <tr><td><b>Drop food</b></td><td>Click <b>Drop food</b> (left side), then click the ground. Watch for a scout to find it and lead her sisters there. <kbd>Esc</kbd> cancels.</td></tr>
      <tr><td><b>Weather</b></td><td><b>Rain</b> soaks into the soil (damp soil looks darker) and keeps foragers home. <b>Cold</b> slows most ants down. <b>Natural</b> lets the seasons decide.</td></tr>
      <tr><td><b>Pause</b></td><td><kbd>Space</kbd> or the pause button (top right).</td></tr>
      <tr><td><b>Fast forward</b></td><td><kbd>F</kbd> or the ⏩ button. Each click goes faster: 1×, 2×, 5×, 15×, 40×. Click a speed under the buttons (or press <kbd>G</kbd>) to slow down.</td></tr>
      <tr><td><b>Rewind</b></td><td><kbd>R</kbd> or hold the ⏪ button to go back one day at a time, or use the slider. Looking back pauses the colony. <b>Back to day …</b> returns to the newest day; pressing play asks before it carries on from the past day.</td></tr>
      <tr><td><b>Skip winter</b></td><td>While the colony rests, a <b>Skip winter</b> button hurries to spring.</td></tr>
      <tr><td><b>Mute</b></td><td>The app starts muted. Click <b>🔇 Mute: ON</b> to hear the narrator, and click it again to mute. Every line is also written on screen. Click ↻ to hear it again.</td></tr>
      <tr><td><b>Challenges</b></td><td>Things to find and do. They tick themselves off as you go.</td></tr>
      <tr><td><b>Keyboard only</b></td><td><kbd>N</kbd> picks the next ant (<kbd>Shift</kbd>+<kbd>N</kbd> goes back), <kbd>M</kbd> the next room. <kbd>Enter</kbd> follows the picked ant. <kbd>E</kbd> leads her: steer with the arrow keys, and press <kbd>E</kbd> again to let her go. <kbd>U</kbd> shows more or less of the panel on the right. <kbd>Tab</kbd> moves between buttons.</td></tr>
      <tr><td><b>More</b></td><td>On a small screen some buttons move into the <b>More ▾</b> menu at the top. <b>Try it</b> folds away when there is no room; click <b>▾ Open</b> to show it.</td></tr>
      <tr><td><b>Exit</b></td><td>The <b>✕ Exit</b> button (top) saves the colony and closes the simulation. In a web browser it goes back to the Ant Colony website.</td></tr>
      <tr><td><b>Find things</b></td><td><kbd>Q</kbd> finds the queen. <kbd>H</kbd> goes to the entrance. <kbd>L</kbd> shows room names. <kbd>T</kbd> shows scent trails.</td></tr>
    </table>
    <h3>Saving</h3>
    <p>The colony saves itself every few days and when you close the window. Choose <b>Continue</b> on the start screen to pick up where you left off. Starting a new colony keeps the old one in <b>Saved colonies</b>. <b>Save my colony to a file</b> makes a backup you can open on another computer. Rewind keeps up to 12 past days between lessons, spread from the first day to the newest; days watched in this lesson are all kept.</p>
    <h3>For teachers</h3>
    <p>"Ant facts" has short readings and a list of questions for students. "Chart" and "Diary" record the colony's history. The ruler on the left measures depth in centimeters. <b>For teachers</b> on the start screen has settings (simple K-2 screen, rewind, tools, voice, speed limit, a day to stop on) and makes a link that opens every computer the same way.</p>
    <p class="small">Ant Colony version ${esc(VERSION)}</p>`);
}

// ---------------------------------------------------------------------------
// Title screen
// ---------------------------------------------------------------------------

const titleEl = h('div', { id: 'title' });
const VERSION = pkg.version;

/** Read a start-screen label aloud when it is pointed at or focused (for children who cannot read yet). */
function speakOnHover(el: HTMLElement, text: string): void {
  let t = 0;
  const go = () => { clearTimeout(t); t = window.setTimeout(() => { if (titleEl.isConnected && !running) void narrator.say(text, 'ui'); }, 350); };
  el.addEventListener('pointerenter', go);
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) go(); });
  el.addEventListener('pointerleave', () => clearTimeout(t));
}

async function showTitle(): Promise<void> {
  running = false;
  skipping = null;
  story.stop();
  const saved = await loadColony();
  const slots = await listSlots();
  let species: SpeciesId = (localStorage.getItem('antSpecies') as SpeciesId) || 'harvester';
  if (!SPECIES[species]) species = 'harvester';
  let habitat: Habitat = localStorage.getItem('antHabitat') === 'farm' ? 'farm' : 'wild';
  const k2 = settings().k2;
  const HABITATS: { id: Habitat; icon: string; name: string; text: string }[] = [
    { id: 'wild', icon: '🌳', name: 'Outdoors', text: 'A slice through real ground. The nest can grow as big and deep as it likes.' },
    { id: 'farm', icon: '🖼', name: 'Ant farm', text: 'A big glass ant farm on a desk. The colony can only grow as big as the farm.' },
  ];
  const bigText = (id: SpeciesId) => {
    const b = SPECIES[id].big;
    if (habitat === 'farm') return `A full ant farm with about ${Math.min(b.workers, FARM_BIG_WORKERS).toLocaleString()} workers`;
    return `A ${b.years}-year-old nest with about ${b.workers.toLocaleString()} workers`;
  };
  const queenPic = (id: SpeciesId) => antIconURL(id, Caste.Queen);
  const workerPic = (id: SpeciesId) => antIconURL(id, Caste.Minor);
  titleEl.className = k2 ? 'k2' : '';
  titleEl.innerHTML = `
    <div class="card panel">
      <h1>ANT COLONY</h1>
      <div class="sub">Watch an ant colony dig, grow and live, one ant at a time.</div>
      ${saved ? `<div class="choices"><button data-c="continue">▶ Continue my colony<small>${esc(saved.name ?? colonyName(saved.state))} · saved ${new Date(saved.savedAt).toLocaleString()}</small></button></div><div class="or">or start something new:</div>` : ''}
      <div class="species" role="radiogroup" aria-label="Kind of ant">
        ${SPECIES_LIST.map((id) => `<button role="radio" data-sp="${id}" aria-checked="${id === species}" class="${id === species ? 'on' : ''}"><img alt="" src="${sizeIconURL(id)}"><b>${esc(SPECIES[id].common)}</b><i>${esc(SPECIES[id].scientific)}</i><small>worker about ${SPECIES[id].len.minor} mm</small></button>`).join('')}
      </div>
      <div class="tag" data-c="tag">${esc(SPECIES[species].tagline)}</div>
      <div class="sting" data-c="sting">⚠ ${esc(STING_NOTE[species])}</div>
      <div class="habitat" role="radiogroup" aria-label="Where the colony lives">
        ${HABITATS.map((o) => `<button role="radio" data-hb="${o.id}" aria-checked="${o.id === habitat}" class="${o.id === habitat ? 'on' : ''}"><b>${o.icon} ${o.name}</b><small>${o.text}</small></button>`).join('')}
      </div>
      <div class="bigchoices">
        <button data-c="story" class="pic"><span class="pics"><img alt="" data-pic="queen" src="${queenPic(species)}"></span><b>Watch a colony grow</b><small>A story that starts with one queen</small></button>
        <button data-c="big" class="pic"><span class="pics many"><img alt="" data-pic="w" src="${workerPic(species)}"><img alt="" data-pic="w" src="${workerPic(species)}"><img alt="" data-pic="w" src="${workerPic(species)}"></span><b>Visit a big colony</b><small data-c="bigtext">${bigText(species)}</small></button>
      </div>
      <div class="smallchoices">
        <button data-c="new">🌱 New queen, no story</button>
        ${slots.length ? `<button data-c="slots">📂 Saved colonies (${slots.length})</button>` : ''}
        <button data-c="open">📄 Open a colony file</button>
        ${saved ? '<button data-c="savefile">💾 Save my colony to a file</button>' : ''}
        <button data-c="help">How to use</button>
        <button data-c="teacher">For teachers</button>
        <button data-c="exit" class="exit">✕ Exit</button>
      </div>
      <input type="file" accept=".json,.colony,.gz,application/json" data-c="file" hidden>
      <div class="warn" data-c="warn">This simulation is made for desktop and laptop computers with a mouse and keyboard.</div>
      <div class="foot">Based on research on real ants. See "Ant facts" for sources. · Version ${esc(VERSION)}</div>
    </div>`;
  ui.appendChild(titleEl);
  const btn = (k: string) => titleEl.querySelector<HTMLButtonElement>(`[data-c=${k}]`);
  titleEl.querySelectorAll<HTMLButtonElement>('[data-sp]').forEach((b) => {
    speakOnHover(b, UI_LINES.species[b.dataset.sp as SpeciesId]);
    b.onclick = () => {
      species = b.dataset.sp as SpeciesId;
      localStorage.setItem('antSpecies', species);
      titleEl.querySelectorAll<HTMLButtonElement>('[data-sp]').forEach((o) => {
        o.classList.toggle('on', o === b);
        o.setAttribute('aria-checked', String(o === b));
      });
      btn('tag')!.textContent = SPECIES[species].tagline;
      btn('sting')!.textContent = '⚠ ' + STING_NOTE[species];
      titleEl.querySelector('[data-c=bigtext]')!.textContent = bigText(species);
      titleEl.querySelectorAll<HTMLImageElement>('[data-pic=queen]').forEach((im) => (im.src = queenPic(species)));
      titleEl.querySelectorAll<HTMLImageElement>('[data-pic=w]').forEach((im) => (im.src = workerPic(species)));
    };
  });
  titleEl.querySelectorAll<HTMLButtonElement>('[data-hb]').forEach((b) => {
    speakOnHover(b, b.dataset.hb === 'farm' ? UI_LINES.farm : UI_LINES.wild);
    b.onclick = () => {
      habitat = b.dataset.hb as Habitat;
      localStorage.setItem('antHabitat', habitat);
      titleEl.querySelectorAll<HTMLButtonElement>('[data-hb]').forEach((o) => {
        o.classList.toggle('on', o === b);
        o.setAttribute('aria-checked', String(o === b));
      });
      titleEl.querySelector('[data-c=bigtext]')!.textContent = bigText(species);
    };
  });
  speakOnHover(btn('story')!, UI_LINES.story);
  speakOnHover(btn('big')!, UI_LINES.big);
  speakOnHover(btn('new')!, UI_LINES.newQueen);
  if (btn('continue')) speakOnHover(btn('continue')!, UI_LINES.continue);
  btn('continue')?.addEventListener('click', () => startColony('continue', saved!.state));
  // Starting something new never loses the old colony: it moves to "Saved colonies".
  const fresh = async (kind: 'new' | 'big' | 'story') => {
    const old = saved ? colonyName(saved.state) : '';
    await archiveCurrent();
    startColony(kind, undefined, species, habitat);
    if (old) toast(`Your other colony (${old}) is kept in "Saved colonies" on the start screen.`, 'info', 8000);
  };
  btn('story')!.onclick = () => void fresh('story');
  btn('new')!.onclick = () => void fresh('new');
  btn('big')!.onclick = () => void fresh('big');
  btn('slots')?.addEventListener('click', () => void openSlots());
  btn('open')!.onclick = () => btn('file')!.click();
  btn('file')!.addEventListener('change', async () => {
    const input = btn('file') as unknown as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const r = await readColonyFile(f);
    if (r === 'newer') { toast('This colony was saved by a newer version of Ant Colony. Ask your teacher for the newest version.', 'warn'); return; }
    if (!r) { toast('That file is not an Ant Colony file.', 'warn'); return; }
    await archiveCurrent();
    startColony('continue', r.state);
    toast(`Opened ${r.name ?? colonyName(r.state)}.`, 'info');
  });
  btn('savefile')?.addEventListener('click', () => { if (saved) void downloadColony(saved.state); });
  btn('help')!.onclick = openHelp;
  btn('teacher')!.onclick = openTeacher;
  btn('exit')!.onclick = () => void exitApp();
  const small = Math.min(screen.width, screen.height) < 600 || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
  (titleEl.querySelector('[data-c=warn]') as HTMLElement).style.display = small ? 'block' : 'none';
  (titleEl.querySelector(saved ? '[data-c=continue]' : '[data-c=story]') as HTMLButtonElement).focus({ preventScroll: true });
}

/** The colonies kept on this computer. */
async function openSlots(): Promise<void> {
  const slots = await listSlots();
  const box = modal(`<h2>Saved colonies</h2>
    <p class="small">Colonies are kept here when you start a new one. Up to 24 are kept on this computer; to keep one for good, save it to a file.</p>
    <ul class="slots">${slots.map((sl) => `<li><span><b>${esc(sl.name)}</b><br><small>saved ${new Date(sl.savedAt).toLocaleString()}</small></span>
      <span class="btns"><button data-open="${esc(sl.key)}" class="on">Open</button><button data-file="${esc(sl.key)}">Save to file</button><button data-del="${esc(sl.key)}">Delete</button></span></li>`).join('') || '<li>No saved colonies yet.</li>'}</ul>`);
  box.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => (b.onclick = async () => {
    const v = await loadSlot(b.dataset.open!);
    if (!v) { toast('That colony could not be opened.', 'warn'); return; }
    closeModal();
    // Remove the opened slot first, so storing the current colony can't push
    // an unrelated old colony out of the 24 kept.
    await deleteSlot(b.dataset.open!);
    await archiveCurrent();
    startColony('continue', v.state);
  }));
  box.querySelectorAll<HTMLButtonElement>('[data-file]').forEach((b) => (b.onclick = async () => {
    const v = await loadSlot(b.dataset.file!);
    if (v) void downloadColony(v.state);
  }));
  box.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = async () => {
    const li = b.closest('li')!;
    const ok = await ask('Delete this colony?', `${li.querySelector('b')!.textContent} will be gone for good.`, 'Delete it', 'Keep it');
    if (!ok) return;
    await deleteSlot(b.dataset.del!);
    li.remove();
  }));
}

/** Teacher settings, and a link that opens the sim the same way on every computer. */
function openTeacher(): void {
  const cur = settings();
  const box = modal(`<h2>For teachers</h2>
    <p>These settings are saved on this computer. You can also put them in a link, so every student computer opens the same way.</p>
    <div class="tset">
      <label><input type="checkbox" data-s="k2" ${cur.k2 ? 'checked' : ''}> Simple screen for young children (K-2): bigger text, fewer buttons</label>
      <label><input type="checkbox" data-s="sound" ${cur.sound ? 'checked' : ''}> Start with the sound on (the app launches muted otherwise; headphones recommended)</label>
      <label><input type="checkbox" data-s="rewind" ${cur.rewind ? 'checked' : ''}> Allow rewind</label>
      <label><input type="checkbox" data-s="tools" ${cur.tools ? 'checked' : ''}> Allow "Try it" tools: drop food, weather, lead an ant</label>
      <label>Fastest speed allowed <select data-s="maxSpeed">${SPEEDS.map((v) => `<option value="${v}" ${v === cur.maxSpeed ? 'selected' : ''}>${v}×</option>`).join('')}</select></label>
      <label><input type="checkbox" data-s="outline" ${cur.outline ? 'checked' : ''}> High-visibility ants: a light rim around each ant (projectors, colour-blind students)</label>
      <label><input type="checkbox" data-s="calm" ${cur.calm ? 'checked' : ''}> Calm screen: steady light, no day and night (for light-sensitive students)</label>
      <label>Pause the colony on day <input type="number" min="0" step="1" data-s="stopDay" value="${cur.stopDay || ''}" placeholder="never" style="width:80px"></label>
    </div>
    <h3>Link for your class</h3>
    <div class="tset"><label>Open straight into <select data-l="start"><option value="">the start screen</option><option value="story">the story (new queen)</option><option value="big">a big colony</option><option value="new">a new queen, no story</option></select></label>
    <label>Kind of ant <select data-l="species">${SPECIES_LIST.map((id) => `<option value="${id}">${esc(SPECIES[id].common)}</option>`).join('')}</select></label></div>
    <p><input class="tlink" data-l="link" readonly></p>
    <p class="small">Add the link's part after "?" to the address of the app file. For example: ant-colony.html?start=big&amp;rewind=off</p>
    <h3>About this copy</h3>
    <p class="small">Ant Colony version ${esc(VERSION)}. Everything runs on this computer: no accounts, no tracking, and nothing is sent over the internet. Colonies save in this browser; use "Save my colony to a file" to keep a backup or move a colony to another computer.</p>
    <div class="btns"><button data-s="reset">Reset to defaults</button></div>`);
  const read = (): Settings => {
    const q = (k: string) => box.querySelector<HTMLInputElement>(`[data-s=${k}]`)!;
    return {
      k2: q('k2').checked, sound: q('sound').checked, rewind: q('rewind').checked, tools: q('tools').checked,
      outline: q('outline').checked, calm: q('calm').checked,
      maxSpeed: Number((box.querySelector('[data-s=maxSpeed]') as HTMLSelectElement).value),
      stopDay: Math.max(0, Math.round(Number(q('stopDay').value) || 0)),
    };
  };
  const refresh = () => {
    const st = read();
    saveSettings(st);
    applySettings();
    const start = (box.querySelector('[data-l=start]') as HTMLSelectElement).value as '' | 'story' | 'big' | 'new';
    const spc = (box.querySelector('[data-l=species]') as HTMLSelectElement).value;
    const base = location.href.split('?')[0].split('#')[0];
    (box.querySelector('[data-l=link]') as HTMLInputElement).value = settingsLink(base, st, { start: start || undefined, species: start ? spc : undefined });
  };
  box.querySelectorAll('input,select').forEach((el) => el.addEventListener('change', refresh));
  box.querySelector<HTMLButtonElement>('[data-s=reset]')!.onclick = () => { saveSettings(DEFAULTS); openTeacher(); };
  refresh();
}

/** Apply teacher settings to the screen (K-2 look, hidden tools and rewind). */
function applySettings(): void {
  const st = settings();
  document.body.classList.toggle('k2', st.k2);
  hud.showRewind(st.rewind);
  tools.el.classList.toggle('off', !st.tools);
  speedIdx = Math.min(speedIdx, maxSpeedIdx());
  if (!st.tools && tool !== 'none') setTool('none');
}

/** In-page yes/no question (browser confirm() dialogs are blocked in some embeds). The safe answer is the strong, focused button. */
/** How many ask() dialogs are open: keyboard shortcuts wait while any is. */
let asksOpen = 0;
function ask(title: string, text: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    asksOpen++;
    const back = h('div', { class: 'modal-back' });
    back.innerHTML = `<div class="modal panel" role="alertdialog" aria-modal="true" aria-labelledby="askt" style="max-width:540px">
      <h2 id="askt">${esc(title)}</h2><p>${esc(text)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button data-a="yes">${esc(yes)}</button><button data-a="no" class="on">${esc(no)}</button></div></div>`;
    ui.appendChild(back);
    const ret = document.activeElement as HTMLElement | null;
    trapFocus(back.firstElementChild as HTMLElement);
    const done = (v: boolean) => { asksOpen--; back.remove(); window.removeEventListener('keydown', esc_, true); if (ret?.isConnected) ret.focus({ preventScroll: true }); resolve(v); };
    const esc_ = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    window.addEventListener('keydown', esc_, true);
    back.querySelector<HTMLButtonElement>('[data-a=no]')!.onclick = () => done(false);
    back.querySelector<HTMLButtonElement>('[data-a=yes]')!.onclick = () => done(true);
    back.querySelector<HTMLButtonElement>('[data-a=no]')!.focus();
  });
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
const storyBar = h('div', { id: 'storybar', class: 'panel', role: 'status' }, '<span>📖 Story mode: the colony speeds up between chapters.</span><button data-sb="stop">Stop the story</button>');
storyBar.hidden = true;
ui.appendChild(storyBar);
const story = new Story({
  sim: () => sim,
  setSpeed(i) { speedIdx = Math.min(i, maxSpeedIdx()); },
  fastIdx: () => maxSpeedIdx(),
  paused: () => paused || !!past || !!modalOpen,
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
  if (asksOpen > 0) return;
  if (modalOpen && e.key === 'Escape') {
    (modalOpen as HTMLElement & { _close?: () => void })._close?.();
    return;
  }
  if (!running || modalOpen) return;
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
    case 'h': tb('home').click(); break;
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
window.addEventListener('pagehide', () => { if (running) saveAll(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && running) saveAll(); });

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
          if (day % 15 < 3) saveAll(); // rewind days now and then; they are bigger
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
  } else if (!running) {
    // Title screen backdrop: the colony ticks along slowly.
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
      renderer.cam.x += (p.x - renderer.cam.x) * Math.min(1, dt * 6);
      renderer.cam.y += (p.y - renderer.cam.y) * Math.min(1, dt * 6);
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
      hud.setSkip(skipping ? `${restName()} is passing…` : resting ? `⏭ Skip ${sp(sim).id === 'winter' ? 'the summer rest' : 'winter'}` : null);
      tools.update(sim, tool);
      updateInfo();
      for (const c of checkChallenges(sim, { selected, room: selectedRoom, nearQueen })) toast(`Challenge done: ${c.text.replace(/ \(.*\)/, '')} Open Challenges to see what's next.`, 'milestone', 9000);
      nearQueen = false;
    }
  }
  if (running !== wasRunning) { wasRunning = running; relayout(); }
  hud.el.style.visibility = running ? 'visible' : 'hidden';
  toolbar.style.visibility = running ? 'visible' : 'hidden';
  zoomEl.style.visibility = running ? 'visible' : 'hidden';
  tools.el.style.visibility = running ? 'visible' : 'hidden';
  requestAnimationFrame(frame);
}

applySettings();
// A teacher's link can skip the start screen.
const ls = linkStart();
if (ls.start) {
  const spc = (SPECIES_LIST as string[]).includes(ls.species ?? '') ? (ls.species as SpeciesId) : ((localStorage.getItem('antSpecies') as SpeciesId) || 'harvester');
  void archiveCurrent().then(() => startColony(ls.start!, undefined, SPECIES[spc] ? spc : 'harvester', ls.habitat ?? 'wild'));
} else {
  void showTitle();
}
requestAnimationFrame(frame);

// Handy for teachers and debugging from the browser console.
(window as unknown as { antSim: unknown }).antSim = { get state() { return sim; }, cam: renderer.cam, setCam(x: number, y: number, z: number) { follow = false; Object.assign(renderer.cam, { x, y, zoom: z }); }, carryNone: Carry.None, advanceDays(n: number) { for (let i = 0; i < n * TICKS_PER_DAY; i++) { tick(sim); if (sim.tick % TICKS_PER_DAY === 0) history.record(sim); } }, get actualSpeed() { return actualSpeed; }, get fps() { return fps; }, onGuideEvent, get story() { return story; } };
