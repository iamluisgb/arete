// Motor de ajuste del plan (odd/tasks/planificacion.md · D4/D6/D7/D10).
// Diseño y specs: odd/tasks/adapt-motor.md.
//
// Es una función pura, como plan.js y progression.js: recibe el plan, el estado del
// atleta, el historial y las métricas, y devuelve una lista de ajustes CON SU PORQUÉ.
// No escribe nada, no aplica nada y no habla con el modelo: las reglas las pone la app
// (D1) y quien decide es el atleta (D7). El modelo propone otra cosa — `propose_plan_change`
// — que vive en la fase 5.

import { resolveExercise } from './exercise-ontology.js';
import { findExercises } from './ai/exercise-catalog.js';
import { loadRatio } from './ai/metrics.js';
import { isDeloadWeek } from './plan.js';
import { DELOAD_AFTER, sessionsFor, stallCount } from './progression.js';

/**
 * Todos los umbrales del motor, en un solo sitio (D6, como `DELOAD_AFTER`).
 * Cambiar uno cambia el comportamiento de su regla y su test lo dice.
 */
export const ADAPT = {
  agujetasSeries: 6,   // agujetas ≥ 6: −1 serie en ese grupo
  molestiaMax: 4,      // molestia ≤ 4: sustituir; por encima manda la regla de dolor
  dolorMin: 5,         // dolor ≥ 5: fuera la zona
  fisioDias: 10,       // un dolor que dura más de esto deriva al fisio
  reentradaPct: 0.65,  // reentrada tras el alta: 60-70 % del último peso
  reentradaPaso: 0.10, // +10 % por sesión limpia
  checkinMalo: 2,      // recuperación, sueño o energía ≤ 2: sesión ligera
  volumenLigero: -0.30,
  recuperacionBaja: 2,
  recuperacionDias: 3,
  rpeFacil: 7,
  rpeDiaFacil: 4,
  durosSeguidos: 3,
  ratioAlto: 1.3,
  ratioBajo: 0.8,
  semanasBajo: 2,
};

/**
 * Zonas del estado del atleta (vocabulario cerrado de D5) y los músculos del catálogo
 * que las cargan. Una zona que no esté aquí se intenta como músculo directo, para que
 * una molestia en "cuádriceps" o "dorsal" no se quede sin regla por ortografía.
 */
const ZONA_MUSCULOS = {
  hombro: ['hombro', 'trapecio'],
  codo: ['bíceps', 'tríceps', 'antebrazo'],
  muneca: ['antebrazo'],
  mano: ['antebrazo'],
  lumbar: ['lumbar'],
  espalda: ['dorsal', 'espalda media', 'lumbar'],
  cadera: ['glúteo', 'aductores'],
  rodilla: ['cuádriceps', 'isquios'],
  tobillo: ['gemelos'],
  pie: ['gemelos'],
  isquio: ['isquios'],
  isquios: ['isquios'],
  cuadriceps: ['cuádriceps'],
  cuadriceps_femoral: ['cuádriceps'],
  gemelo: ['gemelos'],
  gemelos: ['gemelos'],
  pectoral: ['pectoral'],
  dorsal: ['dorsal'],
  abdominal: ['abdominales'],
  gluteo: ['glúteo'],
  aductor: ['aductores'],
  trapecio: ['trapecio'],
  biceps: ['bíceps'],
  triceps: ['tríceps'],
};

const sinAcentos = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const norm = s => String(s ?? '').toLowerCase().normalize('NFC').trim();

const iso = ref => new Date(ref).toISOString().slice(0, 10);
const redondearMedio = kg => Math.round(kg * 2) / 2;
const kgDe = set => parseFloat(set?.kg) || 0;

/** Músculos que cargan una zona. Desconocida: se usa tal cual, normalizada. */
function musculosDeZona(zona) {
  return ZONA_MUSCULOS[sinAcentos(zona)] || [sinAcentos(zona)];
}

const musculosDelNodo = node => [...(node.primary || []), ...(node.secondary || [])].map(norm);

/** ¿Este ejercicio carga esa zona, como principal o como secundario? */
function cargaZona(nombre, zona) {
  const node = resolveExercise(nombre);
  if (!node) return false;
  const musculos = musculosDeZona(zona).map(norm);
  return musculosDelNodo(node).some(m => musculos.includes(m));
}

// --- lectura del estado (D5) -------------------------------------------------

