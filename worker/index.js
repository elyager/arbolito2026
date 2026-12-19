const MODEL_SLUG = 'tencent/hunyuan-3d-3.1';
const ORNAMENT_FACE_COUNT = 40000;
const REPLICATE_API = 'https://api.replicate.com/v1';
const SKETCHFAB_API = 'https://api.sketchfab.com/v3';
const MAX_IMAGE_DATA_LENGTH = 8 * 1024 * 1024;
const MAX_SKETCHFAB_GLB_BYTES = 35 * 1024 * 1024;
const MAX_TREE_JSON_BYTES = 12 * 1024 * 1024;
const MAX_2D_TO_3D_PER_IP = 6;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const SKETCHFAB_UID_PATTERN = /^[a-fA-F0-9]{16,64}$/;
const TREE_CODE_PATTERN = /^[A-Z0-9-]{4,24}$/;

const SKETCHFAB_EXCLUDE_RE =
  /\b(busts?|head\s*only|head\s*sculpt|headsculpt|masks?|helmets?|logos?|plaques?|keychains?|wall\s*art|stl|clay|untextured|base\s*mesh|wireframe)\b/i;

function isExcludedSketchfabTitle(name, query) {
  if (typeof name !== 'string' || !name) return false;
  const match = name.match(SKETCHFAB_EXCLUDE_RE);
  return Boolean(match && !new RegExp(`\\b${match[1].replace(/\s+/g, '\\s*')}\\b`, 'i').test(query));
}

function getAllowedOrigins(env) {
  return (env?.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function isOriginAllowed(request, env) {
  const allowed = getAllowedOrigins(env);
  if (allowed.length === 0) return true;
  const reqOrigin = (request.headers.get('Origin') || '').trim();
  return Boolean(reqOrigin && allowed.includes(reqOrigin));
}

function getCorsHeaders(request, env) {
  const allowed = getAllowedOrigins(env);
  const reqOrigin = (request.headers.get('Origin') || '').trim();
  const allowOrigin =
    allowed.length === 0 ? '*' : allowed.includes(reqOrigin) ? reqOrigin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...(allowed.length > 0 ? { Vary: 'Origin' } : {}),
  };
}

function makeResponder(request, env) {
  const cors = getCorsHeaders(request, env);
  return {
    cors,
    json: (data, status = 200, extra = {}) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...cors, ...extra },
      }),
  };
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function decodeBase64UrlJson(str) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(str)));
}

