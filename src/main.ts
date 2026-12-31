import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/700.css';
import '@fontsource-variable/anek-bangla/wdth.css';
import './style.css';
import { countsVisits, countVisit } from './analytics';
import { CaptionEditor } from './caption-editor';
import { EmptyRangeError, type Film, makeFilm, type Part } from './film/film';
import { type FormatName, FORMATS } from './film/frame';
import type { Days } from './film/stays';
import { showExportGuide } from './export-guide';
import { formatDay, formatNumber, t, type TextKey, translatePage } from './i18n';
import { BorderMap } from './map/borders';
import { loadCountries } from './map/countries';
import { loadPlaces } from './map/places';
import { SatelliteMap } from './map/satellite';
import { Preview } from './preview';
import { exportVideo, NoEncoderError } from './render/export';
import { planLabels } from './render/labels';
import type { Caption } from './render/captions';
import { type Look, measureLabel, Renderer } from './render/renderer';
import { MAP_STYLES, type MapStyleName, type PaletteName, PALETTES } from './render/style';
import type { VehicleChoice } from './render/vehicles';
import { SITE } from './site';
import { settingsStore } from './settings-store';
import type { Journal } from './timeline/journal';
import type { ParseReply } from './timeline/parse.worker';
import { sampleJournal } from './timeline/sample';
import { type EditedPart, TripEditor } from './trip-editor';

const LENGTHS = [20, 30, 40, 60];
const DEFAULT_LENGTH = 40;
const LIMITS = [15, 30, 45, 60, 90];
const DEFAULT_LIMIT = 60;
/** The sample is only a first impression, so it loads a lighter map. */
const MAX_TILES = { sample: 250, own: 900 };

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => byId<HTMLInputElement>(id);
const show = (id: string, visible: boolean) => {
  byId(id).hidden = !visible;
};
const setText = (id: string, value: string) => {
  byId(id).textContent = value;
};

translatePage();
showExportGuide();
for (const [id, href] of [['sourceLink', SITE.source], ['authorLink', SITE.authorPage]]) byId<HTMLAnchorElement>(id).href = href;
setText('authorLink', SITE.author);
show('visits', countsVisits);
if (countsVisits) countVisit();
const range = byId<HTMLSelectElement>('range');
const length = byId<HTMLSelectElement>('seconds');
const limit = byId<HTMLSelectElement>('limit');
const secondsOptions = (choices: number[], chosen: number) =>
  choices.map((s) => new Option(t('settings.seconds', { seconds: s }), String(s), s === chosen, s === chosen));
length.append(...secondsOptions(LENGTHS, DEFAULT_LENGTH));
limit.append(...secondsOptions(LIMITS, DEFAULT_LIMIT));

const fillSelect = (id: string, names: string[]) =>
  byId<HTMLSelectElement>(id).append(...names.map((n) => new Option(t(`style.${id}.${n}` as TextKey), n)));
fillSelect('format', Object.keys(FORMATS));
fillSelect('mapStyle', Object.keys(MAP_STYLES));
fillSelect('palette', [...Object.keys(PALETTES), 'one']);

/** Settings that are remembered as they stand on the page. */
const FIELDS = ['title', 'maker', 'range', 'from', 'to', 'seconds', 'fit', 'limit', 'format', 'mapStyle', 'palette', 'colour', 'hide', 'names', 'borders', 'vehicles', 'miles'];
interface SavedSettings {
  fields: Record<string, string | boolean>;
  parts: EditedPart[];
  vehicleChoices: VehicleChoice[];
  captions: Caption[];
}
const isCheckbox = (el: HTMLInputElement) => el.type === 'checkbox';

const map = new SatelliteMap();
const borders = new BorderMap();
const preview = new Preview();

let journal: Journal = sampleJournal();
let isSample = true;
/** The film on screen, and `ready` once its map and names are complete. */
let current: { film: Film; renderer: Renderer; ready: Promise<void> } | undefined;
let building = new AbortController();
let exporting: AbortController | undefined;
let videoUrl: string | undefined;

/** Shows a changed title, text or unit; the film itself stays the same. */
function updateLook(): void {
  if (!current) return;
  current.renderer.look = readLook();
  resetExport();
  preview.refresh();
  saveSettings();
}

function showAlone({ from, to }: Days): void {
  range.value = 'custom';
  input('from').value = from;
  input('to').value = to;
  show('customDates', true);
  build();
}

const tripEditor = new TripEditor(byId('scenes'), byId('allTrips'), loadCountries(), (focus) => build(focus), updateLook, showAlone);
const captionEditor = new CaptionEditor(byId('captions'), updateLook);

const readLook = (): Look => ({
  title: input('title').value.trim(),
  miles: input('miles').checked,
  placeNames: input('names').checked,
  borders: input('borders').checked,
  maker: input('maker').value.trim(),
  captions: captionEditor.captions,
  colours: input('palette').value === 'one' ? [input('colour').value] : PALETTES[input('palette').value as PaletteName],
  vehicles: input('vehicles').checked,
  vehicleChoices: tripEditor.vehicleChoices,
});

