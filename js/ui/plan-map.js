// Mapa del plan: el programa de fuerza entero en una línea de tiempo vertical
// (odd/tasks/planificacion.md · D8). Vive arriba de Entrenar → Plan.
//
// Una fila por fase con sus fechas proyectadas y un punto por semana; la
// descarga es una fila más baja entre fases. Las fases anteriores a la activa
// salen atenuadas y sin fechas: el plan no sabe si las hiciste (puedes haber
// empezado por la II), así que no lo afirma.
//
// Los datos salen de js/plan.js (planStatus, planTimeline, programBlocks); aquí
// solo se pinta. Las fechas son proyección y la nota lo dice: si pierdes una
// semana, todo se corre.

import { esc } from '../utils.js';
import { ROMAN } from '../constants.js';
import { planStatus, planTimeline, programBlocks, hybridWeeks } from '../plan.js';
import { getRunningPhases, getRunningProgram } from '../programs.js';

const roman = n => ROMAN[n - 1] || String(n);

/** '2026-11-03' → '3 nov' */
function fechaCorta(iso) {
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
}
const rango = (a, b) => `${fechaCorta(a)} → ${fechaCorta(b)}`;

/** Puntos de semana: hechos, el de la semana en curso y los que faltan. */
function puntos(total, hechas, enCurso) {
  return Array.from({ length: total }, (_, i) => {
    const cls = i < hechas ? ' is-done' : i === hechas && enCurso ? ' is-now' : '';
    return `<span class="plan-map-dot${cls}"></span>`;
  }).join('');
}

/** Cuántas semanas de los dos carriles se ven sin desplegar. */
const LANES_VISIBLE = 8;

/** Una fila de «Semana a semana»: fecha, fuerza y carrera, o la descarga compartida a lo ancho. */
function filaCarriles(w, i) {
  const fecha = `<span class="plan-lanes-date">${esc(fechaCorta(w.start))}</span>`;
  const cls = `plan-lanes-row${i === 0 ? ' is-current' : ''}${w.shared ? ' is-deload' : ''}`;
  const actual = i === 0 ? ' aria-current="true"' : '';
  if (w.shared) {
    return `<li class="${cls}"${actual}>${fecha}<span class="plan-lanes-cell plan-lanes-cell--span">Descarga · fuerza y carrera</span></li>`;
  }
  const celda = (c) => !c
    ? '<span class="plan-lanes-cell is-empty">—</span>'
    : `<span class="plan-lanes-cell${c.kind === 'descarga' ? ' is-deload' : ''}">${esc(c.label)}</span>`;
  return `<li class="${cls}"${actual}>${fecha}${celda(w.fuerza)}${celda(w.carrera)}</li>`;
}

/**
 * Los dos carriles semana a semana, o '' si no hay programa de carrera activo.
 * La descarga compartida ocupa las dos columnas.
 */
export function planLanesHtml(db, ref = new Date()) {
  if (!db?.runningProgram || !getRunningProgram(db.runningProgram)) return '';
  const semanas = hybridWeeks(db, { ref, runningPhases: getRunningPhases(db.runningProgram) });
  if (!semanas.length) return '';
  const cabecera = '<div class="plan-lanes-row plan-lanes-row--head" aria-hidden="true"><span></span><span>Fuerza</span><span>Carrera</span></div>';
  const vistas = semanas.slice(0, LANES_VISIBLE).map(filaCarriles).join('');
  const resto = semanas.slice(LANES_VISIBLE);
  const mas = resto.length
    ? `<details class="plan-lanes-more"><summary>Ver las ${semanas.length} semanas</summary>
        <ol class="plan-lanes-list" role="list" start="${LANES_VISIBLE + 1}">${resto.map((w, i) => filaCarriles(w, i + LANES_VISIBLE)).join('')}</ol></details>`
    : '';
  return `<section class="plan-lanes" aria-labelledby="planLanesTitle">
    <div class="plan-map-head"><h3 class="plan-map-title" id="planLanesTitle">Semana a semana</h3>
      <span class="plan-map-end">Fuerza y carrera</span></div>
    ${cabecera}
    <ol class="plan-lanes-list" role="list">${vistas}</ol>
    ${mas}
  </section>`;
}

