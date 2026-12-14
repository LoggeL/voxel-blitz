// Exposed, formerly solid surfaces only. A 16x16 chunk reuses one scratch
// mask during its normal rebuild. No decal, extra geometry or dirty pass.
const LIMIT = 4096;
const FAR_CHUNKS_SQ = 12 * 12; // 192 m around view (shader fades out at 32 m)
const chunkKey = (cx, cz) => cx * 65536 + cz;

export class BreakEdges {
  constructor({ sx, sy, sz }) {
    this.sx = sx;
    this.sy = sy;
    this.plane = sx * sz;
    this.cells = new Map();
    this.chunks = new Map();
    this.mask = null;
    this.viewX = null;
    this.viewZ = null;
    this._farKey = -1;
    this._farDistSq = -1;
    this._farDirty = true;
  }

  /** Optional viewer chunk (cx, cz); keeps nearby fracture edges from distant eviction. */
  setView(cx, cz) {
    const nextX = Number.isFinite(cx) ? Math.floor(cx) : null;
    const nextZ = Number.isFinite(cz) ? Math.floor(cz) : null;
    if (nextX === null || nextZ === null) {
      this.viewX = this.viewZ = null;
      this._farKey = -1;
      this._farDistSq = -1;
      this._farDirty = true;
      return;
    }
    if (this.viewX === nextX && this.viewZ === nextZ) return;
    this.viewX = nextX;
    this.viewZ = nextZ;
    this._farKey = -1;
    this._farDistSq = -1;
    this._farDirty = true;
  }

  _chunkDistSq(cx, cz) {
    const dx = cx - this.viewX;
    const dz = cz - this.viewZ;
    return dx * dx + dz * dz;
  }

  _findFarthestChunk() {
    let bestKey = -1;
    let bestDist = -1;
    for (const [key, set] of this.chunks) {
      const first = set.values().next().value;
      if (!first) continue;
      const d = this._chunkDistSq(first.x >> 4, first.z >> 4);
      if (d > bestDist) {
        bestDist = d;
        bestKey = key;
      }
    }
    this._farKey = bestKey;
    this._farDistSq = bestDist;
    this._farDirty = false;
  }

  _forget(cell) {
    this.cells.delete(cell.id);
    const set = this.chunks.get(cell.chunk);
    set.delete(cell);
    if (!set.size) {
      this.chunks.delete(cell.chunk);
      if (cell.chunk === this._farKey) {
        this._farKey = -1;
        this._farDistSq = -1;
        this._farDirty = true;
      }
    }
  }

  change(x, y, z, from, before, to, shape) {
    const id = x + z * this.sx + y * this.plane;
    const previous = this.cells.get(id);
    if (previous) this._forget(previous);
    // Air-to-solid placements, full-block repairs, and same-or-fuller shape restores are clean.
    if (!from) return;
    if (to) {
      if (!shape) return;
      if (before && !(before.res === shape.res ? shape.count < before.count : shape.fill < before.fill)) return;
    }
    const cx = x >> 4, cz = z >> 4;
    const chunk = chunkKey(cx, cz);
    const hasView = this.viewX !== null;
    const distSq = hasView ? this._chunkDistSq(cx, cz) : 0;
    if (this.cells.size >= LIMIT) {
      if (!hasView) {
        this._forget(this.cells.values().next().value);
      } else {
        if (distSq > FAR_CHUNKS_SQ) return;
        if (this._farDirty || !this.chunks.has(this._farKey)) this._findFarthestChunk();
        if (distSq > this._farDistSq) return;
        const farSet = this.chunks.get(this._farKey);
        if (farSet) this._forget(farSet.values().next().value);
        else this._forget(this.cells.values().next().value);
      }
    }
    const intactFill = previous ? previous.intactFill : (before ? (before.fill ?? 1) : 1);
    const cell = { id, chunk, x, y, z, intactFill };
    this.cells.set(id, cell);
    let set = this.chunks.get(chunk);
    if (!set) this.chunks.set(chunk, set = new Set());
    set.add(cell);
    if (hasView && !this._farDirty && distSq > this._farDistSq) {
      this._farKey = chunk;
      this._farDistSq = distSq;
    }
  }

