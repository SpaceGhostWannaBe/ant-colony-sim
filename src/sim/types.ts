import type { Rng } from './rng';
import type { SpeciesId } from './species';

// Everything in SimState is plain data (numbers, arrays, typed arrays, Maps)
// so that structuredClone can snapshot it for rewind and IndexedDB can save it.

export interface Chunk {
  /** 0 = undisturbed soil, 1 = dug out (open). */
  data: Uint8Array;
  /** Copy-on-write generation, see world.ts. */
  gen: number;
}

export interface MoundCol {
  /** Height of loose excavated sand above the original ground, per column. */
  h: Int16Array;
  gen: number;
}

/** Walls of an ant farm (world cells). Absent in the open-ground mode. */
export interface Farm {
  /** Left and right inside faces of the frame: x0 and x1 - 1 are the last cells of sand. */
  x0: number;
  x1: number;
  /** First row of the frame's bottom rail: sand ends at floor - 1. */
  floor: number;
  /** Underside of the lid (negative: above the sand surface at y = 0). */
  lid: number;
}

export interface WorldState {
  seed: number;
  /** Set when the colony lives in a framed ant farm instead of open ground. */
  farm?: Farm;
  /** Draw charcoal bits on the mound (harvester ants decorate their nest disc). */
  charcoal?: boolean;
  chunks: Map<number, Chunk>;
  mound: Map<number, MoundCol>;
  gen: number;
}

export const enum PathKind {
  Surface = 0,
  Shaft = 1,
  Chamber = 2,
}

export const enum Role {
  None = 0,
  Entry = 1, // top rooms where foragers drop seeds and rest
  Rest = 2,
  Granary = 3, // seed pantry, 40-100 cm deep [T04]
  Nursery = 4, // brood, bottom third [T04]
  Queen = 5,
}

export interface ChamberSite {
  idx: number;
  side: number;
  used: boolean;
}

export interface ShaftGen {
  cx: number;
  phi: number;
  R: number;
  fx: number;
  fy: number;
  /** When > 0, the shaft first travels sideways toward cx (new series branch). */
  traverse: number;
  nextSiteY: number;
  /** Sideways drift of the helix axis, in mm per mm of depth (older saves lack it). */
  lean?: number;
}

export interface Path {
  id: number;
  kind: PathKind;
  xs: number[];
  ys: number[];
  /** How many of the planned points have been dug. */
  dug: number;
  parent: number;
  parentIdx: number;
  children: number[];
  series: number;
  // chambers
  planned: number;
  role: Role;
  seeds: number;
  side: number;
  // shafts
  gen: ShaftGen | null;
  sites: ChamberSite[];
  /** Day this path was started, used for "new room" events. */
  startDay: number;
}

export const enum Caste {
  Minor = 0,
  Major = 1,
  Queen = 2,
  Male = 3,
  Gyne = 4, // winged young queen
}

export const enum Task {
  Idle = 0,
  Rest = 1,
  Nurse = 2,
  Store = 3,
  Feed = 4,
  Dig = 5,
  Forage = 6,
  Undertake = 7,
  Queen = 8,
  Found = 9,
  Alate = 10,
  Flying = 11,
  Dead = 12,
}

export const enum Carry {
  None = 0,
  Soil = 1,
  Seed = 2,
  Egg = 3,
  Larva = 4,
  Pupa = 5,
  Corpse = 6,
}

export type Weather = 'auto' | 'sun' | 'rain' | 'cold';

export interface Falling {
  x: number;
  y: number;
  vy: number;
  loads: number;
  /** Sand from a cave-in lands on this tunnel spot. */
  soil?: { path: number; idx: number };
}

