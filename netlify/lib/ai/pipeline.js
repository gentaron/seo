/**
 * ai/pipeline.js — AI Pulse の観測 1 回分：収集 → 名寄せ・採点 → 台帳更新 → スナップショット保存
 *
 * 呼び出し元：ai-collect.mjs（毎時）／ ai.mjs（初回のみ同期）／ ai-refresh.mjs（手動）
 * 既存の Undercurrent とは別のキー（ai-*）に保存し、互いの観測を邪魔しない。
 */

import { acquireLock } from '../store.js';
import { AI_SOURCES, AI_SOURCE_MAP, collectAiSignals } from './sources.js';
import { analyzeAi, FAMILY } from './engine.js';
import { collectable } from '../rights.js';

export const AI_KEYS = { latest: 'ai-latest', ledger: 'ai-ledger', lock: 'ai-lock', meta: 'ai-meta' };
export const AI_INTERVAL_MIN = 60; // ai-collect.mjs の cron と揃える
const LOCK_TTL_MS = 45_000;

export function nextAiRun(now = Date.now()) {
  const step = AI_INTERVAL_MIN * 60_000;
  const offset = 20 * 60_000; // 毎時 20 分（既存の 3 時間ごとの観測と重ならないように）
  return Math.floor((now - offset) / step) * step + step + offset;
}

/**
 * @param {{store:{get:Function,set:Function}, budgetMs?:number, trigger?:string, now?:number}} o
 */
export async function runAiPipeline({ store, budgetMs = 22_000, trigger = 'schedule', now = Date.now() }) {
  const started = Date.now();
  const deadline = started + budgetMs - 1500;

  // 権利台帳で取得が許諾された媒体だけを回す。1 つも無ければ、錠にも保存領域にも触れずに終わる
  const only = collectable(AI_SOURCES.map((s) => s.id));
  if (!only.length) return { skipped: true, reason: 'rights', message: '取得が許諾された媒体が無い (netlify/lib/data_rights.json)' };

  // 条件付き書き込みで不可分に取る (同時の手動観測が 2 本走らない)
  const lockAt = await acquireLock(store, AI_KEYS.lock, LOCK_TTL_MS, trigger);
  if (lockAt === null) return { skipped: true, reason: 'locked' };

  try {
    const [reports, ledger] = await Promise.all([
      collectAiSignals({ deadline, only }),
      store.get(AI_KEYS.ledger).then((v) => v || {}),
    ]);
    const signals = reports.flatMap((r) => r.signals);
    const sources = AI_SOURCES.filter((s) => only.includes(s.id)).map(({ id, label, fam, weight }) => {
      const r = reports.find((x) => x.id === id);
      return { id, label, fam, famLabel: FAMILY[fam]?.label || fam, weight, ok: !!r?.ok, count: r?.count ?? 0, ms: r?.ms ?? 0, error: r?.error };
    });

    if (!signals.length) {
      const prev = await store.get(AI_KEYS.latest);
      return { ...(prev || { ok: false, top: [], themes: [] }), degraded: true, sources };
    }

    const { top, themes, ledger: nextLedger, stats } = analyzeAi({ signals, sourceMap: AI_SOURCE_MAP, ledger, now });
    const snapshot = {
      ok: true,
      v: 1,
      schema: 'undercurrent.ai-pulse/1',
      generatedAt: now,
      nextRunAt: nextAiRun(now),
      intervalMin: AI_INTERVAL_MIN,
      trigger,
      tookMs: Date.now() - started,
      stats: {
        ...stats,
        signals: signals.length,
        sourcesUp: sources.filter((s) => s.ok).length,
        sourcesTotal: sources.length,
      },
      sources,
      families: Object.entries(FAMILY).map(([id, f]) => ({ id, label: f.label, w: f.w })),
      top,
      themes,
      volume: nextLedger.vol,
    };
    await Promise.all([store.set(AI_KEYS.latest, snapshot), store.set(AI_KEYS.ledger, nextLedger)]);
    return snapshot;
  } finally {
    const current = await store.get(AI_KEYS.lock).catch(() => null);
    if (current?.at === lockAt) await store.set(AI_KEYS.lock, { at: 0 }).catch(() => {});
  }
}
