/**
 * 権利台帳の関門 (netlify/lib/rights.js) の検査。ここだけは本物の台帳 (出荷時の状態) で動かす。
 * 正常系だけでなく、わざと壊した台帳 (偽の cleared) で関門が開かないことも確かめる。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  REGISTRY, SURFACES, COLLECTORS, OWN_SURFACES, decide, sourceCleared, sourceAllows, featureCleared, hostAllowed,
  guardFetch, EgressBlockedError, rightsIdOf, findSource, collectable, useRegistryForTesting, compliancePayload,
} from '../netlify/lib/rights.js';
import { memoryStore } from '../netlify/lib/store.js';
import { SOURCES } from '../netlify/lib/sources.js';
import { AI_SOURCES } from '../netlify/lib/ai/sources.js';
import { runPipeline } from '../netlify/lib/pipeline.js';
import { runAiPipeline } from '../netlify/lib/ai/pipeline.js';
import { clearedRegistry } from './helpers.js';

/* 外向き通信と保存領域への接触を数える */
let outbound = [];
const realFetch = async (url) => {
  outbound.push(String(url instanceof Request ? url.url : url));
  return new Response('{}', { status: 200 });
};
globalThis.fetch = realFetch;
const touched = [];
const base = memoryStore();
globalThis.__UNDERCURRENT_STORE__ = new Proxy(base, {
  get(t, k) {
    const v = t[k];
    return typeof v === 'function' ? (...a) => { touched.push(`${String(k)}:${a[0]}`); return v.apply(t, a); } : v;
  },
});
const req = (path, init) => new Request(`https://x.test${path}`, init);
const fnFile = (p) => `../netlify/functions/${p.replace('/api/', '')}.mjs`;

test('出荷時の状態: cleared 0 件・個人データと自動生成文は停止 (許諾を登録したらここを合わせて更新する)', () => {
  assert.equal(REGISTRY.sources.filter(sourceCleared).length, 0);
  assert.equal(featureCleared('personal-data'), false);
  assert.equal(featureCleared('ai-generated-text'), false);
  assert.equal(compliancePayload().summary.surfacesOpen.sort().join(','), OWN_SURFACES.map((s) => s.path).sort().join(','));
});

test('偽の cleared: 確認者・確認日・証拠のどれかが欠ければ開かない', () => {
  const full = { reviewChecks: {"necessity":"test-only evidence","licenseScope":"test-only evidence","storageAndDeletion":"test-only evidence","processingAndDerivatives":"test-only evidence","privacyAndAttribution":"test-only evidence","legalAndRights":"test-only evidence","provenanceAndAccuracy":"test-only evidence","misinterpretationPrevention":"test-only evidence","privacyAndTransparency":"test-only evidence","correctionAndWithdrawal":"test-only evidence","distributionAndCache":"test-only evidence"}, licenseStatus: 'cleared', reviewer: 'owner', reviewedAt: '2026-12-03', evidence: ['https://example.org/terms 2026-12-03'],
    automatedAccess: 'allowed', redistribution: 'allowed', commercialUse: 'allowed', mcpDistribution: 'allowed' };
  assert.equal(sourceAllows(full, 'mcp'), true); // 対照: 全部揃えば開く
  for (const broken of [
    { reviewer: '' }, { reviewer: '   ' }, { reviewedAt: null }, { reviewedAt: '2026/12/03' }, { evidence: [] }, { evidence: [''] },
    { evidence: 'https://x' }, { licenseStatus: 'unverified' }, { licenseStatus: 'Cleared' },
  ]) {
    assert.equal(sourceCleared({ ...full, ...broken }), false, JSON.stringify(broken));
  }
  // 用途ごとの許可
  assert.equal(sourceAllows({ ...full, automatedAccess: 'unknown' }, 'collect'), false);
  assert.equal(sourceAllows({ ...full, redistribution: 'unknown' }, 'collect'), true);
  assert.equal(sourceAllows({ ...full, redistribution: 'unknown' }, 'publish'), false);
  assert.equal(sourceAllows({ ...full, commercialUse: 'prohibited' }, 'publish'), false);
  assert.equal(sourceAllows({ ...full, mcpDistribution: 'blocked' }, 'publish'), true);
  assert.equal(sourceAllows({ ...full, mcpDistribution: 'blocked' }, 'mcp'), false);
});

test('機能の確認も、確認者・確認日・証拠が揃わなければ開かない', () => {
  const reg = clearedRegistry();
  reg.features['personal-data'] = { status: 'cleared', reviewer: 'owner', reviewedAt: '2026-12-03', evidence: [] };
  assert.equal(featureCleared('personal-data', reg), false);
  assert.equal(decide('/api/feed', 'publish', reg).allowed, false);
  assert.equal(decide('/api/feed', 'publish', clearedRegistry()).allowed, true); // 対照
});

