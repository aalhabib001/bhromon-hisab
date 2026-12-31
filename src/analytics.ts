const TOKEN = import.meta.env.VITE_ANALYTICS_TOKEN;

/** Development and copies of this site without a token don't count visits. */
export const countsVisits = Boolean(TOKEN);

/** Loads Cloudflare Web Analytics: page visits only, without cookies. */
export function countVisit(): void {
  const script = document.createElement('script');
  script.defer = true;
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.dataset.cfBeacon = JSON.stringify({ token: TOKEN });
  document.head.append(script);
}
