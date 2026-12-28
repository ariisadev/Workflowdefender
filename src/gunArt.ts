// Original firearm viewmodels with hands, built from silhouettes in cm. Origin: the trigger hand's grip.
import type { WeaponKind } from './types.ts';
import { drawParts, project, rod, slab, type Camera, type Face, type Limb, type Part, type V } from './mesh.ts';
import type { GunPose } from './gunAnim.ts';

type Ctx = CanvasRenderingContext2D;

const STEEL = '#6c7080', DARK = '#3a3c48', BLACK = '#1d1d26', EDGE = '#a9aec0', WOOD = '#8a5836', BRASS = '#d0a040';
const SKIN = '#d99a78', GLOVE = '#342a52', SLEEVE = '#4a2f7a';

type P = [number, number][];
const box = (z0: number, z1: number, y0: number, y1: number): P => [[z0, y0], [z1, y0], [z1, y1], [z0, y1]];
const sym = (p: P, half: number, color: string): Face[] => slab(p, -half, half, color);
/** Flat detail on both flanks of a part `half` wide. */
const flank = (p: P, half: number, color: string): Face[] => [-half - 0.03, half + 0.03].flatMap((x) => {
  const faces = slab(p, x, x, color);
  return [faces[faces.length - (x < 0 ? 2 : 1)]];
});

/** The trigger hand round a grip that leans back from the origin, index finger on the trigger. */
function gripHand(half: number): Part[] {
  const limbs = (a: [V, V, number, string][]): Limb[] => a.map(([a, b, r, color]) => ({ a, b, r, color }));
  const fingers = [0, 1, 2].map((i): [V, V, number, string] => [[-half - 0.5, -2.2 - i * 1.8, 1.6 - i * 0.55], [half + 0.2, -2.4 - i * 1.8, 2.6 - i * 0.55], 0.95, SKIN]);
  return [
    { bias: -0.5, faces: [], limbs: limbs([
      [[half + 3.5, -8, -5], [half + 14, -17, -22], 3.6, SLEEVE],
      [[half + 1.2, -4.5, -2], [half + 4, -8.5, -6], 2.7, SKIN],
      [[half + 0.7, -1.5, -1], [half + 1, -5.5, -1.5], 2.1, GLOVE],
    ]) },
    { bias: -1.5, faces: [], limbs: limbs([
      ...fingers,
      [[half + 0.4, 0.2, -1], [-half - 0.4, 1.1, -0.2], 1.05, GLOVE], // thumb over the back
      [[half + 0.6, -0.4, 0.5], [half + 0.4, 0, 3.8], 0.85, SKIN], // trigger finger
    ]) },
  ];
}

/** The support hand, cupping from below and the left at `at`. */
function holdHand(at: V): Part[] {
  const [x, y, z] = at;
  const l = (a: V, b: V, r: number, color: string): Limb => ({ a: [x + a[0], y + a[1], z + a[2]], b: [x + b[0], y + b[1], z + b[2]], r, color });
  return [
    { bias: 2, faces: [], limbs: [l([-3, -4, -3], [-13, -16, -18], 3.4, SLEEVE), l([-1, -2, -0.5], [-4, -5, -4], 2.6, SKIN), l([-1.2, -1.2, 0], [1.2, -1.4, 0.3], 2, GLOVE)] },
    { bias: -2, faces: [], limbs: [0, 1, 2, 3].map((i) => l([-2.1, -1.5, -2 + i * 1.45], [-1.3, 1.1, -1.7 + i * 1.45], 0.8, i === 3 ? GLOVE : SKIN)) },
  ];
}

const slid = (faces: Face[], dx: number, dy: number, dz: number): Face[] =>
  faces.map((f) => ({ ...f, points: f.points.map(([x, y, z]): V => [x + dx, y + dy, z + dz]) }));

interface Model {
  /** Where the flash comes out. */
  muzzle: V;
  /** Idle hold: camera position of the grip, then pitch, yaw, roll. */
  hold: [number, number, number, number, number, number];
  /** Where the support hand rests. */
  off: V;
  parts(p: GunPose): Part[];
}

