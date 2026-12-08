# Plan — Areté Plus: datos en la nube y MCP para agentes

Fecha: 2026-12-07 · Estado: **F1–F3 hechas y desplegadas en prueba (7-dic); F4 desplegada (8-dic), falta probarla desde claude.ai**; F5 pendiente · Modelo: BookReader (MON2, MON4, MON5 y su MCP).

## Estado (2026-12-07)

Hecho y probado de punta a punta contra el Worker de producción (dos navegadores emparejados por
enlace y un agente leyendo por MCP):

- **F1 · Licencia**: [`js/license.js`](../js/license.js), port de BookReader. Sin `CONFIG.organizationId`
  está en modo simulado (keys `ARTE-…`); el Worker solo acepta las de su secret `TEST_LICENSES`.
- **F2 · Sync de Raiatech**: Worker [`workers/sync`](../workers/sync) (`arete-sync`, R2 + D1, topes
  512 MB / 50 k / 500 k bajo lo gratis), cliente [`js/sync/raiatech.js`](../js/sync/raiatech.js) con
  transportes para el motor (If-Match real) y el cambio de proveedor en `drive.js`. UI en Ajustes →
  Copia de seguridad ([`js/ui/plus-ui.js`](../js/ui/plus-ui.js)), oculta salvo `?sync-preview=1` o
  licencia activa.
- **F3 · MCP remoto**: `POST /mcp` en el mismo Worker. Lectura: las tools de Quirón,
  `get_next_prescription`, `get_snapshot` y `get_plan`; escritura (si el token lo permite):
  `log_workout`, `log_run` y `log_body`, marcadas con `agent` y con versión guardada.

- **F4 · OAuth para conectores** (8-dic): [`workers/sync/src/oauth.js`](../workers/sync/src/oauth.js),
  port del borrador de BookReader con lo que FnF demostró que pide claude.ai: CIMD (el `client_id`
  es una URL https; se descarga, se valida y se guarda 24 h) además de registro dinámico, y los
  dos permisos anunciados (`read`, `write`). `/authorize` manda a `app.html#mcp-connect=<id>`; la
  app enseña quién pide acceso y adónde vuelve, y «Permitir» manda la clave cifrada con el código
  (un uso, 5 min). El token resultante es uno más de «Agentes» (`kind: oauth`, 90 días, sin
  refresh). URL del conector: `https://arete-sync.luisgonzalezb93.workers.dev/mcp`.

Decisiones tomadas con la propuesta de la tabla: D4 tal cual, D5 un Worker propio, D6 escritura
directa (no propuesta) de las tres tools de registro. **D2 decidida por Luis (7-dic): cada app
con su licencia, independientes.** El Worker exige el benefit de Areté (`SYNC_BENEFIT_IDS`) y la
app lo comprueba al activar y validar (`CONFIG.benefitId`): una key de BookReader no abre Areté.

Pendiente: conectarlo de verdad desde claude.ai y medir la CPU por llamada; llevar F4 a BookReader; F5 (Polar, páginas legales con el consentimiento
de datos de salud, plan de pago de Workers si la CPU del MCP pasa de 10 ms) y deshacer en la app
lo que apunta un agente (hoy se recupera con las versiones del servidor).

## Qué queremos

Que Areté llegue a lo que ya tiene BookReader:

1. **Una licencia de pago (Plus)** que se compra con Polar y se activa con una clave, sin cuentas.
2. **Sync gestionado**: los datos en la nube de Raiatech, cifrados de extremo a extremo, sin Google
   Drive y sin configurar nada.
3. **Un MCP** para que Claude (Code, Desktop y claude.ai), Hermes, opencode o ChatGPT lean el
   historial del atleta y, con permiso, apunten entrenos.

## Lo que hay que saber antes de empezar

**BookReader no ha lanzado Plus.** Su código está hecho (licencias, sync, MCP remoto), pero le falta:

- **Polar real.** Las licencias van en modo simulado: no hay organización ni producto creados.
- **El plan de pago de Workers** (5 $/mes). Las tools del MCP gastan 13–32 ms de CPU por
  llamada, y el plan gratuito da 10 ms. El 20-oct Cloudflare ya cortó 1.187 llamadas.
- **OAuth para los conectores de claude.ai.** Hay un borrador sin commitear.
- **Páginas legales** (términos, privacidad, reembolsos). Polar las exige para aprobar la cuenta.

Son los mismos bloqueos que tendrá Areté. **Propuesta: resolverlos una vez para las dos apps** y
lanzar Plus en las dos con las mismas piezas: una organización de Polar con un producto por app,
el mismo plan de Workers, el mismo OAuth y las mismas páginas legales.

