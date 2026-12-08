// Every number the simulation uses lives here, with where it comes from.
//
// Species: the Florida harvester ant, Pogonomyrmex badius (the default species).
// Values that differ by species live in species.ts; the ones here are the
// harvester's or are shared by all species.
// Scale: 1 world cell = 1 millimetre. The view is a thin vertical slice
// through the nest, like an ant farm.
//
// Main sources
//  [T04] Tschinkel WR (2004) The nest architecture of the Florida harvester ant,
//        Pogonomyrmex badius. J. Insect Science 4:21. (plaster/metal nest casts)
//  [A18] Aguilar J et al. (2018) Collective clog control: optimizing traffic
//        flow in confined biological and robophysical excavation. Science 361:672.
//  [UF]  UF/IFAS Featured Creatures: Florida harvester ant (EENY-? / IN536).
//  [AW]  AntWiki: Pogonomyrmex badius.
// Values marked "approx." are typical for seed-harvesting myrmicine ants and
// were tuned so the colony grows at a pace a class can watch.

// ---------- Time ----------
/** Simulation steps per in-game day. At 1x speed: 30 steps a second, so a day is 80 s. */
export const TICKS_PER_DAY = 2400;
export const TICKS_PER_SECOND = 30;
export const DAYS_PER_YEAR = 365;
/** Speeds offered by the fast-forward button. */
export const SPEEDS = [1, 2, 5, 15, 40] as const;

// ---------- World ----------
export const CHUNK = 64;
/** Deepest a shaft is allowed to go (3.2 m). Mature P. badius nests reach ~3 m [T04]. */
export const MAX_DEPTH = 3200;
/** Shaft radius in cells. Shafts are ~1 cm across [T04]. */
export const SHAFT_R = 5;
/** Chamber radius: chambers are ~1 cm tall regardless of floor area [T04]. */
export const CHAMBER_R = 5;

// ---------- Nest growth (allometry measured by [T04]) ----------
// Total chamber area rises ~7.5x per 10x workers  -> exponent log10(7.5) = 0.875
// Maximum depth rises ~2.4x per 10x workers       -> exponent log10(2.4) = 0.38
export const AREA_EXP = 0.875;
export const DEPTH_EXP = 0.38;
/**
 * Depth scale chosen so ~5,000 workers -> ~2.7 m deep [T04]. The area scale is
 * larger than a true 2D slice would hold so every ant has room to rest; in a
 * real 3D nest rooms have floor area, not just length.
 */
export const DEPTH_K = 106;
export const AREA_K = 20;
/** Workers needed before the nest gets its 2nd, 3rd, 4th vertical series of chambers [T04]. */
export const SERIES_THRESHOLDS = [1700, 3200, 4600, 5000];
/** Beyond the 4 series seen in nature, the sim keeps adding one per this many extra workers. */
export const EXTRA_SERIES_EVERY = 1500;

// ---------- Life cycle (approx.) ----------
export const EGG_DAYS = 12;
export const LARVA_MIN_DAYS = 16;
export const LARVA_STARVE_DAYS = 45;
export const LARVA_FEEDS = 3;
export const PUPA_DAYS = 14;
export const WORKER_LIFE_MEAN = 260;
export const WORKER_LIFE_SD = 60;
export const MALE_LIFE = 60;
/** Founding queens raise their first small brood alone, from body reserves. */
export const FOUNDING_EGGS = 14;
export const QUEEN_MAX_EGGS_PER_DAY = 45;

// ---------- Behaviour ----------
/** Walking speed, cells (mm) per step (~3 cm/s at 1x; a little brisk so trips fit in a sped-up day). */
export const WALK_SPEED = 1.1;
/** More than this many diggers at one tunnel face clogs it [A18]. */
export const FACE_CLOG = 3;
/** Probability a digger gives up when the face is crowded ("reversal") [A18]. */
export const REVERSAL_P = 0.6;
/** Ants see seeds within this many mm. */
export const SEED_SENSE = 12;
/** How far foragers wander from the nest (mm). */
export const FORAGE_RANGE = 5000;
/** Pheromone half-life, steps. */
export const PHEROMONE_TAU = 900;

// ---------- Seasons (Florida) ----------
/** Day-of-year for month starts (non-leap). */
export const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
/** Mating flights: June to October, afternoons after rain [UF]. */
export const FLIGHT_FIRST_DOY = 152;
export const FLIGHT_LAST_DOY = 300;
/** New colonies start on the day of a mating flight in late June. */
export const FOUNDING_DOY = 172;

// ---------- Ant farm mode ----------
// A big classroom display farm: two glass panes a few mm apart, filled with
// sand, in a frame. Inner size, in mm. Retail and classroom farms run from
// ~25 x 15 cm up to about 1 m wide; this is the large end, so a colony has
// room to grow for a while before the frame stops it.
/** Inside width of the farm. */
export const FARM_W = 1000;
/** Depth of sand from the soil surface to the bottom of the frame. */
export const FARM_DEPTH = 640;
/** Air gap between the sand and the lid. */
export const FARM_AIR = 60;
/** "Visit a big colony" in a farm starts with at most this many workers (a farm cannot hold a wild nest). */
export const FARM_BIG_WORKERS = 1200;
