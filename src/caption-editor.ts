import type { Film } from './film/film';
import type { Days } from './film/stays';
import { formatDayRange, t } from './i18n';
import { type Caption, CAPTION_PLACES } from './render/captions';

const MOMENTS = ['always', 'opening', 'ending'] as const;
const MAX_LENGTH = 120;
const dayKey = (d: Days) => `${d.from}/${d.to}`;

function select(label: string, options: HTMLOptionElement[], onPick: (value: string) => void): HTMLSelectElement {
  const el = document.createElement('select');
  el.ariaLabel = label;
  el.append(...options);
  el.onchange = () => onPick(el.value);
  return el;
}

/** The list of text boxes on the page. */
export class CaptionEditor {
  captions: Caption[] = [];
  private trips: Days[] = [];

  /** @param onChange called after every edit */
  constructor(
    private readonly list: HTMLElement,
    private readonly onChange: () => void,
  ) {}

  add(): void {
    this.captions.push({ text: '', place: 'bottom', when: 'always' });
    this.render();
    this.list.querySelector<HTMLElement>('li:last-child textarea')!.focus();
  }

  /** Offers the film's trips as moments to show a text. */
  offerTrips(film: Film): void {
    this.trips = film.scenes.filter((s) => s.seconds !== null).map((s) => ({ from: s.trip.firstDay, to: s.trip.lastDay }));
    this.render();
  }

  clear(): void {
    this.captions = [];
    this.render();
  }

  private render(): void {
    this.list.replaceChildren(...this.captions.map((c) => this.row(c)));
  }

  private row(caption: Caption): HTMLLIElement {
    const text = document.createElement('textarea');
    text.rows = 2;
    text.maxLength = MAX_LENGTH;
    text.placeholder = t('caption.placeholder');
    text.ariaLabel = t('caption.text');
    text.value = caption.text;
    text.oninput = () => {
      caption.text = text.value;
      this.onChange();
    };

    const place = select(
      t('caption.place'),
      CAPTION_PLACES.map((p) => new Option(t(`caption.place.${p}`), p, false, p === caption.place)),
      (value) => {
        caption.place = CAPTION_PLACES.find((p) => p === value)!;
        this.onChange();
      },
    );

    // The caption's own days stay on offer when the trips around them change.
    const days = new Map(this.trips.map((d) => [dayKey(d), d]));
    if (typeof caption.when === 'object') days.set(dayKey(caption.when), caption.when);
    const picked = typeof caption.when === 'object' ? dayKey(caption.when) : caption.when;
    const when = select(
      t('caption.when'),
      [
        ...MOMENTS.map((m) => new Option(t(`caption.when.${m}`), m, false, m === picked)),
        ...[...days].map(([key, d]) => new Option(formatDayRange(d.from, d.to), key, false, key === picked)),
      ],
      (value) => {
        caption.when = MOMENTS.find((m) => m === value) ?? days.get(value)!;
        this.onChange();
      },
    );

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'link';
    remove.textContent = t('caption.remove');
    remove.onclick = () => {
      this.captions = this.captions.filter((c) => c !== caption);
      this.render();
      this.onChange();
    };

    const pickers = document.createElement('div');
    pickers.className = 'pair field';
    pickers.append(place, when);
    const box = document.createElement('div');
    box.className = 'field';
    box.append(text);
    const row = document.createElement('li');
    row.append(box, pickers, remove);
    return row;
  }
}
