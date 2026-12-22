// La figura: atleta anatómico tallado en mármol (o fundido en bronce), con
// pantalón corto y manos en puño. La malla, el pelo y las texturas salen de
// tools/anim3d-figura (base MakeHuman, CC0; la musculatura es nuestra).
// `apply(pose)` coloca el esqueleto en una pose de poses.js.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { M, rad, BAR_R, PLATE_R, KB } from './poses.js';
import { trunkQuat } from './patterns/flow.js';

const Z = new THREE.Vector3(0, 0, 1);
const V = (p, z = 0) => new THREE.Vector3(p.x, p.y, z);

// ── Materiales ───────────────────────────────────────────
// Cada vértice sabe de qué músculo es y cuánto sobresale (`_flex`: músculo,
// relieve, lado). Contraerlo es empujarlo un poco más hacia fuera.
const FLEX_H = 0.011, HALF = 0.95;                       // relieve máximo (m) y media talla de la malla cuantizada (QS/2 en el constructor)
function flexing(m, uFlex) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uFlex = uFlex;
    sh.vertexShader = `attribute vec4 _flex;\nuniform float uFlex[${uFlex.value.length}];\n` + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed += normalize(objectNormal) * (_flex.y / 255.0 * ${(FLEX_H / HALF).toFixed(5)} * uFlex[int(_flex.x) * 2 + int(_flex.z)]);`);
  };
  m.customProgramCacheKey = () => 'piel-flex';
  return m;
}

/** Tela de punto: cinturilla con canalé, costuras y un tejido fino que rompe el plano liso. `uv.y` es la altura en reposo. */
const WAIST_Y = 1.045, HEM_Y = 0.70;
function clothMaterial(params) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.92, metalness: 0, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x9a8a78), side: THREE.DoubleSide, ...params });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec2 vTela;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTela = uv * 2.0;');
    sh.fragmentShader = 'varying vec2 vTela;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float y = vTela.y;
  float band = smoothstep(${(WAIST_Y - 0.031).toFixed(4)}, ${(WAIST_Y - 0.029).toFixed(4)}, y);
  float seam = smoothstep(0.0022, 0.0006, min(abs(y - ${(WAIST_Y - 0.03).toFixed(4)}), abs(y - ${(HEM_Y + 0.022).toFixed(4)})));
  float fw = fwidth(y) * 260.0;
  float rib = mix(0.5 + 0.5 * sin(vTela.x * 900.0), 0.5, clamp(fwidth(vTela.x) * 300.0, 0.0, 1.0)) * band;
  diffuseColor.rgb *= (1.0 + 0.35 * band - 0.35 * rib) * (1.0 - 0.5 * seam);`);
  };
  m.customProgramCacheKey = () => 'tela';
  return m;
}

// ── Manos ────────────────────────────────────────────────
// Un puño fijo con forma de agarre: cada dedo rodea la barra con sus tres
// falanges como cuerdas de un mismo círculo. En cada fotograma la mano entera
// se coloca con el centro de ese círculo sobre el implemento.
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const GRIP_R = BAR_R + 0.0105;                          // del centro de la barra al hueso del dedo

/** Base ortonormal (como matriz) a partir de un eje y una segunda dirección. */
function basis(a, u) {
  const e1 = a.clone().normalize();
  const e2 = u.clone().addScaledVector(e1, -u.dot(e1)).normalize();
  const e3 = new THREE.Vector3().crossVectors(e1, e2);
  return new THREE.Matrix4().makeBasis(e1, e2, e3);
}

/** Codo a partir de hombro, muñeca y hacia dónde debe apuntar. */
function twoBone(root, target, a, b, pole) {
  const dir = new THREE.Vector3().subVectors(target, root);
  const d = Math.min(Math.max(dir.length(), Math.abs(a - b) + 1e-4), a + b - 1e-4);
  dir.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(a * a - along * along, 0));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return root.clone().addScaledVector(dir, along).addScaledVector(p, h);
}