test('出所が 1 つでも欠ければ、その公開面は止まる', () => {
  const reg = clearedRegistry();
  reg.sources.find((s) => s.id === 'reddit').licenseStatus = 'unverified';
  const d = decide('/api/feed', 'publish', reg);
  assert.equal(d.allowed, false);
  assert.deepEqual(d.missing, ['reddit']);
  assert.equal(decide('/api/ai', 'publish', reg).allowed, false); // reddit は AI Pulse でも使う
  assert.equal(decide('/api/compliance', 'publish', reg).allowed, true);
});

test('台帳に無い公開面は常に止まる', () => {
  assert.equal(decide('/api/unknown', 'publish', clearedRegistry()).allowed, false);
  assert.equal(decide('/api/feed/../health', 'publish', clearedRegistry()).allowed, false);
});

test('コードの全出所が台帳に載っている (載っていない出所は関門をすり抜ける)', () => {
  for (const s of [...SOURCES, ...AI_SOURCES]) {
    assert.ok(findSource(s.id), `${s.id} (→ ${rightsIdOf(s.id)}) が data_rights.json に無い`);
  }
  for (const s of REGISTRY.sources) {
    assert.ok(s.hosts.length > 0, `${s.id} に hosts が無い`);
    assert.ok(['cleared', 'unverified', 'blocked'].includes(s.licenseStatus), s.id);
  }
});

