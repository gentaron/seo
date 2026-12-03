# Undercurrent（アンダーカレント）

> **2026-12-03 から観測の取得・公開を停止中 (deny-by-default)。** 第三者のデータは、所有者が許諾を確認して
> 権利台帳 (`netlify/lib/data_rights.json`) に登録したものだけを扱う。現在の許諾は 0 件なので、以下に書いた
> 機能はすべて 451 を返す。公開しているのは自前のページと `/api/compliance` だけ。詳細は [COMPLIANCE.md](COMPLIANCE.md)。

**世界のニッチ潮流＆ネットスラング大全。**
SNS やコミュニティを 3 時間ごとに自動で巡回して、「半日経ったら全部入れ替わっている」レベルの話題や新語を拾い出し、フィード形式で流します。拾った語は自動で台帳に蓄積され、そのまま **ネットスラング大全** になります。

- **全部無料**：Netlify 無料プラン（Functions／Scheduled Functions／Blobs）だけで動き、使う API もすべてキー不要
- **依存はほぼゼロ**：フロントは素の ES Modules、サーバ側は `@netlify/blobs` だけ
- **検索しなくても全部見える**：Google トレンドのように、開いた瞬間に「いま伸びているもの」が一覧で並ぶ（キーワード入力は不要）

---

## 1. 何を観測しているか（14 ソース・すべて無料）

| 媒体 | 取り方 | 役割 |
| --- | --- | --- |
| 🦋 Bluesky | 公開 AppView の `getTrends` / `getTrendingTopics` | 英語圏 SNS のトレンド |
| 🐘 Mastodon | mastodon.social / mstdn.jp / fosstodon / mas.to の `trends/tags`（7 日分の利用履歴つき） | 連合 SNS のタグの伸び |
| 🥑 Misskey.io | `hashtags/trend`（直近のチャートつき） | 日本語圏ネット文化の震源 |
| 👽 Reddit | OutOfTheLoop・GenZ・copypasta など 16 サブレの *rising* | 英語スラングの発生源 |
| 📕 Urban Dictionary | `words_of_the_day` | 英語スラングの一次ソース |
| 🧌 Know Your Meme | RSS | ミームの台帳 |
| 📺 ニコニコ動画 | 毎時ランキング RSS | 日本のネットミーム |
| 🔖 はてなブックマーク | 人気＋新着 RSS | 日本語圏で読まれている話題 |
| 🟧 Hacker News | Algolia API（front page＋伸びている Show HN） | 技術系のニッチ |
| 🦞 Lobsters | `hottest.json` | 濃いめの技術コミュニティ |
| 🐙 GitHub | 直近 48 時間に作られて星を集めているリポジトリ | 技術系の新語・新ツール |
| 🐭 Lemmy | lemmy.world の *Active* | Reddit の代わりになる連合コミュニティ |
| 📈 Google Trends | 日本・米国の RSS | **主流の基準**（ここにしか出ない語は減点） |
| 📚 Wikipedia | ja/en の閲覧数上位 | **主流の基準** |

1 つのソースが落ちても全体は止まりません。「観測網」タブと `/api/health` で各ソースの状態を確認できます。

### 画面

- **トレンド一覧**（最初の画面）：Google トレンド風の表。地域（全世界／日本／英語圏）・期間（4h／24h／48h）・カテゴリ・並び順で絞り込み、行をクリックで詳細
- **潮流フィード**：同じデータを SNS のタイムライン風に表示
- **スラング大全**／**生データ**／**ネタ帳**／**観測網**

## 2. 仕組み

```
[Scheduled Function: collect]  3 時間ごと（cron 0 */3 * * *）
   │
   ├─ sources.js   14 ソースを並列取得（制限時間を超えたソースは切り捨て）
   ├─ mine.js      語の候補を掘り出す
   │                 ・ソースが示しているトピック名やハッシュタグ
   │                 ・本文：「」『』【】で囲まれた語／日本語は Intl.Segmenter で分かち書きして複合語を組み直す
   │                   （推し|活 → 推し活、ヤバ|み → ヤバみ）／英語は固有名詞の連続と 1〜3 語の組み合わせ
   │                 ・表記ゆれをまとめる（aura farming = #aurafarming = aura-farming）
   │                 ・長い語の一部としてしか出てこない短い語は外す（skibidi toilet があれば toilet は消す）
   ├─ score.js     採点し、台帳を更新
   └─ Netlify Blobs  latest（最新スナップショット）／lexicon（大全）／meta（履歴）
                   │
[フロント] ── /api/feed ・ /api/term ・ /api/lexicon ・ /api/rss ・ /api/history
```

