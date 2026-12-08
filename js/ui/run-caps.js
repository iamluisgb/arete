// Los segmentos que de verdad se corren en una sesión del plan: los del programa, con la
// descarga compartida (js/plan.js) y, si el atleta aceptó recortar una tirada pico, con el
// recorte (js/run-spike.js).
//
// El recorte es una decisión de ESTE dispositivo sobre UNA sesión de UNA semana del plan, así
// que vive en localStorage (`areteRunCaps`) y no en la db: no hay nada que fusionar ni que
// arrastrar a la semana siguiente. Se olvida solo al pasar de semana.

import { isRunDeloadWeek, deloadRunSegments } from '../plan.js';
import { getRunningPhases } from '../programs.js';
import { capRunSegments } from '../run-spike.js';

const KEY = 'areteRunCaps';
const keyOf = (db, week, name) => `${db.runningProgram}|${week}|${name}`;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
function save(caps) {
  try { localStorage.setItem(KEY, JSON.stringify(caps)); } catch { /* sin almacenamiento: no se recorta */ }
}

/** El recorte aceptado para esta sesión, o null. */
export function runCap(db, week, name) {
  return load()[keyOf(db, week, name)] || null;
}

/** Acepta (o quita, con `cap` null) el recorte de una sesión; `{ mantener: true }` es «la
 *  dejo como está» y calla el aviso. Borra los de otras semanas. */
export function setRunCap(db, week, name, cap) {
  const caps = Object.fromEntries(Object.entries(load()).filter(([k]) => k.startsWith(`${db.runningProgram}|${week}|`)));
  if (cap) caps[keyOf(db, week, name)] = cap.mantener ? { mantener: true } : { unidad: cap.unidad, tope: cap.tope };
  else delete caps[keyOf(db, week, name)];
  save(caps);
}

/** Segmentos de una sesión del plan tal como se van a correr. `{ cap: false }`: sin el
 *  recorte (para saber si la sesión original es un salto). */
export function planRunSegments(db, week, name, { cap: conRecorte = true } = {}) {
  const segs = getRunningPhases(db.runningProgram)?.[week]?.sessions?.[name];
  if (!segs) return null;
  const activa = String(week) === String(db.runningWeek || 1);
  let out = activa && isRunDeloadWeek(db) ? deloadRunSegments(segs) : segs;
  const cap = activa && conRecorte ? runCap(db, week, name) : null;
  if (cap && !cap.mantener) out = capRunSegments(out, cap);
  return out;
}
