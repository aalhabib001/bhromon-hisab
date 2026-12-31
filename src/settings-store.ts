const KEY = 'timeline-video-settings';

/** Remembers the settings in this browser. The Timeline itself is never stored. */
export const settingsStore = {
  save(settings: object): void {
    localStorage.setItem(KEY, JSON.stringify(settings));
  },
  load<T>(): T | null {
    const saved = localStorage.getItem(KEY);
    return saved ? (JSON.parse(saved) as T) : null;
  },
  clear(): void {
    localStorage.removeItem(KEY);
  },
};
