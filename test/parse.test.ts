import { describe, expect, it } from 'vitest';
import { distanceKm } from '../src/geo';
import { readJournal } from '../src/timeline/parse';

const path = (...points: [time: string, point: string][]) => ({
  startTime: points[0][0],
  timelinePath: points.map(([time, point]) => ({ time, point })),
});

describe('reading a Timeline export', () => {
  it('uses the local date from the timestamp, not the UTC date', () => {
    const { fixes } = readJournal([
      { semanticSegments: [path(['2026-03-02T01:00:00.000+06:00', '23.70°, 90.40°'], ['2026-03-02T01:30:00.000+06:00', '23.75°, 90.40°'])] },
    ]);
    expect(fixes.map((f) => f.day)).toEqual(['2026-03-02', '2026-03-02']);
  });

  it('reads the iPhone format with geo: points and minute offsets', () => {
    const { fixes } = readJournal([
      [
        {
          startTime: '2026-03-02T10:00:00+06:00',
          timelinePath: [
            { point: 'geo:23.70,90.40', durationMinutesOffsetFromStartTime: '0' },
            { point: 'geo:23.75,90.40', durationMinutesOffsetFromStartTime: '15' },
          ],
        },
      ],
    ]);
    expect(fixes[1].t - fixes[0].t).toBe(15 * 60_000);
    expect(fixes[1].lat).toBe(23.75);
  });

  it('merges Takeout files into one ordered journal', () => {
    const record = (timestamp: string, latitudeE7: number) => ({ timestamp, latitudeE7, longitudeE7: 904000000 });
    const { fixes } = readJournal([
      { locations: [record('2020-02-01T10:00:00Z', 237500000)] },
      { locations: [record('2020-01-01T10:00:00Z', 237000000)] },
    ]);
    expect(fixes.map((f) => f.day)).toEqual(['2020-01-01', '2020-02-01']);
  });

  it('counts a journey once when it is recorded both as an activity and as a path', () => {
    const { fixes } = readJournal([
      {
        semanticSegments: [
          {
            startTime: '2026-03-02T10:00:00+06:00',
            endTime: '2026-03-02T13:00:00+06:00',
            activity: { start: { latLng: '23.00°, 90.00°' }, end: { latLng: '26.00°, 90.00°' }, topCandidate: { type: 'IN_TRAIN' } },
          },
          path(
            ['2026-03-02T10:05:00+06:00', '23.10°, 90.00°'],
            ['2026-03-02T11:30:00+06:00', '24.50°, 90.00°'],
            ['2026-03-02T12:55:00+06:00', '25.90°, 90.00°'],
          ),
        ],
      },
    ]);
    const km = fixes.reduce((sum, f, i) => sum + (i ? distanceKm(fixes[i - 1], f) : 0), 0);
    expect(km).toBeCloseTo(distanceKm(fixes[0], fixes[fixes.length - 1]), 3);
    expect(km).toBeGreaterThan(300);
  });

  it('drops a GPS spike that jumps away and straight back', () => {
    const { fixes } = readJournal([
      {
        semanticSegments: [
          path(
            ['2026-03-02T10:00:00+06:00', '23.700°, 90.400°'],
            ['2026-03-02T10:02:00+06:00', '23.800°, 90.400°'],
            ['2026-03-02T10:04:00+06:00', '23.702°, 90.400°'],
          ),
        ],
      },
    ]);
    expect(fixes.map((f) => f.lat)).toEqual([23.7, 23.702]);
  });

  it.each([
    ['drops a lone point on another continent', '2026-03-05T10:00:00+06:00', 2],
    ['keeps a real long trip with a stay', '2026-03-12T10:00:00+06:00', 3],
  ])('%s', (_, home, count) => {
    const { fixes } = readJournal([
      {
        semanticSegments: [
          path(['2026-03-02T10:00:00+06:00', '23.7°, 90.4°'], ['2026-03-04T10:00:00+06:00', '-18.0°, -48.0°'], [home, '23.7°, 90.4°']),
        ],
      },
    ]);
    expect(fixes).toHaveLength(count);
  });

  it('uses visits only where the recorded path is silent', () => {
    const visit = (time: string, latLng: string) => ({
      startTime: time,
      endTime: time,
      visit: { topCandidate: { semanticType: 'HOME', placeLocation: { latLng } } },
    });
    const { fixes, privatePlaces } = readJournal([
      {
        semanticSegments: [
          path(['2026-03-02T10:00:00+06:00', '23.70°, 90.40°'], ['2026-03-02T10:30:00+06:00', '23.75°, 90.40°']),
          visit('2026-03-02T10:05:00+06:00', '23.90°, 90.40°'),
          visit('2026-03-02T12:00:00+06:00', '23.80°, 90.40°'),
        ],
      },
    ]);
    expect(fixes.map((f) => f.lat)).toEqual([23.7, 23.75, 23.8]);
    expect(privatePlaces).toHaveLength(2);
  });

  it.each([
    ['notTimeline', { hello: 1 }],
    ['noMovement', { semanticSegments: [] }],
  ])('reports %s', (code, data) => {
    expect(() => readJournal([data])).toThrow(expect.objectContaining({ code }));
  });
});
