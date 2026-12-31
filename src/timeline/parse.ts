import { distanceKm, type LatLon } from '../geo';
import { type Fix, type Journal, JournalError } from './journal';
import { type Vehicle, vehicleOf } from './vehicle';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Visit and activity endpoints are only used where the recorded path is silent for this long. */
const PATH_SILENCE = 20 * MINUTE;
const MAX_ACCURACY_M = 200;
const JITTER_KM = 0.02;
const MAX_SPEED_KMH = 1300;
const SAME_PLACE_KM = 0.5;


/** Reads "23.8°, 90.4°", "geo:23.8,90.4" and { latLng: "…" }. */
function readLatLng(value: any): LatLon | null {
  const text = typeof value === 'string' ? value : value?.latLng;
  const m = typeof text === 'string' ? text.match(/(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)/) : null;
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : null;
}

function readE7(value: any): LatLon | null {
  const lat = value?.latitudeE7 ?? value?.latE7;
  const lon = value?.longitudeE7 ?? value?.lngE7;
  return typeof lat === 'number' && typeof lon === 'number' ? { lat: lat / 1e7, lon: lon / 1e7 } : null;
}

/** Local date: from the timestamp's own UTC offset, or estimated from the longitude for UTC stamps. */
function localDay(stamp: string, t: number, lon: number): string {
  const m = stamp.match(/([+-])(\d\d):?(\d\d)$/);
  const offset = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * HOUR + Number(m[3]) * MINUTE) : Math.round(lon / 15) * HOUR;
  return new Date(t + offset).toISOString().slice(0, 10);
}

interface Ride {
  start: number;
  end: number;
  vehicle: Vehicle;
}

class Collector {
  readonly rides: Ride[] = [];
  readonly path: Fix[] = [];
  readonly endpoints: Fix[] = [];
  readonly privatePlaces: LatLon[] = [];

  add(into: Fix[], stamp: unknown, at: LatLon | null, plusMs = 0): void {
    if (!at || typeof stamp !== 'string') return;
    const t = Date.parse(stamp) + plusMs;
    if (Number.isNaN(t)) return;
    into.push({ t, lat: at.lat, lon: at.lon, day: localDay(stamp, t, at.lon), vehicle: null });
  }

  ride(activity: unknown, start: unknown, end: unknown): void {
    const vehicle = typeof activity === 'string' ? vehicleOf(activity) : null;
    if (vehicle && typeof start === 'string' && typeof end === 'string') this.rides.push({ start: Date.parse(start), end: Date.parse(end), vehicle });
  }

  label(kind: unknown, at: LatLon | null): void {
    if (!at || typeof kind !== 'string' || !/HOME|WORK/i.test(kind)) return;
    if (!this.privatePlaces.some((p) => distanceKm(p, at) < SAME_PLACE_KM)) this.privatePlaces.push(at);
  }
}

/** Android `semanticSegments` and the iPhone export share this shape. */
function readSegments(segments: any[], out: Collector): void {
  for (const s of segments) {
    for (const p of s.timelinePath ?? []) {
      const at = readLatLng(p.point);
      if (p.time) out.add(out.path, p.time, at);
      else out.add(out.path, s.startTime, at, Number(p.durationMinutesOffsetFromStartTime) * MINUTE);
    }
    if (s.visit) {
      const at = readLatLng(s.visit.topCandidate?.placeLocation);
      out.label(s.visit.topCandidate?.semanticType, at);
      out.add(out.endpoints, s.startTime, at);
      out.add(out.endpoints, s.endTime, at);
    }
    if (s.activity) {
      out.ride(s.activity.topCandidate?.type, s.startTime, s.endTime);
      out.add(out.endpoints, s.startTime, readLatLng(s.activity.start));
      out.add(out.endpoints, s.endTime, readLatLng(s.activity.end));
    }
  }
}

/** Older Google Takeout, one file per month. */
function readTimelineObjects(objects: any[], out: Collector): void {
  for (const { activitySegment: a, placeVisit: v } of objects) {
    if (a) {
      out.ride(a.activityType, a.duration?.startTimestamp, a.duration?.endTimestamp);
      out.add(out.path, a.duration?.startTimestamp, readE7(a.startLocation));
      for (const p of a.simplifiedRawPath?.points ?? []) out.add(out.path, p.timestamp, readE7(p));
      out.add(out.path, a.duration?.endTimestamp, readE7(a.endLocation));
    }
    if (v) {
      const at = readE7(v.location);
      out.label(v.location?.semanticType, at);
      out.add(out.endpoints, v.duration?.startTimestamp, at);
      out.add(out.endpoints, v.duration?.endTimestamp, at);
    }
  }
}

