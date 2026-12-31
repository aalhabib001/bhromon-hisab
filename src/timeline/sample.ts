import type { Fix, Journal } from './journal';
import type { Vehicle } from './vehicle';

type Point = [lat: number, lon: number];

// Public landmarks, so the sample points at nobody's address: the National Museum and Gulshan 2 circle.
const HOME: Point = [23.7375, 90.3945];
const WORK: Point = [23.7947, 90.4144];

const COMMUTES: Point[][] = [
  [HOME, [23.7455, 90.394], [23.7515, 90.3925], [23.7585, 90.3895], [23.7655, 90.3905], [23.776, 90.398], [23.785, 90.4], WORK],
  [HOME, [23.7383, 90.4025], [23.7455, 90.404], [23.7575, 90.4], [23.77, 90.4], [23.7806, 90.4075], WORK],
];
const RIVERSIDE: Point[] = [HOME, [23.7305, 90.393], [23.7197, 90.3885], [23.71, 90.4], [23.7085, 90.4115]];
const SREEMANGAL: Point[] = [
  HOME, [23.79, 90.42], [23.88, 90.55], [23.93, 90.72], [24.05, 90.98], [24.15, 91.2], [24.27, 91.4], [24.31, 91.73],
];
const COXS_BAZAR: Point[] = [
  HOME, [23.71, 90.46], [23.61, 90.6], [23.46, 91.18], [23.2, 91.35], [23.01, 91.4], [22.75, 91.57], [22.5, 91.72],
  [22.36, 91.8], [22.1, 92.07], [21.78, 92.08], [21.55, 92.07], [21.44, 91.98],
];

const DAYS = 45;

/** A made-up month and a half around Dhaka, shown until the user opens a file. */
export function sampleJournal(): Journal {
  const fixes: Fix[] = [];
  let seed = 11;
  const wobble = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

  const travel = (day: number, hour: number, hours: number, route: Point[], roughness: number, vehicle: Vehicle) => {
    const steps = 5;
    const total = (route.length - 1) * steps;
    for (let i = 0; i <= total; i++) {
      const leg = Math.min(Math.floor(i / steps), route.length - 2);
      const f = i / steps - leg;
      const [a, b] = [route[leg], route[leg + 1]];
      const rough = i % steps ? roughness : 0;
      const t = Date.UTC(2026, 9, 1 + day) + (hour + (hours * i) / total) * 3_600_000;
      fixes.push({
        t,
        lat: a[0] + (b[0] - a[0]) * f + wobble() * rough,
        lon: a[1] + (b[1] - a[1]) * f + wobble() * rough,
        day: new Date(t).toISOString().slice(0, 10),
        vehicle,
      });
    }
  };
  const roundTrip = (out: number, back: number, hours: number, route: Point[], roughness: number, vehicle: Vehicle) => {
    travel(out, 8, hours, route, roughness, vehicle);
    travel(back, 17, hours, [...route].reverse(), roughness, vehicle);
  };

  for (let day = 0; day < DAYS; day++) {
    if (day === 16) roundTrip(16, 18, 5, SREEMANGAL, 0.012, 'train');
    else if (day === 32) roundTrip(32, 35, 6.5, COXS_BAZAR, 0.015, 'motorbike');
    else if ((day > 16 && day <= 18) || (day > 32 && day <= 35)) continue;
    else roundTrip(day, day, 1, day % 7 === 5 ? RIVERSIDE : COMMUTES[day % 2], 0.0012, 'car');
  }
  return { fixes, privatePlaces: [{ lat: HOME[0], lon: HOME[1] }, { lat: WORK[0], lon: WORK[1] }] };
}
