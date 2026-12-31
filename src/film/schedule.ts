import { clamp } from '../geo';
import { type Leg, legEnd, legKm, legPace } from './leg';
import type { Trip } from './trips';

/** Still time before the first route starts. */
export const LEAD_SECONDS = 0.9;
/** Closing overview after the last route. */
export const OUTRO_SECONDS = 4.4;

/** Everyday legs slower than this get the camera's full attention. */
const FEATURE_STEP = 0.75;

const tripSeconds = (trip: Trip) => clamp(1.6 + 0.6 * Math.log2(1 + trip.km / 30) + 0.22 * trip.days, 1.8, 8.5);

/**
 * Picks the trips that get their own scene, longest first, and how long each lasts.
 * When everyday days fill part of the range, trips use at most 60% of the time.
 *
 * @param everydayShare share of fixes that are outside every trip, 0..1
 * @returns seconds per chosen trip
 */
export function chooseTrips(trips: Trip[], everydayShare: number, travelSeconds: number): Map<Trip, number> {
  const budget = travelSeconds * (everydayShare > 0.15 ? 0.6 : 0.95);
  const chosen = new Map<Trip, number>();
  let used = 0;
  for (const trip of [...trips].sort((a, b) => b.km - a.km)) {
    const seconds = tripSeconds(trip);
    if (chosen.size && used + seconds > budget) continue;
    chosen.set(trip, Math.min(seconds, budget));
    used += seconds;
  }
  return chosen;
}

/** A day's share of its trip. Every day counts for much the same; a long distance at most doubles it. */
const dayWeight = (leg: Leg) => 1 + Math.min(legPace(leg) / 200, 1);

/** Lays the legs out one after another with `step` seconds between everyday legs. */
function place(legs: Leg[], secondsPerTrip: number[], step: number): number {
  const weightOfTrip = secondsPerTrip.map(() => 0);
  for (const leg of legs) if (leg.trip !== null) weightOfTrip[leg.trip] += dayWeight(leg);

  let cursor = LEAD_SECONDS;
  let end = cursor;
  let everydayCount = 0;
  legs.forEach((leg, i) => {
    const previous = legs[i - 1];
    if (leg.trip !== null) {
      if (previous && previous.trip !== leg.trip) cursor = end + 0.1;
      leg.featured = true;
      leg.start = cursor;
      leg.duration = (secondsPerTrip[leg.trip] * dayWeight(leg)) / weightOfTrip[leg.trip];
      cursor = legEnd(leg);
    } else {
      if (previous && previous.trip !== null) cursor = end + 0.1;
      leg.featured = step >= FEATURE_STEP;
      leg.start = cursor;
      leg.duration = leg.featured ? step : clamp(step * 9, 0.85, 1.65) * (legKm(leg) > 5 ? 1 : 0.6);
      // The first few days play slower, so the viewer sees what one line means.
      cursor += leg.featured ? step + 0.1 : Math.max(step, Math.min(FEATURE_STEP, 0.4 - 0.03 * everydayCount));
      everydayCount++;
    }
    end = Math.max(end, legEnd(leg));
  });
  return end;
}

/**
 * Sets start, duration and featured on every leg so the film fits.
 *
 * @param secondsPerTrip scene length by trip index
 * @param maxSeconds longest allowed film, including the closing overview
 * @returns film time at which the last route ends
 */
export function scheduleLegs(legs: Leg[], secondsPerTrip: number[], maxSeconds: number): number {
  let lo = 0.0005;
  let hi = 2.4;
  for (let i = 0; i < 24; i++) {
    const step = (lo + hi) / 2;
    if (place(legs, secondsPerTrip, step) > maxSeconds - OUTRO_SECONDS) hi = step;
    else lo = step;
  }
  return place(legs, secondsPerTrip, lo);
}

/**
 * Speeds the whole film up to end within `limit`; every trip keeps its share of the time.
 *
 * @param travelEnd film time at which the last route ends now
 * @returns film time at which the last route ends afterwards
 */
export function shrinkLegs(legs: Leg[], travelEnd: number, limit: number): number {
  const newEnd = limit - OUTRO_SECONDS;
  if (travelEnd <= newEnd) return travelEnd;
  const factor = (newEnd - LEAD_SECONDS) / (travelEnd - LEAD_SECONDS);
  for (const leg of legs) {
    leg.start = LEAD_SECONDS + (leg.start - LEAD_SECONDS) * factor;
    leg.duration *= factor;
  }
  return newEnd;
}
