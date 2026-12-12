import * as THREE from '../../vendor/three.module.js';

// Attachment boxes are tiny in a match. At display size, a narrow bevel gives
// the studio lights a surface to catch without changing their outer dimensions.
function beveledBox(width, height, depth) {
  const radius = Math.min(width, height, depth) * 0.13;
  const box = new THREE.BoxGeometry(width, height, depth, 3, 3, 3);
  const { position, normal, uv } = box.attributes;
  const point = new THREE.Vector3(), edge = new THREE.Vector3();
  const corner = new THREE.Vector3(width, height, depth).multiplyScalar(0.5).subScalar(radius);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    for (const axis of ['x', 'y', 'z']) {
      const sign = Math.sign(point[axis]);
      edge[axis] = Math.abs(point[axis]) > corner[axis] ? sign : 0;
      point[axis] = corner[axis] * sign;
    }
    edge.normalize();
    point.addScaledVector(edge, radius);
    position.setXYZ(i, point.x, point.y, point.z);
    normal.setXYZ(i, edge.x, edge.y, edge.z);
    // Keep source textures continuous over the bevel.
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, u < 0.5 ? u * 0.12 : 1 - (1 - u) * 0.12, v < 0.5 ? v * 0.12 : 1 - (1 - v) * 0.12);
  }
  return box;
}

function lensCoating(style) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const brush = canvas.getContext('2d');
  if (!brush) return null;
  const gradient = (paint, stops) => {
    for (const [stop, color] of stops) paint.addColorStop(stop, color);
    brush.fillStyle = paint;
    brush.fillRect(0, 0, 256, 256);
  };
  if (style === 'cyber') {
    gradient(brush.createLinearGradient(64, 0, 112, 256), [
      [0, '#75feff'], [.12, '#228aff'], [.56, '#805dff'], [.78, '#d255fc'], [1, '#4236cb'],
    ]);
  } else {
    gradient(brush.createRadialGradient(128, 128, 0, 128, 128, 164), style === 'reflex' ? [
      [0, '#ffffcc'], [.08, '#ffe654'], [.11, '#ff8754'], [.16, '#ee465c'],
      [.27, '#dc408c'], [.49, '#875ec3'], [.72, '#4274be'], [1, '#18204f'],
    ] : [
      [0, '#fffbdc'], [.06, '#b1fffe'], [.24, '#16bedb'], [.55, '#16457c'], [1, '#060a20'],
    ]);
  }
  gradient(brush.createLinearGradient(0, 0, 256, 156), [
    [0, '#fff6'], [0.25, '#fff0'], [0.6, '#fff0'], [0.6, '#fff2'], [0.8, '#fff0'],
  ]);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Normalised voxel art, relative to a face on the original model. All the
// extra detail is parented to the same disposable preview rig.
function artwork(group, origin, scale) {
  const trim = new THREE.Group();
  trim.name = 'showroom-trim';
  trim.position.copy(origin);
  trim.scale.setScalar(scale);
  group.add(trim);
  const steel = group.children.find(child => child.material?.metalness > 0.4 && child.material.map)?.material.map;
  const finish = (color, map = null) => new THREE.MeshStandardMaterial({ color, map, roughness: 0.43, metalness: 0.43 });
  const graphite = finish(steel ? 0xc3d0db : 0x515960, steel), silver = finish(0x9099a2), black = finish(0x212932);
  const add = (geometry, material, x, y, z) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    trim.add(part);
    return part;
  };
  const plate = (x, y, z, w, h, d, material) => add(beveledBox(w, h, d), material, x, y, z);
  const stud = (x, y, z, radius, front) => {
    for (const [scale, material] of [[1, black], [.79, silver], [.42, black]]) {
      const disc = add(new THREE.CylinderGeometry(radius * scale, radius * scale, .1 - scale * .04, 8), material, x, y, z);
      if (front) disc.rotation.x = Math.PI / 2;
      else disc.rotation.z = Math.PI / 2;
    }
  };
  return { add, plate, stud, graphite, silver, black };
}

function reflexTrim(group, plane) {
  const { add, plate, stud, graphite, silver, black } = artwork(group, plane.position, plane.geometry.parameters.width);
  const shape = points => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const extrusion = (face, depth, bevel) => {
    const geometry = new THREE.ExtrudeGeometry(face, { depth, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel });
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 1) * 0.4, (uv.getY(i) + 1) * 0.4);
    return geometry;
  };
  const frame = shape([[-.7,-.52], [-.7,.45], [-.53,.61], [.53,.61], [.7,.45], [.7,-.52]]);
  frame.holes.push(shape([[-.53,-.42], [.53,-.42], [.53,.36], [.43,.48], [-.43,.48], [-.53,.36]]));
  add(extrusion(frame, .66, .037), graphite, 0, 0, -.048);
  const lower = shape([[-.68,-.79], [-.68,-.42], [-.57,-.32], [-.38,-.32], [-.28,-.43],
    [.67,-.43], [.75,-.26], [1.12,-.26], [1.27,-.37], [1.27,-.79]]);
  add(extrusion(lower, 1.53, .048), graphite, .765, 0, 0).rotation.y = -Math.PI / 2;
  for (const sign of [-1, 1]) {
    for (const z of [-.47, -.03, .4, .94]) plate(sign * .615, -.99, z, .24, .24, .29, black);
    stud(sign * .814, -.7, -.2, .134, false);
    stud(sign * .625, -.59, -.73, .098, true);
  }
  plate(0, -.62, -.742, .7, .07, .018, black);
  plate(0, -.3, 1.29, .45, .05, .025, silver);
}

