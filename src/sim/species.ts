// Species profiles. Everything that differs between kinds of ants lives here,
// so the simulation core (sim.ts, nest.ts) can run any of them.
//
// Each number is tagged in `sourced` or `estimated` (see SPECIES_NOTES) so the
// app and the README can say which values come from studies and which are
// educated guesses tuned for a classroom.
//
// Sources
//  [T04]  Tschinkel 2004, nest architecture of Pogonomyrmex badius. J Insect Sci 4:21.
//  [T15]  Tschinkel 2015, the architecture of subterranean ant nests. J Insect Sci 15:4.
//  [T87]  Tschinkel 1987, seasonal life history and nest architecture of Prenolepis imparis. Insectes Soc 34:143.
//  [FCW]  UF/IFAS Featured Creatures, winter ant (IN1168).
//  [T88]  Tschinkel 1988, colony growth and worker polymorphism in Solenopsis invicta. Behav Ecol Sociobiol 22:103.
//  [C02]  Cassill, Tschinkel & Vinson 2002, nest complexity and brood rearing in the fire ant. Insectes Soc 49:158.
//  [FCF]  UF/IFAS Featured Creatures, red imported fire ant (IN352).
//  [MS]   Mississippi State Extension, fire ant biology.
//  [M06]  Moser et al. 2006, complete excavation of a Texas leafcutting ant nest. Ann Entomol Soc Am 99:891.
//  [TAM]  Texas A&M AgriLife, Texas leafcutting ant fact sheet.
//  [F17]  Forti et al. 2017, nest architecture of Atta capiguara. Insects 8:39.
//  [UF]   UF/IFAS Featured Creatures, Florida harvester ant.

import { DAYS_PER_YEAR } from './constants';

export type SpeciesId = 'harvester' | 'winter' | 'fire' | 'leafcutter';
export type FoodKind = 'seed' | 'honeydew' | 'prey' | 'leaf';

export interface AntColors {
  body: string;
  dark: string;
  light: string;
  gaster: string;
  legs: string;
}

export interface SpeciesProfile {
  id: SpeciesId;
  common: string;
  scientific: string;
  /** One line for the start screen. */
  tagline: string;

  // ---- Bodies ----
  /** Body length in mm of a minor worker, major worker, queen and male. */
  len: { minor: number; major: number; queen: number; male: number };
  /** Head size relative to the default look. */
  majorHead: number;
  /** Waist segments: 2 for myrmicines (harvester, fire ant, leafcutter), 1 for formicines (winter ant). */
  nodes: 1 | 2;
  /** Spines on the back (leafcutters). */
  spines: boolean;
  colors: { worker: AntColors; queen: AntColors; male: AntColors };
  /** Size spread of minor workers: each ant gets a factor in [min,max]. */
  minorSize: [number, number];
  majorSize: [number, number];
  /** Fraction of new workers that are majors in a large colony, and when majors start. */
  majorFrac: number;
  majorFrom: number;
  majorName: string;

