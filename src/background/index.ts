// CRXJSは`*.iife.ts`という命名規則のファイルを、モジュールグラフ上から
// 参照されている場合にIIFE形式の単体実行可能スクリプトとして検出し、
// 安定した（コンテンツハッシュの付かない）パスへビルドする（実際に
// `vite build`を実行し、`dist/src/content/extractor.iife.js`という
// 固定パスで出力されることを確認済み）。参照が無いとビルド成果物から
// 欠落するため、`?script`インポートで存在を伝える（この時ハッシュ付き
// の重複バンドルも副次的に生成されるが、実行時には使わない）。
import "../content/extractor.iife.ts?script";
import type { ExtractResultMessage, GetArticleRequest, GetArticleResponse, Request } from "../shared/messages";
import {
  MAX_RECORD_BYTES,
  TTL_MS,
  TTL_SWEEP_ALARM_NAME,
  TTL_SWEEP_PERIOD_MINUTES,
  type StoredArticle,
} from "../shared/types";

// CRXJSは`*.iife.ts`という命名規則のファイルを自動検出し、IIFE形式の
// 単体実行可能スクリプトとして安定した（コンテンツハッシュの付かない）
// パスへビルドする（実際に`vite build`を実行し、`dist/src/content/
// extractor.iife.js`という固定パスで出力されることを確認済み）。
// `registerContentScripts`用の`?script`インポート（C-11/C-12で採用）とは
// 異なり、ここでは`executeScript`の`files`配列に静的な文字列を渡す
// 必要があるため、この規約による安定パスをそのまま利用する。
const EXTRACTOR_SCRIPT_PATH = "src/content/extractor.iife.js";

const ARTICLE_KEY_PREFIX = "article:";

function articleKey(id: string): string {
  return `${ARTICLE_KEY_PREFIX}${id}`;
}

function readerUrl(params: Record<string, string>): string {
  const url = new URL(chrome.runtime.getURL("src/reader/reader.html"));
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

// 同一タブへの多重クリックによる多重注入を防ぐ（B-10で確立済みの
// 「タブIDごとの実行中フラグ」パターンを踏襲）。
const inProgressTabs = new Set<number>();

// タブごとの試行世代カウンタ。15秒フェイルセーフのタイムアウトが、
// 既に次の試行が始まった後に古い試行の分だけ発火してフラグを誤って
// 解除しないよう、世代が一致する場合のみ実際に削除する（Stage5指摘で
// 修正：世代を見ずに削除すると、タイムアウト直後に再クリックされた
// 新しい試行のロックまで巻き込んで解除してしまい、3回目のクリックで
// 多重注入が起こり得た）。
const tabGenerations = new Map<number, number>();

function bumpGeneration(tabId: number): number {
  const next = (tabGenerations.get(tabId) ?? 0) + 1;
  tabGenerations.set(tabId, next);
  return next;
}

function clearInProgressIfCurrent(tabId: number, generation: number): void {
  if (tabGenerations.get(tabId) === generation) {
    inProgressTabs.delete(tabId);
  }
}

// 注入には成功したが抽出スクリプトからのメッセージが何らかの理由で
// 届かなかった場合に備え、一定時間後は強制的にフラグを解除する
// フェイルセーフ（このタイムアウトが無いと、そのタブは拡張機能が再読込
// されるまで再度クリックしても反応しなくなる）。
const IN_PROGRESS_TIMEOUT_MS = 15_000;

async function handleTrigger(tabId: number | undefined): Promise<void> {
  if (tabId === undefined) return;
  if (inProgressTabs.has(tabId)) return;
  inProgressTabs.add(tabId);
  const generation = bumpGeneration(tabId);
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: false },
      world: "ISOLATED",
      files: [EXTRACTOR_SCRIPT_PATH],
    });
    setTimeout(() => clearInProgressIfCurrent(tabId, generation), IN_PROGRESS_TIMEOUT_MS);
  } catch {
    try {
      await chrome.tabs.create({ url: readerUrl({ error: "blocked" }) });
    } catch {
      // フォールバックのタブ作成自体の失敗はこれ以上打つ手が無いため
      // 無視する（ロック解除はfinallyで必ず行う）。
    } finally {
      // フォールバックのタブ作成自体が失敗しても、ロックは必ず解除する
      // （Stage5指摘で修正：旧実装はtabs.create()が例外を投げると
      // inProgressTabs.delete()に到達せず、そのタブが永久にロックされ
      // たままになっていた）。
      clearInProgressIfCurrent(tabId, generation);
    }
  }
  // 成功時はEXTRACT_RESULTメッセージの受信をもって完了とする
  // （onMessageハンドラ側でinProgressTabsから削除する。上記タイマーは
  // メッセージが届かなかった場合のフェイルセーフ）。
}

