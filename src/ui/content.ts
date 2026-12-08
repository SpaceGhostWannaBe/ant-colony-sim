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
  [Caste.Male]: { name: 'Winged male', text: 'Males only live a short time. Their one job is to mate with a young queen from another colony.' },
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
  icon: string;
  body: string[];
}

export const FACTS: Fact[] = [
  {
    title: 'Meet the Florida harvester ant',
    icon: 'ant',
    body: [
      'The ants in this simulation are Florida harvester ants (Pogonomyrmex badius). They live in sandy places in the southeastern United States.',
      'They are dark rusty red and about 6 to 9 mm long, a little longer than a grain of rice.',
      'They are called harvester ants because they collect and store seeds, like farmers harvesting a crop.',
    ],
  },
  {
    title: 'A slice of the nest',
    icon: 'slice',
    body: [
      'You are looking at a thin slice through the ground, like an ant farm. Real nests are 3D: the tunnel spirals down like a corkscrew, and rooms stick out from it.',
      'Rooms near the top are the biggest. As the ants make a room bigger, it grows extra "lobes", like the fingers of a glove.',
      'Scientists learned the shape of real nests by pouring melted metal or plaster into them and digging up the cast.',
      'Big colonies have nests up to 3 meters deep. That is taller than a basketball hoop!',
    ],
  },
  {
    title: 'The queen',
    icon: 'queen',
    body: [
      'Every colony starts with one young queen. After her mating flight she breaks off her wings, digs a tunnel and seals herself in.',
      'She raises her first daughters alone, using the fat stored in her body. These first workers are extra small.',
      'The queen lays every egg in the colony. Colonies have been seen to live almost 20 years.',
    ],
  },
  {
    title: 'Growing up: egg, larva, pupa, adult',
    icon: 'lifecycle',
    body: [
      'Ants go through complete metamorphosis, just like butterflies.',
      'Egg (about 2 weeks) → larva, a hungry grub that the nurses feed (about 2 to 3 weeks) → pupa, which looks like a pale ant and does not eat (about 2 weeks) → adult.',
      'New adults are pale and soft. They get darker over a few days. Look for light-colored ants in the nursery!',
    ],
  },
  {
    title: 'Jobs change with age',
    icon: 'jobs',
    body: [
      'Young ants work as nurses deep in the nest. Middle-aged ants store seeds and dig. The oldest ants become foragers and go outside.',
      'This is why scientists find young ants deep down and old ants near the top of the nest.',
      'Ants also pick up jobs they find nearby, so the colony can change plans quickly.',
    ],
  },
  {
    title: 'Digging without traffic jams',
    icon: 'dig',
    body: [
      'Tunnels are only about 1 cm wide, just enough for two ants to pass.',
      'Scientists found that only a few ants do most of the digging. If too many crowd the end of a tunnel, they get stuck. So when it is crowded, an ant often turns around and lets others work.',
      'Each ant carries out sand one grain-load at a time and drops it on the mound.',
    ],
  },
  {
    title: 'Rooms at different depths',
    icon: 'rooms',
    body: [
      'Rooms near the top are the biggest, about 5 times larger than rooms near the bottom. They are about 1 cm tall.',
      'Seeds are stored about 40 to 100 cm deep. Eggs, larvae and pupae are kept in the deepest part of the nest.',
      'Turn on "Room names" to see what each room is used for.',
    ],
  },
  {
    title: 'A bigger colony digs a bigger nest',
    icon: 'grow',
    body: [
      'When a colony has 10 times more workers, its rooms add up to about 7 to 8 times more space, and the nest gets about 2 and a half times deeper.',
      'Big colonies add more spiral tunnels side by side. This simulation lets the colony keep growing as long as it has food.',
    ],
  },
  {
    title: 'Scent trails',
    icon: 'trail',
    body: [
      'When a forager finds lots of seeds, she lays a trail of scent (pheromone) on the way home. Other ants follow the scent to the seeds.',
      'The scent fades away over time, so old trails disappear when the seeds are gone.',
      'Turn on "Scent trails" to see them as purple lines on the ground.',
    ],
  },
  {
    title: 'Lazy ants?',
    icon: 'rest',
    body: [
      'At any moment, many ants in a colony are resting. Scientists think resting ants are a backup team that can jump in when there is extra work.',
      'Look at the "Resting" number in the ant counts to see how many are taking a break.',
    ],
  },
  {
    title: 'Mating flights',
    icon: 'wings',
    body: [
      'When a colony is big, it raises winged young queens and males in spring.',
      'On a warm afternoon after rain in summer, they fly out of the nest and meet winged ants from other colonies.',
      'Most never make it, but a lucky few young queens land and start brand new colonies.',
    ],
  },
  {
    title: 'How this simulation is different from real life',
    icon: 'note',
    body: [
      'Time is sped up a lot. One day takes 80 seconds at normal speed. Each trip an ant makes stands for many real trips.',
      'The world is a flat slice, not 3D, and some numbers (how long ants live, how fast they grow) are good estimates, not exact.',
      'Ants do not really have names or numbers, and real colonies face more dangers, like other ant colonies, lizards and floods.',
    ],
  },
];

export const SOURCES = [
  'Tschinkel, W.R. (2004). The nest architecture of the Florida harvester ant, Pogonomyrmex badius. Journal of Insect Science 4:21.',
  'Aguilar, J. et al. (2018). Collective clog control: Optimizing traffic flow in confined biological and robophysical excavation. Science 361:672-677.',
  'University of Florida / IFAS Featured Creatures: Florida harvester ant, Pogonomyrmex badius.',
  'AntWiki: Pogonomyrmex badius.',
];

export const QUESTIONS = [
  'How deep is the nest today? Use the ruler on the left side. Check again in a week. How much deeper did it get?',
  'Find the queen. Which room is she in? How deep is it?',
  'Count the eggs, larvae and pupae in one nursery room. Which stage do you see the most?',
  'Click on 5 ants. Write down each ant\'s age and job. Do older ants do different jobs than young ones?',
  'Watch a digger. Where does she take the sand?',
  'Turn on Scent trails. Where are the foragers going? Why do you think they go there?',
  'Look at the colony chart. When does the colony grow fastest? What happens in winter?',
  'Compare a room near the top with a room near the bottom. Which is bigger?',
];
