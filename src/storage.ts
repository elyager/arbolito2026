import {
  createTreeMember,
  encryptGiftForRecipient,
  listMemberSessions,
  loadMemberSession,
  saveMemberSession,
} from './giftCrypto';
import { pickRandomGiftAppearance } from './giftStyles';
import { CustomOrnament, DEFAULT_TREE_CONFIG, GiftItem, TreeRecord } from './types';

const LEGACY_STORAGE_KEY = 'noel_trees_v1';
const STORAGE_KEY = 'noel_trees_v2';
const TREE_INDEX_KEY = 'noel_tree_index_v1';
const HIDDEN_TREES_KEY = 'noel_hidden_trees_v1';
const PHOTO_CREDITS_KEY = 'noel_photo_credits_v1';
const USER_ID_KEY = 'noel_user_id_v1';
const ORNAMENT_2D_TO_3D_USED_KEY = 'noel_2d_to_3d_used_v1';

export const MAX_2D_TO_3D_PER_USER = 1;

export type SavedTreeRole = 'created' | 'invited';

export interface SavedTreeSummary {
  code: string;
  name: string;
  role: SavedTreeRole;
  lastVisitedAt: number;
  giftCount: number;
  memberCount: number;
  photoCount: number;
  memberName?: string;
}

const IGNORED_TREE_CODES = new Set(['NOEL-HOME', 'NOEL-TEST']);

/**
 * Removes legacy browser-only tree codes (v1) and old seeded ornament flags
 * so only tracked, cloud-backed trees remain.
 */
export function cleanupLegacyLocalTrees(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('noel_seeded_')) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

const readMap = () => readJson<Record<string, TreeRecord>>(STORAGE_KEY, {});
const writeMap = (map: Record<string, TreeRecord>) => writeJson(STORAGE_KEY, map);

export function generateTreeCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `NOEL-${suffix}`;
}

export function generateDemoGifts(count: number): GiftItem[] {
  const names = [
    'Camila', 'Mateo', 'Valeria', 'Diego', 'Elena', 'Sofía', 'Lucas', 'Martina',
    'Andrés', 'Lucía', 'Gabriel', 'Renata', 'Sebastián', 'Paula', 'Nicolás', 'Clara',
  ];

  const items: GiftItem[] = [];
  for (let i = 0; i < count; i++) {
    const { wrap, ribbon, shape } = pickRandomGiftAppearance();
    items.push({
      id: `gift-demo-${i + 1}`,
      from: names[i % names.length],
      to: names[(i + 5) % names.length],
      message: `Regalo #${i + 1}: ¡Feliz Navidad! Que este año te traiga muchísima alegría y grandes momentos.`,
      wrap,
      ribbon,
      shape,
      createdAt: Date.now() - i * 60000,
      angle: (i * 2.39996) % (Math.PI * 2),
      radius: 1.44 + (i % 5) * 0.14,
    });
  }
  return items;
}

export function generateDemoOrnaments(count: number, modelUrl: string): CustomOrnament[] {
  const items: CustomOrnament[] = [];
  for (let i = 0; i < count; i++) {
    // Distribute densely along the cone (more ornaments on lower wider tiers, fewer near the tip)
    const frac = (i + 0.5) / Math.max(1, count);
    const heightRatio = 0.15 + Math.pow(frac, 0.72) * 0.68;
    const angle = (i * 2.39996323) % (Math.PI * 2);
    const scale = 0.78 + (i % 4) * 0.08;
    items.push({
      id: `orn-demo-${i + 1}`,
      name: `Figura #${i + 1}`,
      modelUrl,
      status: 'ready',
      thumbDataUrl: '',
      heightRatio,
      angle,
      scale,
      spin: ((i % 7) - 3) * 0.18,
      createdAt: Date.now() - i * 1000,
    });
  }
  return items;
}