/** Recuperación, sueño, energía y estrés vienen con acento en el documento: se aceptan los dos. */
function campo(entry, ...nombres) {
  for (const n of nombres) {
    if (entry?.[n] != null) return Number(entry[n]);
    const conAcento = { recuperacion: 'recuperación', sueno: 'sueño', energia: 'energía', estres: 'estrés' }[n];
    if (conAcento && entry?.[conAcento] != null) return Number(entry[conAcento]);
  }
  return null;
}

const esCheckin = e => Boolean(e?.checkin) || campo(e, 'recuperacion') != null;
const esDisponibilidad = e => Boolean(e?.disponibilidad) || (e?.motivo != null && e?.desde != null);
const esMolestia = e => e?.zona != null && !esCheckin(e) && !esDisponibilidad(e);

function tipoDe(e) {
  const t = sinAcentos(e?.tipo || 'molestia');
  return t === 'lesion' ? 'lesion' : t;
}

/** Una molestia está abierta hasta su alta: `hasta` en el pasado la cierra. */
const abierta = (e, hoy) => !e.hasta || String(e.hasta) >= hoy;

const checkinDe = e => {
  const c = e.checkin || {};
  const leer = k => campo(c, k) ?? campo(e, k);
  return { recuperacion: leer('recuperacion'), sueno: leer('sueno'), energia: leer('energia'), estres: leer('estres') };
};

const fechaDe = e => String(e?.fecha || e?.checkin?.fecha || '');

const sumarDias = (ref, n) => {
  const d = new Date(ref);
  d.setDate(d.getDate() + n);
  return d;
};

const diasDe = (desde, hoy) => Math.floor((Date.parse(hoy) - Date.parse(desde)) / 86400000);

// --- sustitución por catálogo (D6) -------------------------------------------

/** Compara el material como conjuntos: un ejercicio con barra no sirve si solo hay kettlebells. */
const mismoMaterial = (a, b) => {
  const x = (a.equipment || []).map(norm).sort().join('+');
  const y = (b.equipment || []).map(norm).sort().join('+');
  return x === y;
};

/**
 * La variante del catálogo que NO manda la zona, o null si no hay ninguna.
 *
 * Se apoya en `findExercises` con `evita` — el mismo motor de la tool `find_exercises`,
 * que es lo que dice D6 — y además exige que la zona no sea el músculo PRINCIPAL de la
 * variante: `evita` solo mira nombres y contraindicaciones, así que sin este segundo
 * filtro cambiaría un press militar por un push press y el hombro seguiría cargando
 * igual. Si no queda ninguna, se dice (`sinSustituto`) en vez de inventarse una.
 */
export function sustitutoDe(nombre, zona) {
  const node = resolveExercise(nombre);
  if (!node) return null;
  const musculos = musculosDeZona(zona).map(norm);
  const libres = findExercises({ pattern: node.pattern, evita: [zona], limit: 200 }).exercises
    .filter(n => n.id !== node.id)
    .filter(n => !(n.primary || []).map(norm).some(m => musculos.includes(m)));
  const preferido = libres.find(n => mismoMaterial(n, node));
  return (preferido || libres[0])?.name ?? null;
}

// --- reentrada tras el alta (D6) ---------------------------------------------

/** El último peso registrado ANTES de que empezara la lesión. */
function ultimoPesoAntes(db, nombre, desde) {
  const sesiones = (db?.workouts || [])
    .filter(w => !w.deload && String(w.date) < String(desde))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (let i = sesiones.length - 1; i >= 0; i--) {
    const ex = (sesiones[i].exercises || []).find(e => e.name === nombre);
    if (!ex) continue;
    const kg = Math.max(0, ...(ex.sets || []).map(kgDe));
    if (kg > 0) return kg;
  }
  return null;
}

/** El último peso registrado DESPUÉS del alta: dice si ya volvió a su carga. */
function ultimoPesoDesde(db, nombre, desde) {
  const sesiones = (db?.workouts || [])
    .filter(w => !w.deload && String(w.date) > String(desde))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (let i = sesiones.length - 1; i >= 0; i--) {
    const ex = (sesiones[i].exercises || []).find(e => e.name === nombre);
    if (!ex) continue;
    const kg = Math.max(0, ...(ex.sets || []).map(kgDe));
    if (kg > 0) return kg;
  }
  return null;
}

/** Sesiones limpias del ejercicio después del alta: cumplió todas sus series. */
function sesionesLimpiasDespues(db, ejercicio, desde) {
  const sesiones = sessionsFor(db, ejercicio.name, ejercicio)
    .filter(s => String(s.date) > String(desde));
  let seguidas = 0;
  for (let i = sesiones.length - 1; i >= 0; i--) {
    if (!sesiones[i].ok) break;
    seguidas++;
  }
  return seguidas;
}