async function verifyAccessJwt(request, env) {
  const teamDomain = (env.CF_ACCESS_TEAM_DOMAIN || '').replace(/\/+$/, '');
  const expectedAud = env.CF_ACCESS_AUD || '';
  if (!teamDomain || !expectedAud) return { ok: false, status: 500, error: 'Cloudflare Access is not configured' };

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { ok: false, status: 401, error: 'Unauthorized' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, status: 401, error: 'Invalid Access token' };

  let header;
  let payload;
  try {
    header = decodeBase64UrlJson(parts[0]);
    payload = decodeBase64UrlJson(parts[1]);
  } catch {
    return { ok: false, status: 401, error: 'Malformed Access token' };
  }

  const now = Math.floor(Date.now() / 1000);
  const audList = Array.isArray(payload?.aud) ? payload.aud : [payload?.aud];
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') return { ok: false, status: 401, error: 'Unsupported Access token algorithm' };
  if (payload?.iss !== teamDomain) return { ok: false, status: 401, error: 'Invalid Access token issuer' };
  if (!audList.includes(expectedAud)) return { ok: false, status: 401, error: 'Invalid Access token audience' };
  if (typeof payload?.exp !== 'number' || payload.exp <= now) return { ok: false, status: 401, error: 'Expired Access token' };
  if (typeof payload?.nbf === 'number' && payload.nbf > now + 60) return { ok: false, status: 401, error: 'Access token not yet valid' };

  const certsRes = await fetch(`${teamDomain}/cdn-cgi/access/certs`, {
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!certsRes.ok) return { ok: false, status: 502, error: 'Failed to load Access signing keys' };
  const certs = await certsRes.json().catch(() => null);
  const jwk = Array.isArray(certs?.keys) ? certs.keys.find((k) => k.kid === header.kid) : null;
  if (!jwk) return { ok: false, status: 401, error: 'Unknown Access signing key' };

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  return valid ? { ok: true, email: payload?.email || null } : { ok: false, status: 401, error: 'Invalid Access token signature' };
}

async function verifyReplicateWebhook(request, rawBody, secret) {
  if (!secret) return false;
  const id = request.headers.get('webhook-id');
  const ts = request.headers.get('webhook-timestamp');
  const sigHeader = request.headers.get('webhook-signature');
  if (!id || !ts || !sigHeader) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(age) || age > 300) return false;

  const secretBase64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const keyBytes = Uint8Array.from(atob(secretBase64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${rawBody}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return sigHeader.split(' ').some((entry) => entry.split(',')[1] === expected);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function isTrustedReplicateUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    return h === 'replicate.delivery' || h.endsWith('.replicate.delivery') || h === 'api.replicate.com';
  } catch {
    return false;
  }
}

function isSafePublicHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\]|\[fc|\[fd|\[fe80)/i.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractModelUrl(output) {
  let candidate = null;
  if (typeof output === 'string' && output.startsWith('https://')) candidate = output;
  else if (Array.isArray(output)) {
    candidate =
      output.find((u) => typeof u === 'string' && u.endsWith('.glb')) ||
      output.find((u) => typeof u === 'string' && u.startsWith('https://')) ||
      null;
  } else if (output && typeof output === 'object') {
    candidate = [output.model_file, output.mesh, output.glb].find((u) => typeof u === 'string') || null;
  }
  return candidate && isTrustedReplicateUrl(candidate) ? candidate : null;
}

async function linkHashIfPending(env, id) {
  const pendingKey = `ornaments/pending-hash/${id}.txt`;
  const pendingObj = await env.ORNAMENTS_BUCKET.get(pendingKey);
  if (!pendingObj) return;
  const hash = (await pendingObj.text()).trim();
  if (hash) {
    await env.ORNAMENTS_BUCKET.put(
      `ornaments/by-hash/${hash}.json`,
      JSON.stringify({ id, model: MODEL_SLUG, createdAt: Date.now() }),
      { httpMetadata: { contentType: 'application/json' } }
    );
  }
  await env.ORNAMENTS_BUCKET.delete(pendingKey);
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP')?.trim() ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

async function resolveIpLimitKey(ip) {
  return `ornaments/limits/ip/${await sha256Hex(`ip:${ip}`)}.json`;
}

function getMaxPerIp(env) {
  const parsed = Number(env?.MAX_2D_TO_3D_PER_IP);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : MAX_2D_TO_3D_PER_IP;
}

async function readIpLimitCount(env, limitKey) {
  const obj = await env.ORNAMENTS_BUCKET.get(limitKey);
  if (!obj) return 0;
  const data = await obj.json().catch(() => null);
  return typeof data?.count === 'number' && data.count >= 0 ? data.count : 1;
}

async function writeIpLimitCount(env, limitKey, count, predictionId = null) {
  const nextCount = Math.max(0, count);
  if (nextCount === 0) {
    await env.ORNAMENTS_BUCKET.delete(limitKey);
    return;
  }
  await env.ORNAMENTS_BUCKET.put(
    limitKey,
    JSON.stringify({
      count: nextCount,
      ...(predictionId ? { lastPredictionId: predictionId } : {}),
      updatedAt: Date.now(),
    }),
    { httpMetadata: { contentType: 'application/json' } }
  );
}

async function decrementIpLimitCount(env, limitKey) {
  const current = await readIpLimitCount(env, limitKey);
  await writeIpLimitCount(env, limitKey, current - 1);
}

async function verifyTurnstileToken(token, ip, secret) {
  if (!secret) return { ok: true };
  if (typeof token !== 'string' || !token.trim()) {
    return { ok: false, error: 'Human verification is required.' };
  }
  const form = new URLSearchParams({
    secret,
    response: token.trim(),
  });
  if (ip && ip !== 'unknown') form.set('remoteip', ip);

  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return { ok: false, error: 'Human verification failed. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not verify human check. Please try again.' };
  }
}

async function finalizePendingLimit(env, predictionId, succeeded) {
  const pendingLimitKey = `ornaments/pending-limit/${predictionId}.txt`;
  const pendingObj = await env.ORNAMENTS_BUCKET.get(pendingLimitKey);
  if (!pendingObj) return;
  const limitKey = (await pendingObj.text()).trim();
  if (!succeeded && limitKey) await decrementIpLimitCount(env, limitKey);
  await env.ORNAMENTS_BUCKET.delete(pendingLimitKey);
}

async function storeGlbInR2(env, objectKey, remoteUrl, customMetadata, sourceLabel) {
  const glbRes = await fetch(remoteUrl);
  if (!glbRes.ok || !glbRes.body) {
    throw new Error(`Failed to download GLB from ${sourceLabel} (${glbRes.status})`);
  }
  const contentLength = glbRes.headers.get('content-length');
  const bodyToStore = contentLength ? glbRes.body : await glbRes.arrayBuffer();
  const putRes = await env.ORNAMENTS_BUCKET.put(objectKey, bodyToStore, {
    httpMetadata: {
      contentType: 'model/gltf-binary',
      cacheControl: 'public, max-age=31536000, immutable',
    },
    customMetadata,
  });
  return {
    size: putRes?.size ?? (contentLength ? Number(contentLength) : undefined),
    cached: false,
  };
}

async function saveReplicateGlbToR2(env, id, remoteModelUrl) {
  const objectKey = `ornaments/${id}.glb`;
  const existing = await env.ORNAMENTS_BUCKET.head(objectKey);
  if (existing) {
    await linkHashIfPending(env, id);
    return { size: existing.size, cached: true };
  }
  const saved = await storeGlbInR2(
    env,
    objectKey,
    remoteModelUrl,
    { predictionId: id, model: MODEL_SLUG },
    'Replicate'
  );
  await linkHashIfPending(env, id);
  return saved;
}

async function parseJson(request) {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false, data: null };
  }
}