test('コードに書かれた外部ホストは全部台帳に載っている', () => {
  const own = new Set(['seoaiweb.netlify.app', 'undercurrent.netlify.app', 'undercurrent.local']);
  const files = ['sources.js', 'ai/sources.js', 'defs.js', 'feedparse.js'].map((f) => `netlify/lib/${f}`).concat(['netlify/functions/unified.mjs']);
  const reg = clearedRegistry();
  const unlisted = new Set();
  for (const f of files) {
    for (const [, h] of readFileSync(f, 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
      if (!own.has(h) && !hostAllowed(h, reg)) unlisted.add(`${f}: ${h}`);
    }
  }
  assert.deepEqual([...unlisted], []);
});

test('外向きの関門: 許諾の無いホストはネットワークに出る前に止める', async () => {
  outbound = [];
  const g = guardFetch(realFetch, REGISTRY);
  for (const u of ['https://www.reddit.com/r/all.json', 'https://ja.wikipedia.org/x', 'https://evil.example/', 'not a url']) {
    await assert.rejects(g(u), EgressBlockedError);
  }
  await assert.rejects(g(new Request('https://api.github.com/x')), EgressBlockedError);
  assert.deepEqual(outbound, []);
  // 対照: 許諾があれば通る。接尾辞の一致は「その下」だけ (wikipedia.org.evil.example は通さない)
  const ok = guardFetch(realFetch, clearedRegistry());
  await ok('https://ja.wikipedia.org/x');
  await assert.rejects(ok('https://wikipedia.org.evil.example/'), EgressBlockedError);
  await assert.rejects(ok('https://evilwikipedia.org/'), EgressBlockedError);
  assert.deepEqual(outbound, ['https://ja.wikipedia.org/x']);
});

test('全公開面が 451 を返し、外へも保存領域へも触れない', async () => {
  outbound = [];
  touched.length = 0;
  const closed = SURFACES.filter((s) => !OWN_SURFACES.includes(s));
  assert.ok(closed.length >= 11);
  for (const s of closed) {
    const { default: h } = await import(fnFile(s.path));
    const res = await h(req(s.path));
    assert.equal(res.status, 451, s.path);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.match(res.headers.get('Link'), /\/api\/compliance/);
    const b = await res.json();
    assert.equal(b.error, 'unavailable-for-legal-reasons');
    assert.ok(b.reasons.length > 0, s.path);
  }
  for (const p of Object.keys(COLLECTORS)) {
    const { default: h } = await import(fnFile(p));
    assert.equal((await h(req(p, { method: 'POST' }))).status, 451, p); // 認証より前に止める
  }
  assert.deepEqual(outbound, []);
  assert.deepEqual(touched, []);
});

test('全 Function が関門を通る (包み忘れの検出)', () => {
  const scheduled = ['collect.mjs', 'ai-collect.mjs'];
  for (const f of readdirSync('netlify/functions')) {
    const src = readFileSync(`netlify/functions/${f}`, 'utf8');
    if (scheduled.includes(f)) {
      assert.match(src, /installEgressGuard\(\)/, f);
      continue;
    }
    const path = `/api/${f.replace(/\.mjs$/, '')}`;
    assert.ok(SURFACES.some((s) => s.path === path) || COLLECTORS[path], `${path} が SURFACES / COLLECTORS に無い`);
    assert.match(src, new RegExp(`export default withCompliance\\('${path.replace(/\//g, '\\/')}'`), f);
  }
});

test('定期観測: 許諾が無ければ錠にも保存領域にも触れずに終わる', async () => {
  outbound = [];
  touched.length = 0;
  const store = memoryStore();
  assert.deepEqual(collectable(SOURCES.map((s) => s.id)), []);
  assert.equal((await runPipeline({ store, budgetMs: 2000 })).reason, 'rights');
  assert.equal((await runAiPipeline({ store, budgetMs: 2000 })).reason, 'rights');
  for (const f of ['collect', 'ai-collect']) {
    const { default: h } = await import(`../netlify/functions/${f}.mjs`);
    assert.equal(await (await h()).text(), 'skipped');
  }
  assert.deepEqual(outbound, []);
  assert.deepEqual(touched, []);
  assert.equal(await store.get('latest'), null);
});

test('自前の公開面は開いている: /api/compliance', async () => {
  const { default: h } = await import('../netlify/functions/compliance.mjs');
  const res = await h(req('/api/compliance'));
  assert.equal(res.status, 200);
  const b = await res.json();
  assert.equal(b.schema, 'undercurrent.compliance/1');
  assert.equal(b.summary.cleared, 0);
  assert.ok(b.surfaces.find((s) => s.path === '/api/feed').open === false);
});

test('MCP: 止まっている道具は一覧に出さず、呼ばせもしない', async () => {
  const { default: mcp } = await import('../netlify/functions/mcp.mjs');
  const rpc = (body) => mcp(new Request('https://x.test/api/mcp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  const list = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json();
  assert.deepEqual(list.result.tools.map((t) => t.name), ['undercurrent_sources', 'undercurrent_rights', 'search', 'fetch']);
  for (const name of ['undercurrent_feed', 'undercurrent_allcopy']) {
    const r = await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: { query: 'x', id: 'term:x' } } })).json();
    assert.equal(r.error?.code, -32602, name);
  }
  const doCall = async (name, args) => (await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name, arguments: args } })).json();
  const legacy = await doCall('fetch', { id: 'term:example' });
  assert.equal(legacy.result.isError, true);
  const found = await doCall('search', { query: 'ＮＡＳＡ' });
  assert.match(found.result.content[0].text, /source:nasa/);
  const detail = await doCall('fetch', { id: 'source:jaxa' });
  assert.match(detail.result.content[0].text, /www.jaxa.jp/);
  const sources = await doCall('undercurrent_sources', { category: 'robotics', limit: 1 });
  assert.match(sources.result.content[0].text, /open-robotics/);
  const ok = await (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'undercurrent_rights', arguments: {} } })).json();
  assert.ok(!ok.result.isError);
  assert.match(ok.result.content[0].text, /undercurrent\.compliance\/1/);
});

test('MCP 配布は公開とは別の許可が要る', () => {
  const reg = clearedRegistry();
  for (const s of reg.sources) s.mcpDistribution = 'blocked';
  assert.equal(decide('/api/feed', 'publish', reg).allowed, true);
  assert.equal(decide('/api/feed', 'mcp', reg).allowed, false);
});

test('テスト用の差し替え口を本番コードが呼んでいない', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  for (const f of walk('netlify').filter((f) => /\.(m?js)$/.test(f))) {
    const src = readFileSync(f, 'utf8');
    if (f.endsWith('rights.js')) continue;
    assert.doesNotMatch(src, /useRegistryForTesting/, f);
  }
  useRegistryForTesting(null); // 既定へ戻る
});

test("public boundary: reject redirects and insecure URLs before following", async () => {
  let calls = 0;
  const g = guardFetch(async (_input, init) => {
    calls++;
    assert.equal(init?.redirect, "manual");
    return new Response(null, { status: 302, headers: { Location: "https://unlisted.invalid/" } });
  }, clearedRegistry());
  await assert.rejects(g("https://ja.wikipedia.org/"), EgressBlockedError);
  await assert.rejects(g("http://ja.wikipedia.org/"), EgressBlockedError);
  assert.equal(calls, 1);
});
test("public boundary: internal reviewer, evidence, notes and logs do not enter public registry", () => {
  assert.doesNotMatch(JSON.stringify(compliancePayload(clearedRegistry())), /"(reviewer|evidence|notes|recentlyBlockedEgress)"\s*:/);
});
test("public boundary: removing all source group entries cannot reopen legacy endpoints", () => {
  const reg = clearedRegistry();
  reg.sources = reg.sources.filter(s => !s.usedFor.includes("trends"));
  assert.equal(decide("/api/feed", "publish", reg).allowed, false);
});

