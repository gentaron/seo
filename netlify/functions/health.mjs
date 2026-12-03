/**
 * GET /api/health — 各媒体の疎通診断
 *
 *   ?src=reddit,misskey  結果をその媒体だけに絞る
 *
 * 1 回の診断で 21 媒体すべてに実際に取りに行く。認証なしで誰でも連打できると、
 * Functions の無料枠を食われ、各媒体から Netlify の IP ごと弾かれかねない。そこで:
 *   - 公開の呼び出しは、直近の診断結果 (HEALTH_TTL_MS 以内) を返すだけ。古ければ
 *     ロックを取れた 1 本だけが診断し直し、他は手元の結果を返す
 *   - `?src=` は結果の絞り込みにだけ使う (特定の媒体を狙って叩かせない)
 *   - `Authorization: Bearer <REFRESH_TOKEN>` (16 文字以上) があれば、その場で診断する
 */

import { collectSignals } from '../lib/pipeline.js';
import { acquireLock, openStore } from '../lib/store.js';
import { json, error, preflight } from '../lib/http.js';
import { timingSafeEqual } from 'node:crypto';
import { withCompliance } from '../lib/rights.js';

export const HEALTH_TTL_MS = 10 * 60 * 1000;
const CACHE_KEY = 'health-cache';
const LOCK_KEY = 'health-lock';
const LOCK_TTL_MS = 30_000;

/** 長さと一致位置が時間に漏れない比較。トークン未設定 (16 文字未満) なら常に不許可 */
export function authorized(request, token = process.env.REFRESH_TOKEN) {
  const secret = String(token || '').trim();
  if (secret.length < 16) return false;
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '');
  if (!m) return false;
  const a = Buffer.from(m[1].trim());
  const b = Buffer.from(secret);
  const len = Math.max(a.length, b.length);
  const pa = Buffer.alloc(len);
  const pb = Buffer.alloc(len);
  a.copy(pa);
  b.copy(pb);
  return timingSafeEqual(pa, pb) && a.length === b.length;
}

async function diagnose(only) {
  const reports = await collectSignals({ deadline: Date.now() + 8500, only });
  return reports.map(({ signals, ...r }) => ({ ...r, sample: signals.slice(0, 3).map((s) => s.text) }));
}

function respond(sources, { checkedAt, cached, only }) {
  const picked = only?.length ? sources.filter((s) => only.includes(s.id)) : sources;
  const healthy = picked.filter((s) => s.ok).length;
  return json(
    {
      ok: healthy > 0, healthy, total: picked.length, runtime: `node ${process.version}`,
      checkedAt: new Date(checkedAt).toISOString(), cached, sources: picked,
    },
    { cache: 'no-store' },
  );
}

async function handler(request) {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);
  const url = new URL(request.url);
  const only = url.searchParams.get('src')?.split(',').filter(Boolean).slice(0, 50);
  const store = await openStore();

  if (authorized(request)) {
    const sources = await diagnose(only);
    if (!only?.length) await store.set(CACHE_KEY, { checkedAt: Date.now(), sources });
    return respond(sources, { checkedAt: Date.now(), cached: false });
  }

  const cache = await store.get(CACHE_KEY).catch(() => null);
  const fresh = cache && Date.now() - cache.checkedAt < HEALTH_TTL_MS && Date.now() >= cache.checkedAt;
  if (fresh) return respond(cache.sources, { checkedAt: cache.checkedAt, cached: true, only });

  // 古い。ロックを取れた 1 本だけが全媒体を診断し直す
  if ((await acquireLock(store, LOCK_KEY, LOCK_TTL_MS, 'health')) !== null) {
    const sources = await diagnose();
    const checkedAt = Date.now();
    await store.set(CACHE_KEY, { checkedAt, sources });
    return respond(sources, { checkedAt, cached: false, only });
  }
  if (cache) return respond(cache.sources, { checkedAt: cache.checkedAt, cached: true, only });
  return error('診断中です。少し待ってから再度お試しください。', 429, { retryAfter: 30 });
}

/* 権利台帳の関門 (netlify/lib/rights.js)。許諾が揃うまで 451 を返し、保存領域にも触れない */
export default withCompliance('/api/health', handler);
