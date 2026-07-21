import type { StoredArticle } from "./types";

export interface ExtractedArticleFields {
  title: string;
  byline: string | null;
  siteName: string | null;
  lang: string | null;
  dir: string | null;
  content: string;
  length: number;
}

export interface ExtractSuccessMessage {
  type: "EXTRACT_RESULT";
  ok: true;
  sourceUrl: string;
  article: ExtractedArticleFields;
}

export interface ExtractFailureMessage {
  type: "EXTRACT_RESULT";
  ok: false;
  reason: "NOT_READERABLE" | "PARSE_ERROR";
}

export type ExtractResultMessage = ExtractSuccessMessage | ExtractFailureMessage;

export interface GetArticleRequest {
  type: "GET_ARTICLE";
  id: string;
}

export type GetArticleResponse =
  | { ok: true; article: StoredArticle }
  | { ok: false; reason: "NOT_FOUND" | "EXPIRED" };

export type Request = ExtractResultMessage | GetArticleRequest;
