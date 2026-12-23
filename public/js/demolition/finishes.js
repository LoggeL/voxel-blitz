import * as T from '../vendor/three.module.js';
import { mulberry32 } from '../../../shared/noise.js';

export const paint = {
  orange: 0xe75a20,
  yellow: 0xffaf21,
  gunmetal: 0x233541,
  oak: 0xb97946,
  teal: 0x166267,
  blue: 0x1d3946,
  red: 0xff3311,
  cream: 0xe1dfd5,
  iron: 0x454947,
  charcoal: 0x202426,
};
export function canvasMap(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  draw(g, w, h);
  const texture = new T.CanvasTexture(c);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function grain(g, w, h, rng, amp) {
  const image = g.getImageData(0, 0, w, h);
  const a = image.data;
  for (let i = 0; i < a.length; i += 4) {
    const n = (rng() + rng() - 0.99) * amp;
    a[i] += n;
    a[i + 1] += n;
    a[i + 2] += n;
  }
  g.putImageData(image, 0, 0);
}

export function lettering(g, word, x, y, size, color, scale = 1) {
  g.save();
  g.translate(x, y);
  g.scale(scale, 1);
  g.fillStyle = color;
  g.font = '900 ' + size + 'px "Arial Black", "Helvetica Neue", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(word, 0, 0);
  g.restore();
}

export function stripes(g, x, y, w, h, tile, color = '#26343b') {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = color;
  for (let i = x - h - tile; i < x + w + h; i += tile) {
    g.beginPath();
    g.moveTo(i, y);
    g.lineTo(i + tile * 0.5, y);
    g.lineTo(i + tile * 0.5 - h, y + h);
    g.lineTo(i - h, y + h);
    g.fill();
  }
  g.restore();
}

const base = {
  wall: '#dddbcd',
  side: '#ccd3ca',
  upper: '#ddd9c9',
  slab: '#9d9a8f',
  post: '#1f686b',
  plank: '#237375',
  plankDark: '#1e686a',
  wood: '#b7602b',
  teal: '#1e565a',
  hazard: '#b6461c',
  brand: '#192e39',
  quay: '#192e39',
  tackle: '#d45425',
  glass: '#6396a9',
  window: '#99bcc0',
  floorGlass: '#648f97',
};
function faceMap(name, kind) {
  const w = name === 'post' ? 160 : 1024;
  const h = ['brand', 'quay', 'tackle', 'plank', 'plankDark', 'wood'].includes(name) ? 144 : 640;
  const rng = mulberry32(123 + name.charCodeAt(1) * 81);
  return canvasMap(w, (h * 9) / 8, (g, W, H) => {
    const fill = (color, x, y, a, b) => {
      g.fillStyle = color;
      g.fillRect(x, y, a, b);
    };
    fill(base[name] || '#e5e3d8', 0, 0, w, h);
    if (kind === 'glass') {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#2b5a74');
      grad.addColorStop(0.63, '#99cbce');
      grad.addColorStop(1, '#426e7e');
      fill(grad, 0, 0, w, h);
      for (let i = 0; i < 8; i++) {
        g.strokeStyle = i % 2 ? '#ffffff19' : '#ffffff09';
        g.lineWidth = i % 2 ? 7 : 70;
        const x = rng() * w;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x - w * 0.46, h);
        g.stroke();
      }
      if (name === 'window') {
        fill('#f7ffffc0', 0, h * 0.56, w, 4);
        for (let i = 0; i < 48; i++) for (let j = 0; j < 4; j++) fill('#fbfff5', 22 * i, h * 0.575 + 9 * j, 6, 6);
      }
      if (name === 'floorGlass') {
        for (let i = 0; i < 44; i++) for (let j = 0; j < 27; j++) fill('#dbf0e099', i * 24, j * 24, 3, 3);
      }
      g.strokeStyle = '#e2ffff';
      g.lineWidth = 7;
      g.strokeRect(0, 0, w, h);
      fill('#b6faf8', 0, h, w, H - h);
      return;
    }
    if (['side', 'wall', 'upper'].includes(name)) {
      fill('#1b6266', 0, 388, w, 250);
      fill('#e77328', 0, 359, w, 14);
      fill('#1a4b54', 0, 611, w, 27);
      for (let x = 0; x < w; x += 256) {
        fill('#2b302f44', x, 0, 2, h);
        fill('#fffee765', x + 2, 0, 2, h);
        for (const y of [26, 324, 415, 578])
          for (const u of [25, 231]) {
            fill('#111c1f56', x + u, y, 5, 5);
            fill('#fffded66', x + u, y + 5, 5, 2);
          }
      }
      fill('#33352e42', 0, 113, w, 2);
      lettering(g, '07', 270, 240, 201, '#1c454a', 0.91);
      fill('#1b464d', 429, 174, 3, 110);
      lettering(g, 'WEST QUAY', 635, 212, 51, '#1b464d', 1.06);
      lettering(g, 'T E R M I N A L    /    B', 609, 269, 23, '#1b464d', 1.12);
      for (let i = 0; i < 3; i++) {
        g.fillStyle = '#f9c451';
        const x = 780 + 42 * i;
        g.beginPath();
        g.moveTo(x, 475);
        g.lineTo(x + 25, 475);
        g.lineTo(x + 43, 502);
        g.lineTo(x + 25, 529);
        g.lineTo(x, 529);
        g.lineTo(x + 18, 502);
        g.fill();
      }
    }
    if (name === 'hazard' || name === 'post') {
      for (const y of [3, 516]) {
        fill('#142e37', 0, y, w, 104);
        fill('#ffb324', 0, y + 14, w, 76);
        stripes(g, 0, y + 14, w, 76, name === 'post' ? 92 : 200);
      }
      for (const y of [130, 494])
        for (const x of [w * 0.12, w * 0.88]) {
          fill('#353d3c', x - 6, y - 5, 13, 12);
          fill('#cac5ae', x - 4, y - 4, 9, 7);
        }
      if (name === 'hazard') {
        lettering(g, 'T  05', w / 2, 273, 138, '#ffecce', 1.4);
        lettering(g, 'S I G N A L    M A S T', w / 2, 386, 45, '#ffecce', 1.4);
      } else {
        lettering(g, 'B', w / 2, 253, 118, '#f3dbb3', 1.1);
        lettering(g, '07', w / 2, 353, 74, '#f3dbb3', 1);
      }
    }
    if (['brand', 'quay', 'tackle'].includes(name)) {
      fill('#ffb532', 20, 17, 13, 110);
      lettering(
        g,
        { brand: 'VOXEL  BLITZ', quay: 'WEST   QUAY    /    07', tackle: 'PIER   SUPPLY' }[name],
        523,
        76,
        name === 'quay' ? 61 : 91,
        '#fff8df',
        1.2
      );
    }
    if (name === 'slab')
      for (let i = 0; i < 5; i++) {
        fill('#28292750', 0, i * 128, w, 2);
        fill('#f5eede66', 0, i * 128 + 2, w, 1);
        fill('#23292a50', 205 * i, 0, 2, h);
      }
    if (kind === 'wood') {
      for (let i = 0; i < 880; i++) {
        const y = rng() * h,
          x = rng() * w;
        fill(rng() < 0.45 ? '#0c090722' : '#ffce760f', x, y, rng() * w * 0.54, rng() * 2);
      }
      for (const x of [23, w - 23])
        for (const y of [20, h - 23]) {
          fill('#222524', x - 3, y - 3, 8, 7);
          fill('#a59777', x - 2, y - 2, 6, 4);
        }
    }
    // Chips, rain streaks, casting marks and soiling at the footing.
    for (let i = 0; i < w * 2; i++) {
      const x = rng() * w;
      fill(rng() < 0.7 ? '#32201308' : '#fff6dd0e', x, 0, rng() * 4, rng() ** 4 * h * 0.8);
      fill(rng() < 0.7 ? '#291d100b' : '#f8eaca08', x, h, rng() * 4, -(rng() ** 4) * h * 0.45);
      fill(rng() < 0.5 ? '#76523955' : '#fdf2d839', x, rng() * h, 1 + rng() ** 3 * 5, rng() * 3);
    }
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#13151752');
    shade.addColorStop(0.1, '#13151703');
    shade.addColorStop(0.8, '#13151700');
    shade.addColorStop(1, '#1d171348');
    fill(shade, 0, 0, w, h);
    fill(kind === 'wood' ? '#dca265' : kind === 'metal' ? '#465056' : '#817c74', 0, h, w, H - h);
    for (let i = 0; i < w * 5; i++) {
      fill(
        rng() < 0.56 ? '#1211114c' : '#f4e3bf59',
        rng() * w,
        h + rng() * (H - h),
        rng() * (kind === 'wood' ? 30 : 5),
        rng() * 4
      );
    }
    grain(g, w, H, rng, kind === 'stone' ? 21 : 13);
  });
}

