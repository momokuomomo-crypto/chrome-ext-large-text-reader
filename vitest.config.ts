import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// crx({ manifest }) を使うvite.config.tsとは別に、テスト専用のvite設定を持つ。
// @crxjs/vite-pluginはマニフェスト/複数エントリポイントのビルド処理を行うため、
// テスト実行時には不要かつ干渉しうる。
//
// 本番コードは動的注入用スクリプトのパス解決に`?script`インポート
// （CRXJSが提供）を使うが、CRXJSプラグイン自体はここに無いため、素の
// Viteはこのサフィックスを無視して実物のスクリプトを本当に評価して
// しまう（姉妹拡張chrome-ext-site-readability-presetsの実装中に、
// backgroundテストがjsdomの既定URL宛の意図しない副作用で汚染される形で
// 発覚した）。`?script`終わりのインポートを仮想モジュール（ただの文字列
// export）に差し替えて防ぐ。
const stubCrxjsScriptImports: Plugin = {
  name: "stub-crxjs-script-imports",
  // enforce: "pre"が必須（既定の順序だとvite-node内部のTS解決が先に
  // 走ってしまい、このプラグインのresolveIdへ到達する前にクエリ文字列
  // 抜きの実ファイルパスとして解決されてしまうため）。
  enforce: "pre",
  resolveId(id) {
    if (id.includes("?script")) {
      return `\0virtual:stub-script:${id}`;
    }
    return null;
  },
  load(id) {
    if (id.startsWith("\0virtual:stub-script:")) {
      return "export default '__stub_extractor_script.js';";
    }
    return null;
  },
};

export default defineConfig({
  plugins: [stubCrxjsScriptImports],
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
  },
});
