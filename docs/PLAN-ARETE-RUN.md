# Plan — Areté Run: una app mínima para grabar y guiar las carreras del plan

Fecha: 2026-12-08 · Estado: **decidido (8-dic), sin empezar** · Plataforma: Android (el móvil de Luis; corre
sin reloj).

## Por qué

La PWA no puede grabar una carrera: con la pantalla bloqueada, Android estrangula
`watchPosition` y la ruta se corta. Por eso el tracker vive detrás de `canTrackRuns()` y en el
navegador no se ofrece (agosto de 2026). Hoy una carrera solo entra en Areté importando un GPX o TCX,
a mano, o con una captura en el chat de Quirón.

El wrapper de Capacitor (`projects/arete-android`, **archivado el 8-dic**) sí grababa en segundo plano, pero se
paró el 28 de julio con 79 ficheros de `js/` distintos de los de la PWA y dos P1 abiertos en el buffer
de GPS (BUG-003: ~800 MB escritos en una hora; BUG-004: pierde puntos al drenarlo). Envolver la PWA
entera duplica la app y se queda atrás.

**La propuesta: una app nativa pequeña que solo hace lo que la PWA no puede** (grabar con la
pantalla apagada, leer sensores por Bluetooth y guiar la sesión por voz) y le devuelve la carrera
a la PWA. El plan, el historial, el análisis y Quirón siguen donde están.

Lo que la distingue de cualquier app de correr no es grabar: es que **conoce el plan**. Abre la sesión
que toca, la guía paso a paso y vuelve diciendo si se cumplió.

## Principios

1. **La app no calcula nada del plan.** Recibe la sesión ya resuelta desde la PWA: tramos, zonas
   traducidas a ritmo y pulso, y el tope de la tirada pico. Así no hay dos implementaciones de
   `plan.js`, `run-spike.js` ni de las zonas que puedan contradecirse.
2. **Sin servidor y sin cuenta.** La sesión entra por un enlace y la carrera vuelve por otro (o
   compartiendo un fichero). Los datos no salen del móvil hasta que llegan a la PWA, que los
   sincroniza como cualquier otra carrera.
3. **Grabar nunca depende de la PWA.** Se puede abrir la app sola, correr sin plan y guardar.
4. **Lo que se pierde no se inventa.** Un hueco de GPS se marca como hueco; no se interpola
   distancia que nadie midió (la misma regla que la gráfica de progreso sin suavizado).

## Cómo se hablan la PWA y la app

```mermaid
sequenceDiagram
    actor A as Atleta
    participant P as PWA (Hoy)
    participant R as Areté Run
    A->>P: «Empezar» en la sesión de carrera de hoy
    P->>R: App Link https://arete.raiatech.com/correr#s=<sesión resuelta>
    R->>A: guía la sesión (voz, vibración, notificación)
    A->>R: termina · esfuerzo 1–10 · sensaciones
    R->>P: https://arete.raiatech.com/app.html#run=<carrera comprimida>
    P->>A: «Rodaje largo · semana 3 · hecha» (o parcial), con ruta, FC y series
```

