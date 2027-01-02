# Backlog — Areté

Prefijo: ARE
Siguiente código: ARE-18
Quirón: arete
Norma: docs/backlog-y-features.md del repo quiron

Único backlog de Areté y de Areté Run. Los bugs y la deuda que se encuentren de paso también entran aquí, como Idea.
Este repo es público: nada de clientes, dinero, salud ni accesos.

«mejoras N» es el punto N de [`mejoras_arete.md`](mejoras_arete.md), que se vació aquí el 27-dic-2026. El texto antiguo va
entero en `Contexto:` y es de cuando se escribió: el estado de hoy lo dicen los campos, las tareas y el registro.

**Leyenda esfuerzo** (en los títulos `####`): S < 0.5d · M ~1d · L ~2–3d.

## En curso

## En revisión

## Bloqueada

### ARE-1 · Areté dice cómo fue la técnica a partir de un vídeo

- Estado: Bloqueada (Luis: decidir Op1/Op2 y probarlo con un vídeo propio)
- Hecha cuando: con un vídeo de peso muerto rumano (RDL) la app cuenta bien las repeticiones y da los avisos de las
  reglas; si la cámara está mal colocada no da número, solo dice cómo ponerla; y nada de MediaPipe está en `ASSETS`
- Esfuerzo: L
- Antes: T1, T2, T3

Tareas:
- [ ] ARE-1.1 Cargar MediaPipe bajo demanda, sacar los ángulos y contar repeticiones con histéresis (T1)
- [ ] ARE-1.2 Comprobar el encuadre antes de puntuar (T2)
- [ ] ARE-1.3 Escribir las reglas de RDL, peso muerto y sentadilla como funciones puras con tests (T3)

Registro:
- 2026-12-27 · Bloqueada · migrada de T1 a T3; en el código no hay nada empezado y el texto pide decidir antes de empezar · orqui (worker)

Contexto:

#### 🎥 Técnica desde vídeo

_Viene del GTD (área `arete`, 12-dic-2026). Antes de empezar, Luis decide Op1/Op2 y lo prueba con un
vídeo propio; esa decisión está en su GTD._

**Lo medido (PoC del 24-nov-2026).** MediaPipe Pose por fotograma + geometría + reglas; el modelo de
lenguaje solo redacta. Sobre un vídeo de peso muerto de Wikimedia (1280×720, 222 frames): pose en
221/222, 52 ms por fotograma (delegate CPU, VM de 4 núcleos), 2 reps con pausa abajo, cadera 91° →
178°, rodilla 155° → 180°. `js/anim3d/poses.js` ya modela cada patrón (incluido
`romanian-deadlift`) en función de la profundidad de la rep: la silueta ideal ya está escrita.

**Las cuatro trampas medidas:**
1. Promediar lado izquierdo y derecho aplana la señal: hay que elegir lado por visibilidad.
2. El error dominante es la cámara, no el modelo (hombros / torso = 0,52 → ~40° fuera de
   perpendicular). Ver T2.
3. MediaPipe no detecta barras: la «trayectoria de carga» es la de las muñecas. Vale en peso muerto
   y RDL; es falso en sentadilla trasera y press.
4. Segmentar reps por máximos locales sobre-segmenta (4 donde hay 2): hace falta histéresis y
   duración mínima.

**Coste de assets: 20,6 MB** (`vision_wasm_internal.wasm` 14,6 MB + `pose_landmarker_lite.task`
5,8 MB). Nunca en `ASSETS` ni en el precache del service worker.

El PoC (`poc2.html`, `drive.mjs`, `result2.json`) está en `experimentos/pose-tecnica/` del lab y
**no está versionado**: si hace falta, se reconstruye con lo de arriba. El harness de navegador de
Hermes (Lightpanda) muere con este WASM: probar con Chrome real por CDP.

#### T1 — Op1: MediaPipe bajo demanda, ángulos, reglas del RDL y reps con histéresis · `M`

