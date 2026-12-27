/**
 * Turns match state, inv_fx entries and the units on screen into radio lines. Pure logic on top of RadioQueue.
 *
 *   onState(state, serverNow)         state = match.conquest.invasion; serverNow in server ms or null
 *   onFx(entry)                       one inv_fx entry: [kind, ...args]
 *   onUnits(units, { camera, self })  presented UnitView records; detects first sightings
 */
import { unitDef } from '../../../../shared/invasion/units/index.js';
import { UNIT_FLAG, UNIT_STATE } from '../../../../shared/invasion/wire.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { DOCTRINE_IDS, askedForEncore, inEncore } from '../../../../shared/invasion/extras/encore.js';
import { isPosed } from '../../../../shared/invasion/extras/bestiary.js';
import { LITANIES } from '../../../../shared/invasion/extras/litany.js';

const BOSSES = new Set([INVASION_RULES.director.boss, INVASION_RULES.director.miniboss, 'basilica', 'refectory']);
/** Health marks that are called out, highest first. */
const HEALTH_MARKS = {
  abbot: [[0.5, 'boss.abbot.half'], [0.2, 'boss.abbot.low']],
  cathedral: [[0.75, 'boss.cathedral.75'], [0.5, 'boss.cathedral.50'], [0.25, 'boss.cathedral.25'], [0.1, 'boss.cathedral.10']],
};
const SIDES = { north: 'north', center: 'east', south: 'south' };
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** A unit this close counts as seen even outside the view cone (it is on top of the player). */
const NEAR = 45;
/** The halo of a band's leader can be made out from here. */
const LEADER_NEAR = 70;

const count = n => ({ left: WORDS[n] ?? String(n), Left: (WORDS[n] ?? String(n)).replace(/^./, c => c.toUpperCase()) });
/** What a warband does that the radio calls out (server: units/squads/index.js). */
const BAND_CALLS = new Set(['flank', 'retreat', 'disorder']);
const BARRAGES = new Set(['creep', 'hunt', 'guns', 'box']);
const EXTRA_CALLS = new Set(['bell', 'freight', 'decoys', 'hornets']);
const over = phase => phase === 'victory' || phase === 'defeat';
/** How far away a unit of this size is recognisable. */
export const sightRange = def => Math.min(260, 85 + (def.height ?? 2) * 25);

export class RadioTriggers {
  /** `ally`: { selfId(), callsign(botId) } of the match, for the lines of the allied soldiers. */
  constructor(queue, { now = () => performance.now(), ally = null } = {}) {
    this.queue = queue;
    this.now = now;
    this.ally = ally;
    this.reset();
  }

  reset() {
    this.prev = null;
    this.sighted = new Set();
    this.bosses = new Map();   // unit id -> { marks: Set, lost: Set }
    this.soonFor = -1;
    this.reclaimFor = -1;
    this.peak = 0;             // highest capture of the front post since it was last clear
  }

  say(id, options) {
    return this.queue.push(id, this.now(), options);
  }

