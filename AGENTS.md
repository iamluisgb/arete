# AGENTS.md — Areté

PWA de entrenamiento híbrido (fuerza + resistencia). 100% frontend, vanilla JS con módulos ES,
sin build step: lo que hay en el repo es lo que se sirve.

## Desarrollo
- Servir en local: `python3 -m http.server` y abrir `index.html` (landing) o `app.html` (la app).
  Hace falta un servidor: los módulos ES y el service worker no funcionan con `file://`.
- `npm test` — vitest sobre `tests/` (jsdom). `npm run test:watch` para iterar.
- **Al iterar en el navegador, el service worker sirve la versión cacheada** y tus cambios en
  `js/` no aparecen. Desregístralo y vacía cachés desde DevTools, o abre desde otro puerto.

## Datos largos no rompen la app

Un nombre de ejercicio de 70 caracteres, seis series de doce repeticiones o una nota de 200 no
pueden empujar el documento en horizontal. Las tablas van dentro de `.table-scroll`; los valores que
no caben bajan un escalón (`.tile-value--sm`) o envuelven, nunca parten la página. Se comprueba con
datos patológicos a 390 y 320px **midiendo `scrollWidth` contra el viewport**, no a ojo.

## Sistema de diseño: las reglas son tests

`DESIGN_SYSTEM.md` es la doctrina; [`tests/design-system.test.js`](tests/design-system.test.js) es
lo que la hace cumplir en `npm test`, y [`patterns.html`](patterns.html) es la galería viva (uso
interno: **no** está en `PUBLIC`, no se despliega ni se precachea).

- **Si un test te frena, no lo relajes**: crea el token o usa el patrón. Los techos de tamaños
  sueltos y de hex ("solo pueden bajar") congelan la deuda que ya había para que no crezca.
- **Un componente nuevo se añade a `patterns.html` en el mismo commit.**
- El test ya cazó tres tokens inexistentes (`--radius`, `--color-border`, `--color-text`) que
  llevaban meses dejando bordes transparentes y radios cuadrados sin ningún error en consola.
- **La acción principal va en tinta** (`--color-action-ink`); el rojo es dominio y récord. El nav
  activo es fondo y peso, nunca una banda de acento.
- **En una cabecera no se mezclan sitios y acciones.** Quirón tenía cinco botones iguales: tres
  abrían un sitio (informe, memoria, historial) y dos actuaban (nueva, cerrar). Los sitios van a un
  menú con su nombre escrito; en la cabecera quedan las acciones y el `aria-label`.
- **Un nombre propio no explica nada.** "Quirón" necesita su subtítulo ("tu coach") y un icono que
  se lea a 24px: el avión de papel que llevaba decía "enviar".
- **Pestañas solo para sitios.** Las pestañas de Quirón son `Chat · Memoria`; Informe es una acción,
  Historial un selector y Ajustes navega fuera — esos viven en el menú. Una pestaña que solo sirve
  para salir de ella es un callejón.

## Animaciones 3D de ejercicio

Un ejercicio nuevo son datos en `js/anim3d/moves.js` y `npm run anim3d -- build <id>`: mide, corrige
choques, genera ilustraciones y actualiza el service worker. Guía en [`docs/ANIM3D.md`](docs/ANIM3D.md).

## Los 7 dominios — el núcleo del producto

Areté no es un tracker: mide **7 dominios de rendimiento** y tu nivel es **el más bajo**. La
tesis está argumentada en [`blog/dominios.html`](blog/dominios.html) y es código en
[`js/domains.js`](js/domains.js), que es la **fuente de verdad del perfil**.

Dos reglas que no se negocian, porque son el producto:
1. El nivel de un dominio es el **mínimo** de sus métricas (un OHP rezagado no se disuelve en
   una media).
2. El nivel global es el **mínimo de los dominios medidos**. Los que faltan **no** cuentan como
   nivel 0 — eso convertiría cualquier perfil incompleto en nivel I; el perfil se marca
   `provisional` en su lugar.

Las métricas llegan por dos vías y la UI distingue una de otra:
- **Derivadas** — salen solas de lo ya registrado: los cuatro básicos en ratio al peso corporal
  (Epley + el peso más reciente de `bodyLogs`), las dominadas sin lastre del historial y el
  mejor 5K de `runningLogs`. Sin peso corporal no hay ratios de fuerza, y el perfil lo dice.
- **Medidas** — `db.domainTests`, un registro por métrica con su fecha. Caducan (6 semanas los
  tests baratos, 10 los caros). Un test manual **siempre gana** a la derivación.

```mermaid
flowchart TD
    subgraph DER["Derivadas — salen solas de lo registrado"]
        SER["Series de los cuatro básicos"] --> CAP{"¿Más de 12 reps?<br/>REP_CAP"}
        CAP -->|"sí"| NUL["Epley devuelve null:<br/>la serie no cuenta"]
        NUL -.->|"ningún básico estimable"| UNR["unratedLifts() lo avisa<br/>en el perfil"]
        CAP -->|"no"| EP["e1RM por Epley<br/>máximo histórico"]
        BW["Peso más reciente<br/>de bodyLogs"] --> RAT["Ratio al peso corporal"]
        EP --> RAT
        RAT --> MD["Métrica derivada"]
        PU["Dominadas sin lastre<br/>del historial"] --> MD
        RUN["Mejor 5K<br/>de runningLogs"] --> MD
    end

    subgraph MEDS["Medidas — db.domainTests"]
        TEST["Una fila por métrica,<br/>con su fecha e id propio"] --> CAD{"¿Caducado?<br/>6 semanas los baratos · 10 los caros"}
        CAD -->|"no"| MM["Métrica medida"]
    end

    CAD -.->|"sí: vale la derivada"| MD
    MD --> VAL["Valor de la métrica"]
    MM -->|"el test manual siempre gana"| VAL
    VAL --> DOM["Nivel del dominio =<br/>mínimo de sus métricas"]
    DOM --> Q{"¿Dominio medido?"}
    Q -->|"sí"| GLO["Nivel global =<br/>mínimo de los dominios medidos"]
    Q -->|"no"| PROV["No cuenta como nivel 0:<br/>el perfil se marca provisional"]
```

