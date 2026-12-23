// Numbers shared by every kind of ant. Whatever differs between species (nest
// shape, life cycle, seasons, food) is in species.ts.
//
// Scale: 1 world cell = 1 millimetre. The view is a thin vertical slice
// through the nest, like an ant farm.
//
//  [A18] Aguilar J et al. (2018) Collective clog control: optimizing traffic
//        flow in confined biological and robophysical excavation. Science 361:672.

// ---------- Time ----------
/** Simulation steps per in-game day. At 1x speed: 30 steps a second, so a day is 80 s. */
export const TICKS_PER_DAY = 2400;
export const TICKS_PER_SECOND = 30;
export const DAYS_PER_YEAR = 365;
/** Speeds offered by the fast-forward button. */
export const SPEEDS = [1, 2, 5, 15, 40] as const;

// ---------- World ----------
export const CHUNK = 64;

// ---------- Life cycle ----------
/** A larva that is still not fed enough after this many days dies (an estimate). */
export const LARVA_STARVE_DAYS = 45;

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

// ---------- Calendar ----------
/** Day-of-year for month starts (non-leap). */
export const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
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
