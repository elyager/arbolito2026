#!/usr/bin/env node
/**
 * Standalone 3-user end-to-end walkthrough + phase screenshot capture.
 *
 * Simulates:
 *   1. Creator (Elena) creates a tree and grabs the invite link
 *   2. Guest A (Mateo) and Guest B (Sofía) join via the invite link in isolated contexts
 *   3. Each user leaves encrypted gifts for the other two users
 *   4. Each user adds a 3D ornament to the tree
 *   5. Final synced verification (all 3 members, 6 encrypted gifts, 3 ornaments)
 *
 * By default, spins up an isolated in-memory local API server (so production R2
 * is untouched and 3D ornaments are instant valid .glb meshes) + a local Vite dev
 * server, then cleans both up on exit.
 *
 * Optional env vars:
 *   E2E_API_URL=https://...    Use an existing Worker / wrangler dev instead of the local mock API
 *   E2E_APP_URL=http://...     Use an already-running frontend instead of starting Vite
 *   E2E_OUT_DIR=./path         Override screenshot output directory
 *   E2E_HEADED=1               Run Chromium in headed mode
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const USERS = {
  creator: { name: 'Elena', ornamentQuery: 'estrella', ornamentUid: 'ornament-gold-star', ornamentTitle: 'Estrella Dorada' },
  guestA: { name: 'Mateo', ornamentQuery: 'esfera', ornamentUid: 'ornament-crimson-gem', ornamentTitle: 'Esfera Carmesí' },
  guestB: { name: 'Sofía', ornamentQuery: 'cristal', ornamentUid: 'ornament-emerald-gem', ornamentTitle: 'Cristal Esmeralda' },
};

const TREE_NAME = 'Familia García';

/**
 * Generates a valid binary glTF 2.0 (.glb) colored metallic octahedron mesh
 * so Three.js GLTFLoader renders a real 3D ornament on the tree.
 */
function buildOctahedronGlb([r, g, b]) {
  // 8 triangular faces, flat-shaded (24 vertices with per-face normals)
  const top = [0, 1, 0];
  const bot = [0, -1, 0];
  const px = [0.75, 0, 0];
  const nx = [-0.75, 0, 0];
  const pz = [0, 0, 0.75];
  const nz = [0, 0, -0.75];

  const faces = [
    [top, pz, px],
    [top, px, nz],
    [top, nz, nx],
    [top, nx, pz],
    [bot, px, pz],
    [bot, nz, px],
    [bot, nx, nz],
    [bot, pz, nx],
  ];

  const positions = [];
  const normals = [];
  for (const [a, bVert, c] of faces) {
    const ux = bVert[0] - a[0], uy = bVert[1] - a[1], uz = bVert[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nxVal = uy * vz - uz * vy;
    let nyVal = uz * vx - ux * vz;
    let nzVal = ux * vy - uy * vx;
    const len = Math.hypot(nxVal, nyVal, nzVal) || 1;
    nxVal /= len;
    nyVal /= len;
    nzVal /= len;
    for (const v of [a, bVert, c]) {
      positions.push(v[0], v[1], v[2]);
      normals.push(nxVal, nyVal, nzVal);
    }
  }

  const posArray = new Float32Array(positions);
  const normArray = new Float32Array(normals);
  const posBytes = Buffer.from(posArray.buffer);
  const normBytes = Buffer.from(normArray.buffer);
  const binRaw = Buffer.concat([posBytes, normBytes]);
  const binPad = (4 - (binRaw.length % 4)) % 4;
  const binChunk = Buffer.concat([binRaw, Buffer.alloc(binPad, 0)]);

  const gltf = {
    asset: { version: '2.0', generator: 'arbolito-e2e' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    materials: [
      {
        name: 'OrnamentMaterial',
        pbrMetallicRoughness: {
          baseColorFactor: [r, g, b, 1],
          metallicFactor: 0.65,
          roughnessFactor: 0.25,
        },
        emissiveFactor: [r * 0.15, g * 0.15, b * 0.15],
      },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1 },
            material: 0,
          },
        ],
      },
    ],
    buffers: [{ byteLength: binRaw.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.length, target: 34962 },
      { buffer: 0, byteOffset: posBytes.length, byteLength: normBytes.length, target: 34962 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 24,
        type: 'VEC3',
        min: [-0.75, -1, -0.75],
        max: [0.75, 1, 0.75],
      },
      {
        bufferView: 1,
        componentType: 5126,
        count: 24,
        type: 'VEC3',
      },
    ],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);

  const totalLength = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binChunk.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binChunk]);
}

