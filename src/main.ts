import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/600.css';
import './ui/styles.css';
import { installDigitFont } from './ui/fonts';
installDigitFont();
import { FARM_BIG_WORKERS, SPEEDS, TICKS_PER_DAY, TICKS_PER_SECOND } from './sim/constants';
import { roleName } from './sim/nest';
import {
  ageDays, antById, antXY, bigColony, dayOf, invalidateDerived, newColony, tick, type Habitat,
} from './sim/sim';
import { Carry, Caste, PathKind, Stage, Task, type Path, type SimState } from './sim/types';
import { groundY } from './sim/world';
import { Renderer, MAX_ZOOM } from './render/renderer';
import { History, cloneState, noteLoadedGen } from './app/history';
import { deleteSave, loadColony, saveColony } from './app/save';
import { maxSpeedIdx, settings } from './app/settings';
import { Hud, kitIcon } from './ui/hud';
import { artURL } from './render/art';
import { Tools } from './ui/tools';
import { canGuide, dropFood, endGuide, guideStep, onGuideEvent, setGuideTarget, setWeather, startGuide, updateFalling, type GuideEvent } from './sim/interact';
import { casteInfo, factsFor, QUESTIONS, roomInfo, sourcesFor, STING_NOTE, taskInfo } from './ui/content';
import { SPECIES_NOTES } from './sim/species';
import { antIconURL, sizeIconURL } from './render/sprites';
import { sp, SPECIES, SPECIES_LIST, type SpeciesId } from './sim/species';

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const renderer = new Renderer(canvas);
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
/** 'food' while the Drop food tool is waiting for a click. */
let tool: 'none' | 'food' = 'none';
let pointer: { x: number; y: number } | null = null;
const view = { labels: true, trails: false };
let lastSaveDay = -1;

renderer.cam = { x: 0, y: 380, zoom: 1.2 };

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

function startColony(kind: 'new' | 'big' | 'continue', loaded?: SimState, species: SpeciesId = 'harvester', habitat: Habitat = 'wild'): void {
  history.clear();
  past = null;
  if (kind === 'continue' && loaded) {
    noteLoadedGen(loaded);
    setSim(loaded);
  } else {
    const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    // An ant farm starts on today's date, shown on the desk clock.
    const today = habitat === 'farm' ? new Date() : undefined;
    setSim(kind === 'new' ? newColony(seed, species, habitat, today) : bigColony(seed, species, undefined, habitat, today));
    if (kind === 'new') {
      selected = sim.queenId;
      follow = true;
    }
  }
  lastSaveDay = dayOf(sim);
  history.record(sim);
  lastToastIndex = sim.events.length - 1;
  if (kind !== 'continue') {
    const e = sim.events[sim.events.length - 1];
    if (e) toast(e.text, e.kind);
  }
  running = true;
  paused = false;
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

/** The colony to save: the newest one, even while looking at a past day. */
function liveSim(): SimState {
  return past ? past.live : sim;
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
    void resume(() => {
      if (!paused) speedIdx = Math.min(maxSpeedIdx(), speedIdx + 1);
      paused = false;
    });
  },
  setSpeed(i) {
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
});
hud.showRewind(settings().rewind);

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

