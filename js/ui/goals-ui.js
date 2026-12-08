// Entrenar → Plan, arriba: la meta A, las fases de la temporada contadas hacia atrás, la
// proyección y la semana tipo (js/goals.js; propuesta de plan híbrido del 8-dic).
//
// Todo se pinta desde la db con un solo `goalsHtml(db)`; las acciones van por delegación
// (`handleGoalsClick`), como el resto de Entrenar → Plan. Las metas se sincronizan
// (`db.goals`, SYNC_KEYS) y se borran con tombstone.

import { esc, today } from '../utils.js';
import { saveDB } from '../data.js';
import {
  GOAL_TYPES, goalA, upcomingGoals, seasonPhases, currentPhase, weeksTo, limitingFit,
  projection, fmtTime, upsertGoal, removeGoal,
} from '../goals.js';
import { typicalWeek, weekConflicts, runOverflow } from '../interference.js';
import { PLAN_STRENGTH, PLAN_RUNNING } from '../schedule.js';
import { getScheduleConfig } from '../schedule-config.js';
import { ROMAN } from '../domains.js';
import { getProgramById, getRunningPhases } from '../programs.js';
import { planStatus } from '../plan.js';

const DISTANCIAS = [[5, '5K'], [10, '10K'], [21.1, 'Media maratón'], [42.2, 'Maratón']];
let editando = null;   // null | 'nueva' | id de la meta

function fechaLarga(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
}
function fechaCorta(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
}
const etiqueta = (fuente) => (fuente === 'evidencia'
  ? '<span class="evidence-tag evidence-tag--evidencia">Evidencia</span>'
  : fuente === 'estimacion' ? '<span class="evidence-tag">Estimación</span>'
    : '<span class="evidence-tag">Criterio de coach</span>');

function detalle(g) {
  const partes = [fechaLarga(g.fecha)];
  if (g.tipo === 'carrera') {
    const d = DISTANCIAS.find(([km]) => km === Number(g.distanciaKm));
    partes.unshift(d ? d[1] : `${String(g.distanciaKm).replace('.', ',')} km`);
  }
  if (g.objetivo) partes.push(g.objetivo);
  return partes.join(' · ');
}

// ---- Formulario -------------------------------------------------------------------------------

