import { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_VERY_HIGH } from 'mediabunny';
import type { Film } from '../film/film';
import { frameSize, NoEncoderError, type Quality } from './quality';
import type { Renderer } from './renderer';

/** Renders every frame into an MP4. H.264 comes first because every app can play it. */
export async function exportVideo(film: Film, renderer: Renderer, { resolution, fps }: Quality, signal: AbortSignal, onProgress: (share: number) => void): Promise<Blob> {
  const { width, height, zoom } = frameSize(film, resolution);
  const frames = Math.round(film.duration * fps);
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, frameRate: fps });
  if (!codec) throw new NoEncoderError();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_VERY_HIGH });
  output.addVideoTrack(source, { frameRate: fps });
  try {
    await output.start();
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      renderer.draw(ctx, frame / fps, zoom);
      await source.add(frame / fps, 1 / fps);
      onProgress((frame + 1) / frames);
      // Lets the page repaint and react to Cancel.
      if (frame % 10 === 0) await new Promise((r) => setTimeout(r));
    }
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  }
  return new Blob([target.buffer!], { type: 'video/mp4' });
}
