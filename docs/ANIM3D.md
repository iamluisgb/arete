# Motor de animaciones 3D: cómo añadir un ejercicio

Un movimiento son **datos**: tres a ocho posturas clave en [`js/anim3d/moves.js`](../js/anim3d/moves.js).
El motor ([`js/anim3d/patterns/flow.js`](../js/anim3d/patterns/flow.js)) pone lo demás: interpola,
calcula rodillas y codos, mantiene los apoyos quietos, bloquea los codos y encuadra la cámara.

## Los tres pasos

1. **Escribe las posturas** en `moves.js`, con el vocabulario de
   [`postures.js`](../js/anim3d/postures.js) (`dePie`, `bisagra`, `sentadilla`, `plancha`,
   `bocaArriba`; manos: `cuelga`, `suelo`, `rack`, `arriba`, `pendulo`):

   ```js
   { id: 'kb-high-pull', name: 'High pull con pesa rusa', family: 'Balísticos', gear: 'Pesa rusa', cam: 'three',
     opts: { kb: 'R', overhead: true },
     keys: [
       { s: 0, ...bisagra(1), handL: atras, handR: pendulo(-26, 25) },
       { s: 0.5, ...DE_PIE, handR: pegada },
       { s: 1, ...DE_PIE, handR: tironAlto },
     ],
     tempo: [paso('Cadera', 0.9, 0, 1), paso('Codo alto', 0.3, 1, 1), paso('Caída', 1, 1, 0)] },
   ```
2. **Da su nombre** en [`catalog.js`](../js/anim3d/catalog.js): los nombres exactos de los planes.
   Si el mismo nombre es otro ejercicio en un plan («Clean» en Efecto Kettlebell),
   va además en `POR_PLAN`.
3. **`npm run anim3d -- build kb-high-pull`**: mide, autoajusta si algo choca, saca la hoja de
   revisión (`/tmp/anim3d.jpg`), genera las ilustraciones y pone al día la lista del service worker.
   Si no cumple, no publica y dice qué falla y en qué instante.

**Mira la hoja.** El taller garantiza que nada atraviesa, resbala ni se dobla al revés; que la técnica
sea la buena lo decides tú.

## Comandos

| | |
|---|---|
| `npm run anim3d -- check [ids]` | Agarre (≤ 5 mm), choques (≤ 10 mm), articulaciones y tirones (≤ 120 mm por fotograma). Sin ids, todas |
| `npm run anim3d -- sheet [ids]` | La repetición en seis instantes (`OUT=` cambia el destino) |
| `npm run anim3d -- tune <ids>` | Solo el autoajuste; escribe `moves.tuned.js`, que no se edita a mano |
| `npm run anim3d -- build <ids>` | Todo lo anterior y publica |

Necesita Chrome y Playwright (`CHROME=`, `PW=`).

## Material

`opts.kb`: `'R'`, `'L'`, `'LR'` (una pesa en cada mano) o `'goblet'`. `opts.bar`: `'LR'`, barra a dos
manos (`barraRack`, `barraArriba`, `barraPecho`, `pesoMuerto`), o `'R'`, a una mano y orientada según
`axis`. El rack de press extiende la muñeca más que nada: `wristMax: 112`.

## Lo que no es obvio

- **Los contactos mandan.** Una mano o un pie apoyado no se mueve: si no llega, cede la cadera. Un
  apoyo mal puesto se ve como una cadera que baja, no como una mano que patina.
- **`at` decide el marco de la mano**: sin él es un punto del suelo (apoyo); `'S'`, desde su hombro
  con los ejes del mundo (una pesa bloqueada, un péndulo); `'C'`, con los ejes del pecho (rack).
- **La z es hacia fuera** en los dos lados. Con `opts.world` es la del mundo: hace falta cuando el
  cuerpo gira (`yaw`, `lean`), como en el turco o el windmill.
- **`yaw` gira el cuerpo, `twist` el pecho sobre la cadera, `lean` lo tumba de lado y `bend`
  flexiona la columna de lado sin mover la cadera.** `curl` dobla la
  columna y es solo para abdominales.
- **El autoajuste no toca lo que define el ejercicio** (apoyos, pies, inclinación): solo manos en
  vuelo, dirección de codos y rodillas y unos centímetros de cadera. Si no basta, falta una postura
  intermedia, y si se pasa, `fijo: true` en la postura que define el ejercicio: la pesa del snatch atravesaba la cabeza hasta añadir la que la rodea por fuera.
- **La figura se construye con un programa**, `tools/anim3d-figura/build.sh`: ver abajo. Tras tocarla,
  `check` y `build` de todos los ids, o las ilustraciones no casarán con la animación.
- Los patrones de `patterns/` (press, remo, peso muerto…) son reglas geométricas anteriores al motor.
  Siguen valiendo; lo nuevo va en `moves.js`.

## La figura

`tools/anim3d-figura/` genera `assets/anim3d/hero.*` y `body_*.webp` en un minuto. No hay nada
modelado a mano: cada paso es código y se puede repetir.

| Paso | Qué hace |
|---|---|
| `cuerpo.py` | Parte de la malla base de MakeHuman (datos CC0), la lleva a las medidas de `M` en `poses.js` y reduce sus 163 huesos a los nuestros |
| `escultura.py` | Talla los músculos: cada uno es un contorno sobre un mapa plano del cuerpo que se infla |
| `superficie.py` | Malla ligera (28.000 vértices) y texturas: relieve fino, oclusión y mármol |
| `figura.py` | Pantalón, ojos, pelo por mechones, esqueleto y gltf |

Lo que no es obvio:

- **La malla se ata en su pose A y el esqueleto reposa en T**, con los nodos de siempre
  (`esqueleto.json`). Por eso los movimientos no dependen de la figura: cambiarla es volver a medir.
- **Huesos `mid_*`**: giran la mitad que su articulación y se llevan la piel que comparten dos
  huesos. Sin ellos, el hombro arriba, el codo cerrado y los nudillos se hunden.
- **`uptwist_*` y `lotwist_*`** reparten la torsión del brazo. El bíceps mira hacia donde se dobla el
  codo y la rótula hacia donde se dobla la rodilla (`settleArm`, `settleLeg`).
- **Los músculos se contraen** (`contract`): cada vértice sabe de qué músculo es (`_flex`) y el
  sombreador lo empuja hacia fuera según el ángulo de la articulación.
- **El puño se calcula**: cada dedo rodea la barra con sus falanges. Si cambia `BAR_R`, cambia solo.
- La piel que tapa el pantalón no existe en la malla ligera, así que no puede asomar.