  onState(state, serverNow = null) {
    if (!state || typeof state !== 'object' || typeof state.phase !== 'string') return;
    let prev = this.prev;
    const next = { phase: state.phase, wave: state.wave | 0, waves: state.waves | 0 || INVASION_RULES.waves, encore: inEncore(state),
      front: state.front | 0, lines: (state.lines ?? []).map(l => ({ n: l.n, name: l.name, state: l.state, capture: +l.capture || 0 })) };
    // A rematch in the same room starts over.
    if (prev && next.phase === 'build' && next.wave === 0 && (over(prev.phase) || prev.wave > 0)) {
      this.reset();
      this.queue.reset();
      prev = null;
    }
    this.prev = next;
    const front = next.lines.find(l => l.n === next.front) ?? null;

    if (!prev) {
      if (over(next.phase)) return;
      const fresh = next.phase === 'build' && next.wave === 0;
      this.say(fresh ? 'match.start' : 'match.join', { vars: { n: next.front, name: front?.name } });
      // What was already broken or burning before this client arrived is not news.
      if (state.boss) this._boss(state.boss, false);
      if (front) this.peak = front.capture;
      return;
    }

    if (over(next.phase)) {
      if (!over(prev.phase)) this.say(next.encore ? 'encore.held' : next.phase, { key: 'outcome', exclusive: true, vars: { wave: next.wave, waves: next.waves } });
      return;
    }

    if (next.phase === 'assault' && (prev.phase !== 'assault' || next.wave !== prev.wave)) this._waveStart(next.wave);
    if (next.phase === 'build' && prev.phase === 'assault') {
      const coming = next.wave + 1;
      this.queue.drop(entry => entry.id.startsWith('wave.') || entry.id === 'breach' || entry.id.startsWith('post.'));
      // After the last wave the radio has a better question (encore.ask).
      if (!askedForEncore(state)) this.say('wave.clear', { key: `clear:${next.wave}`, vars: { wave: next.wave } });
      if (coming <= next.waves) this._intel(coming);
    }
    if (next.phase === 'build' && Number.isFinite(serverNow) && Number.isFinite(state.phaseEndsAt) && !askedForEncore(state)) {
      const seconds = (state.phaseEndsAt - serverNow) / 1000;
      if (seconds <= 10.5 && seconds >= 3 && this.soonFor !== next.wave + 1) {
        this.soonFor = next.wave + 1;
        this.say('wave.soon', { key: `soon:${this.soonFor}`, vars: { s: Math.min(10, Math.round(seconds)) } });
      }
    }

    if (next.front > prev.front) {
      this._lineLost(next.front - 1, next.front, next.lines);
      this.peak = 0;
    } else if (next.front < prev.front) {
      if (front && front.state !== 'lost') {
        this.queue.drop(entry => entry.id === 'line.reclaim');
        this.say('line.retaken', { key: `retaken:${next.front}`, cooldown: 10000, vars: { n: next.front, name: front.name } });
      }
      this.peak = 0;
    } else if (front && front.state !== 'lost') {
      this._post(front, prev.lines.find(l => l.n === front.n) ?? null);
    }

    if (next.phase === 'build' && this.reclaimFor !== next.wave) {
      const lost = next.lines.find(l => l.n === next.front - 1);
      if (lost?.state === 'lost' && lost.capture < 0.97) {
        this.reclaimFor = next.wave;
        this.say('line.reclaim', { key: `reclaim:${lost.n}`, vars: { n: lost.n, name: lost.name } });
      }
    }

    if (state.boss) this._boss(state.boss, true);
  }

  _waveStart(wave) {
    this.queue.drop(entry => entry.id.startsWith('intel.') || entry.id === 'wave.soon' || entry.id === 'wave.clear');
    const id = `wave.${wave}`;
    this.say(this.queue.lines[id] ? id : wave > 12 ? 'encore.wave' : 'wave.generic', { key: `wave:${wave}`, cooldown: 30000, vars: { wave } });
  }

  _intel(wave) {
    const id = `intel.${wave}`;
    this.say(this.queue.lines[id] ? id : 'intel.generic', { key: `intel:${wave}`, cooldown: 30000, vars: { wave } });
  }

  _lineLost(lost, fallback, lines) {
    const gone = lines?.find(l => l.n === lost), to = lines?.find(l => l.n === fallback);
    if (!gone || !to) return;
    this.queue.drop(entry => entry.id.startsWith('post.') || entry.id === 'breach');
    const last = fallback >= INVASION_RULES.lines;
    this.say(last ? 'line.lost.last' : 'line.lost', { key: `lost:${lost}`, cooldown: 15000,
      vars: { n: lost, name: gone.name, next: fallback, nextName: to.name } });
  }

  _post(front, before) {
    const n = front.n, vars = { n, name: front.name };
    this.peak = Math.max(this.peak, front.capture);
    const was = before?.state ?? 'held';
    if (front.state === 'contested' && was === 'held') this.say('post.attack', { key: `post:${n}`, cooldown: 30000, vars });
    if (front.capture >= 0.8) {
      this.queue.drop(entry => entry.id === 'post.attack' || entry.id === 'post.half');
      this.say('post.critical', { key: `post.critical:${n}`, cooldown: 30000, vars });
    } else if (front.capture >= 0.5 && (before?.capture ?? 0) < front.capture) {
      this.say('post.half', { key: `post.half:${n}`, cooldown: 45000, vars });
    }
    if (front.state === 'held' && was === 'contested') {
      this.queue.drop(entry => entry.id === 'post.attack' || entry.id === 'post.half' || entry.id === 'post.critical');
      if (this.peak >= 0.25) this.say('post.clear', { key: `post.clear:${n}`, cooldown: 30000, vars });
      this.peak = 0;
    }
  }

