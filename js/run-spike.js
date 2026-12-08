// Tirada pico: la salida que más se aleja de la más larga del último mes.
//
// Frandsen et al. 2025 (5.200 corredores, https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110):
// lo que se asocia a lesión es que UNA sesión pase en más de un 10 % de la más larga de los
// 30 días anteriores (+64 % de riesgo entre el 10 y el 30 %, más del doble por encima del
// 100 %); el cambio de volumen SEMANAL no salió asociado. Por eso se mira la sesión, no la
// semana.
//
// Los programas de Areté escriben casi todo en duración ('1h', '20min'), así que la
// comparación es en minutos de carrera, contra la carrera registrada más larga en duración.
// Si TODA la sesión está en distancia, se compara en km.
//
// Módulo puro: sin DOM ni almacenamiento. Lo usa «Hoy» (js/ui/dashboard.js) y el contexto
// de Quirón.

export const SPIKE = {
  margen: 0.10,     // más de un 10 % sobre la más larga ya es un salto (Frandsen 2025)
  dias: 30,         // la ventana de referencia del estudio
  minimoMin: 30,    // una salida de menos de media hora no merece aviso
  minimoKm: 5,
};

const CALMA = /calentamiento|calma|enfriamiento|warm|cool/i;
const DIA = 86400000;

function minutos(str) {
  const m = String(str || '').trim().match(/^(\d+)h(\d+)?$|^(\d+)\s*min$/i);
  if (!m) return null;
  return m[3] != null ? +m[3] : +m[1] * 60 + (+m[2] || 0);
}
function km(str) {
  const m = String(str || '').trim().match(/^([\d.,]+)\s*(km|m)$/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  return m[2].toLowerCase() === 'km' ? n : n / 1000;
}
function ritmoMin(str) {
  const m = String(str || '').match(/(\d+):(\d{2})/);
  return m ? +m[1] + +m[2] / 60 : null;
}

/**
 * Volumen planificado de una sesión: `{ min, km }`. `km` solo si todos los segmentos
 * tienen distancia; `min` suma lo que se puede saber (series con ritmo incluidas).
 * Lo que no se puede estimar se deja fuera: subestimar evita avisos falsos.
 */
export function plannedVolume(segs) {
  let min = 0, kmTotal = 0, todoKm = true;
  for (const s of segs || []) {
    const reps = s.mode === 'run-intervals' ? Math.max(1, +s.reps || 1) : 1;
    const d = km(s.distance);
    const t = minutos(s.duration);
    if (d != null) kmTotal += d * reps; else todoKm = false;
    if (t != null) min += t * reps;
    else if (d != null && ritmoMin(s.pace)) min += d * ritmoMin(s.pace) * reps;
  }
  return { min: Math.round(min), km: todoKm && kmTotal > 0 ? Math.round(kmTotal * 10) / 10 : null };
}

/** La carrera más larga de los `dias` anteriores a `ref` (sin contar `ref`): `{ min, km }`. */
export function longestRecent(db, ref = new Date(), dias = SPIKE.dias) {
  const fin = new Date(ref);
  fin.setHours(0, 0, 0, 0);
  const desde = fin.getTime() - dias * DIA;
  let min = 0, kmMax = 0;
  for (const r of db?.runningLogs || []) {
    const t = new Date(String(r.date).slice(0, 10) + 'T12:00:00').getTime();
    if (!(t >= desde && t < fin.getTime())) continue;
    min = Math.max(min, (Number(r.duration) || 0) / 60);
    kmMax = Math.max(kmMax, Number(r.distance) || 0);
  }
  return { min: Math.round(min), km: Math.round(kmMax * 10) / 10 };
}

/**
 * ¿Esta sesión es un salto? null si no, o si no hay con qué comparar (sin carreras en el
 * último mes no hay referencia, y avisar de todo sería ruido).
 * @returns {null | { unidad: 'min'|'km', plan, maxima, pct, tope }}
 *   `tope`: el volumen que se queda en el +10 %, redondeado (5 min o 0,5 km) hacia abajo.
 */
export function runSpike(db, segs, ref = new Date()) {
  const plan = plannedVolume(segs);
  const max = longestRecent(db, ref);
  const usarKm = plan.km != null && max.km > 0;
  const p = usarKm ? plan.km : plan.min;
  const m = usarKm ? max.km : max.min;
  if (!m || !p) return null;
  if (p < (usarKm ? SPIKE.minimoKm : SPIKE.minimoMin)) return null;
  if (p <= m * (1 + SPIKE.margen)) return null;
  const crudo = m * (1 + SPIKE.margen);
  const tope = usarKm ? Math.floor(crudo * 2) / 2 : Math.floor(crudo / 5) * 5;
  return { unidad: usarKm ? 'km' : 'min', plan: p, maxima: m, pct: Math.round((p / m - 1) * 100), tope };
}

/**
 * La sesión recortada para quedarse en `tope` (en la unidad de `runSpike`). Se recorta
 * primero el bloque continuo más largo (la tirada en sí); calentamiento, calma y series no
 * se tocan. Devuelve una copia.
 */
export function capRunSegments(segs, { unidad, tope }) {
  const out = (segs || []).map(s => ({ ...s }));
  const actual = unidad === 'km' ? plannedVolume(out).km : plannedVolume(out).min;
  let sobra = (actual || 0) - tope;
  if (sobra <= 0) return out;
  const candidatos = out
    .map((s, i) => ({ s, i, v: unidad === 'km' ? km(s.distance) : minutos(s.duration) }))
    .filter(c => c.s.mode === 'run-steady' && !CALMA.test(c.s.name || '') && c.v)
    .sort((a, b) => b.v - a.v);
  for (const c of candidatos) {
    if (sobra <= 0) break;
    const nuevo = Math.max(unidad === 'km' ? 1 : 5, c.v - sobra);
    sobra -= c.v - nuevo;
    if (unidad === 'km') out[c.i].distance = `${Math.round(nuevo * 10) / 10}km`;
    else out[c.i].duration = fmtMin(Math.round(nuevo));
  }
  return out;
}

const fmtMin = m => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${m}min`);

/** '1 h 50 min', '45 min', '15,5 km'. */
export function fmtVolumen(v, unidad) {
  if (unidad === 'km') return `${String(v).replace('.', ',')} km`;
  return v >= 60 ? `${Math.floor(v / 60)} h${v % 60 ? ` ${v % 60} min` : ''}` : `${v} min`;
}
