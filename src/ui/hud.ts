import { MONTH_NAMES, MONTH_START, SPEEDS, TICKS_PER_DAY } from '../sim/constants';
import { nestDepth, rooms } from '../sim/nest';
import { countWorkers, dayOf, dayOfYear, derived, season, timeOfDay, totalSeedsStored, yearOf, isRainingNow } from '../sim/sim';
import { sp, type SpeciesId } from '../sim/species';
import { Caste, Stage, Task, type SimState } from '../sim/types';
import { antIconURL } from '../render/sprites';
import { artURL, hasAntArt } from '../render/art';
import { ICONS, kitIcon, setFoldButton, svgFf, svgPause, svgPlay, svgRew } from './icons';

// The upper-right panel: a day/night clock, the date, how much time has
// passed, colony numbers, a population sparkline and the time controls.

export interface HudCallbacks {
  togglePause(): void;
  rewindStart(): void;
  rewindStop(): void;
  fastForward(): void;
  setSpeed(i: number): void;
  scrub(tick: number): void;
  /** While looking at a past day: carry on from that day (later days are lost). */
  keepPast(): void;
  /** While looking at a past day: go back to the newest day. */
  backToNow(): void;
  /** Hurry through the colony's resting season (winter, or summer for winter ants). */
  skipRest(): void;
}

/** Show an icon in a HUD stat. Kit icons carry their own disc; small pixel icons get a light disc so dark ones stay visible. */
function setStatIcon(img: HTMLImageElement, url: string, kit: boolean): void {
  img.src = url;
  img.classList.toggle('ondisc', !kit);
}

export class Hud {
  el: HTMLElement;
  private dial: HTMLCanvasElement;
  private spark: HTMLCanvasElement;
  private v: Record<string, HTMLElement> = {};
  private playBtn: HTMLButtonElement;
  private pips: HTMLElement[] = [];
  private foldBtn!: HTMLButtonElement;
  folded = false;

