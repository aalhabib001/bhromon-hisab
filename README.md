# safar.habib.com.bd (ভ্রমণ হিসাব)

Turns a Google Maps Timeline export into a travel video (upright, square or wide MP4, 720p or 1080p, 30 or 60 fps). Everything
runs in the browser: the Timeline file is not uploaded. Satellite tiles and place names are downloaded
for the areas in the video, so EOX and OpenFreeMap can see which areas were requested.

```
nvm use
npm install
npm run dev     # open the printed address and choose Timeline.json
npm test
npm run build   # static site in dist/
```

## How it works

1. `src/timeline` reads the export (Android, iPhone, older Takeout) in a worker and removes GPS errors.
2. `src/film` plans the video: `leg` (route lines), `trips` (far outings), `schedule` (when each line is
   drawn, and the seconds the user gave a trip) and `camera` (centre and zoom per frame). The result is a `Film`; nothing is drawn yet.
3. `src/map` loads the satellite tiles, borders and place names the camera will pass. Country shapes for
   splitting a trip come with the app (`world-atlas`, Natural Earth data).
4. `src/render` draws any moment of the film on a canvas, including the user's own texts (`captions`). The preview and the MP4 export use the same code.

## Credits

The idea and the look come from [Magic Timeline](https://magictimeline.vercel.app/) by
[@firefish_46](https://www.instagram.com/firefish_46/). The code here is written separately.
Ideas for features, such as the summary at the end, come from the users of
[Google Timeline Visualizer](https://github.com/mahlernim/google-timeline-visualizer) by mahlernim.

The credits at the bottom of the video are required by the map licences:
[Sentinel-2 cloudless](https://cloudless.eox.at) by EOX (2016 edition, CC BY 4.0) and
[OpenStreetMap](https://www.openstreetmap.org/copyright) through OpenMapTiles and OpenFreeMap.

The map behind the page is `src/world.svg`, drawn from Natural Earth data by `scripts/make-world.mjs`.
Vehicle icons: [Material Design Icons](https://pictogrammers.com/library/mdi/), Apache 2.0.

## Deploy

A push to `main` deploys by itself: Cloudflare runs the tests, builds the site and puts it on the addresses in `wrangler.jsonc`.
`npm run deploy` does the same from this computer, without the tests. Security headers are in `public/_headers`; a new map service must be added there too.
Cloudflare Web Analytics is switched on for the domain, and Cloudflare adds its script to the page. On another host, remove `privacy.visits` from the page.

## Licence

MIT, see `LICENSE`. The name and links shown on the page and in the videos are in `src/site.ts`.
