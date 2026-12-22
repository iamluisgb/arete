// ── Exercise inline timer ────────────────────────────────
import { esc } from '../utils.js';
import { playAlarm } from './timer.js';
import { beep, vibrate, getAudioCtx } from './audio.js';
import { pictHtml, tipFor } from './exercise-pict.js';

let activeExTimer = null;
let lastBeepSec = -1;
let wakeLock = null;

const PREP_SEC = 3;          // cuenta atrás de preparación antes de la ronda 1
const REST_ADJ_MIN = 0;      // el descanso ajustable no baja de aquí

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch (e) { }
}

function releaseWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

function exBeepWork() { beep(1200, 150); setTimeout(() => beep(1200, 150), 200); vibrate([200, 100, 200]); }
function exBeepRest() { beep(440, 500); vibrate(500); }
function exBeepDone() { playAlarm(); vibrate([200, 100, 200, 100, 400]); }

export function exFmtTime(seconds) {
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function parseDurationStr(str) {
  if (!str) return 0;
  const s = str.toLowerCase().replace(/\s/g, '');
  let total = 0;
  const hm = s.match(/(\d+)h/); if (hm) total += parseInt(hm[1]) * 3600;
  const mm = s.match(/(\d+)min/); if (mm) total += parseInt(mm[1]) * 60;
  const sm = s.match(/(\d+)s(?!e)/); if (sm) total += parseInt(sm[1]);
  if (total === 0) total = parseInt(s) || 0;
  return total;
}

function _exWorkSec(repsStr) {
  if (!repsStr) return 0;
  const s = String(repsStr).toLowerCase().replace(/\s/g, '');
  return /\d+(s|min|h)/.test(s) ? parseDurationStr(s) : 0;
}

/**
 * Segundos de trabajo de un subejercicio de HIIT. El schema admite DOS formas de
 * expresar tiempo — `duration` ("1min") y `reps` en formato tiempo ("30s") — y
 * antes solo se leía `reps`: los bloques por `duration` (HIIT-2 de Areté, y los que
 * genera Quirón) se quedaban sin cuenta atrás y había que tocar "Hecho" a mano.
 * @returns {number} 0 si el ejercicio va por repeticiones (avance manual)
 */
export function _subExWorkSec(e) {
  if (!e) return 0;
  return parseDurationStr(e.duration) || _exWorkSec(e.reps);
}

/** Un paso de descanso dentro de la ronda (`isRest`), no un ejercicio. */
export function _isRestStep(e) { return !!e?.isRest; }

/** Etiqueta de objetivo de un subejercicio, tal como se ve en la fila. */
export function _subExLabel(e) {
  if (!e) return '';
  if (e.duration) return String(e.duration);
  if (e.reps == null || e.reps === '') return '';
  return e.perSide ? `${e.reps}×c/lado` : `${e.reps}`;
}

export function buildTimerConfig(mode, ex) {
  if (mode === 'interval') {
    const onSec = parseDurationStr(ex.on);
    const offSec = parseDurationStr(ex.off);
    const totalSec = parseDurationStr(ex.duration);
    const roundDur = onSec + offSec;
    const rounds = roundDur > 0 ? Math.ceil(totalSec / roundDur) : 1;
    const phases = [];
    for (let r = 0; r < rounds; r++) {
      phases.push({ type: 'work', duration: onSec, label: ex.name, round: r + 1 });
      phases.push({ type: 'rest', duration: offSec, label: 'Descanso', round: r + 1 });
    }
    return { phases, totalRounds: rounds, type: 'phased' };
  }
  if (mode === 'tabata') {
    const rounds = ex.rounds || [];
    const phases = [];
    for (let r = 0; r < 8; r++) {
      phases.push({ type: 'work', duration: 20, label: rounds[r] || ex.name, round: r + 1 });
      if (r < 7) phases.push({ type: 'rest', duration: 10, label: 'Descanso', round: r + 1 });
    }
    return { phases, totalRounds: 8, type: 'phased' };
  }
  if (mode === 'emom') {
    const totalSec = parseDurationStr(ex.duration);
    const totalMin = Math.max(1, Math.floor(totalSec / 60));
    const phases = [];
    for (let m = 0; m < totalMin; m++) {
      phases.push({ type: 'work', duration: 60, label: `Minuto ${m + 1}`, round: m + 1 });
    }
    return { phases, totalRounds: totalMin, type: 'phased' };
  }
  if (mode === 'amrap') {
    const totalSec = parseDurationStr(ex.duration);
    return { phases: [{ type: 'neutral', duration: totalSec, label: ex.name, round: 1 }], totalRounds: 0, type: 'countdown-manual' };
  }
  if (mode === 'rounds') {
    const restSec = parseDurationStr(ex.rest);
    const count = ex.count || 0;
    if (ex.exercises && ex.exercises.length > 0) {
      return { type: 'hiit-rounds', exercises: ex.exercises, rounds: count, restDuration: restSec, isCircuit: true };
    }
    return { phases: [], totalRounds: count, restDuration: restSec, type: 'manual-rounds' };
  }
  // workout mode — guided rounds with variable exercises per round
  if (mode === 'workout' && ex.rounds && ex.rounds.length > 0) {
    const allRounds = ex.rounds;
    return {
      type: 'hiit-rounds',
      exercises: allRounds[0].exercises,
      roundExercises: allRounds.map(r => r.exercises || []),
      rounds: allRounds.length,
      restDuration: parseDurationStr(ex.rest) || 0,
    };
  }
  // result (structured HIIT) — guided rounds with checklist
  if (ex.exercises && ex.exercises.length > 0) {
    return {
      type: 'hiit-rounds',
      exercises: ex.exercises,
      rounds: ex.rounds || 1,
      restDuration: parseDurationStr(ex.rest)
    };
  }
  // result (HIIT) — stopwatch
  return { phases: [], totalRounds: 0, type: 'stopwatch' };
}

/**
 * Panel de trabajo de un HIIT guiado. Fuente única: antes existía duplicado en
 * renderExTimerUI (ronda 1) y en _rebuildHiitWorkUI (rondas siguientes), y solo uno
 * de los dos recibía cada mejora.
 */
function _hiitWorkHTML(config, round, exIdx) {
  const { exercises, rounds } = config;
  const timerCls = config.isCircuit ? 'circuit-work' : 'hiit-work';
  const active = exercises[exIdx];
  const isRest = _isRestStep(active);
  const exItems = exercises.map((e, idx) => {
    const cls = (idx < exIdx ? ' done' : (idx === exIdx ? ' active' : '')) + (_isRestStep(e) ? ' rest-step' : '');
    return `<div class="hiit-ex-item${cls}" data-ex-item="${idx}"><span class="hiit-ex-name">${esc(e.name)}</span><span class="hiit-ex-reps">${esc(_subExLabel(e))}</span></div>`;
  }).join('');
  // El pictograma del ejercicio activo: en fuerza el runner ya lo muestra, y aquí
  // sirve además de indicador de "qué toca" sin tener que leer la lista.
  const illus = isRest ? '' : pictHtml(active?.name || '');   // '' si no hay match fiable
  return `<div class="ex-timer ${timerCls}${isRest ? ' step-rest' : ''}">
    ${_hiitDotsSVG(round, rounds)}
    <div class="ex-timer-phase">RONDA ${round} / ${rounds}<span class="hiit-session-elapsed">0:00</span></div>
    <div class="ex-timer-display">0:00</div>
    <div class="hiit-illus">${illus}</div>
    <div class="hiit-ex-list">${exItems}</div>
    <div class="ex-timer-actions">
      <button class="hiit-ex-btn">${isRest ? 'Saltar descanso' : `Hecho (${exIdx + 1}/${exercises.length})`}</button>
      <button class="ex-timer-stop">II Pausar</button>
    </div>
  </div>`;
}

function _hiitDotsSVG(currentRound, totalRounds) {
  const dots = Array.from({ length: totalRounds }, (_, i) => {
    const cls = i < currentRound - 1 ? 'hrd filled' : 'hrd';
    return `<span class="${cls}" aria-hidden="true"></span>`;
  }).join('');
  return `<div class="hiit-rounds-dots" aria-label="Ronda ${currentRound} de ${totalRounds}">${dots}</div>`;
}

function renderExTimerUI(zone) {
  if (!activeExTimer) return;
  const { config } = activeExTimer;
  const t = config.type;

  if (t === 'phased') {
    const phase = config.phases[activeExTimer.phaseIdx];
    const cls = phase.type;
    zone.innerHTML = `<div class="ex-timer ${cls}">
      <div class="ex-timer-phase">${phase.type === 'work' ? 'Work' : 'Rest'}</div>
      <div class="ex-timer-display">${exFmtTime(phase.duration)}</div>
      <div class="ex-timer-round">R${phase.round} / ${config.totalRounds}</div>
      <div class="ex-timer-label">${esc(phase.label)}</div>
      <div class="ex-timer-bar"><div class="ex-timer-bar-fill" style="width:100%"></div></div>
      <div class="ex-timer-actions"><button class="ex-timer-stop">II Pausar</button></div>
    </div>`;
  } else if (t === 'countdown-manual') {
    const phase = config.phases[0];
    zone.innerHTML = `<div class="ex-timer neutral">
      <div class="ex-timer-phase">AMRAP</div>
      <div class="ex-timer-display">${exFmtTime(phase.duration)}</div>
      <div class="ex-timer-round">Rondas: <strong>0</strong></div>
      <div class="ex-timer-bar"><div class="ex-timer-bar-fill" style="width:100%"></div></div>
      <div class="ex-timer-actions"><button class="ex-timer-round-btn">Ronda ✓</button><button class="ex-timer-stop">II Pausar</button></div>
    </div>`;
  } else if (t === 'manual-rounds') {
    zone.innerHTML = `<div class="ex-timer neutral">
      <div class="ex-timer-phase">Circuito</div>
      <div class="ex-timer-display">0:00</div>
      <div class="ex-timer-round">Rondas: <strong>0</strong>${config.totalRounds > 0 ? ` / ${config.totalRounds}` : ''}</div>
      <div class="ex-timer-actions"><button class="ex-timer-round-btn">Ronda ✓</button><button class="ex-timer-stop">II Pausar</button></div>
    </div>`;
  } else if (t === 'hiit-rounds') {
    zone.innerHTML = _hiitWorkHTML(config, 1, 0);
    activeExTimer.hiitCurrentRound = 1;
    activeExTimer.hiitCurrentExIdx = 0;
    activeExTimer.exWorkInterval = null;
    activeExTimer.exWorkStartedAt = null;
    setTimeout(() => {
      if (!activeExTimer) return;
      const z = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
      if (z) _startExWorkCountdown(z);
    }, 0);
  } else {
    zone.innerHTML = `<div class="ex-timer neutral">
      <div class="ex-timer-phase">Tiempo</div>
      <div class="ex-timer-display">0:00</div>
      <div class="ex-timer-actions"><button class="ex-timer-stop">II Pausar</button></div>
    </div>`;
  }
}

function updateExTimerDisplay() {
  if (!activeExTimer || activeExTimer.prepping) return;
  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;
  const display = zone.querySelector('.ex-timer-display');
  const barFill = zone.querySelector('.ex-timer-bar-fill');
  if (!display) return;

  const { config } = activeExTimer;
  const t = config.type;

  if (t === 'phased') {
    const phase = config.phases[activeExTimer.phaseIdx];
    if (!phase) return;
    const elapsed = Math.floor((Date.now() - activeExTimer.phaseStartedAt) / 1000);
    const remaining = Math.max(0, phase.duration - elapsed);
    display.textContent = exFmtTime(remaining);
    if (barFill) barFill.style.width = `${(remaining / phase.duration) * 100}%`;
  } else if (t === 'countdown-manual') {
    const phase = config.phases[0];
    const elapsed = Math.floor((Date.now() - activeExTimer.startedAt) / 1000);
    const remaining = Math.max(0, phase.duration - elapsed);
    display.textContent = exFmtTime(remaining);
    if (barFill) barFill.style.width = `${(remaining / phase.duration) * 100}%`;
  } else {
    if (activeExTimer.resting) return;
    const elapsed = Math.floor((Date.now() - activeExTimer.startedAt) / 1000);
    display.textContent = exFmtTime(elapsed);
  }

  if (config.type === 'hiit-rounds') {
    const sessionEl = zone.querySelector('.hiit-session-elapsed');
    if (sessionEl) {
      const sessionSec = Math.floor((Date.now() - activeExTimer.startedAt) / 1000);
      sessionEl.textContent = exFmtTime(sessionSec);
    }
  }
}

function tickExTimer() {
  if (!activeExTimer || activeExTimer.prepping) return;
  const { config } = activeExTimer;
  const t = config.type;

  updateExTimerDisplay();

  if (t === 'phased') {
    const phase = config.phases[activeExTimer.phaseIdx];
    if (!phase) return;
    const elapsed = Math.floor((Date.now() - activeExTimer.phaseStartedAt) / 1000);
    const remaining = phase.duration - elapsed;

    if (remaining <= 3 && remaining > 0 && remaining !== lastBeepSec) {
      lastBeepSec = remaining;
      beep(660 + (3 - remaining) * 220, 100);
    }

    if (remaining <= 0) {
      advanceExPhase();
    }
  } else if (t === 'countdown-manual') {
    const phase = config.phases[0];
    const elapsed = Math.floor((Date.now() - activeExTimer.startedAt) / 1000);
    const remaining = phase.duration - elapsed;

    if (remaining <= 3 && remaining > 0 && remaining !== lastBeepSec) {
      lastBeepSec = remaining;
      beep(660 + (3 - remaining) * 220, 100);
    }

    if (remaining <= 0) {
      stopExTimer(true);
    }
  }
}

function advanceExPhase() {
  if (!activeExTimer) return;
  const { config } = activeExTimer;
  activeExTimer.phaseIdx++;
  lastBeepSec = -1;

  if (activeExTimer.phaseIdx >= config.phases.length) {
    stopExTimer(true);
    return;
  }

  const newPhase = config.phases[activeExTimer.phaseIdx];
  activeExTimer.phaseStartedAt = Date.now();

  if (newPhase.type === 'work') exBeepWork();
  else exBeepRest();

  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;
  const timer = zone.querySelector('.ex-timer');
  if (timer) {
    timer.className = `ex-timer ${newPhase.type}`;
    const phaseEl = timer.querySelector('.ex-timer-phase');
    if (phaseEl) phaseEl.textContent = newPhase.type === 'work' ? 'Work' : 'Rest';
    const roundEl = timer.querySelector('.ex-timer-round');
    if (roundEl) roundEl.textContent = `R${newPhase.round} / ${config.totalRounds}`;
    const labelEl = timer.querySelector('.ex-timer-label');
    if (labelEl) labelEl.textContent = newPhase.label;
  }
}

export function isExTimerActive() { return activeExTimer !== null; }

export function startExTimer(exIdx, mode, ex) {
  if (activeExTimer) stopExTimer(false);

  const zone = document.querySelector(`.ex-timer-zone[data-ex="${exIdx}"]`);
  const btn = document.querySelector(`[data-ex-timer="${exIdx}"]`);
  if (!zone) return;
  if (btn) btn.style.display = 'none';

  const config = buildTimerConfig(mode, ex);

  activeExTimer = {
    exIdx, mode, config,
    startedAt: Date.now(),
    phaseIdx: 0,
    phaseStartedAt: Date.now(),
    roundCount: 0,
    interval: setInterval(tickExTimer, 250),
    paused: false,
    pausedAt: null,
  };
  lastBeepSec = -1;

  requestWakeLock();
  getAudioCtx().resume();

  // Un HIIT guiado no puede empezar a contar mientras el móvil está en la mano:
  // 3-2-1 con el primer ejercicio en pantalla, y el reloj de sesión arranca después.
  if (config.type === 'hiit-rounds') {
    document.body.classList.add('hiit-focus');
    _startHiitPrep(zone);
    return;
  }

  renderExTimerUI(zone);
  if (config.type === 'phased' && config.phases[0]?.type === 'work') {
    exBeepWork();
  }
}

/** Cuenta atrás de preparación. Al acabar (o al saltarla) arranca la ronda 1. */
function _startHiitPrep(zone) {
  if (!activeExTimer) return;
  const first = activeExTimer.config.exercises?.[0];
  activeExTimer.prepping = true;
  let left = PREP_SEC;

  const paint = () => {
    zone.innerHTML = `<div class="ex-timer hiit-prep">
      <div class="ex-timer-phase">PREPÁRATE</div>
      <div class="hiit-prep-count">${left}</div>
      <div class="hiit-illus">${pictHtml(first?.name || '')}</div>
      <div class="hiit-prep-next">Empiezas con <strong>${esc(first?.name || '')}</strong> · ${esc(first ? _subExLabel(first) : '')}</div>
      <div class="ex-timer-actions"><button class="hiit-prep-skip">Empezar ya</button></div>
    </div>`;
  };
  paint();
  beep(660, 100);

  activeExTimer.prepInterval = setInterval(() => {
    if (!activeExTimer) return;
    left--;
    if (left <= 0) { _finishHiitPrep(zone); return; }
    paint();
    beep(660, 100);
  }, 1000);
}

function _finishHiitPrep(zone) {
  if (!activeExTimer) return;
  clearInterval(activeExTimer.prepInterval);
  activeExTimer.prepInterval = null;
  activeExTimer.prepping = false;
  // El tiempo de la preparación no cuenta como tiempo de HIIT.
  activeExTimer.startedAt = Date.now();
  activeExTimer.phaseStartedAt = Date.now();
  renderExTimerUI(zone);
  exBeepWork();
}

export function stopExTimer(completed) {
  if (!activeExTimer) return;
  clearInterval(activeExTimer.interval);
  if (activeExTimer.restInterval) clearInterval(activeExTimer.restInterval);
  if (activeExTimer.exWorkInterval) clearInterval(activeExTimer.exWorkInterval);
  if (activeExTimer.prepInterval) clearInterval(activeExTimer.prepInterval);

  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  const btn = document.querySelector(`[data-ex-timer="${activeExTimer.exIdx}"]`);

  const input = document.querySelector(`[data-ex="${activeExTimer.exIdx}"][data-set="0"][data-field="reps"]`);
  const totalElapsed = activeExTimer.pausedAt
    ? Math.floor((activeExTimer.pausedAt - activeExTimer.startedAt) / 1000)
    : Math.floor((Date.now() - activeExTimer.startedAt) / 1000);
  if (completed) {
    if (input) {
      if (activeExTimer.config.type === 'stopwatch') {
        if (!input.value) input.value = exFmtTime(totalElapsed);
      } else if (activeExTimer.config.type === 'hiit-rounds') {
        const roundsDone = activeExTimer.hiitCurrentRound || activeExTimer.config.rounds;
        input.value = `${roundsDone}R · ${exFmtTime(totalElapsed)}`;
      } else if (activeExTimer.config.type === 'countdown-manual' || activeExTimer.config.type === 'manual-rounds') {
        if (!input.value && activeExTimer.roundCount > 0) input.value = activeExTimer.roundCount;
      }
      input.classList.add('prefilled');
    }
    exBeepDone();
  } else {
    // Guardar resultado parcial si hay datos útiles
    if (input) {
      const t = activeExTimer.config.type;
      if (t === 'hiit-rounds' && totalElapsed > 5) {
        const roundsDone = Math.max(0, (activeExTimer.hiitCurrentRound || 1) - 1);
        // Con «0R» incluido: un tiempo sin rondas se lee como el workout completo.
        input.value = `${roundsDone}R · ${exFmtTime(totalElapsed)}`;
        input.classList.add('partial');
      } else if (t === 'stopwatch' && !input.value && totalElapsed > 5) {
        input.value = exFmtTime(totalElapsed);
        input.classList.add('partial');
      } else if ((t === 'countdown-manual' || t === 'manual-rounds') && activeExTimer.roundCount > 0) {
        input.value = activeExTimer.roundCount;
        input.classList.add('partial');
      } else if (t === 'phased' && activeExTimer.phaseIdx > 0) {
        const workDone = Math.ceil(activeExTimer.phaseIdx / 2);
        input.value = `${exFmtTime(totalElapsed)} (R${workDone}/${activeExTimer.config.totalRounds})`;
        input.classList.add('partial');
      }
    }
    vibrate(150);
  }

  const wasHiitRounds = activeExTimer.config.type === 'hiit-rounds';
  const hiitRounds = wasHiitRounds ? activeExTimer.config.rounds : 0;

  if (zone) {
    if (completed && wasHiitRounds) {
      const doneCls = activeExTimer.config.isCircuit ? 'circuit-done' : 'hiit-done';
      zone.innerHTML = `<div class="ex-timer ${doneCls}">
        <div class="ex-timer-phase">Completado</div>
        <div class="ex-timer-display">${exFmtTime(totalElapsed)}</div>
        <div class="ex-timer-round">${hiitRounds} ${hiitRounds === 1 ? 'ronda' : 'rondas'}</div>
      </div>`;
    } else {
      zone.innerHTML = '';
    }
  }
  if (btn) btn.style.display = '';
  if (wasHiitRounds) document.body.classList.remove('hiit-focus');
  activeExTimer = null;
  lastBeepSec = -1;
  releaseWakeLock();
}

export function handleExTimerRound() {
  if (!activeExTimer) return;
  activeExTimer.roundCount++;
  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;
  const roundEl = zone.querySelector('.ex-timer-round strong');
  if (roundEl) roundEl.textContent = activeExTimer.roundCount;

  beep(1000, 100);
  vibrate(100);

  if (activeExTimer.config.type === 'manual-rounds' && activeExTimer.config.restDuration > 0) {
    const { totalRounds, restDuration } = activeExTimer.config;
    if (totalRounds > 0 && activeExTimer.roundCount >= totalRounds) {
      stopExTimer(true);
      return;
    }
    activeExTimer.resting = true;
    startRestCountdown(zone, restDuration);
  }
}

function _rebuildHiitWorkUI(zone) {
  if (!activeExTimer) return;
  const { config, hiitCurrentRound, hiitCurrentExIdx } = activeExTimer;
  zone.innerHTML = _hiitWorkHTML(config, hiitCurrentRound, hiitCurrentExIdx);
  activeExTimer.resting = false;
  _startExWorkCountdown(zone);
}

function _skipRest() {
  if (!activeExTimer || !activeExTimer.resting) return;
  if (activeExTimer.restInterval) {
    clearInterval(activeExTimer.restInterval);
    activeExTimer.restInterval = null;
  }
  lastBeepSec = -1;
  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;
  vibrate([50, 30, 100]);
  exBeepWork();
  _rebuildHiitWorkUI(zone);
}

function _startExWorkCountdown(zone) {
  if (!activeExTimer || activeExTimer.resting) return;
  const ex = activeExTimer.config.exercises[activeExTimer.hiitCurrentExIdx];
  const duration = _subExWorkSec(ex);
  if (duration <= 0) return;   // por repeticiones: avanza el atleta

  // Cambio de lado a mitad, solo cuando el ejercicio va por tiempo: en uno por
  // reps no hay reloj del que colgar el aviso y sería adivinar.
  const halfAt = ex?.perSide ? Math.floor(duration / 2) : -1;
  let halfDone = false;

  activeExTimer.exWorkStartedAt = Date.now();
  let lastExBeep = -1;
  activeExTimer.exWorkInterval = setInterval(() => {
    if (!activeExTimer) { clearInterval(activeExTimer?.exWorkInterval); return; }
    const elapsed = Math.floor((Date.now() - activeExTimer.exWorkStartedAt) / 1000);
    const remaining = Math.max(0, duration - elapsed);
    const activeReps = zone.querySelector('.hiit-ex-item.active .hiit-ex-reps');
    if (activeReps) activeReps.textContent = remaining > 0 ? exFmtTime(remaining) : '0:00';
    if (halfAt > 0 && !halfDone && remaining <= halfAt) {
      halfDone = true;
      beep(880, 120); vibrate([80, 60, 80]);
      const activeName = zone.querySelector('.hiit-ex-item.active .hiit-ex-name');
      if (activeName && !activeName.querySelector('.hiit-side-cue')) {
        activeName.insertAdjacentHTML('beforeend', '<span class="hiit-side-cue">cambia de lado</span>');
      }
    }
    if (remaining <= 3 && remaining > 0 && remaining !== lastExBeep) {
      lastExBeep = remaining;
      beep(660 + (3 - remaining) * 220, 100);
    }
    if (remaining <= 0) {
      clearInterval(activeExTimer.exWorkInterval);
      activeExTimer.exWorkInterval = null;
      handleHiitExDone();
    }
  }, 250);
}

function startRestCountdown(zone, duration, onComplete) {
  if (!activeExTimer) return;
  const { config } = activeExTimer;

  if (config.type === 'hiit-rounds') {
    const nextRound = activeExTimer.hiitCurrentRound;
    // Ajustable en caliente, como el descanso del runner de fuerza: el número del
    // plan es una estimación, y la fatiga del día no la conocía quien lo escribió.
    activeExTimer.restTotal = duration;
    const firstNext = config.exercises[0];
    const tip = firstNext ? tipFor(firstNext.name) : '';
    const timerEl = zone.querySelector('.ex-timer');
    if (timerEl) {
      timerEl.className = 'ex-timer hiit-rest';
      timerEl.innerHTML = `
        <div class="ex-timer-phase">DESCANSA<span class="hiit-session-elapsed">0:00</span></div>
        <div class="ex-timer-display">${exFmtTime(duration)}</div>
        <div class="hiit-rest-adj">
          <button type="button" class="sr-adj-btn" data-hiit-adj="-30">−30s</button>
          <button type="button" class="sr-adj-btn" data-hiit-adj="30">+30s</button>
        </div>
        <div class="hiit-rest-next">
          Siguiente: <strong>Ronda ${nextRound}</strong><br>
          <span>${esc(config.exercises.map(e => e.name).join(' · '))}</span>
        </div>
        ${tip ? `<div class="hiit-rest-tip">${esc(tip)}</div>` : ''}
        <div class="ex-timer-actions">
          <button class="hiit-skip-btn" aria-label="Saltar descanso y comenzar la siguiente ronda">Saltar descanso</button>
        </div>`;
    }
    const restStart = Date.now();
    const restInterval = setInterval(() => {
      if (!activeExTimer) { clearInterval(restInterval); return; }
      const elapsed = Math.floor((Date.now() - restStart) / 1000);
      const remaining = Math.max(0, activeExTimer.restTotal - elapsed);
      const display = zone.querySelector('.ex-timer-display');
      if (display) display.textContent = exFmtTime(remaining);
      const sessionEl = zone.querySelector('.hiit-session-elapsed');
      if (sessionEl) sessionEl.textContent = exFmtTime(Math.floor((Date.now() - activeExTimer.startedAt) / 1000));
      if (remaining <= 3 && remaining > 0 && remaining !== lastBeepSec) {
        lastBeepSec = remaining;
        beep(660 + (3 - remaining) * 220, 100);
      }
      if (remaining <= 0) {
        clearInterval(restInterval);
        activeExTimer.restInterval = null;
        lastBeepSec = -1;
        exBeepWork();
        _rebuildHiitWorkUI(zone);
      }
    }, 250);
    activeExTimer.restInterval = restInterval;
    return;
  }

  // manual-rounds: existing behavior
  const timer = zone.querySelector('.ex-timer');
  if (timer) {
    timer.className = 'ex-timer rest';
    const phaseEl = timer.querySelector('.ex-timer-phase');
    if (phaseEl) phaseEl.textContent = 'Descanso';
    const listEl = timer.querySelector('.hiit-ex-list');
    if (listEl) listEl.style.display = 'none';
    const hiitBtn = timer.querySelector('.hiit-ex-btn');
    if (hiitBtn) hiitBtn.style.display = 'none';
  }

  const restStart = Date.now();
  const restInterval = setInterval(() => {
    if (!activeExTimer) { clearInterval(restInterval); return; }
    const elapsed = Math.floor((Date.now() - restStart) / 1000);
    const remaining = Math.max(0, duration - elapsed);
    const display = zone.querySelector('.ex-timer-display');
    if (display) display.textContent = exFmtTime(remaining);

    if (remaining <= 3 && remaining > 0 && remaining !== lastBeepSec) {
      lastBeepSec = remaining;
      beep(660 + (3 - remaining) * 220, 100);
    }

    if (remaining <= 0) {
      clearInterval(restInterval);
      lastBeepSec = -1;
      exBeepWork();
      if (timer) {
        timer.className = 'ex-timer neutral';
        const phaseEl = timer.querySelector('.ex-timer-phase');
        if (phaseEl) phaseEl.textContent = 'Circuito';
        const listEl = timer.querySelector('.hiit-ex-list');
        if (listEl) listEl.style.display = '';
        const hiitBtn = timer.querySelector('.hiit-ex-btn');
        if (hiitBtn) hiitBtn.style.display = '';
      }
      if (activeExTimer) activeExTimer.resting = false;
      if (onComplete) onComplete();
    }
  }, 250);
  activeExTimer.restInterval = restInterval;
}

function _updateHiitUI(zone) {
  if (!activeExTimer) return;
  const { config, hiitCurrentRound, hiitCurrentExIdx } = activeExTimer;
  const { exercises, rounds } = config;

  const dotsEl = zone.querySelector('.hiit-rounds-dots');
  if (dotsEl) {
    dotsEl.setAttribute('aria-label', `Ronda ${hiitCurrentRound} de ${rounds}`);
    dotsEl.querySelectorAll('.hrd').forEach((dot, i) => {
      dot.className = i < hiitCurrentRound - 1 ? 'hrd filled' : 'hrd';
    });
  }

  const phaseEl = zone.querySelector('.ex-timer-phase');
  if (phaseEl) phaseEl.innerHTML = `RONDA ${hiitCurrentRound} / ${rounds}<span class="hiit-session-elapsed">${exFmtTime(Math.floor((Date.now() - activeExTimer.startedAt) / 1000))}</span>`;

  zone.querySelectorAll('.hiit-ex-item').forEach((el, idx) => {
    el.className = 'hiit-ex-item' +
      (idx < hiitCurrentExIdx ? ' done' : '') +
      (idx === hiitCurrentExIdx ? ' active' : '') +
      (_isRestStep(exercises[idx]) ? ' rest-step' : '');
    // La cuenta atrás escribe sobre esta etiqueta mientras el paso está activo; al
    // pasar hay que devolverle su objetivo o la fila se queda con un "0:00" fósil
    // (visible sobre todo en rondas sin descanso, que no repintan el panel).
    const reps = el.querySelector('.hiit-ex-reps');
    if (reps) reps.textContent = _subExLabel(exercises[idx]);
    el.querySelector('.hiit-side-cue')?.remove();
  });

  // Paso de descanso dentro de la ronda: se ve y suena distinto, y el botón deja de
  // pedir "Hecho" (nadie "hace" un descanso) para ofrecer saltarlo.
  const active = exercises[hiitCurrentExIdx];
  const isRest = _isRestStep(active);
  const timerEl = zone.querySelector('.ex-timer');
  if (timerEl) timerEl.classList.toggle('step-rest', isRest);
  const prevWasRest = _isRestStep(exercises[hiitCurrentExIdx - 1]);
  if (isRest) exBeepRest();
  else if (prevWasRest) exBeepWork();
  else beep(1000, 80);           // avance normal: un clic, no una alarma

  const illusEl = zone.querySelector('.hiit-illus');
  if (illusEl) illusEl.innerHTML = isRest ? '' : pictHtml(active?.name || '');

  const btn = zone.querySelector('.hiit-ex-btn');
  if (btn) btn.textContent = isRest ? 'Saltar descanso' : `Hecho (${hiitCurrentExIdx + 1}/${exercises.length})`;

  if (!activeExTimer.resting) _startExWorkCountdown(zone);
}

function _renderPausedUI() {
  if (!activeExTimer) return;
  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;
  const timer = zone.querySelector('.ex-timer');
  if (!timer) return;
  timer.classList.add('paused');
  const actions = timer.querySelector('.ex-timer-actions');
  if (actions) {
    actions.innerHTML = `<button class="ex-timer-resume">▶ Continuar</button><button class="ex-timer-stop">Terminar</button>`;
  }
}

function _restoreTimerUI() {
  if (!activeExTimer) return;
  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;
  const timer = zone.querySelector('.ex-timer');
  if (!timer) return;
  timer.classList.remove('paused');
  const t = activeExTimer.config.type;
  const actions = timer.querySelector('.ex-timer-actions');
  if (!actions) return;
  if (t === 'countdown-manual' || t === 'manual-rounds') {
    actions.innerHTML = `<button class="ex-timer-round-btn">Ronda ✓</button><button class="ex-timer-stop">II Pausar</button>`;
  } else if (t === 'hiit-rounds') {
    const { exercises } = activeExTimer.config;
    const exIdx = activeExTimer.hiitCurrentExIdx;
    actions.innerHTML = `<button class="hiit-ex-btn">Hecho (${exIdx + 1}/${exercises.length})</button><button class="ex-timer-stop">II Pausar</button>`;
  } else {
    actions.innerHTML = `<button class="ex-timer-stop">II Pausar</button>`;
  }
}

export function pauseExTimer() {
  if (!activeExTimer || activeExTimer.paused) return;
  clearInterval(activeExTimer.interval);
  activeExTimer.interval = null;
  if (activeExTimer.exWorkInterval) {
    clearInterval(activeExTimer.exWorkInterval);
    activeExTimer.exWorkInterval = null;
    const ex = activeExTimer.config.exercises?.[activeExTimer.hiitCurrentExIdx];
    const exDur = _subExWorkSec(ex);
    activeExTimer.exWorkPausedRemaining = exDur > 0
      ? Math.max(0, exDur - Math.floor((Date.now() - activeExTimer.exWorkStartedAt) / 1000))
      : null;
  }
  activeExTimer.paused = true;
  activeExTimer.pausedAt = Date.now();
  vibrate(150);
  _renderPausedUI();
}

export function resumeExTimer() {
  if (!activeExTimer || !activeExTimer.paused) return;
  const pauseDuration = Date.now() - activeExTimer.pausedAt;
  activeExTimer.phaseStartedAt += pauseDuration;
  activeExTimer.startedAt += pauseDuration;
  activeExTimer.paused = false;
  activeExTimer.pausedAt = null;
  activeExTimer.interval = setInterval(tickExTimer, 250);
  if (activeExTimer.exWorkPausedRemaining != null) {
    const ex = activeExTimer.config.exercises?.[activeExTimer.hiitCurrentExIdx];
    const exDur = _subExWorkSec(ex);
    activeExTimer.exWorkStartedAt = Date.now() - (exDur - activeExTimer.exWorkPausedRemaining) * 1000;
    activeExTimer.exWorkPausedRemaining = null;
    const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
    if (zone) _startExWorkCountdown(zone);
  }
  _restoreTimerUI();
}

function handleHiitExDone() {
  if (!activeExTimer || activeExTimer.config.type !== 'hiit-rounds') return;
  const { config } = activeExTimer;
  const { exercises, rounds, restDuration } = config;
  const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer.exIdx}"]`);
  if (!zone) return;

  if (activeExTimer.exWorkInterval) {
    clearInterval(activeExTimer.exWorkInterval);
    activeExTimer.exWorkInterval = null;
  }
  activeExTimer.hiitCurrentExIdx++;

  if (activeExTimer.hiitCurrentExIdx >= exercises.length) {
    // Round complete
    if (activeExTimer.hiitCurrentRound >= rounds) {
      // All rounds done
      stopExTimer(true);
      return;
    }
    const completedDotIdx = activeExTimer.hiitCurrentRound - 1;
    const dots = zone.querySelectorAll('.hrd');
    if (dots[completedDotIdx]) {
      dots[completedDotIdx].classList.add('just-completed');
      setTimeout(() => dots[completedDotIdx].classList.remove('just-completed'), 400);
    }
    activeExTimer.hiitCurrentRound++;
    activeExTimer.hiitCurrentExIdx = 0;
    if (config.roundExercises) {
      config.exercises = config.roundExercises[activeExTimer.hiitCurrentRound - 1];
    }
    beep(1000, 150); vibrate([100, 50, 100]);

    if (restDuration > 0) {
      activeExTimer.resting = true;
      startRestCountdown(zone, restDuration);
    } else {
      _updateHiitUI(zone);
    }
  } else {
    _updateHiitUI(zone);
  }
}

