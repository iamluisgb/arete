// Entrenar → Plan: «La semana pasada» (cumplimiento con tolerancia) y «Carga» (dos carriles,
// dos unidades). «Hoy»: volver de un parón. Los datos salen de js/week-review.js.

import { esc } from '../utils.js';
import { lastWeekReview, weeklyLoad, comeback } from '../week-review.js';

const fechaCorta = iso => new Date(iso + 'T12:00:00').toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
const diaSemana = iso => new Date(iso + 'T12:00:00').toLocaleDateString('es', { weekday: 'short' }).replace('.', '');

const ICONO = {
  hecha: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="m5 12 5 5 9-10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  parcial: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor"/></svg>',
};

/** «La semana pasada»: cada sesión con su estado, y las que quedaron sin hacer. */
export function reviewHtml(db) {
  const r = lastWeekReview(db);
  if (!r || (!r.items.length && !r.previstas)) return '';
  const hechas = r.items.filter(i => i.estado === 'hecha').length;
  const parciales = r.items.length - hechas;
  const resumen = [`${hechas} hecha${hechas === 1 ? '' : 's'}`, parciales ? `${parciales} parcial${parciales === 1 ? '' : 'es'}` : '', r.sinHacer ? `${r.sinHacer} sin hacer` : '']
    .filter(Boolean).join(' · ');
  const filas = r.items.map(i => `<li class="review-row review-row--${i.estado}">
      <span class="review-day">${esc(diaSemana(i.date))}</span>
      <span class="review-main"><span class="review-name">${esc(i.nombre)}</span>${i.detalle ? `<span class="review-detail">${esc(i.detalle)}</span>` : ''}</span>
      <span class="review-state">${ICONO[i.estado]}${i.estado === 'hecha' ? 'Hecha' : 'Parcial'}</span>
    </li>`).join('');
  const sinHacer = r.sinHacer
    ? `<li class="review-row review-row--sin"><span class="review-day">—</span><span class="review-main"><span class="review-name">${r.sinHacer} de ${r.previstas} previstas sin hacer</span><span class="review-detail">No se arrastran: la cola sigue donde la dejaste.</span></span></li>`
    : '';
  return `<section class="panel" aria-labelledby="reviewTitle">
    <h3 class="panel-title" id="reviewTitle">La semana pasada · ${esc(fechaCorta(r.desde))} – ${esc(fechaCorta(r.hasta))}</h3>
    <p class="review-summary">${esc(resumen || 'Nada registrado')}</p>
    ${filas || sinHacer ? `<ol class="review-list" role="list">${filas}${sinHacer}</ol>` : ''}
    <p class="panel-note">Una carrera está hecha si se queda a ±20 % de lo planificado; una de fuerza, si tiene series en todos sus ejercicios.</p>
  </section>`;
}

function barras(semanas, clave, carril, etiqueta) {
  const max = Math.max(1, ...semanas.map(s => s[clave]));
  const desc = semanas.map(s => `${fechaCorta(s.weekStart)}: ${s[clave]}${s.deload ? ' (descarga)' : ''}`).join('; ');
  return `<div class="load-bars" role="img" aria-label="${esc(etiqueta)} por semana. ${esc(desc)}">
    ${semanas.map(s => `<span class="load-bar load-bar--${carril}${s.deload ? ' is-deload' : ''}" style="height:${Math.round((s[clave] / max) * 100)}%"></span>`).join('')}
  </div>
  <div class="load-axis" aria-hidden="true">${semanas.map(s => `<span>${s.deload ? 'D' : new Date(s.weekStart + 'T12:00:00').getDate()}</span>`).join('')}</div>`;
}

// La semana en curso no está terminada: compararla con semanas enteras daría «un 100 % menos»
// cada lunes. Se dice lo que llevas y cuál es tu media, sin porcentaje.
const llevas = (semanas, clave, unidad) => {
  const ult = semanas[semanas.length - 1][clave];
  const prev = semanas.slice(-5, -1).map(s => s[clave]);
  const media = Math.round(prev.reduce((a, b) => a + b, 0) / (prev.length || 1));
  return `Esta semana llevas ${ult} ${unidad}${media ? `; tu media de las 4 anteriores es ${media}` : ''}.`;
};

/** «Carga»: minutos de carrera y series de fuerza de las últimas 12 semanas, por separado. */
export function loadHtml(db) {
  const semanas = weeklyLoad(db, 12);
  const hayCarrera = semanas.some(s => s.runMin);
  const hayFuerza = semanas.some(s => s.sets);
  if (!hayCarrera && !hayFuerza) return '';
  return `<section class="panel" aria-labelledby="loadTitle">
    <h3 class="panel-title" id="loadTitle">Carga · 12 semanas</h3>
    <p class="panel-note">Dos carriles, dos unidades: el pulso no sabe cuánto pesan las pesas. D = semana de descarga.</p>
    ${hayCarrera ? `<div class="load-lane"><div class="load-head"><span class="load-name load-name--carrera">Carrera</span><span class="load-unit">minutos por semana</span></div>
      ${barras(semanas, 'runMin', 'carrera', 'Minutos de carrera')}
      <p class="load-now">${llevas(semanas, 'runMin', 'min')}</p></div>` : ''}
    ${hayFuerza ? `<div class="load-lane"><div class="load-head"><span class="load-name load-name--fuerza">Fuerza</span><span class="load-unit">series por semana</span></div>
      ${barras(semanas, 'sets', 'fuerza', 'Series de fuerza')}
      <p class="load-now">${llevas(semanas, 'sets', 'series')}</p></div>` : ''}
    <p class="panel-note">Sirve para ver si la carga sube poco a poco y si la descarga se nota. No predice lesiones: para eso se vigila la tirada más larga.</p>
  </section>`;
}

// ---- «Hoy»: volver de un parón ---------------------------------------------------------------

const DISMISS_KEY = 'areteComebackSeen';

/** Aviso de vuelta tras un parón, o ''. Respondido una vez, calla hasta el siguiente parón
 *  (la clave es la fecha del último entreno antes de él). */
export function comebackHtml(db) {
  const c = comeback(db);
  if (!c) return '';
  try { if (localStorage.getItem(DISMISS_KEY) === c.ultimo) return ''; } catch { /* sin almacenamiento */ }
  const tiempo = c.semanas >= 2 ? `${c.semanas} semanas` : `${c.dias} días`;
  return `<div class="dash-alert">
    <div class="dash-alert-title">Vuelves de ${tiempo} sin entrenar</div>
    <p class="dash-alert-text">No hace falta recuperar lo perdido. Elige cómo seguir con la carrera; la fuerza ya empieza bloque nuevo sola si el parón pasa de tres semanas.</p>
    <div class="dash-alert-actions">
      <button type="button" class="btn btn--sm" data-comeback="repetir">Repetir la semana ${c.repetir}</button>
      <button type="button" class="btn btn--ghost btn--sm" data-comeback="seguir">Seguir en la semana ${c.semana}</button>
    </div>
  </div>`;
}

/** Recuerda que ya se respondió a este parón. */
export function dismissComeback(db) {
  const c = comeback(db);
  if (!c) return;
  try { localStorage.setItem(DISMISS_KEY, c.ultimo); } catch { /* sin almacenamiento */ }
}
