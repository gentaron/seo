/**
 * build.mjs — Netlify のビルドステップ
 *
 * バンドラは使わない（フロントは素の ES Modules、Functions は Netlify の esbuild）。
 * ここでは「壊れたまま公開されない」ための検証と、日付の入る生成物だけを作る。
 */

import { readdir, writeFile, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPublicBoundary } from './public-boundary.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_URL = process.env.URL || process.env.DEPLOY_PRIME_URL || 'https://undercurrent.netlify.app';

async function verifyModules() {
  const dirs = ['netlify/lib', 'netlify/functions'];
  const loaded = [];
  for (const dir of dirs) {
    let entries = [];
    try {
      entries = await readdir(join(root, dir));
    } catch {
      continue;
    }
    for (const file of entries) {
      if (!/\.(mjs|js)$/.test(file)) continue;
      const path = join(root, dir, file);
      await import(`file://${path}`);
      loaded.push(`${dir}/${file}`);
    }
  }
  return loaded;
}

/* 配信している自前のページ (旧画面は legacy/public/ に退避して配信しない) */
const PAGES = ['/', '/methodology', '/philosophy', '/rights', '/legal/', '/legal/terms', '/legal/privacy', '/legal/disclaimer', '/legal/contact'];
const HTML = ['public/index.html', 'public/methodology.html', 'public/philosophy.html', 'public/rights.html',
  ...['index', 'terms', 'privacy', 'disclaimer', 'contact'].map((f) => `public/legal/${f}.html`)];

async function writeSitemap() {
  const now = new Date().toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemap.org/schemas/sitemap/0.9">
  <url>
    <loc>${SITE_URL}/</loc>
    <lastmod>${now}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
${PAGES.filter((p) => p !== '/').map((p) => `  <url>
    <loc>${SITE_URL}${p}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`).join('\n')}
</urlset>
`.replace('www.sitemap.org', 'www.sitemaps.org');
  await writeFile(join(root, 'public/sitemap.xml'), xml, 'utf8');
}

async function writeRobots() {
  const txt = `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  await writeFile(join(root, 'public/robots.txt'), txt, 'utf8');
}

/** ブラウザ用スクリプトは import できない（document 参照）ので構文だけ検査する。HTML はインラインのコードを禁止 (CSP) */
async function checkBrowserSyntax() {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['--check', join(root, 'public/site.js')], { stdio: 'inherit' });
  for (const f of HTML) {
    const html = await readFile(join(root, f), 'utf8');
    if (/<script(?![^>]*\ssrc=)[^>]*>/i.test(html) || /<style[\s>]/i.test(html) || /\sstyle=/i.test(html) || /\son[a-z]+=/i.test(html)) {
      throw new Error(`${f}: インラインのスクリプト・スタイル・イベント属性は CSP で禁止している`);
    }
  }
}

async function writeBuildInfo() {
  const info = {
    builtAt: new Date().toISOString(),
    commit: (process.env.COMMIT_REF || 'local').slice(0, 7),
    branch: process.env.BRANCH || 'local',
    context: process.env.CONTEXT || 'local',
  };
  await writeFile(join(root, 'public/build-info.json'), JSON.stringify(info, null, 2), 'utf8');
  return info;
}

/**
 * 本番ビルドでは HTML 内の /site.js・/site.css に ?v=<コミット> を付け、
 * 1 時間キャッシュされた古いスクリプトが新しい HTML と混ざらないようにする（Netlify 上でだけ実行）
 */
async function stampAssets() {
  const ref = process.env.COMMIT_REF;
  if (!ref) return 0;
  const v = ref.slice(0, 8);
  const pages = HTML;
  let n = 0;
  for (const rel of pages) {
    const path = join(root, rel);
    let html;
    try {
      html = await readFile(path, 'utf8');
    } catch {
      continue;
    }
    const next = html.replace(/(\/site\.(?:js|css))(\?v=[\w]+)?(?=["'])/g, (m, url) => {
      n += 1;
      return `${url}?v=${v}`;
    });
    await writeFile(path, next, 'utf8');
  }
  return n;
}

checkPublicBoundary(root);
const modules = await verifyModules();
const stamped = await stampAssets();
await checkBrowserSyntax();
await writeSitemap();
await writeRobots();
const info = await writeBuildInfo();
checkPublicBoundary(root);

console.log(`[build] verified ${modules.length} modules`);
console.log(`[build] asset versions stamped: ${stamped}`);
console.log(`[build] site url: ${SITE_URL}`);
console.log(`[build] ${JSON.stringify(info)}`);
