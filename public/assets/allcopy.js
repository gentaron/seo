/* オールコピーの閲覧・クリップボード操作 */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Number(n || 0).toLocaleString('ja-JP');
const kb = (n) => `${fmt(Math.round(n / 1024))} KiB`;
const COPY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const PREVIEW_MAX = 12000;
const ARCHIVE_HEADER = 'UC-ALLCOPY/1 gzip+base64';
let view;
let query = '';
let mode = 'compact';
let searchController;
let searching = false;
const texts = new Map();

try {
  if (localStorage.getItem('uc.allcopy.mode') === 'md') mode = 'md';
} catch {
  // ストレージにアクセスできない場合は既定の形式を使う。
}

function api(params = {}) {
  const search = new URLSearchParams(params);
  return `/api/allcopy${search.size ? `?${search}` : ''}`;
}
const selectedParams = () => query ? { format: 'md', q: query } : { format: mode };
const downloadUrl = (params) => api({ ...params, format: params.format === 'compact' ? 'gzip' : 'md', download: '1' });

async function fetchResponse(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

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

function prepareText(params) {
  const url = api(params);
  if (!texts.has(url)) {
    const entry = {};
    entry.promise = fetchResponse(url).then((r) => r.text()).then(
      (text) => {
        entry.text = text;
        return text;
      },
      (err) => {
        texts.delete(url);
        throw err;
      },
    );
    if (texts.size >= 6) texts.delete(texts.keys().next().value);
    texts.set(url, entry);
  }
  return texts.get(url);
}

function primeText() {
  if (view && !searching) prepareText(selectedParams()).promise.catch(() => {});
}

async function copyExport(params, btn) {
  const entry = prepareText(params);
  btn.disabled = true;
  try {
    let copied = false;
    if (entry.text != null) copied = await copyNow(entry.text);
    else if (window.ClipboardItem && navigator.clipboard?.write) {
      try {
        const blob = entry.promise.then((t) => new Blob([t], { type: 'text/plain' }));
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
        copied = true;
      } catch {
        await entry.promise;
        return toast('コピーの準備ができました。もう一度押してください。');
      }
    } else {
      await entry.promise;
      return toast('コピーの準備ができました。もう一度押してください。');
    }
    if (copied) {
      flash(btn);
      toast(`${fmt(entry.text.length)} 字をコピーしました`);
    } else {
      const fallback = $('#copy-fallback');
      const field = $('#copy-manual');
      field.value = entry.text;
      $('#copy-download').href = downloadUrl(params);
      fallback.showModal();
      field.select();
    }
  } catch {
    toast('コピーする本文を取得できませんでした。もう一度押してください。');
  } finally {
    btn.disabled = false;
    updateDock();
  }
}

function updateDock() {
  if (!view) return;
  const sizes = view.sizes;
  $('#m-compact').textContent = kb(sizes.compact);
  $('#m-md').textContent = `${fmt(sizes.full)} 字`;
  for (const b of $$('#mode [data-mode]')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === mode));
    b.disabled = Boolean(query) || searching;
  }
  $('#mode-note').textContent = query
    ? '絞り込み結果を Markdown でコピーします。'
    : mode === 'compact'
      ? `全観測データを可逆圧縮。ファイルは ${kb(sizes.gzip)}。コピーしたテキストは下の「圧縮データを復元」で JSON に戻せます。`
      : '詳細を Markdown でコピーします。AI などへテキストとして貼り付けられます。';

  const total = view.groups.reduce((a, g) => a + g.count, 0);
  $('#copy-all-label').textContent = query ? `検索結果をコピー（${fmt(total)}件）` : `全部コピー（${fmt(total)}件）`;
  $('#copy-all-meta').textContent = searching ? '検索中…' : query || mode === 'md' ? 'Markdown' : '可逆圧縮 · gzip + Base64';
  $('#copy-all').disabled = searching || Boolean(query && !total);
  $('#download').disabled = searching || Boolean(query && !total);
  if ($('#preview').open) renderPreview();
}

async function renderPreview() {
  const pre = $('#preview-text');
  const params = selectedParams();
  pre.textContent = '読み込み中…';
  try {
    const text = await prepareText(params).promise;
    if (api(params) !== api(selectedParams())) return;
    pre.textContent = text.length > PREVIEW_MAX ? `${text.slice(0, PREVIEW_MAX)}\n\n…（プレビューは先頭のみ）` : text;
  } catch {
    if (api(params) === api(selectedParams())) pre.textContent = '本文を読み込めませんでした。';
  }
}

function card(it) {
  return `<article class="ac-it" id="it-${it.id}">
    <div class="ac-it__top"><h3>${esc(it.title)}${it.meta ? `<span class="ac-it__meta">${esc(it.meta)}</span>` : ''}</h3>
    <button class="ac-btn" type="button" data-copy-item="${it.id}" aria-label="${esc(it.title)} をコピー">${COPY_SVG}コピー</button></div>
    <div class="ac-body">${renderMd(it.md)}</div>
  </article>`;
}

