// Vocabulario para escribir movimientos (moves.js): posturas del cuerpo y
// colocaciones de la mano, ya medidas. Cada una es un trozo de postura clave de
// patterns/flow.js; se combinan y se retocan con el operador de propagación.

import { M, ANKLE_X, rad, solve, v2, add2, polar, shoulderFrom } from './poses.js';
import { plankKey } from './patterns/pushup.js';

const deg = r => r * 180 / Math.PI;
const A = v2(ANKLE_X, M.ankleH);
const hipOf = (K, p) => add2(K, v2(-M.thigh * Math.sin(p), M.thigh * Math.cos(p)));

/** Pies planos a `ancho` del centro, con la punta abierta `out` grados. */
export const pies = (ancho = 0.12, out = 5) => ({ b: [ANKLE_X + M.toe.dx, 0.015, ancho], pitch: 0, out });

/** De pie. */
export const dePie = (ancho, out) => ({ H: [ANKLE_X, 0.972], tr: 0, foot: pies(ancho, out) });

/** Cuerpo apoyado en los dos pies: tibia y tronco dados, y la cadera donde el peso cae sobre el mediopié. */
function apoyado(shank, trunk, sx, ancho, out) {
  const K = add2(A, polar(M.shank, rad(shank)));
  const H = hipOf(K, solve(p => -shoulderFrom(hipOf(K, p), rad(trunk)).x, -sx, rad(-8), rad(125)));
  return { H: [H.x, H.y], tr: trunk, foot: pies(ancho, out) };
}
/** Bisagra de cadera: d de 0 (de pie) a 1 (tronco a 62°, tibias casi verticales). */
export const bisagra = (d = 1, ancho = 0.25, out = 14) => (d <= 0 ? dePie(ancho, out) : apoyado(13 * d, 62 * d, -0.114 + 0.264 * d, ancho, out));
/** Sentadilla: d de 0 a 1 (muslos paralelos al suelo). */
export const sentadilla = (d = 1, ancho = 0.2, out = 15) => {
  const K = add2(A, polar(M.shank, rad(34) * d)), H = hipOf(K, rad(100) * d);
  const tr = d <= 0 ? 0 : solve(t => shoulderFrom(H, t).x, 0.03 + 0.05 * d, rad(-5), rad(75));
  return { H: [H.x, H.y], tr: deg(tr), foot: pies(ancho, out) };
};
/** Plancha con los hombros a `y` del suelo (0,51 = brazos estirados). */
export const plancha = (y = 0.51, x = -0.84, ancho = 0.09) => { const { S, ...k } = plankKey(x, y, ancho); return k; };
export const hombrosEnPlancha = (y = 0.51, x = -0.84) => plankKey(x, y).S;
/** Tumbado boca arriba, con la cadera en `x`. */
export const bocaArriba = (x = 0) => ({ H: [x, 0.115], tr: -88, follow: 0 });

// ── Manos ────────────────────────────────────────────────
const DOWN = [0, -1, 0];
/** Colgando al lado. */
export const cuelga = { p: [0.02, -0.62, 0.07], at: 'S', f: [0.1, -1, 0.001], d: [0, 0, -1], pole: [-1, 0, 0.3] };
/** Contrapeso, al frente y abierta. */
export const contrapeso = { p: [0.28, -0.3, 0.2], at: 'C', f: [1, 0.2, 0], d: DOWN, pole: [-0.4, -1, 0.5] };
/** Palma en el suelo. */
export const suelo = (x, z, dedos = [1, 0, 0.3]) => ({ p: [x, 0, z], f: dedos, d: DOWN, pole: [-0.6, 0.2, 0.5] });
/** Pesa rusa en rack: puño junto a la clavícula y la bola por fuera del antebrazo. */
export const rack = { p: [0.165, -0.03, -0.1], at: 'C', axis: [1, 0.2, -0.5], down: [0, -0.3, 1], back: [0.2, 0, 1], pole: [0.3, -1, -0.2] };
/** Pesa rusa bloqueada arriba: brazo vertical y la bola detrás del antebrazo. */
export const arriba = { recto: true, p: [0.0, 0.585, -0.01], at: 'S', axis: [0.25, 0, 1], down: [-0.85, -0.5, 0.1], back: [-1, 0, 0.3], pole: [-0.2, 0, 1] };
/**
 * Pesa colgando de un brazo estirado, a `ang` grados de la vertical (− entre
 * las piernas, + delante). `retraso`: cuánto va la bola por detrás del brazo.
 */
export const pendulo = (ang, retraso = 0, dentro = M.shoulderZ) => {
  const r = Math.sqrt(0.57 ** 2 - dentro ** 2), a = rad(ang), b = rad(ang - retraso);
  return { p: [r * Math.sin(a), -r * Math.cos(a), -dentro], at: 'S', axis: [0, 0, 1], down: [Math.sin(b), -Math.cos(b), 0],
    back: [Math.cos(a), Math.sin(a), 0], pole: [-0.3, -0.4, 1] };
};
