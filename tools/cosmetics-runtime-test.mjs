import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { SkinLayer } from '../public/js/cosmetics/skin-layer.js';
import { poseOperatorArm, FOREARM } from '../public/js/avatar/operator-model.js';
import { CosmeticAudio, cosmeticSoundUrl } from '../public/js/audio/cosmetics.js';
import { buildGun, disposeGunModels } from '../public/js/guns/assemble.js';
import { MaterialCache } from '../public/js/guns/kit.js';
import { applyGunCosmetics, applyAvatarCosmetics } from '../public/js/cosmetics/skins.js';
import { makeAvatar, setAvatarTeam, setAvatarOpacity, disposeAvatar, TEAM_AVATAR_COLORS } from '../public/js/avatar/avatar.js';
import { CAREER_CATALOG } from '../shared/career.js';
import { KillcamHistory } from '../public/js/player/killcam-history.js';
import { CombatFeedback } from '../public/js/combat/feedback.js';
import { readFileSync } from 'node:fs';
import { applyTheme, applyReticle, applyLocalPresentation, resetLocalPresentation } from '../public/js/cosmetics/local-presentation.js';

const source=new THREE.MeshStandardMaterial({color:0x123456});
const a=new THREE.Mesh(new THREE.BoxGeometry(),source),b=new THREE.Mesh(new THREE.BoxGeometry(),source);
const layer=new SkinLayer();layer.tint(a,{[0x123456]:0x654321});
assert.notEqual(a.material,b.material);assert.equal(b.material.color.getHex(),0x123456);
const extra=layer.group(a);layer.box(extra,[.1,.1,.1],[0,0,0],0xffffff);
let cloneDisposals=0;a.material.addEventListener('dispose',()=>cloneDisposals++);
layer.clear();layer.clear();assert.equal(a.material,source);assert.equal(a.children.length,0);assert.equal(cloneDisposals,1);

