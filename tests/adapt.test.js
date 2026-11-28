// @vitest-environment jsdom
// Tests del motor de ajuste (odd/tasks/planificacion.md · fase 4, D4/D6/D7/D10).
// Sin DOM: js/adapt.js es puro. Documento y specs: odd/tasks/adapt-motor.md.
// 2026-11-23 es lunes.
import { describe, it, expect } from 'vitest';
import { adaptPlan, ADAPT } from '../js/adapt.js';
import { resolveExercise } from '../js/exercise-ontology.js';

const HOY = new Date('2026-11-23T12:00:00');

/** Sesión de hoy: dos empujes y una sentadilla. Los nombres resuelven en la ontología. */
const SESION = [
  { name: 'Sentadilla', sets: 3, reps: '5', type: 'main' },
  { name: 'Press militar', sets: 3, reps: '5', type: 'main' },
  { name: 'Curl con barra', sets: 3, reps: '10', type: 'main' },
];

const reglas = out => out.map(a => a.regla);

function adaptar(mas = {}) {
  return adaptPlan({ sesionHoy: SESION, estado: [], db: { workouts: [], runningLogs: [] }, ref: HOY, ...mas });
}

/** El grupo de músculos al que pertenece una zona de molestia. */
const MUSCULOS_ZONA = {
  codo: ['bíceps', 'tríceps', 'antebrazo'],
};

describe('contrato del motor', () => {

  it('devuelve una lista y cada ajuste trae nivel, regla y su porqué', () => {
    const out = adaptar({ estado: [{ tipo: 'agujeta', zona: 'cuadriceps', intensidad: 7, desde: '2026-11-22' }] });
    expect(Array.isArray(out)).toBe(true);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ regla: 'agujetas', nivel: 'sesion', origen: 'estado' });
    expect(typeof out[0].porque).toBe('string');
    expect(out[0].porque.length).toBeGreaterThan(20);
  });

  it('el nivel sale del conjunto cerrado que separa aplicar de proponer (D7)', () => {
    const out = adaptar({ estado: [{ tipo: 'agujeta', zona: 'cuadriceps', intensidad: 7 }] });
    expect(out.every(a => ['sesion', 'plan', 'aviso'].includes(a.nivel))).toBe(true);
    expect(out.every(a => a.nivel !== 'plan' || a.propuesta)).toBe(true);
  });

  it('es puro: no escribe ni muta lo que recibe (D6)', () => {
    const estado = [{ tipo: 'dolor', zona: 'hombro', intensidad: 6, desde: '2026-11-20' }];
    const db = { workouts: [], runningLogs: [] };
    const antes = JSON.stringify({ estado, db, SESION });
    adaptar({ estado, db });
    expect(JSON.stringify({ estado, db, SESION })).toBe(antes);
  });

  it('un estado sin señales no inventa ajustes (no sobrerreaccionar, S19)', () => {
    expect(adaptar()).toEqual([]);
  });
});

describe('agujetas (D6)', () => {

  it('intensidad ≤ 5 no cambia nada', () => {
    expect(adaptar({ estado: [{ tipo: 'agujeta', zona: 'cuadriceps', intensidad: 4 }] })).toEqual([]);
  });

  it('intensidad ≥ 6 resta una serie en el grupo de hoy', () => {
    const [a] = adaptar({ estado: [{ tipo: 'agujeta', zona: 'cuadriceps', intensidad: 7 }] });
    expect(a.sesion.menosSeries).toEqual([{ grupo: 'cuádriceps', delta: -1 }]);
  });

  it('≥ 6 en un grupo que hoy no se entrena no toca la sesión', () => {
    expect(adaptar({ estado: [{ tipo: 'agujeta', zona: 'gemelos', intensidad: 8 }] })).toEqual([]);
  });
});