- Cargar MediaPipe **bajo demanda** con el patrón de [`js/leaflet-loader.js`](js/leaflet-loader.js)
  (carga al usarlo y caché de runtime).
- Ángulos por fotograma (cadera, rodilla, torso) del lado más visible.
- Reglas del RDL sobre esos ángulos (salen de T3).
- Contador de reps con histéresis y duración mínima.

#### T2 — Chequeo de encuadre antes de puntuar · `S`

Si la cámara pasa de ~15° del plano sagital, **no hay número**: solo el aviso de cómo colocarla. Se
mide con los mismos landmarks (separación entre hombros partida por longitud del torso).

#### T3 — Reglas por patrón como funciones puras con tests · `S`–`M`

RDL, peso muerto y sentadilla, como funciones puras con sus tests en Vitest, igual que
[`js/progression.js`](js/progression.js). Sin DOM ni MediaPipe: entran ángulos, salen avisos.

**Fuera de este backlog (GTD de Luis):** decidir Op1/Op2 y probarlo con un vídeo propio; medir en
iPhone/Safari real con delegate GPU y el modelo `full`.

### ARE-2 · Una carrera del plan se graba y se guía con Areté Run, y vuelve a Areté

- Estado: Bloqueada (Luis: instalar la 0.1.0 en el móvil y probarla corriendo)
- Hecha cuando: una carrera de una hora con la pantalla bloqueada llega entera a Areté; un 10×400 del plan se hace sin
  mirar el móvil y llega con sus series; y «Empezar» en «Hoy» abre la app sin `?run-preview=1`
- Antes: R0, R1, R2, R3, R4, R5 (relacionada: mejoras 19, en el histórico)
- Detalle: docs/PLAN-ARETE-RUN.md

Tareas:
- [x] ARE-2.1 Preparar la entrada en la PWA: `#run=`, fichero compartido, `/correr` y `assetlinks.json` (R0) (2026-12-08)
- [x] ARE-2.2 Programar la grabación en segundo plano (R1) (2026-12-08)
- [x] ARE-2.3 Programar el pulsómetro por Bluetooth (R2) (2026-12-08)
- [x] ARE-2.4 Programar la sesión guiada por voz (R3) (2026-12-08)
- [x] ARE-2.5 Programar cadencia, barómetro, podómetro y modo cinta (R4) (2026-12-08)
- [x] ARE-2.6 Programar la medición de VFC por la mañana y su aviso en «Hoy» (R5) (2026-12-08)
- [ ] ARE-2.7 Corregir lo que salga de las pruebas de Luis en el móvil; lo que hay que probar está en el plan, «Estado de R1–R5»
- [ ] ARE-2.8 Contrastar R3 con el plan: en el código no se ha encontrado el modo pista (400 m por vuelta) ni repetir una serie, y la app no lee el tope de la tirada pico que manda la PWA
- [ ] ARE-2.9 Enlazar la guía del fabricante cuando el sistema mata la app (plan, «Riesgos»); hoy solo se pide quitar la optimización de batería
- [ ] ARE-2.10 Medir la batería con una carrera real de una hora (plan, «Riesgos»)
- [ ] ARE-2.11 Quitar `?run-preview=1`: que «Empezar» abra Areté Run para todos

Registro:
- 2026-12-27 · Bloqueada · migrada de PLAN-ARETE-RUN.md; R0 a R5 están programadas y hay una 0.1.0, pero nada se ha probado en un móvil · orqui (worker)

Contexto:

Las tareas marcadas están programadas, con sus tests en verde según el plan, y no probadas en un móvil. El código de la
app vive en su propio repo, `arete-run`; su backlog es este. El diseño, las decisiones (D0 a D6) y los riesgos siguen en el plan.

Falta saber también con qué pulsómetro se prueba (plan, «Por decidir»).

## Lista

### ARE-5 · Una carrera grabada con cualquier reloj entra sin convertirla a GPX