function makeThumbDataUrl(hex, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="20" fill="#17241e"/><polygon points="80,22 128,80 80,138 32,80" fill="${hex}" stroke="#fff4d6" stroke-width="4"/><text x="80" y="152" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#fff4d6">${label}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

/**
 * Starts an in-memory local API server implementing the Worker endpoints used by the app.
 */
async function startLocalApiServer() {
  const trees = new Map();
  const glbFixtures = {
    'ornament-gold-star': buildOctahedronGlb([0.95, 0.78, 0.22]),
    'ornament-crimson-gem': buildOctahedronGlb([0.85, 0.16, 0.22]),
    'ornament-emerald-gem': buildOctahedronGlb([0.16, 0.74, 0.45]),
  };

  const catalog = [
    {
      uid: 'ornament-gold-star',
      name: 'Estrella Dorada',
      author: 'Atelier Noel',
      thumbUrl: makeThumbDataUrl('#f2c738', 'Estrella'),
      viewerUrl: 'https://sketchfab.com',
      license: 'CC-BY',
      likeCount: 120,
      faceCount: 8,
      glbSize: glbFixtures['ornament-gold-star'].length,
    },
    {
      uid: 'ornament-crimson-gem',
      name: 'Esfera Carmesí',
      author: 'Atelier Noel',
      thumbUrl: makeThumbDataUrl('#d92938', 'Esfera'),
      viewerUrl: 'https://sketchfab.com',
      license: 'CC-BY',
      likeCount: 95,
      faceCount: 8,
      glbSize: glbFixtures['ornament-crimson-gem'].length,
    },
    {
      uid: 'ornament-emerald-gem',
      name: 'Cristal Esmeralda',
      author: 'Atelier Noel',
      thumbUrl: makeThumbDataUrl('#29bd73', 'Cristal'),
      viewerUrl: 'https://sketchfab.com',
      license: 'CC-BY',
      likeCount: 84,
      faceCount: 8,
      glbSize: glbFixtures['ornament-emerald-gem'].length,
    },
  ];

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };

  let port = 0;

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    const pathname = url.pathname;
    console.log(`  [api] ${req.method} ${pathname}`);

    const sendJson = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...corsHeaders });
      res.end(JSON.stringify(data));
    };

    const readBody = async () => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      return Buffer.concat(chunks).toString('utf8');
    };

    // GET/PUT /api/trees/:code
    const treeMatch = pathname.match(/^\/api\/trees\/([A-Z0-9-]+)$/i);
    if (treeMatch) {
      const code = treeMatch[1].toUpperCase();
      if (req.method === 'GET') {
        const tree = trees.get(code);
        if (!tree) return sendJson(404, { error: 'Not found' });
        return sendJson(200, { tree });
      }
      if (req.method === 'PUT') {
        const body = JSON.parse((await readBody()) || '{}');
        if (!body.tree) return sendJson(400, { error: 'Missing tree' });
        trees.set(code, body.tree);
        return sendJson(200, { ok: true, code });
      }
    }

    // GET /api/ornaments/sketchfab/search
    if (req.method === 'GET' && pathname === '/api/ornaments/sketchfab/search') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const matched = catalog.filter((item) => item.name.toLowerCase().includes(q));
      return sendJson(200, {
        results: matched.length > 0 ? matched : catalog,
        nextCursor: null,
      });
    }

    // POST /api/ornaments/sketchfab/import
    if (req.method === 'POST' && pathname === '/api/ornaments/sketchfab/import') {
      const body = JSON.parse((await readBody()) || '{}');
      const uid = body.uid && glbFixtures[body.uid] ? body.uid : 'ornament-gold-star';
      return sendJson(200, {
        id: `sf-${uid}`,
        modelUrl: `http://127.0.0.1:${port}/api/ornaments/file/${uid}.glb`,
        size: glbFixtures[uid].length,
        cached: true,
      });
    }

    // GET /api/ornaments/file/:uid.glb
    const fileMatch = pathname.match(/^\/api\/ornaments\/file\/([a-z0-9-]+)\.glb$/i);
    if (req.method === 'GET' && fileMatch) {
      const buf = glbFixtures[fileMatch[1]] || glbFixtures['ornament-gold-star'];
      res.writeHead(200, {
        'Content-Type': 'model/gltf-binary',
        'Content-Length': buf.length,
        ...corsHeaders,
      });
      res.end(buf);
      return;
    }

    sendJson(404, { error: 'Unknown route' });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;

  return {
    url: `http://127.0.0.1:${port}`,
    getTree: (code) => trees.get(code.toUpperCase()),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * Starts a local Vite dev server wired to apiUrl and waits until it responds.
 */
async function startViteServer(apiUrl) {
  const port = 5197;
  const child = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        VITE_ORNAMENTS_API_URL: apiUrl,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return {
          url,
          close: () => {
            child.kill('SIGTERM');
          },
        };
      }
    } catch {
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  child.kill('SIGTERM');
  throw new Error(`Vite failed to start on ${url}.\n${stderr}`);
}