const toolbar = h('div', { id: 'toolbar' });
toolbar.innerHTML = `
  <button class="title" tabindex="-1" aria-hidden="true">Ant Colony</button>
  <button data-t="facts" title="Learn about real ants">Ant facts</button>
  <button data-t="labels" title="Show room names [L]">Room names</button>
  <button data-t="trails" title="Show scent trails [T]">Scent trails</button>
  <button data-t="queen" title="Find the queen [Q]">Find queen</button>
  <button data-t="home" title="Go to the nest entrance [H]">Entrance</button>
  <button data-t="chart" title="Colony chart">Chart</button>
  <button data-t="diary" title="Colony diary">Diary</button>
  <button data-t="help" title="How to use">Help</button>
  <button data-t="full" title="Full screen">⛶</button>
  <button data-t="menu" title="Main menu">Menu</button>
`;
ui.appendChild(toolbar);
const tb = (k: string) => toolbar.querySelector<HTMLButtonElement>(`[data-t=${k}]`)!;
tb('facts').onclick = () => openFacts(0);
tb('labels').onclick = () => { view.labels = !view.labels; syncToolbar(); };
tb('trails').onclick = () => { view.trails = !view.trails; syncToolbar(); };
tb('queen').onclick = findQueen;
tb('home').onclick = () => { follow = false; renderer.cam.x = sim.entranceX; renderer.cam.y = 40; renderer.cam.zoom = 3; };
tb('chart').onclick = openChart;
tb('diary').onclick = openDiary;
tb('help').onclick = openHelp;
tb('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : goFullscreen());
tb('menu').onclick = () => { paused = true; void saveColony(liveSim()); showTitle(); };
function syncToolbar(): void {
  tb('labels').classList.toggle('on', view.labels);
  tb('trails').classList.toggle('on', view.trails);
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
  setWeather(w) { setWeather(sim, w); tools.update(sim, tool === 'food'); },
});
function setTool(t: 'none' | 'food'): void {
  tool = t;
  canvas.classList.toggle('food-mode', t === 'food');
  tools.update(sim, t === 'food');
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

const info = h('div', { id: 'info', class: 'panel', role: 'dialog', 'aria-live': 'polite' });
ui.appendChild(info);
const iconCache = new Map<string, string>();
function antIcon(c: Caste, callow: boolean): string {
  const id = sim.species ?? 'harvester';
  const k = `${id}${c}${callow}`;
  if (!iconCache.has(k)) iconCache.set(k, antIconURL(id, c, callow));
  return iconCache.get(k)!;
}

let infoKey = '';
function updateInfo(): void {
  let html = '';
  if (selected) {
    const a = antById(sim, selected);
    if (!a) {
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
      const ageText = a.caste === Caste.Queen && !sim.founded ? 'young queen' : age >= 365 ? `about ${Math.round(age / 365)} year${Math.round(age / 365) === 1 ? '' : 's'} old` : `${Math.floor(age)} day${Math.floor(age) === 1 ? '' : 's'} old`;
      const title = a.caste === Caste.Queen ? 'The Queen' : `${caste.name} #${a.id}`;
      html = `
        <button class="x" data-i="close" title="Close [Esc]">✕</button>
        <h3><img alt="" src="${antIcon(a.caste, callow)}">${esc(title)}</h3>
        <div class="row"><span class="chip">${ageText}</span><span class="chip">Job: ${job.name}</span>${carry ? `<span class="chip">Carrying ${carry}</span>` : ''}</div>
        <p>${job.text}</p>
        ${caste.text ? `<p class="small">${caste.text}${callow ? ' This ant is new, so her body is still pale and soft.' : ''}${a.nanitic ? ' She is one of the first, extra-small "nanitic" workers.' : ''}</p>` : ''}
        <p class="small">Now ${where}.</p>
        <div class="btns"><button data-i="follow" class="${follow ? 'on' : ''}">${follow ? 'Following' : 'Follow'}</button></div>`;
    }
  } else if (selectedRoom >= 0) {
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
    info.querySelector<HTMLButtonElement>('[data-i=follow]')?.addEventListener('click', () => { follow = !follow; });
  }
}

function clearSelection(): void {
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
    toast(e.text, e.kind);
  }
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------

let modalOpen: HTMLElement | null = null;
function modal(html: string, wasPaused = paused): HTMLElement {
  closeModal();
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'modal panel', role: 'dialog', 'aria-modal': 'true' }, `<button class="close" title="Close [Esc]">✕ Close</button>${html}`);
  back.appendChild(box);
  ui.appendChild(back);
  modalOpen = back;
  const prev = wasPaused;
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
  }
}

