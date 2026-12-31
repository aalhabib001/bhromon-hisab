import { describe, expect, it } from 'vitest';
import { makeLeg, projectFixes } from '../src/film/leg';
import { vehicleAt } from '../src/render/vehicles';
import { readJournal } from '../src/timeline/parse';

const activity = (type: string, start: string, end: string, from: string, to: string) => ({
  startTime: `2026-06-21T${start}:00+02:00`,
  endTime: `2026-06-21T${end}:00+02:00`,
  activity: { start: { latLng: from }, end: { latLng: to }, topCandidate: { type } },
});

describe('the vehicle on a trip', () => {
  const { fixes } = readJournal([
    {
      semanticSegments: [
        activity('FLYING', '06:00', '08:00', '41.80°, 12.25°', '52.31°, 4.76°'),
        activity('IN_BUS', '09:00', '09:30', '52.31°, 4.76°', '52.36°, 4.90°'),
        activity('MOTORCYCLING', '10:00', '12:00', '52.36°, 4.90°', '51.69°, 5.30°'),
      ],
    },
  ]);
  const leg = makeLeg(projectFixes(fixes, []), 0, 0)!;
  const flight = leg.crossing.indexOf('plane');
  const last = leg.x.length - 1;
  const day = { from: '2026-06-21', to: '2026-06-21' };

  it('is the one recorded for most of the distance on land, and a plane during the flight', () => {
    expect(vehicleAt(leg, last, [])).toBe('motorbike');
    expect(vehicleAt(leg, flight, [])).toBe('plane');
  });

  it('keeps the plane when the user picks a car for the trip', () => {
    const choices = [{ ...day, pick: 'car' as const }];
    expect(vehicleAt(leg, last, choices)).toBe('car');
    expect(vehicleAt(leg, flight, choices)).toBe('plane');
  });

  it('is only a dot when the user switched it off', () => {
    expect(vehicleAt(leg, flight, [{ ...day, pick: 'dot' }])).toBeNull();
  });
});
