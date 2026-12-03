/**
 * GET /api/history — 観測ごとのトップ語の履歴（サイドバー「過去の潮流」用）
 */

import { openStore } from '../lib/store.js';
import { KEYS } from '../lib/pipeline.js';
import { json, preflight } from '../lib/http.js';
import { withCompliance } from '../lib/rights.js';

async function handler(request) {
  if (request.method === 'OPTIONS') return preflight();
  const store = await openStore();
  const meta = (await store.get(KEYS.meta)) || {};
  return json(
    { ok: true, runs: meta.runs ?? 0, lastRunAt: meta.lastRunAt ?? null, history: meta.history ?? [] },
    { cache: 'public, max-age=60, s-maxage=300' },
  );
}

/* 権利台帳の関門 (netlify/lib/rights.js)。許諾が揃うまで 451 を返し、保存領域にも触れない */
export default withCompliance('/api/history', handler);
