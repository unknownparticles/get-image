import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addHistoryEntry,
  clearHistory,
  clearSavedApiKey,
  getHistory,
  loadApiSettings,
  removeHistoryEntry,
  saveApiSettings
} from '../src/storage.js';
import { MAX_HISTORY_ITEMS } from '../src/config.js';

function createMemoryStorage({ quotaLimit = Infinity } = {}) {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      const str = String(v);
      if (str.length > quotaLimit) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, str);
    },
    removeItem: (k) => map.delete(k)
  };
}

test('history add, cap at 30, remove, and clear', () => {
  const local = createMemoryStorage();
  for (let i = 1; i <= MAX_HISTORY_ITEMS + 5; i++) {
    addHistoryEntry({ id: i, prompt: 'p-' + i }, local);
  }
  const all = getHistory(local);
  assert.equal(all.length, MAX_HISTORY_ITEMS);
  assert.equal(all[0].id, MAX_HISTORY_ITEMS + 5);

  const afterDelete = removeHistoryEntry(MAX_HISTORY_ITEMS + 5, local);
  assert.equal(afterDelete.length, MAX_HISTORY_ITEMS - 1);

  clearHistory(local);
  assert.deepEqual(getHistory(local), []);
});

test('history evicts oldest entries on QuotaExceededError', () => {
  const local = createMemoryStorage({ quotaLimit: 120 });
  addHistoryEntry({ id: 1, prompt: 'a'.repeat(40) }, local);
  addHistoryEntry({ id: 2, prompt: 'b'.repeat(40) }, local);
  const stored = getHistory(local);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].id, 2);
});

test('API settings respect rememberKey flag across local/session storage', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  saveApiSettings(
    {
      baseURL: 'https://relay.example.com/',
      apiKey: 'sk-session-only',
      protocolMode: 'images',
      responsesModel: 'gpt-6.2-sol',
      rememberKey: false
    },
    local,
    session
  );

  // Present in current session, absent in localStorage
  assert.equal(loadApiSettings(local, session).apiKey, 'sk-session-only');
  assert.equal(loadApiSettings(local, createMemoryStorage()).apiKey, '');
  assert.equal(loadApiSettings(local, session).baseURL, 'https://relay.example.com');

  // With rememberKey: true, survives a fresh session
  saveApiSettings(
    {
      baseURL: 'https://relay.example.com',
      apiKey: 'sk-remembered',
      protocolMode: 'auto',
      responsesModel: 'gpt-5',
      rememberKey: true
    },
    local,
    session
  );
  assert.equal(loadApiSettings(local, createMemoryStorage()).apiKey, 'sk-remembered');

  clearSavedApiKey(local, session);
  assert.equal(loadApiSettings(local, session).apiKey, '');
});