for(const item of CAREER_CATALOG.filter(i=>i.kind==='weaponSkin')) {
 const cache=new MaterialCache(),controlCache=new MaterialCache();
 const model=buildGun(item.weapon,cache),control=buildGun(item.weapon,controlCache);
 const originalChildren=model.body.children.length, muzzle=model.muzzleMarker.position.clone(),sight=model.body.userData.sightHeight;
 const own=new Map();model.root.traverse(o=>{if(o.material)own.set(o,o.material);});
 const other=new Map();control.root.traverse(o=>{if(o.material)other.set(o,o.material.color?.getHex());});
 applyGunCosmetics(model,item.weapon,{weaponSkins:{[item.weapon]:item.id}});
 assert.equal(model.root.userData.skin,item.id);assert.deepEqual(model.muzzleMarker.position,muzzle);assert.equal(model.body.userData.sightHeight,sight);
 for(const [object,color] of other)assert.equal(object.material.color?.getHex(),color,'other rig remains unchanged');
 applyGunCosmetics(model,item.weapon,{weaponSkins:{}});
 assert.equal(model.body.children.length,originalChildren);
 for(const [object,material] of own)assert.equal(object.material,material,'standard restores original material identity');
 disposeGunModels([model],cache);disposeGunModels([control],controlCache);
}
// Gun skin details are authored against the shipped Blender guns, whose parts Node cannot load: read
// their extents from the glTF and hold every detail to the part that carries it (they once floated off).
{
 const gltfBounds=asset=>{
  const gltf=JSON.parse(readFileSync(new URL(`../public/assets/blender/${asset}.gltf`,import.meta.url),'utf8'));
  const boxes=new Map();
  const walk=(index,offset,part)=>{
   const node=gltf.nodes[index],at=offset.clone().add(new THREE.Vector3(...(node.translation||[0,0,0])));
   if(node.mesh!==undefined)for(const primitive of gltf.meshes[node.mesh].primitives){
    const {min,max}=gltf.accessors[primitive.attributes.POSITION];
    const key=/cylinder/i.test(node.name)&&!/crane/i.test(node.name)?'cylinder':part;
    if(!boxes.has(key))boxes.set(key,new THREE.Box3());
    boxes.get(key).union(new THREE.Box3(new THREE.Vector3(...min).add(at),new THREE.Vector3(...max).add(at)));
   }
   for(const child of node.children||[])walk(child,at,part);
  };
  for(const index of gltf.scenes[0].nodes)walk(index,new THREE.Vector3(),gltf.nodes[index].name);
  return boxes;
 };
 for(const [skin,weapon,asset] of [['rifle-overdrive','rifle','kestrel'],['revolver-high-noon','revolver','fang'],['minigun-foundry','minigun','hydra']]){
  const cache=new MaterialCache(),model=buildGun(weapon,cache),parts=gltfBounds(asset);
  // The procedural stand-in (a glTF that failed to load) takes the paint but none of the details.
  applyGunCosmetics(model,weapon,{weaponSkins:{[weapon]:skin}});
  assert.equal(model._skinLayer.groups.length,0,`${skin} mounts no detail on the procedural stand-in`);
  assert.ok(model._skinLayer.originals.size>0,`${skin} still paints the procedural stand-in`);
  applyGunCosmetics(model,weapon,{weaponSkins:{}});
  model.body.userData.blenderAsset=asset;
  applyGunCosmetics(model,weapon,{weaponSkins:{[weapon]:skin}});
  let checked=0;
  for(const group of model._skinLayer.groups){
   // Chain local transforms up to the part that owns the group (a rotor adds its bore height).
   const matrix=new THREE.Matrix4();let owner=group;
   while(owner&&![model.body,model.mag,model.bolt].includes(owner)&&owner.name!=='cylinder'){
    owner.updateMatrix();matrix.premultiply(owner.matrix);owner=owner.parent;
   }
   const key=owner.name==='cylinder'?'cylinder':owner===model.mag?'mag':owner===model.bolt?'bolt':'body';
   const allowed=parts.get(key).clone();
   if(key==='body'&&parts.has('extra'))allowed.union(parts.get('extra'));
   if(key==='cylinder')allowed.translate(allowed.getCenter(new THREE.Vector3()).negate());
   allowed.expandByScalar(0.012);
   for(const mesh of group.children){
    mesh.updateMatrix();
    const source=mesh.isInstancedMesh?mesh:mesh.geometry;source.computeBoundingBox();
    const box=source.boundingBox.clone().applyMatrix4(mesh.matrix).applyMatrix4(matrix);
    assert.ok(allowed.containsBox(box),`${skin}: ${group.name}/${mesh.name||mesh.geometry.type} leaves the ${asset} ${key} ${JSON.stringify([box,allowed])}`);
    checked++;
   }
  }
  assert.ok(checked>8,`${skin} has measured detail`);
  disposeGunModels([model],cache);
 }
}
// BLOCKWORKS pickaxe tiers repaint only the eight sprite roles; the enchant glint is an
// owned additive overlay on cloned geometry, so clearing it never frees the page-owned sprite.
{
 const pickTiers=CAREER_CATALOG.filter(i=>i.kind==='weaponSkin'&&i.weapon==='knife');
 assert.deepEqual(pickTiers.map(i=>i.id),['pickaxe-timber','pickaxe-cobble','pickaxe-gilded','pickaxe-deep-diamond','pickaxe-ashforged','pickaxe-runebound']);
 assert.ok(pickTiers.every(i=>i.collection==='Blockworks'));
 const cache=new MaterialCache(),model=buildGun('knife',cache);
 const roleMeshes=[];model.body.traverse(o=>{if(o.userData.pickaxeRole)roleMeshes.push(o);});
 assert.equal(roleMeshes.length,8,'eight role meshes');
 const base=new Map(roleMeshes.map(o=>[o,o.material.color.getHex()]));
 const owned=()=>roleMeshes.every(o=>o.geometry.userData.pageOwned===true);
 assert.ok(owned(),'the cached sprite geometry is page-owned');
 for(const item of pickTiers){
  applyGunCosmetics(model,'knife',{weaponSkins:{knife:item.id}});
  assert.ok(owned(),`${item.id} never strips the shared page-owned flag`);
  const heads=roleMeshes.filter(o=>o.userData.pickaxeRole.startsWith('head'));
  assert.ok(heads.every(o=>o.material.color.getHex()!==base.get(o)),`${item.id} repaints every head role`);
  const hand=model.root.getObjectByName('hand_r');let handTouched=false;
  hand.traverse(o=>{if(o.material&&!cache.sharedMaterials.has(o.material)&&!o.material.userData.paletteColor)handTouched=true;});
  assert.equal(handTouched,false,`${item.id} leaves the glove alone`);
  const glints=[];model.body.traverse(o=>{if(o.name.startsWith('runebound_glint_'))glints.push(o);});
  if(item.id==='pickaxe-runebound'){
   assert.equal(glints.length,8,'runebound overlays every role');
   assert.ok(glints.every(o=>o.material.isShaderMaterial&&o.material.userData.cosmeticGlow&&o.material.blending===THREE.AdditiveBlending
    &&!o.geometry.userData.pageOwned&&typeof o.onBeforeRender==='function'),'glint is an owned additive overlay');
   glints[0].onBeforeRender();assert.ok(glints[0].material.uniforms.uTime.value>0,'glint reads page time per draw');
  } else assert.equal(glints.length,0,`${item.id} has no glint`);
  if(item.id==='pickaxe-deep-diamond'){
   const hi=roleMeshes.find(o=>o.userData.pickaxeRole==='head-highlight').material;
   assert.ok(hi.emissiveIntensity>0&&hi.emissive.getHex()!==0&&hi.userData.cosmeticGlow,'diamond highlights carry a faint inner light');
  }
 }
 applyGunCosmetics(model,'knife',{weaponSkins:{}});
 assert.ok(roleMeshes.every(o=>o.material.color.getHex()===base.get(o)&&o.geometry.attributes.position.array.length>0),'standard restores the iron palette');
 assert.ok(owned(),'reset keeps the sprite geometry page-owned');
 // A second Runebound pick torn down must never free the sprite geometry the first one still draws.
 let freed=0;for(const o of roleMeshes)o.geometry.addEventListener('dispose',()=>freed++);
 const otherCache=new MaterialCache(),other=buildGun('knife',otherCache);
 applyGunCosmetics(other,'knife',{weaponSkins:{knife:'pickaxe-runebound'}});
 disposeGunModels([other],otherCache);
 assert.equal(freed,0,'disposing another Runebound pick leaves the shared sprite geometry alone');
 assert.ok(owned(),'and the shared geometry stays page-owned');
 disposeGunModels([model],cache);
}
// Use the real operator skeleton; only the nameplate canvas needs a DOM stand-in.
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, {
 get: (object, key) => object[key] ?? (() => {}),
}) }) };
for (const id of ['salvager','revenant']) {
 const avatar=makeAvatar('operator-1','TEST','alpha');
 const original=new Map();avatar.group.traverse(o=>original.set(o,{parent:o.parent,material:o.material}));
 applyAvatarCosmetics(avatar,{characterSkin:id});
 let added=0;avatar.group.traverse(o=>{if(o.isMesh&&!original.has(o))added++;});
 assert.ok(added>0 && added<=30,`${id} has bounded real detail geometry`);
 const cuff = avatar.rElbow.children.find(child => child.userData.cosmetic);
 const restScale = cuff.scale.y;
 poseOperatorArm(avatar, 1, { x: 1.2, y: 0, z: -0.8 });
 const stretch = -avatar.rHand.position.y / FOREARM;
 assert.ok(stretch > 1.1 && Math.abs(cuff.scale.y - restScale * stretch) < 1e-6,
   `${id} cuff follows the forearm when the hand reaches`);
 for(const [object,saved] of original)assert.equal(object.parent,saved.parent,'skin does not reparent animated joints');
 setAvatarTeam(avatar,'bravo');
 assert.equal(avatar.suitMaterial.color.getHex(),TEAM_AVATAR_COLORS.bravo.suit);
 const suitUsers=[...original].filter(([,saved])=>saved.material===avatar.suitMaterial);
 assert.ok(suitUsers.length>0);
 for(const [object] of suitUsers)assert.equal(object.material,avatar.suitMaterial,'team cloth remains live');
 setAvatarOpacity(avatar,.25);
 for(const mat of avatar.fadeMaterials)assert.equal(mat.opacity,.25,'new skin fades with avatar');
 applyAvatarCosmetics(avatar,{characterSkin:'standard'});
 for(const [object,saved] of original)assert.equal(object.material,saved.material,'character reset restores original material');
 disposeAvatar(avatar);
}
// Orange is bravo's colour: blue repaints the enamel and mirror, and both legs carry the accent.
{
 const avatar=makeAvatar('operator-2','TEST','alpha');
 const [accent,visor]=avatar.finishes.map(finish=>finish.material);
 const paint=()=>[accent.color.getHex(),visor.color.getHex()];
 const blue=[TEAM_AVATAR_COLORS.alpha.accent,TEAM_AVATAR_COLORS.alpha.visor];
 for(const leg of [avatar.lLeg,avatar.rLeg]){
  let marked=false;leg.traverse(object=>{if(object.material===accent)marked=true;});
  assert.ok(marked,'each leg carries the team accent');
 }
 assert.deepEqual(paint(),blue);
 for(const team of ['bravo',null]){
  setAvatarTeam(avatar,team);
  assert.deepEqual(paint(),[0xb85029,0xb57134],`${team} keeps the authored orange`);
  setAvatarTeam(avatar,'alpha');
  assert.deepEqual(paint(),blue);
 }
 disposeAvatar(avatar);
}
delete globalThis.document;
assert.equal(cosmeticSoundUrl('../../private','death'),null);assert.equal(cosmeticSoundUrl('arcade','unknown'),null);
let starts=0,stops=0;
const nodes=[];
const ctx={state:'running',currentTime:10,
 createBufferSource(){const s={connect(){return this;},disconnect(){},start(){starts++;},stop(){stops++;}};nodes.push(s);return s;},
 createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(){}},connect(){return this;},disconnect(){}};},
 decodeAudioData:async()=>({duration:20})};
