import type { Film } from '../film/film';
import { type Format, FPS } from '../film/frame';
import { type Leg, legEnd, legKm, type Position, positionAt } from '../film/leg';
import { clamp, smooth } from '../geo';
import { mdiFacebook } from '@mdi/js';
import type { BorderMap } from '../map/borders';
import type { SatelliteMap } from '../map/satellite';
import { OPEN_MAP, SATELLITE } from '../map/sources';
import { formatDay, formatDayRange, formatNumber, t as text } from '../i18n';
import { type Caption, captionWindow } from './captions';
import { SITE } from '../site';
import { type Label, LABEL_LIFT } from './labels';
import { kmByVehicle } from './recap';
import type { Vehicle } from '../timeline/vehicle';
import { drawVehicle, vehicleAt, type VehicleChoice, vehicleIcon } from './vehicles';

export interface Look {
  title: string;
  miles: boolean;
  placeNames: boolean;
  borders: boolean;
  /** Who made the video; empty shows nothing. */
  maker: string;
  captions: Caption[];
  /** Route colours, used in turn. */
  colours: string[];
  /** Show a vehicle instead of the dot on trips. */
  vehicles: boolean;
  vehicleChoices: VehicleChoice[];
  /** End with a card of countries and distance per vehicle. */
  recap: boolean;
}

const FONT = 'Montserrat, "Noto Sans", "Noto Sans Bengali", sans-serif';
const LABEL_FONT = `700 22px ${FONT}`;
const LABEL_SPACING = '2.4px';
const MILES_PER_KM = 0.621371;

const LINE = { featured: 4.6, everyday: 3.2 };
/** Wide, faint strokes added on top of each other make the neon glow: [width, opacity]. */
const GLOW = [
  [30, 0.05],
  [20, 0.07],
  [12, 0.13],
];
const DASH = [13, 11];
const TAIL_PX = 190;
const DOT_FADE_SECONDS = 0.45;
const HEADING_SECONDS = 0.3;
/** Above this many legs, finished everyday lines lose their glow to keep playback smooth. */
const MANY_LEGS = 160;

const CAPTION_WIDTH = 900;
const CAPTION_FADE_SECONDS = 0.35;
const RECAP = { width: 980, vehicles: 4 };

type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const css = (c: number[], alpha = 1) => `rgb(${c.map(Math.round).join(' ')} / ${alpha})`;

interface LegPath {
  solid: Path2D;
  dashed: Path2D;
}

interface Dot {
  leg: Leg;
  at: Position;
  alpha: number;
}

interface TextStyle {
  size: number;
  weight: 500 | 700;
  alpha?: number;
}

/** Darkness over the map: strong behind the titles, lighter at the bottom and in the corners. */
function makeShade({ width, height }: Format): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width / 4;
  canvas.height = height / 4;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(canvas.width, canvas.height);
  for (let i = 0; i < canvas.width * canvas.height; i++) {
    const x = (i % canvas.width) / canvas.width;
    const y = Math.floor(i / canvas.width) / canvas.height;
    const top = 0.68 * clamp(1 - y / 0.34, 0, 1) ** 0.85;
    const bottom = 0.58 * clamp((y - 0.77) / 0.23, 0, 1) ** 1.2;
    const corner = 0.26 * clamp(Math.hypot((x - 0.5) * 1.3, (y - 0.5) * 1.6) - 0.45, 0, 1);
    image.data[i * 4 + 3] = 255 * (1 - (1 - top) * (1 - bottom) * (1 - corner));
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function makeHalo(colour: string, radius: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = radius * 2;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
  for (let i = 0; i <= 16; i++) {
    const r = i / 16;
    gradient.addColorStop(r, css(rgb(colour), 0.85 * Math.exp(-((r / 0.38) ** 2)) * (1 - r ** 4)));
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, radius * 2, radius * 2);
  return canvas;
}

export const measureLabel = (ctx: CanvasRenderingContext2D) => (label: string) => {
  ctx.font = LABEL_FONT;
  ctx.letterSpacing = LABEL_SPACING;
  const { width } = ctx.measureText(label);
  ctx.letterSpacing = '0px';
  return width;
};

/** Breaks a line between words where it gets wider than a caption may be. */
function wrap(ctx: CanvasRenderingContext2D, line: string): string[] {
  const lines = [''];
  for (const word of line.split(' ')) {
    const longer = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines[lines.length - 1] && ctx.measureText(longer).width > CAPTION_WIDTH) lines.push(word);
    else lines[lines.length - 1] = longer;
  }
  return lines;
}