/**
 * Waits for the debounced PUT /api/trees/:code sync to complete (450ms debounce in App.tsx).
 */
async function waitForTreeSync(page, timeoutMs = 6000) {
  try {
    await page.waitForResponse(
      (res) => res.request().method() === 'PUT' && res.url().includes('/api/trees/') && res.ok(),
      { timeout: timeoutMs }
    );
  } catch {
    // Fallback pause if the PUT already completed before listener attached
  }
  await page.waitForTimeout(350);
}

/**
 * Waits for Three.js canvas to be visible and render a few frames.
 */
async function waitForSceneReady(page) {
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForTimeout(1200);
}

async function addGift(page, recipientName, message) {
  await page.locator('.dock__bar button.btn--spruce').click();
  await page.locator('form.modal').waitFor({ state: 'visible' });

  const chip = page.locator('.recipient-chip', { hasText: recipientName }).first();
  await chip.click();
  await page.locator('form.modal textarea.textarea').fill(message);

  const syncPromise = waitForTreeSync(page);
  await page.locator('form.modal button[type="submit"]').click();
  await page.locator('form.modal').waitFor({ state: 'hidden' });
  await syncPromise;
}

async function addOrnament(page, query, ornamentTitle) {
  // 3rd button in .dock__bar is 3D Ornaments
  await page.locator('.dock__bar button').nth(2).click();
  await page.locator('aside.panel').waitFor({ state: 'visible' });

  await page.locator('.sf-search-input').fill(query);
  await page.locator('.sf-search-btn').click();

  const card = page.locator('.sf-card', { hasText: ornamentTitle }).first();
  await card.waitFor({ state: 'visible', timeout: 10_000 });

  const syncPromise = waitForTreeSync(page);
  const glbPromise = page
    .waitForResponse((res) => res.url().includes('.glb') && res.ok(), { timeout: 15_000 })
    .catch(() => null);
  await card.click();
  // Importing an ornament closes the panel and focuses the camera on the new 3D ornament
  await page.locator('aside.panel').waitFor({ state: 'hidden', timeout: 15_000 });
  await Promise.all([syncPromise, glbPromise]);
  await page.waitForTimeout(900);
}

