/*
 * Undercurrent の静的ページ用スクリプト。自前の API を読む。
 * API の文字列はテキストノードとしてしか入れない (HTML として解釈させない)。
 */
(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else n.setAttribute(k, String(v));
    }
    for (const k of kids.flat()) {
      if (k === null || k === undefined || k === false) continue;
      n.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return n;
  }
  async function getJson(path) {
    const res = await fetch(path, { cache: "no-store", headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
  }
  function fail(target, err) {
    target.replaceChildren(el("p", { class: "muted" }, `読み込めませんでした (${err.message})。時間をおいて再読み込みしてください。`));
  }
  const badge = (status) => el("span", { class: `badge ${status}` }, {
    cleared: "許諾確認済み", unverified: "未確認 (停止)", blocked: "停止", open: "公開中", closed: "停止中",
  }[status] ?? status);
  const USED = { trends: "潮流", ai: "AI Pulse", definitions: "語の定義", unified: "統合観測" };

  let cache = null;
  const compliance = () => (cache ??= getJson("/api/compliance"));

  async function renderStatus() {
    const box = $("#status");
    if (!box) return;
    try {
      const r = await compliance();
      const own = ["/api/sources", "/api/compliance", "/api/mcp"];
      const open = (r.summary?.surfacesOpen ?? []).filter((p) => !own.includes(p));
      box.replaceChildren(el("p", {}, open.length
        ? `許諾を確認したデータによる公開面: ${open.join(", ")}`
        : `潮流・ネットスラング・AI Pulse・世界の出来事は、すべて停止中です (許諾を確認したデータ源: ${r.summary?.cleared ?? 0} 件)。`));
    } catch (e) { fail(box, e); }
  }

  async function renderRights() {
    const box = $("#rights");
    if (!box) return;
    try {
      const r = await compliance();
      const s = r.summary ?? {};
      box.replaceChildren(
        el("div", { class: "notice" },
          el("p", {}, `登録しているデータ源 ${s.sources ?? 0} 件のうち、所有者が許諾を確認したもの: ${s.cleared ?? 0} 件。`),
          el("p", {}, `公開中の API: ${(s.surfacesOpen ?? []).join(", ") || "なし"}`),
          el("p", { class: "muted small" }, `台帳の更新日: ${r.registryUpdatedAt ?? "—"} / 方針: ${r.policy ?? "—"}`),
        ),
        el("h2", {}, "データ源"),
        el("div", { class: "table-wrap" },
          el("table", {},
            el("thead", {}, el("tr", {}, ["データ源", "状態", "用途", "取得", "公開", "確認日"].map((h) => el("th", {}, h)))),
            el("tbody", {}, (r.sources ?? []).map((x) => el("tr", {},
              el("td", {}, x.name),
              el("td", {}, badge(x.licenseStatus)),
              el("td", {}, (x.usedFor ?? []).map((u) => USED[u] ?? u).join(", ")),
              el("td", {}, x.effective?.collect ? "可" : "停止"),
              el("td", {}, x.effective?.publish ? "可" : "停止"),
              el("td", {}, x.reviewedAt ?? "未確認"),
            ))),
          ),
        ),
        el("h2", {}, "機能ごとの確認"),
        el("ul", { class: "plain" }, Object.entries(r.features ?? {}).map(([k, f]) =>
          el("li", {}, badge(f.status), " ", el("strong", {}, k)))),
        el("h2", {}, "公開面 (API)"),
        el("div", { class: "table-wrap" },
          el("table", {},
            el("thead", {}, el("tr", {}, ["パス", "内容", "状態", "理由"].map((h) => el("th", {}, h)))),
            el("tbody", {}, (r.surfaces ?? []).map((x) => el("tr", {},
              el("td", {}, el("code", {}, x.path)),
              el("td", {}, x.label),
              el("td", {}, badge(x.open ? "open" : "closed")),
              el("td", { class: "small" }, (x.reasons ?? []).join(" / ") || "—"),
            ))),
          ),
        ),
      );
    } catch (e) { fail(box, e); }
  }

  async function prepareObservationFilter() {
    const select = $("#observation-topic");
    if (!select) return;
    const box = $("#observation-cards");
    const count = $("#observation-count");
    const topics = { economy: "政策・経済", technology: "技術", science: "科学", trade: "貿易・物流", energy: "エネルギー・資源" };
    try {
      const feed = await getJson("/api/observations");
      if (feed.schema !== "research.observations/1" || !Array.isArray(feed.items)) throw new Error("invalid observation feed");
      const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
      if (today > feed.expiresOn) {
        count.textContent = `確認期限切れ · 最終確認 ${feed.reviewedOn}`;
        return;
      }
      const filter = () => {
        const rows = feed.items.filter((row) => select.value === "all" || row.category === select.value);
        count.textContent = `${rows.length}件 · 資料確認 ${feed.reviewedOn}`;
        box.replaceChildren(...rows.map((row) => {
          const url = new URL(row.url);
          const link = url.protocol === "https:" && !url.username && !url.password
            ? el("a", { href: url.href, rel: "noreferrer" }, row.publisher + "の原典") : null;
          const state = row.state === "published" ? "公表済み" : row.eventEndOn < today ? "結果未確認" : "予定";
          return el("article", { class: "card" },
            el("p", { class: "small muted" }, `${topics[row.category]} · ${state}`),
            el("h3", {}, row.title), el("p", {}, row.summary),
            el("dl", {}, el("dt", {}, "次に確認すること"), el("dd", {}, row.nextCheck)), link);
        }));
      };
      select.closest(".topic-filter").hidden = false;
      select.addEventListener("change", filter);
      filter();
    } catch {
      count.textContent = "公開観測を取得できません。時間をおいて再読み込みしてください。";
    }
  }

  prepareObservationFilter();
  async function renderSourceDirectory() {
    const root = $("#source-directory");
    if (!root) return;
    const form = $("#source-filter");
    const category = $("#source-category");
    const query = $("#source-query");
    const previous = $("#source-prev");
    const next = $("#source-next");
    const result = $("#source-results");
    const status = $("#source-status");
    const size = 6;
    let serial = 0;
    let current = 0;
    let nextOffset = null;
    let applied = {};

    const sourceLink = (entry) => {
      const url = new URL(entry.url);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("invalid source link");
      return el("a", { href: url.href, rel: "noreferrer" }, entry.publisher);
    };

    async function load(offset) {
      const request = ++serial;
      previous.disabled = next.disabled = true;
      result.setAttribute("aria-busy", "true");
      try {
        const params = new URLSearchParams({ ...applied, limit: String(size), offset: String(offset) });
        const data = await getJson("/api/sources?" + params);
        if (request !== serial) return;
        if (data.mode !== "primary-links") throw new Error("unknown directory");
        if (category.options.length === 1) {
          for (const topic of data.categories) {
            category.append(el("option", { value: topic.id }, `${topic.label}（${topic.count}）`));
          }
        }
        form.hidden = false;
        current = data.offset;
        nextOffset = data.nextOffset;
        previous.disabled = current === 0;
        next.disabled = nextOffset === null;
        status.textContent = data.items.length
          ? `${data.total}件中 ${current + 1}〜${current + data.items.length}件 · 確認 ${data.reviewedOn}`
          : "該当する資料がありません。";
        const names = new Map(data.categories.map((topic) => [topic.id, topic.label]));
        result.replaceChildren(...data.items.map((entry) => el("article", { class: "card" },
          el("p", { class: "small muted" }, `${names.get(entry.category)} · ${entry.region}`),
          el("h3", {}, sourceLink(entry)),
          el("p", {}, entry.coverage),
        )));
      } catch {
        if (request !== serial) return;
        result.replaceChildren();
        status.textContent = "資料一覧を表示できません。下のJSONリンクで確認できます。";
      } finally {
        if (request === serial) result.removeAttribute("aria-busy");
      }
    }

    const filter = () => {
      applied = { category: category.value, q: query.value.trim() };
      load(0);
    };
    form.addEventListener("submit", (event) => { event.preventDefault(); filter(); });
    category.addEventListener("change", filter);
    previous.addEventListener("click", () => load(Math.max(0, current - size)));
    next.addEventListener("click", () => { if (nextOffset !== null) load(nextOffset); });
    await load(0);
  }

  renderSourceDirectory();
  renderStatus();
  renderRights();
})();
