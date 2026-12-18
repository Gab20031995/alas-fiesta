// Datos de los aviones (sin three.js, para que el teléfono los cargue rápido).
// speed: velocidad crucero · turn: manejo · hp: blindaje · dmg: daño por bala · rate: balas/seg · boost: multiplicador del turbo
export const PLANES = [
  { id: 'halcon', name: 'Halcón', desc: 'Equilibrado en todo', speed: 96, turn: 1.0, hp: 100, dmg: 7, rate: 9, boost: 1.6, bars: [3, 3, 3, 3] },
  { id: 'avispa', name: 'Avispa', desc: 'Biplano muy ágil', speed: 88, turn: 1.35, hp: 80, dmg: 6, rate: 12, boost: 1.65, bars: [2, 5, 2, 3] },
  { id: 'toro', name: 'Toro', desc: 'Pesado y resistente', speed: 90, turn: 0.8, hp: 150, dmg: 10, rate: 7, boost: 1.55, bars: [2, 2, 5, 5] },
  { id: 'rayo', name: 'Rayo', desc: 'Jet el más veloz', speed: 104, turn: 0.92, hp: 90, dmg: 7, rate: 9, boost: 1.7, bars: [5, 2, 3, 3] },
];
export const BAR_NAMES = ['Velocidad', 'Manejo', 'Blindaje', 'Poder'];
export function planeIndex(id) { const i = PLANES.findIndex((p) => p.id === id); return i < 0 ? 0 : i; }

