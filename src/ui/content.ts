import { SPECIES, SPECIES_LIST, SPECIES_NOTES, type SpeciesId } from '../sim/species';
import { Caste, Role, Task } from '../sim/types';

// Kid-friendly words. Aimed at roughly grades 2-5: short sentences, real facts.

export const TASK_INFO: Record<number, { name: string; text: string }> = {
  [Task.Idle]: { name: 'Deciding', text: 'Looking around for something that needs doing.' },
  [Task.Rest]: { name: 'Resting', text: 'Taking a break. In real colonies many ants rest a lot of the time. They are ready to help when there is extra work.' },
  [Task.Nurse]: { name: 'Nurse', text: 'Takes care of the babies: feeds the larvae and carries eggs, larvae and pupae to the right rooms.' },
  [Task.Store]: { name: 'Seed storer', text: 'Carries seeds from the top rooms down to the seed pantry, where they stay dry and safe.' },
  [Task.Feed]: { name: 'Food carrier', text: 'Brings seeds from the pantry to the nursery so the hungry larvae can eat.' },
  [Task.Dig]: { name: 'Digger', text: 'Digs tunnels and rooms, then carries the sand up and drops it outside. Only a few ants dig at once so the tunnel does not get jammed.' },
  [Task.Forage]: { name: 'Forager', text: 'Goes outside to find seeds. When she finds a good spot she leaves a scent trail on the way home so her sisters can find it too.' },
  [Task.Undertake]: { name: 'Undertaker', text: 'Carries ants that have died out of the nest to the trash pile, called the midden. This keeps the nest clean and healthy.' },
  [Task.Queen]: { name: 'Queen', text: 'The mother of every ant in the colony. She lays all of the eggs. A harvester ant colony can live for almost 20 years.' },
  [Task.Found]: { name: 'Starting a colony', text: 'A young queen who has just mated. She breaks off her wings, digs a tunnel and raises her first daughters all by herself.' },
  [Task.Alate]: { name: 'Waiting to fly', text: 'A winged ant waiting in the nest for the right day to fly. That is a warm afternoon after rain.' },
  [Task.Flying]: { name: 'Mating flight', text: 'Flying away to meet winged ants from other colonies. Young queens that survive will start brand new colonies.' },
  [Task.Dead]: { name: 'Died', text: 'This ant has died. An undertaker will carry her out to the midden.' },
};

export const CASTE_INFO: Record<number, { name: string; text: string }> = {
  [Caste.Minor]: { name: 'Worker ant', text: 'All worker ants are girls, and they are all sisters!' },
  [Caste.Major]: { name: 'Big-headed worker (major)', text: 'Majors have huge heads and strong jaws for cracking open hard seeds.' },
  [Caste.Queen]: { name: 'Queen', text: '' },
  [Caste.Male]: { name: 'Winged male', text: 'Males only live a short time. Their one job is to fly off and meet a young queen from another colony, so she can start a new colony.' },
  [Caste.Gyne]: { name: 'Young queen (winged)', text: 'A princess! She will fly away, mate, and try to start a colony of her own.' },
};

export const ROOM_INFO: Record<number, string> = {
  [Role.None]: 'A brand new room the diggers are still working on.',
  [Role.Entry]: 'Rooms near the top are the biggest. The oldest ants, the foragers, rest here and drop off the seeds they find.',
  [Role.Rest]: 'A room where workers rest. Ants live at different depths depending on their age: young ants deep down, old ants near the top.',
  [Role.Granary]: 'The seed pantry. Harvester ants store seeds about 40 to 100 cm underground, where the sand is just right to keep them.',
  [Role.Nursery]: 'The nursery. Eggs, larvae and pupae are kept deep in the nest with the young nurse ants.',
  [Role.Queen]: "The queen's room. She lays eggs here, deep and safe. Nurses carry the eggs to the other nursery rooms.",
};

export interface Fact {
  title: string;
  /** What the page is about: a species' own page replaces the shared page on the same topic. */
  topic: string;
  body: string[];
}

