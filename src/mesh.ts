// A very small flat-shaded renderer: extruded silhouettes and tubes in real perspective, plus round-ended
// limbs for hands. Camera space is +x right, +y up, +z away, in cm.
export type V = [number, number, number];
type Ctx = CanvasRenderingContext2D;

export interface Face { points: V[]; normal: V; color: string }
export interface Limb { a: V; b: V; r: number; color: string }
/** Sorted against other parts by depth. `decals` are drawn right after the faces they sit on. */
export interface Part { faces: Face[]; decals?: Face[]; limbs?: Limb[]; bias?: number }

/** Extrude a side silhouette, given as [z, y] points, from x0 to x1. */
export function slab(profile: [number, number][], x0: number, x1: number, color: string): Face[] {
  const area = profile.reduce((sum, [z, y], i) => {
    const [z2, y2] = profile[(i + 1) % profile.length];
    return sum + z * y2 - z2 * y;
  }, 0);
  const ring = area > 0 ? profile : [...profile].reverse();
  const faces: Face[] = ring.map(([z, y], i) => {
    const [z2, y2] = ring[(i + 1) % ring.length];
    const len = Math.hypot(z2 - z, y2 - y) || 1;
    return { points: [[x0, y, z], [x1, y, z], [x1, y2, z2], [x0, y2, z2]], normal: [0, -(z2 - z) / len, (y2 - y) / len], color };
  });
  faces.push({ points: ring.map(([z, y]) => [x0, y, z]), normal: [-1, 0, 0], color });
  faces.push({ points: ring.map(([z, y]) => [x1, y, z]), normal: [1, 0, 0], color });
  return faces;
}

/** A tube along z. */
export function rod(cx: number, cy: number, z0: number, z1: number, r: number, color: string, sides = 10): Face[] {
  const at = (i: number, z: number): V => [cx + r * Math.cos((i / sides) * Math.PI * 2), cy + r * Math.sin((i / sides) * Math.PI * 2), z];
  const faces: Face[] = Array.from({ length: sides }, (_, i) => {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    return { points: [at(i, z0), at(i, z1), at(i + 1, z1), at(i + 1, z0)], normal: [Math.cos(a), Math.sin(a), 0], color };
  });
  faces.push({ points: Array.from({ length: sides }, (_, i) => at(i, z0)), normal: [0, 0, -1], color });
  faces.push({ points: Array.from({ length: sides }, (_, i) => at(i, z1)), normal: [0, 0, 1], color });
  return faces;
}

/** Multiply a #rrggbb colour. */
export function shade(color: string, k: number): string {
  const n = parseInt(color.slice(1, 7), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)} ${c((n >> 8) & 255)} ${c(n & 255)})`;
}

/** A round-ended limb on screen: outline, body and a highlight along the top left. */
export function capsule(g: Ctx, ax: number, ay: number, bx: number, by: number, r: number, color: string): void {
  g.lineCap = 'round';
  const stroke = (style: string, width: number, dx: number, dy: number) => {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(ax + dx, ay + dy);
    g.lineTo(bx + dx, by + dy);
    g.stroke();
  };
  stroke('#08040f', r * 2 + 1.6, 0, 0);
  stroke(color, r * 2, 0, 0);
  stroke(shade(color, 1.3), r * 0.55, -r * 0.3, -r * 0.35);
}

export interface Camera { f: number; cx: number; cy: number }
export const project = (cam: Camera, [x, y, z]: V): [number, number] => {
  const d = Math.max(4, z);
  return [cam.cx + (cam.f * x) / d, cam.cy - (cam.f * y) / d];
};

const LIGHT: V = [-0.42, 0.82, -0.39];

/** Draw parts far to near. `place` moves a model point into camera space, `turn` rotates a normal. */
export function drawParts(g: Ctx, cam: Camera, parts: Part[], place: (v: V) => V, turn: (v: V) => V): void {
  const ready = parts.map((part) => {
    const faces = part.faces.map((f) => ({ ...f, points: f.points.map(place), normal: turn(f.normal) }));
    const decals = part.decals?.map((f) => ({ ...f, points: f.points.map(place), normal: turn(f.normal) }));
    const limbs = part.limbs?.map((l) => ({ ...l, a: place(l.a), b: place(l.b) }));
    const all = [...faces.flatMap((f) => f.points), ...(limbs ?? []).flatMap((l) => [l.a, l.b])];
    const depth = all.reduce((s, v) => s + Math.hypot(...v), 0) / (all.length || 1) + (part.bias ?? 0);
    return { faces, decals, limbs, depth };
  }).sort((a, b) => b.depth - a.depth);

  const depthOf = (f: Face) => f.points.reduce((s, v) => s + v[2], 0) / f.points.length;
  const draw = (f: Face) => {
    const [n, p] = [f.normal, f.points[0]];
    if (n[0] * p[0] + n[1] * p[1] + n[2] * p[2] >= 0) return; // facing away
    const lit = 0.55 + 0.75 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    g.fillStyle = g.strokeStyle = shade(f.color, lit);
    g.lineWidth = 0.6; // closes the seams between neighbouring faces
    g.beginPath();
    f.points.forEach((v, i) => {
      const [x, y] = project(cam, v);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
    g.fill();
    g.stroke();
  };
  g.lineJoin = 'round';
  for (const part of ready) {
    for (const f of part.faces.sort((a, b) => depthOf(b) - depthOf(a))) draw(f);
    for (const f of part.decals ?? []) draw(f);
    for (const l of (part.limbs ?? []).sort((a, b) => b.a[2] + b.b[2] - a.a[2] - a.b[2])) {
      const [ax, ay] = project(cam, l.a), [bx, by] = project(cam, l.b);
      capsule(g, ax, ay, bx, by, (l.r * cam.f) / Math.max(4, (l.a[2] + l.b[2]) / 2), l.color);
    }
  }
}

/** A tapered sleeve on screen from the wrist (a, half-width ra) to the elbow (b, rb). */
export function sleeve(g: Ctx, ax: number, ay: number, bx: number, by: number, ra: number, rb: number, color: string): void {
  const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len;
  const quad = (from: number, to: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    for (const [t, side] of [[0, from], [1, from], [1, to], [0, to]]) {
      const r = ra + (rb - ra) * t;
      g.lineTo(ax + (bx - ax) * t + nx * r * side, ay + (by - ay) * t + ny * r * side);
    }
    g.closePath();
    g.fill();
  };
  g.strokeStyle = '#08040f';
  g.lineWidth = 1.6;
  quad(-1, 1, color);
  g.stroke();
  quad(-0.7, -0.25, shade(color, 1.28));
  quad(0.35, 1, shade(color, 0.72));
}
