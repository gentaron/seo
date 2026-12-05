# COMPLIANCE — 権利台帳と 3 つの関門

2026-12-03 から、Undercurrent は **deny-by-default** で動く。第三者のデータは、所有者 (人間) が
利用条件と許諾を確認して権利台帳に記録したものだけを取得・公開する。初期状態では
**どのデータ源も許諾していない** ので、潮流・ネットスラング大全・語の定義・AI Pulse・世界の出来事・
統合観測・オールコピー・RSS・書き出しは、取得も公開も止まっている。

公開しているのは自前の内容だけ: トップ・方法論・権利台帳・規約類 (`public/`) と `/api/compliance`。

蓄積済みのデータ (Netlify Blobs) は **消していない**。読み出し口を閉じただけ。観測パイプラインは
許諾された媒体が 1 つも無ければ錠にも保存領域にも触れずに終わるので、何も上書きされない。

背景は 2026-12-03 の国際法規制調査 (SNS・辞書サイト・報道の規約と著作権 / GDPR・APPI・PDPA /
EU AI Act 第 50 条)。

---

## 権利台帳 `netlify/lib/data_rights.json`

手で編集する台帳 (生成物ではない)。`netlify/lib/rights.js` が読む。

```json
{
  "id": "reddit",
  "hosts": ["www.reddit.com", "old.reddit.com"],   // 先頭が "." なら配下のサブドメイン全部
  "usedFor": ["trends", "ai"],                     // trends | ai | definitions | unified
  "licenseStatus": "blocked",                      // cleared | unverified | blocked
  "automatedAccess": "unknown",                    // allowed | prohibited | unknown
  "commercialUse": "unknown",
  "redistribution": "unknown",
  "mcpDistribution": "blocked",
  "reviewedAt": null, "reviewer": null, "evidence": []
}
```

コード側の出所 ID は `rights.js` の `ALIASES` で台帳の ID に寄せる (`hfmodels` → `huggingface` など)。

### 許諾の付け方 (所有者だけが行う)

1. 規約・契約・書面の許諾を読む。読んだ版の URL と日付を控える
2. `licenseStatus` を `cleared` にし、`reviewer`・`reviewedAt` (YYYY-MM-DD)・`evidence` を埋める。
   **どれかが欠ければ cleared と書いても通らない** (テストが検査する)
3. 許された用途だけ `allowed` にする: 取得 = `automatedAccess` / 公開 = 取得 + `redistribution` +
   `commercialUse` / MCP 配布 = 公開 + `mcpDistribution`
4. `npm test` を通す。`test/compliance.test.js` の「出荷時の状態」は、許諾を登録したら合わせて更新する

**AI エージェントやスクリプトは cleared にしない。** 調べた結果を `notes` に書くまで。

### 機能ごとの確認 `features`

| 名前 | 対象 | 開ける条件 |
|---|---|---|
| `personal-data` | 投稿者名・投稿の抜粋を含む表示 (feed・rss・export・lexicon・term・ai・allcopy・health) | 適法根拠・削除対応・規約の確認 |
| `ai-generated-text` | 機械生成の説明文・要約 (ai・allcopy・intelligence・unified) | 透明性表示 (EU AI Act 第 50 条) の実装と確認 |

## 3 つの関門

1. **取得**: `installEgressGuard()` が `globalThis.fetch` を包み、取得が許諾された出所のホスト以外への
   要求をネットワークに出す前に拒否する (`EgressBlockedError`)。全 Function の入口 (`withCompliance`) と
   定期観測 (`collect.mjs`・`ai-collect.mjs`) で入れる。`runPipeline` / `runAiPipeline` は許諾された媒体だけを回す
2. **公開**: `SURFACES` が公開面と依存する出所群・機能の対応表。**載っていないパスは常に 451**。
   止めた公開面は処理に入る前に `451 Unavailable For Legal Reasons` と理由・不足している出所を返す。
   手動更新 (`/api/refresh`・`/api/ai-refresh`) は認証より前に止める
3. **MCP**: 依存する公開面が MCP 配布まで許諾されていない道具は `tools/list` に出さず、呼ばせない。
   今出ているのは `undercurrent_rights` だけ