export async function createTestTree(): Promise<TreeRecord> {
  const mateo = await createTreeMember('Mateo', 'MATEO-25');
  const lucia = await createTreeMember('Lucía', 'LULU-26');
  const sofia = await createTreeMember('Sofía', 'SOFI-25');
  const valeria = await createTreeMember('Valeria', 'VALE-25');
  const diego = await createTreeMember('Diego', 'DIEGO-25');

  const members = [mateo.member, lucia.member, sofia.member, valeria.member, diego.member];

  const specs: Array<{
    id: string;
    from: string;
    to: string;
    message: string;
    publicKeyJwk: JsonWebKey;
  }> = [
    {
      id: 'gift-test-1',
      from: 'Mateo',
      to: 'Lucía',
      message: '¡Feliz Navidad, Lucía! Gracias por todas las risas este año. Que el 2027 sea increíble.',
      publicKeyJwk: lucia.member.publicKeyJwk,
    },
    {
      id: 'gift-test-2',
      from: 'Sofía',
      to: 'Lucía',
      message: 'Lulu, este es tu segundo regalo — se abre automáticamente con tu misma sesión.',
      publicKeyJwk: lucia.member.publicKeyJwk,
    },
    {
      id: 'gift-test-3',
      from: 'Valeria',
      to: 'Sofía',
      message: '¡Sofi! Te quiero muchísimo, gracias por siempre estar ahí. ¡Feliz Navidad!',
      publicKeyJwk: sofia.member.publicKeyJwk,
    },
    {
      id: 'gift-test-4',
      from: 'Lucía',
      to: 'Diego',
      message: '¡Feliz Navidad, Diego! Nos debemos café y juegos de mesa en enero.',
      publicKeyJwk: diego.member.publicKeyJwk,
    },
    {
      id: 'gift-test-5',
      from: 'Diego',
      to: 'Mateo',
      message: '¡Grande Mateo! Gracias por armar el árbol de este año. ¡Feliz Navidad!',
      publicKeyJwk: mateo.member.publicKeyJwk,
    },
  ];

  const gifts: GiftItem[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const encrypted = await encryptGiftForRecipient(spec.message, spec.publicKeyJwk);
    const { wrap, ribbon, shape } = pickRandomGiftAppearance();
    gifts.push({
      id: spec.id,
      from: spec.from,
      to: spec.to,
      message: '',
      ...encrypted,
      wrap,
      ribbon,
      shape,
      createdAt: Date.now() - (specs.length - i) * 60000,
      angle: (i * 1.32 + 0.4) % (Math.PI * 2),
      radius: 1.36 + (i % 3) * 0.14,
    });
  }

  if (!loadMemberSession('NOEL-TEST')) {
    saveMemberSession('NOEL-TEST', 'Mateo', mateo.secretCode);
  }

  return {
    code: 'NOEL-TEST',
    name: 'Familia y Amigos',
    config: { ...DEFAULT_TREE_CONFIG },
    polaroids: [],
    gifts,
    members,
    customOrnaments: [],
  };
}

export function createEmptyTree(
  demoGiftCount?: number,
  demoOrnamentCount?: number,
  demoModelUrl?: string
): TreeRecord {
  return {
    code: 'NOEL-HOME',
    name: 'Santa Claus',
    config: { ...DEFAULT_TREE_CONFIG },
    polaroids: [],
    gifts: demoGiftCount && demoGiftCount > 0 ? generateDemoGifts(demoGiftCount) : [],
    customOrnaments:
      demoOrnamentCount && demoOrnamentCount > 0 && demoModelUrl
        ? generateDemoOrnaments(demoOrnamentCount, demoModelUrl)
        : [],
  };
}

export function loadPhotoCredits(code: string): number {
  const val = readJson<Record<string, number>>(PHOTO_CREDITS_KEY, {})[code.trim().toUpperCase()];
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
}

export function savePhotoCredits(code: string, credits: number): void {
  const map = readJson<Record<string, number>>(PHOTO_CREDITS_KEY, {});
  map[code.trim().toUpperCase()] = Math.max(0, Math.floor(credits));
  writeJson(PHOTO_CREDITS_KEY, map);
}

interface Ornament2dTo3dUsage {
  count: number;
  predictionIds: string[];
}

function read2dTo3dUsage(): Ornament2dTo3dUsage {
  const parsed = readJson<Partial<Ornament2dTo3dUsage>>(ORNAMENT_2D_TO_3D_USED_KEY, {});
  const count =
    typeof parsed?.count === 'number' && Number.isFinite(parsed.count) && parsed.count > 0
      ? Math.floor(parsed.count)
      : 0;
  const predictionIds = Array.isArray(parsed?.predictionIds)
    ? parsed.predictionIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  return { count: Math.max(count, predictionIds.length), predictionIds };
}

