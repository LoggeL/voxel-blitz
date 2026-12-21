// Warbands. Units released together fight together: a line of WARDENs with rifles behind it, runners that go
// wide, and a leader who gives the signals. The band only steers: which way a unit walks, how fast, when it
// breaks off. What a unit does within reach of a defender stays its own behavior's business.
//
//   march     the line steps out side by side, runners keep its pace
//   stage     near the post: rifles pin the defenders down, runners go around the post to its flank
//   assault   the leader's signal: both sides at once
//   (breach)  a wall falls: the nearest bands pour through the gap
//   (hunt)    shots from somebody nobody sees: the runners go where they came from
//   retreat   shot to pieces while led: back along its own trail under smoke, wait, merge, come again. Once.
//   disorder  the leader falls: the band reels, forgets its orders and gets no new ones for a while
//
// Every order ends by itself (a deadline, a lack of headway), and without one a unit follows the flow field as ever.
// Bands of the last few units, of a front that has just fallen, or under EMP have no orders at all.
// fx: ['band', what, leader number or 0, x, y, z, units]; the unit row carries SQUAD_FLAG bits.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { clamp, flat, round2 } from '../util.js';
import { PathFinder } from './path.js';
import { RANK, ROLES, SQUAD, SQUAD_FLAG } from './rules.js';

export { ROLES, SQUAD, SQUAD_FLAG } from './rules.js';

const passable = field => id => id >= 0 && field.cost[id] < 1e8;

export class SquadSystem {
  constructor(system) {
    this.system = system;
    this.policy = system.policy;
    this.paths = new PathFinder(() => this.policy.structures ?? null);
    this.reset();
  }

  reset() {
    this.bands = [];
    this.next = 1;
    this.turn = 0;
    this.breaches = [];
    this.walls = new Map();
    this.wallsAt = 0;
    this.wallsVersion = -1;
    this.line = undefined;
    this.paths.reset();
  }

  get api() { return this.system.api; }
  /** The band of `u`, or null. */
  of(u) { return u.squad?.band ?? null; }

  // --- forming ---------------------------------------------------------------------------

  onSpawn(u) {
    const role = ROLES[u.type];
    if (!role || u.def.static) return;
    const now = this.system.now, F = SQUAD.form;
    let band = null;
    for (let i = this.bands.length - 1; i >= 0 && !band; i--) {
      const b = this.bands[i];
      if (now - b.formedAt <= F.ms && b.units.length < F.size && b.phase === 'march' && Math.hypot(b.x - u.x, b.z - u.z) <= F.radius) band = b;
    }
    if (!band) {
      band = { id: this.next++, formedAt: now, x: u.x, z: u.z, units: [], peak: 0, leader: null, led: 0,
        phase: 'march', until: 0, planAt: now + F.ms + (this.next % 5) * 60, r: Infinity,
        trail: [], losses: [], blasts: 0, blastAt: 0, spreadUntil: 0, disorderUntil: 0,
        contact: null, unseen: 0, unseenAt: 0, focus: null, focusAt: 0, focusHurt: 0,
        flanks: 0, flankAt: 0, tries: 0, side: 0, job: null, move: null, breachId: 0, retreats: 0 };
      this.bands.push(band);
    }
    band.units.push(u);
    band.peak = Math.max(band.peak, band.units.length);
    u.squad = { band, role, pace: 1, px: 0, pz: 0, hold: false, suppress: false, push: false,
      path: null, i: 0, balked: 0, kind: null, until: 0, speed: 1, engage: 0, there: false, bannedUntil: 0,
      seenAt: 0, x: u.x, z: u.z, at: 0, dodgeUntil: 0, dodgeAt: 0, dx: 0, dz: 0, fx: 0, fz: 0 };
  }

