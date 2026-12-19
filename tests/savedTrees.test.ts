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

import { saveMemberSession } from '../src/giftCrypto.ts';
import {
  listSavedTrees,
  removeSavedTree,
  saveTree,
  upsertSavedTree,
} from '../src/storage.ts';
import { DEFAULT_TREE_CONFIG, TreeRecord } from '../src/types.ts';

function makeTree(code: string, name: string): TreeRecord {
  return {
    code,
    name,
    config: { ...DEFAULT_TREE_CONFIG },
    polaroids: [],
    gifts: [],
    members: [],
    customOrnaments: [],
  };
}

test('lists created, invited, cached, and session-only trees, and handles remove/re-add', () => {
  store.clear();

  // Created tree
  upsertSavedTree(makeTree('NOEL-AAA1', 'Familia Vega'), { role: 'created' });
  // Invited tree
  upsertSavedTree(makeTree('NOEL-BBB2', 'Amigos Uni'), { role: 'invited' });
  // Previously cached tree without index entry
  saveTree(makeTree('NOEL-CCC3', 'Oficina'));
  // Tree with only a saved member session
  saveMemberSession('NOEL-DDD4', 'Mateo', 'K7M-4P2');
  // Built-in placeholder/test trees are ignored
  upsertSavedTree(makeTree('NOEL-HOME', 'Noel'), { role: 'created' });
  upsertSavedTree(makeTree('NOEL-TEST', 'Test'), { role: 'invited' });

  const list = listSavedTrees();
  assert.deepEqual(
    list.map((t) => t.code).sort(),
    ['NOEL-AAA1', 'NOEL-BBB2', 'NOEL-CCC3', 'NOEL-DDD4']
  );

  const fam = list.find((t) => t.code === 'NOEL-AAA1')!;
  assert.equal(fam.role, 'created');

  // Updating an already-created tree does not downgrade its role
  upsertSavedTree(makeTree('NOEL-AAA1', 'Familia Vega 2026'), { role: 'invited' });
  assert.equal(listSavedTrees().find((t) => t.code === 'NOEL-AAA1')?.role, 'created');
  assert.equal(listSavedTrees().find((t) => t.code === 'NOEL-AAA1')?.name, 'Familia Vega 2026');

  // Session-only tree surfaces memberName
  const sessionOnly = list.find((t) => t.code === 'NOEL-DDD4')!;
  assert.equal(sessionOnly.memberName, 'Mateo');

  // Removing hides it even if member session remains intact
  removeSavedTree('NOEL-DDD4');
  assert.equal(
    listSavedTrees().some((t) => t.code === 'NOEL-DDD4'),
    false
  );

  // Re-opening/upserting unhides it and keeps memberName
  upsertSavedTree(makeTree('NOEL-DDD4', 'Club Lectura'), { role: 'invited' });
  const restored = listSavedTrees().find((t) => t.code === 'NOEL-DDD4')!;
  assert.equal(restored.name, 'Club Lectura');
  assert.equal(restored.memberName, 'Mateo');
});