**Areté parte con ventaja en tres cosas:**

- **El motor de sync ya está separado del transporte.** `createSyncEngine({ transport })` en
  `js/sync/engine.js` no sabe de Drive: `js/drive.js` solo aporta `createDriveTransport()`. Un
  proveedor nuevo es otro transporte, sin tocar el merge. En BookReader eso fue su fase F0
  entera.
- **Las herramientas del MCP ya existen.** `js/ai/tools.js` tiene 15 tools de Quirón
  (`get_workouts`, `get_domain_profile`, `get_next_prescription`, `log_workout`…). Son funciones
  puras sobre la db, sin DOM. Un MCP puede ejecutar las mismas: Quirón y Claude ven los mismos
  números.
- **Los datos son pequeños.** Una db híbrida sintética pesa ~140 KB (`evals/fixtures/arete-hibrido.json`)
  y los recorridos GPS van aparte, en IndexedDB. No hay libros de 95 MB ni subidas por partes.

**Y tiene un riesgo que BookReader no tiene: datos de salud.** Peso, frecuencia cardiaca,
molestias y lesiones (`athleteState`) son categoría especial en el RGPD (art. 9). Hace falta:

- consentimiento explícito al activar el sync;
- una política de privacidad que lo diga (Areté no tiene ninguna);
- y el cifrado de extremo a extremo, que deja de ser un extra: así el servidor guarda
  datos que no puede leer.

## Decisiones para Luis (antes de F1)

| # | Decisión | Propuesta |
| --- | --- | --- |
| D1 | ¿Hay demanda? | Mirar en Umami (desde el Mac) usuarios activos de `arete.raiatech.com`, cuántos vuelven y cuántos usan Quirón o Drive. Sin usuarios que vuelvan, Plus no tiene a quién venderse: hacer F1–F3 igual, pero no lanzar hasta tenerlos. |
| D2 | ¿Plus por app o «Raiatech Plus» para las dos? | Una licencia que valga en las dos (un producto en Polar con dos *benefits*). Es más fácil de explicar y comparte cuota y Worker. Alternativa: un producto por app, como dice hoy la memoria de Raiatech. |
| D3 | Precio | El de BookReader (ADR-061: 8 €/mes, anual por decidir), o más bajo si va suelto. |
| D4 | Qué es gratis y qué es Plus | Igual que BookReader: **gratis** todo lo que corre en el dispositivo, el sync por Drive y el MCP local; **Plus**: sync de Raiatech, MCP remoto (Claude, ChatGPT…) e IA de Quirón incluida. Nadie pierde lo que hoy tiene gratis. |
| D5 | ¿Un Worker para las dos apps o uno por app? | Uno por app (`arete-sync`), copiando de `bookreader/workers/sync` solo lo que sirve (índice, CAS, cifrado, emparejamiento, tokens de MCP). Lo gratis de R2 y D1 es por cuenta: los topes se reparten entre los Workers de las dos apps. |
| D6 | Escritura desde agentes | Empezar con `log_workout` y `remember` como propuesta que la app aplica con «Deshacer» (igual que `mcp_changes` de BookReader). Cambiar de plan o de fase, más adelante. |

## Fases

Tamaños como en el BACKLOG de BookReader: `S` (días), `M` (1–2 semanas), `L` (más).

### F0 — Medir y decidir · `S`

- D1–D6 de arriba.
- **Medir la CPU de las tools en un Worker.** Descifrar y parsear una db de 140 KB y llamar a
  `computeProfile` o `nextPrescription`: si pasa de 10 ms, Areté también necesita el plan de pago
  desde el primer día.
- **Inventario de lo que `tools.js` importa.** `buscar_ayuda` carga `ayuda/indice.json` con
  `fetch`, `remember` escribe en `localStorage`… Esas dos necesitan un adaptador en el Worker.

### F1 — Licencia · `S`

Lo de MON2 de BookReader, portado:

- `js/license.js`: `activate(key)`, `validate()` en segundo plano (nunca bloquea), 30 días sin red
  y el evento `license:changed`. Modo simulado (`ARTE-…`) mientras Polar no esté.
- Ajustes → Licencia: campo de clave, estado y enlace al portal de Polar.
- La clave viaja en la exportación de datos: restaurar no gasta otra activación.
- **Ningún paywall todavía.** El gate solo existe en el código hasta F5.

### F2 — Sync de Raiatech · `M`

- **Worker `arete-sync`**: R2 `arete-sync` + D1 `arete-sync`. `POST /v1/sync-token` contra Polar;
  `GET/PUT /v1/o/<path>` con CAS en D1; `GET /v1/list` desde D1 (nunca listar R2); cuota por
  usuario y topes al 80 % de lo gratis.