export interface SoilWater {
  /** World x of the first column; cells are SOIL_CELL mm square, from the surface down. */
  x0: number;
  cols: number;
  rows: number;
  /** Water in each cell, in mm of water. */
  w: Float32Array;
  /** Water standing on the ground in each column, in mm. */
  pud: Float32Array;
  /** 1 where the cell is a tunnel (refreshed a few columns at a time). */
  open: Uint8Array;
  /** Steps until the next update; columns refreshed so far. */
  timer: number;
  scan: number;
  /** Bumped on every update so the renderer can redraw its overlay. */
  version: number;
}

export interface FoodDrop {
  x: number;
  n: number;
  left: number;
  found: boolean;
}

export interface Ant {
  id: number;
  caste: Caste;
  born: number; // tick
  life: number; // days
  nanitic: boolean;
  path: number;
  pos: number;
  tp: number;
  ti: number;
  task: Task;
  phase: number;
  timer: number;
  carry: Carry;
  carryRef: number;
  lane: number;
  facing: number;
  wait: number;
  job: number;
  lastTask: Task;
  speed: number;
  bias: number;
  memX: number;
  dir: number;
  trail: number;
  diedAt: number;
  // flight / free movement
  fx: number;
  fy: number;
  /** Where this ant is counted in the traffic map (rebuilt after loading). */
  op: number;
  oi: number;
  /** Body size relative to the species' normal worker (older saves lack it). */
  sz?: number;
}

export const enum Stage {
  Egg = 0,
  Larva = 1,
  Pupa = 2,
}

export interface Brood {
  id: number;
  stage: Stage;
  age: number; // days in current stage
  path: number;
  s: number;
  fed: number;
  carried: number; // ant id carrying, 0 if none
  nanitic: boolean;
  caste: Caste;
}

export interface DayStat {
  day: number;
  workers: number;
  brood: number;
  /** Brood by stage (missing in older saved colonies). */
  eggs?: number;
  larvae?: number;
  pupae?: number;
  seeds: number;
  depth: number;
}

export interface SimEvent {
  day: number;
  text: string;
  kind: 'milestone' | 'info' | 'warn';
}

export interface SimState {
  version: number;
  /** Which kind of ant (older saves lack it: harvester). */
  species?: SpeciesId;
  /** How many real ants each simulated ant stands for (1 until the colony gets huge). */
  scale?: number;
  seed: number;
  rng: Rng;
  tick: number;
  startDoy: number;
  startYear: number;
  /** Real calendar year of day 0, when the colony was started on a real date (ant farm desk clock). */
  calendarYear?: number;
  world: WorldState;
  paths: Path[];
  ants: Ant[];
  brood: Brood[];
  nextId: number;
  entranceX: number;
  series: number[]; // shaft path ids
  /** Seeds lying on the surface, bucketed by chunk column. */
  seeds: Map<number, number[]>;
  pher: Map<number, Float32Array>;
  pherT: Map<number, Float32Array>;
  midden: number[];
  queenId: number;
  founded: boolean;
  foundingLeft: number;
  queenReserves: number;
  eggDebt: number;
  history: DayStat[];
  events: SimEvent[];
  flags: Record<string, boolean>;
  totals: { born: number; died: number; seedsGathered: number; flights: number };
  rainToday: boolean;
  rainYesterday: boolean;
  /** Day of the last mating flight. */
  lastFlight?: number;
  /** Weather chosen by the class: 'auto' follows the seasons. */
  weather?: Weather;
  /** Food piles the class dropped, so the sim can say when ants find them. */
  drops?: FoodDrop[];
  /** The ant the class is leading with the mouse, and where to (not saved). */
  guide?: { id: number; tp: number; ti: number };
  /** Things falling through the air: dropped food, or sand crumbling from a tunnel ceiling. */
  falling?: Falling[];
  /** Soil moisture near the nest (see soil.ts). */
  soil?: SoilWater;
  /** Sand that fell into a tunnel and is waiting to be cleared. */
  debris?: { path: number; idx: number; loads: number }[];
  /** Soil piled in a fire ant dome, in cells. */
  domeVol?: number;
}
