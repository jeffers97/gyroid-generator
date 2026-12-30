import { build, stl, type Lattice, type Settings } from "./lattice";

export type Reply = { id: number; error: string } | ({ id: number; file: ArrayBuffer } & Lattice);

onmessage = (e: MessageEvent<{ id: number; settings: Settings; fine: boolean }>) => {
  const { id, settings, fine } = e.data;
  try {
    const m = build(settings, fine ? 6_000_000 : 2_000_000);
    const file = fine ? stl(m) : new ArrayBuffer(0);
    postMessage({ id, ...m, file }, { transfer: [m.positions.buffer, m.triangles.buffer, file] });
  } catch (err) {
    postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
