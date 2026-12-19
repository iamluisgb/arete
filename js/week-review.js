// Cómo fue la semana y cómo va la carga (propuesta de plan híbrido del 8-dic, tanda 3).
//
// - Cumplimiento con tolerancia, no binario (las bandas de TrainingPeaks): una carrera está
//   hecha si se queda a ±20 % de lo planificado; por debajo es parcial. Una sesión de fuerza
//   es parcial si faltan ejercicios con alguna serie escrita. Alargar un rodaje no lo cambia
//   de sesión: se dice, nada más.
// - La carga en DOS carriles con dos unidades (minutos de carrera, series de fuerza): el
//   pulso no sabe cuánto pesan las pesas (Whoop lo admite), y sumar las dos en una cifra es
//   inventarse una equivalencia.
// - Volver de un parón: cuántos días sin entrenar, para ofrecer repetir la semana anterior.
//
// Módulo puro: sin DOM.

import { getProgramById, currentSessionOf, getRunningPhases } from './programs.js';
import { getScheduleConfig } from './schedule-config.js';
import { plannedVolume } from './run-spike.js';

export const REVIEW = { tolerancia: 0.20, paronDias: 14 };

const DIA = 86400000;
const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Lunes (ISO local) de la semana de `ref`. */
export function mondayOf(ref = new Date()) {
  const d = new Date(ref);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoLocal(d);
}
const sumaDias = (iso, n) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return isoLocal(d);
};

const serieHecha = s => [s?.kg, s?.reps].some(v => String(v ?? '').trim() !== '');
const seriesDe = w => (w.exercises || []).reduce((n, ex) => n + (ex.sets || []).filter(serieHecha).length, 0);

/** Revisión de una sesión de fuerza contra su prescripción. */
function revisarFuerza(db, w) {
  const { phase, session } = currentSessionOf(w);
  const presc = getProgramById(w.program || db.program || 'arete')?.[String(phase ?? db.phase)]?.sessions?.[session];
  const hechos = (w.exercises || []).filter(ex => (ex.sets || []).some(serieHecha)).length;
  const total = Array.isArray(presc) && presc.length ? presc.length : (w.exercises || []).length;
  const completa = hechos >= total;
  return { estado: completa ? 'hecha' : 'parcial', detalle: completa ? '' : `${hechos} de ${total} ejercicios` };
}

const ritmoSeg = (str) => {
  const m = String(str || '').match(/(\d+):(\d{2})/);
  return m ? +m[1] * 60 + +m[2] : null;
};
const fmtRitmo = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/**
 * Una sesión de series se juzga por series hechas y ritmo, no por volumen: diez
 * 400 a ritmo con la recuperación andando duran menos de lo «planificado» y
 * están hechas. Hace falta que la carrera traiga sus vueltas (Areté Run); un GPX
 * no las trae y se juzga por volumen como cualquier carrera.
 */
function revisarSeries(segs, laps) {
  const series = segs.filter(s => s?.mode === 'run-intervals');
  const plan = series.reduce((n, s) => n + (Number(s.reps) || 1), 0);
  const hechas = laps.filter(l => l.kind === 'work');
  const n = hechas.length;
  const metros = hechas.reduce((a, l) => a + (l.manual && l.planned ? l.planned : (l.distance || 0)), 0);
  const tiempo = hechas.reduce((a, l) => a + (l.time || 0), 0);
  const ritmo = metros > 0 ? tiempo / (metros / 1000) : null;
  const objetivo = series.map(s => ritmoSeg(s.pace)).find(Boolean) || null;
  const partes = [`${n} de ${plan} series`];
  if (ritmo) partes.push(`a ${fmtRitmo(ritmo)} de media${objetivo ? ` (objetivo ${fmtRitmo(objetivo)})` : ''}`);
  return { estado: n >= plan ? 'hecha' : 'parcial', detalle: partes.join(', ') };
}

/** Revisión de una carrera contra la sesión del plan que tiene asignada. */
export function judgeRun(db, l) {
  const segs = l.session ? getRunningPhases(l.program || db.runningProgram || '')?.[l.week || db.runningWeek || 1]?.sessions?.[l.session] : null;
  if (segs && Array.isArray(l.laps) && l.laps.some(x => x.kind === 'work') && segs.some(s => s?.mode === 'run-intervals')) {
    return revisarSeries(segs, l.laps);
  }
  const plan = segs ? plannedVolume(segs).min : 0;
  const real = Math.round((Number(l.duration) || 0) / 60);
  if (!plan || !real) return { estado: 'hecha', detalle: l.session ? '' : 'sin sesión del plan asignada' };
  const pct = Math.round((real / plan - 1) * 100);
  if (pct < -REVIEW.tolerancia * 100) return { estado: 'parcial', detalle: `${real} de ${plan} min (${pct} %)` };
  if (pct > REVIEW.tolerancia * 100) return { estado: 'hecha', detalle: `${real} min, +${pct} %: alargarla no la convierte en otra sesión` };
  return { estado: 'hecha', detalle: pct ? `${real} min (${pct > 0 ? '+' : ''}${pct} %), dentro de margen` : '' };
}
const revisarCarrera = judgeRun;