describe('molestia: sustituir, no retirar (D6)', () => {

  it('sin variante libre de la zona, lo dice en vez de inventarse una', () => {
    const [a] = adaptar({ estado: [{ tipo: 'molestia', zona: 'hombro', lado: 'derecho', intensidad: 3 }] });
    expect(a.regla).toBe('molestia');
    expect(a.sesion.retirar).toEqual([]);
    expect(a.sesion.sinSustituto).toEqual(['Press militar']);
  });

  it('con variante que no manda la zona, sustituye y deja el resto intacto', () => {
    const out = adaptar({ estado: [{ tipo: 'molestia', zona: 'codo', intensidad: 3 }] });
    expect(out).toHaveLength(1);
    const [a] = out;
    expect(a.sesion.retirar).toEqual([]);
    expect(a.sesion.sinSustituto).toBeUndefined();
    // El press militar también carga el tríceps (secundario): con el codo molesto se
    // cambia igual que el curl, porque sustituir solo el curl dejaría la zona cargada.
    expect(a.sesion.sustituir.map(s => s.de).sort()).toEqual(['Curl con barra', 'Press militar']);

    const { a: variante } = a.sesion.sustituir.find(s => s.de === 'Curl con barra');
    const nodo = resolveExercise(variante);
    expect(nodo).not.toBeNull();
    expect(nodo.name).not.toBe('Curl con barra');
    // La variante no puede tener la zona como músculo principal: sustituir un curl
    // por otro curl no protege el codo.
    expect(nodo.primary.some(m => MUSCULOS_ZONA.codo.includes(m))).toBe(false);
    // Y no se toca lo que no carga la zona.
    expect(JSON.stringify(a)).not.toContain('Sentadilla');
  });

  it('la misma entrada da siempre la misma variante', () => {
    const uno = adaptar({ estado: [{ tipo: 'molestia', zona: 'codo', intensidad: 3 }] });
    const dos = adaptar({ estado: [{ tipo: 'molestia', zona: 'codo', intensidad: 3 }] });
    expect(uno[0].sesion.sustituir).toEqual(dos[0].sesion.sustituir);
  });
});

describe('dolor y lesión: fuera hasta el alta (D6)', () => {

  it('dolor ≥ 5 retira los ejercicios de la zona y no los cuenta como fallados', () => {
    const [a] = adaptar({ estado: [{ tipo: 'dolor', zona: 'hombro', intensidad: 6, desde: '2026-11-20' }] });
    expect(a.regla).toBe('dolor');
    expect(a.sesion.retirar).toEqual(['Press militar']);
    expect(a.noCuentaComoFallado).toEqual(['Press militar']);
  });

  it('una lesión retira igual que el dolor, aunque la intensidad sea baja', () => {
    const [a] = adaptar({ estado: [{ tipo: 'lesion', zona: 'hombro', intensidad: 2, desde: '2026-11-20' }] });
    expect(a.sesion.retirar).toEqual(['Press militar']);
  });

  it('pasados más de diez días avisa de ir al fisio', () => {
    const [a] = adaptar({ estado: [{ tipo: 'dolor', zona: 'hombro', intensidad: 6, desde: '2026-11-10' }] });
    const aviso = a.sesion.avisos ?? [];
    expect(aviso.join(' ')).toContain('fisio');
  });

  it('una molestia o un dolor ya cerrados no retiran nada', () => {
    expect(adaptar({ estado: [{ tipo: 'dolor', zona: 'hombro', intensidad: 8, desde: '2026-11-01', hasta: '2026-11-15' }] }))
      .toEqual([]);
  });
});

describe('vuelta de lesión: reentrada (D6)', () => {

  // El peso de referencia es el ÚLTIMO ANTES de que empezara la lesión (`desde`).
  const historial = (kg, sesiones = 1) => ({
    workouts: Array.from({ length: sesiones }, (_, i) => ({
      id: i + 1, date: '2026-10-2' + i, session: 'A', phase: 1, program: 'arete',
      exercises: [{ name: 'Press militar', sets: [{ reps: '5', kg }] }],
    })),
    runningLogs: [],
  });

  it('reentra al 60-70 % del último peso', () => {
    const [a] = adaptar({
      db: historial(40),
      estado: [{ tipo: 'molestia', zona: 'hombro', intensidad: 2, desde: '2026-11-01', hasta: '2026-11-20' }],
    });
    expect(a.regla).toBe('reentrada');
    expect(a.sesion.reentrada).toEqual([{ nombre: 'Press militar', kg: 26 }]);
  });

  it('una sesión limpia después del alta suma un 10 %', () => {
    const db = historial(40);
    db.workouts.push({
      id: 9, date: '2026-11-21', session: 'A', phase: 1, program: 'arete',
      // Limpia = cumplió las 3 series de 5 que pide el plan de hoy.
      exercises: [{ name: 'Press militar', sets: [{ reps: '5', kg: 26 }, { reps: '5', kg: 26 }, { reps: '5', kg: 26 }] }],
    });
    const [a] = adaptar({
      db,
      estado: [{ tipo: 'molestia', zona: 'hombro', intensidad: 2, desde: '2026-11-01', hasta: '2026-11-20' }],
    });
    expect(a.sesion.reentrada[0].kg).toBeCloseTo(28.5, 1);
  });

  it('sin historial del ejercicio no hay reentrada que proponer', () => {
    expect(adaptar({ estado: [{ tipo: 'molestia', zona: 'hombro', intensidad: 2, desde: '2026-11-01', hasta: '2026-11-20' }] }))
      .toEqual([]);
  });
});