### スコアの中身

| 指標 | 意味 |
| --- | --- |
| 熱量 | ソースの重み × そのソース内での反応の順位 × 新しさ × ソース自身が示す勢い。1 つのソースで何度出ても上限で頭打ち |
| 拡散 | いくつのソースにまたがって出ているか（3 つ以上で 🌊） |
| 伸び率 | 台帳に記録した過去の平均（指数移動平均）に比べて、今回どれだけ伸びたか（0.8 以上で 🔥） |
| 新しさ | 初めて観測してからの経過時間で減る（12 時間以内は 🌱） |
| スラング度 | 造語っぽい形（〜構文／〜界隈／〜沼／-maxxing／-core／-pilled など）と、スラング系ソースに出ているかで推定 |
| 主流ネタの減点 | Google Trends や Wikipedia の上位**にしか**出ていない語は ×0.45 |

状態の判定：🌱 誕生（初観測から 12 時間以内）／🔥 急騰／🌊 拡散／🧟 再燃（1 日以上消えたあと再び出現）／🥀 失速。
大全では、3 日間観測されなかった語に 💀 死語 が付きます。

> 立ち上げ直後の数回（半日ほど）は過去データがないので、ほぼ全部が 🌱 になります。観測を重ねるほど「いつも出ている語」が自然に沈み、本当に新しい語が浮かぶようになります。

## 3. Netlify へのデプロイ

1. このリポジトリを Netlify に繋ぐ（**Add new site → Import an existing project**）
2. ビルド設定は `netlify.toml` に書いてあるので、そのまま **Deploy**
3. 環境変数は不要。Blobs も設定なしで使えます
4. 開いてみる：最初のアクセスで 1 回観測が走ります（10 秒以内で終わるよう制限時間付き）。以降は 3 時間ごとに Scheduled Function が自動で更新します

```bash
# CLI で入れる場合
npm i -g netlify-cli
netlify login
netlify init
netlify deploy --build --prod
```

- Scheduled Functions が動くのは**本番デプロイ（Published deploy）だけ**です。プレビューでは動きません
- 無料枠の消費は「1 日 8 回の定期観測＋閲覧」なので、Functions の月間上限にはまず届きません
- 観測の間隔を変えるときは、`netlify/functions/collect.mjs` の `schedule` と `netlify/lib/score.js` の `RUN_INTERVAL_H` を揃えてください

## 4. API

| エンドポイント | 内容 |
| --- | --- |
| `GET /api/feed?lang=ja\|en&status=new\|surge\|spread\|cool\|revival&limit=` | 最新スナップショット（語・スコア・推移・用例・ソースの状態・各ソースの生データ） |
| `GET /api/term?k=<語>` | 語の詳細（推移・用例・出たソース＋Urban Dictionary／Wikipedia の意味） |
| `GET /api/lexicon?q=&lang=&stage=newborn\|alive\|fading\|dead&sort=recent\|peak\|first\|slang\|runs\|alpha&page=` | ネットスラング大全。`format=csv` を付けると CSV（Excel 用 BOM 付き）で出力 |
| `GET /api/rss?lang=&min=` | 最新の潮流を RSS 2.0 で配信 |
| `GET /api/history` | 観測ごとの上位語の履歴 |
| `POST /api/refresh` | 手動で観測（クールダウン 15 分・全ユーザー共通） |
| `GET /api/health?src=reddit,misskey` | 各ソースへの接続確認（直近 10 分の結果を共有。`src` は絞り込みのみ。→ 14 章） |
| `POST /api/mcp` | MCP 窓口（Claude / ChatGPT のコネクタ用。→ 13 章） |

## 5. ローカル開発

```bash
npm install
npm run serve:mock   # 疑似データで UI を確認（オフラインで動く。24 時間ぶんの観測を先に流し込む）
npm run serve        # 実際のソースに接続（結果は .netlify/local-blobs/ に保存）
npm run observe      # ターミナルで 1 回観測して上位を表示（-- --mock / -- --json）
npm test             # 単体テスト・Function テスト（ネットワーク不要）
npm run uicheck      # Playwright による UI の動作確認（serve:mock を起動した状態で）
```

## 6. 構成

