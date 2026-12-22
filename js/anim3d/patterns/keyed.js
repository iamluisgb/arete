// Movimientos con varias fases (levantarse del suelo, burpee, zancada de carrera): cada articulación
// sigue una curva que pasa por unas pocas posturas clave, y la rodilla y el codo salen de la
// geometría. Aquí están las piezas comunes; las posturas, en cada patrón.

import { M, rad, clamp, v2, add2, bend3, V3, HIP_Z } from '../poses.js';

/**
 * Curva suave por los puntos (ts[i], vs[i]) que nunca se pasa de ellos (Fritsch-Carlson): entre dos
 * posturas con la mano o el pie en el suelo, no se hunde. `periodic`: el último enlaza con el primero.
 */
export function curve(ts, vs, periodic = false) {
  const n = ts.length;
  const h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h.push(ts[i + 1] - ts[i]); d.push((vs[i + 1] - vs[i]) / h[i]); }
  const mid = (h0, d0, h1, d1) => (d0 * d1 <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1));
  const m = vs.map((_, i) => (i > 0 && i < n - 1 ? mid(h[i - 1], d[i - 1], h[i], d[i]) : 0));
  if (periodic) m[0] = m[n - 1] = mid(h[n - 2], d[n - 2], h[0], d[0]);
  return (t) => {
    t = clamp(t, ts[0], ts[n - 1]);
    let i = 0;
    while (i < n - 2 && t > ts[i + 1]) i++;
    const u = (t - ts[i]) / h[i], u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * h[i] * m[i] + (3 * u2 - 2 * u3) * vs[i + 1] + (u3 - u2) * h[i] * m[i + 1];
  };
}

/** Una curva por campo a partir de posturas clave: [{ t, campo: valor, … }, …]. */
export function curves(keys, periodic = false) {
  const ts = keys.map(k => k.t);
  const f = Object.fromEntries(Object.keys(keys[0]).filter(k => k !== 't').map(k => [k, curve(ts, keys.map(p => p[k]), periodic)]));
  return t => Object.fromEntries(Object.entries(f).map(([k, g]) => [k, g(t)]));
}

/** Punta del pie: el pie gira sobre el tobillo `pitch` grados (0 plano, + punta arriba). */
export const toeAt = (A, pitch) => {
  const a = rad(pitch);
  return v2(A.x + M.toe.dx * Math.cos(a) - M.toe.dy * Math.sin(a), A.y + M.toe.dx * Math.sin(a) + M.toe.dy * Math.cos(a));
};

/** Pierna de la cadera al tobillo `A`, con la rodilla hacia delante. */
export function legTo(H, A, pitch, side, z = HIP_Z) {
  const h = V3(H, side * z), a = V3(A, side * z);
  const d = a.clone().sub(h);
  return { A: a, K: bend3(h, a, M.thigh, M.shank, V3(v2(-d.y, d.x))), toe: V3(toeAt(A, pitch), side * z) };
}

/**
 * Brazo libre: `flex` grados desde colgando a lo largo del tronco (90 al frente, 180 por encima de la
 * cabeza, − hacia atrás) y `elbow` grados de codo doblado. `out`: cuánto se abre el codo (m).
 */
export function armAt(S, tr, side, flex, elbow, { out = 0.04, wristZ = 0.2 } = {}) {
  const down = a => v2(Math.sin(a), -Math.cos(a));
  const a = rad(flex) - tr;
  const e = add2(S, (d => v2(d.x * M.upper, d.y * M.upper))(down(a)));
  const w = add2(e, (d => v2(d.x * M.fore, d.y * M.fore))(down(a + rad(elbow))));
  return {
    wrist: V3(w, side * wristZ),
    pole: V3(e, side * (M.shoulderZ + out)).sub(V3(S, side * M.shoulderZ)).add(V3(v2(1e-4, -1e-4))),
  };
}
