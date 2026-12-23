import { pref, setPref } from '../app/prefs';
import { artURL, hasAntArt } from '../render/art';
import { rgb, skyLight, skyTop, sunOrMoon } from '../render/sky';
import { antIconURL } from '../render/sprites';
import { MONTH_NAMES, SPEEDS, TICKS_PER_DAY } from '../sim/constants';
import { nestDepth, rooms } from '../sim/nest';
import {
  broodCounts, countWorkers, dayOf, dayOfYear, isRainingNow, monthDay, partOfDay, season, timeOfDay, totalSeedsStored, yearOf,
} from '../sim/sim';
import { sp, type SpeciesId } from '../sim/species';
import { Caste, Task, type SimState } from '../sim/types';
import { days, h } from './dom';
import { iconSrc, kitIcon, setFoldButton, svgFf, svgPause, svgPlay, svgRew, type IconName } from './icons';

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

/** What the time controls show. */
export interface HudTime {
  paused: boolean;
  speedIdx: number;
  /** The fastest speed the class may choose. */
  maxSpeedIdx: number;
  /** Speed this computer really reaches. */
  actualSpeed: number;
  /** First and last moment the slider can go back to. */
  firstTick: number;
  lastTick: number;
}

/** A picture for a colony number. Kit art carries its own disc; small pixel icons get a light one so dark ants stay visible. */
interface StatIcon { src: string; kit?: boolean }
const kitArt = (file: string): StatIcon | null => {
  const src = artURL(`ui/${file}.png`);
  return src ? { src, kit: true } : null;
};
const statIcon = (name: IconName): StatIcon =>
  (name === 'egg' ? kitArt('brood_icon') : name === 'seed' ? kitArt('seed_icon') : name === 'depth' ? kitArt('depth_icon') : null) ?? { src: iconSrc(name) };

const STATS: [key: string, label: string, icon?: IconName][] = [
  // Workers, food and winged ants get their pictures from the species (see setSpecies).
  ['workers', 'Workers'], ['rest', 'Resting', 'rest'], ['eggs', 'Eggs', 'egg'], ['larvae', 'Larvae', 'larva'], ['pupae', 'Pupae', 'pupa'],
  ['seeds', 'Seeds'], ['depth', 'Depth', 'depth'], ['rooms', 'Rooms', 'room'], ['winged', 'Winged ants'],
];
const SEASON_ICON = { Spring: 'flower', Summer: 'sun', Fall: 'leaf', Winter: 'snow' } as const;

