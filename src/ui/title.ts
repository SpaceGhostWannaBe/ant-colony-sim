import { remembered, setPref } from '../app/prefs';
import { settings } from '../app/settings';
import { colonyName, countSlots, deleteSlot, downloadColony, listSlots, loadSlot, MAX_SLOTS, readColonyFile, worthKeeping, type Saved } from '../app/save';
import { UI_LINES } from '../narration/lines';
import { antIconURL, sizeIconURL } from '../render/sprites';
import { bigWorkers, type Habitat } from '../sim/sim';
import { SPECIES, SPECIES_LIST, type SpeciesId } from '../sim/species';
import { Caste } from '../sim/types';
import { STING_NOTE } from './content';
import { ask, closeDialog, dialog, dialogNote } from './dialog';
import { esc, h } from './dom';
import { homeURL, icon } from './icons';

// The start screen. Two pages, each with one green button that is the way on:
//   home     continue the last colony, or start a new one
//   create   1 pick your ants, 2 pick their home, 3 pick how to begin, Start

export type StartKind = 'story' | 'big' | 'new';

export interface TitleHost {
  version: string;
  /** Put a new colony on screen; the colony in use moves to "Saved colonies". */
  create(kind: StartKind, species: SpeciesId, habitat: Habitat): Promise<void>;
  /** Carry on with the last colony. */
  resume(saved: Saved): void;
  /** Open a colony from the saved list or a file; the colony in use moves to "Saved colonies". */
  openColony(saved: Saved): Promise<void>;
  /** Read a line aloud. False while the sound is off: then nothing is said. */
  say(text: string): boolean;
  help(): void;
  teacher(): void;
  exit(): void;
}

const HOMES: { id: Habitat; name: string; text: string; line: string }[] = [
  { id: 'wild', name: 'Outdoors', text: 'Real ground. The nest can grow as big and deep as it likes.', line: UI_LINES.wild },
  { id: 'farm', name: 'Ant farm', text: 'A glass farm on a desk. The colony grows until the farm is full.', line: UI_LINES.farm },
];
const BEGINNINGS: { id: StartKind; name: string; line: string }[] = [
  { id: 'story', name: 'Watch a colony grow', line: UI_LINES.story },
  { id: 'big', name: 'Visit a big colony', line: UI_LINES.big },
  { id: 'new', name: 'New queen, no story', line: UI_LINES.newQueen },
];

const START = '▶ Start';

