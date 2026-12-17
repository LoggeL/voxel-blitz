import * as T from '../vendor/three.module.js';
import { mulberry32 } from '../../../shared/noise.js';
import { installSky } from '../engine/sky.js';
import { canvasMap, grain, stripes, lettering } from './finishes.js';

function dockTexture() {
  const rand = mulberry32(703);
  return canvasMap(3072, 2560, (g, w, h) => {
    const fill = (color, x, y, a, b) => {
      g.fillStyle = color;
      g.fillRect(x, y, a, b);
    };
    fill('#8a8781', 0, 0, w, h);
    for (let i = 0; i < 8000; i++) {
      const x = rand() * w,
        y = rand() * h,
        r = rand() * 67;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, rand() < 0.48 ? '#171a1a1b' : '#f3d9b21c');
      grad.addColorStop(1, '#59453800');
      fill(grad, x - r, y - r, r * 2, r * 2);
    }
    const yellow = '#ecb443',
      white = '#e1ddc6';
    for (const z of [-17, 10, 16]) {
      const y = 1280 + 64 * z;
      fill(yellow, 0, y, w, 8);
      fill(yellow, 0, y + 14, w, 3);
      if (z === 10) for (let x = 0; x < w; x += 155) fill(white, x, y + 190, 80, 5);
    }
    for (let x = 160; x < w; x += 400) {
      fill(white, x, 1980, 6, 320);
      fill(yellow, x, 224, 6, 290);
      fill(yellow, x, 507, 72, 6);
    }
    for (const x of [894, 1015, 1840, 2120, 2430]) fill(yellow, x, 1430, 6, 354);
    for (const x of [859, 1793, 2300]) fill(yellow, x, 1778, 263, 7);
    lettering(g, '07', 1330, 1700, 164, '#d7cdb0', 1.25);
    for (const z of [0, h - 40]) {
      fill(yellow, 0, z, w, 40);
      stripes(g, 0, z, w, 40, 82);
    }
    for (const x of [12, w - 28]) fill(yellow, x, 0, 14, h);
    for (let i = 0; i < 10; i++) {
      const y = 2075 + rand() * 141;
      for (let j = 0; j < 20; j++) fill('#23242406', rand() * w * 0.45, y + rand() * 8, w * rand() * 0.57, 6);
    }
    for (let i = 0; i < 100000; i++) {
      fill(rand() > 0.44 ? '#3c30243d' : '#d4c7a234', rand() * w, rand() * h, rand() ** 3 * 8, rand() * 3);
    }
    for (let i = 0; i <= w; i += 256) {
      fill('#28292594', i, 0, 2, h);
      fill('#dfddbb73', i + 2, 0, 1, h);
      fill('#21242085', 0, i, w, 2);
      fill('#ebddbf6d', 0, i + 2, w, 1);
      for (let j = 0; j < 10; j++) fill('#392f1c12', i, j * 256, 256, 256);
      for (let j = 0; j < 14; j++) {
        g.beginPath();
        let px = i,
          py = rand() * h;
        g.moveTo(px, py);
        for (let k = 0; k < 12; k++) {
          px += rand() * 14 - 3;
          py += rand() * 21 - 7;
          g.lineTo(px, py);
        }
        g.strokeStyle = '#28211d49';
        g.lineWidth = 0.85;
        g.stroke();
      }
    }
    grain(g, w, h, rand, 48);
  });
}

