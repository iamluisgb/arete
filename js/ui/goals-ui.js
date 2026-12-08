// Entrenar → Plan, arriba: la meta A, las fases de la temporada contadas hacia atrás, la
// proyección y la semana tipo (js/goals.js; propuesta de plan híbrido del 8-dic).
//
// Todo se pinta desde la db con un solo `goalsHtml(db)`; las acciones van por delegación
// (`handleGoalsClick`), como el resto de Entrenar → Plan. Las metas se sincronizan
// (`db.goals`, SYNC_KEYS) y se borran con tombstone.

import { esc, today } from '../utils.js';
import { saveDB, markDeleted } from '../data.js';
import { newUid } from '../sync/schema.js';
import {
  GOAL_TYPES, goalA, upcomingGoals, seasonPhases, currentPhase, weeksTo, limitingFit,
  projection, fmtTime, validateGoal,
} from '../goals.js';
import { typicalWeek } from '../interference.js';
import { PLAN_STRENGTH } from '../schedule.js';
import { ROMAN } from '../domains.js';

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

const LETRA = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

/** La semana tipo de los próximos 7 días: lo duro marcado. Recomendación: lo intenso, al principio. */
function semanaHtml(db) {
  let semana;
  try { semana = typicalWeek(db); } catch { return ''; }
  if (!semana.length) return '';
  const dias = [];
  const base = new Date(today() + 'T12:00:00');
  for (let i = 0; i < 7; i++) {
    const d = new Date(base); d.setDate(base.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const items = semana.filter(e => e.date === iso).map(e => {
      const fuerza = e.plan === PLAN_STRENGTH;
      const duro = fuerza ? e.heavyLegs : (e.quality || e.long);
      const letra = fuerza ? 'F' : e.long ? 'L' : e.quality ? 'C' : 'R';
      return `<span class="goal-day-chip goal-day-chip--${fuerza ? 'fuerza' : 'carrera'}${duro ? ' is-hard' : ''}" title="${esc(e.session)}">${letra}</span>`;
    }).join('') || '<span class="goal-day-chip goal-day-chip--libre">–</span>';
    dias.push(`<li class="goal-day"><span class="goal-day-letter">${LETRA[d.getDay()]}</span>${items}</li>`);
  }
  return `<section class="panel" aria-labelledby="goalWeekTitle">
    <h3 class="panel-title" id="goalWeekTitle">Tu semana tipo</h3>
    <p class="panel-note">Lo intenso al principio de la semana y el volumen suave al final: llegas fresco a lo duro y lo largo no estropea la fuerza.</p>
    <ol class="goal-week" role="list">${dias.join('')}</ol>
    <p class="panel-note">F fuerza · C calidad (series, ritmo) · L tirada larga · R rodaje. Con fondo oscuro, lo duro. Los días se cambian en Ajustes → Programación semanal.</p>
    ${etiqueta('coach')}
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
  const previa = (db.goals || []).find(x => x.id === id);
  const g = {
    ...(previa || {}),
    id: previa?.id || newUid(),
    nombre: String(f.get('nombre') || '').trim(),
    tipo,
    fecha: String(f.get('fecha') || ''),
    prioridad: String(f.get('prioridad') || 'A'),
    objetivo: tipo === 'carrera' ? String(f.get('objetivo') || '').trim() : '',
    distanciaKm: tipo === 'carrera' ? dist : null,
    desde: previa?.desde || today(),
  };
  const err = validateGoal(g);
  if (err) return err;
  g.uid = g.uid || g.id;
  g.updatedAt = Date.now();
  if (!Array.isArray(db.goals)) db.goals = [];
  // Solo una A: la nueva A pasa las demás a B.
  if (g.prioridad === 'A') {
    for (const o of db.goals) if (o.id !== g.id && o.prioridad === 'A') { o.prioridad = 'B'; o.updatedAt = g.updatedAt; }
  }
  db.goals = [...db.goals.filter(x => x.id !== g.id), g];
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
    db.goals = db.goals.filter(x => x.id !== id);
    markDeleted(db, g.uid || g.id, 'goals');
    saveDB(db);
    editando = null;
  }
  rerender();
  if (editando) document.getElementById('goalNombre')?.focus();
  return true;
}
