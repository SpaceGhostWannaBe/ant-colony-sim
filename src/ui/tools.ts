import { sp } from '../sim/species';
import type { SimState, Weather } from '../sim/types';
import { ICONS, setFoldButton } from './icons';
import { antIconURL } from '../render/sprites';
import { Caste } from '../sim/types';

// The "Try it" panel: drop food and change the weather. It is its own element
// (#tools) with plain buttons and data-attributes so it can be reskinned
// without touching the simulation.

export type ToolMode = 'none' | 'food' | 'guide';

export interface ToolsCallbacks {
  setFoodMode(on: boolean): void;
  setGuideMode(on: boolean): void;
  setWeather(w: Weather): void;
}

const FOOD_ICON = { seed: 'seed', honeydew: 'honeydew', prey: 'prey', leaf: 'leaf' } as const;
const WEATHER: { w: Weather; icon: keyof typeof ICONS; label: string; title: string }[] = [
  { w: 'auto', icon: 'flower', label: 'Natural', title: 'Weather follows the seasons' },
  { w: 'sun', icon: 'sun', label: 'Sunny', title: 'Sunny and dry' },
  { w: 'rain', icon: 'rain', label: 'Rain', title: 'Make it rain' },
  { w: 'cold', icon: 'snow', label: 'Cold', title: 'A cold snap' },
];

export class Tools {
  el: HTMLElement;
  private icons: Record<string, string> = {};
  private foodBtn: HTMLButtonElement;
  private foodImg: HTMLImageElement;
  private foodLabel: HTMLElement;
  private guideBtn: HTMLButtonElement;
  private guideLabel: HTMLElement;
  private tip: HTMLElement;
  private species = '';
  private foldBtn!: HTMLButtonElement;
  /** Folded by the user (remembered), or for lack of room on screen (see ui/layout.ts). */
  private userFolded = localStorage.getItem('antToolsFolded') === '1';
  private autoFolded = false;

  get folded(): boolean { return this.userFolded || this.autoFolded; }

  private syncFold(): void {
    const f = this.folded;
    if (this.el.classList.contains('folded') === f) return;
    this.el.classList.toggle('folded', f);
    setFoldButton(this.foldBtn, f, 'Try it buttons');
  }

  /** Fold the panel when the screen has no room for it (the user can still open it). */
  setAutoFold(on: boolean, final = true): void {
    // Once the room comes back, a later squeeze folds the panel again.
    if (final && !on) this.userOpened = false;
    this.autoFolded = on && !this.userOpened;
    this.syncFold();
  }
  /** Opened by hand while folded for room: stays open until the room comes back. */
  private userOpened = false;

  constructor(root: HTMLElement, cb: ToolsCallbacks) {
    for (const [k, f] of Object.entries(ICONS)) this.icons[k] = f();
    this.el = document.createElement('div');
    this.el.id = 'tools';
    this.el.className = 'wood';
    this.el.setAttribute('aria-label', 'Try it');
    this.el.innerHTML = `
      <header><span>Try it</span><button class="fold" data-r="fold"></button></header>
      <button data-tool="food" aria-pressed="false" title="Drop food on the ground, then watch the ants find it">
        <img alt="" data-r="food-img"><span data-r="food-label">Drop food</span>
      </button>
      <button data-tool="guide" aria-pressed="false" title="Pick an ant, then click where she should go">
        <img alt="" data-r="guide-img"><span data-r="guide-label">Lead an ant</span>
      </button>
      <div class="weather" role="radiogroup" aria-label="Weather">
        ${WEATHER.map((o) => `<button role="radio" data-weather="${o.w}" aria-checked="false" title="${o.title}"><img alt="" src="${this.icons[o.icon]}"><span>${o.label}</span></button>`).join('')}
      </div>
      <div class="tip" data-r="tip">Tip: you can also press and hold on an ant to lead her.</div>`;
    root.appendChild(this.el);
    this.foodBtn = this.el.querySelector('[data-tool=food]')!;
    this.foodImg = this.el.querySelector('[data-r=food-img]')!;
    this.foodLabel = this.el.querySelector('[data-r=food-label]')!;
    this.foodBtn.onclick = () => cb.setFoodMode(this.foodBtn.getAttribute('aria-pressed') !== 'true');
    this.guideBtn = this.el.querySelector('[data-tool=guide]')!;
    this.guideLabel = this.el.querySelector('[data-r=guide-label]')!;
    this.tip = this.el.querySelector('[data-r=tip]')!;
    this.guideBtn.onclick = () => cb.setGuideMode(this.guideBtn.getAttribute('aria-pressed') !== 'true');
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-weather]')) b.onclick = () => cb.setWeather(b.dataset.weather as Weather);
    this.foldBtn = this.el.querySelector('[data-r=fold]')!;
    this.foldBtn.onclick = () => {
      if (this.folded) {
        this.userFolded = false;
        if (this.autoFolded) { this.userOpened = true; this.autoFolded = false; }
      } else {
        this.userFolded = true;
        this.userOpened = false;
      }
      localStorage.setItem('antToolsFolded', this.userFolded ? '1' : '0');
      this.syncFold();
    };
    setFoldButton(this.foldBtn, false, 'Try it buttons');
    this.syncFold();
  }

  update(s: SimState, mode: ToolMode): void {
    const foodMode = mode === 'food';
    const pr = sp(s);
    if (this.species !== pr.id) {
      this.species = pr.id;
      this.foodImg.src = this.icons[FOOD_ICON[pr.food.kind]];
      this.el.querySelector<HTMLImageElement>('[data-r=guide-img]')!.src = antIconURL(pr.id, Caste.Minor);
      this.foodBtn.title = `Drop a ${pr.food.drop.name} on the ground, then watch the ants find it`;
    }
    this.foodBtn.setAttribute('aria-pressed', String(foodMode));
    this.foodBtn.classList.toggle('on', foodMode);
    this.foodLabel.textContent = foodMode ? 'Click the ground…' : 'Drop food';
    const guiding = mode === 'guide';
    this.guideBtn.setAttribute('aria-pressed', String(guiding));
    this.guideBtn.classList.toggle('on', guiding);
    const led = !!s.guide;
    this.guideLabel.textContent = !guiding ? 'Lead an ant' : led ? 'Let her go' : 'Click an ant…';
    this.tip.textContent = !guiding
      ? 'Tip: you can also press and hold on an ant to lead her.'
      : led
        ? 'Click where she should go, or drag. She walks only where there are tunnels.'
        : 'Click on any ant to pick her.';
    // An ant farm is indoors: no weather buttons.
    const indoors = !!s.world.farm;
    this.el.querySelector<HTMLElement>('.weather')!.hidden = indoors;
    const w = s.weather ?? 'auto';
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-weather]')) {
      const on = b.dataset.weather === w;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  }
}
