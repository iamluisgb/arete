// Saltos: vertical, sentadilla con salto y jumping jack.

import { flow } from './flow.js';
import { SIDE, UP } from './burpee.js';

const FOOT = { b: [0.058, 0.015, 0.13], pitch: 0 };

/**
 * Salto vertical con los dos pies. s = 0 en el aire; s = 1 en el fondo de la
 * flexión. Despegue y aterrizaje pasan por el mismo sitio: la punta del pie.
 * @param {object} o  deep: sentadilla completa antes de saltar · air: altura (m)
 */
export function jump({ deep = false, air = 0.24 } = {}) {
  const low = deep
    ? { H: [-0.25, 0.5], tr: 42 }
    : { H: [-0.2, 0.76], tr: 26 };
  const load = { p: [-0.32, -0.38, 0.07], at: 'S', f: [-0.6, -1, 0.001], d: [0, 0, -1], pole: [-1, 0.2, 0.3] };
  const up = deep ? { ...SIDE, p: [-0.12, -0.58, 0.1] } : UP;
  return flow([
    { s: 0, H: [-0.05, 1.02 + air], tr: -1, foot: { b: [-0.01, air, 0.13], pitch: 58 }, hand: up },
    { s: 0.3, H: [-0.03, 1.045], tr: 1, foot: { ...FOOT, pitch: 32 }, hand: deep ? SIDE : { p: [0.42, 0.1, 0], at: 'S', f: [1, 0.3, 0], d: [0, 0, -1], pole: [0, -0.6, 0.8] } },
    { s: 0.45, H: [-0.085, 0.955], tr: 4, foot: FOOT, hand: SIDE },
    { s: 1, ...low, foot: { ...FOOT, knee: [1, 0.1, 0.3] }, hand: deep ? { p: [0.36, -0.12, -0.12], at: 'S', f: [0.4, 1, -0.2], d: [0, 0, -1], pole: [0, -1, 0.5] } : load },
  ], { overhead: true });
}

/** Jumping jack: pies juntos y brazos abajo ↔ pies abiertos y brazos arriba, con un salto pequeño en medio. */
export function jack() {
  const knee = [1, 0, 0.6];
  return flow([
    { s: 0, H: [-0.08, 0.982], tr: 1, foot: { b: [0.058, 0.015, 0.09], pitch: 6, knee }, hand: { ...SIDE, p: [0.02, -0.62, 0.1] } },
    { s: 0.5, H: [-0.06, 1.078], tr: 1, foot: { b: [0.05, 0.07, 0.24], pitch: 34, knee }, hand: { p: [0.02, 0.04, 0.58], at: 'S', f: [0, 0.05, 1], d: [1, -0.3, 0], pole: [-0.4, -1, 0] } },
    { s: 1, H: [-0.075, 0.938], tr: 1, foot: { b: [0.058, 0.015, 0.4], pitch: 6, knee }, hand: { p: [0.02, 0.62, 0.0], at: 'S', f: [0, 1, -0.2], d: [1, 0, -0.3], pole: [-0.1, 0, 1] } },
  ], { overhead: true });
}
