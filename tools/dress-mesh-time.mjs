// DRESS (public/js/engine/dress-mesh.js, bldg-study plan package D1): what the trim costs and whether it keeps its
// contract. The study lane never measured either.
//
//   node tools/dress-mesh-time.mjs [--map frontier|redrock|both] [--tiers high,low] [--reps 5] [--radius <chunks>] [--mode full|lite] [--aa] [--out <file.json>]
//     Node rows per map and tier (HIGH = trim 'full' over pieces 'full', LOW = 'lite' over 'planes'):
//     contract  every trim box of the whole map, collected from dressChunk: it stands at most MAX_OUT (0.125 m) off
//               the face it is glued to and never sinks into it; every cell behind it is a built, plain cell (not
//               air, not shaped, not covered by a mesh piece: no floating trim, no trim on a shape or a piece); every
//               cell it stands in is air; it crosses no triangle of a mesh piece. Exit 1 on any violation.
//     sets      boxes and triangles per trim set (TRIM_SETS), for the cut rule.
//     remesh    the chunks of the trim ring around every flag (DRESS_RADIUS of the mode), rebuilt interleaved in three
//               stores: base (no pieces, no trim), pieces, pieces + trim. Plan: remesh with pieces and trim <= 1.15x the
//               base (total), single-chunk p95 reported; triangles and geometry bytes of those chunks. Timing rows are
//               noisy on this machine (other load): read them as a ratio of paired medians, not absolute values.
//               "flag ring" rows: the triangles the trim adds to the ring of a player standing on each flag.
//               --aa builds three base stores instead: the ratios then show the noise (plan section 5: a row whose A/A
//               differs by more than half its budget is inconclusive).
//     destroy   a cell with a shutter is damaged and repaired in a real ChunkStore: the chunk sheds that trim and gets it
//               back, and the hook draws exactly what the rules give with that cell skipped. Exit 1 on a mismatch.
//
//   node tools/dress-mesh-time.mjs sets --shots <map/shot,...> --out <dir> [--size 1440x900] [--quality high]
//     [--mode full|lite] [--radius 8] [--save all,none]
//     The cut rule (plan D1: "cut every trim set without a visible diff in the farm-wall and 40 m cameras"): one muted
//     headless real-GPU page per camera (tools/lib/cdp-session.mjs, Metal flags), the trim switched on in the page
//     (ChunkStore.setDress, dressSets bits), then every variant rendered from the same camera: all sets, none, and all
//     but one set each. Prints and writes the pixels each set changes (channel difference > 24 and > 48).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = (file) => import(path.join(ROOT, file));

const args = process.argv.slice(2);
const command = args[0] && !args[0].startsWith('--') ? args[0] : 'node';
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };

const EPS = 1e-4;
/** Plan D1 / G2: remesh with pieces and trim against the base, total. */
const REMESH_LIMIT = 1.15;
const TIERS = Object.freeze({
  high: { profile: 'high', edgeShading: true, organic: true, castShadows: true, pieces: 'full', dress: 'full' },
  low: { profile: 'low', edgeShading: false, organic: false, castShadows: false, pieces: 'planes', dress: 'lite' },
});

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const percentile = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };

// ------------------------------------------------------------ triangle vs box (separating axes)

/** Whether triangle (a, b, c) and the box centre `c0` half-size `h` overlap (Akenine-Möller). */
function triangleHitsBox(c0, h, a, b, c) {
  const v0 = [a[0] - c0[0], a[1] - c0[1], a[2] - c0[2]];
  const v1 = [b[0] - c0[0], b[1] - c0[1], b[2] - c0[2]];
  const v2 = [c[0] - c0[0], c[1] - c0[1], c[2] - c0[2]];
  const e = [[v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]], [v2[0] - v1[0], v2[1] - v1[1], v2[2] - v1[2]],
    [v0[0] - v2[0], v0[1] - v2[1], v0[2] - v2[2]]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const separated = (axis) => {
    const r = h[0] * Math.abs(axis[0]) + h[1] * Math.abs(axis[1]) + h[2] * Math.abs(axis[2]);
    const p0 = dot(v0, axis), p1 = dot(v1, axis), p2 = dot(v2, axis);
    return Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r;
  };
  for (const ed of e) {
    for (const axis of [[0, -ed[2], ed[1]], [ed[2], 0, -ed[0]], [-ed[1], ed[0], 0]]) {
      if ((axis[0] || axis[1] || axis[2]) && separated(axis)) return false;
    }
  }
  for (let k = 0; k < 3; k++) {
    if (Math.min(v0[k], v1[k], v2[k]) > h[k] || Math.max(v0[k], v1[k], v2[k]) < -h[k]) return false;
  }
  const n = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
  return !(n[0] || n[1] || n[2]) || !separated(n);
}