- Estado: Lista
- Hecha cuando: un `.fit` de Garmin y otro de COROS entran con su distancia, su desnivel y sus zonas de pulso, los mismos
  que declara el reloj; uno de bici no entra como carrera; y hay tests de los seis casos límite
- Esfuerzo: M
- Antes: mejoras 20, 21, 22, 25

Tareas:
- [ ] ARE-5.1 Leer el fichero como binario cuando la extensión lo pida (mejoras 22)
- [ ] ARE-5.2 Añadir el desnivel declarado al contrato de `metrics()`, antes de cualquier formato nuevo (mejoras 21)
- [ ] ARE-5.3 Leer `.fit` sin dependencias, con sus tests y mirando el deporte (mejoras 20)
- [ ] ARE-5.4 Guardar la serie de pulso y las zonas al importar (mejoras 25)

Registro:
- 2026-12-27 · Lista · migrada de mejoras 20, 21, 22 y 25; comprobado en js/ui/run-import.js y js/ui/running.js que sigue todo igual · orqui (worker)

Contexto:

#### Encontrado investigando la importación de carreras (2026-10)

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

### ARE-8 · Instalada, Areté se ve y se identifica como la app que es

- Estado: Lista
- Hecha cuando: la barra de título de la app instalada tiene el color de la app; el manifiesto lleva `id`, `shortcuts` y
  `screenshots`; y Android no recorta el icono
- Esfuerzo: S
- Antes: mejoras 12, 15

Tareas:
- [ ] ARE-8.1 Que `theme_color` sea el color que enseña la app (mejoras 12)
- [ ] ARE-8.2 Añadir `id`, `shortcuts` y `screenshots`, y separar los iconos `any` y `maskable` (mejoras 15)

Registro:
- 2026-12-27 · Lista · migrada de mejoras 12 y 15; comprobado en manifest.json: solo ha entrado `share_target` desde entonces · orqui (worker)

Contexto:

#### Encontrado en la auditoría de capacidades del navegador (2026-10)

Medido sobre producción (`arete.raiatech.com`, carga fría con la caché HTTP desactivada) y sobre el
árbol a `dff50a1` (`sw.js` v164). El soporte de cada API está leído de
`@mdn/browser-compat-data@8.1.4`, no de memoria. Nada de esto bloquea nada: es la lista de lo que el
navegador ya sabe hacer y la app no le pide.

12. **`theme_color` del manifest no es el de la app.** `manifest.json:9` declara `#d4372c` (rojo) y
    `js/app.js:37-40` (`applyTheme`) escribe `#f4f2f0`/`#131313` en el `<meta>`. El manifest no se
    actualiza nunca, así que una Areté **instalada** lleva la barra de título de un color que la app no
    muestra en ninguna pantalla. Es un bug, no una mejora: o el manifest hereda el valor claro, o se
    documenta que el que manda en tiempo de ejecución es el meta.

15. **El manifest declara 10 miembros.** Faltan: `id` (sin él la identidad de lo instalado se deriva
    de `start_url`, y mover esa página deja huérfanas las instalaciones de antes), `shortcuts`
    (Chrome 96 · Safari 17.4) — "Iniciar sesión" es la acción natural de la pulsación larga y ya
    existe como `switchStrTab()` — y `screenshots`, que es lo que convierte la hoja de instalación de
    Android en una tarjeta con imágenes. Además los **dos** iconos van como `"any maskable"` sobre el
    mismo PNG, así que Android va a recortarlo: el mismo fichero no puede ser `any` y `maskable` a la
    vez. BookReader los separa en ficheros distintos; copiar de ahí.

### ARE-9 · Areté arranca ligera y sin pedir los iconos a un tercero

- Estado: Lista
- Hecha cuando: las fotos y los fotogramas de ejercicios no se descargan al instalar, los ya vistos se siguen viendo
  sin conexión, y `app.html` y `app.css` no piden Material Symbols a Google
- Esfuerzo: M
- Antes: mejoras 13, 14