/** Initialize timer event delegation on the exercise list */
export function initExTimerEvents($exerciseList, getExercise) {
  $exerciseList.addEventListener('click', (e) => {
    const timerBtn = e.target.closest('.ex-timer-btn');
    if (timerBtn) {
      const exIdx = parseInt(timerBtn.dataset.exTimer);
      const mode = timerBtn.dataset.timerMode;
      const ex = getExercise(exIdx);
      if (ex) startExTimer(exIdx, mode, ex);
      return;
    }
    const stopBtn = e.target.closest('.ex-timer-stop');
    if (stopBtn) {
      if (activeExTimer && !activeExTimer.paused) { pauseExTimer(); }
      else { stopExTimer(false); }
      return;
    }
    const resumeBtn = e.target.closest('.ex-timer-resume');
    if (resumeBtn) { resumeExTimer(); return; }
    const roundBtn = e.target.closest('.ex-timer-round-btn');
    if (roundBtn) { handleExTimerRound(); return; }
    const hiitExBtn = e.target.closest('.hiit-ex-btn');
    if (hiitExBtn) { handleHiitExDone(); return; }
    const skipBtn = e.target.closest('.hiit-skip-btn');
    if (skipBtn) { _skipRest(); return; }
    const prepSkip = e.target.closest('.hiit-prep-skip');
    if (prepSkip) {
      const zone = document.querySelector(`.ex-timer-zone[data-ex="${activeExTimer?.exIdx}"]`);
      if (zone) _finishHiitPrep(zone);
      return;
    }
    // Ajuste del descanso de ronda en caliente (paridad con el runner de fuerza).
    const adj = e.target.closest('[data-hiit-adj]');
    if (adj && activeExTimer?.resting) {
      activeExTimer.restTotal = Math.max(REST_ADJ_MIN, (activeExTimer.restTotal || 0) + parseInt(adj.dataset.hiitAdj));
      vibrate(40);
      return;
    }
    // La fila activa entera avanza: con el móvil en el suelo y las manos sudadas,
    // un botón de 44 px es un objetivo pequeño.
    const item = e.target.closest('.hiit-ex-item.active');
    if (item && !activeExTimer?.resting && !activeExTimer?.paused) { handleHiitExDone(); return; }
  });

  document.addEventListener('touchstart', function u() {
    getAudioCtx().resume();
    document.removeEventListener('touchstart', u);
  }, { once: true });
}