export default {
  async fetch(request, env) {
    const { cors, json } = makeResponder(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    const { pathname, origin } = url;

    if (request.method === 'GET' && pathname === '/health') {
      return json({ ok: true });
    }

    // 0.1 List all created trees (protected by Cloudflare Access)
    if (request.method === 'GET' && pathname === '/api/trees') {
      const auth = await verifyAccessJwt(request, env);
      if (!auth.ok) return json({ error: auth.error }, auth.status, { 'Cache-Control': 'no-store' });

      const listed = await env.ORNAMENTS_BUCKET.list({
        prefix: 'trees/',
        include: ['customMetadata'],
        limit: 500,
      });
      const trees = (listed.objects || [])
        .filter((obj) => obj.key.endsWith('.json'))
        .map((obj) => {
          const code = obj.key.slice('trees/'.length, -'.json'.length);
          return {
            code,
            name: obj.customMetadata?.name || code,
            updatedAt: obj.uploaded ? obj.uploaded.toISOString() : null,
            size: obj.size,
          };
        })
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

      return json({ trees, count: trees.length }, 200, { 'Cache-Control': 'no-store' });
    }

    // 0.2 Get or save a tree by code
    const treeMatch = pathname.match(/^\/api\/trees\/([^/]+)$/);
    if (treeMatch) {
      const code = decodeURIComponent(treeMatch[1]).trim().toUpperCase();
      if (!TREE_CODE_PATTERN.test(code)) return json({ error: 'Invalid tree code' }, 400);
      const treeKey = `trees/${code}.json`;

      if (request.method === 'GET') {
        const obj = await env.ORNAMENTS_BUCKET.get(treeKey);
        if (!obj) return json({ error: 'Tree not found' }, 404);
        const tree = await obj.json().catch(() => null);
        return tree
          ? json({ tree }, 200, { 'Cache-Control': 'no-store' })
          : json({ error: 'Corrupted tree record' }, 500);
      }

      if (request.method === 'PUT') {
        const rawText = await request.text();
        if (rawText.length > MAX_TREE_JSON_BYTES) return json({ error: 'Tree data is too large' }, 413);
        let body;
        try {
          body = JSON.parse(rawText);
        } catch {
          return json({ error: 'Invalid JSON body' }, 400);
        }
        const record = body?.tree ?? body;
        if (!record || typeof record !== 'object' || typeof record.name !== 'string' || !record.config) {
          return json({ error: 'Invalid tree payload' }, 400);
        }
        const sanitized = {
          code,
          name: record.name.trim().slice(0, 48) || code,
          config: record.config,
          polaroids: Array.isArray(record.polaroids) ? record.polaroids : [],
          gifts: Array.isArray(record.gifts) ? record.gifts : [],
          members: Array.isArray(record.members) ? record.members : [],
          customOrnaments: Array.isArray(record.customOrnaments) ? record.customOrnaments : [],
          updatedAt: Date.now(),
        };
        await env.ORNAMENTS_BUCKET.put(treeKey, JSON.stringify(sanitized), {
          httpMetadata: { contentType: 'application/json', cacheControl: 'no-store' },
          customMetadata: { code, name: sanitized.name },
        });
        return json({ ok: true, code, updatedAt: sanitized.updatedAt });
      }
    }

    // 0a. Search downloadable GLB models on Sketchfab
    if (request.method === 'GET' && pathname === '/api/ornaments/sketchfab/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ results: [], nextCursor: null });

      const cursor = (url.searchParams.get('cursor') || '').trim();
      const charactersOnly = ['1', 'true'].includes(url.searchParams.get('charactersOnly') || '');
      const sfParams = new URLSearchParams({ type: 'models', downloadable: 'true', count: '24', q });
      if (charactersOnly) sfParams.set('categories', 'characters-creatures');
      if (cursor) sfParams.set('cursor', cursor);

      const sfHeaders = { Accept: 'application/json' };
      if (env.SKETCHFAB_API_TOKEN) sfHeaders.Authorization = `Token ${env.SKETCHFAB_API_TOKEN}`;

      const sfRes = await fetch(`${SKETCHFAB_API}/search?${sfParams.toString()}`, { headers: sfHeaders });
      const sfData = await sfRes.json().catch(() => null);
      if (!sfRes.ok || !sfData) {
        return json({ error: sfData?.detail || `Sketchfab search failed (${sfRes.status})` }, sfRes.status || 502);
      }

      const results = (Array.isArray(sfData.results) ? sfData.results : []).flatMap((item) => {
        const glbInfo = item?.archives?.glb;
        if (
          !item?.uid ||
          !item?.isDownloadable ||
          isExcludedSketchfabTitle(item.name, q) ||
          !glbInfo ||
          typeof glbInfo.textureCount !== 'number' ||
          glbInfo.textureCount < 1 ||
          (typeof glbInfo.size === 'number' && glbInfo.size > MAX_SKETCHFAB_GLB_BYTES)
        ) {
          return [];
        }
        const sortedImgs = (Array.isArray(item?.thumbnails?.images) ? [...item.thumbnails.images] : []).sort(
          (a, b) => (a.width || 0) - (b.width || 0)
        );
        const thumb =
          sortedImgs.find((img) => (img.width || 0) >= 200 && (img.width || 0) <= 640) ||
          sortedImgs[sortedImgs.length - 1];
        return [{
          uid: item.uid,
          name: typeof item.name === 'string' ? item.name : '3D Model',
          author: item?.user?.displayName || item?.user?.username || 'Sketchfab',
          thumbUrl: thumb?.url || '',
          viewerUrl: item?.viewerUrl || `https://sketchfab.com/3d-models/${item.uid}`,
          license: item?.license?.label || 'CC',
          likeCount: typeof item.likeCount === 'number' ? item.likeCount : 0,
          faceCount: typeof item.faceCount === 'number' ? item.faceCount : 0,
          glbSize: typeof glbInfo.size === 'number' ? glbInfo.size : null,
        }];
      });

      return json({ results, nextCursor: sfData?.cursors?.next || null });
    }

    // 0b. Import a Sketchfab downloadable GLB into R2 (cached by uid)
    if (request.method === 'POST' && pathname === '/api/ornaments/sketchfab/import') {
      const parsed = await parseJson(request);
      if (!parsed.ok) return json({ error: 'Invalid JSON body' }, 400);

      const uid = typeof parsed.data?.uid === 'string' ? parsed.data.uid.trim() : '';
      if (!SKETCHFAB_UID_PATTERN.test(uid)) return json({ error: 'Invalid Sketchfab model uid' }, 400);

      const id = `sf-${uid}`;
      const objectKey = `ornaments/${id}.glb`;
      const modelUrl = `${origin}/api/ornaments/file/${id}.glb`;
      const existing = await env.ORNAMENTS_BUCKET.head(objectKey);
      if (existing) return json({ id, modelUrl, size: existing.size, cached: true });

      if (!env.SKETCHFAB_API_TOKEN) return json({ error: 'SKETCHFAB_API_TOKEN secret is not configured' }, 500);

      const dlMetaRes = await fetch(`${SKETCHFAB_API}/models/${uid}/download`, {
        headers: { Authorization: `Token ${env.SKETCHFAB_API_TOKEN}`, Accept: 'application/json' },
      });
      const dlMeta = await dlMetaRes.json().catch(() => null);
      if (!dlMetaRes.ok || !dlMeta) {
        return json({ error: dlMeta?.detail || `Sketchfab download request failed (${dlMetaRes.status})` }, dlMetaRes.status || 502);
      }
      const glbUrl = dlMeta?.glb?.url;
      const glbSize = dlMeta?.glb?.size;
      if (!glbUrl || !isSafePublicHttpsUrl(glbUrl)) {
        return json({ error: 'This Sketchfab model does not provide a direct GLB archive' }, 422);
      }
      if (typeof glbSize === 'number' && glbSize > MAX_SKETCHFAB_GLB_BYTES) {
        return json({ error: 'Model file is too large (max 35MB)' }, 413);
      }

      try {
        const saved = await storeGlbInR2(env, objectKey, glbUrl, { source: 'sketchfab', sketchfabUid: uid }, 'Sketchfab');
        return json({ id, modelUrl, size: saved.size ?? glbSize, cached: false });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Failed to fetch GLB from Sketchfab' }, 502);
      }
    }

    // 1. Start 2D -> 3D prediction on Replicate
    if (request.method === 'POST' && pathname === '/api/ornaments/generate') {
      if (!isOriginAllowed(request, env)) {
        return json({ error: 'Origin not allowed', code: 'ORIGIN_NOT_ALLOWED' }, 403);
      }
      if (!env.REPLICATE_ARBOLITO) return json({ error: 'REPLICATE_ARBOLITO secret is not configured' }, 500);

      const parsed = await parseJson(request);
      if (!parsed.ok) return json({ error: 'Invalid JSON body' }, 400);
      const body = parsed.data;

      const image = body?.imageDataUrl || body?.image;
      const validImage =
        typeof image === 'string' &&
        (image.startsWith('data:image/') || isSafePublicHttpsUrl(image));
      if (!validImage) return json({ error: 'Expected imageDataUrl (data:image/...) or public https URL' }, 400);
      if (image.length > MAX_IMAGE_DATA_LENGTH) return json({ error: 'Image is too large (max ~6MB)' }, 413);

      const clientIp = getClientIp(request);
      if (env.GENERATE_RATE_LIMITER?.limit) {
        const { success } = await env.GENERATE_RATE_LIMITER.limit({ key: `gen:${clientIp}` });
        if (!success) {
          return json(
            { error: 'Too many requests. Please wait a minute and try again.', code: 'RATE_LIMITED' },
            429
          );
        }
      }

      const turnstile = await verifyTurnstileToken(body?.turnstileToken, clientIp, env.TURNSTILE_SECRET_KEY);
      if (!turnstile.ok) {
        return json({ error: turnstile.error, code: 'TURNSTILE_FAILED' }, 403);
      }

      const maxPerIp = getMaxPerIp(env);
      const limitKey = await resolveIpLimitKey(clientIp);
      const currentCount = await readIpLimitCount(env, limitKey);
      if (currentCount >= maxPerIp) {
        return json(
          {
            error: `Limit reached: maximum ${maxPerIp} 2D-to-3D conversions per IP.`,
            code: 'LIMIT_REACHED',
            limit: maxPerIp,
          },
          429
        );
      }

      const imageHash = await sha256Hex(`${MODEL_SLUG}:no-pbr:faces-${ORNAMENT_FACE_COUNT}:${image}`);
      const cachedMetaObj = await env.ORNAMENTS_BUCKET.get(`ornaments/by-hash/${imageHash}.json`);
      const cachedMeta = cachedMetaObj ? await cachedMetaObj.json().catch(() => null) : null;
      const existingGlb = cachedMeta?.id
        ? await env.ORNAMENTS_BUCKET.head(`ornaments/${cachedMeta.id}.glb`)
        : null;
      if (existingGlb) {
        await writeIpLimitCount(env, limitKey, currentCount + 1, cachedMeta.id);
        return json({
          id: cachedMeta.id,
          status: 'succeeded',
          model: MODEL_SLUG,
          modelUrl: `${origin}/api/ornaments/file/${cachedMeta.id}.glb`,
          size: existingGlb.size,
          cached: true,
        });
      }

      // Pre-reserve the IP slot before calling Replicate to narrow concurrent request races
      await writeIpLimitCount(env, limitKey, currentCount + 1);

      const replicateRes = await fetch(`${REPLICATE_API}/models/${MODEL_SLUG}/predictions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.REPLICATE_ARBOLITO}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhook: `${origin}/api/ornaments/webhook`,
          webhook_events_filter: ['completed'],
          input: { image, generate_type: 'Normal', enable_pbr: false, face_count: ORNAMENT_FACE_COUNT },
        }),
      });
      const prediction = await replicateRes.json().catch(() => null);
      if (!replicateRes.ok || !prediction?.id) {
        await decrementIpLimitCount(env, limitKey);
        return json({ error: prediction?.detail || prediction?.error || 'Replicate prediction failed' }, replicateRes.status || 502);
      }

      await writeIpLimitCount(env, limitKey, currentCount + 1, prediction.id);
      await env.ORNAMENTS_BUCKET.put(`ornaments/pending-limit/${prediction.id}.txt`, limitKey, {
        httpMetadata: { contentType: 'text/plain' },
      });
      await env.ORNAMENTS_BUCKET.put(`ornaments/pending-hash/${prediction.id}.txt`, imageHash, {
        httpMetadata: { contentType: 'text/plain' },
      });

      return json({ id: prediction.id, status: prediction.status, model: MODEL_SLUG }, 202);
    }

    // 2. Replicate completion webhook
    if (request.method === 'POST' && pathname === '/api/ornaments/webhook') {
      const rawBody = await request.text();
      if (!(await verifyReplicateWebhook(request, rawBody, env.REPLICATE_WEBHOOK_SECRET))) {
        return json({ error: 'Invalid webhook signature' }, 401);
      }
      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return json({ error: 'Invalid webhook payload' }, 400);
      }
      const id = payload?.id;
      if (typeof id !== 'string' || !ID_PATTERN.test(id)) return json({ error: 'Invalid prediction id' }, 400);

      // Only process predictions that were initiated by this Worker
      const hasPending =
        (await env.ORNAMENTS_BUCKET.head(`ornaments/pending-hash/${id}.txt`)) ||
        (await env.ORNAMENTS_BUCKET.head(`ornaments/pending-limit/${id}.txt`));
      if (!hasPending) return json({ ok: true, id, status: 'ignored' });

      if (payload.status === 'succeeded') {
        const remoteModelUrl = extractModelUrl(payload.output);
        if (remoteModelUrl) {
          try {
            const saved = await saveReplicateGlbToR2(env, id, remoteModelUrl);
            await finalizePendingLimit(env, id, true);
            return json({ ok: true, id, saved });
          } catch (err) {
            return json({ error: err instanceof Error ? err.message : 'Failed to store GLB' }, 502);
          }
        }
      }
      if (payload.status === 'failed' || payload.status === 'canceled') {
        await finalizePendingLimit(env, id, false);
      }
      return json({ ok: true, id, status: payload?.status ?? 'ignored' });
    }

    // 3. Poll prediction status
    const statusMatch = request.method === 'GET' && pathname.match(/^\/api\/ornaments\/status\/([^/]+)$/);
    if (statusMatch) {
      const id = statusMatch[1];
      if (!ID_PATTERN.test(id)) return json({ error: 'Invalid prediction id' }, 400);

      const objectKey = `ornaments/${id}.glb`;
      const modelUrl = `${origin}/api/ornaments/file/${id}.glb`;
      const existing = await env.ORNAMENTS_BUCKET.head(objectKey);
      if (existing) {
        await linkHashIfPending(env, id);
        return json({ id, status: 'succeeded', modelUrl, size: existing.size, cached: true });
      }
      if (!env.REPLICATE_ARBOLITO) return json({ error: 'REPLICATE_ARBOLITO secret is not configured' }, 500);

      const replicateRes = await fetch(`${REPLICATE_API}/predictions/${id}`, {
        headers: { Authorization: `Bearer ${env.REPLICATE_ARBOLITO}` },
      });
      const prediction = await replicateRes.json().catch(() => null);
      if (!replicateRes.ok || !prediction) {
        return json({ error: prediction?.detail || 'Failed to fetch prediction status' }, replicateRes.status || 502);
      }

      if (prediction.status === 'succeeded') {
        const remoteModelUrl = extractModelUrl(prediction.output);
        if (!remoteModelUrl) return json({ id, status: 'failed', error: 'Model output missing GLB URL' }, 502);
        try {
          const saved = await saveReplicateGlbToR2(env, id, remoteModelUrl);
          await finalizePendingLimit(env, id, true);
          return json({ id, status: 'succeeded', modelUrl, size: saved.size, cached: saved.cached });
        } catch (err) {
          return json({ id, status: 'failed', error: err instanceof Error ? err.message : 'Failed to store GLB' }, 502);
        }
      }
      if (prediction.status === 'failed' || prediction.status === 'canceled') {
        await finalizePendingLimit(env, id, false);
        return json({ id, status: prediction.status, error: prediction.error || '3D generation failed' });
      }
      return json({ id, status: prediction.status });
    }

    // 4. Serve stored .glb from R2
    const fileMatch = request.method === 'GET' && pathname.match(/^\/api\/ornaments\/file\/([^/]+)\.glb$/);
    if (fileMatch) {
      const id = fileMatch[1];
      if (!ID_PATTERN.test(id)) return json({ error: 'Invalid file id' }, 400);
      const object = await env.ORNAMENTS_BUCKET.get(`ornaments/${id}.glb`);
      if (!object) return json({ error: 'Ornament model not found' }, 404);

      const headers = new Headers(cors);
      object.writeHttpMetadata(headers);
      headers.set('Content-Type', 'model/gltf-binary');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('ETag', object.httpEtag);
      return new Response(object.body, { status: 200, headers });
    }

    return json({ error: 'Not found' }, 404);
  },
};