Tareas:
- [ ] ARE-9.1 Cachear a demanda, con tope, las fotos y los fotogramas de ejercicios (mejoras 13)
- [ ] ARE-9.2 Poner los iconos en SVG; prioridad baja (mejoras 14)

Registro:
- 2026-12-27 · Lista · migrada de mejoras 13 y 14; sigue abierto y ha crecido · orqui (worker)

Contexto:

Medido el 27-dic-2026 sobre los ficheros de `ASSETS` en el disco: 5,9 MB sin comprimir, de los que 1,6 MB son 92 fotos y
2,1 MB, 300 fotogramas 3D que en octubre no estaban. El resto de cifras son de la auditoría de octubre (ver ARE-8).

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

### ARE-12 · Cada referencia del blog está comprobada en su fuente

- Estado: Lista
- Hecha cuando: cada cita de los artículos de `blog/` enlaza a su fuente y dice lo que esa fuente dice, y lo que no se
  encuentra se quita
- Esfuerzo: S
- Antes: mejoras 11 (relacionada: F6 de docs/PLAN-ONTOLOGIA.md)

Tareas:
- [x] ARE-12.1 Comprobar y enlazar por DOI las citas de `blog/dominios.html` (2026-11-07)
- [ ] ARE-12.2 Hacer lo mismo con el resto de artículos de `blog/`, con OpenAlex o Crossref

Registro:
- 2026-12-27 · Lista · migrada de mejoras 11; dominios.html se corrigió el 7-nov y del resto no consta revisión · orqui (worker)

Contexto:

`tools/verify-refs.py`, la herramienta que proponía la F6, no existe. Las citas que nombra el texto (Cejudo, Shailendra y los
PMC) ya no están en el blog; Saeidifard sigue, corregida y con DOI. La revisión está en `docs/matriz-evidencia.md`.

11. **Las referencias del blog siguen sin verificar** (los antiguos #8–#12 de la lista original:
    Cejudo, el cruce Saeidifard/Shailendra, los IDs de PMC). La fase F6 del plan lo resuelve con
    OpenAlex (CC0, sin API key) como herramienta de autoría; no toca la app y es la parte más
    barata de todo el trabajo. Probado: la consulta del weight-bearing lunge test devuelve Bennell
    et al. 1998 (*Aust J Physiother*) y la revisión de 2015 en *Manual Therapy*, con DOI.

### ARE-13 · Tres fallos que hoy pasarían en silencio tienen quien avise

- Estado: Lista
- Hecha cuando: la regresión de dominios corre en una máquina sin el fixture privado; un alias duplicado da un error que
  los nombra todos; y un test falla si el detalle acoplado se queda con `aria-modal="true"`
- Esfuerzo: S
- Antes: mejoras 5, mejoras 9 (review de F3)

Tareas:
- [x] ARE-13.1 R3-001: llenar la ontología, que es lo que el aviso pedía (F0 a F2 del plan) (2026-09-26)
- [ ] ARE-13.2 R3-002: que la regresión no se salte sin aviso cuando falta el fixture
- [ ] ARE-13.3 R3-003: que el error liste todos los alias duplicados
- [ ] ARE-13.4 Fijar con un test lo que hace `setDialogModality` a partir de 1024 (mejoras 5)

Registro:
- 2026-12-27 · Lista · migrada de mejoras 5 y 9; el `aria-modal` hoy es correcto en js/ui/history.js, pero ningún test lo vigila · orqui (worker)

Contexto:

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

5. **`aria-modal="true"` en `.detail-modal` a partir de 1024.** El comentario de `app.css` dice que
   `showDetail` lo pone a `false` cuando el detalle deja de ser modal y se acopla a la derecha;
   conviene comprobar que sigue siendo cierto tras cualquier cambio en el panel, porque si se queda
   en `true` el foco se encierra en un panel que no es modal.

### ARE-16 · Cada sesión trae su calentamiento y su vuelta a la calma, y se pueden saltar

