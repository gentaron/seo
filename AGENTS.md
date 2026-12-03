# seo — AI 作業メモ

Undercurrent — 世界のニッチ潮流・重要情報観測

## 権利台帳 (最優先)

- 第三者のデータは `netlify/lib/data_rights.json` で所有者が許諾を確認したものだけを使う (deny-by-default)。
  **エージェントは台帳を cleared にしない。** 調べた結果は `notes` に書くまで
- 新しいデータ源は `unverified` で台帳に登録し、新しい API は `netlify/lib/rights.js` の `SURFACES` に足して
  `export default withCompliance('/api/<name>', handler)` で包む。関門を迂回するコードを書かない
- 検証は `npm test` と `npm run build`。詳細は `COMPLIANCE.md`

<!-- ecosystem:begin (自動生成: gentaron/infocollect の ecosystem/registry.json から。手で直さない) -->

## エコシステム（このリポジトリの外側）

- 役割: Undercurrent — 世界のニッチ潮流・重要情報観測（発信パイプライン）
- 上流（ここが受け取るもの）: なし
- 下流（ここが渡すもの）: なし
- 渡しているもの（produces）の形を変えるときは、下流のリポジトリ名をコミットメッセージに書き、壊さない移行にする。
- 調べ物は MCP の `infocollect-kb` を先に使う（`kb_search` / `kb_context`。毎日の AI 情報・論文・リリース・過去記事・全リポジトリの役割が入っている）。出典の URL を必ず添える。
- 大きな作業は MCP の `forge` で小さなカードに割り、無料のエージェントに配る（`forge_add_cards`）。マージは人が承認する。
- 進め方: 方向づけ → 作業ループ → 判断の記録 → 更新 → 完了。完了の前に、このリポジトリの検証コマンドが通ることを確かめる。
- 全体の地図: https://github.com/gentaron/infocollect/blob/HEAD/ecosystem/README.md

<!-- ecosystem:end -->
