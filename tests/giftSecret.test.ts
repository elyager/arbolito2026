import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal localStorage polyfill for Node test environment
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
  clearMemberSession,
  createTreeMember,
  decryptGiftItem,
  encryptGiftForRecipient,
  findTreeMember,
  loadMemberSession,
  normalizePersonName,
  saveMemberSession,
  verifyMemberSecret,
} from '../src/giftCrypto.ts';
import { createTestTree } from '../src/storage.ts';

test('member join, auto-assigned secret, recipient-only unlock, and cross-browser recovery', async () => {
  store.clear();
  const tree = await createTestTree();

  assert.equal(tree.code, 'NOEL-TEST');
  assert.equal(tree.members?.length, 5);
  assert.equal(tree.gifts.length, 5);

  // Current browser session is auto-set to Mateo
  const session = loadMemberSession(tree.code);
  assert.equal(session?.name, 'Mateo');
  assert.equal(session?.secretCode, 'MATEO-25');

  // Possible recipients in Para: excludes current user (Mateo)
  const possibleRecipients = (tree.members ?? [])
    .filter((m) => normalizePersonName(m.name) !== normalizePersonName(session!.name))
    .map((m) => m.name);
  assert.deepEqual(possibleRecipients, ['Lucía', 'Sofía', 'Valeria', 'Diego']);

  // No gift stores plaintext message
  for (const gift of tree.gifts) {
    assert.equal(gift.message, '');
    assert.ok(gift.encryptedMessage);
    assert.ok(gift.encryptedKey);
  }

  // Mateo's session auto-opens Mateo's gift
  const mateoGift = tree.gifts.find((g) => g.to === 'Mateo')!;
  const mateoPlain = await decryptGiftItem(mateoGift, tree.gifts, session!.secretCode, tree.members);
  assert.ok(mateoPlain?.includes('Mateo'));

  // Mateo's session CANNOT open Lucía's gifts
  const luciaGifts = tree.gifts.filter((g) => g.to === 'Lucía');
  assert.equal(luciaGifts.length, 2);
  assert.equal(
    await decryptGiftItem(luciaGifts[0], tree.gifts, session!.secretCode, tree.members),
    null
  );

  // Simulate another browser: clear session, recover Lucía with her code (case/dash insensitive)
  clearMemberSession(tree.code);
  assert.equal(loadMemberSession(tree.code), null);

  const luciaMember = findTreeMember(tree.members, 'Lucía')!;
  assert.equal(await verifyMemberSecret(luciaMember, 'wrong-code'), false);
  assert.equal(await verifyMemberSecret(luciaMember, 'lulu26'), true);

  saveMemberSession(tree.code, luciaMember.name, 'LULU-26');
  const recovered = loadMemberSession(tree.code)!;

  // Lucía's single recovered session opens BOTH of her gifts
  const msg1 = await decryptGiftItem(luciaGifts[0], tree.gifts, recovered.secretCode, tree.members);
  const msg2 = await decryptGiftItem(luciaGifts[1], tree.gifts, recovered.secretCode, tree.members);
  assert.ok(msg1?.includes('Lucía'));
  assert.ok(msg2?.includes('segundo regalo'));

  // New person joins with just a name -> auto-assigned secret code -> receives a gift with zero code input
  const { member: carlos, secretCode: carlosCode } = await createTreeMember('Carlos');
  assert.match(carlosCode, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  const updatedMembers = [...(tree.members ?? []), carlos];
  const encryptedForCarlos = await encryptGiftForRecipient('¡Hola Carlos!', carlos.publicKeyJwk);
  const carlosGift = {
    ...luciaGifts[0],
    id: 'gift-carlos',
    from: 'Lucía',
    to: 'Carlos',
    ...encryptedForCarlos,
  };
  assert.equal(
    await decryptGiftItem(carlosGift, [...tree.gifts, carlosGift], carlosCode, updatedMembers),
    '¡Hola Carlos!'
  );
});