**Epley no estima por encima de 12 reps** (`REP_CAP`, en `js/domains.js` y en
[`js/ai/metrics.js`](js/ai/metrics.js)): devuelve `null` y la serie no cuenta. Por encima de ahí
las fórmulas divergen a doble dígito y el número habla de capacidad de trabajo, no de fuerza
máxima — un OHP de 45 kg × 20 sale a 75 kg, que para un atleta de 75 kg es 1.00×BW, nivel V. Y
como la derivación se queda con el **máximo histórico**, una sola serie de volumen fija la
métrica para siempre. El daño no es un número feo: infla un dominio, el mínimo global se va a
otro sitio y el perfil deja de señalar la debilidad real, que es lo único que hace. Si por el
tope no queda ninguna serie estimable de un básico, `unratedLifts()` lo detecta y el perfil lo
dice — un dominio vacío sin explicación se lee como un fallo de la app.

Un test manual guarda **una fila por métrica, con ids distintos**: el merge de Drive deduplica
por id y tres McGill con el mismo id se comerían entre ellos.

Los umbrales están calibrados para hombre de ~75 kg. Está declarado en pantalla
(`CALIBRATION_NOTE`), no solo en el blog: falta la columna femenina (ver ARE-11 en `BACKLOG.md`).

## Navegación

`Hoy · Entrenar · Perfil · Cuerpo · Más`.

**Entrenar** contiene fuerza y carrera como dos modos (`#secStrength` / `#secRunning`, clase
`.train-panel`), no como dos secciones. El modo vive en `areteTrainMode` y `switchStrTab()` lo
fuerza a fuerza, que es lo que usan "Iniciar sesión" y Quirón. `migrateLastTab()` traduce las
pestañas viejas (`secStrength`/`secRunning`) — no la borres o los usuarios existentes abrirán la
app en una sección que ya no existe.

## Plan en el tiempo: bloques y descarga

[`js/plan.js`](js/plan.js) dice **en qué punto del bloque** está el atleta (semana 3 de 6 de la
Fase I, descarga en 4) y qué viene después. Diseño completo en
[`odd/tasks/planificacion.md`](odd/tasks/planificacion.md). Como la progresión, es **función pura
del historial: no se guarda ninguna posición**.

- **El bloque es la racha final de entrenos del programa y la fase activos.** Otra fase u otro
  programa la cortan, y también un parón de más de `BREAK_DAYS` (21): quien vuelve de un mes
  fuera empieza de nuevo, no en la semana 5. Las sesiones sueltas (`w.sessionId`) ni cuentan ni
  cortan.
- **Una semana se cierra al hacer sus sesiones, no al pasar el calendario.** Una semana son
  tantas sesiones como días ancla de fuerza. Las fechas de fin son proyección sobre los anclas.
- **Las fases declaran `weeks`** en el JSON (4 si no). Detrás de cada fase de 4 semanas o más va
  una de descarga (`deload` en la fase lo fuerza o lo quita; Ajustes la apaga en todas).
- **Al terminar el ciclo no se bloquea nada**: si el atleta sigue en la fase empieza otro ciclo,
  y «Hoy» avisa de que hay fase siguiente. Cambiar de fase sigue siendo decisión suya.
- **La descarga la aplica `progression.js`** (`opts.deload`): el 60 % de las series y −10 % de
  carga (`deloadTo`). El entreno se guarda con `deload: true` y **no entra en el hilo de
  progresión**: sin eso, la semana siguiente subiría desde el peso rebajado.
- **La cola de fuerza de `schedule.js` sale de aquí** (`blockQueue`): lo que queda de la semana
  en curso y detrás el resto del ciclo, rotando por las sesiones de la fase. Antes contaba todo
  lo hecho en la fase desde siempre y tras una sola pasada por A·B·C se vaciaba para siempre:
  «Toca hoy» daba el plan por completado en la primera semana de un bloque de seis. Las
  pendientes de fuerza son las de la semana; las atrasadas, los anclas que pasaron sin entrenar
  desde el último entreno.
- **Running también se cierra por sesiones**: cuando la cola de la semana activa se vacía con
  una carrera registrada en ella, `advanceRunWeek` pasa a la siguiente (toast con deshacer).
  La cola de running solo cuenta carreras de su semana (`log.week`); por eso el registro manual
  y la edición llevan «Sesión del plan». Plan híbrido (fuerza + carrera en dos carriles): ver
  la sección en `odd/tasks/planificacion.md`.
- **La descarga de fuerza es también la de carrera** si hay programa de carrera activo
  (`deloadShared`). Las carreras de esa semana salen de `deloadRunSegments` (60 % del volumen,
  misma intensidad) y se guardan con `deload: true`; la cola de running las ignora, así que la
  descarga **se intercala** y no se come una semana de la preparación.
- **Interferencia** ([`js/interference.js`](js/interference.js)): las sesiones se clasifican por
  su contenido (ejercicios y segmentos), no por el nombre. Pierna pesada junto a series o
  tirada larga se avisa en Ajustes → Programación semanal, en «Hoy» (si es hoy o mañana) y a
  Quirón. Nunca se mueve una sesión sola.
- **Metas** ([`js/goals.js`](js/goals.js), `db.goals`, sincronizadas): una sola meta A; las fases
  (base → específico → taper → evento) se cuentan **hacia atrás** desde su fecha y la base empieza
  en `goal.desde` para no correrse cada día. La proyección es Riegel sobre la mejor carrera de
  ≥3 km de 90 días y se etiqueta «Estimación».
