// Movimientos escritos solo como datos. Para añadir uno: una entrada aquí, su
// nombre en catalog.js y `npm run anim3d -- build <id>` (ver docs/ANIM3D.md).

import { flow } from './patterns/flow.js';
import { burpee, standup } from './patterns/burpee.js';
import { jump, jack } from './patterns/jump.js';
import { climber } from './patterns/climber.js';
import { TUNED } from './moves.tuned.js';
import {
  dePie, bisagra, sentadilla, plancha, hombrosEnPlancha, bocaArriba, pies,
  cuelga, contrapeso, suelo, rack, arriba, pendulo,
} from './postures.js';

const paso = (label, dur, from, to) => ({ label, dur, from, to });
const idaYVuelta = (a, b, dur = 1.4, vuelta = 1.6) => [paso(a, dur, 0, 1), paso('Aguanta', 0.7, 1, 1), paso(b, vuelta, 1, 0), paso('Abajo', 0.4, 0, 0)];

// La mano libre en los balísticos: atrás y abierta abajo, al lado arriba.
const atras = { ...cuelga, p: [-0.3, -0.42, 0.18] };
// Pesa pegada al cuerpo a la altura de la cintura, codo atrás.
const pegada = { p: [0.2, -0.36, -0.12], at: 'C', axis: [0.3, 0, 1], down: [0.3, -1, 0], back: [1, 0, 0], pole: [-0.8, 0.2, 0.8] };
const KBZ = 0.268;                                       // altura del asa con la pesa en el suelo

const windmill = (() => {
  // Mira a su derecha (+z); la izquierda queda hacia +x, que es adonde se inclina.
  const footL = { b: [0.34, 0.015, 0.09], out: 48 }, footR = { b: [-0.24, 0.015, 0.09], out: 62 };
  const alto = { ...arriba, p: [0, 0.585, 0.0], axis: [1, 0, 0.25], down: [-0.1, -0.5, -0.85], back: [0, 0, -1], pole: [-1, 0, -0.2] };
  const base = { footL, footR, handR: alto, yaw: 62, twist: 28 };
  return [
    { s: 0, ...base, H: [0.03, 0.94, 0], tr: 0, turn: 0, handL: { p: [0.08, -0.6, 0.05], at: 'S', f: [0, -1, 0.05], d: [-1, 0, 0], pole: [0.2, 0, -1] } },
    { s: 0.5, ...base, H: [-0.09, 0.91, -0.02], tr: 38, turn: 22, handL: { p: [0.12, -0.58, 0.06], at: 'S', f: [0.2, -1, 0.05], d: [-1, 0, 0], pole: [0.2, 0, -1] } },
    { s: 1, ...base, H: [-0.2, 0.86, -0.04], tr: 78, turn: 45, follow: 0, handL: { p: [0.04, -0.6, 0.1], at: 'S', f: [0.1, -1, 0.05], d: [-1, 0, 0], pole: [0.2, 0, -1] } },
  ];
})();

