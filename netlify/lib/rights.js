/**
 * rights.js — データの権利台帳 (data_rights.json) と、それを使う関門。
 *
 * 原則は deny-by-default。所有者 (人間) が規約・契約・書面の許諾を確認し、確認者・確認日・証拠を
 * 記録した出所だけを、許された用途で使う。初期状態ではどの出所も許諾していないので:
 *   - 取得しない: 外向きの fetch を出す前に止める (installEgressGuard)。観測パイプラインは
 *     許諾された出所だけを回し、1 つも無ければ保存領域に何も書かずに終わる
 *   - 公開しない: /api/* は 451 (withCompliance)。MCP の道具一覧からも外す
 *   - 個人データ・自動生成文を含む表示は、データの許諾とは別に features の確認が要る
 *
 * 蓄積済みのデータ (Netlify Blobs) は消さない。読み出し口を閉じるだけ。
 * cleared にできるのは所有者だけ。コード・テスト・エージェントは書き換えない (COMPLIANCE.md)。
 */

import registryJson from './data_rights.json' with { type: 'json' };

export const REGISTRY = registryJson;

/* テスト専用の差し替え口。本番のコードは呼ばない (test/compliance.test.js がソースを検査する) */
let active = REGISTRY;
export function useRegistryForTesting(reg) {
  active = reg ?? REGISTRY;
}
export function activeRegistry() {
  return active;
}

function reviewed(x) {
  return (
    !!String(x?.reviewer ?? '').trim() &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(x?.reviewedAt ?? '')) &&
    Array.isArray(x?.evidence) &&
    x.evidence.some((e) => typeof e === 'string' && e.trim().length > 0)
  );
}

const SOURCE_CHECKS = ["necessity","licenseScope","storageAndDeletion","processingAndDerivatives","privacyAndAttribution"];
const FEATURE_CHECKS = ["necessity","legalAndRights","provenanceAndAccuracy","misinterpretationPrevention","privacyAndTransparency","correctionAndWithdrawal","distributionAndCache"];
function checksComplete(x, keys) {
  return keys.every(key => typeof x?.reviewChecks?.[key] === 'string' && x.reviewChecks[key].trim().length > 0);
}

export function sourceCleared(s) {
  return !!s && s.licenseStatus === 'cleared' && reviewed(s) && checksComplete(s, SOURCE_CHECKS);
}

/** 用途ごとに要る許可が増える (collect ⊂ publish ⊂ mcp) */
export function sourceAllows(s, use = 'collect') {
  if (!sourceCleared(s) || s.automatedAccess !== 'allowed') return false;
  if (use === 'collect') return true;
  if (s.redistribution !== 'allowed' || s.commercialUse !== 'allowed') return false;
  if (use === 'publish') return true;
  return s.mcpDistribution === 'allowed';
}

export function featureCleared(name, reg = active) {
  const f = reg.features?.[name];
  return !!f && f.status === 'cleared' && reviewed(f) && checksComplete(f, FEATURE_CHECKS);
}

/* コード側の出所 ID (sources.js / ai/sources.js) → 台帳の ID */
const ALIASES = {
  world_arxiv_math: 'arxiv',
  world_arxiv_physics: 'arxiv',
  world_arxiv_ai: 'arxiv',
  world_nasa: 'nasa',
  world_fed: 'federalreserve',
  world_cisa: 'cisa',
  hfmodels: 'huggingface',
  hfspaces: 'huggingface',
  hfpapers: 'huggingface',
  newsen: 'googlenews',
  newsja: 'googlenews',
};
export const rightsIdOf = (codeId) => ALIASES[codeId] ?? codeId;

export function findSource(id, reg = active) {
  return reg.sources.find((s) => s.id === rightsIdOf(id));
}

/** コードの出所 ID を、その用途で使ってよいか */
export function allows(codeId, use = 'collect', reg = active) {
  return sourceAllows(findSource(codeId, reg), use);
}

export const groupIds = (group, reg = active) => reg.sources.filter((s) => s.usedFor.includes(group)).map((s) => s.id);

/* ------------------------------------------------------------------
 * 公開面 (/api/*) と、依存する出所・機能。ここに無いパスは常に止める。
 * ------------------------------------------------------------------ */