describe('disponibilidad: viaje (D6)', () => {

  it('sin el material que pide un ejercicio, ese ejercicio va a la cola', () => {
    const [a, ...resto] = adaptar({
      estado: [{ disponibilidad: { desde: '2026-11-23', hasta: '2026-11-25', motivo: 'viaje', material: ['ninguno'] }, fecha: '2026-11-23' }],
    });
    expect(resto).toEqual([]);
    expect(a.regla).toBe('disponibilidad');
    expect(a.sesion.retirar.sort()).toEqual(['Curl con barra', 'Press militar', 'Sentadilla']);
    expect(a.sesion.aLaCola).toBe(true);
  });

  it('con la barra disponible, la sesión de fuerza no se toca', () => {
    expect(adaptar({
      estado: [{ disponibilidad: { desde: '2026-11-23', hasta: '2026-11-25', motivo: 'viaje', material: ['barra', 'banco', 'dominadas'] }, fecha: '2026-11-23' }],
    })).toEqual([]);
  });

  it('una disponibilidad que no cubre hoy no toca la sesión', () => {
    expect(adaptar({
      estado: [{ disponibilidad: { desde: '2026-12-01', hasta: '2026-12-05', motivo: 'viaje', material: ['ninguno'] }, fecha: '2026-12-01' }],
    })).toEqual([]);
  });
});

describe('umbrales como constante (D6)', () => {

  it('están todos en un solo sitio', () => {
    expect(ADAPT).toMatchObject({
      agujetasSeries: 6,
      molestiaMax: 4,
      dolorMin: 5,
      fisioDias: 10,
    });
  });
});

// --- T3: reglas de señal y orden «la primera que decide, decide» (D4/D10) ----

const dia = n => {
  const d = new Date(HOY);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};

const entreno = (n, { rpe, kg = 100, reps = '5', sets = 3, deload = false, nombres = ['Sentadilla'] } = {}) => ({
  id: n + 1, date: dia(n), session: 'A', phase: 1, program: 'arete',
  ...(rpe ? { rpe } : {}), ...(deload ? { deload: true } : {}),
  exercises: nombres.map(name => ({ name, sets: Array.from({ length: sets }, () => ({ reps, kg })) })),
});

const checkin = (n, c) => ({ checkin: { sueno: 3, energia: 3, estres: 3, ...c }, fecha: dia(n) });

describe('check-in malo: sesión ligera hoy (D6)', () => {

  it('recuperación ≤ 2 pasa el día a la versión ligera', () => {
    const [a, ...resto] = adaptar({ estado: [checkin(0, { recuperacion: 2 })] });
    expect(resto).toEqual([]);
    expect(a.nivel).toBe('sesion');
    expect(a.sesion.volumen).toBe(ADAPT.volumenLigero);
    expect(a.sesion.sinRecords).toBe(true);
  });

  it('basta con que falle sueño o energía, no solo la recuperación', () => {
    expect(adaptar({ estado: [checkin(0, { recuperacion: 4, energia: 2 })] })[0].sesion.sinRecords).toBe(true);
    expect(adaptar({ estado: [checkin(0, { recuperacion: 4, sueno: 2 })] })[0].sesion.sinRecords).toBe(true);
  });

  it('un check-in bueno no toca la sesión (no sobrerreaccionar)', () => {
    expect(adaptar({ estado: [checkin(0, { recuperacion: 4, sueno: 4, energia: 4 })] })).toEqual([]);
  });

  it('el check-in de otro día no cambia el de hoy', () => {
    expect(adaptar({ estado: [checkin(2, { recuperacion: 1 })] })).toEqual([]);
  });
});

