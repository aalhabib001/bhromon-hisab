import en from './en.json';
import nl from './nl.json';

export type TextKey = keyof typeof en;

const isDutch = typeof navigator !== 'undefined' && navigator.language.startsWith('nl');
const texts: Record<TextKey, string> = isDutch ? nl : en;
const locale = isDutch ? 'nl' : 'en-GB';

export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  return texts[key].replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name]));
}

const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** @param day YYYY-MM-DD */
export const formatDay = (day: string) => dayFormat.format(new Date(day));

export const formatDayRange = (from: string, to: string) => dayFormat.formatRange(new Date(from), new Date(to));

export const formatNumber = (value: number, decimals: number) =>
  value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** Fills every element that names its text in data-i18n, data-i18n-hint, data-i18n-tip or data-i18n-label. */
export function translatePage(): void {
  document.documentElement.lang = isDutch ? 'nl' : 'en';
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as TextKey);
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-hint]')) el.placeholder = t(el.dataset.i18nHint as TextKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-tip]')) {
    el.dataset.tip = el.ariaLabel = t(el.dataset.i18nTip as TextKey);
    el.textContent = '?';
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) el.ariaLabel = t(el.dataset.i18nLabel as TextKey);
}
