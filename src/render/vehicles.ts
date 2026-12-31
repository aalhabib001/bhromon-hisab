import { mdiAirplane, mdiBicycle, mdiBus, mdiCarSide, mdiFerry, mdiMotorbike, mdiTrain } from '@mdi/js';
import type { Leg } from '../film/leg';
import type { Days } from '../film/stays';
import type { Vehicle } from '../timeline/vehicle';

/** What the user picked for some days: the recorded vehicle, only the dot, or one vehicle. */
export type VehiclePick = 'recorded' | 'dot' | Vehicle;
export interface VehicleChoice extends Days {
  pick: VehiclePick;
}

const ICON_SIZE = 24;
const ICONS: Record<Vehicle, string> = {
  motorbike: mdiMotorbike,
  car: mdiCarSide,
  bus: mdiBus,
  train: mdiTrain,
  bicycle: mdiBicycle,
  ferry: mdiFerry,
  plane: mdiAirplane,
};
/** Seen from the side, so these turn around when the route goes the other way. */
const SIDE_VIEW: Vehicle[] = ['motorbike', 'car', 'bicycle'];
const BADGE_RADIUS = 38;

/** The vehicle's shape in a 24 × 24 square. */
export const vehicleIcon = (vehicle: Vehicle) => new Path2D(ICONS[vehicle]);

/** The latest choice that covers all of these days. */
export const pickFor = (choices: VehicleChoice[], days: Days): VehiclePick =>
  choices.findLast((c) => c.from <= days.from && c.to >= days.to)?.pick ?? 'recorded';

/**
 * Vehicle to show on segment i of a trip's leg, or null for the plain dot.
 * A picked vehicle replaces the recorded one on land; recorded flights and ferries stay.
 */
export function vehicleAt(leg: Leg, i: number, choices: VehicleChoice[]): Vehicle | null {
  const pick = pickFor(choices, { from: leg.day, to: leg.day });
  if (pick === 'dot') return null;
  return leg.crossing[i] ?? (pick === 'recorded' ? leg.vehicle : pick);
}

/**
 * Draws the vehicle in a white badge.
 *
 * @param heading direction of travel on screen, in radians clockwise from right
 */
export function drawVehicle(ctx: CanvasRenderingContext2D, vehicle: Vehicle, colour: string, x: number, y: number, heading: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, BADGE_RADIUS, 0, 2 * Math.PI);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = colour;
  ctx.stroke();
  // The plane icon points up.
  if (vehicle === 'plane') ctx.rotate(heading + Math.PI / 2);
  if (SIDE_VIEW.includes(vehicle) && Math.cos(heading) < 0) ctx.scale(-1, 1);
  const scale = (BADGE_RADIUS * 1.35) / ICON_SIZE;
  ctx.scale(scale, scale);
  ctx.translate(-ICON_SIZE / 2, -ICON_SIZE / 2);
  ctx.fillStyle = '#10231c';
  ctx.fill(vehicleIcon(vehicle));
  ctx.restore();
}
