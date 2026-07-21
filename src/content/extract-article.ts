import { Readability } from "@mozilla/readability";
import type { ExtractResultMessage } from "../shared/messages";
import { MIN_TEXT_LENGTH } from "../shared/types";

// 抽出前後で元DOMを変更しないため、必ずcloneNode(true)した複製に対して
// Readability.parse()を実行する（Readabilityは入力DOMを破壊的に変更する
// ため）。
export function extractArticle(doc: Document = document, sourceUrl: string = location.href): ExtractResultMessage {
  try {
    const clone = doc.cloneNode(true) as Document;
    const parsed = new Readability(clone).parse();
    const textContent = typeof parsed?.textContent === "string" ? parsed.textContent.trim() : "";
    if (!parsed || textContent.length < MIN_TEXT_LENGTH) {
      return { type: "EXTRACT_RESULT", ok: false, reason: "NOT_READERABLE" };
    }

    return {
      type: "EXTRACT_RESULT",
      ok: true,
      sourceUrl,
      article: {
        title: typeof parsed.title === "string" ? parsed.title : "",
        byline: typeof parsed.byline === "string" ? parsed.byline : null,
        siteName: typeof parsed.siteName === "string" ? parsed.siteName : null,
        lang: typeof parsed.lang === "string" ? parsed.lang : null,
        dir: typeof parsed.dir === "string" ? parsed.dir : null,
        content: typeof parsed.content === "string" ? parsed.content : "",
        length: typeof parsed.length === "number" ? parsed.length : textContent.length,
      },
    };
  } catch {
    return { type: "EXTRACT_RESULT", ok: false, reason: "PARSE_ERROR" };
  }
}