const audio=new CosmeticAudio({ctx,bus:{}},{storage:()=>({getItem:()=>null})});
assert.equal(audio.play('arcade','kill'),false,'not loaded, no delayed replay');
for(const cue of ['kill','death','victory'])audio.buffers.set(cosmeticSoundUrl('arcade',cue),{duration:20});
assert.equal(audio.play('arcade','kill'),true);assert.equal(starts,1);
audio.play('arcade','kill');assert.equal(starts,2);assert.equal(stops,1,'multi kill replaces old cue');
audio.play('arcade','victory');audio.play('arcade','kill');assert.equal(starts,3,'late final kill cannot replace victory');
audio.stop();assert.equal(audio.voices.size,0);ctx.state='suspended';assert.equal(audio.play('arcade','death'),false);ctx.state='running';
audio.storage=()=>({getItem:()=> '0'});assert.equal(audio.play('arcade','kill'),true);assert.equal(starts,3,'muted custom kill suppresses default fallback');
audio.storage=()=>({getItem:()=>null});audio.play('arcade','victory');
let deathCard;
const feedback=Object.assign(Object.create(CombatFeedback.prototype),{
 _disposed:false,_presentedDeaths:new WeakSet(),onLocalDeath(){},effects:{gore(){}},
 sfx:{deathSelf(){},stopCosmetics:cue=>audio.stop(cue),playCosmetic:(id,cue)=>audio.play(id,cue)},
 hud:{setPainImpulse(){},setDeathBrutality(){},setDead(...args){deathCard=args;}},
 getMyId:()=> 'self',getPlayersCache:()=>[],player:{},
});
const killerLoadout={signature:'sovereign',sound:'arcade'};
feedback.presentLocalDeath('departed-killer',{headshot:false},{cosmetics:killerLoadout});
assert.equal(deathCard[3],killerLoadout,'kill event retains the signature after the killer leaves');
assert.equal(audio.voices.has('victory'),true,'late final death preserves the victory cue');
feedback.presentLocalRespawn();
assert.equal(audio.voices.has('victory'),true,'respawn cleanup does not replace match music');
audio.clear();assert.equal(audio.buffers.size,0);
const history=new KillcamHistory();const cosmetics={weaponSkins:{rifle:'rifle-overdrive'},characterSkin:'salvager'};
history.record({serverNow:1,players:[{id:'p',x:0,y:0,z:0,yaw:0,pitch:0,cosmetics}]});
cosmetics.weaponSkins.rifle='standard';assert.equal(history.frames[0].players[0].cosmetics.weaponSkins.rifle,'rifle-overdrive','replay owns independent skin snapshot');
console.log('Cosmetics runtime: isolated materials, reversible layers, weapon anchors, bounded audio, mute/suspend behavior, and replay copies passed.');
// Local presentation: theme accent and reticle shape live on the document root.
assert.equal(applyReticle('reticle-dot'),'dot','no document: resolves without touching the DOM');resetLocalPresentation();
const rootStyle=new Map(),root={dataset:{},style:{getPropertyValue:k=>rootStyle.get(k)??'',setProperty:(k,v)=>rootStyle.set(k,v),removeProperty:k=>rootStyle.delete(k)}};
globalThis.document={documentElement:root};
applyReticle('reticle-dot');assert.equal(root.dataset.reticle,'dot');
applyReticle('standard');assert.equal('reticle' in root.dataset,false,'standard removes the reticle');
applyReticle('reticle-chevron');applyReticle('no-such-item');assert.equal('reticle' in root.dataset,false,'unknown ids remove the reticle');
applyReticle('reticle-halo');applyReticle('arctic');assert.equal('reticle' in root.dataset,false,'non-reticle ids remove the reticle');
applyTheme('arctic');assert.equal(rootStyle.get('--career-accent'),'#72e6ff');
applyTheme('reticle-dot');assert.equal(rootStyle.get('--career-accent'),'#ffb347','non-theme ids fall back to amber');
applyTheme(undefined);assert.equal(rootStyle.get('--career-accent'),'#ffb347');
assert.deepEqual(applyLocalPresentation({theme:'orchid',reticle:'reticle-diamond'}),{accent:CAREER_CATALOG.find(i=>i.id==='orchid').color,reticle:'diamond'});
assert.equal(root.dataset.reticle,'diamond');
applyLocalPresentation(null);assert.equal(rootStyle.get('--career-accent'),'#ffb347');assert.equal('reticle' in root.dataset,false);
applyLocalPresentation({theme:'mint',reticle:'reticle-gap'});resetLocalPresentation();
assert.equal(rootStyle.has('--career-accent'),false);assert.equal('reticle' in root.dataset,false,'reset returns to stylesheet defaults');
delete globalThis.document;
// Every catalog reticle shape styles the live crosshair and the armory preview.
const styleCss=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const shapes=CAREER_CATALOG.filter(i=>i.kind==='reticle').map(i=>i.reticle);
assert.deepEqual([...shapes].sort(),['bracket','chevron','diamond','dot','gap','halo']);
for(const shape of shapes){
 assert.ok(styleCss.includes(`:root[data-reticle='${shape}'] #crosshair`),`${shape} styles #crosshair`);
 assert.ok(styleCss.includes(`.vb-reticle-preview[data-reticle='${shape}'] .vb-reticle-crosshair`),`${shape} styles the reticle preview`);
}
assert.doesNotMatch(styleCss,/:root\[data-reticle='[a-z]+'\] \.ch-arm/,'root reticle rules stay scoped to #crosshair so previews keep their own shape');
const cosmeticsCss=readFileSync(new URL('../public/styles/cosmetics.css',import.meta.url),'utf8');
assert.match(cosmeticsCss,/:root \{ --career-accent: #ffb347; \}/);
assert.match(cosmeticsCss,/body:has\(#hud:not\(\.hidden\)\) \.vb-career-badge \{ display: block; \}/);
assert.match(cosmeticsCss,/#crosshair \.ch-arm, #crosshair::after/);
assert.match(cosmeticsCss,/\.vb-sb-nameplate \{/);
// Boot wiring: one ARMORY dialog, snapshot-driven reticle in a match.
const mainJs=readFileSync(new URL('../public/js/main.js',import.meta.url),'utf8');
assert.doesNotMatch(mainJs,/WeaponCustomization|weapon-customization|workshop-open|mountArmoryButton/);
assert.match(mainJs,/applyReticle\(this\._liveReticle\)/);
assert.match(mainJs,/import\('\.\/ui\/armory\/weapon-bench\.js'\)/);
console.log('Local presentation: theme accent, reticle data attribute, reset, CSS shapes for every reticle and boot wiring passed.');
