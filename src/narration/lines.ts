import { SPECIES, SPECIES_LIST, type SpeciesId } from '../sim/species';

// Everything the narrator can say. Every line is fixed text (no live numbers),
// so it can be recorded ahead of time: `npm run narration` renders each line
// with the Kokoro voice af_heart at speed 0.85 into src/narration/clips/.
// Lines with no recording are still shown as captions.
//
// Rules for writing lines (from the K-5 review): never narrate harm (no
// "squished", "fell", "died"); a lost ant always finds her way home; the
// queen lays eggs but does not give orders; ants find their way by scent.

// ---------------------------------------------------------------------------
// Story mode: a new colony, told in beats. The sim runs fast between beats
// and slows down for each one while its lines are read.
// ---------------------------------------------------------------------------

export type BeatId =
  | 'intro' | 'wingsOff' | 'digStart' | 'sealed' | 'firstEgg' | 'firstLarva' | 'firstPupa'
  | 'firstWorkers' | 'firstForager' | 'secondRoom' | 'w50' | 'rest' | 'wake' | 'w100' | 'end';

/** Where the camera looks during a beat. */
export type BeatCamera = 'queen' | 'forager' | 'nest' | 'brood';

export interface Beat {
  id: BeatId;
  lines: string[];
  camera: BeatCamera;
}

const food = (id: SpeciesId) => SPECIES[id].food;

function introLines(id: SpeciesId, farm: boolean): string[] {
  const where = farm
    ? 'Once upon a time, a young queen ant was gently placed into an ant farm.'
    : 'Once upon a time, a young queen ant flew high into the sky. Now she has landed, all alone.';
  const extra = id === 'leafcutter'
    ? 'Tucked in her mouth is a tiny piece of fungus garden from her old home.'
    : 'She is going to start a brand new colony, all by herself.';
  return [where, extra];
}

export function storyBeats(id: SpeciesId, farm: boolean): Beat[] {
  const f = food(id);
  const forager: Record<SpeciesId, string> = {
    harvester: 'One brave worker climbs out into the sunshine, to look for seeds.',
    winter: 'One brave worker climbs out into the cold air, to look for sweet food.',
    fire: 'One brave worker climbs out of the nest, to look for food.',
    leafcutter: 'One brave worker climbs out of the nest, to look for fresh leaves.',
  };
  const rest: Record<SpeciesId, string> = {
    harvester: 'Winter is here. It is cold outside, so the ants seal their door and rest deep underground. They eat the seeds they saved.',
    winter: 'Summer is here. It is too hot for winter ants, so they seal their door and rest deep underground, where it is cool.',
    fire: 'Winter is here. It is cold, so the ants slow down and stay deep in the nest, where it is warmer.',
    leafcutter: 'Winter is here. It is cool, so the ants stay inside and look after their fungus garden.',
  };
  const wake: Record<SpeciesId, string> = {
    harvester: 'Spring! The ants open their door and get busy again.',
    winter: 'The weather turns cool again, and the winter ants wake up and get busy!',
    fire: 'Spring! The sun warms the mound, and the ants get busy again.',
    leafcutter: 'Spring! The ants are busy cutting leaves again.',
  };
  const larva = id === 'leafcutter'
    ? 'The eggs hatched into larvae. Larvae look like little white worms. They cannot walk, and they eat the fungus.'
    : 'The eggs hatched into larvae. Larvae look like little white worms. They cannot walk, and they are always hungry!';
  return [
    { id: 'intro', lines: introLines(id, farm), camera: 'queen' },
    { id: 'wingsOff', lines: ['First, she takes off her wings. She will live underground now, so she does not need them.'], camera: 'queen' },
    { id: 'digStart', lines: ['Then she starts to dig a little tunnel, all by herself.'], camera: 'queen' },
    { id: 'sealed', lines: ['She closes the door behind her. Now she is safe in her tiny room. She lives on the fat stored in her body.'], camera: 'queen' },
    { id: 'firstEgg', lines: ['Look! The queen laid her first eggs. Each tiny egg can grow into an ant.'], camera: 'brood' },
    { id: 'firstLarva', lines: [larva], camera: 'brood' },
    { id: 'firstPupa', lines: ['Next, the larvae became pupae. Inside, each one is changing into an ant, like a caterpillar changing into a butterfly.'], camera: 'brood' },
    { id: 'firstWorkers', lines: ['Hooray! The first worker ants are here! They are small, because the queen raised them all by herself.', 'All the workers are girls, and they are all sisters.'], camera: 'queen' },
    { id: 'firstForager', lines: [forager[id], `If she finds ${f.items}, she will lay a scent trail home, so her sisters can find it too.`], camera: 'forager' },
    { id: 'secondRoom', lines: ['The workers dig a second room. The nest is growing!'], camera: 'nest' },
    { id: 'w50', lines: ['Now there are fifty workers! The queen just lays eggs. Her daughters do all the other jobs.'], camera: 'nest' },
    { id: 'rest', lines: [rest[id]], camera: 'nest' },
    { id: 'wake', lines: [wake[id]], camera: 'nest' },
    { id: 'w100', lines: ['One hundred workers! Some dig, some care for the babies, and some find food.'], camera: 'nest' },
    { id: 'end', lines: ['And that is how one little queen started a whole colony.', 'Now it is your turn. Click on any ant to meet her, or press play and watch the colony grow!'], camera: 'nest' },
  ];
}

/** Said when the sim runs fast for a long time between beats. */
export const MEANWHILE = [
  'Meanwhile, the days and nights go by.',
  'Meanwhile, deep in the nest, the queen keeps her babies clean.',
  'Meanwhile, the little ones keep growing.',
  'Meanwhile, the workers dig, and dig, and dig.',
  'Meanwhile, the foragers carry food home, one load at a time.',
];

