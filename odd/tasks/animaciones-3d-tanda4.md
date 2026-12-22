# Areté: animaciones 3D de ejercicios — tanda 4

**Estado: fusionada en `main` el 22-dic-2026.** 34 animaciones
nuevas (de 30 a 64), elegidas por cuántas veces salen en los planes y porque los patrones que ya
funcionaban las cubren.

| Patrón | Ejercicios |
|---|---|
| `flow.js` (nuevo: posturas clave) + `burpee.js`, `jump.js`, `climber.js` | burpee, burpee sin salto, standup, escaladores, jumping jacks, salto, sentadilla con salto |
| `core.js` | sit-up, crunch, elevación de piernas |
| `lunge.js` | zancada, con barra, con pesa rusa, sentadilla búlgara |
| `swing.js` | swing, swing a una mano |
| `invrow.js` | remo invertido |
| Reutilizados: `row.js`, `pullup.js` | remo KB, colgado, elevación de piernas en barra |
| `moves.js` | press KB y thruster KB, reescritos como datos, y los 13 de abajo |

## Lo que no es obvio

- **`flow.js` es para lo que no cabe en una profundidad.** Se escriben posturas (cadera, tronco, bola
  del pie, palma) y se interpola con una cúbica monótona: así un pie apoyado ni patina ni se hunde.
  Si una rodilla rozaría el suelo al pasar, se abre hacia fuera lo justo.
- **`pose.curl` es la única flexión de columna**, y solo la usan sit-up y crunch.
- **El encuadre es automático** (`figure.extent` + `setCam`). A 390 px se cortaban la plancha y las
  flexiones con rodillas, que ya estaban en producción.
- **Los 13 últimos son solo datos** (`moves.js`): clean, snatch (desde swing y desde el suelo), high
  pull, clean y press, windmill, turco, renegade row, plancha lateral, zancada lateral, press en el
  suelo, flexión con palmada y zancada con salto. Cómo se añaden: `docs/ANIM3D.md`.
- **Comprobado** en las 64 con `npm run anim3d -- check`: agarre ≤ 5 mm, choques ≤ 1 cm,
  articulaciones en límites y ningún tirón. `figure.smooth` quita los saltos de puño, codo y rodilla,
  que en capturas no se ven: los tenían también dominada supina y thruster.

## Barra (rama `ejercicios-3d-barra`)

- `opts.bar`: clean, push press, roll-out y press jabalina. Con pesa rusa, además: clean desde swing,
  push press y clean con push press. De 64 a 71.
- `POR_PLAN` (`catalog.js`): «Clean» y «Push Press» abren el de barra en Areté y el de pesa rusa en
  Efecto Kettlebell, también si el plan está bifurcado. Antes, allí se veía la ilustración de barra.
- `fijo: true` protege del autoajuste la postura que define el ejercicio.

## Fuera, y por qué

- «Zancadas caminando»: avanza en cada paso; la animación vuelve al sitio.
- «Sentadilla 1 pierna»: no está claro si es pistol o búlgara. «Sit-up(s) con Barra»: no dice dónde va la barra.
- «Around the World» y «Desplante en Ocho»: la pesa cambia de mano, que el motor aún no hace.