  /** Fold the panel down to the date and the time controls, so more of the nest shows. */
  setFolded(on: boolean): void {
    this.folded = on;
    this.el.classList.toggle('folded', on);
    setFoldButton(this.foldBtn, on, 'numbers', ' [U]');
    localStorage.setItem('antHudFolded', on ? '1' : '0');
  }
  private hist: HTMLInputElement;
  private histLabel: HTMLElement;
  private note: HTMLElement;
  private seasonEl: HTMLElement;
  private icons: Record<string, string> = {};
  private scrubbing = false;
  private wasPaused: boolean | null = null;
  private kitIcons = new Set<string>();
  private species: SpeciesId | null = null;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    for (const [k, f] of Object.entries(ICONS)) this.icons[k] = f();
    this.icons.worker = antIconURL('harvester', Caste.Minor);
    this.icons.queen = antIconURL('harvester', Caste.Queen);
    this.icons.winged = antIconURL('harvester', Caste.Gyne);
    // SpriteCook kit icons where they exist (the workers icon is the harvester sprite).
    for (const [k, f] of [['kitworker', 'ant_icon'], ['egg', 'brood_icon'], ['seed', 'seed_icon'], ['depth', 'depth_icon'], ['clock', 'clock_icon']] as const) {
      const url = artURL(`ui/${f}.png`);
      if (url) { this.icons[k] = url; this.kitIcons.add(k); }
    }
    this.el = document.createElement('div');
    this.el.id = 'hud';
    this.el.className = 'wood';
    this.el.setAttribute('aria-label', 'Colony clock and controls');
    const stat = (key: string, icon: string, label: string, wide = false) =>
      `<div class="stat${wide ? ' wide' : ''}" title="${label}"><img alt="" data-icon="${icon}" src="${this.icons[icon]}"><span>${label}</span><span class="v" data-v="${key}">0</span></div>`;
    const clock = this.icons.clock ? `<img class="clock" alt="" src="${this.icons.clock}">` : '';
    this.el.innerHTML = `
      <div class="top">
        <canvas class="dial" width="36" height="36" aria-hidden="true"></canvas>
        <div>
          <div class="date" data-v="date">June 21</div>
          <div class="season" data-v="season"></div>
          <div class="elapsed">${clock}<span><span data-v="elapsedlabel">Days we watched</span>: <b data-v="elapsed">0 days</b></span></div>
        </div>
        <button class="fold" data-b="fold"></button>
      </div>
      <div class="stats">
        ${stat('workers', 'worker', 'Workers')}
        ${stat('rest', 'rest', 'Resting')}
        ${stat('eggs', 'egg', 'Eggs')}
        ${stat('larvae', 'larva', 'Larvae')}
        ${stat('pupae', 'pupa', 'Pupae')}
        ${stat('seeds', 'seed', 'Seeds')}
        ${stat('depth', 'depth', 'Depth')}
        ${stat('rooms', 'room', 'Rooms')}
        ${stat('winged', 'winged', 'Winged ants', true)}
      </div>
      <button class="skip" data-b="skip" hidden></button>
      <div class="scale" data-v="scale"></div>
      <canvas class="spark" width="300" height="46" aria-hidden="true"></canvas>
      <div class="sparklabel split"><span>Workers over time</span><span data-v="sparkmax"></span></div>
      <div class="controls">
        <button data-b="rew" aria-label="Rewind" title="Rewind one day (hold to keep going) [R]">${kitIcon('rewind_button', svgRew())}</button>
        <button data-b="play" aria-label="Pause or play" title="Pause / play [Space]">${kitIcon('pause_button', svgPause())}</button>
        <button data-b="ff" aria-label="Fast forward" title="Fast forward: each click goes faster [F]">${kitIcon('fast_forward_button', svgFf())}</button>
      </div>
      <div class="speedpips" role="group" aria-label="Speed">${SPEEDS.map((s, i) => `<button data-s="${i}" title="Speed ${s}x" aria-label="Speed ${s} times" aria-pressed="false">${s}×</button>`).join('')}</div>
      <div class="note" data-v="note"></div>
      <div class="history"><div class="split"><span>Look back at a past day</span><span data-v="histlabel"></span></div><input type="range" min="0" max="1" value="1" step="1" aria-label="Look back at a past day"></div>
      <div class="past" data-v="past" role="status" hidden>
        <div data-v="pasttext"></div>
        <div class="btns"><button data-b="now" class="go">Back to day <span data-v="nowday"></span></button><button data-b="keep">Keep going from here</button></div>
      </div>
    `;
    root.appendChild(this.el);
    this.el.querySelectorAll<HTMLImageElement>('.stat img[data-icon]').forEach((im) => setStatIcon(im, im.src, this.kitIcons.has(im.dataset.icon!)));
    this.dial = this.el.querySelector('canvas.dial')!;
    this.spark = this.el.querySelector('canvas.spark')!;
    this.el.querySelectorAll<HTMLElement>('[data-v]').forEach((e) => (this.v[e.dataset.v!] = e));
    this.seasonEl = this.v.season;
    this.note = this.v.note;
    this.histLabel = this.v.histlabel;
    this.playBtn = this.el.querySelector('[data-b=play]')!;
    this.playBtn.onclick = () => cb.togglePause();
    const rew = this.el.querySelector<HTMLButtonElement>('[data-b=rew]')!;
    rew.onpointerdown = (e) => { e.preventDefault(); cb.rewindStart(); };
    rew.onpointerup = rew.onpointerleave = () => cb.rewindStop();
    rew.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cb.rewindStart(); cb.rewindStop(); } };
    this.el.querySelector<HTMLButtonElement>('[data-b=ff]')!.onclick = () => cb.fastForward();
    this.pips = [...this.el.querySelectorAll<HTMLElement>('.speedpips button')];
    this.pips.forEach((p) => (p.onclick = () => cb.setSpeed(Number(p.dataset.s))));
    this.hist = this.el.querySelector('input[type=range]')!;
    this.hist.oninput = () => {
      this.scrubbing = true;
      cb.scrub(Number(this.hist.value) * TICKS_PER_DAY);
    };
    this.hist.onchange = () => (this.scrubbing = false);
    this.el.querySelector<HTMLButtonElement>('[data-b=now]')!.onclick = () => cb.backToNow();
    this.el.querySelector<HTMLButtonElement>('[data-b=keep]')!.onclick = () => cb.keepPast();
    this.foldBtn = this.el.querySelector<HTMLButtonElement>('[data-b=fold]')!;
    this.foldBtn.onclick = () => this.setFolded(!this.folded);
    this.setFolded(localStorage.getItem('antHudFolded') === '1');
    this.el.querySelector<HTMLButtonElement>('[data-b=skip]')!.onclick = () => cb.skipRest();
  }

  /** Hide or show the rewind controls (a teacher setting). */
  showRewind(on: boolean): void {
    this.el.querySelector<HTMLElement>('[data-b=rew]')!.style.display = on ? '' : 'none';
    this.el.querySelector<HTMLElement>('.history')!.style.display = on ? '' : 'none';
  }

  /** Show the "skip winter" button while the colony rests (null hides it). */
  setSkip(label: string | null): void {
    const b = this.el.querySelector<HTMLButtonElement>('[data-b=skip]')!;
    b.hidden = !label;
    if (label && b.textContent !== label) b.textContent = label;
  }

  /** Show which past day is on screen, or nothing when watching live. */
  setPast(day: number | null, nowDay: number): void {
    const box = this.v.past;
    box.hidden = day === null;
    if (day === null) return;
    this.v.pasttext.textContent = `Looking back at day ${day}. The colony is paused.`;
    this.v.nowday.textContent = String(nowDay);
  }

  /** Switch icons and the food label to the colony's species. */
  private setSpecies(id: SpeciesId): void {
    this.species = id;
    const pr = sp({ species: id });
    const img = (key: string) => this.el.querySelector<HTMLImageElement>(`[data-v=${key}]`)!.parentElement!.querySelector('img')!;
    const kitAnt = hasAntArt(id, Caste.Minor) && this.kitIcons.has('kitworker');
    setStatIcon(img('workers'), kitAnt ? this.icons.kitworker : antIconURL(id, Caste.Minor), kitAnt);
    setStatIcon(img('winged'), antIconURL(id, Caste.Gyne), false);
    const foodKey = pr.food.living ? '' : pr.food.garden ? 'fungus' : pr.food.kind === 'seed' ? 'seed' : pr.food.kind;
    const food = pr.food.living ? antIconURL(id, Caste.Minor, false, true) : this.icons[foodKey];
    setStatIcon(img('seeds'), food, this.kitIcons.has(foodKey));
    const label = this.v.seeds.parentElement!;
    label.title = pr.food.storeName;
    label.querySelector('span')!.textContent = pr.food.storeName;
  }

  update(s: SimState, paused: boolean, speedIdx: number, actualSpeed: number, firstSnapTick: number, lastSnapTick = 0, maxSpeedIdx = SPEEDS.length - 1): void {
    const id = s.species ?? 'harvester';
    if (id !== this.species) this.setSpecies(id);
    const sc = s.scale ?? 1;
    const doy = dayOfYear(s);
    let m = 11;
    while (m > 0 && MONTH_START[m] > doy) m--;
    const dom = doy - MONTH_START[m] + 1;
    this.v.date.textContent = `${MONTH_NAMES[m]} ${dom} · Year ${yearOf(s)}`;
    const se = season(s);
    const rain = isRainingNow(s);
    const cold = s.weather === 'cold';
    const icon = rain ? 'rain' : cold ? 'snow' : se === 'Spring' ? 'flower' : se === 'Summer' ? 'sun' : se === 'Fall' ? 'leaf' : 'snow';
    const tod = timeOfDay(s);
    const part = tod < 0.25 ? 'Night' : tod < 0.42 ? 'Morning' : tod < 0.58 ? 'Midday' : tod < 0.79 ? 'Afternoon' : 'Night';
    this.seasonEl.innerHTML = `<img alt="" src="${this.icons[icon]}" > ${se} · ${rain ? 'Rain' : cold ? 'Cold snap' : part}`;
    // A big colony starts years old, so count the days the class has watched, not its age.
    this.v.elapsed.textContent = elapsedText(dayOf(s));
    this.v.elapsedlabel.textContent = s.flags.startedBig ? 'Watched for' : 'Colony age';

    const d = derived(s);
    let eggs = 0, larvae = 0, pupae = 0;
    for (const b of s.brood) {
      if (b.stage === Stage.Egg) eggs++;
      else if (b.stage === Stage.Larva) larvae++;
      else pupae++;
    }
    let winged = 0;
    for (const a of s.ants) if ((a.caste === Caste.Male || a.caste === Caste.Gyne) && a.task !== Task.Dead) winged++;
    const set = (k: string, v: string) => { if (this.v[k].textContent !== v) this.v[k].textContent = v; };
    // Numbers are real ants: in huge colonies each ant on screen stands for `sc` ants.
    set('workers', shortNum(countWorkers(s) * sc));
    set('rest', shortNum((d.byTask[Task.Rest] ?? 0) * sc));
    set('eggs', shortNum(eggs * sc));
    set('larvae', shortNum(larvae * sc));
    set('pupae', shortNum(pupae * sc));
    set('scale', sc > 1 ? `Each ant you see = ${sc} real ants (×${sc})` : '');
    set('seeds', shortNum(totalSeedsStored(s)));
    const depth = nestDepth(s);
    set('depth', depth >= 1000 ? `${(depth / 1000).toFixed(2)} m` : `${Math.round(depth / 10)} cm`);
    set('rooms', shortNum(rooms(s).length));
    set('winged', shortNum(winged * sc));
    (this.v.winged.parentElement as HTMLElement).style.display = winged ? '' : 'none';

    if (this.wasPaused !== paused) {
      this.wasPaused = paused;
      this.playBtn.innerHTML = paused ? kitIcon('play_button', svgPlay()) : kitIcon('pause_button', svgPause());
    }
    this.playBtn.classList.toggle('on', paused);
    this.playBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
    this.pips.forEach((p, i) => {
      p.classList.toggle('on', i === speedIdx);
      p.setAttribute('aria-pressed', String(i === speedIdx && !paused));
      p.style.display = i > maxSpeedIdx ? 'none' : '';
    });
    const target = SPEEDS[speedIdx];
    this.note.textContent = paused ? 'Paused' : actualSpeed < target * 0.8 ? `Running at about ${Math.max(1, Math.round(actualSpeed))}× (as fast as this computer can)` : '';

    const today = dayOf(s);
    const first = Math.floor(firstSnapTick / TICKS_PER_DAY);
    this.hist.min = String(first);
    this.hist.max = String(Math.max(first + 1, today, Math.floor(lastSnapTick / TICKS_PER_DAY)));
    if (!this.scrubbing) this.hist.value = String(today);
    this.histLabel.textContent = `Day ${today}`;

    this.drawDial(tod, s);
    this.drawSpark(s);
  }

  private drawDial(t: number, s: SimState): void {
    const g = this.dial.getContext('2d')!;
    const N = 36;
    g.clearRect(0, 0, N, N);
    const cx = 18, cy = 18, R = 16;
    const sun = Math.sin(((t - 0.25) / 0.54) * Math.PI);
    const day = Math.max(0, Math.min(1, sun * 2 + 0.2));
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const r = Math.sqrt(dx * dx + dy * dy);
        if (r > R + 0.5) continue;
        if (r > R - 1.5) { g.fillStyle = '#5a3a22'; g.fillRect(x, y, 1, 1); continue; }
        if (dy > 2) {
          g.fillStyle = dy > 6 ? '#7a5c40' : '#4f8a2e';
          g.fillRect(x, y, 1, 1);
          continue;
        }
        const top = [Math.round(18 + 74 * day), Math.round(22 + 136 * day), Math.round(52 + 170 * day)];
        g.fillStyle = `rgb(${top[0]},${top[1]},${top[2]})`;
        g.fillRect(x, y, 1, 1);
      }
    }
    // Sun or moon on an arc over the horizon.
    const isDay = t > 0.22 && t < 0.82;
    const p = isDay ? (t - 0.22) / 0.6 : ((t + 0.18) % 1) / 0.4;
    const ang = Math.PI * (1 - Math.min(1, Math.max(0, p)));
    const bx = Math.round(cx + Math.cos(ang) * 11);
    const by = Math.round(cy + 2 - Math.sin(ang) * 11);
    g.fillStyle = isDay ? '#ffd23f' : '#eef0ff';
    g.fillRect(bx - 2, by - 1, 5, 3);
    g.fillRect(bx - 1, by - 2, 3, 5);
    if (!isDay) {
      g.fillStyle = '#fff';
      g.fillRect(cx - 9, cy - 9, 1, 1);
      g.fillRect(cx + 6, cy - 11, 1, 1);
      g.fillRect(cx + 10, cy - 4, 1, 1);
    }
    // Ant hill on the horizon
    g.fillStyle = '#d8b98a';
    g.fillRect(cx - 4, cy + 2, 9, 1);
    g.fillRect(cx - 2, cy + 1, 5, 1);
    void s;
  }

  private drawSpark(s: SimState): void {
    const c = this.spark;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    // A single starting point is drawn as a flat line.
    const h = s.history.length === 1 ? [s.history[0], s.history[0]] : s.history;
    if (h.length < 2) {
      this.v.sparkmax.textContent = '';
      return;
    }
    let max = 1;
    for (const p of h) max = Math.max(max, p.workers);
    this.v.sparkmax.textContent = `max ${max.toLocaleString()}`;
    const W = c.width, H = c.height - 4;
    g.fillStyle = 'rgba(217,84,43,0.25)';
    g.strokeStyle = '#d9542b';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, H + 2);
    for (let i = 0; i < W; i += 2) {
      const p = h[Math.floor((i / W) * (h.length - 1))];
      g.lineTo(i, H + 2 - (p.workers / max) * H);
    }
    g.lineTo(W, H + 2 - (h[h.length - 1].workers / max) * H);
    g.lineTo(W, H + 2);
    g.closePath();
    g.fill();
    g.beginPath();
    for (let i = 0; i < W; i += 2) {
      const p = h[Math.floor((i / W) * (h.length - 1))];
      const y = H + 2 - (p.workers / max) * H;
      if (i === 0) g.moveTo(i, y);
      else g.lineTo(i, y);
    }
    g.stroke();
  }
}

/** Numbers that fit the panel: 98,720 stays exact, 162,400 becomes "162k". */
export function shortNum(n: number): string {
  if (n < 100_000) return n.toLocaleString();
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)}M`;
}

export function elapsedText(days: number): string {
  const y = Math.floor(days / 365);
  const rem = days - y * 365;
  const m = Math.floor(rem / 30.4);
  const d = Math.floor(rem - m * 30.4);
  const parts: string[] = [];
  if (y) parts.push(`${y} year${y > 1 ? 's' : ''}`);
  if (m) parts.push(`${m} month${m > 1 ? 's' : ''}`);
  if (!y && (d || !parts.length)) parts.push(`${d} day${d === 1 ? '' : 's'}`);
  return parts.join(', ');
}