function saveSettings(): void {
  if (isSample) return;
  const { parts, vehicleChoices } = tripEditor;
  const fields = Object.fromEntries(FIELDS.map((id) => [id, isCheckbox(input(id)) ? input(id).checked : input(id).value]));
  settingsStore.save({ fields, parts, vehicleChoices, captions: captionEditor.captions } satisfies SavedSettings);
}

function restoreSettings({ fields, parts, vehicleChoices, captions }: SavedSettings): void {
  // Settings saved by an older version lack the newer fields.
  for (const id of FIELDS.filter((f) => f in fields)) {
    const el = input(id);
    if (typeof fields[id] === 'boolean') el.checked = fields[id];
    // A year from another Timeline file is not in this one's list.
    else if (id !== 'range' || [...range.options].some((o) => o.value === fields.range)) el.value = fields[id];
  }
  tripEditor.parts = parts;
  tripEditor.vehicleChoices = vehicleChoices;
  captionEditor.captions = captions;
}

function chosenDates(): { from: string; to: string } {
  if (range.value === 'custom') return { from: input('from').value, to: input('to').value };
  if (range.value === 'all' || isSample) return { from: journal.fixes[0].day, to: journal.fixes[journal.fixes.length - 1].day };
  return { from: `${range.value}-01-01`, to: `${range.value}-12-31` };
}

/** A finished or running export no longer matches the settings. */
function resetExport(): void {
  exporting?.abort();
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoUrl = undefined;
  show('done', false);
  show('make', true);
}

function showMapError(message: string): void {
  setText('mapErrorText', message);
  show('mapError', true);
}

async function loadMap(film: Film, signal: AbortSignal): Promise<void> {
  setText('loadText', t('player.draft'));
  show('loading', true);
  const failed = await map.prepare(
    film.camera,
    input('mapStyle').value as MapStyleName,
    isSample ? MAX_TILES.sample : MAX_TILES.own,
    signal,
    (share) => {
      byId<HTMLProgressElement>('loadBar').value = share;
      preview.refresh();
    },
    () => setText('loadText', t('player.sharpen')),
  );
  show('loading', false);
  preview.refresh();
  if (failed) showMapError(t('error.map', { percent: Math.ceil(failed * 100) }));
}

async function loadBorders(film: Film, signal: AbortSignal): Promise<void> {
  try {
    await borders.prepare(film.camera);
  } catch (e) {
    console.error(e);
    if (!signal.aborted) showMapError(t('error.borders'));
  }
  preview.refresh();
}

async function loadLabels(film: Film, renderer: Renderer, signal: AbortSignal): Promise<void> {
  try {
    const places = await loadPlaces(film);
    if (signal.aborted) return;
    renderer.labels = planLabels(film, places, measureLabel(preview.ctx));
    preview.refresh();
  } catch (e) {
    console.error(e);
    if (!signal.aborted) showMapError(t('error.names'));
  }
}

function addDates(): void {
  const from = input('partFrom').value;
  const to = input('partTo').value;
  setText('partError', '');
  if (!from || !to || from > to) return setText('partError', t('error.partOrder'));
  if (!current?.film.fixes.some((f) => f.day >= from && f.day <= to)) return setText('partError', t('error.partEmpty'));
  if (!tripEditor.add({ from, to })) setText('partError', t('error.partOverlap'));
}

/**
 * Plans the film for the current settings and starts loading its map.
 *
 * @param focus part the preview should start at
 */
async function build(focus?: Part): Promise<void> {
  building.abort();
  building = new AbortController();
  const { signal } = building;
  resetExport();
  setText('settingsError', '');
  show('mapError', false);
  saveSettings();
  try {
    const film = makeFilm(
      journal,
      { ...chosenDates(), maxSeconds: Number(length.value), limit: input('fit').checked ? Number(limit.value) : null, parts: tripEditor.parts, hidePrivatePlaces: input('hide').checked, format: input('format').value as FormatName },
      Math.random,
    );
    const renderer = new Renderer(film, map, borders, readLook());
    const ready = Promise.all([loadMap(film, signal), loadLabels(film, renderer, signal), loadBorders(film, signal)]).then(() => {});
    current = { film, renderer, ready };
    byId<HTMLButtonElement>('make').disabled = false;
    tripEditor.show(film);
    setText('filmLength', t('parts.length', { seconds: Math.round(film.duration) }));
    const shrunk = film.duration < film.fullDuration - 0.5;
    show('shrunk', shrunk);
    if (shrunk) setText('shrunk', t('fit.shrunk', { full: Math.round(film.fullDuration), ten: formatNumber((10 * film.duration) / film.fullDuration, 1) }));
    captionEditor.offerTrips(film);
    preview.show(film, renderer, film.scenes.find((s) => focus && s.part === focus)?.start ?? 0);
    await ready;
  } catch (e) {
    if (signal.aborted) return;
    if (!(e instanceof EmptyRangeError)) throw e;
    current = undefined;
    byId<HTMLButtonElement>('make').disabled = true;
    show('loading', false);
    setText('settingsError', t('error.emptyRange'));
  }
}

