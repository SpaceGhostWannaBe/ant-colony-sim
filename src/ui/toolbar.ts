import { h } from './dom';
import { icon, kitIcon } from './icons';
import { closeMore } from './layout';

// The row of buttons at the top left, and "where to look" at the bottom right.

export type ToolbarButton = 'menu' | 'notebook' | 'labels' | 'trails' | 'voice' | 'help' | 'full' | 'exit';

export class Toolbar {
  readonly el = h('div', { id: 'toolbar' }, `
    <button data-t="menu" class="pin" title="Go to the start screen. Your colony is saved">Menu</button>
    <button data-t="notebook" title="Ant facts, chart, diary and challenges">${icon('notebook')}Notebook</button>
    <button data-t="labels" title="Show room names [L]">Room names</button>
    <button data-t="trails" title="Show scent trails [T]">Scent trails</button>
    <button data-t="voice" class="mute"></button>
    <button data-t="help" title="How everything works">Help</button>
    <button data-t="full" class="square" title="Full screen" aria-label="Full screen">${icon('full')}</button>
    <button data-t="more" class="pin" title="More buttons" aria-haspopup="true" aria-expanded="false" hidden>More ▾</button>
    <button data-t="exit" class="pin exit" title="Leave the ant colony. Your colony is saved">✕ Exit</button>
    <div class="moremenu panel" role="group" aria-label="More buttons" hidden></div>`);

  constructor(ui: HTMLElement, press: Record<ToolbarButton, () => void>) {
    ui.appendChild(this.el);
    this.el.querySelectorAll<HTMLElement>('[data-t]').forEach((b, i) => (b.dataset.order = String(i)));
    for (const [k, fn] of Object.entries(press)) this.button(k).onclick = fn;
    this.wireMore();
  }

  private button(k: string): HTMLButtonElement {
    return this.el.querySelector(`[data-t=${k}]`)!;
  }

  /** Buttons that do not fit on the row live in the More menu (see layout.ts). */
  private wireMore(): void {
    const menu = this.el.querySelector<HTMLElement>('.moremenu')!;
    const more = this.button('more');
    const close = () => closeMore(this.el);
    more.onclick = () => {
      if (!menu.hidden) { close(); return; }
      menu.hidden = false;
      more.setAttribute('aria-expanded', 'true');
      menu.style.left = `${more.offsetLeft}px`;
      menu.querySelector<HTMLButtonElement>('button')?.focus();
    };
    // A click on a menu button, or anywhere else, closes the menu. This happens before the button
    // does its work, so that a dialog it opens gives the keyboard back to More, not to a hidden button.
    menu.addEventListener('click', () => { close(); more.focus(); }, true);
    document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !this.el.contains(e.target as Node)) close(); });
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); more.focus(); } });
  }

  /** Show what is switched on. */
  sync(on: { muted: boolean; labels: boolean; trails: boolean }): void {
    // A mute toggle: pressed (highlighted, "Mute: ON") while the sound is off. The app launches muted.
    const voice = this.button('voice');
    voice.innerHTML = on.muted ? `${icon('mute')}Mute: ON` : `${icon('sound')}Mute: OFF`;
    voice.setAttribute('aria-label', on.muted ? 'Mute is on. The sound is off.' : 'Mute is off. The sound is on.');
    voice.title = on.muted ? 'Mute is on: click to turn the sound on' : 'Sound is on: click to mute';
    for (const [k, pressed] of [['voice', on.muted], ['labels', on.labels], ['trails', on.trails]] as const) {
      this.button(k).classList.toggle('on', pressed);
      this.button(k).setAttribute('aria-pressed', String(pressed));
    }
  }
}

export type Place = 'queen' | 'home' | 'all' | 'in' | 'out';

/** Where to look: places to go to, and closer or farther. */
export function whereToLook(ui: HTMLElement, go: Record<Place, () => void>): HTMLElement {
  const el = h('div', { id: 'zoom', role: 'group', 'aria-label': 'Where to look' }, `
    <div class="goto">
      <button data-z="queen" title="Find the queen [Q]">${icon('crown')}Queen</button>
      <button data-z="home" title="Go to the nest entrance [H]">Entrance</button>
      <button data-z="all" title="See the whole nest [0]">Whole nest</button>
    </div>
    <div class="closer">
      <button data-z="in" aria-label="Zoom in" title="Zoom in [+]">${kitIcon('zoom_in_button', '+')}</button>
      <button data-z="out" aria-label="Zoom out" title="Zoom out [-]">${kitIcon('zoom_out_button', '−')}</button>
    </div>`);
  ui.appendChild(el);
  el.querySelectorAll<HTMLButtonElement>('[data-z]').forEach((b) => (b.onclick = go[b.dataset.z as Place]));
  return el;
}
