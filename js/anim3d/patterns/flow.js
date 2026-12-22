// Movimientos de varias fases (burpee, standup, saltos): de pie, cuclillas,
// plancha y suelo en una sola repetición. No caben en una regla con una
// profundidad, así que se escriben como posturas clave: dónde están la cadera,
// el tronco, la bola de cada pie y cada mano. Entre una y otra se interpola con
// una cúbica monótona (no se pasa de largo: un pie apoyado no se hunde ni
// patina) y las rodillas y los codos salen de las longitudes de los huesos.

import * as THREE from 'three';
import { M, rad, v2, add2, rot2, shoulderFrom, V3, bend3, HIP_Z } from '../poses.js';

/** Cúbica monótona (Fritsch–Carlson) por los puntos (xs, ys). */
export function monotone(xs, ys) {
  const n = xs.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  for (let i = 0; i < n; i++) {
    const a = d[i - 1], b = d[i];
    m.push(i === 0 || i === n - 1 || a * b <= 0 ? 0 : 2 * a * b / (a + b));
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Tobillo a partir de la bola del pie y de cuánto sube el talón (grados). */
export const ankleOver = (ball, pitch) => add2(ball, rot2(v2(-M.toe.dx, -M.toe.dy), -rad(pitch)));

/** Cadera [x, y] que deja los hombros en `S` con el tronco a `tr` grados. */
export const hipUnder = (S, tr) => { const o = shoulderFrom(v2(0, 0), rad(tr)); return [S.x - o.x, S.y - o.y]; };

const KNEE_FLOOR = 0.06;                                 // radio de la rodilla

/** Pierna con la bola del pie en `ball` (x, y, z), el talón a `pitch` grados y la rodilla hacia `knee`. */
export function footLeg(H, side, ball, pitch, knee = [1, 0.1, 0.15], hipZ = 0) {
  const A = V3(ankleOver(v2(ball[0], ball[1]), pitch), side * ball[2] + hipZ);
  const hip = V3(H, side * HIP_Z + hipZ);
  const pole = new THREE.Vector3(knee[0], knee[1], side * knee[2]);
  let K = bend3(hip, A, M.thigh, M.shank, pole);
  // Si la rodilla rozaría el suelo al pasar, se abre hacia fuera lo justo.
  const line = A.clone().sub(hip).normalize();
  for (let a = 4; K.y < KNEE_FLOOR && a <= 60; a += 4) {
    const turned = [1, -1].map(sg => bend3(hip, A, M.thigh, M.shank, pole.clone().addScaledVector(line, -pole.dot(line)).applyAxisAngle(line, sg * rad(a))));
    K = turned[0].z * side > turned[1].z * side ? turned[0] : turned[1];
  }
  // Con la pierna más larga de lo que da, el pie se acerca: nunca se estira el hueso.
  const foot = K.clone().add(A.clone().sub(K).setLength(M.shank));
  const toe = foot.clone().add(new THREE.Vector3(ball[0] - A.x, ball[1] - A.y, 0));
  return { A: foot, K, toe, toeFlat: ball[1] < 0.05 ? 1 : 0 };
}

const REST = { knee: [1, 0.1, 0.15], pole: [-1, 0, 0.3], neck: 0, follow: 0.45, pitch: 0 };

/**
 * @param {Array} keys  posturas en orden: { s, H: [x, y], tr (grados), neck, follow,
 *   foot | footL/footR: { b: [x, y, z] bola, pitch, knee },
 *   hand | handL/handR: { p: [x, y, z] palma, at: 'S' si es relativa al hombro, f: dedos, d: hacia dónde mira la palma, pole } }
 *   En x, y, z la z es hacia fuera del cuerpo: vale igual para los dos lados.
 */
export function flow(keys, { overhead = false, props = [] } = {}) {
  const xs = keys.map(k => k.s), tracks = {};
  const add = (name, f) => { tracks[name] = monotone(xs, keys.map(f)); };
  const vec = (name, f) => [0, 1, 2].forEach(i => add(name + i, k => f(k)[i]));
  add('hx', k => k.H[0]); add('hy', k => k.H[1]); add('tr', k => rad(k.tr));
  add('neck', k => rad(k.neck ?? REST.neck)); add('follow', k => k.follow ?? REST.follow);
  for (const L of ['L', 'R']) {
    const foot = k => k['foot' + L] || k.foot, hand = k => k['hand' + L] || k.hand;
    vec('b' + L, k => foot(k).b); vec('kn' + L, k => foot(k).knee || REST.knee); add('pi' + L, k => foot(k).pitch ?? REST.pitch);
    vec('p' + L, k => {
      const h = hand(k);
      if (h.at !== 'S') return h.p;
      const S = shoulderFrom(v2(...k.H), rad(k.tr));
      return [S.x + h.p[0], S.y + h.p[1], M.shoulderZ + h.p[2]];
    });
    vec('f' + L, k => hand(k).f); vec('d' + L, k => hand(k).d); vec('po' + L, k => hand(k).pole || REST.pole);
  }
  const at = (name, s) => [0, 1, 2].map(i => tracks[name + i](s));
  const far = M.upper + M.fore + 0.07;
  return s => {
    const H = v2(tracks.hx(s), tracks.hy(s)), tr = tracks.tr(s), S = shoulderFrom(H, tr);
    const pose = { H, tr, legs: {}, arms: {}, props, track: V3(H), headFollow: tracks.follow(s), neck: tracks.neck(s), overhead, wristMax: 100 };
    for (const [k, L, side] of [['l', 'L', -1], ['r', 'R', 1]]) {
      pose.legs[k] = footLeg(H, side, at('b' + L, s), tracks['pi' + L](s), at('kn' + L, s));
      const out = a => new THREE.Vector3(a[0], a[1], side * a[2]);
      const sh = V3(S, side * M.shoulderZ), p = out(at('p' + L, s)).sub(sh);
      if (p.length() > far) p.setLength(far);
      p.add(sh);
      pose.arms[k] = { palm: { point: p, free: p.y > 0.004, fingers: out(at('f' + L, s)).normalize(), down: out(at('d' + L, s)).normalize() }, pole: out(at('po' + L, s)) };
    }
    return pose;
  };
}
