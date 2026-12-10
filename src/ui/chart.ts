import { DAYS_PER_YEAR } from '../sim/constants';
import { indoorDoy, sp } from '../sim/species';
import type { DayStat, SimState } from '../sim/types';

// The colony chart, built for data work in grades 2-5: one view at a time with
// a titled axis, a line per life stage with its own marker shape (so the lines
// can be told apart without colour), the resting season shaded, and a table
// the class can download.

export type ChartView = 'ants' | 'food' | 'depth';
export type Series = 'workers' | 'eggs' | 'larvae' | 'pupae';

interface Line {
  key: string;
  name: string;
  col: string;
  mark: 'circle' | 'square' | 'triangle' | 'diamond';
  get: (p: DayStat) => number | undefined;
}

// Dark enough to read on the cream chart (all at least 4.5:1).
export const ANT_LINES: (Line & { key: Series })[] = [
  { key: 'workers', name: 'Workers', col: '#b03a12', mark: 'circle', get: (p) => p.workers },
  { key: 'eggs', name: 'Eggs', col: '#5b3f8c', mark: 'square', get: (p) => p.eggs },
  { key: 'larvae', name: 'Larvae', col: '#2c6b2f', mark: 'triangle', get: (p) => p.larvae },
  { key: 'pupae', name: 'Pupae', col: '#1d5a94', mark: 'diamond', get: (p) => p.pupae },
];

export function viewLines(s: SimState, view: ChartView, show: Set<Series>): Line[] {
  if (view === 'food') return [{ key: 'food', name: sp(s).food.storeName, col: '#7a4e10', mark: 'circle', get: (p) => p.seeds }];
  if (view === 'depth') return [{ key: 'depth', name: 'Nest depth', col: '#3d3d3d', mark: 'circle', get: (p) => p.depth / 10 }];
  return ANT_LINES.filter((l) => show.has(l.key));
}

export function axisTitle(s: SimState, view: ChartView): string {
  if (view === 'food') return `${sp(s).food.storeName} (loads)`;
  if (view === 'depth') return 'Depth (cm)';
  return 'Number of ants';
}

/** Is the colony resting (winter for most ants, summer for winter ants) on this day of the colony? */
export function restingOn(s: SimState, day: number): boolean {
  const pr = sp(s);
  if (s.world.farm && indoorDoy(pr) >= 0) return false;
  return pr.season.dormant((s.startDoy + day) % DAYS_PER_YEAR);
}

export function restName(s: SimState): string {
  return sp(s).id === 'winter' ? 'Summer rest' : 'Winter rest';
}

const FONT = '"AntDigits", "Pixelify Sans", monospace';

