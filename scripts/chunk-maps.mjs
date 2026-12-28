/**
 * Divide los mapas GLB en chunks espaciales comprimidos para cargarlos por
 * streaming (ver src/world/ChunkedLevel.ts).
 *
 * Uso:  pnpm chunk-maps            (todas las zonas)
 *       pnpm chunk-maps Zona1      (solo una)
 *
 * Salida por zona (en `out`):
 *   manifest.json     → lista de chunks con su bounding sphere
 *   core.gltf/.bin    → colliders (col_), spawns (Spawn_*) y nodos lógicos.
 *                       Sin cuantizar para no alterar nombres ni transforms.
 *   c_X_Z.gltf/.bin   → geometría visual de cada celda XZ (meshopt + cuantizada)
 *   tex_<hash>.webp   → texturas compartidas entre chunks (se descargan una vez)
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  cloneDocument,
  dedup,
  getBounds,
  meshopt,
  prune,
  reorder,
  simplify,
  textureCompress,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

/** Nodos que deben vivir en el chunk core (lógica de juego, no visual). */
const CORE_BASE = [/^col_/i, /spawn_/i, /fuse_box/i];

/** simplifyAbsolute: peso de las UV frente a la posición (m por unidad de UV). */
const UV_WEIGHT = 0.2;
/** Aristas con más ángulo que este quedan marcadas; el resto, suaves. */
const CREASE_COS = Math.cos((40 * Math.PI) / 180);

const ZONES = [
  {
    name: "Zona1",
    src: "assets-src/models/Zona1/Zona1.glb",
    out: "public/models/Zona1/chunks",
    cellSize: 10,
    // El suelo de transición se consulta por nombre en Game.isPlayerOnTransitionFloor
    // y el tubo fluorescente se usa para colocar su luz (FluorescentLamp).
    core: [...CORE_BASE, /SM_Safe_Floor_4x4\.093/, /Tube-Lamp/i],
    textureSize: 1024,
    simplifyError: 0.0001,
  },
  {
    name: "ModernApartment",
    src: "assets-src/models/apartment/ModernApartment.glb",
    out: "public/models/apartment/chunks",
    cellSize: 5,
    core: CORE_BASE,
    textureSize: 1024,
    // Modelo de 1.5 M de triángulos: error máximo absoluto en mm, para no
    // perder piezas pequeñas (hojas, tazas…). 3 mm < 1 píxel a 240p desde 0.5 m.
    simplifyMm: 3,
    // Si cambia, ajustar GAME.LEVEL1.POS (la puerta debe coincidir con Zona1).
    scale: 1.2,
  },
];

await Promise.all([
  MeshoptDecoder.ready,
  MeshoptEncoder.ready,
  MeshoptSimplifier.ready,
]);

const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
  "meshopt.decoder": MeshoptDecoder,
  "meshopt.encoder": MeshoptEncoder,
});

const only = process.argv[2];
for (const zone of ZONES) {
  if (only && zone.name !== only) continue;
  await buildZone(zone);
}

async function buildZone(zone) {
  const t0 = performance.now();
  console.log(`\n▶ ${zone.name}: ${zone.src}`);

  const doc = await io.read(zone.src);

  // Optimización global una sola vez (las texturas se comparten entre chunks).
  await doc.transform(
    dedup(),
    // keepLeaves: los Spawn_* son empties sin mesh y deben sobrevivir.
    prune({ keepLeaves: true, keepAttributes: false }),
    ...(zone.simplifyMm
      ? [simplifyAbsolute(zone.simplifyMm / 1000), weld()]
      : [
          weld(),
          simplify({ simplifier: MeshoptSimplifier, error: zone.simplifyError }),
        ]),
    ...(zone.scale ? [scaleScene(zone.scale)] : []),
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [zone.textureSize, zone.textureSize],
      quality: 82,
    }),
    // Imágenes distintas en origen pueden quedar idénticas tras redimensionar.
    dedup(),
  );

  // Clasificar cada nodo con mesh: core o celda XZ según el centro de su AABB.
  const nodes = doc.getRoot().listNodes();
  const isCore = (name) => zone.core.some((re) => re.test(name));
  /** @type {Map<string, Set<number>>} */
  const cells = new Map();
  const coreSet = new Set();

  nodes.forEach((node, i) => {
    if (!node.getMesh()) return;
    if (isCore(node.getName())) {
      coreSet.add(i);
      return;
    }
    const { min, max } = getBounds(node);
    const cx = (min[0] + max[0]) / 2;
    const cz = (min[2] + max[2]) / 2;
    const id = `c_${Math.floor(cx / zone.cellSize)}_${Math.floor(cz / zone.cellSize)}`;
    if (!cells.has(id)) cells.set(id, new Set());
    cells.get(id).add(i);
  });

  await rm(zone.out, { recursive: true, force: true });
  await mkdir(zone.out, { recursive: true });

  const manifest = { version: 1, core: null, chunks: [] };

  manifest.core = await writeChunk(doc, "core", coreSet, zone, { core: true });
  for (const [id, set] of cells) {
    manifest.chunks.push(await writeChunk(doc, id, set, zone, { core: false }));
  }

  await writeFile(
    path.join(zone.out, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );

  const total = await dirSize(zone.out);
  const src = (await stat(zone.src)).size;
  console.log(
    `✔ ${zone.name}: ${manifest.chunks.length} chunks + core, ` +
      `${mb(src)} → ${mb(total)} en ${((performance.now() - t0) / 1000).toFixed(1)}s`,
  );
}