  /** Bits for the unit row. */
  flags(u) {
    const sq = u.squad;
    if (!sq) return 0;
    return (sq.band.leader === u ? SQUAD_FLAG.leader : 0) | (sq.band.disorderUntil > this.system.now ? SQUAD_FLAG.disorder : 0)
      | (sq.band.phase === 'retreat' && sq.kind === 'retreat' ? SQUAD_FLAG.retreat : 0);
  }

  _fx(band, what) {
    const at = band.leader?.alive ? band.leader : band.units[0] ?? band;
    this.api.fx('band', what, band.leader?.alive ? band.leader.n : 0, round2(at.x), round2(at.y ?? 0), round2(at.z), band.units.length);
  }

  // --- what happens to them ---------------------------------------------------------------

  /** `u` took `amount` from `hit` (UnitSystem.damage). */
  onHurt(u, hit, amount) {
    const sq = u.squad, by = hit.attacker, now = this.system.now;
    if (!sq || !(amount > 0) || !by || by.unitBody || !Number.isFinite(by.x)) return;
    const band = sq.band;
    // Whoever hurts the band most draws its fire.
    const id = String(by.id), kept = band.focusHurt * Math.max(0, 1 - (now - band.focusAt) / 6000);
    if (band.focus === id) band.focusHurt = kept + amount;
    else if (amount > kept) { band.focus = id; band.focusHurt = amount; }
    if (band.focus === id) band.focusAt = now;
    if (hit.cls === 'fire' || hit.cls === 'collision') return;
    // They know the direction of the shot, not where the man has gone since.
    band.contact = { x: by.x, y: by.y, z: by.z, at: now };
    if (!u.data._enemy?.target) {
      if (now - band.unseenAt > SQUAD.hunt.forgetMs) band.unseen = 0;
      band.unseen++;
      band.unseenAt = now;
    }
    this._dodge(u, sq, hit, by, now);
  }

  _dodge(u, sq, hit, by, now) {
    const D = SQUAD.dodge;
    if (hit.explosive || now < sq.dodgeAt || u.motion || !D.types.includes(u.type)) return;
    if (u.state !== UNIT_STATE.IDLE && u.state !== UNIT_STATE.MOVE) return;
    const dx = by.x - u.x, dz = by.z - u.z, d = Math.hypot(dx, dz);
    if (d < D.near) return;
    const rand = this.system.rand();
    sq.dodgeAt = now + D.everyMs[0] + (D.everyMs[1] - D.everyMs[0]) * rand;
    if (rand > D.chance) return;
    const side = rand * 97 % 1 < 0.5 ? -1 : 1;
    sq.dodgeUntil = now + D.ms;
    sq.dx = -dz / d * side; sq.dz = dx / d * side;
    sq.fx = by.x; sq.fz = by.z;
  }

  onDeath(u, { silent = false } = {}) {
    const sq = u.squad;
    if (!sq) return;
    const band = sq.band, now = this.system.now, i = band.units.indexOf(u);
    if (i >= 0) band.units.splice(i, 1);
    if (silent) { if (band.leader === u) band.leader = null; return; }
    band.losses.push(now);
    if (band.losses.length > 12) band.losses.shift();
    if (u.lastHit?.explosive) {
      const L = SQUAD.lanes;
      band.blasts = now - band.blastAt < L.blastMs ? band.blasts + 1 : 1;
      band.blastAt = now;
      if (band.blasts >= L.blasts) band.spreadUntil = now + L.spreadMs;
    }
    if (band.leader === u) this._disorder(band, u, now);
  }

  _disorder(band, dead, now) {
    const D = SQUAD.disorder, api = this.api;
    band.leader = null;
    if (band.units.length < 2) return;
    band.disorderUntil = now + D.ms;
    band.phase = 'loose';
    band.until = band.disorderUntil;
    band.job = null;
    api.fx('band', 'disorder', dead.n, round2(dead.x), round2(dead.y), round2(dead.z), band.units.length);
    for (const o of band.units) {
      if (!o.alive || flat(o, dead) > D.radius) continue;
      this._release(o.squad);
      o.squad.hold = o.squad.suppress = o.squad.push = false;
      api.speedMul(o, 'disorder', D.pace, D.ms);
      if (!o.motion && !o.data._emp && o.def.armor !== 'heavy') api.stagger(o, D.reel[0] + (D.reel[1] - D.reel[0]) * this.system.rand());
    }
  }

