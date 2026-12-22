// Motor de movimientos por posturas clave. Un ejercicio es una lista de datos:
// en qué momento (s), dónde está la cadera, cómo va el tronco y qué hacen pies
// y manos. Lo demás lo pone el motor:
//
//   · interpola con una cúbica monótona: un pie apoyado ni patina ni se hunde;
//   · rodillas y codos salen de las longitudes de los huesos;
//   · los contactos mandan: si una mano o un pie apoyado queda fuera de
//     alcance, se mueve la cadera, no se estira el hueso ni resbala el apoyo;
//   · una mano libre viaja en arco alrededor del hombro, no en línea recta
//     (que doblaría el codo a mitad de camino);
//   · ninguna rodilla atraviesa el suelo: se abre lo justo.
//
// Cómo escribir uno y cómo medirlo: docs/ANIM3D.md.

import * as THREE from 'three';
import { M, rad, v2, add2, rot2, shoulderFrom, V3, bend3, HIP_Z, kettlebell, goblet, barbell } from '../poses.js';

const vec = a => new THREE.Vector3(a[0], a[1], a[2]);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const quat = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);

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
const LEG = M.thigh + M.shank - 0.002;

/** Pierna de la cadera `hip` al tobillo `A`, con la rodilla hacia `pole` y sin atravesar el suelo. */
function solveLeg(hip, A, pole, side) {
  let K = bend3(hip, A, M.thigh, M.shank, pole);
  const line = A.clone().sub(hip).normalize();
  for (let a = 4; K.y < KNEE_FLOOR && a <= 88; a += 4) {
    const turned = [1, -1].map(sg => bend3(hip, A, M.thigh, M.shank, pole.clone().addScaledVector(line, -pole.dot(line)).applyAxisAngle(line, sg * rad(a))));
    K = turned[0].z * side > turned[1].z * side ? turned[0] : turned[1];
  }
  // Con la pierna más larga de lo que da, el pie se acerca: nunca se estira el hueso.
  return { K, A: K.clone().add(A.clone().sub(K).setLength(M.shank)) };
}

/** Pierna con la bola del pie en `ball` (x, y, z), el talón a `pitch` grados y la rodilla hacia `knee`. */
export function footLeg(H, side, ball, pitch, knee = [1, 0.1, 0.15]) {
  const A = V3(ankleOver(v2(ball[0], ball[1]), pitch), side * ball[2]);
  const leg = solveLeg(V3(H, side * HIP_Z), A, new THREE.Vector3(knee[0], knee[1], side * knee[2]), side);
  return { ...leg, toe: leg.A.clone().add(new THREE.Vector3(ball[0] - A.x, ball[1] - A.y, 0)), toeFlat: ball[1] < 0.05 ? 1 : 0 };
}

/** Giro de la pelvis: mirar `yaw`, inclinarse `tr` hacia +x y `lean` hacia +z. */
export const trunkQuat = (tr, yaw = 0, lean = 0) => quat(X, lean).multiply(quat(Z, -tr)).multiply(quat(Y, -yaw));

/** De la cadera al centro de los hombros, con la columna flexionada `b` de lado entre tres vértebras. */
const spine = b => {
  const v = new THREE.Vector3(-0.029, 0.12, 0);
  for (const [len, part] of [[0.1, 1 / 3], [0.1, 2 / 3], [0.164, 1]]) v.add(new THREE.Vector3(0, len, 0).applyAxisAngle(X, b * part));
  return v;
};

const HANG = { p: [0.03, -0.55, 0.03], at: 'S', f: [0.1, -1, 0], d: [0, 0, -1] };

/**
 * @param {Array} keys  posturas en orden. Distancias en metros, ángulos en grados:
 *   s · H: [x, y, z?] cadera · tr: tronco (0 de pie, 90 boca abajo, -90 boca arriba)
 *   yaw: hacia dónde mira (90 = a su derecha) · lean: inclinación a la derecha (+)
 *   twist: giro del pecho sobre la cadera (+ a la derecha) · bend: flexión lateral de la columna (+ a la derecha) · neck, follow, turn: cabeza
 *   foot | footL/footR: { b: [x, y, z] bola del pie, pitch: talón, out: punta, knee }
 *                    o  { a: tobillo, t: vector a la punta, knee } (pie de canto, empeine)
 *   hand | handL/handR: { p, at, f: dedos, d: mira la palma, pole: hacia dónde el codo }
 *     at: sin él, punto del mundo (apoyo) · 'S' desde su hombro en ejes del mundo ·
 *         'C' desde su hombro en ejes del pecho (delante, arriba, fuera)
 *     'sigue' en lugar de los datos: la mano va de camino entre la postura anterior y la siguiente
 *     recto: bloqueo exacto, el codo estirado del todo en esa dirección
 *     con pesa: axis (el asa), down (hacia dónde cuelga la bola), back (el dorso)
 *   fijo: true si la postura define el ejercicio y el autoajuste no debe tocarla
 *   La z de cada lado es hacia fuera: vale igual para los dos. Con `world`, z del mundo.
 * @param {object} o  overhead, props fijos, world, kb: 'R' | 'L' | 'LR' (qué manos llevan pesa) | 'goblet',
 *   bar: 'LR' (barra a dos manos, siempre horizontal) | 'R' (a una, a lo largo de `axis`) · wristMax
 */