/** Draws the film. Any moment can be drawn on its own, in any order. */
export class Renderer {
  labels: Label[] = [];
  /** For the closing card. */
  countries: string[] = [];
  private rides?: { choices: VehicleChoice[]; km: [Vehicle, number][] };
  private readonly shade: HTMLCanvasElement;
  private readonly format: Format;
  private readonly halos = new Map<string, HTMLCanvasElement>();
  /** Paths are stored relative to this point, to stay within canvas number precision. */
  private readonly origin: { x: number; y: number };
  private readonly paths: LegPath[];

  constructor(
    private readonly film: Film,
    private readonly map: SatelliteMap,
    private readonly borders: BorderMap,
    public look: Look,
  ) {
    this.format = film.camera.format;
    this.shade = makeShade(this.format);
    this.origin = { x: film.camera.x[0], y: film.camera.y[0] };
    this.paths = film.legs.map((leg) => this.pathUpTo(leg, { i: leg.x.length - 1, f: 1 }));
  }

  /**
   * @param t film time in seconds
   * @param zoom canvas pixels per video pixel
   */
  draw(ctx: CanvasRenderingContext2D, t: number, zoom: number): void {
    const { camera, frames, travelEnd } = this.film;
    const { width, height } = this.format;
    const frame = clamp(Math.round(t * FPS), 0, frames - 1);
    const step = clamp(t * FPS, 0, frames - 1);
    const next = Math.ceil(step);
    const between = (path: ArrayLike<number>) => path[Math.floor(step)] + (path[next] - path[Math.floor(step)]) * (step % 1);
    const view = { x: between(camera.x), y: between(camera.y), scale: between(camera.scale) };
    const ending = smooth((t - travelEnd) / 1.4);

    ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
    ctx.fillStyle = '#0a130f';
    ctx.fillRect(0, 0, width, height);
    this.map.draw(ctx, this.format, view.x, view.y, view.scale);
    if (this.look.borders) this.borders.draw(ctx, this.format, view.x, view.y, view.scale, zoom);
    ctx.drawImage(this.shade, 0, 0, width, height);

    const s = view.scale;
    ctx.setTransform(
      zoom / s, 0, 0, -zoom / s,
      zoom * (width / 2 + (this.origin.x - view.x) / s),
      zoom * (height / 2 + (view.y - this.origin.y) / s),
    );
    ctx.lineJoin = ctx.lineCap = 'round';
    const dots = this.drawRoutes(ctx, t, s, ending);
    for (const dot of dots) this.drawTail(ctx, dot, s);

    ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
    for (const dot of dots) this.drawDot(ctx, dot, t, width / 2 + (dot.at.x - view.x) / s, height / 2 + (view.y - dot.at.y) / s);
    if (this.look.placeNames) this.drawLabels(ctx, t, frame, view);
    this.drawTitles(ctx, t, ending);
    this.drawTripCounter(ctx, t);
    if (this.look.recap) this.drawRecap(ctx, clamp(ending * 2 - 1, 0, 1));
    for (const caption of this.look.captions) this.drawCaption(ctx, caption, t);
    this.drawCredits(ctx);

    if (t < 0.35) {
      ctx.fillStyle = css([0, 0, 0], 0.75 * (1 - t / 0.35));
      ctx.fillRect(0, 0, width, height);
    }
  }

  private colourOf(leg: Leg): string {
    return this.look.colours[leg.colour % this.look.colours.length];
  }

  private pathUpTo(leg: Leg, end: Pick<Position, 'i' | 'f'>): LegPath {
    const solid = new Path2D();
    const dashed = new Path2D();
    let pen: Path2D | null = null;
    const { x: ox, y: oy } = this.origin;
    for (let i = 1; i <= end.i; i++) {
      if (leg.hidden[i]) {
        pen = null;
        continue;
      }
      const f = i < end.i ? 1 : end.f;
      const path = leg.jump[i] ? dashed : solid;
      if (pen !== path) path.moveTo(leg.x[i - 1] - ox, leg.y[i - 1] - oy);
      path.lineTo(leg.x[i - 1] + (leg.x[i] - leg.x[i - 1]) * f - ox, leg.y[i - 1] + (leg.y[i] - leg.y[i - 1]) * f - oy);
      pen = path;
    }
    return { solid, dashed };
  }

