import type { Film } from './film/film';
import { FPS } from './film/frame';
import { t } from './i18n';
import type { Renderer } from './render/renderer';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Plays the film on the page's canvas. */
export class Preview {
  private readonly canvas = byId<HTMLCanvasElement>('canvas');
  readonly ctx = this.canvas.getContext('2d', { alpha: false })!;
  private readonly playButton = byId<HTMLButtonElement>('play');
  private readonly seek = byId<HTMLInputElement>('seek');
  private readonly clock = byId<HTMLOutputElement>('clock');
  private film?: Film;
  private renderer?: Renderer;
  private time = 0;
  private playing = false;
  private lastTick = 0;
  /** The picture no longer matches the state. */
  private stale = false;

  constructor() {
    this.setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.playButton.onclick = () => this.setPlaying(!this.playing);
    this.seek.oninput = () => {
      if (!this.film) return;
      this.time = Number(this.seek.value) * this.film.duration;
      this.setPlaying(false);
      this.refresh();
    };
    requestAnimationFrame((now) => this.tick(now));
  }

  /** @param from film time to start at, in seconds */
  show(film: Film, renderer: Renderer, from: number): void {
    this.film = film;
    const { width, height } = film.camera.format;
    this.canvas.width = width / 2;
    this.canvas.height = height / 2;
    document.documentElement.style.setProperty('--aspect', String(width / height));
    this.renderer = renderer;
    this.time = from;
    this.refresh();
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    this.playButton.textContent = t(playing ? 'player.pause' : 'player.play');
  }

  /** Redraws the current moment, for example after a tile or setting changed. */
  refresh(): void {
    this.stale = true;
  }

  private tick(now: number): void {
    requestAnimationFrame((next) => this.tick(next));
    // A tab in the background gets no ticks; without the limit the film would skip ahead.
    const elapsed = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (!this.film || !this.renderer) return;
    if (this.playing) {
      const before = Math.floor(this.time * FPS);
      this.time = (this.time + elapsed) % this.film.duration;
      if (Math.floor(this.time * FPS) !== before) this.stale = true;
    }
    if (!this.stale) return;
    this.stale = false;
    this.renderer.draw(this.ctx, this.time, this.canvas.width / this.film.camera.format.width);
    this.seek.value = String(this.time / this.film.duration);
    const seconds = Math.floor(this.time);
    this.clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