  // --- one step ---------------------------------------------------------------------------

  step() {
    const now = this.system.now;
    if (!this.bands.length) return;
    this.paths.step();
    this._watchWalls(now);
    const line = this.policy.lines.front;
    if (line !== this.line) {
      // A post fell or was taken back: everybody marches on the next one by the flow field first.
      this.line = line;
      for (const band of this.bands) this._drop(band);
    }
    const bands = this.bands;
    for (let n = 0, done = 0; n < bands.length && done < SQUAD.perStep; n++) {
      this.turn = (this.turn + 1) % bands.length;
      const band = bands[this.turn];
      if (now < band.planAt) continue;
      band.planAt = now + SQUAD.planMs;
      done++;
      if (!band.units.length) { bands.splice(this.turn, 1); continue; }
      this._plan(band, now);
    }
  }

  /** Walls that came down since the last look, as gaps to go through. Sold and moved ones do not count. */
  _watchWalls(now) {
    const all = this.policy.structures;
    if (!all || now < this.wallsAt || all.version === this.wallsVersion) return;
    this.wallsAt = now + 250;
    this.wallsVersion = all.version;
    for (const [id, s] of this.walls) {
      if (all.get(id)) continue;
      this.walls.delete(id);
      if (!(s.hp <= 0)) continue;
      const b = s.bounds;
      this.breaches.push({ id: this.next++, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, at: now });
      if (this.breaches.length > 6) this.breaches.shift();
    }
    for (const s of all.items.values()) if (s.def.breach) this.walls.set(s.id, s);
  }

  _release(sq) {
    sq.path = null;
    sq.kind = null;
    sq.there = false;
  }

  _drop(band) {
    band.job = null;
    band.phase = 'march';
    band.contact = null;
    band.trail.length = 0;
    band.flanks = 0;
    band.r = Infinity;
    for (const u of band.units) {
      const sq = u.squad;
      this._release(sq);
      sq.pace = 1; sq.px = sq.pz = 0; sq.hold = sq.suppress = sq.push = false;
    }
  }

  _plan(band, now) {
    const units = band.units, post = this.api.objective();
    if (units.length < SQUAD.least || this.system.stragglers.active) {
      if (band.phase !== 'loose') { this._drop(band); band.phase = 'loose'; }
      return;
    }
    if (band.phase === 'loose' && now >= band.until) band.phase = 'march';
    if (!band.leader && now >= band.disorderUntil && band.led < 2 && units.length >= SQUAD.leaderFrom) this._appoint(band);

    // Where the line stands (the runners' whereabouts do not count unless there is nobody else).
    let n = 0, x = 0, z = 0, sees = false;
    for (const u of units) {
      if (u.data._enemy?.target) sees = true;
      if (u.squad.role === 'flank' || u.squad.role === 'swarm') continue;
      n++; x += u.x; z += u.z;
    }
    if (!n) for (const u of units) { n++; x += u.x; z += u.z; }
    band.x = x /= n; band.z = z /= n;
    const r = band.r = Math.hypot(x - post.x, z - post.z);
    if (sees) this._sighting(band, now);

    if (band.job?.done) this._setOut(band, now);
    if (band.phase === 'retreat') { this._retreating(band, now); return; }
    if (now >= band.disorderUntil && band.leader && this._mayBreakOff(band, now, r) && this._breakOff(band, now, post)) return;

    if (band.phase !== 'loose') {
      this._breach(band, now, post, r);
      this._hunt(band, now);
      const near = r <= SQUAD.contact || sees || (band.contact && now - band.contact.at < 2000);
      if (band.phase === 'march' && near) this._flank(band, now, post, r);
      else if (band.phase === 'stage') this._staged(band, now);
      else if (band.phase === 'assault' && now >= band.until) band.phase = 'march';
    }
    this._formation(band, now, post, r);
  }