// --- reglas del estado del atleta (D6) ---------------------------------------

function reglaAgujetas(entry, sesionHoy) {
  if ((Number(entry.intensidad) || 0) < ADAPT.agujetasSeries) return null;
  const musculos = musculosDeZona(entry.zona).map(norm);
  const delGrupo = sesionHoy.filter(ex => {
    const node = resolveExercise(ex.name);
    return node && (node.primary || []).map(norm).some(m => musculos.includes(m));
  });
  if (!delGrupo.length) return null;
  const grupo = delGrupo[0] && resolveExercise(delGrupo[0].name).primary[0];
  return {
    regla: 'agujetas',
    nivel: 'sesion',
    origen: 'estado',
    porque: `Agujetas ${entry.intensidad}/10 en ${entry.zona}: una serie menos en ese grupo hoy (a partir de `
      + `${ADAPT.agujetasSeries} se toca, por debajo no, que no todo entreno tiene que doler).`,
    sesion: { menosSeries: [{ grupo, delta: -1 }] },
  };
}

function reglaSustitucion(entry, sesionHoy) {
  const deLaZona = sesionHoy.filter(ex => cargaZona(ex.name, entry.zona));
  if (!deLaZona.length) return null;
  const sustituir = [];
  const sinSustituto = [];
  for (const ex of deLaZona) {
    const variante = sustitutoDe(ex.name, entry.zona);
    if (variante) sustituir.push({ de: ex.name, a: variante });
    else sinSustituto.push(ex.name);
  }
  const partes = [];
  if (sustituir.length) partes.push(sustituir.map(s => `${s.de} → ${s.a}`).join(', '));
  if (sinSustituto.length) {
    partes.push(`el catálogo no tiene una variante de ${sinSustituto.join(', ')} que no mande la zona`);
  }
  return {
    regla: 'molestia',
    nivel: 'sesion',
    origen: 'estado',
    porque: `Molestia ${entry.intensidad}/10 en ${entry.zona}${entry.lado ? ` (${entry.lado})` : ''}: `
      + `${partes.join('; ')}. El resto de la sesión se queda como está.`,
    sesion: { retirar: [], ...(sustituir.length ? { sustituir } : {}), ...(sinSustituto.length ? { sinSustituto } : {}) },
  };
}

function reglaFueraDeLaZona(entry, sesionHoy, hoy) {
  const deLaZona = sesionHoy.filter(ex => cargaZona(ex.name, entry.zona));
  if (!deLaZona.length) return null;
  const nombres = deLaZona.map(ex => ex.name);
  const avisos = [];
  if (entry.desde && diasDe(entry.desde, hoy) > ADAPT.fisioDias) {
    avisos.push(`Llevas ${diasDe(entry.desde, hoy)} días con dolor en ${entry.zona}: `
      + `esto ya no es agujeta, toca ir al fisio.`);
  }
  const intensidad = Number(entry.intensidad) || 0;
  return {
    regla: 'dolor',
    nivel: 'sesion',
    origen: 'estado',
    porque: `${tipoDe(entry) === 'lesion' ? 'Lesión' : 'Dolor'} ${intensidad}/10 en ${entry.zona}: `
      + `fuera ${nombres.join(', ')} hasta el alta. No cuentan como falladas para la progresión.`,
    sesion: { retirar: nombres, ...(avisos.length ? { avisos } : {}) },
    noCuentaComoFallado: nombres,
  };
}

function reglaReentrada(entry, sesionHoy, db) {
  const deLaZona = sesionHoy.filter(ex => cargaZona(ex.name, entry.zona));
  const reentrada = [];
  for (const ex of deLaZona) {
    const ultimo = ultimoPesoAntes(db, ex.name, entry.desde || entry.hasta);
    if (!ultimo) continue;
    // Si ya está de vuelta en su peso de antes, la reentrada terminó: proponerle
    // otra vez el 65 % sería mandarlo dos pasos atrás por una lesión ya cerrada.
    const vuelta = ultimoPesoDesde(db, ex.name, entry.hasta);
    if (vuelta != null && vuelta >= ultimo) continue;
    const limpias = sesionesLimpiasDespues(db, ex, entry.hasta);
    const kg = redondearMedio(ultimo * ADAPT.reentradaPct * Math.pow(1 + ADAPT.reentradaPaso, limpias));
    reentrada.push({ nombre: ex.name, kg });
  }
  if (!reentrada.length) return null;
  return {
    regla: 'reentrada',
    nivel: 'sesion',
    origen: 'estado',
    porque: `Alta de ${entry.zona}: se vuelve por ${Math.round(ADAPT.reentradaPct * 100)} % del último peso `
      + `y +${Math.round(ADAPT.reentradaPaso * 100)} % por cada sesión limpia.`,
    sesion: { reentrada },
  };
}