- **La semana pasada y la carga** ([`js/week-review.js`](js/week-review.js)): una carrera está hecha
  a ±20 % de lo planificado; lo no hecho **no se arrastra**. La carga va en dos carriles (minutos y
  series), nunca en un eje común. La semana en curso no se compara en % (estaría siempre «−100 %»).
- **Vuelta de un parón** (≥14 días): «Hoy» ofrece repetir la semana de carrera anterior o seguir;
  responder una vez calla el aviso hasta el siguiente parón (`areteComebackSeen`).
- La configuración de anclas vive en [`js/schedule-config.js`](js/schedule-config.js) para que
  `plan.js` y `schedule.js` la lean sin importarse en círculo.

## Progresión: qué peso toca hoy

[`js/progression.js`](js/progression.js) decide la carga de cada ejercicio de series y **dice
por qué**. Antes el prefill copiaba la última sesión tal cual, así que el peso no se movía solo
nunca; la regla de subir vivía únicamente en el prompt de Quirón, donde no es determinista ni
testeable.

Todo es **función pura del historial: nada se escribe de vuelta en un entreno terminado**.
Corregir una serie mal tecleada arregla el objetivo siguiente al instante, y cambiar el plan no
obliga a migrar nada, porque no hay contadores guardados que se desincronicen.

Lo que no es obvio y hay que respetar:

- **Areté no guarda la prescripción con el entreno**, así que el historial se juzga contra el
  objetivo del plan de HOY. Por eso **un estancamiento es fallar al MISMO peso**, no fallar sin
  más: sin esa condición, cambiar un plan de 3×5 a 3×10 relee todo el histórico como fallado y
  recibe al atleta con "18 sesiones seguidas — descarga".
- **La carga registrada manda sobre el nombre.** "Squat" dentro de `kettlebell.json` se
  clasifica como pesa rusa, pero quien registra 100 kg usa una barra: sin la comprobación
  (`onBellLadder`) el salto sería de 4 kg y la descarga lo mandaría de 100 kg a 48.
- **Una pesa rusa sube de pesa en pesa** (`BELLS`), no de 2,5 en 2,5. El programa de kettlebell
  es real y sus 101 series están todas en un solo bell de 20 kg.
- **La subida no se cuadra a la rejilla del salto**: 42,5 + 5 son 47,5, no 50. El atleta ya
  estaba en un peso cargable. El redondeo solo hace falta en la descarga.
- **Un aguante cronometrado se cuela en el campo de reps** (`2min`, `1min/lado`): sin
  descartarlo, una plancha se lee como "2 repeticiones", se cumple siempre y el motor le sube
  el peso a un ejercicio que no lleva peso.
- El hilo de progresión es **(ejercicio, objetivo de reps)**: una sentadilla es la misma salga
  en la Sesión A o en la B, pero 3×5 y 3×10 no se mezclan.
- **No toca los modos que no son de series** (`rounds`, `amrap`, `emom`, `tabata`…): ahí el
  resultado es un tiempo o un total, y una regla inventada sobre eso sería ruido.

El `por qué` se enseña siempre junto al peso (`.prog-why`). Un número que aparece solo y no se
explica es un número que se deja de creer — y se borra.

