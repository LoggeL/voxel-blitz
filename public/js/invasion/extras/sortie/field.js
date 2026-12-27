import * as models from './models.js';
import { cyan, amber, hot } from './models.js';

const hulls=['falke-1','falke-2','elster','keiler','biber','last-haul'];
const BATCH_SIZE=1024;
export function createField(ctx) {
  const T=ctx.THREE;
  if (!T?.InstancedMesh || !ctx.root) return {};
  const geom=new T.BoxGeometry(1,1,1), frame=new T.Object3D(), part=new T.Object3D();
  const color=new T.Color(), mat=new T.Matrix4(), end=new T.Vector3(), zDir=new T.Vector3(0,0,1);
  function batch(material) {
    const mesh=new T.InstancedMesh(geom,material,BATCH_SIZE);
    mesh.count=0; mesh.frustumCulled=false; mesh.visible=false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.setColorAt(0,color);
    mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    ctx.root.add(mesh);
    return mesh;
  }
  const armour=batch(new T.MeshLambertMaterial()), lamps=batch(new T.MeshBasicMaterial());
  const batches=[armour,lamps];
  function put(matrix,c,light) {
    const mesh=light?lamps:armour;
    if (mesh.count>=BATCH_SIZE) return;
    mesh.setMatrixAt(mesh.count,matrix);
    mesh.setColorAt(mesh.count++,color.setHex(c));
  }
  function base(x,y,z,yaw=0,pitch=0,roll=0,scale=1) {
    frame.position.set(x,y,z);
    frame.rotation.set(pitch,yaw,roll,'YXZ');
    frame.scale.setScalar(scale);
    frame.updateMatrix();
  }
  function box(x,y,z,w,h,d,c,light=false) {
    part.position.set(x,y,z);
    part.quaternion.identity();
    part.scale.set(w,h,d);
    part.updateMatrix();
    put(mat.multiplyMatrices(frame.matrix,part.matrix),c,light);
  }
  function line(x,y,z,a,b,c,r,tint) {
    end.set(a-x,b-y,c-z);
    const length=end.length();
    if (!(length>.001)) return;
    part.position.set((x+a)/2,(y+b)/2,(z+c)/2);
    part.quaternion.setFromUnitVectors(zDir,end.normalize());
    part.scale.set(r,r,length);
    part.updateMatrix();
    put(part.matrix,tint,true);
  }
  function beacon(x,y,z,tint,t,size=1) {
    base(x,y+.13*Math.sin(t*5),z,t,0,.7854,size);
    for (const s of [-1,1]) {
      box(s*.32,0,0,.063,.71,.067,tint,true);
      box(0,s*.32,0,.71,.063,.067,tint,true);
    }
    box(0,0,0,.12,.12,.12,tint,true);
  }
  function scene(s,time,camera) {
    const t=time*.001, gear=s?.gear, story=s?.story, loot=s?.loot;
    const c=ctx.app.vehicleController, first=c?.sightActive||c?.view?.firstPerson;
    const near=(x,z,r=220)=>!camera || (x-camera.position.x)**2+(z-camera.position.z)**2<=r*r;
    for (const id of hulls) {
      const row=ctx.app.vehicleView?.presentedRow?.(id);
      if (!row || row.hp<=0 || row.dead || row.padInactive || !near(row.x,row.z)) continue;
      const {x,y,z,yaw}=row;
      const cockpit=first&&c.vehicle?.id===id;
      base(x,y+(row.cabHeave||0),z,yaw,row.cabPitch??row.pitch,row.cabRoll??row.roll);
      switch(id) {
        case 'falke-1': case 'falke-2':
          if (!cockpit) models.falke(box,id==='falke-2');
          break;
        case 'elster': {
          if (cockpit) break;
          models.winch(box);
          const gun=loot?.g.find(o=>!o[3]);
          if (gun) {
            base(x,y+2.62,z,gun[7],gun[8],0,.87);
            models.barrel(box,gun[1]==='rail');
          }
          break;
        }
        case 'biber': if (!cockpit) models.pontoon(box,!gear?.b); break;
        case 'keiler':
          if (!cockpit) models.shield(box,gear?.k ? Math.min(1,Math.max(0,(time-gear.k)/380)) : 0,gear?.p);
          break;
        case 'last-haul':
          if (story?.t) {
            const tx=x+6*Math.sin(yaw), tz=z+6*Math.cos(yaw);
            const ty=ctx.groundAt(tx,y,tz);
            base(tx,ty,tz,yaw);
            models.trailer(box);
            base(tx,ty+1.57,tz,yaw+Math.PI);
            models.barrel(box,true);
          }
          break;
      }
    }
    const b=gear?.b;
    if (b && near(b[0],b[2])) {
      base(b[5],b[6],b[7]);
      models.latch(box,b[8]); beacon(b[5],b[6]+1.6,b[7],b[8]?amber:hot,t,.85);
      base(b[0],b[1],b[2],Math.atan2(-b[3],-b[4]));
      for (let d=4;d<=38;d+=2) for (const a of [-4,4]) box(a,.055,-d,.25,.12,.65,amber,true);
    }
    for (const [,,x,y,z] of loot?.d??[]) if (near(x,z)) beacon(x,y+1.53,z,cyan,t,1.3);
    for (const [,type,x,y,z] of loot?.d??[]) if (near(x,z)) {
      base(x,y,z,-.75,.09,.41);
      models.barrel(box,type==='rail');
    }
    for (const [,kind,,wall,x,y,z,yaw,pitch] of loot?.g??[]) if (wall && near(x,z)) {
      base(x,y,z,yaw);
      box(0,-.92,0,.81,1.49,.81,0x354752);
      box(0,-1.34,0,1.52,.53,1.52,0x596970);
      box(0,-.63,0,.94,.13,.94,cyan,true);
      base(x,y,z,yaw,pitch);
      models.barrel(box,kind==='rail');
    }
    if (story?.lost) {
      const [x,y,z]=story.lost;
      base(x,y,z,-1.04,.05,-.36); models.barrel(box,true);
      beacon(x,y+1.7,z,hot,t);
    }
    if (story?.o) {
      const [x,y,z]=story.o;
      base(x,y,z,t*.5,.1,.32,.55); models.optics(box,false);
      beacon(x,y+1.12,z,cyan,t);
    }
    if (story?.m) {
      const [x,y,z,a,b,c,target]=story.m;
      base(x,y,z,Math.atan2(x-a,z-c),.19); models.optics(box,true);
      line(x,y,z,a,b,c,target ? .09 : .042,target?cyan:amber);
    }
    if (story?.end>time) {
      const size=Math.max(.2,(story.end-time)/1000);
      for (let x=512;x<=536;x+=3) for (const z of [152,169]) {
        base(x,31.2,z); box(0,size/2,0,.16,size,.16,hot,true);
      }
    }
    const strip=s?.air;
    if (strip?.[0] && near(strip[7],strip[9],360)) {
      base(strip[7],strip[8]-.17,strip[9]); models.strip(box,t,strip[6]>time);
    }
    for (const [kind,x,y,z,a,b,c] of s?.field?.tags??[]) {
      if (!near(x,z)) continue;
      if (kind==='rope'||kind==='bare') line(x,y,z,a,b,c,kind==='rope' ? .049 : .14,kind==='rope'?cyan:hot);
      else {
        const echo=kind==='echo', tint=kind==='korken'?hot:kind==='anker'?cyan:amber;
        beacon(x,y+(echo?1:.17),z,tint,t,echo?1.46:.46);
        if (echo) {
          line(x,y,z,x,y+2.55,z,.055,tint);
          base(x,y+.11,z,t,0,0,.46+.86*((t*1.38)%1));
          for (const sign of [-1,1]) {
            box(sign,0,0,.056,.05,2,tint,true); box(0,0,sign,2,.05,.056,tint,true);
          }
        }
      }
    }
  }
  return {
    update(s,time,camera) {
      for (const b of batches) b.count=0;
      scene(s,time,camera);
      for (const b of batches) {
        b.visible=b.count>0;
        if (!b.visible) continue;
        for (const attr of [b.instanceColor,b.instanceMatrix]) {
          attr.clearUpdateRanges?.(); attr.addUpdateRange?.(0,attr.itemSize*b.count); attr.needsUpdate=true;
        }
      }
    },
    dispose() {
      for (const b of batches) {ctx.root.remove(b); b.dispose(); b.material.dispose();}
      geom.dispose();
    },
  };
}
