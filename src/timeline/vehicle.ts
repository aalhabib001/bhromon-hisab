export const VEHICLES = ['motorbike', 'car', 'bus', 'train', 'bicycle', 'ferry', 'plane'] as const;
export type Vehicle = (typeof VEHICLES)[number];

/** Google's activity names. Walking and unknown movement have no vehicle. */
const BY_ACTIVITY: Record<string, Vehicle> = {
  MOTORCYCLING: 'motorbike',
  IN_PASSENGER_VEHICLE: 'car',
  IN_TAXI: 'car',
  IN_BUS: 'bus',
  IN_TRAIN: 'train',
  IN_SUBWAY: 'train',
  IN_TRAM: 'train',
  CYCLING: 'bicycle',
  IN_FERRY: 'ferry',
  BOATING: 'ferry',
  FLYING: 'plane',
};

/** @param activity Android and Takeout write IN_BUS, the iPhone export writes "in bus" */
export const vehicleOf = (activity: string): Vehicle | null => BY_ACTIVITY[activity.toUpperCase().replaceAll(' ', '_')] ?? null;
