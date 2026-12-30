import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import "./style.css";
import type { Settings } from "./lattice";
import { SURFACES, type Shape } from "./surfaces";
import type { Reply } from "./worker";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const num = (id: string) => Number($<HTMLInputElement>(id).value);
const pick = (id: string) => $<HTMLSelectElement>(id).value;
const form = $<HTMLFormElement>("panel");
const NOZZLE = 0.4;

const names = Object.entries(SURFACES).map(([k, s]) => [k, s.name]);
$("surface").append(...names.map(([k, n]) => new Option(n, k)), new Option("My own equation", "custom"));
$("blend").append(new Option("Nothing, keep one pattern", ""), ...names.map(([k, n]) => new Option(n, k)));

const settings = (): Settings => ({
  surface: pick("surface"),
  equation: $<HTMLInputElement>("equation").value,
  blend: pick("blend"),
  shape: pick("shape") as Shape,
  size: [num("sx"), num("sy"), num("sz")],
  cell: num("cell"),
  style: new FormData(form).get("style") as Settings["style"],
  wall: [num("wall0"), num("wall1")],
  fill: num("fill") / 100,
});

// --- 3D view -----------------------------------------------------------------
const view = $("view");
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 10000);
let renderer: THREE.WebGLRenderer | null = null;
let controls: OrbitControls | null = null;
const body = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.55, flatShading: true, side: THREE.DoubleSide }));
body.rotation.x = -Math.PI / 2; // the lattice is built with z up, as printers expect
scene.add(body, new THREE.HemisphereLight(0xffffff, 0x0a7a5a, 1.5));
const key = new THREE.DirectionalLight(0xfff0cf, 2.6);
key.position.set(3, 5, 4);
const rim = new THREE.DirectionalLight(0x8ffcd2, 1.1);
rim.position.set(-4, 1, -3);
scene.add(key, rim);

const paint = () => renderer?.render(scene, camera);
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  view.append(renderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  renderer.domElement.style.touchAction = "pan-y";
  controls.addEventListener("change", paint);
} catch {
  view.textContent = "This browser can't show 3D. You can still download the file.";
}
let framed = 0;
function frame(radius: number) {
  if (Math.abs(radius - framed) < 1e-6) return;
  const dir = framed ? camera.position.clone().normalize() : new THREE.Vector3(0.75, 0.5, 1).normalize();
  framed = radius;
  const tight = Math.min(1, camera.aspect);
  camera.position.copy(dir.multiplyScalar((radius * 1.22) / Math.sin((camera.fov * Math.PI) / 360) / tight));
  camera.near = radius / 50;
  camera.far = radius * 40;
  camera.updateProjectionMatrix();
  controls?.update();
}
const resize = new ResizeObserver(() => {
  renderer?.setSize(view.clientWidth, view.clientHeight);
  camera.aspect = view.clientWidth / Math.max(1, view.clientHeight);
  camera.updateProjectionMatrix();
  const r = framed;
  framed = r ? r * 2 : 0; // refit for the new proportions
  if (r) frame(r);
  paint();
});
resize.observe(view);

// --- Building ----------------------------------------------------------------
let worker = start();
let latest = 0, running = false, saving = false;
function start() {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<Reply>) => receive(e.data);
  w.onerror = () => receive({ id: latest, error: "This lattice is too large for the browser. Try a smaller size or a larger repeat." });
  return w;
}
function send(fine: boolean) {
  if (running) { worker.terminate(); worker = start(); } // drop work nobody is waiting for
  running = true;
  saving = fine;
  $<HTMLButtonElement>("save").disabled = fine;
  $("busy").textContent = fine ? "Making the STL…" : "Building…";
  worker.postMessage({ id: ++latest, settings: settings(), fine });
}

function receive(r: Reply) {
  if (r.id !== latest) return;
  running = false;
  $("busy").textContent = "";
  $<HTMLButtonElement>("save").disabled = false;
  const note = $("note");
  if ("error" in r) {
    note.hidden = false;
    note.className = "bad";
    note.textContent = r.error;
    return;
  }
  if (saving) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([r.file], { type: "model/stl" }));
    const s = settings();
    a.download = `${s.surface}-${s.shape}-${s.size.join("x")}mm.stl`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(r.positions, 3));
  g.setIndex(new THREE.BufferAttribute(r.triangles, 1));
  g.computeBoundingSphere();
  body.geometry.dispose();
  body.geometry = g;
  frame(Math.round(Math.hypot(...settings().size)) / 2);
  paint();

  const solid = r.volume / r.shapeVolume;
  const stats: [string, string][] = [
    ["Solid", `${(solid * 100).toFixed(0)}%`],
    ["Open space", `${((1 - solid) * 100).toFixed(0)}%`],
    ["Material", `${(r.volume / 1000).toFixed(r.volume < 10000 ? 2 : 1)} cm³`],
    ["Surface area", `${(r.area / 100).toFixed(0)} cm²`],
  ];
  $("stats").replaceChildren(...stats.map(([k, v]) => {
    const d = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = k;
    dd.textContent = v;
    d.append(dt, dd);
    return d;
  }));

  const s = settings(), notes: string[] = [];
  if (s.style === "wall" && Math.min(...s.wall) < 2 * NOZZLE) notes.push(`Walls under ${2 * NOZZLE} mm are hard to print with a ${NOZZLE} mm nozzle.`);
  if (r.coarse && saving) notes.push("This is a lot of detail for its size, so the file is coarser than ideal. A larger repeat, thicker wall or smaller part will be smoother.");
  if (r.loose) notes.push(`${r.loose} loose ${r.loose === 1 ? "piece" : "pieces"} cut off at the edges ${r.loose === 1 ? "was" : "were"} removed.`);
  note.className = "";
  note.hidden = !notes.length;
  note.textContent = notes.join(" ");
}

let timer = 0;
form.addEventListener("input", () => {
  const s = settings();
  $("eqRow").hidden = s.surface !== "custom";
  $("wallRow").hidden = s.style !== "wall";
  $("fillRow").hidden = s.style !== "strut";
  clearTimeout(timer);
  timer = window.setTimeout(() => send(false), 250);
});
form.addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(timer); send(true); });
send(false);