**Quirón la lee, no la calcula.** `get_next_prescription` ([`js/ai/tools.js`](js/ai/tools.js))
expone el motor como herramienta. La regla vivía antes en el SOUL ("+2.5 kg en básicos de barra,
descarga a las dos sesiones falladas") y no solo era no determinista: **contradecía al motor** —
el tren inferior sube de 5 en 5, una pesa rusa sube a la siguiente pesa, y el estancamiento son
tres sesiones al mismo peso. Dos fuentes de verdad para el mismo número es una de más.

## Progreso: qué se dibuja y qué se cuenta

[`js/ui/progress.js`](js/ui/progress.js) responde "¿estoy mejorando?". Lo que no es obvio:

- **La serie es la unidad, no el resumen.** La tabla enseña la sesión tal como se hizo
  (`100×5 · 100×5 · 95×6`), no el máximo de cada columna. El resumen anterior —peso máx, reps
  máx, volumen— mezclaba en una fila el peso de una serie con las reps de otra.
- **Una serie hecha es una fila con algo escrito.** El formulario guarda un hueco por serie
  prescrita, así que contar huecos daría adherencia falsa: los vacíos no cuentan.
- **La carga es `epley()` importada de [`js/domains.js`](js/domains.js)**, con su `REP_CAP`. Es la
  misma función que decide el nivel de Fuerza máxima: si Progreso calculara su propio 1RM, la
  pantalla que dice "cómo voy" y la que dice "de qué estoy limitado" podrían contradecirse con
  el mismo entreno. Por encima de 12 reps no se estima: queda el hueco.
- **Dos pistas, un eje X; nunca dos unidades en un eje Y.** Arriba la carga en kg, abajo la
  escalera de series (una barra por serie, altura = reps). Un gráfico con kg y reps en el mismo
  eje es un gráfico que miente, y el doble eje es la forma más rápida de inventarse una
  correlación.
- **Una línea por variante del plan, no una sola.** Un plan con sesión A y B entrena el mismo
  ejercicio con objetivos distintos; una única línea dibuja un serrucho de ±10 kg donde no hay
  tendencia que ver. El hilo es (ejercicio, sesión), el mismo que usa el motor de progresión. Con
  más de una variante la leyenda va en la línea del título de abajo, no junto al de la carga:
  arriba se pisan en móvil.
- **Sin suavizado en la línea.** Una curva entre dos sesiones afirma valores que nadie midió.
- **La tendencia son las 4 últimas sesiones contra las 4 anteriores**, no contra la primera de
  la historia: a las treinta sesiones ese número solo puede crecer y ya no dice nada.
- **Un aguante cronometrado no es una serie de reps** (`2min`, `1min/lado`): se queda fuera de
  la gráfica y se enseña crudo en la tabla.
- **El récord de un workout se calcula en un sitio** ([`js/workout-records.js`](js/workout-records.js)),
  para la ficha y para Récords personales: más rondas y, a igualdad, menos tiempo. Un
  tiempo sin rondas («18:00») es el workout completo (`completeRounds`); en un AMRAP no se supone
  ninguna, y lo que deja a medias el cronómetro lleva siempre sus rondas («0R · 2:00»). Solo entre
  resultados de la misma versión ([`js/workout-versions.js`](js/workout-versions.js)): ni los de un
  workout corregido ni los de uno editado con otras rondas. Cambiar un workout de fábrica rompe un
  test a propósito: hay que decidir qué pasa con los tiempos guardados.

## Running: se importa, no se trackea

**Areté Run** (app nativa, [`docs/PLAN-ARETE-RUN.md`](docs/PLAN-ARETE-RUN.md)) habla con la PWA por
el fragmento de la URL: ida `/correr#s=`, vuelta `app.html#run=`, formato en
[`js/run-handoff.js`](js/run-handoff.js) y contrato en `tests/fixtures/run-handoff/` (la app tiene
una copia: si cambias el formato, sube `v` y cambia los dos). Si la carrera no cabe en el enlace,
llega como fichero por el `share_target` del manifiesto: el service worker guarda el POST en la
caché `arete-compartido` (que la activación no borra) y abre `app.html#run-file`.

Areté no compite en tracking GPS contra Strava y Garmin. El tracker se ofrece **solo donde el
sistema operativo deja cumplirlo**, detrás de `canTrackRuns()` ([`js/platform.js`](js/platform.js)):
en el wrapper nativo hay foreground service; en el navegador `watchPosition` se estrangula en
segundo plano.

La entrada de datos es **importar > manual > GPS**. [`js/ui/run-import.js`](js/ui/run-import.js)
lee GPX y TCX con el `DOMParser`, sin dependencias. Los `.FIT` son binarios y todavía no se
leen; se detectan por extensión antes de parsear para poder decir "expórtalo como GPX".

Todo lo demás de running (plan, calendario, historial, progreso, PRs, zonas) trabaja sobre
`db.runningLogs`, **no sobre el tracker**: por eso importar basta para que nada se pierda.

## Despliegue

Cloudflare Pages, proyecto **`arete`** de *direct upload* (no está conectado a GitHub: no hay
deploy automático al hacer push; se despliega a mano). Mismo esquema que bookreader.

```
npm run deploy:pages
```

Construye `dist/` y lo sube. Tres cosas que conviene tener claras:

- **El origen es HEAD, no el disco.** El build sale de `git archive HEAD`, así que lo que tengas
  sin commitear no se despliega — el script avisa de esos ficheros antes de seguir.
- **Rechaza un HEAD que no esté en `origin/main`**, para que nunca haya en producción código que
  no exista en el remoto. Escape: `DEPLOY_ALLOW_UNPUSHED=1`.
- **Lista blanca**, en `PUBLIC` dentro de [`scripts/build-pages.mjs`](scripts/build-pages.mjs).
  El repo tiene tests, evals, tools, prototipos y notas de trabajo que no deben publicarse, y
  copiar la raíz entera los publica todos. **Si añades un fichero o carpeta de primer nivel que
  deba estar en producción, hay que añadirlo a `PUBLIC` o simplemente no se sube.**

El commit desplegado queda sellado en `dist/build.json` y se sirve como `/build.json`: eso
responde "¿qué hay ahí fuera ahora mismo?" sin comparar ficheros a ojo.

`npm run build:preview` construye desde el árbol de trabajo (incluye lo no commiteado). Solo
para mirar `dist/` en local; no lo despliegues.

Al tocar ficheros precacheados hay que subir `CACHE_NAME` en [`sw.js`](sw.js) y añadirlos a
`ASSETS`, o los clientes instalados seguirán con la versión vieja.

**Y `CACHE_NAME` es la única caché que manda.** Pages sirve el HTML con `max-age=0` pero el
JS y el CSS con **cuatro horas**, y esta app no tiene build ni nombres con hash: los ficheros se
llaman igual en todas las versiones. El 2026-10-20 eso produjo un despliegue a medias —HTML nuevo
sin `#quironMemoryBtn` + `quiron.js` viejo que lo busca en `init`— y Quirón se quedó sin un solo
botón. Por eso el service worker **precachea con `cache: 'reload'`** (salta la caché HTTP) y
**pide con `no-cache`** lo del mismo origen: un `CACHE_NAME` nuevo significa código nuevo de
verdad. `_headers` no sirve aquí: Pages lo publica como fichero y no aplica las reglas.

### Dónde vive
- `https://arete.raiatech.com` — **producción**. El DNS de `raiatech.com` está en **Cloudflare**
  (nameservers `garret.ns.cloudflare.com` y `rosalie.ns.cloudflare.com`); Namecheap es solo el
  registrador, y ahí no se toca ningún registro. El dominio personalizado está dado de alta en el
  proyecto de Pages (`npx wrangler pages project list` lo enseña), no hay que añadir CNAME a mano.
  **Ojo con la red, no con el despliegue:** desde algunas redes `arete.raiatech.com` y
  `bookreader.raiatech.com` no responden ni en 80 ni en 443 —resuelven a `188.114.96.5` y
  `188.114.97.5`, y ese camino se cae— mientras `raiatech.com`, el resto de Cloudflare y
  `arete-app.pages.dev` van bien. Antes de tocar nada, comprobar `/build.json` **desde fuera**:
  `curl https://r.jina.ai/https://arete.raiatech.com/build.json`.
- `https://arete-app.pages.dev` — el proyecto de Cloudflare Pages al que sube `deploy:pages`.
- `https://luisgonzalezbernal.com/arete/` — **retirado**. GitHub Pages servía la raíz del repo
  desde `main` (todo, sin lista blanca: tests, evals, notas). Ahora Pages sirve la rama
  **`gh-pages`**, que solo contiene una redirección a producción conservando la ruta, y un
  `sw.js` de retirada — sin él, quien instaló la PWA desde ese origen seguiría abriendo la copia
  cacheada para siempre y no vería nunca la redirección. **No fusiones `gh-pages` con `main`**:
  son dos sitios distintos y su `sw.js` es lo contrario del de la app.

Los `canonical`/`og:url` de todo el HTML apuntan ya a `arete.raiatech.com`.

### Traer los datos del origen viejo

Los datos de cada atleta viven en el **localStorage de su origen**, y el navegador no deja que
`arete.raiatech.com` lea los de `luisgonzalezbernal.com`. **Un iframe tampoco vale**: Chrome,
Safari y Firefox particionan el almacenamiento de terceros, así que un iframe al origen viejo
desde el nuevo ve un cajón vacío, no el de verdad. Es el motivo de que esto no pueda ser
transparente.

La única ventana es **cuando el atleta abre el sitio viejo como página principal** — que es
justo lo que pasa al pinchar su marcador. La página de `gh-pages` lee entonces `localStorage`
**y las rutas GPS de IndexedDB** (`areteRuns`, que es donde vive lo pesado: sin eso las carreras
llegarían sin recorrido), lo comprime con gzip y lo manda en el **fragmento** de la URL — que no
viaja al servidor, así que el traspaso no pasa por Cloudflare ni queda en ningún log.
[`js/migrate-origin.js`](js/migrate-origin.js) es el otro extremo, y corre lo primero en `init()`.

Tres reglas:

1. **El origen viejo nunca borra lo suyo.** Si el traspaso falla, los datos siguen ahí y se
   puede reintentar. El `sw.js` de retirada borra cachés, nunca `localStorage`.
2. **El destino nunca sobrescribe en silencio**: con datos ya presentes, pregunta; con la db
   vacía, importa sin molestar. Reutiliza `applyImport` (el mismo merge que el import de
   fichero: dos caminos para los mismos datos, una sola forma de equivocarse).
3. **Por encima de 48.000 caracteres se ofrece un fichero** en vez del enlace. Un historial de
   140 KB comprime a ~5.300 caracteres, así que el tope tiene ocho veces de margen; solo lo
   rompería un archivo enorme de recorridos GPS, y una URL cortada falla en silencio.

Quien tuviera **Drive** activado no necesita nada de esto: `arete.raiatech.com` ya está en
`ALLOWED_ORIGINS` del Worker de auth, así que le basta con reconectar.

## La ayuda (`docs/ayuda` → `ayuda/`)

La ayuda del producto es un sitio estático que **se commitea**: `docs/ayuda/*.md` es la fuente y
`ayuda/` lo que se sirve (el deploy es copia directa a Pages, no hay build en producción).

- **Generador**: `node scripts/build-ayuda.mjs` (`npm run build:ayuda`). `--check` no escribe y sale
  con 1 si el HTML commiteado no es el que produciría el Markdown de hoy. **Hay que regenerar y
  commitear `ayuda/` en el mismo cambio** que toca los `.md`.
- **El test lo hace cumplir**: `tests/ayuda.test.js` corre en `npm test` y comprueba la deriva, los
  enlaces internos (de la ayuda y los de la app hacia ella), los `cubre`/`selector` contra
  `app.html`/`js/`, las tablas generadas contra `js/domains.js` / `js/exercise-ontology.js` /
  `js/shortcuts-data.js` / `programs.json`, y que no quede Markdown sin renderizar.
- **Referencia generada, no escrita**: `{{dominios}}`, `{{ejercicios}}`, `{{atajos}}` y `{{planes}}`
  los sustituye el generador con datos del código. Si cambia un umbral, la página cambia sola.
- **Frontmatter**: `title`, `author`, `reviewed_on`, `cuadrante`, `resumen`, `cubre` (texto humano),
  `selector` (el control real, que el test exige que exista) y `generado_de` (ficheros de los que
  salen las cifras). La barra de procedencia se pinta con eso.
- **La maqueta es una documentación, no un blog**: navegación a la izquierda, prosa en el centro y
  «En esta página» a la derecha. El índice lateral **lo saca el generador de los `h2`/`h3` ya
  renderizados** (con el mismo slug que las anclas), así que una sección nueva entra sola; con menos
  de dos encabezados no se pinta, y en índices y portada tampoco. En pantallas sin tercera columna
  el mismo índice va plegado antes del artículo, y el pager "Anterior / Siguiente" sigue la secuencia
  de `GRUPOS` y `orden` (portada → índice de grupo → artículos). `tests/ayuda.test.js` comprueba que
  ninguna ancla del índice está muerta y que el pager no salta ni repite páginas.
- **Tema y fuentes**: la ayuda comparte `areteTheme` con la app y lo aplica en el `<head>` antes de
  pintar (si no, quien usa la app en oscuro ve un destello claro en cada página). El botón de la
  cabecera cicla automático → claro → oscuro. Las fuentes son las de la app (Inter y JetBrains Mono,
  por el mismo `link` de Google Fonts que `app.html`); sin ellas la ayuda se lee con la del sistema.
- **`ayuda/` está en `PUBLIC`** de `scripts/build-pages.mjs`. Una carpeta nueva de primer nivel que
  deba publicarse se añade ahí o no se sube.
- **Offline**: el service worker precachea la portada, la hoja, el índice y cuatro páginas
  (`sin-conexion`, `primera-sesion`, `tu-primer-dia`, `atajos`). Al tocar cualquiera de ellas, subir
  `CACHE_NAME` y, si son nuevas, añadirlas a `ASSETS`.
- **Quirón la lee**: `buscar_ayuda` (`js/ai/ayuda.js`) busca en `ayuda/indice.json` y devuelve
  extractos con URL. Las URLs son el contrato: el check `cita-guía` de los evals falla si una
  respuesta cita una página que no existe. El SOUL obliga a citar en preguntas de cómo/por qué.
- **Enlaces profundos**: `app.html#perfil`, `#cuerpo`, `#entrenar/fuerza|carrera`,
  `#ajustes/planes|programacion|quiron|copia`. Es lo que sustituye a las capturas de pantalla: una
  guía enlaza a la pantalla exacta y la app la abre al arrancar (y al cambiar el hash).

## Quirón (el agente)

Chat con el atleta sobre sus propios datos. Dos capas de contexto, como el agente de
bookreader: un **snapshot** del estado actual siempre presente
([`js/ai/context.js`](js/ai/context.js)) y **herramientas** de lectura para excavar en el
histórico bajo demanda ([`js/ai/tools.js`](js/ai/tools.js)). Un turno = **una llamada
streameada con las herramientas puestas** (`chatAgent` en [`js/ai/llm.js`](js/ai/llm.js)): si
el snapshot basta, ahí acaba; si el modelo pide herramientas, se ejecutan en local y una
segunda vuelta streamea la respuesta con los resultados dentro.

```mermaid
sequenceDiagram
    actor A as Atleta
    participant UI as js/ui/quiron.js
    participant CTX as js/ai/context.js
    participant AG as chatAgent · js/ai/llm.js
    participant P as Proveedor LLM
    participant T as js/ai/tools.js

    A->>UI: escribe la pregunta
    UI->>CTX: buildSnapshot y windowConversation
    CTX-->>UI: snapshot y últimos HISTORY_MSGS, sin volcados data de turnos anteriores
    opt la estimación supera TOKEN_GUARD
        UI->>A: ¿Envío igualmente?
        A-->>UI: confirma, o el turno se cancela
    end
    UI->>AG: system con snapshot, historial y tools
    AG->>P: 1ª vuelta streameada con las tools puestas
    alt el snapshot basta
        P-->>AG: tokens de la respuesta
        AG-->>A: streaming, fin del turno
    else el modelo pide tool_calls
        P-->>AG: tool_calls
        AG->>T: execute en local, sin red
        T-->>AG: volcados de lectura
        AG->>P: 2ª vuelta streameada con los resultados
        P-->>AG: tokens de la respuesta
        AG-->>A: streaming
        UI->>UI: guarda los volcados como mensaje role data del turno
        Note over UI,CTX: en el turno siguiente windowConversation los descarta, y el modelo puede volver a pedirlos
    end
```

**Demo sin API key.** "Configura tu proveedor y consigue una clave" antes de haber visto
lo que hace el coach es pedir trabajo por adelantado, y ahí se cae casi todo el mundo. El
botón *Probar Quirón* pide un token al **gateway de bookreader**
(`workers/gateway` en aquel repo, ADR-021) y autoconfigura los tres slots; el atleta no ve
token ni URLs. Lo que hay que saber:

- **Un solo clic: el de enviar.** Sin clave, el chat se usa igual y el primer envío pide la
  demo solo (`ensureKey` en `llm.js`, el mismo de bookreader). Se pide al USARLO, nunca al
  cargar: el gateway da una demo por red y día, y pedirla en cada visita la gastaría. Un
  rechazo se recuerda hasta mañana (`areteAiDemoAutoFailed`) y solo entonces sale la
  pantalla de configuración, con el motivo. Un navegador automatizado (`navigator.webdriver`)
  no pide demos solo: cada test de Playwright gastaría una real de producción.
- **`app.html#quiron`** es la entrada desde la landing («Pregunta a tu coach»): salta la
  bienvenida de tres pasos, abre el chat y limpia el fragmento.
- El gateway ata cada token a su **producto**: los de arete solo pueden usar los alias
  `arete-fast` / `arete-vision` (que apuntan a deepseek-v4-flash y qwen3.6). Por eso
  `requestDemoToken` manda `{"product":"arete"}` — sin eso emitiría un token de bookreader,
  inservible aquí. Es también lo que permite saber cuánto consume cada app (`product_stats`).
- **El token no se enseña nunca** en el campo de clave, y guardar Ajustes sin clave escrita
  conserva la demo en vez de moverla. Se enseñaba en bookreader, y "Guardar" mandaba el
  token del gateway al proveedor del desplegable: 401 en todo, con el usuario convencido de
  que la clave de la demo nacía rota. `llm.js` además **repara ese estado al cargar** (un
  token `br-` con otra base URL no puede venir de otro sitio).
- El cupo es por red y día **por producto**: probar bookreader no te deja sin probar arete.

Prácticas que sostienen esto, y por qué:

- **Presupuesto de contexto por turno.** Solo viajan los últimos `HISTORY_MSGS` mensajes, y
  los volcados de herramientas (`role: 'data'`) de turnos anteriores **no se reenvían** — el
  modelo puede volver a pedirlos. Sin esto la conversación crece sin techo: se paga cada
  volcado viejo en cada turno posterior y se diluye la atención del modelo. Por encima de
  `TOKEN_GUARD` se pregunta antes de enviar.
- **Cola de dos carriles** en [`js/ai/llm.js`](js/ai/llm.js): lo interactivo adelanta a lo de
  fondo (`background: true`), y la concurrencia real depende del proveedor — solo se declara
  `concurrent` donde está verificado; ante un BYOK desconocido se serializa. Hoy **nada** está
  marcado como `background`; el carril existe para que la primera tarea larga que se añada no
  deje el chat esperando detrás.
- **Probar cada slot de modelo con una llamada de su tipo** (`probeModel`): el slot de visión
  se prueba con una imagen de 1×1. Un id mal escrito, si no, deja la feature "activada" y
  fallando el día que el atleta le hace la foto a su entreno.
- **Reintentos con backoff** honrando `Retry-After`, y "Continuar" cuando el proveedor corta
  por longitud (`finish_reason: 'length'`).
- **Los prompts que rutean viven fuera de la UI**, para que los evals prueben exactamente el
  prompt que corre en la app. Hoy están en el SOUL ([`js/ai/soul.js`](js/ai/soul.js),
  *CUÁNDO USAR CADA HERRAMIENTA DE ESCRITURA*): el ruteo entre sesión / plan / entreno
  registrado es lo único que separa esto de un generador de ruido.
- **El protocolo de dos fases se retiró el 2026-08-07** (recolección no-streaming que acababa
  en `"LISTO"` + llamada aparte para responder). Costaba 3-4 llamadas por turno y 13-22 s de
  espera ciega antes del primer token, y su regla central era un contrato en lenguaje natural
  que el propio prompt admitía que se podía perder. La premisa heredada de bookreader —"nan
  solo emite tool_calls fiables sin streaming"— se volvió a medir y ya no se cumple.
  `evals/probe-latency.mjs` es la sonda que lo decidió: repítela al cambiar de modelo o de
  proveedor, porque es la única forma de saber si uno "más rápido" lo es aquí.
- **Evals en dos fases** (`npm run eval`, detalle en [`docs/EVALS.md`](docs/EVALS.md)): `run.mjs`
  genera contra un **fixture sintético versionado** con fecha de referencia fija, y `check.mjs`
  comprueba. Separadas porque afinar un criterio no debe costar otra ronda de llamadas, y el
  fixture es sintético porque el real cambia cada vez que se entrena: sin fixture fijo dos runs
  no son comparables y los evals no deciden nada. Los fallos duros capan el run.
- **La alucinación de este dominio es el número inventado**, no la cita falsa: el check `cifras`
  exige que toda cifra con unidad de una respuesta descriptiva salga del snapshot o de un
  resultado de herramienta. Es el equivalente del `[[aN]]` de bookreader.
- **Los checks tienen tests** (`tests/evals-checks.test.js`): un comprobador que no caza nada
  pasa siempre, y entonces un run en verde no significa nada.

## Ajuste del plan: qué cambia hoy

[`js/adapt.js`](js/adapt.js) es el motor de ajuste (fase 4 de
[`odd/tasks/planificacion.md`](odd/tasks/planificacion.md), diseño y specs en
[`odd/tasks/adapt-motor.md`](odd/tasks/adapt-motor.md)). Como `plan.js` y `progression.js`, es
**puro**: recibe el plan de hoy, el estado del atleta, el historial y las métricas, y devuelve
ajustes **con su porqué**. No escribe, no aplica y no llama al modelo.

- **El nivel decide qué hace la app**, no el motor (D7): `sesion` se aplica y se deshace con un
toast, `plan` llega como propuesta que el atleta acepta o rechaza, `aviso` solo se enseña. Ningún
ajuste bloquea entrenar y ninguno se aplica solo.
- **Los umbrales viven en `ADAPT`**, un solo objeto, como `DELOAD_AFTER` en la progresión. Cada
regla tiene su test en [`tests/adapt.test.js`](tests/adapt.test.js).
- **Las señales de descarga se miran en orden y la primera que decide, decide** (D10): check-in y
RPE, luego atascos de dos o más básicos. No se promedian. **El `loadRatio` ya no decide nada**
(8-dic): su poder para predecir lesiones es un artefacto estadístico (Impellizzeri 2020). Se
enseña como dato; para lesiones se vigila la **tirada pico** ([`js/run-spike.js`](js/run-spike.js):
una salida más de un 10 % sobre la más larga de 30 días, Frandsen 2025), que «Hoy» avisa y
propone recortar (el recorte vive en `areteRunCaps`, [`js/ui/run-caps.js`](js/ui/run-caps.js)).
- **Cada consejo dice de dónde sale**: `.evidence-tag` «Evidencia» o «Criterio de coach». La
interferencia del mismo día (< 3 h) es evidencia; la de días seguidos, criterio de coach.
- **«No sobrerreaccionar» es criterio, no cortesía**: agujetas por debajo de 6 no cambian nada, y
un check-in bueno tampoco. Una regla que toca la sesión por cualquier cosa se deja de creer.
- **Sustituir no es cambiar de nombre.** `findExercises({ evita })` solo mira nombres y
contraindicaciones, así que el motor exige además que la zona **no sea el músculo principal** de la
variante; si no queda ninguna, lo dice (`sinSustituto`) en vez de inventarse una. Sin ese segundo
filtro, un press militar pasaría a ser un push press y el hombro cargaría igual.
- **La reentrada se cuenta desde el alta**: el peso de referencia es el último **anterior** a la
lesión, y cada sesión limpia posterior (cumplió todas sus series, según `readSession`) suma un
10 %. Es el mismo juicio de «sesión cumplida» que usa la progresión, no uno nuevo.
- **La regla de la meta A está sin implementar** (`S14` del documento): el modelo de metas es la
fase 2 y todavía no existe. El motor no emite nada por esa vía; inventar la forma que tendrá sería
especular con el contrato.

Lo que **no** hace todavía, y es la otra mitad de la fase 4: aplicar los ajustes de sesión en la UI
con deshacer, e integrar con `progression.js` la descarga, la reentrada y las series que no cuentan
como falladas. Cuando una página precacheada lo importe, `CACHE_NAME` en `sw.js` y `ASSETS` tocan.

## Areté Plus: sync de Raiatech y MCP

Plan y estado en [`docs/PLAN-PLUS.md`](docs/PLAN-PLUS.md). Port de lo de BookReader (licencia
Polar, Worker de sync con cifrado de extremo a extremo, MCP con token). Lo que no es obvio:

- **Un proveedor de sync a la vez** (`areteSyncProvider`: `drive` o `raiatech`), con el mismo motor
  y los mismos disparadores (`js/drive.js` · `ensureEngine`). Dos remotos para la misma db serían
  dos verdades que fusionar.
- **La clave y el token del sync no entran en la db** (`areteSyncKey`, `areteSyncToken` en
  localStorage): ni en el export ni en el propio sync.
- **El Worker importa módulos de la app** (`js/ai/tools.js`, `plan.js`, `programs.js`…) para que el
  MCP conteste lo mismo que Quirón. Un `import` de algo que solo existe en el navegador (three.js,
  el DOM al cargar) rompe su build: `npx wrangler@4 deploy --dry-run` en `workers/sync` lo dice.
  Un plan nuevo en `programs.json` va también a `BUNDLED` en `workers/sync/src/tools.js` (hay test).
- **OAuth para conectores** (`workers/sync/src/oauth.js`, F4): no hay cuentas, así que la pantalla
  de «Permitir» es la app (`#mcp-connect=<id>`, la consume `plus-ui.js`): solo ella tiene la clave.
  Se anuncian los dos permisos (si solo se anuncia `read`, claude.ai solo pide `read`). Un
  `client_id` que es una URL https es CIMD y nunca pasa por `/register`.
- **Un agente planifica por propuestas** ([`js/plan-edit.js`](js/plan-edit.js),
  [`docs/PLAN-AGENTE-ENTRENADOR.md`](docs/PLAN-AGENTE-ENTRENADOR.md)): `propose_hybrid_plan`,
  `propose_plan_edit` (operaciones pequeñas) y `propose_goal` solo escriben en `db.planProposals`; el
  plan cambia cuando el atleta acepta en la app (`js/ui/proposals-ui.js`, Hoy y Entrenar → Plan),
  con deshacer y versiones (`_revisions` con autor). Se guardan las **operaciones**, no el resultado:
  al aceptar se reaplican sobre el plan de ese momento y, si ya no encajan, se dice. Editar un plan
  de fábrica lo bifurca y `sameProgram` hace que el bloque y la semana sigan contando. Los prompts
  MCP `crear_plan_hibrido` y `revision_semanal` llevan el método; la revisión periódica la programa
  el agente, no la app.
- **Herramientas del MCP pensadas para un LLM** (lo aprendido de intervals.icu, Runalyze, COROS y
  hevy-mcp, 8-dic): cada tool lleva anotaciones (`readOnlyHint`; nada es destructivo); las escrituras
  **no duplican** si el cliente reintenta (mismo entreno, carrera, peso o propuesta pendiente → «ya
  estaba», sin guardar otra versión); `get_next_prescription`, `get_load` y `get_week_review` devuelven
  `structuredContent` con su `outputSchema`; los historiales van más cortos que en Quirón (`LIMITS`) y
  ninguna respuesta pasa de `MAX_CHARS` sin decir cómo acotarla.
- **Tests**: `npm test` corre también `node --test workers/sync/test/`, y
  `tests/raiatech-sync.test.js` prueba el cliente contra el Worker real en proceso.
- **Deploy del Worker**: `npx wrangler@4 deploy` en `workers/sync`. Sube también el sourcemap
  (`upload_source_maps` en `wrangler.jsonc`), que se queda en Cloudflare y no se sirve. Secretos (`USER_SALT`, que no se
  cambia nunca, `USAGE_TOKEN`, `TEST_LICENSES`) en `~/workspace/.env` como `ARETE_SYNC_*` y
  `ARETE_TEST_LICENSE`.

## Google Drive

Copia de seguridad y sync automático contra la carpeta `appDataFolder` del usuario.

- [`js/drive-auth.js`](js/drive-auth.js) — autorización: **authorization-code + PKCE**. El
  `refresh_token` vive en localStorage y el access token solo en memoria, renovado en silencio.
  Es lo que hace que la sincronización automática siga funcionando pasada la primera hora; el
  implicit flow anterior daba tokens de 1h sin renovación, así que el "auto-sync" moría solo.
- [`auth/callback.html`](auth/callback.html) — destino del popup de Google; devuelve el código
  por `BroadcastChannel` y se cierra.
- [`workers/auth/`](workers/auth/) — Worker `arete-auth`, gemelo del de bookreader. Custodia el
  `client_secret` (el navegador no puede) y hace de intermediario con Google. No guarda nada.
  Deploy: `npx wrangler deploy --cwd workers/auth`. El secreto:
  `npx wrangler secret put GOOGLE_CLIENT_SECRET --cwd workers/auth`.
- [`js/drive.js`](js/drive.js) — llamadas a la API. Un 401 renueva el token y reintenta una vez;
  solo si vuelve a fallar se considera permiso perdido y se pide reconectar.

**Cada origen nuevo desde el que se sirva la app** hay que darlo de alta en el OAuth client de
Google Cloud Console, y en dos sitios distintos: **orígenes JavaScript autorizados** y **URIs de
redirección autorizados** (`<origen>/auth/callback.html`). Además hay que añadirlo a
`ALLOWED_ORIGINS` en [`workers/auth/wrangler.toml`](workers/auth/wrangler.toml) y redesplegar el
Worker, o el CORS lo rechaza con un 403.
