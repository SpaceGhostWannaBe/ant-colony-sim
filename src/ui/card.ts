import { antIconURL } from '../render/sprites';
import { roleName } from '../sim/nest';
import { ageDays, antById, broodCounts, dayOf, isCallow, partOfDay } from '../sim/sim';
import { sp } from '../sim/species';
import { Carry, Caste, PathKind, Task, type Ant, type SimState } from '../sim/types';
import { casteInfo, roomInfo, taskInfo } from './content';
import { days, esc, h } from './dom';

// The card in the bottom left corner: the ant or the room the class picked.

/** What the class picked: one ant (perhaps followed by the view) or one room, or nothing. */
export class Selection {
  ant = 0;
  room = -1;
  follow = false;

  pickAnt(id: number, follow = true): void {
    this.ant = id;
    this.room = -1;
    this.follow = follow;
  }
  pickRoom(id: number): void {
    this.ant = 0;
    this.room = id;
    this.follow = false;
  }
  clear(): void {
    this.pickRoom(-1);
  }
}

/** "Her day": what the picked ant has been doing, and what happened if she is gone. */
interface HerDay {
  id: number;
  title: string;
  age: number;
  winged: boolean;
  /** How many real ants each ant stood for when she was picked. */
  scale: number;
  /** Her age when she died, or -1. */
  died: number;
  log: { when: string; text: string }[];
  last: string;
}

const CLOSE = '<button class="x" data-i="close" title="Close [Esc]">✕</button>';
const chip = (text: string) => (text ? `<span class="chip">${text}</span>` : '');

/** What an ant is called: "The queen", or her kind. */
export function antName(s: SimState, a: Ant): string {
  return a.caste === Caste.Queen ? 'The queen' : casteInfo(s.species, a.caste).name;
}

export class InfoCard {
  readonly el = h('div', { id: 'info', class: 'panel', role: 'region', 'aria-label': 'The ant or room you picked' });
  private shown = '';
  private herDay: HerDay | null = null;
  private herDayOpen = false;
  private held = false;
  /** The picked ant died or flew away: say so until another one is picked. */
  private gone = false;
  private icons = new Map<string, string>();

  constructor(ui: HTMLElement, private sel: Selection) {
    ui.appendChild(this.el);
    // One listener for the whole card: its content is written again whenever something in it changes.
    this.el.addEventListener('click', (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset.i;
      if (what === 'close') this.close();
      if (what === 'follow') this.sel.follow = !this.sel.follow;
    });
  }

  /** Let go of the ant or room, and close the card. */
  close(): void {
    this.sel.clear();
    this.herDay = null;
    this.gone = false;
  }