旧画面 (`/`・`/ai/`・`/all/` とその assets) は `legacy/public/` に退避し、配信していない
(`/ai/*`・`/all/*`・`/export/*` はトップへ 302)。

## 下流・連携への影響

- QAIZ は `/api/intelligence` を読んでいた → 451。QAIZ 側も同じ方針で止まっている
- `/api/unified` は QAIZ の `/api/feed` を読む → 両側とも 451
- 451 を「停止中」として扱い、古い値を新しいものとして表示しないこと。本文の形は変えていない

## 運用で残っていること (コードの外)

- 連絡先は GitHub Issue と note。専用のメールアドレスを用意できたら `public/legal/contact.html` を差し替える
- 著作権・個人情報保護・AI 規制の判断は、各国の専門家の確認を受けていない。このコードは
  「確認が済むまで出さない」ための仕組みであって、法的な助言ではない


## 公開境界の追加強化 (2026-12-03)

- 外向き通信は HTTPS の標準ポート・認証情報なしの URL のみ許容し、リダイレクトを自動追跡しない。
- 公開台帳は状態と確認日などの最小限の情報のみ。確認者の実名・契約書・内部メモ・秘密の証拠 URL は公開 Git にコミットしない。証拠はアクセス制限された場所に保管し、台帳には非機密の参照 ID を記録する。
- ビルド時に public/ のファイル名を明示的な許可リストで検査する。シンボリックリンクや未審査アセットを拒否する。許可済みファイルへのデータ混入を防ぐ内容レビューも別途必要。
- 旧データの再公開前に、取得時の許諾・保存権限・削除義務・由来を確認する。第三者の情報源を一件も cleared にしていない。
- 既存の Git 履歴、過去のデプロイ、プレビュー、CDN キャッシュ、ストレージのアクセス権はこの変更では消えない。別途監査・必要に応じて失効または適法な削除を行う。
- 独立した非公開研究環境を構築するときも、取得自体の権限が不明な出所は停止し続ける。公開環境から非公開ストレージへの読み取り権限は付与しない。

## キュレーション限定の公開審査 (2026-12-03)

目的は一般情報のキュレーションと記述的社会観測。投資助言、売買・保有推奨、投資戦略、勧誘・仲介を提供しない。すべての第三者データ公開面は、出所の許諾や旧機能の確認とは独立した `features["public-curation:<path>"]` を要求する。初期値は全て blocked。旧出力に含まれる投稿例、辞書定義、推奨・投資評価はそのまま公開しない。再設計された非推奨の出力について、適用法、データ権利、帰属、保存、個人情報、AI 透明性、利益相反、対象地域、公開キャッシュ、下流経路を運営者が確認し、必要に応じ専門家に相談する。単なる名称変更・免責・無料提供は審査の代替にならない。全法域への適法性の認証ではない。