  // ---- Nest ----
  nest: {
    /** Shaft radius in mm (shafts are about twice this wide). */
    shaftR: number;
    /** Room ceiling radius in mm; 'oval' rooms bulge up to roomH in the middle. */
    roomR: number;
    roomShape: 'flat' | 'oval';
    roomH: number;
    /** Helix radius range for shafts (mm); small values give nearly straight shafts. */
    helixR: [number, number];
    /** Descent angle near the surface and deep down (degrees). */
    angleTop: number;
    angleDeep: number;
    /** Sideways wander of a shaft (mm per mm of depth). */
    lean: number;
    /** No rooms are dug shallower than this (mm) once the colony is grown. */
    roomMinDepth: number;
    /** Gap between rooms near the top and deep down (mm). */
    spacingTop: number;
    spacingDeep: number;
    /** Room length near the top and deep down, in mm, for a mid-sized colony. */
    lenTop: number;
    lenDeep: number;
    /** 'top': biggest rooms near the top. 'middle': smallest at both ends [T87]. 'even': same size [C02]. */
    lenProfile: 'top' | 'middle' | 'even';
    /** Lobes per room near the top, middle and deep. */
    lobes: [number, number, number];
    /** Depth = depthK * workers^depthExp (mm), capped at maxDepth. */
    depthK: number;
    depthExp: number;
    maxDepth: number;
    /** Total room length = areaK * workers^areaExp (mm of room in this slice). */
    areaK: number;
    areaExp: number;
    /** Workers at which extra shafts appear, then one more every `seriesEvery`. */
    seriesAt: number[];
    seriesEvery: number;
    /** Horizontal gap between shafts (mm). */
    seriesGap: [number, number];
    /** Where branch shafts leave the first one (mm deep). */
    branchDepth: [number, number];
    /** 'disc': low and wide. 'dome': tall and rounded. 'crater': a small ring. 'heap': a crater ring that grows huge. */
    mound: 'disc' | 'dome' | 'crater' | 'heap';
    /** Mound sand stays this far from the entrance (mm). */
    moundClear: number;
    /** Fire ants: the dome sits this far from the forage exit, over the nest. */
    domeOffset: number;
    /** Charcoal and pebbles on the mound (harvesters). */
    charcoal: boolean;
  };

  // ---- Life cycle (days) ----
  life: {
    egg: number;
    larva: number;
    pupa: number;
    feeds: number;
    workerLife: [number, number]; // mean, sd for minors
    majorLife: [number, number];
    maleLife: number;
    /** The first workers, raised by the queen alone: what scientists call them, and their life compared with later workers. */
    firstWorkers: 'nanitic' | 'minim';
    firstWorkerLife: number;
    /** Chance each day that a forager outside is lost to predators or heat (an estimate). */
    forageRisk: number;
    foundingEggs: number;
    queenMax: number; // eggs per day, top rate
    /** Eggs per day = 1.5 + perWorker * workers (before season and food). */
    perWorker: number;
    /** Real workers needed before winged queens and males are raised. */
    alatesFrom: number;
    alateChance: number;
  };

  // ---- Seasons (day of year; 0 = Jan 1) ----
  season: {
    /** Is the colony active outside today? */
    forageDays: (doy: number) => boolean;
    /** Time-of-day window for foraging (0..1), may depend on the date. */
    forageHours: (doy: number, t: number) => boolean;
    /** How fast the queen lays, 0..1, by date. */
    brood: (doy: number) => number;
    /** The colony is sealed in and resting deep (winter for harvesters, summer for winter ants). */
    dormant: (doy: number) => boolean;
    /** Winged ants are raised in this window... */
    alatesRaised: (doy: number) => boolean;
    /** ...and fly in this window. */
    flightDays: (doy: number) => boolean;
    /** Time of day of mating flights (0..1) and whether rain is needed first. */
    flightTime: number;
    flightNeedsRain: boolean;
    /** Fewest days between two mating flights. */
    flightGap: number;
    foundingDoy: number;
    /** Built for the cold: a cold snap does not slow these ants down [FCW]. */
    coldHardy: boolean;
    /** What the resting season is called. */
    restName: 'winter rest' | 'summer rest';
    /** Brood is carried up to warm rooms on warm days (fire ants) [C02]. */
    warmBrood: boolean;
  };

  // ---- Food ----
  food: {
    kind: FoodKind;
    /** Words used in the app. */
    item: string; // "seed"
    items: string; // "seeds"
    storeName: string; // HUD label
    /** What the "Drop food" tool puts down for this species, and how many loads it makes. */
    drop: { name: string; loads: number };
    /** Items made per plant (or patch) per day in the growing season. */
    rate: number;
    /** Items come in clumps (a dead insect is many loads) [recruitment]. */
    clump: [number, number];
    /** Fraction of surface items lost per day. */
    surfaceLoss: number;
    /** Fraction of stored food that spoils per day. */
    storeLoss: number;
    /** How long a load takes to pick up / cut (steps). */
    pickTime: number;
    /** Foraging distance multiplier. */
    range: number;
    /** Food each worker eats per day, in loads. */
    eat: number;
    /** Days of food the colony likes to keep before laying at full speed. */
    reserveDays: number;
    /** Leafcutters: stored loads are leaves that turn into fungus. */
    garden: boolean;
    /** Winter ants: food is stored inside corpulent workers, not in piles. */
    living: boolean;
  };