export const FACTS: Fact[] = [
  {
    title: 'Meet the Florida harvester ant',
    topic: 'ant',
    body: [
      'The ants in this simulation are Florida harvester ants (Pogonomyrmex badius). They live in sandy places in the southeastern United States.',
      'They are dark rusty red and about 6 to 9 mm long, a little longer than a grain of rice.',
      'They are called harvester ants because they collect and store seeds, like farmers harvesting a crop.',
      'Careful: harvester ants sting, and it really hurts. Watch real ant mounds from a distance, and never touch them.',
    ],
  },
  {
    title: 'A slice of the nest',
    topic: 'slice',
    body: [
      'You are looking at a thin slice through the ground, like an ant farm. Real nests are 3D: the tunnel spirals down like a corkscrew, and rooms stick out from it.',
      'Rooms near the top are the biggest. As the ants make a room bigger, it grows extra "lobes", like the fingers of a glove.',
      'Scientists learned the shape of real nests by pouring melted metal or plaster into them and digging up the cast.',
      'Big colonies have nests up to 3 meters deep. That is taller than a basketball hoop!',
    ],
  },
  {
    title: 'The queen',
    topic: 'queen',
    body: [
      'Every colony starts with one young queen. After her mating flight she breaks off her wings, digs a tunnel and seals herself in.',
      'She raises her first daughters alone, using the fat stored in her body. These first workers are extra small.',
      'The queen lays every egg in the colony. Colonies have been seen to live almost 20 years.',
    ],
  },
  {
    title: 'Growing up: egg, larva, pupa, adult',
    topic: 'lifecycle',
    body: [
      'Ants go through complete metamorphosis, just like butterflies.',
      'Egg (about 2 weeks) → larva, a hungry grub that the nurses feed (about 2 to 3 weeks) → pupa, which looks like a pale ant and does not eat (about 2 weeks) → adult.',
      'New adults are pale and soft. They get darker over a few days. Look for light-colored ants in the nursery!',
    ],
  },
  {
    title: 'Jobs change with age',
    topic: 'jobs',
    body: [
      'Young ants work as nurses deep in the nest. Middle-aged ants store seeds and dig. The oldest ants become foragers and go outside.',
      'This is why scientists find young ants deep down and old ants near the top of the nest.',
      'Ants also pick up jobs they find nearby, so the colony can change plans quickly.',
    ],
  },
  {
    title: 'Digging without traffic jams',
    topic: 'dig',
    body: [
      'Tunnels are only about 1 cm wide, just enough for two ants to pass.',
      'Scientists found that only a few ants do most of the digging. If too many crowd the end of a tunnel, they get stuck. So when it is crowded, an ant often turns around and lets others work.',
      'Each ant carries out sand one grain-load at a time and drops it on the mound.',
    ],
  },
  {
    title: 'Rooms at different depths',
    topic: 'rooms',
    body: [
      'Rooms near the top are the biggest, about 5 times larger than rooms near the bottom. They are about 1 cm tall.',
      'Seeds are stored about 40 to 100 cm deep. Eggs, larvae and pupae are kept in the deepest part of the nest.',
      'Turn on "Room names" to see what each room is used for.',
    ],
  },
  {
    title: 'A bigger colony digs a bigger nest',
    topic: 'grow',
    body: [
      'When a colony has 10 times more workers, its rooms add up to about 7 to 8 times more space, and the nest gets about 2 and a half times deeper.',
      'Big colonies add more spiral tunnels side by side. This simulation lets the colony keep growing as long as it has food.',
    ],
  },
  {
    title: 'Scent trails',
    topic: 'trail',
    body: [
      'When a forager finds lots of seeds, she lays a trail of scent (pheromone) on the way home. Other ants follow the scent to the seeds.',
      'The scent fades away over time, so old trails disappear when the seeds are gone.',
      'Turn on "Scent trails" to see them as purple lines on the ground.',
    ],
  },
  {
    title: 'Lazy ants?',
    topic: 'rest',
    body: [
      'At any moment, many ants in a colony are resting. Scientists think resting ants are a backup team that can jump in when there is extra work.',
      'Look at the "Resting" number in the ant counts to see how many are taking a break.',
    ],
  },
  {
    title: 'Mating flights',
    topic: 'wings',
    body: [
      'When a colony is big, it raises winged young queens and males in spring.',
      'On a warm afternoon after rain in summer, they fly out of the nest and meet winged ants from other colonies.',
      'Most never make it, but a lucky few young queens land and start brand new colonies.',
    ],
  },
  {
    title: 'How this simulation is different from real life',
    topic: 'note',
    body: [
      'Time is sped up a lot. One day takes 80 seconds at normal speed. Each trip an ant makes stands for many real trips.',
      'The colony also grows faster here than a real one would, so you can see a whole year in one class.',
      'The world is a flat slice, not 3D. A real nest spreads out all around the shaft, so in a real nest the ants are not piled up as close as they look here.',
      'Some numbers (how long ants live, how fast they grow) are good estimates, not exact.',
      'Eggs, larvae and seeds are drawn bigger than real so you can see them. A real ant egg is smaller than 1 mm.',
      'Real nests store much more food than you see here. A big harvester nest can hold more than 300,000 seeds, so each seed you see stands for many.',
      'A new colony starts with a shallow nest close to the surface and digs deeper as it grows. Old, big nests are the deepest.',
      'Ants do not really have names or numbers, and real colonies face more dangers, like other ant colonies, lizards and floods.',
    ],
  },
];

