// Alas Fiesta: vuelo arcade, carreras por anillos y combate aéreo.
import * as THREE from '../lib/three.module.min.js';
import { PLANES, buildPlane } from './planes.js';
import { WORLD, CEILING, RING_R } from './maps.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();

const BULLET_SPEED = 420;
const BULLET_LIFE = 1.1;
const HIT_R = 9;
const MAX_BULLETS = 500;
const MISSILE_SPEED = 230;
const MISSILE_DMG = 45;
const MAX_MISSILES = 6;
const TRAIL = 26;

function labelSprite(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 34px system-ui, sans-serif';
  const w = Math.min(244, x.measureText(name).width + 34);
  x.fillStyle = color; x.beginPath(); x.roundRect((256 - w) / 2, 8, w, 48, 14); x.fill();
  x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name, 128, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.14, 0.035, 1); s.renderOrder = 10;
  return s;
}
function iconSprite(emoji, size = 14) {
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const x = c.getContext('2d'); x.font = '72px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(emoji, 48, 54);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex })); s.scale.set(size, size, 1);
  return s;
}

// ---------- avión ----------
class Plane {
  constructor(e, match) {
    this.id = e.id; this.name = e.name; this.color = e.color; this.bot = !!e.bot;
    this.type = PLANES.find((p) => p.id === e.plane) || PLANES[0];
    this.pos = new THREE.Vector3(); this.fwd = new THREE.Vector3(0, 0, 1); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0; this.speed = 0;
    this.input = { x: 0, y: 0, f: 0, t: 0, b: 0 };
    this.ai = { x: 0, y: 0, f: 0, t: 0, b: 0 };
    this.auto = false; this.skill = 0.8 + Math.random() * 0.15;
    this.turbo = 1; this.boosting = false;
    this.hp = this.type.hp; this.alive = true; this.respawnT = 0; this.invuln = 0; this.spawnId = 0;
    this.kills = 0; this.deaths = 0; this.missiles = 3; this.fireCd = 0; this.gun = 1; this.mCd = 0;
    this.passed = 0; this.lap = 0; this.nextRing = 0; this.prevAlong = -1; this.finished = false; this.finishTime = null; this.place = 0; this.rank = 1;
    this.si = 0; this.laneOff = (Math.random() - 0.5) * 14; this.target = null; this.retarget = 0;
    this.lastHitBy = null; this.lastHitT = -99; this.warn = false; this.smokeT = 0;
    const m = buildPlane(this.type.id, this.color);
    this.mesh = m.group; this.props = m.props; this.glow = m.glow;
    this.mesh.rotation.order = 'YXZ';
    this.label = labelSprite(this.name, this.color);
    match.group.add(this.mesh, this.label);
    // estela
    this.trailPts = Array.from({ length: TRAIL }, () => new THREE.Vector3());
    this.trailSide = Array.from({ length: TRAIL }, () => new THREE.Vector3());
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
    const idx = [];
    for (let i = 0; i < TRAIL - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }));
    this.trail.frustumCulled = false;
    this.trailT = 0;
    match.group.add(this.trail);
  }
  forward(out) { const cp = Math.cos(this.pitch); return out.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp); }
  place3(pos, yaw, pitch = 0) {
    this.pos.copy(pos); this.yaw = yaw; this.pitch = pitch; this.roll = 0;
    this.forward(this.fwd);
    for (let i = 0; i < TRAIL; i++) { this.trailPts[i].copy(pos); this.trailSide[i].set(0, 0, 0); }
    this.spawnId++;
  }
}