  /** The band's eyes: remember where a defender one of them sees stands. */
  _sighting(band, now) {
    for (const u of band.units) {
      const t = u.data._enemy?.target;
      if (!t || t.kind === 'structure') continue;
      band.contact = { x: t.ref.x, y: t.ref.y, z: t.ref.z, at: now };
      band.unseen = 0;
      return;
    }
  }

  _appoint(band) {
    let best = null, least = 0;
    for (const u of band.units) {
      const rank = (RANK[u.type] ?? 0) + (u.elite && RANK[u.type] ? 10 : 0);
      if (rank > least) { least = rank; best = u; }
    }
    if (!best) return;
    band.leader = best;
    band.led++;
    this._fx(band, 'lead');
  }

  // --- the march ----------------------------------------------------------------------------

  /** Pace and lane of everybody who has no way of his own. */
  _formation(band, now, post, r) {
    const M = SQUAD.march, L = SQUAD.lanes, loose = band.phase === 'loose', far = r > M.far;
    let line = Infinity, abreast = 0, screens = 0, door = 0;
    for (const u of band.units) {
      const role = u.squad.role;
      if (role === 'screen') { screens++; door += Math.hypot(u.x - post.x, u.z - post.z); }
      if (role === 'base' || role === 'screen') line = Math.min(line, u.def.speed);
      if (role !== 'flank') abreast++;
    }
    const d = r || 1, ax = -(post.z - band.z) / d, az = (post.x - band.x) / d;
    const gap = now < band.spreadUntil ? L.spread : L.gap, half = Math.min(L.half, (abreast - 1) / 2 * gap);
    // Behind the doors: as long as nothing bursts among them, the rifles share the lanes of the WARDENs.
    const screened = screens > 0 && abreast > screens && now >= band.spreadUntil, S = SQUAD.screen;
    door /= screens || 1;
    let slot = 0, screen = 0, follower = 0;
    for (const u of band.units) {
      const sq = u.squad;
      sq.push = band.phase === 'assault';
      sq.suppress = sq.role === 'base' && (band.phase === 'stage' || band.phase === 'assault') && !!band.contact && now - band.contact.at < SQUAD.contactMs;
      sq.hold = false;
      if (loose) { sq.pace = 1; sq.px = sq.pz = 0; continue; }
      const runner = sq.role === 'flank', mine = Math.hypot(u.x - post.x, u.z - post.z), ahead = r - mine;
      // The line waits in range for the signal; whoever is on the post already stays there.
      if (band.phase === 'stage' && (sq.role === 'base' || sq.role === 'screen')) sq.hold = mine < SQUAD.flank.line + (u.n % 4) * 1.5 && mine > post.radius;
      let pace = 1;
      if (band.phase === 'assault') pace = SQUAD.assault.pace;
      else if (far || (runner && band.phase === 'march')) {
        pace = runner && line < Infinity ? Math.min(1, line * M.match / u.def.speed) : far && sq.role !== 'swarm' ? M.hurry : 1;
        if (sq.role !== 'swarm') pace = clamp(pace * (1 - clamp(ahead * M.gain, -0.35, 0.5)), runner ? 0.3 : M.least, M.most);
      }
      // Nobody the doors should cover walks past them.
      if (screened && sq.role === 'base' && mine > SQUAD.flank.line && mine < door + S.behind) pace = Math.min(pace, S.pace);
      sq.pace = pace;
      if (runner || mine < L.until || abreast < 3) { sq.px = sq.pz = 0; continue; }
      let want;
      if (screened) {
        const n = sq.role === 'screen' ? screen++ : follower++, lane = ((n % screens) - (screens - 1) / 2) * S.lane;
        want = sq.role === 'screen' ? lane : lane + ((n / screens | 0) % 3 - 1) * S.file;
      } else want = clamp((slot++ - (abreast - 1) / 2) * gap, -half, half);
      const push = clamp((want - ((u.x - band.x) * ax + (u.z - band.z) * az)) / 4, -1, 1) * L.push;
      sq.px = ax * push; sq.pz = az * push;
    }
    // Breadcrumbs of the line, for the way back.
    const T = SQUAD.trail, last = band.trail[band.trail.length - 1];
    const walker = band.units.find(u => (u.squad.role === 'base' || u.squad.role === 'screen') && !u.motion && !u.squad.path);
    if (walker && (!last || Math.hypot(walker.x - last[0], walker.z - last[1]) >= T.step)) {
      band.trail.push([walker.x, walker.z]);
      if (band.trail.length > T.most) band.trail.shift();
    }
  }