  /** Boss arrival, health marks and broken parts, from state.boss. */
  _boss(boss, announce) {
    const id = String(boss.name ?? '').toLowerCase();
    if (!BOSSES.has(id)) return;
    let record = this.bosses.get(id);
    const fresh = !record;
    if (fresh) {
      record = { marks: new Set(), lost: new Set() };
      this.bosses.set(id, record);
      if (announce && !this.sighted.has(id)) this.say(`sight.${id}`, { key: `sight:${id}` });
      this.sighted.add(id);
    }
    const quiet = !announce;
    const ratio = boss.maxHp > 0 ? boss.hp / boss.maxHp : 1;
    let call = null;
    for (const [mark, line] of HEALTH_MARKS[id] ?? []) {
      if (ratio > mark || record.marks.has(mark)) continue;
      record.marks.add(mark);
      call = line;   // several marks passed at once: only the lowest is called
    }
    if (call && !quiet && ratio > 0) {
      this.queue.drop(entry => entry.key.startsWith(`boss.hp:${id}`));
      this.say(call, { key: `boss.hp:${id}:${call}` });
    }

    let knees = 0, turrets = 0, kneesUp = 0, turretsUp = 0, kneeFell = false, turretFell = false;
    for (const part of boss.parts ?? []) {
      const knee = String(part.id).startsWith('knee'), turret = String(part.id).startsWith('turret');
      if (knee) { knees++; if (part.alive) kneesUp++; }
      if (turret) { turrets++; if (part.alive) turretsUp++; }
      if (part.alive || record.lost.has(part.id)) continue;
      record.lost.add(part.id);
      kneeFell ||= knee;
      turretFell ||= turret;
    }
    if (quiet || id !== 'cathedral') return;
    if (kneeFell && knees) {
      this.queue.drop(entry => entry.id === 'boss.cathedral.knee');
      if (kneesUp === 0) this.say('boss.cathedral.heart');
      else this.say('boss.cathedral.knee', { key: `boss.knee:${kneesUp}`, vars: count(kneesUp) });
    }
    if (turretFell && turrets) {
      this.queue.drop(entry => entry.id === 'boss.cathedral.turret');
      if (turretsUp === 0) this.say('boss.cathedral.turrets');
      else this.say('boss.cathedral.turret', { key: `boss.turret:${turretsUp}`, vars: count(turretsUp) });
    }
  }

