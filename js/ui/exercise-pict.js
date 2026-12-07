// ── Ilustraciones de ejercicio ───────────────────────────
//
// Resuelve un nombre libre de plan ("Swings (KB)") a su secuencia de fotogramas.
// Regla dura: sin match fiable no se dibuja nada. Enseñar el ejercicio
// equivocado a mitad de serie es peor que no enseñar ninguno.

import { EXERCISE_MEDIA } from '../exercise-media.js';
import { mediaKey } from '../exercise-ontology.js';
import { anim3dId } from '../anim3d/catalog.js';

// La normalización de nombres (mediaKey) vive en js/exercise-ontology.js:
// una sola firma canónica para el media y para la ontología.
export { mediaKey };

// índice alias → entrada, construido una vez
const INDEX = new Map();
for (const entry of Object.values(EXERCISE_MEDIA)) {
  for (const alias of entry.alias) INDEX.set(mediaKey(alias), entry);
}

/** Entrada de medios de un ejercicio, o null si no hay match fiable. */
export function lookupMedia(name) {
  const media = INDEX.get(mediaKey(name)) || null;
  // Los ejercicios con animación 3D usan imágenes sacadas de ella (mismo motor,
  // mismas poses): arriba, mitad, abajo, mitad. El consejo sigue siendo el de siempre.
  const id = anim3dId(name);
  if (id) return { ...(media || {}), frames: [0, 1, 2, 3].map(i => `assets/anim3d/frames/${id}-${i}.webp`), tip: media?.tip || '' };
  return media;
}

/**
 * HTML del pictograma. Cadena vacía si no hay match: los llamantes lo
 * concatenan sin condicionales.
 * @param {string} name  nombre del ejercicio tal como viene del plan
 * @param {string} cls   clase extra de tamaño ('sm' en la lista)
 */
export function pictHtml(name, cls = '') {
  const m = lookupMedia(name);
  if (!m) return '';
  const imgs = m.frames
    .map(f => `<img src="${f}" alt="" loading="lazy">`)
    .join('');
  return `<span class="ex-pict f${m.frames.length} ${cls}" aria-hidden="true">${imgs}</span>`;
}

/** Consejo técnico en español, para los minutos muertos del descanso. */
export function tipFor(name) {
  return lookupMedia(name)?.tip || '';
}

// ── Animación 3D (en pruebas) ────────────────────────────
// Botón «3D» junto a la ilustración de los ejercicios que tienen animación.
// Un único escuchador para toda la app: la hoja (y Three.js) se cargan la
// primera vez que se pulsa.

/** Botón para abrir la animación 3D, o '' si el ejercicio no tiene. */
export function anim3dButton(name) {
  const id = anim3dId(name);
  if (!id) return '';
  return `<button type="button" class="anim3d-btn" data-anim3d="${id}" data-anim3d-name="${escAttr(name)}" aria-label="Ver ${escAttr(name)} en 3D">3D</button>`;
}

function escAttr(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// La ruta va en una variable a propósito: el Worker del MCP (workers/sync) importa este módulo
// a través de programs.js, y con la ruta literal su empaquetador intentaría meter three.js, que
// solo existe en el navegador (importmap de app.html). El navegador la resuelve igual.
const ANIM3D_SHEET = '../anim3d/sheet.js';

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const btn = e.target.closest?.('[data-anim3d]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    // ¿Se usa el 3D? Es la pregunta que decide si se anima el resto del
    // catálogo. Sin Umami (localhost, tests) no hace nada.
    window.umami?.track('Abrir 3D', { ejercicio: btn.dataset.anim3d });
    import(ANIM3D_SHEET).then(m => m.openAnim3d(btn.dataset.anim3d, btn.dataset.anim3dName));
  });
}