// ---------- partida ----------
export class Match {
  // opts: { mode: 'race'|'combat', laps, kills, timeLimit, demo }
  constructor(scene, world, entrants, opts, onEvent) {
    this.scene = scene; this.world = world; this.mode = opts.mode;
    this.laps = opts.laps || 3; this.killTarget = opts.kills || 5;
    this.timeLimit = this.mode === 'combat' ? (opts.timeLimit || 240) : null;
    this.demo = !!opts.demo;
    this.onEvent = onEvent || (() => {});
    this.group = new THREE.Group(); scene.add(this.group);
    world.showRings(this.mode === 'race'); world.highlight(null);
    this.planes = entrants.map((e) => new Plane(e, this));
    this.time = 0; this.phase = this.demo ? 'play' : 'count'; this.countT = 3.99; this.lastCount = 4;
    this.finishCount = 0; this.firstFinishT = null;
    this.initFx();
    if (this.mode === 'combat') this.initPickups();
    // flecha guía hacia el siguiente anillo
    const ag = new THREE.ConeGeometry(1.4, 4.5, 8); ag.rotateX(Math.PI / 2);
    this.arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0x4dff6a, depthTest: false, transparent: true, opacity: 0.9 }));
    this.arrow.renderOrder = 11; this.arrow.visible = false; this.group.add(this.arrow);
    this.placeAtStart();
    this.updateRanks();
    for (const p of this.planes) this.syncMesh(p, 0);
  }
  plane(id) { return this.planes.find((p) => p.id === id); }

  placeAtStart() {
    const w = this.world;
    if (this.mode === 'race') {
      const si = (w.ringIdx[0] - 20 + w.S) % w.S;
      const s = w.samples[si];
      const right = tmp3.crossVectors(s.t, UP).normalize();
      const offs = [-27, -9, 9, 27];
      this.planes.forEach((p, i) => {
        const pos = s.p.clone().addScaledVector(right, offs[i % 4]).addScaledVector(s.t, -(i % 2) * 14 - Math.floor(i / 4) * 30);
        pos.y = Math.max(pos.y, w.floor(pos.x, pos.z) + 25);
        p.place3(pos, Math.atan2(s.t.x, s.t.z), Math.asin(clamp(s.t.y, -1, 1)) * 0.5);
        p.speed = p.type.speed * 0.8; p.si = si;
        p.prevAlong = tmp.subVectors(p.pos, w.rings[0].pos).dot(w.rings[0].tan);
      });
    } else {
      const order = [0, 4, 2, 6, 1, 5, 3, 7];
      this.planes.forEach((p, i) => { const s = w.spawns[order[i % 8]]; p.place3(s.pos, s.yaw); p.speed = p.type.speed * 0.8; });
    }
  }

  // ---------- efectos ----------
  initFx() {
    const bg = new THREE.BoxGeometry(0.45, 0.45, 7);
    this.bMesh = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ color: 0xfff07a }), MAX_BULLETS);
    this.bMesh.frustumCulled = false;
    this.bMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bullets = Array.from({ length: MAX_BULLETS }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, owner: null, dmg: 0 }));
    this.bNext = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_BULLETS; i++) this.bMesh.setMatrixAt(i, zero);
    this.group.add(this.bMesh);
    this.dummy = new THREE.Object3D();

    const pg = new THREE.IcosahedronGeometry(1, 0);
    this.puffs = Array.from({ length: 160 }, () => {
      const m = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, depthWrite: false }));
      m.visible = false; this.group.add(m);
      return { m, t: 0, life: 1, v: new THREE.Vector3(), s0: 1, s1: 3, a0: 0.6 };
    });
    this.pNext = 0;
    this.missileList = [];
  }
  puff(pos, color, life, s0, s1, a0 = 0.7, vel = null) {
    const f = this.puffs[this.pNext]; this.pNext = (this.pNext + 1) % this.puffs.length;
    f.m.position.copy(pos); f.m.material.color.set(color); f.m.visible = true; f.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    f.t = 0; f.life = life; f.s0 = s0; f.s1 = s1; f.a0 = a0;
    if (vel) f.v.copy(vel); else f.v.set(0, 2, 0);
    f.m.scale.setScalar(s0);
  }
  explode(pos, big = true) {
    const n = big ? 10 : 4;
    for (let i = 0; i < n; i++) {
      tmp2.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(big ? 30 : 12);
      this.puff(tmp.copy(pos).addScaledVector(tmp2, 0.1), i < n / 2 ? 0xffa020 : (i % 2 ? 0xff4010 : 0x555555), big ? 0.9 + Math.random() * 0.5 : 0.4, big ? 3 : 1.2, big ? 12 + Math.random() * 6 : 4, 0.95, tmp2);
    }
  }
  stepFx(dt) {
    for (const f of this.puffs) {
      if (!f.m.visible) continue;
      f.t += dt; const k = f.t / f.life;
      if (k >= 1) { f.m.visible = false; continue; }
      f.m.position.addScaledVector(f.v, dt); f.v.multiplyScalar(1 - Math.min(1, dt * 2));
      f.m.scale.setScalar(f.s0 + (f.s1 - f.s0) * Math.sqrt(k));
      f.m.material.opacity = f.a0 * (1 - k);
    }
    // balas
    const d = this.dummy;
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = this.bullets[i];
      if (!b.on) continue;
      b.life -= dt;
      const ox = b.p.x, oy = b.p.y, oz = b.p.z;
      b.p.addScaledVector(b.v, dt);
      let hit = false;
      if (this.phase === 'play') {
        for (const p of this.planes) {
          if (!p.alive || p === b.owner) continue;
          if (segDist2(ox, oy, oz, b.p, p.pos) < HIT_R * HIT_R) { this.damage(p, b.owner, b.dmg); hit = true; this.puff(p.pos, 0xffd060, 0.25, 1, 3, 0.9); break; }
        }
      }
      if (hit || b.life <= 0 || b.p.y < this.world.floor(b.p.x, b.p.z)) {
        if (!hit && b.life > 0) this.puff(b.p, 0xb0a080, 0.5, 1, 4, 0.6);
        b.on = false; d.scale.set(0, 0, 0); d.position.set(0, -1000, 0); d.updateMatrix(); this.bMesh.setMatrixAt(i, d.matrix);
        continue;
      }
      d.position.copy(b.p); d.scale.set(1, 1, 1);
      d.lookAt(tmp.copy(b.p).add(b.v)); d.updateMatrix();
      this.bMesh.setMatrixAt(i, d.matrix);
    }
    this.bMesh.instanceMatrix.needsUpdate = true;
    // misiles
    for (let i = this.missileList.length - 1; i >= 0; i--) {
      const m = this.missileList[i];
      m.life -= dt;
      if (m.target && m.target.alive && this.phase !== 'count') {
        tmp.subVectors(m.target.pos, m.pos).normalize();
        const k = Math.min(1, dt * 2.2);
        m.dir.lerp(tmp, k).normalize();
      }
      m.pos.addScaledVector(m.dir, MISSILE_SPEED * dt);
      m.mesh.position.copy(m.pos); m.mesh.lookAt(tmp.copy(m.pos).add(m.dir));
      m.smoke -= dt;
      if (m.smoke <= 0) { m.smoke = 0.03; this.puff(m.pos, 0xdddddd, 0.8, 1, 3.5, 0.55); }
      let boom = m.life <= 0 || m.pos.y < this.world.floor(m.pos.x, m.pos.z);
      if (!boom && this.phase === 'play') {
        for (const p of this.planes) {
          if (!p.alive || p === m.owner) continue;
          if (p.pos.distanceToSquared(m.pos) < 11 * 11) { this.damage(p, m.owner, MISSILE_DMG); boom = true; break; }
        }
      }
      if (boom) { this.explode(m.pos, false); this.group.remove(m.mesh); this.missileList.splice(i, 1); }
    }
  }

  fireBullet(p) {
    const b = this.bullets[this.bNext]; this.bNext = (this.bNext + 1) % MAX_BULLETS;
    p.gun = -p.gun;
    tmp.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)).multiplyScalar(2.6 * p.gun);
    b.on = true; b.life = BULLET_LIFE; b.owner = p; b.dmg = p.type.dmg;
    b.p.copy(p.pos).add(tmp).addScaledVector(p.fwd, 5);
    b.v.copy(p.fwd).multiplyScalar(p.speed + BULLET_SPEED);
    b.v.x += (Math.random() - 0.5) * 6; b.v.y += (Math.random() - 0.5) * 6; b.v.z += (Math.random() - 0.5) * 6;
    this.onEvent('shot', p);
  }
  fireMissile(id) {
    const p = typeof id === 'object' ? id : this.plane(id);
    if (!p || this.mode !== 'combat' || this.phase !== 'play' || !p.alive || p.missiles <= 0 || p.mCd > 0) return false;
    p.missiles--; p.mCd = 0.8;
    // fijar el enemigo más cercano dentro de un cono frente al avión
    let best = null, bd = 1e9;
    for (const q of this.planes) {
      if (q === p || !q.alive) continue;
      tmp.subVectors(q.pos, p.pos); const dist = tmp.length();
      if (dist > 900) continue;
      const ang = Math.acos(clamp(tmp.dot(p.fwd) / dist, -1, 1));
      if (ang < 0.6 && dist < bd) { bd = dist; best = q; }
    }
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 4, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xeeeeee }));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.2, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xff3030 })); tip.position.z = 2.6;
    const fire = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffb040 })); fire.position.z = -2.3;
    mesh.add(body, tip, fire);
    const m = { mesh, pos: p.pos.clone().addScaledVector(p.fwd, 6).add(tmp.set(0, -1.5, 0)), dir: p.fwd.clone(), owner: p, target: best, life: 4.5, smoke: 0 };
    mesh.position.copy(m.pos);
    this.group.add(mesh); this.missileList.push(m);
    this.onEvent('missile', p, { target: best });
    if (best) this.onEvent('locked', best, { by: p });
    return true;
  }

  // ---------- premios del combate ----------
  initPickups() {
    this.pickups = this.world.pickupSpots.map((pos, i) => {
      const type = i % 2 ? 'misil' : 'salud';
      const g = new THREE.Group(); g.position.copy(pos);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(5, 0), new THREE.MeshLambertMaterial({ color: type === 'salud' ? 0x3dff7a : 0xff5a3d, emissive: type === 'salud' ? 0x0c5a24 : 0x5a1a0c, flatShading: true, transparent: true, opacity: 0.85 }));
      const ic = iconSprite(type === 'salud' ? '❤️' : '🚀', 9); ic.position.y = 9;
      g.add(gem, ic);
      this.group.add(g);
      return { pos, type, g, gem, on: true, t: 0 };
    });
  }
  stepPickups(dt) {
    if (!this.pickups) return;
    for (const k of this.pickups) {
      k.gem.rotation.y += dt * 1.5; k.g.position.y = k.pos.y + Math.sin(this.time * 2 + k.pos.x) * 2;
      if (!k.on) { k.t -= dt; if (k.t <= 0) { k.on = true; k.g.visible = true; } continue; }
      for (const p of this.planes) {
        if (!p.alive || p.pos.distanceToSquared(k.g.position) > 20 * 20) continue;
        if (k.type === 'salud') { if (p.hp >= p.type.hp) continue; p.hp = Math.min(p.type.hp, p.hp + 50); }
        else { if (p.missiles >= MAX_MISSILES) continue; p.missiles = Math.min(MAX_MISSILES, p.missiles + 2); }
        k.on = false; k.t = 12; k.g.visible = false;
        this.onEvent('pickup', p, k.type);
        break;
      }
    }
  }

  damage(p, by, amount) {
    if (!p.alive || p.invuln > 0 || this.phase !== 'play') return;
    p.hp -= amount; p.lastHitBy = by; p.lastHitT = this.time;
    this.onEvent('hit', p, { by });
    if (p.hp <= 0) this.destroy(p, by);
  }
  destroy(p, by) {
    p.alive = false; p.hp = 0; p.deaths++;
    p.respawnT = this.mode === 'race' ? 1.6 : 3;
    this.explode(p.pos, true);
    p.mesh.visible = false; p.label.visible = false;
    if (by && by !== p) { by.kills++; this.onEvent('kill', by, { victim: p }); }
    this.onEvent('down', p, { by });
    if (this.mode === 'combat' && !this.demo && by && by.kills >= this.killTarget) this.end();
  }
  crash(p) {
    if (this.mode === 'combat' && p.lastHitBy && this.time - p.lastHitT < 5) { this.destroy(p, p.lastHitBy); return; }
    this.onEvent('crash', p);
    this.destroy(p, null);
  }
  respawn(p) {
    const w = this.world;
    p.alive = true; p.hp = p.type.hp; p.mesh.visible = true; p.label.visible = true; p.lastHitBy = null;
    if (this.mode === 'race') {
      let si;
      if (p.passed === 0) si = (w.ringIdx[0] - 20 + w.S) % w.S;
      else si = w.ringIdx[(p.nextRing - 1 + w.NR) % w.NR];
      const s = w.samples[si];
      p.place3(s.p, Math.atan2(s.t.x, s.t.z), Math.asin(clamp(s.t.y, -1, 1)) * 0.5);
      p.si = si; p.speed = p.type.speed * 0.7; p.invuln = 1;
      const r = w.rings[p.nextRing]; p.prevAlong = tmp.subVectors(p.pos, r.pos).dot(r.tan);
      if (p.prevAlong >= 0) p.prevAlong = -0.01;
    } else {
      // el punto de aparición más lejos de los enemigos
      let best = w.spawns[0], bd = -1;
      for (const s of w.spawns) {
        let m = 1e9; for (const q of this.planes) if (q !== p && q.alive) m = Math.min(m, q.pos.distanceTo(s.pos));
        if (m > bd) { bd = m; best = s; }
      }
      p.place3(best.pos, best.yaw); p.speed = p.type.speed * 0.8; p.invuln = 2.5; p.missiles = Math.max(p.missiles, 3);
    }
    p.turbo = Math.max(p.turbo, 0.5);
    this.onEvent('respawn', p);
  }

  // ---------- pilotos automáticos ----------
  steerTo(p, target, out) {
    tmp.subVectors(target, p.pos);
    const desYaw = Math.atan2(tmp.x, tmp.z);
    const yawErr = wrapAngle(desYaw - p.yaw);
    out.x = clamp(-yawErr * 2.4, -1, 1);
    const desPitch = clamp(Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)), -0.85, 0.85);
    out.y = clamp((desPitch - p.pitch) * 3, -1, 1);
    return out;
  }
  followTrack(p, out) {
    const w = this.world, S = w.S;
    let best = p.si, bd = 1e12;
    for (let k = -8; k <= 40; k++) {
      const i = (p.si + k + S) % S, d = w.samples[i].p.distanceToSquared(p.pos);
      if (d < bd) { bd = d; best = i; }
    }
    if (bd > 250 * 250) { // perdido: buscar en todo el recorrido
      for (let i = 0; i < S; i += 3) { const d = w.samples[i].p.distanceToSquared(p.pos); if (d < bd) { bd = d; best = i; } }
    }
    p.si = best;
    const look = Math.round(15 + p.speed * 0.06);
    const s = w.samples[(best + look) % S];
    tmp2.crossVectors(s.t, UP).normalize().multiplyScalar(p.laneOff).add(s.p);
    this.steerTo(p, tmp2, out);
    out.f = 0; out.b = 0;
    out.t = (p.bot && Math.abs(out.x) < 0.35 && p.turbo > 0.5 && Math.random() < p.skill * 0.05) || (p.boosting && p.turbo > 0.1 && Math.abs(out.x) < 0.5) ? 1 : 0;
  }
  combatAI(p, out, dt) {
    out.f = 0; out.t = 0; out.b = 0;
    p.retarget -= dt;
    if (p.retarget <= 0 || !p.target || !p.target.alive) {
      p.retarget = 2 + Math.random() * 2;
      let best = null, bd = 1e12;
      for (const q of this.planes) { if (q === p || !q.alive) continue; const d = q.pos.distanceToSquared(p.pos) * (0.6 + Math.random() * 0.8); if (d < bd) { bd = d; best = q; } }
      p.target = best;
    }
    // poca vida: ir por salud
    if (this.pickups && p.hp < p.type.hp * 0.4) {
      let hk = null, hd = 1e12;
      for (const k of this.pickups) if (k.on && k.type === 'salud') { const d = k.pos.distanceToSquared(p.pos); if (d < hd) { hd = d; hk = k; } }
      if (hk && hd < 600 * 600) { this.steerTo(p, hk.g.position, out); out.t = p.turbo > 0.3 ? 1 : 0; return; }
    }
    const t = p.target;
    if (!t) { this.steerTo(p, tmp3.set(0, 200, 0), out); return; }
    const dist = t.pos.distanceTo(p.pos);
    t.forward(tmp3);
    const lead = tmp2.copy(t.pos).addScaledVector(tmp3, t.speed * dist / (p.speed + BULLET_SPEED) * (0.6 + p.skill * 0.4));
    this.steerTo(p, lead, out);
    tmp.subVectors(lead, p.pos);
    const ang = Math.acos(clamp(tmp.dot(p.fwd) / (tmp.length() || 1), -1, 1));
    if (this.phase === 'play') {
      if (ang < 0.12 && dist < 420) out.f = 1;
      if (p.missiles > 0 && dist < 600 && dist > 80 && ang < 0.35 && p.mCd <= 0 && Math.random() < 0.012) this.fireMissile(p);
    }
    if (dist > 450 && p.turbo > 0.4) out.t = 1;
    if (dist < 50) out.b = 1;
  }
  autoInput(p, dt) {
    const out = p.ai;
    if (this.mode === 'race' || this.phase === 'end') {
      if (this.mode === 'race') this.followTrack(p, out);
      else { this.combatAI(p, out, dt); out.f = 0; }
    } else this.combatAI(p, out, dt);
    return out;
  }
  avoidGround(p, inp, strong) {
    // mirar hacia adelante y subir si viene el suelo
    const w = this.world;
        const probes = !strong ? [0.7] : (this.mode === 'race' ? [0.5, 1.1] : [0.6, 1.3, 2.2, 3.2]);
    const margin = !strong ? 8 : (this.mode === 'race' ? 12 : 35);
    for (const s of probes) {
      tmp.copy(p.pos).addScaledVector(p.fwd, p.speed * s);
      const f = w.floor(tmp.x, tmp.z);
      if (tmp.y < f + margin) {
        if (strong) { inp.y = 1; inp.f = 0; if (s < 1.5) { inp.t = 0; inp.b = 1; } }
        else if (p.pitch < 0.15) inp.y = Math.max(inp.y, 0.7);
        return true;
      }
    }
    if (strong && p.pos.y < w.floor(p.pos.x, p.pos.z) + (this.mode === 'race' ? 10 : 22)) inp.y = 1;
    return false;
  }

  // ---------- simulación ----------
  step(dt) {
    if (this.phase === 'count') {
      this.countT -= dt;
      const c = Math.ceil(this.countT);
      if (c < this.lastCount) { this.lastCount = c; if (c > 0) this.onEvent('count', null, c); }
      if (this.countT <= 0) { this.phase = 'play'; this.onEvent('go'); }
    } else {
      this.time += dt;
    }
    for (const p of this.planes) this.stepPlane(p, dt);
    this.stepFx(dt);
    this.stepPickups(dt);
    this.updateRanks();
    if (this.phase === 'play' && !this.demo) this.checkEnd();
  }

  stepPlane(p, dt) {
    for (const pr of p.props) pr.rotation.z += dt * 45;
    if (!p.alive) {
      p.respawnT -= dt;
      if (p.respawnT <= 0) this.respawn(p);
      return;
    }
    if (this.phase === 'count') { this.syncMesh(p, dt); return; }
    const human = !p.bot && !p.auto && !p.finished && this.phase !== 'end';
    let inp = human ? p.input : this.autoInput(p, dt);
    // fuera del área: piloto automático hacia el centro
    const lim = WORLD - 130;
    p.warn = Math.abs(p.pos.x) > lim || Math.abs(p.pos.z) > lim || p.pos.y > CEILING;
    if (p.warn) {
      const keep = { f: inp.f, t: 0, b: 0, x: 0, y: 0 };
      this.steerTo(p, tmp3.set(0, Math.min(p.pos.y, CEILING - 120), 0), keep);
      inp = keep;
    }
    if (!human) this.avoidGround(p, inp, true);
    else { const assisted = { ...inp }; if (this.avoidGround(p, assisted, false)) inp = assisted; }

    const st = p.type;
    const tr = 1.25 * st.turn;
    p.yaw = wrapAngle(p.yaw - inp.x * tr * dt);
    p.pitch += inp.y * 1.1 * Math.sqrt(st.turn) * dt;
    if (Math.abs(inp.y) < 0.12) p.pitch -= p.pitch * Math.min(1, 0.9 * dt);
    p.pitch = clamp(p.pitch, -1.2, 1.2);
    p.roll += (inp.x * 0.95 - p.roll) * Math.min(1, 5 * dt);
    p.boosting = !!inp.t && p.turbo > 0.02;
    if (p.boosting) p.turbo = Math.max(0, p.turbo - 0.33 * dt);
    else p.turbo = Math.min(1, p.turbo + 0.07 * dt);
    let target = st.speed * (p.boosting ? st.boost : 1) * (inp.b ? 0.6 : 1) - Math.sin(p.pitch) * 18;
    if (p.bot) target *= 0.92 + p.skill * 0.08;
    p.speed += (target - p.speed) * Math.min(1, (target > p.speed ? 1.3 : 2) * dt);
    p.forward(p.fwd);
    p.vel.copy(p.fwd).multiplyScalar(p.speed);
    p.pos.addScaledVector(p.vel, dt);
    if (p.invuln > 0) p.invuln -= dt;
    if (p.mCd > 0) p.mCd -= dt;

    if (p.pos.y < this.world.floor(p.pos.x, p.pos.z) + 1.5) { this.crash(p); return; }

    if (this.mode === 'combat') {
      p.fireCd -= dt;
      if (inp.f && p.fireCd <= 0 && this.phase === 'play') { this.fireBullet(p); p.fireCd = 1 / st.rate; }
      if (p.hp < st.hp * 0.35) { p.smokeT -= dt; if (p.smokeT <= 0) { p.smokeT = 0.08; this.puff(p.pos, 0x333333, 1, 1.5, 5, 0.6); } }
    } else if (this.phase === 'play' && !p.finished) {
      this.checkRing(p);
      // los pilotos automáticos que se pasan un anillo no pierden la vuelta
      if (!human && !p.finished) {
        const w = this.world, ahead = (p.si - w.ringIdx[p.nextRing] + w.S) % w.S;
        if (ahead > 12 && ahead < 150) this.passRing(p, p.nextRing);
      }
    }
    this.syncMesh(p, dt);
  }

  checkRing(p) {
    const w = this.world, r = w.rings[p.nextRing];
    tmp.subVectors(p.pos, r.pos);
    const along = tmp.dot(r.tan);
    if (p.prevAlong < 0 && along >= 0) {
      const radial = tmp.addScaledVector(r.tan, -along).length();
      if (radial < RING_R * 1.3) { this.passRing(p, p.nextRing); return; }
    }
    p.prevAlong = along;
  }
  passRing(p, i) {
    const w = this.world;
    p.passed++;
    p.turbo = Math.min(1, p.turbo + 0.2);
    if (i === 0) {
      p.lap++;
      if (p.lap > this.laps) {
        p.finished = true; p.finishTime = this.time; p.place = ++this.finishCount;
        if (this.firstFinishT === null && !p.bot) this.firstFinishT = this.time;
        this.onEvent('finish', p, p.place);
      } else if (p.lap > 1) this.onEvent('lap', p, p.lap);
    }
    p.nextRing = (i + 1) % w.NR;
    const r = w.rings[p.nextRing];
    p.prevAlong = tmp.subVectors(p.pos, r.pos).dot(r.tan);
    this.onEvent('ring', p, i);
  }

  syncMesh(p, dt) {
    p.mesh.position.copy(p.pos);
    p.mesh.rotation.set(-p.pitch, p.yaw, p.roll);
    p.mesh.visible = p.alive && !(p.invuln > 0 && Math.floor(p.invuln * 10) % 2);
    p.label.position.copy(p.pos).y += 7;
    if (p.glow) p.glow.scale.set(1, 1, p.boosting ? 3.2 : 1.6);
    // estela
    p.trailT -= dt;
    if (p.trailT <= 0 && p.alive) {
      p.trailT = 0.05;
      const a = p.trailPts.pop(), b = p.trailSide.pop();
      a.copy(p.pos).addScaledVector(p.fwd, -4);
      b.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)).multiplyScalar(p.boosting ? 1.6 : 0.8);
      p.trailPts.unshift(a); p.trailSide.unshift(b);
      const pos = p.trail.geometry.attributes.position;
      for (let i = 0; i < TRAIL; i++) {
        const c = p.trailPts[i], s = p.trailSide[i], f = 1 - i / TRAIL;
        pos.setXYZ(i * 2, c.x + s.x * f, c.y + s.y * f, c.z + s.z * f);
        pos.setXYZ(i * 2 + 1, c.x - s.x * f, c.y - s.y * f, c.z - s.z * f);
      }
      pos.needsUpdate = true;
    }
  }

  progress(p) {
    const r = this.world.rings[p.nextRing];
    return p.passed * 10000 - r.pos.distanceTo(p.pos);
  }
  updateRanks() {
    let list;
    if (this.mode === 'race') {
      list = [...this.planes].sort((a, b) => {
        if (a.finished || b.finished) { if (a.finished && b.finished) return a.place - b.place; return a.finished ? -1 : 1; }
        return this.progress(b) - this.progress(a);
      });
    } else list = [...this.planes].sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths));
    list.forEach((p, i) => { p.rank = i + 1; });
    this.sorted = list;
  }

  checkEnd() {
    if (this.mode === 'race') {
      const humans = this.planes.filter((p) => !p.bot);
      if (!humans.length) return;
      if (humans.every((p) => p.finished) || (this.firstFinishT !== null && this.time - this.firstFinishT > 30)) this.end();
    } else if (this.time >= this.timeLimit) this.end();
  }
  end() {
    if (this.phase === 'end') return;
    this.updateRanks();
    this.phase = 'end';
    const list = this.sorted.map((p) => ({ id: p.id, name: p.name, color: p.color, bot: p.bot, rank: p.rank, time: p.finished ? p.finishTime : null, kills: p.kills, deaths: p.deaths, plane: p.type.name }));
    this.onEvent('done', null, list);
  }

  // antes de dibujar la vista de un jugador
  prepareView(p) {
    for (const q of this.planes) q.label.visible = q.alive && (!p || q !== p) && !(q.invuln > 0 && Math.floor(q.invuln * 10) % 2);
    for (const q of this.planes) q.trail.visible = q !== p;
    if (this.mode !== 'race' || !p || p.finished || !p.alive) { this.world.highlight(null); this.arrow.visible = false; return; }
    this.world.highlight(p.nextRing);
    const r = this.world.rings[p.nextRing];
    this.arrow.visible = true;
    this.arrow.position.copy(p.pos).addScaledVector(p.fwd, 16).y += 4.5;
    this.arrow.lookAt(r.pos);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); }); }
    });
    this.world.highlight(null);
  }
}