function renderGroup(g) {
  const sec = document.getElementById(`g-${g.id}`);
  $('.ac-list', sec).innerHTML = g.items.length ? g.items.map(card).join('') : '<p class="ac-empty">該当なし</p>';
  const rest = g.count - g.items.length;
  $('.ac-more', sec).innerHTML = rest > 0 ? `<button class="pill" type="button" data-more="${g.id}">さらに表示（残り ${fmt(rest)} 件）</button>` : '';
  sec.hidden = Boolean(query && !g.count);
  $('.ac-g__n', sec).textContent = `${fmt(g.count)} 件`;
}

function render() {
  $('#jump').innerHTML = view.groups.filter((g) => !query || g.count).map((g) => `<a href="#g-${g.id}">${esc(g.label)} <b>${fmt(g.count)}</b></a>`).join('');
  $('#groups').innerHTML = view.groups
    .map(
      (g) => `<section class="ac-g" id="g-${g.id}" aria-labelledby="gh-${g.id}">
        <div class="ac-g__head">
          <div><h2 id="gh-${g.id}">${esc(g.label)}<small class="ac-g__n"></small></h2><p class="ac-g__note">${esc(g.note)}</p></div>
          ${g.count ? `<button class="ac-btn" type="button" data-copy-group="${g.id}">${COPY_SVG}このグループをコピー</button>` : ''}
        </div>
        <div class="ac-list"></div>
        <div class="ac-more"></div>
      </section>`,
    )
    .join('');
  for (const g of view.groups) renderGroup(g);
  if (query && !view.groups.some((g) => g.count)) $('#groups').innerHTML = '<p class="ac-empty">該当なし</p>';
  const t = new Date(view.generatedAt);
  $('#stamp').textContent = `${t.toLocaleString('ja-JP')} 時点 · ${view.groups.map((g) => `${g.label} ${fmt(g.count)}件`).join(' · ')}`;
  updateDock();
}

async function load(nextQuery = '') {
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  searching = true;
  updateDock();
  try {
    const response = await fetchResponse(api(nextQuery ? { q: nextQuery } : {}), controller.signal);
    const body = await response.json();
    if (controller.signal.aborted) return;
    view = body;
    query = nextQuery;
    searching = false;
    render();
    primeText();
  } catch {
    if (controller.signal.aborted) return;
    searching = false;
    updateDock();
    if (view) toast('検索できませんでした。もう一度お試しください。');
    else {
      $('#groups').innerHTML = '<p class="ac-empty">データを取得できませんでした。ページを再読み込みしてください。</p>';
      $('#stamp').textContent = '';
    }
  }
}

$('#copy-all').addEventListener('click', () => copyExport(selectedParams(), $('#copy-all')));
$('#download').addEventListener('click', () => { window.location.href = downloadUrl(selectedParams()); });
$('#close-copy').addEventListener('click', () => $('#copy-fallback').close());
$('#copy-fallback').addEventListener('close', () => { $('#copy-manual').value = ''; });

$('#groups').addEventListener('click', async (ev) => {
  if (!view || searching) return;
  const more = ev.target.closest('[data-more]');
  if (more) {
    const g = view.groups.find((x) => x.id === more.dataset.more);
    const currentView = view;
    more.disabled = true;
    try {
      const response = await fetchResponse(api({ group: g.id, q: query, offset: g.items.length }));
      const page = await response.json();
      if (view !== currentView || searching) return;
      g.items.push(...page.groups[0].items);
      g.count = page.groups[0].count;
      renderGroup(g);
    } catch {
      toast('残りの項目を取得できませんでした。');
    } finally {
      more.disabled = false;
    }
    return;
  }
  const group = ev.target.closest('[data-copy-group]');
  if (group) return copyExport({ format: 'md', group: group.dataset.copyGroup, q: query }, group);
  const button = ev.target.closest('[data-copy-item]');
  if (!button) return;
  const item = view.groups.flatMap((g) => g.items).find((it) => it.id === button.dataset.copyItem);
  if (await copyNow(item.md)) {
    flash(button);
    toast(`「${item.title}」をコピーしました`);
  } else toast('コピーできませんでした。');
});

$('#mode').addEventListener('click', (ev) => {
  const button = ev.target.closest('[data-mode]');
  if (!button || !view) return;
  mode = button.dataset.mode;
  try {
    localStorage.setItem('uc.allcopy.mode', mode);
  } catch {
    // 保存できない場合も、現在の表示には反映する。
  }
  updateDock();
  primeText();
});

$('#preview').addEventListener('toggle', () => {
  if ($('#preview').open && view) renderPreview();
});

$('#restore-archive').addEventListener('click', async () => {
  const status = $('#restore-status');
  const input = $('#archive-input').value.trim();
  try {
    const newline = input.indexOf('\n');
    if (input.slice(0, newline).trim() !== ARCHIVE_HEADER) throw new Error('形式');
    const bytes = Uint8Array.from(atob(input.slice(newline + 1)), (c) => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const url = URL.createObjectURL(await new Response(stream).blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'undercurrent-allcopy.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'JSON を保存しました。';
  } catch {
    status.textContent = '復元できませんでした。圧縮テキストの先頭から末尾まで貼り付けてください。';
  }
});

let timer;
$('#q').addEventListener('input', (ev) => {
  clearTimeout(timer);
  searchController?.abort();
  searching = true;
  updateDock();
  const next = ev.target.value.trim();
  timer = setTimeout(() => load(next), 180);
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