/** Older Google Takeout, Records.json. */
function readRecords(records: any[], out: Collector): void {
  for (const r of records) {
    if (r.accuracy > MAX_ACCURACY_M) continue;
    out.add(out.path, r.timestamp ?? new Date(Number(r.timestampMs)).toISOString(), readE7(r));
  }
}

/** Keeps the endpoints that fall where the recorded path has nothing nearby in time. */
function fillSilences(path: Fix[], endpoints: Fix[]): Fix[] {
  let i = 0;
  const useful = endpoints.filter((e) => {
    while (i < path.length && path[i].t < e.t) i++;
    const before = i > 0 ? e.t - path[i - 1].t : Infinity;
    const after = i < path.length ? path[i].t - e.t : Infinity;
    return Math.min(before, after) > PATH_SILENCE;
  });
  return [...path, ...useful].sort((a, b) => a.t - b.t);
}

const speedKmh = (a: Fix, b: Fix) => distanceKm(a, b) / Math.max((b.t - a.t) / HOUR, 1 / 60);

/**
 * A single fix that jumps away and straight back is a GPS error, not a movement.
 * Nearby jumps show in the speed of one leg. A jump of thousands of km shows in the whole
 * round trip: no real flight there and back averages 300 km/h including the stay.
 */
function isSpike(prev: Fix, fix: Fix, next: Fix): boolean {
  const out = distanceKm(prev, fix);
  const back = distanceKm(fix, next);
  const detour = Math.min(out, back);
  if (detour < 0.35 || distanceKm(prev, next) > detour / 2) return false;
  const elapsed = next.t - prev.t;
  if (detour > 500) return (out + back) / (elapsed / HOUR) > 300;
  return elapsed < 45 * MINUTE && Math.max(speedKmh(prev, fix), speedKmh(fix, next)) > 90;
}

function clean(fixes: Fix[]): Fix[] {
  const kept: Fix[] = [];
  fixes.forEach((fix, i) => {
    const prev = kept[kept.length - 1];
    if (prev) {
      const km = distanceKm(prev, fix);
      if (km < JITTER_KM && prev.day === fix.day) return;
      if (km > 5 && speedKmh(prev, fix) > MAX_SPEED_KMH) return;
      if (i + 1 < fixes.length && isSpike(prev, fix, fixes[i + 1])) return;
    }
    kept.push(fix);
  });
  return kept;
}

/** Marks the positions recorded during each ride. */
function addVehicles(fixes: Fix[], rides: Ride[]): void {
  const sorted = [...rides].sort((a, b) => a.start - b.start);
  let r = 0;
  for (const fix of fixes) {
    while (r < sorted.length && sorted[r].end < fix.t) r++;
    if (r < sorted.length && sorted[r].start < fix.t) fix.vehicle = sorted[r].vehicle;
  }
}

const byTime = (a: Fix, b: Fix) => a.t - b.t;

/**
 * Turns one or more parsed exports into a journal.
 *
 * @param exports_ parsed JSON of each chosen file; Takeout's monthly files are merged
 */
export function readJournal(exports_: any[]): Journal {
  const out = new Collector();
  for (const data of exports_) {
    if (Array.isArray(data)) readSegments(data, out);
    else if (Array.isArray(data?.semanticSegments)) {
      readSegments(data.semanticSegments, out);
      for (const p of data.userLocationProfile?.frequentPlaces ?? []) out.label(p.label, readLatLng(p.placeLocation));
    } else if (Array.isArray(data?.timelineObjects)) readTimelineObjects(data.timelineObjects, out);
    else if (Array.isArray(data?.locations)) readRecords(data.locations, out);
    else throw new JournalError('notTimeline');
  }
  const fixes = clean(fillSilences(out.path.sort(byTime), out.endpoints.sort(byTime)));
  if (fixes.length < 2) throw new JournalError('noMovement');
  addVehicles(fixes, out.rides);
  return { fixes, privatePlaces: out.privatePlaces };
}
