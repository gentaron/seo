/**
 * build.mjs — Netlify のビルドステップ
 *
 * バンドラは使わない（フロントは素の ES Modules、Functions は Netlify の esbuild）。
 * ここでは「壊れたまま公開されない」ための検証と、日付の入る生成物だけを作る。
 */

import { readdir, writeFile, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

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

async function writeSitemap() {
  const now = new Date().toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemap.org/schemas/sitemap/0.9">
  <url>
    <loc>${SITE_URL}/</loc>
    <lastmod>${now}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${SITE_URL}/ai/</loc>
    <lastmod>${now}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>0.9</priority>
  </url>
</urlset>
`.replace('www.sitemap.org', 'www.sitemaps.org');
  await writeFile(join(root, 'public/sitemap.xml'), xml, 'utf8');
}

async function writeRobots() {
  const txt = `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  await writeFile(join(root, 'public/robots.txt'), txt, 'utf8');
}

/** ブラウザ用スクリプトは import できない（document 参照）ので構文だけ検査する */
async function checkBrowserSyntax() {
  const { execFileSync } = await import('node:child_process');
  for (const f of ['public/assets/app.js', 'public/assets/ai.js', 'public/assets/ai-theme.js', 'public/assets/allcopy.js']) {
    execFileSync(process.execPath, ['--check', join(root, f)], { stdio: 'inherit' });
  }
  await readFile(join(root, 'public/index.html'), 'utf8');
  await readFile(join(root, 'public/ai/index.html'), 'utf8');
  await readFile(join(root, 'public/all/index.html'), 'utf8');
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
 * 本番ビルドでは HTML 内の /assets/*.js|css に ?v=<コミット> を付け、
 * 1 時間キャッシュされた古いスクリプトが新しい HTML と混ざらないようにする（Netlify 上でだけ実行）
 */
async function stampAssets() {
  const ref = process.env.COMMIT_REF;
  if (!ref) return 0;
  const v = ref.slice(0, 8);
  const pages = ['public/index.html', 'public/ai/index.html', 'public/all/index.html'];
  let n = 0;
  for (const rel of pages) {
    const path = join(root, rel);
    let html;
    try {
      html = await readFile(path, 'utf8');
    } catch {
      continue;
    }
    const next = html.replace(/(\/assets\/[\w.-]+\.(?:js|css))(\?v=[\w]+)?(?=["'])/g, (m, url) => {
      n += 1;
      return `${url}?v=${v}`;
    });
    await writeFile(path, next, 'utf8');
  }
  return n;
}

const modules = await verifyModules();
const stamped = await stampAssets();
await checkBrowserSyntax();
await writeSitemap();
await writeRobots();
const info = await writeBuildInfo();

console.log(`[build] verified ${modules.length} modules`);
console.log(`[build] asset versions stamped: ${stamped}`);
console.log(`[build] site url: ${SITE_URL}`);
console.log(`[build] ${JSON.stringify(info)}`);
