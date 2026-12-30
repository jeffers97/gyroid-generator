import { fieldFor, shapeField, type Field, type Shape } from "./surfaces";

export interface Settings {
  surface: string;
  equation: string;
  /** Second surface to change into from bottom to top, or "" for none */
  blend: string;
  shape: Shape;
  size: [number, number, number]; // mm
  cell: number; // mm for one repeat
  /** "wall" thickens the surface into a sheet. "strut" fills one side of it. */
  style: "wall" | "strut";
  wall: [number, number]; // mm, bottom and top
  fill: number; // strut style: fraction of the shape that is solid
}

export interface Mesh {
  positions: Float32Array; // x y z per vertex, mm
  triangles: Uint32Array;
}

export interface Lattice extends Mesh {
  step: number; // mm between samples
  coarse: boolean; // the sample limit stopped it from resolving the detail properly
  loose: number; // separate pieces removed
  volume: number; // mm³
  area: number; // mm²
  shapeVolume: number; // mm³
}

const MAX_SAMPLES = 5_000_000;

/**
 * Solid where both fields are below zero (the lattice, and the outside shape that trims it), meshed with marching tetrahedra: each grid cube is cut into six
 * tetrahedra, and the surface crosses each one as one or two triangles. Neighbours always agree on the
 * face they share and the outer layer is always empty, so the mesh is closed whatever the field does.
 */
export function mesh(inner: Float32Array, outer: Float32Array, n: [number, number, number], origin: [number, number, number], step: number): Mesh {
  const [nx, ny, nz] = n;
  const layer = nx * ny;
  // Six tetrahedra around the cube's main diagonal. Corners are bit masks: x=1, y=2, z=4.
  const tets = [[0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7], [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7]];
  const offset = Array.from({ length: 8 }, (_, c) => (c & 1) + (c & 2 ? nx : 0) + (c & 4 ? layer : 0));
  const pos: number[] = [];
  const tri: number[] = [];
  // An edge is its lower corner plus a direction (1–7). Two layers of corners are live at a time.
  let low = new Int32Array(layer * 8).fill(-1);
  let high = new Int32Array(layer * 8).fill(-1);

  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const base = i + j * nx + k * layer;
        let inside = 0;
        for (let c = 0; c < 8; c++) if (inner[base + offset[c]] < 0 && outer[base + offset[c]] < 0) inside |= 1 << c;
        if (inside === 0 || inside === 255) continue;

        const vertex = (p: number, q: number) => {
          const a = p & q, d = p ^ q, b = a | d; // a is always the lower corner
          const table = a & 4 ? high : low;
          const key = (i + (a & 1) + (j + ((a >> 1) & 1)) * nx) * 8 + d;
          if (table[key] >= 0) return table[key];
          // Walk from the solid corner and stop at whichever field ends first. Treating the two
          // separately keeps the cut faces flat and their rims clean.
          const from = inside & (1 << a) ? a : b, to = from === a ? b : a;
          let reach = 1;
          for (const field of [inner, outer]) {
            const v0 = field[base + offset[from]], v1 = field[base + offset[to]];
            if (v1 >= 0) reach = Math.min(reach, v0 / (v0 - v1));
          }
          // Staying off the grid points keeps every triangle from collapsing to nothing.
          reach = Math.min(0.98, Math.max(0.02, reach));
          const t = from === a ? reach : 1 - reach;
          pos.push(
            origin[0] + (i + (a & 1) + t * (d & 1)) * step,
            origin[1] + (j + ((a >> 1) & 1) + t * ((d >> 1) & 1)) * step,
            origin[2] + (k + ((a >> 2) & 1) + t * ((d >> 2) & 1)) * step,
          );
          return (table[key] = pos.length / 3 - 1);
        };

        for (const t of tets) {
          const ins = t.filter((c) => inside & (1 << c));
          if (ins.length === 0 || ins.length === 4) continue;
          const outs = t.filter((c) => !(inside & (1 << c)));
          // Work out the winding from the order of the corners: even permutations keep the tetrahedron's handedness.
          const order = [...ins, ...outs].map((c) => t.indexOf(c));
          let swaps = 0;
          for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) if (order[a] > order[b]) swaps++;
          const even = swaps % 2 === 0;
          const add = (a: number, b: number, c: number) => (even ? tri.push(a, b, c) : tri.push(a, c, b));
          if (ins.length === 1) add(vertex(ins[0], outs[0]), vertex(ins[0], outs[1]), vertex(ins[0], outs[2]));
          else if (ins.length === 3) add(vertex(ins[0], outs[0]), vertex(ins[1], outs[0]), vertex(ins[2], outs[0]));
          else {
            const [a, b] = ins, [c, d] = outs;
            const ac = vertex(a, c), ad = vertex(a, d), bc = vertex(b, c), bd = vertex(b, d);
            add(ac, ad, bd);
            add(ac, bd, bc);
          }
        }
      }
    }
    [low, high] = [high, low];
    high.fill(-1);
  }
  return { positions: Float32Array.from(pos), triangles: Uint32Array.from(tri) };
}

