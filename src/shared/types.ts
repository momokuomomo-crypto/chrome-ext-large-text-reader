export interface StoredArticle {
  schemaVersion: 1;
  id: string;
  title: string;
  byline: string | null;
  siteName: string | null;
  lang: string | null;
  dir: string | null;
  content: string;
  length: number;
  sourceUrl: string;
  createdAt: number;
}

export const MAX_RECORD_BYTES = 2 * 1024 * 1024;
export const TTL_MS = 30 * 60 * 1000;
export const TTL_SWEEP_ALARM_NAME = "large-text-reader-ttl-sweep";
export const TTL_SWEEP_PERIOD_MINUTES = 10;
export const MIN_TEXT_LENGTH = 200;

export const FONT_SIZE_MIN = 20;
export const FONT_SIZE_MAX = 48;
export const FONT_SIZE_DEFAULT = 28;
export const FONT_SIZE_STEP = 4;

export const LINE_HEIGHT_DEFAULT = 1.7;
export const LINE_HEIGHT_WIDE = 2.0;
