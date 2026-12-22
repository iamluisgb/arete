// Sala de museo en penumbra: un foco cálido alto que esculpe el músculo, un
// relleno frío y tenue y una luz de contra que separa la figura del fondo.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { rad } from './poses.js';

/** Máscara radial: opaca en el centro, nada en el borde. */
function fade(n) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d'), r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  r.addColorStop(0, '#fff'); r.addColorStop(0.35, '#bbb'); r.addColorStop(0.7, '#333'); r.addColorStop(1, '#000');
  g.fillStyle = r;
  g.fillRect(0, 0, n, n);
  return new THREE.CanvasTexture(c);
}

export function createStage(el, { controls: withControls = true, preserve = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: preserve });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.24;

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  let controls = null;
  if (withControls) {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.minDistance = 1.2;
    controls.maxDistance = 7;
    controls.maxPolarAngle = rad(88);
  }

  scene.add(new THREE.HemisphereLight(0xfff1e0, 0x1a1512, 0.18));
  const key = new THREE.SpotLight(0xffe3c2, 58, 14, rad(30), 0.7, 2);
  key.position.set(1.9, 4.7, 2.5);
  key.target.position.set(0, 0.9, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 8;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xdcdcde, 0.3);
  fill.position.set(-2.5, 1.2, 2.0);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffe2bd, 1.7);
  rim.position.set(-1.6, 3.0, -3.4);
  scene.add(rim);

  // Sala: suelo de piedra oscura que se pierde en la penumbra y un resplandor
  // tenue al fondo. Sin suelo visible no había sombra que leer (negro sobre
  // negro) y la figura flotaba. `userData.room`: las ilustraciones lo esconden.
  const floor = new THREE.Mesh(new THREE.CircleGeometry(2.6, 96), new THREE.MeshStandardMaterial({
    color: 0x4a4038, roughness: 0.62, metalness: 0, transparent: true, alphaMap: fade(256) }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const wall = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 p; void main(){ float h = p.y / 9.0;
      float g = exp(-pow((h + 0.02) / 0.3, 2.0));
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) / 255.0;   // evita bandas
      gl_FragColor = vec4(mix(vec3(0.028, 0.023, 0.02), vec3(0.115, 0.092, 0.072), g) + n, 1.0); }`,
  }));
  wall.renderOrder = -1;
  floor.userData.room = wall.userData.room = true;
  scene.add(floor, wall);

  const CAMS = { side: [0, 1.0, 3.6], front: [3.6, 1.0, 0], three: [2.5, 1.35, 2.6], back: [-2.6, 1.4, 2.4] };
  const BASE_Y = 0.84;
  const target = new THREE.Vector3(0, BASE_Y, 0);
  // `view` encuadra lo que no cabe en el plano normal: en un press la barra
  // bloquea a casi 2,5 m con los discos, y sin subir y alejar la cámara se
  // salía por arriba. { y: altura del centro, dist: factor de
  // distancia }. `extent` (figure.extent) son los puntos por los que pasa el
  // movimiento: si alguno se sale, la cámara se aleja lo justo. En un móvil en
  // vertical un cuerpo tumbado no cabe a lo ancho, y así no hay que medirlo a mano.
  function setCam(name, view = {}, extent = null) {
    target.y = view.y ?? BASE_Y;
    const [x, y, z] = CAMS[name], k = view.dist ?? 1;
    camera.position.set(x * k, target.y + (y - BASE_Y) * k, z * k);
    camera.lookAt(target);
    if (extent) {
      const p = new THREE.Vector3();
      for (let i = 0; i < 4; i++) {
        camera.updateMatrixWorld();
        let out = 0;
        for (const e of extent) { p.copy(e).project(camera); out = Math.max(out, Math.abs(p.x), Math.abs(p.y)); }
        if (out <= 0.86) break;
        camera.position.sub(target).multiplyScalar(out / 0.84).add(target);
      }
    }
    if (controls) { controls.target.copy(target); controls.update(); }
  }

  function resize(w = el.clientWidth, h = el.clientHeight) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  return { renderer, scene, camera, controls, setCam, resize };
}
