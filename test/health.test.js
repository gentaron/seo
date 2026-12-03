import './_cleared.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMockFetch } from '../scripts/mock-web.mjs';
import { memoryStore } from '../netlify/lib/store.js';
import health, { authorized, HEALTH_TTL_MS } from '../netlify/functions/health.mjs';

const mock = makeMockFetch({ base: Date.now() });
let outbound = 0;
globalThis.fetch = (...a) => { outbound += 1; return mock(...a); };
const store = memoryStore();
globalThis.__UNDERCURRENT_STORE__ = store;
const req = (q = '', headers = {}) => new Request(`https://x.test/api/health${q}`, { headers });

test('health: 連打しても外部へ取りに行くのは最初の 1 回だけ (わざと連打する)', async () => {
  delete process.env.REFRESH_TOKEN;
  const first = await (await health(req())).json();
  assert.equal(first.cached, false);
  assert.ok(first.total > 5);
  const after = outbound;
  assert.ok(after > 0);
  for (let i = 0; i < 20; i++) {
    const b = await (await health(req(`?x=${i}&src=reddit`))).json();
    assert.equal(b.cached, true);
  }
  assert.equal(outbound, after, 'キャッシュの有効期間中は外部フェッチ 0 本');
});

test('health: ?src= は絞り込みだけで、新たな取得を起こさない', async () => {
  const before = outbound;
  const all = await (await health(req())).json();
  const id = all.sources[0].id;
  const one = await (await health(req(`?src=${id}`))).json();
  assert.deepEqual(one.sources.map((s) => s.id), [id]);
  assert.equal(outbound, before);
});

test('health: 期限切れなら 1 本だけ診断し直し、同時の他の要求は古い結果を返す', async () => {
  const cache = await store.get('health-cache');
  await store.set('health-cache', { ...cache, checkedAt: Date.now() - HEALTH_TTL_MS - 1 });
  await store.set('health-lock', { at: 0 });
  const [a, b] = await Promise.all([health(req()), health(req())]);
  const flags = [(await a.json()).cached, (await b.json()).cached].sort();
  assert.deepEqual(flags, [false, true]);
});

test('health: トークンがあればその場で診断する。未設定・短い・違うトークンは通さない', async () => {
  const good = 'x'.repeat(24);
  const auth = (t) => req('', { Authorization: `Bearer ${t}` });
  assert.equal(authorized(auth(good), undefined), false, '未設定なら常に不許可');
  assert.equal(authorized(auth('short'), 'short'), false, '16 文字未満は無効');
  assert.equal(authorized(auth(good + 'y'), good), false);
  assert.equal(authorized(auth(good.slice(1)), good), false);
  assert.equal(authorized(req(), good), false);
  assert.equal(authorized(auth(good), good), true);
  process.env.REFRESH_TOKEN = good;
  const before = outbound;
  const r = await (await health(auth(good))).json();
  assert.equal(r.cached, false);
  assert.ok(outbound > before);
  delete process.env.REFRESH_TOKEN;
});