describe('orden de las señales para la descarga (D4/D10)', () => {

  it('recuperación ≤ 2 tres días propone adelantar la descarga', () => {
    const estado = [checkin(1, { recuperacion: 2 }), checkin(2, { recuperacion: 1 }), checkin(3, { recuperacion: 2 })];
    const [a] = adaptar({ estado });
    expect(a.nivel).toBe('plan');
    expect(a.propuesta.tipo).toBe('adelantar-descarga');
  });

  it('dos días malos no llegan al umbral', () => {
    const estado = [checkin(1, { recuperacion: 2 }), checkin(2, { recuperacion: 1 })];
    expect(adaptar({ estado })).toEqual([]);
  });

  it('RPE ≥ 7 en dos sesiones fáciles seguidas también lo propone', () => {
    const db = { workouts: [entreno(1, { rpe: 8, deload: true }), entreno(2, { rpe: 7, deload: true })], runningLogs: [] };
    const [a] = adaptar({ db });
    expect(a.propuesta.tipo).toBe('adelantar-descarga');
  });

  it('con señal subjetiva y ratio alto a la vez, decide la subjetiva y hay UNA propuesta', () => {
    const db = { workouts: Array.from({ length: 14 }, (_, i) => entreno(i + 1)), runningLogs: [] };
    const estado = [checkin(1, { recuperacion: 2 }), checkin(2, { recuperacion: 2 }), checkin(3, { recuperacion: 2 })];
    const propuestas = adaptar({ db, estado }).filter(a => a.nivel === 'plan');
    expect(propuestas).toHaveLength(1);
    expect(propuestas[0].regla).toBe('descarga-recuperacion');
  });

  it('dos básicos atascados proponen descarga cuando las subjetivas callan', () => {
    const db = {
      workouts: [1, 2, 3].map(n => entreno(n, { reps: '4', nombres: ['Sentadilla', 'Press militar'] })),
      runningLogs: [],
    };
    const [a] = adaptar({ db });
    expect(a.regla).toBe('descarga-atascos');
    expect(a.propuesta.tipo).toBe('adelantar-descarga');
  });

  it('un solo básico atascado no basta', () => {
    const db = { workouts: [1, 2, 3].map(n => entreno(n, { reps: '4', nombres: ['Sentadilla'] })), runningLogs: [] };
    expect(adaptar({ db })).toEqual([]);
  });

  it('ratio > 1,3 sostenido dos semanas, sin señales subjetivas, adelanta la descarga', () => {
    const db = { workouts: Array.from({ length: 14 }, (_, i) => entreno(i + 1)), runningLogs: [] };
    const [a] = adaptar({ db });
    expect(a.regla).toBe('descarga-ratio');
    expect(a.propuesta.tipo).toBe('adelantar-descarga');
  });
});

describe('avisos: dicen, no mueven (D6/D7)', () => {

  it('tres días duros seguidos avisan en «Hoy» y a Quirón sin tocar la sesión', () => {
    const db = { workouts: [0, 1, 2].map(n => entreno(n, { rpe: 8 })), runningLogs: [] };
    const out = adaptar({ db });
    expect(out).toHaveLength(1);
    expect(out[0].nivel).toBe('aviso');
    expect(out[0].aviso.para).toEqual(expect.arrayContaining(['hoy', 'quiron']));
    expect(out[0].sesion).toBeUndefined();
  });

  it('una semana sin ningún día fácil también avisa', () => {
    const db = { workouts: [1, 3, 5].map(n => entreno(n, { rpe: 5 })), runningLogs: [] };
    const [a] = adaptar({ db });
    expect(a.nivel).toBe('aviso');
  });

  it('ratio < 0,8 dos semanas avisa de pérdida de forma y reprograma fechas', () => {
    const db = { workouts: [20, 22, 25].map(n => entreno(n)), runningLogs: [] };
    const [a] = adaptar({ db });
    expect(a.propuesta.tipo).toBe('reprogramar-fechas');
    expect(a.aviso.texto.toLowerCase()).toContain('forma');
  });
});

describe('la reentrada termina cuando el atleta está de vuelta', () => {

  it('con una sesión ya en el peso de antes de la lesión, no se propone nada', () => {
    const db = {
      workouts: [
        { id: 1, date: '2026-10-20', session: 'A', phase: 1, program: 'arete',
          exercises: [{ name: 'Press militar', sets: [{ reps: '5', kg: 40 }] }] },
        { id: 2, date: '2026-11-21', session: 'A', phase: 1, program: 'arete',
          exercises: [{ name: 'Press militar', sets: [{ reps: '5', kg: 40 }, { reps: '5', kg: 40 }, { reps: '5', kg: 40 }] }] },
      ],
      runningLogs: [],
    };
    expect(adaptar({ db, estado: [{ tipo: 'molestia', zona: 'hombro', intensidad: 2, desde: '2026-11-01', hasta: '2026-11-20' }] }))
      .toEqual([]);
  });
});
