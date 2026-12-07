// Sin persist() el navegador puede borrar el historial con poco disco.
import { describe, it, expect, vi } from 'vitest';
import { hasAthleteData, requestPersistentStorage } from '../js/persist.js';

const withData = { workouts: [{ id: 'w1' }], runningLogs: [], bodyLogs: [], domainTests: [] };
const empty = { workouts: [], runningLogs: [], bodyLogs: [], domainTests: [] };

describe('hasAthleteData', () => {
  it('una db nueva no tiene nada que proteger', () => {
    expect(hasAthleteData(empty)).toBe(false);
    expect(hasAthleteData(undefined)).toBe(false);
  });
  it('basta un registro en cualquier colección', () => {
    expect(hasAthleteData(withData)).toBe(true);
    expect(hasAthleteData({ ...empty, bodyLogs: [{ w: 75 }] })).toBe(true);
  });
});

describe('requestPersistentStorage', () => {
  it('sin la API no hace nada', async () => {
    expect(await requestPersistentStorage(withData, undefined)).toBe('unsupported');
    expect(await requestPersistentStorage(withData, {})).toBe('unsupported');
  });
  it('con la db vacía no pide (Firefox enseñaría un aviso sin motivo)', async () => {
    const storage = { persist: vi.fn(), persisted: vi.fn() };
    expect(await requestPersistentStorage(empty, storage)).toBe('empty');
    expect(storage.persist).not.toHaveBeenCalled();
  });
  it('si ya es persistente no vuelve a pedir', async () => {
    const storage = { persist: vi.fn(), persisted: async () => true };
    expect(await requestPersistentStorage(withData, storage)).toBe('already');
    expect(storage.persist).not.toHaveBeenCalled();
  });
  it('pide y devuelve lo que diga el navegador', async () => {
    expect(await requestPersistentStorage(withData, { persisted: async () => false, persist: async () => true })).toBe('granted');
    expect(await requestPersistentStorage(withData, { persisted: async () => false, persist: async () => false })).toBe('denied');
  });
  it('un fallo de la API no rompe el arranque', async () => {
    const storage = { persisted: async () => false, persist: async () => { throw new Error('x'); } };
    expect(await requestPersistentStorage(withData, storage)).toBe('denied');
  });
});