  begin(cx, cz, getBlock, shapeAt) {
    if (!this.cells.size) return null;
    let mask = null;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const set = this.chunks.get(chunkKey(cx + dx, cz + dz));
      if (!set) continue;
      for (const { x, y, z, intactFill } of set) {
        const u = x - cx * 16, v = z - cz * 16;
        if (u < -1 || u > 16 || v < -1 || v > 16) continue;
        mask ??= (this.mask ??= new Uint8Array(this.sy * 256)).fill(0);
        const i = u + (v + y * 16) * 16;
        // The active view may be a replay before the break, or restored rubble.
        if (getBlock(x, y, z)) {
          if ((u >>> 0) < 16 && (v >>> 0) < 16) {
            const cur = shapeAt?.(x, y, z);
            if (cur && !(cur.fill >= intactFill)) mask[i] |= 64;
          }
          continue;
        }
        // Bit f is set on a neighbour if its face f opens into this gap.
        if ((v >>> 0) < 16) {
          if (u > 0) mask[i - 1] |= 1;
          if (u < 15) mask[i + 1] |= 2;
        }
        if ((u >>> 0) < 16) {
          if (v > 0) mask[i - 16] |= 16;
          if (v < 15) mask[i + 16] |= 32;
          if ((v >>> 0) < 16) {
            if (y > 0) mask[i - 256] |= 4;
            if (y < this.sy - 1) mask[i + 256] |= 8;
          }
        }
      }
    }
    return mask;
  }

  clear() {
    this.cells.clear();
    this.chunks.clear();
    this.mask = null;
    this.viewX = this.viewZ = null;
    this._farKey = -1;
    this._farDistSq = -1;
    this._farDirty = true;
  }
}

// terrainAux.z carries the spill tile only when w has spill bits. Otherwise
// 1..15 names torn UV edges and bit 4 is a face cut through solid matter.
// Calculate the finish on the actual terrain pixels, including at a seam.
export const BREAK_EDGES = /* glsl */ `
#ifdef TERRAIN_PITCH
if ( vTerrainAux.w < 0.001 && vTerrainAux.z > 0.001 && vTerrainAux.z < 0.125 ) {
  float bits = floor( vTerrainAux.z * 255.0 + 0.5 );
  float inside = step( 16.0, bits );
  vec2 st = vTerrainUv.xy;
  vec2 dist = vec2( 2.0 );
  if ( mod( bits, 2.0 ) >= 1.0 ) dist.x = st.x;
  if ( mod( floor( bits / 2.0 ), 2.0 ) >= 1.0 ) dist.x = min( dist.x, 1.0 - st.x );
  if ( mod( floor( bits / 4.0 ), 2.0 ) >= 1.0 ) dist.y = st.y;
  if ( mod( floor( bits / 8.0 ), 2.0 ) >= 1.0 ) dist.y = min( dist.y, 1.0 - st.y );
  float edge = min( dist.x, dist.y );
  float along = dist.x < dist.y ? st.y : st.x;
  vec3 p = fract( floor( vVoxelWorld * 16.0 + vVoxelNormal * 0.05 ) * vec3( 0.1031, 0.1030, 0.0973 ) );
  p += dot( p, p.yzx + 33.33 );
  float grain = fract( ( p.x + p.y ) * p.z );
  float depth = length( vViewPosition );
  float phase = dot( floor( vVoxelWorld - vVoxelNormal * 0.05 ), vec3( 0.321, 0.813, 0.453 ) );
  float fleck = fract( phase + floor( along * 5.0 ) * 0.618 );
  float band = edge - grain * grain * ( 0.048 + fleck * 0.105 );
  float rim = ( 1.0 - smoothstep( -0.035, 0.055, band ) ) * ( 0.4 + 0.6 * fleck );
  float mark = 1.0 - smoothstep( 0.007, 0.144, band );
  float fade = 1.0 - smoothstep( 14.0, 32.0, depth );
  // Fine fissures start at the chipped lip and taper onto the intact face.
  float bandId = along * ( 1.22 + 1.55 * fract( phase * 7.59 ) ) + phase;
  float seed = fract( floor( bandId ) * 0.418 + phase * 4.77 );
  float jog = floor( edge * 30.0 ) * ( seed - 0.5 ) * 0.17 + grain * 0.049;
  float seam = abs( fract( bandId + jog ) - 0.5 );
  float split = ( 1.0 - smoothstep( 0.006, 0.037, seam ) ) * ( 1.0 - smoothstep( 0.03, 0.11 + 0.20 * seed, edge ) );
  split *= ( 1.0 - smoothstep( 8.0, 15.0, depth ) ) * ( 0.58 + 0.42 * seed );
  vec3 base = diffuseColor.rgb;
  float luma = dot( base, vec3( 0.25, 0.65, 0.1 ) );
  vec3 raw = mix( base, luma * vec3( 1.16, 1.05, 0.92 ), 0.54 );
  raw *= 0.72 + grain * 0.48;
  vec3 broken = mix( base, raw, inside ) * ( 1.0 - mark * 0.34 );
  broken = mix( broken, raw * 1.65 + vec3( 0.021, 0.017, 0.014 ), rim );
  broken *= 1.0 - split * 0.85;
  diffuseColor.rgb = mix( base, broken, fade );
}
#endif
`;
