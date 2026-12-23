import { activeChallenges, isDone } from '../app/challenges';
import { colonyName, fileSafe, saveBlob } from '../app/save';
import { sp, SPECIES, SPECIES_NOTES, type SpeciesId } from '../sim/species';
import type { SimState } from '../sim/types';
import { ANT_LINES, chartCSV, drawChart, markerIcon, viewLines, type ChartView, type Series } from './chart';
import { factsFor, questionsFor, sourcesFor } from './content';
import { dialog, dialogNote } from './dialog';
import { capitalize, esc } from './dom';
import { icon } from './icons';

// The Notebook: everything to read about the colony in one place, on tabs.

export type Tab = 'facts' | 'chart' | 'diary' | 'goals';

const TABS: { id: Tab; name: string; k2: boolean }[] = [
  { id: 'facts', name: 'Ant facts', k2: true },
  { id: 'chart', name: 'Chart', k2: false },
  { id: 'diary', name: 'Diary', k2: false },
  { id: 'goals', name: 'Challenges', k2: true },
];

export interface NotebookHost {
  sim(): SimState;
  /** The simple K-2 screen leaves out the chart and the diary. */
  k2(): boolean;
  /** Are the "Try it" tools there? */
  tools(): boolean;
}

/** What each tab last showed, so coming back to it finds the same page. */
let factPage: number | 'questions' | 'sources' = 0;
let factSpecies: SpeciesId = 'harvester';
let chartView: ChartView = 'ants';
const chartShow = new Set<Series>(['workers', 'eggs', 'larvae', 'pupae']);
let lastTab: Tab = 'facts';

export function openNotebook(host: NotebookHost, tab: Tab = lastTab): void {
  const tabs = TABS.filter((t) => t.k2 || !host.k2());
  if (!tabs.some((t) => t.id === tab)) tab = 'facts';
  lastTab = tab;
  const s = host.sim();
  const pages: Record<Tab, () => string> = { facts: () => factsPage(s), chart: () => chartPage(s), diary: () => diaryPage(s), goals: () => goalsPage(s, host.tools()) };
  const box = dialog('Notebook', pages[tab](), {
    tall: true,
    tabs: `<nav class="tabs" aria-label="Notebook pages">${tabs.map((t) => `<button data-tab="${t.id}" ${t.id === tab ? 'class="on" aria-current="page"' : ''}>${t.name}</button>`).join('')}</nav>`,
  });
  const again = (t: Tab, focus: string) => {
    openNotebook(host, t);
    document.querySelector<HTMLElement>(`.modal ${focus}`)?.focus();
  };
  box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => again(b.dataset.tab as Tab, `[data-tab=${b.dataset.tab}]`)));
  if (tab === 'facts') {
    box.querySelectorAll<HTMLButtonElement>('[data-f]').forEach((b) => (b.onclick = () => {
      const f = b.dataset.f!;
      factPage = f === 'questions' || f === 'sources' ? f : Number(f);
      again('facts', `[data-f="${f}"]`);
    }));
    box.querySelector('.list .on')?.scrollIntoView({ block: 'nearest' });
  }
  if (tab === 'chart') wireChart(box, host, () => again('chart', `[data-cv=${chartView}]`));
}

// --- Ant facts --------------------------------------------------------------

function factsPage(s: SimState): string {
  const species = s.species;
  const facts = factsFor(species);
  // Another kind of ant has other pages: start at her first one.
  if (species !== factSpecies) { factSpecies = species; factPage = 0; }
  const item = (key: string, title: string) => `<button data-f="${key}" ${key === String(factPage) ? 'class="on" aria-current="true"' : ''}>${esc(title)}</button>`;
  const page = factPage === 'questions'
    ? `<h3>Questions to explore</h3><ol>${questionsFor(species).map((q) => `<li>${esc(q)}</li>`).join('')}</ol>`
    : factPage === 'sources'
      ? sourcesPage(species)
      : `<h3>${esc(facts[factPage].title)}</h3>${paragraphs(facts[factPage].body)}`;
  return `<div class="facts">
    <div class="list">${facts.map((f, i) => item(String(i), f.title)).join('')}${item('questions', 'Questions to explore')}${item('sources', 'Where these facts come from')}</div>
    <div class="page">${page}</div></div>`;
}

function sourcesPage(species: SpeciesId): string {
  const sources = sourcesFor(species);
  const notes = SPECIES_NOTES[species];
  const ul = (xs: string[]) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return `<h3>Sources: ${esc(SPECIES[species].common)}</h3>
    <p>Scientists who study ants wrote these. Your teacher can show you how to find them.</p>
    ${ul(sources.map((q) => q.text))}
    <details><summary>For teachers: links, and which numbers are measured and which are estimates</summary>
      <ul>${sources.map((q) => `<li><a href="${q.url}" target="_blank" rel="noopener">${esc(q.text)}</a></li>`).join('')}</ul>
      <p><b>Measured</b> (codes match the sources above)</p>${ul(notes.sourced)}
      <p><b>Estimated</b></p>${ul(notes.estimated)}
      <p><b>Not modeled</b></p>${ul(notes.notModelled)}</details>`;
}

