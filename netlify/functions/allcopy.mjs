/**
 * GET /api/allcopy — オールコピー
 *
 *   （既定）JSON：画面表示用の軽いデータ（各グループの先頭の項目＋件数＋各形式の文字数・トークン数）
 *   ?format=compact  ：圧縮（全項目・約 1/25）            &links=1 で短縮 URL つき
 *   ?format=detail   ：詳細圧縮（全見出し・全用例・大全の全語の詳細。上限 100 万トークン）
 *   ?format=md       ：完全版 Markdown（とても大きい。ダウンロード向け）
 *
 * 重い文字列は JSON に入れない（スマホで固まる原因だった）。コピー用の本文は text 形式で別に取る。
 * 同じ観測に対する結果はインスタンス内でキャッシュする。
 */

import { openStore } from '../lib/store.js';
import { KEYS } from '../lib/pipeline.js';
import { AI_KEYS } from '../lib/ai/pipeline.js';
import { buildAllCopy } from '../lib/allcopy.js';
import { buildCompact, estimateTokens } from '../lib/compact.js';
import { defsFor, DEFS_KEY } from '../lib/defs.js';
import { json, error, preflight, CORS_HEADERS } from '../lib/http.js';

export const DETAIL_BUDGET = 1_000_000;
/** 画面に最初から送る項目数（それ以上は件数だけ。コピー本文には全部入る） */
const VIEW_LIMIT = { lexicon: 120 };

let cache = null; // { key, at, built }

async function build(store) {
  const [ai, snap, lexicon, meta] = await Promise.all([
    store.get(AI_KEYS.latest),
    store.get(KEYS.latest),
    store.get(KEYS.lexicon),
    store.get(KEYS.meta),
  ]);
  const key = `${snap?.generatedAt || 0}|${ai?.generatedAt || 0}|${Object.keys(lexicon || {}).length}`;
  if (cache && cache.key === key && Date.now() - cache.at < 10 * 60_000) return cache.built;

  const terms = (snap?.terms || []).map((t) => ({ k: t.k, t: t.t, lang: t.lang }));
  const fresh = await defsFor(terms, { store, deadline: Date.now() + 6000 });
  const cached = (await store.get(DEFS_KEY).catch(() => null)) || {};
  const defs = { ...Object.fromEntries(Object.entries(cached).map(([k, v]) => [k, v.defs])), ...fresh };

  const input = { ai, snap, lexicon, meta, defs };
  const full = buildAllCopy(input);
  const now = full.generatedAt;
  const compact = buildCompact({ ...input, now });
  const links = buildCompact({ ...input, now, withLinks: true });
  const detail = buildCompact({ ...input, now, detail: true, budget: DETAIL_BUDGET });
  const size = (text) => ({ chars: text.length, tokens: estimateTokens(text) });
  const built = {
    full,
    texts: { compact: compact.text, links: links.text, detail: detail.text, md: full.all },
    view: {
      ok: true,
      generatedAt: now,
      sizes: { compact: size(compact.text), links: size(links.text), detail: { ...size(detail.text), truncated: detail.truncated }, full: size(full.all) },
      legend: compact.legend,
      groups: full.groups.map((g) => {
        const limit = VIEW_LIMIT[g.id] ?? Infinity;
        return {
          id: g.id,
          label: g.label,
          note: g.note,
          count: g.items.length,
          items: g.items.slice(0, limit).map((it) => ({ ...it, c: compact.items[it.id] || null })),
        };
      }),
    },
  };
  cache = { key, at: Date.now(), built };
  return built;
}

export default async function handler(request) {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);
  const store = await openStore();
  const built = await build(store);
  const params = new URL(request.url).searchParams;
  const format = params.get('format');
  if (format) {
    const name = format === 'compact' && params.get('links') === '1' ? 'links' : format;
    const text = built.texts[name];
    if (text == null) return error('format は compact / detail / md', 400);
    return new Response(text, {
      headers: {
        'Content-Type': `${name === 'md' ? 'text/markdown' : 'text/plain'}; charset=utf-8`,
        'Cache-Control': 'public, max-age=60, s-maxage=120',
        ...CORS_HEADERS,
      },
    });
  }
  return json(built.view, { cache: 'public, max-age=60, s-maxage=120' });
}

/** テスト用：キャッシュを捨てる */
export function _resetCache() {
  cache = null;
}