参考: [Malaysia SC guidance](https://www.sc.com.my/resources/media/media-release/sc-issues-guidance-for-finfluencers)、[ESMA investment recommendations](https://www.esma.europa.eu/press-news/esma-news/requirements-when-posting-investments-recommendations-social-media)、[ASIC online financial discussion](https://www.asic.gov.au/regulatory-resources/financial-services/giving-financial-product-advice/discussing-financial-products-and-services-online)。

## 誠実性の実行条件

取得・保存・加工・公開・MCP 配布の必要性と権限は別々に確認する。確認者・確認日・証拠に加え、`reviewChecks` の全項目に運営者が確認した非機密の記録参照 ID を入れなければ関門は開かない。

出所: `necessity` (必要性・最小化)、`licenseScope` (用途別の権利範囲)、`storageAndDeletion` (保存期間と削除)、`processingAndDerivatives` (加工・派生物)、`privacyAndAttribution` (個人情報と帰属)。

機能・公開面: `necessity` (必要性)、`legalAndRights` (適用法・権利)、`provenanceAndAccuracy` (由来・鮮度・正確性・欠損)、`misinterpretationPrevention` (事実と仮説の分離、誤認・助言の防止)、`privacyAndTransparency` (個人情報・AI透明性・利益相反)、`correctionAndWithdrawal` (訂正・撤回・受付責任)、`distributionAndCache` (配布経路・キャッシュ失効)。

記録の存在は法的適合性を証明しない。規約変更、誤り、権利撤回を認識したら該当許諾を停止し、必要な訂正・撤回・キャッシュ失効を行う。実際の契約書・個人情報・機密 URL は記録しない。AI は審査を代行して cleared にしてはならない。

### 手動の一次資料観測ノート

トップに公的機関等の原典リンクと独自の短い説明・次の確認事項を手動で追加できる。公表済みの事実と予定を区別し、確認日を付け、予定の結果は公式発表に照らして更新する。外部の本文、写真、SNS投稿、株価等のデータをコピーしたり埋め込んだりしない。カードの分類はブラウザ内で行う。自動取得、保存、加工、再配布、MCPの許諾をこの運用から推定しない。

### 公開ディレクトリとMCP

`GET /api/sources`、`undercurrent_sources`、`search` / `fetch` の `source:<id>` は、編集した資料案内を返す。既定6件、最大12件。原典の本文、要旨、画像、モデルの重み、利用者の投稿、非公開の観測記録は取り込まない。MCPで旧データを扱う場合は既存の用途別審査を別途通す。

収集候補の審査は対象データ単位で行う。[OpenAlex](https://help.openalex.org/data/licenses/) は同サービス自体が提供するCC0データと関連論文の本文を区別する。[Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/rest-api-metadata-license-information/) は再利用できるDOI等の登録メタデータと、出版者等に権利が残る要旨を区別する。[Copernicus CDS](https://cds.climate.copernicus.eu/licences/terms-of-use-cds) は選ぶデータセットのライセンスも確認する。NASA等の公的機関でも第三者素材やロゴは別扱い。各項目の取得、保存、加工、帰属、訂正・削除、WebとMCPの配布条件について、台帳の所有者レビュー前に接続しない。

### QAIZへの期間限定の観測供給

`/api/observations` は手動で編集した公開観測ノートだけを配信する。公開画面も同じJSONを読む。Federation Aと `urn:gentaron:workload:a:seo` は来歴ラベル。承認の証明や認証トークンとして使わない。確認期限を過ぎた項目はQAIZで新着扱いしない。従来のAPI・MCPの停止条件と外部取得の権利審査は継続する。

### 継続公開で扱う情報と取り下げ

公開観測の本文は、発行事実・予定を編集者が短い自作文で記録し、原典と自分たちの次の確認点を添える。発行元が一般公開した一次ページにリンクし、有料壁・ログインを回避するURL、転載サイト、画像や表の埋め込み、本文・翻訳・要旨の転載は使わない。APIに出るのは専用の公開用フィールドだけで、下書き、内部の備考と原文データは出さない。確認期限が過ぎたら供給元APIも観測を返さず、取り下げる項目はデータの `withdrawn: true` で公開対象から外れる。原典の差し替え・訂正や権利の申し立ては公開ページの訂正窓口から受け付ける。QAIZ側には最大5分のキャッシュがある。

日本の[著作権法](https://laws.e-gov.go.jp/law/345AC0000000048) 第10条第2項は単なる事実の伝達を扱い、第12条・第12条の2は編集物・データベースも保護の対象として扱う。米国の[Copyright Officeの説明](https://www.copyright.gov/help/faq/faq-protect.html)も事実とその文章表現を区別する。マレーシアの[Copyright Act 1987](https://www.myipo.gov.my/wp-content/uploads/2025/09/Copyright-Act-1987-Act-332.pdf) 第7条は保護対象と表現の条件を定める。EUでは[リンクに関するSvensson判決](https://curia.europa.eu/jcms/upload/docs/application/pdf/2014-02/cp140020en.pdf)と[データベース指令第7条](https://eur-lex.europa.eu/eli/dir/1996/9/oj)を区別して扱う。日本・マレーシアを含む任意の地域での利用可否は、リンクの実態、各資料の表現、利用規約と用途で確認する。出典の記載だけで複製・再配布や継続収集を承認することはない。