export async function createFigure(scene, base = 'model/') {
  const B = {};
  const rest = new Map();
  const fist = {};
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion();
  const wp = n => B[n].getWorldPosition(new THREE.Vector3());

  function rotateWorld(bone, delta) {
    bone.getWorldQuaternion(_q);
    bone.parent.getWorldQuaternion(_p);
    bone.quaternion.copy(_p.invert().multiply(delta.clone().multiply(_q)));
    bone.updateMatrixWorld(true);
  }
  function aim(bone, child, target) {
    bone.getWorldPosition(_v);
    child.getWorldPosition(_w);
    const cur = _w.sub(_v).normalize();
    const want = target.clone().sub(_v).normalize();
    rotateWorld(bone, new THREE.Quaternion().setFromUnitVectors(cur, want));
  }

  // ── Carga ──
  const gltf = await new GLTFLoader().loadAsync(base + 'hero.gltf');
  const model = gltf.scene;
  model.rotation.y = Math.PI / 2;                     // el modelo mira a +z; el atleta, a +x
  scene.add(model);
  const { musculos, frente, medio } = gltf.parser.json.extras;
  const parts = {};
  model.traverse(o => {
    if (o.isBone) { B[o.name] = o; rest.set(o, { p: o.position.clone(), q: o.quaternion.clone() }); }
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; parts[o.name] = o; }
  });
  const body = parts.cuerpo;
  parts.pantalon.userData.cloth = true;
  model.updateMatrixWorld(true);
  const toeRest = { l: B.ball_l.getWorldQuaternion(new THREE.Quaternion()), r: B.ball_r.getWorldQuaternion(new THREE.Quaternion()) };

  // ── Acabados ──
  // Las texturas horneadas traen el relieve fino, la oclusión de los surcos y
  // la veta. El bronce usa la misma como pátina: lo hundido, oscuro.
  const tex = async (file, srgb) => {
    const t = await new THREE.TextureLoader().loadAsync(base + file);
    t.flipY = false; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const [marbleMap, normalMap] = await Promise.all([tex('body_marble.webp', true), tex('body_normal.webp')]);
  const uFlex = { value: new Array((musculos.length + 1) * 2).fill(0) };
  const MARBLE = { color: 0xcdbfad, roughness: 0.44, metalness: 0, clearcoat: 0.22, clearcoatRoughness: 0.38, sheen: 0.3, sheenColor: new THREE.Color(0xffe2c4), sheenRoughness: 0.6 };
  const BRONZE = { color: 0xa06a3a, roughness: 0.36, metalness: 0.92, clearcoat: 0.18, clearcoatRoughness: 0.5 };
  const finishMats = {};
  for (const [name, look] of Object.entries({ marble: MARBLE, bronze: BRONZE })) finishMats[name] = {
    cuerpo: flexing(new THREE.MeshPhysicalMaterial({ ...look, map: marbleMap, normalMap }), uFlex),
    ojos: new THREE.MeshPhysicalMaterial({ ...look, vertexColors: true }),
    pelo: new THREE.MeshPhysicalMaterial({ ...look, color: name === 'marble' ? 0xb3a593 : 0x86552c, roughness: look.roughness + 0.12, vertexColors: true, side: THREE.DoubleSide }),
    pantalon: clothMaterial(name === 'marble' ? { color: 0x37322f } : { color: 0x241e1a, roughness: 0.8, metalness: 0.1 }),
  };
  setFinish('marble');

  // La mano abierta, antes de cerrar el puño: la usan los apoyos (flexiones,
  // plancha, fondos en banco), donde la palma va plana sobre una superficie.
  const openQ = { l: new Map(), r: new Map() };
  for (const k of ['l', 'r']) for (const f of [...FINGERS, 'thumb']) for (const n of ['01', '02', '03']) {
    const b = B[`${f}_${n}_${k}`];
    openQ[k].set(b, b.quaternion.clone());
  }
  makeFist('l');
  makeFist('r');
  // Palma: dirección de los dedos, cara de la palma (hacia donde se cierra el
  // puño) y punto de apoyo, en el marco de la mano.
  const palm = {};
  for (const k of ['l', 'r']) {
    const dir = fist[k].dir.clone();
    const toPalm = fist[k].center.clone().addScaledVector(dir, -fist[k].center.dot(dir)).normalize();
    const knuck = dir.clone().multiplyScalar(fist[k].center.dot(dir));
    palm[k] = { dir, toPalm, point: knuck.multiplyScalar(0.55).addScaledVector(toPalm, 0.02) };
  }
  M.gripOff = fist.l.center.length();

  function setFinish(name) {
    for (const [part, m] of Object.entries(finishMats[name])) parts[part].material = m;
  }

  // ── Anatomía en movimiento ─────────────────────────────
  const Y = new THREE.Vector3(0, 1, 0);
  /** Gira un hueso sobre su propio eje hasta que `local` (en su marco) mire hacia `want`. Devuelve el giro (rad). */
  function roll(bone, local, want, k = 1) {
    const q = bone.getWorldQuaternion(new THREE.Quaternion()), ax = Y.clone().applyQuaternion(q);
    const flat = v => v.addScaledVector(ax, -v.dot(ax));
    const a = flat(local.clone().applyQuaternion(q)), b = flat(want.clone());
    if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return 0;
    const ang = Math.atan2(a.clone().cross(b).dot(ax), a.dot(b)) * k;
    rotateWorld(bone, new THREE.Quaternion().setFromAxisAngle(ax, ang));
    return ang;
  }
  /** Contrae un hueso auxiliar de torsión: giro `ang` sobre el eje de su padre. */
  const twist = (name, ang) => { B[name].quaternion.setFromAxisAngle(Y, ang); B[name].updateMatrixWorld(true); };
  const FRONT = {}, HAND = {};
  for (const k of ['l', 'r']) {
    for (const n of ['upperarm_', 'thigh_']) FRONT[n + k] = new THREE.Vector3(...frente[n + k]);
    HAND[k] = new THREE.Quaternion(...frente['hand_' + k]).invert();
  }
  const ramp = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const flex = (name, k, v) => { uFlex.value[(musculos.indexOf(name) + 1) * 2 + (k === 'l' ? 1 : 0)] = v; };

  /** El bíceps mira al lado por el que se dobla el codo; la muñeca gira a lo largo del antebrazo, no de golpe. */
  function settleArm(k) {
    const up = B['upperarm_' + k], fo = B['lowerarm_' + k], ha = B['hand_' + k];
    const hq = ha.getWorldQuaternion(new THREE.Quaternion()), wrist = wp('hand_' + k);
    const ang = roll(up, FRONT['upperarm_' + k], wrist.clone().sub(wp('lowerarm_' + k)));
    aim(fo, ha, wrist);
    ha.quaternion.copy(fo.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hq));
    ha.updateMatrixWorld(true);
    twist('uptwist_' + k, -ang * 0.6);
    const rel = ha.quaternion.clone().multiply(HAND[k]);
    let t = 2 * Math.atan2(rel.y, rel.w);
    if (t > Math.PI) t -= 2 * Math.PI; else if (t < -Math.PI) t += 2 * Math.PI;
    twist('lotwist_' + k, t * 0.6);
  }
  /** La rótula mira hacia donde se dobla la rodilla o, con la pierna recta, hacia donde apunta el pie. */
  function settleLeg(k, leg) {
    const th = B['thigh_' + k], ca = B['calf_' + k];
    const hip = wp('thigh_' + k), knee = wp('calf_' + k), line = leg.A.clone().sub(hip).normalize();
    const off = knee.clone().sub(hip); off.addScaledVector(line, -off.dot(line));
    const toe = leg.toe.clone().sub(leg.A); toe.addScaledVector(line, -toe.dot(line));
    const w = ramp(0.012, 0.06, off.length());
    const want = off.clone().normalize().multiplyScalar(w).addScaledVector(toe.lengthSq() > 1e-6 ? toe.normalize() : off.normalize(), 1 - w);
    roll(th, FRONT['thigh_' + k], want);
    aim(ca, B['foot_' + k], leg.A);
  }
  // Huesos intermedios: giran la mitad que su articulación. Reparten la piel del
  // hombro, el codo, la cadera y la rodilla, que sin ellos se hunde al doblar.
  const MID = Object.entries(medio).map(([n, q]) => [B['mid_' + n], B[n], new THREE.Quaternion(...q), n.startsWith('upperarm') ? 0.4 : 0.5]);
  function settleMids() {
    for (const [mid, bone, q0, half] of MID) { mid.position.copy(bone.position); mid.quaternion.copy(q0).slerp(bone.quaternion, half); mid.updateMatrixWorld(true); }
  }
  /** Contracción según lo que hace cada articulación: 0 relajado, 1 a tope. */
  function contract(pose) {
    const ang = (a, b, c) => 180 - THREE.MathUtils.radToDeg(wp(a).sub(wp(b)).angleTo(wp(c).sub(wp(b))));
    const up = wp('neck_01').sub(wp('pelvis')).normalize();
    for (const k of ['l', 'r']) {
      const elbow = ang('upperarm_' + k, 'lowerarm_' + k, 'hand_' + k), knee = ang('thigh_' + k, 'calf_' + k, 'foot_' + k);
      const load = pose.arms[k].grip || pose.arms[k].palm ? 1 : 0.35;
      const lift = THREE.MathUtils.radToDeg(wp('lowerarm_' + k).sub(wp('upperarm_' + k)).angleTo(up.clone().negate()));
      const heel = ang('calf_' + k, 'foot_' + k, 'ball_' + k);
      const e = ramp(20, 120, elbow), str = ramp(70, 8, elbow);
      flex('biceps', k, 0.95 * e * (0.6 + 0.4 * load)); flex('braquial', k, 0.6 * e); flex('braquiorradial', k, 0.35 * load + 0.4 * e);
      flex('triceps', k, 0.45 * load * str + 0.1); flex('extensores', k, 0.4 * load); flex('flexores', k, 0.45 * load);
      flex('deltoides', k, 0.4 * ramp(20, 100, lift) * (0.5 + 0.5 * load));
      flex('trapecio', k, 0.4 * ramp(60, 150, lift) + (pose.shrug ? 0.6 * ramp(0, 0.05, pose.shrug) : 0));
      flex('dorsal', k, 0.3 * load * ramp(120, 30, lift)); flex('pecho', k, 0.12 * load);
      flex('cuadriceps', k, 0.4 * ramp(100, 10, knee)); flex('isquios', k, 0.35 * ramp(20, 100, knee));
      flex('gemelos', k, 0.7 * ramp(75, 35, heel)); flex('soleo', k, 0.6 * ramp(75, 35, heel));
      flex('recto', k, 0.35 * ramp(0, 0.5, pose.curl || 0));
    }
  }

  function knuckleAxis(k) { return wp('index_01_' + k).sub(wp('pinky_01_' + k)).normalize(); }

  /** Centro del hueco del puño: el del círculo que recorren el corazón y el anular. */
  function ringCenter(k, axis) {
    const out = new THREE.Vector3();
    for (const f of ['middle', 'ring']) {
      const a = wp(`${f}_01_${k}`), b = wp(`${f}_02_${k}`), mid = a.clone().add(b).multiplyScalar(0.5), chord = b.clone().sub(a);
      const inward = axis.clone().cross(chord).normalize();
      out.add(mid.addScaledVector(inward, Math.sqrt(Math.max(GRIP_R ** 2 - chord.lengthSq() / 4, 0))));
    }
    return out.multiplyScalar(0.5);
  }

  function makeFist(k) {
    model.updateMatrixWorld(true);
    const hand = B['hand_' + k];
    const axis = knuckleAxis(k);
    const probe = B['middle_01_' + k];
    const q0 = probe.quaternion.clone();
    const before = wp('middle_04_leaf_' + k);
    rotateWorld(probe, new THREE.Quaternion().setFromAxisAngle(axis, rad(30)));
    if (wp('middle_04_leaf_' + k).y > before.y) axis.negate();
    probe.quaternion.copy(q0); probe.updateMatrixWorld(true);
    for (const f of FINGERS) {
      const j = ['01', '02', '03', '04_leaf'].map(n => wp(`${f}_${n}_${k}`));
      const half = j.slice(1).map((p, i) => Math.asin(Math.min(p.distanceTo(j[i]) / 2 / GRIP_R, 0.9)));
      const turn = [half[0] + rad(8), half[0] + half[1], half[1] + half[2]];
      // La mano en reposo ya trae los dedos algo doblados: se gira solo lo que falta.
      const flat = new THREE.Vector3().subVectors(wp('middle_01_' + k), wp('hand_' + k));
      let from = flat.addScaledVector(axis, -flat.dot(axis));
      ['01', '02', '03'].forEach((n, i) => {
        const dir = wp(`${f}_${['02', '03', '04_leaf'][i]}_${k}`).sub(wp(`${f}_${n}_${k}`)); dir.addScaledVector(axis, -dir.dot(axis));
        const now = Math.atan2(from.clone().cross(dir).dot(axis), from.dot(dir));
        rotateWorld(B[`${f}_${n}_${k}`], new THREE.Quaternion().setFromAxisAngle(axis, turn[i] - now));
        from = wp(`${f}_${['02', '03', '04_leaf'][i]}_${k}`).sub(wp(`${f}_${n}_${k}`)); from.addScaledVector(axis, -from.dot(axis));
      });
    }
    // El pulgar cierra el puño por encima del índice y el corazón: se busca con
    // giros pequeños de sus tres huesos, el primero más rígido que los demás.
    const ring = ringCenter(k, axis);
    const over = wp('index_02_' + k).add(wp('index_03_' + k)).add(wp('middle_02_' + k)).add(wp('middle_03_' + k)).multiplyScalar(0.25);
    const goal = over.clone().add(over.clone().sub(ring).setComponent(2, 0).normalize().multiplyScalar(0.017));
    for (let i = 0; i < 24; i++) for (const [n, give] of [['03', 0.5], ['02', 0.4], ['01', 0.16]]) {
      const bone = B[`thumb_${n}_${k}`], at = wp(`thumb_${n}_${k}`), tip = wp('thumb_04_leaf_' + k).sub(at).normalize(), to = goal.clone().sub(at).normalize();
      rotateWorld(bone, new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(tip, to), give));
    }
    for (const f of [...FINGERS, 'thumb']) for (const n of ['01', '02', '03']) {
      const b = B[`${f}_${n}_${k}`];
      rest.get(b).q.copy(b.quaternion);
    }
    const hq = hand.getWorldQuaternion(new THREE.Quaternion()).invert();
    const hp = wp('hand_' + k);
    const center = ringCenter(k, axis);
    fist[k] = {
      center: center.clone().sub(hp).applyQuaternion(hq),
      axis: knuckleAxis(k).applyQuaternion(hq),
      knuckles: wp('middle_01_' + k).sub(center).normalize().applyQuaternion(hq),
      dir: wp('middle_01_' + k).sub(hp).normalize().applyQuaternion(hq),   // de la muñeca a los nudillos
    };
  }

  /**
   * Orientación de la mano: el hueco del puño a lo largo del eje del agarre.
   * Para cada giro posible del puño se calcula también dónde acaba el codo, y
   * se elige el que deja muñeca y hombro dentro de lo que puede un cuerpo; a
   * igualdad, el que deja el antebrazo hacia `forearm` y el dorso hacia `back`.
   */
  function fistAt(k, g, sh, pole, up, overhead) {
    const F = fist[k];
    const L = basis(F.axis, F.knuckles).transpose();
    const ax0 = g.axis.clone().normalize();
    const p1 = new THREE.Vector3().crossVectors(ax0, Math.abs(ax0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const p2 = new THREE.Vector3().crossVectors(ax0, p1);
    const fwd = g.forearm.clone().normalize();
    const reachMax = M.upper + M.fore - 0.005;
    return (sz, a) => {
      const ax = ax0.clone().multiplyScalar(sz);
      const u = p1.clone().multiplyScalar(Math.cos(rad(a))).addScaledVector(p2, Math.sin(rad(a)));
      const q = new THREE.Quaternion().setFromRotationMatrix(basis(ax, u).multiply(L));
      const wrist = g.point.clone().sub(F.center.clone().applyQuaternion(q));
      const dir = wrist.clone().sub(g.point);
      dir.addScaledVector(ax0, -dir.dot(ax0)).normalize();
      const elbow = twoBone(sh, wrist, M.upper, M.fore, pole);
      const bend = elbow.clone().sub(wrist).negate().angleTo(F.dir.clone().applyQuaternion(q)) * 180 / Math.PI;
      const lift = elbow.clone().sub(sh).angleTo(up.clone().negate()) * 180 / Math.PI;
      const far = Math.max(0, wrist.distanceTo(sh) - reachMax);
      const score = (dir.dot(fwd) * 2 + u.dot(g.back)) * 10
        - Math.max(0, bend - 55) * 3
        - (overhead ? 0 : Math.max(0, lift - 140) * 3)
        - far * 2000;
      return { q, wrist, elbow, score, sz, a };
    };
  }
  function fistQuat(k, g, sh, pole, up, overhead) {
    const at = fistAt(k, g, sh, pole, up, overhead);
    if (g.hint) return at(g.hint.sz, g.hint.a);              // giro ya elegido por `smooth`
    let best = null;
    for (const sz of [1, -1]) for (let a = 0; a < 360; a += 5) { const c = at(sz, a); if (!best || c.score > best.score) best = c; }
    return best;
  }

  // ── Continuidad ────────────────────────────────────────
  // `apply` resuelve cada instante por su cuenta: el mejor giro del puño o el
  // lado del codo pueden saltar de un fotograma al siguiente aunque los dos
  // sean buenos por separado. `smooth` recorre la repetición entera una vez y
  // devuelve la misma pose con esas decisiones tomadas en conjunto. Lo que ya
  // era continuo queda exactamente igual.
  const smoothed = new WeakMap();
  const STEPS = 80;
  const seen = {};                                           // lo que resolvió el último apply, para medirlo
  const lerpTrack = (tr, s) => { const x = THREE.MathUtils.clamp(s, 0, 1) * STEPS, i = Math.min(Math.floor(x), STEPS - 1); return [tr[i], tr[i + 1], x - i]; };

  function smooth(poseAt) {
    if (smoothed.has(poseAt)) return smoothed.get(poseAt);
    const grips = {}, poles = {};
    const out = s => {
      const pose = poseAt(s);
      for (const k of ['l', 'r']) {
        const g = pose.arms[k].grip;
        if (g && grips[k]) { const [a, b, t] = lerpTrack(grips[k].a, s); g.hint = { sz: grips[k].sz, a: a + (b - a) * t }; }
        for (const limb of ['arm', 'leg']) {
          const tr = poles[limb + k];
          if (!tr) continue;
          const [a, b, t] = lerpTrack(tr, s);
          (limb === 'arm' ? pose.arms[k] : pose.legs[k]).swivel = a.clone().lerp(b, t);
        }
      }
      return pose;
    };
    // 1. El giro del puño: el camino de mejor nota que no da saltos (Viterbi sobre 72 giros).
    const run = () => [...Array(STEPS + 1).keys()].map(i => { apply(out(i / STEPS)); return { l: { ...seen.l }, r: { ...seen.r } }; });
    let frames = run();
    for (const k of ['l', 'r']) {
      if (!frames.every(f => f[k].at)) continue;
      const turn = (a, b) => Math.abs(((b - a + 540) % 360) - 180);
      if (frames.every((f, i) => !i || (f[k].sz === frames[i - 1][k].sz && turn(f[k].a, frames[i - 1][k].a) <= 15))) continue;
      let top = null;
      for (const sz of [1, -1]) {
        const score = frames.map(f => [...Array(72).keys()].map(n => f[k].at(sz, n * 5).score));
        let acc = score[0].slice();
        const from = [];
        for (let i = 1; i <= STEPS; i++) {
          const next = [], back = [];
          for (let n = 0; n < 72; n++) {
            let b = -Infinity, w = 0;
            for (let d = -4; d <= 4; d++) { const m = (n + d + 72) % 72, v = acc[m] - d * d * 0.4; if (v > b) { b = v; w = d; } }
            next.push(b + score[i][n]); back.push(w);
          }
          acc = next; from.push(back);
        }
        const end = acc.indexOf(Math.max(...acc));
        if (top && acc[end] <= top.v) continue;
        const a = [end * 5];
        for (let i = STEPS - 1, n = end; i >= 0; i--) { const d = from[i][n]; n = (n + d + 72) % 72; a.unshift(a[0] + d * 5); }
        top = { v: acc[end], sz, a: blur(a, 3) };
      }
      grips[k] = top;
    }
    // 2. Codos y rodillas: el ángulo con que giran alrededor de la línea que une
    // los extremos del miembro, sin vueltas y suavizado solo donde da un tirón.
    if (Object.keys(grips).length) frames = run();
    for (const limb of ['arm', 'leg']) for (const k of ['l', 'r']) {
      const pts = frames.map(f => f[k][limb]);
      let ref = null, line0 = null, prev = 0;
      const axes = [], ang = [], bend = [];
      for (const [root, mid, end] of pts) {
        const line = end.clone().sub(root).normalize(), off = mid.clone().sub(root);
        off.addScaledVector(line, -off.dot(line));
        if (!ref) ref = off.lengthSq() > 1e-8 ? off.clone().normalize() : line.clone().cross(new THREE.Vector3(0.3, 0.5, 0.8)).normalize();
        else ref.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(line0, line));
        ref.addScaledVector(line, -ref.dot(line)).normalize();
        const side = line.clone().cross(ref);
        let a = off.length() > 0.004 ? Math.atan2(off.dot(side), off.dot(ref)) : prev;
        while (a - prev > Math.PI) a -= 2 * Math.PI;
        while (a - prev < -Math.PI) a += 2 * Math.PI;
        axes.push([ref.clone(), side]); ang.push(a); bend.push(off.length());
        prev = a; line0 = line;
      }
      const jerk = a => Math.max(...a.slice(1).map((x, i) => Math.abs(x - a[i]) * Math.max(bend[i], bend[i + 1])));
      if (jerk(ang) < 0.05) continue;
      let a = ang;
      for (const w of [2, 4, 6, 9, 13]) { a = blur(ang, w); if (jerk(a) < 0.035) break; }
      poles[limb + k] = a.map((x, i) => axes[i][0].clone().multiplyScalar(Math.cos(x)).addScaledVector(axes[i][1], Math.sin(x)));
    }
    smoothed.set(poseAt, out);
    return out;
  }
  /** Media gaussiana de una lista de números, con los extremos fijos. */
  function blur(a, w) {
    const n = a.length - 1;
    return a.map((x, i) => {
      const r = Math.min(3 * w, i, n - i);                   // junto a las puntas, ventana simétrica y menor
      let sum = 0, tot = 0;
      for (let d = -r; d <= r; d++) { const g = Math.exp(-d * d / (2 * w * w)); sum += a[i + d] * g; tot += g; }
      return sum / tot;
    });
  }

  /** Coloca el esqueleto en una pose. Devuelve el error de cada agarre (m). */
  function apply(pose) {
    for (const [bone, r] of rest) { bone.position.copy(r.p); bone.quaternion.copy(r.q); }
    model.updateMatrixWorld(true);

    // Pelvis y tronco en bloque.
    rotateWorld(B.pelvis, trunkQuat(pose.tr, pose.yaw, pose.lean));
    const hipMid = wp('thigh_l').add(wp('thigh_r')).multiplyScalar(0.5);
    const pelvisW = wp('pelvis');
    B.pelvis.position.copy(B.pelvis.parent.worldToLocal(V(pose.H, pose.hipZ || 0).add(pelvisW.sub(hipMid))));
    model.updateMatrixWorld(true);
    // Columna: la única flexión de tronco que se permite, y solo donde es el
    // ejercicio (abdominales). `curl` radianes repartidos entre tres vértebras.
    // Giro del pecho sobre la cadera, repartido entre las tres vértebras y sobre el eje de la espalda.
    const spineUp = new THREE.Vector3(0, 1, 0).applyQuaternion(trunkQuat(pose.tr, pose.yaw, pose.lean));
    if (pose.twist) for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateWorld(B[n], new THREE.Quaternion().setFromAxisAngle(spineUp, -pose.twist / 3));
    if (pose.bend) {
      const front = new THREE.Vector3(1, 0, 0).applyQuaternion(trunkQuat(pose.tr, pose.yaw, pose.lean));
      for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateWorld(B[n], new THREE.Quaternion().setFromAxisAngle(front, pose.bend / 3));
    }
    if (pose.curl) for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateWorld(B[n], new THREE.Quaternion().setFromAxisAngle(Z, -pose.curl / 3));
    rotateWorld(B.neck_01, new THREE.Quaternion().setFromAxisAngle(Z, pose.tr * (pose.headFollow ?? 0.45) + (pose.neck || 0)));   // pose.neck: la cabeza se echa atrás para dejar pasar la barra; pose.headFollow: cuánto se endereza la cabeza hacia la vertical (0,45 de pie; 0 tumbado o en plancha, en línea con el tronco)

    if (pose.yaw || pose.lean) {
      // Con la pelvis girada, enderezar la cabeza es llevarla hacia la vertical, no girar en el plano de perfil.
      rotateWorld(B.neck_01, new THREE.Quaternion().setFromAxisAngle(Z, -pose.tr * (pose.headFollow ?? 0.45)));
      const axis = spineUp.clone().cross(new THREE.Vector3(0, 1, 0)), ang = spineUp.angleTo(new THREE.Vector3(0, 1, 0));
      if (axis.lengthSq() > 1e-6) rotateWorld(B.neck_01, new THREE.Quaternion().setFromAxisAngle(axis.normalize(), ang * (pose.headFollow ?? 0.45)));
    }
    if (pose.headTurn) rotateWorld(B.neck_01, new THREE.Quaternion().setFromAxisAngle(spineUp, -pose.headTurn));

    // Piernas.
    for (const k of ['l', 'r']) {
      const leg = pose.legs[k];
      const hip = wp('thigh_' + k);
      if (leg.swivel) {
        leg.K = twoBone(hip, leg.A, M.thigh, M.shank, leg.swivel);
        // Al suavizar, la rodilla puede volver a rozar el suelo: se abre hacia donde ya subía.
        const line = leg.A.clone().sub(hip).normalize(), rise = Math.sign(line.clone().cross(leg.K.clone().sub(hip)).y) || 1;
        for (let a = 2; leg.K.y < 0.06 && a <= 70; a += 2) leg.K = twoBone(hip, leg.A, M.thigh, M.shank, leg.swivel.clone().applyAxisAngle(line, rise * rad(a)));
      }
      aim(B['thigh_' + k], B['calf_' + k], leg.K);
      aim(B['calf_' + k], B['foot_' + k], leg.A);
      settleLeg(k, leg);
      aim(B['foot_' + k], B['ball_' + k], leg.toe);
      // Talón arriba con la bola en el suelo: los dedos se quedan planos, no se clavan.
      if (leg.toeFlat) {
        const ball = B['ball_' + k], cur = ball.getWorldQuaternion(new THREE.Quaternion());
        const flat = cur.clone().slerp(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(leg.toeYaw || 0)).multiply(toeRest[k]), leg.toeFlat);
        rotateWorld(ball, flat.multiply(cur.invert()));
      }
    }

    // Encogimiento: cada clavícula gira sobre el esternón y la punta del hombro sube `shrug` metros.
    if (pose.shrug) {
      for (const k of ['l', 'r']) {
        const cl = B['clavicle_' + k];
        const len = Math.hypot(wp('upperarm_' + k).z - wp('clavicle_' + k).z, wp('upperarm_' + k).y - wp('clavicle_' + k).y);
        const ang = Math.asin(Math.min(pose.shrug / len, 0.9)) * (k === 'l' ? 1 : -1);
        rotateWorld(cl, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang));
      }
      model.updateMatrixWorld(true);
    }

    // Escápulas juntas (retracción): cada clavícula gira sobre el eje del
    // tronco y la punta del hombro se va hacia la espalda `retract` radianes.
    // Es lo que hace estable la banca: el pecho arriba y los hombros atrás.
    if (pose.retract) {
      const up = wp('neck_01').sub(wp('pelvis')).normalize();
      const fwd = up.clone().cross(wp('upperarm_r').sub(wp('upperarm_l'))).normalize();   // hacia donde mira el pecho
      for (const k of ['l', 'r']) {
        const cl = B['clavicle_' + k], q0 = cl.quaternion.clone(), before = wp('upperarm_' + k);
        rotateWorld(cl, new THREE.Quaternion().setFromAxisAngle(up, pose.retract));
        if (wp('upperarm_' + k).sub(before).dot(fwd) > 0) {
          cl.quaternion.copy(q0); cl.updateMatrixWorld(true);
          rotateWorld(cl, new THREE.Quaternion().setFromAxisAngle(up, -pose.retract));
        }
      }
      model.updateMatrixWorld(true);
    }

    // Brazos: o agarran algo (el puño sobre el implemento) o van a una muñeca.
    const err = {};
    for (const k of ['l', 'r']) seen[k] = { leg: [wp('thigh_' + k), pose.legs[k].K.clone(), pose.legs[k].A.clone()] };
    for (const k of ['l', 'r']) {
      const arm = pose.arms[k];
      const sh = wp('upperarm_' + k);
      let wrist = arm.wrist, q = null, elbow, pole = arm.pole;
      if (arm.on) {
        // Mano que va con el tronco (cruzada al pecho): `off` y `pole`, en el
        // marco del pecho (delante, arriba, lado), aunque la columna se doble.
        const turn = new THREE.Quaternion().setFromAxisAngle(Z, -(pose.tr + (pose.curl || 0)));
        wrist = wp(arm.on).add(arm.off.clone().applyQuaternion(turn));
        pole = arm.pole.clone().applyQuaternion(turn);
      }
      if (arm.grip) {
        const up = wp('neck_01').sub(wp('pelvis')).normalize();
        let pick = fistQuat(k, arm.grip, sh, arm.pole, up, pose.overhead);
        ({ q, wrist, elbow } = pick);
        // Bloqueo: el implemento se aleja del hombro real hasta estirar el codo.
        if (arm.grip.straight > 0) for (let i = 0; i < 2; i++) {
          const dir = arm.grip.point.clone().sub(sh).normalize();
          arm.grip.point.addScaledVector(dir, (M.upper + M.fore - 0.006 - wrist.distanceTo(sh)) * arm.grip.straight);
          pick = fistQuat(k, arm.grip, sh, arm.pole, up, pose.overhead);
          ({ q, wrist, elbow } = pick);
        }
        Object.assign(seen[k], { at: fistAt(k, arm.grip, sh, arm.pole, up, pose.overhead), sz: pick.sz, a: pick.a });
      } else if (arm.palm) {
        // Mano abierta apoyada: la palma sobre `point`, mirando hacia `down`
        // (hacia la superficie), los dedos hacia `fingers`.
        const P = palm[k];
        q = new THREE.Quaternion().setFromRotationMatrix(
          basis(arm.palm.fingers, arm.palm.down).multiply(basis(P.dir, P.toPalm).transpose()));
        wrist = arm.palm.point.clone().sub(P.point.clone().applyQuaternion(q));
        elbow = twoBone(sh, wrist, M.upper, M.fore, arm.pole);
        for (const [b, oq] of openQ[k]) b.quaternion.copy(oq);
      } else {
        elbow = twoBone(sh, wrist, M.upper, M.fore, pole);
        // Mano libre: relajada, a medio cerrar. Un puño vacío parecía un pulgar arriba.
        for (const [b, oq] of openQ[k]) b.quaternion.slerp(oq, 0.82);
      }
      if (arm.swivel) elbow = twoBone(sh, wrist, M.upper, M.fore, arm.swivel);
      seen[k].arm = [sh, elbow.clone(), wrist.clone()];
      aim(B['upperarm_' + k], B['lowerarm_' + k], elbow);
      aim(B['lowerarm_' + k], B['hand_' + k], wrist);
      if (q) {
        const hand = B['hand_' + k];
        hand.quaternion.copy(hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
        hand.updateMatrixWorld(true);
        const ref = arm.grip ? fist[k].center : palm[k].point;
        const c = ref.clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())).add(wp('hand_' + k));
        // En el aire (`free`) la mano no toca nada: el punto solo dice hacia dónde va el brazo.
        // Apoyada, los dedos se estiran sobre la superficie en vez de clavarse en ella.
        if (arm.palm && !arm.palm.free) for (const f of FINGERS) for (const [a, b] of [['01', '02'], ['02', '03'], ['03', '04_leaf']]) {
          const from = wp(`${f}_${a}_${k}`), dir = wp(`${f}_${b}_${k}`).sub(from);
          const into = dir.dot(arm.palm.down);
          if (into > 0) aim(B[`${f}_${a}_${k}`], B[`${f}_${b}_${k}`], from.add(dir.addScaledVector(arm.palm.down, -into * 0.85)));
        }
        if (!arm.palm?.free) err[k] = c.distanceTo((arm.grip || arm.palm).point);
      }
    }
    for (const k of ['l', 'r']) settleArm(k);
    settleMids();
    contract(pose);
    // Barra a dos manos: va donde han quedado los dos puños (el bloqueo pudo moverlos).
    if (pose.link) pose.link.prop.pos.copy(pose.link.points[0]).add(pose.link.points[1]).multiplyScalar(0.5);
    return err;
  }

  // ── Choques ────────────────────────────────────────────
  // Cada punto de la piel, ya deformado por el esqueleto, contra el material
  // (barra, discos, pesas) y contra otras partes del cuerpo aproximadas como
  // cápsulas (segmento de hueso con su radio, medido en reposo). Las manos que
  // agarran no cuentan contra lo que agarran: tocarlo es lo que tienen que hacer.
  const SEGS = {
    torso: ['pelvis', 'neck_01'], head: ['Head', null],
    thigh_l: ['thigh_l', 'calf_l'], thigh_r: ['thigh_r', 'calf_r'],
    calf_l: ['calf_l', 'foot_l'], calf_r: ['calf_r', 'foot_r'],
    upper_l: ['upperarm_l', 'lowerarm_l'], upper_r: ['upperarm_r', 'lowerarm_r'],
    fore_l: ['lowerarm_l', 'hand_l'], fore_r: ['lowerarm_r', 'hand_r'],
  };
  const segOfBone = name => {
    if (/^(pelvis|spine_0[123]|clavicle_[lr])$/.test(name)) return 'torso';
    if (/^(neck_01|Head)$/.test(name)) return 'head';
    let m = name.match(/^(?:mid_)?(thigh|calf)_([lr])$/); if (m) return `${m[1]}_${m[2]}`;
    m = name.match(/^(foot|ball)_([lr])$/); if (m) return `foot_${m[2]}`;
    m = name.match(/^(?:mid_)?up(?:perarm|twist)_([lr])$/); if (m) return `upper_${m[1]}`;
    m = name.match(/^(?:mid_)?lo(?:werarm|twist)_([lr])$/); if (m) return `fore_${m[1]}`;
    m = name.match(/_([lr])$/); if (m) return `hand_${m[1]}`;
    return 'torso';
  };
  // Qué partes no pueden meterse en cuáles (las que se tocan de verdad, fuera:
  // el muslo con el vientre en la sentadilla, la pantorrilla con el muslo).
  const AGAINST = {
    upper_l: ['torso', 'thigh_l', 'thigh_r', 'head'], upper_r: ['torso', 'thigh_l', 'thigh_r', 'head'],
    fore_l: ['torso', 'thigh_l', 'thigh_r', 'head', 'calf_l', 'calf_r', 'fore_r'], fore_r: ['torso', 'thigh_l', 'thigh_r', 'head', 'calf_l', 'calf_r'],
    hand_l: ['torso', 'thigh_l', 'thigh_r', 'head', 'calf_l', 'calf_r'], hand_r: ['torso', 'thigh_l', 'thigh_r', 'head', 'calf_l', 'calf_r'],
    thigh_l: ['thigh_r'], calf_l: ['calf_r', 'thigh_r'], calf_r: ['thigh_l'], foot_l: ['calf_r'], foot_r: ['calf_l'],
  };
  const vSeg = new Array(body.geometry.attributes.position.count);
  {
    const si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight;
    for (let i = 0; i < vSeg.length; i++) {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); best = si.getComponent(i, k); }
      vSeg[i] = segOfBone(body.skeleton.bones[best].name);
    }
  }
  const segLine = name => {
    const [a, b] = SEGS[name];
    const pa = wp(a);
    const pb = b ? wp(b) : pa.clone().add(new THREE.Vector3(0, 0.12, 0).applyQuaternion(B.Head.getWorldQuaternion(new THREE.Quaternion())));
    return [pa, pb];
  };
  const distSeg = (p, a, b) => {
    const d = b.clone().sub(a);
    const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(d) / d.lengthSq(), 0, 1);
    return p.distanceTo(a.clone().addScaledVector(d, t));
  };
  const skinned = () => {
    body.updateMatrixWorld(true);
    const pos = body.geometry.attributes.position, out = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i);
      body.applyBoneTransform(i, v);
      out.push([i, v.clone().applyMatrix4(body.matrixWorld)]);
    }
    return out;
  };
  // Radios de las cápsulas: la mitad de la distancia típica de su piel al eje
  // (dentro de la carne; tocar la superficie no es atravesar).
  const radius = {};
  {
    for (const [bone, r] of rest) { bone.position.copy(r.p); bone.quaternion.copy(r.q); }
    model.updateMatrixWorld(true);
    const pts = skinned(), lines = {};
    for (const n of Object.keys(SEGS)) lines[n] = segLine(n);
    for (const n of Object.keys(SEGS)) {
      const ds = pts.filter(([i]) => vSeg[i] === n).map(([, p]) => distSeg(p, ...lines[n])).sort((a, b) => a - b);
      radius[n] = ds.length ? ds[Math.floor(ds.length * 0.5)] * 0.75 : 0;
    }
  }

  /** Mayor penetración (m) en la pose ya aplicada, y dónde. */
  function collisions(pose) {
    const pts = skinned();
    const lines = {};
    for (const n of Object.keys(SEGS)) lines[n] = segLine(n);
    const gripping = { l: !!(pose.arms.l.grip || pose.arms.l.palm || pose.arms.l.rests), r: !!(pose.arms.r.grip || pose.arms.r.palm || pose.arms.r.rests) };
    let worst = { depth: 0, where: '' };
    const hit = (depth, where) => { if (depth > worst.depth) worst = { depth, where }; };
    for (const [i, p] of pts) {
      const seg = vSeg[i];
      for (const other of AGAINST[seg] || []) {
        const d = radius[other] - distSeg(p, ...lines[other]);
        if (d > 0) hit(d, `${seg} dentro de ${other}`);
      }
      const isHand = seg.startsWith('hand_') && gripping[seg.slice(-1)];
      if (isHand) continue;
      for (const pr of pose.props || []) {
        if (pr.kind === 'barbell') {
          const off = p.clone().sub(pr.pos), along = pr.dir ? off.dot(pr.dir) : off.z;
          const dx = Math.sqrt(Math.max(off.lengthSq() - along * along, 0));
          // La barra apoyada en el deltoides (frontal con brazos cruzados) hunde un poco la carne: eso es apoyo.
          const soft = seg.startsWith('upper_') && pose.arms[seg.slice(-1)].rests ? 0.008 : 0;
          if (Math.abs(along) < 0.62) hit(BAR_R - dx - soft, `${seg} en la barra`);
          else if (Math.abs(along) < 0.76) hit(PLATE_R - dx, `${seg} en un disco`);
        } else if (pr.kind === 'kettlebell') {
          const center = pr.handle.clone().addScaledVector(pr.down, KB.handle);
          hit(KB.r - p.distanceTo(center), `${seg} en la pesa`);
        } else if (pr.kind === 'rod') {
          hit(pr.r - distSeg(p, pr.a, pr.b), `${seg} en la barra fija`);
        } else if (pr.kind === 'bench') {
          // Dentro del tapizado: la profundidad es lo que falta para salir por la cara más cercana.
          const dx = pr.len / 2 - Math.abs(p.x - pr.top.x), dz = pr.width / 2 - Math.abs(p.z - pr.top.z);
          const dy = Math.min(pr.top.y - p.y, p.y - (pr.top.y - pr.thick));
          if (dx > 0 && dz > 0 && dy > 0) hit(Math.min(dx, dy, dz), `${seg} en el banco`);
        }
      }
      // Nada atraviesa el suelo: tumbado, en plancha o con la rodilla en el suelo.
      // Los pies sí: de pie la planta se hunde ~1 cm por construcción, y es apoyo.
      if (p.y < 0 && !seg.startsWith('foot_')) hit(-p.y, `${seg} bajo el suelo`);
    }
    return worst;
  }

  // ── Límites de las articulaciones ──────────────────────
  // Lo que no atraviesa nada pero no puede hacer un cuerpo: el codo por encima
  // de la cabeza sin ser un ejercicio por encima de la cabeza, la muñeca doblada
  // en ángulo recto, el codo o la rodilla doblados al revés. Ángulos en grados.
  const deg = r => r * 180 / Math.PI;
  const angle = (a, b) => deg(a.angleTo(b));
  function joints(pose) {
    const up = wp('neck_01').sub(wp('pelvis')).normalize();          // eje del tronco
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(B.pelvis.getWorldQuaternion(new THREE.Quaternion()));
    const out = {};
    for (const k of ['l', 'r']) {
      const sh = wp('upperarm_' + k), el = wp('lowerarm_' + k), wr = wp('hand_' + k), kn = wp('middle_01_' + k);
      const upper = el.clone().sub(sh), fore = wr.clone().sub(el), hand = kn.clone().sub(wr);
      out['hombro_' + k] = angle(upper, up.clone().negate());       // 0 = brazo colgando, 180 = brazo arriba
      out['codo_' + k] = 180 - angle(upper.clone().negate(), fore); // 0 = recto
      out['muñeca_' + k] = angle(fore, hand);                       // 0 = recta
      const th = wp('calf_' + k).sub(wp('thigh_' + k)), sk = wp('foot_' + k).sub(wp('calf_' + k));
      out['rodilla_' + k] = angle(th, sk);
      // Rodilla doblada al revés: la rodilla queda por detrás de la línea cadera-tobillo.
      // El sentido del giro, contra el eje de la cadera: doblada como debe, el
      // muslo × la tibia apunta a la izquierda del atleta. Vale tumbado, en
      // plancha o colgado, donde «delante» ya no es +x, y con el pie en punta,
      // donde la punta del pie queda detrás de la línea cadera-tobillo.
      const lat = wp('thigh_r').sub(wp('thigh_l')).normalize();
      out['rodilla_inv_' + k] = th.clone().cross(sk).dot(lat) > 0.015 ? 1 : 0;   // 0,015 ≈ 4° al revés: un bloqueo normal llega a ~4°
    }
    return out;
  }
  const LIMITS = { hombro: 150, codo: 150, 'muñeca': 70, rodilla: 160 };
  /** Peor violación de los límites en la pose ya aplicada: { exceso (grados), dónde }. */
  function jointCheck(pose) {
    const j = joints(pose);
    let worst = { excess: 0, where: '' };
    const overhead = pose.overhead;
    for (const [name, v] of Object.entries(j)) {
      const [kind, side] = name.split('_').length === 3 ? ['rodilla_inv', name.slice(-1)] : name.split('_');
      if (kind === 'rodilla_inv') { if (v) worst = { excess: 99, where: `rodilla ${side === 'l' ? 'izq.' : 'der.'} doblada al revés` }; continue; }
      if (kind === 'hombro' && overhead) continue;
      const ex = v - (kind === 'muñeca' && pose.wristMax ? pose.wristMax : LIMITS[kind]);
      if (ex > worst.excess) worst = { excess: ex, where: `${kind} ${side === 'l' ? 'izq.' : 'der.'} a ${Math.round(v)}° (máx. ${kind === 'muñeca' && pose.wristMax ? pose.wristMax : LIMITS[kind]}°)` };
    }
    return worst;
  }

  /** Puntos por los que pasa el movimiento (huesos, coronilla y pesas): para encuadrarlo entero. */
  function extent(poseAt, n = 8) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const pose = poseAt(i / n);
      apply(pose);
      for (const [name, b] of Object.entries(B)) if (name !== 'root') pts.push(b.getWorldPosition(new THREE.Vector3()));
      const head = wp('Head');
      pts.push(head.clone().addScaledVector(head.clone().sub(wp('neck_01')).normalize(), 0.2));
      for (const p of pose.props || []) if (p.kind === 'kettlebell') pts.push(p.handle.clone().addScaledVector(p.down, KB.handle + KB.r));
      for (const p of pose.props || []) if (p.kind === 'barbell') pts.push(p.pos.clone().add(new THREE.Vector3(0, PLATE_R, 0)));
    }
    return pts;
  }

  return { model, bones: B, apply, smooth, extent, setFinish, collisions, joints, jointCheck };
}