function gripTrim(group, style) {
  const [cap, body, stripe, foot] = group.children.filter(item => item.geometry?.type === 'BoxGeometry')
    .sort((a, b) => b.position.y - a.position.y);
  if (!cap || !body || !stripe) return;
  const angled = style === 'angled';
  const unit = cap.geometry.parameters.width;
  const { plate, stud, graphite, black } = artwork(group, cap.position, unit);
  const amber = new THREE.MeshStandardMaterial({ color: 0xff9120, emissive: 0xff6b0d, emissiveIntensity: .4 });
  const half = angled ? 1.04 : .7;
  stripe.visible = false;
  if (foot) foot.visible = false;
  if (angled) {
    body.position.y += .18 * unit;
    body.scale.y = 1.3;
  }
  plate(0, -.025, 0, 1.03, .4, 2 * half, graphite);
  for (let z = -half + .13; z < half; z += .36) plate(0, .2, z, .92, .13, .2, black);
  for (const sign of [-1, 1]) {
    stud(sign * .53, -.045, -half + .2, .14, false);
    stud(sign * .53, -.045, half - .2, .14, false);
  }
  if (angled) {
    plate(0, -.59, .54, .38, 1.22, .21, graphite).rotation.x = .62;
    plate(0, -.24, -.39, .76, .25, .79, black);
  }
  const { width, height, depth } = body.geometry.parameters;
  const panels = artwork(body, new THREE.Vector3(), width);
  const length = height / width, front = -depth / width / 2;
  panels.plate(0, -.49 * length, 0, 1.1, .26, 1.06, panels.graphite);
  if (style === 'vertical') panels.plate(0, .27 * length, 0, 1.05, .19, 1, amber);
  for (let i = 0; i < 5; i++) {
    const y = ((angled ? .22 : .14) - i * (angled ? .14 : .12)) * length;
    panels.plate(0, y, front, 1.01, length * .083, .18, panels.black);
    if (angled) panels.plate(0, y, front - .09, .78, length * .055, .052, amber);
    if (style === 'vertical') panels.plate(0, y, 0, 1.055, length * .073, .93, panels.black);
  }
  if (style === 'precision') {
    for (const sign of [-1, 1]) {
      panels.plate(sign * .51, 0, .33, .064, .92 * length, .09, amber);
      panels.plate(sign * .51, -.4 * length, 0, .064, .11, .69, amber);
    }
  }
}

function scopeTrim(group, glass) {
  const side = group.children.find(mesh => mesh.geometry?.type === 'BoxGeometry' && mesh.position.y === glass.position.y);
  if (!side) return;
  const unit = glass.geometry.parameters.width;
  const { add, plate, stud, graphite, black, silver } = artwork(group, glass.position, unit);
  const length = side.geometry.parameters.depth / unit;
  const band = (z, r, span, material) => {
    add(new THREE.CylinderGeometry(r, r, span, 12), material, 0, 0, z).rotation.x = Math.PI / 2;
  };
  band(length * .5, 1.09, length, graphite);
  for (const z of [.2, length - .2]) {
    band(z, 1.195, .54, black);
    band(z, 1.21, .33, graphite);
    band(z + .18, 1.2, .04, silver);
  }
  if (length > 3) {
    band(length * .64, 1.13, .22, black);
    band(length * .64, 1.15, .12, graphite);
  }
  if (length > 5) {
    add(new THREE.CylinderGeometry(1.09, 1.35, 1.42, 12), graphite, 0, 0, .66).rotation.x = Math.PI / 2;
    band(-.03, 1.36, .12, black);
  }
  band(-.1, .94, .08, graphite);
  band(-.15, .81, .06, black);
  add(new THREE.CircleGeometry(.735, 12), glass.material, 0, 0, -.19).rotation.y = Math.PI;
  for (const sign of [-1, 1]) stud(sign * 1.08, 0, length * .5, .47, false);
  add(new THREE.CylinderGeometry(.42, .42, .3, 12), black, 0, 1.13, length * .5);
  add(new THREE.CylinderGeometry(.36, .36, .08, 12), graphite, 0, 1.31, length * .5);
  plate(0, -1.03, length * .5, 1.5, .51, 1.95, black);
  for (const sign of [-1, 1]) {
    plate(0, -1.34, length * .5 + sign * .72, 1.69, .31, .54, graphite);
  }
}