export function measure({ positions: p, triangles: t }: Mesh) {
  let volume = 0, area = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    volume += (p[a] * nx + p[a + 1] * ny + p[a + 2] * nz) / 6;
    area += Math.hypot(nx, ny, nz) / 2;
  }
  return { volume, area };
}

/** Keeps the largest connected piece. Crumbs cut off at the edge of the shape would not print. */
export function largestPiece(m: Mesh): { mesh: Mesh; loose: number } {
  const count = m.positions.length / 3, t = m.triangles;
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < t.length; i += 3) {
    const a = root(t[i]);
    parent[root(t[i + 1])] = a;
    parent[root(t[i + 2])] = a;
  }
  const sizes = new Map<number, number>();
  for (let i = 0; i < t.length; i += 3) {
    const one = measure({ positions: m.positions, triangles: t.subarray(i, i + 3) }).volume;
    const r = root(t[i]);
    sizes.set(r, (sizes.get(r) ?? 0) + one);
  }
  if (sizes.size <= 1) return { mesh: m, loose: 0 };
  const best = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const map = new Int32Array(count).fill(-1);
  const pos: number[] = [], tri: number[] = [];
  for (let i = 0; i < t.length; i++) {
    const v = t[i];
    if (root(v) !== best) continue;
    if (map[v] < 0) {
      map[v] = pos.length / 3;
      pos.push(m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]);
    }
    tri.push(map[v]);
  }
  // Pieces with negative volume are sealed bubbles inside the solid; filling them loses nothing.
  const loose = [...sizes].filter(([r, v]) => r !== best && v > 0).length;
  return { mesh: { positions: Float32Array.from(pos), triangles: Uint32Array.from(tri) }, loose };
}

/** Distance in mm from a point to the surface, by stepping downhill onto it. Null if it doesn't get there. */
function distance(f: Field, x: number, y: number, z: number, cell: number): number | null {
  const e = cell * 1e-4, reach = cell / 4;
  let px = x, py = y, pz = z, v = f(px, py, pz);
  const start = Math.abs(v);
  for (let i = 0; i < 4; i++) {
    const gx = (f(px + e, py, pz) - v) / e, gy = (f(px, py + e, pz) - v) / e, gz = (f(px, py, pz + e) - v) / e;
    const g2 = gx * gx + gy * gy + gz * gz;
    if (!(g2 > 0)) return null;
    const move = Math.max(-reach, Math.min(reach, v / Math.sqrt(g2))) / Math.sqrt(g2);
    px -= gx * move;
    py -= gy * move;
    pz -= gz * move;
    v = f(px, py, pz);
    if (Math.abs(v) < 1e-3 * start) break;
  }
  return Math.abs(v) < 0.02 * start + 1e-6 ? Math.hypot(px - x, py - y, pz - z) : null;
}

