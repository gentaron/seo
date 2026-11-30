/**
 * オールコピー — 固まらないコピー
 *
 *   - 画面用の JSON は軽い（巨大な文字列を含まない）。コピー本文は形式ごとにテキストで別取得
 *   - 選んだ形式の本文は先に読み込んでおき、ボタンを押した瞬間にそのまま書き込む（ブラウザ内で組み立てない）
 *   - カードは 30 件ずつ描画（スラング大全は数千語あるので先頭だけ。コピー本文には全部入る）
 *   - 「完全」は数百万字になりうるのでダウンロード専用
 */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Number(n || 0).toLocaleString('ja-JP');
const man = (n) => (n >= 10000 ? `約${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万` : `約${fmt(n)}`);
const COPY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const BATCH = 30;
const PREVIEW_MAX = 12000;

const MODES = {
  compact: { label: '圧縮', url: '/api/allcopy?format=compact', note: '全項目を 1 件 1 行に。凡例＋略号、重複する見出しは 1 回だけ、URL は省略（媒体名は残す）。AI に貼るならこれ。' },
  links: { label: '圧縮＋リンク', url: '/api/allcopy?format=compact&links=1', note: '圧縮に、根拠・用例の短縮 URL を付けたもの。' },
  detail: { label: '詳細', url: '/api/allcopy?format=detail', note: '全部の見出し・用例・説明文と、スラング大全の全語の詳細まで。上限 100 万トークン。' },
  md: { label: '完全', url: '/api/allcopy?format=md', note: '画面の詳細をラベル・URL までそのまま。とても大きいのでダウンロード専用（コピーすると固まるため）。', download: true },
};

let view = null;
let query = '';
let mode = 'compact';
try {
  const saved = localStorage.getItem('uc.copymode');
  if (MODES[saved]) mode = saved;
} catch {
  /* 既定のまま */
}
const texts = {}; // mode → 本文
const loading = {}; // mode → Promise
const shown = {}; // group id → 描画済み件数

/* ---------------- 自前の Markdown（この API が出す書式だけ）を HTML に ---------------- */
function inline(text) {
  let h = esc(text);
  h = h.replace(/\[([^\]]+?)\]\((https?:\/\/[^)\s]+)\)/g, (m, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${t}</a>`);
  h = h.replace(/\\([\\`*_[\]|<>])/g, '$1').replace(/\\(&lt;|&gt;)/g, '$1');
  h = h.replace(/^([^:：<]{1,18})[:：]\s/, '<span class="k">$1：</span>');
  return h;
}
function renderMd(md) {
  const lines = md.split('\n').filter((l) => l.trim() && !l.startsWith('#### '));
  let html = '';
  let depth = 0;
  for (const line of lines) {
    const m = line.match(/^(\s*)- (.*)$/);
    if (!m) {
      while (depth) {
        html += '</li></ul>';
        depth -= 1;
      }
      html += `<p>${inline(line)}</p>`;
      continue;
    }
    const level = Math.floor(m[1].length / 2) + 1;
    if (level > depth) {
      while (depth < level) {
        html += '<ul>';
        depth += 1;
        if (depth < level) html += '<li>';
      }
    } else {
      html += '</li>';
      while (depth > level) {
        html += '</ul></li>';
        depth -= 1;
      }
    }
    html += `<li>${inline(m[2])}`;
  }
  while (depth) {
    html += '</li></ul>';
    depth -= 1;
  }
  return html;
}

/* ---------------- コピー（押した瞬間に書く） ---------------- */
function copyNow(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => legacyCopy(text));
  return Promise.resolve(legacyCopy(text));
}
function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
/** まだ本文が届いていない時：iOS でもユーザー操作の中で書けるよう、Promise を渡す */
function copyLater(promise) {
  if (window.ClipboardItem && navigator.clipboard?.write) {
    const item = new ClipboardItem({ 'text/plain': promise.then((t) => new Blob([t], { type: 'text/plain' })) });
    return navigator.clipboard.write([item]).then(() => true, () => promise.then((t) => copyNow(t)));
  }
  return promise.then((t) => copyNow(t));
}

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2400);
}
function flash(btn) {
  btn.classList.add('is-done');
  if (!btn.classList.contains('ac-all')) {
    btn.dataset.label ||= btn.innerHTML;
    btn.innerHTML = '✓ コピー済み';
  }
  clearTimeout(btn._t);
  btn._t = setTimeout(() => {
    btn.classList.remove('is-done');
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }, 1600);
}

/* ---------------- 本文の取得（先読み） ---------------- */
function loadText(m) {
  if (texts[m] != null) return Promise.resolve(texts[m]);
  if (!loading[m]) {
    loading[m] = fetch(MODES[m].url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => {
        texts[m] = t;
        if (m === mode) updateDock();
        return t;
      })
      .catch((err) => {
        delete loading[m];
        throw err;
      });
  }
  return loading[m];
}

