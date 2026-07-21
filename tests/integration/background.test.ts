import { describe, expect, it, vi } from "vitest";
import chrome from "sinon-chrome";
import { chromeExtra, readSessionStore, seedSessionStore } from "../setup";
import type { ExtractResultMessage, GetArticleRequest, GetArticleResponse, Request } from "../../src/shared/messages";
import type { StoredArticle } from "../../src/shared/types";
import { TTL_MS } from "../../src/shared/types";

async function loadBackgroundFresh(): Promise<void> {
  vi.resetModules();
  await import("../../src/background/index");
}

function dispatchMessage<T>(message: Request, sender: Record<string, unknown> = { id: "test-extension-id" }): Promise<T> {
  const listener = chrome.runtime.onMessage.addListener.lastCall.args[0] as (
    message: Request,
    sender: unknown,
    sendResponse: (response: T) => void,
  ) => boolean | undefined;
  return new Promise((resolve) => {
    const returned = listener(message, sender, (response) => resolve(response));
    if (returned !== true) {
      // メッセージハンドラが早期returnした場合（sender.id不一致等）は
      // sendResponseが呼ばれないため、テスト側でタイムアウトせず
      // undefinedとして解決する。
      setTimeout(() => resolve(undefined as unknown as T), 10);
    }
  });
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function fakeArticle(overrides: Partial<StoredArticle> = {}): StoredArticle {
  return {
    schemaVersion: 1,
    id: "article-1",
    title: "テスト記事",
    byline: null,
    siteName: null,
    lang: "ja",
    dir: null,
    content: "<p>本文</p>",
    length: 100,
    sourceUrl: "https://example.com/a",
    createdAt: Date.now(),
    ...overrides,
  };
}

describe("background: action.onClickedによる注入・多重クリック防止", () => {
  it("クリックでcontent scriptを注入する", async () => {
    await loadBackgroundFresh();

    const listener = chromeExtra.action.onClicked.addListener.lastCall.args[0] as (tab: { id?: number }) => void;
    listener({ id: 1 });
    await flushAsync();

    expect(chromeExtra.scripting.executeScript.calledOnce).toBe(true);
  });

  it("処理完了前の同一タブへの再クリックは無視する", async () => {
    let resolveExecute: (() => void) | undefined;
    chromeExtra.scripting.executeScript.callsFake(
      () =>
        new Promise((resolve) => {
          resolveExecute = () => resolve([{ result: undefined }]);
        }),
    );

    await loadBackgroundFresh();
    const listener = chromeExtra.action.onClicked.addListener.lastCall.args[0] as (tab: { id?: number }) => void;

    listener({ id: 1 });
    await flushAsync();
    listener({ id: 1 });
    await flushAsync();

    expect(chromeExtra.scripting.executeScript.calledOnce).toBe(true);
    resolveExecute?.();
  });

  it("注入自体が失敗した場合、blockedエラー付きでリーダータブを開く", async () => {
    chromeExtra.scripting.executeScript.rejects(new Error("Cannot access chrome:// URL"));
    await loadBackgroundFresh();

    const listener = chromeExtra.action.onClicked.addListener.lastCall.args[0] as (tab: { id?: number }) => void;
    listener({ id: 1 });
    await flushAsync();

    expect(chrome.tabs.create.called).toBe(true);
    const call = chrome.tabs.create.lastCall.args[0] as { url: string };
    expect(call.url).toContain("error=blocked");
  });

  it("注入失敗時のフォールバックタブ作成自体も失敗した場合、ロックを解除する（Stage5指摘で修正）", async () => {
    chromeExtra.scripting.executeScript.rejects(new Error("Cannot access chrome:// URL"));
    chrome.tabs.create.rejects(new Error("tabs.create failed"));
    await loadBackgroundFresh();

    const listener = chromeExtra.action.onClicked.addListener.lastCall.args[0] as (tab: { id?: number }) => void;
    listener({ id: 1 });
    await flushAsync();

    // ロックが解除されていれば、再クリックで再度executeScriptが呼ばれる。
    chrome.tabs.create.resolves({ id: 999 });
    listener({ id: 1 });
    await flushAsync();

    expect(chromeExtra.scripting.executeScript.callCount).toBe(2);
  });

  it("注入成功後15秒経ってもEXTRACT_RESULTが届かない場合、フェイルセーフでロックを解除する", async () => {
    vi.useFakeTimers();
    await loadBackgroundFresh();
    const listener = chromeExtra.action.onClicked.addListener.lastCall.args[0] as (tab: { id?: number }) => void;

    listener({ id: 1 });
    await vi.advanceTimersByTimeAsync(0);
    listener({ id: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(chromeExtra.scripting.executeScript.calledOnce).toBe(true);

    await vi.advanceTimersByTimeAsync(15_000);
    listener({ id: 1 });
    await vi.advanceTimersByTimeAsync(0);

    expect(chromeExtra.scripting.executeScript.callCount).toBe(2);
    vi.useRealTimers();
  });
});

describe("background: EXTRACT_RESULTの処理", () => {
  it("sender.idが自拡張と一致しないメッセージは無視する", async () => {
    await loadBackgroundFresh();
    const message: ExtractResultMessage = {
      type: "EXTRACT_RESULT",
      ok: false,
      reason: "NOT_READERABLE",
    };
    await dispatchMessage(message, { id: "some-other-extension-id", tab: { id: 1 } });
    await flushAsync();

    expect(chrome.tabs.create.called).toBe(false);
  });

  it("抽出成功時：storageへ保存しidパラメータ付きでリーダータブを開く", async () => {
    await loadBackgroundFresh();
    const message: ExtractResultMessage = {
      type: "EXTRACT_RESULT",
      ok: true,
      sourceUrl: "https://example.com/a",
      article: {
        title: "テスト記事",
        byline: "著者",
        siteName: "Example",
        lang: "ja",
        dir: null,
        content: "<p>本文</p>",
        length: 100,
      },
    };
    await dispatchMessage(message, { id: "test-extension-id", tab: { id: 1 } });
    await flushAsync();

    expect(chrome.tabs.create.called).toBe(true);
    const call = chrome.tabs.create.lastCall.args[0] as { url: string };
    expect(call.url).toMatch(/[?&]id=/);
    expect(call.url).not.toContain("error=");

    const stored = readSessionStore();
    const keys = Object.keys(stored).filter((k) => k.startsWith("article:"));
    expect(keys).toHaveLength(1);
  });

  it("抽出失敗時：not_readerableエラー付きでリーダータブを開く", async () => {
    await loadBackgroundFresh();
    const message: ExtractResultMessage = { type: "EXTRACT_RESULT", ok: false, reason: "NOT_READERABLE" };
    await dispatchMessage(message, { id: "test-extension-id", tab: { id: 1 } });
    await flushAsync();

    const call = chrome.tabs.create.lastCall.args[0] as { url: string };
    expect(call.url).toContain("error=not_readerable");
  });
});

describe("background: GET_ARTICLE・TTL", () => {
  it("存在するレコードを返す", async () => {
    seedSessionStore({ "article:article-1": fakeArticle() });
    await loadBackgroundFresh();

    const response = await dispatchMessage<GetArticleResponse>(
      { type: "GET_ARTICLE", id: "article-1" } satisfies GetArticleRequest,
      { id: "test-extension-id" },
    );
    expect(response.ok).toBe(true);
  });

  it("存在しないidはNOT_FOUNDを返す", async () => {
    await loadBackgroundFresh();
    const response = await dispatchMessage<GetArticleResponse>(
      { type: "GET_ARTICLE", id: "missing" } satisfies GetArticleRequest,
      { id: "test-extension-id" },
    );
    expect(response).toEqual({ ok: false, reason: "NOT_FOUND" });
  });

  it("TTLを超えたレコードはEXPIREDを返し、storageからも削除する", async () => {
    seedSessionStore({
      "article:old": fakeArticle({ id: "old", createdAt: Date.now() - TTL_MS - 1000 }),
    });
    await loadBackgroundFresh();

    const response = await dispatchMessage<GetArticleResponse>(
      { type: "GET_ARTICLE", id: "old" } satisfies GetArticleRequest,
      { id: "test-extension-id" },
    );
    expect(response).toEqual({ ok: false, reason: "EXPIRED" });

    const stored = readSessionStore();
    expect(stored["article:old"]).toBeUndefined();
  });

  it("chrome.alarmsの周期実行でTTL超過レコードのみ削除する", async () => {
    seedSessionStore({
      "article:old": fakeArticle({ id: "old", createdAt: Date.now() - TTL_MS - 1000 }),
      "article:fresh": fakeArticle({ id: "fresh", createdAt: Date.now() }),
    });
    await loadBackgroundFresh();

    const listener = chromeExtra.alarms.onAlarm.addListener.lastCall.args[0] as (alarm: { name: string }) => void;
    listener({ name: "large-text-reader-ttl-sweep" });
    await flushAsync();

    const stored = readSessionStore();
    expect(stored["article:old"]).toBeUndefined();
    expect(stored["article:fresh"]).toBeDefined();
  });

  it("無関係なアラーム名では何も削除しない", async () => {
    seedSessionStore({
      "article:old": fakeArticle({ id: "old", createdAt: Date.now() - TTL_MS - 1000 }),
    });
    await loadBackgroundFresh();

    const listener = chromeExtra.alarms.onAlarm.addListener.lastCall.args[0] as (alarm: { name: string }) => void;
    listener({ name: "some-other-alarm" });
    await flushAsync();

    const stored = readSessionStore();
    expect(stored["article:old"]).toBeDefined();
  });

  it("onStartupでもTTL掃除アラームを再確立する（Stage5指摘：ブラウザ再起動でアラームが失われる可能性への対策）", async () => {
    await loadBackgroundFresh();
    chromeExtra.alarms.create.reset();

    const listener = chrome.runtime.onStartup.addListener.lastCall.args[0] as () => void;
    listener();

    expect(chromeExtra.alarms.create.calledWith("large-text-reader-ttl-sweep", { periodInMinutes: 10 })).toBe(true);
  });

  it("未知のschemaVersionのレコードはNOT_FOUND扱いにする（実Chromeスモークテスト監査で発見：将来のスキーマ変更で旧形状のレコードを誤って新形状として描画するのを防ぐ）", async () => {
    seedSessionStore({
      "article:mismatched": { ...fakeArticle({ id: "mismatched" }), schemaVersion: 2 } as unknown as StoredArticle,
    });
    await loadBackgroundFresh();

    const response = await dispatchMessage<GetArticleResponse>(
      { type: "GET_ARTICLE", id: "mismatched" } satisfies GetArticleRequest,
      { id: "test-extension-id" },
    );
    expect(response).toEqual({ ok: false, reason: "NOT_FOUND" });
  });
});

describe("background: storage.session容量超過時のフォールバック", () => {
  it("set()が失敗した場合、最も古いレコードを1件削除して1回だけ再試行する", async () => {
    seedSessionStore({
      "article:old-1": fakeArticle({ id: "old-1", createdAt: 1000 }),
      "article:old-2": fakeArticle({ id: "old-2", createdAt: 2000 }),
    });
    await loadBackgroundFresh();

    let callCount = 0;
    chromeExtra.storage.session.set.callsFake((items: Record<string, unknown>) => {
      callCount += 1;
      if (callCount === 1) return Promise.reject(new Error("QUOTA_BYTES_PER_ITEM exceeded"));
      for (const [key, value] of Object.entries(items)) {
        seedSessionStore({ [key]: value });
      }
      return Promise.resolve();
    });

    const message: ExtractResultMessage = {
      type: "EXTRACT_RESULT",
      ok: true,
      sourceUrl: "https://example.com/new",
      article: {
        title: "新しい記事",
        byline: null,
        siteName: null,
        lang: null,
        dir: null,
        content: "<p>本文</p>",
        length: 50,
      },
    };
    await dispatchMessage(message, { id: "test-extension-id", tab: { id: 1 } });
    await flushAsync();

    expect(callCount).toBe(2);
    const stored = readSessionStore();
    expect(stored["article:old-1"]).toBeUndefined();
    expect(stored["article:old-2"]).toBeDefined();
  });

  it("容量超過以外のエラーでは既存レコードを削除しない（Stage5指摘で修正）", async () => {
    seedSessionStore({
      "article:old-1": fakeArticle({ id: "old-1", createdAt: 1000 }),
    });
    await loadBackgroundFresh();

    let callCount = 0;
    chromeExtra.storage.session.set.callsFake(() => {
      callCount += 1;
      return Promise.reject(new Error("Extension context invalidated"));
    });

    const message: ExtractResultMessage = {
      type: "EXTRACT_RESULT",
      ok: true,
      sourceUrl: "https://example.com/new",
      article: {
        title: "新しい記事",
        byline: null,
        siteName: null,
        lang: null,
        dir: null,
        content: "<p>本文</p>",
        length: 50,
      },
    };
    await dispatchMessage(message, { id: "test-extension-id", tab: { id: 1 } });
    await flushAsync();

    // 容量超過エラーではないため、再試行（=eviction）は行われない。
    expect(callCount).toBe(1);
    const stored = readSessionStore();
    expect(stored["article:old-1"]).toBeDefined();
    // 保存にも失敗しているため、抽出失敗扱いのリーダータブが開かれる。
    const call = chrome.tabs.create.lastCall.args[0] as { url: string };
    expect(call.url).toContain("error=");
  });
});