test("philosophy: eight principles, static content", () => {
 const html = readFileSync(new URL("../public/philosophy.html", import.meta.url), "utf8");
 assert.equal((html.match(/class="principle card"/g) || []).length, 8);
 for (const title of ["自然に生きる","執着しない","隣人を愛する","自分で考え、価値ある問いを立てる","現実を直視する","行動し、価値を創造する","生命と時間を大切にする","自分自身を絶対視しない"]) assert.ok(html.includes(title), title);
 assert.ok(html.includes("生命と時間の有限性"));
 assert.ok(html.includes("人生は解き尽くすべき問題ではない。生きるものでもあるのだから。"));
 assert.doesNotMatch(html, /\/api\/|<iframe\b|<script\b/i);
});

test("curation-only: source and legacy feature clearance alone cannot reopen public or MCP surfaces", () => {
  const reg = clearedRegistry();
  for (const key of Object.keys(reg.features)) if (key.startsWith("public-curation:")) delete reg.features[key];
  for (const surface of SURFACES.filter(s => s.groups.length || (s.sources ?? []).length)) {
    assert.equal(decide(surface.path, "publish", reg).allowed, false, surface.path);
    assert.equal(decide(surface.path, "mcp", reg).allowed, false, surface.path);
  }
  for (const surface of OWN_SURFACES) assert.equal(decide(surface.path, "publish", reg).allowed, true);
});

test("manual observations expose provenance, checks and independent automation status", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.equal([...html.matchAll(/<article class="card" data-topic=/g)].length, 4);
  assert.equal([...html.matchAll(/<dt>次に確認すること<\/dt>/g)].length, 4);
  assert.match(html, /自動取得と再配信は、利用条件の確認中/);
  assert.match(html, /投資助言ではありません/);
  const urls = new Set([
    "https://minaeureka.fyi/",
    "https://www.federalreserve.gov/newsevents/2026-december.htm",
    "https://www.nist.gov/blogs/taking-measure/nists-measurement-research-powering-advanced-computer-chips",
    "https://www.esa.int/et/articles/about-us/directorates/science/bepicolombo/bepicolombo-orbiters-to-separate-on-9-10-december",
    "https://science.nasa.gov/blogs/science-news/2026/12/",
  ]);
  const links = [...html.matchAll(/<a href="(https:\/\/[^"]+)" rel="noreferrer">/g)];
  assert.deepEqual(new Set(links.map((link) => link[1])), urls);
  const afterLinks = html.replace(/<a href="https:\/\/[^"]+" rel="noreferrer">/g, "");
  assert.doesNotMatch(afterLinks, /https?:\/\//);
});


test('evidence gates: missing source or release checks block use', () => {
  for (const key of ["necessity","licenseScope","storageAndDeletion","processingAndDerivatives","privacyAndAttribution"]) {
    const reg = clearedRegistry();
    reg.sources[0].reviewChecks[key] = '';
    assert.equal(sourceAllows(reg.sources[0], 'collect'), false, key);
  }
  for (const key of ["necessity","legalAndRights","provenanceAndAccuracy","misinterpretationPrevention","privacyAndTransparency","correctionAndWithdrawal","distributionAndCache"]) {
    const reg = clearedRegistry();
    reg.features['public-curation:/api/feed'].reviewChecks[key] = '';
    assert.equal(decide('/api/feed', 'publish', reg).allowed, false, key);
    assert.equal(decide('/api/feed', 'mcp', reg).allowed, false, key);
  }
});


test('public sources HTTP is bounded and does not fetch the linked websites', async () => {
  const { default: sources } = await import('../netlify/functions/sources.mjs');
  outbound = [];
  const first = await sources(req('/api/sources'));
  assert.equal(first.status, 200);
  const data = await first.json();
  assert.equal(data.mode, 'primary-links');
  assert.equal(data.total, 40);
  assert.equal(data.items.length, 6);
  assert.equal(data.nextOffset, 6);
  for (const query of ['?limit=13', '?offset=-1', '?category=not-a-topic']) {
    assert.equal((await sources(req('/api/sources' + query))).status, 400);
  }
  const result = await (await sources(req('/api/sources?category=earth&q=EONET'))).json();
  assert.deepEqual(result.items.map(({ id }) => id), ['nasa-eonet']);
  assert.deepEqual(outbound, []);
});