function openFacts(i: number): void {
  const wasPaused = modalOpen ? false : paused;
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
            ? `<h3>Questions to explore</h3><ol>${QUESTIONS.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>`
            : `<h3>Sources: ${esc(SPECIES[species].common)}</h3><ul>${SOURCES.map((q) => `<li class="small">${q.url ? `<a href="${q.url}" target="_blank" rel="noopener">${esc(q.text)}</a>` : esc(q.text)}</li>`).join('')}</ul><details class="small"><summary>For teachers: which numbers are measured and which are estimates</summary>${notesHtml(species)}</details>`
      }</div>
    </div>`, wasPaused);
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

function openDiary(): void {
  const items = [...sim.events].reverse().map((e) => `<li><span class="d">Day ${e.day}</span>${esc(e.text)}</li>`).join('');
  modal(`<h2>Colony diary</h2><p class="small">Everything important that has happened to this colony, newest first.</p><ul class="diary">${items || '<li>Nothing yet.</li>'}</ul>`);
}

function openChart(): void {
  const box = modal(`<h2>Colony chart</h2>
    <canvas class="chart" width="800" height="320"></canvas>
    <div class="legend"><span><i style="background:#d9542b"></i>Workers</span><span><i style="background:#f2e6c9"></i>Eggs, larvae and pupae</span><span><i style="background:#c29a55"></i>${esc(sp(sim).food.storeName)} stored ÷ 10</span></div>
    <p class="small">Each point is one day. Can you find the winters? What happens to the number of babies then?</p>`);
  const c = box.querySelector('canvas')!;
  const g = c.getContext('2d')!;
  const hs = sim.history;
  const W = c.width, H = c.height, L = 56, B = 30;
  g.fillStyle = '#fffbef';
  g.fillRect(0, 0, W, H);
  if (hs.length < 2) {
    g.fillStyle = '#6b4a33';
    g.font = '18px AntDigits, "Pixelify Sans"';
    g.fillText('Come back after a few days to see the chart.', 40, 60);
    return;
  }
  let max = 10;
  for (const p of hs) max = Math.max(max, p.workers, p.brood, p.seeds / 10);
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  max = Math.ceil(max / nice) * nice;
  g.strokeStyle = '#e8dcc0';
  g.fillStyle = '#6b4a33';
  g.font = '13px AntDigits, "Pixelify Sans"';
  for (let i = 0; i <= 5; i++) {
    const y = H - B - ((H - B - 10) * i) / 5;
    g.beginPath();
    g.moveTo(L, y);
    g.lineTo(W - 10, y);
    g.stroke();
    g.fillText(Math.round((max * i) / 5).toLocaleString(), 6, y + 4);
  }
  const d0 = hs[0].day, d1 = hs[hs.length - 1].day;
  const X = (d: number) => L + ((W - L - 10) * (d - d0)) / Math.max(1, d1 - d0);
  const Y = (v: number) => H - B - ((H - B - 10) * v) / max;
  for (let d = Math.ceil(d0 / 30) * 30; d <= d1; d += Math.max(30, Math.ceil((d1 - d0) / 300) * 30)) g.fillText(`Day ${d}`, X(d) - 16, H - 8);
  const line = (f: (p: (typeof hs)[0]) => number, col: string) => {
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.beginPath();
    hs.forEach((p, i) => (i ? g.lineTo(X(p.day), Y(f(p))) : g.moveTo(X(p.day), Y(f(p)))));
    g.stroke();
  };
  line((p) => p.seeds / 10, '#c29a55');
  line((p) => p.brood, '#d8c49a');
  line((p) => p.workers, '#d9542b');
}

function openHelp(): void {
  modal(`<h2>How to use</h2>
    <table class="keys">
      <tr><td><b>Look around</b></td><td>Drag with the mouse, or use the arrow keys / <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>.</td></tr>
      <tr><td><b>Zoom</b></td><td>Mouse wheel, the <kbd>+</kbd> <kbd>−</kbd> buttons, or keys <kbd>+</kbd> <kbd>-</kbd>. <kbd>0</kbd> shows the whole nest.</td></tr>
      <tr><td><b>Ant farm</b></td><td>In an ant farm the view stays on the farm. Zoom in to look closer, and drag to look around inside it. <kbd>0</kbd> shows the whole farm again.</td></tr>
      <tr><td><b>Meet an ant</b></td><td>Click any ant to see her age and job. Click <b>Follow</b> to ride along with her.</td></tr>
      <tr><td><b>Rooms</b></td><td>Click a room to see what it is for and what is inside.</td></tr>
      <tr><td><b>Lead an ant</b></td><td>Press and hold on an ant, then move the mouse. She walks toward it at her own speed, but only through tunnels or on the ground. Let go and she goes back to work.</td></tr>
      <tr><td><b>Drop food</b></td><td>Click <b>Drop food</b> (left side), then click the ground. Watch for a scout to find it and lead her sisters there. <kbd>Esc</kbd> cancels.</td></tr>
      <tr><td><b>Weather</b></td><td><b>Rain</b> soaks into the soil (damp soil looks darker) and keeps foragers home. <b>Cold</b> slows most ants down. <b>Natural</b> lets the seasons decide.</td></tr>
      <tr><td><b>Pause</b></td><td><kbd>Space</kbd> or the pause button (top right).</td></tr>
      <tr><td><b>Fast forward</b></td><td><kbd>F</kbd> or the ⏩ button. Each click goes faster: 1×, 2×, 5×, 15×, 40×. Click a speed under the buttons (or press <kbd>G</kbd>) to slow down.</td></tr>
      <tr><td><b>Rewind</b></td><td><kbd>R</kbd> or hold the ⏪ button to go back one day at a time. The slider jumps to any saved day.</td></tr>
      <tr><td><b>Find things</b></td><td><kbd>Q</kbd> finds the queen. <kbd>H</kbd> goes to the entrance. <kbd>L</kbd> shows room names. <kbd>T</kbd> shows scent trails.</td></tr>
    </table>
    <h3>Saving</h3>
    <p>The colony saves itself every few days and when you close the window. Choose <b>Continue</b> on the start screen to pick up where you left off.</p>
    <h3>For teachers</h3>
    <p>"Ant facts" has short readings and a list of questions for students. "Chart" and "Diary" record the colony's history. The ruler on the left measures depth in centimeters.</p>`);
}