/** Escala todo el mapa (colliders incluidos) con un nodo raíz. */
function scaleScene(k) {
  return (doc) => {
    for (const scene of doc.getRoot().listScenes()) {
      const root = doc.createNode("Scale").setScale([k, k, k]);
      for (const child of scene.listChildren()) root.addChild(child);
      scene.addChild(root);
    }
  };
}

/**
 * Simplifica con un error máximo en metros (no por porcentaje).
 *
 * El modelo trae normales por cara, así que casi todos los vértices están
 * duplicados y el simplificador no puede fundirlos. Se descartan las normales,
 * se suelda, se simplifica (vigilando las UV) y se recalculan por ángulo.
 */
function simplifyAbsolute(maxError) {
  return async (doc) => {
    const prims = new Map();
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh || /^col_/i.test(node.getName())) continue;
      const scale = Math.max(...node.getWorldScale().map(Math.abs));
      for (const prim of mesh.listPrimitives()) {
        prims.set(prim, Math.max(scale, prims.get(prim) ?? 0));
        prim.setAttribute("NORMAL", null).setAttribute("TANGENT", null);
      }
    }
    await doc.transform(weld());

    let before = 0;
    let after = 0;
    for (const [prim, scale] of prims) {
      const position = prim.getAttribute("POSITION");
      const uv = prim.getAttribute("TEXCOORD_0");
      const pos = new Float32Array(position.getArray());
      const src = new Uint32Array(prim.getIndices().getArray());
      const error = maxError / scale;
      const [indices] = uv
        ? MeshoptSimplifier.simplifyWithAttributes(
            src, pos, 3, new Float32Array(uv.getArray()), 2, [UV_WEIGHT, UV_WEIGHT],
            null, 0, error, ["ErrorAbsolute"],
          )
        : MeshoptSimplifier.simplify(src, pos, 3, 0, error, ["ErrorAbsolute"]);
      before += src.length / 3;
      after += indices.length / 3;

      if (indices.length === 0) {
        prim.dispose();
        continue;
      }
      // Sin índices, con una normal por esquina; el weld() posterior reindexa.
      const buffer = position.getBuffer();
      const corners = (name, array, type) =>
        prim.setAttribute(
          name,
          doc.createAccessor().setType(type).setArray(array).setBuffer(buffer),
        );
      const expand = (array, size) => {
        const out = new Float32Array(indices.length * size);
        indices.forEach((v, i) => {
          for (let k = 0; k < size; k++) out[i * size + k] = array[v * size + k];
        });
        return out;
      };
      const points = expand(pos, 3);
      prim.setIndices(null);
      corners("POSITION", points, "VEC3");
      corners("NORMAL", creasedNormals(points), "VEC3");
      if (uv) corners("TEXCOORD_0", expand(uv.getArray(), 2), "VEC2");
    }
    console.log(`  triángulos: ${before} → ${after} (error ≤ ${maxError * 1000} mm)`);
  };
}