  onFx(entry) {
    const prev = this.prev;
    if (!Array.isArray(entry) || !prev || over(prev.phase)) return;
    switch (entry[0]) {
      case 'wave':
        if (entry[2] === 'assault' && entry[1] > 0) this._waveStart(entry[1] | 0);
        break;
      case 'line':
        if (entry[2] === 'lost' && entry[1] < INVASION_RULES.lines) this._lineLost(entry[1] | 0, (entry[1] | 0) + 1, prev.lines);
        break;
      case 'breach': {
        const n = entry[1] | 0, side = SIDES[entry[2]];
        // Walls still falling on a line that is already lost are not news.
        if (!side || n < prev.front) break;
        this.say('breach', { key: `breach:${n}:${side}`, cooldown: 20000, vars: { n, side } });
        break;
      }
      case 'death': {
        const id = unitDef(entry[2])?.id;
        if (!BOSSES.has(id)) break;
        this.queue.drop(e => e.key.startsWith(`boss.hp:${id}`) || e.key === `sight:${id}` || (id === 'cathedral' && e.id.startsWith('boss.cathedral.')));
        this.say(`boss.${id}.down`, { key: `boss.down:${id}`, cooldown: 15000 });
        // In the encore she has sisters, and each one is announced.
        if (prev.encore) { this.bosses.delete(id); this.sighted.delete(id); }
        break;
      }
      // [band, what, leader, x, y, z, units]: only what the squad can act on.
      case 'band': if (BAND_CALLS.has(entry[1])) this.say(`band.${entry[1]}`, { key: `band.${entry[1]}`, cooldown: 45000 }); break;
      // [barrage, pattern, side, x, z, shells]: what the shells are about to do, and the way out.
      case 'barrage': this.say(BARRAGES.has(entry[1]) ? `barrage.${entry[1]}` : 'barrage.creep', { key: 'barrage', cooldown: 16000, vars: { side: SIDES[entry[2]] ?? 'east' } }); break;
      // Extra `bertha`: [.., shells], [.., shell], [.., serial, shell], [.., kills, parts, shell].
      case 'x_bertha_ready': this.say('bertha.ready', { key: 'bertha.ready', cooldown: 30000 }); break;
      case 'x_bertha_shell': this.say(entry[1] === 1 ? 'bertha.shell.shovel' : 'bertha.shell.bell', { key: `bertha.shell:${entry[1]}`, cooldown: 60000 }); break;
      case 'x_bertha_lay':
        this.queue.drop(e => e.key === 'bertha.ready');
        this.say('bertha.fire', { key: 'bertha.fire', cooldown: 5000 });
        break;
      case 'x_bertha_toll': {
        const n = entry[1] | 0;
        this.say(n >= 10 ? 'bertha.toll.many' : n > 0 ? 'bertha.toll.some' : 'bertha.toll.none', { key: 'bertha.toll', cooldown: 5000, vars: n ? { n } : {} });
        break;
      }
      // The walking kitchen (extras/strider): down on its knees, the first tray, the boiler set off from its roof.
      case 'custom': if (entry[3] === 'kneel' && unitDef(entry[2])?.id === 'refectory') this.say('boss.refectory.kneel', { key: 'refectory.kneel', cooldown: 25000 });
        else if (entry[3] === 'serve' && entry[4] === 0) this.say('boss.refectory.serve', { key: 'refectory.serve', cooldown: 90000 });
        break;
      case 'x_strider_blow': this.say('boss.refectory.blow', { key: 'refectory.blow', cooldown: 10000 }); break;
      // [x_litany_next, index, wave]: the rule of the wave to come (extras/litany).
      case 'x_litany_next': { const def = LITANIES[entry[1]]; if (def) this.say(`litany.${def.id}`, { key: `litany:${entry[2]}`, cooldown: 20000 }); break; }
      case 'x_litany_halt': this.say('litany.halt', { key: 'litany.halt', cooldown: 45000 }); break;
      case 'x_litany_done': this.say('litany.done', { key: 'litany.done', cooldown: 60000 }); break;
      case 'reserves': this.say('reserves', { key: 'reserves', cooldown: 60000 }); break;
      // Relics (extras/relics): out of a wreck always (not one that somebody put down at their feet), the rest now and then.
      case 'x_relics_drop': if (Math.hypot(entry[3] - entry[6], entry[5] - entry[8]) > 1.2) this.say('relic.drop', { key: 'relic.drop', cooldown: 20000 }); break;
      case 'x_relics_take': this.say('relic.taken', { key: 'relic.taken', cooldown: 90000 }); break;
      case 'x_relics_far': if (entry[2] >= 32) this.say('relic.far', { key: 'relic.far', cooldown: 70000 }); break;
      case 'x_relics_chord': this.say('relic.chord', { key: 'relic.chord', cooldown: 90000 }); break;
      case 'ally': this._ally(entry); break;
      // The style meter (extras/overkill/): somebody has all stops out, or the whole line has.
      case 'x_overkill_stops': this.say('overkill.stops', { key: 'overkill', cooldown: 150000 }); break;
      case 'x_overkill_tutti': this.say('overkill.tutti', { key: 'overkill.tutti', cooldown: 60000 }); break;
      // The extra `encore`: [vote, kind, ms], [doctrine, index, votes, of], [go, wave, votes, of].
      case 'x_encore_vote': this.say(entry[1] ? 'encore.ask' : 'doctrine.ask', { key: 'encore:ask' }); break;
      case 'x_encore_doctrine': if (DOCTRINE_IDS[entry[1]]) this.say(`doctrine.${DOCTRINE_IDS[entry[1]]}`, { key: 'encore:doctrine' }); break;
      case 'x_encore_go': this.say('encore.go', { key: 'encore:go' }); break;
      case 'x_encore_scorch': this.say('doctrine.scorch', { key: 'encore:scorch' }); break;
      // The bestiary (server/modes/conquest/invasion/extras/bestiary): what a team should do about it, once in a while.
      case 'x_bestiary_planted': this.say(entry[2] ? 'bestiary.mimic.first' : 'bestiary.mimic', { key: 'bestiary.mimic', cooldown: 60000 }); break;
      case 'x_bestiary_caught': if (entry[2]) this.say('bestiary.mimic.caught', { key: 'bestiary.caught', cooldown: 60000 }); break;
      case 'x_bestiary_rob': this.say(entry[6] ? 'bestiary.tithe.post' : 'bestiary.tithe.rob', { key: 'bestiary.rob', cooldown: 45000, vars: { n: entry[2] | 0 } }); break;
      case 'x_bestiary_away': if (entry[2] > 0) this.say('bestiary.tithe.away', { key: 'bestiary.away', cooldown: 30000, vars: { n: entry[2] | 0 } }); break;
      case 'x_bestiary_burst': this.queue.drop(e => e.key === 'bestiary.rob'); this.say('bestiary.tithe.burst', { key: 'bestiary.burst', cooldown: 45000, vars: { n: entry[4] | 0 } }); break;
      case 'x_bestiary_snap': this.say('bestiary.rosary.snap', { key: 'bestiary.snap', cooldown: 45000 }); break;
      case 'x_bestiary_coil': this.say('bestiary.rosary.coil', { key: 'bestiary.coil', cooldown: 60000 }); break;
      // Contraptions: the first of each kind in a while is worth a word.
      case 'x_contraptions_fly': this.say('contraptions.fling', { key: 'contraptions.fling', cooldown: 90000 }); break;
      case 'x_contraptions_fall': if (entry[4] === 2) this.say('contraptions.splash', { key: 'contraptions.splash', cooldown: 90000 }); break;
      case 'x_contraptions_jam': this.say('contraptions.jam', { key: 'contraptions.jam', cooldown: 60000 }); break;
      case 'x_contraptions_choke': this.say('contraptions.choke', { key: 'contraptions.choke', cooldown: 45000 }); break;
      case 'x_contraptions_hit': this.say('contraptions.swing', { key: 'contraptions.swing', cooldown: 90000 }); break;
      case 'x_contraptions_topple': this.say('contraptions.topple', { key: 'contraptions.topple', cooldown: 20000 }); break;
      case 'x_contraptions_throw': this.say('contraptions.throw', { key: 'contraptions.throw', cooldown: 90000 }); break;
      case 'x_contraptions_empty': this.say('contraptions.empty', { key: 'contraptions.empty', cooldown: 60000 }); break;
      case 'x_contraptions_sender': this.say('contraptions.sender', { key: 'contraptions.sender', cooldown: 60000 }); break;
      // The extra support calls: ['call', id, ...] when one is placed, then what became of it.
      case 'call': if (EXTRA_CALLS.has(entry[1])) this.say(`call.${entry[1]}`, { key: `call.${entry[1]}`, cooldown: 25000 }); break;
      case 'sup_bellx': this.say('call.bell.burst', { key: 'call.bell.burst', cooldown: 60000 }); break;
      case 'sup_late': this.say('call.freight.late', { key: 'call.freight.late', cooldown: 25000 }); break;
      case 'sup_bonk': this.say('call.freight.bonk', { key: 'call.freight.bonk', cooldown: 40000 }); break;
      case 'sup_derail': this.say('call.freight.derail', { key: 'call.freight.derail', cooldown: 25000 }); break;
      case 'sup_decoytank': this.say('call.decoys.tank', { key: 'call.decoys.tank', cooldown: 40000 }); break;
      // The organ airship (shared/invasion/extras/airship.js).
      case 'x_airship_come':
        this.say(this.sighted.has('evensong') ? 'airship.again' : 'sight.evensong', { key: 'sight:evensong', cooldown: 20000 });
        this.sighted.add('evensong');
        break;
      case 'x_airship_rack': if (entry[1]) this.say('airship.bells', { key: 'airship.bells', cooldown: 45000 }); break;
      case 'x_airship_mark': if (String(entry[1]) === String(this.ally?.selfId?.() ?? '')) this.say('airship.mark', { key: 'airship.mark', cooldown: 40000 }); break;
      case 'x_airship_ropes': case 'x_airship_leak': case 'x_airship_inside': case 'x_airship_cook': case 'x_airship_crash': case 'x_airship_out': {
        const id = `airship.${entry[0].slice(10)}`;
        this.say(id, { key: id, cooldown: 60000 });
        break;
      }
      case 'x_airship_down':
        this.queue.drop(e => e.id.startsWith('airship.') || e.id === 'sight.evensong');
        this.say('airship.down', { key: 'airship.down', cooldown: 20000 });
        break;
      // The battleships (shared/invasion/extras/flagship.js).
      case 'x_flagship_come':
        this.say(this.sighted.has('requiem') ? 'flagship.more' : 'sight.requiem', { key: 'sight:requiem', cooldown: 12000 });
        this.sighted.add('requiem');
        break;
      case 'x_flagship_eye': this.say('flagship.eye', { key: 'flagship.eye', cooldown: 30000 }); break;
      case 'x_flagship_blind': case 'x_flagship_near': case 'x_flagship_lost': {
        const id = `flagship.${entry[0].slice(11)}`;
        this.queue.drop(e => e.id === 'flagship.eye');
        this.say(id, { key: id, cooldown: 50000 });
        break;
      }
      case 'x_flagship_down':
        this.queue.drop(e => e.id.startsWith('flagship.') || e.id === 'sight.requiem');
        this.say('flagship.down', { key: 'flagship.down', cooldown: 20000 });
        break;
      default: break;
    }
  }

