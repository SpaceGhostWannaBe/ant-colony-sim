import { dialog } from './dialog';

const keys = (...ks: string[]) => ks.map((k) => `<kbd>${k}</kbd>`).join(' ');
const table = (rows: [string, string][]) => `<table class="keys">${rows.map(([a, b]) => `<tr><th scope="row">${a}</th><td>${b}</td></tr>`).join('')}</table>`;

/** Help: the few things everyone needs first; the rest folds open below. */
export function openHelp(version: string): void {
  dialog('Help', `
    ${table([
      ['Look around', 'Drag with the mouse. Turn the mouse wheel, or click + and −, to look closer.'],
      ['Meet an ant', 'Click any ant to see her age and her job. The view follows her until you drag it away.'],
      ['See a room', 'Click a room to learn what it is for and what is inside.'],
      ['Go to', '<b>Queen</b>, <b>Entrance</b> and <b>Whole nest</b> (bottom right) take you there.'],
      ['Try it', 'Drop food, lead an ant, or change the weather (left side).'],
      ['Time', 'Pause, go faster, or look back at a past day (right side).'],
      ['Notebook', 'Ant facts, a chart, the colony diary and challenges to try.'],
    ])}
    <details><summary>More about each tool</summary>${table([
      ['Lead an ant', 'Click <b>Lead an ant</b>, click an ant, then click where she should go. She walks at her own speed, only through tunnels or on the ground. Click <b>Let her go</b> when you are done. You can also press and hold on an ant and move the mouse.'],
      ['Drop food', `Click <b>Drop food</b>, then click the ground. Watch for a scout to find it and lead her sisters there. ${keys('Esc')} cancels.`],
      ['Weather', '<b>Rain</b> soaks into the soil (damp soil looks darker) and keeps foragers home. <b>Cold</b> slows most ants down. <b>Natural</b> lets the seasons decide.'],
      ['Ant farm', 'The view stays on the farm. Click the light switch on the wall to turn the room light off: the desk lamp comes on. Drag the lamp, or its circle of light, to light up part of the farm.'],
      ['Faster', 'Each click on fast forward goes faster: 1×, 2×, 5×, 15×, 40×. Click a speed to choose it.'],
      ['Look back', 'Hold rewind, or use the slider. Looking back pauses the colony. <b>Back to day …</b> returns to the newest day. Pressing play asks before it carries on from the past day.'],
      ['Skip the rest', 'While the colony rests, <b>Skip the winter rest</b> hurries to spring. Winter ants rest in summer instead.'],
      ['Sound', 'The app starts muted. Click <b>Mute: ON</b> to hear the narrator, and click it again to mute. Every line is also written on the screen.'],
    ])}</details>
    <details><summary>Keyboard keys</summary>${table([
      ['Move and zoom', `Arrow keys or ${keys('W', 'A', 'S', 'D')} move. ${keys('+', '-')} zoom. ${keys('0')} shows the whole nest.`],
      ['Time', `${keys('Space')} pause or play, ${keys('F')} faster, ${keys('G')} slower, ${keys('R')} back one day.`],
      ['Go to', `${keys('Q')} the queen, ${keys('H')} the entrance.`],
      ['Pick', `${keys('N')} the next ant (${keys('Shift')} + ${keys('N')} goes back), ${keys('M')} the next room, ${keys('Enter')} follow her.`],
      ['Lead an ant', `${keys('E')} leads the ant you picked: steer with the arrow keys, and press ${keys('E')} again to let her go.`],
      ['Show', `${keys('L')} room names, ${keys('T')} scent trails, ${keys('U')} more or fewer numbers, ${keys('O')} the light in an ant farm.`],
    ])}</details>
    <details><summary>Saving your colony</summary>
      <p>The colony saves itself every 20 seconds and when you leave. Choose <b>Continue my colony</b> on the start screen to carry on. Starting a new colony keeps the old one in <b>Saved colonies</b>, where you can also save a colony to a file and open it on another computer.</p>
      <p>Rewind keeps up to 12 past days between lessons, spread from the first day to the newest. Days watched in this lesson are all kept.</p></details>
    <details><summary>For teachers</summary>
      <p><b>For teachers</b> on the start screen has the classroom settings (a simple K-2 screen, rewind, tools, sound, a speed limit, a day to stop on) and makes a link that opens every computer the same way.</p>
      <p>The Notebook has short readings, questions for students, the numbers as a table, and where the facts come from. The ruler on the left measures depth in centimeters.</p></details>
    <p class="small">Ant Colony version ${version}</p>`);
}
