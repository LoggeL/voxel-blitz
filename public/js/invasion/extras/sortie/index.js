import { isFalke } from '../../../../../shared/invasion/flight.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { createField } from './field.js';
import { createPanel } from './panel.js';

export function create(ctx) {
  const panel=createPanel(ctx), field=createField(ctx);
  let s=null;
  ctx.fx?.registerStyle?.('sortie',{color:'#6ae6ff',width:1.55,len:58,blast:'pulse'});
  return {
    onState(state) {
      s=state?.x?.sortie??null;
      const c=ctx.app.vehicleController;
      if (c) c.sortieGun=s?.loot?.g.find(o=>!o[3])??null;
    },
    onEvent(row) {
      if (!row[0]?.startsWith?.('x_sortie_')) return;
      const [tag,a,b,c]=row, fx=ctx.fx;
      if (tag==='x_sortie_ack') {
        if (String(ctx.selfId)===a) panel.ack?.(b,c);
        return;
      }
      if (!fx) return;
      const pulse=tag==='x_sortie_plug'||tag==='x_sortie_echo';
      const i=pulse||tag==='x_sortie_gun'||tag==='x_sortie_dart'?2:1;
      const at=pulse?i:i+3, warm=tag==='x_sortie_plug'||a==='echo'||a==='stilt';
      if (!pulse) fx.tracer(row.slice(i,i+3),row.slice(at,at+3),warm?'bolt':'sortie');
      fx.sparks(...row.slice(at,at+3),pulse?18:9,{ color:warm?'#ffa72f':'#60dfff', speed:5, size:.13, life:.4 });
    },
    update(_dt,frame) {
      const t=frame.serverTime??frame.now;
      // Use the poses the player actually sees for the sight. Only the
      // server decides whether the seeker has a lock and which id it tracks.
      const c=ctx.app.vehicleController;
      if (c && isFalke(c.vehicle)) {
        const rows=c.sortieTargets??=[];
        let n=0;
        for (const u of ctx.units.units.values()) {
          if (!u.present || u.def.nav!=='air' || u.state===UNIT_STATE.DYING || !(u.hp>0)) continue;
          const row=rows[n++]??={type:'plane',team:'bravo'};
          row.id=u.id; row.name=u.def.name; row.hp=u.hp; row.x=u.x; row.y=u.y+u.def.height*.5; row.z=u.z;
          row.vx=u.vx; row.vy=u.vy; row.vz=u.vz;
        }
        rows.length=n;
      } else if (c?.sortieTargets) c.sortieTargets.length=0;
      panel.update?.(frame.now,t,s);
      field.update?.(s,t,frame.camera);
    },
    dispose() {
      const c=ctx.app.vehicleController;
      if (c) c.sortieTargets=c.sortieGun=c.falkeDock=null;
      panel.dispose?.(); field.dispose?.();
    },
  };
}
