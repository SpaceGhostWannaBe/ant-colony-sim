import { DAYS_PER_YEAR, MONTH_START, TICKS_PER_DAY } from './constants';
import { coldMonths, indoorDoy, sp } from './species';
import type { SimState } from './types';

// The colony's clock and calendar, and what the seasons mean to its ants.
// Everything here only reads the colony.

export function dayOf(s: SimState): number {
  return Math.floor(s.tick / TICKS_PER_DAY);
}
export function timeOfDay(s: SimState): number {
  return (s.tick % TICKS_PER_DAY) / TICKS_PER_DAY;
}
/** The words for this time of day (sunrise is about 6 AM, sunset 7 PM). */
export function partOfDay(s: SimState): 'Night' | 'Morning' | 'Midday' | 'Afternoon' | 'Evening' {
  const t = timeOfDay(s);
  return t < 0.25 ? 'Night' : t < 0.42 ? 'Morning' : t < 0.58 ? 'Midday' : t < 0.79 ? 'Afternoon' : t < 0.88 ? 'Evening' : 'Night';
}
/** Day of the year (0 = January 1), today or on another day of the colony. */
export function dayOfYear(s: SimState, day = dayOf(s)): number {
  return (s.startDoy + day) % DAYS_PER_YEAR;
}
export function yearOf(s: SimState): number {
  return s.startYear + Math.floor((s.startDoy + dayOf(s)) / DAYS_PER_YEAR);
}
/** Month (0 to 11) and day of the month (from 1) of a day of the year. */
export function monthDay(doy: number): { month: number; day: number } {
  let month = 11;
  while (MONTH_START[month] > doy) month--;
  return { month, day: doy - MONTH_START[month] + 1 };
}

/** In a warm ant farm most ants live as if it were always their best season (see indoorDoy). */
export function alwaysBestSeason(s: SimState): boolean {
  return !!s.world.farm && indoorDoy(sp(s)) >= 0;
}
/** The day of the year the ants' bodies feel: the calendar day outdoors, their best day indoors. */
export function bioDoy(s: SimState): number {
  return alwaysBestSeason(s) ? indoorDoy(sp(s)) : dayOfYear(s);
}
export function isWinter(s: SimState): boolean {
  return coldMonths(bioDoy(s));
}
/** The colony is sealed in and resting deep: winter for most ants, summer for winter ants. */
export function isDormant(s: SimState): boolean {
  // In a cold snap most ants shut down deep underground; winter ants are built for the cold [FCW].
  const { coldHardy, dormant } = sp(s).season;
  return s.weather === 'cold' ? !coldHardy : dormant(bioDoy(s));
}
/** Resting because of the season, not because of a cold snap the class chose. */
export function seasonRest(s: SimState): boolean {
  return s.weather !== 'cold' && isDormant(s);
}
export function isRainingNow(s: SimState): boolean {
  if (s.world.farm) return false; // indoors
  if (s.weather === 'rain') return true;
  if (s.weather === 'sun' || s.weather === 'cold') return false;
  const t = timeOfDay(s);
  return s.rainToday && t > 0.56 && t < 0.68;
}
export function season(s: SimState): 'Spring' | 'Summer' | 'Fall' | 'Winter' {
  const d = dayOfYear(s);
  if (d >= 79 && d < 172) return 'Spring';
  if (d >= 172 && d < 265) return 'Summer';
  if (d >= 265 && d < 355) return 'Fall';
  return 'Winter';
}