const T = 'trends';
const A = 'ai';
export const SURFACES = [
  { path: '/api/observations', label: '手動編集の公開観測ノート', groups: [], sources: [] },
  { path: '/api/sources', label: '手動編集の一次資料リンク', groups: [], sources: [] },
  { path: '/api/compliance', label: '権利台帳と停止状況', groups: [], sources: [] },
  { path: '/api/mcp', label: 'MCP (道具ごとに判定)', groups: [], sources: [] },
  { path: '/api/health', label: '媒体の疎通診断 (投稿の見本を含む)', groups: [T], features: ['personal-data'] },
  { path: '/api/feed', label: '潮流スナップショット', groups: [T], features: ['personal-data'] },
  { path: '/api/rss', label: '潮流 RSS', groups: [T], features: ['personal-data'] },
  { path: '/api/export', label: '潮流の書き出し', groups: [T], features: ['personal-data'] },
  { path: '/api/history', label: '観測履歴', groups: [T] },
  { path: '/api/lexicon', label: '語彙台帳', groups: [T], features: ['personal-data'] },
  { path: '/api/term', label: '語の詳細と外部の定義', groups: [T, 'definitions'], features: ['personal-data'] },
  { path: '/api/ai', label: 'AI Pulse', groups: [A], features: ['personal-data', 'ai-generated-text'] },
  { path: '/api/allcopy', label: 'オールコピー', groups: [T, A, 'definitions'], features: ['personal-data', 'ai-generated-text'] },
  { path: '/api/intelligence', label: '世界情勢の観測束 (QAIZ が読む)', groups: [T, A], features: ['ai-generated-text'] },
  { path: '/api/unified', label: '統合観測', groups: [T, A, 'unified'], features: ['ai-generated-text'] },
];
export const OWN_SURFACES = SURFACES.filter((s) => !s.groups.length && !(s.sources ?? []).length);

/** 収集の仕事 (手動更新の窓口) → 使う出所の群 */
export const COLLECTORS = { '/api/refresh': T, '/api/ai-refresh': A };

export function findSurface(path) {
  return SURFACES.find((s) => s.path === path);
}

export function decide(path, use = 'publish', reg = active) {
  const s = findSurface(path);
  if (!s) return { allowed: false, path, label: null, reasons: ['台帳に登録されていない公開面 (deny-by-default)'], missing: [] };
  const ids = [...new Set([...(s.sources ?? []), ...s.groups.flatMap((g) => groupIds(g, reg))])];
  const missing = ids.filter((id) => !sourceAllows(reg.sources.find((x) => x.id === id), use));
  const reasons = [];
  if (s.groups.some((g) => groupIds(g, reg).length === 0)) reasons.push('出所の登録がないため停止');
  if (missing.length) reasons.push(`許諾を確認していない出所: ${missing.join(', ')}`);
  // Data rights alone never authorize a public release; each surface needs an independent curation review.
  if ((s.groups.length || (s.sources ?? []).length) && !featureCleared(`public-curation:${s.path}`, reg)) reasons.push('公開面のキュレーション審査 (public-curation) が未確認');
  for (const f of s.features ?? []) {
    if (!featureCleared(f, reg)) reasons.push(`${f} を含む表示は確認が済むまで出さない`);
  }
  return { allowed: reasons.length === 0, path, label: s.label, reasons, missing };
}

/** 収集してよい出所 (コードの ID) だけを返す */
export function collectable(codeIds, reg = active) {
  return codeIds.filter((id) => allows(id, 'collect', reg));
}

export function blockedResponse(d) {
  return new Response(
    JSON.stringify({
      ok: false,
      error: 'unavailable-for-legal-reasons',
      message: 'この公開面は、データの許諾または法的確認が済むまで停止しています。蓄積済みのデータは消していません。',
      path: d.path,
      surface: d.label,
      reasons: d.reasons,
      missingSources: d.missing,
      registry: '/api/compliance',
      policy: '/legal/',
    }),
    {
      status: 451,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
        Link: '</api/compliance>; rel="blocked-by"',
      },
    },
  );
}

/* ------------------------------------------------------------------
 * 外向き通信の関門。globalThis.fetch を包み、取得が許諾された出所のホスト以外を出す前に拒否する。
 * 先頭が "." のホストは、その下の全サブドメイン (".wikipedia.org" → "ja.wikipedia.org")。
 * ------------------------------------------------------------------ */
export class EgressBlockedError extends Error {
  constructor(host) {
    super(`egress blocked: ${host} は権利台帳 (netlify/lib/data_rights.json) で取得が許諾されていない`);
    this.name = 'EgressBlockedError';
    this.host = host;
  }
}

