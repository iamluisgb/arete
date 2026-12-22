// Récords de un workout por tiempo («5R · 18:32», «18:32»). Un solo cálculo para la insignia de la
// ficha (js/ui/training.js) y el panel Récords personales (js/ui/settings.js): si cada pantalla
// tuviera el suyo, podrían enseñar dos récords distintos del mismo workout.
//
// Módulo puro: no lee programas ni toca la db.

import { otherVersionFilter, isFactoryWorkout } from './workout-versions.js';

/** «5R · 18:32», «18:32» o «1:02:33» → { rounds, secs }. null si no es el resultado de un workout. */
export function parseTimeResult(str) {
  const s = String(str ?? '');
  // «3:20 (R3/8)» es un EMOM o un tabata cortado a medias: ese tiempo no compite con nada.
  if (/\(R\d+\/\d+\)/i.test(s)) return null;
  const m = s.match(/(?:(\d+)\s*R\b\D*?)?(\d+):(\d{2})(?::(\d{2}))?/i);
  if (!m) return null;
  const secs = m[4] ? +m[2] * 3600 + +m[3] * 60 + +m[4] : +m[2] * 60 + +m[3];
  return { rounds: +m[1] || 0, secs };
}

/** ¿`a` es mejor que `b`? Más rondas primero; con las mismas, menos tiempo. */
export function isBetterTime(a, b) {
  return a.rounds !== b.rounds ? a.rounds > b.rounds : a.secs < b.secs;
}

/**
 * Mejor tiempo de `name` en `workouts`, o null si no hay ninguno. No cuentan los hechos con otra
 * versión del workout. `def` es el workout tal como se va a hacer, si se conoce.
 * @returns {{ best: {rounds:number, secs:number}, bestStr: string, date: string, count: number }|null}
 */
export function bestTimeResult(db, name, { workouts = db.workouts, def, isOther = otherVersionFilter(db, def ? [def] : []) } = {}) {
  let out = null, count = 0;
  for (const w of workouts || []) {
    for (const e of w.exercises || []) {
      if (e.name !== name) continue;
      const bestStr = e.sets?.[0]?.reps;
      const t = parseTimeResult(bestStr);
      if (!t || isOther(w, e)) continue;
      count++;
      if (!out || isBetterTime(t, out.best)) out = { best: t, bestStr, date: w.date };
    }
  }
  return out && { ...out, count };
}

/**
 * ¿El resultado `ex` es un workout contra el reloj, donde menos tiempo es mejor? Un aguante
 * («Plancha 1:30») se escribe igual y es justo lo contrario: ante la duda, no. `def` es el
 * ejercicio en el plan o en la sesión con la que se guardó, si se conoce.
 */
export function isTimeTrial(ex, def) {
  const t = parseTimeResult(ex?.sets?.[0]?.reps);
  if (!t || ex.sets.length !== 1 || parseFloat(ex.sets[0].kg) > 0) return false;
  return t.rounds > 0 || ex.type === 'hiit' || def?.type === 'hiit' || def?.mode === 'workout'
    || Boolean(ex.variant) || isFactoryWorkout(ex.name);
}
