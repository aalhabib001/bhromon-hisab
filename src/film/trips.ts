import { distanceKm, type LatLon } from '../geo';
import type { Fix } from '../timeline/journal';

/** A stretch of the journey with its own scene; moves from fix `from` to fix `to`. */
export interface Trip {
  from: number;
  to: number;
  /** First and last day with movement, YYYY-MM-DD. */
  firstDay: string;
  lastDay: string;
  km: number;
  days: number;
}

/** The place most days start from: home for this date range, even if home moved over the years. */
export function findBase(fixes: Fix[]): LatLon {
  const cells = new Map<string, { count: number; at: LatLon }>();
  fixes.forEach((fix, i) => {
    if (fixes[i - 1]?.day === fix.day) return;
    const key = `${fix.lat.toFixed(2)},${fix.lon.toFixed(2)}`;
    const cell = cells.get(key);
    if (cell) cell.count++;
    else cells.set(key, { count: 1, at: { lat: fix.lat, lon: fix.lon } });
  });
  return [...cells.values()].reduce((a, b) => (b.count > a.count ? b : a)).at;
}

function makeTrip(fixes: Fix[], from: number, to: number): Trip {
  let km = 0;
  const days = new Set<string>();
  for (let i = from + 1; i <= to; i++) {
    km += distanceKm(fixes[i - 1], fixes[i]);
    days.add(fixes[i].day);
  }
  return { from, to, firstDay: fixes[from + 1].day, lastDay: fixes[to].day, km, days: days.size };
}

/** The stretch that covers these days, or null when nothing was recorded on them. */
export function tripBetween(fixes: Fix[], firstDay: string, lastDay: string): Trip | null {
  const first = fixes.findIndex((f) => f.day >= firstDay);
  const last = fixes.findLastIndex((f) => f.day <= lastDay);
  const from = Math.max(0, first - 1);
  return first >= 0 && last > from ? makeTrip(fixes, from, last) : null;
}

/** What is left of the trips outside the taken stretches; a trip can end up in two pieces. */
export function withoutStretches(fixes: Fix[], trips: Trip[], taken: Trip[]): Trip[] {
  let left = trips;
  for (const t of taken) {
    left = left.flatMap((trip) => {
      if (trip.to <= t.from || trip.from >= t.to) return [trip];
      const pieces: Trip[] = [];
      if (trip.from < t.from) pieces.push(makeTrip(fixes, trip.from, t.from));
      if (trip.to > t.to) pieces.push(makeTrip(fixes, t.to, trip.to));
      return pieces;
    });
  }
  return left;
}

/** Finds outings that go well beyond the usual daily distance from the base. */
export function findTrips(fixes: Fix[], base: LatLon): Trip[] {
  const away = fixes.map((f) => distanceKm(base, f));
  const farthest = new Map<string, number>();
  fixes.forEach((f, i) => farthest.set(f.day, Math.max(farthest.get(f.day) ?? 0, away[i])));
  const usual = [...farthest.values()].sort((a, b) => a - b)[farthest.size >> 1];
  const far = Math.max(15, usual * 1.6);
  const near = Math.max(3, usual * 0.4);

  const trips: Trip[] = [];
  for (let i = 0; i < fixes.length; i++) {
    if (away[i] <= far) continue;
    let from = i;
    let to = i;
    const start = trips.length ? trips[trips.length - 1].to : 0;
    while (from > start && away[from] > near) from--;
    while (to < fixes.length - 1 && away[to] > near) to++;
    // The drive out of town and back into it belongs to the trip as well.
    while (from > start && away[from - 1] < away[from]) from--;
    while (to < fixes.length - 1 && away[to + 1] < away[to]) to++;
    trips.push(makeTrip(fixes, from, to));
    i = to;
  }
  return trips;
}
