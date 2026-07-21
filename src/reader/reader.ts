import type { GetArticleRequest, GetArticleResponse } from "../shared/messages";
import {
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_SIZE_STEP,
  LINE_HEIGHT_DEFAULT,
  LINE_HEIGHT_WIDE,
  type StoredArticle,
} from "../shared/types";
import { sanitizeArticleContent } from "./sanitize";

const failureEl = document.getElementById("failure") as HTMLElement;
const failureTitleEl = document.getElementById("failure-title") as HTMLElement;
const failureDescriptionEl = document.getElementById("failure-description") as HTMLElement;
const failureCloseButton = document.getElementById("failure-close-button") as HTMLButtonElement;

const readerRootEl = document.getElementById("reader-root") as HTMLElement;
const articleRootEl = document.getElementById("article-root") as HTMLElement;
const articleTitleEl = document.getElementById("article-title") as HTMLElement;
const articleBylineEl = document.getElementById("article-byline") as HTMLElement;
const articleContentEl = document.getElementById("article-content") as HTMLElement;

const fontDecreaseButton = document.getElementById("font-decrease") as HTMLButtonElement;
const fontIncreaseButton = document.getElementById("font-increase") as HTMLButtonElement;
const fontResetButton = document.getElementById("font-reset") as HTMLButtonElement;
const lineHeightToggleButton = document.getElementById("line-height-toggle") as HTMLButtonElement;
const colorToggleButton = document.getElementById("color-toggle") as HTMLButtonElement;
const fontSizeLiveEl = document.getElementById("font-size-live") as HTMLElement;

const ALLOWED_DIRS = new Set(["ltr", "rtl", "auto"]);
// BCP47言語タグの簡易検証（厳密なフルパースはしない。危険な値の混入防止が目的）。
const LANG_PATTERN = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/;

let fontSizePx = FONT_SIZE_DEFAULT;
let lineHeight = LINE_HEIGHT_DEFAULT;
let darkMode = false;

function applyFontSize(): void {
  articleRootEl.style.fontSize = `${fontSizePx}px`;
  fontSizeLiveEl.textContent = `文字サイズ ${fontSizePx}px`;
}

function applyLineHeight(): void {
  articleRootEl.style.lineHeight = String(lineHeight);
  lineHeightToggleButton.textContent = lineHeight === LINE_HEIGHT_DEFAULT ? "行間を広く" : "行間を標準に";
  lineHeightToggleButton.setAttribute(
    "aria-label",
    lineHeight === LINE_HEIGHT_DEFAULT ? "行間を広くする" : "行間を標準に戻す",
  );
}

function applyColorMode(): void {
  document.documentElement.classList.toggle("dark", darkMode);
  colorToggleButton.textContent = darkMode ? "白背景" : "黒背景";
  colorToggleButton.setAttribute("aria-label", darkMode ? "白背景に切り替える" : "黒背景に切り替える");
}

fontDecreaseButton.addEventListener("click", () => {
  fontSizePx = Math.max(FONT_SIZE_MIN, fontSizePx - FONT_SIZE_STEP);
  applyFontSize();
});
fontIncreaseButton.addEventListener("click", () => {
  fontSizePx = Math.min(FONT_SIZE_MAX, fontSizePx + FONT_SIZE_STEP);
  applyFontSize();
});
fontResetButton.addEventListener("click", () => {
  fontSizePx = FONT_SIZE_DEFAULT;
  applyFontSize();
});
lineHeightToggleButton.addEventListener("click", () => {
  lineHeight = lineHeight === LINE_HEIGHT_DEFAULT ? LINE_HEIGHT_WIDE : LINE_HEIGHT_DEFAULT;
  applyLineHeight();
});
colorToggleButton.addEventListener("click", () => {
  darkMode = !darkMode;
  applyColorMode();
});

failureCloseButton.addEventListener("click", () => {
  window.close();
});

function showFailure(title: string, description: string): void {
  failureTitleEl.textContent = title;
  failureDescriptionEl.textContent = description;
  failureCloseButton.textContent = "このタブを閉じる";
  failureEl.hidden = false;
  readerRootEl.hidden = true;
}

function showBlockedFailure(): void {
  showFailure("このページでは拡張機能を実行できません", "");
}

function showNotReaderableFailure(): void {
  showFailure("本文を見つけられませんでした", "");
}

function showExpiredFailure(): void {
  showFailure("表示期限が切れました", "元のページから再度お試しください。");
}

function renderArticle(article: StoredArticle): void {
  articleTitleEl.textContent = article.title || "(タイトル不明)";
  articleBylineEl.textContent = article.byline ?? "";
  articleBylineEl.hidden = !article.byline;

  if (article.lang && LANG_PATTERN.test(article.lang)) {
    articleRootEl.lang = article.lang;
  }
  if (article.dir && ALLOWED_DIRS.has(article.dir)) {
    articleRootEl.dir = article.dir;
  }

  const fragment = sanitizeArticleContent(article.content);
  articleContentEl.replaceChildren(fragment);

  applyFontSize();
  applyLineHeight();
  applyColorMode();

  readerRootEl.hidden = false;
  failureEl.hidden = true;
}

async function init(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const errorParam = params.get("error");
  if (errorParam === "blocked") {
    showBlockedFailure();
    return;
  }
  if (errorParam === "not_readerable") {
    showNotReaderableFailure();
    return;
  }

  const id = params.get("id");
  if (!id) {
    showNotReaderableFailure();
    return;
  }

  let response: GetArticleResponse;
  try {
    response = (await chrome.runtime.sendMessage({ type: "GET_ARTICLE", id } satisfies GetArticleRequest)) as GetArticleResponse;
  } catch {
    showExpiredFailure();
    return;
  }

  if (!response.ok) {
    // NOT_FOUNDも「表示期限が切れました」に含める（Stage5指摘で修正：
    // session消失・容量退避・ブラウザ再起動後に古いreader URLを開いた
    // 場合は抽出失敗ではなく、保存データが利用できない状態であるため、
    // 「本文を見つけられませんでした」よりも意味が合う）。
    showExpiredFailure();
    return;
  }

  renderArticle(response.article);
}

void init();
