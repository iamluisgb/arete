// Levantarse del suelo: el standup (de tumbado a de pie sin manos) y el burpee con salto de rana
// (bajar a pecho en el suelo, recoger los pies y saltar hacia delante).

import * as THREE from 'three';
import { M, rad, lerp, clamp, solve, v2, ANKLE_X, shoulderFrom, V3, both } from '../poses.js';
import { curves, legTo, armAt } from './keyed.js';
import { plankOnToes } from './pushup.js';

const STAND = M.ankleH + M.shank + M.thigh - 0.012;      // altura de la cadera de pie, rodilla sin bloquear

/** De tumbado boca arriba a de pie sin apoyar las manos. s = 0 tumbado, s = 1 de pie. */
export function standup() {
  const ax = ANKLE_X, cx = 0.42;                        // cx: centra el recorrido, que tumbado ocupa 2 m
  // hx, hy: cadera · tr: tronco (−90 tumbado) · fx, fy: tobillo · foot: punta del pie · flex, elbow: brazos.
  const at = curves([
    { t: 0, hx: -0.4, hy: 0.112, tr: -90, fx: 0.45, fy: 0.075, foot: 62, flex: 172, elbow: 8, neck: 0 },
    { t: 0.3, hx: -0.4, hy: 0.112, tr: -48, fx: -0.02, fy: M.ankleH, foot: 0, flex: 112, elbow: 6, neck: -12 },
    { t: 0.5, hx: -0.37, hy: 0.13, tr: 12, fx: ax, fy: M.ankleH, foot: 0, flex: 88, elbow: 4, neck: -6 },
    { t: 0.68, hx: -0.26, hy: 0.31, tr: 44, fx: ax, fy: M.ankleH, foot: 0, flex: 118, elbow: 4, neck: 0 },
    { t: 1, hx: ax, hy: STAND, tr: 1, fx: ax, fy: M.ankleH, foot: 0, flex: 6, elbow: 12, neck: 0 },
  ]);
  return s => {
    const p = at(s);
    const H = v2(p.hx + cx, p.hy), tr = rad(p.tr), S = shoulderFrom(H, tr);
    return {
      H, tr, headFollow: tr > 0 ? 0.45 : 0, neck: rad(p.neck), props: [], track: V3(H), overhead: true,
      legs: both((k, side) => legTo(H, v2(p.fx + cx, p.fy), p.foot, side)),
      arms: both((k, side) => armAt(S, tr, side, p.flex, p.elbow, { wristZ: lerp(0.26, 0.225, s) })),
    };
  };
}

/** Un burpee con salto de rana entero, de izquierda a derecha. Las fases, en `BURPEE_T`. */
export const BURPEE_T = { hands: 0.14, plank: 0.26, floor: 0.38, up: 0.5, feet: 0.6, takeoff: 0.7, air: 0.79, land: 0.88, stand: 1 };
export function burpeeFrog(o = {}) {
  const T = BURPEE_T, x0 = o.from ?? -0.12, jump = o.jump ?? 0.7;
  const a0 = x0 + ANKLE_X, a1 = a0 + jump;
  const handX = a0 + 0.4, handZ = 0.24;
  // La tabla: con los hombros sobre las manos, dónde quedan cadera y pies (como en las flexiones).
  const tabla = (shoulderY) => {
    const ball = v2(0, 0.02);
    const phi = solve(ph => plankOnToes(ball, ph, 0.1).S.y, shoulderY, rad(-5), rad(80));
    return plankOnToes(ball, phi, 0.1);
  };
  const alta = tabla(0.51), baja = tabla(0.17);
  const bx = handX - 0.01 - alta.S.x;                   // la bola del pie en la tabla
  const pitch = b => Math.atan2(b.legs.l.toe.y - b.legs.l.A.y, b.legs.l.toe.x - b.legs.l.A.x) * 180 / Math.PI - Math.atan2(M.toe.dy, M.toe.dx) * 180 / Math.PI;
  const deTabla = (t, b) => ({ t, hx: bx + b.H.x, hy: b.H.y, tr: b.tr * 180 / Math.PI, fx: bx + b.legs.l.A.x, fy: b.legs.l.A.y, foot: pitch(b), flex: 90, elbow: 5, neck: 8, follow: 0 });
  const manos = t => ({ t, hx: a0 - 0.1, hy: 0.44, tr: 78, fx: a0, fy: 0.115, foot: -14, flex: 85, elbow: 5, neck: 8, follow: 0.1 });
  // Los pies viajan por el aire y la cadera sube: si no, las rodillas barrerían el suelo.
  const pies = (t) => ({ t, hx: (a0 - 0.1 + bx + alta.H.x) / 2 - 0.02, hy: 0.66, tr: 108, fx: a0 - 0.48, fy: 0.2, foot: -50, flex: 85, elbow: 5, neck: 8, follow: 0.05 });
  const dePie = (t, x) => ({ t, hx: x, hy: STAND, tr: 1, fx: x, fy: M.ankleH, foot: 0, flex: 6, elbow: 12, neck: 0, follow: 0.45 });
  const at = curves([
    dePie(0, a0), manos(T.hands), pies((T.hands + T.plank) / 2), deTabla(T.plank, alta), deTabla(T.floor, baja), deTabla(T.up, alta), pies((T.up + T.feet) / 2), manos(T.feet),
    // Despega estirado hacia delante, vuela con las rodillas recogidas y cae en sentadilla.
    { t: T.takeoff, hx: a0 + 0.32, hy: 0.9, tr: 24, fx: a0 + 0.03, fy: 0.17, foot: -46, flex: 150, elbow: 10, neck: 0, follow: 0.6 },
    { t: T.air, hx: a0 + 0.5, hy: 0.98, tr: 34, fx: a0 + 0.6, fy: 0.36, foot: -8, flex: 128, elbow: 10, neck: 0, follow: 0.6 },
    { t: T.land, hx: a1 - 0.22, hy: 0.52, tr: 42, fx: a1, fy: M.ankleH, foot: 0, flex: 108, elbow: 8, neck: 0, follow: 0.5 },
    dePie(T.stand, a1),
  ]);
  const enSuelo = s => clamp((s - (T.hands - 0.05)) / 0.05, 0, 1) * clamp((T.feet + 0.04 - s) / 0.04, 0, 1);
  return s => {
    const p = at(s);
    const H = v2(p.hx, p.hy), tr = rad(p.tr), S = shoulderFrom(H, tr);
    const g = enSuelo(s);
    const pose = {
      H, tr, headFollow: p.follow, neck: rad(p.neck), props: [], track: V3(H), overhead: true, wristMax: 100,
      legs: both((k, side) => legTo(H, v2(p.fx, p.fy), p.foot, side, 0.105)),
    };
    pose.arms = both((k, side) => {
      if (g === 1) {
        return {
          palm: { point: new THREE.Vector3(handX, 0, side * handZ), down: new THREE.Vector3(0, -1, 0), fingers: new THREE.Vector3(1, 0, side * 0.3).normalize() },
          pole: new THREE.Vector3(-0.55, 0.15, side * 0.45),
        };
      }
      const libre = armAt(S, tr, side, p.flex, p.elbow, { wristZ: 0.225 });
      libre.wrist.lerp(new THREE.Vector3(handX - 0.06, 0.04, side * handZ), g);   // la mano llega al suelo, no salta
      return libre;
    });
    return pose;
  };
}
