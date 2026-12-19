import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  },
  configurable: true,
});

import {
  get2dTo3dUsedCount,
  getOrCreateUserId,
  hasReached2dTo3dLimit,
  MAX_2D_TO_3D_PER_USER,
  record2dTo3dUsage,
  refund2dTo3dUsage,
} from '../src/storage.ts';
import worker from '../worker/index.js';

test('client 2D-to-3D limit tracks 1 per user and refunds on failed prediction', () => {
  store.clear();

  assert.equal(MAX_2D_TO_3D_PER_USER, 1);
  const id1 = getOrCreateUserId();
  const id2 = getOrCreateUserId();
  assert.equal(id1, id2);
  assert.ok(id1.length >= 8);

  assert.equal(get2dTo3dUsedCount(), 0);
  assert.equal(hasReached2dTo3dLimit(), false);

  record2dTo3dUsage('pred-abc12345');
  assert.equal(get2dTo3dUsedCount(), 1);
  assert.equal(hasReached2dTo3dLimit(), true);

  // Deduplicates same predictionId
  record2dTo3dUsage('pred-abc12345');
  assert.equal(get2dTo3dUsedCount(), 1);

  // Unknown predictionId does not refund
  refund2dTo3dUsage('pred-other999');
  assert.equal(hasReached2dTo3dLimit(), true);

  // Matching predictionId refunds the slot
  refund2dTo3dUsage('pred-abc12345');
  assert.equal(get2dTo3dUsedCount(), 0);
  assert.equal(hasReached2dTo3dLimit(), false);
});

function createMockBucket() {
  const objects = new Map<string, string>();
  return {
    async get(key: string) {
      const val = objects.get(key);
      if (val === undefined) return null;
      return {
        text: async () => val,
        json: async () => JSON.parse(val),
      };
    },
    async head(key: string) {
      const val = objects.get(key);
      return val === undefined ? null : { size: val.length };
    },
    async put(key: string, value: string) {
      objects.set(key, typeof value === 'string' ? value : String(value));
      return { size: objects.get(key)!.length };
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
}

async function signReplicateWebhook(secretBase64: string, id: string, ts: string, rawBody: string) {
  const keyBytes = Uint8Array.from(atob(secretBase64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${rawBody}`));
  const sig = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return `v1,${sig}`;
}

test('worker enforces 6 2D-to-3D images per IP regardless of userId, verifies Turnstile & Origin, and refunds on failure', async () => {
  const bucket = createMockBucket();
  const webhookSecretRaw = btoa('test-webhook-secret-bytes-1234');
  const env = {
    REPLICATE_ARBOLITO: 'test-token',
    REPLICATE_WEBHOOK_SECRET: `whsec_${webhookSecretRaw}`,
    TURNSTILE_SECRET_KEY: 'test-turnstile-secret',
    ALLOWED_ORIGINS: 'https://arbolito2026.elyager.com,https://arbolito2026.pages.dev',
    ORNAMENTS_BUCKET: bucket,
  };

  let predictionCounter = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const valid = bodyText.includes('response=valid-token');
      return new Response(JSON.stringify({ success: valid }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    predictionCounter += 1;
    return new Response(
      JSON.stringify({ id: `pred_test_${predictionCounter}_123456`, status: 'starting' }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const makeGenerateReq = ({
      ip = '203.0.113.10',
      userId = 'user-alpha-12345',
      origin = 'https://arbolito2026.elyager.com',
      turnstileToken = 'valid-token',
      imgSuffix = 'A',
    }: {
      ip?: string;
      userId?: string;
      origin?: string | null;
      turnstileToken?: string | null;
      imgSuffix?: string;
    } = {}) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': ip,
      };
      if (origin) headers.Origin = origin;
      const payload: Record<string, string> = {
        imageDataUrl: `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB${imgSuffix}`,
        userId,
      };
      if (turnstileToken !== null) payload.turnstileToken = turnstileToken;
      return new Request('https://arbolito2026.elyager.com/api/ornaments/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    };

    // Disallowed Origin is rejected
    const badOriginRes = await worker.fetch(makeGenerateReq({ origin: 'https://evil.example' }), env);
    assert.equal(badOriginRes.status, 403);
    assert.equal(((await badOriginRes.json()) as { code: string }).code, 'ORIGIN_NOT_ALLOWED');

    // Missing Origin is rejected
    const noOriginRes = await worker.fetch(makeGenerateReq({ origin: null }), env);
    assert.equal(noOriginRes.status, 403);

    // Missing or invalid Turnstile token is rejected
    const noTurnstileRes = await worker.fetch(makeGenerateReq({ turnstileToken: null }), env);
    assert.equal(noTurnstileRes.status, 403);
    assert.equal(((await noTurnstileRes.json()) as { code: string }).code, 'TURNSTILE_FAILED');

    const badTurnstileRes = await worker.fetch(makeGenerateReq({ turnstileToken: 'bad-token' }), env);
    assert.equal(badTurnstileRes.status, 403);

    // 6 requests from the same IP with 6 DIFFERENT userIds all succeed
    let firstPredId = '';
    for (let i = 1; i <= 6; i++) {
      const res = await worker.fetch(
        makeGenerateReq({ userId: `user-different-${i}-1234`, imgSuffix: String(i) }),
        env
      );
      assert.equal(res.status, 202);
      const data = (await res.json()) as { id: string };
      assert.ok(data.id);
      if (i === 1) firstPredId = data.id;
    }

    // 7th request from the same IP is rejected even with a brand new userId
    const res7 = await worker.fetch(
      makeGenerateReq({ userId: 'user-brand-new-99999', imgSuffix: '7' }),
      env
    );
    assert.equal(res7.status, 429);
    const data7 = (await res7.json()) as { code: string; limit: number };
    assert.equal(data7.code, 'LIMIT_REACHED');
    assert.equal(data7.limit, 6);

    // Different IP still succeeds
    const resOtherIp = await worker.fetch(
      makeGenerateReq({ ip: '198.51.100.42', userId: 'user-other-ip-12345', imgSuffix: '8' }),
      env
    );
    assert.equal(resOtherIp.status, 202);

    // Unsigned webhook is rejected (fail closed)
    const unsignedWebhook = await worker.fetch(
      new Request('https://arbolito2026.elyager.com/api/ornaments/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: firstPredId, status: 'failed' }),
      }),
      env
    );
    assert.equal(unsignedWebhook.status, 401);

    // Signed failed webhook refunds 1 slot for that IP (count goes 6 -> 5)
    const rawWebhookBody = JSON.stringify({ id: firstPredId, status: 'failed' });
    const whId = 'msg_test_1';
    const whTs = String(Math.floor(Date.now() / 1000));
    const whSig = await signReplicateWebhook(webhookSecretRaw, whId, whTs, rawWebhookBody);
    const signedWebhook = await worker.fetch(
      new Request('https://arbolito2026.elyager.com/api/ornaments/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'webhook-id': whId,
          'webhook-timestamp': whTs,
          'webhook-signature': whSig,
        },
        body: rawWebhookBody,
      }),
      env
    );
    assert.equal(signedWebhook.status, 200);

    // That IP can now do 1 more (back to 6), then 7th is blocked again
    const resRetry = await worker.fetch(
      makeGenerateReq({ userId: 'user-retry-12345', imgSuffix: '9' }),
      env
    );
    assert.equal(resRetry.status, 202);

    const resBlockedAgain = await worker.fetch(
      makeGenerateReq({ userId: 'user-retry-2-12345', imgSuffix: '10' }),
      env
    );
    assert.equal(resBlockedAgain.status, 429);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
