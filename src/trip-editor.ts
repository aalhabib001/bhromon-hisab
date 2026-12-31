import type { Film, Part, Scene } from './film/film';
import { activeDays, type Days, staysIn } from './film/stays';
import { formatDayRange, formatNumber, t } from './i18n';
import { loadCountries } from './map/countries';
import { pickFor, type VehicleChoice, type VehiclePick } from './render/vehicles';
import { VEHICLES } from './timeline/vehicle';

/** Trips listed until the user asks for all of them, longest first. */
const SHORT_LIST = 4;
const SECONDS = { min: 0.5, max: 90, step: 0.5, added: 15, alone: 30 };
const PICKS: VehiclePick[] = ['recorded', 'dot', ...VEHICLES];

export interface EditedPart extends Part {
  country: string | null;
  /** The trip this part was split from. */
  trip: Days | null;
}

const sameDays = (a: Days | null, b: Days | null) => a?.from === b?.from && a?.to === b?.to;
const toStep = (seconds: number) => Math.max(SECONDS.min, Math.round(seconds / SECONDS.step) * SECONDS.step);

/** Shares a trip's time among its pieces by their days. What rounding takes from one goes to the next, so the total stays. */
export function shareSeconds(seconds: number, days: number[]): number[] {
  const perDay = seconds / days.reduce((a, b) => a + b, 0);
  let left = 0;
  return days.map((n) => {
    left += perDay * n;
    const share = toStep(left);
    left -= share;
    return share;
  });
}

const formatSeconds = (s: number) => t('parts.seconds', { seconds: formatNumber(s, Number.isInteger(s) ? 0 : 1) });

/** @param tip explains the action on hover and keyboard focus */
function linkButton(label: string, tip: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link';
  button.textContent = label;
  button.dataset.tip = tip;
  button.onclick = onClick;
  return button;
}

/** The list of trips, countries and days with a time slider for each. */
export class TripEditor {
  parts: EditedPart[] = [];
  vehicleChoices: VehicleChoice[] = [];
  private film?: Film;
  private showsAll = false;
  /** Rows whose options are open, by their dates; the list is rebuilt after every change. */
  private readonly open = new Set<string>();

  /**
   * @param onChange called when the film must change, with the part that was changed or added
   * @param onVehicle called when only a vehicle changed
   * @param onAlone called when the user wants a video of just these days
   */
  constructor(
    private readonly list: HTMLElement,
    private readonly allButton: HTMLElement,
    private readonly onChange: (focus?: Part) => void,
    private readonly onVehicle: () => void,
    private readonly onAlone: (days: Days) => void,
  ) {
    allButton.onclick = () => {
      this.showsAll = !this.showsAll;
      this.show(this.film!);
    };
  }

  show(film: Film): void {
    this.film = film;
    const found = film.scenes.filter((s) => !s.part).sort((a, b) => b.trip.km - a.trip.km);
    const longest = this.showsAll ? found : found.slice(0, SHORT_LIST);
    this.allButton.hidden = found.length <= SHORT_LIST;
    this.allButton.textContent = this.showsAll ? t('parts.showLongest') : t('parts.showAll', { count: film.scenes.length });
    const rows: HTMLElement[] = [];
    let group: { trip: Days; list: HTMLUListElement } | undefined;
    for (const scene of film.scenes) {
      const part = this.parts.find((p) => p === scene.part);
      if (!part && !longest.includes(scene)) continue;
      if (!part?.trip) {
        rows.push(this.row(scene, part));
        continue;
      }
      if (!group || !sameDays(group.trip, part.trip)) {
        group = { trip: part.trip, list: document.createElement('ul') };
        rows.push(this.groupRow(part.trip, group.list));
      }
      group.list.append(this.row(scene, part));
    }
    this.list.replaceChildren(...rows);
  }

  clear(): void {
    this.parts = [];
    this.vehicleChoices = [];
  }

  /** @returns false when the dates overlap a part that is already there */
  add(days: Days): boolean {
    if (this.parts.some((p) => days.from <= p.to && days.to >= p.from)) return false;
    const part = { ...days, seconds: SECONDS.added, country: null, trip: null };
    this.parts.push(part);
    this.onChange(part);
    return true;
  }

  /** Without its own time a trip shown alone would last only a few seconds. */
  private showAlone(days: Days): void {
    if (!this.parts.some((p) => p.from >= days.from && p.to <= days.to)) {
      this.parts.push({ ...days, seconds: SECONDS.alone, country: null, trip: null });
    }
    this.onAlone(days);
  }

  /** A closed box for everything but the slider, so the list stays calm. */
  private options(days: Days): { options: HTMLDetailsElement; actions: HTMLDivElement } {
    const key = `${days.from}/${days.to}`;
    const options = document.createElement('details');
    options.open = this.open.has(key);
    options.ontoggle = () => (options.open ? this.open.add(key) : this.open.delete(key));
    const summary = document.createElement('summary');
    summary.textContent = t('parts.options');
    const actions = document.createElement('div');
    actions.className = 'actions';
    options.append(summary, actions);
    return { options, actions };
  }

