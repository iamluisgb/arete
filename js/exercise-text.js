// Un ejercicio del plan en una línea de texto, sea cual sea su modo. La usan `get_program_detail`
// (Quirón y el MCP) y los resúmenes de propuestas (js/plan-edit.js). Antes solo se sabían escribir
// series × repeticiones, y un workout por rondas salía como «Nemesis ?×?».
//
// Módulo puro: lo importa también el Worker del MCP.

const RUN = new Set(['run-steady', 'run-intervals']);

const cantidad = e => (e?.duration ? String(e.duration) : e?.reps != null && e.reps !== '' ? `${e.reps}${e.perSide ? ' por lado' : ''}` : '');
const paso = e => (typeof e === 'string' ? e : e?.isRest ? `descanso ${cantidad(e)}` : [e?.name, cantidad(e)].filter(Boolean).join(' '));
const pasos = exs => (exs || []).map(paso).join(', ');
const nRondas = n => `${n} ${n === 1 ? 'ronda' : 'rondas'}`;

/** Las rondas de un workout sin repetir lo que no cambia: «Crunches 50-40-30-20-10». */
export function roundsText(rounds) {
  const lista = Array.isArray(rounds) ? rounds : [];
  const n = lista.length;
  if (!n) return 'sin rondas';
  const textos = lista.map(r => pasos(r?.exercises));
  if (textos.every(t => t === textos[0])) return `${nRondas(n)}${n > 1 ? ' iguales' : ''}: ${textos[0]}`;

  // Mismos ejercicios en todas y el descanso, si lo hay, solo al final: en columnas.
  const trabajo = lista.map(r => (r.exercises || []).filter(e => !e.isRest));
  const nombres = trabajo[0].map(e => e.name);
  const mismos = new Set(nombres).size === nombres.length
    && trabajo.every(t => t.length === nombres.length && t.every((e, i) => e.name === nombres[i]))
    && lista.every(r => (r.exercises || []).slice(0, -1).every(e => !e.isRest));
  if (mismos) {
    const cols = nombres.map((nom, i) => `${nom} ${trabajo.map(t => cantidad(t[i]) || '?').join('-')}`);
    const descansos = lista.map(r => { const u = r.exercises?.at(-1); return u?.isRest ? cantidad(u) : '0s'; });
    // Tras la última ronda no se descansa: ese hueco no dice nada.
    if (descansos.at(-1) === '0s') descansos.pop();
    if (descansos.some(d => d !== '0s')) cols.push(`descanso al acabar cada ronda ${descansos.join('-')}`);
    return `${nRondas(n)}: ${cols.join(', ')}`;
  }

  // Rondas distintas: una a una, juntando las seguidas que son iguales.
  const L = [];
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && textos[j + 1] === textos[i]) j++;
    L.push(`${j > i ? `rondas ${i + 1}-${j + 1}` : `ronda ${i + 1}`}: ${textos[i]}`);
    i = j + 1;
  }
  return `${nRondas(n)} (${L.join('; ')})`;
}

const MODOS = {
  workout: ex => roundsText(ex.rounds),
  rounds: ex => `${ex.count > 0 ? nRondas(ex.count) : 'máximas rondas'} de ${pasos(ex.exercises) || ex.name}`,
  interval: ex => `intervalos ${ex.duration || '?'} (${ex.on || '?'} de trabajo, ${ex.off || '?'} de descanso)`,
  tabata: ex => `tabata 8×20s con 10s de descanso${ex.rounds?.length ? `: ${pasos(ex.rounds)}` : ''}`,
  amrap: ex => `AMRAP ${ex.duration || '?'}${ex.exercises?.length ? `: ${pasos(ex.exercises)}` : ''}`,
  emom: ex => `EMOM ${ex.duration || '?'}${ex.exercises?.length ? `: ${pasos(ex.exercises)}` : ''}`,
  ladder: ex => `escalera ${ex.duration || '?'}: ${pasos(ex.exercises)}`,
  pyramid: ex => `pirámide ${ex.duration || '?'}${ex.step ? ` de ${ex.step} en ${ex.step}` : ''}: ${pasos(ex.exercises)}`,
  superset: ex => `${ex.sets || ex.rounds || 3}× superserie: ${pasos(ex.exercises)}`,
  hiit: ex => `${nRondas(ex.rounds || 1)} de ${pasos(ex.exercises)}`,
  density: ex => `densidad ${ex.blockDuration || ''}: ${pasos(ex.exercises)}`,
};

/** Un ejercicio o un tramo de carrera en una línea («Sentadilla 3×5 · 100 kg», «Series 10×400m Z5»). */
export function exerciseText(ex) {
  if (!ex) return '';
  if (RUN.has(ex.mode)) {
    const vol = ex.mode === 'run-intervals'
      ? `${ex.reps || '?'}×${ex.distance || ex.duration || '?'}${ex.recovery ? ` (rec. ${ex.recovery})` : ''}`
      : (ex.duration || ex.distance || '');
    return [ex.name, vol, ex.zone, ex.pace].filter(Boolean).join(' ');
  }
  const extra = [ex.kg != null && ex.kg !== '' ? `${ex.kg} kg` : ''];
  // Un HIIT o una densidad sin ejercicios dentro («HIIT (rotar 1-4)») no tiene más que contar.
  const modo = ex.mode && ex.mode !== 'sets' ? ex.mode : (ex.exercises?.length && ex.type);
  if (Object.hasOwn(MODOS, modo || '')) {
    if (ex.rest && parseInt(ex.rest) > 0) extra.push(`descanso ${ex.rest} entre rondas`);
    if (ex.desc) extra.push(ex.desc);
    return [`${ex.name}: ${MODOS[modo](ex)}`, ...extra.filter(Boolean)].join(' · ');
  }
  const vol = ex.sets != null || ex.reps != null ? `${ex.sets ?? 1}×${ex.reps ?? '?'}` : '';
  if (ex.rest) extra.push(`desc. ${ex.rest}`);
  if (ex.phases?.length) extra.push(ex.phases.map(paso).join(' + '));
  return [[ex.name, vol].filter(Boolean).join(' '), ...extra.filter(Boolean)].join(' · ');
}
