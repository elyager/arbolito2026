import type { TreeRecord } from './types';

const configuredBase = (
  import.meta as ImportMeta & { env?: Record<string, string | undefined> }
).env?.VITE_ORNAMENTS_API_URL;

const ORNAMENTS_API_BASE = (configuredBase || '').replace(/\/+$/, '');

export type OrnamentGenerationStage = 'preparing' | 'uploading' | 'starting' | 'processing' | 'saving';

interface PreparedOrnamentImage {
  uploadDataUrl: string;
  thumbDataUrl: string;
}

export function prepareOrnamentImage(file: File): Promise<PreparedOrnamentImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const rawUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image'));
      img.onload = () => {
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const uploadCanvas = document.createElement('canvas');
        uploadCanvas.width = w;
        uploadCanvas.height = h;
        const uploadCtx = uploadCanvas.getContext('2d');
        const isTransparent = file.type === 'image/png' || file.type === 'image/webp';
        let uploadDataUrl = rawUrl;
        if (uploadCtx) {
          uploadCtx.drawImage(img, 0, 0, w, h);
          uploadDataUrl = isTransparent
            ? uploadCanvas.toDataURL('image/png')
            : uploadCanvas.toDataURL('image/jpeg', 0.9);
        }

        const thumbSize = 160;
        const minSide = Math.min(img.width, img.height);
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = thumbSize;
        thumbCanvas.height = thumbSize;
        const thumbCtx = thumbCanvas.getContext('2d');
        let thumbDataUrl = uploadDataUrl;
        if (thumbCtx) {
          thumbCtx.fillStyle = '#f3efe6';
          thumbCtx.fillRect(0, 0, thumbSize, thumbSize);
          thumbCtx.drawImage(
            img,
            (img.width - minSide) / 2,
            (img.height - minSide) / 2,
            minSide,
            minSide,
            0,
            0,
            thumbSize,
            thumbSize
          );
          thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);
        }

        resolve({ uploadDataUrl, thumbDataUrl });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export class OrnamentLimitError extends Error {
  readonly code = 'LIMIT_REACHED';

  constructor(message = 'Limit reached: 1 2D-to-3D image per user') {
    super(message);
    this.name = 'OrnamentLimitError';
  }
}

async function apiJson<T extends { error?: string }>(
  path: string,
  init: RequestInit | undefined,
  fallbackError: string
): Promise<{ res: Response; data: T | null }> {
  const res = await fetch(`${ORNAMENTS_API_BASE}${path}`, init);
  const data = (await res.json().catch(() => null)) as T | null;
  if (!res.ok) {
    throw new Error(data?.error || `${fallbackError} (${res.status})`);
  }
  return { res, data };
}

const jsonInit = (method: 'POST' | 'PUT', body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function startCustomOrnamentGeneration(
  imageDataUrl: string,
  userId?: string,
  turnstileToken?: string
): Promise<{ id: string; status: string; modelUrl?: string; cached?: boolean }> {
  const payload: Record<string, string> = { imageDataUrl };
  if (userId) payload.userId = userId;
  if (turnstileToken) payload.turnstileToken = turnstileToken;
  const res = await fetch(
    `${ORNAMENTS_API_BASE}/api/ornaments/generate`,
    jsonInit('POST', payload)
  );
  const data = (await res.json().catch(() => null)) as {
    id?: string;
    status?: string;
    modelUrl?: string;
    cached?: boolean;
    error?: string;
    code?: string;
  } | null;

  if (res.status === 429 || data?.code === 'LIMIT_REACHED') {
    throw new OrnamentLimitError(
      data?.error || 'Limit reached: each user can only convert 1 2D image to 3D.'
    );
  }
  if (!res.ok || !data?.id) {
    throw new Error(data?.error || `Generation request failed (${res.status})`);
  }
  return { id: data.id, status: data.status || 'starting', modelUrl: data.modelUrl, cached: data.cached };
}

export async function checkCustomOrnamentStatus(predictionId: string): Promise<{
  id: string;
  status: string;
  modelUrl?: string;
  error?: string;
}> {
  const { data } = await apiJson<{ id?: string; status?: string; modelUrl?: string; error?: string }>(
    `/api/ornaments/status/${encodeURIComponent(predictionId)}`,
    undefined,
    'Status check failed'
  );
  if (!data) throw new Error('Status check failed');
  return {
    id: data.id || predictionId,
    status: data.status || 'processing',
    modelUrl: data.modelUrl,
    error: data.error,
  };
}

export interface SketchfabModelItem {
  uid: string;
  name: string;
  author: string;
  thumbUrl: string;
  viewerUrl: string;
  license: string;
  likeCount: number;
  faceCount: number;
  glbSize: number | null;
}

export async function searchSketchfabModels(
  query: string,
  cursor?: string | null,
  options?: { charactersOnly?: boolean }
): Promise<{ results: SketchfabModelItem[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ q: query.trim() });
  if (cursor) params.set('cursor', cursor);
  if (options?.charactersOnly) params.set('charactersOnly', '1');
  const { data } = await apiJson<{
    results?: SketchfabModelItem[];
    nextCursor?: string | null;
    error?: string;
  }>(`/api/ornaments/sketchfab/search?${params.toString()}`, undefined, 'Sketchfab search failed');
  return {
    results: Array.isArray(data?.results) ? data.results : [],
    nextCursor: data?.nextCursor ?? null,
  };
}

export async function importSketchfabModel(uid: string): Promise<{
  id: string;
  modelUrl: string;
  size?: number;
  cached?: boolean;
}> {
  const { data } = await apiJson<{
    id?: string;
    modelUrl?: string;
    size?: number;
    cached?: boolean;
    error?: string;
  }>('/api/ornaments/sketchfab/import', jsonInit('POST', { uid }), 'Sketchfab import failed');
  if (!data?.modelUrl || !data?.id) throw new Error('Sketchfab import failed');
  return { id: data.id, modelUrl: data.modelUrl, size: data.size, cached: data.cached };
}

export async function fetchRemoteTree(code: string): Promise<TreeRecord | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;
  const res = await fetch(`${ORNAMENTS_API_BASE}/api/trees/${encodeURIComponent(normalized)}`, {
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  const data = (await res.json().catch(() => null)) as { tree?: TreeRecord; error?: string } | null;
  if (!res.ok || !data?.tree) throw new Error(data?.error || `Failed to load tree (${res.status})`);
  return data.tree;
}

export async function saveRemoteTree(tree: TreeRecord): Promise<void> {
  const normalized = tree.code.trim().toUpperCase();
  if (!normalized) return;
  await apiJson<{ error?: string }>(
    `/api/trees/${encodeURIComponent(normalized)}`,
    jsonInit('PUT', { tree }),
    'Failed to save tree'
  );
}