/** Questions that work for every kind of ant. */
const COMMON_QUESTIONS = [
  'How deep is the nest today? Use the ruler on the left side. Check again in a week. How much deeper did it get?',
  'Find the queen. Which room is she in? How deep is it?',
  'Count the eggs, larvae and pupae in one nursery room. Which stage do you see the most?',
  'Click on 5 ants. Write down each ant\'s age and job. Do older ants do different jobs than young ones?',
  'Look at the colony chart. When does the colony grow fastest? When does it grow slowest?',
];

/** Questions that fit each kind of ant. */
const SPECIES_QUESTIONS: Record<SpeciesId, string[]> = {
  harvester: [
    'Watch a digger. Where does she take the sand?',
    'Turn on Scent trails. Where are the foragers going? Why do you think they go there?',
    'Find a seed room. Is it near the top of the nest or near the bottom?',
    'Compare a room near the top with a room near the bottom. Which is bigger?',
    'What happens to the number of eggs and larvae in winter? Why do you think that is?',
  ],
  winter: [
    'Look at the date in the corner. Which months do the winter ants go outside? Why might it help to be busy when other ants are hiding?',
    'Find the living pantry. What are the fat ants doing there?',
    'In summer the nest is sealed. What do the ants do while they wait underground?',
    'Real winter ant nests have no rooms in the top 60 cm. How deep is the highest room in your colony? Is your colony young or old?',
    'When does the queen lay eggs? Is it the same time of year as the harvester ant?',
  ],
  fire: [
    'Look at the dome on top of the nest. What do you think it is for?',
    'Find a big major worker and a small minor worker. How are they different?',
    'Drop food near the nest. How long until a scent trail forms? How many ants come?',
    'How many workers are there now? Check again in 10 days. How many more are there?',
    'Fire ants sting. Where should you never put your hands outdoors?',
  ],
  leafcutter: [
    'Find a fungus garden. What do the ants carry into it?',
    'Compare the smallest and the biggest ants. What job does each one do?',
    'Follow a leaf cutter. How far does she walk to find leaves?',
    'How many fungus gardens are there? How deep is the deepest one?',
    'Do leafcutter ants eat the leaves? What do they eat?',
  ],
};

export function questionsFor(species: SpeciesId): string[] {
  return [...COMMON_QUESTIONS, ...SPECIES_QUESTIONS[species]];
}

// ---------------------------------------------------------------------------
// Other species: the words that change when the ants are not harvesters.
// ---------------------------------------------------------------------------

