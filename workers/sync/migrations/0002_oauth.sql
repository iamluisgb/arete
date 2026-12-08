-- F4 · OAuth 2.1 para el MCP remoto: lo que piden claude.ai (conectores) y los clientes MCP con
-- navegador. Cada conexión aprobada acaba siendo un token más de `mcp_tokens` (kind 'oauth'), que
-- se ve y se revoca en la app como los creados a mano.

-- Clientes: los de registro dinámico (RFC 7591, id aleatorio) y los de CIMD (el id ES una URL
-- https con su documento de metadatos; se guarda una copia que caduca a las 24 h).
CREATE TABLE oauth_clients (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  redirect_uris  TEXT NOT NULL,     -- JSON: lista exacta de URIs admitidas
  origin         TEXT NOT NULL DEFAULT 'dcr',   -- 'dcr' | 'cimd'
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

-- Una petición de /authorize, desde que llega hasta que se canjea su código (o caduca). Al
-- aprobarla en la app, la clave y la licencia se guardan cifradas con una clave derivada del
-- CÓDIGO (del código solo se guarda el hash): un solo uso y cinco minutos.
CREATE TABLE oauth_requests (
  id            TEXT PRIMARY KEY,
  client_id     TEXT NOT NULL,
  redirect_uri  TEXT NOT NULL,
  state         TEXT,
  challenge     TEXT NOT NULL,      -- PKCE S256
  created_at    INTEGER NOT NULL,
  code_hash     TEXT UNIQUE,
  user          TEXT,
  scopes        TEXT,               -- lo que el atleta concedió en la app ('read' o 'read,write')
  wrapped       TEXT,
  approved_at   INTEGER
);
CREATE INDEX oauth_requests_created ON oauth_requests (created_at);