function segDist2(ax, ay, az, b, c) {
  // distancia² del punto c al segmento a-b
  const abx = b.x - ax, aby = b.y - ay, abz = b.z - az;
  const acx = c.x - ax, acy = c.y - ay, acz = c.z - az;
  const l2 = abx * abx + aby * aby + abz * abz || 1;
  const t = clamp((acx * abx + acy * aby + acz * abz) / l2, 0, 1);
  const dx = acx - abx * t, dy = acy - aby * t, dz = acz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

// ---------- cámara de persecución ----------
export class ChaseCam {
  constructor() {
    this.cam = new THREE.PerspectiveCamera(68, 1, 0.5, 5000);
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.sid = -1; this.fov = 68;
  }
  update(p, dt, world) {
    const f = p.forward(tmp3);
    const want = tmp.copy(p.pos).addScaledVector(f, -24).add(tmp2.set(0, 7, 0));
    const look = tmp2.copy(p.pos).addScaledVector(f, 40);
    if (this.sid !== p.spawnId) { this.sid = p.spawnId; this.pos.copy(want); this.look.copy(look); }
    if (p.alive) {
      this.pos.lerp(want, 1 - Math.exp(-dt * 7));
      this.look.lerp(look, 1 - Math.exp(-dt * 12));
    } else this.look.lerp(p.pos, 1 - Math.exp(-dt * 4));
    if (world) this.pos.y = Math.max(this.pos.y, world.floor(this.pos.x, this.pos.z) + 3);
    this.cam.position.copy(this.pos);
    this.cam.lookAt(this.look);
    const fov = p.boosting ? 80 : 68;
    this.fov += (fov - this.fov) * Math.min(1, dt * 3);
    if (Math.abs(this.cam.fov - this.fov) > 0.05) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
  }
}