const TASK_OVERRIDES: Partial<Record<SpeciesId, Partial<Record<number, { name: string; text: string }>>>> = {
  winter: {
    [Task.Store]: { name: 'Food storer', text: 'Carries food deep down to the living pantry, where "corpulent" ants store it as fat inside their own bodies.' },
    [Task.Feed]: { name: 'Food carrier', text: 'Brings food from the living pantry to the nursery so the larvae can grow, even in summer when nobody goes outside.' },
    [Task.Forage]: { name: 'Forager', text: 'Goes out in cool weather to collect sweet honeydew from aphids, nectar and dead insects. Winter ants are busy when other ants are not.' },
    [Task.Queen]: { name: 'Queen', text: 'The mother of the colony. Real winter ant nests often have several queens; this one shows just one.' },
    [Task.Alate]: { name: 'Waiting to fly', text: 'Winged ants wait in the nest all winter and fly on a warm day in early spring, before almost any other ant.' },
  },
  fire: {
    [Task.Store]: { name: 'Food carrier', text: 'Carries food from the top of the nest down to the food rooms.' },
    [Task.Feed]: { name: 'Food carrier', text: 'Brings food to the larvae. Big fire ant larvae help digest solid food and share it with the workers.' },
    [Task.Forage]: { name: 'Forager', text: 'Hunts for dead insects and sweet honeydew. When she finds a big meal, she lays a strong scent trail and many sisters rush out to help carry it.' },
    [Task.Queen]: { name: 'Queen', text: 'She can lay up to 1,500 eggs in a single day! Fire ant queens can live 2 to 6 years.' },
    [Task.Alate]: { name: 'Waiting to fly', text: 'Waiting for a warm, sunny day after rain. Fire ants have several mating flights from spring to fall.' },
  },
  leafcutter: {
    [Task.Store]: { name: 'Leaf carrier', text: 'Takes the leaf pieces down to a fungus garden. Smaller ants chew them up and add them to the garden.' },
    [Task.Feed]: { name: 'Gardener', text: 'Tends the fungus garden and moves fungus to where the larvae live. Leafcutters eat the fungus, not the leaves!' },
    [Task.Forage]: { name: 'Leaf cutter', text: 'Walks out along the trail, cuts a piece of leaf with her jaws and carries it home held high over her head.' },
    [Task.Queen]: { name: 'Queen', text: 'The mother of up to 2 million workers! She lays eggs inside a fungus garden.' },
    [Task.Found]: { name: 'Starting a colony', text: 'A young queen carries a tiny piece of fungus from her mother\'s garden in a pocket in her mouth. She plants it in her first room to start a new garden.' },
    [Task.Alate]: { name: 'Waiting to fly', text: 'Waiting for a clear night in spring. Leafcutters fly out before dawn.' },
  },
};

export function taskInfo(species: SpeciesId, task: Task): { name: string; text: string } {
  const base = TASK_INFO[task];
  const o = TASK_OVERRIDES[species]?.[task];
  if (o) return o;
  if (species !== 'harvester' && task === Task.Queen) return { name: 'Queen', text: 'The mother of every ant in the colony. She lays all of the eggs.' };
  if (species !== 'harvester' && task === Task.Forage) return { ...base, text: base.text.replace('seeds', 'food') };
  return base;
}

const CASTE_OVERRIDES: Partial<Record<SpeciesId, Partial<Record<Caste, { name: string; text: string }>>>> = {
  winter: {
    [Caste.Minor]: { name: 'Worker ant', text: 'All worker ants are girls and sisters. Some winter ant workers turn into "corpulents" and store fat in their swollen bodies.' },
  },
  fire: {
    [Caste.Minor]: { name: 'Worker ant (minor)', text: 'All worker ants are girls and sisters. Fire ant workers come in many sizes.' },
    [Caste.Major]: { name: 'Big worker (major)', text: 'Fire ant workers come in many sizes. Big majors live longer and help with heavy jobs.' },
  },
  leafcutter: {
    [Caste.Minor]: { name: 'Worker ant', text: 'Leafcutter workers come in many sizes: tiny ones tend the garden and babies, bigger ones cut leaves.' },
    [Caste.Major]: { name: 'Soldier', text: 'The biggest leafcutter workers are soldiers. Their huge jaws can cut through leather!' },
  },
};

