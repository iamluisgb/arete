// La figura: modelo Universal Base Characters de Quaternius (CC0) convertido
// en estatua de mármol (o bronce) con proporciones clásicas, rizos tallados,
// pantalones cortos y manos en puño. `apply(pose)` coloca el esqueleto en una
// pose de poses.js.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, rad, BAR_R, PLATE_R, KB } from './poses.js';
import { trunkQuat } from './patterns/flow.js';

const Z = new THREE.Vector3(0, 0, 1);
const V = (p, z = 0) => new THREE.Vector3(p.x, p.y, z);

// ── Materiales ───────────────────────────────────────────
/** Generador pseudoaleatorio con semilla: la misma estatua en cada carga. */
function seeded(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

// Pantalones: cintura al ombligo y bajo a un palmo de la rodilla (altura en reposo).
const WAIST_Y = 1.1, HEM_Y = 0.63;

/** La piel no se pinta bajo los pantalones: al flexionar la cadera asomaría a través de la tela. */
function hideUnderShorts(m) {
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float restY;\nvarying float vRestY;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestY = restY;');
    sh.fragmentShader = 'varying float vRestY;\n' + sh.fragmentShader
      .replace('void main() {', `void main() {\n  if (vRestY > ${(HEM_Y + 0.015).toFixed(3)} && vRestY < ${(WAIST_Y - 0.01).toFixed(3)}) discard;`);
  };
  m.customProgramCacheKey = () => 'skin-under-shorts';
  return m;
}

