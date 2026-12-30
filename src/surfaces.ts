import { compile } from "./equation";

export type Field = (x: number, y: number, z: number) => number;
const { sin, cos } = Math;

/** Each surface repeats every 2π. These are the usual trigonometric approximations of the true minimal surfaces. */
export const SURFACES: Record<string, { name: string; f: Field }> = {
  gyroid: { name: "Gyroid", f: (x, y, z) => sin(x) * cos(y) + sin(y) * cos(z) + sin(z) * cos(x) },
  primitive: { name: "Schwarz P", f: (x, y, z) => cos(x) + cos(y) + cos(z) },
  diamond: {
    name: "Schwarz D",
    f: (x, y, z) => sin(x) * sin(y) * sin(z) + sin(x) * cos(y) * cos(z) + cos(x) * sin(y) * cos(z) + cos(x) * cos(y) * sin(z),
  },
  neovius: { name: "Neovius", f: (x, y, z) => 3 * (cos(x) + cos(y) + cos(z)) + 4 * cos(x) * cos(y) * cos(z) },
  lidinoid: {
    name: "Lidinoid",
    f: (x, y, z) =>
      0.5 * (sin(2 * x) * cos(y) * sin(z) + sin(2 * y) * cos(z) * sin(x) + sin(2 * z) * cos(x) * sin(y)) -
      0.5 * (cos(2 * x) * cos(2 * y) + cos(2 * y) * cos(2 * z) + cos(2 * z) * cos(2 * x)) + 0.15,
  },
};

export type Shape = "box" | "sphere" | "cylinder" | "octahedron";

/** Below zero inside the shape, above zero outside. Roughly a distance in mm. */
export function shapeField(shape: Shape, size: [number, number, number]): Field {
  const [a, b, c] = size.map((s) => s / 2);
  const { abs, max, hypot, min } = Math;
  switch (shape) {
    case "box": return (x, y, z) => max(abs(x) - a, abs(y) - b, abs(z) - c);
    case "sphere": return (x, y, z) => (hypot(x / a, y / b, z / c) - 1) * min(a, b, c);
    case "cylinder": return (x, y, z) => max((hypot(x / a, y / b) - 1) * min(a, b), abs(z) - c);
    case "octahedron": return (x, y, z) => ((abs(x) / a + abs(y) / b + abs(z) / c - 1) * min(a, b, c)) / Math.sqrt(3);
  }
}

export const fieldFor = (surface: string, equation: string): Field =>
  surface === "custom" ? compile(equation) : SURFACES[surface].f;
