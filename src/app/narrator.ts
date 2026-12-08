import { lineKey } from '../narration/lines';

// The narrator: plays pre-recorded lines and always shows them as a caption
// (an aria-live speech bubble), so the sim also works with the sound off.
// Ported from the Spelling Tool's coach.js queue: one audio element, a
// generation counter to cancel, stale reactions dropped, a cooldown so a
// wiggled ant does not start a stream of talk.

const clipUrls = import.meta.glob('../narration/clips/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const CLIPS = new Map<string, string>();
for (const [path, url] of Object.entries(clipUrls)) CLIPS.set(path.slice(path.lastIndexOf('/') + 1, -4), url);

export type Priority = 'story' | 'reaction' | 'ui';

interface Item {
  text: string;
  priority: Priority;
  at: number;
  resolve: () => void;
}

const MUTE_KEY = 'antNarrationMuted';

export class Narrator {
  readonly el: HTMLElement;
  private textEl: HTMLElement;
  private audio = new Audio();
  private queue: Item[] = [];
  private playing: Item | null = null;
  private gen = 0;
  private lastReaction = 0;
  private hideTimer = 0;
  muted: boolean;
  /** Called when the mute state changes (for the toolbar button). */
  onMute: (muted: boolean) => void = () => {};

  constructor(root: HTMLElement, defaultOn: boolean) {
    const saved = localStorage.getItem(MUTE_KEY);
    this.muted = saved === null ? !defaultOn : saved === '1';
    this.el = document.createElement('div');
    this.el.id = 'narrator';
    this.el.className = 'panel';
    this.el.setAttribute('aria-live', 'polite');
    this.el.innerHTML = '<span class="who" aria-hidden="true">📖</span><span class="text"></span><button class="replay" title="Hear it again" aria-label="Hear it again">↻</button>';
    this.textEl = this.el.querySelector('.text')!;
    this.el.querySelector<HTMLButtonElement>('.replay')!.onclick = () => this.replay();
    root.appendChild(this.el);
    this.audio.preload = 'auto';
  }

  /** Whether a recording exists for this line. */
  has(text: string): boolean {
    return CLIPS.has(lineKey(text));
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    if (m) this.audio.pause();
    this.onMute(m);
  }

  /**
   * Say a line. Story lines queue up; a reaction (leading an ant) interrupts
   * the story, waits out a short cooldown, and is dropped if it is stale.
   * Resolves when the line has been read (or skipped).
   */
  say(text: string, priority: Priority = 'story'): Promise<void> {
    return new Promise((resolve) => {
      const now = performance.now();
      if (priority === 'reaction') {
        if (now - this.lastReaction < 4000 && this.playing?.priority === 'reaction') {
          resolve();
          return;
        }
        // A reaction goes in front of any story lines.
        const firstStory = this.queue.findIndex((q) => q.priority !== 'reaction');
        const item = { text, priority, at: now, resolve };
        if (firstStory < 0) this.queue.push(item);
        else this.queue.splice(firstStory, 0, item);
        if (this.playing && this.playing.priority !== 'reaction') this.interruptCurrent();
      } else if (priority === 'ui') {
        this.clear();
        this.queue.push({ text, priority, at: now, resolve });
      } else {
        this.queue.push({ text, priority, at: now, resolve });
      }
      this.pump();
    });
  }

  /** Stop everything and forget the queue. */
  clear(): void {
    this.gen++;
    for (const q of this.queue) q.resolve();
    this.queue = [];
    this.playing?.resolve();
    this.playing = null;
    this.audio.pause();
    clearTimeout(this.hideTimer);
    this.el.classList.remove('show');
  }

  private interruptCurrent(): void {
    const cur = this.playing;
    if (!cur) return;
    this.gen++;
    this.audio.pause();
    this.playing = null;
    // A story line that was cut off is read again after the reaction.
    if (cur.priority === 'story') {
      const at = this.queue.findIndex((q) => q.priority !== 'reaction');
      this.queue.splice(at < 0 ? this.queue.length : at, 0, cur);
    } else cur.resolve();
  }

  private replay(): void {
    const t = this.textEl.textContent;
    if (t) void this.say(t, 'ui');
  }

  private pump(): void {
    if (this.playing) return;
    const now = performance.now();
    // Stale reactions describe where the ant was, not where she is: skip them.
    while (this.queue.length && this.queue[0].priority === 'reaction' && now - this.queue[0].at > 1500 + (this.queue.length > 1 ? 0 : 1500)) this.queue.shift()!.resolve();
    const item = this.queue.shift();
    if (!item) return;
    this.playing = item;
    if (item.priority === 'reaction') this.lastReaction = now;
    const gen = ++this.gen;
    this.show(item.text);
    const done = () => {
      if (gen !== this.gen) return;
      this.playing = null;
      item.resolve();
      this.hideLater();
      setTimeout(() => this.pump(), 250);
    };
    const url = CLIPS.get(lineKey(item.text));
    if (url && !this.muted) {
      this.audio.src = url;
      this.audio.onended = done;
      this.audio.onerror = () => setTimeout(done, readTime(item.text));
      this.audio.play().catch(() => setTimeout(done, readTime(item.text)));
    } else {
      setTimeout(done, readTime(item.text));
    }
  }

  private show(text: string): void {
    clearTimeout(this.hideTimer);
    this.textEl.textContent = text;
    this.el.classList.add('show');
  }

  private hideLater(): void {
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (!this.playing && !this.queue.length) this.el.classList.remove('show');
    }, 4000);
  }

  get busy(): boolean {
    return !!this.playing || this.queue.length > 0;
  }
}

/** How long a caption stays up when there is no sound: time to read it. */
function readTime(text: string): number {
  return Math.max(3000, 70 * text.length);
}

export function clipCount(): number {
  return CLIPS.size;
}
