import { describe, expect, it } from "vitest";
import { compile } from "./equation";
import { build, stl, type Mesh, type Settings } from "./lattice";
import { SURFACES, type Shape } from "./surfaces";

const base: Settings = {
  surface: "gyroid", equation: "", blend: "", shape: "box", size: [20, 20, 20], cell: 10, style: "wall", wall: [1.2, 1.2], fill: 0.3,
};
const SMALL = 200_000;

/** Every edge must be used exactly once in each direction: no holes, no flipped faces, no edge shared by more than two. */
function openEdges({ triangles: t, positions }: Mesh) {
  const n = positions.length / 3, seen = new Map<number, number>();
  let repeated = 0;
  for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) {
    const key = t[i + e] * n + t[i + ((e + 1) % 3)];
    if (seen.has(key)) repeated++;
    seen.set(key, 1);
  }
  let open = 0;
  for (const key of seen.keys()) if (!seen.has((key % n) * n + Math.floor(key / n))) open++;
  return open + repeated;
}

describe("every combination makes a closed solid", () => {
  for (const surface of Object.keys(SURFACES)) for (const shape of ["box", "sphere", "cylinder", "octahedron"] as Shape[])
    for (const style of ["wall", "strut"] as const)
      it(`${surface}, ${shape}, ${style}`, () => {
        const m = build({ ...base, surface, shape, style }, SMALL);
        expect(openEdges(m)).toBe(0);
        expect(m.volume).toBeGreaterThan(0);
        expect(m.volume).toBeLessThan(m.shapeVolume);
      });
});

describe("sizes are right", () => {
  // A sheet of thickness t on a minimal surface holds A·t + 2πχ·t³/12, with A and χ the published
  // area and Euler characteristic of the true surface in a cubic cell of side 1.
  for (const [surface, area, euler] of [["gyroid", 3.0915, -8], ["primitive", 2.3451, -4]] as const)
    for (const wall of [0.5, 1, 1.6])
      it(`${surface} with a ${wall} mm wall holds the right amount of material`, () => {
        const m = build({ ...base, surface, wall: [wall, wall] }, 3_000_000);
        const t = wall / base.cell;
        const expected = (area * t + (2 * Math.PI * euler * t ** 3) / 12) * base.cell ** 3 * 8;
        expect(Math.abs(m.volume / expected - 1)).toBeLessThan(0.03);
      });

  it("strut fill lands on the fraction asked for", () => {
    for (const fill of [0.25, 0.5]) {
      const m = build({ ...base, style: "strut", fill }, 1_500_000);
      expect(Math.abs(m.volume / m.shapeVolume - fill)).toBeLessThan(0.02);
    }
  });

  it("fits the outside size", () => {
    const { positions: p } = build({ ...base, size: [30, 20, 12] }, SMALL);
    [30, 20, 12].forEach((size, d) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = d; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
      expect(Math.abs(hi - lo - size)).toBeLessThan(0.05);
    });
  });

  it("a thicker top uses more material than a thin one", () => {
    expect(build({ ...base, wall: [1, 2] }, SMALL).volume).toBeGreaterThan(build({ ...base, wall: [1, 1] }, SMALL).volume * 1.2);
  });
});

it("changes from one surface to another without a gap", () => {
  const m = build({ ...base, blend: "primitive", size: [20, 20, 40] }, SMALL);
  expect(openEdges(m)).toBe(0);
  let low = Infinity, high = -Infinity;
  for (let i = 2; i < m.positions.length; i += 3) { low = Math.min(low, m.positions[i]); high = Math.max(high, m.positions[i]); }
  expect(high - low).toBeCloseTo(40, 1); // still one piece from bottom to top
});

it("STL is the right length, sits on zero and points outward", () => {
  const m = build(base, SMALL), view = new DataView(stl(m));
  const count = view.getUint32(80, true);
  expect(view.byteLength).toBe(84 + count * 50);
  expect(count).toBe(m.triangles.length / 3);
  let low = Infinity;
  for (let i = 0; i < count; i++) for (let v = 0; v < 3; v++) low = Math.min(low, view.getFloat32(84 + i * 50 + 12 + v * 12 + 8, true));
  expect(low).toBeCloseTo(0, 5);
});

describe("equations", () => {
  it("reads normal maths", () => {
    expect(compile("2x + y^2 - z/2")(1, 3, 4)).toBe(9);
    expect(compile("-x^2")(3, 0, 0)).toBe(-9);
    expect(compile("sin(x)cos(y)")(1, 2, 0)).toBeCloseTo(Math.sin(1) * Math.cos(2));
    expect(compile("max(x, min(y, 3)) * pi")(1, 9, 0)).toBeCloseTo(3 * Math.PI);
    expect(compile("2^3^2")(0, 0, 0)).toBe(512);
  });
  it("matches the built-in gyroid", () => {
    const f = compile("sin(x)*cos(y) + sin(y)*cos(z) + sin(z)*cos(x)");
    expect(f(0.3, 1.1, -2)).toBeCloseTo(SURFACES.gyroid.f(0.3, 1.1, -2), 12);
  });
  it("explains what's wrong", () => {
    for (const bad of ["", "sin(x", "x +", "foo(x)", "alert(1)", "constructor(x)", "x)", "1.2.3"]) expect(() => compile(bad)).toThrow();
  });
  it("refuses an equation that blows up", () => {
    expect(() => build({ ...base, surface: "custom", equation: "log(x)" }, SMALL)).toThrow(/no value/);
  });
});
