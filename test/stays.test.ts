import { describe, expect, it } from 'vitest';
import { activeDays, staysIn } from '../src/film/stays';
import { loadCountries } from '../src/map/countries';

const fix = (day: string, hour: number, lat: number, lon: number) => ({ t: Date.parse(day) + hour * 3_600_000, day, lat, lon, vehicle: null });
const DHAKA = [23.8, 90.4] as const;
const UTRECHT = [52.09, 5.12] as const;
const AMSTERDAM = [52.37, 4.9] as const;
const LYON = [45.76, 4.84] as const;
const NORTH_SEA = [54.5, 3.5] as const;
const trip = { from: '2026-06-01', to: '2026-06-05' };

describe('splitting a trip', () => {
  it('counts a travel day for the country it ends in and ignores positions at sea', async () => {
    const fixes = [
      fix('2026-06-01', 8, ...DHAKA),
      fix('2026-06-01', 20, ...UTRECHT),
      fix('2026-06-02', 9, ...AMSTERDAM),
      fix('2026-06-02', 20, ...NORTH_SEA),
      fix('2026-06-03', 9, ...UTRECHT),
      fix('2026-06-03', 21, ...LYON),
    ];
    expect(staysIn(fixes, trip, await loadCountries())).toEqual([
      { country: 'Netherlands', from: '2026-06-01', to: '2026-06-02', days: 2 },
      { country: 'France', from: '2026-06-03', to: '2026-06-03', days: 1 },
    ]);
  });

  it('joins a day without movement to the next active day', () => {
    const fixes = [
      fix('2026-06-01', 8, ...UTRECHT),
      fix('2026-06-01', 9, ...AMSTERDAM),
      fix('2026-06-02', 9, ...AMSTERDAM),
      fix('2026-06-03', 9, ...AMSTERDAM),
      fix('2026-06-03', 10, ...UTRECHT),
      fix('2026-06-05', 10, ...UTRECHT),
    ];
    expect(activeDays(fixes, trip)).toEqual([
      { from: '2026-06-01', to: '2026-06-01' },
      { from: '2026-06-02', to: '2026-06-05' },
    ]);
  });
});
