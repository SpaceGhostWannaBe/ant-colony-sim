import { SPEEDS } from '../sim/constants';
import { SPECIES, SPECIES_LIST } from '../sim/species';
import { DEFAULTS, saveSettings, settings, settingsLink, type LinkStart, type Settings } from '../app/settings';
import { dialog } from './dialog';
import { esc } from './dom';

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const option = (value: string | number, text: string, selected = false) => `<option value="${value}" ${selected ? 'selected' : ''}>${esc(text)}</option>`;

/** Teacher settings, and a link that opens the sim the same way on every computer. */
export function openTeacher(version: string, changed: () => void): void {
  const cur = settings();
  const check = (key: Flag, name: string, note: string) =>
    `<label class="set"><input type="checkbox" name="${key}" ${cur[key] ? 'checked' : ''}><span><b>${name}</b><small>${note}</small></span></label>`;
  const box = dialog('For teachers', `<form class="tset">
    <p>These settings are saved on this computer as soon as you change them.</p>
    <fieldset><legend>What students can do</legend>
      ${check('k2', 'Simple screen for K-2', 'Bigger text and fewer buttons.')}
      ${check('tools', '“Try it” tools', 'Drop food, change the weather, lead an ant.')}
      ${check('rewind', 'Rewind', 'Look back at past days.')}
      <label class="set"><span><b>Fastest speed</b></span><select name="maxSpeed">${SPEEDS.map((v) => option(v, `${v}×`, v === cur.maxSpeed)).join('')}</select></label>
      <label class="set"><span><b>Pause on day</b><small>Everyone stops at the same day. Leave it empty to never stop.</small></span><input type="number" name="stopDay" min="1" step="1" value="${cur.stopDay || ''}" placeholder="never"></label>
    </fieldset>
    <fieldset><legend>Sound and light</legend>
      ${check('sound', 'Start with the sound on', 'The app is muted when it opens unless you turn this on. Use headphones in a full room.')}
      ${check('outline', 'Easy-to-see ants', 'A light rim around each ant, for projectors and color-blind students.')}
      ${check('calm', 'Calm screen', 'Steady light with no day and night, for light-sensitive students.')}
    </fieldset>
    <fieldset><legend>Link for your class</legend>
      <p>This link opens the app with the settings above, the same way on every computer.</p>
      <label class="set"><span><b>Open</b></span><select name="start">${option('', 'the start screen')}${option('story', 'the story (new queen)')}${option('big', 'a big colony')}${option('new', 'a new queen, no story')}</select></label>
      <div data-l="which" hidden>
        <label class="set"><span><b>Kind of ant</b></span><select name="species">${SPECIES_LIST.map((id) => option(id, SPECIES[id].common)).join('')}</select></label>
        <label class="set"><span><b>Home</b></span><select name="habitat">${option('wild', 'Outdoors')}${option('farm', 'Ant farm')}</select></label>
      </div>
      <div class="linkrow"><input class="tlink" data-l="link" readonly aria-label="Link for your class"><button type="button" data-l="copy">Copy link</button></div>
      ${location.protocol === 'file:' ? '<p class="small">This copy is a file on your computer, so the link only works here. On other computers, add the part after “?” to the address of their copy.</p>' : ''}
    </fieldset>
    <div class="btns"><button type="button" data-l="reset">Reset to defaults</button></div>
    <p class="small">Ant Colony version ${esc(version)}. Everything runs on this computer: no accounts, no tracking, and nothing is sent over the internet.</p></form>`);

  const form = box.querySelector('form')!;
  const field = <T extends HTMLElement = HTMLInputElement>(name: string) => form.elements.namedItem(name) as unknown as T;
  const link = box.querySelector<HTMLInputElement>('[data-l=link]')!;
  const read = (): Settings => ({
    k2: field('k2').checked, sound: field('sound').checked, rewind: field('rewind').checked, tools: field('tools').checked,
    outline: field('outline').checked, calm: field('calm').checked,
    maxSpeed: Number(field('maxSpeed').value),
    stopDay: Math.max(0, Math.round(Number(field('stopDay').value) || 0)),
  });
  const refresh = () => {
    const st = read();
    saveSettings(st);
    changed();
    const start = (field('start').value || undefined) as LinkStart['start'];
    box.querySelector<HTMLElement>('[data-l=which]')!.hidden = !start;
    link.value = settingsLink(location.href.split(/[?#]/)[0], st, start
      ? { start, species: field('species').value, habitat: field('habitat').value as LinkStart['habitat'] }
      : {});
  };
  form.onsubmit = (e) => e.preventDefault();
  form.onchange = refresh;
  const copy = box.querySelector<HTMLButtonElement>('[data-l=copy]')!;
  copy.onclick = async () => {
    link.select();
    // Clipboard access can be refused (some embeds and file copies): the link is selected, so Ctrl+C works.
    const ok = await navigator.clipboard?.writeText(link.value).then(() => true, () => false);
    copy.textContent = ok ? 'Copied' : 'Press Ctrl+C';
    window.setTimeout(() => (copy.textContent = 'Copy link'), 2500);
  };
  box.querySelector<HTMLButtonElement>('[data-l=reset]')!.onclick = () => { saveSettings(DEFAULTS); openTeacher(version, changed); };
  refresh();
}
