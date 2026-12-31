import { describe, expect, it } from 'vitest';
import { FORMATS, type FormatName, FPS } from '../src/film/frame';
import { EmptyRangeError, makeFilm } from '../src/film/film';
import { legEnd, makeLeg, positionAt, projectFixes } from '../src/film/leg';
import { mercatorX, mercatorY } from '../src/geo';
import { captionWindow } from '../src/render/captions';
import type { Fix, Journal } from '../src/timeline/journal';
import { sampleJournal } from '../src/timeline/sample';

const journal = sampleJournal();
const all = { from: '2026-01-01', to: '2026-12-31', maxSeconds: 40, limit: null, parts: [], hidePrivatePlaces: true, format: 'portrait' as const };
const random = () => 0.5;

/** Commutes in Dhaka around a flight to Rome, six days of touring there, and the flight home. */
function flights(): Journal {
  const fixes: Fix[] = [];
  const day = (n: number, ...points: [hour: number, lat: number, lon: number][]) => {
    for (const [hour, lat, lon] of points) {
      const t = Date.UTC(2026, 5, n, hour);
      fixes.push({ t, lat, lon, day: new Date(t).toISOString().slice(0, 10), vehicle: null });
    }
  };
  const commute = (n: number) => day(n, [8, 23.75, 90.38], [9, 23.79, 90.41], [18, 23.75, 90.38]);
  for (let n = 1; n <= 6; n++) commute(n);
  day(7, [2, 23.84, 90.4], [14, 41.8, 12.25]);
  // Touring north of Rome: enough distance that the film stays there for a while.
  for (let n = 8; n <= 13; n++) day(n, [9, 41.9, 12.5], [11, 42.6, 12.6], [13, 43.3, 12.4], [16, 42.6, 12.2], [18, 41.9, 12.5]);
  day(14, [8, 41.8, 12.25], [20, 23.84, 90.4], [21, 23.8, 90.4], [22, 23.75, 90.38]);
  for (let n = 15; n <= 20; n++) commute(n);
  return { fixes, privatePlaces: [] };
}