```
netlify/
  functions/  collect（定期観測）· feed · term · lexicon · rss · history · refresh · health
  lib/        sources（14 ソースの取得処理）· mine（語の掘り出し）· score（採点と台帳）
              pipeline（観測 1 回分の処理）· store（Blobs／ファイル／メモリ）· text · feedparse · http
public/       index.html · assets/app.js · assets/app.css（フィード／大全／生データ／ネタ帳／観測網）
scripts/      build · devserver · mock-web（疑似データ）· observe · uicheck
test/         node:test
```

## 7. 注意

- 各ソースの公開情報をもとにした**推定**です。仕様の変更やアクセス制限（特に Reddit は、クラウドからのアクセスを弾くことがあります）で一部のソースが止まることがあります。止まったソースはそのまま飛ばされ、「観測網」タブに理由が出ます
- 公開 API に接続するときは、正直な User-Agent（`UndercurrentBot/1.0`）を名乗ります
- ネタ帳はブラウザの localStorage にだけ保存されます

## 8. ライセンス

MIT

---

## 9. 世界の情勢（重要度分析）

新しい「世界の情勢」タブは、SNS 上の話題量と社会的な影響可能性を別々に表示する補助的な観測画面です。

- 公開見出しからサイバー安全保障・社会インフラ・地政学・金融・政策・科学技術の話題を抽出します。GitHub の宣伝文はニュース証拠にしません。
- 同一媒体の同一 URL を追跡パラメーターを除いて重複排除し、クラック・チート等を装った疑わしい GitHub 配布物をスコア計算から除外します。生データは監査用に保持します。
- 「Windows」「Mode」などの一般語が GitHub の単一媒体だけで検出された場合は、トレンドランキングから除きます。
- 同じ記事 URL やよく似た見出しを集約し、発見された媒体数と原典へのリンクを表示します。媒体数は裏付けの独立性を証明するものではありません。
- 推定影響度は分野の暫定的な重み、異なる媒体での観測数と鮮度から求めます。0〜100 点は予測精度や真偽確率ではありません。
- すべての情勢カードに「真偽未検証」を明記し、推測・疑惑・時点依存表現に注意文を追加します。
- 定期収集3時間ごと、既存のスラング大全、トレンド一覧、ネタ帳、RSS、APIを維持します。/api/feed のスナップショットは v:2 に更新し analysis フィールドを追加します。
- 追加 API キーや LLM は不要です。

制約：既存の観測対象は独立した報道機関や公的な一次資料の照合網ではないため、自動的な真偽判定、誤報の訂正追跡、世界の全ニュースの網羅はできません。意味の近い別事件が同一グループとしてまとまる可能性もあります。分析はあくまで手がかりで、元情報を確認してください。

---

## 10. AI Pulse（`/ai/`）— いま本当に流行っている AI

トップのナビ右端の **✦ AI Pulse** から開く、AI・テック専用のトレンドページです。毎時 20 分に自動観測します（`netlify/functions/ai-collect.mjs`）。

### 観測網（19 媒体・約 45 フィード、すべて無料・キー不要）

| 層 | 媒体 |
| --- | --- |
| コミュニティ | Hacker News（48h 人気＋AI 語の横断検索 8 本）／Reddit（AI 系 16 サブレの今日のトップ＋hot）／Lobsters／DEV／Mastodon／Bluesky |
| コード | GitHub（直近 7 日・2 日に作られて星を集めるリポジトリ、1 日あたりの星） |
| モデル | Hugging Face トレンドモデル・Spaces |
| 研究 | Hugging Face Daily Papers |
| 報道 | Google News（米・英・印）＋ TechCrunch／The Verge／Ars Technica／VentureBeat／MIT Tech Review／WIRED／The Decoder／MarkTechPost／ITmedia AI+ |
| 日本 | Google News 日本／はてブ テクノロジー／Zenn／Qiita |
| プロダクト | Product Hunt |
| 検索・関心 | Wikipedia 閲覧数（en/ja 上位 1000）／Google トレンド（米・日・英・印） |

### 選び方（`netlify/lib/ai/engine.js`）