/* ---------------- 絞り込み ---------------- */
const matches = (it) => !query || `${it.title}\n${it.md}`.toLowerCase().includes(query);
function filteredText() {
  const its = view.groups.flatMap((g) => g.items.filter(matches));
  if (mode === 'md' || mode === 'detail') return `#絞り込み「${query}」${its.length}件\n\n${its.map((i) => i.md).join('\n\n')}\n`;
  return `${view.legend}\n#絞り込み「${query}」${its.length}件\n${its.map((i) => i.c || i.md).join('\n')}\n`;
}

/* ---------------- 表示 ---------------- */
function updateDock() {
  const sz = view.sizes;
  const key = { compact: 'compact', links: 'links', detail: 'detail', md: 'full' };
  for (const m of Object.keys(MODES)) {
    const s = sz[key[m]];
    $(`#m-${m}`).textContent = `${man(s.tokens)}tok`;
  }
  for (const b of $$('#mode [data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === mode));
  const s = sz[key[mode]];
  const ratio = sz.full.tokens / Math.max(1, s.tokens);
  $('#mode-note').textContent = `${MODES[mode].note}${mode !== 'md' ? `（完全版の 1/${ratio.toFixed(ratio >= 10 ? 0 : 1)}）` : ''}${mode === 'detail' && sz.detail.truncated ? ` 上限を超えた ${sz.detail.truncated} 行は省略。` : ''}`;

  const btn = $('#copy-all');
  const total = view.groups.reduce((a, g) => a + g.count, 0);
  btn.classList.toggle('is-wait', !MODES[mode].download && !query && texts[mode] == null);
  if (query) {
    const n = view.groups.reduce((a, g) => a + g.items.filter(matches).length, 0);
    $('#copy-all-label').textContent = `表示中の ${fmt(n)} 件をコピー`;
    $('#copy-all-meta').textContent = '絞り込み結果だけ';
    btn.disabled = n === 0;
  } else if (MODES[mode].download) {
    $('#copy-all-label').textContent = '完全版をダウンロード';
    $('#copy-all-meta').textContent = `${fmt(s.chars)} 字 · ${man(s.tokens)}トークン · .md`;
    btn.disabled = false;
  } else {
    $('#copy-all-label').textContent = `全部コピー（${fmt(total)}件）`;
    $('#copy-all-meta').textContent = `${MODES[mode].label} · ${man(s.tokens)}トークン · ${fmt(s.chars)}字${texts[mode] == null ? ' · 準備中…' : ''}`;
    btn.disabled = false;
  }
  $('#download').disabled = false;
  if ($('#preview').open) renderPreview();
}

function renderPreview() {
  const pre = $('#preview-text');
  if (query) {
    pre.textContent = filteredText().slice(0, PREVIEW_MAX);
    return;
  }
  if (MODES[mode].download) {
    pre.textContent = '完全版は大きすぎるので、ここには表示しません（ダウンロードで開けます）。';
    return;
  }
  const t = texts[mode];
  if (t == null) {
    pre.textContent = '読み込み中…';
    loadText(mode).then(renderPreview, () => (pre.textContent = '読み込めませんでした'));
    return;
  }
  pre.textContent = t.length > PREVIEW_MAX ? `${t.slice(0, PREVIEW_MAX)}\n\n…（ここまで。全体 ${fmt(t.length)} 字はコピー／ダウンロードに入ります）` : t;
}

function card(it) {
  return `<article class="ac-it" id="it-${it.id}">
    <div class="ac-it__top"><h3>${esc(it.title)}${it.meta ? `<span class="ac-it__meta">${esc(it.meta)}</span>` : ''}</h3>
    <button class="ac-btn" type="button" data-copy-item="${it.id}" aria-label="${esc(it.title)} をコピー">${COPY_SVG}コピー</button></div>
    <div class="ac-body">${renderMd(it.md)}</div>
  </article>`;
}

function renderGroup(g) {
  const list = g.items.filter(matches);
  const n = shown[g.id] || BATCH;
  const sec = document.getElementById(`g-${g.id}`);
  $('.ac-list', sec).innerHTML = list.length ? list.slice(0, n).map(card).join('') : '<p class="ac-empty">該当なし</p>';
  const rest = list.length - n;
  $('.ac-more', sec).innerHTML = rest > 0 ? `<button class="pill" type="button" data-more="${g.id}">さらに ${Math.min(BATCH, rest)} 件表示（残り ${fmt(rest)}）</button>` : '';
  const hidden = g.count - g.items.length;
  $('.ac-rest', sec).textContent = hidden > 0 && !query ? `ほか ${fmt(hidden)} 件は画面には出していませんが、コピー本文にはすべて入っています。` : '';
  sec.hidden = Boolean(query) && list.length === 0;
  $('.ac-g__n', sec).textContent = query ? `${list.length} 件ヒット` : `${fmt(g.count)} 件`;
}

function render() {
  $('#jump').innerHTML = view.groups.map((g) => `<a href="#g-${g.id}">${esc(g.label)} <b>${fmt(g.count)}</b></a>`).join('');
  $('#groups').innerHTML = view.groups
    .map(
      (g) => `<section class="ac-g" id="g-${g.id}" aria-labelledby="gh-${g.id}">
        <div class="ac-g__head">
          <div><h2 id="gh-${g.id}">${esc(g.label)}<small class="ac-g__n"></small></h2><p class="ac-g__note">${esc(g.note)}</p></div>
          ${g.count ? `<button class="ac-btn" type="button" data-copy-group="${g.id}">${COPY_SVG}このグループをコピー</button>` : ''}
        </div>
        <div class="ac-list"></div>
        <div class="ac-more"></div>
        <p class="ac-rest"></p>
      </section>`,
    )
    .join('');
  for (const g of view.groups) renderGroup(g);
  const t = new Date(view.generatedAt);
  $('#stamp').textContent = `${t.toLocaleString('ja-JP')} 時点 · ${view.groups.map((g) => `${g.label} ${fmt(g.count)}件`).join(' · ')}`;
  updateDock();
}

async function load() {
  try {
    const res = await fetch('/api/allcopy', { headers: { Accept: 'application/json' } });
    const body = await res.json();
    if (!body.ok) throw new Error(body.error || `HTTP ${res.status}`);
    view = body;
    render();
    if (!MODES[mode].download) loadText(mode).catch(() => {}); // 先読み
  } catch (err) {
    $('#groups').innerHTML = `<p class="ac-empty">読み込めませんでした（${esc(err.message || err)}）。時間をおいて再読み込みしてください。</p>`;
    $('#stamp').textContent = '';
  }
}

function download(text, name) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileName = (m) => `undercurrent-allcopy-${m}-${new Date().toISOString().slice(0, 10)}.${m === 'md' ? 'md' : 'txt'}`;

/* ---------------- 操作 ---------------- */
$('#copy-all').addEventListener('click', async () => {
  if (!view) return;
  const btn = $('#copy-all');
  if (query) {
    const t = filteredText();
    if (await copyNow(t)) {
      flash(btn);
      toast(`${fmt(t.length)} 字をコピーしました`);
    } else toast('コピーできませんでした');
    return;
  }
  if (MODES[mode].download) {
    window.location.href = MODES[mode].url; // ブラウザ側で組み立てずにそのまま保存
    return;
  }
  const ready = texts[mode];
  const ok = ready != null ? await copyNow(ready) : await copyLater(loadText(mode));
  if (ok) {
    flash(btn);
    toast(`${fmt((texts[mode] || '').length || view.sizes[mode === 'links' ? 'links' : mode].chars)} 字をコピーしました`);
  } else toast('コピーできませんでした。もう一度押してください');
});

$('#download').addEventListener('click', async () => {
  if (!view) return;
  if (query) return download(filteredText(), fileName(`${mode}-filtered`));
  if (MODES[mode].download) {
    window.location.href = MODES[mode].url;
    return;
  }
  download(await loadText(mode), fileName(mode));
});

document.addEventListener('click', async (ev) => {
  const more = ev.target.closest('[data-more]');
  if (more) {
    const g = view.groups.find((x) => x.id === more.dataset.more);
    shown[g.id] = (shown[g.id] || BATCH) + BATCH;
    renderGroup(g);
    return;
  }
  const gi = ev.target.closest('[data-copy-group]');
  const ii = ev.target.closest('[data-copy-item]');
  if (!gi && !ii) return;
  let text;
  let label;
  if (gi) {
    const g = view.groups.find((x) => x.id === gi.dataset.copyGroup);
    const its = g.items.filter(matches);
    text = mode === 'md' || mode === 'detail' ? `## ${g.label}\n\n${its.map((i) => i.md).join('\n\n')}\n` : `${view.legend}\n■${g.label}\n${its.map((i) => i.c || i.md).join('\n')}\n`;
    label = `「${g.label}」${its.length} 件`;
    if (g.count > g.items.length && !query) label += '（画面に出ている分）';
  } else {
    const it = view.groups.flatMap((g) => g.items).find((x) => x.id === ii.dataset.copyItem);
    text = mode === 'md' || mode === 'detail' || !it.c ? it.md : it.c;
    label = `「${it.title}」`;
  }
  const btn = gi || ii;
  if (await copyNow(text)) {
    flash(btn);
    toast(`${label}をコピーしました`);
  } else toast('コピーできませんでした');
});

$('#mode').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-mode]');
  if (!b || !view) return;
  mode = b.dataset.mode;
  try {
    localStorage.setItem('uc.copymode', mode);
  } catch {
    /* 保存できなくても動く */
  }
  if (!MODES[mode].download) loadText(mode).catch(() => {});
  updateDock();
});

$('#preview').addEventListener('toggle', () => {
  if ($('#preview').open && view) renderPreview();
});

let timer;
$('#q').addEventListener('input', (ev) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    query = ev.target.value.trim().toLowerCase();
    if (!view) return;
    for (const g of view.groups) renderGroup(g);
    updateDock();
  }, 180);
});

$('#theme').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('uc.theme', JSON.stringify(next));
  } catch {
    /* 保存できない環境では何もしない */
  }
});

load();
