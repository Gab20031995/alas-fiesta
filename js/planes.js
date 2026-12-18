// Aviones: características y modelos 3D (hechos con figuras simples, la nariz apunta a +z).
import * as THREE from '../lib/three.module.min.js';

import { PLANES, BAR_NAMES, planeIndex } from './planedata.js';
export { PLANES, BAR_NAMES, planeIndex };

const lam = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const DARK = lam(0x2b2f3a), WHITE = lam(0xf2f2f2), GLASS = new THREE.MeshLambertMaterial({ color: 0x9fe8ff, emissive: 0x1a4a60 });
const METAL = lam(0x9aa3ad);

function mesh(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; }
function alongZ(geo) { geo.rotateX(Math.PI / 2); return geo; } // cilindros/conos de y a z

function propeller(x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(mesh(new THREE.BoxGeometry(0.35, 4.2, 0.15), DARK));
  g.add(mesh(new THREE.BoxGeometry(4.2, 0.35, 0.15), DARK));
  g.add(mesh(alongZ(new THREE.ConeGeometry(0.5, 1.1, 8)), WHITE, 0, 0, 0.5));
  return g;
}

export function buildPlane(type, colorHex) {
  const body = lam(new THREE.Color(colorHex));
  const g = new THREE.Group();
  const props = [];
  let glow = null;
  if (type === 'avispa') {
    g.add(mesh(alongZ(new THREE.CylinderGeometry(1.0, 0.55, 7.5, 8)), body, 0, 0, 0));
    g.add(mesh(alongZ(new THREE.CylinderGeometry(1.05, 1.0, 1.2, 8)), DARK, 0, 0, 4.2));
    g.add(mesh(new THREE.BoxGeometry(10.5, 0.25, 1.9), WHITE, 0, -0.6, 1.2));
    g.add(mesh(new THREE.BoxGeometry(10.5, 0.25, 1.9), body, 0, 1.7, 1.4));
    for (const sx of [-3.6, 3.6]) g.add(mesh(new THREE.BoxGeometry(0.18, 2.3, 0.18), DARK, sx, 0.55, 1.3));
    g.add(mesh(new THREE.BoxGeometry(3.8, 0.2, 1.1), body, 0, 0.1, -3.4));
    g.add(mesh(new THREE.BoxGeometry(0.2, 1.8, 1.2), WHITE, 0, 0.9, -3.4));
    g.add(mesh(new THREE.SphereGeometry(0.6, 8, 6), GLASS, 0, 0.9, -0.2));
    const p = propeller(0, 0, 4.9); g.add(p); props.push(p);
  } else if (type === 'toro') {
    g.add(mesh(alongZ(new THREE.CylinderGeometry(1.4, 0.8, 10, 10)), body, 0, 0, 0));
    g.add(mesh(new THREE.SphereGeometry(1.4, 10, 8), body, 0, 0, 5));
    g.add(mesh(new THREE.SphereGeometry(0.9, 8, 6), GLASS, 0, 0.6, 5.6));
    g.add(mesh(new THREE.BoxGeometry(15.5, 0.4, 2.6), body, 0, 0, 1));
    g.add(mesh(new THREE.BoxGeometry(5.5, 0.3, 1.4), body, 0, 0.3, -4.6));
    for (const sx of [-2.6, 2.6]) g.add(mesh(new THREE.BoxGeometry(0.25, 2.2, 1.4), WHITE, sx, 1.3, -4.6));
    for (const sx of [-4, 4]) {
      g.add(mesh(alongZ(new THREE.CylinderGeometry(0.8, 0.65, 3.6, 8)), DARK, sx, 0, 1.8));
      const p = propeller(sx, 0, 3.8); p.scale.setScalar(0.8); g.add(p); props.push(p);
    }
  } else if (type === 'rayo') {
    g.add(mesh(alongZ(new THREE.CylinderGeometry(0.75, 1.05, 8, 8)), body, 0, 0, 0));
    g.add(mesh(alongZ(new THREE.ConeGeometry(0.75, 3.2, 8)), WHITE, 0, 0, 5.6));
    const ck = mesh(new THREE.SphereGeometry(0.65, 8, 6), GLASS, 0, 0.55, 2.2); ck.scale.set(1, 0.8, 2.2); g.add(ck);
    const shape = new THREE.Shape();
    shape.moveTo(0, 3.2); shape.lineTo(6.2, -2.6); shape.lineTo(-6.2, -2.6); shape.closePath();
    const wing = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false });
    wing.rotateX(Math.PI / 2); wing.translate(0, 0.1, -0.6);
    g.add(mesh(wing, body));
    const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.lineTo(-2.4, 0); fin.lineTo(-3, 2.4); fin.lineTo(-2.1, 2.4); fin.closePath();
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.2, bevelEnabled: false });
    fg.rotateY(-Math.PI / 2); fg.translate(0.1, 0.5, -1.2);
    g.add(mesh(fg, WHITE));
    g.add(mesh(alongZ(new THREE.CylinderGeometry(0.9, 0.9, 0.6, 8)), METAL, 0, 0, -4.1));
    glow = mesh(new THREE.SphereGeometry(0.75, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffa040 }), 0, 0, -4.5);
    glow.scale.set(1, 1, 1.6);
    g.add(glow);
  } else { // halcón
    g.add(mesh(alongZ(new THREE.CylinderGeometry(1.1, 0.55, 9, 10)), body, 0, 0, 0));
    g.add(mesh(alongZ(new THREE.CylinderGeometry(1.15, 1.1, 1, 10)), WHITE, 0, 0, 4.6));
    g.add(mesh(new THREE.BoxGeometry(12.5, 0.3, 2.3), body, 0, -0.2, 0.9));
    for (const sx of [-6.1, 6.1]) g.add(mesh(new THREE.BoxGeometry(0.4, 0.32, 2.3), WHITE, sx, -0.2, 0.9));
    g.add(mesh(new THREE.BoxGeometry(4.6, 0.25, 1.3), body, 0, 0.2, -4));
    g.add(mesh(new THREE.BoxGeometry(0.25, 2.2, 1.5), WHITE, 0, 1.2, -4));
    const c = mesh(new THREE.SphereGeometry(0.75, 10, 8), GLASS, 0, 0.85, 1.2); c.scale.set(1, 0.9, 1.8); g.add(c);
    const p = propeller(0, 0, 5.3); g.add(p); props.push(p);
  }
  // capa de "brillo" para el parpadeo de invulnerabilidad
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { group: g, props, glow, body };
}