chrome.action.onClicked.addListener((tab) => {
  void handleTrigger(tab.id);
});

// tabGenerationsは書き込まれるのみで削除する経路が無く、この拡張機能を
// 使ったタブの数だけ無期限に増え続けていた（実Chromeスモークテスト監査で
// 発見。SW自体は定期的に再起動されるため実害は乏しいが、閉じたタブの
// エントリを掃除しておく方が正しい）。
chrome.tabs.onRemoved.addListener((tabId) => {
  tabGenerations.delete(tabId);
  inProgressTabs.delete(tabId);
});

const CONTEXT_MENU_ID = "large-text-reader-open";

chrome.runtime.onInstalled.addListener(() => {
  // 拡張更新時に同一IDのメニューが既に存在していると`create`が失敗し
  // 未処理のPromise rejectionになり得るため、先に全削除してから作成する
  // （Stage5指摘で修正）。
  void chrome.contextMenus.removeAll().then(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: "拡大リーダーで開く",
      contexts: ["page"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;
  void handleTrigger(tab?.id);
});

async function evictOldestArticle(): Promise<boolean> {
  const all = await chrome.storage.session.get(null);
  const entries = Object.entries(all).filter(([key]) => key.startsWith(ARTICLE_KEY_PREFIX)) as Array<
    [string, StoredArticle]
  >;
  if (entries.length === 0) return false;
  entries.sort((a, b) => a[1].createdAt - b[1].createdAt);
  const oldestKey = entries[0]?.[0];
  if (oldestKey === undefined) return false;
  await chrome.storage.session.remove(oldestKey);
  return true;
}

function isQuotaExceededError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /quota/i.test(message);
}

async function saveArticle(record: StoredArticle): Promise<boolean> {
  const bytes = new TextEncoder().encode(JSON.stringify(record)).length;
  if (bytes > MAX_RECORD_BYTES) return false;

  try {
    await chrome.storage.session.set({ [articleKey(record.id)]: record });
    return true;
  } catch (error) {
    // 容量超過以外のエラー（一時的なAPI障害・拡張コンテキスト無効化等）
    // では既存データを削除しても解決しないため、退避を行わない
    // （Stage5指摘で修正：以前はset()の失敗を無条件に容量超過とみなし、
    // 無関係な既存記事を失っていた）。
    if (!isQuotaExceededError(error)) return false;

    const evicted = await evictOldestArticle();
    if (!evicted) return false;
    try {
      await chrome.storage.session.set({ [articleKey(record.id)]: record });
      return true;
    } catch {
      return false;
    }
  }
}

async function handleExtractResult(message: ExtractResultMessage, tabId: number | undefined): Promise<void> {
  try {
    if (!message.ok) {
      await chrome.tabs.create({ url: readerUrl({ error: "not_readerable" }) });
      return;
    }

    const id = crypto.randomUUID();
    const record: StoredArticle = {
      schemaVersion: 1,
      id,
      title: message.article.title,
      byline: message.article.byline,
      siteName: message.article.siteName,
      lang: message.article.lang,
      dir: message.article.dir,
      content: message.article.content,
      length: message.article.length,
      sourceUrl: message.sourceUrl,
      createdAt: Date.now(),
    };

    const saved = await saveArticle(record);
    if (!saved) {
      await chrome.tabs.create({ url: readerUrl({ error: "not_readerable" }) });
      return;
    }

    await chrome.tabs.create({ url: readerUrl({ id }) });
  } finally {
    if (tabId !== undefined) inProgressTabs.delete(tabId);
  }
}

async function handleGetArticle(request: GetArticleRequest): Promise<GetArticleResponse> {
  const key = articleKey(request.id);
  const stored = await chrome.storage.session.get(key);
  const article = stored[key] as StoredArticle | undefined;
  // chrome.storage.sessionはブラウザプロセスの再起動では消えるが、同一
  // セッション内での拡張機能の自動更新では残り得る（実Chromeスモーク
  // テスト監査で発見）。schemaVersionを検証せずに描画すると、将来の
  // スキーマ変更後に旧形状のレコードをそのまま新形状として扱い、
  // 不正な表示になり得る。未知のschemaVersionは「見つからなかった」
  // 扱いとし、reader.ts側の既存の「期限切れ」導線へ安全に倒す。
  if (!article || article.schemaVersion !== 1) return { ok: false, reason: "NOT_FOUND" };
  if (Date.now() - article.createdAt >= TTL_MS) {
    await chrome.storage.session.remove(key);
    return { ok: false, reason: "EXPIRED" };
  }
  return { ok: true, article };
}

chrome.runtime.onMessage.addListener((message: Request, sender, sendResponse) => {
  // 拡張機能自身が送信したメッセージのみを処理する。
  if (sender.id !== chrome.runtime.id) return;

  if (message.type === "EXTRACT_RESULT") {
    // 想定外の例外（chrome.tabs.create失敗等）でリーダータブが一切
    // 開かれず利用者に何のフィードバックも出ない「無反応」状態を防ぐ
    // フェイルセーフ（Stage5指摘で追加）。
    void handleExtractResult(message, sender.tab?.id).catch(() => {
      void chrome.tabs.create({ url: readerUrl({ error: "not_readerable" }) }).catch(() => undefined);
    });
    return;
  }
  if (message.type === "GET_ARTICLE") {
    void handleGetArticle(message)
      .catch((): GetArticleResponse => ({ ok: false, reason: "NOT_FOUND" }))
      .then(sendResponse);
    return true;
  }
  return;
});

// chrome.storage.sessionはブラウザプロセス終了時に消える領域であり、
// onStartup（ブラウザ起動イベント）は定義上その後に発火するため、
// 「次回起動時にTTL掃除する」という方式は自己矛盾になる（Stage2で確定）。
// 同一ブラウザセッション内でchrome.alarmsによる周期実行でTTL掃除する。
//
// アラームの作成はChromeの再起動等で失われる可能性があるため、
// onInstalledだけでなくonStartupでも再確立する（Stage5指摘で修正：
// `chrome.alarms.create()`は同名アラームに対して冪等（既存アラームを
// 上書き）なので、二重登録の心配なく毎回呼んでよい）。
function ensureTtlSweepAlarm(): void {
  chrome.alarms.create(TTL_SWEEP_ALARM_NAME, { periodInMinutes: TTL_SWEEP_PERIOD_MINUTES });
}

chrome.runtime.onInstalled.addListener(ensureTtlSweepAlarm);
chrome.runtime.onStartup.addListener(ensureTtlSweepAlarm);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== TTL_SWEEP_ALARM_NAME) return;
  void (async () => {
    const all = await chrome.storage.session.get(null);
    const now = Date.now();
    const expiredKeys = Object.entries(all)
      .filter(([key, value]) => key.startsWith(ARTICLE_KEY_PREFIX) && now - (value as StoredArticle).createdAt >= TTL_MS)
      .map(([key]) => key);
    if (expiredKeys.length > 0) {
      await chrome.storage.session.remove(expiredKeys);
    }
  })();
});
