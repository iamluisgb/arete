// Burpee y standup: de pie al suelo y vuelta, en una sola repetición. Se
// recorre de ida y de vuelta, así que cada postura vale para bajar y para subir.

import { flow, hipUnder } from './flow.js';
import { plankKey } from './pushup.js';

// Manos: colgando a los lados, en el suelo y por encima de la cabeza.
export const SIDE = { p: [0.02, -0.62, 0.06], at: 'S', f: [0.1, -1, 0.001], d: [0, 0, -1], pole: [-1, 0, 0.3] };
export const UP = { p: [0.03, 0.6, -0.04], at: 'S', f: [0, 1, 0.001], d: [1, 0, -0.4], pole: [0.2, 0, 1] };
const STAND_H = [-0.085, 0.972];
const FLAT = { b: [0.058, 0.015, 0.12], pitch: 0 };

/**
 * Burpee: salto ↔ de pie ↔ manos al suelo ↔ plancha ↔ pecho al suelo.
 * s = 0 en lo alto del salto (o de pie, si `jump` es false); s = 1 abajo.
 */
export function burpee({ jump = true } = {}) {
  const up = plankKey(-0.84, 0.51), low = plankKey(-0.84, 0.19);
  const hx = up.S.x + 0.01;                              // las manos, bajo los hombros en la plancha
  const bent = { x: up.S.x, y: up.S.y - 0.018 };         // en cuclillas, los codos no bloquean
  const FLOOR = { p: [hx, 0, 0.25], f: [1, 0, 0.3], d: [0, -1, 0], pole: [-0.55, 0.15, 0.45] };
  const keys = [
    { s: 0.16, H: STAND_H, tr: 0, foot: FLAT, hand: SIDE },
    { s: 0.3, H: [-0.24, 0.62], tr: 52, foot: { ...FLAT, pitch: 6 }, hand: { p: [hx - 0.05, 0.3, 0.24], f: [0.5, -1, 0.1], d: [-0.6, -0.7, 0], pole: [-0.8, 0.1, 0.4] } },
    { s: 0.42, H: hipUnder(bent, 84), tr: 84, follow: 0.1, neck: 6, foot: { b: [0.02, 0.015, 0.1], pitch: 36, knee: [1, 0.1, -0.05] }, hand: FLOOR },
    // Los pies salen hacia atrás a la vez, a ras de suelo.
    { s: 0.55, H: hipUnder(bent, 83), tr: 83, follow: 0, neck: 8, foot: { b: [-0.38, 0.1, 0.105], pitch: 62, knee: [0.8, -0.6, 0.05] }, hand: FLOOR },
    { s: 0.7, ...up, hand: FLOOR },
    { s: 1, ...low, hand: FLOOR },
  ];
  if (jump) {
    keys.unshift({ s: 0, H: [-0.06, 1.25], tr: -2, foot: { b: [-0.02, 0.24, 0.12], pitch: 55 }, hand: UP });
    keys.splice(1, 0, { s: 0.09, H: [-0.03, 1.045], tr: 0, foot: { ...FLAT, pitch: 30 }, hand: { p: [0.42, 0.1, 0], at: 'S', f: [1, 0.3, 0], d: [0, 0, -1], pole: [0, -0.6, 0.8] } });
  } else keys[0] = { ...keys[0], s: 0 };
  return flow(keys, { overhead: true });
}

/**
 * Standup: tumbado boca arriba ↔ sentado ↔ cuclillas ↔ de pie, sin apoyar las
 * manos. s = 0 tumbado; s = 1 de pie. Los pies no se mueven.
 */
export function standup() {
  const x = 0.2;                                         // el conjunto, centrado en la sala
  const foot = { b: [0.058 + x, 0.015, 0.1], pitch: 0, knee: [1, 0.1, 0] };
  const fwd = { p: [0.52, 0.06, 0.12], at: 'S', f: [1, 0, 0.001], d: [0, -1, 0], pole: [0, 0.1, 1] };
  return flow([
    { s: 0, H: [-0.46 + x, 0.115], tr: -87, follow: 0, foot, hand: { p: [0.2, 0.5, -0.04], at: 'S', f: [0.4, 1, 0.001], d: [0, 0, -1], pole: [0.3, 0, 1] } },
    { s: 0.3, H: [-0.45 + x, 0.115], tr: 0, foot, hand: fwd },
    { s: 0.42, H: [-0.39 + x, 0.15], tr: 38, foot, hand: fwd },
    { s: 0.58, H: [-0.33 + x, 0.33], tr: 52, foot, hand: fwd },
    { s: 0.8, H: [-0.27 + x, 0.68], tr: 32, foot, hand: fwd },
    { s: 1, H: [STAND_H[0] + x, STAND_H[1]], tr: 0, foot, hand: SIDE },
  ]);
}