export function build(s: Settings, limit = MAX_SAMPLES): Lattice {
  if (![...s.size, s.cell].every((v) => v > 0 && Number.isFinite(v))) throw new Error("Sizes must be more than zero.");
  if (s.style === "wall" && !(s.wall[0] > 0 && s.wall[1] > 0)) throw new Error("Wall thickness must be more than zero.");
  const [sx, sy, sz] = s.size;
  const box = sx * sy * sz;
  const wanted = Math.min(s.cell / 24, s.style === "wall" ? Math.min(...s.wall) / 2.5 : Infinity);
  let step = wanted;
  const count = (h: number): [number, number, number] => [Math.ceil(sx / h) + 4, Math.ceil(sy / h) + 4, Math.ceil(sz / h) + 4];
  while (count(step).reduce((a, b) => a * b) > limit) step *= 1.04;
  const n = count(step);
  const [nx, ny, nz] = n;
  const origin = n.map((c) => (-(c - 1) * step) / 2) as [number, number, number];

  const f = fieldFor(s.surface, s.equation);
  const g = s.blend && s.blend !== s.surface ? fieldFor(s.blend, s.equation) : null;
  const w = (2 * Math.PI) / s.cell;
  const outer = shapeField(s.shape, s.size);
  const height = (z: number) => Math.min(1, Math.max(0, z / sz + 0.5));

  const field: Field = g
    ? (x, y, z) => {
        const h = height(z), mix = h * h * (3 - 2 * h), a = f(x * w, y * w, z * w);
        return a + (g(x * w, y * w, z * w) - a) * mix;
      }
    : (x, y, z) => f(x * w, y * w, z * w);

  const raw = new Float32Array(nx * ny * nz);
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++)
    raw[q] = field(origin[0] + i * step, origin[1] + j * step, origin[2] + k * step);
  if (raw.some((v) => !Number.isFinite(v))) throw new Error("The equation has no value at some points, for example where it divides by zero.");

  // Strut style: pick the level that leaves the requested fraction of the shape solid.
  let level = 0;
  if (s.style === "strut") {
    const sample: number[] = [];
    for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++)
      if (outer(origin[0] + i * step, origin[1] + j * step, origin[2] + k * step) < 0) sample.push(raw[q]);
    const sorted = Float32Array.from(sample).sort();
    level = sorted[Math.floor(Math.min(0.999, Math.max(0.001, s.fill)) * sorted.length)];
  }

  const inner = new Float32Array(raw.length).fill(1), trim = new Float32Array(raw.length).fill(1);
  const layer = nx * ny;
  for (let k = 1; k < nz - 1; k++) {
    const z = origin[2] + k * step, half = (s.wall[0] + (s.wall[1] - s.wall[0]) * height(z)) / 2;
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const q = i + j * nx + k * layer;
      const gx = raw[q + 1] - raw[q - 1], gy = raw[q + nx] - raw[q - nx], gz = raw[q + layer] - raw[q - layer];
      const slope = Math.hypot(gx, gy, gz) / (2 * step) || 1e-9;
      const x = origin[0] + i * step, y = origin[1] + j * step, edge = outer(x, y, z);
      trim[q] = edge;
      if (s.style === "strut") inner[q] = (raw[q] - level) / slope;
      else {
        // Value over slope is a first guess at the distance. Near the wall's face, measure it properly.
        let far = Math.abs(raw[q]) / slope;
        if (edge < step && far > half * 0.5 && far < half * 2.5 + 2 * step) far = distance(field, x, y, z, s.cell) ?? far;
        inner[q] = far - half;
      }
    }
  }
  const { mesh: solid, loose } = largestPiece(mesh(inner, trim, n, origin, step));
  if (!solid.triangles.length) throw new Error("Nothing solid is left with these settings. Try a thicker wall or a higher fill.");
  const shapeVolume = box * { box: 1, sphere: Math.PI / 6, cylinder: Math.PI / 4, octahedron: 1 / 6 }[s.shape];
  return { ...solid, ...measure(solid), step, coarse: step > wanted * 1.3, loose, shapeVolume };
}

/** Binary STL in millimetres, sitting on z = 0. */
export function stl({ positions: p, triangles: t }: Mesh): ArrayBuffer {
  let floor = Infinity;
  for (let i = 2; i < p.length; i += 3) floor = Math.min(floor, p[i]);
  const out = new ArrayBuffer(84 + (t.length / 3) * 50);
  const view = new DataView(out);
  view.setUint32(80, t.length / 3, true);
  for (let i = 0, at = 84; i < t.length; i += 3, at += 50) {
    const v = [0, 1, 2].map((c) => [p[t[i + c] * 3], p[t[i + c] * 3 + 1], p[t[i + c] * 3 + 2] - floor]);
    const [a, b, c] = v;
    const u = b.map((q, d) => q - a[d]), r = c.map((q, d) => q - a[d]);
    const nrm = [u[1] * r[2] - u[2] * r[1], u[2] * r[0] - u[0] * r[2], u[0] * r[1] - u[1] * r[0]];
    const len = Math.hypot(...nrm) || 1;
    [...nrm.map((q) => q / len), ...a, ...b, ...c].forEach((q, d) => view.setFloat32(at + d * 4, q, true));
  }
  return out;
}
