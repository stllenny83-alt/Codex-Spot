const EXPORT_STATE_KEY = "chatgpt_export_state";
const EXPORT_FILENAME = "chatgpt_all_conversations.json";
const CONCURRENCY_LIMIT = 4;
const FETCH_RETRIES = 3;
const FETCH_RETRY_BASE_MS = 800;

let isExporting = false;

function createExportUI() {
  if (document.getElementById("chatgpt-exporter-panel")) {
    return;
  }

  const container = document.createElement("div");
  container.id = "chatgpt-exporter-panel";
  container.style.position = "fixed";
  container.style.bottom = "20px";
  container.style.right = "20px";
  container.style.zIndex = "99999";
  container.style.background = "rgba(20, 20, 20, 0.9)";
  container.style.color = "#fff";
  container.style.padding = "12px";
  container.style.borderRadius = "8px";
  container.style.fontFamily = "system-ui, -apple-system, sans-serif";
  container.style.width = "240px";
  container.style.boxShadow = "0 4px 12px rgba(0,0,0,0.3)";

  const title = document.createElement("div");
  title.textContent = "ChatGPT Exporter";
  title.style.fontWeight = "600";
  title.style.marginBottom = "8px";

  const button = document.createElement("button");
  button.textContent = "Export All Chats";
  button.style.width = "100%";
  button.style.padding = "8px";
  button.style.borderRadius = "6px";
  button.style.border = "none";
  button.style.cursor = "pointer";
  button.style.fontWeight = "600";
  button.style.background = "#10a37f";
  button.style.color = "#fff";

  const status = document.createElement("div");
  status.id = "chatgpt-exporter-status";
  status.style.marginTop = "8px";
  status.style.fontSize = "12px";
  status.style.whiteSpace = "pre-line";
  status.textContent = "Ready.";

  button.addEventListener("click", () => {
    if (isExporting) {
      updateStatus("Export already in progress...");
      return;
    }
    startExport();
  });

  container.append(title, button, status);
  document.body.appendChild(container);
}

function updateStatus(message) {
  const status = document.getElementById("chatgpt-exporter-status");
  if (status) {
    status.textContent = message;
  }
}

async function fetchWithRetry(url, options = {}, retries = FETCH_RETRIES) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        credentials: "include"
      });

      if (response.ok) {
        return response;
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error("auth");
      }

      if (attempt === retries || (response.status < 429 && response.status < 500)) {
        const text = await response.text();
        throw new Error(`HTTP ${response.status}: ${text}`);
      }
    } catch (error) {
      if (error.message === "auth") {
        throw error;
      }

      if (attempt === retries) {
        throw error;
      }
    }

    const delay = FETCH_RETRY_BASE_MS * Math.pow(2, attempt);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  throw new Error("Failed after retries.");
}

async function fetchConversationList() {
  const baseEndpoints = [
    "/backend-api/conversations?offset=0&limit=100",
    "/backend-api/conversations?offset=0&limit=100&order=updated"
  ];

  for (const endpoint of baseEndpoints) {
    const ids = [];
    let offset = 0;
    let total = null;
    let page = 0;
    let success = false;

    while (page < 50) {
      const url = new URL(endpoint, location.origin);
      url.searchParams.set("offset", offset.toString());
      try {
        const response = await fetchWithRetry(url.toString());
        const data = await response.json();
        const items = data.items || data.conversations || [];

        if (!Array.isArray(items) || items.length === 0) {
          success = ids.length > 0;
          break;
        }

        items.forEach((item) => {
          const id = item.id || item.conversation_id;
          if (id && !ids.includes(id)) {
            ids.push(id);
          }
        });

        if (typeof data.total === "number") {
          total = data.total;
        }

        offset += items.length;
        page += 1;
        success = true;

        if (total !== null && offset >= total) {
          break;
        }
      } catch (error) {
        if (error.message === "auth") {
          throw error;
        }
        success = false;
        break;
      }
    }

    if (success && ids.length > 0) {
      return ids;
    }
  }

  return [];
}

function scrapeConversationIdsFromSidebar() {
  const anchors = Array.from(document.querySelectorAll('a[href^="/c/"]'));
  const ids = new Set();
  anchors.forEach((anchor) => {
    const match = anchor.getAttribute("href")?.match(/\/c\/([a-zA-Z0-9-]+)/);
    if (match) {
      ids.add(match[1]);
    }
  });
  return Array.from(ids);
}

