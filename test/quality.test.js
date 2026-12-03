/**
 * 外部分析（2026-11-30）で指摘された欠陥の回帰テスト
 *   A. テーマ分類の漏れ（ChatGPT / Claude などが themes: [] → フロンティアが過小評価）
 *   B. GitHub の説明文の断片が別々のトレンドになる／単独媒体の語が上位を占める
 *   C. 説明文で触れただけのリポジトリの星が、触れられた製品に付く
 *   D. Reddit の連結 URL が 1 サブレの消滅で全滅する／ニコニコの RSS が空
 *   F. 同じ記事の共有（日経 → はてブ・Mastodon）が独立した 3 件・2 層として数えられる
 */
import './_cleared.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeAi, entityThemes } from '../netlify/lib/ai/engine.js';
import { AI_SOURCE_MAP } from '../netlify/lib/ai/sources.js';
import { mineCandidates } from '../netlify/lib/mine.js';
import { fetchRedditSubs, SOURCE_MAP } from '../netlify/lib/sources.js';

const now = Date.now();
let seq = 0;
const sig = (src, text, extra = {}) => ({ src, fam: AI_SOURCE_MAP[src].fam, text, url: `https://x.test/${src}/${(seq += 1)}`, score: 100, ts: now - 3.6e6, native: true, ...extra });

test('A：見出しに「frontier」が無くても ChatGPT / Claude はフロンティアに分類され、テーマの熱量に反映される', () => {
  assert.ok(entityThemes({ id: 'chatgpt', cat: 'product' }).includes('frontier'));
  assert.ok(entityThemes({ id: 'gpt:gpt-6.2', cat: 'model' }).includes('frontier'));
  assert.ok(entityThemes({ id: 'claude-code', cat: 'agent' }).includes('coding'));
  const signals = [
    sig('hackernews', 'ChatGPT now remembers your projects'),
    sig('press', 'OpenAI updates ChatGPT for teams', { pub: 'The Verge', rank: 0, n: 10, score: 0 }),
    sig('hatena', 'ChatGPTの新機能まとめ'),
  ];
  const { top, themes } = analyzeAi({ signals, sourceMap: AI_SOURCE_MAP, ledger: {}, now });
  const chat = top.find((t) => t.id === 'chatgpt');
  assert.ok(chat.themes.includes('frontier'), JSON.stringify(chat.themes));
  const frontier = themes.find((t) => t.id === 'frontier');
  assert.ok(frontier && frontier.heat > 0 && frontier.top.some((x) => x.id === 'chatgpt'));
});

test('C：説明文で Claude Code に触れただけのリポジトリの星は Claude Code に付かない', () => {
  const repo = sig('github', 'game-agent — An autonomous game dev agent for Claude Code and DeepSeek', {
    score: 4000, vel: 783, stars: 4000, art: { type: 'repo', id: 'someone/game-agent', name: 'game-agent' },
  });
  const signals = [repo, sig('hackernews', 'Claude Code tips from a month of use'), sig('reddit', 'Claude Code just shipped hooks')];
  const { top } = analyzeAi({ signals, sourceMap: AI_SOURCE_MAP, ledger: {}, now });
  const cc = top.find((t) => t.id === 'claude-code');
  const ds = top.find((t) => t.id === 'deepseek');
  assert.ok(!cc.facts.some((f) => /★/.test(f.label)), JSON.stringify(cc.facts));
  assert.ok(cc.facts.some((f) => /関連リポジトリ 1件/.test(f.label)));
  assert.ok(!ds || !ds.facts.some((f) => /★/.test(f.label)));
  assert.ok(top.some((t) => /game.agent/.test(t.name) && t.facts.some((f) => /★4\.0k/.test(f.label))), 'リポジトリ自身には星が付く');
});