// ------------------------------------------------------------ node rows

async function nodeRows() {
  const [{ createMapState, getMapMeta }, THREE, { ChunkStore, CHUNK_X, CHUNK_Z }, { renderDistanceProfile }, { boundaryRim },
    dressModule, pieceModule, { AIR }] = await Promise.all([
    imp('shared/worlddata.js'), imp('public/js/vendor/three.module.js'), imp('public/js/engine/chunks.js'),
    imp('public/js/engine/render-distance.js'), imp('shared/world/boundary-rim.js'), imp('public/js/engine/dress-mesh.js'),
    imp('public/js/engine/mesh-pieces/index.js'), imp('shared/world/blocks.js')]);
  const { dressChunk, TRIM_SETS, TRIM_MODES, DRESS_RADIUS, MAX_OUT } = dressModule;
  const SET_NAMES = Object.fromEntries(Object.entries(TRIM_SETS).map(([name, bit]) => [bit, name]));
  const maps = (opt('map', 'both') === 'both' ? ['frontier', 'redrock'] : [opt('map')]);
  const tiers = opt('tiers', 'high,low').split(',');
  const reps = Number(opt('reps', '5'));
  const atlas = { texture: () => null, faceTile: () => 0, tileRect: () => ({ u0: 0, u1: 1, v0: 0, v1: 1 }) };
  const report = {};
  let violations = 0;

  for (const map of maps) {
    const t0 = performance.now();
    const world = createMapState(map), meta = getMapMeta(map);
    const { sx: SX, sy: SY, sz: SZ } = meta.dimensions;
    const shapeAt = world.shapeAt ?? world.getBlock.shapeAt;
    console.log(`\n== ${map} (${SX}x${SY}x${SZ}, world ${(performance.now() - t0).toFixed(0)} ms)`);
    for (const tierName of tiers) {
      const tier = TIERS[tierName];
      if (!tier) throw new Error(`unknown tier ${tierName}`);
      const mode = command === 'node' && opt('mode') ? opt('mode') : tier.dress;   // --mode: the other trim set on this tier
      const pieces = pieceModule.buildMeshPieces(world, map, { tier: tier.pieces });
      const detail = renderDistanceProfile(map, tier.profile).detail;
      const make = (meshPieces, dress, damage = () => 0) => new ChunkStore(new THREE.Scene(), atlas, world.getBlock, damage, meta.dimensions, {
        edgeShading: tier.edgeShading, mapId: map, streamRange: detail, rim: boundaryRim(map), castShadows: tier.castShadows,
        organic: tier.organic, shapeRadius: 2, shapeAt, shapesIn: world.shapesIn ?? world.getBlock.shapesIn ?? null,
        meshPieces, dress, dressRadius: Number(opt('radius', 0)),
      });
      const row = (report[`${map}/${tierName}`] = { mode, pieces: tier.pieces });

      // ---- contract and sets: every chunk of the map, straight through dressChunk
      const probe = make(null, null);
      const drawn = (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ ? AIR : probe.drawnBlock(x, y, z));
      const skip = (x, y, z) => !!shapeAt(x, y, z) || !!pieces.pieceAt(x, y, z);
      const bucket = { pos: [], nrm: [], col: [], uv: [], layer: [], aux: [], index: [], verts: 0 };
      const sets = {};
      const bad = { out: [], sunk: [], floating: [], onShape: [], blocked: [], pieceHit: [] };
      const note = (kind, b, why) => { violations++; if (bad[kind].length < 2000) bad[kind].push({ set: SET_NAMES[b.set], cell: b.cell, face: b.face, min: b.min, max: b.max, why }); };
      let open = null;
      const close = () => {
        if (!open) return;
        const s = (sets[SET_NAMES[open.set]] ??= { boxes: 0, tris: 0 });
        s.boxes++; s.tris += (bucket.verts - open.verts) / 2;
        open = null;
      };
      const check = (b) => {
        const positive = b.face === 0 || b.face === 4, a = b.face < 2 ? 0 : 2, t = a === 0 ? 2 : 0;
        const plane = b.cell[a] + (positive ? 1 : 0);
        const out = positive ? b.max[a] - plane : plane - b.min[a];
        const into = positive ? plane - b.min[a] : b.max[a] - plane;
        if (out > MAX_OUT + EPS) note('out', b, `${out.toFixed(3)} m out`);
        if (into > EPS) note('sunk', b, `${into.toFixed(3)} m into the wall`);
        const back = positive ? plane - 1 : plane, front = positive ? plane : plane - 1;
        for (let y = Math.floor(b.min[1] + EPS); y <= Math.floor(b.max[1] - EPS); y++) {
          for (let s = Math.floor(b.min[t] + EPS); s <= Math.floor(b.max[t] - EPS); s++) {
            const bx = a === 0 ? back : s, bz = a === 0 ? s : back, fx = a === 0 ? front : s, fz = a === 0 ? s : front;
            if (drawn(bx, y, bz) === AIR) note('floating', b, `air behind at ${bx},${y},${bz}`);
            else if (skip(bx, y, bz)) note('onShape', b, `${shapeAt(bx, y, bz) ? 'shaped' : 'piece'} cell behind at ${bx},${y},${bz}`);
            if (drawn(fx, y, fz) !== AIR) note('blocked', b, `solid cell ${fx},${y},${fz} in front`);
          }
        }
        // Triangles of the mesh pieces around the box (a box sitting flush on a triangle does not count: shrunk 2 mm).
        const c0 = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2);
        const h = [0, 1, 2].map((k) => Math.max(0, (b.max[k] - b.min[k]) / 2 - 0.002));
        const seen = new Set();
        for (let y = Math.floor(b.min[1]) - 1; y <= Math.floor(b.max[1]) + 1; y++) {
          for (let z = Math.floor(b.min[2]) - 1; z <= Math.floor(b.max[2]) + 1; z++) {
            for (let x = Math.floor(b.min[0]) - 1; x <= Math.floor(b.max[0]) + 1; x++) {
              const piece = pieces.pieceAt(x, y, z);
              if (!piece || seen.has(piece) || !piece.count) continue;
              seen.add(piece);
              const v = piece.v, idx = piece.i, at = (i) => [v[i * pieceModule.STRIDE], v[i * pieceModule.STRIDE + 1], v[i * pieceModule.STRIDE + 2]];
              for (let k = 0; k < idx.length; k += 3) {
                if (triangleHitsBox(c0, h, at(idx[k]), at(idx[k + 1]), at(idx[k + 2]))) {
                  note('pieceHit', b, `crosses a ${piece.group || 'piece'} triangle of cell ${piece.x},${piece.y},${piece.z}`);
                  return;
                }
              }
            }
          }
        }
      };
      let sample = null;          // a cell with a shutter: the destroy check below
      const tc = performance.now();
      let boxes = 0, dressedChunks = 0;
      for (let cz = 0; cz < SZ / CHUNK_Z; cz++) {
        for (let cx = 0; cx < SX / CHUNK_X; cx++) {
          bucket.pos.length = bucket.nrm.length = bucket.col.length = bucket.uv.length = 0;
          bucket.layer.length = bucket.aux.length = bucket.index.length = 0;
          bucket.verts = 0;
          const n = dressChunk({
            bucket, gb: drawn, x0: cx * CHUNK_X, z0: cz * CHUNK_Z, first: 0, last: SY - 1, skip, tileOf: () => 0,
            piece: (x, y, z) => !!pieces.pieceAt(x, y, z),
            flags: TRIM_MODES[mode], collect: (b) => { close(); open = { set: b.set, verts: bucket.verts }; check(b); if (!sample && b.set === TRIM_SETS.shutters) sample = b.cell; },
          });
          close();
          boxes += n;
          if (n) dressedChunks++;
        }
      }
      const kinds = Object.fromEntries(Object.entries(bad).map(([k, list]) => [k, list.length]));
      row.contract = { boxes, dressedChunks, ms: performance.now() - tc, violations: kinds, examples: Object.fromEntries(Object.entries(bad).map(([k, l]) => [k, l.slice(0, 5)])) };
      row.sets = sets;
      const tris = Object.values(sets).reduce((sum, s) => sum + s.tris, 0);
      console.log(`-- ${tierName}: trim '${mode}' over pieces '${tier.pieces}' (${pieces.cells.size} piece cells)`);
      console.log(`contract  ${boxes} boxes in ${dressedChunks} chunks, ${tris} triangles map-wide; violations ${JSON.stringify(kinds)}`
        + ` ${Object.values(kinds).some(Boolean) ? 'FAIL' : 'pass'}`);
      for (const [kind, list] of Object.entries(bad)) for (const ex of list.slice(0, 3)) console.log(`   ${kind}: ${JSON.stringify(ex)}`);
      console.log(`sets      ${Object.entries(sets).sort((p, q) => q[1].tris - p[1].tris).map(([name, s]) => `${name} ${s.tris}`).join(', ')}`);

      // ---- remesh: the trim ring around every flag, three stores interleaved
      const radius = Number(opt('radius', DRESS_RADIUS[mode]));
      const keys = new Set();
      for (const flag of meta.conquest.flags) {
        const fx = Math.floor(flag.x / CHUNK_X), fz = Math.floor(flag.z / CHUNK_Z);
        for (let z = fz - radius; z <= fz + radius; z++) {
          for (let x = fx - radius; x <= fx + radius; x++) if (x >= 0 && z >= 0 && x < SX / CHUNK_X && z < SZ / CHUNK_Z) keys.add(`${x},${z}`);
        }
      }
      const chunks = [...keys].map((k) => k.split(',').map(Number)).sort((p, q) => p[1] - q[1] || p[0] - q[0]);
      const viewY = Math.max(...meta.conquest.flags.map((f) => f.y)) + 1.6;
      // --aa: all three stores are the base (no pieces, no trim): the noise of the ratios on this machine.
      const aa = args.includes('--aa');
      const stores = aa ? [make(null, null), make(null, null), make(null, null)] : [make(null, null), make(pieces, null), make(pieces, mode)];
      const rebuild = (store, [cx, cz]) => {
        // The view moves to the chunk, as a player walking past would bring it into the detail and trim rings.
        store.setViewPosition({ x: cx * CHUNK_X + 8, y: viewY, z: cz * CHUNK_Z + 8 }, { ensureNear: false });
        const start = performance.now();
        store.rebuildChunk(cx, cz);
        return performance.now() - start;
      };
      const times = stores.map(() => chunks.map(() => []));
      const orders = [[0, 1, 2], [2, 1, 0], [1, 2, 0], [0, 2, 1], [2, 0, 1], [1, 0, 2]];
      const tr = performance.now();
      for (let pass = -2; pass < reps; pass++) {
        for (const side of orders[(pass + 6) % 6]) {
          chunks.forEach((chunk, i) => { const ms = rebuild(stores[side], chunk); if (pass >= 0) times[side][i].push(ms); });
        }
      }
      const per = times.map((side) => side.map(median));
      const total = per.map((side) => side.reduce((s, v) => s + v, 0));
      const ratios = per[2].map((ms, i) => ms / Math.max(per[0][i], 1e-3));
      // Geometry of every ring chunk right after its last rebuild (the store streams: chunks far from the view unload).
      const geo = stores.map(() => ({ triangles: 0, bytes: 0 }));
      const chunkTris = stores.map(() => new Map());
      const seen = new Set();
      for (let side = 0; side < stores.length; side++) {
        for (const chunk of chunks) {
          rebuild(stores[side], chunk);
          let tris = 0;
          for (const mesh of stores[side].chunks.get(stores[side].chunkKey(...chunk))?.meshes ?? []) {
            mesh.traverse?.((object) => {
              const g = object.geometry;
              if (!g || seen.has(g)) return;
              seen.add(g);
              tris += Math.min(g.index?.count ?? g.attributes.position?.count ?? 0, g.drawRange.count) / 3;
              if (g.index) geo[side].bytes += g.index.array.byteLength;
              for (const attr of Object.values(g.attributes)) geo[side].bytes += (attr.data?.array ?? attr.array).byteLength;
            });
          }
          geo[side].triangles += tris;
          chunkTris[side].set(chunk.join(','), tris);
        }
      }
      // What the trim adds to the ring a player standing on a flag has dressed (the worst flag).
      const flagRings = meta.conquest.flags.map((flag) => {
        const fx = Math.floor(flag.x / CHUNK_X), fz = Math.floor(flag.z / CHUNK_Z);
        let pieces = 0, trim = 0;
        for (let z = fz - radius; z <= fz + radius; z++) {
          for (let x = fx - radius; x <= fx + radius; x++) {
            pieces += chunkTris[1].get(`${x},${z}`) ?? 0;
            trim += chunkTris[2].get(`${x},${z}`) ?? 0;
          }
        }
        return { flag: flag.id, pieces, added: trim - pieces, share: trim / Math.max(1, pieces) - 1 };
      }).sort((p, q) => q.added - p.added);
      const dressStats = stores[2].dressStats;
      row.remesh = {
        chunks: chunks.length, radius, reps, ms: performance.now() - tr,
        totalMs: { base: total[0], pieces: total[1], trim: total[2] },
        ratio: { trimVsBase: total[2] / total[0], piecesVsBase: total[1] / total[0], trimVsPieces: total[2] / total[1] },
        p95ChunkRatio: percentile(ratios, 0.95), geometry: { base: geo[0], pieces: geo[1], trim: geo[2] }, flagRings,
        trimMsPerChunk: dressStats.ms / Math.max(1, dressStats.chunks), trimBoxesPerChunk: dressStats.boxes / Math.max(1, dressStats.chunks),
        pass: total[2] / total[0] <= REMESH_LIMIT,
      };
      const r = row.remesh;
      console.log(`remesh${aa ? ' A/A' : ''}    ${chunks.length} ring chunks (radius ${radius} around ${meta.conquest.flags.length} flags), ${reps} reps:`
        + ` base ${total[0].toFixed(1)} ms, pieces ${total[1].toFixed(1)} ms (${r.ratio.piecesVsBase.toFixed(3)}x),`
        + ` pieces+trim ${total[2].toFixed(1)} ms (${r.ratio.trimVsBase.toFixed(3)}x base, ${r.ratio.trimVsPieces.toFixed(3)}x pieces;`
        + ` limit ${REMESH_LIMIT}x) ${r.pass ? 'pass' : 'FAIL'}; single-chunk p95 ${r.p95ChunkRatio.toFixed(3)}x;`
        + ` trim ${r.trimMsPerChunk.toFixed(3)} ms / ${r.trimBoxesPerChunk.toFixed(1)} boxes per chunk`);
      console.log(`geometry  triangles base ${geo[0].triangles}, pieces ${geo[1].triangles} (+${geo[1].triangles - geo[0].triangles}),`
        + ` pieces+trim ${geo[2].triangles} (+${geo[2].triangles - geo[1].triangles} trim, ${((geo[2].triangles / geo[1].triangles - 1) * 100).toFixed(2)} %);`
        + ` bytes +${((geo[2].bytes - geo[1].bytes) / 1e6).toFixed(2)} MB trim`);
      console.log(`flag ring trim triangles (radius ${radius}): ${flagRings.map((f) => `${f.flag} +${f.added} (${(f.share * 100).toFixed(1)} %)`).join(', ')}`);
      // ---- destroy: a damaged cell sheds its trim in the chunk rebuild (the chunk's own and the strips its neighbours
      // ran over it), a repaired one gets it back; the hook gives what the rules give with that cell skipped.
      if (sample) {
        const [x, y, z] = sample, cx = Math.floor(x / CHUNK_X), cz = Math.floor(z / CHUNK_Z);
        let wounded = false;
        const store = make(pieces, mode, (bx, by, bz) => (wounded && bx === x && by === y && bz === z ? 0.95 : 0));
        store.dressed.add(store.chunkKey(cx, cz));
        const boxesOf = () => { const before = store.dressStats.boxes; store.rebuildChunk(cx, cz); return store.dressStats.boxes - before; };
        const rules = (hit) => dressChunk({
          bucket: { pos: [], nrm: [], col: [], uv: [], layer: [], aux: [], index: [], verts: 0 }, gb: drawn,
          x0: cx * CHUNK_X, z0: cz * CHUNK_Z, first: 0, last: SY - 1, tileOf: () => 0, flags: TRIM_MODES[mode],
          skip: (bx, by, bz) => skip(bx, by, bz) || (hit && bx === x && by === y && bz === z), piece: (bx, by, bz) => !!pieces.pieceAt(bx, by, bz),
        });
        const intact = boxesOf();
        wounded = true;
        const damaged = boxesOf();
        wounded = false;
        const repaired = boxesOf();
        const ok = damaged < intact && repaired === intact && intact === rules(false) && damaged === rules(true);
        row.destroy = { cell: sample, intact, damaged, repaired, ok };
        if (!ok) violations++;
        console.log(`destroy   cell ${sample.join(',')}: ${intact} boxes intact, ${damaged} damaged, ${repaired} repaired`
          + ` (rules ${rules(false)} / ${rules(true)}) ${ok ? 'pass' : 'FAIL'}`);
        store.dispose();
      }
      for (const store of [probe, ...stores]) store.dispose();
    }
  }
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify(report, null, 1));
  console.log(violations ? `\nFAIL: ${violations} contract violation(s)` : '\ncontract: pass');
  process.exitCode = violations ? 1 : 0;
}

