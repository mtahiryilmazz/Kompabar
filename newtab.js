(() => {
  "use strict";
  const grid = document.getElementById("ntGrid");
  const search = document.getElementById("ntSearch");
  const optBtn = document.getElementById("ntOptions");
  const bmBtn = document.getElementById("ntBookmarks");

  optBtn?.addEventListener("click", () => chrome.runtime.openOptionsPage());
  bmBtn?.addEventListener("click", () => chrome.tabs.create({ url: "chrome://bookmarks/" }));

  function syncTheme(rawTheme) {
    const resolved = rawTheme === "light" ? "white" : (rawTheme || "system");
    if (resolved === "system") {
      document.body.dataset.uiTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "white";
    } else {
      document.body.dataset.uiTheme = resolved;
    }
  }

  function flattenBookmarks(node, list = []) {
    if (!node) return list;
    if (node.url && /^https?:\/\//i.test(node.url)) {
      list.push(node);
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) flattenBookmarks(ch, list);
    }
    return list;
  }

  function renderTiles(items, favicons, query = "") {
    if (!grid) return;
    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter(it => (it.title || "").toLowerCase().includes(q) || (it.url || "").toLowerCase().includes(q))
      : items.slice(0, 18);

    grid.replaceChildren();
    for (const item of filtered) {
      const a = document.createElement("a");
      a.className = "nt-tile";
      a.href = item.url;
      a.title = item.title || item.url;

      const fav = favicons?.[item.url];
      if (fav) {
        const img = document.createElement("img");
        img.src = fav;
        img.alt = "";
        a.appendChild(img);
      } else {
        const ico = document.createElement("span");
        ico.className = "ico";
        ico.textContent = "🌐";
        a.appendChild(ico);
      }

      const title = document.createElement("span");
      title.className = "title";
      title.textContent = item.title || item.url;
      a.appendChild(title);
      grid.appendChild(a);
    }
  }

  let cachedItems = [];
  let cachedFavicons = {};

  chrome.runtime.sendMessage({ type: "ROOMY_GET_DATA" }, resp => {
    if (!resp || resp.error) return;
    syncTheme(resp.settings?.theme);
    cachedItems = flattenBookmarks(resp.bar);
    cachedFavicons = resp.favicons || {};
    renderTiles(cachedItems, cachedFavicons, search?.value || "");
  });

  chrome.runtime.onMessage.addListener(msg => {
    if (msg?.type === "ROOMY_DATA_UPDATED" && msg.data) {
      syncTheme(msg.data.settings?.theme);
      cachedItems = flattenBookmarks(msg.data.bar);
      cachedFavicons = msg.data.favicons || cachedFavicons;
      renderTiles(cachedItems, cachedFavicons, search?.value || "");
    } else if (msg?.type === "ROOMY_FAVICONS_UPDATED" && msg.favicons) {
      cachedFavicons = { ...cachedFavicons, ...msg.favicons };
      renderTiles(cachedItems, cachedFavicons, search?.value || "");
    }
  });

  search?.addEventListener("input", () => {
    renderTiles(cachedItems, cachedFavicons, search.value);
  });

  search?.addEventListener("keydown", e => {
    if (e.key === "Enter" && search.value.trim()) {
      const val = search.value.trim();
      const target = /^https?:\/\//i.test(val)
        ? val
        : `https://www.google.com/search?q=${encodeURIComponent(val)}`;
      window.location.href = target;
    }
  });
})();