function setDefaultTitle(): void {
  const year = /^\d{4}$/.test(range.value) ? range.value : '';
  input('title').value = t('settings.defaultTitle', { year }).trim();
}

function openJournal(opened: Journal): void {
  journal = opened;
  isSample = false;
  tripEditor.clear();
  captionEditor.clear();
  const first = journal.fixes[0].day;
  const last = journal.fixes[journal.fixes.length - 1].day;
  const years = [...new Set(journal.fixes.map((f) => f.day.slice(0, 4)))].reverse();
  range.replaceChildren(
    ...years.map((y) => new Option(y, y)),
    new Option(t('settings.everything'), 'all'),
    new Option(t('settings.customDates'), 'custom'),
  );
  for (const id of ['from', 'to']) {
    input(id).min = first;
    input(id).max = last;
  }
  input('from').value = first;
  input('to').value = last;
  setDefaultTitle();
  const saved = settingsStore.load<SavedSettings>();
  if (saved) restoreSettings(saved);
  show('customDates', range.value === 'custom');
  show('oneColour', input('palette').value === 'one');
  setText('fileNote', t('file.range', { from: formatDay(first), to: formatDay(last) }));
  show('sampleNote', false);
  show('settings', true);
  build();
}

function readFiles(files: FileList): void {
  if (!files.length) return;
  setText('fileError', '');
  setText('fileLabel', t('file.reading'));
  const worker = new Worker(new URL('./timeline/parse.worker.ts', import.meta.url), { type: 'module' });
  const finish = () => {
    worker.terminate();
    input('file').value = '';
    setText('fileLabel', t(isSample ? 'file.choose' : 'file.another'));
  };
  worker.onmessage = ({ data }: MessageEvent<ParseReply>) => {
    if ('journal' in data) openJournal(data.journal);
    else setText('fileError', t(`error.${data.error}`));
    finish();
  };
  worker.onerror = () => {
    setText('fileError', t('error.unreadable'));
    finish();
  };
  worker.postMessage([...files]);
}

async function makeVideo(): Promise<void> {
  if (!current || exporting) return;
  const { film, renderer, ready } = current;
  const task = (exporting = new AbortController());
  const bar = byId<HTMLProgressElement>('exportBar');
  bar.removeAttribute('value');
  setText('settingsError', '');
  setText('exportText', t('export.waiting'));
  show('make', false);
  show('working', true);
  preview.setPlaying(false);
  try {
    await ready;
    setText('exportText', t('export.working'));
    const video = await exportVideo(film, renderer, task.signal, (share) => {
      bar.value = share;
    });
    videoUrl = URL.createObjectURL(video);
    const link = byId<HTMLAnchorElement>('download');
    link.href = videoUrl;
    link.download = `timeline-${film.firstDay}-${film.lastDay}.mp4`;
    setText(
      'exportInfo',
      t('export.info', { width: film.camera.format.width, height: film.camera.format.height, seconds: Math.round(film.duration), size: formatNumber(video.size / 1e6, 0) }),
    );
    show('done', true);
  } catch (e) {
    show('make', true);
    if (!task.signal.aborted) {
      console.error(e);
      setText('settingsError', t(e instanceof NoEncoderError ? 'error.noEncoder' : 'error.export'));
    }
  } finally {
    exporting = undefined;
    show('working', false);
  }
}

input('file').onchange = () => readFiles(input('file').files!);
const dropZone = document.querySelector('.file')!;
addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('over');
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) dropZone.classList.remove('over');
});
addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('over');
  readFiles(e.dataTransfer!.files);
});

range.onchange = () => {
  show('customDates', range.value === 'custom');
  setDefaultTitle();
  build();
};
limit.onchange = () => {
  input('fit').checked = true;
  build();
};
for (const id of ['seconds', 'fit', 'hide', 'from', 'to', 'format', 'mapStyle']) byId(id).onchange = () => build();
for (const id of ['title', 'maker', 'names', 'miles', 'borders', 'vehicles', 'colour']) {
  byId(id).oninput = updateLook;
}
input('palette').onchange = () => {
  show('oneColour', input('palette').value === 'one');
  updateLook();
};
byId('resetSettings').onclick = () => {
  settingsStore.clear();
  byId<HTMLFormElement>('settings').reset();
  openJournal(journal);
};
byId('retry').onclick = () => build();
byId('addPart').onclick = addDates;
byId('addCaption').onclick = () => captionEditor.add();
byId('cancel').onclick = () => exporting?.abort();
byId<HTMLFormElement>('settings').onsubmit = (e) => {
  e.preventDefault();
  makeVideo();
};

setDefaultTitle();
// Canvas text does not wait for web fonts, so they are loaded before the first frame.
Promise.all([500, 700].map((weight) => document.fonts.load(`${weight} 40px Montserrat`))).then(() => build());
