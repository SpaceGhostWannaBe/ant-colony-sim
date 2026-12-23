// Keeps every on-screen control visible and uncovered, at any window size,
// browser zoom, mode or mix of open panels.
//
// The panels are placed in a fixed order, each one avoiding the ones before it:
//   1. the clock panel (top right) and the zoom buttons (bottom right)
//   2. the toolbar (top left); buttons that do not fit go into a "More" menu
//   3. the Try it panel (under the toolbar)
//   4. the narrator caption (top, between the side panels)
//   5. the story bar and the toasts (bottom, between the side panels)
//   6. the ant/room card (bottom left)
// When there is not enough room, panels give up things that are not controls
// first (the chart line, the numbers), then fold (Try it) or scroll inside
// themselves. Nothing is ever placed on top of a button.

import { uiScale } from './dom';

export interface LayoutEls {
  toolbar: HTMLElement;
  hud: HTMLElement;
  zoom: HTMLElement;
  tools: HTMLElement;
  info: HTMLElement;
  narrator: HTMLElement;
  storybar: HTMLElement;
  toasts: HTMLElement;
  /** Fold the Try it panel for lack of room (or unfold it when room comes back). */
  autoFoldTools(on: boolean, final?: boolean): void;
}

const GAP = 10;
/** The canvas draws a depth ruler this wide down the left edge; panels start to its right. */
const RULER = 66;
/** Narrow captions are hard to read: below this the Try it panel folds to make room. */
const MIN_CAPTION = 320;
/** Narrow story bars wrap onto many lines: below this the bar moves under the card. */
const MIN_BAR = 300;

/**
 * On very large monitors the whole interface is drawn bigger (--big in styles.css),
 * so one of its pixels covers more than one screen pixel. Everything here is worked
 * out in the interface's own pixels: `scale` turns measured boxes into those.
 */
let scale = 1;
function box(el: Element): { left: number; right: number; top: number; bottom: number; width: number; height: number } {
  const r = el.getBoundingClientRect();
  return { left: r.left * scale, right: r.right * scale, top: r.top * scale, bottom: r.bottom * scale, width: r.width * scale, height: r.height * scale };
}

function shown(el: HTMLElement): boolean {
  if (el.hidden || el.style.visibility === 'hidden') return false;
  const cs = getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}

/**
 * Toolbar overflow: buttons are moved into the More menu, least important first,
 * until the row fits in `maxW`. Menu, Exit and More itself always stay on the row.
 */
const DROP_ORDER = ['full', 'help', 'trails', 'labels', 'voice', 'notebook'];

export function fitToolbar(toolbar: HTMLElement, maxW: number): void {
  const row = toolbar;
  const menu = toolbar.querySelector<HTMLElement>('.moremenu')!;
  const more = toolbar.querySelector<HTMLButtonElement>('[data-t=more]')!;
  const focused = document.activeElement as HTMLElement;
  // Put everything back on the row, in its original order, before measuring.
  const items = [...toolbar.querySelectorAll<HTMLElement>('[data-t]')].filter((b) => !b.classList.contains('pin'));
  items.sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order));
  for (const b of items) row.insertBefore(b, more);
  more.hidden = false;
  row.style.maxWidth = `${Math.max(0, maxW)}px`;
  // The row does not wrap, so the last button on it shows whether everything fits.
  const fits = () => {
    const left = box(row).left;
    let r = left;
    for (const c of row.children) {
      if (c === menu || (c as HTMLElement).hidden || getComputedStyle(c).display === 'none') continue;
      r = Math.max(r, box(c).right);
    }
    return r - left <= maxW + 0.5;
  };
  const moved: HTMLElement[] = [];
  for (const k of DROP_ORDER) {
    if (fits()) break;
    const b = items.find((x) => x.dataset.t === k);
    if (!b || getComputedStyle(b).display === 'none') continue;
    moved.push(b);
    menu.appendChild(b);
  }
  // Anything left over (a new button not in the list) goes too, from the end.
  for (let i = items.length - 1; i >= 0 && !fits(); i--) {
    if (items[i].parentElement === row && getComputedStyle(items[i]).display !== 'none') { moved.push(items[i]); menu.appendChild(items[i]); }
  }
  // Keep the menu in toolbar order.
  moved.sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order)).forEach((b) => menu.appendChild(b));
  const visibleInMenu = moved.some((b) => getComputedStyle(b).display !== 'none');
  more.hidden = !visibleInMenu;
  if (!visibleInMenu) closeMore(toolbar);
  // Moving a button takes the keyboard away from it.
  if (toolbar.contains(focused) && document.activeElement !== focused) (focused.checkVisibility() ? focused : more).focus({ preventScroll: true });
}

export function closeMore(toolbar: HTMLElement): void {
  const menu = toolbar.querySelector<HTMLElement>('.moremenu');
  const more = toolbar.querySelector<HTMLElement>('[data-t=more]');
  if (menu) menu.hidden = true;
  more?.setAttribute('aria-expanded', 'false');
}

