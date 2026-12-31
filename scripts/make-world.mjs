// Draws public/world.svg, the map behind the page. Run: node scripts/make-world.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { geoMercator, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';

const WIDTH = 1600;
const HEIGHT = 1000;
const STOPS = [[90.4, 23.8], [39.2, 21.5], [4.8, 52.3], [2.2, 41.4], [90.4, 23.8]];

const atlas = JSON.parse(readFileSync(new URL('../node_modules/world-atlas/countries-110m.json', import.meta.url)));
const projection = geoMercator().center([46, 36]).scale(760).translate([WIDTH / 2, HEIGHT / 2]).clipExtent([[0, 0], [WIDTH, HEIGHT]]);
const path = geoPath(projection).digits(1);
const stops = STOPS.map((s) => projection(s));
const arcs = stops.slice(1).map(([x, y], i) => {
  const [px, py] = stops[i];
  return `M${px.toFixed(1)} ${py.toFixed(1)}Q${((px + x) / 2).toFixed(1)} ${((py + y) / 2 - Math.abs(x - px) * 0.18).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
});
const dots = stops.slice(0, -1).map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6"/>`);

writeFileSync(
  new URL('../public/world.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="xMidYMid slice">
<path fill="#124a63" d="${path(feature(atlas, atlas.objects.land))}"/>
<path fill="none" stroke="#1b5a77" d="${path(mesh(atlas, atlas.objects.countries, (a, b) => a !== b))}"/>
<g fill="none" stroke="#ff5d9e" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 11" opacity=".35"><path d="${arcs.join('')}"/></g>
<g fill="#ffc83d" opacity=".3">${dots.join('')}</g>
</svg>
`,
);
