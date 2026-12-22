import { stampVariants } from './workout-versions.js';
import { today } from './utils.js';
import { mergeDBv2 } from './sync/merge.js';
import { stripHeavyFields, splitAndStoreRoutes, clearRunStore, getAllRunRoutes } from './run-store.js';
import { backfillDb, tombstone as makeTombstone, createShadow, stampChanges } from './sync/schema.js';

const SK = 'arete';

// Shadow of the previous save (docs/SYNC-V2.md · shadow diff): saveDB compares
// the live db against it to stamp updatedAt/tombstones/stamps without touching
// every edit call site. Null until the first loadDB/saveDB.
let _shadow = null;

let _onSave = null;
let _onQuotaError = null;
let _onExternalChange = null;
/** @param {Function} fn - Callback invoked after every saveDB */
export function setOnSave(fn) { _onSave = fn; }
/** @param {Function} fn - Callback invoked when localStorage is full */
export function setOnQuotaError(fn) { _onQuotaError = fn; }
/** @param {Function} fn - Callback invoked when another tab changes the data */
export function setOnExternalChange(fn) { _onExternalChange = fn; }

// Detect writes from other tabs
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === SK && _onExternalChange) _onExternalChange();
  });
}

export const CURRENT_SCHEMA = 7;

const DEFAULTS = { schemaVersion: CURRENT_SCHEMA, program: 'arete', phase: 1, workouts: [], bodyLogs: [], deletedIds: [], tombstones: [], stamps: {}, customPrograms: [], customSessions: [], runningLogs: [], runningProgram: '', runningWeek: 1, runningGoal: { type: 'km', target: 0, enabled: false }, domainTests: [], goals: [], planProposals: [], hrvLogs: [], settings: { height: 175, age: 32, race5k: 0, maxHR: 0, schedule: { arete: { anchors: [1, 3, 5] }, running: { anchors: [2, 4, 7] } } } };

/** Schema migrations — each takes a db object and mutates it in place */
const migrations = [
  // v1 → v2: ensure all workouts have a program field; ensure settings exists
  (db) => {
    for (const w of (db.workouts || [])) {
      if (!w.program) w.program = db.program || 'arete';
    }
    if (!db.settings || typeof db.settings !== 'object') {
      db.settings = { height: 175, age: 32 };
    }
    if (!db.runningLogs) db.runningLogs = [];
    if (!db.customPrograms) db.customPrograms = [];
  },
  // v2 → v3: add race5k to settings for personalized pace zones
  (db) => {
    if (!db.settings) db.settings = {};
    if (!db.settings.race5k) db.settings.race5k = 0;
  },
  // v3 → v4: add maxHR to settings for HR zone calculation
  (db) => {
    if (!db.settings) db.settings = {};
    if (!db.settings.maxHR) {
      db.settings.maxHR = db.settings.age ? 220 - db.settings.age : 0;
    }
  },
  // v4 → v5: sesiones sueltas (las que propone Quirón fuera del plan)
  (db) => {
    if (!Array.isArray(db.customSessions)) db.customSessions = [];
  },
  // v5 → v6: tests de los 7 dominios. Solo los que hay que medir a mano: la
  // fuerza, las dominadas y el 5K se derivan de lo ya registrado.
  (db) => {
    if (!Array.isArray(db.domainTests)) db.domainTests = [];
  },
  // v6 → v7: sync v2 (docs/SYNC-V2.md). Identidad estable (uid) y sello de
  // tiempo (updatedAt) en cada item sincronizable, y los borrados legacy
  // (deletedIds, sin fecha) se drenan a tombstones con deletedAt = ahora.
  // Conservador: un edit posterior en otro dispositivo después de la migración
  // revive el item, que es el fallo tolerable. El backfill solo escribe campos
  // ausentes, así que la migración es idempotente.
  (db) => {
    const now = Date.now();
    backfillDb(db, now);
    const tombs = new Set((db.tombstones || []).map((t) => t && t.uid));
    for (const id of db.deletedIds || []) {
      const uid = String(id);
      if (!tombs.has(uid)) db.tombstones.push(makeTombstone(uid, 'legacy', now));
    }
    // deletedIds queda congelado como legacy: los tombstones son la única
    // fuente de verdad del borrado a partir de aquí.
  },
];

/** Run pending migrations on a loaded db object */
export function migrateDB(db) {
  const from = db.schemaVersion || 1;
  for (let v = from; v < CURRENT_SCHEMA; v++) {
    const fn = migrations[v - 1];
    if (fn) fn(db);
  }
  db.schemaVersion = CURRENT_SCHEMA;
  return db;
}