export function flow(keys, { overhead = false, props = [], world = false, kb = '', bar = '', wristMax = 100 } = {}) {
  const T = {};
  const num = (name, f, ks = keys) => { T[name] = monotone(ks.map(k => k.s), ks.map(f)); };
  const vec3 = (name, f, ks = keys) => { const v = ks.map(f), x = ks.map(k => k.s); [0, 1, 2].forEach(i => { T[name + i] = monotone(x, v.map(a => a[i])); }); };
  const at = (name, s) => new THREE.Vector3(T[name + 0](s), T[name + 1](s), T[name + 2](s));
  const frame = k => {
    const Q = trunkQuat(rad(k.tr), rad(k.yaw || 0), rad(k.lean || 0));
    return { Q, b: rad(k.bend || 0), C: Q.clone().multiply(quat(X, rad(k.bend || 0))).multiply(quat(Y, -rad(k.twist || 0))) };
  };
  const chest = (H, Q, b) => H.clone().add(spine(b).applyQuaternion(Q));

  vec3('H', k => [k.H[0], k.H[1], k.H[2] || 0]);
  for (const n of ['tr', 'yaw', 'lean', 'twist', 'bend', 'neck', 'turn', 'curl']) num(n, k => rad(k[n] || 0));
  num('follow', k => k.follow ?? 0.45);
  for (const [L, side] of [['L', -1], ['R', 1]]) {
    const out = world ? 1 : side, m = a => [a[0], a[1], out * a[2]];
    const foot = k => {
      const f = k['foot' + L] || k.foot, knee = m(f.knee || [1, 0.1, 0.15]);
      if (f.a) return { a: m(f.a), t: m(f.t), knee, flat: 0 };
      const o = rad(f.out || 0), A = ankleOver(v2(f.b[0], f.b[1]), f.pitch || 0), dx = f.b[0] - A.x, c = Math.cos(o), sn = out * Math.sin(o);
      const t = [dx * c, f.b[1] - A.y, dx * sn];
      return { a: [f.b[0] - t[0], A.y, out * f.b[2] - t[2]], t, flat: f.b[1] < 0.05 ? 1 : 0, yaw: out * o,
        knee: f.knee || !o ? knee : [c, 0.1, sn] };
    };
    vec3('a' + L, k => foot(k).a); vec3('t' + L, k => foot(k).t); vec3('kn' + L, k => foot(k).knee);
    num('fl' + L, k => foot(k).flat); num('ty' + L, k => foot(k).yaw || 0);
    // Mano: todo a ejes del mundo en cada postura; en vuelo, dirección y distancia desde el hombro.
    const hand = k => {
      const h = k['hand' + L] || k.hand || HANG, { Q, C, b } = frame(k);
      const sh = chest(vec([k.H[0], k.H[1], k.H[2] || 0]), Q, b).add(new THREE.Vector3(0, 0, side * M.shoulderZ).applyQuaternion(C));
      const turn = v => { const w = vec(h.at === 'C' ? [v[0], v[1], side * v[2]] : m(v)); return h.at === 'C' ? w.applyQuaternion(C) : w; };
      const off = h.at ? turn(h.p) : vec(m(h.p)).sub(sh);
      return { c: h.at ? 0 : 1, p: off.clone().add(sh).toArray(), len: off.length(), st: h.recto ? 1 : 0, dir: off.normalize().toArray(),
        f: turn(h.f || [1, 0, 0.001]).toArray(), d: turn(h.d || [0, -1, 0]).toArray(), pole: turn(h.pole || [-1, 0, 0.3]).toArray(),
        axis: turn(h.axis || [1, 0, 0]).toArray(), down: turn(h.down || [0, -1, 0]).toArray(), back: turn(h.back || [0, 0, 1]).toArray() };
    };
    const ks = keys.filter(k => (k['hand' + L] || k.hand) !== 'sigue');   // esa mano va de camino: esta postura no la fija
    const hs = ks.map(hand), of = n => k => hs[ks.indexOf(k)][n];
    for (const n of ['p', 'dir', 'f', 'd', 'pole', 'axis', 'down', 'back']) vec3(n + L, of(n), ks);
    num('len' + L, of('len'), ks); num('c' + L, of('c'), ks); num('st' + L, of('st'), ks);
  }

  return s => {
    const v = n => T[n](s), H = at('H', s), Q = trunkQuat(v('tr'), v('yaw'), v('lean')), C = Q.clone().multiply(quat(X, v('bend'))).multiply(quat(Y, -v('twist')));
    const hipOff = side => new THREE.Vector3(0, 0, side * HIP_Z).applyQuaternion(Q);
    const shOff = side => spine(v('bend')).applyQuaternion(Q).add(new THREE.Vector3(0, 0, side * M.shoulderZ).applyQuaternion(C));
    const grip = L => kb !== 'goblet' && (kb + bar).includes(L);
    const reach = L => (grip(L) ? M.upper + M.fore + M.gripOff - 0.03 : M.upper + M.fore + 0.055);
    // Los contactos mandan: la cadera cede hasta que todo llega.
    const pins = [];
    for (const [L, side] of [['L', -1], ['R', 1]]) {
      pins.push([hipOff(side), at('a' + L, s), LEG]);
      if (v('c' + L) > 0.98 && kb !== 'goblet') pins.push([shOff(side), at('p' + L, s), reach(L)]);
    }
    for (let i = 0; i < 12; i++) for (const [off, p, max] of pins) {
      const d = p.clone().sub(H).sub(off), over = d.length() - max;
      if (over > 0) H.addScaledVector(d.normalize(), over);
    }
    const pose = {
      H: v2(H.x, H.y), hipZ: H.z, tr: v('tr'), yaw: v('yaw'), lean: v('lean'), twist: v('twist'), bend: v('bend'), curl: v('curl') || undefined,
      headFollow: v('follow'), neck: v('neck'), headTurn: v('turn'), overhead, wristMax, props: [...props], legs: {}, arms: {},
    };
    pose.track = V3(pose.H, pose.hipZ);
    for (const [k, L, side] of [['l', 'L', -1], ['r', 'R', 1]]) {
      const t = at('t' + L, s), leg = solveLeg(H.clone().add(hipOff(side)), at('a' + L, s), at('kn' + L, s), side);
      pose.legs[k] = { ...leg, toe: leg.A.clone().add(t), toeFlat: v('fl' + L) > 0.5 && leg.A.y + t.y < 0.05 ? 1 : 0, toeYaw: v('ty' + L) };
      if (kb === 'goblet') continue;
      const sh = H.clone().add(shOff(side)), c = v('c' + L);
      const free = at('dir' + L, s).normalize().multiplyScalar(Math.min(v('len' + L), reach(L)));
      const point = at('p' + L, s).sub(sh).lerp(free, 1 - c);
      if (point.length() > reach(L)) point.setLength(reach(L));
      const pole = at('pole' + L, s), toSh = point.clone().negate();
      point.add(sh);
      if (grip(L)) {
        const axis = at('axis' + L, s).normalize();
        pose.arms[k] = { grip: { point, axis, forearm: toSh.normalize().addScaledVector(pole.clone().normalize(), 0.6), back: at('back' + L, s), straight: v('st' + L) }, pole };
        if (!bar) pose.props.push(kettlebell(point, axis, at('down' + L, s)));
        else if (bar === L) pose.props.push({ kind: 'barbell', pos: point, dir: axis });
        if (L === 'R') pose.track = point;
      } else pose.arms[k] = { palm: { point, free: c < 0.98, fingers: at('f' + L, s).normalize(), down: at('d' + L, s).normalize() }, pole };
    }
    if (bar === 'LR') {
      // Una barra es rígida: los dos puños a la misma altura y a la misma distancia del centro.
      const l = pose.arms.l.grip.point, r = pose.arms.r.grip.point, c = l.clone().add(r).multiplyScalar(0.5), half = Math.abs(r.z - l.z) / 2;
      l.set(c.x, c.y, c.z - half); r.set(c.x, c.y, c.z + half);
      const prop = { ...barbell(v2(c.x, c.y)), pos: c };
      pose.props.push(prop);
      pose.link = { prop, points: [l, r] };
      pose.track = c;
    }
    if (kb === 'goblet') {
      const g = goblet(shoulderFrom(pose.H, pose.tr), pose.tr, 0.265);
      const z = new THREE.Vector3(0, 0, pose.hipZ);
      for (const a of Object.values(g.arms)) a.grip.point.add(z);
      for (const p of g.props) p.handle.add(z);
      Object.assign(pose, { arms: g.arms, track: g.track, props: [...pose.props, ...g.props] });
    }
    return pose;
  };
}
