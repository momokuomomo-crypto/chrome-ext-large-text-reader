import { describe, expect, it } from "vitest";
import { isSafeArticleUrl, sanitizeArticleContent } from "../../src/reader/sanitize";

function serialize(fragment: DocumentFragment): string {
  const div = document.createElement("div");
  div.appendChild(fragment);
  return div.innerHTML;
}

describe("sanitizeArticleContent: DOMPurify攻撃fixture", () => {
  it("scriptタグを除去する", () => {
    const html = serialize(sanitizeArticleContent('<p>本文</p><script>alert(1)</script>'));
    expect(html).not.toContain("<script");
    expect(html).toContain("本文");
  });

  it("iframeタグを除去する", () => {
    const html = serialize(sanitizeArticleContent('<p>本文</p><iframe src="https://evil.example"></iframe>'));
    expect(html).not.toContain("<iframe");
  });

  it("formタグを除去する", () => {
    const html = serialize(sanitizeArticleContent('<form action="https://evil.example"><input /></form><p>本文</p>'));
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
  });

  it("objectタグを除去する", () => {
    const html = serialize(sanitizeArticleContent('<object data="https://evil.example/x.swf"></object><p>本文</p>'));
    expect(html).not.toContain("<object");
  });

  it("onerror属性を除去する", () => {
    const html = serialize(sanitizeArticleContent('<img src="https://example.com/a.png" onerror="alert(1)">'));
    expect(html).not.toContain("onerror");
  });

  it("onclick属性を除去する", () => {
    const html = serialize(sanitizeArticleContent('<p onclick="alert(1)">本文</p>'));
    expect(html).not.toContain("onclick");
  });

  it("javascript:スキームのhrefを除去する", () => {
    const html = serialize(sanitizeArticleContent('<a href="javascript:alert(1)">リンク</a>'));
    expect(html).not.toContain("javascript:");
  });

  it("危険なSVG（onload等を含む）を除去する", () => {
    const html = serialize(
      sanitizeArticleContent('<svg onload="alert(1)"><circle r="10"/></svg><p>本文</p>'),
    );
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("onload");
  });

  it("data:image/svg+xmlのimg srcを除去する（SVGはスクリプト実行可能なため明示的に除外）", () => {
    const html = serialize(
      sanitizeArticleContent(
        '<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+">',
      ),
    );
    expect(html).not.toContain("data:image/svg+xml");
  });

  it("data-*属性の混入を除去する（ALLOW_DATA_ATTR: false）", () => {
    const html = serialize(sanitizeArticleContent('<p data-evil="x">本文</p>'));
    expect(html).not.toContain("data-evil");
  });

  it("許可されたdata:image URIは保持する", () => {
    const html = serialize(
      sanitizeArticleContent('<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB">'),
    );
    expect(html).toContain("data:image/png");
  });

  it("許可タグ（p, strong, a等）とhttps画像は保持する", () => {
    const html = serialize(
      sanitizeArticleContent(
        '<p>本文<strong>強調</strong></p><img src="https://example.com/a.png" alt="説明">',
      ),
    );
    expect(html).toContain("<strong>");
    expect(html).toContain('src="https://example.com/a.png"');
  });

  it("外部リンクにtarget=_blankとrel=noopener noreferrerを付与する", () => {
    const fragment = sanitizeArticleContent('<a href="https://example.com/x">リンク</a>');
    const anchor = fragment.querySelector("a");
    expect(anchor?.getAttribute("target")).toBe("_blank");
    expect(anchor?.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("isSafeArticleUrl", () => {
  it("http/httpsのみ許可する", () => {
    expect(isSafeArticleUrl("https://example.com/a")).toBe(true);
    expect(isSafeArticleUrl("http://example.com/a")).toBe(true);
    expect(isSafeArticleUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeArticleUrl("not a url")).toBe(false);
  });
});