  // --- ways of their own ----------------------------------------------------------------------

  /** Look for a way for `units` to `to`; they set out once it is found (_setOut). */
  _send(band, kind, units, to, { avoid = null, engage, ms, speed = 1, face = null }) {
    const field = this.system.nav.field('infantry');
    if (!field || !units.length) return false;
    let x = 0, z = 0;
    for (const u of units) { x += u.x; z += u.z; }
    x /= units.length; z /= units.length;
    let first = units[0];
    for (const u of units) if (Math.hypot(u.x - x, u.z - z) < Math.hypot(first.x - x, first.z - z)) first = u;
    const job = this.paths.request(field, first, to, avoid);
    if (job.done) return false;
    band.job = job;
    band.move = { kind, units, engage, ms, speed, face };
    return true;
  }

  _setOut(band, now) {
    const { path } = band.job, m = band.move;
    band.job = null;
    if (!path) {
      // No way there: the next spot on the list, a few times.
      if (band.phase === 'stage') {
        band.phase = 'march';
        band.flanks--;
        if (++band.tries < SQUAD.flank.tries) band.flankAt = now;
      }
      return;
    }
    let slowest = Infinity, length = path.length * 2.2, gone = 0;
    for (const u of m.units) if (u.alive) slowest = Math.min(slowest, u.def.speed);
    for (const u of m.units) {
      const sq = u.squad;
      if (!u.alive || sq.band !== band || now < sq.bannedUntil) continue;
      let i = 0, best = Infinity;
      for (let k = 0; k < Math.min(path.length, 14); k++) {
        const d = Math.hypot(path[k][0] - u.x, path[k][1] - u.z);
        if (d < best) { best = d; i = k; }
      }
      if (best > 12) continue;
      const speed = Math.min(1, slowest * 1.08 / u.def.speed) * m.speed;
      Object.assign(sq, { path, i, balked: 0, kind: m.kind, speed, engage: m.engage, there: false,
        until: now + (m.ms ?? Math.min(SQUAD.flank.mostMs, length / (u.def.speed * speed) * 1000 + SQUAD.flank.slackMs + 3000)), x: u.x, z: u.z, at: now, face: m.face });
      gone++;
    }
    if (band.phase !== 'stage') return;
    if (!gone) { this._assault(band, now, false); return; }
    band.until = now + Math.min(SQUAD.flank.mostMs, length / Math.max(1, slowest * m.speed) * 1000 + SQUAD.flank.slackMs);
  }

  _runners(band, now, swarm = false) {
    // Whoever stands on the post is taking it: he stays.
    const post = this.api.objective();
    return band.units.filter(u => flat(u, post) > post.radius + 2 && (u.squad.role === 'flank' || (swarm && u.squad.role !== 'base'))
      && !u.squad.path && now >= u.squad.bannedUntil && !u.data._emp && !u.motion);
  }

