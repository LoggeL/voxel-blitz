// One fixed round of the game's kind of script work: matrices of moving parts, snapshots parsed and applied, a
// few chunks meshed. The round is short, so the page stays alive even on a computer ten times slower than the reference.
const NODES = 10000;
const UNITS = 480; // eight snapshots of a 60-unit wave, the backlog of one slow frame
const CHUNKS = 6;
const CHUNK = 18; // 16 plus one block of neighbours on each side

function multiply(a, b, out) {
  for (let column = 0; column < 16; column += 4) {
    const x = b[column], y = b[column + 1], z = b[column + 2], w = b[column + 3];
    out[column] = a[0] * x + a[4] * y + a[8] * z + a[12] * w;
    out[column + 1] = a[1] * x + a[5] * y + a[9] * z + a[13] * w;
    out[column + 2] = a[2] * x + a[6] * y + a[10] * z + a[14] * w;
    out[column + 3] = a[3] * x + a[7] * y + a[11] * z + a[15] * w;
  }
}

function compose(node) {
  const { position: p, rotation: q, local: m } = node;
  const x2 = q.x + q.x, y2 = q.y + q.y, z2 = q.z + q.z;
  const xx = q.x * x2, xy = q.x * y2, xz = q.x * z2, yy = q.y * y2, yz = q.y * z2, zz = q.z * z2, wx = q.w * x2, wy = q.w * y2, wz = q.w * z2;
  m[0] = 1 - yy - zz; m[1] = xy + wz; m[2] = xz - wy; m[4] = xy - wz; m[5] = 1 - xx - zz; m[6] = yz + wx;
  m[8] = xz + wy; m[9] = yz - wx; m[10] = 1 - xx - yy; m[12] = p.x; m[13] = p.y; m[14] = p.z;
}

export function createWorkload() {
  const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = [];
  for (let i = 0; i < NODES; i++) {
    nodes.push({ parent: i % 14 ? nodes[i - 1 - (i % 3 ? 0 : i % 14 - 1)] : null, position: { x: i % 14, y: i % 5, z: i % 3 },
      rotation: { x: 0, y: 0, z: 0, w: 1 }, local: identity(), world: identity() });
  }
  const instances = new Float32Array(NODES * 16);
  const snapshot = JSON.stringify({ t: 'snap', tick: 123456, players: Array.from({ length: UNITS }, (_, i) => ({ id: `u${i}`, type: 'acolyte',
    x: i * 1.375, y: 12.25, z: 88.125 - i, yaw: 0.4375, pitch: -0.0625, hp: 100 - i, vx: 1.5, vy: 0, vz: -0.25, state: 'walk', weapon: 3, flags: [0, 1, i % 4] })) });
  const units = new Map();
  const blocks = new Uint8Array(CHUNK * CHUNK * CHUNK);
  for (let i = 0; i < blocks.length; i++) blocks[i] = (Math.imul(i, 2654435761) >>> 28) < 7 ? 0 : 1 + i % 5;
  const vertices = new Float32Array(CHUNK ** 3 * 6 * 4 * 4);
  const steps = [1, -1, CHUNK, -CHUNK, CHUNK * CHUNK, -CHUNK * CHUNK];
  let round = 0;

  /** Returns a number that depends on all of it, so no engine can drop the work. */
  return function run() {
    round++;
    for (let i = 0; i < NODES; i++) {
      const node = nodes[i];
      const angle = Math.sin(round * 0.05 + i) * 0.5;
      node.rotation.y = Math.sin(angle); node.rotation.w = Math.cos(angle);
      node.position.y = i % 5 + angle;
      compose(node);
      if (node.parent) multiply(node.parent.world, node.local, node.world);
      else for (let k = 0; k < 16; k++) node.world[k] = node.local[k];
      instances.set(node.world, i * 16);
    }
    const parsed = JSON.parse(snapshot);
    for (const row of parsed.players) {
      const unit = units.get(row.id) || { x: row.x, y: row.y, z: row.z, yaw: 0 };
      unit.x += (row.x - unit.x) * 0.3; unit.y += (row.y - unit.y) * 0.3; unit.z += (row.z - unit.z) * 0.3;
      units.set(row.id, { ...unit, ...row });
    }
    let used = 0;
    for (let chunk = 0; chunk < CHUNKS; chunk++) {
      used = 0;
      for (let y = 1; y < CHUNK - 1; y++) for (let z = 1; z < CHUNK - 1; z++) for (let x = 1; x < CHUNK - 1; x++) {
        const at = x + z * CHUNK + y * CHUNK * CHUNK;
        const block = blocks[at];
        if (!block) continue;
        for (let face = 0; face < 6; face++) {
          if (blocks[at + steps[face]]) continue;
          const side = steps[(face + 2) % 6], up = steps[(face + 4) % 6], out = at + steps[face];
          for (let corner = 0; corner < 4; corner++) {
            const a = blocks[out + (corner & 1 ? side : -side)] ? 1 : 0, b = blocks[out + (corner & 2 ? up : -up)] ? 1 : 0;
            vertices[used++] = x + (corner & 1); vertices[used++] = y + (corner >> 1); vertices[used++] = z + face / 6;
            vertices[used++] = block * 0.1 + (3 - a - b) / 3;
          }
        }
      }
    }
    return instances[(round * 16) % instances.length] + units.size + used + vertices[used >> 1];
  };
}

/**
 * Median ms of one round, and `swing`: how much longer the average slice of about 12 ms took per round than the quickest
 * tenth. A weak processor is slow every time; one that other programs use is slow now and then. `pause` hands the page back between slices; at least
 * `minRounds` rounds however slow.
 */
export async function measureProcessor({ now, pause, ms = 3600, minRounds = 12, signal = null }) {
  const run = createWorkload();
  const started = now();
  const times = [], slices = [];
  let sink = 0;
  while (!signal?.aborted && (now() - started < ms || times.length < minRounds)) {
    const sliceStart = now(), before = times.length;
    do {
      const from = now();
      sink += run();
      times.push(now() - from);
    } while (now() - sliceStart < 12);
    slices.push((now() - sliceStart) / (times.length - before));
    await pause();
  }
  // The first rounds only warm the compiler.
  const settled = times.slice(Math.floor(times.length / 3)).sort((a, b) => a - b);
  const steady = slices.slice(Math.floor(slices.length / 3)).sort((a, b) => a - b);
  const mean = steady.reduce((sum, value) => sum + value, 0) / steady.length, quick = steady[Math.floor(steady.length / 10)];
  return { workMs: settled[Math.floor(settled.length / 2)], swing: quick > 0 ? mean / quick : 1, rounds: times.length, sink };
}
