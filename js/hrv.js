// VFC por la mañana (docs/PLAN-ARETE-RUN.md · R5). Areté Run mide dos minutos con la banda
// de pecho al despertar y manda `app.html#hrv=<paquete>` con el rMSSD. Aquí se valida, se
// guarda en `db.hrvLogs` (sincronizado) y se compara con la línea base de 7 días.
//
// - Se compara ln rMSSD, no rMSSD: la distribución es asimétrica y el log la endereza (es lo
//   que hacen los estudios de entrenamiento guiado por VFC, p. ej. Plews 2013).
// - Hasta tener 7 mediciones en 10 días no hay línea base: se enseña como «Estimación».
// - Es un check-in más, no una orden: avisa, nunca cambia la sesión sola.
//
// Módulo puro: sin DOM.

export const HRV_PREFIX = '#hrv=';
export const HRV = { baseDias: 7, minMedidas: 7, ventanaDias: 10, sd: 1 };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

/** @returns {{ hrv: object } | { error: string }} */
export function validateHrv(obj) {
  if (!obj || obj.v !== 1 || obj.kind !== 'hrv') return { error: 'El enlace no trae una medición de VFC.' };
  if (!FECHA.test(String(obj.date || ''))) return { error: 'La medición no tiene fecha.' };
  const rmssd = num(obj.rmssd, 1, 400);
  if (rmssd == null) return { error: 'La medición no trae un rMSSD válido.' };
  return {
    hrv: {
      id: String(obj.id || `hrv-${obj.date}`).slice(0, 64),
      date: obj.date,
      time: typeof obj.time === 'string' ? obj.time.slice(0, 5) : '',
      rmssd,
      lnRmssd: num(obj.lnRmssd, 0, 7) ?? Math.round(Math.log(rmssd) * 100) / 100,
      hrRest: num(obj.hrRest, 25, 150),
      beats: num(obj.beats, 0, 10000),
      durationS: num(obj.durationS, 0, 3600),
      posture: typeof obj.posture === 'string' ? obj.posture.slice(0, 20) : '',
      source: 'arete-run',
    },
  };
}

const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);

/**
 * La medición de `fecha` contra la media de las anteriores en la ventana. Una por día (la
 * última del día manda).
 * @returns {{ hoy, media, sd, n, estado: 'estimacion'|'baja'|'normal'|'alta' } | null}
 */
export function hrvBaseline(logs, fecha) {
  const porDia = new Map();
  for (const l of logs || []) if (l?.date && Number.isFinite(l.lnRmssd)) porDia.set(l.date, l);
  const hoy = porDia.get(fecha);
  if (!hoy) return null;
  const previas = [...porDia.values()].filter(l => l.date < fecha && diasEntre(l.date, fecha) <= HRV.ventanaDias)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, HRV.baseDias).map(l => l.lnRmssd);
  const n = previas.length;
  if (n < HRV.minMedidas) return { hoy, media: null, sd: null, n, estado: 'estimacion' };
  const media = previas.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(previas.reduce((a, b) => a + (b - media) ** 2, 0) / (n - 1));
  const estado = hoy.lnRmssd < media - HRV.sd * sd ? 'baja' : hoy.lnRmssd > media + HRV.sd * sd ? 'alta' : 'normal';
  return { hoy, media: Math.round(media * 100) / 100, sd: Math.round(sd * 100) / 100, n, estado };
}

/** Guarda la medición; si ya había una con el mismo id, la sustituye. */
export function addHrv(db, hrv) {
  if (!Array.isArray(db.hrvLogs)) db.hrvLogs = [];
  const i = db.hrvLogs.findIndex(l => l.id === hrv.id);
  if (i >= 0) db.hrvLogs[i] = { ...db.hrvLogs[i], ...hrv };
  else db.hrvLogs.push(hrv);
  return hrvBaseline(db.hrvLogs, hrv.date);
}