async function fetchConversationDetail(id) {
  const endpoints = [
    `/backend-api/conversation/${id}`,
    `/backend-api/conversation/${id}?include_history=true`
  ];

  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithRetry(endpoint);
      const data = await response.json();
      return parseConversationPayload(id, data);
    } catch (error) {
      if (error.message === "auth") {
        throw error;
      }
    }
  }

  throw new Error("Conversation fetch failed.");
}

function parseConversationPayload(id, data) {
  const title = data?.title || data?.conversation?.title || "Untitled Conversation";
  const updatedAt = data?.update_time || data?.updated_at || null;
  const messages = [];

  if (data?.mapping && typeof data.mapping === "object") {
    Object.values(data.mapping).forEach((node) => {
      const message = node?.message;
      if (!message) {
        return;
      }
      const role = message.author?.role || "unknown";
      const parts = message.content?.parts || [];
      const text = Array.isArray(parts) ? parts.join("\n") : String(parts || "");
      if (!text.trim()) {
        return;
      }
      const createdAt = message.create_time
        ? new Date(message.create_time * 1000).toISOString()
        : null;
      messages.push({ role, text, created_at: createdAt });
    });
  } else if (Array.isArray(data?.messages)) {
    data.messages.forEach((message) => {
      const role = message.role || message.author?.role || "unknown";
      const text = message.text || message.content || "";
      const createdAt = message.created_at || null;
      if (text) {
        messages.push({ role, text, created_at: createdAt });
      }
    });
  }

  messages.sort((a, b) => {
    const aTime = a.created_at ? Date.parse(a.created_at) : 0;
    const bTime = b.created_at ? Date.parse(b.created_at) : 0;
    return aTime - bTime;
  });

  return {
    id,
    title,
    updated_at: updatedAt,
    messages
  };
}

async function asyncPool(items, limit, iteratorFn, onProgress) {
  const results = [];
  const executing = [];
  let completed = 0;

  for (const item of items) {
    const task = Promise.resolve().then(() => iteratorFn(item));
    results.push(task);

    if (limit <= items.length) {
      const executingTask = task.then(() => {
        completed += 1;
        onProgress?.(completed, items.length);
        executing.splice(executing.indexOf(executingTask), 1);
      });
      executing.push(executingTask);
      if (executing.length >= limit) {
        await Promise.race(executing);
      }
    }
  }

  const settled = await Promise.allSettled(results);
  return settled;
}

function buildExportPayload(conversations, errors) {
  return {
    exported_at: new Date().toISOString(),
    source: "chatgpt.com",
    conversations,
    errors
  };
}

async function downloadJson(payload) {
  const jsonData = JSON.stringify(payload, null, 2);
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        type: "download-json",
        payload: jsonData
      },
      () => resolve()
    );
  });
}

async function checkLoggedIn() {
  try {
    const response = await fetchWithRetry("/backend-api/conversations?offset=0&limit=1");
    if (!response.ok) {
      return false;
    }
    return true;
  } catch (error) {
    if (error.message === "auth") {
      return false;
    }
    return true;
  }
}

async function startExport() {
  isExporting = true;
  updateStatus("Checking login...");

  const loggedIn = await checkLoggedIn();
  if (!loggedIn) {
    updateStatus("Please log in first, then click Export All Chats again.");
    isExporting = false;
    return;
  }

  updateStatus("Collecting conversation IDs...");
  let conversationIds = [];

  try {
    conversationIds = await fetchConversationList();
  } catch (error) {
    if (error.message === "auth") {
      updateStatus("Please log in first, then click Export All Chats again.");
      isExporting = false;
      return;
    }
  }

  if (conversationIds.length === 0) {
    conversationIds = scrapeConversationIdsFromSidebar();
  }

  if (conversationIds.length === 0) {
    updateStatus("Could not locate any conversations. Try opening the sidebar first.");
    isExporting = false;
    return;
  }

  updateStatus(`Fetching ${conversationIds.length} conversations...`);

  const errors = [];
  const conversations = [];

  const results = await asyncPool(
    conversationIds,
    CONCURRENCY_LIMIT,
    async (id) => {
      try {
        const convo = await fetchConversationDetail(id);
        conversations.push(convo);
        return { ok: true, id };
      } catch (error) {
        errors.push({ id, error: error.message || "Failed to fetch" });
        return { ok: false, id };
      }
    },
    (completed, total) => {
      updateStatus(`Fetched ${completed} of ${total} conversations...`);
    }
  );

  const failedIds = results
    .filter((result) => result.status === "fulfilled" && result.value && !result.value.ok)
    .map((result) => result.value.id);

  if (failedIds.length > 0) {
    updateStatus(
      `Fallback scrape needed for ${failedIds.length} conversations. Navigating...`
    );
    await beginDomFallback(failedIds, conversations, errors);
    return;
  }

  await finalizeExport(conversations, errors);
}