- Estado: Lista
- Hecha cuando: al abrir una sesión de fuerza o un workout, la app propone un calentamiento antes y una vuelta a la calma al terminar, con sus ejercicios y su duración; ambos se pueden saltar con un toque; y hacerlos o saltarlos no cambia las series, la progresión ni los récords
- Esfuerzo: M

Tareas:
- [ ] ARE-16.1 Añadir la activación previa de 8 min: movilidad articular y 8 estiramientos dinámicos a 10-12 reps (zancada lateral dinámica, péndulo de pierna recta, patada con flexión de rodilla, extensión de pierna atrás, aberturas de pecho, flexión-extensión de brazos, encaje y vuelta, camello de pie), de Jay Blahnik (`El libro de los estiramientos`)
- [ ] ARE-16.2 Añadir la vuelta a la calma post-fuerza de 8-10 min: apertura de pecho en marco de puerta, good morning para isquios, flexor de cadera en zancada, cuádriceps de pie, mariposa sentado, perro boca abajo, cobra suave y flexión lateral de cuello; 20-30 s por lado, con tensión-relajación de 5-10 s en los puntos más tensos (Blahnik; Pavel Tsatsouline, `Relax into Stretch`)
- [ ] ARE-16.3 Añadir la vuelta a la calma post-carrera de 15 min: tobillo y planta del pie, gemelo con rodilla recta y doblada, zancada del corredor, isquios tumbado, glúteo/paloma, aductores, plancha invertida, rotación de cadera y apertura de pecho (rutina de resistencia y distancia de Blahnik)

Registro:
- 2027-01-01 · Lista · petición de Luis; va separada de ARE-17 porque aquí el calentamiento y la calma viven dentro de la sesión · orqui (worker)

Contexto:

Idea de Luis: sesiones de calentamiento y estiramiento estilo Freeletics que entren dentro de cada sesión de entrenamiento y que se puedan saltar si se quiere. Hoy `programs/freeletics.json` son solo workouts (rondas de ejercicios) y las sesiones de fuerza de `programs/arete.json` empiezan directamente en la serie principal; en carrera el calentamiento y la vuelta a la calma ya son tramos propios, y `js/plan.js`, `js/run-spike.js` y `js/interference.js` los reconocen para no leerlos como trabajo duro. El bloque nuevo va dentro de la sesión, no como sesión aparte: se puede omitir y no debe entrar en el cómputo de series.

## Idea

### ARE-3 · Areté Run se instala desde Google Play y comparte las carreras con Health Connect

- Estado: Idea
- Detalle: docs/PLAN-ARETE-RUN.md § Después

Tareas:
- [ ] ARE-3.1 Publicarla en la pista interna de Google Play
- [ ] ARE-3.2 Escribir las carreras en Health Connect

Registro:
- 2026-12-27 · Idea · sale de «Después» en PLAN-ARETE-RUN.md; no tiene sentido antes de cerrar ARE-2 · orqui (worker)

Contexto:

Van juntas porque Health Connect exige la revisión de permisos de Google Play. Hasta entonces, el APK firmado va en las releases de `arete-run`.

### ARE-4 · Areté Run sirve sin mirar ni llevar el móvil en la mano

- Estado: Idea
- Detalle: docs/PLAN-ARETE-RUN.md § Después

Tareas:
- [ ] ARE-4.1 Llevarla a Wear OS
- [ ] ARE-4.2 Compartir la ubicación en directo con alguien de confianza
- [ ] ARE-4.3 Dar los avisos de ritmo por los auriculares sin mirar la pantalla

Registro:
- 2026-12-27 · Idea · sale de «Después» en PLAN-ARETE-RUN.md; no tiene sentido antes de cerrar ARE-2 · orqui (worker)

### ARE-6 · El historial de carreras entra de una vez, sin arrastrar ficheros uno a uno

- Estado: Idea
- Antes: mejoras 23 (relacionada: mejoras 24)

Tareas:
- [ ] ARE-6.1 Importar el ZIP de Strava en dos pasadas: el CSV para los totales y los ficheros para las trazas (mejoras 23)
- [ ] ARE-6.2 Traer las carreras de Intervals.icu con la clave personal del atleta (el paso 3 del orden propuesto en ARE-5)