const write2dTo3dUsage = (usage: Ornament2dTo3dUsage) => writeJson(ORNAMENT_2D_TO_3D_USED_KEY, usage);

export function getOrCreateUserId(): string {
  try {
    const existing = localStorage.getItem(USER_ID_KEY)?.trim();
    if (existing && existing.length >= 8) {
      return existing;
    }
  } catch {
    // Ignore storage access errors
  }

  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  try {
    localStorage.setItem(USER_ID_KEY, generated);
  } catch {
    // Ignore storage quota errors gracefully
  }
  return generated;
}

export function get2dTo3dUsedCount(): number {
  return read2dTo3dUsage().count;
}

export function hasReached2dTo3dLimit(): boolean {
  return get2dTo3dUsedCount() >= MAX_2D_TO_3D_PER_USER;
}

export function record2dTo3dUsage(predictionId?: string): number {
  const usage = read2dTo3dUsage();
  const normalizedId = predictionId?.trim();
  if (normalizedId && usage.predictionIds.includes(normalizedId)) {
    return usage.count;
  }

  const nextIds = normalizedId ? [...usage.predictionIds, normalizedId] : usage.predictionIds;
  const nextCount = Math.max(usage.count + 1, nextIds.length);
  write2dTo3dUsage({ count: nextCount, predictionIds: nextIds });
  return nextCount;
}

export function refund2dTo3dUsage(predictionId: string): number {
  const normalizedId = predictionId.trim();
  if (!normalizedId) return get2dTo3dUsedCount();
  const usage = read2dTo3dUsage();
  if (!usage.predictionIds.includes(normalizedId)) {
    return usage.count;
  }

  const nextIds = usage.predictionIds.filter((id) => id !== normalizedId);
  const nextCount = Math.max(0, usage.count - 1);
  write2dTo3dUsage({ count: nextCount, predictionIds: nextIds });
  return nextCount;
}

export function loadTree(code: string): TreeRecord | null {
  const normalized = code.trim().toUpperCase();
  const map = readMap();
  return map[normalized] ?? null;
}

export function saveTree(record: TreeRecord): void {
  const map = readMap();
  map[record.code.toUpperCase()] = record;
  writeMap(map);
}

const readTreeIndex = () => readJson<Record<string, SavedTreeSummary>>(TREE_INDEX_KEY, {});
const writeTreeIndex = (index: Record<string, SavedTreeSummary>) => writeJson(TREE_INDEX_KEY, index);

function readHiddenTrees(): Set<string> {
  const parsed = readJson<unknown>(HIDDEN_TREES_KEY, []);
  return Array.isArray(parsed) ? new Set(parsed.map((c) => String(c).toUpperCase())) : new Set();
}

const writeHiddenTrees = (set: Set<string>) => writeJson(HIDDEN_TREES_KEY, Array.from(set));

export function upsertSavedTree(
  record: TreeRecord,
  options?: { role?: SavedTreeRole; touchTimestamp?: boolean }
): SavedTreeSummary[] {
  const code = record.code.trim().toUpperCase();
  if (!code || IGNORED_TREE_CODES.has(code)) {
    return listSavedTrees();
  }

  const hidden = readHiddenTrees();
  if (hidden.delete(code)) {
    writeHiddenTrees(hidden);
  }

  const index = readTreeIndex();
  const existing = index[code];
  const nextRole: SavedTreeRole =
    options?.role === 'created'
      ? 'created'
      : existing?.role ?? options?.role ?? 'invited';

  index[code] = {
    code,
    name: record.name.trim() || code,
    role: nextRole,
    lastVisitedAt:
      options?.touchTimestamp === false && existing?.lastVisitedAt
        ? existing.lastVisitedAt
        : Date.now(),
    giftCount: record.gifts?.length ?? 0,
    memberCount: record.members?.length ?? 0,
    photoCount: record.polaroids?.length ?? 0,
  };

  writeTreeIndex(index);
  return listSavedTrees();
}