const turco = (() => {
  const alto = { ...arriba, p: [0, 0.585, 0] };
  const pieR = { b: [0.4, 0.015, 0.16], out: 8 }, talon = { a: [0.72, 0.07, -0.24], t: [0.05, 0.15, -0.03], knee: [0.1, 1, 0] };
  const mano = (x, z, f = [-0.3, 0, -1]) => ({ p: [x, 0, z], f, d: [0, -1, 0], pole: [-0.6, 0.3, -0.6] });
  const apoyo = mano(-0.4, -0.6);
  return [
    { s: 0, H: [-0.1, 0.115, 0], tr: -88, follow: 0, footR: pieR, footL: talon, handR: alto, handL: mano(-0.42, -0.6, [0.2, 0, -1]) },
    { s: 0.18, H: [-0.1, 0.12, 0], tr: -48, lean: -18, twist: -14, follow: 0.1, footR: pieR, footL: talon, handR: alto, handL: mano(-0.42, -0.6, [0, 0, -1]) },
    { s: 0.32, H: [-0.1, 0.13, 0], tr: -24, lean: -24, twist: -10, follow: 0.3, footR: pieR, footL: talon, handR: alto, handL: apoyo },
    { s: 0.44, H: [-0.08, 0.36, -0.04], tr: -30, lean: -30, bend: -18, twist: -8, follow: 0.3, footR: pieR, footL: talon, handR: alto, handL: apoyo },
    // La pierna izquierda pasa por debajo y la rodilla va al suelo, junto a la mano.
    { s: 0.54, H: [-0.12, 0.42, -0.08], tr: -20, lean: -34, bend: -34, follow: 0.4, footR: pieR, footL: { b: [0.02, 0.05, -0.24], pitch: 45, knee: [1, 0.4, -0.3] }, handR: alto, handL: apoyo },
    { s: 0.65, H: [-0.16, 0.45, -0.08], tr: -8, lean: -34, bend: -38, follow: 0.4, footR: pieR, footL: { b: [-0.52, 0.02, -0.1], pitch: 58, knee: [1, -0.5, 0] }, handR: alto, handL: apoyo },
    { s: 0.78, H: [-0.02, 0.5, -0.02], tr: 2, footR: pieR, footL: { b: [-0.42, 0.015, -0.13], pitch: 58, knee: [1, -0.4, 0] }, handR: alto, handL: { p: [0.1, -0.5, -0.12], at: 'S', f: [0.3, -1, 0], d: [0, 0, 1], pole: [-1, 0, -0.4] } },
    { s: 0.9, H: [0.1, 0.78, 0], tr: 8, footR: pieR, footL: { b: [0.0, 0.05, -0.13], pitch: 40 }, handR: alto, handL: { p: [0.1, -0.55, -0.12], at: 'S', f: [0.3, -1, 0], d: [0, 0, 1], pole: [-1, 0, -0.4] } },
    { s: 1, H: [0.26, 0.968, 0], tr: 0, footR: pieR, footL: { b: [0.4, 0.015, -0.14], out: -8 }, handR: alto, handL: { p: [0.03, -0.61, -0.07], at: 'S', f: [0.1, -1, 0], d: [0, 0, 1], pole: [-1, 0, -0.3] } },
  ];
})();

const lateral = (() => {
  const S = 0.33;                                        // altura del hombro de apoyo
  const pie = (y, z) => ({ a: [-0.86, y, z], t: [-0.05, -0.02, 0.15], knee: [0, 0, 1] });
  const base = { yaw: 90, footL: pie(0.06, 0), footR: pie(0.165, 0.01), follow: 0.05,
    handL: { p: [0.42, 0.045, 0.27], f: [0.05, 0, 1], d: [0, -1, 0], pole: [0.05, -1, -0.25] },
    handR: { p: [-0.02, -0.38, 0.06], at: 'C', f: [0.4, -1, -0.4], d: [0, 0, -1], pole: [-0.5, 0, 1] } };
  return [{ s: 0, ...base, H: [-0.02, 0.33, 0], tr: 73 }];   // un aguante es una sola postura
})();

const renegade = (() => {
  const y = KBZ + 0.5, k = plancha(y, -0.84, 0.2), S = hombrosEnPlancha(y), x = S.x + 0.01;
  const puesta = { p: [x, KBZ, 0.2], axis: [1, 0, 0], down: [0, -1, 0], back: [0, 0, 1], pole: [-1, 0, 0.3] };
  return [
    { s: 0, ...k, hand: puesta },
    { s: 1, ...k, twist: 9, handL: puesta, handR: { p: [x - 0.24, KBZ + 0.32, 0.27], axis: [1, 0, 0], down: [0, -1, 0], back: [0, 0, 1], pole: [-1, 0.6, 0.25] } },
  ];
})();

