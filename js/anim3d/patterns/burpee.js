// Burpee y standup: de pie al suelo y vuelta, en una sola repetición. Se
// recorre de ida y de vuelta, así que cada postura vale para bajar y para subir
// (menos el salto de rana, que avanza).

import { hipUnder } from './flow.js';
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
    { s: 0.16, H: STAND_H, tr: 0, foot: FLAT, hand: jump ? { p: [0.5, -0.16, 0], at: 'S', f: [1, -0.3, 0], d: [0, 0, -1], pole: [0, -0.6, 0.8] } : SIDE },
    { s: 0.3, H: [-0.24, 0.62], tr: 52, foot: { ...FLAT, pitch: 6 }, hand: { p: [0.22, -0.48, 0.04], at: 'S', f: [0.6, -1, 0.1], d: [-0.6, -0.7, 0], pole: [-0.8, 0.1, 0.4] } },
    { s: 0.42, H: hipUnder(bent, 84), tr: 84, follow: 0.1, neck: 6, foot: { b: [0.02, 0.015, 0.1], pitch: 36, knee: [1, 0.1, -0.05] }, hand: FLOOR },
    // Los pies salen hacia atrás a la vez, a ras de suelo.
    { s: 0.55, H: hipUnder(bent, 83), tr: 83, follow: 0, neck: 8, foot: { b: [-0.38, 0.1, 0.105], pitch: 62, knee: [0.8, -0.6, 0.05] }, hand: FLOOR },
    { s: 0.7, ...up, hand: FLOOR },
    { s: 1, ...low, hand: FLOOR },
  ];
  if (jump) {
    keys.unshift({ s: 0, H: [-0.06, 1.25], tr: -2, foot: { b: [-0.02, 0.24, 0.12], pitch: 55 }, hand: UP });
    keys.splice(1, 0, { s: 0.09, H: [-0.03, 1.045], tr: 0, foot: { ...FLAT, pitch: 30 }, hand: 'sigue' });
  } else keys[0] = { ...keys[0], s: 0 };
  return keys;
}

/**
 * Burpee con salto de rana, de izquierda a derecha: de pie → manos al suelo → pecho al suelo →
 * pies a las manos → salto largo hacia delante → cae en sentadilla → de pie. No se recorre de
 * vuelta: `FROG` dice en qué momento está cada fase.
 */
export const FROG = { hands: 0.14, floor: 0.36, feet: 0.57, air: 0.75, land: 0.86 };
export function burpeeFrog({ from = -0.15, jump = 0.7 } = {}) {
  const move = (k, s, dx, extra = {}) => ({ ...k, s, H: [k.H[0] + dx, k.H[1]], foot: { ...k.foot, b: [k.foot.b[0] + dx, k.foot.b[1], k.foot.b[2]] },
    hand: k.hand.at ? k.hand : { ...k.hand, p: [k.hand.p[0] + dx, k.hand.p[1], k.hand.p[2]] }, ...extra });
  const [stand, crouch, hands, back, up, low] = burpee({ jump: false }), x = from, x1 = from + jump;
  const fwd = (a, b) => ({ p: [a, b, 0.04], at: 'S', f: [a, b, 0.001], d: [0, -1, 0], pole: [0, -0.3, 1] });
  return [
    move(stand, 0, x), move(crouch, 0.08, x), move(hands, FROG.hands, x), move(back, 0.2, x), move(up, 0.27, x),
    move(low, FROG.floor, x), move(up, 0.45, x), move(back, 0.51, x), move(hands, FROG.feet, x),
    { s: 0.67, H: [x + 0.28, 0.86], tr: 30, foot: { ...FLAT, b: [x + 0.058, 0.02, 0.12], pitch: 48 }, hand: fwd(0.5, -0.12) },
    { s: FROG.air, H: [x + 0.5, 0.98], tr: 34, foot: { ...FLAT, b: [x + 0.7, 0.3, 0.12], pitch: 14 }, hand: fwd(0.55, 0.12) },
    { s: FROG.land, H: [x1 - 0.27, 0.52], tr: 40, foot: { ...FLAT, b: [x1 + 0.058, 0.015, 0.12] }, hand: fwd(0.52, -0.05) },
    move(stand, 1, x1),
  ];
}

/**
 * Standup: tumbado boca arriba ↔ sentado ↔ cuclillas ↔ de pie, sin apoyar las
 * manos. s = 0 tumbado; s = 1 de pie. Los pies no se mueven.
 */
export function standup() {
  const x = 0.2;                                         // el conjunto, centrado en la sala
  const foot = { b: [0.058 + x, 0.015, 0.1], pitch: 0, knee: [1, 0.1, 0] };
  const fwd = { p: [0.5, 0.16, 0.24], at: 'S', f: [1, 0, 0.001], d: [0, -1, 0], pole: [0, 0.1, 1] };
  return [
    { s: 0, H: [-0.46 + x, 0.115], tr: -87, follow: 0, foot, hand: { p: [0.2, 0.5, -0.04], at: 'S', f: [0.4, 1, 0.001], d: [0, 0, -1], pole: [0.3, 0, 1] } },
    { s: 0.3, H: [-0.45 + x, 0.115], tr: 0, foot, hand: fwd },
    { s: 0.42, H: [-0.39 + x, 0.15], tr: 38, foot, hand: fwd },
    { s: 0.58, H: [-0.33 + x, 0.33], tr: 52, foot, hand: fwd },
    { s: 0.8, H: [-0.27 + x, 0.68], tr: 32, foot, hand: fwd },
    { s: 1, H: [STAND_H[0] + x, STAND_H[1]], tr: 0, foot, hand: SIDE },
  ];
}
