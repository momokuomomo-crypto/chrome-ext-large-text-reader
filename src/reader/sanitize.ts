import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "p",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "strong",
  "em",
  "b",
  "i",
  "a",
  "img",
  "figure",
  "figcaption",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
];

const ALLOWED_ATTR = ["href", "src", "alt", "title", "width", "height", "colspan", "rowspan"];

// data:image/svg+xmlはスクリプト実行が可能なため明示的に除外する
// （SVGタグ自体をallowlistから除外している方針と整合させる）。
const ALLOWED_IMAGE_DATA_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

function isSafeUrl(value: string, isImageSrc: boolean): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol === "http:" || url.protocol === "https:") return true;

  if (isImageSrc && url.protocol === "data:") {
    const match = /^data:(image\/[a-z0-9+.-]+)[;,]/i.exec(value);
    const mime = match?.[1]?.toLowerCase();
    return mime !== undefined && ALLOWED_IMAGE_DATA_MIME.has(mime);
  }

  return false;
}

// URL再検証はDOMPurifyのuponSanitizeAttributeフック内で、生DOMを保った
// まま行う（サニタイズ後に文字列化して再パースする方式は、再パース起因の
// mutation XSSリスクを生むため採用しない）。
function urlValidationHook(
  _node: Element,
  event: { attrName: string; attrValue: string; keepAttr: boolean },
): void {
  if (event.attrName !== "href" && event.attrName !== "src") return;
  const isImageSrc = event.attrName === "src";
  if (!isSafeUrl(event.attrValue, isImageSrc)) {
    event.keepAttr = false;
  }
}

export function sanitizeArticleContent(html: string): DocumentFragment {
  DOMPurify.addHook("uponSanitizeAttribute", urlValidationHook);
  try {
    const fragment = DOMPurify.sanitize(html, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: true,
      RETURN_DOM_FRAGMENT: true,
    });

    for (const anchor of fragment.querySelectorAll("a[href]")) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }

    return fragment;
  } finally {
    DOMPurify.removeHook("uponSanitizeAttribute", urlValidationHook);
  }
}

export function isSafeArticleUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