/** Paragraphs, with lines that start with "- " grouped into a bullet list. */
function paragraphs(lines: string[]): string {
  let out = '';
  let list = '';
  for (const l of lines) {
    if (l.startsWith('- ')) { list += `<li>${esc(l.slice(2))}</li>`; continue; }
    if (list) { out += `<ul>${list}</ul>`; list = ''; }
    out += `<p>${esc(l)}</p>`;
  }
  return out + (list ? `<ul>${list}</ul>` : '');
}

// --- Diary and challenges ---------------------------------------------------

function diaryPage(s: SimState): string {
  const items = [...s.events].reverse().map((e) => `<li><span class="d">Day ${e.day}</span><span>${esc(e.text)}</span></li>`).join('');
  return `<p class="small">Everything important that has happened to this colony, newest first.</p>
    ${items ? `<ul class="diary">${items}</ul>` : '<p>Nothing has happened yet. Press play, then come back.</p>'}`;
}

function goalsPage(s: SimState, tools: boolean): string {
  const list = activeChallenges(s, tools);
  const done = list.filter((c) => isDone(s, c)).length;
  return `<p class="small">${done} of ${list.length} done. They save with your colony.</p>
    <ul class="goals">${list.map((c) => {
      const ok = isDone(s, c);
      return `<li class="${ok ? 'done' : ''}">${icon(ok ? 'done' : 'todo')}<span>${esc(c.text)}${ok ? ' <b>Done!</b>' : ''}</span></li>`;
    }).join('')}</ul>`;
}

// --- Chart ------------------------------------------------------------------

function chartPage(s: SimState): string {
  const views: [ChartView, string][] = [['ants', 'Ants and young'], ['food', sp(s).food.storeName], ['depth', 'Nest depth']];
  const question = {
    ants: 'Turn lines on and off to compare them. When are there the most eggs? Does the number of workers go up right after the pupae?',
    food: 'When does the store fill up? When do the ants eat it?',
    depth: 'When does the nest get deeper? Is it during the resting time?',
  }[chartView];
  const lines = chartView === 'ants'
    ? ANT_LINES.map((l) => `<label><input type="checkbox" data-cl="${l.key}" ${chartShow.has(l.key) ? 'checked' : ''}><img alt="" src="${markerIcon(l.mark, l.col)}"><span style="color:${l.col}">${l.name}</span></label>`).join('')
    : '';
  if (s.history.length < 2) return '<p>No chart yet. The chart gets one point a day: let the colony run for a few days, then come back.</p>';
  return `<div class="btns" role="group" aria-label="What to show">${views.map(([v, t]) => `<button data-cv="${v}" aria-pressed="${v === chartView}" class="${v === chartView ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>
    <h3 class="printonly">${esc(colonyName(s))}: ${esc(views.find(([v]) => v === chartView)![1].toLowerCase())}</h3>
    <canvas class="chart" width="860" height="350" role="img"></canvas>
    <div class="legend">${lines}<span class="restkey"><i></i>${capitalize(sp(s).season.restName)} (the ants stay inside)</span></div>
    <p>Each point is one day. ${question}</p>
    <div class="btns noprint"><button data-cx="csv">${icon('save')}Download the numbers (spreadsheet)</button><button data-cx="png">${icon('save')}Save the chart as a picture</button><button data-cx="print">${icon('print')}Print</button></div>`;
}

function wireChart(box: HTMLElement, host: NotebookHost, redraw: () => void): void {
  const s = host.sim();
  const c = box.querySelector<HTMLCanvasElement>('canvas.chart');
  if (!c) return; // no chart yet
  const draw = () => {
    drawChart(c, s, chartView, chartShow);
    const names = viewLines(s, chartView, chartShow).map((l) => l.name).join(', ');
    c.setAttribute('aria-label', `Chart of ${names} for days ${s.history[0].day} to ${s.history[s.history.length - 1].day}. Download the numbers to read them as a table.`);
  };
  draw();
  box.querySelectorAll<HTMLButtonElement>('[data-cv]').forEach((b) => (b.onclick = () => { chartView = b.dataset.cv as ChartView; redraw(); }));
  box.querySelectorAll<HTMLInputElement>('[data-cl]').forEach((cb) => (cb.onchange = () => {
    if (cb.checked) chartShow.add(cb.dataset.cl as Series); else chartShow.delete(cb.dataset.cl as Series);
    draw();
  }));
  const name = fileSafe(colonyName(s), 'ant-colony-');
  const on = (k: string, fn: () => void) => { box.querySelector<HTMLButtonElement>(`[data-cx=${k}]`)!.onclick = fn; };
  on('csv', () => void saveBlob(`${name}.csv`, new Blob([chartCSV(s)], { type: 'text/csv' })));
  on('png', () => c.toBlob((b) => { if (b) void saveBlob(`${name}-${chartView}.png`, b); }));
  on('print', () => {
    try { window.print(); } catch { dialogNote('Printing is not allowed here. Save the chart as a picture and print that.'); }
  });
}