const palmada = (() => {
  const S = hombrosEnPlancha(0.51), x = S.x + 0.01, pole = [-0.55, 0.15, 0.45];
  const piso = { ...suelo(x, 0.25), pole };
  return [
    { s: 0, ...plancha(0.19), hand: piso },
    { s: 0.55, ...plancha(0.51), hand: piso },
    { s: 1, ...plancha(0.62), hand: { p: [x + 0.02, 0.2, 0.035], f: [1, 0, -0.1], d: [0, 0, -1], pole: [-0.2, -0.1, 1] } },
  ];
})();

const lateralLunge = (() => {
  const foot = z => ({ b: [0.058, 0.015, z], out: 10 });
  return [
    { s: 0, ...dePie(0.12) },
    { s: 0.4, H: [-0.09, 0.93, 0.13], tr: 6, footL: foot(0.12), footR: { b: [0.058, 0.09, 0.42], pitch: 8, out: 10 } },
    { s: 1, H: [-0.27, 0.56, 0.46], tr: 40, footL: foot(0.12), footR: { ...foot(0.6), out: 16 } },
  ];
})();

const pressSuelo = (() => {
  const pie = { b: [0.62, 0.015, 0.15], out: 8, knee: [0, 1, 0.1] }, b = { ...bocaArriba(0.1), foot: pie };
  const pesa = { at: 'S', axis: [0, 0, 1], down: [-0.75, -0.55, 0], back: [-1, 0, 0], pole: [0.7, -0.5, 1] };
  return [{ s: 0, ...b, hand: { ...pesa, p: [0.13, 0.27, 0.16] } }, { s: 1, ...b, hand: { ...pesa, p: [0.02, 0.585, -0.02] } }];
})();

const saltoZancada = (() => {
  const del = { b: [0.4, 0.015, 0.11] }, tras = { b: [-0.36, 0.015, 0.11], pitch: 58, knee: [1, -0.2, 0] }, aire = x => ({ b: [x, 0.2, 0.11], pitch: 45 });
  const bra = (a, b) => ({ handL: { ...cuelga, p: a }, handR: { ...cuelga, p: b } });
  const ade = [0.35, -0.2, 0.0], at = [-0.3, -0.42, 0.06];
  return [
    { s: 0, H: [-0.06, 0.52], tr: 8, footR: del, footL: tras, ...bra(ade, at) },
    { s: 0.5, H: [-0.03, 1.12], tr: 3, footR: aire(0.05), footL: aire(0.05), ...bra([0.1, -0.5, 0.08], [0.1, -0.5, 0.08]) },
    { s: 1, H: [-0.06, 0.52], tr: 8, footR: tras, footL: del, ...bra(at, ade) },
  ];
})();

/** Balístico con una pesa: del hueco entre las piernas (o del suelo) a donde acabe. */
const tiron = (fin, { muerto = false } = {}) => [
  muerto
    ? { s: 0, ...bisagra(1, 0.25), H: [-0.33, 0.6], tr: 58, handL: atras, handR: { p: [0.1, KBZ, 0], axis: [0, 0, 1], down: [0, -1, 0], back: [1, 0, 0], pole: [-1, 0, 0.5] } }
    : { s: 0, ...bisagra(1), handL: atras, handR: pendulo(-26, 25) },
  ...fin,
];
const DE_PIE = { ...dePie(0.25, 14), handL: cuelga };
const enRack = s => ({ s, ...DE_PIE, handR: rack });
// De la cara al bloqueo la pesa rodea la cabeza por fuera.
const rodea = { p: [0.2, 0.36, 0.12], at: 'C', axis: [0.4, 0, 1], down: [0.5, 0.1, 0.8], back: [-0.3, 0.5, 0.6], pole: [0.1, 0, 1] };
const enAlto = s => ({ s, ...DE_PIE, handR: arriba });
const tironAlto = { p: [0.3, 0.02, -0.12], at: 'C', axis: [0.2, 0, 1], down: [0.9, -0.35, 0], back: [0.2, 1, 0], pole: [-0.5, 0.35, 1] };