export function arrange(e: LayoutEls): void {
  const screen = e.toolbar.parentElement!;
  const big = uiScale();
  const W = window.innerWidth / big;
  const H = window.innerHeight / big;
  scale = W / (screen.getBoundingClientRect().width || W);
  const LEFT = RULER / big;
  const edge = W <= 1400 || H <= 800 ? 10 : 14;

  // 1. Clock panel and zoom buttons share the right edge.
  const hud = e.hud;
  hud.classList.remove('squeeze1', 'squeeze2', 'scroll');
  hud.style.maxHeight = '';
  e.zoom.classList.remove('row');
  let hr = box(hud);
  let zr = box(e.zoom);
  const hudFits = () => hr.bottom <= zr.top - GAP;
  if (!hudFits()) { e.zoom.classList.add('row'); zr = box(e.zoom); }
  if (!hudFits()) { hud.classList.add('squeeze1'); hr = box(hud); }
  if (!hudFits()) { hud.classList.add('squeeze2'); hr = box(hud); }
  if (!hudFits()) {
    hud.classList.add('scroll');
    hud.style.maxHeight = `${Math.max(120, zr.top - GAP - hr.top)}px`;
    hr = box(hud);
  }

  // 2. Toolbar: one row, from the depth ruler to the clock panel.
  fitToolbar(e.toolbar, hr.left - GAP - LEFT);
  const tr = box(e.toolbar);
  const belowBar = tr.bottom + GAP;

  // 3. Try it panel under the toolbar.
  const tools = e.tools;
  const toolsOn = shown(tools);
  let autoFold = false;
  const placeTools = () => {
    e.autoFoldTools(autoFold, false);
    tools.style.top = `${belowBar}px`;
    tools.style.maxHeight = `${Math.max(60, H - edge - belowBar)}px`;
    return box(tools);
  };
  let lr = toolsOn ? placeTools() : null;
  // In a very small window (or at 200% browser zoom) it must not cover the zoom buttons.
  if (lr && lr.bottom > zr.top - GAP && lr.right > zr.left - GAP) { autoFold = true; lr = placeTools(); }

  // 4. Narrator caption, between the left panels and the clock panel.
  const nar = e.narrator;
  let nr: ReturnType<typeof box> | null = null;
  const placeNarrator = () => {
    let top = belowBar;
    let left = lr ? lr.right + GAP : LEFT;
    const right = hr.left - GAP;
    if (right - left < MIN_CAPTION && lr) {
      // Too narrow beside Try it: fold it and sit the caption below its title.
      if (!autoFold) { autoFold = true; lr = placeTools(); }
      if (right - (lr.right + GAP) < MIN_CAPTION) { top = lr.bottom + GAP; left = LEFT; }
      else left = lr.right + GAP;
    }
    nar.style.top = `${top}px`;
    nar.style.left = `${(left + right) / 2}px`;
    nar.style.maxWidth = `${Math.max(160, right - left)}px`;
    nar.style.maxHeight = `${Math.max(80, H - edge - top)}px`;
    return box(nar);
  };
  if (shown(nar)) nr = placeNarrator();

  // 5. Story bar and toasts along the bottom; 6. the card in the bottom left.
  const info = e.info;
  const infoOn = shown(info);
  info.style.maxHeight = '';
  info.style.bottom = '';
  // The card stays clear of the clock panel, so that its close button can always be reached.
  info.style.maxWidth = `${Math.max(200, hr.left - GAP - LEFT)}px`;
  const infoW = infoOn ? box(info).width : 0;
  // The bottom strip ends at the zoom buttons, or at the clock panel if it reaches down here.
  let right = zr.left - GAP;
  const sbOn = shown(e.storybar);
  const sbH = sbOn ? box(e.storybar).height : 0;
  if (hr.bottom > H - edge - Math.max(sbH, 60) - GAP - 120) right = Math.min(right, hr.left - GAP);
  let left = infoOn ? LEFT + infoW + GAP : LEFT;
  let infoBottom = edge;
  if (infoOn && right - left < MIN_BAR) {
    // No room beside the card: the strip runs the full width and the card sits above it.
    left = LEFT;
    if (sbOn) infoBottom = edge + sbH + GAP;
  }
  if (infoOn && LEFT + infoW > zr.left) infoBottom = Math.max(infoBottom, H - zr.top + GAP);
  const span = Math.max(160, right - left);
  if (sbOn) {
    e.storybar.style.left = `${(left + right) / 2}px`;
    e.storybar.style.maxWidth = `${span}px`;
    e.storybar.style.bottom = `${edge}px`;
  }
  // Toasts always stay beside the card, even when that is narrow: they come and go, the card's buttons stay.
  // In a very narrow window there is no room beside it, so they wait (the Diary keeps every event).
  const tLeft = infoOn ? LEFT + infoW + GAP : LEFT;
  e.toasts.style.visibility = right - tLeft < 160 ? 'hidden' : '';
  e.toasts.style.left = `${(tLeft + right) / 2}px`;
  e.toasts.style.maxWidth = `${Math.max(160, right - tLeft)}px`;
  e.toasts.style.bottom = `${sbOn ? edge + box(e.storybar).height + GAP : edge + 4}px`;

  if (infoOn) {
    info.style.bottom = `${infoBottom}px`;
    const topLimit = () => {
      let t = lr ? lr.bottom + GAP : belowBar;
      if (nr && nr.left < LEFT + infoW) t = Math.max(t, nr.bottom + GAP);
      return t;
    };
    const natural = info.scrollHeight + 6;
    if (lr && !autoFold && H - infoBottom - topLimit() < Math.min(natural, 260)) {
      autoFold = true;
      lr = placeTools();
      if (nr) nr = placeNarrator();
    }
    info.style.maxHeight = `${Math.max(60, H - infoBottom - topLimit())}px`;
  }
  if (toolsOn) e.autoFoldTools(autoFold, true);
}

/** Run `arrange` whenever any of the panels changes size, at most once a frame. */
export function keepArranged(e: LayoutEls, enabled: () => boolean): () => void {
  let queued = false;
  const run = () => {
    queued = false;
    if (enabled()) arrange(e);
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  };
  const ro = new ResizeObserver(schedule);
  for (const el of [e.toolbar, e.hud, e.zoom, e.tools, e.info, e.narrator, e.storybar]) ro.observe(el);
  window.addEventListener('resize', schedule);
  return schedule;
}
