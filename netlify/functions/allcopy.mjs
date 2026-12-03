import { openStore } from '../lib/store.js';
import { KEYS } from '../lib/pipeline.js';
import { AI_KEYS } from '../lib/ai/pipeline.js';
import { buildAllCopy } from '../lib/allcopy.js';
import { buildCompact } from '../lib/compact.js';
import { defsFor, DEFS_KEY } from '../lib/defs.js';
import { json, error, preflight, CORS_HEADERS } from '../lib/http.js';
import { withCompliance } from '../lib/rights.js';

const PAGE_SIZE = 30;
const CACHE_CONTROL = 'public, max-age=60, s-maxage=120';
let cache;

async function loadObservations(store) {
  const [ai, snap, lexicon, meta] = await Promise.all([
    store.get(AI_KEYS.latest),
    store.get(KEYS.latest),
    store.get(KEYS.lexicon),
    store.get(KEYS.meta),
  ]);
  const key = `${snap?.generatedAt || 0}|${ai?.generatedAt || 0}|${meta?.lastRunAt || 0}`;
  if (cache?.key === key && Date.now() - cache.at < 10 * 60_000) return cache.pending;

  const pending = (async () => {
    const terms = (snap?.terms || []).map(({ k, t, lang }) => ({ k, t, lang }));
    const fresh = await defsFor(terms, { store, deadline: Date.now() + 6000 });
    const cached = (await store.get(DEFS_KEY).catch(() => null)) || {};
    const defs = { ...Object.fromEntries(Object.entries(cached).map(([k, v]) => [k, v.defs])), ...fresh };
    const observations = { ai, snap, lexicon, meta, defs };
    const now = Math.max(snap?.generatedAt || 0, ai?.generatedAt || 0, meta?.lastRunAt || 0) || Date.now();
    const full = buildAllCopy({ ...observations, now });
    const compact = await buildCompact(observations);
    return { full, compact };
  })();
  cache = { key, at: Date.now(), pending };
  try {
    return await pending;
  } catch (err) {
    if (cache?.pending === pending) cache = undefined;
    throw err;
  }
}

function groupPage(group, offset) {
  const { id, label, note, items } = group;
  return { id, label, note, count: items.length, items: items.slice(offset, offset + PAGE_SIZE) };
}

async function handler(request) {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'GET') return error('GET only', 405);

  const params = new URL(request.url).searchParams;
  const format = params.get('format');
  const groupId = params.get('group');
  const query = (params.get('q') || '').trim().toLowerCase();
  const offset = Number(params.get('offset') || 0);
  if (format && !['compact', 'gzip', 'md', 'detail'].includes(format)) return error('format は compact / gzip / md');
  if (!Number.isSafeInteger(offset) || offset < 0) return error('offset は 0 以上の整数');
  if ((format === 'compact' || format === 'gzip') && (query || groupId)) return error('絞り込みには Markdown を指定してください');

  const { full, compact } = await loadObservations(await openStore());
  const groups = groupId ? full.groups.filter((g) => g.id === groupId) : full.groups;
  if (!groups.length) return error('グループが見つかりません', 404);
  const selected = query
    ? groups.map((g) => ({ ...g, items: g.items.filter((it) => it.title.toLowerCase().includes(query) || it.md.toLowerCase().includes(query)) }))
    : groups;

  if (format) {
    const markdown = format === 'md' || format === 'detail';
    let body;
    if (format === 'gzip') body = compact.gzip;
    else if (format === 'compact') body = compact.text;
    else if (query) {
      const sections = selected.filter((g) => g.items.length).map((g) => `## ${g.label}\n\n${g.items.map((it) => it.md).join('\n\n')}\n`);
      body = `# オールコピー（絞り込み）\n\n${sections.join('\n')}`;
    } else body = groupId ? selected[0].md : full.all;

    const filename = `undercurrent-allcopy-${new Date(full.generatedAt).toISOString().slice(0, 10)}.${markdown ? 'md' : format === 'gzip' ? 'json.gz' : 'txt'}`;
    const attachment = format === 'gzip' || params.get('download') === '1';
    // Full Markdown can exceed Netlify's 6 MB buffered response limit.
    const payload = markdown ? new Blob([body]).stream() : body;
    return new Response(payload, {
      headers: {
        'Content-Type': markdown ? 'text/markdown; charset=utf-8' : format === 'gzip' ? 'application/gzip' : 'text/plain; charset=utf-8',
        'Cache-Control': query ? 'no-store' : CACHE_CONTROL,
        ...(attachment ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}),
        ...CORS_HEADERS,
      },
    });
  }

  return json({
    ok: true,
    generatedAt: full.generatedAt,
    sizes: { compact: compact.text.length, gzip: compact.gzip.length, original: compact.originalBytes, full: full.all.length },
    groups: selected.map((g) => groupPage(g, offset)),
  }, { cache: query ? 'no-store' : CACHE_CONTROL });
}

export function _resetCache() {
  cache = undefined;
}

/* 権利台帳の関門 (netlify/lib/rights.js)。許諾が揃うまで 451 を返し、保存領域にも触れない */
export default withCompliance('/api/allcopy', handler);