export function removeSavedTree(code: string): SavedTreeSummary[] {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return listSavedTrees();

  const index = readTreeIndex();
  if (normalized in index) {
    delete index[normalized];
    writeTreeIndex(index);
  }

  const map = readMap();
  if (normalized in map) {
    delete map[normalized];
    writeMap(map);
  }

  const hidden = readHiddenTrees();
  hidden.add(normalized);
  writeHiddenTrees(hidden);

  return listSavedTrees();
}

export function listSavedTrees(): SavedTreeSummary[] {
  const index = readTreeIndex();
  const cachedTrees = readMap();
  const sessions = listMemberSessions();
  const hidden = readHiddenTrees();
  const merged = new Map<string, SavedTreeSummary>();

  for (const [rawCode, entry] of Object.entries(index)) {
    const code = rawCode.trim().toUpperCase();
    if (!code || IGNORED_TREE_CODES.has(code) || hidden.has(code)) continue;
    merged.set(code, {
      ...entry,
      code,
      memberName: sessions[code]?.name,
    });
  }

  for (const [rawCode, record] of Object.entries(cachedTrees)) {
    const code = rawCode.trim().toUpperCase();
    if (!code || IGNORED_TREE_CODES.has(code) || hidden.has(code) || merged.has(code)) continue;
    merged.set(code, {
      code,
      name: record.name?.trim() || code,
      role: 'invited',
      lastVisitedAt: 0,
      giftCount: record.gifts?.length ?? 0,
      memberCount: record.members?.length ?? 0,
      photoCount: record.polaroids?.length ?? 0,
      memberName: sessions[code]?.name,
    });
  }

  for (const [rawCode, session] of Object.entries(sessions)) {
    const code = rawCode.trim().toUpperCase();
    if (!code || IGNORED_TREE_CODES.has(code) || hidden.has(code) || merged.has(code)) continue;
    merged.set(code, {
      code,
      name: code,
      role: 'invited',
      lastVisitedAt: 0,
      giftCount: 0,
      memberCount: 0,
      photoCount: 0,
      memberName: session.name,
    });
  }

  return Array.from(merged.values()).sort((a, b) => {
    if (b.lastVisitedAt !== a.lastVisitedAt) return b.lastVisitedAt - a.lastVisitedAt;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Produces both:
 * - `thumbDataUrl`: crisp 640×640 square JPEG for the 3D Polaroid frame texture
 * - `fullDataUrl`: full-resolution original-aspect-ratio JPEG (up to 1920px) for lightbox zoom viewing
 */
export function processImageFile(file: File): Promise<{ dataUrl: string; fullDataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const rawUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        // 1. Square-cropped 640px texture for the 3D Polaroid ornament
        const maxSide = 640;
        const size = Math.min(img.width, img.height);
        const sx = (img.width - size) / 2;
        const sy = (img.height - size) / 2;
        const target = Math.min(size, maxSide);

        const sqCanvas = document.createElement('canvas');
        sqCanvas.width = target;
        sqCanvas.height = target;
        const sqCtx = sqCanvas.getContext('2d');
        const dataUrl = sqCtx
          ? (sqCtx.drawImage(img, sx, sy, size, size, 0, 0, target, target), sqCanvas.toDataURL('image/jpeg', 0.9))
          : rawUrl;

        // 2. Full-resolution original-aspect-ratio image (capped gently at 1920px so storage stays fast)
        const maxFull = 1920;
        const scale = Math.min(1, maxFull / Math.max(img.width, img.height));
        const fw = Math.round(img.width * scale);
        const fh = Math.round(img.height * scale);
        const fullCanvas = document.createElement('canvas');
        fullCanvas.width = fw;
        fullCanvas.height = fh;
        const fullCtx = fullCanvas.getContext('2d');
        const fullDataUrl = fullCtx
          ? (fullCtx.drawImage(img, 0, 0, fw, fh), fullCanvas.toDataURL('image/jpeg', 0.94))
          : rawUrl;

        resolve({ dataUrl, fullDataUrl });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function getDaysUntilChristmas(): number {
  const now = new Date();
  const year = now.getFullYear();
  const christmas = new Date(year, 11, 25, 0, 0, 0);
  const diff = christmas.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}
