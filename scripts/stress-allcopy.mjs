/**
 * stress-allcopy.mjs — 本番規模のデータでオールコピーの大きさを測る（オフライン）
 *
 *   node scripts/stress-allcopy.mjs
 *
 * スラング大全 3,500 語・SNS トレンド 160 件・AI Pulse 60 件・生データ 20 媒体×30 件の疑似データを作り、
 * Markdown、観測 JSON、可逆圧縮のバイト数を表示する。
 */

import { buildAllCopy } from '../netlify/lib/allcopy.js';
import { buildCompact } from '../netlify/lib/compact.js';

export function makeStressData({ now = Date.now(), lex = 3500, terms = 160, ai = 60, srcs = 20, per = 30 } = {}) {
  const H = 3.6e6;
  const sources = Array.from({ length: srcs }, (_, i) => ({ id: `src${i}`, label: `Source ${i}`, ok: true, count: per, ms: 400 }));
  const word = (i) => (i % 3 ? `trend word ${i}` : `ネット語${i}構文`);
  const sample = (i, j) => ({ x: `What does "${word(i)}" mean? People keep posting about it in thread ${j} and it is everywhere now`, u: `https://www.reddit.com/r/OutOfTheLoop/comments/${i}x${j}/what_does_it_mean_people_keep_posting/`, s: `src${(i + j) % srcs}`, ts: now - j * H });
  const lexicon = {};
  for (let i = 0; i < lex; i += 1) {
    const k = `w${i}`;
    lexicon[k] = {
      k, t: word(i), lang: i % 3 ? 'en' : 'ja', first: now - (i % 30) * 24 * H, last: now - (i % 10) * 12 * H, peak: 10 + (i % 90), runs: 1 + (i % 40), slang: (i % 100) / 100,
      srcs: { [`src${i % srcs}`]: 1 + (i % 5), [`src${(i + 3) % srcs}`]: 1 },
      samples: Array.from({ length: 6 }, (_, j) => sample(i, j)),
      hist: Array.from({ length: 32 }, (_, j) => [now - (32 - j) * 3 * H, Math.round(((i + j) % 17) * 10) / 10]),
    };
  }
  const snap = {
    generatedAt: now,
    stats: { signals: 4200, sourcesUp: srcs, sourcesTotal: srcs },
    sources,
    terms: Array.from({ length: terms }, (_, i) => ({ k: `w${i}`, t: word(i), lang: lexicon[`w${i}`].lang, score: 100 - Math.floor(i / 2), vel: 0.4, status: 'surge', badges: ['surge', 'spread'], spread: 4, srcs: ['src1', 'src2'], first: now - 5 * H, hl: 6, samples: [sample(i, 0)] })),
    analysis: { stats: { reviewed: 4200 }, events: Array.from({ length: 30 }, (_, i) => ({ title: `Important event number ${i} affecting infrastructure`, categoryLabel: '社会インフラ', impact: 90 - i, attention: null, priorityBand: 'unknown-attention', discoveryPriority: 100 - i, at: now - H, status: '単独観測・真偽未検証', sourceCount: 2, publisherCount: 2, caution: '重要度は自動推定です。', evidence: [{ source: 'src1', title: `Important event number ${i}`, url: `https://news.example.com/articles/2026/11/${i}/important-event-affecting-infrastructure`, ts: now - H }] })) },
    streams: Object.fromEntries(sources.map((s, i) => [s.id, Array.from({ length: per }, (_, j) => ({ x: `Headline ${i}-${j}: something happened in the community and people are discussing it`, u: `https://example.com/${i}/${j}/a-long-path-for-this-headline-to-look-realistic`, c: 'ctx', sc: 10, ts: now }))])),
  };
  const meta = { history: Array.from({ length: 40 }, (_, i) => ({ at: now - i * 3 * H, top: [0, 1, 2, 3, 4, 5, 6, 7].map((x) => word(x + i)) })) };
  const aiSnap = {
    generatedAt: now,
    stats: { signals: 3000, aiSignals: 2400, sourcesUp: 19, sourcesTotal: 19 },
    sources: Array.from({ length: 19 }, (_, i) => ({ id: `a${i}`, label: `AI src ${i}`, fam: 'community', famLabel: 'コミュニティ', ok: true, count: 50, ms: 500 })),
    themes: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, label: `テーマ${i}`, heat: 100 - i * 9, z: 0.6, spark: [1, 2, 3], top: [{ id: 'e0', name: 'Model 0', hype: 100 }] })),
    top: Array.from({ length: ai }, (_, i) => ({
      rank: i + 1, prevRank: i, id: `e${i}`, name: `Model ${i}`, cat: 'model', catLabel: 'モデル', org: 'Lab', hype: 100 - i, attention: 3.2, z: 0.8, breadth: 4,
      fams: { community: 0.9, news: 0.8, japan: 0.7, models: 0.5 }, n: 30, status: 'rising', first: now - 20 * H, themes: ['agents'],
      spark: Array.from({ length: 24 }, (_, j) => j / 4), about: 'オープンに公開された大型の言語モデル。コーディングとエージェント作業に強い。', why: '話題の中心は「新たな発表・公開」。開発者コミュニティ・海外メディア 9 社・日本で同時に話題になっている。',
      angle: '新登場・発表', events: ['launch', 'try'], quote: { t: `Model ${i} is out and it's a big deal`, src: 'hackernews', pub: '' },
      facts: [{ fam: 'news', label: '海外報道 9媒体（Reuters・Bloomberg・CNBC ほか）' }, { fam: 'community', label: 'Hacker News 3件・最大 812pt' }, { fam: 'japan', label: 'はてブ 4件・最大 420 users' }],
      arts: [{ type: 'model', id: `lab/model-${i}`, url: `https://huggingface.co/lab/model-${i}` }],
      ev: Array.from({ length: 8 }, (_, j) => ({ t: `Model ${i} headline ${j}: what developers think after a week of testing it`, u: `https://news.ycombinator.com/item?id=${4000000 + i * 10 + j}`, src: 'hackernews', fam: 'community', c: '812 points', ts: now - j * H, tag: '使ってみた・解説' })),
    })),
  };
  return { ai: aiSnap, snap, lexicon, meta };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = makeStressData();
  const start = performance.now();
  const full = buildAllCopy(data);
  const compact = await buildCompact(data);
  for (const [label, bytes] of [
    ['全文 Markdown', Buffer.byteLength(full.all)],
    ['観測 JSON', compact.originalBytes],
    ['コピー（Base64）', Buffer.byteLength(compact.text)],
    ['保存（gzip）', compact.gzip.length],
  ]) console.log(`${label}: ${bytes.toLocaleString()} バイト`);
  console.log(`生成時間: ${Math.round(performance.now() - start)} ms`);
}