function formHtml(g = {}) {
  const tipo = g.tipo || 'carrera';
  const dist = Number(g.distanciaKm) || 21.1;
  const conocida = DISTANCIAS.some(([km]) => km === dist);
  return `<form class="panel goal-form" data-goal-form="${esc(g.id || 'nueva')}" novalidate>
    <h3 class="panel-title">${g.id ? 'Editar meta' : 'Nueva meta'}</h3>
    <label class="field" for="goalNombre"><span class="field-label">Nombre</span>
      <input id="goalNombre" name="nombre" type="text" maxlength="60" value="${esc(g.nombre || '')}" placeholder="Media de Valencia"></label>
    <div class="goal-form-row">
      <label class="field" for="goalTipo"><span class="field-label">Tipo</span>
        <select id="goalTipo" name="tipo">${Object.entries(GOAL_TYPES).map(([k, v]) => `<option value="${k}"${k === tipo ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field" for="goalFecha"><span class="field-label">Fecha</span>
        <input id="goalFecha" name="fecha" type="date" value="${esc(g.fecha || '')}" min="${today()}"></label>
    </div>
    <div class="goal-form-row" data-goal-carrera${tipo === 'carrera' ? '' : ' hidden'}>
      <label class="field" for="goalDist"><span class="field-label">Distancia</span>
        <select id="goalDist" name="distancia">${DISTANCIAS.map(([km, n]) => `<option value="${km}"${km === dist ? ' selected' : ''}>${n}</option>`).join('')}<option value="otra"${conocida ? '' : ' selected'}>Otra</option></select></label>
      <label class="field" for="goalKm"${conocida ? ' hidden' : ''} data-goal-km><span class="field-label">Kilómetros</span>
        <input id="goalKm" name="km" type="number" inputmode="decimal" min="1" step="0.1" value="${conocida ? '' : dist}"></label>
      <label class="field" for="goalObjetivo"><span class="field-label">Tiempo objetivo</span>
        <input id="goalObjetivo" name="objetivo" type="text" inputmode="numeric" value="${esc(g.objetivo || '')}" placeholder="1:45:00"></label>
    </div>
    <label class="field" for="goalPrioridad"><span class="field-label">Prioridad</span>
      <select id="goalPrioridad" name="prioridad">${['A', 'B', 'C'].map(p => `<option value="${p}"${(g.prioridad || 'A') === p ? ' selected' : ''}>${p === 'A' ? 'A · la que ordena la temporada' : p === 'B' ? 'B · importante' : 'C · de paso'}</option>`).join('')}</select></label>
    <p class="field-error" data-goal-error hidden></p>
    <div class="goal-actions">
      <button type="submit" class="btn btn--sm">Guardar</button>
      <button type="button" class="btn btn--ghost btn--sm" data-goal="cancelar">Cancelar</button>
      ${g.id ? '<button type="button" class="btn btn--ghost btn--sm" data-goal="borrar">Quitar meta</button>' : ''}
    </div>
  </form>`;
}

// ---- Tarjetas ---------------------------------------------------------------------------------

function metaHtml(db, g) {
  const fit = limitingFit(db, g);
  const otras = upcomingGoals(db).filter(x => x.id !== g.id);
  const semanas = weeksTo(g);
  const limita = !fit ? '' : `<div class="goal-limit">
      <strong>Tu dominio más bajo: ${esc(fit.dominio.name)} (${ROMAN[fit.dominio.level] || fit.dominio.level})</strong>
      <span>${fit.trabaja ? 'Esta meta lo trabaja de lleno.' : 'Esta meta no lo trabaja: tu nivel no subirá con ella. Mantenlo con al menos una sesión a la semana.'}</span>
    </div>`;
  return `<section class="panel goal-card" aria-labelledby="goalTitle">
    <p class="goal-eyebrow">Meta A</p>
    <h3 class="goal-name" id="goalTitle">${esc(g.nombre)}</h3>
    <div class="goal-meta"><span>${esc(detalle(g))}</span><span>${semanas ? `faltan ${semanas} semana${semanas > 1 ? 's' : ''}` : 'esta semana'}</span></div>
    ${limita}
    ${otras.length ? `<ul class="goal-others">${otras.map(o => `<li><button type="button" class="goal-other" data-goal="editar" data-id="${esc(o.id)}">${esc(o.prioridad)} · ${esc(o.nombre)} · ${esc(fechaCorta(o.fecha))}</button></li>`).join('')}</ul>` : ''}
    <div class="goal-actions">
      <button type="button" class="btn btn--secondary btn--sm" data-goal="editar" data-id="${esc(g.id)}">Editar meta</button>
      <button type="button" class="btn btn--ghost btn--sm" data-goal="nueva">Añadir otra</button>
    </div>
  </section>`;
}

function fasesHtml(g) {
  const fases = seasonPhases(g);
  if (!fases.length) return '';
  const cur = currentPhase(g);
  const filas = fases.map(f => {
    if (f.id === 'evento') {
      return `<li class="goal-phase goal-phase--evento"><span class="goal-phase-name">${esc(f.nombre)}</span><span class="goal-phase-date">${esc(fechaCorta(f.desde))}</span></li>`;
    }
    const que = { base: 'Volumen suave de carrera y fuerza máxima: el sitio para subir tu dominio más bajo.',
      especifico: 'Ritmo de la meta y tiradas largas; la fuerza baja a mantenimiento.',
      taper: 'Menos volumen, la misma intensidad: llegar fresco.' }[f.id];
    const aqui = cur && cur.fase.id === f.id ? `<span class="goal-phase-now">Estás aquí · semana ${cur.semana} de ${cur.de}</span>` : '';
    return `<li class="goal-phase goal-phase--${f.id}"${f.actual ? ' aria-current="step"' : ''}>
      <span class="goal-phase-name">${esc(f.nombre)}</span><span class="goal-phase-date">${esc(fechaCorta(f.desde))} – ${esc(fechaCorta(f.hasta))}</span>
      <span class="goal-phase-desc">${que}</span>${aqui}</li>`;
  }).join('');
  return `<section class="panel" aria-labelledby="goalPhasesTitle">
    <h3 class="panel-title" id="goalPhasesTitle">Fases, desde la meta hacia atrás</h3>
    <ol class="goal-phases" role="list">${filas}</ol>
    <p class="panel-note">Las descargas las siguen poniendo tus programas, cada 4–6 semanas. Si pierdes semanas, la base encoge; el taper no se toca.</p>
    ${etiqueta('coach')}
  </section>`;
}

function proyeccionHtml(db, g) {
  const p = projection(db, g);
  if (!p) return '';
  const base = `${String(p.base.distance).replace('.', ',')} km en ${fmtTime(p.base.duration)} el ${fechaCorta(p.base.date)}`;
  let falta = '';
  if (p.diferencia != null) {
    const min = Math.round(Math.abs(p.diferencia) / 60);
    falta = p.diferencia > 30 ? ` Al objetivo (${esc(g.objetivo)}) le faltan ${min} min.`
      : p.diferencia < -30 ? ` Ya vas ${min} min por debajo del objetivo (${esc(g.objetivo)}).`
        : ` Justo en el objetivo (${esc(g.objetivo)}).`;
  }
  return `<section class="panel" aria-labelledby="goalProjTitle">
    <h3 class="panel-title" id="goalProjTitle">Proyección</h3>
    <p class="goal-proj">Con tu mejor carrera reciente (${esc(base)}), la meta sale en <strong class="mono">${fmtTime(p.segundos)}</strong>.${falta}</p>
    <p class="panel-note">Fórmula de Riegel sobre tus últimos 90 días: se revisa con cada carrera, no es una promesa.</p>
    ${etiqueta('estimacion')}
  </section>`;
}

const DIAS = [['L', 'Lunes'], ['M', 'Martes'], ['X', 'Miércoles'], ['J', 'Jueves'], ['V', 'Viernes'], ['S', 'Sábado'], ['D', 'Domingo']];

/** Qué es la sesión, en una palabra que quepa en la celda, y si es dura. */
function tipoSesion(e) {
  if (e.plan === PLAN_STRENGTH) return e.heavyLegs ? ['Pierna', 'pierna pesada', true] : ['Fuerza', '', false];
  if (e.long) return ['Larga', 'tirada larga', true];
  if (e.quality) return e.intervals ? ['Series', 'series', true] : ['Ritmo', 'ritmo', true];
  return ['Suave', 'rodaje suave', false];
}

/**
 * «Tu semana tipo»: lunes a domingo, una fila por carril. Lo que cae en cada
 * día de la semana son los siete días que vienen (un martes ya pasado enseña
 * el del martes que viene), así que es la semana que se va a entrenar, no una
 * plantilla teórica. Tocar una celda dice la sesión entera.
 */
function semanaHtml(db) {
  let semana, choques, desborde;
  try { semana = typicalWeek(db); choques = weekConflicts(db); desborde = runOverflow(db); } catch { return ''; }
  const cfg = getScheduleConfig(db);
  const hayCarrera = !!db.runningProgram;
  if (!semana.length && !hayCarrera) return '';
  const hoy = new Date(today() + 'T12:00:00');
  const hoyCol = (hoy.getDay() + 6) % 7;
  const porCol = semana.reduce((m, e) => {
    const d = new Date(e.date + 'T12:00:00');
    (m[`${e.plan}:${(d.getDay() + 6) % 7}`] ||= []).push(e);
    return m;
  }, {});
  const enChoque = new Set(choques.flatMap(c => [`${PLAN_STRENGTH}:${c.date}`, `${PLAN_RUNNING}:${c.runDate}`]));
  const cabecera = DIAS.map(([l, nombre], i) => `<span class="week-head${i === hoyCol ? ' is-today' : ''}" role="columnheader" aria-label="${nombre}${i === hoyCol ? ', hoy' : ''}">${l}</span>`).join('');
  const fila = (plan, nombre) => {
    const celdas = DIAS.map(([, dia], i) => {
      const es = porCol[`${plan}:${i}`] || [];
      if (!es.length) return '<span class="week-cell week-cell--libre" role="cell"></span>';
      const [corto, clase, duro] = tipoSesion(es[0]);
      const choque = es.some(e => enChoque.has(`${plan}:${e.date}`));
      const detalle = `${dia} · ${nombre}: ${es.map(e => e.session).join(' + ')}${clase ? ` · ${clase}` : ''}`;
      return `<button type="button" class="week-cell week-cell--${plan === PLAN_STRENGTH ? 'fuerza' : 'carrera'}${duro ? ' is-hard' : ''}${choque ? ' is-clash' : ''}" role="cell" data-week-cell="${esc(detalle)}" aria-label="${esc(detalle)}">${corto}</button>`;
    }).join('');
    return `<span class="week-lane" role="rowheader">${nombre}</span>${celdas}`;
  };
  const vacio = (texto) => `<span class="week-lane" role="rowheader">Carrera</span><span class="week-empty" role="cell">${texto}</span>`;
  const filaFuerza = cfg[PLAN_STRENGTH].anchors.length
    ? fila(PLAN_STRENGTH, 'Fuerza')
    : '<span class="week-lane" role="rowheader">Fuerza</span><span class="week-empty" role="cell">Sin días de fuerza. <a href="#ajustes/programacion">Elegir días</a></span>';
  const filaCarrera = !hayCarrera ? vacio('Añade un plan de carrera para verlo aquí.')
    : !cfg[PLAN_RUNNING].anchors.length ? vacio('Sin días de carrera. <a href="#ajustes/programacion">Elegir días</a>')
      : fila(PLAN_RUNNING, 'Carrera');
  const avisos = [
    desborde ? `<p class="week-warn">Tu plan de carrera tiene ${desborde.sesiones} sesiones esta semana y has elegido ${desborde.dias} días: ${desborde.sesiones - desborde.dias === 1 ? 'una se pasa' : `${desborde.sesiones - desborde.dias} se pasan`} a la semana siguiente y la semana del plan dura más de siete días. <a href="#ajustes/programacion">Añade un día</a></p>` : '',
    ...choques.map(c => `<p class="week-warn">${esc(c.text)} ${etiqueta(c.fuente)}</p>`),
  ].join('');
  return `<section class="panel" aria-labelledby="goalWeekTitle">
    <h3 class="panel-title" id="goalWeekTitle">Tu semana tipo</h3>
    <div class="week-grid" role="table" aria-label="Semana por carriles">
      <span class="week-lane" aria-hidden="true"></span>${cabecera}
      ${filaFuerza}
      ${filaCarrera}
    </div>
    <p class="week-detail" data-week-detail aria-live="polite">Toca un día para ver la sesión.</p>
    ${avisos}
    <p class="panel-note">Con fondo oscuro, lo duro: pierna pesada, series, ritmo y tirada larga. Mejor separados y al principio de la semana. Los días se cambian en <a href="#ajustes/programacion">Ajustes → Programación semanal</a>.</p>
    ${choques.length ? '' : etiqueta('coach')}
  </section>`;
}

const DIA_CORTO = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const diasDe = (anchors) => (anchors.length ? anchors.map(n => DIA_CORTO[n - 1]).join(' ') : 'sin días');

/**
 * «Tu plan»: los dos carriles del plan híbrido juntos, cada uno con su «Cambiar».
 * Por dentro siguen siendo dos planes (fuerza y carrera, cada uno con sus días);
 * aquí se ven y se cambian como una sola cosa. «Cambiar» abre la misma hoja que
 * el chip de contexto de cada modo, para que no haya dos formas de elegir.
 */
export function planPairHtml(db) {
  const cfg = getScheduleConfig(db);
  const fuerza = getProgramById(db.program || 'arete');
  let st = null;
  try { st = planStatus(db); } catch { /* sin bloque todavía */ }
  const fase = fuerza?.[String(db.phase)];
  // La descarga va aparte: «semana 1 de 6» como dice la hoja de plan, no «de 7».
  const semanaF = !st ? '' : st.kind === 'descarga' ? 'semana de descarga' : `semana ${st.week} de ${st.weeks}`;
  const filaF = `<li class="plan-pair-row">
      <div class="plan-pair-main"><span class="plan-pair-lane">Fuerza</span>
        <span class="plan-pair-name">${esc(fuerza?._meta?.name || 'Areté')} · Fase ${esc(ROMAN[db.phase] || db.phase)}${fase?.name ? ` · ${esc(fase.name)}` : ''}</span>
        <span class="plan-pair-meta">${semanaF ? `${esc(semanaF)} · ` : ''}<span class="plan-pair-days">${esc(diasDe(cfg[PLAN_STRENGTH].anchors))}</span></span></div>
      <button type="button" class="btn btn--ghost btn--sm" data-plan-pair="fuerza">Cambiar</button>
    </li>`;
  const carrera = db.runningProgram ? getProgramById(db.runningProgram) : null;
  const semanas = carrera ? Object.keys(getRunningPhases(db.runningProgram)) : [];
  const filaC = carrera
    ? `<li class="plan-pair-row">
      <div class="plan-pair-main"><span class="plan-pair-lane">Carrera</span>
        <span class="plan-pair-name">${esc(carrera._meta?.name || db.runningProgram)}</span>
        <span class="plan-pair-meta">semana ${esc(db.runningWeek || 1)} de ${semanas.length} · <span class="plan-pair-days">${esc(diasDe(cfg[PLAN_RUNNING].anchors))}</span></span></div>
      <button type="button" class="btn btn--ghost btn--sm" data-plan-pair="carrera">Cambiar</button>
    </li>`
    : `<li class="plan-pair-row">
      <div class="plan-pair-main"><span class="plan-pair-lane">Carrera</span>
        <span class="plan-pair-meta">Sin plan de carrera. Con uno, la semana se reparte en dos carriles y la descarga es compartida.</span></div>
      <button type="button" class="btn btn--secondary btn--sm" data-plan-pair="carrera">Añadir</button>
    </li>`;
  return `<section class="panel plan-pair" aria-labelledby="planPairTitle">
    <h3 class="panel-title" id="planPairTitle">Tu plan</h3>
    <ul class="plan-pair-list" role="list">${filaF}${filaC}</ul>
  </section>`;
}

/** Todo el bloque de metas para Entrenar → Plan. */
export function goalsHtml(db) {
  if (editando) {
    const g = editando === 'nueva' ? {} : (db.goals || []).find(x => x.id === editando) || {};
    return `<div class="goals">${formHtml(g)}</div>`;
  }
  const g = goalA(db);
  if (!g) {
    const otras = upcomingGoals(db);
    return `<div class="goals"><section class="panel goal-card goal-card--empty">
      <h3 class="panel-title">¿Hacia dónde vas?</h3>
      <p class="panel-note">Pon una meta con fecha (una carrera, un HYROX…) y el plan se ordena hacia ella: base, bloque específico y taper, contados hacia atrás.</p>
      ${otras.length ? `<p class="panel-note">Tienes ${otras.length} meta${otras.length > 1 ? 's' : ''} sin prioridad A: márcala como A para ordenar la temporada.</p>` : ''}
      <div class="goal-actions"><button type="button" class="btn btn--sm" data-goal="nueva">Añadir meta</button></div>
    </section>${semanaHtml(db)}</div>`;
  }
  return `<div class="goals">${metaHtml(db, g)}${fasesHtml(g)}${proyeccionHtml(db, g)}${semanaHtml(db)}</div>`;
}

// ---- Acciones ---------------------------------------------------------------------------------

function guardar(db, form) {
  const f = new FormData(form);
  const tipo = f.get('tipo');
  const dist = f.get('distancia') === 'otra' ? parseFloat(String(f.get('km')).replace(',', '.')) : Number(f.get('distancia'));
  const id = form.dataset.goalForm;
  const r = upsertGoal(db, {
    ...(id !== 'nueva' ? { id } : {}),
    nombre: String(f.get('nombre') || ''),
    tipo,
    fecha: String(f.get('fecha') || ''),
    prioridad: String(f.get('prioridad') || 'A'),
    objetivo: tipo === 'carrera' ? String(f.get('objetivo') || '') : '',
    distanciaKm: tipo === 'carrera' ? dist : null,
  });
  if (r.error) return r.error;
  saveDB(db);
  return null;
}

/** Delegación de clics y envíos del bloque. Devuelve true si era suyo. */
export function handleGoalsEvent(e, db, rerender) {
  const form = e.target.closest?.('[data-goal-form]');
  if (e.type === 'submit' && form) {
    e.preventDefault();
    const err = guardar(db, form);
    if (err) {
      const $e = form.querySelector('[data-goal-error]');
      $e.textContent = err;
      $e.hidden = false;
      return true;
    }
    editando = null;
    rerender();
    return true;
  }
  if (e.type === 'change' && form) {
    if (e.target.name === 'tipo') form.querySelector('[data-goal-carrera]').hidden = e.target.value !== 'carrera';
    if (e.target.name === 'distancia') form.querySelector('[data-goal-km]').hidden = e.target.value !== 'otra';
    return true;
  }
  const par = e.type === 'click' && e.target.closest?.('[data-plan-pair]');
  if (par) {
    // La misma hoja que el chip de contexto de cada modo (aunque el chip esté oculto).
    document.getElementById(par.dataset.planPair === 'fuerza' ? 'ctxChip' : 'runCtxChip')?.click();
    return true;
  }
  const celda = e.type === 'click' && e.target.closest?.('[data-week-cell]');
  if (celda) {
    const $d = celda.closest('.panel')?.querySelector('[data-week-detail]');
    if ($d) $d.textContent = celda.dataset.weekCell;
    celda.closest('.week-grid')?.querySelectorAll('.is-selected').forEach(x => x.classList.remove('is-selected'));
    celda.classList.add('is-selected');
    return true;
  }
  const btn = e.target.closest?.('[data-goal]');
  if (!btn || e.type !== 'click') return false;
  const accion = btn.dataset.goal;
  if (accion === 'nueva') editando = 'nueva';
  else if (accion === 'editar') editando = btn.dataset.id;
  else if (accion === 'cancelar') editando = null;
  else if (accion === 'borrar') {
    const id = form?.dataset.goalForm;
    const g = (db.goals || []).find(x => x.id === id);
    if (!g || !confirm(`¿Quitar «${g.nombre}»?`)) return true;
    removeGoal(db, id);
    saveDB(db);
    editando = null;
  }
  rerender();
  if (editando) document.getElementById('goalNombre')?.focus();
  return true;
}
