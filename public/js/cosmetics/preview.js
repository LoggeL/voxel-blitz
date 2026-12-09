import * as THREE from '../vendor/three.module.js';
import { CAREER_CATALOG } from '../../../shared/career.js';
import { buildGun, disposeGunModels } from '../guns/assemble.js';
import { MaterialCache } from '../guns/kit.js';
import { ViewmodelRig } from '../guns/viewmodel.js';
import { makeOperatorPreview, disposeAvatar } from '../avatar/avatar.js';
import { applyGunCosmetics, applyAvatarCosmetics } from './skins.js';

const canvas = document.getElementById('preview');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(1200, 800, false);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x111924);
scene.add(new THREE.HemisphereLight(0xd8e8ff, 0x443022, 2.5));
for (const [color, intensity, position] of [[0xffdda9,5,[2,4,3]],[0x8ab9ff,4,[-3,2,-2]],[0xffffff,2,[-2,0,3]]]) {
  const light = new THREE.DirectionalLight(color,intensity); light.position.set(...position); scene.add(light);
}
const camera = new THREE.PerspectiveCamera(35, 1.5, 0.01, 30);
scene.add(camera);
const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.55,0.08,48),new THREE.MeshStandardMaterial({color:0x293341,metalness:.65,roughness:.45}));
scene.add(pedestal);
let gun = null, cache = null, avatar = null, rig = null;

/** Standard finishes the ARMORY shows next to a skin. */
const STANDARD_PREVIEWS = Object.freeze([
  { id: 'standard-rifle', weapon: 'rifle' }, { id: 'standard-revolver', weapon: 'revolver' },
  { id: 'standard-minigun', weapon: 'minigun' }, { id: 'standard-knife', weapon: 'knife' },
  { id: 'standard-operator', weapon: null },
]);
/** Shader time the pictures freeze at (seconds). */
const GLINT_TIME = 1.4;
let standard = false, firstPerson = false;
const items = CAREER_CATALOG.filter(item => ['weaponSkin','characterSkin'].includes(item.kind));
const select = document.getElementById('asset');
for (const item of items) { const option = document.createElement('option');option.value=item.id;option.textContent=item.name;select.append(option); }
const params = new URLSearchParams(location.search);
select.value = items.some(item=>item.id===params.get('id')) ? params.get('id') : items[0].id;
standard = params.get('standard') === '1'; firstPerson = params.get('view') === 'firstperson';
function release() {
  if(gun) {gun.root.removeFromParent();disposeGunModels([gun],cache);gun=null;cache=null;}
  if(avatar) {disposeAvatar(avatar);avatar.group.removeFromParent();avatar=null;}
  if(rig) {rig.dispose();rig=null;}
}
const loadoutFor = (item, plain) => {
  const loadout={weaponSkins:{},characterSkin:'standard',signature:'standard',sound:'standard'};
  if(!plain) {if(item.weapon)loadout.weaponSkins[item.weapon]=item.id;else loadout.characterSkin=item.id;}
  return loadout;
};
/** The gameplay weapon without hands or muzzle flash, centred on what renders. */
function mountGun(weapon, loadout) {
  cache=new MaterialCache();gun=buildGun(weapon,cache);applyGunCosmetics(gun,weapon,loadout);
  gun.flash.grp.visible=false;
  gun.root.traverse(object=>{if(object.name==='hand_r'||object.name==='hand_l')object.visible=false;});
  scene.add(gun.root);
  // Frame what renders: the hidden Blender glove carries a forearm that would pull the centre off the weapon.
  const bounds=new THREE.Box3();gun.root.updateMatrixWorld(true);
  gun.root.traverseVisible(object=>{if(object.isMesh)bounds.expandByObject(object);});
  gun.root.position.sub(bounds.getCenter(new THREE.Vector3()));
  return bounds.getSize(new THREE.Vector3());
}
function mountOperator(loadout) {
  avatar=makeOperatorPreview();
  applyAvatarCosmetics(avatar,loadout);
  scene.add(avatar.group);
}

/** Projected bounds of every visible vertex, in normalized device coordinates. */
function projectedBounds(root) {
  const box=new THREE.Box2(),point=new THREE.Vector3(),flat=new THREE.Vector2(),matrix=new THREE.Matrix4();
  root.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  root.traverseVisible(object=>{
    if(!object.isMesh)return;
    const positions=object.geometry.attributes.position;
    for(let instance=0;instance<(object.isInstancedMesh?object.count:1);instance++) {
      if(object.isInstancedMesh){object.getMatrixAt(instance,matrix);matrix.premultiply(object.matrixWorld);}
      else matrix.copy(object.matrixWorld);
      for(let i=0;i<positions.count;i++) {
        point.fromBufferAttribute(positions,i);
        if(object.isSkinnedMesh)object.applyBoneTransform(i,point);
        point.applyMatrix4(matrix).project(camera);
        box.expandByPoint(flat.set(point.x,point.y));
      }
    }
  });
  return box;
}