// ── Por meses ───────────────────────────────────────────────────────────────
// El mismo plan proyectado semana a semana (hybridWeeks), agrupado por meses:
// la vista para ver de un golpe hasta cuándo dura cada fase y cuándo caen las
// descargas. Una semana es del mes en que cae su jueves (la regla ISO), así
// que cada mes tiene 4 o 5 columnas y las de un mes siempre miden lo mismo.

const DIA = 86400000;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const jueves = start => new Date(new Date(start + 'T12:00:00').getTime() + 3 * DIA);

/** Cuántos jueves tiene un mes: sus columnas. */
function semanasDelMes(y, m) {
  let n = 0;
  for (let d = new Date(y, m, 1, 12); d.getMonth() === m; d = new Date(d.getTime() + DIA)) {
    if (d.getDay() === 4) n++;
  }
  return n;
}

/** Tramos seguidos de un carril dentro de un mes: misma clave, semanas contiguas. */
function tramos(semanas, carril, clave) {
  const out = [];
  for (const w of semanas) {
    const c = w[carril];
    if (!c) continue;
    const k = clave(c);
    const prev = out[out.length - 1];
    if (prev && prev.key === k && prev.to === w.col - 1) {
      prev.to = w.col;
      prev.items.push(c);
      prev.current ||= w.index === 0;
    } else {
      out.push({ key: k, from: w.col, to: w.col, items: [c], kind: c.kind, current: w.index === 0 });
    }
  }
  return out;
}

/**
 * Las semanas de hybridWeeks agrupadas por mes, con sus tramos de fuerza y de
 * carrera ya fundidos. Pura: los tests la usan sin DOM.
 * @returns {Array<{ key, year, month, cols, current, fuerza: Array, carrera: Array }>}
 */
export function planMonths(semanas, names = {}) {
  const meses = new Map();
  semanas.forEach((w, index) => {
    const j = jueves(w.start);
    const key = iso(j).slice(0, 7);
    if (!meses.has(key)) {
      meses.set(key, { key, year: j.getFullYear(), month: j.getMonth(), cols: semanasDelMes(j.getFullYear(), j.getMonth()), weeks: [] });
    }
    meses.get(key).weeks.push({ ...w, index, col: Math.floor((j.getDate() - 1) / 7) + 1 });
  });
  return [...meses.values()].map(m => ({
    key: m.key, year: m.year, month: m.month, cols: m.cols,
    current: m.weeks.some(w => w.index === 0),
    fuerza: tramos(m.weeks, 'fuerza', c => `${c.kind}:${c.phase}`).map(t => ({
      ...t,
      label: t.kind === 'descarga' ? 'Descarga' : `${roman(t.items[0].phase)} ${names[t.items[0].phase] || ''}`.trim(),
      short: t.kind === 'descarga' ? 'Desc.' : roman(t.items[0].phase),
    })),
    carrera: tramos(m.weeks, 'carrera', c => c.kind).map(t => {
      const a = t.items[0].week, b = t.items[t.items.length - 1].week;
      const label = t.kind === 'descarga' ? 'Descarga' : (a === b ? `Sem ${a}` : `Sem ${a}–${b}`);
      return { ...t, weekFrom: a, weekTo: b, label, short: t.kind === 'descarga' ? 'Desc.' : `S${a}` };
    }),
  }));
}

