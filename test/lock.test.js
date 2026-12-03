import './_cleared.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireLock, blobsAdapter, memoryStore } from '../netlify/lib/store.js';

/** Netlify Blobs の条件付き書き込みを真似た偽物。読みと書きの間に「割り込み」を入れられる */
function fakeBlobs() {
  const data = new Map();
  let n = 0;
  let beforeWrite = null;
  return {
    data,
    interleave(fn) { beforeWrite = fn; },
    async getWithMetadata(key) {
      return data.has(key) ? { data: data.get(key).value, etag: data.get(key).etag, metadata: {} } : null;
    },
    async get(key) { return data.get(key)?.value ?? null; },
    async setJSON(key, value, opts = {}) {
      if (beforeWrite) { const f = beforeWrite; beforeWrite = null; await f(); }
      const cur = data.get(key);
      if (opts.onlyIfNew && cur) return { modified: false };
      if (opts.onlyIfMatch && (!cur || cur.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = `e${++n}`;
      data.set(key, { value, etag });
      return { modified: true, etag };
    },
  };
}

test('lock: 空いていれば取れ、TTL 内は取れず、TTL を過ぎれば取れる', async () => {
  const store = memoryStore();
  const a = await acquireLock(store, 'lock', 45_000, 't');
  assert.equal(typeof a, 'number');
  assert.equal(await acquireLock(store, 'lock', 45_000, 't'), null);
  await store.set('lock', { at: Date.now() - 60_000 });
  assert.equal(typeof (await acquireLock(store, 'lock', 45_000, 't')), 'number');
  await store.set('lock', { at: 0 }); // 解放済みの印
  assert.equal(typeof (await acquireLock(store, 'lock', 45_000, 't')), 'number');
});

test('lock (Blobs): 読んだ後に別の実行が先に書いたら負ける (わざと競合させる)', async () => {
  const raw = fakeBlobs();
  const store = blobsAdapter(raw);
  // 既存のロックが期限切れ → 取りに行く途中で、別インスタンスが先に取る
  await raw.setJSON('lock', { at: 0 });
  raw.interleave(() => raw.setJSON('lock', { at: Date.now(), trigger: 'other' }));
  assert.equal(await acquireLock(store, 'lock', 45_000, 'me'), null, '割り込まれたら取れない');
  assert.equal(raw.data.get('lock').value.trigger, 'other');
});

test('lock (Blobs): キーが無いときも新規作成どうしの競合で片方だけ勝つ', async () => {
  const raw = fakeBlobs();
  const store = blobsAdapter(raw);
  raw.interleave(() => raw.setJSON('lock', { at: Date.now(), trigger: 'other' }, { onlyIfNew: true }));
  assert.equal(await acquireLock(store, 'lock', 45_000, 'me'), null);
  const raw2 = fakeBlobs();
  const won = await Promise.all([acquireLock(blobsAdapter(raw2), 'k', 45_000, 'a'), acquireLock(blobsAdapter(raw2), 'k', 45_000, 'b')]);
  assert.equal(won.filter((x) => x !== null).length, 1, '同時に 2 本走らない');
});
