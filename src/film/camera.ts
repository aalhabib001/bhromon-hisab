import { type Box, clamp, emptyBox, growBox, latitudeAt, mercatorStretch } from '../geo';
import { type Format, FPS } from './frame';
import { type Leg, legEnd, positionAt } from './leg';

/** Per frame: mercator centre of the picture and mercator metres per pixel. */
export interface CameraPath {
  format: Format;
  x: Float64Array;
  y: Float64Array;
  scale: Float64Array;
}

type Shot = [x: number, y: number, logScale: number];

const MIN_GROUND_METRES_PER_PIXEL = 11;
/** Everyday days framed together: those started this long ago up to this far ahead. */
const EVERYDAY_WINDOW = { past: 1.4, ahead: 0.4 };
const FOLLOW_WINDOW = 1.5;
/** The camera stays with a followed route this long before it starts and after it ends. */
const HOLD = 0.35;
/** Zooming out for a fast dot is spread over this many frames on each side. */
const WIDEN_FRAMES = 8;
const MAX_SAMPLES = 3000;

/** Shot that fits the box on the stage. */
function fit({ height, stage }: Format, box: Box, margin: number, minScale: number): Shot {
  const scale = Math.max(((box.x1 - box.x0) / stage.width) * margin, ((box.y1 - box.y0) / stage.height) * margin, minScale);
  return [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2 + (stage.centerY - height / 2) * scale, Math.log(scale)];
}

/** Box around most of the points, so one stray outing doesn't zoom the whole scene out. */
function bulkBox(legs: Leg[]): Box {
  const total = legs.reduce((n, l) => n + l.x.length, 0);
  const every = Math.ceil(total / MAX_SAMPLES);
  const xs: number[] = [];
  const ys: number[] = [];
  let n = 0;
  for (const leg of legs) {
    for (let i = 0; i < leg.x.length; i++) {
      if (n++ % every) continue;
      xs.push(leg.x[i]);
      ys.push(leg.y[i]);
    }
  }
  const sx = Float64Array.from(xs).sort();
  const sy = Float64Array.from(ys).sort();
  const at = (v: Float64Array, q: number) => v[Math.round((v.length - 1) * q)];
  return { x0: at(sx, 0.02), x1: at(sx, 0.98), y0: at(sy, 0.02), y1: at(sy, 0.98) };
}

function gaussian(values: Float64Array, sigma: number): Float64Array {
  const reach = Math.ceil(sigma * 3.5);
  const kernel = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  const sum = kernel.reduce((a, b) => a + b, 0);
  return values.map((_, i) =>
    kernel.reduce((acc, k, j) => acc + k * values[clamp(i + j - reach, 0, values.length - 1)], 0) / sum,
  );
}

/** Shot around where the dot has just been and is about to go. */
function followShot(format: Format, leg: Leg, scene: Leg[], t: number, minScale: number): Shot {
  const box = emptyBox();
  for (let d = -FOLLOW_WINDOW; d <= FOLLOW_WINDOW; d += 0.15) {
    for (const l of scene) {
      if (t + d < l.start || t + d > legEnd(l)) continue;
      const p = positionAt(l, t + d);
      growBox(box, p.x, p.y);
    }
  }
  const dot = positionAt(leg, t);
  growBox(box, dot.x, dot.y);
  return fit(format, box, 1.15, minScale);
}

/**
 * Plans the camera for the whole film: follow featured legs, frame the busy area during
 * everyday stretches, and show everything after travelEnd.
 */
export function planCamera(legs: Leg[], frames: number, travelEnd: number, format: Format): CameraPath {
  const { width, height, stage } = format;
  const all = emptyBox();
  for (const { box } of legs) {
    growBox(all, box.x0, box.y0);
    growBox(all, box.x1, box.y1);
  }
  const minScale = MIN_GROUND_METRES_PER_PIXEL * mercatorStretch(latitudeAt((all.y0 + all.y1) / 2));
  const overview = fit({ ...format, stage: format.overview }, all, 1.03, minScale);

  const featured = legs.filter((l) => l.featured);
  const everyday = legs.filter((l) => !l.featured);
  const everydayShots = new Map<string, Shot>();
  const everydayShot = (t: number): Shot | null => {
    const nearby = everyday.filter((l) => l.start >= t - EVERYDAY_WINDOW.past && l.start <= t + EVERYDAY_WINDOW.ahead);
    if (!nearby.length) return null;
    const key = `${nearby[0].start}:${nearby.length}`;
    let shot = everydayShots.get(key);
    if (!shot) everydayShots.set(key, (shot = fit(format, bulkBox(nearby), 1.08, minScale)));
    return shot;
  };

  const activeAt = (t: number) => featured.findLast((l) => l.start <= t && t < legEnd(l));
  const x = new Float64Array(frames);
  const y = new Float64Array(frames);
  const logScale = new Float64Array(frames);
  let shot = overview;
  for (let frame = 0; frame < frames; frame++) {
    const t = frame / FPS;
    if (t >= travelEnd) shot = overview;
    else {
      const leg = activeAt(t) ?? (featured[0] === legs[0] && t < legs[0].start ? legs[0] : undefined);
      if (leg) {
        const scene = leg.trip === null ? [leg] : featured.filter((l) => l.trip === leg.trip);
        shot = followShot(format, leg, scene, t, minScale);
      } else shot = everydayShot(t) ?? shot;
    }
    [x[frame], y[frame], logScale[frame]] = shot;
  }

  const smoothScale = gaussian(logScale, FPS * 0.5);
  const scale = smoothScale.map(Math.exp);
  const sx = gaussian(x, FPS * 0.5);
  const sy = gaussian(y, FPS * 0.5);
  const heldLeg = (t: number) => activeAt(t + HOLD) ?? activeAt(t) ?? activeAt(t - HOLD);
  // Smoothing can leave a fast dot behind: pull the centre back so the dot stays on the stage.
  for (let frame = 0; frame < frames; frame++) {
    const leg = heldLeg(frame / FPS);
    if (!leg) continue;
    const dot = positionAt(leg, frame / FPS);
    const s = scale[frame];
    sx[frame] = clamp(sx[frame], dot.x - 0.38 * width * s, dot.x + 0.38 * width * s);
    // The stage is not in the middle of the picture, so the limits above and below differ.
    const middle = dot.y + (stage.centerY - height / 2) * s;
    sy[frame] = clamp(sy[frame], middle - (stage.height / 2) * s, middle + (stage.height / 2) * s);
  }
  const cx = gaussian(sx, FPS * 0.12);
  const cy = gaussian(sy, FPS * 0.12);

  // After a long flight the zoom closes in before the centre has arrived: hold it wide enough.
  const needed = smoothScale.map((log, frame) => {
    const leg = activeAt(frame / FPS);
    if (!leg) return log;
    const dot = positionAt(leg, frame / FPS);
    return Math.max(log, Math.log(Math.max(Math.abs(dot.x - cx[frame]) / (0.42 * width), Math.abs(dot.y - cy[frame]) / (0.42 * height))));
  });
  const widest = needed.map((_, frame) => Math.max(...needed.subarray(Math.max(0, frame - WIDEN_FRAMES), frame + WIDEN_FRAMES + 1)));
  return { format, x: cx, y: cy, scale: gaussian(widest, WIDEN_FRAMES / 2).map(Math.exp) };
}