function cyberTrim(group, plane) {
  const unit = plane.geometry.parameters.width;
  const { plate, stud, graphite, black } = artwork(group, plane.position, unit);
  const glow = new THREE.MeshBasicMaterial({ color: 0x5cdfff, toneMapped: false });
  plane.position.y += unit * .49;
  plane.rotation.x = .27;
  for (const sign of [-1, 1]) {
    plate(sign * .56, .5, 0, .16, .94, .36, graphite).rotation.x = .27;
    plate(sign * .59, .5, -.195, .07, .57, .035, glow).rotation.x = .27;
    plate(sign * .73, -.43, .28, .18, .51, 1.47, black);
    plate(sign * .83, -.46, .22, .045, .12, .91, glow);
    stud(sign * .725, -.8, -.1, .116, false);
  }
  plate(0, .94, .12, 1.27, .12, .34, graphite);
  plate(0, .9, -.06, .91, .04, .02, glow);
  plate(0, -.54, -.62, 1.35, .39, .16, graphite);
  plate(0, -.55, -.72, .89, .09, .04, glow);
}

// Keep the actual dynamic StatTrak screen, including the player's own count.
function counterTrim(group) {
  const seat = group.children.find(child => child.isGroup);
  const housing = seat?.children.find(child => child.geometry?.type === 'BoxGeometry');
  if (!housing) return;
  const { width, height, depth } = housing.geometry.parameters;
  const { plate, stud, graphite, black } = artwork(seat, housing.position, height);
  const length = depth / height, thickness = width / height;
  for (const sign of [-1, 1]) {
    plate(0, .54 * sign, 0, thickness + .23, .18, length + .5, graphite);
    plate(0, 0, sign * (length / 2 + .09), thickness + .22, 1, .27, graphite);
    for (const y of [-.31, .31]) stud(-thickness / 2 - .13, y, sign * (length / 2 + .09), .076, false);
    for (let i = 0; i < 5; i++) plate(0, sign * .68, (i - 2) * length * .225, thickness + .12, .18, .37, black);
  }
}

/** Only the disposable preview owns these meshes and materials. The original
 * game textures stay shared and are never edited or disposed here. */
export function lightDetail(group, slot, config) {
  const materials = new Set();
  const glass = slot === 'optic' &&
    group.children.find(child => child.geometry?.type === 'PlaneGeometry');
  group.traverse(mesh => {
    const { geometry, material } = mesh;
    if (slot === 'grip' && mesh.parent !== group) return;
    if (!geometry || geometry.userData.pageOwned || !material) return;
    if (slot === 'optic' && geometry.type === 'PlaneGeometry' && material.transparent && !material.map) {
      const tubular = config.optic.startsWith('scope');
      const map = lensCoating(config.optic);
      if (map) {
        if (tubular) {
          // Place the reflection at the visible rim, even on long models.
          for (const face of group.children) {
            if (face.geometry?.type !== 'BoxGeometry' || face.position.y !== mesh.position.y) continue;
            mesh.position.z = Math.min(mesh.position.z, face.position.z - face.geometry.parameters.depth / 2 + 0.001);
          }
        }
        material.map = map;
        material.color.setHex(0xffffff);
        material.opacity = 0.97;
        material.toneMapped = false;
      }
    }
    if (geometry.type !== 'BoxGeometry') return;
    if (glass && config.optic === 'reflex') {
      if (material.roughness > 0.8) {
        mesh.scale.y = 0.55;
        mesh.position.y -= geometry.parameters.height * 0.21;
      } else if (material.emissive.getHex()) {
        mesh.visible = false; // replaced by the icon's graphite trim
      } else if (geometry.parameters.height > geometry.parameters.width) {
        mesh.scale.y = 0.76;
      } else if (mesh.position.y > glass.position.y) {
        mesh.scale.x = 0.74;
      }
    }
    const { width, height, depth } = geometry.parameters;
    mesh.geometry = beveledBox(width, height, depth);
    geometry.dispose();
    if (!material.isMeshStandardMaterial || materials.has(material) || material.emissive.getHex()) return;
    materials.add(material);
    if (material.roughness > 0.8) {
      material.color.setHex(material.map ? 0x6a7590 : 0x444c5a);
      material.roughness = 0.6;
    } else {
      material.color.setHex(material.map ? 0xb2c9e6 : 0x788696);
      material.metalness = 0.45;
      material.roughness = 0.4;
    }
  });
  if (slot === 'grip') gripTrim(group, config.grip);
  else if (slot === 'counter') counterTrim(group);
  else if (glass && config.optic === 'reflex') reflexTrim(group, glass);
  else if (glass && config.optic === 'cyber') cyberTrim(group, glass);
  else if (glass) scopeTrim(group, glass);
}