Registro:
- 2026-12-27 · Idea · migrada de mejoras 23 y del «orden propuesto»; necesita antes leer .fit (ARE-5) · orqui (worker)

Contexto:

23. **Un historial de Strava son 140 arrastres de fichero, uno a uno.** El export masivo es un ZIP
    **heterogéneo**: el mismo archivo trae `.fit`, `.fit.gz` y `.gpx`, más un `activities.csv` con
    `activity_date, activity_type, elapsed_time, moving_time, distance, max_heart_rate,
    averag_heart_rate, elevation_gain, filename` — y `filename` vacío cuando la actividad no tiene
    fichero (carreras manuales, cinta). Diseño correcto: **dos pasadas**, CSV para los totales de las
    que no tienen fichero y ficheros para las trazas, con `findDuplicate` (fecha + distancia ±0,05 km)
    como cruce, que ya existe. Son ~100 líneas de lector de ZIP con `DecompressionStream('deflate-raw')`
    (nativo, baseline) leyendo entrada a entrada, sin cargar el ZIP en memoria.

Los límites de Intervals.icu están medidos en ARE-7.

### ARE-10 · Cambiar de pantalla y recorrer listas largas va suave

- Estado: Idea
- Antes: mejoras 16, 17

Tareas:
- [ ] ARE-10.1 Cambiar de pestaña con `startViewTransition()` (mejoras 16)
- [ ] ARE-10.2 Pintar solo lo visible en historial y catálogo con `content-visibility` (mejoras 17)
- [ ] ARE-10.3 Pasar el layout ancho de `@media` a `@container` (mejoras 17)

Registro:
- 2026-12-27 · Idea · migrada de mejoras 16 y 17; nada empezado, y falta decir qué se mide para darla por hecha · orqui (worker)

Contexto:

Hoy hay 26 líneas con `min-width:1024px` en `app.css`, no 21. El contexto de la auditoría está en ARE-8.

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

### ARE-11 · El perfil mide a una mujer con umbrales de mujer

- Estado: Idea
- Antes: mejoras 7

Tareas:
- [ ] ARE-11.1 Buscar datos normativos femeninos para cada métrica y dejarlos con su fuente
- [ ] ARE-11.2 Añadir la columna y dejar elegirla en el perfil

Registro:
- 2026-12-27 · Idea · migrada de mejoras 7; faltan los datos normativos, y sin ellos no hay qué programar · orqui (worker)

Contexto:

7. **Tabla de umbrales femenina.** Los umbrales de los 7 dominios están calibrados para hombre de
   ~75 kg y así se declara en pantalla (`CALIBRATION_NOTE`). Falta la columna femenina; necesita
   datos normativos, no código.

### ARE-14 · El descanso entre series se cuenta en un solo sitio

- Estado: Idea
- Antes: mejoras 6

Registro:
- 2026-12-27 · Idea · migrada de mejoras 6; siguen los dos, js/ui/timer.js y js/ui/set-runner.js, y falta decidir cuál se queda · orqui (worker)

Contexto:

6. **Dos temporizadores de descanso viven en paralelo.**** `.timer-bar` (la barra de la pestaña
   Actividad) y el anillo del `.set-runner` cuentan lo mismo con dos implementaciones distintas
   (`js/ui/timer.js` y `js/ui/set-runner.js`). No es un fallo de presentación y no se ha tocado,
   pero es la clase de duplicación que acaba divergiendo.

### ARE-15 · El atleta sabe cuántas series hace por grupo muscular

- Estado: Idea
- Antes: mejoras 10

Registro:
- 2026-12-27 · Idea · es lo que quedaba de mejoras 10: por patrón ya se cuenta, por músculo no · orqui (worker)

Contexto:

El volumen por patrón ya lo calcula `patternVolume()` en `js/ai/metrics.js`, y Quirón lo recibe. Falta lo mismo por grupo
muscular, y ninguna pantalla enseña ninguno de los dos. El texto original está en el histórico.

