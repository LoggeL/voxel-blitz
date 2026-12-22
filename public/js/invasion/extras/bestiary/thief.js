/**
 * A TITHE with a full belly, for everybody on the map: a shaft of amber light over it and a marker with what it
 * carries and how far it is, held at the edge of the screen when it is out of view. Nothing exists until one steals.
 */
const STYLESHEET = '/styles/invasion-x-bestiary.css';
const MAX = 4, HEIGHT = 26;

/** The text of a marker: { title, detail }. */
export const thiefText = (loot, metres) => ({ title: `${Math.max(0, Math.round(loot))} SUPPLY`, detail: `TITHE · ${Math.max(0, Math.round(metres))} M` });

/**
 * Where a marker stands, in CSS px, and whether it had to be pulled to the edge. `v` is in view space (camera looks
 * along -Z); `inset` { x, top, bottom } is kept free of it.
 */
export function placeMarker(v, projection, width, height, inset) {
  const e = projection.elements, behind = v.z > -0.1, w = behind ? 1 : -v.z;
  let sx = e[0] * v.x / w, sy = e[5] * v.y / w;
  const mx = 1 - inset.x / width * 2, top = 1 - inset.top / height * 2, low = -1 + inset.bottom / height * 2;
  const off = behind || Math.abs(sx) > mx || sy > top || sy < low;
  if (off) {
    // Behind the camera the direction is all there is; it goes to the lower half, like something at one's back.
    if (behind) { sx = v.x >= 0 ? mx : -mx; sy = low * 0.55; }
    sx = Math.max(-mx, Math.min(mx, sx));
    sy = Math.max(low, Math.min(top, sy));
  }
  return { x: Math.round((sx + 1) / 2 * width), y: Math.round((1 - sy) / 2 * height), off, side: Math.sign(sx) || 1 };
}

export function createThieves(ctx) {
  const THREE = ctx.THREE, doc = typeof document === 'undefined' ? null : document, items = new Map(), view = new THREE.Vector3();
  let link = null, root = null, shaft = null;

  function dom() {
    link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLESHEET;
    doc.head.appendChild(link);
    root = doc.createElement('div');
    root.className = 'invx-bestiary';
    root.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(root);
  }

  function light() {
    const geometry = new THREE.CylinderGeometry(0.62, 0.3, HEIGHT, 14, 1, true).translate(0, HEIGHT / 2, 0), p = geometry.getAttribute('position');
    const color = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) color.fill(p.getY(i) > 1 ? 0 : 1, i * 3, i * 3 + 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    shaft = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.42, 0.08), vertexColors: true, transparent: true,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }), MAX);
    shaft.frustumCulled = false;
    shaft.userData.noShadow = true;
    ctx.root.add(shaft);
  }

  function marker(n) {
    let it = items.get(n);
    if (it) return it;
    if (!root) dom();
    const node = doc.createElement('div');
    node.className = 'invx-thief';
    node.innerHTML = '<i></i><b></b><span></span>';
    root.appendChild(node);
    it = { node, title: node.children[1], detail: node.children[2], seen: true };
    items.set(n, it);
    return it;
  }

  const set = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();

  return {
    get draws() { return shaft?.count ? 1 : 0; },
    /** `list`: [[n, loot]]; `hide`: something covers the HUD. */
    update(list, camera, time, hide) {
      for (const it of items.values()) it.seen = false;
      let n = 0;
      for (const [id, loot] of list ?? []) {
        const unit = ctx.units?.get(id);
        if (!unit?.present || !(unit.hp > 0) || n >= MAX) continue;
        if (!shaft) light();
        const far = Math.hypot(unit.x - camera.position.x, unit.y - camera.position.y, unit.z - camera.position.z);
        // The shaft grows with the distance, or nobody would see it at the far end of the map.
        const wide = (0.8 + 0.12 * Math.sin(time * 5 + id)) * Math.max(1, Math.min(4, far / 45));
        shaft.setMatrixAt(n++, m.compose(p.set(unit.x, unit.y + 1.3, unit.z), q, s.set(wide, 1, wide)));
        if (!doc || hide) continue;
        const it = marker(id), width = window.innerWidth, height = window.innerHeight;
        it.seen = true;
        view.set(unit.x, unit.y + 3.1, unit.z).applyMatrix4(camera.matrixWorldInverse);
        const small = Math.min(width, height) < 500, at = placeMarker(view, camera.projectionMatrix, width, height, { x: small ? 62 : 84, top: small ? 92 : 150, bottom: small ? 150 : 190 });
        it.node.style.transform = `translate3d(${at.x}px,${at.y}px,0)`;
        it.node.dataset.edge = at.off ? (at.side < 0 ? 'left' : 'right') : '';
        const text = thiefText(loot, far);
        set(it.title, text.title); set(it.detail, text.detail);
      }
      if (shaft) { shaft.count = n; if (n) shaft.instanceMatrix.needsUpdate = true; }
      for (const [id, it] of items) if (!it.seen) { it.node.remove(); items.delete(id); }
    },
    dispose() {
      items.clear();
      root?.remove(); link?.remove();
      if (shaft) { shaft.removeFromParent(); shaft.geometry.dispose(); shaft.material.dispose(); shaft.dispose(); }
      root = link = shaft = null;
    },
  };
}
