// Catálogo de ejercicios animados. Cada uno es un patrón de poses.js con sus
// ajustes, su ritmo y desde dónde se ve mejor. Los `id` son los de la
// ontología de la app (js/exercise-ontology.js).
//
// Ritmo: fases con su duración y entre qué profundidades va (0 → 1 → 0).

import { squat, pistol, calfRaise, hinge, singleLegHinge } from './poses.js';
import { lunge, bulgarian } from './patterns/lunge.js';
import { swing } from './patterns/swing.js';
import { burpee, standup } from './patterns/burpee.js';
import { jump, jack } from './patterns/jump.js';
import { climber } from './patterns/climber.js';
import { situp, crunch, legRaise } from './patterns/core.js';
import { invertedRow } from './patterns/invrow.js';
import { overheadPress, kbThruster } from './patterns/press.js';
import { row, kbRow } from './patterns/row.js';
import { barbellCurl, shrug } from './patterns/arms.js';
import { pushup, plank } from './patterns/pushup.js';
import { benchPress } from './patterns/bench.js';
import { pullup } from './patterns/pullup.js';
import { dip } from './patterns/dip.js';

const SQUAT_TEMPO = [
  { label: 'Bajada', dur: 3, from: 0, to: 1 },
  { label: 'Pausa', dur: 1, from: 1, to: 1 },
  { label: 'Subida', dur: 1, from: 1, to: 0 },
  { label: 'Arriba', dur: 1, from: 0, to: 0 },
];
// El peso muerto empieza en el suelo.
const DEADLIFT_TEMPO = [
  { label: 'Subida', dur: 1.2, from: 1, to: 0 },
  { label: 'Bloqueo', dur: 1, from: 0, to: 0 },
  { label: 'Bajada', dur: 2, from: 0, to: 1 },
  { label: 'Suelo', dur: 1, from: 1, to: 1 },
];
// Rumano y a una pierna empiezan arriba.
const RDL_TEMPO = [
  { label: 'Bajada', dur: 3, from: 0, to: 1 },
  { label: 'Abajo', dur: 0.5, from: 1, to: 1 },
  { label: 'Subida', dur: 1.5, from: 1, to: 0 },
  { label: 'Arriba', dur: 1, from: 0, to: 0 },
];
// El remo empieza con la barra colgando: tirón, arriba, bajada controlada, abajo.
const ROW_TEMPO = [
  { label: 'Tirón', dur: 1, from: 0, to: 1 },
  { label: 'Arriba', dur: 1, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.5, from: 0, to: 0 },
];
const CALF_TEMPO = [
  { label: 'Subida', dur: 1, from: 0, to: 1 },
  { label: 'Arriba', dur: 1, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.5, from: 0, to: 0 },
];
// El press empieza en el rack y sube al bloqueo.
const PRESS_TEMPO = [
  { label: 'Subida', dur: 1.5, from: 0, to: 1 },
  { label: 'Bloqueo', dur: 1, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Rack', dur: 1, from: 0, to: 0 },
];
// El thruster empieza en el fondo de la sentadilla.
const THRUSTER_TEMPO = [
  { label: 'Subida y press', dur: 1.4, from: 0, to: 1 },
  { label: 'Bloqueo', dur: 0.8, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.6, from: 0, to: 0 },
];

// Curl: sube en 2 s, aprieta, baja en 3 s. Empieza abajo, con los brazos casi estirados.
const CURL_TEMPO = [
  { label: 'Subida', dur: 2, from: 0, to: 1 },
  { label: 'Arriba', dur: 1, from: 1, to: 1 },
  { label: 'Bajada', dur: 3, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.5, from: 0, to: 0 },
];
const SHRUG_TEMPO = [
  { label: 'Subida', dur: 1, from: 0, to: 1 },
  { label: 'Arriba', dur: 1.5, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.5, from: 0, to: 0 },
];

// Flexiones: bajada controlada, abajo sin apoyar, subida.
const PUSHUP_TEMPO = [
  { label: 'Bajada', dur: 2, from: 0, to: 1 },
  { label: 'Abajo', dur: 0.5, from: 1, to: 1 },
  { label: 'Subida', dur: 1, from: 1, to: 0 },
  { label: 'Arriba', dur: 0.5, from: 0, to: 0 },
];
// Banca: empieza bloqueada, baja al pecho, toca sin rebotar y sube.
const BENCH_TEMPO = [
  { label: 'Bajada', dur: 2, from: 0, to: 1 },
  { label: 'Pecho', dur: 0.5, from: 1, to: 1 },
  { label: 'Subida', dur: 1.2, from: 1, to: 0 },
  { label: 'Bloqueo', dur: 1, from: 0, to: 0 },
];
// Dominada: empieza colgado, sube, aguanta arriba y baja controlado.
const PULLUP_TEMPO = [
  { label: 'Subida', dur: 1.2, from: 0, to: 1 },
  { label: 'Arriba', dur: 0.6, from: 1, to: 1 },
  { label: 'Bajada', dur: 2, from: 1, to: 0 },
  { label: 'Colgado', dur: 0.6, from: 0, to: 0 },
];
// Negativa: se sube con un salto, se aguanta arriba y se baja muy lento.
const NEGATIVE_TEMPO = [
  { label: 'Arriba', dur: 0.8, from: 1, to: 1 },
  { label: 'Bajada lenta', dur: 4, from: 1, to: 0 },
  { label: 'Colgado', dur: 0.6, from: 0, to: 0 },
  { label: 'Subida con salto', dur: 0.6, from: 0, to: 1 },
];
// Fondos: empiezan arriba, bajan controlados y suben.
const DIP_TEMPO = [
  { label: 'Bajada', dur: 2, from: 0, to: 1 },
  { label: 'Abajo', dur: 0.4, from: 1, to: 1 },
  { label: 'Subida', dur: 1.2, from: 1, to: 0 },
  { label: 'Arriba', dur: 0.6, from: 0, to: 0 },
];
// Abdominales: sube, aprieta arriba y baja despacio.
const CRUNCH_TEMPO = [
  { label: 'Subida', dur: 1.2, from: 0, to: 1 },
  { label: 'Arriba', dur: 0.5, from: 1, to: 1 },
  { label: 'Bajada', dur: 1.8, from: 1, to: 0 },
  { label: 'Abajo', dur: 0.3, from: 0, to: 0 },
];
// Quieto en la postura del principio (colgado de la barra).
const hold = pose => () => pose(0);
// La plancha no se mueve: es un aguante.
const HOLD_TEMPO = [
  { label: 'Aguanta', dur: 4, from: 0, to: 0 },
];
// Zancada: paso y bajada seguidos, rodilla a ras de suelo, y de vuelta.
const LUNGE_TEMPO = [
  { label: 'Paso y bajada', dur: 2, from: 0, to: 1 },
  { label: 'Abajo', dur: 0.4, from: 1, to: 1 },
  { label: 'Vuelta', dur: 1.4, from: 1, to: 0 },
  { label: 'De pie', dur: 0.6, from: 0, to: 0 },
];
// Swing: subida explosiva, flota un instante y cae sola.
const SWING_TEMPO = [
  { label: 'Cadera', dur: 0.8, from: 0, to: 1 },
  { label: 'Flota', dur: 0.2, from: 1, to: 1 },
  { label: 'Caída', dur: 0.9, from: 1, to: 0 },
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
  { label: 'Salta', dur: 0.6, from: 1, to: 0 },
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

export const EXERCISES = [
  // ── Sentadillas ──
  { id: 'squat', name: 'Sentadilla', family: 'Sentadilla', gear: 'Barra', cam: 'side',
    pose: squat({ load: 'back', stance: { foot: 0.17, toeOut: 15 } }), tempo: SQUAT_TEMPO },
  { id: 'front-squat', name: 'Sentadilla frontal (brazos cruzados)', family: 'Sentadilla', gear: 'Barra', cam: 'three',
    pose: squat({ load: 'front', shank: 36, thigh: 115, stance: { foot: 0.17, toeOut: 15 }, barFwd: 0.13, barUp: 0.06,
      cross: { fl: 0.18, fr: 0.16, ul: 0.12, ur: -0.02, z: 0.12, pl: 0.1, pr: -0.3 } }), tempo: SQUAT_TEMPO },
  { id: 'kb-sentadilla', name: 'Sentadilla goblet', family: 'Sentadilla', gear: 'Pesa rusa', cam: 'three',
    pose: squat({ load: 'goblet', shank: 36, thigh: 104, stance: { foot: 0.19, toeOut: 15 } }), tempo: SQUAT_TEMPO },
  { id: 'rack-squat', name: 'Sentadilla en rack', family: 'Sentadilla', gear: 'Dos pesas rusas', cam: 'three',
    pose: squat({ load: 'rack', shank: 35, thigh: 100, stance: { foot: 0.24, toeOut: 20 },
      rack: { fwd: 0.15, up: 0.04, z: 0.08, twist: 0.5, down: [0, -0.3, 1], elbow: -0.2 } }), tempo: SQUAT_TEMPO },
  { id: 'sentadilla-basica', name: 'Sentadilla básica', family: 'Sentadilla', gear: 'Sin material', cam: 'three',
    pose: squat({ load: 'none', shank: 32, thigh: 108, stance: { foot: 0.16, toeOut: 10 } }), tempo: SQUAT_TEMPO },
  { id: 'pistol-squat', name: 'Pistol squat', family: 'Sentadilla', gear: 'Sin material', cam: 'side',
    pose: pistol(), tempo: SQUAT_TEMPO, view: { narrow: 1.13 } },
  { id: 'elevacion-talones', name: 'Elevación de talones', family: 'Sentadilla', gear: 'Sin material', cam: 'side',
    pose: calfRaise(), tempo: CALF_TEMPO },
  // ── Zancadas ──
  { id: 'zancada', name: 'Zancada', family: 'Zancada', gear: 'Sin material', cam: 'side',
    pose: lunge(), tempo: LUNGE_TEMPO },
  { id: 'zancada-barra', name: 'Zancada con barra', family: 'Zancada', gear: 'Barra', cam: 'three',
    pose: lunge({ load: 'back' }), tempo: LUNGE_TEMPO },
  { id: 'kb-zancada', name: 'Zancada con pesa rusa', family: 'Zancada', gear: 'Pesa rusa', cam: 'three',
    pose: lunge({ load: 'goblet' }), tempo: LUNGE_TEMPO },
  { id: 'bulgara', name: 'Sentadilla búlgara', family: 'Zancada', gear: 'Banco', cam: 'side',
    pose: bulgarian(), tempo: SQUAT_TEMPO, view: { narrow: 1.1 } },
  // ── Bisagras de cadera ──
  { id: 'deadlift', name: 'Peso muerto', family: 'Bisagra de cadera', gear: 'Barra', cam: 'side',
    pose: hinge({ implement: 'barbell' }), tempo: DEADLIFT_TEMPO },
  { id: 'romanian-deadlift', name: 'Peso muerto rumano', family: 'Bisagra de cadera', gear: 'Barra', cam: 'side',
    pose: hinge({ implement: 'barbell', romanian: true, kneeMax: 5, floorY: 0.47, shoulderAhead: 0.07 }), tempo: RDL_TEMPO, start: 0 },
  { id: 'kb-deadlift', name: 'Peso muerto con pesa rusa', family: 'Bisagra de cadera', gear: 'Pesa rusa', cam: 'three',
    pose: hinge({ implement: 'kettlebell', stance: { foot: 0.3, toeOut: 18, kneeOut: 0.04 }, kneeMax: 14, lockBack: -0.16 }), tempo: DEADLIFT_TEMPO },
  { id: 'kb-deadlift-sumo', name: 'Peso muerto sumo', family: 'Bisagra de cadera', gear: 'Pesa rusa', cam: 'front',
    pose: hinge({ implement: 'kettlebell', stance: { foot: 0.32, toeOut: 30 }, kneeMax: 24, shoulderAhead: 0.02 }), tempo: DEADLIFT_TEMPO },
  { id: 'kb-deadlift-maleta', name: 'Peso muerto maleta', family: 'Bisagra de cadera', gear: 'Pesa rusa', cam: 'three',
    pose: hinge({ implement: 'suitcase', stance: { foot: 0.12 }, kneeMax: 22, lockBack: -0.07 }), tempo: DEADLIFT_TEMPO },
  { id: 'pm-unilateral', name: 'Peso muerto a una pierna', family: 'Bisagra de cadera', gear: 'Barra', cam: 'three',
    pose: singleLegHinge({ implement: 'barbell' }), tempo: RDL_TEMPO, view: { narrow: 1.13 } },
  { id: 'kb-single-leg-deadlift', name: 'Peso muerto a una pierna con pesa rusa', family: 'Bisagra de cadera', gear: 'Pesa rusa', cam: 'three',
    pose: singleLegHinge({ implement: 'kettlebell' }), tempo: RDL_TEMPO, view: { narrow: 1.13 } },
  { id: 'kb-swing', name: 'Swing', family: 'Bisagra de cadera', gear: 'Pesa rusa', cam: 'side',
    pose: swing(), tempo: SWING_TEMPO },
  { id: 'kb-swing-una-mano', name: 'Swing a una mano', family: 'Bisagra de cadera', gear: 'Pesa rusa', cam: 'three',
    pose: swing({ one: true }), tempo: SWING_TEMPO },
  // ── Empuje vertical ──
  { id: 'ohp', name: 'Press militar', family: 'Empuje vertical', gear: 'Barra', cam: 'side',
    pose: overheadPress(), tempo: PRESS_TEMPO, view: { y: 1.1, dist: 1.1 } },
  { id: 'kb-thruster', name: 'Thruster con una pesa rusa', family: 'Empuje vertical', gear: 'Pesa rusa', cam: 'three',
    pose: kbThruster(), tempo: THRUSTER_TEMPO, start: 0, view: { y: 1.05, dist: 1.08 } },
  { id: 'kb-press', name: 'Press con una pesa rusa', family: 'Empuje vertical', gear: 'Pesa rusa', cam: 'three',
    pose: kbThruster({ strict: true, stance: { foot: 0.14, toeOut: 10 } }), tempo: PRESS_TEMPO, view: { y: 1.05, dist: 1.08 } },
  // ── Tirón horizontal ──
  { id: 'remo-barra', name: 'Remo con barra', family: 'Tirón horizontal', gear: 'Barra', cam: 'side',
    pose: row(), tempo: ROW_TEMPO },
  { id: 'kb-remo', name: 'Remo a una mano con pesa rusa', family: 'Tirón horizontal', gear: 'Pesa rusa', cam: 'three',
    pose: kbRow(), tempo: ROW_TEMPO },
  { id: 'remo-invertido', name: 'Remo invertido', family: 'Tirón horizontal', gear: 'Barra fija baja', cam: 'three',
    pose: invertedRow(), tempo: ROW_TEMPO, view: { y: 0.6, narrow: 1.09 } },
  // ── Brazos y hombros ──
  { id: 'curl-barra', name: 'Curl con barra', family: 'Brazos y hombros', gear: 'Barra', cam: 'side',
    pose: barbellCurl({ grip: 'supine' }), tempo: CURL_TEMPO },
  { id: 'curl-invertido', name: 'Curl invertido', family: 'Brazos y hombros', gear: 'Barra', cam: 'side',
    pose: barbellCurl({ grip: 'prone' }), tempo: CURL_TEMPO },
  { id: 'encogimiento', name: 'Encogimientos', family: 'Brazos y hombros', gear: 'Barra', cam: 'front',
    pose: shrug(), tempo: SHRUG_TEMPO },
  // ── Tirón vertical ──
  { id: 'dominada', name: 'Dominada', family: 'Tirón vertical', gear: 'Barra fija', cam: 'three',
    pose: pullup(), tempo: PULLUP_TEMPO, view: { y: 1.25, dist: 1.2 } },
  { id: 'dominada-supina', name: 'Dominada supina', family: 'Tirón vertical', gear: 'Barra fija', cam: 'three',
    pose: pullup({ grip: 'supine' }), tempo: PULLUP_TEMPO, view: { y: 1.25, dist: 1.2 } },
  { id: 'dominada-negativa', name: 'Dominada negativa', family: 'Tirón vertical', gear: 'Barra fija', cam: 'three',
    pose: pullup(), tempo: NEGATIVE_TEMPO, view: { y: 1.25, dist: 1.2 } },
  { id: 'colgado', name: 'Colgado de la barra', family: 'Tirón vertical', gear: 'Barra fija', cam: 'three',
    pose: hold(pullup()), tempo: HOLD_TEMPO, view: { y: 1.25, dist: 1.2 } },
  // ── Empuje horizontal ──
  { id: 'press-banca', name: 'Press de banca', family: 'Empuje horizontal', gear: 'Barra y banco', cam: 'three',
    pose: benchPress(), tempo: BENCH_TEMPO, view: { y: 0.6, narrow: 1.18 } },
  { id: 'flexiones', name: 'Flexiones', family: 'Empuje horizontal', gear: 'Sin material', cam: 'side',
    pose: pushup(), tempo: PUSHUP_TEMPO, view: { y: 0.4, narrow: 1.12 } },
  { id: 'flexiones-rodillas', name: 'Flexiones con rodillas', family: 'Empuje horizontal', gear: 'Sin material', cam: 'side',
    pose: pushup({ knees: true, bottom: 0.25 }), tempo: PUSHUP_TEMPO, view: { y: 0.4, narrow: 1.3 } },
  { id: 'flexiones-inclinadas', name: 'Flexiones inclinadas', family: 'Empuje horizontal', gear: 'Banco', cam: 'side',
    pose: pushup({ incline: 0.44, bottom: 0.24, hands: { x: 0.1 } }), tempo: PUSHUP_TEMPO, view: { y: 0.55, narrow: 1.2 } },
  { id: 'flexiones-diamante', name: 'Flexiones diamante', family: 'Empuje horizontal', gear: 'Sin material', cam: 'three',
    pose: pushup({ hands: { z: 0.05, x: 0.04 }, fingersOut: -0.8, elbow: 0.15, top: 0.5 }), tempo: PUSHUP_TEMPO, view: { y: 0.4 } },
  { id: 'fondos', name: 'Fondos en paralelas', family: 'Empuje horizontal', gear: 'Paralelas', cam: 'three',
    pose: dip(), tempo: DIP_TEMPO, view: { y: 1.05, dist: 1.1 } },
  // ── Core ──
  { id: 'plancha', name: 'Plancha', family: 'Core', gear: 'Sin material', cam: 'side',
    pose: plank(), tempo: HOLD_TEMPO, view: { y: 0.35, narrow: 1.28 } },
  { id: 'sit-up', name: 'Sit-up', family: 'Core', gear: 'Sin material', cam: 'side',
    pose: situp(), tempo: CRUNCH_TEMPO, view: { y: 0.4, narrow: 1.23 } },
  { id: 'crunch', name: 'Crunch', family: 'Core', gear: 'Sin material', cam: 'side',
    pose: crunch(), tempo: CRUNCH_TEMPO, view: { y: 0.35 } },
  { id: 'elevacion-piernas', name: 'Elevación de piernas', family: 'Core', gear: 'Sin material', cam: 'side',
    pose: legRaise(), tempo: CRUNCH_TEMPO, view: { y: 0.45, narrow: 1.43 } },
  { id: 'elevacion-piernas-barra', name: 'Elevación de piernas en barra', family: 'Core', gear: 'Barra fija', cam: 'side',
    pose: pullup({ legRaise: 92 }), tempo: CRUNCH_TEMPO, view: { y: 1.25, dist: 1.2, narrow: 1.43 } },
  // ── Cuerpo entero ──
  { id: 'burpee', name: 'Burpee', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    pose: burpee(), tempo: BURPEE_TEMPO, view: { y: 1.12, dist: 1.35 } },
  { id: 'burpee-sin-salto', name: 'Burpee sin salto', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    pose: burpee({ jump: false }), tempo: BURPEE_STEP_TEMPO, view: { narrow: 1.17 } },
  { id: 'standup', name: 'Standup', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    pose: standup(), tempo: STANDUP_TEMPO, view: { narrow: 1.35 } },
  { id: 'escaladores', name: 'Escaladores', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    pose: climber(), tempo: cyclic('Izquierda', 'Derecha', 0.5), view: { y: 0.4, narrow: 1.13 } },
  { id: 'jumping-jacks', name: 'Jumping jacks', family: 'Cuerpo entero', gear: 'Sin material', cam: 'front',
    pose: jack(), tempo: cyclic('Abre', 'Cierra', 0.55), view: { y: 1, dist: 1.08, narrow: 1.13 } },
  { id: 'salto', name: 'Salto vertical', family: 'Cuerpo entero', gear: 'Sin material', cam: 'side',
    pose: jump(), tempo: JUMP_TEMPO, view: { y: 1.12, dist: 1.3 } },
  { id: 'sentadilla-salto', name: 'Sentadilla con salto', family: 'Cuerpo entero', gear: 'Sin material', cam: 'three',
    pose: jump({ deep: true }), tempo: JUMP_TEMPO, view: { y: 1, dist: 1.1 } },
];

export const byId = id => EXERCISES.find(e => e.id === id);
