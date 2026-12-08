# Plan — un agente por MCP que diseña y ajusta el plan híbrido

Fecha: 2026-12-08 · Estado: **A1–A4 hechas (8-dic)**; A5 pendiente: probarlo desde claude.ai, medir la CPU por llamada y la página de ayuda · Depende de: Areté Plus F3/F4 (MCP con
OAuth, desplegado), metas y revisión semanal (tandas 2 y 3, desplegadas el 8-dic).

## Qué queremos

Que un agente conectado por MCP (Claude en claude.ai o Code, Hermes, opencode) pueda:

1. **Diseñar un plan completo**: los dos carriles (fuerza y carrera), la semana tipo y la meta,
   contados hacia atrás desde la fecha de la meta.
2. **Ajustarlo según lo que hago**: leer cada semana qué se hizo, qué quedó a medias y cómo va la
   carga, y cambiar lo que toque con su porqué.

## Lo que ya hay y lo que falta

| Pieza | Hoy | Falta |
|---|---|---|
| Leer el estado | `get_snapshot`, `get_plan`, historial, `get_next_prescription`, `find_exercises` | El plan **en estructura** (fases, sesiones y ejercicios con sus ids), la semana pasada, la carga, las metas y las señales del motor de ajuste |
| Escribir | `log_workout`, `log_run`, `log_body` (directo) | Crear y editar planes, metas y días de la semana |
| Planes versionados | `applyProgramProposal`: crea, bifurca uno de fábrica o versiona un custom con `_revisions` (10) y deshacer | Que funcione en el Worker: hoy llama a `saveDB` (navegador). Y al versionar un plan de carrera **vuelve a la semana 1**, lo que rompe cualquier edición a mitad de plan |
| Validar | `validateProgram`, `unknownExercises` (catálogo), `VALID_RUN_MODES` | Nada: se reutiliza tal cual |
| Plan híbrido | El par `program` + `runningProgram`, anclas en `settings.schedule`, descarga compartida | El objeto `db.plan` (H1 de `odd/tasks/planificacion.md`): nombre, los dos programas, meta, inicio |
| Quirón | `propose_program` con un `goal` en texto; la app genera el JSON con su LLM y enseña una tarjeta | El Worker no tiene LLM: el agente de fuera tiene que mandar el plan **ya estructurado** |

## Decisiones (propuesta)

**D1 · El agente propone; la app aplica.** Un cambio de plan del agente queda como **propuesta
pendiente** que acepto o rechazo en la app, con el antes y el después. Es la regla de la fase 4
(«ningún ajuste de plan se aplica sin confirmación») y evita el problema del merge: si el agente
reescribe `customPrograms` mientras edito en el móvil, gana el último y el otro cambio se pierde
sin aviso. Una propuesta vive en su propia colección; aplicarla es una escritura local más.
*Alternativa*: escritura directa con deshacer, como los registros (D6 de Plus). Se puede abrir
después para cambios pequeños (D5).

**D2 · Plan estructurado, no texto.** Las tools reciben el JSON del programa (el mismo formato de
`programs.json` y de los planes de carrera). El Worker valida con lo que ya hay: ejercicios del
catálogo, modos de carrera, series y repeticiones. Un error vuelve al agente con el motivo exacto
para que corrija, sin llegar a la app.

**D3 · Ediciones por operaciones, no reescrituras.** Para ajustar, el agente manda operaciones
pequeñas (`cambiar_sesion`, `cambiar_ejercicio`, `cambiar_series`, `semanas_de_fase`,
`mover_descarga`, `cambiar_dias`…) sobre el plan actual. Ventajas: el diff se lee solo («Sesión B,
semana 3: sentadilla 4×5 → 3×5»), el agente no puede romper sin querer lo que no toca, y cuesta
menos tokens y CPU.

**D4 · Cada cambio lleva porqué y fuente.** Igual que en la app: `motivo` obligatorio y `fuente`
`evidencia` / `coach` / `estimacion`. La tarjeta lo enseña con la misma `.evidence-tag`.

**D5 · Más adelante: aplicar solo lo pequeño.** Un interruptor en Ajustes («El agente puede
ajustar la sesión de esta semana sin preguntar») para ediciones dentro de la semana en curso, con
toast de deshacer. Fuera del primer corte.

**D6 · Quién dispara la revisión.** A demanda («revisa mi semana») y, si quiero, cada lunes con una
tarea programada en Claude o en Hermes que llama a la tool de revisión. La app no llama al agente.

## Herramientas nuevas del MCP

Lectura (con cualquier token):

- `get_plan_detail`: el plan híbrido en estructura. Fases, sesiones y ejercicios de fuerza; semanas
  y segmentos de carrera; anclas por carril; dónde estoy (fase, semana, semana de carrera); meta A.
  Cada sesión con una referencia estable (`fuerza/2/Sesión B`, `carrera/5/Tirada larga`) para
  usarla en las ediciones.
- `get_week_review`: `lastWeekReview` (hecha, parcial o sin hacer, con detalle) de las últimas N
  semanas.
- `get_load`: `weeklyLoad` (minutos y series por semana, con descargas) y la tirada pico.
- `get_goals`: metas, fases contadas hacia atrás, proyección y encaje con el dominio más bajo.
- `get_adjustment_signals`: lo que dice `adaptPlan` hoy (recuperación, atascos, molestias,
  interferencia). El agente parte de ahí en vez de inventarse sus umbrales.
- `get_proposals`: las propuestas que ha hecho y qué pasó con cada una (pendiente, aceptada,
  rechazada y por qué).

Escritura (token con permiso `write`). Todas **crean una propuesta**, ninguna toca el plan:

- `propose_hybrid_plan({ nombre, meta?, fuerza, carrera, dias, inicio, motivo })`: plan nuevo
  completo. `fuerza` y `carrera` son programas en el formato de la app (o el id de uno de fábrica),
  `dias` las anclas de cada carril.
- `propose_plan_edit({ operaciones[], motivo, fuente })`: ajuste del plan activo por operaciones.
- `propose_goal({ … })`: crear, cambiar o borrar una meta (lo que en la app hace el formulario).
- `withdraw_proposal({ id })`: retirar una suya pendiente.

## Modelo de datos

- **`db.plan`** (objeto, sincronizado): `{ nombre, fuerza, carrera, meta, inicio, autor }`. Lo
  escribe la app al aceptar una propuesta de plan completo. Los programas siguen siendo lo que son.
- **`db.planProposals`** (array, sincronizado por `uid`): `{ uid, autor, creada, tipo, payload,
  resumen[], motivo, fuente, estado, respuesta?, resuelta? }`. Las pendientes caducan a los 14 días.
  Las resueltas se quedan 60 como historial para el agente.
- El plan aplicado es un **custom versionado**: `_revisions` ya guarda 10 versiones y cada una se
  puede deshacer. Se añade `autor` a cada revisión para que el historial diga «cambio de Claude, 8 dic».

## El motor, puro

`js/plan-edit.js` (nuevo, sin DOM ni `saveDB`) para que el Worker y la app hagan exactamente lo mismo:

- `applyOps(plan, ops) → { plan, resumen[] } | { error }`
- `validateHybridProposal(p) → null | motivo`: `validateProgram`, `unknownExercises` y los modos
  de carrera, más las reglas de coherencia (al menos una sesión por fase; semanas de carrera
  consecutivas; anclas sin días repetidos).
- `diffPlans(antes, despues) → resumen[]`, que es lo que enseña la tarjeta.
- `applyProgramProposal` deja de llamar a `saveDB` (lo hace quien lo llama) y, al **versionar**,
  conserva la fase y la semana de carrera en curso (las recorta si el plan nuevo es más corto).

## En la app

- **Tarjeta de propuesta** en «Hoy» (si hay pendientes) y en Entrenar → Plan. Lleva quién la hizo,
  el motivo con su fuente y el diff por semana y sesión. Botones: Aceptar (toast con deshacer),
  Rechazar (con un motivo opcional que lee el agente) y Ver el plan completo.
- **Historial del plan** en Plan: las revisiones con autor y fecha, y «Volver a esta versión».
- Pattern nuevo en `patterns.html`, `CACHE_NAME` nuevo y `ASSETS` con los módulos.

## Cómo trabaja el agente

El MCP publica dos **prompts** (`prompts/list`, hoy no implementado en `mcp.js`) con el método,
para que cualquier cliente lo siga igual:

1. **Crear un plan**: leer perfil, dominio más bajo, marcas, metas y días disponibles; elegir la
   estructura hacia atrás desde la meta (base, específico, taper); resolver los ejercicios con
   `find_exercises`; poner lo duro al principio de la semana y separar pierna pesada de series o
   tirada (`interference.js`); proponer.
2. **Revisión semanal**: `get_week_review` + `get_load` + `get_adjustment_signals` + `get_goals`.
   Reglas del SOUL: no sobrerreaccionar (una semana floja no cambia nada; dos sí), ninguna tirada
   más de un 10 % sobre la más larga de 30 días, no recuperar lo perdido, y la descarga la decide
   la recuperación, no el ratio de carga. Como mucho tres cambios por revisión, cada uno con su
   porqué. Si no hace falta tocar nada, lo dice y no propone.

## Fases

| Fase | Qué | Hecho cuando |
|---|---|---|
| **A1 · Motor** | `js/plan-edit.js`, `applyProgramProposal` sin `saveDB` y sin volver a la semana 1, `db.plan` y `db.planProposals` en el schema | Tests de operaciones, validación, diff y semana conservada |
| **A2 · Lectura** | Las seis tools de lectura en el Worker | Un agente describe mi plan y mi semana pasada sin inventar nada (prueba contra el Worker en proceso) |
| **A3 · Propuestas** | Las cuatro tools de escritura; propuesta guardada en la db cifrada | Propuesta inválida → error con motivo; válida → aparece en `get_proposals` |
| **A4 · App** | Tarjeta, aceptar/rechazar/deshacer, historial del plan | Ciclo completo con dos navegadores y un agente, a 390 y 320 px |
| **A5 · Método** | Prompts MCP, ayuda («Tu plan con un agente»), prueba real desde claude.ai, CPU por llamada medida | Un plan creado desde claude.ai, una revisión semanal aceptada en el móvil |
| A6 · Después | D5 (aplicar lo pequeño), que Quirón use las mismas operaciones en vez de regenerar el plan entero | — |

## Riesgos

- **CPU del Worker**: hoy cada tool gasta 13–32 ms y el plan gratuito da 10. Validar un plan
  completo contra el catálogo cuesta más. Hay que medirlo en A3; probablemente obliga al plan de
  pago de Workers, que ya estaba pendiente para Plus (F5).
- **Planes mal hechos pero válidos**: la validación comprueba la forma, no el criterio. Por eso
  D1 (yo acepto) y por eso los prompts llevan las reglas del SOUL.
- **El agente no ve la app**: si rechazo sin motivo no sabe por qué. El rechazo pide una frase,
  opcional pero a la vista.

## Decidido (Luis, 8-dic)

1. **D1 tal cual**: el agente propone y yo acepto en la app.
2. **La revisión periódica se configura en el agente** (tarea programada en Claude o Hermes). Areté
   solo ofrece las tools y el prompt de revisión.
3. **Entra en Plus**: mismas condiciones que el resto del MCP (licencia y token).