1. **そろえる**：媒体ごとに単位が違う反応量を媒体内パーセンタイルへ。HN・Reddit は経過時間あたりの票、GitHub は 1 日あたりの星で “速度” も評価。媒体ごとの半減期で新しさを減衰
2. **名寄せ**（`lexicon.js`）：「Claude Opus 4.5」「GPT-5.1 Codex」「DeepSeek-V3.2」「Qwen3-VL」など版つきの名前を 20 の “家族” 正規表現で正規化。企業・製品・概念 100 余の辞書（日本語表記込み、Cursor／Grok などの一般語は AI 文脈でのみ照合）。長い一致の内側の短い一致は数えない
3. **成果物の動的照合**：HF のモデル名・GitHub のリポジトリ名・論文名（「名前: 副題」）を正規化し、別媒体の見出しに出たら同じものとして束ねる（AI の語を含まない見出しでも拾える）
4. **新語の発見**：辞書に無い固有名詞（CamelCase・型番・引用）が 2 層以上・3 シグナル以上・1/3 以上 AI 文脈で出たら「新出」として昇格
5. **重ねる**：同じ層の中は noisy-OR で頭打ち、層をまたぐほど超加法的に加点。過去の観測の EWMA 平均・分散からの z 値（勢い）、証拠の数によるベイズ的縮小、傘の語（OpenAI・生成AI など）の割り引き

### キーワードの文脈（`netlify/lib/ai/describe.js`）

各キーワードに 3 つの説明を付けます（LLM 不使用・根拠の見出しから決定的に生成）。

- **これは何？**：辞書 130 余の説明、版つきモデル名は家族ごとの説明（例：Claude Opus → 最上位版）、HF モデル・GitHub リポジトリ・論文はメタデータから
- **なぜいま？**：根拠の見出しを 12 の「出来事の型」（新たな発表・性能比較・オープン公開・使ってみた・資金/買収・規制/訴訟・障害/安全性・料金・賛否・提携・人事・研究）に分類し、どの層で広がっているかと合わせて文章化
- **切り口**：ランキング行のラベル（例「新登場・発表」）と、代表的な見出し 1 本

状態：急浮上（36 時間以内に初観測・複数層）／急騰（z ≥ 1.5）／上昇（z ≥ 0.5）／定着／失速（z ≤ −0.8）。

### API

| エンドポイント | 内容 |
| --- | --- |
| `GET /api/ai?cat=model\|agent\|product\|opensource\|research\|infra\|company\|concept\|emerging&limit=` | 上位 60・テーマ・観測網の状態（根拠リンク・層ごとの熱量・推移つき） |
| `POST /api/ai-refresh` | 手動で観測（クールダウン 10 分） |

保存先は既存と同じ Blobs ストアの `ai-latest`／`ai-ledger`（既存のキーとは独立）。`npm run serve:mock` では AI Pulse も 18 回分の疑似観測が入った状態で起動します。

## 11. 重要情報レーダー（v2）

- 初期画面は重要情報レーダー。SNSの注目度ランキングは参考タブに分離し、ティッカーも重要事象のみ。
- arXiv（数論・数理物理・AI）、NASA、CISA、FRBの公開フィードを追加。これらは人気スコアの母集団に混ぜない。接続失敗は観測網に表示。
- 推定影響度は分野と重大性を示す語で評価し、媒体数・注目度・真偽とは独立。70点未満はレーダーから除外。低注目（URL一致した現観測のトレンドスコア最大45以下）には25点、注目度未計測には10点の発見優先加点。いずれも編集上の暫定値で、世界全体の人気度ではない。
- 同一URLの観測を束ねる。研究成果の主張が明示された限定的なGitHubリポジトリは未検証の研究手がかりとして扱う。単なる配布宣伝は従来通り除外。
- 真偽未検証を維持。低優先のSNSトレンド・スラング・生データは既存タブ/APIに残す。研究プレプリントやリポジトリは査読・証明確認済みではない。

---

## 12. オールコピー（`/all/`）

重要情報レーダー・AI Pulse・SNS トレンド・スラング大全・生データ・履歴・観測網をまとめて書き出します。可逆圧縮は観測スナップショット・台帳・辞書データを JSON として保持します。コピーしたテキストはページの「圧縮データを復元」から JSON に戻せます。ダウンロードした `.json.gz` は `gzip -dc` でも展開できます。AI にそのまま貼り付けるときは「全文 Markdown」やグループ単位のコピーを使えます。

| エンドポイント | 内容 |
| --- | --- |
| `GET /api/allcopy` | 件数とカード 30 件ずつ。 `group`・`offset` で続き、`q` で全項目を検索 |
| `GET /api/allcopy?format=compact` | 形式ヘッダー付きの gzip + Base64 テキスト |
| `GET /api/allcopy?format=gzip` | 可逆圧縮 JSON ファイル |
| `GET /api/allcopy?format=md` | 全文 Markdown。 `group`・`q` を指定すると該当する全件 |
| `GET /api/export` | 従来のセクションごとの Markdown（JSON） |
| `GET /api/export?format=md` | 従来の Markdown 1 本 |

