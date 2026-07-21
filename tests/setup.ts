import chrome from "sinon-chrome";
import sinon from "sinon";
import { afterEach, beforeEach } from "vitest";

(globalThis as unknown as { chrome: typeof chrome }).chrome = chrome;

if (typeof (globalThis as unknown as { CSS?: unknown }).CSS === "undefined") {
  (globalThis as unknown as { CSS: { escape: (value: string) => string } }).CSS = {
    escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`),
  };
}

// chrome.storage.sessionの簡易フェイク（structuredCloneで値のコピーを模倣）。
let sessionStore: Record<string, unknown> = {};

function fakeGet(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>> {
  if (keys === undefined || keys === null) return Promise.resolve(structuredClone(sessionStore));
  const keyList = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
  const result: Record<string, unknown> = {};
  for (const key of keyList) {
    if (key in sessionStore) result[key] = structuredClone(sessionStore[key]);
  }
  return Promise.resolve(result);
}

function fakeSet(items: Record<string, unknown>): Promise<void> {
  for (const [key, value] of Object.entries(items)) {
    sessionStore[key] = structuredClone(value);
  }
  return Promise.resolve();
}

function fakeRemove(keys: string | string[]): Promise<void> {
  const keyList = typeof keys === "string" ? [keys] : keys;
  for (const key of keyList) {
    delete sessionStore[key];
  }
  return Promise.resolve();
}

export function seedSessionStore(items: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(items)) {
    sessionStore[key] = structuredClone(value);
  }
}

export function readSessionStore(): Record<string, unknown> {
  return structuredClone(sessionStore);
}

// sinon-chrome(v3.0.1)にはMV3の`chrome.scripting`・`chrome.alarms`・
// `chrome.contextMenus`・`chrome.action`・`chrome.storage.session`が
// 揃っていない（実行時に確認済み：いずれもundefined）ため、手書きスタブ
// を追加する。
export interface ExtraApis {
  scripting: {
    executeScript: sinon.SinonStub;
  };
  alarms: {
    create: sinon.SinonStub;
    onAlarm: { addListener: sinon.SinonStub };
  };
  contextMenus: {
    create: sinon.SinonStub;
    removeAll: sinon.SinonStub;
    onClicked: { addListener: sinon.SinonStub };
  };
  action: {
    onClicked: { addListener: sinon.SinonStub };
  };
  storage: {
    session: {
      get: sinon.SinonStub;
      set: sinon.SinonStub;
      remove: sinon.SinonStub;
    };
  };
}

export const chromeExtra = chrome as unknown as ExtraApis;
chromeExtra.scripting = {
  executeScript: sinon.stub(),
};
chromeExtra.alarms = {
  create: sinon.stub(),
  onAlarm: { addListener: sinon.stub() },
};
chromeExtra.contextMenus = {
  create: sinon.stub(),
  removeAll: sinon.stub(),
  onClicked: { addListener: sinon.stub() },
};
chromeExtra.action = {
  onClicked: { addListener: sinon.stub() },
};
// chrome.storage.local/sync/managedは既にsinon-chromeが持っているため、
// storageオブジェクト自体を置き換えず、sessionプロパティだけを追加する。
chromeExtra.storage.session = {
  get: sinon.stub(),
  set: sinon.stub(),
  remove: sinon.stub(),
};

if (typeof globalThis.crypto === "undefined" || typeof globalThis.crypto.randomUUID !== "function") {
  let counter = 0;
  (globalThis as unknown as { crypto: { randomUUID: () => string } }).crypto = {
    randomUUID: () => {
      counter += 1;
      return `00000000-0000-0000-0000-${String(counter).padStart(12, "0")}`;
    },
  };
}

beforeEach(() => {
  chrome.flush();
  sessionStore = {};
  chromeExtra.storage.session.get.reset();
  chromeExtra.storage.session.get.callsFake(fakeGet);
  chromeExtra.storage.session.set.reset();
  chromeExtra.storage.session.set.callsFake(fakeSet);
  chromeExtra.storage.session.remove.reset();
  chromeExtra.storage.session.remove.callsFake(fakeRemove);

  chromeExtra.scripting.executeScript.reset();
  chromeExtra.scripting.executeScript.resolves([{ result: undefined }]);
  chromeExtra.alarms.create.reset();
  chromeExtra.alarms.create.resolves(undefined);
  chromeExtra.contextMenus.create.reset();
  chromeExtra.contextMenus.create.resolves(undefined);
  chromeExtra.contextMenus.removeAll.reset();
  chromeExtra.contextMenus.removeAll.resolves(undefined);

  chrome.tabs.create.resolves({ id: 999 });
  chrome.runtime.getURL.callsFake((path: string) => `chrome-extension://test-extension-id/${path}`);
  (chrome.runtime as unknown as { id: string }).id = "test-extension-id";
});

afterEach(() => {
  chrome.flush();
});
