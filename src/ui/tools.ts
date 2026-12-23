import { pref, setPref } from '../app/prefs';
import { sp, type SpeciesId } from '../sim/species';
import { Caste, type SimState, type Weather } from '../sim/types';
import { antIconURL } from '../render/sprites';
import { h } from './dom';
import { iconSrc, setFoldButton, type IconName } from './icons';

// The "Try it" panel: drop food and change the weather. It is its own element
// (#tools) with plain buttons and data-attributes so it can be reskinned
// without touching the simulation.

export type ToolMode = 'none' | 'food' | 'guide';

export interface ToolsCallbacks {
  setFoodMode(on: boolean): void;
  setGuideMode(on: boolean): void;
  setWeather(w: Weather): void;
}

const WEATHER: { w: Weather; icon: IconName; label: string; title: string }[] = [
  { w: 'auto', icon: 'flower', label: 'Natural', title: 'Weather follows the seasons' },
  { w: 'sun', icon: 'sun', label: 'Sunny', title: 'Sunny and dry' },
  { w: 'rain', icon: 'rain', label: 'Rain', title: 'Make it rain' },
  { w: 'cold', icon: 'snow', label: 'Cold', title: 'A cold snap' },
];

export class Tools {
  readonly el: HTMLElement;
  private species: SpeciesId | null = null;
  /** Folded by the user (remembered), or for lack of room on screen (see ui/layout.ts). */
  private userFolded = pref('antToolsFolded') === '1';
  private autoFolded = false;
  /** Opened by hand while folded for room: stays open until the room comes back. */
  private userOpened = false;
  private inUse = false;

  constructor(root: HTMLElement, cb: ToolsCallbacks) {
    this.el = h('div', { id: 'tools', class: 'wood', 'aria-label': 'Try it' }, `
      <header><span>Try it</span><button class="fold" data-r="fold"></button></header>
      <button data-tool="food" aria-pressed="false" title="Drop food on the ground, then watch the ants find it">
        <img alt="" data-r="food-img"><span data-r="food-label">Drop food</span>
      </button>
      <button data-tool="guide" aria-pressed="false" title="Pick an ant, then click where she should go">
        <img alt="" data-r="guide-img"><span data-r="guide-label">Lead an ant</span>
      </button>
      <div class="weather" role="radiogroup" aria-label="Weather">
        ${WEATHER.map((o) => `<button role="radio" data-weather="${o.w}" aria-checked="false" title="${o.title}"><img alt="" src="${iconSrc(o.icon)}"><span>${o.label}</span></button>`).join('')}
      </div>
      <div class="tip" data-r="tip">Tip: you can also press and hold on an ant to lead her.</div>`);
    root.appendChild(this.el);
    const toggle = (name: string, fn: (on: boolean) => void) => {
      const b = this.part(`[data-tool=${name}]`);
      b.onclick = () => fn(b.getAttribute('aria-pressed') !== 'true');
    };
    toggle('food', cb.setFoodMode);
    toggle('guide', cb.setGuideMode);
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-weather]')) b.onclick = () => cb.setWeather(b.dataset.weather as Weather);
    this.part('[data-r=fold]').onclick = () => {
      if (this.folded) {
        this.userFolded = false;
        if (this.autoFolded) { this.userOpened = true; this.autoFolded = false; }
      } else {
        this.userFolded = true;
        this.userOpened = false;
      }
      setPref('antToolsFolded', this.userFolded ? '1' : '0');
      this.syncFold();
    };
    this.syncFold();
  }

  private part<T extends HTMLElement = HTMLButtonElement>(sel: string): T {
    return this.el.querySelector<T>(sel)!;
  }

  get folded(): boolean {
    return this.userFolded || this.autoFolded;
  }

  private syncFold(): void {
    this.el.classList.toggle('folded', this.folded);
    setFoldButton(this.part('[data-r=fold]'), this.folded, 'Try it buttons');
  }

  /** Fold the panel when the screen has no room for it (the user can still open it). Never while a tool is in use: its button is the way to stop. */
  setAutoFold(on: boolean, final = true): void {
    // Once the room comes back, a later squeeze folds the panel again.
    if (final && !on) this.userOpened = false;
    this.autoFolded = on && !this.userOpened && !this.inUse;
    this.syncFold();
  }

  /** Show whether a tool is in use, and what to do next. */
  private show(tool: 'food' | 'guide', on: boolean, label: string): void {
    const b = this.part(`[data-tool=${tool}]`);
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
    this.part(`[data-r=${tool}-label]`).textContent = label;
  }

  update(s: SimState, mode: ToolMode): void {
    const pr = sp(s);
    if (this.species !== pr.id) {
      this.species = pr.id;
      this.part<HTMLImageElement>('[data-r=food-img]').src = iconSrc(pr.food.kind);
      this.part<HTMLImageElement>('[data-r=guide-img]').src = antIconURL(pr.id, Caste.Minor);
      this.part('[data-tool=food]').title = `Drop a ${pr.food.drop.name} on the ground, then watch the ants find it`;
    }
    this.inUse = mode !== 'none';
    const guiding = mode === 'guide';
    const led = !!s.guide;
    this.show('food', mode === 'food', mode === 'food' ? 'Click the ground…' : 'Drop food');
    this.show('guide', guiding, !guiding ? 'Lead an ant' : led ? 'Let her go' : 'Click an ant…');
    this.part('[data-r=tip]').textContent = !guiding
      ? 'Tip: you can also press and hold on an ant to lead her.'
      : led
        ? 'Click where she should go, or drag. She walks only where there are tunnels.'
        : 'Click on any ant to pick her.';
    // An ant farm is indoors: no weather buttons.
    this.part('.weather').hidden = !!s.world.farm;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-weather]')) {
      const on = b.dataset.weather === (s.weather ?? 'auto');
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  }
}
