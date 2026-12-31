import type { Film } from '../film/film';

/** Quality of the exported file. */
export interface Quality {
  /** Length of the short side in pixels. */
  resolution: number;
  fps: number;
}

/** Size of the exported picture; `zoom` is its pixels per video pixel. */
export function frameSize({ camera: { format } }: Film, resolution: number): { width: number; height: number; zoom: number } {
  const zoom = resolution / Math.min(format.width, format.height);
  return { width: format.width * zoom, height: format.height * zoom, zoom };
}

/** This browser has no video encoder for the frame size. */
export class NoEncoderError extends Error {}

/** The code that makes the video could not be downloaded. */
export class ExporterError extends Error {}