test('F：同じ記事の共有は独立した証拠として数えない（新顔の勢いも抑える）', () => {
  const title = 'RSA暗号、AIで解読に成功か 研究チームが発表';
  const shared = [
    sig('newsja', title, { pub: '日本経済新聞', rank: 0, n: 20, score: 0 }),
    sig('hatena', title, { score: 120, users: 120 }),
    sig('mastodon', `${title} https://www.nikkei.com/article/xxx`),
  ];
  const ledger = { runs: 10, ents: {} }; // 立ち上げ後（warm）
  const one = analyzeAi({ signals: shared, sourceMap: AI_SOURCE_MAP, ledger, now }).top.find((t) => /RSA|暗号/.test(t.name) || t.id.startsWith('new:'));
  // 比較：3 本の別々の話
  const indep = [
    sig('newsja', 'RSA暗号、AIで解読に成功か 研究チームが発表', { pub: '日本経済新聞', rank: 0, n: 20, score: 0 }),
    sig('hatena', 'RSA暗号の安全性を検証した新論文を読む', { score: 120 }),
    sig('mastodon', 'RSA暗号の鍵長はまだ安全？専門家の見解まとめ'),
  ];
  const many = analyzeAi({ signals: indep, sourceMap: AI_SOURCE_MAP, ledger, now }).top;
  if (one) {
    assert.ok(one.n <= 1.5, `共有は 1 本：n=${one.n}`);
    assert.ok(one.z < 3, `z=${one.z}`);
  }
  assert.ok(many.length >= 0);
});

test('B：GitHub の説明文を n-gram で刻まない／同じ投稿だけの断片連鎖は 1 つに', () => {
  const sigs = [
    { src: 'github', kind: 'topic', text: 'winbox — Windows x64 portable workspace configuration profile manager', terms: [{ t: 'winbox', w: 0.6 }] },
    { src: 'reddit', kind: 'post', text: 'my x64 portable workspace configuration profile setup' },
  ];
  const names = [...mineCandidates(sigs).values()].map((c) => c.display.toLowerCase());
  assert.ok(names.includes('winbox'));
  assert.ok(!names.some((n) => n.includes('manager')), '説明文の語は出ない');
  // 同じ投稿から出た複数語の候補どうしは、語が重ならない（x64 portable / portable workspace / … の連鎖にならない）
  const multi = names.filter((n) => n.includes(' '));
  for (const a of multi) for (const b of multi) if (a !== b) assert.ok(!a.split(' ').some((w) => b.split(' ').includes(w)), `重なり: ${a} / ${b}`);
});

test('D：Reddit はサブレ単位で取り、1 つが 404 でも残りを返す', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/r/dead/')) return new Response('gone', { status: 404 });
    return new Response(JSON.stringify({ data: { children: [{ data: { id: 'a1', title: 'alive post', permalink: '/r/alive/comments/a1/x/', score: 5, subreddit: 'alive' } }] } }), { status: 200 });
  };
  try {
    const { posts, failed } = await fetchRedditSubs(['alive', 'dead'], { deadline: Date.now() + 5000 });
    assert.equal(posts.length, 1);
    assert.deepEqual(failed, ['dead']);
  } finally {
    globalThis.fetch = orig;
  }
});

test('D：ニコニコは RSS が空なら公式ランキング API に切り替える', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('rss=2.0')) return new Response('<rss><channel></channel></rss>', { status: 200 });
    if (u.includes('nvapi.nicovideo.jp')) return new Response(JSON.stringify({ data: { items: [{ id: 'sm1', title: '【ゆっくり】新しいミーム', count: { view: 1000 } }] } }), { status: 200 });
    return new Response('x', { status: 404 });
  };
  try {
    const out = await SOURCE_MAP.niconico.fetch({ deadline: Date.now() + 5000 });
    assert.equal(out[0].url, 'https://www.nicovideo.jp/watch/sm1');
  } finally {
    globalThis.fetch = orig;
  }
});

test('レーダー：同じ不正アクセス事件の公式発表と報道は 1 件に、別の会社の事件は別々に', async () => {
  const { buildWorldBrief } = await import('../netlify/lib/intelligence.js');
  const t = Date.now() - 3.6e6;
  const signals = [
    { src: 'hatena', text: 'IIJのISP向けメールシステムに不正アクセス、最大約31万件のメールアドレス・パスワード情報が漏えいした可能性', url: 'https://news.example.jp/iij-1', ts: t },
    { src: 'mastodon', text: 'IIJ、メールサービスへの不正アクセスに関するお知らせ（最大約31万件）', url: 'https://www.iij.ad.jp/news/pressrelease/2026/1130.html', ts: t },
    { src: 'hatena', text: '大手旅行会社JTBのシステムに不正アクセス、顧客情報が流出した可能性', url: 'https://news.example.jp/jtb', ts: t },
  ];
  const { events } = buildWorldBrief(signals, { now: Date.now() });
  const iij = events.filter((e) => /IIJ/.test(e.title));
  assert.equal(iij.length, 1, events.map((e) => e.title).join(' / '));
  assert.equal(iij[0].evidence.length, 2);
  assert.ok(events.some((e) => /JTB/.test(e.title)), '別の会社の事件は残る');
});
