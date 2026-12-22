#!/usr/bin/env node
// Taller de las animaciones 3D: medir, autoajustar, ver y publicar.
//
//   npm run anim3d -- check [ids…]   mide agarre, choques y articulaciones (sale con 1 si algo falla)
//   npm run anim3d -- sheet [ids…]   hoja de revisión en /tmp/anim3d.jpg (la repetición en 6 instantes)
//   npm run anim3d -- tune <ids…>    retoca manos, codos, rodillas y cadera hasta que nada choque
//   npm run anim3d -- build <ids…>   tune si hace falta + check + hoja + fotogramas + lista del service worker
//
// Necesita Chrome y Playwright: PW=/ruta/a/playwright CHROME=/ruta/a/chrome.

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIMIT = { grip: 5, hit: 10, snap: 120 };           // mm: más de esto, resbala, atraviesa o da un tirón
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function playwright() {
  const require = createRequire(import.meta.url);
  const global = () => path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright');
  for (const p of [() => process.env.PW, () => 'playwright-core', () => 'playwright', global]) {
    try { const at = p(); if (at) return { at: require.resolve(at), lib: require(at) }; } catch { /* la siguiente */ }
  }
  throw new Error('Falta Playwright: npm i -g playwright, o PW=/ruta/a/playwright');
}