const MES = new Intl.DateTimeFormat('es', { month: 'long' });
const MES_CORTO = new Intl.DateTimeFormat('es', { month: 'short' });
const nombreMes = (m, fmt) => fmt.format(new Date(m.year, m.month, 15)).replace('.', '');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que dice la fila a un lector de pantalla: la rejilla es solo dibujo. */
function resumenMes(m, conCarrera) {
  const n = r => plural(r.to - r.from + 1, 'semana', 'semanas');
  const f = r => r.kind === 'descarga' ? `descarga, ${n(r)}` : `fase ${r.label}, ${n(r)}`;
  const c = r => r.kind === 'descarga' ? `descarga, ${n(r)}`
    : (r.weekFrom === r.weekTo ? `semana ${r.weekFrom} del plan` : `semanas ${r.weekFrom} a ${r.weekTo} del plan`);
  const partes = [`Fuerza: ${m.fuerza.length ? m.fuerza.map(f).join('; ') : 'nada'}`];
  if (conCarrera) partes.push(`Carrera: ${m.carrera.length ? m.carrera.map(c).join('; ') : 'nada'}`);
  return `${nombreMes(m, MES)} de ${m.year}. ${partes.join('. ')}.`;
}

function carril(tr, cols, tipo) {
  const segs = tr.map(r => {
    // Una columna son ~45 px a 320: ahí no cabe «III Definición Máxima», cabe «III».
    const span = r.to - r.from + 1;
    const cls = `plan-months-seg${span === 1 ? ' is-short' : ''}${r.kind === 'descarga' ? ' is-deload' : ''}${r.current ? ' is-current' : ''}`;
    return `<span class="${cls}" style="grid-column:${r.from} / span ${span}">${esc(span === 1 ? r.short : r.label)}</span>`;
  }).join('');
  return `<div class="plan-months-lane plan-months-lane--${tipo}${cols === 4 ? ' is-4w' : ''}">${segs}</div>`;
}

/** La vista «Por meses», o '' si no hay nada proyectado. */
export function planMonthsHtml(db, ref = new Date()) {
  const conCarrera = !!(db?.runningProgram && getRunningProgram(db.runningProgram));
  const semanas = hybridWeeks(db, { ref, runningPhases: conCarrera ? getRunningPhases(db.runningProgram) : null });
  if (!semanas.length) return '';
  const names = Object.fromEntries(programBlocks(db).map(b => [b.id, b.name]));
  const meses = planMonths(semanas, names);
  const hoyAnio = new Date(typeof ref === 'string' ? ref + 'T12:00:00' : ref).getFullYear();
  const filas = meses.map((m, i) => {
    // El año solo donde cambia: en el primer mes si no es el de hoy, y en cada enero.
    const anio = (i === 0 && m.year !== hoyAnio) || (i > 0 && m.month === 0)
      ? `<span class="plan-months-year">${m.year}</span>` : '';
    return `<li class="plan-months-row${m.current ? ' is-current' : ''}"${m.current ? ' aria-current="date"' : ''}>
      <span class="plan-months-label" aria-hidden="true">${esc(nombreMes(m, MES_CORTO))}${anio}</span>
      <span class="sr-only">${esc(resumenMes(m, conCarrera))}</span>
      <div class="plan-months-lanes" aria-hidden="true">${carril(m.fuerza, m.cols, 'fuerza')}${conCarrera && m.carrera.length ? carril(m.carrera, m.cols, 'carrera') : ''}</div>
    </li>`;
  }).join('');
  // Con un solo carril no hay nada que distinguir: la fecha de fin ya la da «Tu plan».
  const leyenda = conCarrera
    ? '<span class="plan-map-end"><span class="plan-months-key plan-months-key--fuerza">Fuerza</span><span class="plan-months-key plan-months-key--carrera">Carrera</span></span>'
    : '';
  return `<section class="plan-months" aria-labelledby="planMonthsTitle">
    <div class="plan-map-head"><h3 class="plan-map-title" id="planMonthsTitle">Por meses</h3>${leyenda}</div>
    <ol class="plan-months-list" role="list">${filas}</ol>
  </section>`;
}

/**
 * HTML del mapa, o '' si el programa activo no tiene fases.
 * @param {Object} db
 * @param {Date|string} [ref]
 */