const MODELS: Record<WeaponKind, Model> = {
  pistol: {
    muzzle: [0, 5, 15], hold: [9.5, -10, 34, 0.02, -0.2, -0.06], off: [-1, -5, 0.5],
    parts: (p) => {
      const back = -3.6 * p.slide;
      return [
        { faces: sym([[-2.4, 1], [1.8, 1.4], [-0.2, -8], [-4.6, -8.4]], 1.5, BLACK), decals: flank([[-2.6, -1], [-0.2, -1], [-1.6, -7], [-4, -7]], 1.5, '#2e2e3a') },
        { bias: p.mag > 0.05 ? -1 : 6, faces: slid([...sym([[-1.6, -2], [0.5, -2], [-1.1, -9], [-3.8, -9.2]], 1, STEEL), ...sym([[-4.6, -9], [-0.4, -8.6], [-0.6, -9.8], [-4.8, -10.1]], 1.6, DARK)], 0, -10 * p.mag, -2 * p.mag) },
        { faces: [...sym([[-2.8, 1], [12, 1.6], [12, 3.2], [-3.4, 3.2]], 1.45, DARK), ...sym(box(6, 6.7, -1.4, 1.6), 0.35, DARK), ...sym(box(1.8, 6.7, -1.8, -1.1), 0.35, DARK), ...sym([[3, 1.4], [3.8, 1.4], [3.2, -0.6], [2.6, -0.6]], 0.3, EDGE)] },
        { bias: -0.6, faces: slid([...sym([[-4.6, 3.2], [13.4, 3.2], [14.6, 4.2], [14, 6.4], [-4, 6.6], [-4.8, 5.4]], 1.7, STEEL), ...sym(box(12.4, 13.4, 6.4, 7.2), 0.3, BLACK), ...slab(box(-3.8, -2.4, 6.4, 7.4), -1.3, -0.5, BLACK), ...slab(box(-3.8, -2.4, 6.4, 7.4), 0.5, 1.3, BLACK)], 0, 0, back),
          decals: slid([...[0, 1, 2, 3].flatMap((i) => flank([[-3.6 + i * 1.05, 3.8], [-3.1 + i * 1.05, 3.8], [-2.7 + i * 1.05, 6], [-3.2 + i * 1.05, 6]], 1.7, BLACK)), ...flank(box(2.4, 7, 4.6, 6.2), 1.7, BLACK), ...flank(box(-0.5, 11, 3.5, 3.9), 1.7, EDGE)], 0, 0, back) },
        { faces: [...rod(0, 4.8, 13.6, 14.8, 0.9, DARK), ...sym([[-4.4, 4.6 - p.hammer], [-5.6, 6.6 - p.hammer * 1.6], [-4.8, 6.8 - p.hammer * 1.6]], 0.45, DARK)], decals: [rod(0, 4.8, 14.83, 14.85, 0.5, BLACK)[11]] },
      ];
    },
  },
  revolver: {
    muzzle: [0, 5.4, 20], hold: [10, -10.5, 35, 0.02, -0.22, -0.08], off: [-1.2, -5, 0],
    parts: (p) => {
      const open = p.cyl, cx = -3.8 * open, cy = 3.9 - 1.6 * open;
      const chambers: Face[] = [0, 1, 2, 3, 4, 5].flatMap((i) => {
        const a = p.spin + (i * Math.PI) / 3;
        const x = cx + 1.65 * Math.cos(a), y = cy + 1.65 * Math.sin(a);
        return [rod(x, y, -1.03, -1.02, 0.65, open > 0.5 && p.shell < 0.5 && p.pitch < 0.5 ? BLACK : BRASS, 8)[8],
          ...rod(cx + 2.62 * Math.cos(a + 0.5), cy + 2.62 * Math.sin(a + 0.5), 0.6, 3.4, 0.3, BLACK, 6).slice(0, 6)];
      });
      return [
        { faces: sym([[-2.6, 2], [1.4, 2], [0.4, -2], [-1.2, -7.6], [-5.6, -7.2], [-4.6, -3]], 1.6, WOOD), decals: [...flank([[-2.6, -0.5], [-0.6, -0.8], [-2.4, -6], [-4.4, -5.8]], 1.6, '#6c4228'), ...flank(box(-2.6, -1.6, -2, -1), 1.6, BRASS)] },
        { faces: [...sym([[-3, 1.6], [6, 1.6], [6, 2], [-2.6, 2.4]], 1.3, DARK), ...sym(box(-2.8, -0.9, 1.6, 6.6), 1.3, STEEL), ...sym(box(-2.8, 6.4, 6.4, 7.4), 1.1, STEEL), ...sym(box(5, 6.4, 1.6, 6.6), 1.2, STEEL), ...sym(box(2.6, 3.2, -1.2, 1.8), 0.3, DARK), ...sym(box(-0.6, 3.2, -1.6, -1), 0.3, DARK), ...sym([[1, 1.6], [1.8, 1.6], [1.2, -0.4], [0.6, -0.4]], 0.3, EDGE),
          ...sym([[-2.6, 5], [-4.4, 7.6 - p.hammer], [-3.4, 8 - p.hammer], [-1.8, 6]], 0.4, EDGE)] },
        { faces: [...rod(0, 5.4, 6.4, 19.5, 1.35, STEEL), ...sym([[6.4, 2.6], [18.6, 3.8], [18.6, 4.6], [6.4, 4.6]], 0.8, DARK), ...sym(box(6.4, 19.5, 6.4, 7.2), 0.45, DARK), ...sym([[17, 7.2], [19, 7.2], [18.6, 8.6]], 0.25, BLACK)], decals: [rod(0, 5.4, 19.52, 19.54, 0.7, BLACK)[11]] },
        { bias: open > 0.3 ? -3 : -0.8, faces: rod(cx, cy, -1, 4.8, 2.6, EDGE, 12), decals: chambers },
      ];
    },
  },
  shotgun: {
    muzzle: [0, 6, 52], hold: [11, -12.5, 36, 0.035, -0.19, -0.05], off: [-0.6, 2.2, 22],
    parts: (p) => {
      const pull = -7 * p.pump;
      return [
        { faces: sym([[-4, 4], [-6, 6], [-24, 2], [-24, -8], [-10, -2], [-3, -1]], 1.6, WOOD) },
        { faces: sym([[-1.8, 1.5], [1.8, 2], [-0.6, -5.6], [-4.4, -5]], 1.4, BLACK) },
        { faces: [...sym([[-6, 1.6], [9, 2], [10, 7], [-4, 7.2], [-6, 5.6]], 2, DARK), ...sym(box(1.8, 5.8, -0.4, 0.2), 0.3, BLACK), ...sym(box(5.2, 5.8, -0.4, 2), 0.3, BLACK), ...sym([[2.6, 2], [3.4, 2], [2.8, 0.2], [2.2, 0.2]], 0.3, EDGE)],
          decals: [...flank(box(-1, 6, 4.2, 6), 2, BLACK), ...flank(box(-4.5, 8, 2.8, 3.2), 2, EDGE)] },
        { bias: 3, faces: [...rod(0, 6, 9, 52, 1.15, STEEL), ...sym(box(50, 51, 7, 8.2), 0.25, BRASS)], decals: [rod(0, 6, 52.02, 52.04, 0.8, BLACK)[11]] },
        { bias: 4, faces: [...rod(0, 3.2, 9, 45, 1.25, DARK), ...rod(0, 3.2, 45, 46.5, 1.45, BLACK), ...sym(box(43, 44.5, 3.2, 6), 0.4, BLACK)] },
        { bias: -1, faces: rod(0, 3, 17 + pull, 29 + pull, 2.1, WOOD, 10), decals: [0, 1, 2, 3, 4].flatMap((i) => rod(0, 3, 18.4 + pull + i * 2.2, 19 + pull + i * 2.2, 2.16, '#5a3620', 10).slice(0, 10)) },
      ];
    },
  },
  smg: {
    muzzle: [0, 5, 29], hold: [10.5, -11.5, 35, 0.025, -0.2, -0.07], off: [-0.8, 0.8, 15],
    parts: (p) => [
      { faces: sym([[-2, 2.4], [2, 2.8], [0, -6.6], [-4, -6.2]], 1.4, BLACK) },
      { faces: [...sym([[-8, 2], [10, 2.6], [10, 3.4], [-8, 3.4]], 1.7, DARK), ...rod(0, 5, -9, 13, 2, STEEL, 12), ...sym(box(3, 3.6, -0.6, 2.4), 0.3, BLACK), ...sym(box(0.8, 3.6, -1, -0.4), 0.3, BLACK), ...sym([[1.4, 2.4], [2.2, 2.4], [1.6, 0.6], [1, 0.6]], 0.3, EDGE),
        ...slab(box(-7, -5.6, 6.8, 9), -1.2, -0.5, BLACK), ...slab(box(-7, -5.6, 6.8, 9), 0.5, 1.2, BLACK), ...sym(box(-6.8, -5.8, 6.4, 7.4), 1.2, BLACK)],
        decals: flank(box(-6, 8, 2.7, 3.1), 1.7, EDGE) },
      { bias: -0.5, faces: slid([...sym([[5.2, 2.6], [8.6, 2.8], [10.6, -8.6], [7, -9.2]], 1.05, DARK), ...sym([[6.9, -9], [10.8, -8.4], [10.9, -9.6], [7.1, -10.2]], 1.2, BLACK)], 0, -11 * p.mag, 0), decals: slid(flank([[6.6, 1], [7.4, 1], [9, -7.6], [8.2, -7.6]], 1.05, EDGE), 0, -11 * p.mag, 0) },
      { bias: -0.8, faces: sym([[12, 1.8], [21, 2.6], [21, 6.4], [13, 7]], 2.2, BLACK), decals: [0, 1, 2].flatMap((i) => flank(box(14 + i * 2.2, 15.2 + i * 2.2, 3.4, 5.6), 2.2, STEEL)) },
      { faces: [...rod(0, 5, 21, 28.6, 0.85, DARK), ...rod(0, 5, 26.5, 29, 1.15, BLACK), ...sym(box(22, 23.4, 5.6, 8.8), 0.35, BLACK), ...slab(box(8 - 4 * p.slide, 9.4 - 4 * p.slide, 6, 7), -3.4, -1.6, EDGE)], decals: [rod(0, 5, 29.02, 29.04, 0.6, BLACK)[11]] },
    ],
  },
  machinegun: {
    muzzle: [0, 4, 42], hold: [14.5, -16, 52, 0.05, -0.24, -0.04], off: [-5, -0.5, 8],
    parts: (p) => {
      const barrels: Part[] = [0, 1, 2, 3, 4, 5].map((i) => {
        const a = p.spin + (i * Math.PI) / 3, x = 2.5 * Math.cos(a), y = 4 + 2.5 * Math.sin(a);
        return { bias: 3 + Math.sin(-a) * 0.5 + Math.cos(a), faces: rod(x, y, 12, 42, 0.8, i % 2 ? STEEL : EDGE, 8), decals: [rod(x, y, 42.02, 42.04, 0.5, BLACK, 8)[9]] };
      });
      return [
        { faces: sym([[-2, 2], [2, 2], [0, -6], [-4, -5.6]], 1.6, BLACK) },
        ...barrels,
        { bias: 1, faces: [...rod(0, 4, 24, 26.4, 3.8, DARK, 12), ...rod(0, 4, 39, 40.4, 3.8, DARK, 12)] },
        { faces: [...sym([[-9, 0.6], [12, 0.6], [13, 7.4], [-7, 8], [-9, 6]], 3.6, DARK), ...rod(0, 4, 12, 16, 4, STEEL, 12)],
          decals: [...flank(box(-5, 9, 2, 5.6), 3.6, '#c9a018'), ...[0, 1, 2, 3].flatMap((i) => flank([[-4 + i * 3.2, 2], [-2.6 + i * 3.2, 2], [-1 + i * 3.2, 5.6], [-2.4 + i * 3.2, 5.6]], 3.63, BLACK))] },
        { bias: -1, faces: [...sym(box(-2, -0.8, 7.8, 11.4), 0.6, BLACK), ...sym(box(9, 10.2, 7.4, 11.4), 0.6, BLACK), ...sym(box(-3, 11, 11, 12.4), 0.8, BLACK)] },
        { faces: [...slab(box(6.6, 9.4, -0.4, 2), -6.4, -3.6, BLACK)] }, // side grip for the support hand
        { bias: -1.5, faces: [...slab(box(0, 6, -6, -1), -6.4, -3.8, '#3f6b3a'), ...[0, 1, 2, 3, 4].flatMap((i) => rod(-4.4 + i * 0.4, -0.4 + i * 0.6, 1.5, 4.5, 0.45, BRASS, 6))] },
      ];
    },
  },
};

