// Propuestas de cambio del plan que hace un agente por MCP (docs/PLAN-AGENTE-ENTRENADOR.md, D1):
// el agente propone, el atleta acepta o rechaza aquí. «Hoy» avisa en corto; Entrenar → Plan
// enseña cada propuesta entera con su porqué, su fuente y el diff, y el historial de versiones.

import { esc } from '../utils.js';
import { saveDB } from '../data.js';
import { reindexCustomPrograms, setActiveProgram } from '../programs.js';
import {
  pendingProposals, acceptProposal, rejectProposal, restorePlanSnapshot, planRevisions, restoreRevision,
} from '../plan-edit.js';
import { toast } from './toast.js';

const FUENTE = {
  evidencia: '<span class="evidence-tag evidence-tag--evidencia">Evidencia</span>',
  coach: '<span class="evidence-tag">Criterio de coach</span>',
  estimacion: '<span class="evidence-tag">Estimación</span>',
};
const TITULO = { edit: 'Ajuste del plan', plan: 'Plan nuevo', goal: 'Meta' };
const fecha = ms => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
const VISIBLES_HOY = 3;

let rechazando = null;   // id de la propuesta con el campo de motivo abierto

/** Aviso corto en «Hoy», o ''. */
export function proposalsAlertHtml(db) {
  const ps = pendingProposals(db);
  if (!ps.length) return '';
  const autores = [...new Set(ps.map(p => p.autor))].join(' y ');
  const lineas = ps.flatMap(p => p.resumen);
  return `<div class="dash-alert">
    <div class="dash-alert-title">${esc(autores)} te propone ${ps.length === 1 ? 'un cambio' : `${ps.length} cambios`} en el plan</div>
    <ul class="proposal-lines">${lineas.slice(0, VISIBLES_HOY).map(l => `<li>${esc(l)}</li>`).join('')}${lineas.length > VISIBLES_HOY ? `<li>y ${lineas.length - VISIBLES_HOY} más</li>` : ''}</ul>
    <p class="dash-alert-text">No cambia nada hasta que lo aceptes.</p>
    <div class="dash-alert-actions"><button type="button" class="btn btn--sm" data-proposals-open>Revisar</button></div>
  </div>`;
}

function cardHtml(p) {
  const rechazo = rechazando === p.id
    ? `<form class="proposal-reject" data-proposal-reject="${esc(p.id)}">
        <label class="field" for="propReject"><span class="field-label">¿Por qué no? (lo leerá ${esc(p.autor)})</span>
          <input id="propReject" name="motivo" type="text" maxlength="400" placeholder="Opcional: esa semana viajo, prefiero no tocar la sentadilla…"></label>
        <div class="goal-actions">
          <button type="submit" class="btn btn--secondary btn--sm">Rechazar</button>
          <button type="button" class="btn btn--ghost btn--sm" data-proposal="cancelar">Cancelar</button>
        </div>
      </form>`
    : `<div class="goal-actions">
        <button type="button" class="btn btn--sm" data-proposal="aceptar" data-id="${esc(p.id)}">Aceptar</button>
        <button type="button" class="btn btn--ghost btn--sm" data-proposal="rechazar" data-id="${esc(p.id)}">Rechazar</button>
      </div>`;
  return `<section class="panel proposal" aria-label="${esc(TITULO[p.tipo] || 'Propuesta')} de ${esc(p.autor)}">
    <p class="goal-eyebrow">${esc(TITULO[p.tipo] || 'Propuesta')} · ${esc(p.autor)} · ${esc(fecha(p.creada))}</p>
    <p class="proposal-why">${esc(p.motivo)}</p>
    ${FUENTE[p.fuente] || FUENTE.coach}
    <ul class="proposal-diff">${p.resumen.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
    ${rechazo}
  </section>`;
}

function historialHtml(db) {
  const revs = planRevisions(db).slice(0, 6);
  if (!revs.length) return '';
  return `<details class="panel proposal-history">
    <summary class="panel-title">Versiones del plan</summary>
    <ol class="proposal-revs" role="list">${revs.map(r => `<li class="proposal-rev">
      <span class="proposal-rev-main"><span class="review-name">${r.lane === 'running' ? 'Carrera' : 'Fuerza'} · antes del ${esc(fecha(r.ts))}</span>
      <span class="review-detail">${r.autor ? `Cambio de ${esc(r.autor)}` : 'Cambio'} · ${esc(r.nombre)}</span></span>
      <button type="button" class="btn btn--ghost btn--sm" data-proposal="volver" data-lane="${r.lane}" data-index="${r.index}">Volver a esta</button>
    </li>`).join('')}</ol>
    <p class="panel-note">Volver a una versión guarda la de ahora, así que también se puede deshacer.</p>
  </details>`;
}

/** Bloque de Entrenar → Plan: las pendientes y el historial de versiones. */
export function proposalsHtml(db) {
  const ps = pendingProposals(db);
  const hist = historialHtml(db);
  if (!ps.length && !hist) return '';
  return `<div class="goals proposals">${ps.map(cardHtml).join('')}${hist}</div>`;
}

function cambiado(db) {
  saveDB(db);
  reindexCustomPrograms(db);
  setActiveProgram(db.program);
  window.dispatchEvent(new CustomEvent('arete:programs-changed'));
}

/** Delegación de clics y envíos. Devuelve true si era suyo. */
export function handleProposalsEvent(e, db, rerender) {
  const form = e.target.closest?.('[data-proposal-reject]');
  if (e.type === 'submit' && form) {
    e.preventDefault();
    rejectProposal(db, form.dataset.proposalReject, new FormData(form).get('motivo') || '');
    rechazando = null;
    saveDB(db);
    toast('Propuesta rechazada.', 'info');
    rerender();
    return true;
  }
  const btn = e.target.closest?.('[data-proposal]');
  if (!btn || e.type !== 'click') return false;
  const accion = btn.dataset.proposal;
  if (accion === 'rechazar') { rechazando = btn.dataset.id; rerender(); document.getElementById('propReject')?.focus(); return true; }
  if (accion === 'cancelar') { rechazando = null; rerender(); return true; }
  if (accion === 'aceptar') {
    const r = acceptProposal(db, btn.dataset.id);
    if (r.error) { toast(r.error, 'error'); return true; }
    cambiado(db);
    rerender();
    toast('Plan actualizado.', 'success', {
      action: 'Deshacer',
      onAction: () => {
        restorePlanSnapshot(db, r.snapshot);
        const p = (db.planProposals || []).find(x => x.id === btn.dataset.id);
        if (p) { p.estado = 'pendiente'; delete p.resuelta; p.updatedAt = Date.now(); }
        cambiado(db);
        rerender();
      },
    });
    return true;
  }
  if (accion === 'volver') {
    const r = restoreRevision(db, btn.dataset.lane, Number(btn.dataset.index));
    if (r.error) { toast(r.error, 'error'); return true; }
    cambiado(db);
    rerender();
    toast('Has vuelto a esa versión. La anterior queda en el historial.', 'success');
    return true;
  }
  return false;
}