  /** Draws every route so far and returns the dots that lead them. */
  private drawRoutes(ctx: CanvasRenderingContext2D, t: number, s: number, ending: number): Dot[] {
    const { legs } = this.film;
    const dash = DASH.map((d) => d * s);
    const dots: Dot[] = [];
    legs.forEach((leg, index) => {
      if (t < leg.start) return;
      const since = t - legEnd(leg);
      const running = since < 0;
      const at = positionAt(leg, t);
      const path = running ? this.pathUpTo(leg, at) : this.paths[index];
      // 1 while drawing, then cools down to 0; the ending lights everything up again.
      const heat = running ? 1 : clamp(1 - since / (leg.featured ? 2.2 : 0.9), 0, 1);
      const glow = leg.featured
        ? Math.max(heat, 0.45, ending * 0.65)
        : Math.max(heat * 0.36, ending * Math.min(0.25, 2.5 / legs.length));
      if (glow > 0.02 && (leg.featured || heat > 0 || legs.length <= MANY_LEGS)) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = this.colourOf(leg);
        for (const [width, alpha] of GLOW) {
          ctx.globalAlpha = alpha * glow;
          this.stroke(ctx, path, width * s, dash);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      const brightness = leg.featured ? 0.8 + 0.2 * Math.max(heat, ending) : 0.58 + 0.42 * Math.max(heat, ending * 0.6);
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = css(rgb(this.colourOf(leg)).map((c) => c * brightness));
      this.stroke(ctx, path, (leg.featured ? LINE.featured : LINE.everyday) * s, dash);

      const continues = leg.trip !== null && legs[index + 1]?.trip === leg.trip;
      if (running) dots.push({ leg, at, alpha: 1 });
      else if (!continues && since < DOT_FADE_SECONDS) dots.push({ leg, at, alpha: 1 - since / DOT_FADE_SECONDS });
    });
    if (t < legs[0].start) dots.push({ leg: legs[0], at: positionAt(legs[0], t), alpha: Math.min(1, 0.3 + t / 0.4) });
    ctx.globalAlpha = 1;
    return dots.filter(({ leg, at }) => !leg.hidden[at.i]);
  }

  private stroke(ctx: CanvasRenderingContext2D, path: LegPath, width: number, dash: number[]): void {
    ctx.lineWidth = width;
    ctx.stroke(path.solid);
    // Round caps would close the space between the dashes.
    ctx.lineCap = 'butt';
    ctx.setLineDash(dash);
    ctx.stroke(path.dashed);
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
  }

  /** The last stretch behind the dot, in a paler colour. */
  private drawTail(ctx: CanvasRenderingContext2D, { leg, at, alpha }: Dot, s: number): void {
    if (leg.jump[at.i]) return;
    const path = new Path2D();
    let { x, y } = at;
    let left = TAIL_PX * s;
    path.moveTo(x - this.origin.x, y - this.origin.y);
    for (let i = at.i; i > 0 && left > 0 && !leg.jump[i] && !leg.hidden[i]; i--) {
      const length = Math.hypot(leg.x[i - 1] - x, leg.y[i - 1] - y);
      const f = length > left ? left / length : 1;
      x += (leg.x[i - 1] - x) * f;
      y += (leg.y[i - 1] - y) * f;
      left -= length;
      path.lineTo(x - this.origin.x, y - this.origin.y);
    }
    ctx.globalAlpha = 0.8 * alpha;
    ctx.strokeStyle = css(rgb(this.colourOf(leg)).map((c) => c * 0.35 + 255 * 0.65));
    ctx.lineWidth = (leg.featured ? LINE.featured : LINE.everyday) * s;
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  }

  private drawDot(ctx: CanvasRenderingContext2D, { leg, at, alpha }: Dot, t: number, x: number, y: number): void {
    const colour = this.colourOf(leg);
    let halo = this.halos.get(colour);
    if (!halo) this.halos.set(colour, (halo = makeHalo(colour, 130)));
    const radius = leg.featured ? 130 * (1 + 0.06 * Math.sin(t * 7)) : 74;
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(halo, x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = 'source-over';
    const vehicle = this.look.vehicles && leg.trip !== null ? vehicleAt(leg, at.i, this.look.vehicleChoices) : null;
    if (vehicle) {
      // Looking back a little keeps the vehicle from turning at every bend.
      const before = positionAt(leg, t - HEADING_SECONDS);
      drawVehicle(ctx, vehicle, colour, x, y, Math.atan2(before.y - at.y, at.x - before.x));
    } else {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y, leg.featured ? 15 : 8, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawLabels(ctx: CanvasRenderingContext2D, t: number, frame: number, view: { x: number; y: number; scale: number }): void {
    ctx.letterSpacing = LABEL_SPACING;
    for (const label of this.labels) {
      const settled = clamp(1 - (t - label.since - 1.6) * 0.5, 0.62, 1);
      this.write(
        ctx,
        label.text,
        this.format.width / 2 + (label.x - view.x) / view.scale,
        this.format.height / 2 + (view.y - label.y) / view.scale - LABEL_LIFT,
        { size: 22, weight: 700, alpha: label.alpha[frame] * settled },
      );
    }
    ctx.letterSpacing = '0px';
  }

  private drawTitles(ctx: CanvasRenderingContext2D, t: number, ending: number): void {
    const { legs, travelEnd, totalKm, days, firstDay, lastDay } = this.film;
    let km = totalKm;
    let day = lastDay;
    if (t < travelEnd) {
      const started = legs.filter((l) => l.start <= t);
      km = started.reduce((sum, l) => sum + (t >= legEnd(l) ? legKm(l) : positionAt(l, t).km), 0);
      day = (started[started.length - 1] ?? legs[0]).day;
    }
    const { width, distance, date, title } = this.format;
    this.write(ctx, this.distance(km, 0), width / 2, distance.y, { size: distance.size, weight: 700 });

    const before = 1 - clamp(ending * 2, 0, 1);
    const after = clamp(ending * 2 - 1, 0, 1);
    this.write(ctx, formatDay(day), width / 2, date.y, { size: date.size, weight: 700, alpha: before });
    this.write(ctx, this.look.title, width / 2, title.y, { size: title.size, weight: 500, alpha: 0.85 * before });
    this.write(ctx, text(days === 1 ? 'video.day' : 'video.days', { days }), width / 2, date.y, { size: date.size, weight: 700, alpha: after });
    this.write(ctx, formatDayRange(firstDay, lastDay), width / 2, title.y, { size: title.size, weight: 500, alpha: 0.85 * after });
  }

  /** Distance of the current trip or featured day. */
  private drawTripCounter(ctx: CanvasRenderingContext2D, t: number): void {
    const linger = 0.55;
    const { legs } = this.film;
    const current = legs.findLast((l) => l.featured && l.start <= t && t < legEnd(l) + linger);
    if (!current) return;
    const scene = current.trip === null ? [current] : legs.filter((l) => l.trip === current.trip);
    const km = scene.reduce((sum, l) => sum + (t >= l.start ? positionAt(l, t).km : 0), 0);
    const fadeIn = clamp((t - scene[0].start) / 0.25, 0, 1);
    const fadeOut = clamp((legEnd(scene[scene.length - 1]) + linger - t) / 0.35, 0, 1);
    this.write(ctx, `+${this.distance(km, 1)}`, this.format.width / 2, this.format.tripDistance.y, {
      size: this.format.tripDistance.size,
      weight: 700,
      alpha: Math.min(fadeIn, fadeOut),
    });
  }

  private drawCaption(ctx: CanvasRenderingContext2D, caption: Caption, t: number): void {
    const shown = captionWindow(this.film, caption.when);
    if (!shown || t < shown.start || t > shown.end) return;
    const { y, size } = this.format.captions[caption.place];
    // A text shown to the very end must not fade out on the last frame.
    const fadeOut = shown.end === this.film.duration ? 1 : (shown.end - t) / CAPTION_FADE_SECONDS;
    const alpha = clamp(Math.min((t - shown.start) / CAPTION_FADE_SECONDS, fadeOut), 0, 1);
    const lines = this.captionLines(ctx, caption);
    const lineHeight = size * 1.25;
    const top = caption.place !== 'bottom' ? y : y - (lines.length - 1) * lineHeight;
    lines.forEach((line, i) => this.write(ctx, line, this.format.width / 2, top + i * lineHeight, { size, weight: 700, alpha }));
  }

  private captionLines(ctx: CanvasRenderingContext2D, { text: value, place }: Caption): string[] {
    ctx.font = `700 ${this.format.captions[place].size}px ${FONT}`;
    return value.split('\n').flatMap((line) => wrap(ctx, line));
  }

  /** Countries and distance per vehicle, above any text that stands at the bottom during the ending. */
  private drawRecap(ctx: CanvasRenderingContext2D, alpha: number): void {
    if (alpha <= 0.01) return;
    const { film, countries, look, format } = this;
    if (this.rides?.choices !== look.vehicleChoices) this.rides = { choices: look.vehicleChoices, km: kmByVehicle(film.fixes, look.vehicleChoices) };
    const rides = this.rides.km.slice(0, RECAP.vehicles);
    if (!countries.length && !rides.length) return;

    const { size } = format.recap;
    const { bottom } = format.captions;
    const below = look.captions
      .filter((c) => c.place === 'bottom' && c.text && captionWindow(film, c.when)?.end === film.duration)
      .reduce((n, c) => Math.max(n, this.captionLines(ctx, c).length), 0);
    ctx.font = `500 ${size * 0.8}px ${FONT}`;
    const names = countries.length > 1 ? wrap(ctx, countries.join(', ')) : [];
    const heading = countries.length ? size * 1.5 : 0;
    const height = size * 1.5 + heading + names.length * size * 1.1 + (rides.length ? size * 2.1 : 0);
    const top = (below ? bottom.y - below * bottom.size * 1.25 : format.recap.y) - height;
    const middle = format.width / 2;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = css([6, 20, 30], 0.9);
    ctx.beginPath();
    ctx.roundRect(middle - RECAP.width / 2, top, RECAP.width, height, size * 0.8);
    ctx.fill();
    ctx.globalAlpha = 1;

    let y = top + size * 1.75;
    if (countries.length) {
      const line = countries.length === 1 ? countries[0] : text('video.countries', { count: countries.length });
      this.write(ctx, line, middle, y, { size: size * 1.15, weight: 700, alpha });
      y += size * 1.4;
    }
    for (const name of names) {
      this.write(ctx, name, middle, y, { size: size * 0.8, weight: 500, alpha: 0.9 * alpha });
      y += size * 1.1;
    }
    const column = (RECAP.width - size) / rides.length;
    rides.forEach(([vehicle, km], i) => {
      const x = middle + (i - (rides.length - 1) / 2) * column;
      const icon = size * 1.2;
      const label = this.distance(km, 0);
      ctx.font = `700 ${size * 0.8}px ${FONT}`;
      const width = icon + size * 0.3 + ctx.measureText(label).width;
      ctx.save();
      ctx.translate(x - width / 2, y + size * 0.3 - icon * 0.76);
      ctx.scale(icon / 24, icon / 24);
      ctx.fillStyle = css([255, 255, 255], alpha);
      ctx.fill(vehicleIcon(vehicle));
      ctx.restore();
      this.write(ctx, label, x + width / 2 - (width - icon - size * 0.3) / 2, y + size * 0.3, { size: size * 0.8, weight: 700, alpha });
    });
  }

  private drawCredits(ctx: CanvasRenderingContext2D): void {
    const { width, maker, credits } = this.format;
    if (this.look.maker) this.write(ctx, text('video.maker', { maker: this.look.maker }), width / 2, maker.y, { size: maker.size, weight: 700, alpha: 0.8 });
    this.drawSignature(ctx);
    this.write(ctx, SATELLITE.credit, width / 2, credits.lines[0], { size: credits.size, weight: 500, alpha: 0.55 });
    if (this.look.placeNames || this.look.borders) this.write(ctx, OPEN_MAP.credit, width / 2, credits.lines[1], { size: credits.size, weight: 500, alpha: 0.55 });
  }

  /** "Made with <address>  <Facebook icon> <author>", centred as one line. */
  private drawSignature(ctx: CanvasRenderingContext2D): void {
    const { width, signature } = this.format;
    const { size, y } = signature;
    const style = { size, weight: 500, alpha: 0.75 } as const;
    const madeWith = text('video.madeWith', { address: SITE.address });
    ctx.font = `500 ${size}px ${FONT}`;
    const left = ctx.measureText(madeWith).width;
    const right = ctx.measureText(SITE.author).width;
    const gap = size;
    const icon = size * 1.2;
    const start = (width - (left + gap + icon + size * 0.3 + right)) / 2;
    this.write(ctx, madeWith, start + left / 2, y, style);
    ctx.save();
    ctx.translate(start + left + gap, y - icon * 0.82);
    ctx.scale(icon / 24, icon / 24);
    ctx.fillStyle = css([255, 255, 255], style.alpha);
    ctx.fill(new Path2D(mdiFacebook));
    ctx.restore();
    this.write(ctx, SITE.author, start + left + gap + icon + size * 0.3 + right / 2, y, style);
  }

  private distance(km: number, decimals: number): string {
    return this.look.miles ? `${formatNumber(km * MILES_PER_KM, decimals)} mi` : `${formatNumber(km, decimals)} km`;
  }

  /** Centred white text with a soft shadow. */
  private write(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, { size, weight, alpha = 1 }: TextStyle): void {
    if (alpha <= 0.01) return;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = css([255, 255, 255], alpha);
    ctx.shadowColor = css([0, 0, 0], 0.75 * alpha);
    ctx.shadowBlur = 10;
    ctx.fillText(value, x, y);
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }
}