  /** Room names shown on labels, by role. */
  roles: { entry: string; rest: string; granary: string; nursery: string; queen: string };
  /** Diary notes: when the first major is born, and on set days of the year. */
  news: { major: string; seasons: [doy: number, text: string][] };
  /** A big colony to visit: real workers and age in years. */
  big: { workers: number; years: number; doy: number };
}

const RED: AntColors = { body: '#9a3a20', dark: '#5c1e10', light: '#c8613a', gaster: '#7a2a18', legs: '#4a180c' };
const RED_Q: AntColors = { body: '#8a321b', dark: '#4e170b', light: '#bf5a35', gaster: '#6a2414', legs: '#3f140a' };
const BLACK_M: AntColors = { body: '#2c2422', dark: '#151010', light: '#5a4a44', gaster: '#3a2e2a', legs: '#120d0c' };

/** Deep winter in Florida: brood grows slowly and most ants stay in. */
export const coldMonths = (doy: number) => doy >= 335 || doy < 52;

const inRange = (d: number, a: number, b: number) => (a <= b ? d >= a && d <= b : d >= a || d <= b);

export const SPECIES: Record<SpeciesId, SpeciesProfile> = {
  harvester: {
    id: 'harvester',
    common: 'Florida harvester ant',
    scientific: 'Pogonomyrmex badius',
    tagline: 'Seed farmers that dig a deep spiral nest and keep seed pantries.',
    len: { minor: 7, major: 9, queen: 11, male: 8 },
    majorHead: 1,
    nodes: 2,
    spines: false,
    colors: { worker: RED, queen: RED_Q, male: BLACK_M },
    minorSize: [0.92, 1.05],
    majorSize: [1, 1.05],
    majorFrac: 0.08,
    majorFrom: 150,
    majorName: 'major',
    nest: {
      // Shafts are ~1 cm across, and rooms ~1 cm tall whatever their floor area [T04].
      shaftR: 5, roomR: 5, roomShape: 'flat', roomH: 10,
      helixR: [20, 30], angleTop: 20, angleDeep: 70, lean: 0.12,
      roomMinDepth: 0, spacingTop: 28, spacingDeep: 248,
      lenTop: 260, lenDeep: 45, lenProfile: 'top', lobes: [3, 2, 1],
      // Depth rises ~2.4x and room area ~7.5x per 10x workers; ~5,000 workers dig
      // ~2.7 m deep, and mature nests reach ~3 m [T04]. The area scale is larger
      // than a true 2D slice would hold, so every ant has room to rest.
      depthK: 106, depthExp: 0.38, maxDepth: 3200,
      areaK: 20, areaExp: 0.875,
      // The 2nd, 3rd and 4th shaft appear at these sizes [T04]; after that the sim keeps adding one.
      seriesAt: [1700, 3200, 4600, 5000], seriesEvery: 1500,
      seriesGap: [380, 520], branchDepth: [130, 380],
      mound: 'disc', moundClear: 7, domeOffset: 0, charcoal: true,
    },
    life: {
      // Typical for seed-harvesting ants, tuned so a class can watch the colony grow.
      egg: 12, larva: 16, pupa: 14, feeds: 3,
      workerLife: [260, 60], majorLife: [260, 60], maleLife: 60,
      firstWorkers: 'nanitic', firstWorkerLife: 0.6, forageRisk: 0.006,
      foundingEggs: 14, queenMax: 45, perWorker: 0.012,
      alatesFrom: 1100, alateChance: 0.18,
    },
    season: {
      forageDays: (d) => !coldMonths(d),
      forageHours: (_d, t) => t > 0.25 && t < 0.74,
      brood: (d) => (coldMonths(d) ? 0 : d < 90 ? 0.5 : d > 300 ? 0.15 : d > 240 ? 1 - (0.85 * (d - 240)) / 60 : 1),
      dormant: coldMonths,
      alatesRaised: (d) => d >= 60 && d <= 165,
      // June to October, in the afternoon after rain [UF].
      flightDays: (d) => d >= 152 && d <= 300,
      flightTime: 0.6, flightNeedsRain: true, flightGap: 8,
      foundingDoy: 172,
      warmBrood: false, coldHardy: false, restName: 'winter rest',
    },
    food: {
      kind: 'seed', item: 'seed', items: 'seeds', storeName: 'Seeds', drop: { name: 'handful of seeds', loads: 24 },
      rate: 9, clump: [1, 1], surfaceLoss: 0.05, storeLoss: 0, pickTime: 25, range: 1,
      eat: 0.012, reserveDays: 100, garden: false, living: false,
    },
    roles: { entry: 'Top room', rest: 'Resting room', granary: 'Seed pantry', nursery: 'Nursery', queen: "Queen's room" },
    news: {
      major: 'A big-headed "major" worker was born. Majors crack open tough seeds.',
      seasons: [
        [335, 'Winter is here. The ants stay deep in the nest, the queen stops laying eggs and work slows down.'],
        [60, 'Spring! The ants become busy again.'],
      ],
    },
    big: { workers: 1400, years: 3, doy: 100 },
  },

  winter: {
    id: 'winter',
    common: 'Winter ant',
    scientific: 'Prenolepis imparis',
    tagline: 'Out in the cold months, sealed deep underground all summer, with "living pantry" ants.',
    len: { minor: 3.8, major: 3.8, queen: 8, male: 3.5 },
    majorHead: 1,
    nodes: 1,
    spines: false,
    colors: {
      worker: { body: '#8a5a34', dark: '#4a2c16', light: '#b88456', gaster: '#4e3220', legs: '#5a3a22' },
      queen: { body: '#a0522d', dark: '#5a2a14', light: '#c97a4c', gaster: '#6a3a22', legs: '#4a2414' },
      male: BLACK_M,
    },
    minorSize: [0.85, 1.15],
    majorSize: [1, 1],
    majorFrac: 0,
    majorFrom: 1e9,
    majorName: 'worker',
    nest: {
      shaftR: 3, roomR: 3, roomShape: 'flat', roomH: 6,
      helixR: [3, 6], angleTop: 75, angleDeep: 86, lean: 0.06,
      roomMinDepth: 600, spacingTop: 140, spacingDeep: 220,
      lenTop: 120, lenDeep: 120, lenProfile: 'middle', lobes: [2, 2, 2],
      depthK: 162, depthExp: 0.38, maxDepth: 3700,
      areaK: 9, areaExp: 0.875,
      seriesAt: [6000], seriesEvery: 6000,
      seriesGap: [300, 420], branchDepth: [300, 600],
      mound: 'crater', moundClear: 4, domeOffset: 0, charcoal: false,
    },
    life: {
      egg: 14, larva: 22, pupa: 16, feeds: 3,
      // Workers may live up to two years: a year as a living pantry, then a year foraging [FCW].
      workerLife: [560, 110], majorLife: [560, 110], maleLife: 200,
      // First workers are short-lived, but not in winter ants. Few predators are about in the cold months.
      firstWorkers: 'nanitic', firstWorkerLife: 1, forageRisk: 0.0025,
      foundingEggs: 10, queenMax: 25, perWorker: 0.03,
      alatesFrom: 400, alateChance: 0.2,
    },
    season: {
      // Florida foragers are out from November to early April [FCW].
      forageDays: (d) => inRange(d, 305, 100),
      forageHours: (_d, t) => t > 0.3 && t < 0.72,
      // One brood a year, raised underground in summer from stored fat [FCW, T87].
      brood: (d) => (inRange(d, 110, 240) ? 1 : 0),
      dormant: (d) => inRange(d, 130, 290),
      alatesRaised: (d) => inRange(d, 200, 240),
      // Winged ants wait all winter and fly in late February to early April [FCW].
      flightDays: (d) => inRange(d, 50, 100),
      flightTime: 0.5, flightNeedsRain: false, flightGap: 10,
      foundingDoy: 75,
      warmBrood: false, coldHardy: true, restName: 'summer rest',
    },
    food: {
      kind: 'honeydew', item: 'drop of honeydew', items: 'food', storeName: 'Stored fat', drop: { name: 'drop of sugar water', loads: 20 },
      rate: 10, clump: [1, 4], surfaceLoss: 0.15, storeLoss: 0, pickTime: 40, range: 0.7,
      eat: 0.006, reserveDays: 200, garden: false, living: true,
    },
    roles: { entry: 'Top room', rest: 'Resting room', granary: 'Living pantry', nursery: 'Nursery', queen: "Queen's room" },
    news: {
      major: 'A big worker was born.',
      seasons: [
        [130, 'It is getting hot. Winter ants close up their nest and rest deep underground until fall. The queen lays her eggs now.'],
        [305, 'Cool weather is back! The winter ants open their nest and go out to find food.'],
        [45, 'The winged ants are getting ready. Winter ants are the first ants of the year to fly.'],
      ],
    },
    big: { workers: 2000, years: 5, doy: 320 },
  },

  fire: {
    id: 'fire',
    common: 'Red imported fire ant',
    scientific: 'Solenopsis invicta',
    tagline: 'Huge, fast-growing colonies with a dome mound used as a brood warmer.',
    len: { minor: 3, major: 5.5, queen: 7, male: 6 },
    majorHead: 1.25,
    nodes: 2,
    spines: false,
    colors: {
      worker: { body: '#a8452a', dark: '#5e2214', light: '#d06a44', gaster: '#2a1c18', legs: '#5a2414' },
      queen: { body: '#9a3e24', dark: '#561e10', light: '#c4603c', gaster: '#2a1c18', legs: '#4a1c10' },
      male: BLACK_M,
    },
    minorSize: [0.8, 1.15],
    majorSize: [0.85, 1.15],
    majorFrac: 0.35,
    majorFrom: 2000,
    majorName: 'major',
    nest: {
      shaftR: 3, roomR: 4, roomShape: 'flat', roomH: 8,
      helixR: [3, 8], angleTop: 60, angleDeep: 82, lean: 0.15,
      roomMinDepth: 100, spacingTop: 30, spacingDeep: 45,
      lenTop: 34, lenDeep: 30, lenProfile: 'even', lobes: [1, 1, 0],
      depthK: 12.6, depthExp: 0.38, maxDepth: 1500,
      areaK: 0.35, areaExp: 0.875,
      seriesAt: [400, 2000, 8000, 20000, 50000], seriesEvery: 40000,
      seriesGap: [70, 110], branchDepth: [60, 200],
      mound: 'dome', moundClear: 3, domeOffset: 280, charcoal: false,
    },
    life: {
      egg: 9, larva: 9, pupa: 12, feeds: 3,
      workerLife: [80, 20], majorLife: [150, 30], maleLife: 60,
      firstWorkers: 'minim', firstWorkerLife: 0.6, forageRisk: 0.006,
      foundingEggs: 15, queenMax: 1500, perWorker: 0.03,
      alatesFrom: 6000, alateChance: 0.08,
    },
    season: {
      forageDays: (d) => !(d >= 345 || d < 40),
      // In midsummer they avoid the hot middle of the day.
      forageHours: (d, t) => (inRange(d, 150, 250) ? t < 0.42 || t > 0.66 : t > 0.27 && t < 0.78),
      brood: (d) => (d >= 345 || d < 40 ? 0.15 : 1),
      dormant: () => false,
      alatesRaised: (d) => inRange(d, 60, 240),
      // Several flights a year, spring to fall, around midday after rain [FCF].
      flightDays: (d) => inRange(d, 90, 290),
      flightTime: 0.5, flightNeedsRain: true, flightGap: 25,
      foundingDoy: 130,
      warmBrood: true, coldHardy: false, restName: 'winter rest',
    },
    food: {
      kind: 'prey', item: 'piece of food', items: 'food', storeName: 'Food', drop: { name: 'dead cricket', loads: 30 },
      rate: 12, clump: [4, 12], surfaceLoss: 0.2, storeLoss: 0.08, pickTime: 30, range: 0.5,
      eat: 0.01, reserveDays: 12, garden: false, living: false,
    },
    roles: { entry: 'Mound room', rest: 'Resting room', granary: 'Food room', nursery: 'Nursery', queen: "Queen's room" },
    news: {
      major: 'A big "major" worker was born. Majors help carry big food and guard the nest.',
      seasons: [
        [345, 'Cold weather. Fire ants stay deep in the nest and the queen slows down.'],
        [60, 'Spring! On warm days the workers carry the brood up into the mound to warm it.'],
      ],
    },
    big: { workers: 100000, years: 3, doy: 110 },
  },

  leafcutter: {
    id: 'leafcutter',
    common: 'Texas leafcutter ant',
    scientific: 'Atta texana',
    tagline: 'Farmers that cut leaves to grow a fungus garden, with tiny gardeners and giant soldiers.',
    len: { minor: 6, major: 12, queen: 19, male: 14 },
    majorHead: 1.7,
    nodes: 2,
    spines: true,
    colors: {
      worker: { body: '#9a4a24', dark: '#552810', light: '#c47040', gaster: '#7a3a1c', legs: '#4e240e' },
      queen: { body: '#7a3518', dark: '#42190a', light: '#a85a30', gaster: '#5e2810', legs: '#3a160a' },
      male: { body: '#6a3016', dark: '#3a160a', light: '#94502a', gaster: '#4e2410', legs: '#2e1208' },
    },
    // Minima gardeners are a third the length of media foragers [TAM].
    minorSize: [0.35, 1.05],
    majorSize: [0.9, 1.1],
    majorFrac: 0.03,
    majorFrom: 20000,
    majorName: 'soldier',
    nest: {
      shaftR: 6, roomR: 8, roomShape: 'oval', roomH: 110,
      helixR: [3, 8], angleTop: 45, angleDeep: 80, lean: 0.1,
      roomMinDepth: 120, spacingTop: 260, spacingDeep: 320,
      lenTop: 260, lenDeep: 220, lenProfile: 'even', lobes: [0, 0, 0],
      depthK: 24, depthExp: 0.38, maxDepth: 6200,
      areaK: 1.1, areaExp: 0.6,
      seriesAt: [8000, 30000, 80000, 200000], seriesEvery: 250000,
      seriesGap: [700, 1000], branchDepth: [200, 700],
      mound: 'heap', moundClear: 14, domeOffset: 0, charcoal: false,
    },
    life: {
      egg: 20, larva: 20, pupa: 12, feeds: 3,
      workerLife: [120, 40], majorLife: [200, 50], maleLife: 60,
      firstWorkers: 'nanitic', firstWorkerLife: 0.6, forageRisk: 0.006,
      foundingEggs: 20, queenMax: 20000, perWorker: 0.03,
      alatesFrom: 50000, alateChance: 0.05,
    },
    season: {
      forageDays: (d) => !(d >= 355 || d < 30),
      // In summer they forage at night; the rest of the year in the cool part of the day [TAM].
      forageHours: (d, t) => (inRange(d, 150, 260) ? t < 0.24 || t > 0.8 : t > 0.3 && t < 0.75),
      brood: (d) => (d >= 355 || d < 30 ? 0.4 : 1),
      dormant: () => false,
      alatesRaised: (d) => inRange(d, 20, 120),
      // Flights on clear nights in April to June [TAM].
      flightDays: (d) => inRange(d, 91, 181),
      flightTime: 0.12, flightNeedsRain: false, flightGap: 15,
      foundingDoy: 120,
      warmBrood: false, coldHardy: false, restName: 'winter rest',
    },
    food: {
      kind: 'leaf', item: 'piece of leaf', items: 'leaves', storeName: 'Fungus', drop: { name: 'pile of leaves', loads: 24 },
      rate: 175, clump: [3, 8], surfaceLoss: 0.5, storeLoss: 0.03, pickTime: 70, range: 0.9,
      eat: 0.012, reserveDays: 15, garden: true, living: false,
    },
    roles: { entry: 'Leaf drop room', rest: 'Resting room', granary: 'Fungus garden', nursery: 'Garden nursery', queen: "Queen's garden" },
    news: {
      major: 'A giant soldier was born! Soldiers guard the nest with huge, strong jaws.',
      seasons: [
        [150, 'Summer is hot, so leafcutters now go out to cut leaves at night.'],
        [355, 'Cool weather slows the colony down.'],
      ],
    },
    big: { workers: 200000, years: 4, doy: 110 },
  },
};

