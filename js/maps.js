// Escenarios: terreno generado por ruido, decoración y recorrido de carrera con anillos.
import * as THREE from '../lib/three.module.min.js';

export const WORLD = 1200;       // medio ancho del mundo
export const CEILING = 640;      // techo de vuelo
export const RING_R = 24;        // radio de los anillos

// path: puntos de control del recorrido [x, y, z] (circuito cerrado)
export const MAPS = [
  {
    id: 'islas', name: 'Archipiélago', desc: 'Islas tropicales sobre el mar',
    sky: 0x8fd3ff, fog: 0xc4e9ff, ground: 0x3c6e3c, water: 0, waterColor: 0x1f8fd0, seed: 11, kind: 'islands',
    cloudY: 300, carve: { inner: 45, falloff: 90, depth: 45 },
    path: [[0, 45, -700], [480, 60, -560], [760, 95, -120], [620, 55, 380], [260, 40, 700], [-180, 85, 560], [-420, 120, 180], [-760, 70, 60], [-700, 50, -420], [-360, 65, -620]],
  },
  {
    id: 'canon', name: 'Cañón Rojo', desc: 'Vuela dentro de un cañón del desierto',
    sky: 0xf6c98a, fog: 0xf3d2a2, ground: 0x9a5a2a, water: 4, waterColor: 0x2f7f9a, seed: 5, kind: 'canyon',
    cloudY: 380, carve: { inner: 62, falloff: 30, depth: 48 },
    path: [[0, 55, -720], [420, 60, -600], [640, 70, -260], [460, 55, 60], [700, 75, 420], [380, 60, 700], [-60, 50, 520], [-380, 70, 700], [-720, 60, 380], [-560, 55, 0], [-740, 70, -380], [-380, 60, -560]],
  },
  {
    id: 'picos', name: 'Picos Nevados', desc: 'Valles entre montañas con nieve',
    sky: 0xa9c8f0, fog: 0xdbe7f5, ground: 0x4a6a40, water: -999, waterColor: 0x3a7fb0, seed: 23, kind: 'mountains',
    cloudY: 470, carve: { inner: 70, falloff: 170, depth: 55 },
    path: [[0, 110, -760], [520, 140, -620], [780, 120, -180], [560, 160, 260], [700, 130, 640], [200, 110, 720], [-160, 170, 380], [-560, 130, 680], [-800, 120, 200], [-560, 150, -260], [-760, 110, -620], [-320, 130, -540]],
  },
];

