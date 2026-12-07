-- Sync de Raiatech para Areté (docs/PLAN-PLUS.md · F2). Mismo esquema que bookreader-sync
-- (ADR-056 de BookReader), en una sola migración y sin lo que solo sirve a los libros
-- (subidas por partes, perfiles públicos, lista de espera).
--
-- R2 no se lista nunca (listar es clase A): qué ficheros tiene cada usuario, cuánto ocupan,
-- sus versiones y el gasto del mes salen de aquí.

-- Un usuario = una licencia. El id es el hash de la license key: el servidor no guarda la key.
CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  created_at  INTEGER NOT NULL,
  -- Primera vez que la licencia dejó de valer (NULL = activa). Desde aquí corren los días de
  -- solo lectura; al pasar GRACE_DAYS, la purga borra todo.
  lapsed_at   INTEGER,
  -- «Empezar de cero» pedido sin la clave: la purga vacía el sync en esta fecha.
  wipe_at     INTEGER
);

-- Tokens de sesión `ar-sync-…`. Se guarda su hash, no el token.
CREATE TABLE tokens (
  hash        TEXT PRIMARY KEY,
  user        TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  read_only   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX tokens_expires ON tokens (expires_at);

-- El puntero: qué clave de R2 es la versión actual de cada ruta. `path` es el HMAC de la ruta
-- con la clave del usuario y `name` la ruta cifrada: el servidor no ve qué fichero es.
CREATE TABLE objects (
  user        TEXT NOT NULL,
  path        TEXT NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  key         TEXT NOT NULL,
  etag        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user, path)
);
CREATE INDEX objects_path ON objects (path);

-- Cada clave de R2 que existe (o está a punto de existir): es lo que cuenta para las cuotas.
-- Las escrituras no sobrescriben: van a una clave nueva y luego se mueve el puntero.
CREATE TABLE blobs (
  key         TEXT PRIMARY KEY,
  user        TEXT NOT NULL,
  path        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  state       TEXT NOT NULL,          -- 'pending' (reservado) | 'live' | 'version'
  created_at  INTEGER NOT NULL
);
CREATE INDEX blobs_user ON blobs (user);
CREATE INDEX blobs_path ON blobs (user, path, state, created_at);
CREATE INDEX blobs_state ON blobs (state, created_at);

-- Una fila por mes natural (UTC, «2026-12»): R2 factura por mes de calendario.
CREATE TABLE usage (
  month    TEXT PRIMARY KEY,
  class_a  INTEGER NOT NULL DEFAULT 0,
  class_b  INTEGER NOT NULL DEFAULT 0,
  refused  INTEGER NOT NULL DEFAULT 0
);

-- MCP remoto (F3): los tokens con los que un agente lee los datos del atleta.
-- `wrapped` es la clave del sync y la licencia, cifradas con una clave que se deriva del PROPIO
-- token (HKDF). Del token solo se guarda el hash: sin él, esto no se puede descifrar.
-- `scopes`: 'read' siempre; 'write' (apuntar entrenos, carreras y peso) si el atleta lo marcó.
CREATE TABLE mcp_tokens (
  id            TEXT PRIMARY KEY,
  user          TEXT NOT NULL,
  hash          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'pat',   -- 'pat' (creado en la app) | 'oauth' (F4)
  scopes        TEXT NOT NULL DEFAULT 'read',
  wrapped       TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  last_used_at  INTEGER,
  checked_at    INTEGER NOT NULL              -- última vez que se validó la licencia
);
CREATE INDEX mcp_tokens_user ON mcp_tokens (user);

-- Añadir un dispositivo (`#pair2=`): el origen sube, cifrado con un secreto que solo viaja en el
-- fragmento del enlace, la licencia y la clave. El nuevo lo reclama UNA vez y antes de 10 min.
CREATE TABLE pair_codes (
  id          TEXT PRIMARY KEY,
  user        TEXT NOT NULL,
  blob        TEXT,                   -- NULL en cuanto se reclama
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  claimed_at  INTEGER,
  claimed_by  TEXT
);
CREATE INDEX pair_codes_user ON pair_codes (user, expires_at);
CREATE INDEX pair_codes_expires ON pair_codes (expires_at);
