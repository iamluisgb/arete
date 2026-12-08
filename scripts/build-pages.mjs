#!/usr/bin/env node
// Prepara dist/ para Cloudflare Pages. Mismo esquema que bookreader.
//
// Dos reglas:
//
//   1. LISTA BLANCA de lo publicable. El repo contiene tests, evals, tools,
//      prototipos y notas de trabajo que no pintan nada en producción. Copiar la
//      raíz entera publica todo eso sin que nadie lo decida.
//
//   2. El origen es el COMMIT, no el disco. Se extrae HEAD con `git archive` y se
//      construye de ahí: lo desplegado es exactamente un commit, y lo que tengas
//      sin commitear no puede colarse.
//
// Para previsualizar trabajo en curso: `npm run build:preview` (--worktree).
import { cp, rm, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { execFileSync, execSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

const PUBLIC = [
  'index.html',
  'app.html',
  'app.css',
  'style.css',
  'sw.js',
  'manifest.json',
  'programs.json',
  'js',
  'auth',
  'assets',
  'blog',
  'protocolos',
  'ayuda',
  'programs',
  'u',          // tracker de Umami auto-hospedado (u/s.js)
  '404.html',   // Pages la sirve con 404 real a cualquier ruta inventada (sin ella, soft 404 con la landing)
  '_redirects', // /blueprints/* → /protocolos/* (301)
  'robots.txt',
  'sitemap.xml',
  'correr.html',   // ida a Areté Run (App Link); sin la app, explica cómo tenerla
  '.well-known',   // assetlinks.json: verifica el App Link de /correr
];

const fromWorktree = process.argv.includes('--worktree');
const forDeploy = process.argv.includes('--deploy');

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

// Un deploy de un commit que no está en el remoto pone en producción código que
// no existe en ningún otro sitio: si el portátil se pierde, no hay forma de
// reconstruir lo que están usando los usuarios.
function assertPushed(head) {
  let remote;
  try { remote = git('rev-parse', '--verify', 'origin/main'); } catch { remote = null; }
  const pushed = remote && (() => {
    try { git('merge-base', '--is-ancestor', head, remote); return true; } catch { return false; }
  })();
  if (pushed) return;
  if (process.env.DEPLOY_ALLOW_UNPUSHED === '1') {
    console.warn('⚠️  HEAD no está en origin/main. Sigo porque DEPLOY_ALLOW_UNPUSHED=1.');
    return;
  }
  console.error(
    `\n✖ HEAD (${head.slice(0, 7)}) no está en origin/main.\n` +
    '  Desplegar dejaría en producción código que no existe en el remoto.\n' +
    '  Haz push antes, o fuerza con DEPLOY_ALLOW_UNPUSHED=1.\n');
  process.exit(1);
}

// Avisa de lo que se queda FUERA del build, para que nadie despliegue esperando
// ver un cambio que solo existe en su disco.
function warnDirty() {
  const dirty = git('status', '--porcelain', '--', ...PUBLIC);
  if (!dirty) return;
  console.warn('⚠️  Cambios sin commitear que NO entran en el build (se construye desde HEAD):');
  for (const line of dirty.split('\n')) console.warn('     ' + line.trim());
  console.warn('');
}

let src = root;
let stamp = 'worktree';
let tmp = null;

if (fromWorktree) {
  console.warn('⚠️  Build desde el ÁRBOL DE TRABAJO: incluye cambios sin commitear. Solo para previsualizar.\n');
} else {
  const head = git('rev-parse', 'HEAD');
  if (forDeploy) assertPushed(head);
  warnDirty();
  // `git archive` da el contenido EXACTO de HEAD, sin ficheros sin seguimiento.
  tmp = await mkdtemp(join(tmpdir(), 'arete-build-'));
  execSync(`git archive --format=tar HEAD | tar -x -C "${tmp}"`, { cwd: root, stdio: 'inherit' });
  src = tmp;
  stamp = head;
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

for (const entry of PUBLIC) {
  await cp(join(src, entry), join(dist, entry), {
    recursive: true,
    // Fuera los ficheros ocultos, salvo .well-known (assetlinks.json del App Link).
    filter: (p) => { const n = p.split('/').pop(); return !n.startsWith('.') || n === '.well-known'; },
  });
}

// Sello del build: responde "¿qué hay desplegado?" sin tener que adivinarlo
// comparando ficheros contra el repo.
await writeFile(join(dist, 'build.json'),
  JSON.stringify({ commit: stamp, builtAt: new Date().toISOString() }, null, 2) + '\n');

if (tmp) await rm(tmp, { recursive: true, force: true });

console.log(`dist/ listo desde ${fromWorktree ? 'el árbol de trabajo' : stamp.slice(0, 7)} con: ${PUBLIC.join(', ')}`);
