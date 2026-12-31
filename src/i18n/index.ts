import en from './en.json';

export type TextKey = keyof typeof en;

const LOCALE = 'en-GB';

export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  return en[key].replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name]));
}

const dayFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** @param day YYYY-MM-DD */
export const formatDay = (day: string) => dayFormat.format(new Date(day));

export const formatDayRange = (from: string, to: string) => dayFormat.formatRange(new Date(from), new Date(to));

export const formatNumber = (value: number, decimals: number) =>
  value.toLocaleString(LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** Fills the attributes named by data-i18n-hint, data-i18n-tip and data-i18n-label. The build fills data-i18n (vite.config.ts). */
export function fillAttributes(): void {
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-i18n-hint]')) el.placeholder = t(el.dataset.i18nHint as TextKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-tip]')) {
    el.dataset.tip = el.ariaLabel = t(el.dataset.i18nTip as TextKey);
    el.textContent = '?';
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) el.ariaLabel = t(el.dataset.i18nLabel as TextKey);
}
