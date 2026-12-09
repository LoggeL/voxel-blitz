import * as THREE from '../vendor/three.module.js';

const SITE_COLORS = Object.freeze({
  A: '#ff9f1c',
  B: '#58a6ff',
});

// Share of the view height the waypoint covers (about 44 px on a 900 px view) at any
// range and any zoom, scopes included, so it never walls off a sightline.
const MARKER_VIEW_HEIGHT = 0.049;
const MARKER_MIN_PX = 30; // keeps the letter readable on short phone views
const viewSize = new THREE.Vector2();

function siteCenter(site) {
  return {
    x: (site.minX + site.maxX + 1) * 0.5,
    y: site.y + 5.25,
    z: (site.minZ + site.maxZ + 1) * 0.5,
  };
}

function makeLabelTexture(label) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for bomb-site marker');

  ctx.clearRect(0, 0, 512, 512);
  ctx.beginPath();
  ctx.arc(256, 256, 196, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(5, 8, 12, 0.62)';
  ctx.fill();
  ctx.lineWidth = 30;
  ctx.strokeStyle = SITE_COLORS[label] || '#ffffff';
  ctx.stroke();

  ctx.font = '900 280px Arial Black, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 30;
  ctx.strokeStyle = '#05080c';
  ctx.strokeText(label, 256, 272);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 256, 272);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** World-space S&D site labels. Depth testing keeps them from leaking through walls. */
export class SiteMarkers {
  constructor(sites = []) {
    this.group = new THREE.Group();
    this.group.name = 'snd-site-markers';
    this.group.visible = false;
    this._resources = [];

    for (const site of Array.isArray(sites) ? sites : []) {
      if (!site || !['A', 'B'].includes(String(site.id).toUpperCase())) continue;
      const label = String(site.id).toUpperCase();
      const texture = makeLabelTexture(label);
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
        sizeAttenuation: false,
        fog: false,
        opacity: 0.92,
      });
      const sprite = new THREE.Sprite(material);
      const center = siteCenter(site);
      sprite.name = `bomb-site-${label}`;
      sprite.position.set(center.x, center.y, center.z);
      sprite.scale.set(MARKER_VIEW_HEIGHT * 1.5, MARKER_VIEW_HEIGHT * 1.5, 1);
      sprite.onBeforeRender = (renderer, _scene, camera) => {
        const viewHeight = renderer?.getSize(viewSize).y || 0;
        const share = viewHeight ? Math.max(MARKER_VIEW_HEIGHT, MARKER_MIN_PX / viewHeight) : MARKER_VIEW_HEIGHT;
        // Without size attenuation the projection still magnifies with zoom; cancel it.
        const size = (2 * share) / camera.projectionMatrix.elements[5];
        if (sprite.scale.x === size) return;
        sprite.scale.set(size, size, 1);
        sprite.updateMatrixWorld();
      };
      // Culling would use the tiny unattenuated scale and pop the marker at the screen edge.
      sprite.frustumCulled = false;
      sprite.renderOrder = 4;
      this.group.add(sprite);
      this._resources.push({ texture, material });
    }
  }

  setMode(mode) {
    this.group.visible = mode === 'snd' && this.group.children.length > 0;
  }

  dispose() {
    this.group.removeFromParent();
    for (const { texture, material } of this._resources) {
      texture.dispose();
      material.dispose();
    }
    this._resources.length = 0;
    this.group.clear();
  }
}
