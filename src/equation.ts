import type { Field } from "./surfaces";

type Node = Field;
const CALLS: Record<string, [number, (...n: number[]) => number]> = {
  sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan], exp: [1, Math.exp], sqrt: [1, Math.sqrt],
  abs: [1, Math.abs], log: [1, Math.log], min: [2, Math.min], max: [2, Math.max], pow: [2, Math.pow],
};

/** Turns text such as "sin(x)*cos(y) + 0.5" into a function, without running it as code. */
export function compile(text: string): Field {
  const tokens = text.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+|\S/gi) ?? [];
  let i = 0;
  const peek = () => tokens[i]?.toLowerCase();
  const eat = (t: string) => {
    if (peek() !== t) throw new Error(peek() ? `Expected "${t}" before "${tokens[i]}".` : `Expected "${t}" at the end.`);
    i++;
  };

  const sum = (): Node => {
    let a = product();
    while (peek() === "+" || peek() === "-") {
      const minus = tokens[i++] === "-", l = a, r = product();
      a = minus ? (x, y, z) => l(x, y, z) - r(x, y, z) : (x, y, z) => l(x, y, z) + r(x, y, z);
    }
    return a;
  };
  const product = (): Node => {
    let a = signed();
    for (;;) {
      const l = a;
      if (peek() === "*" || peek() === "/") {
        const divide = tokens[i++] === "/", r = signed();
        a = divide ? (x, y, z) => l(x, y, z) / r(x, y, z) : (x, y, z) => l(x, y, z) * r(x, y, z);
      } else if (peek() && /^[a-z(]/.test(peek()!)) {
        const r = power(); // "2x" and "sin(x)cos(y)"
        a = (x, y, z) => l(x, y, z) * r(x, y, z);
      } else return a;
    }
  };
  const signed = (): Node => {
    if (peek() === "-") { i++; const a = signed(); return (x, y, z) => -a(x, y, z); }
    if (peek() === "+") { i++; return signed(); }
    return power();
  };
  const power = (): Node => {
    const a = atom();
    if (peek() !== "^") return a;
    i++;
    const b = signed();
    return (x, y, z) => a(x, y, z) ** b(x, y, z);
  };
  const atom = (): Node => {
    const t = peek();
    if (t === undefined) throw new Error("The equation ends too soon.");
    i++;
    if (/^[\d.]/.test(t)) { const v = Number(t); if (Number.isNaN(v)) throw new Error(`"${t}" isn't a number.`); return () => v; }
    if (t === "x") return (x) => x;
    if (t === "y") return (_, y) => y;
    if (t === "z") return (_, __, z) => z;
    if (t === "pi") return () => Math.PI;
    if (t === "(") { const a = sum(); eat(")"); return a; }
    if (Object.hasOwn(CALLS, t)) {
      const [n, fn] = CALLS[t];
      eat("(");
      const a = sum();
      if (n === 1) { eat(")"); return (x, y, z) => fn(a(x, y, z)); }
      eat(",");
      const b = sum();
      eat(")");
      return (x, y, z) => fn(a(x, y, z), b(x, y, z));
    }
    throw new Error(`"${tokens[i - 1]}" isn't something this can use. Try x, y, z, pi, sin or cos.`);
  };

  const out = sum();
  if (i < tokens.length) throw new Error(`Didn't expect "${tokens[i]}".`);
  return out;
}