export function hostAllowed(host, reg = active) {
  if (!host) return false;
  const h = host.toLowerCase();
  return reg.sources.some(
    (s) => sourceAllows(s, 'collect') && s.hosts.some((p) => (p.startsWith('.') ? h.endsWith(p) && h.length > p.length : h === p)),
  );
}

export function guardFetch(inner, reg) {
  const guarded = async (input, init) => {
    let host = null;
    try {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.protocol === "https:" && !url.username && !url.password && !url.port) host = url.hostname;
    } catch {
      /* 不明な URL は止める */
    }
    if (!hostAllowed(host, reg ?? active)) {
      BLOCKED_LOG.unshift({ host: host ?? '(不明な URL)', at: new Date().toISOString() });
      BLOCKED_LOG.length = Math.min(BLOCKED_LOG.length, 20);
      return Promise.reject(new EgressBlockedError(host ?? '(不明な URL)'));
    }
    const response = await inner(input, { ...init, redirect: "manual" });
    if (response.type === "opaqueredirect" || [301, 302, 303, 307, 308].includes(response.status)) {
      throw new EgressBlockedError("redirect");
    }
    return response;
  };
  guarded.__ucEgressGuard = true;
  return guarded;
}

/** 直近に止めた外向き通信 (内部記録のみ。公開しない) */
export const BLOCKED_LOG = [];

/** 何度呼んでもよい。台帳は呼ばれた時点のもの (テストの差し替えも含む) を毎回読む */
export function installEgressGuard() {
  if (globalThis.fetch?.__ucEgressGuard) return;
  globalThis.fetch = guardFetch(globalThis.fetch.bind(globalThis));
}

/**
 * Function の入口を包む。外向きの関門を入れ、公開面の判定で止める。
 * 手動更新の窓口 (COLLECTORS) は、認証より前に収集の許諾を確かめる。
 */
export function withCompliance(path, handler) {
  return async function compliant(request, context) {
    installEgressGuard();
    if (request?.method === 'OPTIONS') return handler(request, context);
    const group = COLLECTORS[path];
    if (group) {
      if (!collectable(groupIds(group)).length) {
        return blockedResponse({ path, label: '手動更新', reasons: ['取得が許諾された出所が 1 つも無い'], missing: groupIds(group) });
      }
      return handler(request, context);
    }
    const d = decide(path);
    if (!d.allowed) return blockedResponse(d);
    return handler(request, context);
  };
}

export function compliancePayload(reg = active) {
  return {
    schema: 'undercurrent.compliance/1',
    purpose: 'general-information-curation-and-descriptive-observation',
    investmentAdvice: false,
    legalCertification: false,
    policy: reg.policy,
    registryUpdatedAt: reg.updatedAt,
    howToClear: reg.howToClear,
    summary: {
      sources: reg.sources.length,
      cleared: reg.sources.filter(sourceCleared).length,
      blocked: reg.sources.filter((s) => s.licenseStatus === 'blocked').length,
      unverified: reg.sources.filter((s) => s.licenseStatus === 'unverified').length,
      surfacesOpen: SURFACES.filter((s) => decide(s.path, 'publish', reg).allowed).map((s) => s.path),
    },
    features: Object.fromEntries(Object.entries(reg.features).map(([id, f]) => [id, { status: f.status }])),
    collectors: Object.fromEntries(
      Object.entries(COLLECTORS).map(([p, g]) => [p, { group: g, collectable: collectable(groupIds(g, reg), reg) }]),
    ),
    surfaces: SURFACES.map((s) => {
      const d = decide(s.path, 'publish', reg);
      return { path: s.path, label: s.label, open: d.allowed, mcp: decide(s.path, 'mcp', reg).allowed, reasons: d.reasons };
    }),
    sources: reg.sources.map((s) => ({
      id: s.id, name: s.name, category: s.category, usedFor: s.usedFor, licenseStatus: s.licenseStatus,
      automatedAccess: s.automatedAccess, commercialUse: s.commercialUse, redistribution: s.redistribution,
      mcpDistribution: s.mcpDistribution, attributionRequired: s.attributionRequired, attribution: s.attribution,
      reviewedAt: s.reviewedAt,
      effective: { collect: sourceAllows(s, 'collect'), publish: sourceAllows(s, 'publish'), mcp: sourceAllows(s, 'mcp') },
    })),
  };
}
