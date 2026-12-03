import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMockFetch } from '../scripts/mock-web.mjs';
import { memoryStore } from '../netlify/lib/store.js';
import { runPipeline } from '../netlify/lib/pipeline.js';
import { paginate, createMcpHandler } from '../netlify/lib/mcp.js';
import mcp, { server } from '../netlify/functions/mcp.mjs';

globalThis.fetch = makeMockFetch({ base: Date.now() });
const store = memoryStore();
globalThis.__UNDERCURRENT_STORE__ = store;
process.env.QAIZ_PUBLIC_URL = 'disabled';

let seq = 0;
const rpc = async (method, params, handler = mcp) => {
  const res = await handler(new Request('https://x.test/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++seq, method, params }),
  }));
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
};
const callTool = async (name, args = {}) => {
  const { body } = await rpc('tools/call', { name, arguments: args });
  assert.ok(body.result, JSON.stringify(body));
  return body.result;
};

test('mcp: initialize はクライアントの版に合わせ、知らない版なら最新を返す', async () => {
  const a = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(a.body.result.protocolVersion, '2025-03-26');
  assert.equal(a.body.result.serverInfo.name, 'undercurrent');
  assert.ok(a.body.result.capabilities.tools);
  const b = await rpc('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(b.body.result.protocolVersion, '2025-11-25');
});

test('mcp: 通知には 202 で本文なし、GET は 405、壊れた JSON は parse error', async () => {
  const n = await mcp(new Request('https://x.test/api/mcp', {
    method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  }));
  assert.equal(n.status, 202);
  assert.equal(await n.text(), '');
  const g = await mcp(new Request('https://x.test/api/mcp'));
  assert.equal(g.status, 405);
  const bad = await mcp(new Request('https://x.test/api/mcp', { method: 'POST', body: '{nope' }));
  assert.equal((await bad.json()).error.code, -32700);
});

test('mcp: tools/list は全ツールを読み取り専用として出し、search/fetch を含む', async () => {
  const { body } = await rpc('tools/list', {});
  const names = body.result.tools.map((t) => t.name);
  assert.deepEqual(names, server.tools.map((t) => t.name));
  assert.ok(names.includes('search') && names.includes('fetch'));
  for (const t of body.result.tools) {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.inputSchema.type, 'object');
    assert.ok(t.inputSchema.properties.char_offset, `${t.name} に char_offset が無い`);
  }
});

test('mcp: 知らないツールは JSON-RPC エラー、ツール内の失敗は isError', async () => {
  const { body } = await rpc('tools/call', { name: 'nope', arguments: {} });
  assert.equal(body.error.code, -32602);
  const r = await callTool('undercurrent_term', { k: '台帳に絶対ない語zzzz' });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /HTTP 404/);
});

test('mcp: 観測後はオールコピー・潮流・検索→取得が読める', async () => {
  await runPipeline({ store, budgetMs: 5000, trigger: 'test' });

  const idx = JSON.parse((await callTool('undercurrent_allcopy', { format: 'index' })).content[0].text);
  assert.ok(idx.groups.length > 0);
  assert.ok(idx.groups.every((g) => typeof g.count === 'number' && !('items' in g)));

  const md = (await callTool('undercurrent_allcopy', {})).content[0].text;
  assert.match(md, /^# /);

  const fd = JSON.parse((await callTool('undercurrent_feed', { limit: 5 })).content[0].text);
  assert.ok(fd.terms.length > 0 && fd.terms.length <= 5);

  const found = JSON.parse((await callTool('search', { query: '' })).content[0].text);
  assert.ok(found.results.length > 0);
  const group = found.results.find((r) => r.id.startsWith('group:'));
  const doc = JSON.parse((await callTool('fetch', { id: group.id })).content[0].text);
  assert.equal(doc.id, group.id);
  assert.ok(doc.text.length > 0);
  const termHit = found.results.find((r) => r.id.startsWith('term:'));
  if (termHit) {
    const t = JSON.parse((await callTool('fetch', { id: termHit.id })).content[0].text);
    assert.match(t.text, /"entry"/);
  }

  const u = JSON.parse((await callTool('undercurrent_unified')).content[0].text);
  assert.equal(u.qaiz.status, 'not-configured');
});

test('paginate: 長い結果を黙って切らず、続きの位置を書く', () => {
  const text = 'あ'.repeat(2500);
  const first = paginate(text, { max_chars: 1000 });
  assert.match(first, /char_offset=1000/);
  assert.equal(first.indexOf('['), 1000 + 2);
  const last = paginate(text, { char_offset: 2000, max_chars: 1000 });
  assert.match(last, /終端: 2000〜2500/);
  assert.equal(paginate('short', {}), 'short');
  assert.match(paginate('short', { char_offset: 99 }), /超えています/);
});

test('バッチ要求は応答の配列を返し、通知だけなら 202', async () => {
  const h = createMcpHandler({ name: 't', version: '0', tools: [] });
  const res = await h(new Request('https://x.test', {
    method: 'POST',
    body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/x' }]),
  }));
  const out = await res.json();
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].result, {});
  const only = await h(new Request('https://x.test', { method: 'POST', body: JSON.stringify([{ jsonrpc: '2.0', method: 'n' }]) }));
  assert.equal(only.status, 202);
});
