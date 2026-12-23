import type { SimEvent, SimState } from '../sim/types';
import { esc, h } from './dom';

// Messages: small papers along the bottom that close by themselves.

type Kind = SimEvent['kind'];

export class Toasts {
  readonly el = h('div', { id: 'toasts', 'aria-live': 'polite' });
  /** The diary being followed, and the newest event in it that was looked at. */
  private diary: SimEvent[] | null = null;
  private last: SimEvent | undefined;

  constructor(ui: HTMLElement) {
    ui.appendChild(this.el);
  }

  say(text: string, kind: Kind, ms?: number): void {
    this.add(esc(text), kind, ms);
  }

  /** Something that happened in the colony: the message says on which day. */
  event(e: SimEvent): void {
    this.add(`<b>Day ${e.day}:</b> ${esc(e.text)}`, e.kind);
  }

  clear(): void {
    this.el.replaceChildren();
  }

  /** Follow this colony's diary from here on: what is already in it is old news. */
  follow(s: SimState): void {
    this.diary = s.events;
    this.last = s.events[s.events.length - 1];
  }

  /** Show what happened since the last look. */
  update(s: SimState, skip: (e: SimEvent) => boolean): void {
    // Another colony, or a jump to another day.
    if (this.diary !== s.events) { this.follow(s); return; }
    // The diary drops its oldest pages, so the place in it is found by the event itself.
    const from = this.last ? s.events.lastIndexOf(this.last) + 1 : 0;
    for (const e of s.events.slice(from)) if (!skip(e)) this.event(e);
    this.last = s.events[s.events.length - 1];
  }

  private add(html: string, kind: Kind, ms = kind === 'info' ? 6500 : 12000): void {
    const t = h('div', { class: `toast panel ${kind}` }, `<span>${html}</span><button class="x" aria-label="Close" title="Close">✕</button>`);
    this.el.appendChild(t);
    while (this.el.children.length > 3) this.el.firstElementChild!.remove();
    holdOnHover(t, ms);
  }
}

/** Remove a message after `ms` on screen, but never while the mouse rests on it, so slow readers can finish. */
function holdOnHover(t: HTMLElement, ms: number): void {
  let left = ms;
  let hover = false;
  t.onpointerenter = () => (hover = true);
  t.onpointerleave = () => (hover = false);
  t.querySelector<HTMLButtonElement>('.x')!.onclick = () => t.remove();
  const iv = window.setInterval(() => {
    // (With no room for messages they wait, see layout.ts.)
    if (!hover && t.checkVisibility({ visibilityProperty: true })) left -= 250;
    if (left <= 0) t.remove();
    if (!t.isConnected) clearInterval(iv);
  }, 250);
}