/** Lo que corre en el navegador: abre el motor y deja las funciones en window. */
async function setup() {
  const [{ createStage }, { createFigure }, { createProps }, { EXERCISES }, { MOVES, tuned }, { flow }] = await Promise.all(
    ['stage', 'figure', 'props', 'exercises', 'moves', 'patterns/flow'].map(m => import(`/js/anim3d/${m}.js`)));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const W = 230, H = 260, stage = createStage(host, { controls: false, preserve: true });
  stage.renderer.setPixelRatio(1);
  stage.resize(W, H);
  const props = createProps(stage.scene), figure = await createFigure(stage.scene, '/assets/anim3d/');
  // Tirón: cuánto se mueve la articulación que más se mueve en un fotograma
  // (1/60 s), al ritmo del ejercicio. 120 mm son 7 m/s: más que un snatch. Una rodilla o un codo que cambia de lado de golpe no choca con
  // nada ni se ve en una captura, pero en movimiento es lo primero que se ve.
  const NAMES = ['rodilla izq.', 'rodilla der.', 'codo izq.', 'codo der.', 'mano izq.', 'mano der.', 'pie izq.', 'pie der.'];
  const joints = () => ['calf_l', 'calf_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'foot_l', 'foot_r'].map(b => { figure.bones[b].updateWorldMatrix(true, false); return figure.bones[b].matrixWorld.elements.slice(12, 15); });
  const pace = tempo => s => Math.max(0.0005, ...tempo.filter(p => s >= Math.min(p.from, p.to) - 1e-6 && s <= Math.max(p.from, p.to) + 1e-6).map(p => Math.abs(p.to - p.from) / p.dur * (p.linear ? 1 : 1.875) / 60));
  const probe = (poseAt, s, ds) => {
    figure.apply(poseAt(Math.max(0, s - ds)));
    const before = joints(), pose = poseAt(s), e = figure.apply(pose);
    const moved = joints().map((p, i) => Math.hypot(...p.map((x, k) => x - before[i][k]))), snap = Math.max(...moved) * 1000, snapper = NAMES[moved.indexOf(Math.max(...moved))];
    const hit = figure.collisions(pose), j = figure.jointCheck(pose);
    return { snap, snapper, grip: Math.max(0, ...Object.values(e)) * 1000, hit: hit.depth * 1000, where: hit.where, joint: j.excess, jwhere: j.where };
  };

  window.measure = ids => EXERCISES.filter(x => !ids.length || ids.includes(x.id)).map(raw => {
    const x = { ...raw, pose: figure.smooth(raw.pose) }, ds = pace(x.tempo);
    const worst = { id: x.id, grip: 0, hit: 0, where: '', joint: 0, jwhere: '', snap: 0, swhere: '' };
    for (let i = 0; i <= 40; i++) {
      const m = probe(x.pose, i / 40, ds(i / 40));
      if (m.snap > worst.snap) Object.assign(worst, { snap: m.snap, swhere: `s=${i / 40} (${m.snapper})` });
      worst.grip = Math.max(worst.grip, m.grip);
      if (m.hit > worst.hit) Object.assign(worst, { hit: m.hit, where: `${m.where} en s=${i / 40}` });
      if (m.joint > worst.joint) Object.assign(worst, { joint: m.joint, jwhere: `${m.jwhere} en s=${i / 40}` });
    }
    return worst;
  });

  window.sheet = ids => {
    const S = [0, 0.2, 0.4, 0.6, 0.8, 1], list = EXERCISES.filter(x => !ids.length || ids.includes(x.id)).map(x => ({ ...x, pose: figure.smooth(x.pose) }));
    const c = document.createElement('canvas'), cols = list.length > 8 ? 2 : 1;
    c.width = cols * S.length * W; c.height = Math.ceil(list.length / cols) * H;
    const g = c.getContext('2d');
    list.forEach((x, n) => {
      const pts = figure.extent(x.pose), x0 = (n % cols) * S.length * W, y0 = Math.floor(n / cols) * H;
      S.forEach((s, i) => {
        const pose = x.pose(s);
        figure.apply(pose); props.place(pose.props); stage.setCam(x.cam, x.view, pts); props.update(stage.camera);
        stage.renderer.render(stage.scene, stage.camera);
        g.drawImage(stage.renderer.domElement, x0 + i * W, y0);
      });
      g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(x.id, x0 + 6, y0 + 16);
    });
    return c.toDataURL('image/jpeg', 0.88);
  };

  // Autoajuste: descenso por coordenadas sobre lo que no cambia el ejercicio
  // (dónde va la mano libre, hacia dónde apuntan codos y rodillas, unos
  // centímetros de cadera). Apartarse de lo escrito cuesta, así que solo se
  // mueve lo que arregla algo.
  const STEP = { p: 0.03, pole: 0.35, knee: 0.3, H: 0.02, back: 0.4, down: 0.3 };
  // El descenso puede atascarse: si no llega a cero, prueba otros órdenes de paso y se queda con el mejor.
  window.tune = id => {
    const mv = MOVES.find(m => m.id === id);
    if (!mv) return null;
    let best = null;
    for (const scales of [[2, 1, 1, 0.5, 0.5], [1, 0.5, 1, 0.5, 0.5], [3, 1.5, 0.75, 0.5]]) {
      const r = descend(mv, scales);
      if (!best || r.end < best.end) best = r;
      if (best.end < 12) break;
    }
    return best;
  };
  function descend(mv, scales) {
    const patch = {}, xs = mv.keys.map(k => k.s), N = 40;   // de cero: los índices de un ajuste viejo pueden no valer
    const get = path => { const [i, part, f] = path.split('.'); const k = tuned(mv.keys, patch)[i]; return f ? k[part][f] : k[part]; };
    const orig = path => { const [i, part, f] = path.split('.'); return f ? mv.keys[i][part][f] : mv.keys[i][part]; };
    const paths = mv.keys.flatMap((k, i) => k.fijo ? [] : [...['hand', 'handL', 'handR'].filter(h => k[h]).flatMap(h => ['p', 'pole', 'back', 'down'].filter(f => k[h][f] && (f !== 'p' || k[h].at)).map(f => `${i}.${h}.${f}`)),
      ...['foot', 'footL', 'footR'].filter(h => k[h]?.knee).map(h => `${i}.${h}.knee`), `${i}.H`]);
    const ds = pace(mv.tempo);
    const cost = (poseAt, s) => {
      const m = probe(poseAt, s, ds(s));
      return Math.max(0, m.snap - 90) * 0.5 + Math.max(0, m.hit - 5) + Math.max(0, m.grip - 2) * 2 + Math.min(m.joint, 60) + 0.1 * m.hit;
    };
    const make = () => figure.smooth(flow(tuned(mv.keys, patch), mv.opts));
    let pose = make();
    const at = [...Array(N + 1).keys()].map(i => i / N), each = at.map(s => cost(pose, s));
    const drift = () => Object.entries(patch).reduce((t, [p, v]) => t + Math.hypot(...v.map((x, i) => x - orig(p)[i])) / STEP[p.split('.')[2] || p.split('.')[1]], 0) * 0.6;
    const start = each.reduce((a, b) => a + b, 0);
    let best = start + drift();
    for (const scale of scales) for (const p of paths) {
      const i = +p.split('.')[0], a = xs[i - 2] ?? -1, b = xs[i + 2] ?? 2,   // la pendiente de la cúbica llega a dos posturas
         near = at.map((s, n) => (s >= a && s <= b ? n : -1)).filter(n => n >= 0);
      if (near.every(n => each[n] < 1)) continue;          // aquí no hay nada que arreglar
      const st = STEP[p.split('.')[2] || p.split('.')[1]] * scale;
      for (let ax = 0; ax < get(p).length; ax++) for (const sg of [1, -1]) {
        const before = patch[p], v = [...get(p)];
        v[ax] = Math.round((v[ax] + sg * st) * 1000) / 1000;
        // Tope: tres pasos (9 cm una mano, 6 la cadera). Más ya sería otro ejercicio.
        if (Math.hypot(...v.map((x, n) => x - orig(p)[n])) > 3 * STEP[p.split('.')[2] || p.split('.')[1]]) continue;
        patch[p] = v;
        pose = make();
        const now = near.map(n => cost(pose, at[n])), total = each.reduce((t, c, n) => t + (near.includes(n) ? 0 : c), 0) + now.reduce((t, c) => t + c, 0) + drift();
        if (total < best - 0.05) { best = total; near.forEach((n, q) => { each[n] = now[q]; }); break; }
        if (before) patch[p] = before; else delete patch[p];
      }
    }
    return { patch, start, end: each.reduce((a, b) => a + b, 0) };
  }
}

const [cmd = 'check', ...ids] = process.argv.slice(2);
if (!['check', 'sheet', 'tune', 'build'].includes(cmd) || (/tune|build/.test(cmd) && !ids.length)) { console.error('Uso: npm run anim3d -- check|sheet|tune|build [ids…]'); process.exit(2); }

const server = createServer(async (req, res) => {
  const f = path.join(ROOT, path.normalize(decodeURIComponent(req.url.split('?')[0])));
  try { const b = await readFile(f); res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const base = `http://localhost:${server.address().port}`, pw = playwright(), chrome = process.env.CHROME || '/usr/bin/google-chrome';
const browser = await pw.lib.chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open() {
  const page = await browser.newPage();
  page.on('pageerror', e => { console.error(e.message); process.exitCode = 1; });
  await page.goto(`${base}/demo-3d/index.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(setup);
  return page;
}
async function check(page) {
  const r = await page.evaluate(x => window.measure(x), ids);
  const bad = r.filter(m => m.grip > LIMIT.grip || m.hit > LIMIT.hit || m.joint > 0 || m.snap > LIMIT.snap);
  for (const m of ids.length ? r : bad) console.log(`${bad.includes(m) ? 'MAL ' : 'bien'} ${m.id}: agarre ${m.grip.toFixed(1)} mm · choque ${m.hit.toFixed(0)} mm${m.hit > 2 ? ` (${m.where})` : ''}${m.joint ? ` · ${m.jwhere}` : ''}${m.snap > LIMIT.snap ? ` · tirón de ${m.snap.toFixed(0)} mm en ${m.swhere}` : ''}`);
  for (const id of ids) if (!r.some(m => m.id === id)) { bad.push({ id }); console.log(`MAL  ${id}: no existe`); }
  console.log(`${r.length - bad.length} de ${r.length} dentro de tolerancia`);
  return bad.map(m => m.id);
}
async function tune(page, list) {
  const file = path.join(ROOT, 'js/anim3d/moves.tuned.js'), { TUNED } = await import(`${pathToFileURL(file)}?${Date.now()}`);
  const all = { ...TUNED };
  for (const id of list) {
    const t0 = Date.now(), r = await page.evaluate(x => window.tune(x), id);
    if (!r) { console.log(`${id}: no está en moves.js, se ajusta en su patrón`); continue; }
    all[id] = r.patch;
    console.log(`${id}: defecto ${r.start.toFixed(0)} → ${r.end.toFixed(0)} con ${Object.keys(r.patch).length} retoques (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  const body = Object.keys(all).sort().filter(id => Object.keys(all[id]).length).map(id => `  '${id}': ${JSON.stringify(all[id])},`).join('\n');
  await writeFile(file, `// Retoques calculados por \`npm run anim3d -- tune <id>\`. No editar a mano.\nexport const TUNED = {${body ? `\n${body}\n` : ''}};\n`);
}
async function sheet(page) {
  const out = process.env.OUT || '/tmp/anim3d.jpg';
  await writeFile(out, Buffer.from((await page.evaluate(x => window.sheet(x), ids)).split(',')[1], 'base64'));
  console.log(`hoja: ${out}`);
}
/** Lista de fotogramas del service worker, sacada del catálogo; sube CACHE_NAME si aún es el de main. */
async function precache() {
  const { ANIM3D_NAMES } = await import(pathToFileURL(path.join(ROOT, 'js/anim3d/catalog.js')));
  const file = path.join(ROOT, 'sw.js'), old = await readFile(file, 'utf8');
  const lines = old.split('\n'), isFrame = l => l.includes('assets/anim3d/frames/'), first = lines.findIndex(isFrame);
  const list = Object.keys(ANIM3D_NAMES).flatMap(id => [0, 1, 2, 3].map(i => `  './assets/anim3d/frames/${id}-${i}.webp',`));
  let sw = [...lines.slice(0, first), ...list, ...lines.slice(first).filter(l => !isFrame(l))].join('\n');
  const main = spawnSync('git', ['show', 'origin/main:sw.js'], { cwd: ROOT }).stdout?.toString().match(/arete-v(\d+)/)?.[1];
  if (main && sw.includes(`'arete-v${main}'`)) sw = sw.replace(`'arete-v${main}'`, `'arete-v${+main + 1}'`);
  await writeFile(file, sw);
  const missing = ids.filter(id => !ANIM3D_NAMES[id]);
  if (missing.length) { console.log(`Falta su nombre en js/anim3d/catalog.js: ${missing.join(', ')}`); process.exitCode = 1; }
}

let page = await open();
if (cmd === 'check') { if ((await check(page)).length) process.exitCode = 1; }
if (cmd === 'sheet') await sheet(page);
if (cmd === 'tune') { await tune(page, ids); page = await open(); if ((await check(page)).length) process.exitCode = 1; }
if (cmd === 'build') {
  let bad = await check(page);
  if (bad.length) { await tune(page, bad); page = await open(); bad = await check(page); }
  await sheet(page);
  if (bad.length) { console.error(`Sin publicar, hay que retocar las posturas: ${bad.join(', ')}`); process.exitCode = 1; }
  const good = ids.filter(id => !bad.includes(id));
  if (good.length) {
    await new Promise((ok, no) => import('node:child_process').then(({ spawn }) => spawn('node', [path.join(ROOT, 'tools/render-anim3d-frames.cjs'), ...good],
      { stdio: 'inherit', env: { ...process.env, PW: pw.at, CHROME: chrome, BASE: base } }).on('exit', c => (c ? no(new Error('fotogramas')) : ok()))));
    await precache();
  }
}
await browser.close();
server.close();
