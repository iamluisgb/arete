// Herramientas de retrieval para Quirón (capa 2 del contexto): el snapshot cubre
// el estado reciente; con esto el modelo excava en el histórico completo bajo
// demanda vía chatAgent. Definiciones en formato OpenAI + ejecutor sobre la db.
// `progFns` se inyecta (por defecto, programs.js del app) para poder testear con fixtures.

import { workoutTonnage, epley } from './metrics.js';
import { nextPrescription } from '../progression.js';
import { oldVersionNote, otherVersionFilter } from '../workout-versions.js';
import { isDeloadWeek, deloadSets } from '../plan.js';
import { exerciseText } from '../exercise-text.js';
import { computeProfile, nextTest, formatMetric, ROMAN, LEVEL_NAMES, CALIBRATION_NOTE, levelText } from '../domains.js';
import { findExercises, explainExercise } from './exercise-catalog.js';
import { listMemorias, upsertMemoria, deleteMemoria, loadMemorias, saveMemorias, MAX_MEMORIAS } from '../quiron-memory.js';
import { buscarAyuda, cargarIndice, formatearAyuda } from './ayuda.js';

/**
 * Lo que toca hoy a cada ejercicio de la fase activa, en datos (el MCP lo devuelve estructurado;
 * Quirón, en texto con formatPrescriptions). Un mismo ejercicio con el mismo objetivo en dos
 * sesiones sale una vez: repetirlo es ruido.
 * @returns {{ descarga: boolean, items: Array<{ sesion, ejercicio, plan, kg, reps, porque }> }}
 */
