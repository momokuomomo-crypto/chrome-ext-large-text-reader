import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "./package.json";

export default defineManifest({
  manifest_version: 3,
  name: "老眼・弱視向け拡大リーダー",
  description: "ページの本文を抽出し、大きな文字・広い行間で読みやすく表示します。",
  version: pkg.version,
  permissions: ["activeTab", "scripting", "contextMenus", "storage", "alarms"],
  icons: { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" },
  action: {
    default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" },
    default_title: "拡大リーダーで開く",
  },
  background: { service_worker: "src/background/index.ts", type: "module" },
  content_security_policy: {
    extension_pages:
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https: http:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none';",
  },
});