export function casteInfo(species: SpeciesId, caste: Caste): { name: string; text: string } {
  return CASTE_OVERRIDES[species]?.[caste] ?? CASTE_INFO[caste];
}

const ROOM_OVERRIDES: Partial<Record<SpeciesId, Partial<Record<number, string>>>> = {
  winter: {
    [Role.Entry]: 'The highest room. Winter ant nests have no rooms in the top 60 cm of soil, just a long tunnel.',
    [Role.Granary]: 'The living pantry. Instead of storing food in piles, some workers store it as fat in their own swollen bodies. They are called corpulents.',
    [Role.Nursery]: 'The nursery, deep in the nest. Winter ants raise their babies in summer, while the nest is sealed shut.',
  },
  fire: {
    [Role.Entry]: 'A room inside the mound. The mound works like a solar heater: on warm days the workers carry the babies up here to grow faster.',
    [Role.Granary]: 'A food room. Fire ants keep only a little food; most of it is shared right away, mouth to mouth.',
    [Role.Nursery]: 'A nursery. On cool nights the babies are kept deep down. On warm days they are carried up into the mound.',
    [Role.Rest]: 'A small room. Fire ant rooms are only about 2 to 3 cm across, but there are hundreds of them.',
  },
  leafcutter: {
    [Role.Entry]: 'The top room, where leaf cutters drop off their leaves. Small workers chew the leaves into paste and start new fungus here.',
    [Role.Granary]: 'A fungus garden. The ants feed it chewed-up leaves, and the fungus grows. Leafcutter babies eat only this fungus. Grown-ups also sip juice from the leaves they cut.',
    [Role.Nursery]: 'A fungus garden with babies in it. Eggs, larvae and pupae are tucked into the soft fungus.',
    [Role.Queen]: "The queen's garden. She lays her eggs right inside the fungus.",
  },
};

export function roomInfo(species: SpeciesId, role: Role): string {
  return ROOM_OVERRIDES[species]?.[role] ?? ROOM_INFO[role];
}