export interface GunDraw { muzzle: [number, number]; scale: number }

/** Draw a firearm and both hands. Returns where the muzzle ended up on screen, for the flash. */
export function drawGun(g: Ctx, cam: Camera, kind: WeaponKind, p: GunPose): GunDraw {
  const m = MODELS[kind];
  const [x, y, z, pitch, yaw, roll] = m.hold;
  const [a, b, c] = [pitch + p.pitch, yaw + p.yaw, roll + p.roll];
  // Roll about the barrel, then pitch, then yaw.
  const turn = ([vx, vy, vz]: V): V => {
    const [rx, ry] = [vx * Math.cos(c) + vy * Math.sin(c), vy * Math.cos(c) - vx * Math.sin(c)];
    const [py, pz] = [ry * Math.cos(a) + vz * Math.sin(a), vz * Math.cos(a) - ry * Math.sin(a)];
    return [rx * Math.cos(b) + pz * Math.sin(b), py, pz * Math.cos(b) - rx * Math.sin(b)];
  };
  const place = (v: V): V => {
    const r = turn(v);
    return [r[0] + x + p.x, r[1] + y + p.y, r[2] + z + p.z];
  };
  const [ox, oy, oz] = m.off;
  const off: V = [ox + p.lx, oy + p.ly, oz + p.lz + (kind === 'shotgun' ? -7 * p.pump : 0)];
  const parts = [...m.parts(p), ...gripHand(kind === 'machinegun' ? 1.6 : 1.45), ...holdHand(off)];
  if (p.shell > 0.5) {
    const red = kind === 'shotgun';
    parts.push({ bias: -4, faces: [...rod(off[0] + 1.2, off[1] + 1.6, off[2] - 1.5, off[2] + 2.5, 0.75, red ? '#c8283c' : BRASS), ...rod(off[0] + 1.2, off[1] + 1.6, off[2] - 2.3, off[2] - 1.5, 0.85, BRASS)] });
  }
  drawParts(g, cam, parts, place, turn);
  const muzzle = project(cam, place(m.muzzle));
  return { muzzle, scale: cam.f / place(m.muzzle)[2] };
}