  /** Rifles pin the defenders down in front while the runners go around. */
  _flank(band, now, post, r) {
    const F = SQUAD.flank;
    if (band.job || band.flanks >= F.times || now < band.flankAt || !band.leader || r < 24) return;
    const runners = this._runners(band, now);
    const base = band.units.reduce((k, u) => k + (u.squad.role === 'base' || u.squad.role === 'screen' ? 1 : 0), 0);
    band.flankAt = now + F.everyMs;
    if (band.tries >= F.tries) band.tries = 0;
    if (runners.length < F.runners || base < F.base) return;
    const field = this.system.nav.field('infantry');
    if (!field) return;
    const open = passable(field), from = Math.atan2(band.z - post.z, band.x - post.x);
    // The side with the fresher gap, else the one with fewer guns, else the other one than last time.
    const side = band.side ? -band.side : this._weakSide(band, post, from);
    let skip = band.tries;
    for (const way of [side, -side]) for (const turn of F.angles) for (const out of F.radii) {
      const a = from + way * turn, x = post.x + Math.cos(a) * out, z = post.z + Math.sin(a) * out, id = field.index(x, z);
      if (!open(id) || Math.abs(field.height[id] - post.y) > F.rise || this.policy.structures?.blockingAt(x, z)) continue;
      if (skip-- > 0) continue;
      if (!this._send(band, 'flank', runners, { x, z }, { avoid: { x: post.x, z: post.z, r: F.avoid }, engage: F.engage, speed: F.pace, face: post })) return;
      band.side = way;
      band.flanks++;
      band.phase = 'stage';
      band.until = now + F.mostMs;
      this._fx(band, 'flank');
      return;
    }
  }

  _weakSide(band, post, from) {
    let score = 0;
    const sideOf = (x, z) => Math.sign(Math.sin(Math.atan2(z - post.z, x - post.x) - from)) || 1;
    for (const b of this.breaches) if (this.system.now - b.at < 60000 && Math.hypot(b.x - post.x, b.z - post.z) < SQUAD.breach.post) score += 2 * sideOf(b.x, b.z);
    // Turrets stand in the open for all to see.
    for (const s of this.policy.structures?.items.values() ?? []) {
      if (s.data.turret || s.data.gun) if (Math.hypot(s.x - post.x, s.z - post.z) < SQUAD.breach.post) score -= sideOf(s.x, s.z);
    }
    if (band.contact) score -= 0.5 * sideOf(band.contact.x, band.contact.z);
    return Math.sign(score) || (band.id & 1 ? 1 : -1);
  }

  _staged(band, now) {
    if (band.job) return;
    let out = 0, there = 0;
    for (const u of band.units) if (u.squad.kind === 'flank') { out++; if (u.squad.there) there++; }
    if (!out || there >= out * SQUAD.flank.ready || now >= band.until) this._assault(band, now, there > 0);
  }

  /** The signal. `both`: somebody stands ready on the flank. */
  _assault(band, now, both) {
    band.phase = 'assault';
    band.until = now + SQUAD.assault.ms;
    for (const u of band.units) if (u.squad.kind === 'flank') this._release(u.squad);
    if (!both || !band.leader?.alive) return;
    this._fx(band, 'assault');
    const l = band.leader;
    this.api.fx('boom', round2(l.x), round2(l.y + l.def.height + 0.5), round2(l.z), 1.1, 'bell');
  }