function creasedNormals(points) {
  const faces = points.length / 9;
  const area = new Float32Array(faces * 3); // normal × área
  const unit = new Float32Array(faces * 3);
  const around = new Map(); // posición → caras que la tocan
  const keyOf = (c) =>
    `${points[c * 3]},${points[c * 3 + 1]},${points[c * 3 + 2]}`;

  for (let f = 0; f < faces; f++) {
    const p = points.subarray(f * 9, f * 9 + 9);
    const [ux, uy, uz] = [p[3] - p[0], p[4] - p[1], p[5] - p[2]];
    const [vx, vy, vz] = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const len = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) {
      area[f * 3 + k] = n[k];
      unit[f * 3 + k] = n[k] / len;
      const key = keyOf(f * 3 + k);
      if (!around.has(key)) around.set(key, []);
      around.get(key).push(f);
    }
  }

  const out = new Float32Array(points.length);
  for (let c = 0; c < faces * 3; c++) {
    const f = Math.floor(c / 3);
    const [x, y, z] = unit.subarray(f * 3, f * 3 + 3);
    const sum = [0, 0, 0];
    for (const g of around.get(keyOf(c))) {
      const dot = x * unit[g * 3] + y * unit[g * 3 + 1] + z * unit[g * 3 + 2];
      if (dot < CREASE_COS) continue;
      for (let k = 0; k < 3; k++) sum[k] += area[g * 3 + k];
    }
    const len = Math.hypot(...sum);
    const n = len > 0 ? sum.map((v) => v / len) : [0, 1, 0];
    out.set(n, c * 3);
  }
  return out;
}

/**
 * Clona el documento, deja solo los meshes de `keep` y lo escribe como
 * .gltf + .bin con texturas externas compartidas.
 */
async function writeChunk(source, id, keep, zone, { core }) {
  const doc = cloneDocument(source).setLogger(source.getLogger());
  const scenes = doc.getRoot().listScenes();
  const nodes = doc.getRoot().listNodes();

  const keepNode = new Set();
  nodes.forEach((n, i) => {
    if (keep.has(i)) keepNode.add(n);
    // En core también van los empties (spawns, marcadores, luces).
    else if (core && !n.getMesh()) keepNode.add(n);
  });

  // Post-orden: un nodo sobrevive si se conserva o tiene hijos que sobreviven.
  const visit = (node) => {
    let alive = keepNode.has(node);
    for (const child of node.listChildren()) {
      if (visit(child)) alive = true;
    }
    if (!keepNode.has(node)) node.setMesh(null);
    if (!alive) node.dispose();
    return alive;
  };
  for (const scene of scenes) {
    for (const child of scene.listChildren()) visit(child);
  }

  await doc.transform(prune({ keepLeaves: true, keepAttributes: false }));

  // El core no se cuantiza: quantize mueve meshes a nodos hijo sin nombre y
  // altera transforms, lo que rompería col_/Fuse_Box/spawns.
  if (core) {
    await doc.transform(reorder({ encoder: MeshoptEncoder }));
  } else {
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  }

  // Texturas: nombre por hash de contenido → mismo archivo para todos los chunks.
  for (const tex of doc.getRoot().listTextures()) {
    const hash = createHash("sha1").update(tex.getImage()).digest("hex");
    tex.setURI(`tex_${hash.slice(0, 12)}.webp`);
  }
  for (const buf of doc.getRoot().listBuffers()) buf.setURI(`${id}.bin`);

  // Bounding sphere (espacio local del modelo) para priorizar por distancia.
  const sceneBounds = doc.getRoot().listScenes().map(getBounds);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const b of sceneBounds) {
    for (let k = 0; k < 3; k++) {
      if (Number.isFinite(b.min[k])) min[k] = Math.min(min[k], b.min[k]);
      if (Number.isFinite(b.max[k])) max[k] = Math.max(max[k], b.max[k]);
    }
  }
  const hasBounds = min.every(Number.isFinite);
  const center = hasBounds ? min.map((v, k) => (v + max[k]) / 2) : [0, 0, 0];
  const radius = hasBounds
    ? Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2
    : 0;

  const file = `${id}.gltf`;
  await io.write(path.join(zone.out, file), doc);

  const bytes =
    (await stat(path.join(zone.out, file))).size +
    (await stat(path.join(zone.out, `${id}.bin`)).catch(() => ({ size: 0 }))).size;

  console.log(
    `  ${id.padEnd(10)} meshes=${String(keep.size).padStart(4)}  ${mb(bytes)}`,
  );

  return {
    id,
    url: file,
    center: center.map(round),
    radius: round(radius),
    bytes,
  };
}

async function dirSize(dir) {
  let total = 0;
  for (const f of await readdir(dir)) total += (await stat(path.join(dir, f))).size;
  return total;
}

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}
