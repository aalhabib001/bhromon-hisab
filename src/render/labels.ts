import { FPS } from '../film/frame';
import type { Film } from '../film/film';
import { legPace } from '../film/leg';
import { clamp, distanceKm, latitudeAt, longitudeAt, mercatorStretch, mercatorX, mercatorY, WORLD } from '../geo';
import type { Place, PlaceKind } from '../map/places';

export interface Label {
  text: string;
  x: number;
  y: number;
  /** Film time at which a route first comes near. */
  since: number;
  /** Opacity per frame. */
  alpha: Float32Array;
}

interface Rule {
  /** A route this close, in km, reveals the name. */
  reach: number;
  /** Bigger places win when labels collide. */
  weight: number;
  /** Shown only while the map is closer in than this many ground metres per pixel. */
  maxScale: number;
}

const RULES: Record<PlaceKind, Rule> = {
  city: { reach: 9, weight: 100, maxScale: Infinity },
  town: { reach: 4.5, weight: 45, maxScale: 220 },
  suburb: { reach: 1.8, weight: 30, maxScale: 26 },
  village: { reach: 1.8, weight: 20, maxScale: 60 },
  quarter: { reach: 1.2, weight: 14, maxScale: 17 },
  neighbourhood: { reach: 0.9, weight: 8, maxScale: 14 },
};

/** Small places this close to a mask would give the hidden spot away. */
const MASK_CLEARANCE_KM = 1.5;
const MAX_CANDIDATES = 60;
const MAX_ON_SCREEN = 10;
const FADE_FRAMES = 8;
/** Names sit this far above their spot. */
export const LABEL_LIFT = 16;
const GAP = { x: 22, y: 28 };
const SIDE_MARGIN = 24;

const CELL = 20_000;
const cellKey = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

interface Candidate extends Label {
  score: number;
  halfWidth: number;
  maxScale: number;
}

/** Finds which places the routes come near, when, and how often. */
function collect(film: Film, places: Place[], measure: (text: string) => number): Candidate[] {
  const cells = new Map<string, { place: Place; hit?: Candidate; lastLeg?: number }[]>();
  for (const place of places) {
    const small = place.kind !== 'city' && place.kind !== 'town';
    if (small && film.masks.some((m) => distanceKm(m, place) < MASK_CLEARANCE_KM)) continue;
    const key = cellKey(mercatorX(place.lon), mercatorY(place.lat));
    cells.set(key, [...(cells.get(key) ?? []), { place }]);
  }

  const found: Candidate[] = [];
  film.legs.forEach((leg, legIndex) => {
    leg.x.forEach((x, i) => {
      if (leg.hidden[i]) return;
      const at = { lat: latitudeAt(leg.y[i]), lon: longitudeAt(x) };
      const wrappedX = mercatorX(at.lon);
      for (const dx of [-CELL, 0, CELL]) {
        for (const dy of [-CELL, 0, CELL]) {
          for (const entry of cells.get(cellKey(wrappedX + dx, leg.y[i] + dy)) ?? []) {
            const { place } = entry;
            const rule = RULES[place.kind];
            if (entry.lastLeg === legIndex || distanceKm(place, at) > rule.reach) continue;
            entry.lastLeg = legIndex;
            if (!entry.hit) {
              const text = place.name.toUpperCase();
              const placeX = mercatorX(place.lon);
              entry.hit = {
                text,
                x: placeX + Math.round((x - placeX) / WORLD) * WORLD,
                y: mercatorY(place.lat),
                since: Infinity,
                alpha: new Float32Array(film.frames),
                score: rule.weight,
                halfWidth: measure(text) / 2,
                maxScale: rule.maxScale,
              };
              found.push(entry.hit);
            }
            entry.hit.score += leg.trip === null ? 1 : 6;
            entry.hit.since = Math.min(entry.hit.since, leg.start + (leg.pace[i] / legPace(leg)) * leg.duration);
          }
        }
      }
    });
  });
  return found.sort((a, b) => b.score - a.score).slice(0, MAX_CANDIDATES);
}

/**
 * Decides for every frame which names are visible, without overlaps, and fades them in and out.
 *
 * @param measure width in pixels of a label's text
 */
export function planLabels(film: Film, places: Place[], measure: (text: string) => number): Label[] {
  const candidates = collect(film, places, measure);
  const { width, height, labels: area } = film.camera.format;
  const shown = new Set<Candidate>();
  for (let frame = 0; frame < film.frames; frame++) {
    const t = frame / FPS;
    const scale = film.camera.scale[frame];
    const groundScale = scale / mercatorStretch(latitudeAt(film.camera.y[frame]));
    const taken: { x: number; y: number; halfWidth: number }[] = [];
    for (const label of candidates) {
      const x = width / 2 + (label.x - film.camera.x[frame]) / scale;
      const y = height / 2 + (film.camera.y[frame] - label.y) / scale - LABEL_LIFT;
      // A name already on screen gets more room, so it doesn't flicker at the limits.
      const slack = shown.has(label) ? 1.15 : 1;
      const visible =
        t >= label.since &&
        groundScale < label.maxScale * slack &&
        x - label.halfWidth > SIDE_MARGIN &&
        x + label.halfWidth < width - SIDE_MARGIN &&
        y > area.top &&
        y < area.bottom &&
        taken.length < MAX_ON_SCREEN &&
        !taken.some(
          (o) => Math.abs(o.x - x) * slack < o.halfWidth + label.halfWidth + GAP.x && Math.abs(o.y - y) * slack < GAP.y * 2,
        );
      if (visible) {
        taken.push({ x, y, halfWidth: label.halfWidth });
        shown.add(label);
      } else shown.delete(label);
      const before = frame ? label.alpha[frame - 1] : 0;
      label.alpha[frame] = clamp(before + (visible ? 1 : -1) / FADE_FRAMES, 0, 1);
    }
  }
  return candidates;
}