// Backdrop, including thousands of window reveals and crane lattice members,
// is one instanced draw. No static duplicates of moving structural pieces.
export function harbour(scene, compact) {
  const fog = '#e6d9c8',
    sun = [-31, 34, 19];
  scene.fog = new T.FogExp2(fog, 0.0082);
  const sky = installSky(scene, {
    skyTop: '#144c88',
    skyHorizon: '#ffefd5',
    fog,
    skyMid: '#91b9da',
    skyMidAt: 0.32,
    sunDir: sun,
    clouds: { count: 0 },
    cloudLayer: { cover: 0.72, lit: '#fff6e3', shade: '#99a5bc' },
    cirrus: 0.6,
    sunGlow: 0.25,
    horizonGlow: '#f9ba84',
    horizonGlowStrength: 0.09,
  });
  const light = new T.DirectionalLight(0xffe6c6, 3.15);
  light.position.set(...sun);
  light.castShadow = true;
  const span = compact ? 20 : 22;
  Object.assign(light.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 90 });
  light.shadow.mapSize.setScalar(compact ? 1024 : 2048);
  light.shadow.normalBias = 0.021;
  light.shadow.bias = -0.00015;
  scene.add(light, new T.HemisphereLight(0xd8ebff, 0xd3b69f, 1.52));
  const deck = new T.Mesh(
    new T.PlaneGeometry(48, 40),
    new T.MeshStandardMaterial({ map: dockTexture(), roughness: 0.88 })
  );
  deck.rotation.x = -Math.PI * 0.5;
  deck.receiveShadow = true;
  scene.add(deck);
  const rng = mulberry32(8781);
  const blocks = [],
    vec = (...a) => new T.Vector3(...a);
  const cube = (x, y, z, w, h, d, c, rot) => blocks.push([vec(x, y, z), vec(w, h, d), c, rot]);
  function bar(a, b, width, c) {
    const mid = vec(...a).lerp(vec(...b), 0.5),
      dir = vec(...b).sub(vec(...a));
    const q = new T.Quaternion().setFromUnitVectors(vec(0, 1, 0), dir.clone().normalize());
    cube(mid.x, mid.y, mid.z, width, dir.length(), width, c, q);
  }
  const orange = 0xc94e25,
    ivory = 0xeedfbf,
    dark = 0x20323e,
    yellow = 0xf6af23;
  const pick = a => a[Math.floor(rng() * a.length)];
  cube(0, -0.8, 0, 47.99, 1.56, 39.99, 0x776a58);
  for (const z of [-19.76, 19.76])
    for (let x = -22; x < 23; x += 4) {
      cube(x, 0.056, z, 0.62, 0.112, 0.44, dark);
      for (const dx of [-0.14, 0.14]) {
        cube(x + dx, 0.225, z, 0.16, 0.34, 0.2, yellow);
        cube(x + dx, 0.416, z, 0.225, 0.07, 0.245, dark);
      }
    }
  for (const x of [-23.8, 23.8])
    for (let z = -19; z < 20; z += 2) cube(x, 0.125, z, 0.28, 0.25, 1.98, z % 4 === 1 ? ivory : dark);
  // Warehouses and towers, separated by the shipping channel.
  for (let bank = 0; bank < 4; bank++) {
    const alongX = bank < 2,
      sign = bank % 2 ? 1 : -1;
    const edge = (x, y, z, w, h, d, c) => (alongX ? cube(x, y, z * sign, w, h, d, c) : cube(z * sign, y, x, d, h, w, c));
    edge(0, -0.86, 123, 246, 2, 100, 0x625e55);
    for (let i = -9; i <= 9; i++) {
      const x = i * 12,
        z = 87 + rng() * 28,
        w = 6 + rng() * 5,
        h = 6 + Math.pow(rng(), 1.7) * 44;
      const c = pick([0x3e5164, 0x445667, 0xae7e63, 0x555f69, 0xb6ac93, 0x47535a]);
      edge(x, h / 2, z, w, h, 10, c);
      edge(x, h + 0.18, z, w + 0.19, 0.44, 10.3, 0x49555b);
      edge(x - 1, h + 0.81, z, w * 0.5, 1.33, 6, 0x425159);
      for (let y = 2; y < h - 1; y += 2) {
        edge(x, y, z - 5.06, w - 0.9, 1.05, 0.16, 0x183953);
        if (rng() < 0.45) edge(x + w * 0.24, y, z - 5.16, 1.59, 0.77, 0.08, 0xa69c82);
      }
      for (let dx = 1.5; dx < w; dx += 2.25) edge(x + dx - w / 2, h / 2, z - 5.21, 0.23, h, 0.19, c);
      if (i % 3 === 0) {
        edge(x, 3, 78, 11, 6, 8, 0x9f907c);
        edge(x, 5.4, 73.85, 10, 0.5, 0.5, 0x353c3e);
      }
    }
  }
  // Twin cable fans over the mouth of the harbour.
  cube(0, 4.7, -53, 181, 0.83, 4.5, 0x74818a);
  cube(0, 5.2, -50.75, 181, 0.27, 0.15, ivory);
  for (const x of [-30, 30]) {
    for (const s of [-1, 1]) {
      bar([x + s * 2, -1, -52], [x, 25, -52], 0.84, 0xe5ded2);
      for (let j = 1; j <= 12; j++) bar([x, 25 - j * 0.56, -52], [x + s * (j * 2.15 + 1), 5, -52], 0.09, ivory);
    }
    cube(x, 1, -52, 5, 4, 5, 0x47505a);
  }
  for (const [x, z, s] of [
    [-41, -26, 1],
    [39, -36, -1],
    [48, 19, -1],
    [-42, 33, 1],
    [18, 57, -1],
  ]) {
    cube(x, 0.02, z, 14, 0.85, 19, 0x565960);
    for (const dz of [-2.2, 2.2])
      for (const dx of [-3, 3]) {
        bar([x + dx, 0.44, z + dz], [x + dx * 0.44, 8, z + dz * 0.6], 0.77, orange);
      }
    cube(x, 8.35, z, 6, 0.83, 4.55, orange);
    cube(x - s * 2, 9.5, z, 4.2, 1.8, 3.77, 0x91452c);
    cube(x + s * 2, 9.8, z, 1.9, 1.7, 2.4, ivory);
    cube(x + s * 2.1, 10.12, z, 1.91, 0.73, 2.56, dark);
    for (const side of [-0.62, 0.62]) {
      bar([x, 9, z + side], [x - s * 2.7, 20, z + side], 0.44, orange);
      bar([x - s * 2.7, 20, z + side], [x + s * 13.8, 16.3, z + side], 0.075, dark);
      bar([x - s * 2.7, 20, z + side], [x - s * 4, 10, z + side], 0.085, dark);
      for (const h of [0, 1.17]) bar([x, 9 + h, z + side], [x + s * 14, 15.2 + h, z + side], 0.21, orange);
      for (let j = 0; j < 14; j++)
        bar(
          [x + s * j, 9 + 0.44 * j + (j % 2) * 1.17, z + side],
          [x + s * (j + 1), 9 + 0.44 * (j + 1) + (1 - (j % 2)) * 1.17, z + side],
          0.12,
          orange
        );
    }
    bar([x + s * 14, 15.2, z], [x + s * 14, 6, z], 0.05, dark);
    cube(x + s * 14, 6, z, 0.6, 0.7, 0.5, yellow);
  }
  // A loaded container ship and stacked freight at the far berths.
  for (const [x, z] of [
    [-3, -36],
    [15, 34],
  ]) {
    cube(x, -0.25, z, 27, 2.1, 6, 0x25333b);
    cube(x, -0.81, z + 0.01, 27.1, 0.55, 6.06, 0x963c2b);
    cube(x - 10.7, 2.42, z, 4.1, 3.3, 5.4, ivory);
    cube(x - 10.7, 3.76, z, 4.29, 0.62, 5.65, 0x263e48);
    cube(x - 11.2, 4.97, z, 0.33, 2.42, 0.33, dark);
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < (i % 3 === 0 ? 2 : 1); j++) {
        const c = pick([0x236474, 0xb54029, 0xb88729, 0x365466, 0x9f4533]);
        cube(x - 6 + i * 4, 0.81 + j * 1.59 + 0.79, z, 3.93, 1.54, 4.16, c);
        for (let t = 0; t < 10; t++) cube(x - 7.7 + i * 4 + t * 0.38, 1.6 + j * 1.59, z, 0.098, 1.4, 4.31, c);
      }
  }
  const env = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), blocks.length);
  const m = new T.Matrix4(),
    color = new T.Color(),
    q = new T.Quaternion();
  blocks.forEach(([pos, size, c, rot], i) => {
    env.setMatrixAt(i, m.compose(pos, rot || q, size));
    env.setColorAt(i, color.setHex(c));
  });
  scene.add(env);
  const sea = new T.Mesh(
    new T.PlaneGeometry(520, 520),
    new T.ShaderMaterial({
      uniforms: { t: { value: 0 } },
      vertexShader: `
    varying vec3 p;
    void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: `
    varying vec3 p; uniform float t;
    void main(){
      vec2 uv=p.xz;
      float a=sin(dot(uv,vec2(.34,3.5))+t*1.7+sin(uv.x*1.4-t*.6));
      float b=sin(dot(uv,vec2(1.34,8.5))-t*1.25+3.*sin(uv.x*.8));
      float c=sin(uv.y*15.+t*1.6+uv.x*.71+sin(uv.y*4.9+uv.x*2.));
      vec3 n=normalize(vec3(a*.067+b*.04,1.,b*.07+c*.068));
      vec3 v=normalize(cameraPosition-p);
      float fresnel=pow(1.-max(0.,dot(n,v)),4.);
      vec3 col=mix(vec3(.016,.131,.171),vec3(.39,.55,.69),fresnel*.9);
      float band=step(2.45,a+b+c);
      col+=band*vec3(.38,.47,.47);
      gl_FragColor=vec4(mix(col,vec3(.76,.7,.57),smoothstep(42.,135.,length(p.xz))),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -1.05;
  scene.add(sea);
  return dt => {
    sky(dt);
    sea.material.uniforms.t.value += dt;
  };
}
