/**
 * uicheck.mjs — ブラウザでの UI スモークテスト（任意実行）
 *
 *   node scripts/devserver.mjs --mock &   # 別ターミナルで
 *   node scripts/uicheck.mjs              # SHOT_DIR=dir を付けるとスクショ保存
 *
 * 自前のページ (トップ・方法論・権利台帳・規約類) を PC 幅とスマホ幅で開き、JS エラー・CSP 違反・
 * 横スクロール・停止表示・451 の扱いを検出する。playwright が無ければスキップ。
 * 旧画面 (潮流・AI Pulse・オールコピー) は legacy/public/ に退避していて配信しない。
 */

const BASE = process.env.BASE_URL || 'http://localhost:8888';
const SHOT_DIR = process.env.SHOT_DIR || '';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  try {
    // グローバル導入（NODE_PATH）の playwright は ESM の import では解決されないので require で拾う
    const { createRequire } = await import('node:module');
    ({ chromium } = createRequire(import.meta.url)('playwright'));
  } catch {
    console.log('[uicheck] playwright が見つかりません。スキップします。');
    process.exit(0);
  }
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, locale: 'ja-JP', colorScheme: 'dark', deviceScaleFactor: SHOT_DIR ? 2 : 1 });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));

const results = [];
const check = (name, cond, detail = '') => {
  results.push(!!cond);
  console.log(`${cond ? '  ok' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const shot = async (name) => SHOT_DIR && page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: false });


const PAGES = ['/', '/methodology', '/philosophy', '/rights', '/legal/', '/legal/terms', '/legal/privacy', '/legal/disclaimer', '/legal/contact'];
for (const [label, vp] of [['pc', { width: 1360, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
  await page.setViewportSize(vp);
  for (const p of PAGES) {
    errors.length = 0;
    const res = await page.goto(BASE + p, { waitUntil: 'networkidle' });
    check(`${label} ${p} 200`, res?.status() === 200, String(res?.status()));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${label} ${p} 横スクロールなし`, overflow <= 1, `${overflow}px`);
    check(`${label} ${p} JS エラーなし`, errors.length === 0, errors.join(' | '));
    check(`${label} ${p} フッターに規約への導線`, await page.locator('footer a[href="/legal/terms"]').count() === 1);
    await shot(`${label}${p.replace(/\//g, '_') || '_'}`);
  }
}
await page.goto(BASE + '/', { waitUntil: 'networkidle' });
check('トップに停止の告知', /停止しています/.test(await page.locator('.notice.stop').innerText()));
check('トップの状態表示が台帳を読めた', /停止中|公開面/.test(await page.locator('#status').innerText()));
await page.goto(BASE + '/rights', { waitUntil: 'networkidle' });
check('権利台帳の表が出る', (await page.locator('#rights tbody tr').count()) >= 20);
const feed = await page.request.get(BASE + '/api/feed');
check('/api/feed は 451', feed.status() === 451, String(feed.status()));

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n[uicheck] ${results.length - failed}/${results.length} ok`);
process.exit(failed ? 1 : 0);
