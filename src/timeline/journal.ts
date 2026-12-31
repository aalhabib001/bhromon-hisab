import type { LatLon } from '../geo';
import type { Vehicle } from './vehicle';

/** One recorded position. `day` is the local calendar date, YYYY-MM-DD. */
export interface Fix extends LatLon {
  t: number;
  day: string;
  /** How this position was reached, when Google recorded it. */
  vehicle: Vehicle | null;
}

/** A Timeline export reduced to what the film needs. */
export interface Journal {
  fixes: Fix[];
  /** Every distinct place Google labelled as home or work. */
  privatePlaces: LatLon[];
}

export type JournalErrorCode = 'notJson' | 'notTimeline' | 'noMovement';

export class JournalError extends Error {
  constructor(readonly code: JournalErrorCode) {
    super(code);
  }
}