function reglaDisponibilidad(entry, sesionHoy, hoy) {
  const disp = entry.disponibilidad || entry;
  if (String(disp.desde) > hoy || String(disp.hasta ?? disp.desde) < hoy) return null;
  const hay = (disp.material || []).map(norm);
  const sinNada = hay.length === 0 || hay.includes('ninguno');
  const fuera = sesionHoy.filter(ex => {
    const node = resolveExercise(ex.name);
    // Sin datos del ejercicio no se toca: no se puede saber qué material pide.
    if (!node) return false;
    const pide = (node.equipment || []).map(norm).filter(e => e && e !== 'ninguno');
    if (!pide.length) return false;
    return sinNada || !pide.every(e => hay.includes(e));
  });
  if (!fuera.length) return null;
  const nombres = fuera.map(ex => ex.name);
  return {
    regla: 'disponibilidad',
    nivel: 'sesion',
    origen: 'estado',
    porque: `${disp.motivo || 'Sin material'} (${disp.desde}${disp.hasta ? `–${disp.hasta}` : ''}) sin `
      + `${sinNada ? 'material' : hay.join(', ')}: ${nombres.join(', ')} a la cola de otro día.`,
    sesion: { retirar: nombres, aLaCola: true },
  };
}

// --- reglas de señal: primero lo que siente el atleta (D4/D10) ----------------

