import { distanceKm } from '../geo';
import type { CountryAt } from '../map/countries';
import type { Fix } from '../timeline/journal';

/** A run of days, both included. */
export interface Days {
  from: string;
  to: string;
}

export interface Stay extends Days {
  /** null when no recorded position was on land. */
  country: string | null;
  /** Days with a recording. */
  days: number;
}

/** Less movement than this draws no line, so such a day cannot fill a scene. */
const MIN_DAY_KM = 0.5;

function byDay(fixes: Fix[], { from, to }: Days): Map<string, Fix[]> {
  return Map.groupBy(
    fixes.filter((f) => f.day >= from && f.day <= to),
    (f) => f.day,
  );
}

/** Splits days into stays per country. A travel day counts for the country it ends in. */
export function staysIn(fixes: Fix[], range: Days, countryAt: CountryAt): Stay[] {
  const stays: Stay[] = [];
  for (const [day, points] of byDay(fixes, range)) {
    const last = stays[stays.length - 1];
    const ended = points.findLast((p) => countryAt(p) !== null);
    const country = ended ? countryAt(ended) : (last?.country ?? null);
    if (last && last.country === country) {
      last.to = day;
      last.days++;
    } else stays.push({ from: day, to: day, country, days: 1 });
  }
  return stays;
}

/** Splits days into single days; a day without movement joins the next one that has some. */
export function activeDays(fixes: Fix[], range: Days): Days[] {
  const result: Days[] = [];
  let from: string | null = null;
  for (const [day, points] of byDay(fixes, range)) {
    from ??= day;
    const km = points.reduce((sum, p, i) => sum + (i ? distanceKm(points[i - 1], p) : 0), 0);
    if (km < MIN_DAY_KM) continue;
    result.push({ from, to: day });
    from = null;
  }
  if (from && result.length) result[result.length - 1].to = range.to;
  return result;
}