`node scripts/stress-allcopy.mjs` でデータ量、`npm run serve:mock -- --stress` で本番規模相当の画面を確認できます。

## 13. MCP（Claude / ChatGPT から直接読む）

オールコピーを貼り付ける代わりに、AI のチャットから観測データを直接取りに行けます。
`POST /api/mcp` が MCP（Model Context Protocol、Streamable HTTP）の窓口です。依存パッケージなし・読み取り専用・キー不要（無料プランのまま）。

| 接続先 | 手順 |
| --- | --- |
| Claude（claude.ai / デスクトップ） | 設定 → コネクタ → カスタムコネクタを追加 → URL に `https://seoaiweb.netlify.app/api/mcp` |
| Claude Code | `claude mcp add --transport http undercurrent https://seoaiweb.netlify.app/api/mcp` |
| ChatGPT | 設定 → コネクタ（開発者モード）→ 作成 → 同じ URL・認証なし |

| ツール | 内容 |
| --- | --- |
| `undercurrent_allcopy` | オールコピーの全文 Markdown。`format=index` で目次、`group`・`q` で絞り込み |
| `undercurrent_feed` / `undercurrent_ai_pulse` / `undercurrent_intelligence` | 潮流 / AI Pulse / 世界の出来事（未検証） |
| `undercurrent_lexicon` / `undercurrent_term` / `undercurrent_history` | スラング台帳 / 語の詳細 / 過去の潮流 |
| `undercurrent_unified` | QAIZ との統合観測（別々の箱のまま） |
| `search` / `fetch` | ChatGPT のコネクタ・Deep Research 用（`term:<語>` / `group:<ID>`） |

長い結果は黙って切らず、末尾に `char_offset` の続き位置を書きます。中身は既存の API ハンドラを内部で呼ぶだけなので、画面と同じデータ・同じ免責になります。

結果は `<untrusted-data>` で囲みます（SNS やスラングの用例に書かれた指示に AI が従わないように）。本文 64 KiB・バッチ 16 件・接続元 IP ごとに毎分 60 要求までです（インスタンス単位のベストエフォート）。

## 14. セキュリティ

| 対象 | 守り方 |
| --- | --- |
| 画面 | `netlify.toml` で CSP（`script-src 'self'` のみ・`object-src 'none'`・`form-action 'self'`）・HSTS・`nosniff`・`X-Frame-Options` |
| API の応答 | `nosniff` を付ける。MCP は `default-src 'none'` の CSP も |
| `GET /api/health` | 直近 10 分の診断結果を返すだけ。古ければロックを取れた 1 本だけが診断し直す。`?src=` は絞り込みのみ。その場で診断するには `Authorization: Bearer <REFRESH_TOKEN>`（16 文字以上、Netlify の環境変数） |
| 観測の実行ロック | Netlify Blobs の条件付き書き込み（ETag）で取る。同時の手動観測が 2 本走らない |
| `POST /api/refresh`・`/api/ai-refresh` | 画面のボタンから使うので認証なし。全員共通のクールダウン（15 分・10 分）と実行ロックで連打を吸収 |
| CI | Actions はコミット SHA で固定、Dependabot が更新。`detect-secrets` で秘密情報の混入を検査 |

確実なレート制限は CDN 側の役目です。Netlify のダッシュボードで `/api/mcp`・`/api/health` に IP 単位の制限ルールを置けるかは、設定時点のプランの案内で確認してください。

<!-- ecosystem:begin (自動生成: gentaron/infocollect の ecosystem/registry.json から。手で直さない) -->

## つながり

gentaron のリポジトリ群のうち **発信パイプライン** の一つ。Undercurrent — 世界のニッチ潮流・重要情報観測。

- **同じ島**: [IDEAZ](https://github.com/gentaron/IDEAZ)、[genesisvault](https://github.com/gentaron/genesisvault)、[Gentarog](https://github.com/gentaron/Gentarog)、[VAIZ](https://github.com/gentaron/VAIZ)、[SAIZ](https://github.com/gentaron/SAIZ)、[genimage](https://github.com/gentaron/genimage)

全体の地図 → [ecosystem](https://github.com/gentaron/infocollect/blob/HEAD/ecosystem/README.md)

<!-- ecosystem:end -->
