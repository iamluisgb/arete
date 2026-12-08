import { describe, it, expect } from 'vitest';
import { validateHrv, hrvBaseline, addHrv } from '../js/hrv.js';

const med = (date, ln) => ({ id: `hrv-${date}`, date, lnRmssd: ln, rmssd: Math.round(Math.exp(ln)) });
const semana = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];

describe('VFC por la mañana', () => {
  it('valida lo que manda Areté Run', () => {
    const { hrv } = validateHrv({ v: 1, kind: 'hrv', id: 'hrv-1', date: '2026-12-08', rmssd: 52.3, lnRmssd: 3.96, hrRest: 51 });
    expect(hrv).toMatchObject({ id: 'hrv-1', rmssd: 52.3, lnRmssd: 3.96, hrRest: 51, source: 'arete-run' });
    expect(validateHrv({ v: 1, kind: 'run' }).error).toBeTruthy();
    expect(validateHrv({ v: 1, kind: 'hrv', date: '2026-12-08', rmssd: 0 }).error).toMatch(/rMSSD/);
  });
  it('sin 7 mediciones previas es una estimación', () => {
    const logs = [...semana.slice(0, 3).map(d => med(d, 4)), med('2026-12-08', 3.5)];
    expect(hrvBaseline(logs, '2026-12-08')).toMatchObject({ estado: 'estimacion', n: 3 });
  });
  it('compara con la media de 7 días en ln rMSSD', () => {
    const base = semana.map((d, i) => med(d, 4 + (i % 2 ? 0.05 : -0.05)));
    expect(hrvBaseline([...base, med('2026-12-08', 3.7)], '2026-12-08')).toMatchObject({ estado: 'baja', n: 7, media: 3.99 });
    expect(hrvBaseline([...base, med('2026-12-08', 4.02)], '2026-12-08').estado).toBe('normal');
    expect(hrvBaseline([...base, med('2026-12-08', 4.3)], '2026-12-08').estado).toBe('alta');
  });
  it('addHrv no duplica la misma medición', () => {
    const db = {};
    addHrv(db, med('2026-12-08', 4));
    addHrv(db, { ...med('2026-12-08', 4.1) });
    expect(db.hrvLogs).toHaveLength(1);
    expect(db.hrvLogs[0].lnRmssd).toBe(4.1);
  });
});
