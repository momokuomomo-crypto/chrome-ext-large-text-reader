import { describe, expect, it } from "vitest";
import manifestExport from "../../manifest.config";

interface StaticManifest {
  permissions?: string[];
  content_scripts?: unknown;
}

describe("manifest.config", () => {
  it("chrome.alarmsを使用するため、alarms権限を宣言している（Stage5指摘で修正）", async () => {
    const manifest = (await manifestExport) as unknown as StaticManifest;
    expect(manifest.permissions).toContain("alarms");
  });

  it("常駐content_scriptsを持たない（activeTab + scripting方式）", async () => {
    const manifest = (await manifestExport) as unknown as StaticManifest;
    expect(manifest).not.toHaveProperty("content_scripts");
  });
});