// ---------- ruido ----------
function mulberry(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function makeNoise(seed) {
  const r = mulberry(seed), p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[256 + i] = p[i];
  const hash = (i, j) => p[(p[i & 255] + j) & 255] / 255;
  const n = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (x, y, oct = 4) => { let s = 0, a = 0.5, f = 1, norm = 0; for (let o = 0; o < oct; o++) { s += a * n(x * f + o * 17.3, y * f + o * 9.1); norm += a; a *= 0.5; f *= 2.03; } return s / norm; };
}
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

function baseHeight(kind, fbm, x, z) {
  const nx = x / WORLD, nz = z / WORLD;
  const edge = Math.max(Math.abs(nx), Math.abs(nz));
  if (kind === 'islands') {
    let h = (fbm(nx * 2.6 + 3, nz * 2.6 + 7, 5) - 0.47) * 520;
    if (h < 0) h *= 0.25;
    h -= smooth((edge - 0.75) / 0.25) * 160;
    return h;
  }
  if (kind === 'canyon') {
    const n = fbm(nx * 3 + 1, nz * 3 + 2, 4);
    let h = 140 + (n - 0.5) * 50;
    // mesetas sueltas
    const m = fbm(nx * 7 + 9, nz * 7 + 4, 2);
    if (m > 0.62) h += 50;
    h += smooth((edge - 0.86) / 0.14) * 200;
    return h;
  }
  // montañas: ruido "en cresta"
  const r = 1 - Math.abs(2 * fbm(nx * 2.2 + 5, nz * 2.2 + 1, 5) - 1);
  let h = r * r * 350 + fbm(nx * 6, nz * 6, 3) * 60;
  h += smooth((edge - 0.84) / 0.16) * 300;
  return h;
}

function terrainColor(kind, h, slope, rnd, water) {
  const c = new THREE.Color();
  if (kind === 'islands') {
    if (h < water + 1) c.set(0xd9c48e).multiplyScalar(0.8);
    else if (h < water + 9) c.set(0xf0dca0);
    else if (slope > 0.9 || h > 150) c.set(h > 205 ? 0xf6f6f6 : 0x8d7b68);
    else c.set(h > 90 ? 0x6d8b3a : 0x47a44a);
  } else if (kind === 'canyon') {
    if (h < 10) c.set(0xc9a86b);
    else if (h > 150) c.set(0xd99a5c);
    else { const band = Math.floor(h / 16) % 4; c.set([0xc1440e, 0xd9773b, 0xa8481c, 0xe2a35e][band]); }
  } else {
    if (h > 230 || (h > 190 && slope < 0.7)) c.set(0xf4f8ff);
    else if (slope > 0.85 || h > 160) c.set(0x7c7c84);
    else c.set(h < 60 ? 0x3e7a3a : 0x5b8c4a);
  }
  const k = 0.9 + rnd * 0.18;
  return c.multiplyScalar(k);
}

// ---------- mundo ----------
export class World {
  constructor(def) {
    this.def = def;
    this.water = def.water;
    const rnd = mulberry(def.seed * 97 + 3);
    const fbm = makeNoise(def.seed);

    // recorrido
    const curve = new THREE.CatmullRomCurve3(def.path.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
    const S = 600;
    const pts = curve.getSpacedPoints(S); pts.pop();
    this.S = S; this.spacing = curve.getLength() / S;

    // alturas en una cuadrícula
    const N = 160, cell = (2 * WORLD) / N;
    this.N = N; this.cell = cell;
    const H = new Float32Array((N + 1) * (N + 1));
    const { inner, falloff, depth } = def.carve;
    for (let iz = 0; iz <= N; iz++) {
      for (let ix = 0; ix <= N; ix++) {
        const x = -WORLD + ix * cell, z = -WORLD + iz * cell;
        let h = baseHeight(def.kind, fbm, x, z);
        // excavar un valle por donde pasa el recorrido
        let best = 1e9, by = 0;
        for (let i = 0; i < S; i += 2) { const dx = pts[i].x - x, dz = pts[i].z - z; const d = dx * dx + dz * dz; if (d < best) { best = d; by = pts[i].y; } }
        const d = Math.sqrt(best);
        const floor = Math.max(def.kind === 'canyon' ? 1 : -40, by - depth);
        if (d < inner + falloff && h > floor) {
          const t = smooth((d - inner) / falloff);
          h = floor + (h - floor) * t;
        }
        H[iz * (N + 1) + ix] = h;
      }
    }
    this.H = H;

    // puntos del recorrido y tangentes, siempre por encima del terreno
    this.samples = pts.map((p) => ({ p: p.clone(), t: new THREE.Vector3() }));
    for (const s of this.samples) s.p.y = Math.max(s.p.y, this.floor(s.p.x, s.p.z) + 30);
    for (let i = 0; i < S; i++) {
      const a = this.samples[(i - 2 + S) % S].p, b = this.samples[(i + 2) % S].p;
      this.samples[i].t.subVectors(b, a).normalize();
    }

    this.group = new THREE.Group();
    this.buildTerrain(rnd);
    this.buildDecor(rnd);
    this.buildRings();
    this.buildSpawns();
    this.buildMinimap();
  }

  height(x, z) {
    const N = this.N;
    let fx = (x + WORLD) / this.cell, fz = (z + WORLD) / this.cell;
    fx = Math.max(0, Math.min(N - 0.001, fx)); fz = Math.max(0, Math.min(N - 0.001, fz));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const H = this.H, r = N + 1;
    const a = H[iz * r + ix], b = H[iz * r + ix + 1], c = H[(iz + 1) * r + ix], d = H[(iz + 1) * r + ix + 1];
    // triángulos como en la malla (diagonal de b a c)
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }
  floor(x, z) { return Math.max(this.height(x, z), this.water); }

  buildTerrain(rnd) {
    const N = this.N, def = this.def;
    const geo = new THREE.PlaneGeometry(2 * WORLD, 2 * WORLD, N, N);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const ix = Math.round((x + WORLD) / this.cell), iz = Math.round((z + WORLD) / this.cell);
      const h = this.H[iz * (N + 1) + ix];
      pos.setY(i, h);
      const hx = this.H[iz * (N + 1) + Math.min(N, ix + 1)] - this.H[iz * (N + 1) + Math.max(0, ix - 1)];
      const hz = this.H[Math.min(N, iz + 1) * (N + 1) + ix] - this.H[Math.max(0, iz - 1) * (N + 1) + ix];
      const slope = Math.hypot(hx, hz) / (2 * this.cell);
      const c = terrainColor(def.kind, h, slope, rnd(), this.water);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.group.add(terrain);
    // suelo lejano alrededor del mundo para que no se vea el borde
    if (def.kind === 'islands') {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: def.waterColor, transparent: true, opacity: 0.88 }));
      w.position.y = this.water;
      this.group.add(w);
    } else {
      let sum = 0, n = 0;
      for (let i = 0; i <= N; i++) { sum += this.H[i] + this.H[N * (N + 1) + i] + this.H[i * (N + 1)] + this.H[i * (N + 1) + N]; n += 4; }
      const outer = new THREE.Shape([new THREE.Vector2(-6000, -6000), new THREE.Vector2(6000, -6000), new THREE.Vector2(6000, 6000), new THREE.Vector2(-6000, 6000)]);
      const E = WORLD - this.cell * 2;
      outer.holes.push(new THREE.Path([new THREE.Vector2(-E, -E), new THREE.Vector2(-E, E), new THREE.Vector2(E, E), new THREE.Vector2(E, -E)]));
      const far = new THREE.Mesh(new THREE.ShapeGeometry(outer).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: def.ground }));
      far.position.y = sum / n - 30;
      this.group.add(far);
      if (this.water > -100) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(2 * WORLD, 2 * WORLD).rotateX(-Math.PI / 2),
          new THREE.MeshLambertMaterial({ color: def.waterColor }));
        w.position.y = this.water;
        this.group.add(w);
      }
    }
  }

  buildDecor(rnd) {
    const kind = this.def.kind;
    // árboles
    const spots = [];
    for (let k = 0; k < 3000 && spots.length < 450; k++) {
      const x = (rnd() * 2 - 1) * WORLD * 0.92, z = (rnd() * 2 - 1) * WORLD * 0.92;
      const h = this.height(x, z);
      const sl = Math.abs(this.height(x + 6, z) - h) + Math.abs(this.height(x, z + 6) - h);
      if (sl > 6) continue;
      if (kind === 'islands' && (h < this.water + 9 || h > 110)) continue;
      if (kind === 'canyon' && (h < 135 || rnd() > 0.25)) continue;
      if (kind === 'mountains' && (h < 15 || h > 175)) continue;
      spots.push([x, h, z, 0.7 + rnd() * 0.8]);
    }
    let trunkGeo, crownGeo, trunkMat, crownMat;
    if (kind === 'islands') { // palmeras
      trunkGeo = new THREE.CylinderGeometry(0.6, 0.9, 12, 5).translate(0, 6, 0); crownGeo = new THREE.ConeGeometry(6, 3, 6).translate(0, 13, 0);
      trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a5a2b, flatShading: true }); crownMat = new THREE.MeshLambertMaterial({ color: 0x2e9e3e, flatShading: true });
    } else if (kind === 'canyon') { // cactus
      trunkGeo = new THREE.CylinderGeometry(0.7, 0.8, 7, 6).translate(0, 3.5, 0); crownGeo = new THREE.BoxGeometry(5, 0.9, 0.9).translate(0, 4, 0);
      trunkMat = crownMat = new THREE.MeshLambertMaterial({ color: 0x4f8a3a, flatShading: true });
    } else { // pinos
      trunkGeo = new THREE.CylinderGeometry(0.7, 0.9, 5, 5).translate(0, 2.5, 0); crownGeo = new THREE.ConeGeometry(5, 15, 6).translate(0, 11, 0);
      trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a3b22, flatShading: true }); crownMat = new THREE.MeshLambertMaterial({ color: 0x1f5a35, flatShading: true });
    }
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length), crowns = new THREE.InstancedMesh(crownGeo, crownMat, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    spots.forEach(([x, h, z, sc], i) => {
      q.setFromAxisAngle(up, rnd() * 6.28); s.setScalar(sc * 1.4); p.set(x, h - 0.5, z);
      m.compose(p, q, s); trunks.setMatrixAt(i, m); crowns.setMatrixAt(i, m);
    });
    this.group.add(trunks, crowns);

    // nubes
    const cloudGeo = new THREE.IcosahedronGeometry(1, 0);
    const cl = new THREE.InstancedMesh(cloudGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa4b0, flatShading: true, transparent: true, opacity: 0.92 }), 40 * 4);
    let k = 0;
    for (let c = 0; c < 40; c++) {
      const cx = (rnd() * 2 - 1) * WORLD * 1.1, cz = (rnd() * 2 - 1) * WORLD * 1.1, cy = this.def.cloudY + rnd() * 120;
      for (let j = 0; j < 4; j++) {
        p.set(cx + (j - 1.5) * 22 + rnd() * 10, cy + rnd() * 8, cz + rnd() * 20);
        s.set(22 + rnd() * 16, 12 + rnd() * 8, 18 + rnd() * 10);
        q.setFromAxisAngle(up, rnd() * 6.28);
        m.compose(p, q, s); cl.setMatrixAt(k++, m);
      }
    }
    this.group.add(cl);
  }

  buildRings() {
    const NR = this.def.path.length + 6;
    this.NR = NR;
    this.ringIdx = []; this.rings = [];
    const geo = new THREE.TorusGeometry(RING_R, 2.2, 8, 32);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xff8c1a });
    this.ringMatStart = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.ringMatNext = new THREE.MeshBasicMaterial({ color: 0x4dff6a });
    this.ringMatAfter = new THREE.MeshBasicMaterial({ color: 0xffe14d });
    this.ringGroup = new THREE.Group();
    for (let i = 0; i < NR; i++) {
      const si = Math.round(i * this.S / NR) % this.S;
      const s = this.samples[si];
      const r = new THREE.Mesh(geo, i === 0 ? this.ringMatStart : this.ringMat);
      r.position.copy(s.p);
      r.lookAt(s.p.clone().add(s.t));
      this.ringGroup.add(r);
      this.ringIdx.push(si); this.rings.push({ pos: s.p, tan: s.t, mesh: r });
    }
    // bandera de salida: anillo con franjas
    const flag = new THREE.Mesh(new THREE.TorusGeometry(RING_R + 3, 1.2, 6, 32), new THREE.MeshBasicMaterial({ color: 0x222222 }));
    flag.position.copy(this.rings[0].pos); flag.quaternion.copy(this.rings[0].mesh.quaternion);
    this.ringGroup.add(flag);
    this.group.add(this.ringGroup);
  }
  showRings(v) { this.ringGroup.visible = v; }
  highlight(next) {
    for (let i = 0; i < this.NR; i++) this.rings[i].mesh.material = i === 0 ? this.ringMatStart : this.ringMat;
    if (next == null) return;
    this.rings[next].mesh.material = this.ringMatNext;
    this.rings[(next + 1) % this.NR].mesh.material = this.ringMatAfter;
  }

  buildSpawns() {
    // puntos de aparición para el combate, en círculo y bien arriba del terreno
    this.spawns = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, R = 560;
      const x = Math.sin(a) * R, z = Math.cos(a) * R;
      let top = 0;
      for (let k = 0; k <= 6; k++) { const t = k / 6; top = Math.max(top, this.floor(x * (1 - t), z * (1 - t))); }
      this.spawns.push({ pos: new THREE.Vector3(x, Math.min(CEILING - 60, top + 90), z), yaw: Math.atan2(-x, -z) });
    }
    // lugares de los premios (salud y misiles)
    this.pickupSpots = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5, R = i % 2 ? 260 : 520;
      const x = Math.sin(a) * R, z = Math.cos(a) * R;
      this.pickupSpots.push(new THREE.Vector3(x, Math.min(CEILING - 80, this.floor(x, z) + 70), z));
    }
  }

  buildMinimap() {
    const W = 128, c = document.createElement('canvas'); c.width = c.height = W;
    const ctx = c.getContext('2d'), img = ctx.createImageData(W, W);
    for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
      const x = -WORLD + (px + 0.5) / W * 2 * WORLD, z = -WORLD + (py + 0.5) / W * 2 * WORLD;
      const h = this.height(x, z);
      const col = h < this.water ? new THREE.Color(this.def.waterColor) : terrainColor(this.def.kind, h, 0.3, 0.5, this.water);
      const shade = 0.75 + Math.max(-0.25, Math.min(0.25, (this.height(x - 15, z - 15) - h) * -0.01));
      const o = (py * W + px) * 4;
      img.data[o] = col.r * 255 * shade; img.data[o + 1] = col.g * 255 * shade; img.data[o + 2] = col.b * 255 * shade; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    this.minimap = c;
  }
}
