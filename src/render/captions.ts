import type { Film } from '../film/film';
import { legEnd } from '../film/leg';
import type { Days } from '../film/stays';

export const CAPTION_PLACES = ['top', 'middle', 'bottom'] as const;

/** Text the user puts on the video. */
export interface Caption {
  text: string;
  place: (typeof CAPTION_PLACES)[number];
  when: 'always' | 'opening' | 'ending' | Days;
}

const OPENING_SECONDS = 4;

/**
 * Film time during which a caption shows.
 *
 * @returns null when the film has no routes on the caption's days
 */
export function captionWindow(film: Film, when: Caption['when']): { start: number; end: number } | null {
  if (when === 'always') return { start: 0, end: film.duration };
  if (when === 'opening') return { start: 0, end: OPENING_SECONDS };
  if (when === 'ending') return { start: film.travelEnd, end: film.duration };
  const legs = film.legs.filter((l) => l.day >= when.from && l.day <= when.to);
  // A trip can share its first or last day with an ordinary drive, which should not carry its text.
  const onTrip = legs.filter((l) => l.trip !== null);
  const shown = onTrip.length ? onTrip : legs;
  return shown.length ? { start: shown[0].start, end: Math.max(...shown.map(legEnd)) } : null;
}
