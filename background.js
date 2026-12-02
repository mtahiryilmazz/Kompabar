const DEFAULTS = {
  enabled: true,
  theme: "system",
  docked: true,
  position: "top",
  align: "left",
  showLabelsOnHover: false,
  showFolderNames: false,
  showFolderNamesOnHover: true,
  pushPage: false,
  autoHide: false,
  iconSize: 18,
  barHeight: 32,
  gap: 6,
  customIcons: {},
  folderColors: {}
};

const faviconDataCache = new Map();
const inFlightFetches = new Map();
let persistentCacheLoaded = false;

async function ensurePersistentFaviconCache() {
  if (persistentCacheLoaded) return;
  persistentCacheLoaded = true;
  try {
    const stored = await chrome.storage.local.get({ roomyFaviconCache: {} });
    const entries = Object.entries(stored.roomyFaviconCache || {});
    for (const [url, dataUrl] of entries) {
      if (typeof dataUrl === "string" && dataUrl.startsWith("data:image")) {
        faviconDataCache.set(url, dataUrl);
      }
    }
  } catch {}
}

async function savePersistentFaviconCache() {
  try {
    const obj = {};
    for (const [url, dataUrl] of faviconDataCache.entries()) {
      if (typeof dataUrl === "string" && dataUrl.startsWith("data:image")) {
        obj[url] = dataUrl;
      }
    }
    await chrome.storage.local.set({ roomyFaviconCache: obj });
  } catch {}
}

function collectBookmarkUrls(node, outSet) {
  if (!node) return;
  if (node.url && /^https?:\/\//i.test(node.url)) {
    outSet.add(node.url);
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectBookmarkUrls(child, outSet);
    }
  }
}

async function blobToDataUrl(blob) {
  if (!blob || blob.size < 48) return "";
  return await new Promise(resolve => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      resolve(res.startsWith("data:image") ? res : "");
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(blob);
  });
}

async function tryFetchImageAsDataUrl(imageUrl, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(imageUrl, { signal: controller.signal, credentials: "omit" });
    if (!resp.ok) return "";
    const ctype = (resp.headers.get("content-type") || "").toLowerCase();
    if (ctype && !ctype.includes("image") && !ctype.includes("octet-stream")) {
      return "";
    }
    const blob = await resp.blob();
    return await blobToDataUrl(blob);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

async function extractIconFromHtml(pageUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch(pageUrl, { signal: controller.signal, credentials: "omit" });
    if (!resp.ok) return "";
    const html = await resp.text();
    const linkMatches = html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/gi) || [];
    for (const tag of linkMatches) {
      const hrefMatch = tag.match(/href=["']([^"']+)["']/i);
      if (hrefMatch && hrefMatch[1]) {
        const resolved = new URL(hrefMatch[1], pageUrl).href;
        const dataUrl = await tryFetchImageAsDataUrl(resolved, 3200);
        if (dataUrl) return dataUrl;
      }
    }
  } catch {
    // Ignore HTML parse errors
  } finally {
    clearTimeout(timer);
  }
  return "";
}