/** Recuperación ≤ 2 en tres días de la última semana: adelantar la descarga (D6). */
function reglaDescargaPorRecuperacion(estado, db, hoy, ref) {
  const desde = iso(sumarDias(ref, -7));
  const diasMalos = new Set(
    estado.filter(esCheckin)
      .filter(e => fechaDe(e) >= desde && fechaDe(e) <= hoy)
      .filter(e => (checkinDe(e).recuperacion ?? 5) <= ADAPT.recuperacionBaja)
      .map(fechaDe),
  );
  if (diasMalos.size >= ADAPT.recuperacionDias) {
    return proposicion('descarga-recuperacion',
      `Recuperación ≤ ${ADAPT.recuperacionBaja}/5 en ${diasMalos.size} días de la última semana: `
      + 'adelantar la descarga. Se propone, no se aplica: si te sientes bien, recházalo.');
  }

  // RPE alto en sesiones que deberían ser fáciles: dos seguidas.
  const faciles = (db?.workouts || [])
    .filter(w => w.deload && Number(w.rpe) > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const ultimas = faciles.slice(-2);
  if (ultimas.length === 2 && ultimas.every(w => Number(w.rpe) >= ADAPT.rpeFacil)) {
    return proposicion('descarga-recuperacion',
      `RPE ${ultimas.map(w => w.rpe).join(' y ')} en las dos últimas sesiones de descarga: `
      + 'una semana fácil no debería costar tanto. Adelantar la descarga.');
  }
  return null;
}

/**
 * Atascos de `progression.js` en dos o más básicos a la vez (D4). Un básico es el que
 * la ontología marca con `lift`: la misma fuente que usa el perfil de dominios.
 */
function reglaDescargaPorAtascos(sesionHoy, db) {
  const atascados = sesionHoy.filter(ex => {
    if (!resolveExercise(ex.name)?.lift) return false;
    return stallCount(sessionsFor(db, ex.name, ex)) >= DELOAD_AFTER;
  });
  if (atascados.length < 2) return null;
  return proposicion('descarga-atascos',
    `${atascados.length} básicos atascados (${atascados.map(ex => ex.name).join(', ')}): `
    + 'llevan tres sesiones al mismo peso sin cerrar. Adelantar la descarga.');
}

/** El ratio de carga de hoy y el de hace una semana: «sostenido» son las dos. */
function ratios(db, ref) {
  const hoy = loadRatio(db, ref).ratio;
  const antes = loadRatio(db, sumarDias(ref, -7)).ratio;
  return { hoy, antes };
}

/** `loadRatio` > 1,3 dos semanas seguidas, cuando las subjetivas no han decidido (D10). */
function reglaDescargaPorRatio(db, ref) {
  const { hoy, antes } = ratios(db, ref);
  if (hoy == null || antes == null) return null;
  if (hoy <= ADAPT.ratioAlto || antes <= ADAPT.ratioAlto) return null;
  return proposicion('descarga-ratio',
    `Carga aguda/crónica en ${hoy} y ${antes}: por encima de ${ADAPT.ratioAlto} dos semanas seguidas. `
    + 'Sin check-in ni RPE que digan lo contrario, toca descargar.');
}

/** Ratio < 0,8 dos semanas sin que ninguna sea de descarga: se pierde forma (D6). */
function reglaPerdidaDeForma(db, ref) {
  const { hoy, antes } = ratios(db, ref);
  if (hoy == null || antes == null) return null;
  if (hoy >= ADAPT.ratioBajo || antes >= ADAPT.ratioBajo) return null;
  if (isDeloadWeek(db, ref) || isDeloadWeek(db, sumarDias(ref, -7))) return null;
  return {
    regla: 'perdida-forma',
    nivel: 'plan',
    origen: 'ratio',
    porque: `Carga aguda/crónica en ${hoy} y ${antes}, por debajo de ${ADAPT.ratioBajo} dos semanas: `
      + 'estás perdiendo forma. Las fechas del plan se han quedado atrás.',
    propuesta: { tipo: 'reprogramar-fechas', resumen: 'Reprogramar las fechas del plan al ritmo real.' },
    aviso: {
      para: ['hoy', 'quiron'],
      texto: `Dos semanas por debajo de ${ADAPT.ratioBajo} de carga: pérdida de forma. `
        + 'Las fechas del plan se recalculan con lo que estás entrenando de verdad.',
    },
  };
}

const proposicion = (regla, porque) => ({
  regla,
  nivel: 'plan',
  origen: regla.includes('ratio') ? 'ratio' : regla.includes('atascos') ? 'historial' : 'checkin',
  porque,
  propuesta: { tipo: 'adelantar-descarga', resumen: 'Adelantar la descarga a esta semana.' },
});

const fechasDuras = db => [
  ...(db?.workouts || []).filter(w => Number(w.rpe) >= ADAPT.rpeFacil).map(w => String(w.date)),
  ...(db?.runningLogs || []).filter(r => Number(r.rpe) >= ADAPT.rpeFacil).map(r => String(r.date)),
];

const fechasFaciles = db => [
  ...(db?.workouts || []).filter(w => Number(w.rpe) > 0 && Number(w.rpe) <= ADAPT.rpeDiaFacil).map(w => String(w.date)),
  ...(db?.runningLogs || []).filter(r => Number(r.rpe) > 0 && Number(r.rpe) <= ADAPT.rpeDiaFacil).map(r => String(r.date)),
];

/** ¿Hay `n` días naturales seguidos dentro del conjunto? */
function hayRacha(fechas, n) {
  const set = new Set(fechas);
  for (const f of set) {
    let seguidas = 0;
    const d = new Date(f + 'T12:00:00');
    for (let i = 0; i < n; i++) {
      const k = new Date(d);
      k.setDate(k.getDate() + i);
      if (!set.has(k.toISOString().slice(0, 10))) break;
      seguidas++;
    }
    if (seguidas >= n) return true;
  }
  return false;
}

/** Días duros seguidos o una semana sin día fácil: se avisa, no se mueve nada (D6). */
function reglaDiasDuros(db, ref) {
  const hoy = iso(ref);
  const desde = iso(sumarDias(ref, -7));
  const duros = fechasDuras(db);

  if (hayRacha(duros, ADAPT.durosSeguidos)) {
    return aviso('dias-duros',
      `${ADAPT.durosSeguidos} días duros seguidos (RPE ≥ ${ADAPT.rpeFacil}): cuidado con acumular. `
      + 'No se mueve nada del plan; lo dices y decides tú.');
  }

  const deLaSemana = [...(db?.workouts || []), ...(db?.runningLogs || [])]
    .filter(s => Number(s.rpe) > 0 && String(s.date) >= desde && String(s.date) <= hoy);
  if (deLaSemana.length >= 2 && fechasFaciles(db).every(f => f < desde || f > hoy)) {
    return aviso('sin-dia-facil',
      `Una semana sin ningún día fácil (todo por encima de RPE ${ADAPT.rpeDiaFacil}): `
      + 'la mayoría de días deberían ser suaves. No se mueve nada; te lo digo y ya.');
  }
  return null;
}

const aviso = (regla, texto) => ({
  regla,
  nivel: 'aviso',
  origen: 'rpe',
  porque: texto,
  aviso: { para: ['hoy', 'quiron'], texto },
});

/** Check-in de hoy malo: la sesión pasa a la versión ligera (D6). */
function reglaCheckin(entry, hoy) {
  if (fechaDe(entry) !== hoy) return null;
  const c = checkinDe(entry);
  const malo = [c.recuperacion, c.sueno, c.energia].some(v => v != null && v <= ADAPT.checkinMalo);
  if (!malo) return null;
  const cual = [
    c.recuperacion != null && c.recuperacion <= ADAPT.checkinMalo ? `recuperación ${c.recuperacion}/5` : '',
    c.sueno != null && c.sueno <= ADAPT.checkinMalo ? `sueño ${c.sueno}/5` : '',
    c.energia != null && c.energia <= ADAPT.checkinMalo ? `energía ${c.energia}/5` : '',
  ].filter(Boolean).join(', ');
  return {
    regla: 'checkin',
    nivel: 'sesion',
    origen: 'checkin',
    porque: `Check-in de hoy flojo (${cual}): la sesión va ligera, ${Math.abs(ADAPT.volumenLigero * 100)} % `
      + 'menos de volumen y sin intentos de récord. Se aplica y se deshace con un toque.',
    sesion: { volumen: ADAPT.volumenLigero, sinRecords: true },
  };
}

/**
 * Ajustes de hoy. Lista de `{ regla, nivel, origen, porque, … }`, vacía si no hay nada
 * que decir. `nivel` decide qué hace la app: `sesion` se aplica y se deshace con un
 * toast, `plan` llega como propuesta con diff, `aviso` solo se enseña (D7).
 *
 * @param {Object}   ctx
 * @param {Array}    [ctx.sesionHoy] Ejercicios del plan para hoy: `{ name, sets, reps, type }`.
 * @param {Array}    [ctx.estado]    Estado del atleta (D5): molestias, check-ins y disponibilidad.
 * @param {Object}   [ctx.db]        Historial: `workouts` (con `rpe` y `deload`) y `runningLogs`.
 * @param {Date}     [ctx.ref]       Fecha de referencia.
 */
export function adaptPlan({ sesionHoy = [], estado = [], db = {}, ref = new Date() } = {}) {
  const hoy = iso(ref);
  const ajustes = [];

  for (const entry of estado) {
    if (!esMolestia(entry)) continue;
    const tipo = tipoDe(entry);
    const intensidad = Number(entry.intensidad) || 0;

    if (!abierta(entry, hoy)) {
      // Cerrada: el alta. La reentrada se propone al volver al ejercicio.
      const reentrada = reglaReentrada(entry, sesionHoy, db);
      if (reentrada) ajustes.push(reentrada);
      continue;
    }

    if (tipo === 'agujeta') {
      const a = reglaAgujetas(entry, sesionHoy);
      if (a) ajustes.push(a);
      continue;
    }
    if (tipo === 'lesion' || intensidad >= ADAPT.dolorMin) {
      const a = reglaFueraDeLaZona(entry, sesionHoy, hoy);
      if (a) ajustes.push(a);
      continue;
    }
    if (intensidad <= ADAPT.molestiaMax) {
      const a = reglaSustitucion(entry, sesionHoy);
      if (a) ajustes.push(a);
    }
  }

  for (const entry of estado) {
    if (!esDisponibilidad(entry)) continue;
    const a = reglaDisponibilidad(entry, sesionHoy, hoy);
    if (a) ajustes.push(a);
  }

  for (const entry of estado) {
    if (!esCheckin(entry)) continue;
    const a = reglaCheckin(entry, hoy);
    if (a) ajustes.push(a);
  }

  // Las señales de descarga se miran en orden y la primera que decide, decide (D10):
  // nada de promediar ni de sumar dos propuestas que dicen lo mismo por vías distintas.
  const descarga = reglaDescargaPorRecuperacion(estado, db, hoy, ref)
    || reglaDescargaPorAtascos(sesionHoy, db)
    || reglaDescargaPorRatio(db, ref);
  if (descarga) ajustes.push(descarga);

  const perdida = reglaPerdidaDeForma(db, ref);
  if (perdida) ajustes.push(perdida);

  const duros = reglaDiasDuros(db, ref);
  if (duros) ajustes.push(duros);

  return ajustes;
}