### ARE-17 · Hay sesiones de estiramientos completas y guiadas

- Estado: Idea

Tareas:
- [ ] ARE-17.1 Montar la sesión completa de 25-30 min en tres bloques: columna y respiración (descompresión colgando, flexión lateral, rotación, cobra mejorada, gato-camello); tren inferior con tensión-relajación (isquios good morning, flexor de cadera en zancada y karate stance, aductores, gemelo, cossack, split frontal suave); tren superior y cierre (apertura de pecho, alcance overhead, escápula-dorsal, muñecas, cuello/trapecio, niño); pautas de tensión-relajación de 5-10 s de tensión y soltar según Pavel Tsatsouline (`Relax into Stretch`)

Registro:
- 2027-01-01 · Idea · petición de Luis; falta concretar qué hace «más profesionales» (duración, guía, ejercicios) antes de poder darla por Lista · orqui (worker)

Contexto:

Idea de Luis: sesiones de estiramientos más profesionales, más completas y guiadas. No es el calentamiento dentro de la sesión (ARE-16): aquí son sesiones sueltas, a las que se entra como a cualquier otra sesión, con una secuencia completa y guía paso a paso. Antes de programarla hay que concretar con Luis qué significa «más profesional»: si es una rutina por zona o por objetivo, cuánto dura y si la guía es texto, audio o imágenes/3D.

## Descartada

### ARE-7 · Areté lee las carreras de la API de Strava

- Estado: Descartada (sus condiciones no dejan usar los datos con Quirón ni guardarlos más de 7 días)
- Antes: mejoras 24

Registro:
- 2026-12-27 · Descartada · migrada de mejoras 24, que ya estaba descartada por política · orqui (worker)

Contexto:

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

## Hecha (las últimas 10; el resto, en BACKLOG-HISTORICO.md)

Lo hecho antes de la migración está en [`BACKLOG-HISTORICO.md`](BACKLOG-HISTORICO.md).

## Códigos antiguos

`mejoras_arete.md` usaba dos veces el 9: van con apellido. Los BUG, TASK y FEAT son de `arete-android`, archivado, y no se migran.

| Antes | Ahora |
|---|---|
| T1 | ARE-1.1 |
| T2 | ARE-1.2 |
| T3 | ARE-1.3 |
| R0 a R5 | ARE-2.1 a ARE-2.6, por orden |
| D0 a D6 (decisiones de Areté Run) | Siguen en docs/PLAN-ARETE-RUN.md |
| mejoras 1 | Histórico |
| mejoras 2 | Histórico |
| mejoras 3 | Histórico |
| mejoras 4 | Histórico |
| mejoras 5 | ARE-13.4 |
| mejoras 6 | ARE-14 |
| mejoras 7 | ARE-11 |
| mejoras 8 | Histórico |
| mejoras 9 (review de F3) | ARE-13; R3-001 es ARE-13.1, R3-002 es ARE-13.2 y R3-003 es ARE-13.3 |
| mejoras 9 (`propose_session`) | Histórico |
| mejoras 10 | Histórico; lo que quedaba, en ARE-15 |
| mejoras 11 | ARE-12 |
| mejoras 12 | ARE-8.1 |
| mejoras 13 | ARE-9.1 |
| mejoras 14 | ARE-9.2 |
| mejoras 15 | ARE-8.2 |
| mejoras 16 | ARE-10.1 |
| mejoras 17 | ARE-10.2 y ARE-10.3 |
| mejoras 18 | Histórico |
| mejoras 19 | Histórico |
| mejoras 20 | ARE-5.3 |
| mejoras 21 | ARE-5.2 |
| mejoras 22 | ARE-5.1 |
| mejoras 23 | ARE-6.1 |
| mejoras 24 | ARE-7; Intervals.icu, en ARE-6.2 |
| mejoras 25 | ARE-5.4 |
| mejoras 26 | Histórico |
