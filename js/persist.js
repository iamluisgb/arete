// ── Almacenamiento persistente ───────────────────────────
//
// Todo el historial vive en localStorage e IndexedDB, y sin pedir lo contrario
// ese almacenamiento es "best effort": con poco disco, el navegador puede
// borrarlo entero sin avisar (Safari además lo purga tras 7 días sin abrir la
// app si no está instalada). Para un diario de entrenos eso es perder meses.
//
// Se pide solo cuando hay algo que proteger: Firefox enseña un aviso, y
// pedirlo en la primera visita, con la app vacía, es pedir sin motivo.

/** ¿Hay datos del atleta que merezca la pena proteger? */
export function hasAthleteData(db) {
  return ['workouts', 'runningLogs', 'bodyLogs', 'domainTests']
    .some(k => Array.isArray(db?.[k]) && db[k].length > 0);
}

/**
 * Pide al navegador que no borre los datos de Areté.
 * @returns {Promise<'unsupported'|'empty'|'already'|'granted'|'denied'>}
 */
export async function requestPersistentStorage(db, storage = globalThis.navigator?.storage) {
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';
  if (!hasAthleteData(db)) return 'empty';
  try {
    if (typeof storage.persisted === 'function' && await storage.persisted()) return 'already';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}