/** Load database from localStorage, falling back to defaults */
export function loadDB() {
  try {
    const d = JSON.parse(localStorage.getItem(SK));
    if (d && d.workouts) {
      const db = { ...DEFAULTS, ...d };
      // DEFAULTS carries the CURRENT schemaVersion; a stored db without the field
      // is pre-v1 data and must migrate, so the stored value wins when present
      // and defaults to 1 when absent.
      db.schemaVersion = d.schemaVersion || 1;
      migrateDB(db);
      _shadow = createShadow(db); // baseline: only edits FROM NOW ON get stamped
      return db;
    }
    _shadow = createShadow(DEFAULTS);
    return { ...DEFAULTS };
  } catch (e) {
    console.warn('loadDB: corrupt localStorage data, using defaults', e);
    return { ...DEFAULTS };
  }
}

/** Track a deleted item so it never resurrects on merge (tombstone). */
export function markDeleted(db, id, coll = 'legacy') {
  if (!db.tombstones) db.tombstones = [];
  const uid = String(id);
  if (!db.tombstones.some((t) => t && t.uid === uid && t.coll === coll)) {
    db.tombstones.push(makeTombstone(uid, coll, Date.now()));
  }
}

// ── Ingesta de entrenos por Quirón (Fase 5.1) ───────────────────────────────
// Un workout ingerido (de texto o de una captura) NO se guarda solo: pasa por la
// tarjeta de revisión y confirmación (proponer→revisar→confirmar→deshacer).

/** Valida un workout parseado de ingesta. Devuelve string de error o null. */
export function validateWorkout(w) {
  if (!w || typeof w !== 'object') return 'no es un objeto';
  if (!Array.isArray(w.exercises) || !w.exercises.length) return 'sin ejercicios';
  for (const ex of w.exercises) {
    if (!ex.name) return 'un ejercicio sin nombre';
    if (!Array.isArray(ex.sets) || !ex.sets.length) return `"${ex.name}" sin series`;
  }
  return null;
}

/** Normaliza un workout ingerido a la forma de la app (kg/reps como strings). */
export function normalizeWorkout(w, meta = {}) {
  return {
    date: (w.date || today()).slice(0, 10),
    session: (w.session || 'Importado').toString().slice(0, 60),
    notes: (w.notes || '').toString(),
    exercises: (w.exercises || []).map(ex => ({
      name: String(ex.name || '').trim(),
      sets: (ex.sets || []).map(s => ({
        kg: s.kg != null && s.kg !== '' ? String(s.kg) : '',
        reps: s.reps != null && s.reps !== '' ? String(s.reps) : '',
      })),
    })),
  };
}

/** Aplica un workout ingerido: le asigna id/fase/programa y lo añade. Devuelve token de undo. */
export function applyWorkout(db, workout, meta = {}) {
  const id = Date.now() + Math.floor(Math.random() * 1000);
  const norm = stampVariants(db, normalizeWorkout(workout));
  const w = { id, ...norm, phase: meta.phase ?? db.phase, program: meta.program ?? db.program ?? 'arete' };
  if (meta.deload) w.deload = true;
  if (!Array.isArray(db.workouts)) db.workouts = [];
  db.workouts.push(w);
  saveDB(db);
  return { id };
}

/** Deshace un applyWorkout */
export function undoWorkout(db, token) {
  db.workouts = (db.workouts || []).filter(w => w.id !== token.id);
  markDeleted(db, token.id, 'workouts');
  saveDB(db);
}

// ── Ingesta de carreras (Fase 5.1) ──────────────────────────────────────────
// Una carrera ingerida (de texto o captura) NO va a db.workouts (fuerza) sino a
// db.runningLogs, con la misma forma que una carrera GPS/manual. Así aparece en
// el historial de running en vez de quedar huérfana como "entreno de fuerza".

const RUN_TYPES = new Set(['libre', 'rodaje', 'intervalos', 'tempo', 'fartlek', 'cuestas', 'competicion']);

