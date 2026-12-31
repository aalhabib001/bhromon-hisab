import { clamp, distanceKm, emptyBox, growBox, type Box, type LatLon, mercatorStretch, mercatorX, mercatorY, WORLD } from '../geo';
import type { Fix } from '../timeline/journal';
import type { Vehicle } from '../timeline/vehicle';

const ARC_KM = 300;
const ARC_STEPS = 24;
const ARC_HEIGHT = 0.14;

/** A private place, covered by a circle whose centre is deliberately off the real spot. */
export interface Mask {
  x: number;
  y: number;
  radius: number;
  lat: number;
  lon: number;
}

/** A fix on the map plane. x is unwrapped, so crossing the date line never jumps. */
export interface Stop {
  x: number;
  y: number;
  day: string;
  /** Distance from the previous stop. */
  km: number;
  /** No recording between the previous stop and this one: a flight or missing data. */
  jump: boolean;
  masked: boolean;
  vehicle: Vehicle | null;
}

/** Where a leg's moving dot is: on segment `i - 1 → i`, `f` of the way. */
export interface Position {
  i: number;
  f: number;
  x: number;
  y: number;
  km: number;
}

export interface Leg {
  day: string;
  /** Index of the trip this leg belongs to, or null for an everyday leg. */
  trip: number | null;
  /** Counts up with every day or trip; the renderer turns it into a colour. */
  colour: number;
  /** Recorded vehicle for most of the leg's distance on land. */
  vehicle: Vehicle | null;
  /** Per vertex: the segment ending here was a recorded flight or ferry. */
  crossing: (Vehicle | null)[];
  x: Float64Array;
  y: Float64Array;
  km: Float64Array;
  /** Cumulative screen time share; long jumps count for less than their distance. */
  pace: Float64Array;
  /** Per vertex: the segment ending here is a jump. */
  jump: Uint8Array;
  /** Per vertex: the segment ending here is hidden for privacy. */
  hidden: Uint8Array;
  box: Box;
  /** Film time in seconds. Set by the schedule. */
  start: number;
  duration: number;
  /** The camera follows this leg closely. */
  featured: boolean;
}

export function makeMasks(places: LatLon[], radiusKm: number, random: () => number): Mask[] {
  return places.map(({ lat, lon }) => {
    const radius = radiusKm * 1000 * mercatorStretch(lat);
    const angle = random() * 2 * Math.PI;
    const shift = radius * (0.3 + 0.35 * random());
    return {
      x: mercatorX(lon) + Math.cos(angle) * shift,
      y: mercatorY(lat) + Math.sin(angle) * shift,
      radius,
      lat,
      lon,
    };
  });
}

/** Projects fixes to the map plane; everything inside a mask collapses onto the mask's centre. */
export function projectFixes(fixes: Fix[], masks: Mask[]): Stop[] {
  let unwrap = 0;
  return fixes.map((fix, i) => {
    const prev = fixes[i - 1];
    if (prev && fix.lon - prev.lon > 180) unwrap -= WORLD;
    if (prev && fix.lon - prev.lon < -180) unwrap += WORLD;
    const x = mercatorX(fix.lon);
    const y = mercatorY(fix.lat);
    const mask = masks.find((m) => Math.hypot(x - m.x, y - m.y) < m.radius);
    const km = prev ? distanceKm(prev, fix) : 0;
    const minutes = prev ? (fix.t - prev.t) / 60_000 : 0;
    return {
      x: (mask?.x ?? x) + unwrap,
      y: mask?.y ?? y,
      day: fix.day,
      km,
      jump: km > 60 || (km > 2 && minutes > 45),
      masked: mask !== undefined,
      vehicle: fix.vehicle,
    };
  });
}

/**
 * Builds the drawable line through the stops. A segment with a masked end is hidden,
 * so a route starts at the first recorded point outside the mask.
 *
 * @returns null when the stops cover less than 500 m
 */
export function makeLeg(stops: Stop[], trip: number | null, colour: number): Leg | null {
  const xs = [stops[0].x];
  const ys = [stops[0].y];
  const km = [0];
  const pace = [0];
  const jump = [0];
  const hidden = [Number(stops[0].masked)];
  const crossing: (Vehicle | null)[] = [null];
  const kmOnLand = new Map<Vehicle, number>();

  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    const crosses = b.vehicle === 'plane' || b.vehicle === 'ferry';
    if (b.vehicle && !crosses) kmOnLand.set(b.vehicle, (kmOnLand.get(b.vehicle) ?? 0) + b.km);
    const arc = b.jump && b.km > ARC_KM;
    const steps = arc ? ARC_STEPS : 1;
    const paceKm = b.jump ? Math.min(b.km / 2, 25 + 14 * Math.log2(1 + b.km / 50)) : b.km;
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const lift = arc ? 4 * ARC_HEIGHT * f * (1 - f) : 0;
      xs.push(a.x + (b.x - a.x) * f - (b.y - a.y) * lift);
      ys.push(a.y + (b.y - a.y) * f + Math.abs(b.x - a.x) * lift);
      km.push(km[km.length - 1] + b.km / steps);
      pace.push(pace[pace.length - 1] + paceKm / steps);
      jump.push(Number(b.jump));
      hidden.push(Number(a.masked || b.masked));
      crossing.push(crosses ? b.vehicle : null);
    }
  }
  if (km[km.length - 1] < 0.5) return null;

  const box = emptyBox();
  xs.forEach((x, i) => growBox(box, x, ys[i]));
  return {
    day: stops[stops.length - 1].day,
    trip,
    colour,
    vehicle: [...kmOnLand].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    crossing,
    x: Float64Array.from(xs),
    y: Float64Array.from(ys),
    km: Float64Array.from(km),
    pace: Float64Array.from(pace),
    jump: Uint8Array.from(jump),
    hidden: Uint8Array.from(hidden),
    box,
    start: 0,
    duration: 0,
    featured: false,
  };
}

export const legKm = (leg: Leg) => leg.km[leg.km.length - 1];
export const legPace = (leg: Leg) => leg.pace[leg.pace.length - 1];
export const legEnd = (leg: Leg) => leg.start + leg.duration;

/** Position of the leg's dot at film time t; before the start or after the end it rests there. */
export function positionAt(leg: Leg, t: number): Position {
  const progress = clamp((t - leg.start) / leg.duration, 0, 1);
  // Mostly steady, with a slight ease at both ends.
  const eased = progress + 0.096 * Math.sin(2 * Math.PI * (progress - 0.5));
  const target = eased * legPace(leg);
  let lo = 1;
  let hi = leg.pace.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (leg.pace[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const span = leg.pace[lo] - leg.pace[lo - 1];
  const f = span > 0 ? clamp((target - leg.pace[lo - 1]) / span, 0, 1) : 1;
  const mix = (v: Float64Array) => v[lo - 1] + (v[lo] - v[lo - 1]) * f;
  return { i: lo, f, x: mix(leg.x), y: mix(leg.y), km: mix(leg.km) };
}
