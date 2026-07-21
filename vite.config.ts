import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.config";

export default defineConfig({
  plugins: [crx({ manifest })],
  build: {
    rollupOptions: {
      // reader.htmlはmanifest.jsonのどのフィールドからも参照されない
      // （chrome.tabs.create()で動的に開くページのため）ため、CRXJSが
      // 自動検出できない。明示的なエントリポイントとして追加する。
      input: {
        reader: "src/reader/reader.html",
      },
    },
  },
});