/** Convierte "mm:ss" / "h:mm:ss" / número → segundos. Un número plano se toma como segundos. */
function parseTimeToSec(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Math.max(0, Math.round(v));
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s));
  const parts = s.split(':').map(Number);
  if (parts.some(n => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

/** Valida una carrera parseada de ingesta. Devuelve string de error o null. */
export function validateRun(r) {
  if (!r || typeof r !== 'object') return 'no es un objeto';
  const dist = parseFloat(r.distance) || 0;
  const dur = parseTimeToSec(r.duration);
  if (dist <= 0 && dur <= 0) return 'sin distancia ni duración';
  return null;
}

/** Normaliza una carrera ingerida a la forma de un runningLog. */
export function normalizeRun(r) {
  const distance = +(parseFloat(r.distance) || 0).toFixed(3);
  const duration = parseTimeToSec(r.duration);
  let pace = parseTimeToSec(r.pace);
  if (!pace && distance > 0 && duration > 0) pace = Math.round(duration / distance);
  const num = (v) => (v != null && v !== '' && !Number.isNaN(parseFloat(v)) ? Math.round(parseFloat(v)) : null);
  return {
    date: (r.date || today()).slice(0, 10),
    session: (r.session || '').toString().slice(0, 60),
    type: RUN_TYPES.has(r.type) ? r.type : 'libre',
    distance,
    duration,
    pace,
    hr: num(r.hr),
    hrMax: num(r.hrMax),
    elevation: num(r.elevation),
    cadence: num(r.cadence),
    notes: (r.notes || '').toString(),
    source: 'ingest',
  };
}

/** Aplica una carrera ingerida: id/programa y la añade a runningLogs. Devuelve token de undo. */
export function applyRun(db, run, meta = {}) {
  const id = Date.now() + Math.floor(Math.random() * 1000);
  const norm = normalizeRun(run);
  const log = { id, ...norm, program: meta.program ?? db.runningProgram ?? '', week: meta.week ?? db.runningWeek ?? 0 };
  if (meta.deload) log.deload = true;
  if (!Array.isArray(db.runningLogs)) db.runningLogs = [];
  db.runningLogs.push(log);
  saveDB(db);
  return { id, kind: 'run' };
}

/** Deshace un applyRun */
export function undoRun(db, token) {
  db.runningLogs = (db.runningLogs || []).filter(r => r.id !== token.id);
  markDeleted(db, token.id, 'runningLogs');
  saveDB(db);
}

/** @returns {boolean} true if db has valid minimal structure */
export function validateDB(db) {
  return db && typeof db === 'object' && Array.isArray(db.workouts) && Array.isArray(db.bodyLogs);
}

/** Prune deletedIds that no longer match any live record (max 500) */
export function pruneDeletedIds(db) {
  if (!db.deletedIds || db.deletedIds.length <= 500) return;
  const liveIds = new Set([
    ...(db.workouts || []).map(w => w.id),
    ...(db.bodyLogs || []).map(b => b.id),
    ...(db.runningLogs || []).map(r => r.id),
    ...(db.domainTests || []).map(t => t.id),
    ...(db.goals || []).map(g => g.id),
  ]);
  // Keep only IDs that are still referenced or recent (last 200)
  const recent = db.deletedIds.slice(-200);
  db.deletedIds = [...new Set([...recent, ...db.deletedIds.filter(id => liveIds.has(id))])];
}

/** Monotonic revision counter — incremented on every saveDB */
let _saveRevision = 0;
export function getSaveRevision() { return _saveRevision; }

/** Persist db to localStorage (validates structure first) */
export function saveDB(db) {
  if (!validateDB(db)) { console.error('saveDB: invalid db, aborting save', db); return; }
  // Stamp what changed since the previous save: updatedAt on new/edited items,
  // tombstones for disappeared ones, stamps for scalars/object sub-keys
  // (docs/SYNC-V2.md · shadow diff). Without a previous save there is nothing
  // to diff against: the shadow starts here, baseline without stamps.
  if (_shadow) stampChanges(db, _shadow);
  _shadow = createShadow(db);
  pruneDeletedIds(db);
  try {
    // Strip heavy fields (route, splits, hrTimeSeries, etc.) from running logs
    // to keep localStorage small. Heavy data lives in IndexedDB.
    const dbForStorage = db.runningLogs?.length
      ? { ...db, runningLogs: db.runningLogs.map(stripHeavyFields) }
      : db;
    localStorage.setItem(SK, JSON.stringify(dbForStorage));
    _saveRevision++;
  } catch (e) {
    console.error('saveDB: storage write failed', e);
    if (_onQuotaError) _onQuotaError(db);
    return;
  }
  if (_onSave) _onSave(db);
}

/**
 * Persist WITHOUT stamping, and refresh the shadow. The sync engine uses this
 * to apply remote merges: restamping remote items with local now() would
 * fabricate lost updates against genuinely newer edits on other devices.
 */
export function saveDBRaw(db) {
  if (!validateDB(db)) { console.error('saveDBRaw: invalid db, aborting save', db); return; }
  try {
    const dbForStorage = db.runningLogs?.length
      ? { ...db, runningLogs: db.runningLogs.map(stripHeavyFields) }
      : db;
    localStorage.setItem(SK, JSON.stringify(dbForStorage));
    _saveRevision++;
  } catch (e) {
    console.error('saveDBRaw: storage write failed', e);
    if (_onQuotaError) _onQuotaError(db);
    return;
  }
  _shadow = createShadow(db);
}

/** Download db as a JSON file (reconstructs full running logs from IDB) */
export async function exportData(db) {
  let fullDB = db;
  if (db.runningLogs?.length) {
    const routes = await getAllRunRoutes();
    if (routes.size > 0) {
      const fullLogs = db.runningLogs.map(l => {
        const heavy = routes.get(l.id);
        return heavy ? { ...l, ...heavy } : l;
      });
      fullDB = { ...db, runningLogs: fullLogs };
    }
  }
  const b = new Blob([JSON.stringify(fullDB, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = `arete-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Validate imported data structure before merging */
export function validateImportData(d) {
  if (!d || typeof d !== 'object') return 'Datos inválidos';
  if (!Array.isArray(d.workouts)) return 'Falta el array de workouts';
  for (let i = 0; i < d.workouts.length; i++) {
    const w = d.workouts[i];
    if (!w || typeof w !== 'object') return `Workout #${i} inválido`;
    if (w.id == null) return `Workout #${i} sin id`;
    if (!Array.isArray(w.exercises)) return `Workout #${i} sin exercises[]`;
  }
  if (d.bodyLogs && !Array.isArray(d.bodyLogs)) return 'bodyLogs no es un array';
  if (d.runningLogs && !Array.isArray(d.runningLogs)) return 'runningLogs no es un array';
  if (d.deletedIds && !Array.isArray(d.deletedIds)) return 'deletedIds no es un array';
  if (d.customPrograms && !Array.isArray(d.customPrograms)) return 'customPrograms no es un array';
  if (d.customSessions && !Array.isArray(d.customSessions)) return 'customSessions no es un array';
  return null;
}

/**
 * Fusiona un documento con forma de db (import de fichero, backup viejo,
 * revisión de Drive) en la db viva con el merge de sync v2: ambos lados se
 * backfill-ean primero, así un documento legacy sin uid/updatedAt converge
 * igual que uno nativo (LWW por uid + tombstones). Devuelve un objeto NUEVO;
 * el llamador lo vuelca sobre la db con Object.assign.
 */
export function mergeInto(db, incoming) {
  const local = backfillDb(JSON.parse(JSON.stringify(db)));
  const remote = backfillDb(JSON.parse(JSON.stringify(incoming)));
  return mergeDBv2(local, remote);
}

/**
 * Fusiona un backup ya parseado en la db y lo guarda.
 *
 * Separado de `importData` porque el fichero no es la única vía: la migración
 * desde el origen viejo (`js/migrate-origin.js`) trae exactamente la misma
 * estructura por otro camino, y duplicar el merge sería tener dos formas
 * distintas de equivocarse con los mismos datos.
 *
 * @returns {Promise<null|string>} null si fue bien, el motivo si no.
 */
export async function applyImport(d, db) {
  const err = validateImportData(d);
  if (err) return `Formato no válido: ${err}`;
  Object.assign(db, mergeInto(db, d));
  // Las rutas GPS pesan y viven en IndexedDB, no en localStorage.
  const stripped = await splitAndStoreRoutes(db.runningLogs);
  db.runningLogs = stripped;
  saveDB(db);
  return null;
}

/** Import and merge a JSON backup from a file input event */
export function importData(event, db, onSuccess) {
  const f = event.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let d;
    try {
      d = JSON.parse(r.result);
    } catch (e) {
      console.warn('importData failed:', e);
      alert('Error al leer el archivo');
      return;
    }
    applyImport(d, db).then(err => {
      if (err) { alert(err); return; }
      alert('Datos importados');
      location.reload();
    }).catch(e => {
      console.warn('importData failed:', e);
      alert('Error al leer el archivo');
    });
  };
  r.readAsText(f);
}

/** Wipe all data after double confirmation */
export function clearAllData() {
  if (!confirm('¿Borrar TODOS los datos?')) return;
  if (!confirm('Última oportunidad. ¿Borrar todo?')) return;
  localStorage.removeItem(SK);
  clearRunStore().finally(() => location.reload());
}
