// Qué ejercicios tienen animación 3D y con qué nombres aparecen en los planes.
// Ligero a propósito: la pantalla de la serie lo consulta siempre, y Three.js
// y el modelo solo se cargan al abrir la animación (sheet.js).
//
// Los nombres son exactos y explícitos, los mismos que usan las ilustraciones
// (js/exercise-media.js). No se resuelve por la ontología: allí «Squat» es la
// sentadilla con barra, pero en el plan de Efecto Kettlebell es la de pesa
// rusa, y enseñar el ejercicio equivocado es peor que no enseñar ninguno.

import { mediaKey } from '../exercise-ontology.js';

export const ANIM3D_NAMES = {
  'squat': ['Sentadilla', 'Sentadillas'],
  'front-squat': ['Sentadilla Frontal'],
  'kb-sentadilla': ['Squat'],
  'rack-squat': ['Squat Rack (KB)', 'Squat en Rack'],
  'sentadilla-basica': ['Sentadilla básica'],
  'pistol-squat': ['Pistol squat', 'Sentadilla pistol'],
  'elevacion-talones': ['Elevación Talones'],
  'deadlift': ['Peso Muerto'],
  'romanian-deadlift': ['PM Rumano', 'Peso Muerto Rumano'],
  'kb-deadlift': ['Deadlift'],
  'kb-deadlift-sumo': ['Deadlift Sumo'],
  'kb-deadlift-maleta': ['Deadlift Maleta'],
  'pm-unilateral': ['PM Unilateral'],
  'kb-single-leg-deadlift': ['Deadlift con 1 Pierna'],
  'ohp': ['Press Militar'],
  'kb-thruster': ['Thruster (KB)', 'Thrusters (KB)'],
  'remo-barra': ['Remo con Barra'],
  'curl-barra': ['Curl con Barra'],
  'curl-invertido': ['Curl Invertido'],
  'encogimiento': ['Encogimientos'],
  // «Zancadas caminando» avanza en cada paso: no es la misma animación, sin mapear.
  'zancada': ['Zancadas'],
  // En COM-1 «Desplantes» va entre remos y cleans, sin soltar la barra.
  'zancada-barra': ['Desplantes con Barra', 'Desplantes'],
  'kb-zancada': ['Desplante'],
  'bulgara': ['Sentadilla búlgara', 'Sentadilla Búlgara'],
  'kb-swing': ['Swing', 'Swing (KB)', 'Swings (KB)'],
  'kb-swing-una-mano': ['Swing 1 Mano'],
  // «Press» es el de pesa rusa por encima de la cabeza (kb-press en la ontología), no el de suelo.
  'kb-press': ['Press'],
  'kb-remo': ['Row'],
  'remo-invertido': ['Remo Invertido', 'Remo invertido'],
  'colgado': ['Hang hold'],
  'sit-up': ['Sit-ups'],
  'crunch': ['Crunches'],
  'elevacion-piernas': ['Elevación de piernas'],
  'elevacion-piernas-barra': ['Elev. Piernas a Barra'],
  'burpee': ['Burpees', 'Burpee completo', 'Burpee con flexión', 'Burpee (técnica)'],
  'burpee-sin-salto': ['Burpee sin salto'],
  'standup': ['Standups'],
  'escaladores': ['Escaladores', 'Mountain Climbers'],
  'jumping-jacks': ['Jumping Jacks'],
  'salto': ['Saltos'],
  'sentadilla-salto': ['Sentadillas con salto', 'Sentadilla con salto', 'Squat con Salto'],
  // Con barra, como en la ontología. En Efecto Kettlebell son de pesa rusa: ver POR_PLAN.
  'clean': ['Clean', 'Cleans'],
  'push-press': ['Push Press'],
  'rollout': ['Roll-out', 'Roll-out con Barra'],
  'press-jabalina': ['Press Jabalina'],
  'kb-clean-push-press': ['Clean & Push Press'],
  'kb-clean-colgado': [],
  'kb-push-press': [],
  'kb-clean': ['Dead Clean'],
  'kb-snatch': ['Snatch', 'Snatch (KB)', 'Snatches (KB)'],
  'kb-dead-snatch': ['Dead Snatch'],
  'kb-high-pull': ['High Pull', 'High Pull (KB)'],
  'kb-clean-press': ['Clean & Press', 'Clean & Press (KB)'],
  'windmill': ['Windmill'],
  'turco': ['Levantamiento Turco'],
  'renegade-row': ['Renegade Row'],
  'plancha-lateral': ['Plancha Lateral'],
  'kb-zancada-lateral': ['Desplante Lateral'],
  'kb-press-suelo': ['Press en el Suelo'],
  'flexion-palmada': ['Flexiones con palmada', 'Flexiones con Palmada', 'Flexión con Palmada'],
  'zancada-salto': ['Desplante con Salto'],
  'press-banca': ['Press Banca', 'Press de Banca'],
  'dominada': ['Dominadas', 'Dominada', 'Dominada Prono', 'Dominada pronas', 'Dominadas pronas'],
  'dominada-supina': ['Dominada Supino', 'Dominada supinas'],
  'dominada-negativa': ['Dominada negativa'],
  // «Fondos» a secas sale en un circuito con burpees y pesa rusa: puede ser en
  // banco o en paralelas. Solo se mapea el que lo dice.
  'fondos': ['Fondos Paralelas'],
  'flexiones': ['Flexiones', 'Flexiones estándar'],
  'flexiones-rodillas': ['Flexiones rodillas'],
  'flexiones-inclinadas': ['Flexiones inclinadas'],
  'flexiones-diamante': ['Flexiones diamante'],
  'plancha': ['Plancha', 'Plancha Abdominal'],
  'flexiones-manos': ['Flexiones de manos'],
  'carrera': ['Carrera'],
  'sprint': ['Sprint', 'Sprints'],
  'burpee-rana': ['Burpees con salto de rana'],
};

const INDEX = new Map();
for (const [id, names] of Object.entries(ANIM3D_NAMES)) for (const n of names) INDEX.set(mediaKey(n), id);

/**
 * El mismo nombre, otro ejercicio según el plan: «Clean» es con barra en Areté
 * y con pesa rusa en Efecto Kettlebell. Clave: el plan de fábrica (o del que
 * se bifurcó). `setActiveProgram` (js/programs.js) dice cuál es el activo.
 */
export const POR_PLAN = {
  kettlebell: { 'Clean': 'kb-clean-colgado', 'Push Press': 'kb-push-press' },
};
const PLAN_INDEX = Object.fromEntries(Object.entries(POR_PLAN).map(([plan, names]) =>
  [plan, new Map(Object.entries(names).map(([n, id]) => [mediaKey(n), id]))]));
let plan = null;
/** Plan con el que se resuelven los nombres que cambian de ejercicio. */
export function setAnim3dPlan(id) { plan = id || null; }

/** Id de la animación 3D de un ejercicio en el plan activo, o null si no tiene. */
export function anim3dId(name) {
  const key = mediaKey(name || '');
  return PLAN_INDEX[plan]?.get(key) || INDEX.get(key) || null;
}
