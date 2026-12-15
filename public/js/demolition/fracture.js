// Convex fracture in the face's own XY plane. The same polygon drives the
// front, broken sides, UVs and Rapier hull. A split panel keeps its UV origin.
import { mulberry32 } from '../../../shared/noise.js';

export function rectangle(w, h) {
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ];
}

export function area(poly) {
  let sum = 0,
    prev = poly.at(-1);
  for (const p of poly) {
    sum += prev[0] * p[1] - prev[1] * p[0];
    prev = p;
  }
  return sum * 0.5;
}

export function middle(poly) {
  let x = 0,
    y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [x / poly.length, y / poly.length];
}

// Sutherland-Hodgman clip to the half-plane nearer site a than b.
function clip(poly, a, b, squash) {
  const dx = (b[0] - a[0]) * squash,
    dy = b[1] - a[1];
  const c = (dx * (b[0] + a[0]) + dy * (b[1] + a[1])) * 0.5;
  let p = poly.at(-1),
    u = p[0] * dx + p[1] * dy - c;
  const out = [];
  for (const q of poly) {
    const v = q[0] * dx + q[1] * dy - c;
    if (u > 0 !== v > 0) {
      const t = u / (u - v);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
    if (v <= 0) out.push(q);
    u = v;
    p = q;
  }
  return out;
}

// Close sites at contact, progressively larger chunks at the outer edge.
// Glass has radial rings, timber splits parallel to its grain (local X).
export function fracture(w, h, x, y, kind, seed) {
  const rand = mulberry32(seed);
  const wood = kind === 'wood',
    glass = kind === 'glass';
  const sites = [[x, y]];
  if (wood) {
    for (let row = 0; row < 7; row++) {
      const v = h * ((row + 0.3 + rand() * 0.4) / 7 - 0.5);
      const u = x + (rand() - 0.5) * 0.24;
      for (const s of [-1, 0, 1]) sites.push([u + s * (0.36 + rand() * 0.45), v]);
    }
  } else {
    const rings = glass
      ? [
          [0.105, 9],
          [0.31, 13],
          [0.78, 15],
          [1.68, 16],
        ]
      : [
          [0.19, 7],
          [0.49, 10],
          [0.96, 12],
          [1.68, 12],
        ];
    for (const [radius, n] of rings) {
      const spin = rand() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = spin + ((i + rand() * 0.59) * Math.PI * 2) / n;
        const r = radius * (0.79 + rand() * 0.39);
        sites.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
      }
    }
    const extra = Math.min(42, Math.floor(w * h * 1.35));
    for (let i = 0; i < extra; i++) {
      const u = (rand() - 0.5) * w,
        v = (rand() - 0.5) * h;
      if (Math.hypot(u - x, v - y) > 1.25) sites.push([u, v]);
    }
  }
  const pieces = [];
  for (const a of sites) {
    let poly = rectangle(w, h);
    for (const b of sites) {
      if (a === b) continue;
      poly = clip(poly, a, b, wood ? 0.038 : 1);
      if (poly.length < 3) break;
    }
    if (poly.length < 3 || area(poly) < 0.00001) continue;
    const [u, v] = middle(poly);
    const distance = Math.hypot(u - x, v - y);
    // Ends of planks stay nailed to their respective uprights. Stone has
    // a foundation; fragments disconnected from it are free to fall.
    const anchored = poly.some(([px, py]) => (wood ? Math.abs(px) > w / 2 - 1e-5 : py < 1e-5 - h / 2));
    const loose = glass || distance < (wood ? 0.41 : 0.91) * (0.87 + rand() * 0.26);
    pieces.push({ poly, u, v, loose, anchored, neighbours: [] });
  }
  const edges = new Map();
  const id = p => Math.round(p[0] * 1e5) + ',' + Math.round(p[1] * 1e5);
  for (const p of pieces) {
    let a = id(p.poly.at(-1));
    for (const point of p.poly) {
      const b = id(point),
        key = a < b ? a + '/' + b : b + '/' + a;
      const q = edges.get(key);
      if (q && a !== b) {
        p.neighbours.push(q);
        q.neighbours.push(p);
      } else edges.set(key, p);
      a = b;
    }
  }
  clearUnsupported(pieces);
  return pieces;
}

export function clearUnsupported(pieces) {
  const seen = new Set(pieces.filter(p => p.anchored && !p.loose));
  for (const p of seen) for (const other of p.neighbours) if (!other.loose) seen.add(other);
  for (const p of pieces) if (!seen.has(p)) p.loose = true;
}
