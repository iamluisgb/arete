# Backlog — histórico de Areté

Lo hecho, con su número de siempre y sin cambiar una palabra. Lo pendiente está en [`BACKLOG.md`](BACKLOG.md). Los textos
vienen de `mejoras_arete.md` y son de cuando se escribieron; cómo se cerró cada uno:

| Código | Hecho | Cómo se sabe |
|---|---|---|
| mejoras 1 a 4 | Agosto de 2026 | Lo decía ya el texto |
| mejoras 8 | 2026-09-26, comprobado el 2026-12-27 | `LIFT_PATTERNS` ya no existe: `liftMetric()` resuelve con la ontología |
| mejoras 9 (`propose_session`) | 2026-09-26, comprobado el 2026-12-27 | `find_exercises` y `explain_exercise` en `js/ai/tools.js`, y el check `catalogo` de los evals, que es un fallo duro |
| mejoras 10 | Comprobado el 2026-12-27 | `patternVolume()` en `js/ai/metrics.js`. Por grupo muscular no está: es ARE-15 |
| mejoras 18 | 2026-12-07 | Lo decía ya el texto; `js/persist.js` |
| mejoras 19 | 2026-12-08 | La pregunta se contestó: `arete-android` está archivado en GitHub y lo sustituye Areté Run (ARE-2) |
| mejoras 26 | Comprobado el 2026-12-27 | El generador de la ayuda y `tests/ayuda.test.js` existen, y `AGENTS.md` ya no da la cifra. `docs/INFORME-COMPETENCIA.md` conserva las suyas: es una foto del 24-sep |

---

## Mejoras pendientes — Areté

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

**Medición que acota el coste:** de los 89 ejercicios de `exercise-media.js`, solo **24 (27%)**
casan exacto contra `free-exercise-db` tras normalizar, y el emparejamiento difuso produce pares
equivocados con alta confianza (`Remo con Barra → Curl con barra`, `Burpee con flexión → Burpees
sin Flexión`). El mapeo se revisa a mano, entero: es la fase que domina el esfuerzo.

## Encontrado en la auditoría de capacidades del navegador (2026-10)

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
