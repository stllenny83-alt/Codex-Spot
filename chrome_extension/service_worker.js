const DOWNLOAD_FILENAME = "chatgpt_all_conversations.json";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "download-json") {
    const jsonData = message.payload;
    const blob = new Blob([jsonData], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    chrome.downloads.download(
      {
        url,
        filename: DOWNLOAD_FILENAME,
        saveAs: false
      },
      () => {
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        sendResponse({ ok: true });
      }
    );
    return true;
  }

  if (message?.type === "clear-export-state") {
    chrome.storage.local.remove("chatgpt_export_state", () => {
      sendResponse({ ok: true });
    });
    return true;
  }

  sendResponse({ ok: false });
  return false;
});