  /** ['ally', bot id, line, listener id | '', ...args]: answers reach only the player they are for. */
  _ally([, bot, line, to, a, b]) {
    if (to && String(to) !== String(this.ally?.selfId?.() ?? '')) return;
    const vars = {};
    if (line === 'heavy') { vars.unit = unitDef(a)?.name; vars.side = SIDES[b]; }
    else if (line === 'order.focus') vars.unit = unitDef(a)?.name;
    else if (line === 'breach') vars.side = SIDES[a];
    const answer = !!to;
    // One subject at a time: a newer answer replaces the one still waiting.
    this.say(`ally.${line}`, { key: answer ? 'ally:answer' : `ally:${line}`, vars, call: this.ally?.callsign?.(bot) ?? 'ALLY' });
  }

  onUnits(units, { camera = null, self = null } = {}) {
    const prev = this.prev;
    if (!prev || over(prev.phase)) return;
    if (self && self.state !== undefined && self.state !== 'alive') return;
    const eye = camera?.position ?? self;
    if (!eye || !Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return;
    for (const unit of units) {
      const def = unit?.def, id = def?.id;
      if (!id || !unit.present || unit.state === UNIT_STATE.DYING || isPosed(id, unit.flags)) continue;
      const distance = Math.hypot(unit.x - eye.x, unit.z - eye.z);
      if ((unit.flags & 1) && unit.visible && distance < LEADER_NEAR && !this.sighted.has('leader')
        && this.say('sight.leader', { key: 'sight:leader', onDrop: () => this.sighted.delete('leader') })) this.sighted.add('leader');
      // A scrambling VESPER only hunts a pilot. Its banner names the jet
      // under attack. Save the road warning for a real strafing run.
      if (id === 'vesper' && (unit.flags & UNIT_FLAG.markA)) continue;
      if (this.sighted.has(id)) continue;
      if (!(distance < NEAR || (unit.visible && distance < sightRange(def)))) continue;
      // A line that never made it on air (queue full, too old) may be called at a later sighting.
      if (this.say(`sight.${id}`, { key: `sight:${id}`, onDrop: () => this.sighted.delete(id) })) this.sighted.add(id);
    }
  }
}
