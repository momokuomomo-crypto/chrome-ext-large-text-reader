# 老眼・弱視向け拡大リーダー

ページの本文を抽出し、大きな文字・広い行間で読みやすく表示するChrome
拡張機能（Manifest V3）。

[ai-council v2](https://github.com/momokuomomo-crypto/ai-council_v2)の
会合で検討・承認された
[稟議書](https://github.com/momokuomomo-crypto/ai-council-output/blob/master/chrome-extension-ideas/稟議書_Chrome拡張機能アイデア.md)
をもとに、
[ai-build-council](https://github.com/momokuomomo-crypto/ai-build-council)
のワークフローで設計・実装した。

## 主な機能

- `activeTab + scripting.executeScript`の都度実行型。常駐
  content_script・広範なhost_permissionsは使わず、ツールバークリック／
  右クリックメニュー操作時にのみ対象タブへ抽出スクリプトを注入する
- `document.cloneNode(true)`で複製したDOMに対し`@mozilla/readability`で
  本文を抽出し、新規タブのリーダー画面へ表示する
- Readabilityの出力は未信頼HTMLとして扱い、DOMPurifyで厳格な
  allowlistサニタイズ（`data:image/svg+xml`除外・URL再検証フック等）を
  行ってから挿入する
- `chrome.storage.session`＋`chrome.alarms`の周期実行でTTL（30分）管理
  し、文字サイズ・行間・白背景/黒背景（WCAG AA準拠）を操作できる

## セットアップ

```bash
npm install
npm run build
```

`chrome://extensions` でデベロッパーモードを有効にし、
「パッケージ化されていない拡張機能を読み込む」で`dist/`を選択する。

## 開発

```bash
npm run dev         # 開発用ビルド（watch）
npm run typecheck
npm run lint
npm run test         # 単体・統合テスト（Vitest, sinon-chrome）
npm run build        # 本番ビルド
```

## ディレクトリ構成

```
src/
  background/index.ts        # Service Worker（注入・保存・TTL掃除）
  content/
    extract-article.ts        # DOM非依存のReadability抽出ロジック
    extractor.iife.ts          # ISOLATED worldへ注入するエントリポイント
  reader/
    reader.html/.ts/.css        # リーダー画面（文字サイズ・配色操作）
    sanitize.ts                  # DOMPurifyサニタイズパイプライン
  shared/types.ts, messages.ts
tests/
  unit/                          # 抽出ロジック・サニタイズ攻撃fixtureのテスト
  integration/                    # background/index.tsの統合テスト（sinon-chrome）
```

## 収益化方法

無料（ポートフォリオ用途）。

## 将来の拡張案

- 読み上げ機能（Web Speech API）

出典：[稟議書_Chrome拡張機能アイデア.md（項目13）](https://github.com/momokuomomo-crypto/ai-council-output/blob/master/chrome-extension-ideas/稟議書_Chrome拡張機能アイデア.md)

## 開発の経緯

[ai-build-council](https://github.com/momokuomomo-crypto/ai-build-council)
のゲート付きワークフロー（独立設計→設計査読→実装→テスト→固定diffの
独立実装レビュー→修正→記録）で設計・実装した。

設計査読の段階で、「`chrome.storage.session`（ブラウザプロセス終了時に
消える領域）を次回起動時にTTL掃除する」という当初案が自己矛盾している
ことが判明し、`chrome.alarms`による同一セッション内の周期実行へ変更した。

実装レビュー（Codex CLI＋Claude Agent並列）では、**両者が独立に**
`chrome.alarms`を使用しているのに`manifest.config.ts`の`permissions`に
`"alarms"`が抜けている致命的な不備を発見した。他にも、保存失敗を
「容量超過」と区別せず既存記事を削除してしまう不具合、注入失敗時の
フォールバックがさらに失敗するとタブが永久にロックされる不具合などを
発見し、いずれも修正した。