  /** A wall has just come down near: runners, wardens and mites go for the gap, whatever they were about to do. */
  _breach(band, now, post, r) {
    const B = SQUAD.breach;
    if (!this.breaches.length || band.job || r > B.post + B.reach) return;
    for (let i = this.breaches.length - 1; i >= 0; i--) {
      const b = this.breaches[i];
      if (now - b.at > B.ttlMs) { this.breaches.splice(i, 1); continue; }
      const bx = post.x - b.x, bz = post.z - b.z, d = Math.hypot(bx, bz) || 1;
      if (b.id <= band.breachId || d > B.post || Math.hypot(b.x - band.x, b.z - band.z) > B.reach) continue;
      band.breachId = b.id;
      if (band.phase === 'stage') {
        // The gap beats the long way around: everybody at once, now.
        for (const u of band.units) if (u.squad.kind === 'flank' && !u.squad.there) this._release(u.squad);
        band.phase = 'assault';
        band.until = now + SQUAD.assault.ms;
      }
      const units = this._runners(band, now, true);
      const to = { x: b.x + bx / d * Math.min(B.beyond, d), z: b.z + bz / d * Math.min(B.beyond, d) };
      if (units.length && this._send(band, 'breach', units, to, { engage: B.engage, ms: B.ms, speed: B.pace })) this._fx(band, 'breach');
      return;
    }
  }

  /** Shot at from somewhere: the runners look there. */
  _hunt(band, now) {
    const H = SQUAD.hunt;
    if (band.unseen < H.hits || now - band.unseenAt > H.forgetMs || band.job || band.phase === 'stage' || !band.contact) return;
    band.unseen = 0;
    const to = band.contact, units = this._runners(band, now).filter(u => flat(u, to) < H.reach).slice(0, 5);
    if (units.length < 2) return;
    if (this._send(band, 'hunt', units, to, { engage: H.engage, ms: H.ms })) this._fx(band, 'hunt');
  }

  // --- breaking off ------------------------------------------------------------------------------

  _mayBreakOff(band, now, r) {
    const R = SQUAD.retreat;
    if (band.retreats || r < R.post || band.phase === 'loose' || band.trail.length < 4) return false;
    let lost = 0;
    for (const at of band.losses) if (now - at < R.ms) lost++;
    return lost >= Math.max(R.losses, band.peak * R.share);
  }

  _breakOff(band, now, post) {
    const R = SQUAD.retreat, trail = band.trail, last = trail[trail.length - 1];
    // Back along the crumbs: behind a big one of their own if there is one, else until the way is long enough.
    let to = -1;
    for (let i = trail.length - 1; i >= 0; i--) {
      const [x, z] = trail[i], back = Math.hypot(x - last[0], z - last[1]);
      if (back < 12) continue;
      to = i;
      if (back >= R.back || this.system.grid.query(x, z, 6).some(o => o.def.radius >= 0.9 && !o.def.static)) break;
    }
    if (to < 0) return false;
    const path = trail.slice(to).reverse();
    band.phase = 'retreat';
    band.until = now + R.runMs;
    band.regroup = 0;
    band.retreats++;
    band.job = null;
    const point = band.contact ?? post;
    for (const u of band.units) {
      const sq = u.squad;
      if (u.data._emp || Math.hypot(u.x - post.x, u.z - post.z) < post.radius) continue;
      let i = 0, best = Infinity;
      path.forEach((p, k) => { const d = Math.hypot(p[0] - u.x, p[1] - u.z); if (d <= best) { best = d; i = k; } });
      if (best > 14) continue;
      Object.assign(sq, { path, i, balked: 0, kind: 'retreat', speed: R.pace * Math.min(1, 5 / u.def.speed), engage: 0, there: false, until: now + R.runMs + R.regroupMs + 1500, x: u.x, z: u.z, at: now, face: point });
      sq.hold = sq.suppress = sq.push = false;
    }
    this._fx(band, 'retreat');
    // The leader covers it with a canister.
    const l = band.leader, d = Math.hypot(point.x - l.x, point.z - l.z) || 1, S = R.smoke;
    if (d > S.ahead * 2) {
      const x = l.x + (point.x - l.x) / d * S.ahead, z = l.z + (point.z - l.z) / d * S.ahead, y = this.api.groundY(x, z) + 1.3;
      if (Math.abs(y - l.y) < 6) this.api.smoke(l, { to: [x, y, z], flightMs: S.flightMs, radius: S.radius, durationMs: S.durationMs });
    }
    return true;
  }

