import { describe, expect, it } from "vitest";
import { extractArticle } from "../../src/content/extract-article";

const PARAGRAPH =
  "これはテスト用の長文記事本文です。老眼・弱視の利用者でも読みやすいよう、" +
  "拡大表示・行間調整に対応した拡大リーダー機能の検証のために書かれています。" +
  "十分な長さのテキストが無いとReadabilityライブラリが記事として認識しない" +
  "ため、同じような文章を複数の段落にわたって繰り返し記述しています。";

function makeArticleDocument(): Document {
  const html = `
    <html lang="ja">
      <head><title>テスト記事のタイトル</title></head>
      <body>
        <nav><a href="/">ホーム</a><a href="/about">概要</a></nav>
        <article>
          <h1>テスト記事のタイトル</h1>
          <p class="byline">著者：テスト太郎</p>
          <p>${PARAGRAPH}</p>
          <p>${PARAGRAPH}</p>
          <p>${PARAGRAPH}</p>
          <p>${PARAGRAPH}</p>
        </article>
      </body>
    </html>
  `;
  return new DOMParser().parseFromString(html, "text/html");
}

function makeNonArticleDocument(): Document {
  const html = `
    <html>
      <body>
        <nav><a href="/">ホーム</a><a href="/a">A</a><a href="/b">B</a></nav>
      </body>
    </html>
  `;
  return new DOMParser().parseFromString(html, "text/html");
}

describe("extractArticle", () => {
  it("記事形式のページから本文を抽出する", () => {
    const doc = makeArticleDocument();
    const result = extractArticle(doc, "https://example.com/article");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok:true");
    expect(result.sourceUrl).toBe("https://example.com/article");
    expect(result.article.title).toContain("テスト記事のタイトル");
    expect(result.article.content.length).toBeGreaterThan(0);
    expect(result.article.length).toBeGreaterThan(0);
  });

  it("抽出前後で元DOMを変更しない", () => {
    const doc = makeArticleDocument();
    const before = doc.body.innerHTML;
    extractArticle(doc, "https://example.com/article");
    expect(doc.body.innerHTML).toBe(before);
  });

  it("記事形式でないページはNOT_READERABLEを返す", () => {
    const doc = makeNonArticleDocument();
    const result = extractArticle(doc, "https://example.com/nav-only");
    expect(result).toEqual({ type: "EXTRACT_RESULT", ok: false, reason: "NOT_READERABLE" });
  });

  it("空のページはNOT_READERABLEを返す", () => {
    const doc = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
    const result = extractArticle(doc, "https://example.com/empty");
    expect(result).toEqual({ type: "EXTRACT_RESULT", ok: false, reason: "NOT_READERABLE" });
  });
});