/** The target for the signal tower, sprayed on the quay: rings of `radius` metres. */
export function paintedMark(radius) {
  const rng = mulberry32(41);
  const map = canvasMap(512, 512, (g, w) => {
    g.clearRect(0, 0, w, w);
    g.translate(w / 2, w / 2);
    for (const [r, line, color] of [
      [0.96, 15, '#ffb32d'],
      [0.6, 11, '#f3ead6'],
      [0.24, 11, '#ffb32d'],
    ]) {
      g.strokeStyle = color;
      g.lineWidth = line;
      g.beginPath();
      g.arc(0, 0, (r * w) / 2, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#f3ead6';
    for (const turn of [0, 1]) {
      g.rotate((turn * Math.PI) / 2);
      g.fillRect(-w * 0.14, -4, w * 0.28, 8);
    }
    // Worn by boots and rubble.
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) {
      g.globalAlpha = rng() * 0.6;
      g.fillRect((rng() - 0.5) * w, (rng() - 0.5) * w, rng() * 7, rng() * 5);
    }
  });
  const material = new T.MeshStandardMaterial({ map, transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new T.Mesh(new T.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2), material);
  mesh.receiveShadow = true;
  return mesh;
}

export function materials() {
  const flat = Object.fromEntries(
    Object.entries(paint).map(([k, color]) => [
      k,
      new T.MeshStandardMaterial({ color, roughness: 0.64, metalness: 0.18 }),
    ])
  );
  const mapped = new Map();
  return {
    flat,
    get(name, kind) {
      const key = name + '/' + kind;
      if (!mapped.has(key)) {
        const glass = kind === 'glass';
        const mat = new T.MeshStandardMaterial({
          map: faceMap(name, kind),
          vertexColors: true,
          roughness: glass ? 0.13 : 0.84,
          metalness: glass ? 0.22 : 0.02,
          transparent: glass,
          opacity: glass ? (name === 'glass' ? 0.53 : 0.35) : 1,
          depthWrite: !glass,
        });
        mapped.set(key, mat);
      }
      return mapped.get(key);
    },
  };
}
