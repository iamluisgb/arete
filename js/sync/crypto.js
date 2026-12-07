// Cifrado de extremo a extremo del sync de Raiatech (docs/PLAN-PLUS.md · F2).
// Portado de BookReader (app/js/sync/sync-crypto.js, ADR-056 §4), sin lo que solo sirve a
// los libros (lectura por rangos, bloques sellados por separado): aquí todo son JSON pequeños.
//
// La clave del sync es ALEATORIA (32 bytes): nace en el primer dispositivo y pasa a los demás
// por «Añadir un dispositivo» o la clave de recuperación. No se deriva de la licencia a
// propósito: la licencia llega al servidor, y una clave sacada de ella la podríamos descifrar
// nosotros. Peso, pulso y molestias son datos de salud (RGPD art. 9): el servidor guarda bytes
// que no puede leer.
//
// De la clave salen dos (HKDF):
//   - `enc`: AES-GCM para el contenido y para el nombre de cada fichero;
//   - `mac`: HMAC-SHA256 para la RUTA que ve el servidor (determinista y opaca).
//
// Contenido: trozos de SEG bytes, cada uno `iv(12) ‖ AES-GCM(trozo)` con la ruta, el índice y
// si es el último como datos asociados: el servidor no puede cambiar un fichero por otro,
// reordenar trozos ni cortar el final sin que el descifrado falle.
//
// Este módulo lo importan la app y el Worker (workers/sync): no toca el DOM.

export const SEG = 4 * 1024 * 1024;
const IV = 12;
const TAG = 16;
const SEG_ENC = SEG + IV + TAG;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s) {
  const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export function generateKey() {
  return crypto.getRandomValues(new Uint8Array(32));
}

/** Las dos claves de trabajo a partir de la clave del sync. */
export async function importKeys(raw) {
  if (!(raw instanceof Uint8Array) || raw.length !== 32) throw new Error('clave de sync inválida');
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  const hkdf = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) });
  const [encKey, macKey] = await Promise.all([
    crypto.subtle.deriveKey(hkdf('arete-sync/enc/v1'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    crypto.subtle.deriveKey(hkdf('arete-sync/path/v1'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
  ]);
  return { enc: encKey, mac: macKey };
}

/** La ruta que ve el servidor: 43 caracteres opacos. */
export async function pathId(keys, path) {
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', keys.mac, enc.encode(path))));
}

export async function encryptName(keys, path) {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('name') }, keys.enc, enc.encode(path)));
  const out = new Uint8Array(IV + ct.length);
  out.set(iv);
  out.set(ct, IV);
  return b64url(out);
}

export async function decryptName(keys, name) {
  const b = fromB64url(name);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, IV), additionalData: enc.encode('name') }, keys.enc, b.subarray(IV));
  return dec.decode(pt);
}

const aad = (pid, i, last) => enc.encode(`${pid}:${i}:${last ? 1 : 0}`);

async function seal(keys, pid, i, count, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(pid, i, i === count - 1) }, keys.enc, plain));
  const out = new Uint8Array(IV + ct.length);
  out.set(iv);
  out.set(ct, IV);
  return out;
}

/** Cifra texto o bytes para la ruta `pid`. Devuelve bytes. */
export async function encrypt(keys, pid, data) {
  const plain = typeof data === 'string' ? enc.encode(data) : data;
  const count = Math.max(1, Math.ceil(plain.length / SEG));
  const parts = [];
  for (let i = 0; i < count; i++) parts.push(await seal(keys, pid, i, count, plain.subarray(i * SEG, (i + 1) * SEG)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Descifra lo que devolvió `encrypt` para la misma ruta. Lanza si la clave no es la buena o si
 *  alguien tocó, reordenó o cortó los trozos. */
export async function decrypt(keys, pid, bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const count = Math.max(1, Math.ceil(data.length / SEG_ENC));
  const parts = [];
  for (let i = 0; i < count; i++) {
    const seg = data.subarray(i * SEG_ENC, (i + 1) * SEG_ENC);
    if (seg.length < IV + TAG) throw new Error('cifrado corrupto');
    parts.push(new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: seg.subarray(0, IV), additionalData: aad(pid, i, i === count - 1) },
      keys.enc, seg.subarray(IV),
    )));
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export async function decryptText(keys, pid, bytes) {
  return dec.decode(await decrypt(keys, pid, bytes));
}

// ---- Clave de recuperación ------------------------------------------------------------------
//
// La clave en Crockford base32 (sin I, L, O ni U), en grupos de 4 con guiones, más 2 caracteres
// de control: un error al teclearla se detecta antes de probarla contra el servidor.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function toBase32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(s) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('carácter no válido');
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

async function checksum(raw) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  return ALPHABET[d[0] & 31] + ALPHABET[d[1] & 31];
}

export async function recoveryCode(raw) {
  const s = toBase32(raw) + (await checksum(raw));
  return s.match(/.{1,4}/g).join('-');
}

/** Acepta la clave con o sin guiones, en minúsculas y con O/I/L por 0/1. Devuelve los 32 bytes o
 *  lanza con code 'typo' si no cuadra el control. */
export async function parseRecoveryCode(code) {
  const s = String(code || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const err = () => Object.assign(new Error('clave de recuperación no válida'), { code: 'typo' });
  if (s.length !== 54) throw err();
  let raw;
  try { raw = fromBase32(s.slice(0, 52)).subarray(0, 32); } catch { throw err(); }
  if (raw.length !== 32 || (await checksum(raw)) !== s.slice(52)) throw err();
  return raw;
}
