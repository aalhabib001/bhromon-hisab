import type { Fix, Journal } from '../timeline/journal';
import { type CameraPath, planCamera } from './camera';
import { type FormatName, FORMATS, FPS } from './frame';
import { type Leg, legKm, makeLeg, makeMasks, type Mask, projectFixes } from './leg';
import { chooseTrips, LEAD_SECONDS, OUTRO_SECONDS, scheduleLegs, shrinkLegs } from './schedule';
import { findBase, findTrips, type Trip, tripBetween, withoutStretches } from './trips';

const MASK_RADIUS_KM = 0.8;

/** Days whose time the user set. */
export interface Part {
  from: string;
  to: string;
  /** null: these days pass as quickly as everyday ones. */
  seconds: number | null;
}

/** A trip as offered to the user, whether or not it got its own time. */
export interface Scene {
  trip: Trip;
  /** null: its days pass as quickly as everyday ones, by choice or because no time was left for it. */
  seconds: number | null;
  /** Film time at which it begins, null when it has no scene. */
  start: number | null;
  /** The part that set the time, null when it was chosen automatically. */
  part: Part | null;
}

export interface FilmOptions {
  /** First and last day to include, YYYY-MM-DD. */
  from: string;
  to: string;
  /** Longest film without the parts; a part adds only what it has beyond its automatic time. */
  maxSeconds: number;
  /** Longest film including the parts, null for no limit. */
  limit: number | null;
  /** Must not share a day. */
  parts: Part[];
  hidePrivatePlaces: boolean;
  format: FormatName;
}

/** Everything needed to draw any moment of the video. */
export interface Film {
  /** The recording within the chosen dates. */
  fixes: Fix[];
  legs: Leg[];
  camera: CameraPath;
  masks: Mask[];
  /** In order of time. */
  scenes: Scene[];
  frames: number;
  duration: number;
  /** What the duration would be without the limit. */
  fullDuration: number;
  /** Film time at which the last route ends and the closing overview begins. */
  travelEnd: number;
  totalKm: number;
  days: number;
  firstDay: string;
  lastDay: string;
}

/** The chosen dates hold too little movement to film. */
export class EmptyRangeError extends Error {}

/** Splits the stops wherever the day or the trip changes. */
function cutLegs(fixes: Fix[], masks: Mask[], trips: Trip[]): Leg[] {
  const stops = projectFixes(fixes, masks);
  const tripAt = (i: number) => {
    const index = trips.findIndex((t) => i > t.from && i <= t.to);
    return index < 0 ? null : index;
  };
  const legs: Leg[] = [];
  let colour = -1;
  let from = 0;
  for (let i = 2; i <= stops.length; i++) {
    const trip = tripAt(i - 1);
    if (i < stops.length && stops[i].day === stops[i - 1].day && tripAt(i) === trip) continue;
    const previous = legs[legs.length - 1];
    const sameTrip = trip !== null && previous?.trip === trip;
    const leg = makeLeg(stops.slice(from, i), trip, sameTrip ? colour : colour + 1);
    if (leg) {
      if (!sameTrip) colour++;
      legs.push(leg);
    }
    from = i - 1;
  }
  return legs;
}

/**
 * Plans the film for a date range.
 *
 * @param random source for the masks' offset, so the hidden spot can't be read from the circle
 */
export function makeFilm(journal: Journal, options: FilmOptions, random: () => number): Film {
  const fixes = journal.fixes.filter((f) => f.day >= options.from && f.day <= options.to);
  if (fixes.length < 2) throw new EmptyRangeError();

  const base = findBase(fixes);
  const masks = options.hidePrivatePlaces ? makeMasks([base, ...journal.privatePlaces], MASK_RADIUS_KM, random) : [];
  const chosen = options.parts.flatMap((part) => {
    const trip = tripBetween(fixes, part.from, part.to);
    return trip ? [{ trip, part }] : [];
  });
  // Chosen as if there were no parts, so changing one trip leaves the time of all others alone.
  const trips = findTrips(fixes, base);
  const inTrips = trips.reduce((n, t) => n + t.to - t.from, 0);
  const automatic = chooseTrips(trips, 1 - inTrips / fixes.length, options.maxSeconds - LEAD_SECONDS - OUTRO_SECONDS);
  const found = trips.flatMap((whole) => {
    const seconds = automatic.get(whole);
    return withoutStretches(fixes, [whole], chosen.map((c) => c.trip)).map((trip) => ({
      trip,
      part: null,
      // What is left of a trip keeps its share of the time.
      seconds: seconds === undefined ? null : (seconds * (trip.to - trip.from)) / (whole.to - whole.from),
      start: null,
    }));
  });
  const scenes: Scene[] = [...chosen.map(({ trip, part }) => ({ trip, part, seconds: part.seconds, start: null })), ...found].sort(
    (a, b) => a.trip.from - b.trip.from,
  );
  const timed = scenes.filter((s) => s.seconds !== null);

  const legs = cutLegs(fixes, masks, timed.map((s) => s.trip));
  if (!legs.length) throw new EmptyRangeError();

  // A part replaces the time its days already had, so only the difference changes the film.
  const sum = (seconds: Iterable<number>) => [...seconds].reduce((a, b) => a + b, 0);
  const added = sum(timed.map((s) => s.seconds!)) - sum(automatic.values());
  const fullEnd = scheduleLegs(legs, timed.map((s) => s.seconds!), options.maxSeconds + added);
  const travelEnd = options.limit === null ? fullEnd : shrinkLegs(legs, fullEnd, options.limit);
  timed.forEach((scene, i) => {
    scene.start = legs.find((l) => l.trip === i)?.start ?? null;
  });
  const frames = Math.floor((travelEnd + OUTRO_SECONDS) * FPS);
  return {
    fixes,
    legs,
    camera: planCamera(legs, frames, travelEnd, FORMATS[options.format]),
    masks,
    scenes,
    frames,
    duration: frames / FPS,
    fullDuration: fullEnd + OUTRO_SECONDS,
    travelEnd,
    totalKm: legs.reduce((km, l) => km + legKm(l), 0),
    days: new Set(legs.map((l) => l.day)).size,
    firstDay: legs[0].day,
    lastDay: legs[legs.length - 1].day,
  };
}