const SPECIES_FACTS: Record<Exclude<SpeciesId, 'harvester'>, Fact[]> = {
  winter: [
    {
      title: 'Meet the winter ant',
      topic: 'ant',
      body: [
        'Winter ants (Prenolepis imparis) are small brown ants, about 3 to 4.5 mm long, found in shady woods across most of the USA.',
        'They are busy in the cold months, even near freezing, when most other ants hide. In Florida they go out from November to early April.',
        'They eat sweet honeydew from aphids, nectar from flowers and juices from dead insects and worms.',
      ],
    },
    {
      title: 'A very deep nest',
      topic: 'rooms',
      body: [
        'Winter ant nests are a single long tunnel that goes almost straight down, as deep as 3.6 meters in Florida.',
        'In big, old nests there are no rooms in the top 60 cm. A young colony starts with its rooms near the top and moves deeper as it grows.',
        'The smallest rooms are at the very top and the very bottom.',
        'In hot weather the ants seal the entrance and stay deep underground, where it is cool.',
      ],
    },
    {
      title: 'Living pantries',
      topic: 'grow',
      body: [
        'Winter ants do not keep piles of food. Instead, some workers eat a lot and store it as fat in their bodies. Scientists call them "corpulents".',
        'A corpulent can store more than twice her own weight! Her belly swells so much that you can see the stretched skin between the plates.',
        'In summer, when nobody goes outside, the colony lives on this stored fat and uses it to raise the babies.',
      ],
    },
    {
      title: 'A backwards year',
      topic: 'wings',
      body: [
        'Most ants raise babies in spring and rest in winter. Winter ants do the opposite: they raise one batch of babies in summer, deep in the sealed nest.',
        'The new winged queens and males wait in the nest all winter and fly in late February to early April, before almost any other ant.',
      ],
    },
  ],
  fire: [
    {
      title: 'Meet the fire ant',
      topic: 'ant',
      body: [
        'Red imported fire ants (Solenopsis invicta) came to the USA from South America about 100 years ago. They live in lawns, fields and roadsides of the southern states.',
        'Workers are 2.4 to 6 mm long, reddish-brown with a darker belly, and come in many sizes. They sting, so never touch a fire ant mound!',
        'They eat almost anything: dead insects, live insects, seeds and sweet honeydew.',
      ],
    },
    {
      title: 'Huge, fast-growing colonies',
      topic: 'grow',
      body: [
        'A fire ant queen can lay up to 1,500 eggs a day. Her colony grows from a handful of tiny first workers to over 200,000 in about 4 to 6 years.',
        'An egg becomes an adult ant in about 3 to 5 weeks, much faster than a harvester ant.',
        'This colony is too big to show every ant, so each ant you see stands for many real ants. The panel in the corner says how many.',
      ],
    },
    {
      title: 'A mound that is a nursery',
      topic: 'rooms',
      body: [
        'The dome-shaped mound is full of tiny tunnels. It soaks up the sun like a solar heater.',
        'On warm days, the workers carry the eggs, larvae and pupae up into the warm mound so they grow faster. At night and on cold days they carry them back down.',
        'Underground there are hundreds of small rooms, each only about 5 square centimeters.',
      ],
    },
    {
      title: 'Teamwork for big meals',
      topic: 'trail',
      body: [
        'When a fire ant finds a big meal, like a dead grasshopper, she lays a strong scent trail home. Dozens of sisters follow it and carry the food back in pieces.',
        'Turn on "Scent trails" to watch them form.',
      ],
    },
  ],
  leafcutter: [
    {
      title: 'Meet the leafcutter ant',
      topic: 'ant',
      body: [
        'Texas leafcutter ants (Atta texana) live in east Texas and western Louisiana. A colony can have up to 2 million workers!',
        'Workers come in very different sizes, from tiny 2 mm gardeners to 12 mm soldiers. The queen is about 2 cm long.',
        'In summer they go out to cut leaves at night, when it is cooler.',
        'Leafcutter ants do not sting, but the big soldiers can give a hard bite. Watch them, and do not pick them up.',
      ],
    },
    {
      title: 'Ant farmers',
      topic: 'grow',
      body: [
        'Leafcutters do not eat the leaves they cut. They chew them into a paste and use it to grow a fungus in underground gardens.',
        'The babies eat only the fungus, and grown-ups also sip juice from the leaves they cut. Each ant colony has its own kind of fungus, which they have been farming for millions of years.',
        'When a young queen leaves to start a new colony, she carries a tiny piece of fungus from home in a pocket in her mouth.',
      ],
    },
    {
      title: 'Giant nests',
      topic: 'rooms',
      body: [
        'A big leafcutter nest can be 15 to 20 feet deep and spread over 50 to 80 feet. One nest that scientists dug up had 97 fungus gardens.',
        'Garden rooms are big and oval with a flat floor, much bigger than the rooms of other ants.',
        'The ants pile the dug-out sand in big mounds with many entrance holes.',
      ],
    },
    {
      title: 'Jobs by size',
      topic: 'jobs',
      body: [
        'The tiniest workers stay inside to tend the garden and the babies. Mid-sized workers cut and carry leaves. The giant soldiers guard the nest.',
        'Click on ants of different sizes and see what jobs they do.',
      ],
    },
  ],
};