/** Tela mate; el bajo y la cintura se recortan por la altura en reposo, así el corte sale recto. */
function clothMaterial(params) {
  const m = new THREE.MeshPhysicalMaterial({ ...params, sheen: 0.5, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x8a7a6a), side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float restY;\nvarying float vRestY;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestY = restY;');
    sh.fragmentShader = 'varying float vRestY;\n' + sh.fragmentShader
      .replace('void main() {', `void main() {\n  if (vRestY < ${HEM_Y.toFixed(3)} || vRestY > ${WAIST_Y.toFixed(3)}) discard;`)
      // Cinturilla y dobladillo, y un tejido fino que rompe el plano liso.
      .replace('#include <color_fragment>', `#include <color_fragment>
  float band = smoothstep(${(WAIST_Y - 0.034).toFixed(3)}, ${(WAIST_Y - 0.031).toFixed(3)}, vRestY);
  float hem = 1.0 - smoothstep(${(HEM_Y + 0.016).toFixed(3)}, ${(HEM_Y + 0.019).toFixed(3)}, vRestY);
  float seam = smoothstep(0.0026, 0.0008, min(abs(vRestY - ${(WAIST_Y - 0.0325).toFixed(4)}), abs(vRestY - ${(HEM_Y + 0.0175).toFixed(4)})));
  diffuseColor.rgb *= (1.0 + 0.5 * band + 0.12 * hem) * (1.0 - 0.55 * seam) * (0.94 + 0.12 * step(0.5, fract(vRestY * 420.0)) * band);`);
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}

// ── Proporciones clásicas ────────────────────────────────
// El modelo viene con cuerpo de superhéroe. El canon clásico es más contenido:
// cada vértice se acerca al eje de sus huesos según cuánto sobra en esa zona.
const SLIM = {
  clavicle: 0.84, upperarm: 0.91, lowerarm: 0.92,
  neck_01: 0.84, spine_03: 0.94, spine_02: 0.94, spine_01: 0.96,
  thigh: 0.96, calf: 0.97,
};
const SLIM_CHILD = {
  clavicle: 'upperarm', upperarm: 'lowerarm', lowerarm: 'hand',
  neck_01: 'Head', spine_03: 'neck_01', spine_02: 'spine_03', spine_01: 'spine_02',
  thigh: 'calf', calf: 'foot',
};

// ── Manos ────────────────────────────────────────────────
// Un puño fijo con forma de agarre; se mide el hueco que deja y en cada
// fotograma la mano entera se coloca con ese hueco sobre el implemento.
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const FIST = { '01': 70, '02': 95, '03': 65 };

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
  const proportions = [];
  const fist = {};
  let shorts = null;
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
  let normalMap = null, body = null;
  model.traverse(o => {
    if (o.isBone) { B[o.name] = o; rest.set(o, { p: o.position.clone(), q: o.quaternion.clone() }); }
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      if (o.material.name.includes('Superhero')) { normalMap = o.material.normalMap; body = o; }
      if (o.material.name.includes('Hair')) o.visible = false;   // cejas pintadas: una estatua no las tiene
    }
  });
  model.updateMatrixWorld(true);
  const toeRest = { l: B.ball_l.getWorldQuaternion(new THREE.Quaternion()), r: B.ball_r.getWorldQuaternion(new THREE.Quaternion()) };

  // ── Rizos tallados sobre el casquete del peinado ──
  const hair = (await new GLTFLoader().loadAsync(base + 'hair.gltf')).scene;
  hair.applyMatrix4(new THREE.Matrix4().copy(B.Head.matrixWorld).invert().multiply(model.matrixWorld));
  const caps = [];
  hair.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; caps.push(o); } });
  for (const cap of caps) { cap.add(sculptCurls(cap)); shade(cap.geometry, 0.55); }
  model.traverse(o => { if (o.isMesh && o !== body) shade(o.geometry, 1); });
  B.Head.add(hair);

  // ── Más malla y proporciones ──
  refine(body);
  sculptClassic(body);

  // ── Pantalones ──
  const clothMats = {
    marble: clothMaterial({ color: 0x3d3733, roughness: 0.88, metalness: 0 }),
    bronze: clothMaterial({ color: 0x241e1a, roughness: 0.8, metalness: 0.1 }),
  };
  makeShorts();
  setBuild('classic');

  // La textura horneada (tools/bake-anim3d-texture.py) trae veta, oclusión y
  // pátina de los surcos; el bronce la usa como pátina: lo hundido, oscuro.
  const marbleMap = body.material.map;
  marbleMap.anisotropy = 8;
  const skin = o => hideUnderShorts(new THREE.MeshPhysicalMaterial({ normalMap, ...o }));
  const plain = o => new THREE.MeshPhysicalMaterial(o);      // rizos y ojos: no usan el mapa del cuerpo
  const MARBLE = { color: 0xf6e8d2, roughness: 0.5, metalness: 0, clearcoat: 0.18, clearcoatRoughness: 0.45, sheen: 0.25, sheenColor: new THREE.Color(0xffe9d0), sheenRoughness: 0.7 };
  const BRONZE = { color: 0x9a6638, roughness: 0.4, metalness: 0.9, clearcoat: 0.15, clearcoatRoughness: 0.6 };
  const finishMats = {
    marble: skin({ ...MARBLE, map: marbleMap, normalScale: new THREE.Vector2(1.1, 1.1) }),
    bronze: skin({ ...BRONZE, map: marbleMap, normalScale: new THREE.Vector2(1.1, 1.1) }),
  };
  const plainMats = {
    marble: plain({ ...MARBLE, color: 0xdccdb6, vertexColors: true }),
    bronze: plain({ ...BRONZE, color: 0x8a5a33, vertexColors: true }),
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

  /** Tono uniforme por vértice (el casquete bajo los rizos va en sombra). */
  function shade(g, v) {
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(v), 3));
  }

  function sculptCurls(capMesh) {
    const rnd = seeded(7);
    const g = capMesh.geometry;
    const pos = g.attributes.position, idx = g.index;
    g.computeBoundingBox();
    const center = g.boundingBox.getCenter(new THREE.Vector3());
    center.y -= 0.03;
    const tris = [];
    let total = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    const count = idx ? idx.count / 3 : pos.count / 3;
    for (let i = 0; i < count; i++) {
      const [ia, ib, ic] = idx ? [idx.getX(3 * i), idx.getX(3 * i + 1), idx.getX(3 * i + 2)] : [3 * i, 3 * i + 1, 3 * i + 2];
      a.fromBufferAttribute(pos, ia); b.fromBufferAttribute(pos, ib); c.fromBufferAttribute(pos, ic);
      n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b));
      const area = n.length() / 2;
      n.normalize();
      const out = a.clone().add(b).add(c).divideScalar(3).sub(center).normalize();
      if (n.dot(out) < 0) n.negate();
      if (n.dot(out) < 0.35 || n.y < -0.4) continue;
      tris.push({ a: a.clone(), b: b.clone(), c: c.clone(), n: n.clone(), area });
      total += area;
    }
    const pts = [];
    const minD = 0.0125;
    for (let tries = 0; tries < 14000 && pts.length < 460; tries++) {
      let r = rnd() * total, t = tris[0];
      for (const tr of tris) { r -= tr.area; if (r <= 0) { t = tr; break; } }
      let u = rnd(), v = rnd();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const p = t.a.clone().addScaledVector(t.b.clone().sub(t.a), u).addScaledVector(t.c.clone().sub(t.a), v);
      if (pts.some(q => q.p.distanceToSquared(p) < minD * minD)) continue;
      pts.push({ p, n: t.n });
    }
    const ring = new THREE.TorusGeometry(1, 0.6, 6, 14, Math.PI * 1.45);
    const knob = new THREE.SphereGeometry(1, 10, 8);
    knob.scale(1, 1, 0.62);
    const parts = pts.map(({ p, n: nn }) => {
      const big = 0.0075 + rnd() * 0.0045;
      const geo = (rnd() < 0.55 ? ring : knob).clone();
      geo.scale(big, big, big * 0.9);
      const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7, rnd() * Math.PI * 2));
      const q = new THREE.Quaternion().setFromUnitVectors(Z, nn).multiply(tilt);
      geo.applyMatrix4(new THREE.Matrix4().compose(p.clone().addScaledVector(nn, 0.0035), q, new THREE.Vector3(1, 1, 1)));
      // Cada rizo, claro por fuera y oscuro donde nace.
      const flat = geo.toNonIndexed(), gp = flat.attributes.position, tone = new Float32Array(gp.count * 3);
      for (let i = 0; i < gp.count; i++) {
        const h = new THREE.Vector3().fromBufferAttribute(gp, i).sub(p).dot(nn);
        tone.fill(THREE.MathUtils.clamp(0.62 + h * 38, 0.45, 1.04), i * 3, i * 3 + 3);
      }
      flat.setAttribute('color', new THREE.BufferAttribute(tone, 3));
      return flat;
    });
    const merged = mergeGeometries(parts);
    merged.computeVertexNormals();
    const curls = new THREE.Mesh(merged, capMesh.material);
    curls.castShadow = true; curls.receiveShadow = true;
    return curls;
  }

  /**
   * Una subdivisión de la piel: cada triángulo, en cuatro. El punto medio de
   * cada arista no va en la recta sino hacia la superficie curva que dicen las
   * normales (teselado de Phong): el contorno deja de verse a facetas.
   */
  function refine(mesh) {
    const g = mesh.geometry, idx = g.index, src = g.attributes, n0 = src.position.count, edge = new Map(), ends = [];
    const mid = (a, b) => {
      const k = a < b ? a * n0 + b : b * n0 + a;
      let m = edge.get(k);
      if (m === undefined) { m = n0 + ends.length; edge.set(k, m); ends.push([a, b]); }
      return m;
    };
    const tri = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2), ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      tri.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    const n = n0 + ends.length, out = new THREE.BufferGeometry();
    const P = new THREE.Vector3(), Q = new THREE.Vector3(), Np = new THREE.Vector3(), Nq = new THREE.Vector3();
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n0; i++) {
      P.fromBufferAttribute(src.position, i).toArray(pos, i * 3); Np.fromBufferAttribute(src.normal, i).toArray(nor, i * 3);
      uv[i * 2] = src.uv.getX(i); uv[i * 2 + 1] = src.uv.getY(i);
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = src.skinIndex.getComponent(i, k); sw[i * 4 + k] = src.skinWeight.getComponent(i, k); }
    }
    ends.forEach(([a, b], e) => {
      const i = n0 + e;
      P.fromArray(pos, a * 3); Q.fromArray(pos, b * 3); Np.fromArray(nor, a * 3); Nq.fromArray(nor, b * 3);
      const m = P.clone().add(Q).multiplyScalar(0.5);
      const da = P.sub(m).dot(Np), db = Q.sub(m).dot(Nq);
      Np.clone().multiplyScalar(da).addScaledVector(Nq, db).multiplyScalar(0.36).add(m).toArray(pos, i * 3);
      Np.add(Nq).normalize().toArray(nor, i * 3);
      uv[i * 2] = (uv[a * 2] + uv[b * 2]) / 2; uv[i * 2 + 1] = (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2;
      const w = new Map();                                 // pesos: la media de los dos extremos, los cuatro mayores
      for (const v of [a, b]) for (let k = 0; k < 4; k++) if (sw[v * 4 + k]) w.set(si[v * 4 + k], (w.get(si[v * 4 + k]) || 0) + sw[v * 4 + k]);
      const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((t, x) => t + x[1], 0);
      top.forEach(([bone, x], k) => { si[i * 4 + k] = bone; sw[i * 4 + k] = x / sum; });
    });
    for (const [name, a, k] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['skinIndex', si, 4], ['skinWeight', sw, 4]]) out.setAttribute(name, new THREE.BufferAttribute(a, k));
    out.setIndex(tri);
    mesh.geometry = out;
  }

  function sculptClassic(mesh) {
    const geo = mesh.geometry;
    const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const toMesh = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
    const axis = mesh.skeleton.bones.map(b => {
      const baseName = b.name.replace(/_[lr]$/, '');
      const f = SLIM[baseName];
      if (!f) return null;
      const side = b.name.endsWith('_l') ? '_l' : b.name.endsWith('_r') ? '_r' : '';
      const child = B[SLIM_CHILD[baseName] + (['Head', 'neck_01', 'spine_02', 'spine_03'].includes(SLIM_CHILD[baseName]) ? '' : side)];
      if (!child) return null;
      const a = b.getWorldPosition(new THREE.Vector3()).applyMatrix4(toMesh);
      const c = child.getWorldPosition(new THREE.Vector3()).applyMatrix4(toMesh);
      return { a, d: c.clone().sub(a), f };
    });
    const athletic = pos.array.slice();
    const out = pos.array.slice();
    const v = new THREE.Vector3(), acc = new THREE.Vector3(), proj = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      acc.set(0, 0, 0);
      let wsum = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        const ax = axis[si.getComponent(i, k)];
        if (ax) {
          const t = THREE.MathUtils.clamp(v.clone().sub(ax.a).dot(ax.d) / ax.d.lengthSq(), 0, 1);
          proj.copy(ax.a).addScaledVector(ax.d, t);
          acc.addScaledVector(proj.clone().lerp(v, ax.f), w);
        } else acc.addScaledVector(v, w);
        wsum += w;
      }
      if (wsum > 0) { acc.divideScalar(wsum); out[i * 3] = acc.x; out[i * 3 + 1] = acc.y; out[i * 3 + 2] = acc.z; }
    }
    proportions.push({ attr: pos, athletic, classic: out });
  }

  function makeShorts() {
    const g = body.geometry;
    const pos = g.attributes.position, idx = g.index;
    const y = new Float32Array(pos.count);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) y[i] = v.fromBufferAttribute(pos, i).applyMatrix4(body.matrixWorld).y;
    const keep = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      const lo = Math.min(y[a], y[b], y[c]), hi = Math.max(y[a], y[b], y[c]);
      if (hi > HEM_Y && lo < WAIST_Y) keep.push(a, b, c);
    }
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) geo.setAttribute(name, g.attributes[name].clone());
    geo.setIndex(keep);
    geo.setAttribute('restY', new THREE.BufferAttribute(y, 1));
    const mesh = new THREE.SkinnedMesh(geo, clothMats.marble);
    mesh.userData.cloth = true;
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    mesh.bind(body.skeleton, body.bindMatrix);
    body.parent.add(mesh);
    body.geometry.setAttribute('restY', new THREE.BufferAttribute(y, 1));
    shorts = { mesh, y };
  }

  function fitShorts(build) {
    const { mesh, y } = shorts;
    const src = proportions[0];
    const skin = build === 'classic' ? src.classic : src.athletic;
    const nrm = body.geometry.attributes.normal;
    const out = mesh.geometry.attributes.position;
    for (let i = 0; i < out.count; i++) {
      const flare = THREE.MathUtils.clamp((HEM_Y + 0.12 - y[i]) / 0.12, 0, 1);
      const off = 0.007 + 0.013 * flare * flare;
      out.setXYZ(i, skin[i * 3] + nrm.getX(i) * off, skin[i * 3 + 1] + nrm.getY(i) * off, skin[i * 3 + 2] + nrm.getZ(i) * off);
    }
    out.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  function setBuild(name) {
    for (const p of proportions) { p.attr.array.set(name === 'classic' ? p.classic : p.athletic); p.attr.needsUpdate = true; }
    if (shorts) fitShorts(name);
  }

  function setFinish(name) {
    model.traverse(o => { if (o.isMesh) o.material = o.userData.cloth ? clothMats[name] : o === body ? finishMats[name] : plainMats[name]; });
  }

  function knuckleAxis(k) { return wp('index_01_' + k).sub(wp('pinky_01_' + k)).normalize(); }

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
    for (const f of FINGERS) for (const n of ['01', '02', '03']) {
      rotateWorld(B[`${f}_${n}_${k}`], new THREE.Quaternion().setFromAxisAngle(axis, rad(FIST[n])));
    }
    const tAxis = new THREE.Vector3().crossVectors(wp('thumb_02_' + k).sub(wp('thumb_01_' + k)).normalize(), new THREE.Vector3(0, -1, 0)).normalize();
    const tb = wp('thumb_04_leaf_' + k);
    const qt = B['thumb_02_' + k].quaternion.clone();
    rotateWorld(B['thumb_02_' + k], new THREE.Quaternion().setFromAxisAngle(tAxis, rad(30)));
    if (wp('thumb_04_leaf_' + k).distanceTo(wp('middle_02_' + k)) > tb.distanceTo(wp('middle_02_' + k))) tAxis.negate();
    B['thumb_02_' + k].quaternion.copy(qt); B['thumb_02_' + k].updateMatrixWorld(true);
    rotateWorld(B['thumb_01_' + k], new THREE.Quaternion().setFromAxisAngle(tAxis, rad(20)));
    rotateWorld(B['thumb_02_' + k], new THREE.Quaternion().setFromAxisAngle(tAxis, rad(35)));
    rotateWorld(B['thumb_03_' + k], new THREE.Quaternion().setFromAxisAngle(tAxis, rad(40)));
    for (const f of [...FINGERS, 'thumb']) for (const n of ['01', '02', '03']) {
      const b = B[`${f}_${n}_${k}`];
      rest.get(b).q.copy(b.quaternion);
    }
    const hq = hand.getWorldQuaternion(new THREE.Quaternion()).invert();
    const hp = wp('hand_' + k);
    const loop = ['middle_01_', 'middle_02_', 'middle_03_', 'middle_04_leaf_'].map(n => wp(n + k));
    const center = loop.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(loop.length);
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
        for (const [b, oq] of openQ[k]) b.quaternion.slerp(oq, 0.68);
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
    let m = name.match(/^(thigh|calf)_([lr])$/); if (m) return `${m[1]}_${m[2]}`;
    m = name.match(/^(foot|ball)_([lr])$/); if (m) return `foot_${m[2]}`;
    m = name.match(/^upperarm_([lr])$/); if (m) return `upper_${m[1]}`;
    m = name.match(/^lowerarm_([lr])$/); if (m) return `fore_${m[1]}`;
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
          if (Math.abs(along) < 0.62) hit(BAR_R - dx, `${seg} en la barra`);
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

  return { model, bones: B, apply, smooth, extent, setFinish, setBuild, collisions, joints, jointCheck };
}