export class Hud {
  readonly el: HTMLElement;
  /** Everything with changing words, by its data-v name. */
  private v: Record<string, HTMLElement> = {};
  private pips: HTMLButtonElement[];
  private slider: HTMLInputElement;
  private scrubbing = false;
  private wasPaused: boolean | null = null;
  private seasonShown = '';
  private species: SpeciesId | null = null;
  folded = false;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    const clock = artURL('ui/clock_icon.png');
    this.el = h('div', { id: 'hud', class: 'wood', 'aria-label': 'Colony clock and controls' }, `
      <div class="top">
        <canvas class="dial" width="36" height="36" aria-hidden="true"></canvas>
        <div>
          <div class="date" data-v="date"></div>
          <div class="season" data-v="season"></div>
          <div class="elapsed">${clock ? `<img class="clock" alt="" src="${clock}">` : ''}<span><span data-v="elapsedlabel"></span>: <b data-v="elapsed"></b></span></div>
        </div>
        <button class="fold" data-b="fold"></button>
      </div>
      <div class="stats">${STATS.map(([key, label]) =>
        `<div class="stat${key === 'winged' ? ' wide' : ''}" data-stat="${key}" title="${label}"><img alt=""><span>${label}</span><span class="v" data-v="${key}"></span></div>`).join('')}</div>
      <button class="skip" data-b="skip" hidden></button>
      <div class="scale" data-v="scale"></div>
      <canvas class="spark" width="300" height="46" aria-hidden="true"></canvas>
      <div class="sparklabel split"><span>Workers over time</span><span data-v="sparkmax"></span></div>
      <div class="controls">
        <button data-b="rew" aria-label="Rewind" title="Rewind one day (hold to keep going) [R]">${kitIcon('rewind_button', svgRew())}</button>
        <button data-b="play" title="Pause / play [Space]"></button>
        <button data-b="ff" aria-label="Fast forward" title="Fast forward: each click goes faster [F]">${kitIcon('fast_forward_button', svgFf())}</button>
      </div>
      <div class="speedpips" role="group" aria-label="Speed">${SPEEDS.map((s, i) => `<button data-s="${i}" title="Speed ${s}x" aria-label="Speed ${s} times">${s}×</button>`).join('')}</div>
      <div class="note" data-v="note"></div>
      <div class="history"><div class="split"><span>Look back at a past day</span><span data-v="histlabel"></span></div><input type="range" step="1" aria-label="Look back at a past day"></div>
      <div class="past" data-v="past" role="status" hidden>
        <div data-v="pasttext"></div>
        <div class="btns"><button data-b="now" class="go">Back to day <span data-v="nowday"></span></button><button data-b="keep">Keep going from here</button></div>
      </div>`);
    root.appendChild(this.el);
    for (const e of this.el.querySelectorAll<HTMLElement>('[data-v]')) this.v[e.dataset.v!] = e;
    for (const [key, , icon] of STATS) if (icon) this.setIcon(key, statIcon(icon));
    this.pips = [...this.el.querySelectorAll<HTMLButtonElement>('.speedpips button')];
    this.pips.forEach((p, i) => (p.onclick = () => cb.setSpeed(i)));
    this.slider = this.el.querySelector('input')!;
    this.slider.oninput = () => {
      this.scrubbing = true;
      cb.scrub(Number(this.slider.value) * TICKS_PER_DAY);
    };
    this.slider.onchange = () => (this.scrubbing = false);
    this.button('play').onclick = () => cb.togglePause();
    this.button('ff').onclick = () => cb.fastForward();
    this.button('now').onclick = () => cb.backToNow();
    this.button('keep').onclick = () => cb.keepPast();
    this.button('skip').onclick = () => cb.skipRest();
    this.button('fold').onclick = () => this.setFolded(!this.folded);
    const rew = this.button('rew');
    rew.onpointerdown = (e) => { e.preventDefault(); cb.rewindStart(); };
    rew.onpointerup = rew.onpointerleave = () => cb.rewindStop();
    rew.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cb.rewindStart(); cb.rewindStop(); } };
    this.setFolded(pref('antHudFolded') === '1');
  }

  private button(name: string): HTMLButtonElement {
    return this.el.querySelector(`[data-b=${name}]`)!;
  }
  private stat(key: string): HTMLElement {
    return this.el.querySelector(`[data-stat=${key}]`)!;
  }
  private setIcon(key: string, { src, kit = false }: StatIcon): void {
    const img = this.stat(key).querySelector('img')!;
    img.src = src;
    img.classList.toggle('ondisc', !kit);
  }
  /** Change words on the panel, only when they are new. */
  private set(key: string, text: string): void {
    if (this.v[key].textContent !== text) this.v[key].textContent = text;
  }

  /** Fold the panel down to the date and the time controls, so more of the nest shows. */
  setFolded(on: boolean): void {
    this.folded = on;
    this.el.classList.toggle('folded', on);
    setFoldButton(this.button('fold'), on, 'numbers', ' [U]');
    setPref('antHudFolded', on ? '1' : '0');
  }

  /** Hide or show the rewind controls (a teacher setting; also left out of the K-2 screen). */
  showRewind(on: boolean): void {
    this.button('rew').hidden = !on;
    this.el.querySelector<HTMLElement>('.history')!.hidden = !on;
  }

  /** Show the "skip winter" button while the colony rests (null hides it). */
  setSkip(label: string | null): void {
    const b = this.button('skip');
    b.hidden = !label;
    if (label && b.textContent !== label) b.textContent = label;
  }

  /** Show which past day is on screen, or nothing when watching live. */
  setPast(past: { day: number; now: number } | null): void {
    this.v.past.hidden = !past;
    if (!past) return;
    this.set('pasttext', `Looking back at day ${past.day}. The colony is paused.`);
    this.set('nowday', String(past.now));
  }

  /** Switch pictures and the food label to the colony's species. */
  private setSpecies(id: SpeciesId): void {
    this.species = id;
    const { food } = sp({ species: id });
    // The kit's worker picture is a harvester ant; the others show their own.
    const worker = { src: antIconURL(id, Caste.Minor) };
    this.setIcon('workers', (id === 'harvester' && hasAntArt(id, Caste.Minor) && kitArt('ant_icon')) || worker);
    this.setIcon('winged', { src: antIconURL(id, Caste.Gyne) });
    this.setIcon('seeds', food.living ? { src: antIconURL(id, Caste.Minor, false, true) } : statIcon(food.garden ? 'fungus' : food.kind));
    const stat = this.stat('seeds');
    stat.title = food.storeName;
    stat.querySelector('span')!.textContent = food.storeName;
  }

  update(s: SimState, time: HudTime): void {
    if (s.species !== this.species) this.setSpecies(s.species);
    this.showDate(s);
    this.showNumbers(s);
    this.showTime(s, time);
    this.drawDial(timeOfDay(s));
    this.drawSpark(s);
  }

  private showDate(s: SimState): void {
    const { month, day } = monthDay(dayOfYear(s));
    this.set('date', `${MONTH_NAMES[month]} ${day} · Year ${yearOf(s)}`);
    const se = season(s);
    const [icon, now]: [IconName, string] = isRainingNow(s) ? ['rain', 'Rain'] : s.weather === 'cold' ? ['snow', 'Cold snap'] : [SEASON_ICON[se], partOfDay(s)];
    const line = `<img alt="" src="${iconSrc(icon)}"> ${se} · ${now}`;
    if (line !== this.seasonShown) this.v.season.innerHTML = this.seasonShown = line;
    // A big colony starts years old, so count the days the class has watched, not its age.
    this.set('elapsedlabel', s.flags.startedBig ? 'Watched for' : 'Colony age');
    this.set('elapsed', elapsedText(dayOf(s)));
  }

  private showNumbers(s: SimState): void {
    let winged = 0, resting = 0;
    for (const a of s.ants) {
      if (a.task === Task.Rest) resting++;
      if ((a.caste === Caste.Male || a.caste === Caste.Gyne) && a.task !== Task.Dead) winged++;
    }
    // Numbers are real ants: in huge colonies each ant on screen stands for `scale` ants.
    const real = (n: number) => shortNum(n * s.scale);
    const { eggs, larvae, pupae } = broodCounts(s.brood);
    this.set('workers', real(countWorkers(s)));
    this.set('rest', real(resting));
    this.set('eggs', real(eggs));
    this.set('larvae', real(larvae));
    this.set('pupae', real(pupae));
    this.set('winged', real(winged));
    this.stat('winged').hidden = !winged;
    this.set('scale', s.scale > 1 ? `Each ant you see = ${s.scale} real ants (×${s.scale})` : '');
    this.set('seeds', shortNum(totalSeedsStored(s)));
    const depth = nestDepth(s);
    this.set('depth', depth >= 1000 ? `${(depth / 1000).toFixed(2)} m` : `${Math.round(depth / 10)} cm`);
    this.set('rooms', shortNum(rooms(s).length));
  }

  private showTime(s: SimState, t: HudTime): void {
    if (this.wasPaused !== t.paused) {
      this.wasPaused = t.paused;
      const play = this.button('play');
      play.innerHTML = t.paused ? kitIcon('play_button', svgPlay()) : kitIcon('pause_button', svgPause());
      play.classList.toggle('on', t.paused);
      play.setAttribute('aria-label', t.paused ? 'Play' : 'Pause');
    }
    this.pips.forEach((p, i) => {
      p.classList.toggle('on', i === t.speedIdx);
      p.setAttribute('aria-pressed', String(i === t.speedIdx && !t.paused));
      p.hidden = i > t.maxSpeedIdx;
    });
    this.set('note', t.paused ? 'Paused' : t.actualSpeed < SPEEDS[t.speedIdx] * 0.8 ? `Running at about ${Math.max(1, Math.round(t.actualSpeed))}× (as fast as this computer can)` : '');
    const today = dayOf(s);
    const first = Math.floor(t.firstTick / TICKS_PER_DAY);
    this.slider.min = String(first);
    this.slider.max = String(Math.max(first + 1, today, Math.floor(t.lastTick / TICKS_PER_DAY)));
    if (!this.scrubbing) this.slider.value = String(today);
    this.set('histlabel', `Day ${today}`);
  }

  /** The little round picture of the sky, with the sun or moon on its way over the nest. */
  private drawDial(t: number): void {
    const g = this.el.querySelector<HTMLCanvasElement>('canvas.dial')!.getContext('2d')!;
    const N = 36, C = 18, R = 16;
    g.clearRect(0, 0, N, N);
    const sky = rgb(skyTop(skyLight(t)));
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = x + 0.5 - C, dy = y + 0.5 - C;
        const r = Math.hypot(dx, dy);
        if (r > R + 0.5) continue;
        g.fillStyle = r > R - 1.5 ? '#5a3a22' : dy > 6 ? '#7a5c40' : dy > 2 ? '#4f8a2e' : sky;
        g.fillRect(x, y, 1, 1);
      }
    }
    const { sun, p } = sunOrMoon(t);
    const ang = Math.PI * (1 - Math.min(1, p));
    const bx = Math.round(C + Math.cos(ang) * 11);
    const by = Math.round(C + 2 - Math.sin(ang) * 11);
    g.fillStyle = sun ? '#ffd23f' : '#eef0ff';
    g.fillRect(bx - 2, by - 1, 5, 3);
    g.fillRect(bx - 1, by - 2, 3, 5);
    if (!sun) {
      g.fillStyle = '#fff';
      for (const [x, y] of [[-9, -9], [6, -11], [10, -4]]) g.fillRect(C + x, C + y, 1, 1);
    }
    // Ant hill on the horizon
    g.fillStyle = '#d8b98a';
    g.fillRect(C - 4, C + 2, 9, 1);
    g.fillRect(C - 2, C + 1, 5, 1);
  }

  /** Workers over time, as a small filled line. */
  private drawSpark(s: SimState): void {
    const c = this.el.querySelector<HTMLCanvasElement>('canvas.spark')!;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    const n = s.history.length;
    let max = 1;
    for (const p of s.history) max = Math.max(max, p.workers);
    this.set('sparkmax', n ? `max ${max.toLocaleString()}` : '');
    if (!n) return;
    const W = c.width, base = c.height - 2, H = c.height - 4;
    g.beginPath();
    for (let x = 0; x <= W; x += 2) g.lineTo(x, base - (s.history[Math.floor((x / W) * (n - 1))].workers / max) * H);
    g.strokeStyle = '#d9542b';
    g.lineWidth = 2;
    g.stroke();
    g.lineTo(W, base);
    g.lineTo(0, base);
    g.fillStyle = 'rgba(217,84,43,0.25)';
    g.fill();
  }
}

/** Numbers that fit the panel: 98,720 stays exact, 162,400 becomes "162k". */
export function shortNum(n: number): string {
  if (n < 100_000) return n.toLocaleString();
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)}M`;
}

/** "12 days", "3 months, 4 days", "2 years, 5 months". */
export function elapsedText(total: number): string {
  const y = Math.floor(total / 365);
  const rem = total - y * 365;
  const m = Math.floor(rem / 30.4);
  const d = Math.floor(rem - m * 30.4);
  const parts: string[] = [];
  if (y) parts.push(`${y} year${y > 1 ? 's' : ''}`);
  if (m) parts.push(`${m} month${m > 1 ? 's' : ''}`);
  if (!y && (d || !m)) parts.push(days(d));
  return parts.join(', ');
}
