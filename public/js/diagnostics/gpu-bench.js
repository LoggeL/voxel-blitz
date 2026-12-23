// A short real load for the graphics card, off screen: many see-through layers at the player's resolution, a million
// small triangles, a thousand draws. Three unit costs come out; verdict.js turns them into ms per wave picture.
//
// Every step starts with the smallest amount and doubles until it takes a few ms, so a weak card never hangs.

const TARGET_MS = 9; // long enough to measure, short enough to stay fluent
const MAX_PIXELS = 4e6; // more only costs memory; the cost per pixel stays the same
const GRID = 128; // the triangle patch: GRID * GRID * 2 = 32768 triangles

const FILL_VS = `#version 300 es
out vec2 uv; flat out float layer;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; layer = float(gl_InstanceID); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
// Two texture reads and some arithmetic per layer: about one lit, textured particle or surface.
const FILL_FS = `#version 300 es
precision highp float;
in vec2 uv; flat in float layer; uniform sampler2D noise; out vec4 color;
void main() {
  vec2 p = uv * 3.0 + layer * 0.137;
  vec4 a = texture(noise, p), b = texture(noise, p * 2.7 + a.xy * 0.2);
  float light = pow(max(dot(normalize(a.xyz - 0.5), vec3(0.3, 0.8, 0.5)), 0.0), 4.0);
  color = vec4(mix(a.rgb, b.rgb, 0.5) * (0.4 + light) + exp(-b.a * 2.0) * 0.1, 0.08);
}`;
const MESH_VS = `#version 300 es
in vec2 cell; uniform mat4 view; out vec3 normal;
void main() {
  float i = float(gl_InstanceID);
  float h = sin(cell.x * 41.0 + i) * cos(cell.y * 37.0 - i) * 0.1;
  normal = normalize(vec3(cos(cell.x * 41.0 + i), 1.0, sin(cell.y * 37.0 - i)));
  vec3 p = vec3(cell.x - 0.5 + fract(i * 0.37) - 0.5, h, cell.y - 0.5 + fract(i * 0.61) - 0.5);
  gl_Position = view * vec4(p, 1.0);
}`;
const MESH_FS = `#version 300 es
precision mediump float;
in vec3 normal; out vec4 color;
void main() { color = vec4(vec3(0.5) + normalize(normal) * 0.5, 1.0); }`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(p, shader); gl.deleteShader(shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('benchmark shader did not link');
  return p;
}

/** The same kind of context the game asks for, on a canvas nobody sees. Null when the browser has no WebGL 2. */
export function createBenchContext() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    return canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  } catch { return null; }
}

export function releaseBenchContext(gl) {
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

export async function measureGraphics(gl, { width, height, now, pause, signal }) {
  const shrink = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
  const w = Math.max(64, Math.round(width * shrink)), h = Math.max(64, Math.round(height * shrink));
  const float = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');

  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texStorage2D(gl.TEXTURE_2D, 1, float ? gl.RGBA16F : gl.RGBA8, w, h);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.viewport(0, 0, w, h);

  const noise = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, noise);
  const texels = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < texels.length; i++) texels[i] = Math.imul(i + 1, 2654435761) >>> 24;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels);
  gl.generateMipmap(gl.TEXTURE_2D);

  const vertices = new Float32Array((GRID + 1) ** 2 * 2);
  const indices = new Uint16Array(GRID * GRID * 6);
  for (let y = 0, v = 0; y <= GRID; y++) for (let x = 0; x <= GRID; x++) { vertices[v++] = x / GRID; vertices[v++] = y / GRID; }
  for (let y = 0, i = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    const a = y * (GRID + 1) + x, b = a + GRID + 1;
    indices[i++] = a; indices[i++] = b; indices[i++] = a + 1; indices[i++] = a + 1; indices[i++] = b; indices[i++] = b + 1;
  }
  const mesh = gl.createVertexArray(), empty = gl.createVertexArray();
  const fill = program(gl, FILL_VS, FILL_FS), patch = program(gl, MESH_VS, MESH_FS);
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  const cell = gl.getAttribLocation(patch, 'cell');
  gl.enableVertexAttribArray(cell);
  gl.vertexAttribPointer(cell, 2, gl.FLOAT, false, 0, 0);
  const viewAt = gl.getUniformLocation(patch, 'view');
  const view = new Float32Array([1.1, 0, 0, 0, 0, 0.4, 0.3, 0.3, 0, 1.4, -0.3, -0.3, 0, 0, 0.4, 1.4]);

  const layers = (count) => {
    gl.useProgram(fill); gl.bindVertexArray(empty);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, count);
  };
  const meshes = () => {
    gl.useProgram(patch); gl.bindVertexArray(mesh);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  };
  const triangles = (count) => {
    meshes();
    gl.uniformMatrix4fv(viewAt, false, view);
    gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, count);
  };
  const draws = (count) => {
    meshes();
    for (let i = 0; i < count * 50; i++) {
      view[12] = (i % 50) / 25 - 1;
      gl.uniformMatrix4fv(viewAt, false, view);
      gl.drawElements(gl.TRIANGLES, 72, gl.UNSIGNED_SHORT, (i * 144) % (indices.length * 2 - 144));
    }
    view[12] = 0;
  };

  const pixel = float ? new Float32Array(4) : new Uint8Array(4);
  const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, pixel);
  /** Script and card together, until the picture is done. The draws need it: most of their cost is the driver. */
  const synced = (work, count) => {
    wait();
    const from = now();
    work(count); wait();
    return now() - from;
  };
  const queried = async (work, count) => {
    const query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    work(count);
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    gl.flush();
    const from = now();
    while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (now() - from > 3000 || signal?.aborted) { gl.deleteQuery(query); return null; }
      await pause();
    }
    const ok = !gl.getParameter(timer.GPU_DISJOINT_EXT);
    const nanos = gl.getQueryParameter(query, gl.QUERY_RESULT);
    gl.deleteQuery(query);
    return ok && nanos > 0 ? nanos / 1e6 : null;
  };
  let method = timer ? 'timer' : 'sync';
  const once = async (work, count, sync) => {
    if (!sync && method === 'timer') {
      const value = await queried(work, count);
      if (value !== null) return value;
      method = 'sync';
    }
    return synced(work, count);
  };

  let swing = 1;
  /** ms per unit of `work`: double the amount until it is measurable, then the middle of several runs. */
  const cost = async (work, { max, ms, sync = false }) => {
    const until = now() + ms;
    let count = 1, value = 0;
    const samples = [];
    while (!signal?.aborted) {
      value = await once(work, count, sync);
      if (value < TARGET_MS && count < max) { count = Math.min(max, count * 2); samples.length = 0; } else samples.push(value / count);
      await pause();
      if ((samples.length >= 3 && now() > until) || (samples.length && now() > until + 1500) || now() > until + 4000) break;
    }
    if (!samples.length) samples.push(value / count);
    // The later runs count: cards raise their clock only after some work.
    const late = samples.slice(Math.floor(samples.length / 2)).sort((a, b) => a - b);
    const middle = late[Math.floor(late.length / 2)], quick = late[Math.floor(late.length / 10)];
    // The same step again and again: a card nobody else uses needs the same time for it.
    if (late.length >= 5 && quick > 0) swing = Math.max(swing, late.reduce((sum, value) => sum + value, 0) / late.length / quick);
    return middle;
  };

  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('benchmark target incomplete');
  gl.clearColor(0, 0, 0, 1);
  synced(layers, 1); synced(triangles, 1); // compile and upload before anything counts
  await pause();
  const layerMs = await cost(layers, { max: 512, ms: 2600 });
  const patchMs = await cost(triangles, { max: 256, ms: 1700 });
  const drawMs = await cost(draws, { max: 128, ms: 1200, sync: true });
  if (signal?.aborted) return null;
  if (gl.isContextLost()) throw new Error('graphics context lost');
  return { fillMs: layerMs / (w * h / 1e6), triMs: patchMs / (GRID * GRID * 2 / 1e6), drawMs: drawMs * 20, swing, method, width: w, height: h };
}