// ------------------------------------------------------------ browser: the cut rule

function decodePng(buffer) {
  let offset = 8, w = 0, h = 0, colorType = 0;
  const parts = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset), type = buffer.toString('latin1', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); colorType = data[9]; }
    else if (type === 'IDAT') parts.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3, stride = w * channels;
  const raw = inflateSync(Buffer.concat(parts)), pixels = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = pixels.subarray(y * stride, (y + 1) * stride), above = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0, b = above ? above[i] : 0, c = above && i >= channels ? above[i - channels] : 0;
      let value = line[i];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = value & 255;
    }
  }
  return { width: w, height: h, channels, pixels };
}

function compare(a, b) {
  const count = a.width * a.height;
  let sum = 0, px24 = 0, px48 = 0;
  for (let i = 0; i < count; i++) {
    let worst = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a.pixels[i * a.channels + c] - b.pixels[i * b.channels + c]);
      sum += d;
      if (d > worst) worst = d;
    }
    if (worst > 24) px24++;
    if (worst > 48) px48++;
  }
  return { mean: sum / (count * 3), px24, px48 };
}

async function setsRows() {
  const { launchCdpSession } = await imp('tools/lib/cdp-session.mjs');
  const { TRIM_SETS, TRIM_MODES } = await imp('public/js/engine/dress-mesh.js');
  const OUT = opt('out');
  const SHOTS = opt('shots', '').split(',').filter(Boolean);
  if (!OUT || !SHOTS.length) throw new Error('usage: dress-mesh-time.mjs sets --shots <map/shot,...> --out <dir>');
  const SIZE = opt('size', '1440x900'), QUALITY = opt('quality', 'high'), MODE = opt('mode', 'full');
  const RADIUS = Number(opt('radius', '8'));
  const SAVE = new Set(opt('save', 'all,none').split(',').filter(Boolean));
  const [width, height] = SIZE.split('x').map(Number);
  const mobile = width < 768 || opt('touch') === '1';
  mkdirSync(OUT, { recursive: true });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const server = spawn(process.execPath, ['tools/capture-server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => { const found = /listening on :(\d+)/.exec(String(chunk)); if (found) resolve(found[1]); });
    server.on('exit', () => reject(new Error('capture server exited')));
  });
  const evaluate = async (page, expression) => {
    const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, 300_000);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const names = Object.keys(TRIM_SETS).filter((name) => TRIM_MODES[MODE] & TRIM_SETS[name]);
  const results = {};
  let session = null;
  try {
    for (const entry of SHOTS) {
      const [map, shot] = entry.split('/');
      if (!session) {
        session = await launchCdpSession('about:blank', { width, height, softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu'] });
        await session.page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
        if (mobile) await session.page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      }
      const url = `http://127.0.0.1:${port}/capture.html?map=${map}&shot=${shot}&quality=${QUALITY}&probe=1`;
      await session.page.send('Page.navigate', { url: 'about:blank' });
      await session.page.send('Page.navigate', { url });
      await sleep(500);
      for (let i = 0; ; i++) {
        const ready = await evaluate(session.page, `(() => { const d = document.documentElement?.dataset; return d?.captureReady === 'true' && d.captureShot === '${shot}'; })()`).catch(() => false);
        if (ready) break;
        if (i > 600) throw new Error(`not ready: ${url}`);
        await sleep(200);
      }
      await sleep(1500);
      const setup = await evaluate(session.page, `(() => {
        const cs = window.__vbProbe.worldview.chunkStore;
        cs.setDress(${JSON.stringify(MODE)}, ${RADIUS});
        window.__dressVariant = async (bits) => {
          cs.dressSets = bits;
          cs.dressStats = { boxes: 0, quads: 0, ms: 0, chunks: 0 };
          for (const key of cs.dressed) if (cs.chunks.has(key)) cs.detailQueue.add(key);
          let guard = 0;
          while (cs.detailQueue.size && guard++ < 4000) cs.update(Infinity);
          const png = await window.__vbCapture.exportPng();
          return { png, stats: { ...cs.dressStats } };
        };
        return { dress: cs.dress, ring: cs.dressed.size };
      })()`);
      if (!setup.dress) throw new Error(`${entry}: the page did not take the trim (map not dressed?)`);
      const variants = [['all', TRIM_MODES[MODE]], ['none', 0], ...names.map((name) => [`no-${name}`, TRIM_MODES[MODE] & ~TRIM_SETS[name]])];
      const frames = {};
      for (const [label, bits] of variants) {
        const out = await evaluate(session.page, `window.__dressVariant(${bits})`);
        const png = Buffer.from(out.png.split(',')[1], 'base64');
        frames[label] = { png, stats: out.stats };
        if (SAVE.has(label)) writeFileSync(path.join(OUT, `${map}-${shot}-${QUALITY}-${SIZE}-${MODE}-${label}.png`), png);
      }
      const all = decodePng(frames.all.png);
      const row = { setup, quads: frames.all.stats.quads, none: compare(all, decodePng(frames.none.png)), sets: {} };
      for (const name of names) row.sets[name] = compare(all, decodePng(frames[`no-${name}`].png));
      results[entry] = row;
      console.log(entry.padEnd(30), `${row.quads} quads, all vs none px>24 ${row.none.px24}`.padEnd(40),
        names.map((name) => `${name} ${row.sets[name].px24}`).join(', '));
      if (session.page.errors?.length) console.log(`   page errors: ${JSON.stringify(session.page.errors.slice(0, 3))}`);
    }
  } finally {
    await session?.close().catch(() => {});
    server.kill();
    writeFileSync(path.join(OUT, `sets-${MODE}-${QUALITY}-${SIZE}.json`), JSON.stringify(results, null, 1));
  }
}

if (command === 'sets') await setsRows();
else await nodeRows();
