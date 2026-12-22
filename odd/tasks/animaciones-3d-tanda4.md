# Areté: animaciones 3D de ejercicios — tanda 4

**Estado: lista en la rama `ejercicios-3d-tanda-4`, pendiente de revisión de Luis.** 21 animaciones
nuevas (de 30 a 51), elegidas por cuántas veces salen en los planes y porque los patrones que ya
funcionaban las cubren.

| Patrón | Ejercicios |
|---|---|
| `flow.js` (nuevo: posturas clave) + `burpee.js`, `jump.js`, `climber.js` | burpee, burpee sin salto, standup, escaladores, jumping jacks, salto, sentadilla con salto |
| `core.js` | sit-up, crunch, elevación de piernas |
| `lunge.js` | zancada, con barra, con pesa rusa, sentadilla búlgara |
| `swing.js` | swing, swing a una mano |
| `invrow.js` | remo invertido |
| Reutilizados: `press.js`, `row.js`, `pullup.js` | press KB, remo KB, colgado, elevación de piernas en barra |

## Lo que no es obvio

- **`flow.js` es para lo que no cabe en una profundidad.** Se escriben posturas (cadera, tronco, bola
  del pie, palma) y se interpola con una cúbica monótona: así un pie apoyado ni patina ni se hunde.
  Si una rodilla rozaría el suelo al pasar, se abre hacia fuera lo justo.
- **`pose.curl` es la única flexión de columna**, y solo la usan sit-up y crunch.
- **`view.narrow`** aleja la cámara solo en vertical. Sin él, a 390 px se cortaban la plancha y las
  flexiones con rodillas, que ya estaban en producción.
- **Comprobado** en las 51: agarre < 5 mm, choques < 1 cm, articulaciones en límites, y ningún hueso
  fuera del encuadre móvil.

## Fuera, y por qué

- «Push Press»: con barra en un plan y con pesa rusa en otro; mismo nombre, dos ejercicios.
- «Zancadas caminando»: avanza en cada paso; la animación vuelve al sitio.
- «Sentadilla 1 pierna»: no está claro si es pistol o búlgara.
- Clean, snatch, turco, windmill, renegade row, plancha lateral: piden patrones nuevos (giro del
  tronco, cambio de agarre). Siguiente tanda.