describe('planning a film', () => {
  it.each([20, 30, 40, 60])('fits in %i seconds', (maxSeconds) => {
    const film = makeFilm(journal, { ...all, maxSeconds }, random);
    expect(film.duration).toBeLessThanOrEqual(maxSeconds);
    expect(film.duration).toBeGreaterThan(maxSeconds * 0.8);
  });

  it('shrinks every trip by the same share to stay within the limit', () => {
    const [first, second] = makeFilm(journal, all, random).scenes.map((s) => ({ from: s.trip.firstDay, to: s.trip.lastDay }));
    const parts = [{ ...first, seconds: 60 }, { ...second, seconds: 20 }];
    const film = makeFilm(journal, { ...all, parts, limit: 30 }, random);
    const secondsOf = (trip: number) => film.legs.filter((l) => l.trip === trip).reduce((sum, l) => sum + l.duration, 0);
    expect(film.fullDuration).toBeGreaterThan(80);
    expect(film.duration).toBeLessThanOrEqual(30);
    expect(film.duration).toBeGreaterThan(29);
    expect(secondsOf(0) / secondsOf(1)).toBeCloseTo(3);
  });

  it('leaves a film that is already short enough alone', () => {
    expect(makeFilm(journal, { ...all, limit: 60 }, random).duration).toBe(makeFilm(journal, all, random).duration);
  });

  it('gives each far trip one colour and its own scene', () => {
    const film = makeFilm(journal, all, random);
    const trips = [...new Set(film.legs.map((l) => l.trip))].filter((t) => t !== null);
    expect(trips).toHaveLength(2);
    for (const trip of trips) {
      const legs = film.legs.filter((l) => l.trip === trip);
      expect(new Set(legs.map((l) => l.colour)).size).toBe(1);
      const overlapping = film.legs.filter((l) => l.trip !== trip && l.start < legEnd(legs[legs.length - 1]) && legEnd(l) > legs[0].start);
      expect(overlapping).toEqual([]);
    }
  });

  it.each(
    (Object.keys(FORMATS) as FormatName[]).flatMap((format) => [
      ['road trips', format, journal] as const,
      ['long flights followed by short days', format, flights()] as const,
    ]),
  )('keeps the dot inside the picture on %s, %s', (_, format, source) => {
    const film = makeFilm(source, { ...all, maxSeconds: 20, format }, random);
    const { width, height } = film.camera.format;
    for (const leg of film.legs.filter((l) => l.featured)) {
      for (let frame = Math.ceil(leg.start * FPS); frame < legEnd(leg) * FPS; frame++) {
        const dot = positionAt(leg, frame / FPS);
        const scale = film.camera.scale[frame];
        expect(Math.abs(dot.x - film.camera.x[frame]) / scale).toBeLessThan(width / 2);
        expect(Math.abs(dot.y - film.camera.y[frame]) / scale).toBeLessThan(height / 2);
      }
    }
  });

  it('never draws a line inside a hidden home or work area', () => {
    const film = makeFilm(journal, all, random);
    expect(film.masks.length).toBeGreaterThan(0);
    for (const leg of film.legs) {
      leg.x.forEach((x, i) => {
        if (leg.hidden[i]) return;
        for (const m of film.masks) expect(Math.hypot(x - m.x, leg.y[i] - m.y)).toBeGreaterThanOrEqual(m.radius);
      });
    }
  });

  it('gives a chosen part its seconds and makes the film longer by as much', () => {
    const part = { from: '2026-10-17', to: '2026-10-19', seconds: 25 };
    const film = makeFilm(journal, { ...all, parts: [part] }, random);
    const scene = film.scenes.find((s) => s.part === part)!;
    const legs = film.legs.filter((l) => l.start >= scene.start! && l.day <= part.to && l.featured);
    expect(legEnd(legs[legs.length - 1]) - scene.start!).toBeCloseTo(25, 5);
    expect(film.duration).toBeGreaterThan(60);
    expect(film.duration).toBeLessThanOrEqual(65);
  });

  it('changes only by the difference when a trip is changed, and leaves the other trips alone', () => {
    // Short enough that the second trip has no scene of its own.
    const options = { ...all, maxSeconds: 20 };
    const before = makeFilm(journal, options, random);
    const index = before.scenes.findIndex((s) => s.seconds !== null);
    const { trip, seconds } = before.scenes[index];
    const others = (film: typeof before) => film.scenes.filter((_, i) => i !== index).map((s) => s.seconds);
    const film = makeFilm(journal, { ...options, parts: [{ from: trip.firstDay, to: trip.lastDay, seconds: seconds! + 2 }] }, random);
    expect(others(before)).toContain(null);
    expect(others(film)).toEqual(others(before));
    expect(Math.abs(film.duration - before.duration - 2)).toBeLessThan(0.5);
  });

  it('lets a quick trip pass like everyday days, without touching the time of the others', () => {
    const before = makeFilm(journal, all, random);
    const [first, second] = before.scenes;
    const film = makeFilm(journal, { ...all, parts: [{ from: first.trip.firstDay, to: first.trip.lastDay, seconds: null }] }, random);
    expect(film.scenes.map((s) => s.seconds)).toEqual([null, second.seconds]);
    expect(film.duration).toBeLessThan(before.duration - first.seconds! / 2);
    expect(film.totalKm).toBeCloseTo(before.totalKm);
  });

  it('still makes a film when every trip is quick', () => {
    const parts = makeFilm(flights(), all, random).scenes.map((s) => ({ from: s.trip.firstDay, to: s.trip.lastDay, seconds: null }));
    const film = makeFilm(flights(), { ...all, parts }, random);
    expect(film.legs.every((l) => l.trip === null)).toBe(true);
    expect(film.legs.every((l) => l.duration > 0)).toBe(true);
  });

  it('keeps the rest of a trip as scenes when a part covers only its middle', () => {
    const film = makeFilm(flights(), { ...all, parts: [{ from: '2026-06-10', to: '2026-06-11', seconds: 20 }] }, random);
    expect(film.scenes.map((s) => [s.trip.firstDay, s.trip.lastDay, s.part !== null])).toEqual([
      ['2026-06-07', '2026-06-09', false],
      ['2026-06-10', '2026-06-11', true],
      ['2026-06-12', '2026-06-14', false],
    ]);
  });

  it('counts only the chosen dates', () => {
    const film = makeFilm(journal, { ...all, from: '2026-10-02', to: '2026-10-05' }, random);
    expect([film.firstDay, film.lastDay, film.days]).toEqual(['2026-10-02', '2026-10-05', 4]);
  });

  it('refuses a range without movement', () => {
    expect(() => makeFilm(journal, { ...all, from: '2025-01-01', to: '2025-01-02' }, random)).toThrow(EmptyRangeError);
  });
});

describe('a leg', () => {
  const fix = (t: number, lat: number, lon: number) => ({ t: t * 60_000, lat, lon, day: '2026-01-01', vehicle: null });

  it('crosses the date line without going around the world', () => {
    const [a, b] = projectFixes([fix(0, 0, 179.9), fix(60, 0, -179.9)], []);
    expect(b.x - a.x).toBeCloseTo(mercatorX(0.2), 3);
  });

  it('moves from its first to its last point during its time', () => {
    const leg = makeLeg(projectFixes([fix(0, 23.7, 90.4), fix(10, 23.8, 90.4)], []), null, 0)!;
    leg.start = 2;
    leg.duration = 4;
    expect(positionAt(leg, 1).y).toBeCloseTo(mercatorY(23.7), 3);
    expect(positionAt(leg, 6).y).toBeCloseTo(mercatorY(23.8), 3);
    expect(positionAt(leg, 3).km).toBeLessThan(positionAt(leg, 5).km);
  });
});

describe('a caption', () => {
  const film = makeFilm(journal, all, random);

  it('shows during its trip only', () => {
    const scene = film.scenes.find((s) => s.start !== null)!;
    const shown = captionWindow(film, { from: scene.trip.firstDay, to: scene.trip.lastDay })!;
    expect(shown.start).toBe(scene.start);
    expect(shown.end - shown.start).toBeCloseTo(scene.seconds!, 5);
  });

  it('has no moment when its days are not in the film', () => {
    expect(captionWindow(film, { from: '2020-01-01', to: '2020-01-02' })).toBeNull();
  });
});