  /** `held`: the picked ant is being led with the mouse button down. */
  update(s: SimState, held: boolean): void {
    this.held = held;
    const html = this.html(s);
    if (html === this.shown) return;
    this.shown = html;
    // Whoever is in the middle of the card with the keyboard stays there.
    const at = document.activeElement;
    const focus = !this.el.contains(at) ? '' : at!.matches('summary') ? 'summary' : `[data-i=${(at as HTMLElement).dataset.i}]`;
    this.el.innerHTML = html;
    this.el.classList.toggle('show', !!html);
    const day = this.el.querySelector<HTMLDetailsElement>('details.herday');
    if (day) {
      day.open = this.herDayOpen;
      day.ontoggle = () => (this.herDayOpen = day.open);
    }
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  private html(s: SimState): string {
    const { sel } = this;
    if (sel.ant) {
      const a = antById(s, sel.ant);
      if (a && a.task !== Task.Dead) {
        this.gone = false;
        return this.antHtml(s, a);
      }
      if (this.herDay?.id === sel.ant) {
        this.gone = true;
        if (a) this.herDay.died = Math.floor(ageDays(s, a));
      }
      sel.clear();
    } else if (sel.room >= 0) {
      this.gone = false;
      return roomHtml(s, sel.room);
    }
    return this.gone && this.herDay ? this.goneHtml(s, this.herDay) : '';
  }

  private antHtml(s: SimState, a: Ant): string {
    const queen = a.caste === Caste.Queen;
    const age = Math.floor(ageDays(s, a));
    const callow = isCallow(s, a);
    const caste = casteInfo(s.species, a.caste);
    const job = s.guide?.id === a.id
      ? { name: 'Following you', text: 'You are leading her. She can only walk where the ants have dug tunnels, or on the ground outside. ' + (this.held ? 'Let go of the mouse and she goes back to work.' : 'Press “Let her go” when she may go back to work.') }
      : taskInfo(s.species, a.task);
    const { item } = sp(s).food;
    const load: Record<Carry, string> = {
      [Carry.None]: '', [Carry.Soil]: 'a load of sand', [Carry.Seed]: `${/^[aeiou]/.test(item) ? 'an' : 'a'} ${item}`,
      [Carry.Egg]: 'an egg', [Carry.Larva]: 'a larva', [Carry.Pupa]: 'a pupa', [Carry.Corpse]: 'an ant that died',
    };
    const where = a.path < 0 ? 'in the air'
      : a.path === 0 ? 'outside, on the ground'
      : s.paths[a.path].kind === PathKind.Chamber ? `in the ${roleName(s, s.paths[a.path].role).toLowerCase()}` : 'in a tunnel';
    const years = Math.round(age / 365);
    const ageText = queen && !s.founded ? 'young queen'
      : age >= 365 ? `about ${years} year${years === 1 ? '' : 's'} old`
      : queen ? `started this colony ${days(age)} ago` : `${days(age)} old`;
    const title = queen ? 'The Queen' : `${caste.name} #${a.id}`;
    this.note(s, a, title, age, `${job.name}, ${where}`);
    const first = a.nanitic ? ` She is one of the first, extra-small "${sp(s).life.firstWorkers}" workers.` : '';
    return `${CLOSE}
      <h3><img alt="" src="${this.icon(s, a.caste, callow)}">${esc(title)}</h3>
      <div class="row">${chip(ageText)}${chip(`Job: ${job.name}`)}${chip(load[a.carry] && `Carrying ${load[a.carry]}`)}</div>
      <p>${job.text}</p>
      ${caste.text ? `<p class="small">${caste.text}${callow ? ' This ant is new, so her body is still pale and soft.' : ''}${first}</p>` : ''}
      <p class="small">Now ${where}.</p>
      ${this.herDayHtml()}
      <div class="btns"><button data-i="follow" class="${this.sel.follow ? 'on' : ''}">${this.sel.follow ? 'Following' : 'Follow'}</button></div>`;
  }

  /** Write down what she is doing now, if that is new. */
  private note(s: SimState, a: Ant, title: string, age: number, what: string): void {
    if (this.herDay?.id !== a.id) {
      this.herDay = { id: a.id, title, age, winged: a.caste === Caste.Male || a.caste === Caste.Gyne, scale: s.scale, died: -1, log: [], last: '' };
    }
    const d = this.herDay;
    d.age = age;
    d.title = title;
    if (what === d.last) return;
    d.last = what;
    d.log.push({ when: `Day ${dayOf(s)}, ${partOfDay(s).toLowerCase()}`, text: what });
    if (d.log.length > 6) d.log.shift();
  }

  private herDayHtml(): string {
    const log = this.herDay?.log ?? [];
    if (log.length < 2) return '';
    return `<details class="herday"><summary>Her day so far</summary><ul>${[...log].reverse().map((e) => `<li><b>${esc(e.when)}:</b> ${esc(e.text)}</li>`).join('')}</ul></details>`;
  }

  private goneHtml(s: SimState, d: HerDay): string {
    const name = esc(d.title);
    const why = d.died >= 0
      ? `${name} died when she was ${days(d.died)} old. Worker ants of this kind live about ${Math.round(sp(s).life.workerLife[0])} days. An undertaker ant will carry her body out of the nest.`
      : s.scale !== d.scale ? `The colony grew so big that each ant you see now stands for ${s.scale} real ants, so ${name} is not shown any more.`
      : d.winged ? `${name} flew away from the nest on a mating flight.`
      : `${name} died when she was about ${days(d.age)} old. Her sisters carried her body out of the nest.`;
    return `${CLOSE}<h3>${name}</h3><p>${why}</p>${this.herDayHtml()}<div class="btns"><button data-i="close">Pick another ant</button></div>`;
  }

  private icon(s: SimState, c: Caste, callow: boolean): string {
    const key = `${s.species}${c}${callow}`;
    let url = this.icons.get(key);
    if (!url) this.icons.set(key, (url = antIconURL(s.species, c, callow)));
    return url;
  }
}

function roomHtml(s: SimState, id: number): string {
  const p = s.paths[id];
  const { food } = sp(s);
  const brood = broodCounts(s.brood.filter((b) => b.path === id && !b.carried));
  let ants = 0;
  for (const a of s.ants) if (a.path === id && a.task !== Task.Dead) ants++;
  // Numbers are real ants: in huge colonies each ant on screen stands for several.
  const count = (n: number, what: string) => chip(n ? `${(n * s.scale).toLocaleString()} ${what}` : '');
  const loads = p.seeds.toLocaleString();
  const stored = food.living ? `${loads} loads of food stored in fat ants`
    : food.garden ? `fungus garden: ${loads} loads`
    : `${loads} ${food.kind === 'seed' ? 'seeds' : 'loads of food'}`;
  return `${CLOSE}
    <h3>${roleName(s, p.role)}</h3>
    <div class="row">${chip(`${Math.round(p.ys[0] / 10)} cm deep`)}${chip(`${(p.dug / 10).toFixed(1)} cm long`)}${chip(`${(ants * s.scale).toLocaleString()} ants here`)}</div>
    <p>${roomInfo(s.species, p.role)}</p>
    <div class="row">${chip(p.seeds ? stored : '')}${count(brood.eggs, 'eggs')}${count(brood.larvae, 'larvae')}${count(brood.pupae, 'pupae')}</div>`;
}