export function planMapHtml(db, ref = new Date()) {
  const st = planStatus(db, ref);
  if (!st) return '';
  const blocks = programBlocks(db);
  const tl = planTimeline(db, ref);
  const ultimo = tl[tl.length - 1];

  const filas = [];
  for (const b of blocks) {
    if (b.id < st.phase) {
      filas.push(`<li class="plan-map-row is-past">
        <button type="button" class="plan-map-phase" data-map-phase="${b.id}">
          <span class="plan-map-num" aria-hidden="true">${roman(b.id)}</span>
          <span class="plan-map-main"><span class="plan-map-name">${esc(b.name)}</span>
          <span class="plan-map-meta">${b.weeks} semanas</span></span>
        </button></li>`);
      continue;
    }
    const carga = tl.find(t => t.phase === b.id && t.kind === 'carga');
    const descarga = tl.find(t => t.phase === b.id && t.kind === 'descarga');
    const actual = b.id === st.phase;

    // Fila de la fase. En la activa, los puntos dicen dónde estás; si ya estás
    // en la descarga, la carga está toda hecha y su tramo no viene en el timeline.
    const hechas = actual ? (st.kind === 'descarga' ? b.weeks : st.week - 1) : 0;
    const enCurso = actual && st.kind === 'carga';
    const fechas = carga ? rango(carga.start, carga.end) : 'hecha';
    const estado = actual
      ? (st.kind === 'carga' ? `Semana ${st.week} de ${b.weeks}` : 'Carga hecha')
      : `${b.weeks} semanas`;
    const vuelta = actual && st.cycle > 1 ? ` · ${st.cycle}ª vuelta` : '';
    filas.push(`<li class="plan-map-row${actual ? ' is-current' : ''}"${enCurso ? ' aria-current="step"' : ''}>
      <button type="button" class="plan-map-phase" data-map-phase="${b.id}">
        <span class="plan-map-num" aria-hidden="true">${roman(b.id)}</span>
        <span class="plan-map-main">
          <span class="plan-map-name">${esc(b.name)}</span>
          <span class="plan-map-meta">${esc([estado + vuelta, carga ? fechas : ''].filter(Boolean).join(' · '))}</span>
          <span class="plan-map-dots" aria-hidden="true">${puntos(b.weeks, hechas, enCurso)}</span>
        </span>
        ${enCurso ? '<span class="plan-map-now">Ahora</span>' : ''}
      </button></li>`);

    if (b.deload && descarga) {
      const ahora = actual && st.kind === 'descarga';
      filas.push(`<li class="plan-map-row plan-map-row--deload${ahora ? ' is-current' : ''}"${ahora ? ' aria-current="step"' : ''}>
        <span class="plan-map-deload">
          <span class="plan-map-name">Descarga</span>
          <span class="plan-map-meta">${esc(rango(descarga.start, descarga.end))}</span>
          ${ahora ? '<span class="plan-map-now">Ahora</span>' : ''}
        </span></li>`);
    }
  }

  const fin = ultimo ? `Termina hacia el ${fechaCorta(ultimo.end)}` : '';
  // Con carrera activa, el plan son dos carriles: primero la vista semana a
  // semana de los dos y después las fases de fuerza.
  const carriles = planLanesHtml(db, ref);
  const meses = planMonthsHtml(db, ref);
  return `${meses}${carriles}<section class="plan-map" aria-labelledby="planMapTitle">
    <div class="plan-map-head">
      <h3 class="plan-map-title" id="planMapTitle">${carriles ? 'Fases de fuerza' : 'Tu plan'}</h3>
      ${fin ? `<span class="plan-map-end">${esc(fin)}</span>` : ''}
    </div>
    <ol class="plan-map-list" role="list">${filas.join('')}</ol>
    <p class="plan-map-note">Las fechas se recalculan con cada entreno: una semana se cierra al hacer sus sesiones, y si pierdes una, todo se corre. Toca una fase para ver sus sesiones.</p>
  </section>`;
}
