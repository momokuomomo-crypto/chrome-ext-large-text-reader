# ai-build-council 実行記録：老眼・弱視向け拡大リーダー

- run-id: `20260721-1735-large-text-reader`
- 対象リポジトリ: `chrome-ext-large-text-reader`
- ワークフロー: Stage0〜Stage7（design→review→implementation→Test Gate A→
  独立実装レビュー×2（Codex CLI＋Claude Agent、並列）→指摘処理・
  Test Gate B→commit/push）

## 概要

`activeTab + contextMenus + scripting.executeScript`の都度実行型
Chrome拡張機能（Manifest V3）。常駐content_script・広範な
host_permissionsは使わず、クリック時にのみ対象タブへ抽出スクリプトを
注入する。`@mozilla/readability`で本文を抽出し、`chrome.storage.session`
＋`chrome.alarms`によるTTL管理付きでリーダータブへ表示する。
DOMPurifyによる厳格なサニタイズパイプラインでXSSを防ぐ。

## テスト結果

- Test Gate A（Stage4）：30/30件成功、tsc・eslint・vite build成功
- Test Gate B（Stage6後）：36/36件成功、tsc・eslint・vite build成功
- ビルド後`dist/manifest.json`の`web_accessible_resources`が、CRXJSの
  `*.iife.ts`命名規則によるビルドで実際のファイル
  （`src/content/extractor.iife.js`、固定パス・非ハッシュ）を正しく
  参照することを確認済み。

## Stage5 独立実装レビューと対応

固定diff（`review/implementation-review/input.patch`）に対し、Codex CLI
（新規セッション）とClaude Agent（isolated context）の2系統で並列レビュー
を実施した。両者とも「要修正」判定で、**独立に同一のblocker**
（`manifest.config.ts`に`chrome.alarms`使用に必要な`"alarms"`権限が
欠落しており、TTL周期掃除が実機で機能しない）を発見した。詳細な検証・
裁定は
[decisions/stage5-implementation-review-decisions.md](../../.ai-build-council/runs/20260721-1735-large-text-reader/decisions/stage5-implementation-review-decisions.md)
に記録した。

主な修正内容：

- manifestに`"alarms"`権限を追加
- 注入失敗時、フォールバックのタブ作成自体が失敗してもロックを必ず
  解除するよう修正
- 保存失敗を「容量超過」と「その他のエラー」に区別し、容量超過時のみ
  既存記事を退避するよう修正
- TTL周期掃除アラームを`onStartup`でも再確立するよう修正
  （Chrome再起動でアラームが失われる可能性への対策）
- `GET_ARTICLE`の`NOT_FOUND`を「表示期限が切れました」画面に統一
- メッセージハンドラに想定外例外へのフェイルセーフを追加し、リーダー
  画面が無反応のまま留まる経路を無くした
- 拡張更新時の`contextMenus.create`重複IDエラーを`removeAll()`併用で解消
- タブごとの試行世代カウンタを追加し、15秒フェイルセーフのタイムアウト
  が新しい試行のロックを誤って解除しないよう修正
- 未使用のデッドコード（`ReaderPrefs`等）を削除

WontFix・注記のみとした指摘は理由付きでdecisionsファイルに記録済み
（DOMPurifyの許可タグは凍結設計どおり、`extractor.iife.js`固定パスは
実ビルドで確認済み、`role="banner"`は凍結設計どおり）。

## 未解決事項・既知の限界

- 15秒タイムアウト後に古い試行のEXTRACT_RESULTメッセージが遅れて到着
  した場合の完全な世代整合には、メッセージ自体への実行トークン付与が
  必要（完全対応は見送り、実害は限定的と判断）。
- E2E（実Chromeでの手動スモークテスト）は本runでは未実施。ストア公開前に
  実際の記事ページでの抽出成功率、DOMPurifyサニタイズ後の表示崩れ、
  WCAG AAコントラストの実測確認を推奨する。
