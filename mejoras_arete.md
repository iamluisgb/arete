# Mejoras pendientes — Areté

Bugs y deuda encontrados de paso y anotados en vez de arreglados sobre la marcha. El sitio donde
apuntar lo que no toca ahora.

> Nota: este fichero se recrea aquí durante el pase del design system porque `AGENTS.md` lo cita y no
> existía en el árbol. Si aparece una versión anterior con más entradas, fusiónalas: la numeración
> alta (#7, la tabla de umbrales femenina) viene de esa lista.

## Encontrado durante el design system (2026-08)

**Resueltos en la fase 2** (se dejan escritos porque el porqué sigue valiendo):
los puntos 1, 2, 3 y 4 de abajo están cerrados. El 5 sigue abierto.


1. ~~**`--text-sec` no existe.**~~ **RESUELTO.** Se usa 7 veces en `app.css` (`.run-type-card-desc`,
   `.run-type-extra label`, `.run-type-pace-target-label`, `.run-type-race-label`,
   `.run-type-race-eta`, `.run-type-interval-seg`, `.run-type-elev-label`) y no está declarada en
   ningún `:root`. Esos textos, que deberían ser secundarios, heredan el color del contenedor. Se
   arregla al migrar las pantallas de carrera (fase 2, paso 7); no se toca ahora porque cambiaría el
   aspecto de una pantalla que este pase no rediseña.

2. ~~**El parche de contraste del texto funcional de la sesión ya no hace lo que dice.**~~ **RESUELTO** — borrado, con las cifras en `DESIGN_SYSTEM.md` §3.3.
   El diagnóstico original, para el registro: El bloque
   "Contraste del texto funcional de la sesión" de `app.css` sube el alfa a `.78` en tema claro para
   `.ex-card .sets-header`, `.ex-card .set-label`, `.sr-load span`, `.sr-lbl` y `.sr-did-k`, con el
   comentario de que `--text2` "da 2,86:1 y falla AA". Medido hoy: `--text2` (alfa `.80`) da
   **5,34:1** sobre blanco y el override de `.78` da **5,06:1**. El parche **baja** el contraste. Su
   propio comentario dice "PENDIENTE: revisar a nivel de sistema". Se borra al migrar el runner de
   sesión (fase 2, paso 8).

3. ~~**Dos acciones primarias en "Hoy".**~~ **RESUELTO** — Fuerza es la primaria y Running la secundaria; el color de dominio sobrevive en el icono. `#dashStartBtn` (rojo) y `#dashStartRunBtn` (cian) compiten
   con el mismo peso visual. Viola el presupuesto del acento (`DESIGN_SYSTEM.md` §2.3). Se resuelve
   al migrar el dashboard (fase 2, paso 3), decidiendo cuál de los dos es la acción del día.

4. ~~**`.hi-edit-btn` es un botón rojo por fila de tabla.**~~ **RESUELTO** en Cuerpo con un override
   acotado. En el historial de fuerza y en el de carrera aparece una vez por tarjeta, no una por
   fila de tabla, así que ahí no compite con nada y se queda como está.

## Abierto

9. **Advisory de la review nativa de F3 (review-6f2d3b1243e2ecaf, aprobada).** Tres hallazgos
   no bloqueantes que quedan como trabajo futuro separado (detalle completo en el ledger de
   gentle-ai; aquí la ubicación y la naturaleza):

   - **R3-001 (WARNING)** — `js/domains.js:182-184`, `liftMetric()`: lo que no está en la
     ontología devuelve `null` y no cuenta, en silencio. Correcto por decisión D1, pero hasta
     que F0–F2 llenen la ontología, cualquier ejercicio no sembrado (accesorios, patrones)
     escapa a la derivación. Se cierra con las fases siguientes del plan.
   - **R3-002 (WARNING)** — `tests/domains.test.js:402-403`: la regresión sobre el fixture real
     es `skipIf(!existsSync(REAL))`; en máquinas sin el fixture gitignoreado el test se salta
     en silencio y la cobertura de regresión desaparece sin aviso.
   - **R3-003 (SUGGESTION)** — `js/exercise-ontology.js:137-146`: el índice de firmas lanza
     `Error` en carga de módulo si hay alias duplicado. Es fail-fast deliberado, pero un error
     de construcción más descriptivo (listar todos los duplicados, no solo el primero) ayudaría
     al mantenimiento.

6. **Dos temporizadores de descanso viven en paralelo.**** `.timer-bar` (la barra de la pestaña
   Actividad) y el anillo del `.set-runner` cuentan lo mismo con dos implementaciones distintas
   (`js/ui/timer.js` y `js/ui/set-runner.js`). No es un fallo de presentación y no se ha tocado,
   pero es la clase de duplicación que acaba divergiendo.

5. **`aria-modal="true"` en `.detail-modal` a partir de 1024.** El comentario de `app.css` dice que
   `showDetail` lo pone a `false` cuando el detalle deja de ser modal y se acopla a la derecha;
   conviene comprobar que sigue siendo cierto tras cualquier cambio en el panel, porque si se queda
   en `true` el foco se encierra en un panel que no es modal.

## Ontología de ejercicios (2026-08)

Plan completo en [`docs/PLAN-ONTOLOGIA.md`](docs/PLAN-ONTOLOGIA.md) — siete fases, con las
decisiones ya cerradas. Resumen de por qué está aquí:

8. **Los ejercicios son texto libre y eso rompe la fuente de verdad del perfil.** `LIFT_PATTERNS`
   en `js/domains.js` resuelve los cuatro básicos con cuatro regex: un front squat o un hex-bar
   deadlift no matchean, así que el atleta entrena y su nivel no se mueve. Es un bug de
   integridad en el núcleo del producto, no una carencia del agente — **la fase F3 del plan es
   independiente y merece hacerse aunque el resto se aparque.**

9. **`propose_session` no está anclado a ningún catálogo.** Ante "algo para mi punto débil, en
   casa", los ejercicios y el material salen de la cabeza del modelo; nada comprueba que existan
   ni que se puedan hacer con lo que hay. Es la segunda alucinación de este dominio —el ejercicio
   inventado— y hoy no la caza ningún check, al contrario que el número inventado (`cifras`).

10. **No hay volumen por patrón ni por grupo muscular.** "12 series de empuje contra 4 de
    tracción" es imposible de calcular porque la app no sabe qué es empuje. Es la clase de lectura
    que separa a un entrenador de un tracker y encaja en el formato RESUMEN que ya existe.

11. **Las referencias del blog siguen sin verificar** (los antiguos #8–#12 de la lista original:
    Cejudo, el cruce Saeidifard/Shailendra, los IDs de PMC). La fase F6 del plan lo resuelve con
    OpenAlex (CC0, sin API key) como herramienta de autoría; no toca la app y es la parte más
    barata de todo el trabajo. Probado: la consulta del weight-bearing lunge test devuelve Bennell
    et al. 1998 (*Aust J Physiother*) y la revisión de 2015 en *Manual Therapy*, con DOI.

**Medición que acota el coste:** de los 89 ejercicios de `exercise-media.js`, solo **24 (27%)**
casan exacto contra `free-exercise-db` tras normalizar, y el emparejamiento difuso produce pares
equivocados con alta confianza (`Remo con Barra → Curl con barra`, `Burpee con flexión → Burpees
sin Flexión`). El mapeo se revisa a mano, entero: es la fase que domina el esfuerzo.

## Encontrado en la auditoría de capacidades del navegador (2026-10)

Medido sobre producción (`arete.raiatech.com`, carga fría con la caché HTTP desactivada) y sobre el
árbol a `dff50a1` (`sw.js` v164). El soporte de cada API está leído de
`@mdn/browser-compat-data@8.1.4`, no de memoria. Nada de esto bloquea nada: es la lista de lo que el
navegador ya sabe hacer y la app no le pide.

12. **`theme_color` del manifest no es el de la app.** `manifest.json:9` declara `#d4372c` (rojo) y
    `js/app.js:37-40` (`applyTheme`) escribe `#f4f2f0`/`#131313` en el `<meta>`. El manifest no se
    actualiza nunca, así que una Areté **instalada** lleva la barra de título de un color que la app no
    muestra en ninguna pantalla. Es un bug, no una mejora: o el manifest hereda el valor claro, o se
    documenta que el que manda en tiempo de ejecución es el meta.

13. **Las 110 fotos de ejercicios son 2,1 MB de los 3,31 MB del precache (63 %).** `sw.js` precachea
    las 110 (110 de 110 en `ASSETS`, v164) en `install`, y solo hacen falta si se abre el catálogo.
    Cachearlas a demanda con un tope LRU deja el precache inicial en ~1,2 MB sin quitar nada offline.

14. **Material Symbols: una dependencia de terceros en el camino crítico para 35 iconos.**
    `app.html:18` sigue pidiendo Inter a `fonts.googleapis.com`, y la hoja de Material Symbols entra
    por `@import url(…) layer(vendor)` en `app.css:35` con un `<link rel="preload">` de consuelo en
    `app.html:22` (el comentario de `app.css:30-34` explica por qué: sin capa ganaba a las 20 reglas de
    tamaño de icono). El apaño está bien hecho — pero sigue habiendo **dos round-trips a un tercero en
    el arranque de una app que se vende offline**, y viaja el fichero de iconos completo para 35
    glifos (`material-symbols-outlined` aparece 35 veces en `app.html`). Con SVG en línea desaparecen
    las tres cosas a la vez: la dependencia, el `@import` bloqueante y la pelea de capas. `assets/icons/`
    ya existe. Prioridad honesta: **baja** — hoy funciona y el preload ya mitiga la latencia.

15. **El manifest declara 10 miembros.** Faltan: `id` (sin él la identidad de lo instalado se deriva
    de `start_url`, y mover esa página deja huérfanas las instalaciones de antes), `shortcuts`
    (Chrome 96 · Safari 17.4) — "Iniciar sesión" es la acción natural de la pulsación larga y ya
    existe como `switchStrTab()` — y `screenshots`, que es lo que convierte la hoja de instalación de
    Android en una tarjeta con imágenes. Además los **dos** iconos van como `"any maskable"` sobre el
    mismo PNG, así que Android va a recortarlo: el mismo fichero no puede ser `any` y `maskable` a la
    vez. BookReader los separa en ficheros distintos; copiar de ahí.

16. **Las pantallas cambian de golpe.** `js/ui/nav.js:31-40` conmuta `classList` (`.section.active`) y
    el panel aparece sin transición; lo mismo con las subpestañas (`js/ui/nav.js:99-104`).
    `document.startViewTransition()` (Chrome 111 · Safari 18 · Firefox 144) da la transición nativa,
    degrada solo donde no exista y no necesita polyfill. Con cinco pestañas más los paneles, es la
    mejora de sensación más barata que queda.

17. **21 bloques `@media (min-width:1024px)` en `app.css` para el layout de escritorio.** El layout
    depende del ancho del panel, no del viewport: `@container` (Chrome 105 · Safari 16 · Firefox 110)
    es la herramienta correcta y colapsa la matriz. **Ojo, esto no es volver a lo que ya se quitó:**
    `app.css:2132-2137` documenta que la `container-type` del segmentado se retiró porque aplica
    contención de layout y el segmentado ya no vive en el carril de 168 px. La propuesta es para el
    layout ancho, no para resucitar ese caso. De paso, `content-visibility: auto` (Chrome 85 ·
    Safari 18 · Firefox 125) en historial y catálogo, que pintan todas sus filas aunque estén fuera de
    pantalla.

18. ~~**No se pide almacenamiento persistente.**~~ **RESUELTO (2026-12-07)** en `js/persist.js`: se pide al arrancar y tras cada guardado, una vez por sesión y solo cuando ya hay datos (Firefox enseña un aviso). Los datos viven en `localStorage` (`loadDB()`) y nada
    llama a `navigator.storage.persist()` (Chrome 55 · Safari 15.2 · Firefox 57). El respaldo de Drive
    es la red de seguridad real, pero persistir el origen cubre la ventana entre sincronizaciones.
    BookReader ya lo pide (`js/sync/blobs.js`).

19. **El wrapper Android va 64 versiones de caché por detrás.** `arete-android/www/` es una copia del
    23-may: su `sw.js` dice **`arete-v100`** contra el **v164** actual, y su `app.css` pesa 80 115 B
    frente a los 235 873 B de hoy (casi un tercio). El repo no recibe commits desde el 2026-07-28
    (`bae9d9f`), ni en local ni en `origin/main`. Y como Capacitor sirve desde `https://localhost`, el
    APK y la PWA son **dos orígenes con dos almacenes**: los datos no son el mismo juego.
    `scope_extensions` (Chrome 138) es la vía moderna para declararlos la misma app;
    `related_applications` (Chrome Android 44) es la señal antigua. Antes de decidir nada:
    ¿el wrapper sigue vivo, o es deuda que conviene retirar?

## Encontrado investigando la importación de carreras (2026-10)

La pregunta era si Areté puede descargarse las sesiones de Strava o de otra app con API. Se midió
con **seis `.fit` reales** (Garmin fenix 2 y fenix 5, COROS Pace 2, developer fields, timestamps
comprimidos y uno grabado con la app de Strava en Android), cruzados contra `python-fitparse`, y con
un prototipo de parser de **190 líneas y cero dependencias** que se conserva en
`activity-data-interop/scripts/fit-parse.mjs` del lado del agente. Todo lo de abajo sale de ese
ejercicio, no de la documentación.

20. **El `.FIT` sigue sin leerse, y es el formato nativo de cualquier Garmin.** `js/ui/run-import.js`
    (línea ~192) lanza `ImportError('Los .FIT todavía no…')`, así que el atleta que graba con reloj
    tiene que exportar GPX a mano actividad por actividad. Es la fricción más cara que queda en la
    escalera "importar > manual > GPS". Medido: el prototipo lee los tres ficheros sanos con **cero
    discrepancias** contra la implementación de referencia (records, cobertura GPS y de FC, distancia,
    primer y último timestamp, totales del `session`), y además es **más tolerante que la referencia**:
    el COROS Pace 2, que `fitparse` rechaza por tamaños de campo mal declarados, sale entero (11.272
    records, 32.145,76 m que cuadran con el `session` al metro), y un fichero truncado no revienta.
    Coste medido del prototipo: 190 líneas; con tests, **2–3 horas**. De paso, el `session` trae
    `sport` (1 = running, 2 = cycling): hoy un `.fit` de bici entraría como carrera porque
    `saveImportedRun` fija `type: 'libre'`.

21. **Si entra FIT sin tocar el contrato de `metrics()`, el desnivel se multiplica por cuatro.**
    Medido en `activity-small-fenix2-run.fit`: el `session` declara **64 m** de ascenso y sumar los
    deltas positivos de la traza da **257 m** (4×). Con un umbral de histéresis de 3 m sigue dando
    149 m (2,3×). `metrics()` suma deltas brutos sin suavizar; el reloj filtra con barómetro. La
    distancia y la duración ya tienen vía declarada (`declarada.distancia` / `declarada.duracion`, la
    misma que usa el TCX); **el desnivel no**. Hay que añadir `elevacion` al contrato *antes* de
    enchufar cualquier formato nuevo, o el número que hoy está bien empeora al mejorar el importador.

22. **`readFile` devuelve texto y eso bloquea todo binario.** `js/ui/run-import.js` usa
    `FileReader.readAsText`, correcto para GPX/TCX y corrupto para `.fit`, `.fit.gz` y `.zip`. Hace
    falta una `readFileBytes` con `readAsArrayBuffer` y elegir según la extensión, antes de tocar
    cualquier parser nuevo.

23. **Un historial de Strava son 140 arrastres de fichero, uno a uno.** El export masivo es un ZIP
    **heterogéneo**: el mismo archivo trae `.fit`, `.fit.gz` y `.gpx`, más un `activities.csv` con
    `activity_date, activity_type, elapsed_time, moving_time, distance, max_heart_rate,
    averag_heart_rate, elevation_gain, filename` — y `filename` vacío cuando la actividad no tiene
    fichero (carreras manuales, cinta). Diseño correcto: **dos pasadas**, CSV para los totales de las
    que no tienen fichero y ficheros para las trazas, con `findDuplicate` (fecha + distancia ±0,05 km)
    como cruce, que ya existe. Son ~100 líneas de lector de ZIP con `DecompressionStream('deflate-raw')`
    (nativo, baseline) leyendo entrada a entrada, sin cargar el ZIP en memoria.

24. **La API de Strava está descartada por política, no por dificultad.** Desde el 1-jun-2026 exige
    suscripción de desarrollador (~11,99 $/mes) y tope de 10 atletas sin revisión; la API Policy
    §5.3 prohíbe usar sus datos en cualquier aplicación de IA —"ingestion into a context window or
    working memory"—, lo que deja a **Quirón ciego a esas carreras** porque el snapshot de
    `js/ai/context.js` las mete en el prompt; y §6.2 limita la caché a 7 días, incompatible con un
    historial que se guarda para siempre. Lo único que salva el diseño es §6.6: el export del atleta
    es un derecho explícito, y un fichero que el atleta entrega no es dato de API. La alternativa viva
    es **Intervals.icu**: clave personal en Ajustes (Basic auth `API_KEY:<clave>`), sin registrar app,
    sin OAuth, sin servidor, sin cuota negociada, con `GET /api/v1/athlete/0/activities` y
    `GET /api/v1/activity/{id}/file` (devuelve `.fit`, `.gpx` o `.tcx`, gzip; enrutar por `file_type`).
    Su límite: **no reexpone por API lo que viene de Strava** (sus webhooks no se emiten para
    actividades de Strava), así que la fuente tiene que ser el dispositivo o el fichero original.

25. **La serie de FC y las zonas se tiran aunque el fichero las traiga.** `saveImportedRun`
    (`js/ui/running.js:1594`) fija `hrTimeSeries: null` y `hrZoneTimes: null`, y el almacén pesado ya
    existe (`js/run-store.js`, IndexedDB `areteRuns`, campos `route, splits, hrTimeSeries,
    hrZoneTimes, segments`). Un `.fit` trae la FC segundo a segundo: zonas de FC y "tiempo en
    intensidad" reales salen gratis, y es justo lo que le falta al informe de Quirón para hablar de
    intensidad en vez de solo de media y máxima.

**Orden propuesto:** (1) `parseFitActivity` + `readFileBytes` + `elevacion` declarada, con los seis
tests de casos límite; (2) import de ZIP con la doble pasada CSV/ficheros; (3) cliente de Intervals,
que es lo más corto de los tres. El paso (1) es el que desbloquea los otros dos y también el `.FIT`
suelto de Garmin.

## Anterior (recuperar de la lista original si aparece)

7. **Tabla de umbrales femenina.** Los umbrales de los 7 dominios están calibrados para hombre de
   ~75 kg y así se declara en pantalla (`CALIBRATION_NOTE`). Falta la columna femenina; necesita
   datos normativos, no código.

## Documentación (2026-11-15, al escribir `docs/PROPUESTA-AYUDA.md`)

26. **Las cifras del repo ya no cuadran con el código, y nada lo comprueba.** `AGENTS.md` dice
    «ontología de 89 ejercicios» y `EXERCISE_ONTOLOGY` tiene **82**; `docs/INFORME-COMPETENCIA.md`
    describe «10 tools: 6 lectura, 2 propuesta, 1 escritura, 1 prescripción» y `js/ai/tools.js` tiene
    **14** (8 de lectura, 4 de escritura, 2 de memoria). Ninguna de las dos es una errata grave, pero
    las dos son la misma clase de error: un número escrito a mano en un documento que describe código
    que se mueve. La referencia de la ayuda (§5 de la propuesta) se genera de `js/domains.js`,
    `js/exercise-ontology.js`, `ATAJOS` y el catálogo de planes, y `tests/ayuda.test.js` falla si el
    documento y el código discrepan — el mismo recurso que ya usan los grafos de FnF y que aquí
    resolvería también estas dos fichas. Mientras no exista, cualquier cifra nueva en un `.md` se
    escribe con su fichero de origen al lado. *Esfuerzo: el del generador de la ayuda, no uno aparte.*