// ── Ritmos con nombre ──
const PRESS_TEMPO = [
  { label: 'Subida', dur: 1.5, from: 0, to: 1 },
  { label: 'Bloqueo', dur: 1, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Rack', dur: 1, from: 0, to: 0 },
];
const BURPEE_TEMPO = [
  { label: 'Al suelo', dur: 2, from: 0.16, to: 1 },
  { label: 'Pecho abajo', dur: 0.3, from: 1, to: 1 },
  { label: 'Arriba', dur: 1.8, from: 1, to: 0.16 },
  { label: 'Salto', dur: 0.35, from: 0.16, to: 0 },
  { label: 'Aterriza', dur: 0.35, from: 0, to: 0.16 },
];
const BURPEE_STEP_TEMPO = [
  { label: 'Al suelo', dur: 2.2, from: 0, to: 1 },
  { label: 'Pecho abajo', dur: 0.3, from: 1, to: 1 },
  { label: 'Arriba', dur: 2, from: 1, to: 0 },
  { label: 'De pie', dur: 0.5, from: 0, to: 0 },
];
const JUMP_TEMPO = [
  { label: 'Flexiona', dur: 0.8, from: 0.45, to: 1 },
  { label: 'Salta', dur: 0.7, from: 1, to: 0 },
  { label: 'Aterriza', dur: 0.4, from: 0, to: 0.45 },
];
// Los que van y vienen sin pausa: jumping jacks y escaladores.
const cyclic = (a, b, dur) => [{ label: a, dur, from: 0, to: 1 }, { label: b, dur, from: 1, to: 0 }];
const STANDUP_TEMPO = [
  { label: 'Arriba', dur: 2, from: 0, to: 1 },
  { label: 'De pie', dur: 0.5, from: 1, to: 1 },
  { label: 'Baja', dur: 2, from: 1, to: 0 },
  { label: 'Tumbado', dur: 0.4, from: 0, to: 0 },
];
// El thruster empieza en el fondo de la sentadilla.
const THRUSTER_TEMPO = [
  { label: 'Subida y press', dur: 1.4, from: 0, to: 1 },
  { label: 'Bloqueo', dur: 0.8, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.6, from: 0, to: 0 },
];

/** id, datos de ficha, posturas y opciones del motor. */
export const MOVES = [
  { id: 'burpee', name: 'Burpee', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    opts: { overhead: true }, keys: burpee(), tempo: BURPEE_TEMPO, view: { y: 1.12, dist: 1.35 } },
  { id: 'burpee-sin-salto', name: 'Burpee sin salto', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    opts: { overhead: true }, keys: burpee({ jump: false }), tempo: BURPEE_STEP_TEMPO },
  { id: 'standup', name: 'Standup', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    opts: {}, keys: standup(), tempo: STANDUP_TEMPO },
  { id: 'escaladores', name: 'Escaladores', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    opts: {}, keys: climber(), tempo: cyclic('Izquierda', 'Derecha', 0.7), view: { y: 0.4 } },
  { id: 'jumping-jacks', name: 'Jumping jacks', family: 'Cuerpo entero', gear: 'Sin material', cam: 'front',
    opts: { overhead: true }, keys: jack(), tempo: cyclic('Abre', 'Cierra', 0.65), view: { y: 1, dist: 1.08 } },
  { id: 'salto', name: 'Salto vertical', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    opts: { overhead: true }, keys: jump(), tempo: JUMP_TEMPO, view: { y: 1.12, dist: 1.3 } },
  { id: 'sentadilla-salto', name: 'Sentadilla con salto', family: 'Cuerpo entero', gear: 'Sin material', cam: 'three',
    opts: { overhead: true }, keys: jump({ deep: true }), tempo: JUMP_TEMPO, view: { y: 1, dist: 1.1 } },
  { id: 'kb-press', name: 'Press con una pesa rusa', family: 'Empuje vertical', gear: 'Pesa rusa', cam: 'three',
    opts: { kb: 'R', overhead: true }, keys: [{ s: 0, ...dePie(0.14, 10), handL: contrapeso, handR: rack }, { s: 1, ...dePie(0.14, 10), handL: contrapeso, handR: arriba }], tempo: PRESS_TEMPO, view: { y: 1.05, dist: 1.08 } },
  { id: 'kb-thruster', name: 'Thruster con una pesa rusa', family: 'Empuje vertical', gear: 'Pesa rusa', cam: 'three',
    opts: { kb: 'R', overhead: true }, keys: [{ s: 0, ...sentadilla(1, 0.22, 18), handL: contrapeso, handR: rack }, { s: 0.5, ...dePie(0.22, 18), handL: contrapeso, handR: rack }, { s: 1, ...dePie(0.22, 18), handL: contrapeso, handR: arriba }], tempo: THRUSTER_TEMPO, view: { y: 1.05, dist: 1.08 } },
  { id: 'kb-clean', name: 'Clean con pesa rusa', family: 'Balísticos', gear: 'Pesa rusa', cam: 'three', opts: { kb: 'R', overhead: true },
    keys: tiron([{ s: 0.55, ...DE_PIE, handR: pegada }, enRack(1)], { muerto: true }),
    tempo: [paso('Tirón', 1.1, 0, 1), paso('Rack', 0.7, 1, 1), paso('Baja', 1.1, 1, 0), paso('Suelo', 0.4, 0, 0)] },
  { id: 'kb-snatch', name: 'Snatch con pesa rusa', family: 'Balísticos', gear: 'Pesa rusa', cam: 'three', view: { y: 1.05, dist: 1.1 }, opts: { kb: 'R', overhead: true },
    keys: tiron([{ s: 0.42, ...DE_PIE, handR: pegada }, { s: 0.66, ...DE_PIE, handR: tironAlto }, { s: 0.84, ...DE_PIE, handR: rodea }, enAlto(1)]),
    tempo: [paso('Cadera y tirón', 1.1, 0, 1), paso('Bloqueo', 0.7, 1, 1), paso('Caída', 1.1, 1, 0)] },
  { id: 'kb-dead-snatch', name: 'Snatch desde el suelo', family: 'Balísticos', gear: 'Pesa rusa', cam: 'three', view: { y: 1.05, dist: 1.1 }, opts: { kb: 'R', overhead: true },
    keys: tiron([{ s: 0.42, ...DE_PIE, handR: pegada }, { s: 0.66, ...DE_PIE, handR: tironAlto }, { s: 0.84, ...DE_PIE, handR: rodea }, enAlto(1)], { muerto: true }),
    tempo: [paso('Tirón', 1.2, 0, 1), paso('Bloqueo', 0.7, 1, 1), paso('Baja', 1.3, 1, 0), paso('Suelo', 0.4, 0, 0)] },
  { id: 'kb-high-pull', name: 'High pull con pesa rusa', family: 'Balísticos', gear: 'Pesa rusa', cam: 'three', opts: { kb: 'R', overhead: true },
    keys: tiron([{ s: 0.5, ...DE_PIE, handR: pegada }, { s: 1, ...DE_PIE, handR: tironAlto }]),
    tempo: [paso('Cadera', 0.9, 0, 1), paso('Codo alto', 0.3, 1, 1), paso('Caída', 1, 1, 0)] },
  { id: 'kb-clean-press', name: 'Clean y press', family: 'Balísticos', gear: 'Pesa rusa', cam: 'three', view: { y: 1.05, dist: 1.1 }, opts: { kb: 'R', overhead: true },
    keys: tiron([{ s: 0.32, ...DE_PIE, handR: pegada }, enRack(0.55), enRack(0.64), enAlto(1)]),
    tempo: [paso('Clean', 1, 0, 0.6), paso('Rack', 0.5, 0.6, 0.6), paso('Press', 1.2, 0.6, 1), paso('Bloqueo', 0.6, 1, 1), paso('Al rack', 1.1, 1, 0.6), paso('Caída', 0.9, 0.6, 0)] },
  { id: 'windmill', name: 'Windmill', family: 'Con giro', gear: 'Pesa rusa', cam: 'three', view: { y: 1.05, dist: 1.1 }, opts: { kb: 'R', overhead: true, world: true },
    keys: windmill, tempo: idaYVuelta('Bajada', 'Subida', 2.4, 1.8) },
  { id: 'turco', name: 'Levantamiento turco', family: 'Con giro', gear: 'Pesa rusa', cam: 'three', view: { y: 0.95, dist: 1.15 }, opts: { kb: 'R', overhead: true, world: true },
    keys: turco, tempo: [paso('Al codo', 1.4, 0, 0.18), paso('A la mano', 1, 0.18, 0.32), paso('Puente', 0.9, 0.32, 0.44), paso('Rodilla', 1.6, 0.44, 0.78), paso('De pie', 1.4, 0.78, 1), paso('Arriba', 0.6, 1, 1), paso('Vuelta', 5, 1, 0)] },
  { id: 'renegade-row', name: 'Renegade row', family: 'Con giro', gear: 'Dos pesas rusas', cam: 'three', view: { y: 0.45 }, opts: { kb: 'LR' },
    keys: renegade, tempo: idaYVuelta('Tirón', 'Bajada', 1, 1.6) },
  { id: 'plancha-lateral', name: 'Plancha lateral', family: 'Core', gear: 'Sin material', cam: 'side', view: { y: 0.4 }, opts: { world: true },
    keys: lateral, tempo: [paso('Aguanta', 4, 0, 0)] },
  { id: 'kb-zancada-lateral', name: 'Zancada lateral', family: 'Zancada', gear: 'Pesa rusa', cam: 'front', opts: { kb: 'goblet' },
    keys: lateralLunge, tempo: idaYVuelta('Paso y bajada', 'Vuelta', 1.8, 1.4) },
  { id: 'kb-press-suelo', name: 'Press en el suelo', family: 'Empuje horizontal', gear: 'Dos pesas rusas', cam: 'three', view: { y: 0.4 }, opts: { kb: 'LR' },
    keys: pressSuelo, tempo: idaYVuelta('Empuje', 'Bajada', 1.2, 2) },
  { id: 'flexion-palmada', name: 'Flexión con palmada', family: 'Empuje horizontal', gear: 'Sin material', cam: 'three', view: { y: 0.4 }, opts: {},
    keys: palmada, tempo: [paso('Baja', 1, 0.55, 0), paso('Explota', 0.45, 0, 1), paso('Aterriza', 0.3, 1, 0.55)] },
  { id: 'zancada-salto', name: 'Zancada con salto', family: 'Zancada', gear: 'Sin material', cam: 'side', opts: {},
    keys: saltoZancada, tempo: [paso('Cambia', 0.8, 0, 1), paso('Abajo', 0.3, 1, 1), paso('Cambia', 0.8, 1, 0), paso('Abajo', 0.3, 0, 0)] },
];

/** Aplica los retoques del autoajuste: { 'índice.mano.campo': [x, y, z] }. */
export function tuned(keys, patch) {
  if (!patch) return keys;
  const out = keys.map(k => ({ ...k }));
  for (const [path, value] of Object.entries(patch)) {
    const [i, part, field] = path.split('.');
    if (field ? !out[i]?.[part]?.[field] : !out[i]?.[part]) continue;   // ajuste de una postura que ya no existe
    out[i][part] = field ? { ...out[i][part], [field]: value } : value;
  }
  return out;
}

export const MOVE_EXERCISES = MOVES.map(({ keys, opts, ...m }) => ({ ...m, pose: flow(tuned(keys, TUNED[m.id]), opts) }));