export const SPECIES_LIST: SpeciesId[] = ['harvester', 'winter', 'fire', 'leafcutter'];

/** The profile a state runs with (older saves have no species field). */
export function sp(s: { species?: SpeciesId }): SpeciesProfile {
  return SPECIES[s.species ?? 'harvester'] ?? SPECIES.harvester;
}

/** Which numbers are measured in studies, and which are estimates, per species. */
export const SPECIES_NOTES: Record<SpeciesId, { sourced: string[]; estimated: string[]; notModelled: string[] }> = {
  harvester: {
    sourced: [
      'Spiral shafts that steepen from about 20° to 70°, rooms about 1 cm tall [T04]',
      'Top rooms 5-6 times bigger than deep ones, lobed rooms, room spacing 2-4 cm at the top and 20-30 cm deep [T04]',
      'Nest area and depth grow with workers (exponents 0.875 and 0.38), extra shafts at 1,700 / 3,200 / 4,600 / 5,000 workers [T04]',
      'Seeds stored 40-100 cm down, brood in the bottom third, old workers near the top [T04]',
      'Mating flights June to October after rain, charcoal on the nest disc [UF]',
    ],
    estimated: ['Egg, larva and pupa times, worker lifespan, egg-laying rate', 'How far shafts lean and how far apart extra shafts sit', 'Seed supply'],
    notModelled: ['Predators and rival colonies'],
  },
  winter: {
    sourced: [
      'Workers 3-4.5 mm, brown with a darker head and gaster; queens 7-8.5 mm; males black [FCW]',
      'One main vertical shaft down to about 3.6 m, no rooms above 60 cm, smallest rooms at the top and bottom [FCW, T87]',
      'Young and corpulent workers live in the deepest rooms [FCW]',
      'Foraging from November to early April; sealed in through the hot months [FCW]',
      'One brood a year; young workers stay inside for about 10 months; winged ants overwinter and fly late February to early April [FCW]',
      '"Corpulent" workers store fat in their bodies (more than twice their weight) [FCW, T87]',
      'Colonies of a few thousand workers; workers can live up to 2 years [FCW]',
      'Diet: honeydew, nectar, dead insects and worms [FCW]',
    ],
    estimated: ['Egg, larva and pupa times, egg-laying rate', 'Room spacing and room length', 'How fast the nest deepens with colony size', 'How much honeydew foragers bring in, and how much safer it is to forage in the cold (few predators are active)', 'Average worker life of about 1.5 years (the source gives up to 2 years)'],
    notModelled: ['Several queens per colony (the sim shows one)', 'Aphid herding: honeydew just appears near plants'],
  },
  fire: {
    sourced: [
      'Workers 2.4-6 mm, red-brown with a dark gaster, many sizes in one colony [FCF]',
      'Egg 8-10 days, larva 6-12 days, pupa 9-16 days [FCF]; workers replaced about 3.5 times a year, so they live about 100 days on average [T88]',
      'Queens lay up to 1,500 eggs a day; mature colonies of 220,000-240,000 workers [FCF, T88]',
      'First workers are tiny "minims"; majors appear later and make up about 35% of a big colony [T88]',
      'Rooms of about 5 cm², 10-80 cm deep, about the same size at every depth [C02]',
      'The mound is a sun-warmed nursery; brood is carried up into it on warm days [C02, T15]',
      'A big mound is a rounded dome about 46 cm across and 20-30 cm tall [UCM]',
      'Foraging tunnels exit 1.5-6 m from the mound [MS]; flights from spring to fall, around midday after rain [FCF]',
    ],
    estimated: ['How deep the nest goes for each colony size', 'Food supply and how many shafts the slice shows', 'Daily foraging hours', 'How fast the mound grows with colony size, and its exit 28 cm from the mound'],
    notModelled: ['Underground foraging tunnels (foragers leave by one exit)', 'The mound\'s sponge of thousands of tiny tunnels (we show a few rooms)', 'Colonies with many queens', 'Stings!'],
  },
  leafcutter: {
    sourced: [
      'Workers from 1/16 to 1/2 inch in one colony; the biggest are soldiers; queen about 3/4 inch [TAM]',
      'Colonies of up to 2 million; nests 15-20 feet deep [TAM]',
      'Leaves are not eaten: they feed a fungus garden, the ants\' only food [TAM]',
      'Summer foraging at night; flights on clear nights from April to June [TAM]',
      'A big nest had 97 fungus gardens [M06]; fungus chambers are oval with a flat floor [F17]',
    ],
    estimated: ['Egg, larva and pupa times, worker lifespan', 'Egg-laying rate (set from the often-quoted 150 million eggs in a queen\'s life, not checked against a study)', 'Garden chamber size and spacing', 'Nest depth for each colony size'],
    notModelled: ['Waste chambers and garden cleaning', 'Hitchhiking minims riding on leaves', 'Trails over 100 m long (shortened here)'],
  },
};

