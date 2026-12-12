# BACKLOG — Areté

Único backlog de lo **pendiente** que puede hacer un agente (código, tests, evals). Las decisiones,
las pruebas en dispositivos de Luis y lo que necesita sus cuentas viven en su GTD (área `arete`).
Los bugs y la deuda encontrados de paso siguen en [`mejoras_arete.md`](mejoras_arete.md).

**Leyenda esfuerzo:** S < 0.5d · M ~1d · L ~2–3d.

---

## 🎥 Técnica desde vídeo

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

### T1 — Op1: MediaPipe bajo demanda, ángulos, reglas del RDL y reps con histéresis · `M`

- Cargar MediaPipe **bajo demanda** con el patrón de [`js/leaflet-loader.js`](js/leaflet-loader.js)
  (carga al usarlo y caché de runtime).
- Ángulos por fotograma (cadera, rodilla, torso) del lado más visible.
- Reglas del RDL sobre esos ángulos (salen de T3).
- Contador de reps con histéresis y duración mínima.

### T2 — Chequeo de encuadre antes de puntuar · `S`

Si la cámara pasa de ~15° del plano sagital, **no hay número**: solo el aviso de cómo colocarla. Se
mide con los mismos landmarks (separación entre hombros partida por longitud del torso).

### T3 — Reglas por patrón como funciones puras con tests · `S`–`M`

RDL, peso muerto y sentadilla, como funciones puras con sus tests en Vitest, igual que
[`js/progression.js`](js/progression.js). Sin DOM ni MediaPipe: entran ángulos, salen avisos.

**Fuera de este backlog (GTD de Luis):** decidir Op1/Op2 y probarlo con un vídeo propio; medir en
iPhone/Safari real con delegate GPU y el modelo `full`.
