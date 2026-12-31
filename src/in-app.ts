import { t } from './i18n';
import { SITE } from './site';

/** Browsers inside other apps, which often cannot save a file. */
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Messenger|musical_ly|BytedanceWebview|Snapchat|\bLine\//;

/** Tells visitors inside another app how to open the site in a real browser. */
export function warnInApp(): void {
  if (!IN_APP.test(navigator.userAgent)) return;
  document.getElementById('inApp')!.hidden = false;
  // Only Android lets a page open Chrome.
  const open = document.getElementById('openChrome') as HTMLAnchorElement;
  open.hidden = !/Android/.test(navigator.userAgent);
  open.href = `intent://${SITE.address}/#Intent;scheme=https;package=com.android.chrome;end`;
  const copy = document.getElementById('copyLink')!;
  copy.onclick = () =>
    navigator.clipboard.writeText(`https://${SITE.address}/`).then(
      () => (copy.textContent = t('inApp.copied')),
      () => (copy.textContent = t('inApp.notCopied', { address: SITE.address })),
    );
}