/** "Measured or estimated?" in kid words, one plain line each. The detailed, cited list is SPECIES_NOTES. */
const KID_NOTES: Record<SpeciesId, { measured: string[]; guessed: string[]; leftOut: string[] }> = {
  harvester: {
    measured: ['The shape of the nest: spiral tunnels and flat rooms.', 'Big rooms near the top, small rooms deep down.', 'Bigger colonies dig bigger, deeper nests.', 'Where seeds, babies and old ants are kept.', 'When the winged ants fly away.'],
    guessed: ['How long eggs, larvae and pupae take to grow.', 'How long a worker lives.', 'How many seeds there are to find.'],
    leftOut: ['Animals that eat ants, and other ant colonies.'],
  },
  winter: {
    measured: ['How big the ants are and what color.', 'One very deep tunnel, more than 3 meters down.', 'They look for food in the cold months and rest in summer.', 'Some ants store food as fat in their own bodies.', 'What they eat.'],
    guessed: ['How long eggs, larvae and pupae take to grow.', 'How far apart the rooms are.'],
    leftOut: ['Real winter ant colonies can have more than one queen.', 'Ants that "milk" aphids for sweet honeydew.'],
  },
  fire: {
    measured: ['How big the ants are and how long babies take to grow.', 'How many eggs a queen lays and how big a colony gets.', 'Tiny first workers, and big workers later.', 'The size and shape of the mound and its rooms.', 'When the winged ants fly away.'],
    guessed: ['How deep the nest goes.', 'How much food there is.', 'How fast the mound grows.'],
    leftOut: ['Secret tunnels that foragers use to go far away.', 'Colonies with many queens.', 'Stings!'],
  },
  leafcutter: {
    measured: ['How big the ants are, from tiny gardeners to giant soldiers.', 'Colonies can have 2 million ants and dig 5 meters down.', 'Leaves feed a fungus garden.', 'They cut leaves at night in summer.', 'How many garden rooms a big nest has.'],
    guessed: ['How long babies take to grow and how long workers live.', 'How many eggs the queen lays.', 'How big the garden rooms are.'],
    leftOut: ['Trash rooms and garden cleaning.', 'Tiny ants that ride on the leaves.', 'Trails longer than a football field.'],
  },
};

/** One safety line for each kind of ant, shown when it is picked. */
export const STING_NOTE: Record<SpeciesId, string> = {
  harvester: 'Real harvester ants sting. Watch their mounds from a distance, and never touch them.',
  winter: 'Winter ants do not sting, but always watch wild ants without picking them up.',
  fire: 'Real fire ants sting, and their stings burn. Never touch a fire ant mound!',
  leafcutter: 'Leafcutter ants do not sting, but big soldiers bite hard. Watch them without touching.',
};

/** Harvester ant pages that are just as true for the other ants. */
const SHARED_TOPICS = ['lifecycle', 'jobs', 'dig', 'trail', 'rest'];

/** The fact pages for a species: its own pages first, then the shared ones. */
export function factsFor(species: SpeciesId): Fact[] {
  const own = species === 'harvester' ? FACTS.slice(0, -1) : SPECIES_FACTS[species];
  const shared = FACTS.filter((f) => SHARED_TOPICS.includes(f.topic) && !own.some((g) => g.topic === f.topic));
  const pages = [...own, ...shared];
  const k = KID_NOTES[species];
  pages.push({
    title: 'Measured or estimated?',
    topic: 'note',
    body: [
      'Scientists measured this:',
      ...k.measured.map((t) => '- ' + t),
      'We made a good guess about this:',
      ...k.guessed.map((t) => '- ' + t),
      'We left this out:',
      ...k.leftOut.map((t) => '- ' + t),
      'Teachers: the full list, with the studies each number comes from, is on the "Where these facts come from" page.',
    ],
  });
  pages.push({
    title: 'Compare the ants',
    topic: 'ant',
    body: SPECIES_LIST.map((id) => `${SPECIES[id].common} (${SPECIES[id].scientific}): ${SPECIES[id].tagline}`).concat(['Start a new colony from the menu to try another kind of ant.']),
  });
  pages.push(FACTS[FACTS.length - 1]);
  return pages;
}