// ---------------------------------------------------------------------------
// An ant adventure: lines for leading one ant. Each kind has a few versions,
// so a child who does the same thing again hears something new.
// ---------------------------------------------------------------------------

export type AdventureKey =
  | 'start' | 'startQueen' | 'startBig' | 'end' | 'endFood' | 'surface' | 'nest' | 'room:entry' | 'room:rest'
  | 'room:granary' | 'room:nursery' | 'room:queen' | 'room:other' | 'food' | 'far' | 'rain' | 'cold' | 'deep'
  | 'queen' | 'brood' | 'crowd' | 'stuck' | 'queenStays' | 'tip';

export function adventureLines(id: SpeciesId): Record<AdventureKey, string[]> {
  const r = SPECIES[id].roles;
  const room = (name: string) => name.toLowerCase();
  const item = food(id).item;
  const a = /^[aeiou]/.test(item) ? 'an' : 'a';
  const big = SPECIES[id].majorName.toLowerCase();
  return {
    start: ['And suddenly, one little ant decided to go on an adventure!'],
    startQueen: ['And suddenly, the queen herself decided to go on an adventure!'],
    startBig: [`And suddenly, one big ${big} decided to go on an adventure!`],
    end: [
      'And after her big adventure, she went back to work, as if nothing had happened.',
      'And then she hurried back to work. Meanwhile, back in the colony, everyone was busy.',
      'That was enough adventure for one day. Back to work she went!',
    ],
    endFood: ['And with her treasure held tight, she hurried home to share it with her sisters.'],
    surface: [
      'Up, up, up she climbed, until she popped out into the bright open world!',
      'Sunlight! The world up here is huge for a tiny ant.',
    ],
    nest: [
      'Down she went, back into the cool, dark tunnels of home.',
      'Home again! The tunnels smell just like her sisters.',
    ],
    'room:entry': [`She wandered into the ${room(r.entry)}, where tired foragers rest.`, `She peeked into the ${room(r.entry)}, busy with sisters coming and going.`],
    'room:rest': [`She tiptoed through the ${room(r.rest)}. Shh, everyone is resting!`],
    'room:granary': [id === 'harvester'
      ? `She found the ${room(r.granary)}, piled with seeds saved for winter!`
      : id === 'leafcutter'
        ? `She found the ${room(r.granary)}. The ants feed it leaves, and the fungus feeds the ants.`
        : `She found the ${room(r.granary)}, full of the colony's food!`],
    'room:nursery': [`She crept into the ${room(r.nursery)}. Shh, the babies are sleeping. Nurse ants lick and feed them.`],
    'room:queen': [`She found the ${room(r.queen)}. This is where the eggs are laid!`],
    'room:other': ['She explored a brand new room.'],
    food: [`Look! She found ${a} ${item}, and grabbed it in her jaws!`, `${a === 'an' ? 'An' : 'A'} ${item}! She can't wait to tell her sisters.`],
    far: [
      'She was far from home now. Could she find her way back? Ants follow scent and the sun!',
      'Uh oh, where is home? She sniffed the ground, and followed her sisters\' scent.',
    ],
    rain: ['Plip, plop! Raindrops as big as her head splashed all around her.'],
    cold: ['Brrr! It was so cold that her legs moved slower and slower.'],
    deep: ['She was deep, deep underground now, where it is always dark, cool and damp.'],
    queen: ['She came face to face with the queen. That is her mother, and the mother of every ant here!'],
    brood: ['She tiptoed past the eggs and larvae, her tiny baby sisters.'],
    crowd: ['She squeezed past a crowd of her sisters, touching antennae to say hello.', 'Excuse me, sisters! Coming through!'],
    stuck: [
      'Bump! Solid ground. One little ant cannot dig through all that by herself. Try leading her along a tunnel.',
      'Hmm, no tunnel goes that way. Ants can only walk where the tunnels are dug.',
    ],
    queenStays: ['The queen never goes outside. She stays safe deep in the nest.'],
    tip: ['Real ants are tiny, and some sting. Watch them, but do not pick them up.'],
  };
}

// ---------------------------------------------------------------------------
// Spoken labels for the start screen (for children who cannot read yet).
// ---------------------------------------------------------------------------

export const UI_LINES = {
  story: 'Watch a colony grow. A story that starts with one queen.',
  big: 'Visit a big colony, with lots of ants.',
  continue: 'Keep going with your colony.',
  create: 'Start a new colony.',
  start: "All set? Let's start!",
  newQueen: 'Start with a new queen, without the story.',
  species: {
    harvester: 'Harvester ants. They collect seeds.',
    winter: 'Winter ants. They like the cold.',
    fire: 'Fire ants. They build big mounds.',
    leafcutter: 'Leafcutter ants. They grow fungus gardens.',
  } satisfies Record<SpeciesId, string>,
  wild: 'Outdoors, in the ground.',
  farm: 'An ant farm, on a desk.',
};

/** Every fixed line, for the recording script. */
export function allLines(): string[] {
  const out = new Set<string>();
  for (const id of SPECIES_LIST) {
    for (const farm of [false, true]) for (const b of storyBeats(id, farm)) b.lines.forEach((l) => out.add(l));
    for (const ls of Object.values(adventureLines(id))) ls.forEach((l) => out.add(l));
  }
  MEANWHILE.forEach((l) => out.add(l));
  for (const v of Object.values(UI_LINES)) {
    if (typeof v === 'string') out.add(v);
    else Object.values(v).forEach((l) => out.add(l));
  }
  return [...out];
}

/** Clip name for a line: FNV-1a hash of the text (the recording script uses the same). */
export function lineKey(text: string): string {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text.trim())) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
