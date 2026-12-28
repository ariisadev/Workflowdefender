// A screen-resolution canvas under the low-res one, for the art that should be smooth: subagents and knives.
// It keeps the low-res coordinate system. The low-res canvas holds whatever still has to go on top.
import { makeCanvas } from './text.ts';

type Ctx = CanvasRenderingContext2D;

let hi: [HTMLCanvasElement, Ctx];

export function resizeHires(w: number, h: number, scale: number): HTMLCanvasElement {
  hi = makeCanvas(Math.round(w * scale), Math.round(h * scale));
  return hi[0];
}

/** Stamps a rectangle of the low-res canvas, still pixelated, onto the sharp one. */
function stamp(low: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  const [c, g] = hi;
  const kx = c.width / low.canvas.width, ky = c.height / low.canvas.height;
  // Whole sharp pixels, sampled as a full-canvas copy would, so partial stamps leave no seams.
  const l = Math.round(x0 * kx), t = Math.round(y0 * ky), w = Math.round(x1 * kx) - l, h = Math.round(y1 * ky) - t;
  if (w <= 0 || h <= 0) return;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.imageSmoothingEnabled = false;
  g.drawImage(low.canvas, l / kx, t / ky, w / kx, h / ky, l, t, w, h);
  g.restore();
}

/** Stamps everything left on the low-res canvas and returns the finished picture. */
export function flatten(low: Ctx): HTMLCanvasElement {
  stamp(low, 0, 0, low.canvas.width, low.canvas.height);
  return hi[0];
}

/**
 * Sharp context for art that covers the given low-res rectangle (default: all of it). Whatever was drawn
 * to `low` there moves underneath, so painter's order, and with it occlusion, is kept.
 */
export function hires(low: Ctx, x = 0, y = 0, w = low.canvas.width, h = low.canvas.height): Ctx {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(low.canvas.width, Math.ceil(x + w)), y1 = Math.min(low.canvas.height, Math.ceil(y + h));
  const [c, g] = hi;
  g.setTransform(c.width / low.canvas.width, 0, 0, c.height / low.canvas.height, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  if (x1 > x0 && y1 > y0) {
    stamp(low, x0, y0, x1, y1);
    low.clearRect(x0, y0, x1 - x0, y1 - y0);
  }
  return g;
}