/**
 * La semana natural anterior a la de `ref`: lo que se hizo con su estado y cuántas de las
 * sesiones previstas (días ancla de los dos planes) quedaron sin hacer.
 * @returns {{ desde, hasta, items: Array<{date, plan, nombre, estado, detalle}>, previstas, sinHacer } | null}
 */
export function lastWeekReview(db, ref = new Date()) {
  const desde = sumaDias(mondayOf(ref), -7);
  const hasta = sumaDias(desde, 6);
  const enSemana = x => { const f = String(x.date).slice(0, 10); return f >= desde && f <= hasta; };
  const items = [
    ...(db?.workouts || []).filter(enSemana).map(w => ({ date: String(w.date).slice(0, 10), plan: 'fuerza', nombre: w.session || 'Entreno', ...revisarFuerza(db, w) })),
    ...(db?.runningLogs || []).filter(enSemana).map(l => ({ date: String(l.date).slice(0, 10), plan: 'carrera', nombre: l.session || 'Carrera', ...revisarCarrera(db, l) })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const cfg = getScheduleConfig(db);
  const previstas = (db?.program ? cfg.arete.anchors.length : 0) + (db?.runningProgram ? cfg.running.anchors.length : 0);
  if (!items.length && !previstas) return null;
  return { desde, hasta, items, previstas, sinHacer: Math.max(0, previstas - items.length) };
}

/**
 * Carga por semana de las últimas `weeks`: minutos de carrera y series de fuerza escritas,
 * y si la semana fue de descarga (algún entreno o carrera con `deload`).
 */
export function weeklyLoad(db, weeks = 12, ref = new Date()) {
  const lunes = mondayOf(ref);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const desde = sumaDias(lunes, -7 * i);
    out.push({ weekStart: desde, hasta: sumaDias(desde, 6), runMin: 0, sets: 0, deload: false });
  }
  const semanaDe = f => out.find(w => f >= w.weekStart && f <= w.hasta);
  for (const w of db?.workouts || []) {
    const s = semanaDe(String(w.date).slice(0, 10));
    if (s) { s.sets += seriesDe(w); s.deload ||= !!w.deload; }
  }
  for (const l of db?.runningLogs || []) {
    const s = semanaDe(String(l.date).slice(0, 10));
    if (s) { s.runMin += (Number(l.duration) || 0) / 60; s.deload ||= !!l.deload; }
  }
  for (const s of out) s.runMin = Math.round(s.runMin);
  return out;
}

/** Días desde el último entreno o carrera (antes de hoy), o null si no hay ninguno. */
export function daysSinceTraining(db, ref = new Date()) {
  const hoy = isoLocal(new Date(ref));
  const fechas = [...(db?.workouts || []), ...(db?.runningLogs || [])]
    .map(x => String(x.date).slice(0, 10)).filter(f => f && f < hoy).sort();
  if (!fechas.length) return null;
  return Math.round((new Date(hoy + 'T12:00:00') - new Date(fechas[fechas.length - 1] + 'T12:00:00')) / DIA);
}

/**
 * ¿Vuelve de un parón con plan de carrera a medias? Ofrece repetir la semana anterior
 * (la recomendación) o seguir. `null` si no aplica. La fuerza ya empieza bloque nuevo sola
 * pasados BREAK_DAYS (js/plan.js).
 */
export function comeback(db, ref = new Date()) {
  const dias = daysSinceTraining(db, ref);
  if (dias == null || dias < REVIEW.paronDias) return null;
  const semana = Number(db?.runningWeek) || 1;
  if (!db?.runningProgram || semana <= 1) return null;
  // Si ya ha entrenado hoy, ha vuelto: no se pregunta.
  const hoy = isoLocal(new Date(ref));
  if ([...(db.workouts || []), ...(db.runningLogs || [])].some(x => String(x.date).slice(0, 10) === hoy)) return null;
  const ultimo = sumaDias(hoy, -dias);
  return { dias, semanas: Math.floor(dias / 7), semana, repetir: semana - 1, ultimo };
}