/** One ARMORY picture: transparent background, the subject filling the frame. */
function capture(id) {
  const standardEntry=STANDARD_PREVIEWS.find(entry=>entry.id===id);
  const item=items.find(entry=>entry.id===id);
  if(!item&&!standardEntry) throw new Error(`Unknown preview ${id}`);
  const weapon=item?item.weapon:standardEntry.weapon;
  const loadout=item?loadoutFor(item,false):loadoutFor({weapon,id:'standard'},true);
  const [width,height]=weapon?[960,480]:[640,960];
  release();
  const background=scene.background,exposure=renderer.toneMappingExposure;
  scene.background=null;pedestal.visible=false;renderer.toneMappingExposure=1.45;
  renderer.setClearColor(0x000000,0);renderer.setSize(width,height,false);
  camera.clearViewOffset();camera.fov=24;camera.aspect=width/height;
  camera.position.set(0,0,0);camera.rotation.set(0,0,0);
  let subject;
  if(weapon) {
    const size=mountGun(weapon,loadout);subject=gun.root;
    // RUNEBOUND's glint reads page time per draw; hold it so a re-render writes the same picture.
    gun.root.traverse(object=>{if(object.name.startsWith('runebound_glint_'))object.onBeforeRender=()=>{object.material.uniforms.uTime.value=GLINT_TIME;};});
    // Muzzle left, a slight turn toward it; the pickaxe sprite reads from its other face.
    const side=weapon==='knife'?1:-1;
    camera.position.set(side,.2,-.3).normalize().multiplyScalar(Math.max(size.x,size.y,size.z)*3.4);
    camera.lookAt(0,0,0);
  } else {
    mountOperator(loadout);subject=avatar.group;
    camera.position.set(1.5,1.35,-4.6);camera.lookAt(0,.95,0);
  }
  camera.updateProjectionMatrix();
  // Crop the frame to the subject instead of moving the camera, which keeps one perspective.
  const box=projectedBounds(subject);
  const left=(box.min.x+1)/2*width,right=(box.max.x+1)/2*width,top=(1-box.max.y)/2*height,bottom=(1-box.min.y)/2*height;
  const view=Math.max(right-left,(bottom-top)*width/height)*1.07;
  camera.setViewOffset(width,height,(left+right-view)/2,(top+bottom-view*height/width)/2,view,view*height/width);
  renderer.render(scene,camera);
  const url=canvas.toDataURL('image/webp',0.92);
  release();
  camera.clearViewOffset();camera.aspect=1.5;
  scene.background=background;renderer.toneMappingExposure=exposure;renderer.setSize(1200,800,false);
  return url;
}

function render() {
  release();
  const item=items.find(entry=>entry.id===select.value);
  const loadout=loadoutFor(item,standard);
  camera.position.set(0,0,0);camera.rotation.set(0,0,0);camera.fov=35;
  if(item.kind==='weaponSkin' && firstPerson) {
    pedestal.visible=false;camera.fov=70;rig=new ViewmodelRig(camera);rig.setCosmetics(loadout);rig.setWeapon(item.weapon);
    rig.update(0.016,{});
    for(let i=0;i<90;i++)rig.update(1/60,{});
    camera.position.set(0,0,0);
  } else if(item.kind==='weaponSkin') {
    const size=mountGun(item.weapon,loadout);
    // Tall silhouettes (the IRON PICK) need the 3:2 frame's height, not its length.
    const width=Math.max(size.z,size.x,size.y*1.25);
    camera.position.set(width*(item.weapon === 'rifle' ? -1.35 : 1.35),width*.48,width*.68);camera.lookAt(0,0,0);
    pedestal.visible=false;
  } else {
    mountOperator(loadout);
    if(firstPerson) {avatar.group.rotation.y=Math.PI;}
    camera.position.set(2.5,1.8,-4);camera.lookAt(0,1.0,0);
    pedestal.visible=true;pedestal.position.set(0,-.04,0);pedestal.scale.set(1.3,1,1.3);
  }
  camera.updateProjectionMatrix();renderer.render(scene,camera);
  document.getElementById('name').textContent=standard ? `${item.name} / STANDARD` : item.name;
  document.getElementById('details').textContent=`${item.rarity.toUpperCase()} · LEVEL ${item.level} · ${item.detail}`;
  document.getElementById('standard').textContent=standard?'SHOW SKIN':'SHOW STANDARD';
  document.getElementById('view').textContent=firstPerson?'INSPECT VIEW':item.weapon?'FIRST PERSON':'BACK VIEW';
  document.getElementById('status').textContent='Rendered from the live game model. Cosmetic changes preserve weapon handling and hitboxes.';
  canvas.dataset.ready='true';canvas.dataset.skin=standard?'standard':item.id;
}
// tools/render-cosmetic-previews.mjs writes the shipped ARMORY pictures through this.
window.__cosmeticStudio = Object.freeze({
  ids: Object.freeze([...items.map(item => item.id), ...STANDARD_PREVIEWS.map(entry => entry.id)]),
  capture,
});
select.addEventListener('change',render);
document.getElementById('standard').addEventListener('click',()=>{standard=!standard;render();});
document.getElementById('view').addEventListener('click',()=>{firstPerson=!firstPerson;render();});
document.getElementById('export').addEventListener('click',()=>{const a=document.createElement('a');a.download=`${select.value}${standard?'-standard':''}.png`;a.href=canvas.toDataURL('image/png');a.click();});
render();