  private vehicleSelect(days: Days): HTMLSelectElement {
    const select = document.createElement('select');
    select.ariaLabel = t('vehicle.label', { dates: formatDayRange(days.from, days.to) });
    const pick = pickFor(this.vehicleChoices, days);
    select.append(...PICKS.map((p) => new Option(t(`vehicle.${p}`), p, false, p === pick)));
    select.onchange = () => {
      // Choices for days inside this range would keep hiding the new one.
      this.vehicleChoices = this.vehicleChoices.filter((c) => c.from < days.from || c.to > days.to);
      this.vehicleChoices.push({ ...days, pick: PICKS.find((p) => p === select.value)! });
      this.onVehicle();
      this.show(this.film!);
    };
    return select;
  }

  private replace(old: EditedPart | undefined, ...parts: EditedPart[]): void {
    this.parts = [...this.parts.filter((p) => p !== old), ...parts];
    this.onChange(parts[0]);
  }

  /** Divides a trip into parts that share its time. Only a trip too short for the slider's minimum gets longer. */
  private split(scene: Scene, part: EditedPart | undefined, pieces: (Days & { country: string | null; days: number })[]): void {
    const trip = part?.trip ?? { from: scene.trip.firstDay, to: scene.trip.lastDay };
    const shares = shareSeconds(scene.seconds ?? 0, pieces.map((p) => p.days));
    this.replace(part, ...pieces.map(({ from, to, country }, i) => ({ from, to, country, trip, seconds: shares[i] })));
  }

  private groupRow(trip: Days, list: HTMLUListElement): HTMLLIElement {
    const parts = this.parts.filter((p) => sameDays(p.trip, trip));
    const seconds = parts.reduce((sum, p) => sum + p.seconds, 0);
    const name = document.createElement('strong');
    name.textContent = formatDayRange(trip.from, trip.to);
    const total = document.createElement('span');
    total.className = 'hint';
    total.textContent = formatSeconds(seconds);
    const join = linkButton(t('parts.join'), t('tip.join'), () => {
      this.parts = this.parts.filter((p) => !sameDays(p.trip, trip));
      this.replace(undefined, { ...trip, seconds: Math.min(SECONDS.max, seconds), country: null, trip: null });
    });
    const row = document.createElement('li');
    const { options, actions } = this.options(trip);
    actions.append(join, linkButton(t('parts.alone'), t('tip.alone'), () => this.showAlone(trip)), this.vehicleSelect(trip));
    row.append(name, ' ', total, options, list);
    return row;
  }

  private row(scene: Scene, part: EditedPart | undefined): HTMLLIElement {
    const { trip, seconds } = scene;
    const range = { from: trip.firstDay, to: trip.lastDay };
    const dates = formatDayRange(range.from, range.to);
    const name = document.createElement('strong');
    name.textContent = part?.country ? `${part.country}, ${dates}` : dates;
    const size = document.createElement('span');
    size.className = 'hint';
    size.textContent = t(trip.days === 1 ? 'parts.day' : 'parts.days', { days: trip.days, distance: formatNumber(trip.km, 0) });

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(SECONDS.min);
    slider.max = String(SECONDS.max);
    slider.step = String(SECONDS.step);
    slider.value = String(seconds ?? SECONDS.min);
    slider.ariaLabel = t('parts.slider', { dates });
    const value = document.createElement('output');
    value.textContent = seconds === null ? t('parts.quick') : formatSeconds(toStep(seconds));
    slider.oninput = () => {
      value.textContent = formatSeconds(Number(slider.value));
    };
    slider.onchange = () =>
      this.replace(part, { ...range, country: part?.country ?? null, trip: part?.trip ?? null, seconds: Number(slider.value) });
    const control = document.createElement('div');
    control.className = 'transport';
    control.append(slider, value);

    const { options, actions } = this.options(range);
    this.addSplitButtons(actions, scene, part, range);
    if (!part?.trip) actions.append(linkButton(t('parts.alone'), t('tip.alone'), () => this.showAlone(range)));
    if (part && !part.trip) {
      actions.append(
        linkButton(t('parts.reset'), t('tip.reset'), () => {
          this.parts = this.parts.filter((p) => p !== part);
          this.onChange();
        }),
      );
    }
    // Days that pass quickly have no scene, so no vehicle either.
    if (seconds !== null) actions.append(this.vehicleSelect(range));
    const row = document.createElement('li');
    row.append(name, ' ', size, control, options);
    return row;
  }

  private async addSplitButtons(actions: HTMLElement, scene: Scene, part: EditedPart | undefined, range: Days): Promise<void> {
    const { fixes } = this.film!;
    const days = activeDays(fixes, range);
    if (days.length > 1) {
      const pieces = days.map((d) => ({ ...d, country: part?.country ?? null, days: 1 }));
      actions.prepend(linkButton(t('parts.splitDays'), t('tip.splitDays'), () => this.split(scene, part, pieces)));
    }
    const stays = staysIn(fixes, range, await loadCountries());
    if (stays.length > 1) actions.prepend(linkButton(t('parts.splitCountries', { count: stays.length }), t('tip.splitCountries'), () => this.split(scene, part, stays)));
  }
}
