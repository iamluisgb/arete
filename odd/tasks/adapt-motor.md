# Areté: motor de ajuste del plan (`js/adapt.js`) — fase 4

Módulo **puro** que recibe el plan, el estado del atleta, el historial y las métricas y devuelve
ajustes con su porqué, sin escribir nada. Nace de `odd/tasks/planificacion.md` (D4, D6, D7, D10).
Sin consumidor todavía: el cableado con la UI y con `progression.js` es otra rebanada.

## Specs

**S1 — Alcance de la fase 4 (planificacion.md, «Fases»).**
> **Motor de ajuste.** `js/adapt.js` con las reglas de D6 y sus tests; ajustes de sesión
> aplicados con deshacer; integración con `progression.js` (descarga, reentrada, series
> que no cuentan como falladas).

Esta rebanada entrega el **motor y sus tests**. «Aplicados con deshacer» e «integración con
`progression.js`» tocan `app.js`/UI y merecen su propio commit revisable: quedan fuera y se
declaran abajo en `## Tareas` como pendientes de la fase 4.

**S2 — Contrato (D6).**
> Recibe el plan, el estado, el historial y las métricas y devuelve una lista de **ajustes con su
> porqué**, sin escribir nada.

**S3 — Umbrales y tests (D6).**
> Los umbrales viven en una constante, como `DELOAD_AFTER`, y cada regla tiene su test.

**S4 — Agujetas (D6).**
> Agujetas ≤ 5 | Nada; si ≥ 6 en el grupo de hoy, −1 serie en ese grupo

**S5 — Molestia (D6).**
> Molestia (≤ 4) en una zona | Sustituir los ejercicios que cargan esa zona por variantes del
> catálogo (`find_exercises` con `evita`); mantener el resto

**S6 — Dolor o lesión (D6).**
> Dolor (≥ 5) o lesión | Fuera los ejercicios de la zona hasta el alta; no cuentan como "fallados"
> para `progression.js`; aviso de ir al fisio si dura > 10 días

**S7 — Vuelta de lesión (D6).**
> Vuelta de lesión | Reentrada al 60–70 % del último peso, +10 % por sesión limpia

**S8 — Check-in malo (D6).**
> Check-in malo (recuperación, sueño o energía ≤ 2) | La sesión de hoy pasa a ser la versión
> ligera (−30 % de volumen, sin intentos de récord)

**S9 — Adelantar descarga por señales subjetivas (D6).**
> Recuperación ≤ 2 tres días en una semana, o RPE ≥ 7 en sesiones fáciles dos veces seguidas |
> Proponer adelantar la descarga

**S10 — Días duros (D6).**
> Tres días duros seguidos (RPE ≥ 7, en cualquier carril) o una semana sin ningún día fácil
> (RPE ≤ 4) | Avisar en «Hoy» y a Quirón; no mover nada

**S11 — Ratio alto (D6).**
> `loadRatio` > 1,3 sostenido, sin check-in ni RPE que lo contradigan | Adelantar la descarga

**S12 — Ratio bajo (D6).**
> `loadRatio` < 0,8 dos semanas (no por descarga) | Avisar de pérdida de forma; reprogramar fechas

**S13 — Disponibilidad (D6).**
> Disponibilidad (viaje) | Sesiones de esos días a la versión con el material disponible o a la cola

**S14 — Meta A en peligro (D6). BLOQUEADA.**
> Meta A en peligro (proyección pasa de la fecha) | Proponer: alargar, recortar un bloque B o mover
> la meta

No se implementa: las metas son la **fase 2** y su modelo (`metas`, prioridad A/B/C) **no existe**
todavía en el código. Implementar la regla contra un modelo inventado sería especular con la forma
que tendrá. Se retoma cuando la fase 2 aterrice; hasta entonces el motor no emite nada por esta vía.

**S15 — Sesión se aplica, plan se propone (D7).**
> Los ajustes que tocan solo la sesión de hoy (sustituir un ejercicio, quitar una serie) se aplican
> y se pueden deshacer con un toast. Los que mueven el plan (adelantar una descarga, alargar un
> bloque, mover una meta) llegan como **propuesta con diff** que el atleta acepta o rechaza

El motor lo expresa con `nivel`: `sesion`, `plan` o `aviso`. No aplica ni escribe: quien decide es
la app.

**S16 — Orden de las señales (D10).**
> las señales se miran en orden —check-in y RPE, luego atascos de progresión, luego `loadRatio`— y
> la primera que decide, decide. No se promedian: un `loadRatio` bueno no compensa un «estoy
> reventado».

