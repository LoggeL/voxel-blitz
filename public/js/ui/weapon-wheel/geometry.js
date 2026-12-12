// Screen space throughout. A vector of length one reaches the edge of the
// ring. The actual center and radius never depend on the highlighted item.
export const WHEEL_DEAD_ZONE = 0.32;
export const WHEEL_COMMIT_RADIUS = 1.4;
export const WHEEL_REACH = 2.4;
export const HUB_RADIUS = 0.47;
const RAD = Math.PI / 180;
const DIAL_RADIUS = 500, OUTER = 489, INNER = 248, SEAM = 5;
const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

/** Clockwise from the top, returned in atan2 degrees. Also used by the grenade pouch. */
export function wheelAngleForSlot(index, count) {
  if (!Number.isFinite(index) || !Number.isInteger(count) || count <= 0) return 0;
  return ((-90 + 360 * index / count) % 360 + 360) % 360;
}

/** Exact half-sectors belong to their clockwise neighbor. */
export function wheelSlotFromVector(x, y, count, deadZone = WHEEL_DEAD_ZONE) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isInteger(count) || count <= 0) return -1;
  if (Math.hypot(x, y) < deadZone) return -1;
  const deg = (Math.atan2(y, x) * 180 / Math.PI + 450) % 360;
  return Math.round(deg / (360 / count)) % count;
}

// A small return threshold stabilizes a hover along a seam. The first
// deflection, direct keys and centered releases are always exact.
export function direction(x, y, count, previous, absolute) {
  const next = wheelSlotFromVector(x, y, count, absolute ? HUB_RADIUS : WHEEL_DEAD_ZONE);
  if (next < 0 || previous < 0 || previous === next) return next;
  const diff = (Math.atan2(y, x) / RAD - wheelAngleForSlot(previous, count) + 540) % 360 - 180;
  return Math.abs(diff) <= 180 / count + 2 ? previous : next;
}

/** Releasing a physical pointer requires a tile, not the hub gap, the
 * transparent separator between tiles, or the area beyond the outer rim. */
export function overTile(x, y, count) {
  const radius = Math.hypot(x, y) * DIAL_RADIUS;
  if (!count || !(radius >= INNER && radius <= OUTER)) return false;
  if (count === 1) return true;
  const span = 2 * Math.PI / count;
  const angle = Math.atan2(x, -y);
  const offset = Math.abs(angle - span * Math.round(angle / span));
  return radius * (span / 2 - offset) >= SEAM;
}

/** Size the whole selector once per resize, with a reserved strip on each
 * side of the wheel for the longest possible tray. No DOM reads on hover. */
export function wheelFrame(width, height, insets, grouped) {
  const margin = Math.round(clamp(Math.min(width, height) * .022, 10, 20));
  const left = insets.left + margin, top = insets.top + margin;
  const w = Math.max(1, width - insets.right - margin - left);
  const h = Math.max(1, height - insets.bottom - margin - top);
  const gap = Math.round(clamp(h * .013, 8, 14));
  // A phone held horizontally can put cards beside the ring at full height.
  const sideDock = grouped && w > h * 1.41 && h < 570;
  const rail = grouped ? gap + clamp(h * .127, 62, 126) : 0;
  const radius = Math.max(1, Math.floor(sideDock
    ? Math.min(h / 2, w / 2 - gap - 98)
    : Math.min(w / 2, h / 2 - rail, 360)));
  return { left, top, w, h, gap, sideDock, radius, cx: left + w / 2, cy: top + h / 2 };
}

/** Cards live on the same side as the active sector, so the pointer never
 * has to cross the center to reach them. All boxes are viewport pixels. */
