import { distanceKm } from '../geo';
import { staysIn } from '../film/stays';
import type { CountryAt } from '../map/countries';
import type { Fix } from '../timeline/journal';
import type { Vehicle } from '../timeline/vehicle';
import { pickFor, type VehicleChoice } from './vehicles';

/** Countries where a day's recording ended, in order of the first visit. Passing through does not count. */
export function countriesAtDayEnd(fixes: Fix[], countryAt: CountryAt): string[] {
  const all = { from: fixes[0].day, to: fixes[fixes.length - 1].day };
  return [...new Set(staysIn(fixes, all, countryAt).flatMap((s) => s.country ?? []))];
}

/**
 * Distance per vehicle, longest first. Movement without a recorded or picked vehicle is left out.
 * A vehicle picked for a trip replaces the recorded one on land, as on the map.
 */
export function kmByVehicle(fixes: Fix[], choices: VehicleChoice[]): [Vehicle, number][] {
  const km = new Map<Vehicle, number>();
  for (let i = 1; i < fixes.length; i++) {
    const { vehicle: recorded, day } = fixes[i];
    const pick = pickFor(choices, { from: day, to: day });
    const kept = recorded === 'plane' || recorded === 'ferry' || pick === 'recorded' || pick === 'dot';
    const vehicle = kept ? recorded : pick;
    if (!vehicle) continue;
    km.set(vehicle, (km.get(vehicle) ?? 0) + distanceKm(fixes[i - 1], fixes[i]));
  }
  return [...km].filter(([, distance]) => distance >= 1).sort((a, b) => b[1] - a[1]);
}