// ---------------------------------------------------------------------------
// Title screen
// ---------------------------------------------------------------------------

const titleEl = h('div', { id: 'title' });
async function showTitle(): Promise<void> {
  running = false;
  const saved = await loadColony();
  let species: SpeciesId = (localStorage.getItem('antSpecies') as SpeciesId) || 'harvester';
  if (!SPECIES[species]) species = 'harvester';
  let habitat: Habitat = localStorage.getItem('antHabitat') === 'farm' ? 'farm' : 'wild';
  const HABITATS: { id: Habitat; icon: string; name: string; text: string }[] = [
    { id: 'wild', icon: '🌳', name: 'Outdoors', text: 'A slice through real ground. The nest can grow as big and deep as it likes.' },
    { id: 'farm', icon: '🖼', name: 'Ant farm', text: 'A big glass ant farm on a desk. The colony can only grow as big as the farm.' },
  ];
  const bigText = (id: SpeciesId) => {
    const b = SPECIES[id].big;
    if (habitat === 'farm') return `Jump in to a full ant farm with about ${Math.min(b.workers, FARM_BIG_WORKERS).toLocaleString()} workers.`;
    return `Jump in to a ${b.years}-year-old nest with about ${b.workers.toLocaleString()} workers.`;
  };
  titleEl.innerHTML = `
    <div class="card panel">
      <h1>ANT COLONY</h1>
      <div class="sub">Watch an ant colony dig, grow and live, one ant at a time.</div>
      ${saved ? `<div class="choices"><button data-c="continue">▶ Continue my colony<small>${esc(sp(saved.state).common)}${saved.state.world.farm ? ' · ant farm' : ''} · day ${dayOf(saved.state)} · saved ${new Date(saved.savedAt).toLocaleString()}</small></button></div><div class="or">or start something new:</div>` : ''}
      <div class="species" role="radiogroup" aria-label="Kind of ant">
        ${SPECIES_LIST.map((id) => `<button role="radio" data-sp="${id}" aria-checked="${id === species}" class="${id === species ? 'on' : ''}"><img alt="" src="${sizeIconURL(id)}"><b>${esc(SPECIES[id].common)}</b><i>${esc(SPECIES[id].scientific)}</i><small>worker about ${SPECIES[id].len.minor} mm</small></button>`).join('')}
      </div>
      <div class="tag" data-c="tag">${esc(SPECIES[species].tagline)}</div>
      <div class="sting" data-c="sting">⚠ ${esc(STING_NOTE[species])}</div>
      <div class="habitat" role="radiogroup" aria-label="Where the colony lives">
        ${HABITATS.map((o) => `<button role="radio" data-hb="${o.id}" aria-checked="${o.id === habitat}" class="${o.id === habitat ? 'on' : ''}"><b>${o.icon} ${o.name}</b><small>${o.text}</small></button>`).join('')}
      </div>
      <div class="choices">
        <button data-c="new">🌱 Start with a new queen<small>See a colony begin from a single queen. Growth takes a while: try fast forward!</small></button>
        <button data-c="big">🏔 Visit a big colony<small data-c="bigtext">${bigText(species)}</small></button>
        <button data-c="help">How to use</button>
      </div>
      <div class="warn" data-c="warn">This simulation is made for desktop and laptop computers with a mouse and keyboard.</div>
      <div class="foot">Based on research on real ants. See "Ant facts" for sources.</div>
    </div>`;
  ui.appendChild(titleEl);
  const btn = (k: string) => titleEl.querySelector<HTMLButtonElement>(`[data-c=${k}]`);
  titleEl.querySelectorAll<HTMLButtonElement>('[data-sp]').forEach((b) => {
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
    };
  });
  titleEl.querySelectorAll<HTMLButtonElement>('[data-hb]').forEach((b) => {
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
  btn('continue')?.addEventListener('click', () => startColony('continue', saved!.state));
  btn('new')!.onclick = async () => {
    if (saved && !(await confirmReplace(saved.state))) return;
    await deleteSave();
    startColony('new', undefined, species, habitat);
  };
  btn('big')!.onclick = async () => {
    if (saved && !(await confirmReplace(saved.state))) return;
    await deleteSave();
    startColony('big', undefined, species, habitat);
  };
  btn('help')!.onclick = openHelp;
  const small = Math.min(screen.width, screen.height) < 600 || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
  (titleEl.querySelector('[data-c=warn]') as HTMLElement).style.display = small ? 'block' : 'none';
  (titleEl.querySelector('button') as HTMLButtonElement).focus();
}

/** In-page yes/no question (browser confirm() dialogs are blocked in some embeds). The safe answer is the strong, focused button. */
function ask(title: string, text: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back' });
    back.innerHTML = `<div class="modal panel" role="alertdialog" aria-modal="true" aria-labelledby="askt" style="max-width:540px">
      <h2 id="askt">${esc(title)}</h2><p>${esc(text)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button data-a="yes">${esc(yes)}</button><button data-a="no" class="on">${esc(no)}</button></div></div>`;
    ui.appendChild(back);
    const done = (v: boolean) => { back.remove(); window.removeEventListener('keydown', esc_, true); resolve(v); };
    const esc_ = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    window.addEventListener('keydown', esc_, true);
    back.querySelector<HTMLButtonElement>('[data-a=no]')!.onclick = () => done(false);
    back.querySelector<HTMLButtonElement>('[data-a=yes]')!.onclick = () => done(true);
    back.querySelector<HTMLButtonElement>('[data-a=no]')!.focus();
  });
}