/** Draw the chart. Returns false if there is not enough data yet. */
export function drawChart(c: HTMLCanvasElement, s: SimState, view: ChartView, show: Set<Series>): boolean {
  const g = c.getContext('2d')!;
  const W = c.width, H = c.height;
  const L = 86, R = 20, T = 20, B = 60;
  g.fillStyle = '#fffbef';
  g.fillRect(0, 0, W, H);
  const hs = s.history;
  g.fillStyle = '#4a3020';
  g.font = `18px ${FONT}`;
  if (hs.length < 2) {
    g.fillText('Come back after a few days to see the chart.', 40, 60);
    return false;
  }
  const lines = viewLines(s, view, show);
  const d0 = hs[0].day, d1 = hs[hs.length - 1].day;
  const X = (d: number) => L + ((W - L - R) * (d - d0)) / Math.max(1, d1 - d0);
  let max = 10;
  for (const p of hs) for (const l of lines) max = Math.max(max, l.get(p) ?? 0);
  const step = niceStep(max / 5);
  max = Math.ceil(max / step) * step;
  const Y = (v: number) => H - B - ((H - B - T) * v) / max;

  // Resting season bands.
  g.fillStyle = 'rgba(120, 150, 200, 0.18)';
  let start = -1;
  for (let d = d0; d <= d1 + 1; d++) {
    const r = d <= d1 && restingOn(s, d);
    if (r && start < 0) start = d;
    if (!r && start >= 0) {
      g.fillRect(X(start), T, Math.max(2, X(d) - X(start)), H - B - T);
      start = -1;
    }
  }

  // Grid and y axis numbers.
  g.strokeStyle = '#e0d2b2';
  g.lineWidth = 1;
  g.font = `15px ${FONT}`;
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  for (let v = 0; v <= max + 1e-9; v += step) {
    const y = Math.round(Y(v)) + 0.5;
    g.beginPath();
    g.moveTo(L, y);
    g.lineTo(W - R, y);
    g.stroke();
    g.fillStyle = '#4a3020';
    g.fillText(Math.round(v).toLocaleString(), L - 8, y);
  }
  // X axis numbers: about 6 labels, kept inside the chart.
  g.textBaseline = 'top';
  const span = Math.max(1, d1 - d0);
  const xstep = Math.max(1, niceStep(span / 6)); // whole days only
  for (let d = Math.ceil(d0 / xstep) * xstep; d <= d1; d += xstep) {
    const x = X(d);
    g.textAlign = x > W - R - 30 ? 'right' : x < L + 30 ? 'left' : 'center';
    g.fillText(String(d), x, H - B + 8);
  }
  // Axis titles.
  g.font = `16px ${FONT}`;
  g.textAlign = 'center';
  g.fillText(s.flags.startedBig ? 'Days since you started watching' : 'Day of the colony', L + (W - L - R) / 2, H - 24);
  g.save();
  g.translate(18, T + (H - B - T) / 2);
  g.rotate(-Math.PI / 2);
  g.textBaseline = 'middle';
  g.fillText(axisTitle(s, view), 0, 0);
  g.restore();
  g.strokeStyle = '#4a3020';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(L, T);
  g.lineTo(L, H - B);
  g.lineTo(W - R, H - B);
  g.stroke();

  // Lines with markers (a marker every few days so they do not pile up).
  const every = Math.max(1, Math.round(hs.length / 24));
  for (const l of lines) {
    g.strokeStyle = l.col;
    g.fillStyle = l.col;
    g.lineWidth = 3;
    g.beginPath();
    let on = false;
    for (const p of hs) {
      const v = l.get(p);
      if (v === undefined) { on = false; continue; }
      if (on) g.lineTo(X(p.day), Y(v));
      else g.moveTo(X(p.day), Y(v));
      on = true;
    }
    g.stroke();
    hs.forEach((p, i) => {
      const v = l.get(p);
      if (v === undefined || (i % every && i !== hs.length - 1)) return;
      marker(g, l.mark, X(p.day), Y(v), 5);
    });
  }
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  return true;
}

export function marker(g: CanvasRenderingContext2D, m: Line['mark'], x: number, y: number, r: number): void {
  g.beginPath();
  if (m === 'circle') g.arc(x, y, r, 0, Math.PI * 2);
  else if (m === 'square') g.rect(x - r, y - r, 2 * r, 2 * r);
  else if (m === 'triangle') { g.moveTo(x, y - r * 1.2); g.lineTo(x + r * 1.1, y + r * 0.8); g.lineTo(x - r * 1.1, y + r * 0.8); g.closePath(); }
  else { g.moveTo(x, y - r * 1.3); g.lineTo(x + r * 1.1, y); g.lineTo(x, y + r * 1.3); g.lineTo(x - r * 1.1, y); g.closePath(); }
  g.fill();
}

/** A small picture of a marker, for the legend. */
export function markerIcon(m: Line['mark'], col: string): string {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = col;
  marker(g, m, 8, 8, 5.5);
  return c.toDataURL();
}

function niceStep(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, x))));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** The colony's daily numbers as a table (CSV) for a spreadsheet. */
export function chartCSV(s: SimState): string {
  const food = sp(s).food.storeName.toLowerCase().replace(/\s+/g, '_');
  const rows = [`day,day_of_year,resting,workers,eggs,larvae,pupae,all_brood,${food},nest_depth_cm`];
  for (const p of s.history) {
    const v = (x: number | undefined) => (x === undefined ? '' : String(Math.round(x)));
    rows.push([p.day, (s.startDoy + p.day) % DAYS_PER_YEAR, restingOn(s, p.day) ? 'yes' : 'no', v(p.workers), v(p.eggs), v(p.larvae), v(p.pupae), v(p.brood), v(p.seeds), (p.depth / 10).toFixed(1)].join(','));
  }
  return rows.join('\n') + '\n';
}