  _retreating(band, now) {
    const R = SQUAD.retreat;
    let out = 0, there = 0;
    for (const u of band.units) if (u.squad.kind === 'retreat') { out++; if (u.squad.there) there++; }
    if (!band.regroup && (!out || there >= out * 0.75 || now >= band.until)) band.regroup = now + R.regroupMs;
    if (!band.regroup || (now < band.regroup && out)) return;
    for (const u of band.units) if (u.squad.kind === 'retreat') this._release(u.squad);
    // Whoever else is near comes along.
    for (const other of this.bands) {
      if (other === band || other.phase === 'retreat' || !other.units.length || other.units.length + band.units.length > SQUAD.form.size) continue;
      if (Math.hypot(other.x - band.x, other.z - band.z) > R.merge) continue;
      for (const u of other.units) { u.squad.band = band; band.units.push(u); }
      other.units = [];
      other.leader = null;
      break;
    }
    band.peak = band.units.length;
    band.losses.length = 0;
    band.phase = 'march';
    band.flankAt = 0;
    band.flanks = Math.min(band.flanks, SQUAD.flank.times - 1);
    this._fx(band, 'regroup');
  }

  // --- moving one unit -----------------------------------------------------------------------------

  /** Moves `u` when it has an order of its own; false leaves the update to its behavior. */
  drive(u, dt) {
    const sq = u.squad;
    if (!sq || (!sq.path && !(sq.dodgeUntil > 0))) return false;
    if (u.motion || u.data._emp || (u.state !== UNIT_STATE.IDLE && u.state !== UNIT_STATE.MOVE)) return false;
    const api = u.api, now = api.now;
    if (sq.dodgeUntil > 0) {
      if (now < sq.dodgeUntil && api.moveToward(u, dt, u.x + sq.dx * 2, u.z + sq.dz * 2, { speed: Math.max(5, u.def.speed * SQUAD.dodge.pace) })) {
        api.face(u, sq.fx, sq.fz, 20, dt);
        if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
        return true;
      }
      sq.dodgeUntil = 0;
      if (!sq.path) return false;
    }
    if (now >= sq.until || !u.behavior?.update) { this._release(sq); return false; }
    if (sq.engage > 0 && now >= sq.seenAt) {
      sq.seenAt = now + 200 + (u.n % 4) * 20;
      if (this.system.foeWithin(u, sq.engage)) { this._release(sq); return false; }
    }
    const path = sq.path, last = path.length - 1;
    let p = path[sq.i], d = Math.hypot(p[0] - u.x, p[1] - u.z);
    while (sq.i < last && d < (sq.balked ? 0.6 : 1.9)) { p = path[++sq.i]; d = Math.hypot(p[0] - u.x, p[1] - u.z); }
    // Not all on one spot at the end of it.
    if (sq.i === last && d < 1.6 + (u.n % 4) * 0.9) sq.there = true;
    if (sq.there) {
      if (sq.kind === 'breach' || sq.kind === 'hunt') { this._release(sq); return false; }
      api.moveToward(u, dt, u.x, u.z);
      if (sq.face) api.face(u, sq.face.x, sq.face.z, 6, dt);
      if (u.state !== UNIT_STATE.IDLE) api.setState(u, UNIT_STATE.IDLE);
      return true;
    }
    if (now - sq.at >= SQUAD.stuck.ms) {
      if (Math.hypot(u.x - sq.x, u.z - sq.z) >= SQUAD.stuck.metres) sq.balked = 0;
      else if (++sq.balked >= 3) { this._release(sq); sq.bannedUntil = now + SQUAD.stuck.banMs; return false; }
      else if (sq.i > 0 && sq.balked === 1) sq.i--;
      sq.at = now; sq.x = u.x; sq.z = u.z;
    }
    api.moveToward(u, dt, p[0], p[1], { speed: u.def.speed * sq.speed });
    u.aimYaw = u.yaw;
    u.aimPitch = 0;
    u.target = null;
    if (u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
    return true;
  }
}