**S17 — Atascos como señal de descarga (D4).**
> **Por señal**, en este orden (ver D10): un check-in malo sostenido o RPE de sesión alta en
> sesiones que deberían ser fáciles (ver D5), atascos de `progression.js` en dos o más básicos a la
> vez, y por último el `loadRatio` por encima de 1,3 dos semanas seguidas

**S18 — Forma del estado (D5).**
> `molestia`: `{ zona, lado, intensidad 0-10, tipo: agujeta|molestia|dolor|lesion, desde, hasta?, nota }`
> `checkin`: `{ recuperación 1-5, sueño 1-5, energía 1-5, estrés 1-5 }`
> La **RPE de sesión** (1-10) no va en el estado sino en el entreno: `w.rpe` y `log.rpe`
> `disponibilidad`: `{ desde, hasta, motivo: viaje|trabajo|enfermedad, material? }`

**S19 — No sobrerreaccionar (Criterios de aceptación).**
> "Tengo agujetas" con intensidad baja **no** cambia nada (no sobrerreaccionar es parte del criterio
> de un buen preparador).

**S20 — Nada se aplica solo (Criterios de aceptación).**
> Ningún ajuste de plan se aplica sin confirmación; ningún ajuste bloquea entrenar.

## Tasks

- **T1** · Andamiaje: constantes `ADAPT`, contrato de salida (`nivel`: sesion|plan|aviso, `porque`
  obligatorio, `origen`) y puridad (no escribe ni importa nada con estado) · S2, S3, S15, S20 ·
  inline · `feat/adapt-motor` `7347851`
- **T2** · Reglas del estado del atleta: agujetas, molestia con sustitución por catálogo, dolor o
  lesión, reentrada y disponibilidad · S4, S5, S6, S7, S13, S18, S19 · inline · `7347851`
- **T3** · Reglas de señal con orden «la primera que decide, decide»: check-in malo, adelantar
  descarga por recuperación o RPE, días duros, ratio alto y ratio bajo · S8, S9, S10, S11, S12, S16,
  S17 · inline · `7347851`
- **T4** · Documentar el hueco de meta A y la nueva pieza en `AGENTS.md` · S14 · inline · #3
- **T5** · Verificación final: `npm test` completo y `design-system.test.js` incluido · S3 · inline · — 

Pendiente de la fase 4, **fuera de esta rebanada** (S1): aplicar los ajustes de sesión en la UI con
deshacer, e integrar con `progression.js` la descarga, la reentrada y las series que no cuentan como
falladas. Cuando `js/adapt.js` se importe desde una página precacheada habrá que subir `CACHE_NAME`
y añadirlo a `ASSETS` en `sw.js`.

## Log

- **L1 (2026-11-23, petición original del usuario, verbatim):** «me gustaría probar como funcionas,
  qué demo me recomiendas?» → eligió «Trabajo grande con ODD completo» y «arete: retomar tarea
  abierta de odd/tasks».
- **L2 (2026-11-23, evidencia):** `odd/tasks/animaciones-3d-tanda3.md` está obsoleto: la tanda 3 ya
  está en `main` (`e2e153e`, `bd01b8d`), los 31 fotogramas existen y el parche WIP que manda aplicar
  no está en esta máquina. De los 9 documentos de `odd/tasks/`, el único con trabajo real abierto es
  `planificacion.md`.
- **L3 (2026-11-23, decisión de corte):** se implementa la fase 4 (motor) y no la 2 (metas) ni la 3
  (persistencia): es la rebanada con spec literal, sin contrato público que romper y sin datos
  guardados que migrar.

- **L4 (2026-11-23, evidencia de los tests):** `tests/adapt.test.js` con 36 casos. RED observado en dos
  tandas (módulo inexistente primero; después 10 fallos de las reglas de señal con el andamiaje ya en
  pie), GREEN en 36/36. Suite completa: 68 archivos, 1149 tests en verde. Dos hallazgos del propio
  test: el press militar carga tríceps (secundario), así que con el codo molesto se sustituyen dos
  ejercicios y no uno; y «sesión limpia» es cumplir las series del plan, no solo registrar algo.
  Bug encontrado al revisar el diff: la reentrada se proponía para siempre, también cuando el atleta
  ya estaba de vuelta en su peso de antes. Corregido con su test (`ultimoPesoDesde`).
- **L5 (2026-11-23, límite conocido):** si la semana en curso ya es de descarga, las reglas de señal
  pueden proponer «adelantar la descarga» de nuevo. No se guarda porque hoy la propuesta la confirma
  el atleta y rechazarla es un toque; se cierra cuando exista el cableado de la UI (fase 4, segunda
  mitad) y se pueda comprobar contra `isDeloadWeek`.