- **Ida (PWA → app):** un [App Link](https://developer.android.com/training/app-links) verificado
  sobre `https://arete.raiatech.com/correr`. Hace falta servir
  `/.well-known/assetlinks.json` (añadirlo a `PUBLIC` en `scripts/build-pages.mjs`). Sin la app
  instalada, la misma URL abre una página que explica cómo instalarla. La sesión
  viaja en el **fragmento**, que no llega a ningún servidor.
- **Vuelta (app → PWA):** la carrera, comprimida con gzip y en base64url, en el fragmento de
  `app.html#run=…`. Es el mismo mecanismo que ya usa `js/migrate-origin.js` para traer los datos
  del origen viejo, con su tope (48.000 caracteres). Una hora a 1 punto por segundo en polilínea
  codificada y comprimida ronda 15–20 KB, así que cabe con margen. Si no cabe (una carrera
  muy larga), la app comparte un fichero `.json` y entra por el *share target* de R0.
- **Formato de la carrera**: los campos de `runningLogs` (los que produce `normalizeRun`) más
  `program`, `week` y `session` del plan, `laps[]` (una por serie o por km), `rpe`, `sensacion`,
  `hr` (serie de pulso), `gaps[]` y la ruta (que la PWA guarda en IndexedDB como hace el
  importador). Versionado (`v: 1`) desde el primer día.

## Fases

### R0 · La entrada en la PWA (2–3 días)

Lo que la PWA necesita para recibir a Areté Run. Se hace primero porque se prueba sin la app, con
enlaces hechos a mano.

- **`#run=` en `app.html`**: el receptor de la vuelta. Descomprime, valida, guarda la ruta en
  IndexedDB y la carrera en `runningLogs`, detecta duplicados (fecha y distancia, como el
  importador) y enseña el resultado contra la sesión: hecha o parcial.
- **Asignar la carrera a su sesión del plan** si llega sin ella (la app abierta sola), proponiendo
  la que toca. Sin esto no cuenta para la revisión semanal, la carga ni el avance de semana. Sirve
  también para los GPX y TCX que ya se importan.
- **`share_target` en `manifest.json`** para el `.json` de Areté Run: la vuelta cuando la carrera
  no cabe en el enlace. Chrome en Android lo permite a una PWA instalada.
- **«Empezar» en Hoy** construye la sesión resuelta (tramos, zonas a ritmo y pulso, tope de la
  tirada pico) y abre `https://arete.raiatech.com/correr#s=…`. **`/correr`** es una página que, sin
  la app, explica cómo instalarla; y **`/.well-known/assetlinks.json`** verifica el App Link (los
  dos en `PUBLIC` de `scripts/build-pages.mjs`).
- El formato de ida y vuelta vive en un módulo puro (`js/run-handoff.js`) con tests, y la app
  tiene una copia de sus fixtures para probar contra lo mismo.

*Hecho cuando*: un enlace `#run=` hecho a mano con una carrera de ejemplo entra en Areté asignado a
la sesión del plan, y «Empezar» genera una sesión que se decodifica igual en un test.

### R1 · Grabar (1 semana)

App Kotlin + Jetpack Compose, repo propio `arete-run`.

- **Servicio en primer plano** de tipo `location`, iniciado con la app visible: basta el permiso
  de ubicación «mientras se usa la app»; **sin ubicación en segundo plano**, que es lo que más
  complica la revisión de Google Play.
- **Puntos a SQLite (Room) por lotes** cada 10 s, solo añadiendo filas. Es el arreglo de
  BUG-003 y BUG-004 de `arete-android` (archivado): nada de reescribir un buffer entero en cada punto, ni de
  drenarlo mientras otro hilo escribe.
- **Recuperar la carrera** si Android mata la app: el servicio la reanuda desde la base de datos y
  marca el hueco.
- **Filtro de precisión** (descartar puntos con `accuracy` > 25 m) y **pausa automática** por
  velocidad sostenida, con margen para no cortar en una cuesta lenta.
- **Tope de vida del servicio** (BUG-005): se cierra solo pasadas 6 h o si la app desaparece, y la
  notificación lleva «Terminar».
- **Notificación** con tiempo, distancia y ritmo, y Pausar/Terminar sin desbloquear.
- **Pantalla de carrera** grande y legible, con la pantalla apagada por defecto.
- **Guardar en Areté** al terminar (la vuelta por `#run=`), y lista local de las últimas carreras
  por si la vuelta falla.

*Hecho cuando*: una carrera de una hora con la pantalla bloqueada llega entera a Areté, y matar la
app a mitad no la pierde.

### R2 · Pulsómetro (3–4 días)

- **Heart Rate Service** estándar de Bluetooth LE (servicio `0x180D`, característica `0x2A37`):
  vale para Polar H10, Garmin HRM, Wahoo, Coospo y la mayoría de bandas de brazo.
- Emparejar una vez y **reconectar solo** si se corta a mitad de carrera, marcando el hueco.
- Servicio en primer plano también de tipo `connectedDevice`.
- FC en pantalla y en la notificación; FC media y máxima de la carrera; serie de pulso hacia Areté,
  donde las zonas y el dominio aeróbico ya la usan.
- Guardar los **intervalos RR** si la banda los manda (la H10 sí): son la base de R5.

### R3 · Sesión guiada (1 semana)

- **«Empezar» en Hoy abre la app** con la sesión resuelta (el App Link de arriba). La PWA traduce
  aquí lo que la app no debe calcular: zonas a ritmo (`running-helpers.js`, VDOT) y a pulso
  (FC máxima de Ajustes), y el tope de `run-spike.js` si el atleta eligió recortar.
- **Reproductor de tramos**: calentamiento, series por distancia o por tiempo, recuperaciones y
  vuelta a la calma, avanzando solo.
- **Voz (TTS en castellano) y vibración**: «Serie 3 de 10, 400 metros a 4:10», cuenta atrás de la
  recuperación, parcial de cada serie, y aviso si se sale de la zona («vas en Z3: baja») con
  margen para no hablar a cada segundo. Por encima de la música, bajándola mientras habla.
- **Una vuelta por tramo** (`laps[]`), que es lo que dirá luego si las series se cumplieron.
- **Tope de la tirada pico**: aviso al llegar al +10 % de la carrera más larga de 30 días.
- **Al terminar**: esfuerzo percibido del 1 al 10 y sensaciones en dos toques. Llegan a Areté
  con la carrera y alimentan el motor de ajuste (`js/adapt.js`), que hoy no tiene de dónde
  sacar el esfuerzo de una carrera.

*Hecho cuando*: un 10×400 del plan se hace entero sin mirar el móvil y llega a Areté con las diez
series, su ritmo y la recuperación, y la sesión marcada como hecha o parcial.

### R4 · Más sensores (por piezas, 1–2 días cada uno)

- **Cadencia con el acelerómetro** del móvil, sin hardware.
- **Desnivel con el barómetro**, si el móvil lo tiene: más fiable que la altitud del GPS.
- **Podómetro Bluetooth** (Running Speed and Cadence, `0x1814`; Stryd y similares): ritmo y
  cadencia en cinta y en interior.
- **Modo cinta**: sin GPS, con el podómetro o con la velocidad que marques.

### R5 · VFC por la mañana (3–4 días)

- Medición de 1–2 minutos al despertar con la banda de pecho (intervalos RR → rMSSD), en reposo
  y siempre en la misma postura.
- Llega a la PWA como **check-in de recuperación** con su línea base de 7 días. Es el check-in que
  el motor de ajuste ya contempla (D10 de `odd/tasks/planificacion.md`) y que aún no existe en la
  interfaz. Marcado como «Estimación» hasta tener línea base.

### Después

- **Health Connect**: escribir las carreras para que salgan en Google Fit y Samsung Health. Exige
  la revisión de permisos de salud de Google Play.
- **Wear OS**, **ubicación en directo** para alguien de confianza, avisos de ritmo con auriculares
  sin mirar la pantalla.
- **Google Play** (pista interna primero). Hasta entonces, APK firmado en las releases del repo.

## Decisiones (Luis, 8-dic)

- **D0 · Directos a nuestra app.** Nada de grabar con apps de terceros mientras tanto: R0 solo
  prepara la PWA para recibir a Areté Run.
- **D1 · Nombre: Areté Run.**
- **D2 · App nativa en Kotlin, no Capacitor.** Lo difícil (servicio, Bluetooth, voz) es nativo
  igualmente, y una app que no lleva la PWA dentro no se queda atrás cuando la PWA cambia.
- **D3 · `arete-android` archivado** (8-dic, en GitHub y fuera de `projects.txt`; la carpeta local
  sigue). Su BACKLOG queda como lista de errores que no repetir. Repo nuevo `arete-run`.
- **D4 · Sin servidor.** Ida y vuelta por enlaces con fragmento y por compartir. Si algún día
  hace falta sincronizar sin la PWA, la vía es el MCP de Plus (`log_run`, que ya no duplica).
- **D5 · Solo castellano y sistema métrico** al principio.
- **D6 · Repo privado hasta que haya release**, por la regla de no subir WIP a repos públicos.
  El keystore de firma, en `~/workspace/.env`, nunca en git.

## Riesgos

- **Los fabricantes matan servicios** (Xiaomi, Samsung, Huawei) aunque estén en primer plano. La
  app pide quitar la optimización de batería con una explicación, enlaza a la guía del fabricante
  ([dontkillmyapp.com](https://dontkillmyapp.com)) y, si aun así muere, recupera la carrera (R1).
- **Batería**: GPS a 1 s y Bluetooth una hora es aceptable en un móvil actual. Se mide en R1 con
  una carrera real antes de seguir.
- **El fragmento tiene tope**: por encima de 48.000 caracteres se comparte un fichero (R0).
- **App Links sin verificar**: si `assetlinks.json` no está bien servido, el enlace abre el
  navegador en vez de la app. Se prueba con `adb shell pm get-app-links`.
- **Probar sin salir a correr**: rutas GPX reproducidas en el emulador (el `pixel7a_android16` que
  ya estaba montado para `arete-android`) y un pulsómetro simulado con nRF Connect en otro móvil.

## Por decidir (Luis)

1. ¿Qué pulsómetro tienes o vas a usar? Para probar R2 con el real; una Polar H10 da también los
   RR de R5.
