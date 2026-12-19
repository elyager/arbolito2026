import type { GiftItem, RecipientKeyBundle, TreeMember } from './types';

const MEMBER_SESSION_STORAGE_KEY = 'noel_member_session_v1';
const PERSON_SECRETS_STORAGE_KEY = 'noel_person_secrets_v1';
const LEGACY_GIFT_SECRETS_STORAGE_KEY = 'noel_gift_secrets_v1';
const PBKDF2_ITERATIONS = 100_000;

export interface MemberSession {
  name: string;
  secretCode: string;
}

/**
 * Normalizes a secret code or person name so minor differences in spacing, casing,
 * or accents (e.g. "Sofía" vs "sofia ", "K7M-4P2" vs "k7m4p2") match cleanly.
 */
export function normalizeSecretCode(code: string): string {
  return code
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[\s-]+/g, '')
    .toLowerCase();
}

export function normalizePersonName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Generates an easy-to-read personal recovery code like "K7M-4P2".
 */
export function generatePersonalSecretCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = '';
  for (let i = 0; i < 6; i++) {
    if (i === 3) out += '-';
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(secretCode: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const normalized = normalizeSecretCode(secretCode);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(normalized),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createRecipientKeyBundle(
  secretCode: string,
  hint?: string
): Promise<RecipientKeyBundle> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );

  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyPkcs8 = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);

  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const wrapKey = await deriveAesKey(secretCode, salt);
  const encryptedPrivateBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrapKey,
    privateKeyPkcs8
  );

  return {
    publicKeyJwk,
    encryptedPrivateKey: bytesToBase64(new Uint8Array(encryptedPrivateBuf)),
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    hint: hint?.trim() || undefined,
  };
}

/**
 * Registers a tree member with an auto-generated (or provided) personal secret code.
 */
export async function createTreeMember(
  name: string,
  customSecretCode?: string
): Promise<{ member: TreeMember; secretCode: string }> {
  const secretCode = (customSecretCode?.trim() || generatePersonalSecretCode()).toUpperCase();
  const bundle = await createRecipientKeyBundle(secretCode);
  return {
    secretCode,
    member: {
      name: name.trim(),
      publicKeyJwk: bundle.publicKeyJwk,
      encryptedPrivateKey: bundle.encryptedPrivateKey,
      salt: bundle.salt,
      iv: bundle.iv,
      joinedAt: Date.now(),
    },
  };
}

/**
 * Hybrid-encrypts a gift message using the recipient's RSA-OAEP public key.
 */
export async function encryptGiftForRecipient(
  message: string,
  publicKeyJwk: JsonWebKey
): Promise<{ encryptedMessage: string; secretIv: string; encryptedKey: string }> {
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    publicKeyJwk,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  const aesKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const rawAesKey = await crypto.subtle.exportKey('raw', aesKey);
  const wrappedKeyBuf = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, rawAesKey);

  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    new TextEncoder().encode(message)
  );

  return {
    encryptedMessage: bytesToBase64(new Uint8Array(cipherBuf)),
    secretIv: bytesToBase64(iv),
    encryptedKey: bytesToBase64(new Uint8Array(wrappedKeyBuf)),
  };
}

async function unwrapPrivateKey(
  bundle: Pick<RecipientKeyBundle, 'encryptedPrivateKey' | 'salt' | 'iv'>,
  secretCode: string
): Promise<CryptoKey | null> {
  try {
    const salt = base64ToBytes(bundle.salt);
    const iv = base64ToBytes(bundle.iv);
    const encryptedPrivate = base64ToBytes(bundle.encryptedPrivateKey);
    const wrapKey = await deriveAesKey(secretCode, salt);

    const pkcs8Buf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      wrapKey,
      encryptedPrivate
    );

    return await crypto.subtle.importKey(
      'pkcs8',
      pkcs8Buf,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt']
    );
  } catch {
    return null;
  }
}

export async function verifyMemberSecret(
  member: TreeMember,
  secretCode: string
): Promise<boolean> {
  const key = await unwrapPrivateKey(member, secretCode);
  return key !== null;
}

export function findTreeMember(
  members: TreeMember[] | undefined,
  personName: string
): TreeMember | null {
  const target = normalizePersonName(personName);
  if (!target || !Array.isArray(members)) return null;
  return members.find((m) => normalizePersonName(m.name) === target) ?? null;
}

export function findRecipientKeyBundle(
  gifts: GiftItem[],
  recipientName: string
): RecipientKeyBundle | null {
  const target = normalizePersonName(recipientName);
  if (!target) return null;
  for (const g of gifts) {
    if (g.recipientKeyBundle && normalizePersonName(g.to) === target) {
      return g.recipientKeyBundle;
    }
  }
  return null;
}

/**
 * Decrypts a gift using the member's keypair (or legacy gift key bundle / legacy per-gift secret).
 */