/** "today, 12:15 PM" or "Dec 14, 12:15 PM". */
function when(t: number): string {
  const d = new Date(t);
  const day = d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export class TitleScreen {
  readonly el = h('div', { id: 'title' });
  private saved: Saved | null = null;
  private sayTimer = 0;

  constructor(private root: HTMLElement, private host: TitleHost) {}

  get open(): boolean {
    return this.el.isConnected;
  }

  show(saved: Saved | null): void {
    this.saved = saved;
    this.root.appendChild(this.el);
    void this.home();
  }

  close(): void {
    this.el.remove();
    this.saved = null; // a whole colony: let it go
  }

  /** Teacher settings changed: the K-2 look applies straight away. */
  refresh(): void {
    this.el.classList.toggle('k2', settings().k2);
  }

  private page(cls: string, html: string): void {
    this.el.innerHTML = `<div class="card panel ${cls}">${html}</div>`;
    this.refresh();
  }

  private on(sel: string, fn: () => void): HTMLButtonElement {
    const b = this.el.querySelector<HTMLButtonElement>(sel)!;
    b.onclick = fn;
    return b;
  }

  /** Read a label aloud when it is pointed at or reached with the keyboard (for children who cannot read yet). */
  private speak(el: HTMLElement, text: string): void {
    let t = 0;
    const read = () => {
      const said = this.el.querySelector<HTMLElement>('[data-c=said]');
      if (!el.isConnected || !said || !this.host.say(text)) return;
      // Everything that is said is also written.
      said.innerHTML = `${icon('sound')}<span>${esc(text)}</span>`;
      said.classList.add('now');
      clearTimeout(this.sayTimer);
      this.sayTimer = window.setTimeout(() => said.classList.remove('now'), 9000);
    };
    const go = () => { clearTimeout(t); t = window.setTimeout(read, 350); };
    el.addEventListener('pointerenter', go);
    el.addEventListener('focusin', (e) => { if ((e.target as HTMLElement).matches(':focus-visible')) go(); });
    el.addEventListener('pointerleave', () => clearTimeout(t));
  }

  // --- Home -------------------------------------------------------------------

  private async home(): Promise<void> {
    const saved = this.saved;
    const count = await countSlots();
    if (!this.open) return;
    // Made for a mouse and keyboard: say so on phones and tablets.
    const small = Math.min(screen.width, screen.height) < 600 || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
    this.page('home', `
      <h1>ANT COLONY</h1>
      <p class="sub">Watch an ant colony dig, grow and live, one ant at a time.</p>
      ${saved ? `<button class="go big" data-c="continue"><img class="ant" alt="" src="${antIconURL(saved.state.species, Caste.Queen)}">
        <span><b>Continue my colony</b><small>${esc(colonyName(saved.state))} · saved ${when(saved.savedAt)}</small></span></button>` : ''}
      <button class="big ${saved ? '' : 'go'}" data-c="create"><span><b>Start a new colony</b><small>Pick your ants and where they live</small></span></button>
      <div class="btns">
        <button data-c="slots"></button>
        <button data-c="help">Help</button>
        <button data-c="teacher">For teachers</button>
        <button data-c="exit" class="exit">✕ Exit</button>
      </div>
      <p class="said" data-c="said"></p>
      ${small ? '<p class="warnbox">This simulation is made for desktop and laptop computers with a mouse and keyboard.</p>' : ''}
      <p class="foot">Based on research on real ants · Version ${esc(this.host.version)}</p>`);
    this.showCount(count);
    const create = this.on('[data-c=create]', () => this.create());
    this.speak(create, UI_LINES.create);
    this.on('[data-c=slots]', () => void this.savedColonies());
    this.on('[data-c=help]', this.host.help);
    this.on('[data-c=teacher]', this.host.teacher);
    this.on('[data-c=exit]', this.host.exit);
    if (saved) {
      const b = this.on('[data-c=continue]', () => this.host.resume(saved));
      this.speak(b, UI_LINES.continue);
      b.focus({ preventScroll: true });
    } else create.focus({ preventScroll: true });
  }

  private showCount(n: number): void {
    this.el.querySelector('[data-c=slots]')!.innerHTML = `${icon('folder')}Saved colonies${n ? ` (${n})` : ''}`;
  }

  // --- Start a new colony -----------------------------------------------------

  private create(): void {
    const species = remembered('antSpecies', SPECIES_LIST);
    const habitat = remembered('antHabitat', HOMES.map((o) => o.id));
    const kind = remembered('antBeginning', BEGINNINGS.map((o) => o.id));
    const pick = (name: string, value: string, on: boolean, html: string) =>
      `<label class="pick"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''}>${html}</label>`;
    const step = (n: number, title: string, cls: string, cards: string, after = '') =>
      `<fieldset class="step"><legend><span class="n" aria-hidden="true">${n}</span>${title}</legend><div class="picks ${cls}">${cards}</div>${after}</fieldset>`;
    this.page('create', `<form>
      <header><button type="button" data-c="back">‹ Back</button><h2>Start a new colony</h2><p class="said" data-c="said"></p></header>
      <div class="body">
      ${step(1, 'Pick your ants', 'four', SPECIES_LIST.map((id) => pick('species', id, id === species,
        `<img class="ant" alt="" src="${sizeIconURL(id)}"><b>${esc(SPECIES[id].common)}</b>`)).join(''),
        '<p class="about" data-c="about"></p>')}
      ${step(2, 'Pick their home', 'two', HOMES.map((o) => pick('habitat', o.id, o.id === habitat,
        `<img class="place" alt="" src="${homeURL(o.id)}"><span><b>${o.name}</b><small>${o.text}</small></span>`)).join(''))}
      ${step(3, 'Pick how to begin', 'three', BEGINNINGS.map((o) => pick('kind', o.id, o.id === kind,
        `<span class="ants" data-pic="${o.id}"></span><b>${o.name}</b><small data-text="${o.id}"></small>`)).join(''))}
      </div>
      <footer><p data-c="summary" role="status"></p><button type="submit" class="go" data-c="start">${START}</button></footer>
    </form>`);
    const form = this.el.querySelector('form')!;
    const chosen = () => Object.fromEntries(new FormData(form)) as { species: SpeciesId; habitat: Habitat; kind: StartKind };
    // The simple K-2 screen leaves out the third beginning, so it cannot stay picked there.
    if (settings().k2 && chosen().kind === 'new') form.querySelector<HTMLInputElement>('[value=story]')!.checked = true;
    const set = (sel: string, html: string) => { this.el.querySelector(sel)!.innerHTML = html; };
    const update = () => {
      const c = chosen();
      const s = SPECIES[c.species];
      const pic = (caste: Caste) => `<img class="ant" alt="" src="${antIconURL(c.species, caste)}">`;
      set('[data-c=about]', `<span>${esc(s.tagline)} <i>${esc(s.scientific)}</i>, about ${s.len.minor} mm long.</span><span class="sting">${icon('warn')}${esc(STING_NOTE[c.species])}</span>`);
      set('[data-pic=story]', icon('book') + pic(Caste.Queen));
      set('[data-pic=big]', pic(Caste.Minor).repeat(3));
      set('[data-pic=new]', pic(Caste.Queen));
      set('[data-text=story]', 'A story that starts with one queen');
      set('[data-text=big]', `${c.habitat === 'farm' ? 'A full farm' : `${s.big.years} years old`}, about ${bigWorkers(s, c.habitat).toLocaleString()} workers`);
      set('[data-text=new]', 'One queen, and you set the speed');
      set('[data-c=summary]', `<b>${esc(s.common)} · ${HOMES.find((o) => o.id === c.habitat)!.name} · ${BEGINNINGS.find((o) => o.id === c.kind)!.name}</b>${this.saved && worthKeeping(this.saved.state) ? '<small>Your other colony is kept in Saved colonies.</small>' : ''}`);
    };
    form.onchange = () => {
      const c = chosen();
      setPref('antSpecies', c.species);
      setPref('antHabitat', c.habitat);
      setPref('antBeginning', c.kind);
      update();
    };
    update();
    form.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((r) => {
      const line = r.name === 'species' ? UI_LINES.species[r.value as SpeciesId] : [...HOMES, ...BEGINNINGS].find((o) => o.id === r.value)!.line;
      this.speak(r.closest('label')!, line);
    });
    this.on('[data-c=back]', () => void this.home());
    const start = this.el.querySelector<HTMLButtonElement>('[data-c=start]')!;
    this.speak(start, UI_LINES.start);
    form.onsubmit = (e) => {
      e.preventDefault();
      const c = chosen();
      start.disabled = true;
      start.textContent = 'Digging the nest…';
      // Let the button change before the nest is built, which can take a moment.
      requestAnimationFrame(() => setTimeout(async () => {
        await this.host.create(c.kind, c.species, c.habitat);
        // Still here: the class chose to go back.
        start.disabled = false;
        start.textContent = START;
      }, 0));
    };
    form.querySelector<HTMLInputElement>('input[name=species]:checked')!.focus({ preventScroll: true });
  }

  // --- Saved colonies ---------------------------------------------------------

  /** Every colony on this computer, and colony files. */
  private async savedColonies(): Promise<void> {
    const slots = await listSlots();
    if (!this.open) return;
    const row = (name: string, savedAt: number, buttons: string) =>
      `<li><span><b>${esc(name)}</b><small>saved ${when(savedAt)}</small></span><span class="btns">${buttons}</span></li>`;
    const list = [
      ...(this.saved ? [row(colonyName(this.saved.state), this.saved.savedAt, '<button class="go" data-now="open">Continue</button><button data-now="file">Save to a file</button>')] : []),
      ...slots.map((sl) => row(sl.name, sl.savedAt, `<button data-open="${esc(sl.key)}">Open</button><button data-file="${esc(sl.key)}">Save to a file</button><button data-del="${esc(sl.key)}">Delete</button>`)),
    ];
    const box = dialog('Saved colonies', `
      ${list.length ? `<ul class="slots">${list.join('')}</ul>` : '<p>No colonies yet. Start a new colony and it saves itself here.</p>'}
      <p class="small">Starting a new colony keeps the old one here, up to ${MAX_SLOTS} on this computer. To keep one for good, or to move it to another computer, save it to a file.</p>
      <div class="btns"><button data-c="open">${icon('file')}Open a colony file</button></div>
      <input type="file" accept=".json,.colony,.gz,application/json" hidden>`);
    const each = (attr: string, fn: (key: string, b: HTMLButtonElement) => void) =>
      box.querySelectorAll<HTMLButtonElement>(`[data-${attr}]`).forEach((b) => (b.onclick = () => fn(b.dataset[attr]!, b)));
    each('now', (what) => {
      if (what === 'file') { void downloadColony(this.saved!.state); return; }
      closeDialog();
      this.host.resume(this.saved!);
    });
    each('open', async (key, b) => {
      b.disabled = true; // a second click must not open it twice
      const v = await loadSlot(key);
      if (!this.open || !box.isConnected) return;
      if (!v) { dialogNote('That colony could not be opened. It is damaged, or it was saved by a newer version of Ant Colony.'); return; }
      closeDialog();
      await this.host.openColony(v);
    });
    each('file', async (key) => {
      const v = await loadSlot(key);
      if (v) void downloadColony(v.state);
    });
    each('del', async (key, b) => {
      const li = b.closest('li')!;
      if (!(await ask('Delete this colony?', `${li.querySelector('b')!.textContent} will be gone for good.`, 'Delete it', 'Keep it'))) return;
      await deleteSlot(key);
      li.remove();
      this.showCount(await countSlots());
    });
    const file = box.querySelector<HTMLInputElement>('input[type=file]')!;
    box.querySelector<HTMLButtonElement>('[data-c=open]')!.onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      const r = await readColonyFile(f);
      if (!this.open || !box.isConnected) return;
      if (r === 'newer') { dialogNote('This colony was saved by a newer version of Ant Colony. Ask your teacher for the newest version.'); return; }
      if (!r) { dialogNote('That file is not an Ant Colony file. Colony files end in .json.'); return; }
      closeDialog();
      await this.host.openColony(r);
    };
  }
}