async function beginDomFallback(pendingIds, existingConversations, existingErrors) {
  const state = {
    mode: "dom_fallback",
    pendingIds,
    results: existingConversations,
    errors: existingErrors,
    currentId: null,
    startedAt: new Date().toISOString()
  };

  await chrome.storage.local.set({ [EXPORT_STATE_KEY]: state });
  await runDomFallback();
}

async function runDomFallback() {
  const state = await loadExportState();
  if (!state || state.mode !== "dom_fallback") {
    return;
  }

  if (!state.currentId) {
    if (state.pendingIds.length === 0) {
      await finalizeExport(state.results, state.errors);
      return;
    }
    const nextId = state.pendingIds[0];
    state.currentId = nextId;
    await saveExportState(state);
  }

  const targetPath = `/c/${state.currentId}`;
  if (location.pathname !== targetPath) {
    updateStatus(`Opening conversation ${state.currentId}...`);
    location.assign(`https://chatgpt.com${targetPath}`);
    return;
  }

  await scrapeCurrentConversation(state);
}

async function scrapeCurrentConversation(state) {
  updateStatus(`Scraping ${state.currentId} from DOM...`);
  const messagesReady = await waitForMessages(20_000);
  if (!messagesReady) {
    state.errors.push({
      id: state.currentId,
      error: "DOM scrape timeout"
    });
  } else {
    const conversation = scrapeConversationFromDom(state.currentId);
    state.results.push(conversation);
  }

  state.pendingIds = state.pendingIds.filter((id) => id !== state.currentId);
  state.currentId = null;
  await saveExportState(state);
  await runDomFallback();
}

function scrapeConversationFromDom(id) {
  const titleNode = document.querySelector("main h1") || document.querySelector("title");
  const title = titleNode?.textContent?.trim()?.replace(" - ChatGPT", "") || "Untitled Conversation";
  const messageNodes = Array.from(
    document.querySelectorAll("[data-message-author-role]")
  );
  const messages = messageNodes.map((node) => {
    const role = node.getAttribute("data-message-author-role") || "unknown";
    const text = node.innerText?.trim() || "";
    return { role, text, created_at: null };
  });

  return {
    id,
    title,
    updated_at: null,
    messages
  };
}

function waitForMessages(timeoutMs) {
  const start = Date.now();
  return new Promise((resolve) => {
    const interval = setInterval(() => {
      const hasMessages =
        document.querySelectorAll("[data-message-author-role]").length > 0;
      if (hasMessages) {
        clearInterval(interval);
        resolve(true);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(interval);
        resolve(false);
      }
    }, 500);
  });
}

async function finalizeExport(conversations, errors) {
  conversations.sort((a, b) => (a.updated_at || "").localeCompare(b.updated_at || ""));
  const payload = buildExportPayload(conversations, errors);
  updateStatus("Preparing JSON download...");
  await downloadJson(payload);
  updateStatus(`Download triggered: ${EXPORT_FILENAME}`);
  await chrome.runtime.sendMessage({ type: "clear-export-state" });
  isExporting = false;
}

async function loadExportState() {
  const result = await chrome.storage.local.get(EXPORT_STATE_KEY);
  return result[EXPORT_STATE_KEY];
}

async function saveExportState(state) {
  await chrome.storage.local.set({ [EXPORT_STATE_KEY]: state });
}

async function maybeResumeDomFallback() {
  const state = await loadExportState();
  if (state?.mode === "dom_fallback") {
    isExporting = true;
    updateStatus("Resuming DOM fallback export...");
    await runDomFallback();
  }
}

createExportUI();
maybeResumeDomFallback();
