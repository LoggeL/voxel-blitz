// The road crew. Shells and tanks leave the lanes full of holes, and the big machines stop at every one of them. When a push
// is called whose lane is badly torn up (or whose bridge is down), MASONS (units/behaviors/mason.js) come ahead of it and
// level the ground; the soldiers are told, and can stop them. At most one crew a wave.
//
//   survey(side)      how much there is to do on a lane of the front line: { cells, bridge }
//   called(push, at)  Director._startPush
//
// fx: ['banner', ...] rows only (setpieces/index.js).
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';

export const ROADCREW = Object.freeze({
  /** The first wave with a crew. */
  fromWave: 3,
  /** Cells on a lane that call for one, and how many cells each further MASON stands for. */
  least: 45, perMason: 110, most: 3,
  /** Metres between two looks along the lane (masonry.js sees 18 m ahead), and how close to the post the work ends. */
  stepM: 16, clearOfPost: 18,
  /** They set out this long before the push, and try this often to find room at the entry. */
  leadMs: 1500, retryMs: 1500, tries: 8,
});
const C = ROADCREW;
const WORDS = Object.freeze({ north: 'NORTH', center: 'EAST', south: 'SOUTH' });

export function createRoadcrew(policy) {
  let wave = -1, crew = null;

  /** What is broken on the lane that starts at `side`. A bridge that is down counts whatever its size. */
  function survey(side) {
    const line = policy.lines.frontLine()?.def, masonry = policy.units.api.masonry;
    const points = line?.lanes?.find(lane => lane.id === side)?.points, found = { cells: 0, bridge: false }, bridges = new Set();
    if (!(points?.length > 1)) return found;
    let next = 0, run = 0;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], length = Math.hypot(bx - ax, bz - az);
      for (; next < run + length; next += C.stepM) {
        const k = (next - run) / length, x = ax + (bx - ax) * k, z = az + (bz - az) * k;
        if (Math.hypot(x - line.post.x, z - line.post.z) < C.clearOfPost) return found;
        const job = masonry.findJob({ x, z, y: policy.units.api.groundY(x, z) });
        if (!job || bridges.has(job.id)) continue;
        if (job.kind === 'bridge') { bridges.add(job.id); found.bridge = true; }
        found.cells += job.cells.length;
      }
      run += length;
    }
    return found;
  }

  function banner(side, n, bridge) {
    const rect = policy.lines.frontLine()?.def.spawns?.find(r => r.side === side);
    policy.fx.push(['banner', `roadcrew:${policy.waves.wave}`, 'ROAD CREW', `${n === 1 ? 'A MASON REPAIRS' : 'MASONS REPAIR'} THE ${WORDS[side] ?? 'NEXT'} ${bridge ? 'BRIDGE' : 'LANE'} FOR THE HEAVIES · STOP ${n === 1 ? 'IT' : 'THEM'}`,
      'warn', 4600, rect ? rect.x + (rect.w ?? 20) / 2 : null, rect ? rect.z + (rect.d ?? 20) / 2 : null, 0, 3]);
  }

  return {
    survey,
    /** The crew that is due: { side, left, at }, or null. */
    get crew() { return crew; },
    reset() { wave = -1; crew = null; },
    called(push, at) {
      const n = policy.waves.wave;
      if (n < C.fromWave || n === wave) return;
      let best = null;
      for (const side of new Set(push.sides)) {
        if (policy.outposts?.sideOpen(policy.lines.front, side) === false) continue;
        const found = survey(side), score = found.cells + (found.bridge ? 1000 : 0);
        if ((found.bridge || found.cells >= C.least) && score > (best?.score ?? 0)) best = { side, score, ...found };
      }
      if (!best) return;
      wave = n;
      crew = { side: best.side, bridge: best.bridge, left: Math.min(C.most, 1 + Math.floor(best.cells / C.perMason)), line: policy.lines.front, at: at - C.leadMs, tries: 0, told: false };
    },
    tick() {
      if (!crew || policy.now < crew.at) return;
      const line = policy.lines.frontLine()?.def, rect = line?.spawns?.find(r => r.side === crew.side);
      if (policy.waves.phase !== 'assault' || policy.waves.wave !== wave || policy.lines.front !== crew.line || !rect || crew.tries++ >= C.tries) { crew = null; return; }
      const wanted = crew.left;
      while (crew.left > 0 && policy.units.mobileCount < INVASION_RULES.maxAlive && policy.waves.spawnOne('mason', line, rect, { side: crew.side, safe: true })) crew.left--;
      if (!crew.told && crew.left < wanted) { crew.told = true; banner(crew.side, wanted, crew.bridge); }
      if (crew.left > 0) crew.at = policy.now + C.retryMs; else crew = null;
    },
  };
}
