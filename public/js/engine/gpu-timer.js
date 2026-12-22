/**
 * GPU time of the drawn frame, where the browser offers it (EXT_disjoint_timer_query_webgl2: Chrome and Edge on
 * desktop; Firefox and Safari keep it back). One frame in SAMPLE_EVERY is timed, results arrive a few frames later.
 * `ms` is the median of the last samples, or null while nothing is known.
 */
const SAMPLE_EVERY = 12;
const KEEP = 9;
const MAX_PENDING = 3;

export class GpuTimer {
  constructor(gl) {
    this.gl = gl || null;
    try { this.ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2') || null; } catch { this.ext = null; }
    this.free = [];
    this.pending = [];
    this.open = null;
    this.reset();
  }

  get supported() { return !!this.ext; }

  reset() {
    this.samples = [];
    this.frame = 0;
    this.ms = null;
  }

  /** Call right before and after the frame's draw calls. */
  begin() {
    if (!this.ext || ++this.frame % SAMPLE_EVERY) return;
    const { gl, ext } = this;
    this._collect();
    // Only one time query can run at once: a benchmark that has its own open keeps it.
    if (this.pending.length >= MAX_PENDING || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return;
    this.open = this.free.pop() || gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, this.open);
  }

  end() {
    if (!this.open) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.open);
    this.open = null;
  }

  _collect() {
    const { gl, ext, samples } = this;
    // Reading the disjoint flag also clears it; it spoils whatever was running (sleep, clock change).
    const disjoint = this.pending.length > 0 && gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (this.pending.length && gl.getQueryParameter(this.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.pending.shift();
      const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      this.free.push(query);
      if (disjoint || !(ms > 0)) continue;
      samples.push(ms);
      if (samples.length > KEEP) samples.shift();
      if (samples.length >= 3) this.ms = [...samples].sort((a, b) => a - b)[samples.length >> 1];
    }
  }

  dispose() {
    this.end();
    for (const query of [...this.free, ...this.pending]) this.gl.deleteQuery(query);
    this.free = []; this.pending = [];
    this.ext = null;
    this.reset();
  }
}
