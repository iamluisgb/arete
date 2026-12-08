// Ida y vuelta entre la PWA y Areté Run, la app nativa que graba las carreras
// (docs/PLAN-ARETE-RUN.md · R0).
//
// - Ida: la PWA resuelve la sesión de hoy (tramos ya con descarga y recorte,
//   zonas del atleta) y abre https://arete.raiatech.com/correr#s=<paquete>.
// - Vuelta: Areté Run abre app.html#run=<paquete> con la carrera hecha.
//
// El paquete viaja en el FRAGMENTO, que no llega a ningún servidor, y va
// comprimido como en js/migrate-origin.js: un byte de marca (1 = gzip, 0 = JSON
// en claro) y base64url. La ruta va como polilínea codificada (lat/lon a 1e-5)
// y deltas enteros para altura y tiempo: una hora de carrera cabe con margen
// por debajo del tope de 48.000 caracteres.
//
// Módulo puro: sin DOM ni db guardada. Areté Run tiene una copia de los
// fixtures de tests/run-handoff.test.js para probar contra lo mismo.

export const SESSION_PREFIX = '#s=';
export const RUN_PREFIX = '#run=';
export const HANDOFF_V = 1;
export const MAX_CHARS = 48000;
/** Dónde vive la ida. Sin la app instalada, la página explica cómo tenerla. */
export const RUN_APP_URL = 'https://arete.raiatech.com/correr';

const LIM = { laps: 300, hr: 20000, gaps: 500, puntos: 40000, texto: 300 };

// ── Codec ──────────────────────────────────────────────────

function bytesToB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlToBytes(s) {
  const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const streamOf = (bytes) => new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } });

/** Objeto → texto para el fragmento. gzip donde exista CompressionStream. */
export async function encodePayload(obj) {
  const json = new TextEncoder().encode(JSON.stringify(obj));
  let marca = 0, cuerpo = json;
  if (typeof CompressionStream === 'function') {
    cuerpo = new Uint8Array(await new Response(streamOf(json).pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    marca = 1;
  }
  const out = new Uint8Array(cuerpo.length + 1);
  out[0] = marca;
  out.set(cuerpo, 1);
  return bytesToB64url(out);
}

/** Texto del fragmento → objeto. Lanza si no se puede leer. */
export async function decodePayload(raw) {
  const bytes = b64urlToBytes(raw);
  if (!bytes.length) throw new Error('paquete vacío');
  const cuerpo = bytes.subarray(1);
  let texto;
  if (bytes[0] === 1) {
    if (typeof DecompressionStream !== 'function') throw new Error('sin gzip');
    texto = await new Response(streamOf(cuerpo).pipeThrough(new DecompressionStream('gzip'))).text();
  } else if (bytes[0] === 0) {
    texto = new TextDecoder().decode(cuerpo);
  } else {
    throw new Error('marca desconocida');
  }
  return JSON.parse(texto);
}

/** El paquete de un fragmento con ese prefijo, o null. */
export function readHash(hash, prefix) {
  const h = String(hash || '');
  return h.startsWith(prefix) && h.length > prefix.length ? h.slice(prefix.length) : null;
}

// ── Enteros compactos (el algoritmo de la polilínea de Google) ──

function encodeSigned(n, out) {
  let v = n < 0 ? ~(n << 1) : n << 1;
  while (v >= 0x20) { out.push(String.fromCharCode((0x20 | (v & 0x1f)) + 63)); v >>= 5; }
  out.push(String.fromCharCode(v + 63));
}
/** Enteros → texto, como deltas sucesivos. */
export function encodeInts(ints) {
  const out = [];
  let prev = 0;
  for (const n of ints) { encodeSigned(n - prev, out); prev = n; }
  return out.join('');
}
/** Texto → enteros. Lanza si el texto está cortado. */
export function decodeInts(str) {
  const s = String(str || '');
  const out = [];
  let i = 0, prev = 0;
  while (i < s.length) {
    let shift = 0, res = 0, b;
    do {
      if (i >= s.length) throw new Error('entero cortado');
      b = s.charCodeAt(i++) - 63;
      res |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    prev += (res & 1) ? ~(res >> 1) : (res >> 1);
    out.push(prev);
  }
  return out;
}

/**
 * Ruta [[lat, lon, ele, tMs]] (el formato que guarda la app) → compacta:
 * lat/lon a 1e-5 (~1 m), altura en decímetros y tiempo en segundos.
 */
export function packRoute(coords) {
  const c = (coords || []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  return {
    lat: encodeInts(c.map(p => Math.round(p[0] * 1e5))),
    lon: encodeInts(c.map(p => Math.round(p[1] * 1e5))),
    ele: encodeInts(c.map(p => Math.round((p[2] || 0) * 10))),
    t: encodeInts(c.map(p => Math.round((p[3] || 0) / 1000))),
  };
}
export function unpackRoute(r) {
  const lat = decodeInts(r?.lat), lon = decodeInts(r?.lon);
  const ele = decodeInts(r?.ele), t = decodeInts(r?.t);
  if (lat.length !== lon.length) throw new Error('ruta descuadrada');
  return lat.map((v, i) => [v / 1e5, lon[i] / 1e5, (ele[i] ?? 0) / 10, (t[i] ?? 0) * 1000]);
}

// ── Ida: la sesión que se va a correr ──────────────────────

const SEG_CAMPOS = ['name', 'mode', 'duration', 'distance', 'zone', 'pace', 'reps', 'recovery', 'desc'];

/**
 * La sesión resuelta para Areté Run. `segments` llega ya con la descarga y el
 * recorte aplicados (planRunSegments): la app no recalcula nada del plan.
 */
export function buildSessionPayload({ program = '', programName = '', week = 1, weekName = '', session, date, segments, paceZones = [], hrZones = [], deload = false, cap = null }) {
  return {
    v: HANDOFF_V,
    kind: 'session',
    program, programName, week: Number(week) || 1, weekName,
    session: String(session || ''),
    date,
    deload: !!deload,
    ...(cap ? { cap } : {}),
    segments: (segments || []).map(s => Object.fromEntries(SEG_CAMPOS.filter(k => s?.[k] != null && s[k] !== '').map(k => [k, s[k]]))),
    zones: {
      // Z1 llega con max: Infinity, que JSON no sabe escribir.
      pace: paceZones.map(z => ({ zone: z.zone, max: Number.isFinite(z.max) ? z.max : null })),
      hr: hrZones.map(z => ({ zone: z.zone, min: z.min, max: z.max })),
    },
  };
}

/** Lee la sesión que trae un `#s=` (el lado de Areté Run, y los tests). */
export function readSessionPayload(obj) {
  if (!obj || obj.v !== HANDOFF_V || obj.kind !== 'session') throw new Error('No es una sesión de Areté');
  if (!Array.isArray(obj.segments) || !obj.segments.length) throw new Error('La sesión no tiene tramos');
  return obj;
}

// ── Vuelta: la carrera hecha ───────────────────────────────

const num = (v, { min = 0, max = Infinity, dec = 0 } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  const f = 10 ** dec;
  return Math.round(n * f) / f;
};
const texto = (v, max = LIM.texto) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const LAP_KIND = new Set(['work', 'rest', 'km', 'segment']);

function lapLimpio(l, i) {
  return {
    kind: LAP_KIND.has(l?.kind) ? l.kind : 'segment',
    i: num(l?.i, { min: 0, max: 1000 }) ?? i,
    name: texto(l?.name, 60),
    time: num(l?.time, { max: 86400, dec: 1 }) ?? 0,
    distance: num(l?.distance, { max: 100000 }) ?? 0,            // metros medidos
    planned: num(l?.planned, { max: 100000 }),                    // metros planificados
    pace: num(l?.pace, { max: 3600 }),                            // s/km
    hr: num(l?.hr, { min: 30, max: 250 }),
    hrMax: num(l?.hrMax, { min: 30, max: 250 }),
    manual: l?.manual === true,
  };
}

/**
 * Valida la carrera que trae un `#run=`. Todo lo que no se reconoce se cae; lo
 * imprescindible (fecha, y distancia o tiempo) tiene que estar.
 * @returns {{ run: object } | { error: string }}
 */
export function validateRun(obj) {
  if (!obj || typeof obj !== 'object') return { error: 'El enlace no trae una carrera.' };
  if (obj.v !== HANDOFF_V) return { error: `Versión ${obj.v ?? '?'} de Areté Run: actualiza la app o Areté.` };
  if (obj.kind !== 'run') return { error: 'El enlace no trae una carrera.' };
  if (!FECHA.test(String(obj.date || ''))) return { error: 'La carrera no tiene fecha.' };
  const distance = num(obj.distance, { max: 1000, dec: 3 }) ?? 0;   // km
  const duration = num(obj.duration, { max: 7 * 86400 }) ?? 0;      // s
  if (!distance && !duration) return { error: 'La carrera no tiene ni distancia ni tiempo.' };
  let route = null;
  if (obj.route) {
    try {
      const coords = unpackRoute(obj.route);
      if (coords.length > LIM.puntos) return { error: 'La ruta es demasiado larga para el enlace.' };
      route = coords.length ? { coords } : null;
    } catch {
      return { error: 'La ruta llegó cortada. Vuelve a enviarla desde Areté Run.' };
    }
  }
  const run = {
    id: texto(obj.id, 64),
    date: obj.date,
    start: texto(obj.start, 40),
    distance,
    duration,
    pace: num(obj.pace, { max: 3600 }) ?? (distance > 0 ? Math.round(duration / distance) : 0),
    hr: num(obj.hr, { min: 30, max: 250 }),
    hrMax: num(obj.hrMax, { min: 30, max: 250 }),
    elevation: num(obj.elevation, { max: 20000 }),
    cadence: num(obj.cadence, { max: 300 }),
    program: texto(obj.program, 80),
    week: num(obj.week, { min: 1, max: 200 }),
    session: texto(obj.session, 60),
    laps: (Array.isArray(obj.laps) ? obj.laps.slice(0, LIM.laps) : []).map(lapLimpio),
    rpe: num(obj.rpe, { min: 1, max: 10 }),
    sensacion: texto(obj.sensacion),
    hr5s: (Array.isArray(obj.hr5s) ? obj.hr5s.slice(0, LIM.hr) : []).map(h => num(h, { max: 250 }) ?? 0),
    gaps: (Array.isArray(obj.gaps) ? obj.gaps.slice(0, LIM.gaps) : [])
      .filter(g => Array.isArray(g) && g.length === 2).map(g => [num(g[0]) ?? 0, num(g[1]) ?? 0]),
    partial: obj.partial === true,
    route,
  };
  return { run };
}

/** Carrera → paquete de vuelta (lo que hace Areté Run; aquí, para tests y fixtures). */
export function runToPayload(run) {
  const { route, ...resto } = run;
  return { v: HANDOFF_V, kind: 'run', ...resto, ...(route?.coords?.length ? { route: packRoute(route.coords) } : {}) };
}

/** Kilómetros completos a partir de las vueltas por km, como los splits del importador. */
function splitsDe(laps) {
  return laps.filter(l => l.kind === 'km').map((l, i) => ({ km: i + 1, time: Math.round(l.time), pace: Math.round(l.pace ?? l.time) }));
}

/**
 * La carrera validada → entrada de `runningLogs`, con la misma forma que una
 * importada de GPX (js/ui/running.js · saveImportedRun) más lo que solo trae
 * Areté Run: vueltas, esfuerzo y sensaciones.
 */
export function runToLog(run, { id, program, week, session, type = 'libre', zoneTimes = null } = {}) {
  const log = {
    id,
    date: run.date,
    session: session ?? run.session ?? '',
    program: program ?? run.program ?? '',
    week: week ?? run.week ?? 0,
    type,
    distance: run.distance,
    duration: run.duration,
    pace: run.pace,
    hr: run.hr,
    hrMax: run.hrMax,
    hrTimeSeries: run.hr5s.length ? run.hr5s : null,
    hrZoneTimes: zoneTimes,
    elevation: run.elevation,
    cadence: run.cadence,
    splits: splitsDe(run.laps),
    route: run.route,
    segments: [],
    laps: run.laps,
    source: 'arete-run',
    notes: run.sensacion || '',
  };
  if (run.rpe != null) log.rpe = run.rpe;
  if (run.partial) log.partial = true;
  if (run.id) log.runId = run.id;
  return log;
}

/** Segundos en cada zona a partir del pulso cada 5 s. */
export function zoneTimesFrom(hr5s, hrZones) {
  if (!hr5s?.length || !hrZones?.length) return null;
  const out = Object.fromEntries(hrZones.map(z => [z.zone, 0]));
  for (const h of hr5s) {
    if (!h) continue;
    let z = hrZones[0].zone;
    for (const x of hrZones) if (h >= x.min) z = x.zone;
    out[z] += 5;
  }
  return out;
}

/** ¿Ya está esta carrera? El mismo id de Areté Run, o misma fecha y distancia (como el importador). */
export function findRunDuplicate(logs, run) {
  return (logs || []).find(r => (run.id && r.runId === run.id)
    || (r.date === run.date && Math.abs((r.distance || 0) - run.distance) < 0.05)) || null;
}