function confirmReplace(saved: SimState): Promise<boolean> {
  const name = `${sp(saved).common}${saved.world.farm ? ' ant farm' : ''}, day ${dayOf(saved)}`;
  return ask('Start over?', `Starting a new colony will replace your saved colony (${name}).`, 'Start a new one', 'Keep my colony');
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; ant: number; t0: number } | null = null;
/** Press and hold an ant (or press and drag from her) to lead her. */
const HOLD_MS = 220;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointer = { x: e.clientX, y: e.clientY };
  let ant = 0;
  if (running && tool === 'none') {
    const a = renderer.pickAnt(sim, e.clientX, e.clientY);
    if (a && canGuide(sim, a)) ant = a.id;
  }
  drag = { x: e.clientX, y: e.clientY, cx: renderer.cam.x, cy: renderer.cam.y, moved: false, ant, t0: performance.now() };
});
function beginGuide(id: number): void {
  const a = antById(sim, id);
  if (!a || !startGuide(sim, a)) return;
  selected = id;
  selectedRoom = -1;
  follow = false;
  canvas.classList.add('guiding');
  if (pointer) { const [wx, wy] = renderer.toWorld(pointer.x, pointer.y); setGuideTarget(sim, wx, wy); }
}

// Story captions for the led ant's adventure. A narrated story mode can listen
// to the same events (window.antSim.onGuideEvent).
const storyQueue: GuideEvent[] = [];
let storyNext = 0;
onGuideEvent((e) => {
  // Keep the story moving: if lines pile up, skip the small ones.
  if (storyQueue.length >= 2 && e.type !== 'end' && e.type !== 'start') return;
  storyQueue.push(e);
});
function pumpStory(now: number): void {
  if (!storyQueue.length || now < storyNext) return;
  const e = storyQueue.shift()!;
  storyToast(e.text);
  storyNext = now + 3200;
}
function storyToast(text: string): void {
  const t = h('div', { class: 'toast panel story' }, `<span aria-hidden="true">📖</span> ${esc(text)}`);
  toasts.appendChild(t);
  while (toasts.children.length > 3) toasts.firstElementChild!.remove();
  setTimeout(() => t.remove(), 6000);
}
canvas.addEventListener('pointermove', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (sim.guide) {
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
  }
});
canvas.addEventListener('pointerleave', () => { if (!drag && !sim.guide) pointer = null; });
canvas.addEventListener('pointerup', (e) => {
  canvas.classList.remove('dragging');
  if (sim.guide) {
    endGuide(sim);
    canvas.classList.remove('guiding');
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
    } else {
      const a = renderer.pickAnt(sim, e.clientX, e.clientY);
      if (a) {
        selected = a.id;
        selectedRoom = -1;
      } else {
        const r: Path | null = renderer.pickRoom(sim, e.clientX, e.clientY);
        selected = 0;
        follow = false;
        selectedRoom = r ? r.id : -1;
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

const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (modalOpen && e.key === 'Escape') {
    (modalOpen as HTMLElement & { _close?: () => void })._close?.();
    return;
  }
  if (!running || modalOpen) return;
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
    keys.add(k);
    follow = false;
    e.preventDefault();
    return;
  }
  switch (k) {
    case ' ': hud_toggle(); e.preventDefault(); break;
    case 'f': void resume(() => { if (!paused) speedIdx = Math.min(maxSpeedIdx(), speedIdx + 1); paused = false; }); break;
    case 'g': speedIdx = Math.max(0, speedIdx - 1); break;
    case 'r': rewindOnce(); break;
    case '+': case '=': zoomBy(1.4); break;
    case '-': case '_': zoomBy(1 / 1.4); break;
    case '0': seeAll(); break;
    case 'l': view.labels = !view.labels; syncToolbar(); break;
    case 't': view.trails = !view.trails; syncToolbar(); break;
    case 'q': findQueen(); break;
    case 'h': tb('home').click(); break;
    case 'escape': if (tool !== 'none') setTool('none'); else clearSelection(); break;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('resize', () => renderer.resize());
window.addEventListener('pagehide', () => { if (running) void saveColony(liveSim()); });
document.addEventListener('visibilitychange', () => { if (document.hidden && running) void saveColony(liveSim()); });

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
    if (sim.guide && pointer) {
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
  if (running && !paused) {
    acc += dt * TICKS_PER_SECOND * SPEEDS[speedIdx];
    const t0 = performance.now();
    while (acc >= 1) {
      tick(sim);
      acc -= 1;
      ticks++;
      if (sim.tick % TICKS_PER_DAY === 0) {
        history.record(sim);
        const day = dayOf(sim);
        // A teacher checkpoint: stop here so the class can look together.
        const stop = settings().stopDay;
        if (stop && day === stop) {
          paused = true;
          toast(`Day ${stop}! Your teacher asked the colony to stop here. Look closely, then press play to go on.`, 'milestone');
        }
        if (day - lastSaveDay >= 3) {
          lastSaveDay = day;
          void saveColony(sim);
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
  renderer.draw(sim, { labels: view.labels, trails: view.trails, selected, hoverRoom: selectedRoom >= 0 ? selectedRoom : hoverRoom, guided: sim.guide?.id ?? 0, guideTo, dropAt });

  if (running) {
    pumpStory(now);
    checkEvents();
    hudTimer -= dt;
    if (hudTimer <= 0) {
      hudTimer = 0.2;
      hud.update(sim, paused, speedIdx, actualSpeed, history.firstTick, history.lastTick, maxSpeedIdx());
      hud.setPast(past ? dayOf(sim) : null, past ? dayOf(past.live) : 0);
      tools.update(sim, tool === 'food');
      updateInfo();
    }
  }
  hud.el.style.visibility = running ? 'visible' : 'hidden';
  toolbar.style.visibility = running ? 'visible' : 'hidden';
  zoomEl.style.visibility = running ? 'visible' : 'hidden';
  tools.el.style.visibility = running ? 'visible' : 'hidden';
  requestAnimationFrame(frame);
}

void showTitle();
requestAnimationFrame(frame);

// Handy for teachers and debugging from the browser console.
(window as unknown as { antSim: unknown }).antSim = { get state() { return sim; }, cam: renderer.cam, setCam(x: number, y: number, z: number) { follow = false; Object.assign(renderer.cam, { x, y, zoom: z }); }, carryNone: Carry.None, advanceDays(n: number) { for (let i = 0; i < n * TICKS_PER_DAY; i++) { tick(sim); if (sim.tick % TICKS_PER_DAY === 0) history.record(sim); } }, get actualSpeed() { return actualSpeed; }, get fps() { return fps; }, onGuideEvent };
