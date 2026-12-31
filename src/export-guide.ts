import {
  mdiAccountCircle, mdiAccountMultiple, mdiAlertOutline, mdiBattery, mdiBrightness6, mdiCheckCircle, mdiChevronLeft, mdiCog, mdiContentCopy, mdiDeleteOutline,
  mdiEarth, mdiExportVariant, mdiFileDocumentOutline, mdiFolder, mdiFolderDownload, mdiGestureTap, mdiHistory, mdiInformationOutline, mdiMagnify, mdiMapMarker,
  mdiNavigation, mdiShieldAccount, mdiTarget, mdiTimelineClockOutline,
} from '@mdi/js';
import { t, type TextKey } from './i18n';

interface Row {
  text: TextKey;
  icon: string;
  tap?: true;
}

/** One pictured phone screen. */
interface Screen {
  title: TextKey;
  rows: Row[];
  /** Button at the bottom, the thing to tap. */
  button?: TextKey;
}

const exportRows: Row[] = [
  { text: 'phone.autoDelete', icon: mdiHistory },
  { text: 'phone.delete', icon: mdiDeleteOutline },
  { text: 'phone.export', icon: mdiExportVariant, tap: true },
];

/** In the order of the steps in the page. */
const ANDROID: Screen[] = [
  {
    title: 'phone.settings',
    rows: [
      { text: 'phone.display', icon: mdiBrightness6 },
      { text: 'phone.battery', icon: mdiBattery },
      { text: 'phone.location', icon: mdiMapMarker, tap: true },
    ],
  },
  {
    title: 'phone.location',
    rows: [
      { text: 'phone.permissions', icon: mdiShieldAccount },
      { text: 'phone.services', icon: mdiCog, tap: true },
    ],
  },
  {
    title: 'phone.services',
    rows: [
      { text: 'phone.earthquake', icon: mdiAlertOutline },
      { text: 'phone.accuracy', icon: mdiTarget },
      { text: 'phone.timeline', icon: mdiTimelineClockOutline, tap: true },
    ],
  },
  { title: 'phone.timeline', rows: exportRows },
  { title: 'phone.choose', rows: [{ text: 'phone.downloads', icon: mdiFolderDownload }, { text: 'phone.documents', icon: mdiFolder }], button: 'phone.save' },
  { title: 'phone.downloads', rows: [{ text: 'phone.complete', icon: mdiCheckCircle }, { text: 'phone.androidFile', icon: mdiFileDocumentOutline, tap: true }] },
];
const IPHONE: Screen[] = [
  { title: 'phone.maps', rows: [{ text: 'phone.search', icon: mdiMagnify }, { text: 'phone.picture', icon: mdiAccountCircle, tap: true }] },
  {
    title: 'phone.account',
    rows: [
      { text: 'phone.yourTimeline', icon: mdiTimelineClockOutline },
      { text: 'phone.sharing', icon: mdiAccountMultiple },
      { text: 'phone.settings', icon: mdiCog, tap: true },
    ],
  },
  {
    title: 'phone.settings',
    rows: [
      { text: 'phone.navigation', icon: mdiNavigation },
      { text: 'phone.privacy', icon: mdiMapMarker, tap: true },
      { text: 'phone.about', icon: mdiInformationOutline },
    ],
  },
  { title: 'phone.privacy', rows: exportRows },
  { title: 'phone.share', rows: [{ text: 'phone.copy', icon: mdiContentCopy }, { text: 'phone.saveFiles', icon: mdiFolder, tap: true }] },
  { title: 'phone.files', rows: [{ text: 'phone.downloads', icon: mdiFolderDownload }, { text: 'phone.onDevice', icon: mdiEarth }], button: 'phone.save' },
];

function icon(path: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const shape = document.createElementNS(ns, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

function textElement(tag: string, key: TextKey): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = t(key);
  return el;
}

function phone({ title, rows, button }: Screen): HTMLElement {
  const el = document.createElement('div');
  el.className = 'phone';
  // The sentences beside it say the same, so a screen reader can skip the picture.
  el.ariaHidden = 'true';
  const bar = textElement('b', title);
  bar.prepend(icon(mdiChevronLeft));
  el.append(bar);
  for (const row of rows) {
    const line = textElement('span', row.text);
    line.prepend(icon(row.icon));
    if (row.tap) {
      line.className = 'tap';
      line.append(icon(mdiGestureTap));
    }
    el.append(line);
  }
  if (button) {
    const save = textElement('em', button);
    save.append(icon(mdiGestureTap));
    el.append(save);
  }
  return el;
}

/** Adds a picture to every step of the guide and opens it on the visitor's own kind of phone. */
export function showExportGuide(): void {
  for (const [id, screens] of [['androidSteps', ANDROID], ['iphoneSteps', IPHONE]] as const) {
    const steps = document.getElementById(id)!.children;
    screens.forEach((screen, i) => steps[i].prepend(phone(screen)));
  }
  if (/iPhone|iPad/.test(navigator.userAgent)) (document.getElementById('iphone') as HTMLInputElement).checked = true;
}