export const SOURCE_LINKS: Record<string, string> = {
  T04: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC528881/',
  T15: 'https://www.bio.fsu.edu/~tschink/publications/2015-beauty.pdf',
  T87: 'https://scilit.com/publications/85c0a04a0f9ff6d00083cb1562f3d832',
  FCW: 'https://edis.ifas.ufl.edu/publication/IN1168',
  T88: 'https://www.bio.fsu.edu/~tschink/publications/1988-1.pdf',
  C02: 'https://www.bio.fsu.edu/~tschink/publications/2002-1.pdf',
  FCF: 'https://edis.ifas.ufl.edu/publication/IN352',
  MS: 'https://extension.msstate.edu/insects/fire-ants/fire-ant-biology',
  UCM: 'https://ipm.ucanr.edu/TOOLS/ANTKEY/rifamnd.html',
  M06: 'https://research.fs.usda.gov/treesearch/24692',
  TAM: 'https://citybugs.tamu.edu/?p=331',
  F17: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5492053/',
};

// ---------- Indoor climate (ant farm) ----------

const indoorCache = new Map<SpeciesId, number>();

/**
 * An ant farm sits in a warm classroom, so its ants live as if it were always
 * their best season: the day of the year when the queen lays fastest while
 * workers can forage, the colony is awake, and no winged ants are being raised.
 * (A design choice: it keeps a farm busy all school year. Many people who keep
 * ants give temperate species a cool rest in winter; this farm does not.)
 * Returns -1 for species whose active and breeding seasons never overlap
 * (winter ants forage in the cold and raise brood while resting in summer
 * [FCW]): those keep their yearly cycle indoors.
 */
export function indoorDoy(pr: SpeciesProfile): number {
  let d = indoorCache.get(pr.id);
  if (d !== undefined) return d;
  let best = 0;
  d = -1;
  for (let doy = 0; doy < DAYS_PER_YEAR; doy++) {
    const se = pr.season;
    if (!se.forageDays(doy) || se.dormant(doy) || se.alatesRaised(doy)) continue;
    if (coldMonths(doy)) continue; // brood grows slowly then
    const b = se.brood(doy);
    if (b > best + 1e-9) { best = b; d = doy; }
  }
  indoorCache.set(pr.id, d);
  return d;
}