export async function decryptGiftItem(
  gift: GiftItem,
  allGifts: GiftItem[],
  secretCode: string,
  members?: TreeMember[]
): Promise<string | null> {
  // 1. Per-member / per-recipient hybrid RSA-OAEP + AES-GCM gift
  if (gift.encryptedMessage && gift.secretIv && gift.encryptedKey) {
    const bundle =
      findTreeMember(members, gift.to) ??
      gift.recipientKeyBundle ??
      findRecipientKeyBundle(allGifts, gift.to);
    if (!bundle) return null;
    const privateKey = await unwrapPrivateKey(bundle, secretCode);
    if (!privateKey) return null;
    try {
      const wrappedKey = base64ToBytes(gift.encryptedKey);
      const rawAesKey = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, wrappedKey);
      const aesKey = await crypto.subtle.importKey(
        'raw',
        rawAesKey,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(gift.secretIv) },
        aesKey,
        base64ToBytes(gift.encryptedMessage)
      );
      return new TextDecoder().decode(plainBuf);
    } catch {
      return null;
    }
  }

  // 2. Legacy per-gift PBKDF2 + AES-GCM gift
  if (gift.encryptedMessage && gift.secretSalt && gift.secretIv) {
    try {
      const salt = base64ToBytes(gift.secretSalt);
      const iv = base64ToBytes(gift.secretIv);
      const ciphertext = base64ToBytes(gift.encryptedMessage);
      const key = await deriveAesKey(secretCode, salt);
      const plainBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        ciphertext
      );
      return new TextDecoder().decode(plainBuffer);
    } catch {
      return null;
    }
  }

  return gift.message;
}

export function isGiftProtected(gift: GiftItem): boolean {
  return Boolean(
    gift.encryptedMessage &&
      gift.secretIv &&
      (gift.encryptedKey || gift.secretSalt)
  );
}

function readJsonStorage<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

export function saveMemberSession(treeCode: string, name: string, secretCode: string): void {
  const normCode = treeCode.trim().toUpperCase();
  const trimmedName = name.trim();
  const trimmedSecret = secretCode.trim();
  if (!normCode || !trimmedName || !trimmedSecret) return;
  try {
    const map = readJsonStorage<MemberSession>(MEMBER_SESSION_STORAGE_KEY);
    map[normCode] = { name: trimmedName, secretCode: trimmedSecret };
    localStorage.setItem(MEMBER_SESSION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadMemberSession(treeCode: string): MemberSession | null {
  const normCode = treeCode.trim().toUpperCase();
  if (!normCode) return null;
  const map = readJsonStorage<MemberSession>(MEMBER_SESSION_STORAGE_KEY);
  const entry = map[normCode];
  if (entry && typeof entry.name === 'string' && typeof entry.secretCode === 'string') {
    return entry;
  }
  return null;
}

export function listMemberSessions(): Record<string, MemberSession> {
  const map = readJsonStorage<MemberSession>(MEMBER_SESSION_STORAGE_KEY);
  const out: Record<string, MemberSession> = {};
  for (const [code, entry] of Object.entries(map)) {
    if (entry && typeof entry.name === 'string' && typeof entry.secretCode === 'string') {
      out[code.trim().toUpperCase()] = entry;
    }
  }
  return out;
}

export function clearMemberSession(treeCode: string): void {
  const normCode = treeCode.trim().toUpperCase();
  if (!normCode) return;
  try {
    const map = readJsonStorage<MemberSession>(MEMBER_SESSION_STORAGE_KEY);
    delete map[normCode];
    localStorage.setItem(MEMBER_SESSION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function loadLegacySecret(
  treeCode: string,
  personName: string,
  giftId?: string
): string | null {
  const normCode = treeCode.trim().toUpperCase();
  if (!normCode) return null;
  const personMap = readJsonStorage<string>(PERSON_SECRETS_STORAGE_KEY);
  const byPerson = personMap[`${normCode}:${normalizePersonName(personName)}`];
  if (byPerson) return byPerson;
  if (giftId) {
    const legacyMap = readJsonStorage<string>(LEGACY_GIFT_SECRETS_STORAGE_KEY);
    if (legacyMap[`${normCode}:${giftId}`]) return legacyMap[`${normCode}:${giftId}`];
  }
  return null;
}

/**
 * Builds a single shareable personal recovery link for a member.
 * Secret lives in the URL hash fragment so it is never sent to any server.
 */
export function buildMemberRecoveryUrl(
  treeCode: string,
  memberName: string,
  secretCode: string
): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const query = `?code=${encodeURIComponent(treeCode.trim().toUpperCase())}`;
  const hash = `#person=${encodeURIComponent(memberName.trim())}&secret=${encodeURIComponent(secretCode.trim())}`;
  return `${base}${query}${hash}`;
}

export function parseUnlockFromUrl(): {
  person: string | null;
  giftId: string | null;
  secret: string | null;
} {
  const params = new URLSearchParams(window.location.search);
  const giftId = params.get('gift')?.trim() || null;

  let person: string | null = null;
  let secret: string | null = null;
  const rawHash = window.location.hash.replace(/^#/, '');
  if (rawHash) {
    const hashParams = new URLSearchParams(rawHash);
    person = hashParams.get('person')?.trim() || null;
    secret = hashParams.get('secret')?.trim() || null;
  }

  return { person, giftId, secret };
}
