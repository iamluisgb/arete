// Escaladores: plancha con los brazos estirados y las rodillas al pecho, una
// cada vez. s = 0 rodilla derecha delante; s = 1 la izquierda. La que vuelve
// apoya la bola del pie; la que va no toca el suelo.

import { flow, hipUnder } from './flow.js';
import { plankKey } from './pushup.js';

export function climber() {
  const up = plankKey(-0.8, 0.515), hx = up.H[0];
  const hand = { p: [up.S.x + 0.01, 0, 0.23], f: [1, 0, 0.25], d: [0, -1, 0], pole: [-0.7, 0.15, 0.3] };
  const back = up.foot;
  const mid = { b: [hx - 0.16, 0.07, 0.09], pitch: 66, knee: [1, -0.1, -0.05] };
  const inn = { b: [hx - 0.04, 0.05, 0.07], pitch: 70, knee: [1, 0, -0.2] };
  const body = { ...up, foot: undefined, hand };
  return flow([
    { s: 0, ...body, footL: back, footR: inn },
    // La cadera sube un poco en el cambio: es lo que deja pasar las rodillas sin rozar el suelo.
    { s: 0.5, ...body, H: hipUnder(up.S, up.tr + 11), tr: up.tr + 11, footL: mid, footR: mid },
    { s: 1, ...body, footL: inn, footR: back },
  ]);
}