/** The studies and web pages behind the numbers, by the codes used in SPECIES_NOTES (src/sim/species.ts). */
const CITATIONS: Record<string, { text: string; url: string }> = {
  T04: { text: 'Tschinkel, W.R. (2004). The nest architecture of the Florida harvester ant, Pogonomyrmex badius. Journal of Insect Science 4:21.', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC528881/' },
  UF: { text: 'University of Florida / IFAS Featured Creatures: Florida harvester ant, Pogonomyrmex badius.', url: 'https://ask.ifas.ufl.edu/publication/IN536' },
  AW: { text: 'AntWiki: Pogonomyrmex badius.', url: 'https://antwiki.org/wiki/Pogonomyrmex_badius' },
  T15: { text: 'Tschinkel, W.R. (2015). The architecture of subterranean ant nests. Journal of Insect Science 15:4.', url: 'https://www.bio.fsu.edu/~tschink/publications/2015-beauty.pdf' },
  T87: { text: 'Tschinkel, W.R. (1987). Seasonal life history and nest architecture of a winter-active ant, Prenolepis imparis. Insectes Sociaux 34:143-164.', url: 'https://scilit.com/publications/85c0a04a0f9ff6d00083cb1562f3d832' },
  FCW: { text: 'University of Florida / IFAS Featured Creatures: winter ant, Prenolepis imparis.', url: 'https://edis.ifas.ufl.edu/publication/IN1168' },
  T88: { text: 'Tschinkel, W.R. (1988). Colony growth and the ontogeny of worker polymorphism in the fire ant, Solenopsis invicta. Behavioral Ecology and Sociobiology 22:103-115.', url: 'https://www.bio.fsu.edu/~tschink/publications/1988-1.pdf' },
  C02: { text: 'Cassill, D., Tschinkel, W.R. & Vinson, S.B. (2002). Nest complexity, group size and brood rearing in the fire ant, Solenopsis invicta. Insectes Sociaux 49:158-163.', url: 'https://www.bio.fsu.edu/~tschink/publications/2002-1.pdf' },
  FCF: { text: 'University of Florida / IFAS Featured Creatures: red imported fire ant, Solenopsis invicta.', url: 'https://edis.ifas.ufl.edu/publication/IN352' },
  MS: { text: 'Mississippi State University Extension: Fire ant biology.', url: 'https://extension.msstate.edu/insects/fire-ants/fire-ant-biology' },
  UCM: { text: 'UC IPM (University of California): Red imported fire ant mounds.', url: 'https://ipm.ucanr.edu/TOOLS/ANTKEY/rifamnd.html' },
  M06: { text: 'Moser, J.C. et al. (2006). Complete excavation and mapping of a Texas leafcutting ant nest. Annals of the Entomological Society of America 99:891-897.', url: 'https://research.fs.usda.gov/treesearch/24692' },
  TAM: { text: 'Texas A&M AgriLife Extension: Texas leaf cutting ant.', url: 'https://citybugs.tamu.edu/?p=331' },
  F17: { text: 'Forti, L.C. et al. (2017). Nest architecture of Atta capiguara. Insects 8:39.', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5492053/' },
  A18: { text: 'Aguilar, J. et al. (2018). Collective clog control: Optimizing traffic flow in confined biological and robophysical excavation (fire ants at work). Science 361:672-677.', url: 'https://par.nsf.gov/biblio/10074271' },
  M15: { text: 'Monaenkova, D. et al. (2015). Behavioral and mechanical determinants of collective subsurface nest excavation (ants dig deeper in moist soil). Journal of Experimental Biology 218:1295-1305.', url: 'https://cbid.gatech.edu/wp-content/uploads/2018/04/Monaenkova-2015.pdf' },
};
/** Used for every kind of ant: digging without traffic jams, and damp soil. */
const DIGGING = ['A18', 'M15'];

/** The sources a species' notes cite, then the ones about digging. */
export function sourcesFor(species: SpeciesId): { text: string; url: string }[] {
  const cited = [...SPECIES_NOTES[species].sourced.join(' ').matchAll(/\[([A-Z0-9, ]+)\]/g)].flatMap((m) => m[1].split(', '));
  if (species === 'harvester') cited.push('AW');
  return [...new Set([...cited, ...DIGGING])].map((code) => CITATIONS[code]);
}