export function prescriptions(db, phases, program, nombre = '') {
  const fase = phases?.[db.phase] || Object.values(phases || {})[0];
  const q = String(nombre || '').toLowerCase().trim();
  const descarga = isDeloadWeek(db);
  const vistos = new Set();
  const items = [];
  for (const [sName, exercises] of Object.entries(fase?.sessions || {})) {
    for (const ex of (exercises || [])) {
      if (!ex.name || (q && !ex.name.toLowerCase().includes(q))) continue;
      const clave = `${ex.name}|${ex.reps}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      const p = nextPrescription(db, ex, program, descarga ? { deload: true, sets: deloadSets(ex.sets) } : {});
      if (p.kind === 'off') continue;
      items.push({ sesion: sName, ejercicio: ex.name, plan: `${ex.sets}×${ex.reps}`, kg: p.kg ?? null, reps: p.reps ?? null, porque: p.why });
    }
  }
  return { descarga, items };
}

export function formatPrescriptions({ descarga, items }, nombre = '') {
  if (!items.length) {
    return nombre
      ? `"${nombre}" no está en la fase activa del plan, o es un ejercicio sin objetivo de repeticiones (un aguante cronometrado, un AMRAP) al que no le corresponde una prescripción de carga.`
      : 'Ningún ejercicio de la fase activa tiene una prescripción de carga.';
  }
  const L = [];
  if (descarga) L.push('SEMANA DE DESCARGA del plan: menos series y algo menos de carga; la semana siguiente se retoma desde el peso de antes.');
  for (const i of items) {
    const carga = i.kg != null ? `${i.kg} kg` : 'sin carga externa';
    const reps = i.reps != null ? ` × ${i.reps} reps` : '';
    L.push(`[${i.sesion}] ${i.ejercicio} (plan ${i.plan}) → ${carga}${reps} — ${i.porque}`);
  }
  return L.join('\n');
}

export const QUIRON_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_exercise_history',
      description: 'Histórico completo de un ejercicio de fuerza: todas las sesiones con sus series (kg×reps) y e1RM de cada día. Usa el nombre tal como aparece en el snapshot (acepta coincidencia parcial, sin distinguir mayúsculas).',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nombre (o parte) del ejercicio, p. ej. "sentadilla"' },
          limit: { type: 'number', description: 'Máximo de sesiones, las más recientes (por defecto 30)' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_workouts',
      description: 'Sesiones de fuerza completas en un rango de fechas, con ejercicios, series y tonelaje.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
          to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
          limit: { type: 'number', description: 'Máximo de sesiones, las más recientes (por defecto 20)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_runs',
      description: 'Carreras registradas en un rango de fechas, con distancia, duración, ritmo, FC, desnivel y parciales por km si existen.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
          to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
          type: { type: 'string', description: 'Filtrar por tipo: libre, rodaje, intervalos, tempo, fartlek, cuestas, competicion (opcional)' },
          limit: { type: 'number', description: 'Máximo de carreras, las más recientes (por defecto 20)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_body_logs',
      description: 'Registros corporales (peso y medidas) ordenados por fecha.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Máximo de registros, los más recientes (por defecto 20)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_domain_profile',
      description: 'Perfil completo de los 7 dominios de rendimiento: cada métrica con su valor, nivel I-V, si viene de un test manual o derivada del histórico, cuántos días tiene y si ha caducado. Incluye el dominio limitante y el siguiente test recomendado. Úsala para "¿qué me está frenando?", "¿cuál es mi punto débil?", "¿qué test hago ahora?" o cualquier pregunta sobre el nivel del atleta: el snapshot solo trae el resumen.',
      parameters: {
        type: 'object',
        properties: {
          domain: { type: 'string', description: 'Opcional: un solo dominio (strength, pull, glyco, cardio, kb, core, mobility). Sin esto, los siete.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_program_detail',
      description: 'Detalle del programa de fuerza activo: fases, sesiones y ejercicios con su objetivo: series×repeticiones, o rondas, cantidades y descansos en un workout, un circuito o un HIIT («Crunches 50-40-30-20-10» son las repeticiones de cada ronda). Útil para saber qué toca hoy o comparar plan vs realidad.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_exercises',
      // El catálogo es la fuente de verdad: solo lo que devuelve esta tool existe
      // para prescribir (F4). Los vocabularios cerrados viajan en la descripción
      // porque el modelo no ve el módulo generado.
      description: 'Busca ejercicios del catálogo de Areté. SOLO los ejercicios que devuelve esta tool existen para prescribir: si un ejercicio no sale aquí, no lo inventes. Filtros opcionales combinables. `pattern` es del vocabulario cerrado: hinge (bisagra), squat, lunge, push_h (empuje horizontal), push_v (empuje vertical), pull_h (tirón horizontal), pull_v (tirón vertical), core, loco (locomoción). `equipment` acepta: ninguno, barra, banco, kettlebell, dominadas (pasa ["ninguno"] para "sin material"). `muscle` acepta: pectoral, dorsal, trapecio, espalda media, hombro, bíceps, tríceps, antebrazo, cuádriceps, isquios, glúteo, aductores, gemelos, lumbar, abdominales. `domain` acepta: strength, pull, kb, core, glyco, mobility, cardio. `evita` son términos libres — molestias ("hombro", "rodilla"), material prohibido o ejercicios concretos que quieras excluir.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Patrón del vocabulario cerrado (hinge, squat, lunge, push_h, push_v, pull_h, pull_v, core, loco)' },
          equipment: { type: 'array', items: { type: 'string' }, description: 'Material requerido, p. ej. ["ninguno"] para sin material o ["barra"] para barra' },
          muscle: { type: 'array', items: { type: 'string' }, description: 'Músculos objetivo (primary o secondary)' },
          domain: { type: 'array', items: { type: 'string' }, description: 'Dominios Areté implicados (strength, pull, kb, core, glyco, mobility, cardio)' },
          evita: { type: 'array', items: { type: 'string' }, description: 'A excluir: molestias ("hombro", "rodilla", "lumbar"), material o ejercicios concretos' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'buscar_ayuda',
      description: 'Busca en la guía pública de Areté (la ayuda): cómo se hace algo en la app y por qué un número es lo que es. Úsala SIEMPRE que la pregunta sea de procedimiento ("cómo registro", "cómo importo", "cómo copio", "cómo mido") o de método ("por qué mi nivel", "por qué caduca", "cómo se calcula el peso"). Devuelve extractos con su URL: cita la página, no inventes pasos de la interfaz.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Lo que se busca, en palabras del atleta: "importar carrera", "copia de seguridad", "por qué caduca un test"' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'explain_exercise',
      description: 'Ficha de un ejercicio del catálogo: patrón, material, musculatura, contraindicaciones, regresión y progresión, y sustitutos del mismo patrón. Úsala SIEMPRE ante una molestia o dolor en la zona que vas a cargar (la regresión o el sustituto van aquí, no los inventes tú) y antes de prescribir un ejercicio que no hayas verificado con find_exercises.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nombre (o alias) del ejercicio, p. ej. "press militar", "sentadilla búlgara"' },
        },
        required: ['name'],
      },
    },
  },
];

// Herramientas de ESCRITURA (Fase 5.0). No mutan la db: registran una PROPUESTA que
// la app muestra al atleta para confirmar (patrón proponer→preview→confirmar→deshacer).
// Se activan solo en el chat normal (no en el informe).
// La tool es una SEÑAL LIGERA de intención (no el plan entero): los modelos rellenan
// mal objetos JSON grandes como argumentos de tool, pero sí describen el objetivo en
// una frase. Cuando el modelo la llama, la app genera el JSON real con una llamada
// dedicada (JSON-en-contenido, fiable) y muestra la tarjeta de confirmación.
export const QUIRON_WRITE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_next_prescription',
      // La progresión la calcula la app, no el modelo. Antes esta regla vivía en el
      // SOUL ("+2.5 kg en básicos de barra"), donde ni era determinista ni podía
      // saber que una pesa rusa sube de pesa en pesa — y encima contradecía al motor.
      description: 'Qué peso y reps le tocan HOY a un ejercicio del plan, con el motivo. Lo calcula la app desde el historial (sube si cerró todas las reps, mantiene si faltaron, descarga si lleva 3 sesiones atascado al mismo peso). Úsala SIEMPRE que el atleta pregunte cuánto cargar o cuánto subir, en vez de calcularlo tú. Sin `name` devuelve el plan entero de la fase activa.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nombre (o parte) del ejercicio; si se omite, todos los de la fase activa' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_program',
      // El `goal` cita ejercicios RESUELTOS del catálogo (F4): la app genera el JSON
      // real a partir del goal, así que un nombre libre/inventado se convertiría en
      // un ejercicio inexistente en el plan del atleta. Lo que no salió de
      // find_exercises (o del plan activo) no entra en `goal`.
      description: 'Úsala cuando el atleta pida CREAR o EDITAR un plan de entrenamiento. No emites el plan aquí: describes en `goal` qué plan hay que generar (deporte, días/semana, duración, ejercicios/objetivo, progresión) y la app lo construye y se lo muestra para confirmar. Los ejercicios del `goal` deben ser NOMBRES EXACTOS del catálogo: resuélvelos antes con find_exercises (cambiando filtros si no encuentras lo que buscabas) o tómalos del plan activo — nunca texto libre tipo "trabajo de pierna" ni ejercicios que no estén en el catálogo. Consulta antes su e1RM/marca con las tools de lectura para poder decir las cargas objetivo en `goal`.',
      parameters: {
        type: 'object',
        properties: {
          goal: { type: 'string', description: 'Descripción completa del plan a generar, en una o dos frases, incluyendo cargas/ritmos de referencia del atleta si aplican.' },
          basedOn: { type: 'string', description: 'Opcional: id del plan que se edita (bifurca si es de fábrica, versiona si es custom). Omitir para un plan nuevo.' },
        },
        required: ['goal'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_session',
      description: 'Úsala cuando el atleta pida UNA sesión concreta para hacer (hoy, mañana, "algo corto", "una sesión de pierna sin gimnasio"). Es un solo entrenamiento, no un plan de varias semanas: la app la guarda como sesión suya y puede iniciarla al momento. No emites la sesión aquí: describes en `goal` qué hay que generar (objetivo, material disponible, tiempo, cargas de referencia) y la app la construye. Los ejercicios del `goal` deben ser NOMBRES EXACTOS del catálogo: resuélvelos antes con find_exercises (usando `evita` si el atleta mencionó una molestia) o tómalos del plan activo — nunca texto libre tipo "trabajo de pierna" ni ejercicios que no estén en el catálogo. Consulta antes su e1RM/marca con las tools de lectura para poder decir las cargas en `goal`.',
      parameters: {
        type: 'object',
        properties: {
          goal: { type: 'string', description: 'Descripción completa de la sesión a generar, en una o dos frases, incluyendo cargas/ritmos de referencia del atleta si aplican.' },
        },
        required: ['goal'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_workout',
      description: 'Úsala cuando el atleta describa un entrenamiento YA HECHO para registrarlo (p. ej. "hoy sentadilla 5x5 a 100, banca 3x5 a 70"). Pasa en `description` el texto del entreno tal cual, con la fecha si la menciona. La app lo estructura y le muestra una tarjeta para revisar y confirmar antes de guardar.',
      parameters: {
        type: 'object',
        properties: {
          description: { type: 'string', description: 'El entrenamiento a registrar, en el texto del atleta (ejercicios, series, kg, reps, fecha si la dice).' },
        },
        required: ['description'],
      },
    },
  },
];

// Los nombres de las tools de escritura, derivados de la lista para que no puedan
// divergir: lo que devuelven no son datos del atleta sino instrucciones para el modelo,
// y quien construya el bloque `data` del turno tiene que poder distinguirlas.
export const WRITE_TOOL_NAMES = new Set(QUIRON_WRITE_TOOLS.map(t => t.function.name));

// Herramientas de MEMORIA DURADERA (D3 — odd/tasks/quiron-memoria.md): conservan
// conocimiento conversacional (horarios, dolores, preferencias, decisiones,
// objetivos) que hoy muere con la ventana de 8 mensajes. Viven en su PROPIA lista y
// no en QUIRON_TOOLS a propósito: el contrato de quiron-tool-label.test.js exige que
// toda tool de esas listas tenga etiqueta de espera en TOOL_LABELS (js/ui/quiron.js,
// fuera de esta capa). W4 las incluye en el turno y les da etiqueta; hasta entonces
// el modelo no las ve y no hay hueco en la cara del atleta.
export const QUIRON_MEMORY_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'remember',
      description: 'Guarda en tu memoria duradera algo duradero que el atleta cuente: horarios, dolores o molestias, preferencias, decisiones u objetivos. Sin `id` crea una memoria nueva; con el id [Mn] de la sección MEMORIA DEL ATLETA del snapshot REEMPLAZA esa memoria (para corregirla o actualizarla). NO la uses para datos que ya están en el snapshot (entrenos, marcas, totales, planes): eso se lee, no se memoriza.',
      parameters: {
        type: 'object',
        properties: {
          texto: { type: 'string', description: 'Lo que hay que recordar, en las palabras del atleta y lo más corto que siga siendo fiel ("entreno por la mañana", "molestia en la rodilla al sentadilla")' },
          categoria: { type: 'string', description: 'horario, dolor, preferencia, decision, objetivo u otro' },
          id: { type: 'string', description: 'Opcional: id [Mn] de una memoria existente (sección MEMORIA DEL ATLETA del snapshot) para reemplazarla en vez de crear una nueva' },
        },
        required: ['texto'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget',
      description: 'Borra de tu memoria duradera la memoria cuyo id [Mn] aparece en la sección MEMORIA DEL ATLETA del snapshot (p. ej. "M3"). Si el atleta corrige un dato, prefiere remember con su id: reemplaza en vez de borrar y volver a crear.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Id de la memoria a borrar, p. ej. "M3"' },
        },
        required: ['id'],
      },
    },
  },
];

// Derivado de la lista para que no puedan divergir, igual que WRITE_TOOL_NAMES: el
// llamante (js/ui/quiron.js) lo usa para no colar estas confirmaciones en el bloque
// `data` del turno — como las de escritura, son para el modelo, no datos del atleta.
export const MEMORY_TOOL_NAMES = new Set(QUIRON_MEMORY_TOOLS.map(t => t.function.name));

// El protocolo de dos fases —recolección no-streaming que terminaba en "LISTO" y una
// llamada aparte para responder— se retiró el 2026-08-07. Costaba 3-4 llamadas por turno
// y 13-22 segundos de espera ciega antes del primer token, y su regla central era un
// contrato en lenguaje natural cuyo propio texto admitía que se podía perder ("si
// respondes LISTO sin llamar a la herramienta, se pierde").
//
// Las reglas de ruteo que vivían aquí están ahora en el SOUL (# CUÁNDO USAR CADA
// HERRAMIENTA DE ESCRITURA), que es donde está el resto de la especificación del
// producto, y se siguen validando con la batería de evals — que es lo que importaba de
// tenerlas fuera de la UI.

const fmtDur = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h${String(m).padStart(2, '0')}` : `${m}min`;
};
const fmtPace = (p) => p ? `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, '0')}/km` : '—';

function inRange(date, from, to) {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

/**
 * Resuelve un id corto [Mn] ("M3", tolerante a "3", "m3", "M03") contra la lista
 * activa de memorias EN EL MISMO ORDEN que pinta el snapshot (listMemorias, ts asc:
 * la misma función genera los ids de MEMORIA DEL ATLETA, así que el id que vio el
 * modelo siempre coincide con lo que resuelve). La identidad persistente es el uid;
 * el [Mn] es posicional y nunca se almacena.
 */
function findMemoriaByShortId(id) {
  const norm = String(id || '').trim().toUpperCase().replace(/^M/, '');
  if (!/^\d+$/.test(norm)) return null;
  return listMemorias(loadMemorias()).find(m => m.shortId === 'M' + Number(norm)) || null;
}

/**
 * Ejecutor de herramientas sobre la db. Devuelve SIEMPRE strings compactos
 * (es lo que se manda de vuelta al modelo como mensaje `tool`).
 * @param {Object} db
 * @param {Object} deps  { getPrograms, validateProgram, onProposal } — inyectable para tests.
 *   Las tools de lectura solo usan getPrograms; las de escritura, validateProgram + onProposal.
 */
export function makeToolExecutor(db, deps = {}) {
  const progFns = deps;   // alias: las tools de lectura ya usaban `progFns.getPrograms`

  // Red de seguridad de las tools de escritura: si el modelo pide la herramienta pero se
  // deja el argumento vacío, se cae al mensaje del atleta en vez de devolver un error.
  //
  // No es teórico: en un eval, `propose_session` llegó con `{}`. Con el error, el turno
  // acaba sin tarjeta y el modelo escribe la sesión como tabla en el chat — justo lo que
  // el SOUL prohíbe y lo que el patrón proponer→confirmar existe para evitar. El atleta
  // pide una sesión y se queda con un texto que no puede guardar ni empezar.
  //
  // Una `goal` pobre produce una sesión mejorable; una `goal` ausente no produce nada. Y
  // el mensaje del atleta describe lo que quiere mejor que un error: es literalmente la
  // petición. `askedBy` lo inyecta el llamante (la UI y los evals).
  const intent = (value, fallbackLabel) => {
    const v = String(value || '').trim();
    if (v) return v;
    const asked = String(deps.askedBy || '').trim();
    return asked || fallbackLabel;
  };

  return async function execute(name, args = {}) {
    // ── Catálogo (F4): la fuente de verdad de lo prescribible. Devuelven texto —
    // igual que el resto de tools de lectura, se vuelca como datos del turno. ──
    if (name === 'find_exercises') {
      const { total, exercises } = findExercises({
        pattern: args.pattern,
        equipment: args.equipment,
        muscle: args.muscle,
        domain: args.domain,
        evita: args.evita,
      });
      if (!exercises.length) {
        return 'Nada en el catálogo con esos filtros. Prueba a relajar alguno (otro material, otro patrón o sin `evita`) — NO inventes ejercicios fuera del catálogo.';
      }
      const lines = exercises.map((n) => {
        const mus = [...(n.primary ?? []), ...(n.secondary ?? [])].join(', ');
        const extra = n.variantOf ? ` · variante de ${n.variantOf}` : '';
        return `${n.name} (patrón ${n.pattern}; material: ${(n.equipment ?? []).join(', ')}; musculatura: ${mus}${extra})`;
      });
      // Continuación explícita: el truncado nunca deja al modelo varado con un
      // resultado parcial y sin salida para acotar.
      const cut = total > exercises.length
        ? ` (los primeros ${exercises.length} de ${total} — refina la búsqueda con pattern, equipment o evita para acotar)`
        : '';
      return `CATÁLOGO — ${total} ejercicio(s) coinciden${cut}. SOLO estos existen para prescribir:\n  ${lines.join('\n  ')}`;
    }
    if (name === 'buscar_ayuda') {
      const q = String(args.query || '').trim();
      if (!q) return 'ERROR: falta qué buscar.';
      // El índice se inyecta en los tests; en la app se pide una vez y se cachea.
      const indice = deps.ayudaIndice || await cargarIndice(deps.fetchAyuda);
      return formatearAyuda(buscarAyuda(indice, q, 3));
    }
    if (name === 'explain_exercise') {
      const q = String(args.name || '').trim();
      if (!q) return 'ERROR: falta el nombre del ejercicio.';
      const r = explainExercise(q);
      if (!r) {
        return `"${q}" no está en el catálogo de Areté. NO lo prescribas ni inventes sus datos: busca un equivalente con find_exercises y díselo al atleta.`;
      }
      const n = r.exercise;
      const L = [
        `${n.name} (id ${n.id})`,
        `  patrón ${n.pattern} · material: ${(n.equipment ?? []).join(', ')} · ${n.unilateral ? 'unilateral' : 'bilateral'} · ${n.mechanic}`,
        `  musculatura: primary ${[...(n.primary ?? [])].join(', ') || '—'}; secondary ${[...(n.secondary ?? [])].join(', ') || '—'}`,
        `  dominios: ${(n.domains ?? []).join(', ')}`,
      ];
      if (n.variantOf) L.push(`  variante de ${n.variantOf}`);
      if (n.contraindications?.length) L.push(`  CONTRAINDICACIONES: ${n.contraindications.join(' · ')}`);
      L.push(`  regresión: ${n.regression || '—'}`);
      L.push(`  progresión: ${n.progression || '—'}`);
      L.push(`  sustitutos (mismo patrón): ${r.substitutes.map((s) => s.name).join(', ') || '—'}`);
      return L.join('\n');
    }

    // ── Escritura: señales de intención (la app genera el dato real y lo confirma) ──
    if (name === 'propose_program') {
      const goal = intent(args.goal, '');
      if (!goal) return 'ERROR: falta `goal` describiendo el plan a generar.';
      if (deps.onProposal) deps.onProposal({ type: 'program_request', goal, basedOn: args.basedOn || null });
      return 'Solicitud de plan registrada. La app generará el plan y se lo mostrará al atleta para confirmar. En tu respuesta, dile en una frase que le has preparado un plan para revisar (sin listar el detalle).';
    }
    if (name === 'propose_session') {
      const goal = intent(args.goal, '');
      if (!goal) return 'ERROR: falta `goal` describiendo la sesión a generar.';
      if (deps.onProposal) deps.onProposal({ type: 'session_request', goal });
      return 'Solicitud de sesión registrada. La app la generará y se la mostrará al atleta para empezarla o guardarla. En tu respuesta, dile en una frase qué has pensado para esa sesión y por qué (sin listar los ejercicios).';
    }
    if (name === 'log_workout') {
      const description = intent(args.description, '');
      if (!description) return 'ERROR: falta `description` con el entrenamiento a registrar.';
      if (deps.onProposal) deps.onProposal({ type: 'workout_request', description });
      return 'Entreno recibido. La app lo estructurará y le mostrará al atleta una tarjeta para revisar y confirmar. En tu respuesta, dile en una frase que lo tiene listo para revisar (sin repetir todas las series).';
    }

    // ── Memoria duradera (D3): escriben el almacén de memorias, no la db. ──
    // Igual que las señales de intención, el resultado es para el modelo (confirma con
    // el [Mn] para que lo cite), no un volcado de datos del atleta.
    if (name === 'remember') {
      const texto = String(args.texto || '').trim();
      if (!texto) return 'ERROR: falta `texto` con lo que hay que recordar.';
      let id = null;
      if (args.id != null && String(args.id).trim()) {
        const hit = findMemoriaByShortId(String(args.id));
        if (!hit) return `ERROR: no existe ninguna memoria con id "${String(args.id).trim()}". Los ids válidos están en la sección MEMORIA DEL ATLETA del snapshot.`;
        id = hit.uid;
      }
      const mems = loadMemorias();
      const estabaLlena = mems.filter(m => m && !m.deleted).length >= MAX_MEMORIAS;
      const entry = upsertMemoria(mems, { id, categoria: args.categoria, texto, source: 'modelo' });
      if (!entry) return 'ERROR: no se pudo guardar la memoria.';
      saveMemorias(mems);
      const sid = listMemorias(mems).find(m => m.uid === entry.uid)?.shortId || '?';
      const nota = id == null && estabaLlena ? ' (memoria llena: se reemplazó la entrada más antigua)' : '';
      return `${id ? 'actualizado' : 'guardado'} [${sid}] ${entry.categoria}: ${entry.texto}${nota}`;
    }
    if (name === 'forget') {
      const raw = String(args.id || '').trim();
      if (!raw) return 'ERROR: falta `id` con el [Mn] de la memoria a borrar.';
      const hit = findMemoriaByShortId(raw);
      if (!hit) return `ERROR: no existe ninguna memoria con id "${raw}". Los ids válidos están en la sección MEMORIA DEL ATLETA del snapshot.`;
      const mems = loadMemorias();
      deleteMemoria(mems, hit.uid);
      saveMemorias(mems);
      return `borrado [${hit.shortId}] ${hit.categoria}: ${hit.texto}`;
    }

    if (name === 'get_exercise_history') {
      const q = String(args.name || '').toLowerCase().trim();
      if (!q) return 'ERROR: falta el nombre del ejercicio.';
      const isOther = otherVersionFilter(db);
      const rows = [];
      for (const w of (db.workouts || [])) {
        for (const ex of (w.exercises || [])) {
          if (!ex.name.toLowerCase().includes(q)) continue;
          const sets = (ex.sets || []).filter(s => s.kg || s.reps)
            .map(s => (s.kg ? `${s.kg}×${s.reps || '?'}` : String(s.reps || ''))).join(' ');
          let best = null;
          for (const s of (ex.sets || [])) {
            const rm = epley(s.kg, s.reps);
            if (rm != null && (!best || rm > best)) best = rm;
          }
          rows.push({ date: w.date, line: `${w.date} [${ex.name}] ${sets}${best ? ` — e1RM ${best.toFixed(1)} kg` : ''}${oldVersionNote(w, ex, isOther)}` });
        }
      }
      if (!rows.length) return `Sin registros para "${args.name}".`;
      rows.sort((a, b) => b.date.localeCompare(a.date));
      return rows.slice(0, args.limit || 30).map(r => r.line).join('\n');
    }

    if (name === 'get_workouts') {
      const isOther = otherVersionFilter(db);
      const rows = [...(db.workouts || [])]
        .filter(w => inRange(w.date, args.from, args.to))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, args.limit || 20)
        .map(w => {
          const exs = (w.exercises || []).map(ex => {
            const sets = (ex.sets || []).filter(s => s.kg || s.reps)
              .map(s => (s.kg ? `${s.kg}×${s.reps || '?'}` : String(s.reps || ''))).join(' ');
            return `${ex.name}: ${sets}${oldVersionNote(w, ex, isOther)}`;
          }).join(' · ');
          return `${w.date} [${w.session || 'sesión'}] tonelaje ${workoutTonnage(w)} kg${w.notes ? ` (${w.notes})` : ''}\n  ${exs}`;
        });
      return rows.length ? rows.join('\n') : 'Sin sesiones de fuerza en ese rango.';
    }

    if (name === 'get_runs') {
      const rows = [...(db.runningLogs || [])]
        .filter(r => inRange(r.date, args.from, args.to))
        .filter(r => !args.type || r.type === args.type)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, args.limit || 20)
        .map(r => {
          const bits = [`${r.distance || 0} km`, fmtDur(r.duration || 0), fmtPace(r.pace)];
          if (r.hr) bits.push(`${r.hr} ppm`);
          if (r.elevation) bits.push(`${r.elevation} m+`);
          if (r.cadence) bits.push(`${r.cadence} ppm cadencia`);
          const splits = (r.splits || []).length
            ? `\n  parciales: ${r.splits.map(s => `km${s.km} ${fmtPace(s.pace)}`).join(' ')}` : '';
          return `${r.date} [${r.type || 'libre'}] ${bits.join(' · ')}${r.notes ? ` (${r.notes})` : ''}${splits}`;
        });
      return rows.length ? rows.join('\n') : 'Sin carreras en ese rango.';
    }

    if (name === 'get_body_logs') {
      const rows = [...(db.bodyLogs || [])]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, args.limit || 20)
        .map(l => {
          const { id, date, ...measures } = l;
          const ms = Object.entries(measures).map(([k, v]) => `${k} ${v}`).join(' · ');
          return `${date}: ${ms || '—'}`;
        });
      return rows.length ? rows.join('\n') : 'Sin registros corporales.';
    }

    if (name === 'get_domain_profile') {
      // El perfil se calcula con computeProfile(), la MISMA función que pinta la pantalla
      // de Perfil. Si el agente y la app dieran niveles distintos, el atleta creería que
      // uno de los dos miente — y tendría razón.
      const p = computeProfile(db, deps.ref || new Date());
      const wanted = String(args.domain || '').toLowerCase().trim();
      const doms = wanted ? p.domains.filter(d => d.id.toLowerCase() === wanted) : p.domains;
      if (!doms.length) return `Dominio desconocido "${args.domain}". Válidos: ${p.domains.map(d => d.id).join(', ')}.`;

      const L = [];
      if (!wanted) {
        L.push(`NIVEL GLOBAL: ${p.level > 0 ? `${ROMAN[p.level]} ${LEVEL_NAMES[p.level]}` : 'sin medir'}${p.provisional ? ` (PROVISIONAL — ${p.measured}/${p.total} dominios medidos; el que falta podría ser más bajo)` : ''}`);
        if (p.limitedBy) L.push(`LIMITANTE: ${p.limitedBy.name}${p.limitedBy.weakest ? ` — su métrica más baja es ${p.limitedBy.weakest.label}` : ''}`);
      }
      for (const d of doms) {
        L.push(`${d.name} — nivel ${d.level > 0 ? levelText(d.level, d) : '—'}${d.gate ? ' (dominio umbral: Suficiente no baja el global; por debajo lo limita a III o II)' : ''}${d.stale ? ' · CADUCADO, conviene repetir el test' : ''}${d.complete ? '' : ` · ${d.missing.length} métrica(s) sin medir`}`);
        for (const m of d.metrics) {
          const src = m.source === 'test' ? 'test' : m.source === 'derived' ? 'derivada del histórico' : 'sin medir';
          const age = m.days != null ? `, hace ${m.days} d` : '';
          L.push(`  ${m.label}: ${formatMetric(m)} → nivel ${m.level > 0 ? levelText(m.level, m) : '—'}${m.indicator ? ' (indicador: no cuenta para el nivel)' : ''} (${src}${age})`);
        }
      }
      const nt = nextTest(p);
      if (nt && !wanted) {
        const why = nt.reason === 'nunca' ? 'nunca se ha medido'
          : nt.reason === 'caducado' ? `caducado (${nt.domain.oldest} días)`
            : 'es el dominio limitante';
        L.push(`SIGUIENTE TEST RECOMENDADO: ${nt.domain.name} — ${why}.`);
      }
      L.push(CALIBRATION_NOTE);
      return L.join('\n');
    }

    if (name === 'get_next_prescription') {
      const phases = progFns.getPrograms ? progFns.getPrograms() : null;
      if (!phases || !Object.keys(phases).length) return 'No hay programa de fuerza cargado.';
      const program = progFns.getActiveProgram ? progFns.getActiveProgram() : undefined;
      return formatPrescriptions(prescriptions(db, phases, program, args.name), args.name);
    }

    if (name === 'get_program_detail') {
      const phases = progFns.getPrograms ? progFns.getPrograms() : null;
      if (!phases || !Object.keys(phases).length) return 'No hay programa de fuerza cargado.';
      const L = [];
      for (const [k, phase] of Object.entries(phases)) {
        L.push(`FASE ${k} — ${phase.name || ''}${phase.desc ? ` (${phase.desc})` : ''}`);
        for (const [sName, exercises] of Object.entries(phase.sessions || {})) {
          const exs = (exercises || []).map(exerciseText).join(' | ');
          // Un workout suele llamarse como su sesión: una vez basta.
          L.push(exs.startsWith(`${sName}: `) ? `  ${exs}` : `  ${sName}: ${exs}`);
        }
      }
      return L.join('\n');
    }

    return `ERROR: herramienta desconocida "${name}".`;
  };
}