export function trayFrame(frame, segment, count, length) {
  const { w, h, cx, cy, radius, gap, sideDock } = frame;
  const angle = wheelAngleForSlot(segment, count) * RAD;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const sideRoom = w / 2 - radius - gap;
  const vertical = sideDock || (Math.abs(dx) > .6 && sideRoom >= 124 && h >= length * 64);
  const spacing = clamp(Math.ceil(radius * .033), vertical ? 8 : 5, 12);
  const maxWidth = vertical ? sideRoom : (w - spacing * (length - 1)) / length;
  const maxHeight = vertical ? (h - spacing * (length - 1)) / length : h / 2 - radius - gap;
  const target = sideDock ? Math.max(radius * .62, Math.min(164, sideRoom * .85)) : radius * .62;
  const cardW = Math.floor(Math.min(maxWidth, clamp(target, 96, 188)));
  const cardH = Math.floor(Math.min(maxHeight, clamp(cardW * (radius < 228 ? .79 : .64), 74, 112)));
  const width = vertical ? cardW : length * cardW + spacing * (length - 1);
  const height = vertical ? length * cardH + spacing * (length - 1) : cardH;
  const x = vertical ? cx + (dx < -.1 ? -radius - gap - width : radius + gap)
    : clamp(cx + dx * radius - width / 2, frame.left, frame.left + w - width);
  const y = vertical ? clamp(cy + dy * radius * .76 - height / 2, frame.top, frame.top + h - height)
    : cy + (dy < 0 ? -radius - gap - height : radius + gap);
  return { x, y, width, height, cardW, cardH, vertical, spacing };
}

/** Index inside the visible tray. Gaps never count as a card. */
export function trayCardAt(tray, px, py) {
  if (!tray) return -1;
  const x = px - tray.x, y = py - tray.y;
  if (x < 0 || y < 0 || x >= tray.width || y >= tray.height) return -1;
  const axis = tray.vertical ? y : x;
  const size = tray.vertical ? tray.cardH : tray.cardW;
  const step = size + tray.spacing;
  return axis % step < size ? Math.floor(axis / step) : -1;
}

export function insideTray(tray, px, py) {
  return tray && px >= tray.x && py >= tray.y && px < tray.x + tray.width && py < tray.y + tray.height;
}

/** Keep the tray in place while crossing the gap or heading from an angled
 * sector toward the end of its tray. A ray through the pointer from the
 * last sector anchor must intersect the near edge of the tray. */
export function headsToTray(tray, anchor, px, py) {
  if (!tray || !anchor) return false;
  const { x, y, vertical, width, height } = tray;
  const edge = vertical ? (anchor.x < x ? x : x + width) : (anchor.y < y ? y : y + height);
  const distance = edge - (vertical ? anchor.x : anchor.y);
  const step = vertical ? px - anchor.x : py - anchor.y;
  const fraction = step / distance;
  if (!(fraction > 0 && fraction <= 1.04)) return false;
  const crossing = vertical ? anchor.y - y + (py - anchor.y) / fraction : anchor.x - x + (px - anchor.x) / fraction;
  return crossing >= -6 && crossing <= (vertical ? height : width) + 6;
}

// Paths share a 1000-unit SVG viewbox centered on the origin. Rotating a
// single rounded arc keeps hover edges aligned with the actual sector math.
export function sectorPaths(count) {
  const point = (r, a) => [(r * Math.sin(a)).toFixed(3), (-r * Math.cos(a)).toFixed(3)].join(' ');
  const outer = OUTER, inner = INNER, cut = 12;
  if (count === 1) {
    const loop = r => `M0 ${-r} A${r} ${r} 0 1 1 0 ${r} A${r} ${r} 0 1 1 0 ${-r}Z`;
    return { tile: loop(outer) + loop(inner), edge: loop(outer) };
  }
  const ao = Math.PI / count - SEAM / outer, ai = Math.PI / count - SEAM / inner;
  const top = ao - cut / outer, bottom = ai - cut / inner;
  const edge = `M${point(outer, -top)} A${outer} ${outer} 0 0 1 ${point(outer, top)}`;
  const tile = [edge,
    `Q${point(outer, ao)} ${point(outer - cut, ao)}`,
    `L${point(inner + cut, ai)} Q${point(inner, ai)} ${point(inner, bottom)}`,
    `A${inner} ${inner} 0 0 0 ${point(inner, -bottom)}`,
    `Q${point(inner, -ai)} ${point(inner + cut, -ai)}`,
    `L${point(outer - cut, -ao)} Q${point(outer, -ao)} ${point(outer, -top)}Z`,
  ].join(' ');
  return { tile, edge };
}