- **Cifrado en el navegador**: clave AES-GCM por usuario y rutas con hash. Enlace de emparejamiento
  `#pair=…` y frase de recuperación. La pantalla dice claro que sin la frase no hay forma de
  recuperar los datos.
- **`createRaiatechTransport()`**, con la misma interfaz que el de Drive y lo mismo que hoy sube
  Drive: la db, la conversación de Quirón y los recorridos GPS.
- **Ajustes → Copia y sync** con tres salidas: sin sync · Google Drive · Raiatech. Más «Pasar mi
  sync de Drive a Raiatech», y al revés para quien cancela.
- **Consentimiento** de datos de salud al activarlo, con enlace a la política de privacidad.
- Oculto tras `?sync-preview=1` hasta F5.

### F3 — MCP remoto con token · `M`

Funciona con todo lo que acepte una URL y una cabecera `Authorization`: Claude Code, Claude
Desktop, Hermes, opencode y Cursor.

- `POST /mcp` en el Worker `arete-sync` (Streamable HTTP).
- **Tokens de agente** desde Ajustes → Agentes, con permisos `leer` y `escribir`. La clave de datos
  va cifrada con el token, así que el Worker solo puede leer la db mientras dura la llamada de un
  agente con token válido. Revocar = borrar el token.
- **Tools**: las de lectura de `tools.js` tal cual (`get_workouts`, `get_runs`, `get_body_logs`,
  `get_domain_profile`, `get_exercise_history`, `get_next_prescription`, `get_program_detail`,
  `find_exercises`, `explain_exercise`), más `get_plan` (fase, semana y el plan por meses de
  `planMonths`). Escritura según D6, con «Deshacer» en la app.
- Tope de 60 llamadas por token y minuto, y logs sin argumentos (lo que aprendió BookReader el
  20-oct). El namespace del rate limit es por cuenta: usar uno libre (ni 2401–2406, ni 3101–3102).
- **Instrucciones de conexión** en la ayuda, una por cliente: `claude mcp add`, JSON de Claude
  Desktop, `config.yaml` de Hermes y `opencode.json`.

### F4 — OAuth para conectores (claude.ai, ChatGPT) · `M` · compartido con BookReader

claude.ai y ChatGPT no aceptan un token pegado: piden OAuth 2.1 con registro dinámico de clientes.

- Hacerlo **una vez** y usarlo en las dos apps. El GTD (Quirón) ya lo tiene en producción desde el
  22-nov (DCR + CIMD + PKCE, `quiron/tools/gtd_mcp.py`), y el borrador de BookReader está en
  `~/workspace/scratch/bookreader-oauth-wip/`.
- La pantalla «Permitir» se abre en la app (`app.html#mcp-connect=<id>`): es la única que tiene la
  clave para cifrarla con el token que emite.

### F5 — Lanzar · `S` · cuando Polar y lo legal estén

- Polar real: organización, producto(s) y *benefits*; `POLAR_ORG_ID` en el Worker; prueba de punta
  a punta en sandbox.
- Plan de pago de Workers si F0 lo pide.
- **Paywall solo donde hay intención**: activar el sync de Raiatech, crear un token de agente o
  agotar la demo de Quirón.
- Página de precios (Gratis · Plus), Novedades y guías en la ayuda.
- Humo con dos dispositivos reales (móvil y escritorio) y una migración desde un Drive real.

## Orden y dependencias

```
F0 ──► F1 ──► F2 ──► F3 ──► F5
                       └──► F4 (con BookReader) ──► F5
Polar real + páginas legales + plan de Workers ─────────► F5
```

F1–F3 se pueden hacer ya: todo funciona en modo simulado y en prueba, igual que BookReader. Lo que
no depende de código (Polar, KYC, páginas legales) es lo que marca la fecha de lanzamiento, y es
el mismo trabajo para las dos apps.

## Cómo sabremos que funciona

- **Antes de lanzar**: un entreno apuntado en el móvil aparece en el escritorio sin Drive, y
  Claude Code responde «¿qué me toca hoy y con qué peso?» con el mismo número que la app.
- **Tras lanzar (3 meses)**: atletas con sync de Raiatech activo, tokens de agente creados y
  usados en la última semana, conversión de prueba a pago y conflictos (412) por semana.

## Fuera de alcance

- Wearables (HRV, sueño): es la brecha nº 1 del informe de competencia, pero es otro proyecto.
- Planes de varios atletas o entrenadores.
- El wrapper Android: primero decidir si sigue vivo (va por `arete-v100`, la web por `arete-v229`).