async function resolveFaviconDataUrl(pageUrl) {
  if (faviconDataCache.has(pageUrl)) {
    return faviconDataCache.get(pageUrl);
  }
  if (inFlightFetches.has(pageUrl)) {
    return inFlightFetches.get(pageUrl);
  }

  const task = (async () => {
    let parsed;
    try {
      parsed = new URL(pageUrl);
    } catch {
      return "";
    }

    try {
      const localFavicon = `${chrome.runtime.getURL("_favicon/")}?pageUrl=${encodeURIComponent(parsed.href)}&size=64`;
      const dataUrl = await tryFetchImageAsDataUrl(localFavicon, 1600);
      if (dataUrl && dataUrl.length > 320) {
        faviconDataCache.set(pageUrl, dataUrl);
        return dataUrl;
      }
    } catch {}

    const s2Page = `https://www.google.com/s2/favicons?pageUrl=${encodeURIComponent(parsed.href)}&sz=64`;
    const s2PageData = await tryFetchImageAsDataUrl(s2Page, 3800);
    if (s2PageData && s2PageData.length > 320) {
      faviconDataCache.set(pageUrl, s2PageData);
      return s2PageData;
    }

    const s2Domain = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=64`;
    const s2DomainData = await tryFetchImageAsDataUrl(s2Domain, 3800);
    if (s2DomainData && s2DomainData.length > 320) {
      faviconDataCache.set(pageUrl, s2DomainData);
      return s2DomainData;
    }

    const directIco = await tryFetchImageAsDataUrl(`${parsed.origin}/favicon.ico`, 3200);
    if (directIco && directIco.length > 180) {
      faviconDataCache.set(pageUrl, directIco);
      return directIco;
    }

    const htmlIcon = await extractIconFromHtml(parsed.href);
    if (htmlIcon && htmlIcon.length > 180) {
      faviconDataCache.set(pageUrl, htmlIcon);
      return htmlIcon;
    }

    return "";
  })().finally(() => {
    inFlightFetches.delete(pageUrl);
  });

  inFlightFetches.set(pageUrl, task);
  return task;
}

async function getSettings() {
  const localStore = await chrome.storage.local.get({
    roomySettings: null,
    customIcons: {},
    folderColors: {}
  });
  const syncStore = await chrome.storage.sync.get(DEFAULTS);
  const saved = localStore.roomySettings || syncStore || {};
  return {
    ...DEFAULTS,
    ...saved,
    customIcons: localStore.customIcons || {},
    folderColors: localStore.folderColors || {}
  };
}

async function persistSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...(patch || {}) };
  delete next.customIcons;
  delete next.folderColors;
  await chrome.storage.local.set({ roomySettings: next });
  try {
    await chrome.storage.sync.set(next);
  } catch {
    // Fallback remains safely in storage.local
  }
  return await getSettings();
}

function getBookmarksBar(tree) {
  const children = tree?.[0]?.children || [];
  const normalized = value => (value || "").toLocaleLowerCase().trim();
  const knownNames = [
    "bookmarks bar", "bookmarks toolbar", "yer işaretleri çubuğu",
    "yer imleri çubuğu", "yer işaretleri"
  ];
  return children.find(node => knownNames.includes(normalized(node.title)))
    || children.find(node => node.id === "1")
    || children[0]
    || null;
}

async function buildInitialData() {
  await ensurePersistentFaviconCache();
  const tree = await chrome.bookmarks.getTree();
  const bar = getBookmarksBar(tree);
  const settings = await getSettings();
  const favicons = {};
  const urls = new Set();
  collectBookmarkUrls(bar, urls);
  for (const url of urls) {
    if (faviconDataCache.has(url)) {
      const cached = faviconDataCache.get(url);
      if (cached) favicons[url] = cached;
    }
  }
  return { bar, settings, favicons };
}

async function resolveAndPushMissingFavicons(barNode) {
  await ensurePersistentFaviconCache();
  const urls = new Set();
  collectBookmarkUrls(barNode, urls);
  const missing = Array.from(urls).filter(u => !faviconDataCache.has(u));
  if (!missing.length) return;

  await Promise.all(missing.map(u => resolveFaviconDataUrl(u)));
  await savePersistentFaviconCache();

  const favicons = {};
  for (const url of urls) {
    const val = faviconDataCache.get(url);
    if (val) favicons[url] = val;
  }

  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.filter(tab => tab.id != null).map(tab =>
    chrome.tabs.sendMessage(tab.id, { type: "ROOMY_FAVICONS_UPDATED", favicons }).catch(() => {})
  ));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ROOMY_GET_DATA") {
    buildInitialData().then(data => {
      sendResponse(data);
      resolveAndPushMissingFavicons(data.bar);
    }).catch(error => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === "ROOMY_RENAME_BOOKMARK") {
    chrome.bookmarks.update(message.id, { title: message.title ?? "" })
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === "ROOMY_REMOVE_BOOKMARK") {
    const fn = message.isFolder ? chrome.bookmarks.removeTree : chrome.bookmarks.remove;
    fn(message.id)
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === "ROOMY_SET_CUSTOM_ICON") {
    chrome.storage.local.get({ customIcons: {} }).then(async ({ customIcons }) => {
      const next = { ...(customIcons || {}) };
      if (message.icon) {
        next[message.id] = message.icon;
      } else {
        delete next[message.id];
      }
      await chrome.storage.local.set({ customIcons: next });
      await broadcastUpdate();
      sendResponse({ ok: true });
    }).catch(error => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === "ROOMY_SET_FOLDER_COLOR") {
    chrome.storage.local.get({ folderColors: {} }).then(async ({ folderColors }) => {
      const next = { ...(folderColors || {}) };
      if (message.color) {
        next[message.id] = message.color;
      } else {
        delete next[message.id];
      }
      await chrome.storage.local.set({ folderColors: next });
      await broadcastUpdate();
      sendResponse({ ok: true });
    }).catch(error => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === "ROOMY_UPDATE_SETTING") {
    persistSettings(message.patch || {})
      .then(async () => {
        await broadcastUpdate();
        sendResponse({ ok: true });
      })
      .catch(error => sendResponse({ error: String(error) }));
    return true;
  }
});

async function broadcastUpdate() {
  try {
    const data = await buildInitialData();
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.filter(tab => tab.id != null).map(tab =>
      chrome.tabs.sendMessage(tab.id, { type: "ROOMY_DATA_UPDATED", data }).catch(() => {})
    ));
    resolveAndPushMissingFavicons(data.bar);
  } catch (error) {
    console.warn("[Roomy] Could not broadcast bookmark update:", error);
  }
}

chrome.bookmarks.onCreated.addListener(broadcastUpdate);
chrome.bookmarks.onRemoved.addListener(broadcastUpdate);
chrome.bookmarks.onChanged.addListener(broadcastUpdate);
chrome.bookmarks.onMoved.addListener(broadcastUpdate);
chrome.bookmarks.onChildrenReordered.addListener(broadcastUpdate);
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && (changes.roomySettings || changes.customIcons || changes.folderColors)) {
    broadcastUpdate();
  }
});

const GITHUB_OWNER = "mtahiryilmazz";
const GITHUB_REPO = "Kompabar";
const GITHUB_BRANCH = "main";
const REMOTE_MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/manifest.json`;
const REMOTE_VERSION_URL = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/version.json`;
const REMOTE_FILES = ["manifest.json", "background.js", "content.js", "options.html", "options.js", "popup.html", "popup.js", "ui.css", "version.json"];

function compareVersions(a, b) {
  const pa = String(a || "0").split(".").map(n => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

async function checkGitHubUpdate() {
  const localVer = chrome.runtime.getManifest().version;
  try {
    const verResp = await fetch(`${REMOTE_VERSION_URL}?t=${Date.now()}`, { cache: "no-store" });
    let remoteVer = "";
    let notes = "";
    if (verResp.ok) {
      const vJson = await verResp.json();
      remoteVer = (vJson.version || "").trim();
      notes = vJson.notes || "";
    }
    if (!remoteVer) {
      const mResp = await fetch(`${REMOTE_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (mResp.ok) {
        const mJson = await mResp.json();
        remoteVer = (mJson.version || "").trim();
        notes = mJson.description || "";
      }
    }
    const hasUpdate = Boolean(remoteVer) && compareVersions(remoteVer, localVer) > 0;
    const info = {
      currentVersion: localVer,
      latestVersion: remoteVer || localVer,
      hasUpdate,
      notes,
      checkedAt: new Date().toISOString(),
      repoUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`
    };
    await chrome.storage.local.set({ githubUpdateInfo: info });
    return info;
  } catch (err) {
    const existing = await chrome.storage.local.get({ githubUpdateInfo: null });
    return existing.githubUpdateInfo || {
      currentVersion: localVer,
      latestVersion: localVer,
      hasUpdate: false,
      error: String(err),
      checkedAt: new Date().toISOString(),
      repoUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`
    };
  }
}

async function fetchRemoteBundle() {
  const bundle = {};
  for (const fname of REMOTE_FILES) {
    const resp = await fetch(`https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/${fname}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) {
      throw new Error(`Dosya alınamadı: ${fname} (${resp.status})`);
    }
    bundle[fname] = await resp.text();
  }
  await chrome.storage.local.set({
    githubRemoteBundle: bundle,
    githubBundleFetchedAt: new Date().toISOString()
  });
  return { ok: true, fileCount: Object.keys(bundle).length, fetchedAt: new Date().toISOString() };
}

async function warmStartupCache() {
  await ensurePersistentFaviconCache();
  const tree = await chrome.bookmarks.getTree();
  const bar = getBookmarksBar(tree);
  if (bar) {
    await resolveAndPushMissingFavicons(bar);
  }
}

chrome.runtime.onStartup?.addListener(() => {
  warmStartupCache().catch(() => {});
  checkGitHubUpdate().catch(() => {});
});

chrome.runtime.onInstalled?.addListener(() => {
  warmStartupCache().catch(() => {});
  checkGitHubUpdate().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ROOMY_CHECK_GITHUB_UPDATE") {
    checkGitHubUpdate().then(sendResponse).catch(e => sendResponse({ error: String(e) }));
    return true;
  }
  if (message?.type === "ROOMY_FETCH_GITHUB_BUNDLE") {
    fetchRemoteBundle().then(sendResponse).catch(e => sendResponse({ error: String(e) }));
    return true;
  }
});