async function writeGalleryHtml(outDir, shots) {
  const cards = shots
    .map(
      (s) => `
      <figure class="card">
        <a href="./${s.file}" target="_blank">
          <img src="./${s.file}" alt="${s.title}" loading="lazy" />
        </a>
        <figcaption>
          <strong>${s.file}</strong>
          <span>${s.title}</span>
        </figcaption>
      </figure>`
    )
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Arbolito 3-User E2E Walkthrough</title>
  <style>
    body { margin: 0; padding: 28px; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #101614; color: #f4efe6; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    p { margin: 0 0 24px; color: #b7c2bc; font-size: 14px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 20px; }
    .card { margin: 0; background: #19221f; border: 1px solid #2b3833; border-radius: 14px; overflow: hidden; }
    .card img { display: block; width: 100%; height: auto; }
    .card figcaption { padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
    .card figcaption span { color: #b7c2bc; }
  </style>
</head>
<body>
  <h1>Arbolito 3-User E2E Walkthrough</h1>
  <p>Captured ${shots.length} phases across Creator (${USERS.creator.name}), Guest A (${USERS.guestA.name}), and Guest B (${USERS.guestB.name}).</p>
  <div class="grid">${cards}</div>
</body>
</html>`;

  await fs.writeFile(path.join(outDir, 'index.html'), html, 'utf8');
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.resolve(ROOT_DIR, process.env.E2E_OUT_DIR || path.join('e2e-screenshots', stamp));
  await fs.mkdir(outDir, { recursive: true });

  const localApi = process.env.E2E_API_URL ? null : await startLocalApiServer();
  const apiUrl = process.env.E2E_API_URL || localApi.url;
  const vite = process.env.E2E_APP_URL ? null : await startViteServer(apiUrl);
  const appUrl = (process.env.E2E_APP_URL || vite.url).replace(/\/+$/, '');

  const shots = [];
  const snap = async (page, file, title) => {
    await page.screenshot({ path: path.join(outDir, file) });
    shots.push({ file, title });
    console.log(`  📸 ${file} — ${title}`);
  };

  console.log(`API: ${apiUrl}`);
  console.log(`App: ${appUrl}`);
  console.log(`Out: ${outDir}\n`);

  const gpuArgs =
    process.platform === 'darwin'
      ? ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist']
      : ['--enable-webgl', '--ignore-gpu-blocklist'];

  const browser = await chromium.launch({
    channel: 'chromium',
    headless: process.env.E2E_HEADED !== '1',
    args: gpuArgs,
  });

  /**
   * Each user gets an isolated BrowserContext (separate localStorage & E2E crypto keys).
   * We open a page only during that user's turn and close it afterward so only one
   * Three.js WebGL canvas renders at a time.
   */
  const makeUser = async (label) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    return {
      label,
      context,
      async withPage(url, fn) {
        const page = await context.newPage();
        page.on('pageerror', (err) => console.error(`[${label} pageerror]`, err.message));
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          return await fn(page);
        } finally {
          await page.close();
        }
      },
    };
  };

  try {
    const creator = await makeUser(USERS.creator.name);
    const guestA = await makeUser(USERS.guestA.name);
    const guestB = await makeUser(USERS.guestB.name);

    // ── Phase 1: Creator opens home and creates the tree ──────────────────────
    console.log('Phase 1: Creator creates tree');
    const { inviteUrl, treeCode } = await creator.withPage(appUrl, async (page) => {
      await waitForSceneReady(page);
      await snap(page, '01-creator-home.png', `${USERS.creator.name} opens home screen`);

      await page.locator('button.btn--hero').click();
      await page.locator('form.modal input.input').fill(TREE_NAME);
      const createSync = waitForTreeSync(page);
      await page.locator('form.modal button[type="submit"]').click();
      await createSync;

      // Creator joins the tree as its first member
      await page.locator('form.modal input.input').waitFor({ state: 'visible' });
      await page.locator('form.modal input.input').fill(USERS.creator.name);
      const creatorJoinSync = waitForTreeSync(page);
      await page.locator('form.modal button[type="submit"]').click();
      await page.locator('form.modal').waitFor({ state: 'hidden' });
      await creatorJoinSync;

      const url = page.url();
      const code = new URL(url).searchParams.get('code');
      if (!code) throw new Error(`Expected ?code= in creator URL, got: ${url}`);
      console.log(`  Tree created: ${code} (${url})`);

      await waitForSceneReady(page);
      await snap(page, '02-creator-tree-created.png', `${USERS.creator.name} created "${TREE_NAME}" (${code})`);

      // Open Share modal to show invite code
      await page.locator('.dock__bar button').nth(3).click();
      await page.locator('.modal').waitFor({ state: 'visible' });
      await page.waitForTimeout(300);
      await snap(page, '03-creator-share-invite.png', `${USERS.creator.name} shares invite link for ${code}`);
      await page.locator('.modal__head .icon-btn').click();
      await page.locator('.modal').waitFor({ state: 'hidden' });

      return { inviteUrl: url, treeCode: code };
    });

    // ── Phase 2: Guest A joins via invite link ────────────────────────────────
    console.log('\nPhase 2: Guest A joins via invite link');
    await guestA.withPage(inviteUrl, async (page) => {
      await page.locator('form.modal input.input').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('form.modal input.input').fill(USERS.guestA.name);
      const joinSync = waitForTreeSync(page);
      await page.locator('form.modal button[type="submit"]').click();
      await page.locator('form.modal').waitFor({ state: 'hidden' });
      await joinSync;
      await waitForSceneReady(page);
      await snap(page, '04-guest-a-joined.png', `${USERS.guestA.name} joined ${treeCode}`);
    });

    // ── Phase 3: Guest B joins via invite link ────────────────────────────────
    console.log('\nPhase 3: Guest B joins via invite link');
    await guestB.withPage(inviteUrl, async (page) => {
      await page.locator('form.modal input.input').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('form.modal input.input').fill(USERS.guestB.name);
      const joinSync = waitForTreeSync(page);
      await page.locator('form.modal button[type="submit"]').click();
      await page.locator('form.modal').waitFor({ state: 'hidden' });
      await joinSync;
      await waitForSceneReady(page);
      await snap(page, '05-guest-b-joined.png', `${USERS.guestB.name} joined ${treeCode}`);
    });

    // ── Phase 4: Each user leaves encrypted gifts for the other two ───────────
    console.log('\nPhase 4: Each user leaves gifts for the rest');
    await creator.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await addGift(page, USERS.guestA.name, '¡Feliz Navidad Mateo! Gracias por un gran año.');
      await addGift(page, USERS.guestB.name, '¡Feliz Navidad Sofía! Que el 2027 sea increíble.');
      await page.waitForTimeout(700);
      await snap(page, '06-creator-added-gifts.png', `${USERS.creator.name} left gifts for ${USERS.guestA.name} & ${USERS.guestB.name}`);
    });

    await guestA.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await addGift(page, USERS.creator.name, '¡Gracias por armar el arbolito Elena!');
      await addGift(page, USERS.guestB.name, '¡Felices fiestas Sofía! Un abrazo enorme.');
      await page.waitForTimeout(700);
      await snap(page, '07-guest-a-added-gifts.png', `${USERS.guestA.name} left gifts for ${USERS.creator.name} & ${USERS.guestB.name}`);
    });

    await guestB.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await addGift(page, USERS.creator.name, '¡Te quiero mucho Elena, feliz Navidad!');
      await addGift(page, USERS.guestA.name, '¡A brindar en Navidad Mateo!');
      await page.waitForTimeout(700);
      await snap(page, '08-guest-b-added-gifts.png', `${USERS.guestB.name} left gifts for ${USERS.creator.name} & ${USERS.guestA.name}`);
    });

    // ── Phase 5: Each user adds a 3D ornament ─────────────────────────────────
    console.log('\nPhase 5: Each user adds a 3D ornament');
    await creator.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await addOrnament(page, USERS.creator.ornamentQuery, USERS.creator.ornamentTitle);
      await snap(page, '09-creator-added-ornament.png', `${USERS.creator.name} added "${USERS.creator.ornamentTitle}"`);
    });

    await guestA.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await addOrnament(page, USERS.guestA.ornamentQuery, USERS.guestA.ornamentTitle);
      await snap(page, '10-guest-a-added-ornament.png', `${USERS.guestA.name} added "${USERS.guestA.ornamentTitle}"`);
    });

    await guestB.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await addOrnament(page, USERS.guestB.ornamentQuery, USERS.guestB.ornamentTitle);
      await snap(page, '11-guest-b-added-ornament.png', `${USERS.guestB.name} added "${USERS.guestB.ornamentTitle}"`);
    });

    // ── Phase 6: Final synced verification ────────────────────────────────────
    console.log('\nPhase 6: Final synced tree verification');
    await creator.withPage(inviteUrl, async (page) => {
      await waitForSceneReady(page);
      await snap(page, '12-final-synced-tree.png', `Final synced tree viewed by ${USERS.creator.name} (3 members, 6 gifts, 3 ornaments)`);
    });

    // Verify final persisted tree state
    const finalTree = localApi
      ? localApi.getTree(treeCode)
      : await fetch(`${apiUrl}/api/trees/${encodeURIComponent(treeCode)}`)
          .then((r) => r.json())
          .then((d) => d.tree);

    const memberCount = finalTree?.members?.length ?? 0;
    const giftCount = finalTree?.gifts?.length ?? 0;
    const ornamentCount = finalTree?.customOrnaments?.length ?? 0;

    console.log(`\nSummary for ${treeCode}:`);
    console.log(`  Members:   ${memberCount} (${(finalTree?.members ?? []).map((m) => m.name).join(', ')})`);
    console.log(`  Gifts:     ${giftCount}`);
    console.log(`  Ornaments: ${ornamentCount} (${(finalTree?.customOrnaments ?? []).map((o) => o.name).join(', ')})`);

    if (memberCount !== 3 || giftCount !== 6 || ornamentCount !== 3) {
      throw new Error(`Unexpected final counts: members=${memberCount}, gifts=${giftCount}, ornaments=${ornamentCount}`);
    }

    await writeGalleryHtml(outDir, shots);
    console.log(`\n✅ Done! Gallery: ${path.join(outDir, 'index.html')}`);
  } finally {
    await browser.close();
    if (vite) vite.close();
    if (localApi) await localApi.close();
  }
}

main().catch((err) => {
  console.error('\n❌ E2E walkthrough failed:', err);
  process.exit(1);
});
