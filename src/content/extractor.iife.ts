import { extractArticle } from "./extract-article";

void chrome.runtime.sendMessage(extractArticle());
