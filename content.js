(() => {
  "use strict";
  const HOST_ID = "__roomy_bookmarks_toolbar_host__";
  const SHIFT_STYLE_ID = "__roomy_page_shift_style__";
  if (document.getElementById(HOST_ID)) return;

  let host = null;
  let shadow = null;
  let latestData = null;
  let activeOverlay = null;
  let hoverTip = null;
  let outsideClickBound = false;

  const PRESET_ICONS = ["⭐", "🔥", "💼", "📌", "🎯", "🛠️", "📂", "🌐", "🎬", "🎵", "🛒", "💡"];
  const FOLDER_COLORS = [
    { label: "Varsayılan", value: "" },
    { label: "Mavi", value: "#3b82f6" },
    { label: "Camgöbeği", value: "#06b6d4" },
    { label: "Yeşil", value: "#22c55e" },
    { label: "Sarı", value: "#eab308" },
    { label: "Turuncu", value: "#f97316" },
    { label: "Kırmızı", value: "#ef4444" },
    { label: "Pembe", value: "#ec4899" },
    { label: "Mor", value: "#a855f7" },
    { label: "İndigo", value: "#6366f1" },
    { label: "Buz", value: "#93c5fd" },
    { label: "Gümüş", value: "#cbd5e1" }
  ];

  // Crisp blue globe SVG data URI so missing/broken favicons render a clear blue globe instead of gray/broken icon
  const BLUE_GLOBE_SVG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Ccircle cx='12' cy='12' r='10' fill='%232563eb'/%3E%3Cellipse cx='12' cy='12' rx='4.6' ry='10' stroke='%23bfdbfe' stroke-width='1.5'/%3E%3Cpath d='M2.5 12h19M4.5 7.2h15M4.5 16.8h15' stroke='%23bfdbfe' stroke-width='1.4' stroke-linecap='round'/%3E%3C/svg%3E";

  const THEME_PALETTES = {
    transparent: {
      bg: "rgba(24, 27, 34, 0.56)",
      menuBg: "rgba(24, 27, 34, 0.94)",
      tipBg: "rgba(26, 28, 34, 0.96)",
      fg: "#f5f7fb",
      muted: "rgba(245, 247, 251, 0.72)",
      border: "rgba(255, 255, 255, 0.22)",
      hover: "rgba(255, 255, 255, 0.16)",
      accent: "#4cc2ff",
      shadow: "rgba(0, 0, 0, 0.34)",
      blur: "blur(16px) saturate(145%)"
    },
    dark: {
      bg: "#14161b",
      menuBg: "#1b1e24",
      tipBg: "#1c1e22",
      fg: "#f4f5f7",
      muted: "#a6acb8",
      border: "rgba(255, 255, 255, 0.14)",
      hover: "rgba(255, 255, 255, 0.12)",
      accent: "#4cc2ff",
      shadow: "rgba(0, 0, 0, 0.42)",
      blur: "none"
    },
    anthracite: {
      bg: "#2b2f38",
      menuBg: "#313640",
      tipBg: "#252830",
      fg: "#eceff4",
      muted: "#b5bcc8",
      border: "rgba(255, 255, 255, 0.16)",
      hover: "rgba(255, 255, 255, 0.13)",
      accent: "#60cdff",
      shadow: "rgba(0, 0, 0, 0.36)",
      blur: "none"
    },
    white: {
      bg: "#ffffff",
      menuBg: "#ffffff",
      tipBg: "#202226",
      fg: "#1f2329",
      muted: "#5c6370",
      border: "rgba(0, 0, 0, 0.14)",
      hover: "rgba(0, 0, 0, 0.07)",
      accent: "#005fb8",
      shadow: "rgba(0, 0, 0, 0.16)",
      blur: "none"
    }
  };

  function resolveThemeKey(rawTheme) {
    if (!rawTheme || rawTheme === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "white";
    }
    if (rawTheme === "light") return "white";
    return THEME_PALETTES[rawTheme] ? rawTheme : "dark";
  }

  function getPalette(rawTheme) {
    return THEME_PALETTES[resolveThemeKey(rawTheme)];
  }

  const sendRequest = () => {
    try {
      if (chrome?.storage?.local) {
        chrome.storage.local.get({ roomySettings: null, customIcons: {}, folderColors: {}, roomyFaviconCache: {} }, cached => {
          if (cached?.roomySettings && !latestData) {
            latestData = {
              bar: null,
              settings: {
                ...cached.roomySettings,
                customIcons: cached.customIcons || {},
                folderColors: cached.folderColors || {}
              },
              favicons: cached.roomyFaviconCache || {}
            };
          }
        });
      }

      chrome.runtime.sendMessage({ type: "ROOMY_GET_DATA" }, response => {
        if (chrome.runtime.lastError) {
          console.warn("[Roomy] Background connection failed:", chrome.runtime.lastError.message);
          return;
        }
        if (!response || response.error) {
          console.warn("[Roomy] No bookmark data:", response?.error || "empty response");
          return;
        }
        latestData = {
          ...response,
          favicons: { ...(latestData?.favicons || {}), ...(response.favicons || {}) }
        };
        render();
      });
    } catch (error) {
      console.warn("[Roomy] Initialization failed:", error);
    }
  };

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-roomy-extension", "true");
    host.style.cssText = [
      "all:initial",
      "position:fixed",
      "top:0",
      "left:0",
      "width:0",
      "height:0",
      "z-index:2147483647",
      "pointer-events:none"
    ].join(";");
    shadow = host.attachShadow({ mode: "open" });
    (document.documentElement || document.body).appendChild(host);
  }

  function clearShiftedElements() {
    document.querySelectorAll("[data-roomy-shifted-top]").forEach(el => {
      el.style.removeProperty("top"); el.style.removeProperty("height");
      delete el.dataset.roomyShiftedTop;
    });
  }

  function removePageShift() {
    const existing = document.getElementById(SHIFT_STYLE_ID);
    if (existing) existing.remove();
    clearShiftedElements();
    const root = document.documentElement;
    if (root) {
      root.style.removeProperty("padding-top");
      root.style.removeProperty("padding-bottom");
    }
  }

  function isFullViewportApp() {
    const bodyChildren = Array.from(document.body?.children || []).filter(
      el => el.id !== HOST_ID && el.id !== SHIFT_STYLE_ID && !["SCRIPT", "STYLE", "LINK"].includes(el.tagName)
    );
    if (!bodyChildren.length) return false;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    return bodyChildren.some(el => {
      const rect = el.getBoundingClientRect();
      const cs = window.getComputedStyle(el);
      const isFixedOrAbs = cs.position === "fixed" || cs.position === "absolute";
      const coversViewport = rect.height >= vh * 0.85 && rect.top <= 4;
      return isFixedOrAbs || coversViewport;
    });
  }

  function shiftFixedElementsDown(offset, anyWidth = false) {
    const vh = window.innerHeight || document.documentElement.clientHeight || 900;
    const candidates = document.querySelectorAll("header, nav, [role='banner'], mat-toolbar, .mat-toolbar, .navbar, .topbar, .app-header, div, section, a, img, span, button, [class*=logo], [class*=header]");
    let count = 0;
    for (const el of candidates) {
      if (count > 200) break;
      if (el.id === HOST_ID || el.id === SHIFT_STYLE_ID || el.closest("#" + HOST_ID)) continue;
      const cs = window.getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "sticky" && !(anyWidth && cs.position === "absolute")) continue;
      const rect = el.getBoundingClientRect();
      if ((!anyWidth && rect.width < window.innerWidth * 0.4) || rect.height <= 0 || rect.height > vh * 0.35) continue;
      if (rect.top >= -2 && rect.top <= offset + 24) {
        const prevTop = parseFloat(cs.top);
        const baseTop = Number.isFinite(prevTop) ? prevTop : rect.top;
        el.style.setProperty("top", `${Math.max(offset, baseTop + offset)}px`, "important");
        el.dataset.roomyShiftedTop = "1";
        count += 1;
      }
    }
  }

  function applyPageOffset(settings, barHeight) {
    removePageShift();
    clearShiftedElements();
    if (!settings.enabled || !settings.pushPage || settings.autoHide || barHeight <= 0) return;

    const offset = settings.docked ? barHeight : barHeight + 12;
    const isBottom = settings.position === "bottom";
    const isGemini = window.location.hostname.includes("gemini.google.com");
    const spaApp = !isGemini && isFullViewportApp();
    const styleEl = document.createElement("style");
    styleEl.id = SHIFT_STYLE_ID;

    if (isBottom) {
      styleEl.textContent = `
        html {
          padding-bottom: ${offset}px !important;
          box-sizing: border-box !important;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
      return;
    }

    if (isGemini) {
      styleEl.textContent = `
        html {
          padding-top: ${offset}px !important;
          box-sizing: border-box !important;
        }
        body {
          height: calc(100dvh - ${offset}px) !important;
          min-height: 0 !important;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
      const run = () => {
        if (!settings.enabled || !settings.pushPage) return;
        clearShiftedElements();
        const vh = window.innerHeight || 900;
        for (const el of document.querySelectorAll("body *")) {
          if (el.closest("#" + HOST_ID) || el.parentElement?.closest("[data-roomy-shifted-top]")) continue;
          const cs = window.getComputedStyle(el);
          if (cs.position !== "fixed" && cs.position !== "absolute" && cs.position !== "sticky") continue;
          const rect = el.getBoundingClientRect();
          if (rect.height <= 0 || rect.width <= 0 || rect.top < -2 || rect.top > offset + 24) continue;
          el.style.setProperty("top", `${offset}px`, "important");
          if (rect.height >= vh * 0.6) el.style.setProperty("height", `calc(100dvh - ${offset}px)`, "important");
          el.dataset.roomyShiftedTop = "1";
        }
      };      run();
      [300, 900, 2000].forEach(ms => setTimeout(run, ms));
      return;
    }

    if (spaApp) {
      styleEl.textContent = `
        html, body {
          overflow-x: hidden !important;
        }
        body > *:not(#${HOST_ID}):not(#${SHIFT_STYLE_ID}):not(script):not(style):not(link) {
          margin-top: ${offset}px !important;
          box-sizing: border-box !important;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
      shiftFixedElementsDown(offset);
      setTimeout(() => {
        if (settings.enabled && settings.pushPage) {
          clearShiftedElements();
          shiftFixedElementsDown(offset);
        }
      }, 450);
    } else {
      styleEl.textContent = `
        html {
          padding-top: ${offset}px !important;
          box-sizing: border-box !important;
        }
        body > header:first-child,
        body > nav:first-child,
        header[style*="position: fixed"],
        header[style*="position: sticky"],
        nav[style*="position: fixed"],
        nav[style*="position: sticky"] {
          top: ${offset}px !important;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
      shiftFixedElementsDown(offset);
    }
  }

  function hideHoverTip() {
    if (hoverTip) {
      hoverTip.remove();
      hoverTip = null;
    }
  }

  function showHoverTip(text, anchorEl, settings, palette) {
    if (!text || !shadow) return;
    hideHoverTip();

    const tip = document.createElement("div");
    tip.className = "hover-url-tip";
    tip.textContent = text;
    tip.style.background = palette.tipBg;
    tip.style.color = "#f4f5f7";
    tip.style.border = "1px solid rgba(255, 255, 255, 0.72)";
    tip.style.boxShadow = "0 4px 14px rgba(0, 0, 0, 0.45)";

    const rect = anchorEl.getBoundingClientRect();
    const isBottom = settings.position === "bottom";
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - 300));
    tip.style.left = `${left}px`;
    if (isBottom) {
      tip.style.bottom = `${Math.max(4, window.innerHeight - rect.top + 3)}px`;
    } else {
      tip.style.top = `${Math.max(4, rect.bottom + 3)}px`;
    }

    shadow.appendChild(tip);
    hoverTip = tip;
  }

  function closeOverlay() {
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
    shadow?.querySelectorAll(".folder.open").forEach(folder => folder.classList.remove("open"));
    shadow?.getElementById("roomy-shell")?.classList.remove("menu-active");
  }

  function getFavicon(url, attempt = 0) {
    try {
      const cached = latestData?.favicons?.[url];
      const hasCached = typeof cached === "string" && cached.startsWith("data:image") && cached.length > 120;
      if (hasCached && attempt === 0) {
        return cached;
      }
      const parsed = new URL(url);
      const hostname = parsed.hostname;
      const offset = hasCached ? 1 : 0;
      const step = attempt - offset;
      if (step === 0) {
        return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=32`;
      }
      if (step === 1) {
        return `https://www.google.com/s2/favicons?pageUrl=${encodeURIComponent(parsed.href)}&sz=64`;
      }
      if (step === 2) {
        return `${parsed.origin}/favicon.ico`;
      }
      return "";
    } catch {
      return "";
    }
  }

  function getJustifyContent(align) {
    if (align === "center") return "center";
    if (align === "right") return "flex-end";
    if (align === "space-between") return "space-between";
    return "flex-start";
  }

  function computeMetrics(settings) {
    const iconSize = Math.max(12, Math.min(40, Number(settings.iconSize) || 18));
    const rawBarHeight = Number(settings.barHeight) || 32;
    const barHeight = Math.max(24, Math.min(56, Math.max(rawBarHeight, iconSize + 8)));
    const gap = Math.max(0, Math.min(24, Number(settings.gap) || 0));
    return { iconSize, barHeight, gap };
  }

  function styles(settings, palette) {
    const isBottom = settings.position === "bottom";
    const isDocked = settings.docked !== false;
    const { iconSize, barHeight, gap } = computeMetrics(settings);
    const justify = getJustifyContent(settings.align);

    const shellPos = isDocked
      ? `${isBottom ? "bottom: 0;" : "top: 0;"} left: 0; right: 0; width: 100%;`
      : `${isBottom ? "bottom: 8px;" : "top: 8px;"} left: 10px; right: 10px;`;

    const backdropRule = palette.blur !== "none"
      ? `backdrop-filter: ${palette.blur}; -webkit-backdrop-filter: ${palette.blur};`
      : (!isDocked ? "backdrop-filter: blur(12px);" : "");

    const barShape = isDocked
      ? `width: 100%; height: ${barHeight}px; padding: 2px 8px; border-radius: 0; ${isBottom ? "border-top: 1px solid var(--border);" : "border-bottom: 1px solid var(--border);"} ${backdropRule}`
      : `max-width: 100%; height: ${barHeight + 4}px; padding: 3px 7px; border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 4px 18px var(--shadow); ${backdropRule}`;

    const autoHideCss = settings.autoHide
      ? `
        #roomy-shell {
          padding-${isBottom ? "top" : "bottom"}: 8px;
          transform: translateY(${isBottom ? "calc(100% - 4px)" : "calc(-100% + 4px)"});
          transition: transform 0.16s ease;
        }
        #roomy-shell:hover,
        #roomy-shell:focus-within,
        #roomy-shell.menu-active {
          transform: translateY(0);
        }
      `
      : "";

    const folderLabelCss = settings.showFolderNames
      ? `.folder > .item .label { display: inline-block; margin-left: 6px; }`
      : "";

    const hoverLabelCss = settings.showLabelsOnHover
      ? `.entry > .item .label, .folder > .item .label { display: inline-block; margin-left: 6px; }`
      : "";

    return `
      * { box-sizing: border-box; }
      #roomy-shell {
        all: initial;
        position: fixed;
        ${shellPos}
        z-index: 2147483647;
        display: flex;
        justify-content: ${isDocked ? "stretch" : justify};
        pointer-events: none;
        font: 13px/1.35 "Segoe UI Variable","Segoe UI",Arial,sans-serif;
        --bg: ${palette.bg};
        --menu-bg: ${palette.menuBg};
        --fg: ${palette.fg};
        --muted: ${palette.muted};
        --border: ${palette.border};
        --hover: ${palette.hover};
        --accent: ${palette.accent};
        --shadow: ${palette.shadow};
      }
      ${autoHideCss}
      #roomy-bar {
        all: initial;
        pointer-events: auto;
        display: flex;
        align-items: center;
        justify-content: ${justify};
        gap: ${gap}px;
        ${barShape}
        color: var(--fg);
        background: var(--bg);
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
        white-space: nowrap;
        font: 13px/1.35 "Segoe UI Variable","Segoe UI",Arial,sans-serif;
      }
      #roomy-bar::-webkit-scrollbar { display: none; }
      .entry, .folder {
        all: initial;
        position: relative;
        display: inline-flex;
        flex: 0 0 auto;
        align-items: center;
      }
      .item {
        all: unset;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: ${iconSize + 10}px;
        height: ${barHeight - 6}px;
        padding: 2px 6px;
        border-radius: 6px;
        color: var(--fg);
        cursor: pointer;
        text-decoration: none;
        font: ${Math.max(12, Math.min(14, Math.round(iconSize * 0.72)))}px "Segoe UI Variable","Segoe UI",Arial,sans-serif;
      }
      .entry:hover .item, .folder:hover > .item, .item:focus-visible, .folder.open > .item {
        background: var(--hover);
        outline: none;
      }
      .item img {
        display: block;
        width: ${iconSize}px;
        height: ${iconSize}px;
        object-fit: contain;
        border-radius: 3px;
        flex: 0 0 auto;
      }
      .custom-emoji {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: ${iconSize}px;
        height: ${iconSize}px;
        font-size: ${Math.max(12, iconSize - 1)}px;
        line-height: 1;
        flex: 0 0 auto;
      }
      .folder-icon-svg {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: ${iconSize}px;
        height: ${iconSize}px;
        color: var(--folder-color, #eab308);
        flex: 0 0 auto;
      }
      .folder-icon-svg svg {
        width: ${iconSize}px;
        height: ${iconSize}px;
        fill: currentColor;
        display: block;
      }
      .folder-colored > .item,
      .folder-colored > .item .label {
        color: var(--folder-color) !important;
      }
      .folder-colored > .item {
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
      }
      .folder-colored:hover > .item,
      .folder-colored.open > .item {
        background: var(--hover) !important;
        border: none !important;
      }
      .label {
        display: none;
        max-width: 180px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      ${folderLabelCss}
      ${hoverLabelCss}
      .hover-url-tip {
        all: initial;
        pointer-events: none;
        position: fixed;
        z-index: 2147483647;
        max-width: min(420px, 92vw);
        padding: 4px 8px;
        font: 12.5px/1.3 "Segoe UI Variable","Segoe UI",Arial,sans-serif;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .zoom-group {
        all: initial;
        display: inline-flex;
        align-items: center;
        gap: 2px;
        margin-left: auto;
        padding-left: 8px;
        flex: 0 0 auto;
      }
      .zoom-btn {
        all: unset;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 22px;
        height: ${barHeight - 8}px;
        padding: 0 5px;
        border-radius: 4px;
        color: var(--fg);
        opacity: 0.72;
        cursor: pointer;
        font: 700 12px/1 Arial, sans-serif;
      }
      .zoom-btn:hover {
        opacity: 1;
        background: var(--hover);
      }
      .floating-menu, .context-card {
        all: initial;
        pointer-events: auto;
        position: fixed;
        z-index: 2147483647;
        min-width: 220px;
        max-width: min(350px, 90vw);
        max-height: 76vh;
        overflow: auto;
        padding: 6px;
        border: 1px solid var(--border);
        border-radius: 9px;
        background: var(--menu-bg);
        color: var(--fg);
        box-shadow: 0 10px 28px var(--shadow);
        backdrop-filter: blur(18px);
        font: 13px/1.35 "Segoe UI Variable","Segoe UI",Arial,sans-serif;
      }
      .floating-menu .entry, .floating-menu .folder {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        width: 100%;
      }
      .floating-menu .item {
        justify-content: flex-start;
        width: 100%;
        height: 30px;
      }
      .floating-menu .label {
        display: inline-block;
        margin-left: 6px;
        max-width: 255px;
      }
      .floating-menu .sub-menu {
        display: none;
        padding-left: 14px;
        border-left: 1px solid var(--border);
        margin: 2px 0 4px 10px;
      }
      .floating-menu .folder.expanded > .sub-menu {
        display: block;
      }
      .ctx-title {
        padding: 4px 8px 6px;
        font-size: 11px;
        color: var(--muted);
        border-bottom: 1px solid var(--border);
        margin-bottom: 4px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctx-action {
        all: unset;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 7px 8px;
        border-radius: 6px;
        cursor: pointer;
        color: var(--fg);
        font: 13px "Segoe UI Variable","Segoe UI",Arial,sans-serif;
      }
      .ctx-action:hover {
        background: var(--hover);
      }
      .ctx-action.danger {
        color: #e05252;
      }
      .ctx-form {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding: 4px;
      }
      .ctx-input {
        all: unset;
        box-sizing: border-box;
        width: 100%;
        padding: 6px 8px;
        border: 1px solid var(--border);
        border-radius: 6px;
        color: var(--fg);
        background: var(--hover);
        font: 13px "Segoe UI Variable","Segoe UI",Arial,sans-serif;
      }
      .emoji-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 4px;
      }
      .emoji-pick {
        all: unset;
        box-sizing: border-box;
        display: grid;
        place-items: center;
        height: 28px;
        border-radius: 5px;
        cursor: pointer;
        font-size: 15px;
      }
      .emoji-pick:hover {
        background: var(--hover);
      }
      .color-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 6px;
        padding: 2px 0;
      }
      .color-swatch {
        all: unset;
        box-sizing: border-box;
        height: 26px;
        border-radius: 6px;
        border: 1px solid var(--border);
        cursor: pointer;
        display: grid;
        place-items: center;
        font-size: 11px;
        font-weight: 700;
        color: #fff;
        text-shadow: 0 1px 2px rgba(0,0,0,0.7);
      }
      .color-swatch.clear {
        background: var(--hover);
        color: var(--fg);
        text-shadow: none;
      }
      .color-swatch:hover {
        transform: scale(1.05);
      }
      .ctx-btn-row {
        display: flex;
        gap: 6px;
      }
      .ctx-btn {
        all: unset;
        box-sizing: border-box;
        flex: 1;
        text-align: center;
        padding: 6px 8px;
        border-radius: 6px;
        cursor: pointer;
        font: 600 12px "Segoe UI Variable","Segoe UI",Arial,sans-serif;
        background: var(--hover);
        color: var(--fg);
      }
      .ctx-btn.primary {
        background: var(--accent);
        color: #fff;
      }
      .empty {
        padding: 4px 8px;
        color: var(--fg);
        opacity: .75;
        font: 12px Arial, sans-serif;
      }
    `;
  }

  function applyThemeVars(el, palette) {
    el.style.setProperty("--bg", palette.bg);
    el.style.setProperty("--menu-bg", palette.menuBg);
    el.style.setProperty("--fg", palette.fg);
    el.style.setProperty("--muted", palette.muted);
    el.style.setProperty("--border", palette.border);
    el.style.setProperty("--hover", palette.hover);
    el.style.setProperty("--accent", palette.accent);
    el.style.setProperty("--shadow", palette.shadow);
  }

  function positionFloatingBox(box, anchorRect, settings) {
    const isBottom = settings.position === "bottom";
    const left = Math.max(6, Math.min(anchorRect.left, window.innerWidth - 260));
    box.style.left = `${left}px`;
    if (isBottom) {
      box.style.bottom = `${Math.max(4, window.innerHeight - anchorRect.top + 4)}px`;
    } else {
      box.style.top = `${Math.max(4, anchorRect.bottom + 4)}px`;
    }
  }

  function createBlueGlobeFallback(isFolder) {
    if (isFolder) {
      const span = document.createElement("span");
      span.className = "custom-emoji";
      span.textContent = "📁";
      return span;
    }
    const img = document.createElement("img");
    img.alt = "";
    img.src = BLUE_GLOBE_SVG;
    img.dataset.roomyGlobe = "1";
    return img;
  }

  function renderIconElement(node, isFolder) {
    const custom = latestData?.settings?.customIcons?.[node.id];
    if (custom) {
      if (custom.startsWith("http://") || custom.startsWith("https://") || custom.startsWith("data:")) {
        const img = document.createElement("img");
        img.alt = "";
        img.src = custom;
        img.onerror = () => {
          img.replaceWith(createBlueGlobeFallback(isFolder));
        };
        return img;
      }
      const span = document.createElement("span");
      span.className = "custom-emoji";
      span.textContent = custom;
      return span;
    }

    if (isFolder) {
      const color = latestData?.settings?.folderColors?.[node.id] || "#eab308";
      const folderWrap = document.createElement("span");
      folderWrap.className = "folder-icon-svg";
      folderWrap.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6z"/></svg>`;
      folderWrap.style.setProperty("color", color, "important");
      const svg = folderWrap.querySelector("svg");
      if (svg) svg.style.setProperty("fill", color, "important");
      return folderWrap;
    }

    const firstSrc = getFavicon(node.url, 0);
    if (!firstSrc) {
      return createBlueGlobeFallback(false);
    }

    const img = document.createElement("img");
    img.alt = "";
    let attempt = 0;
    img.src = firstSrc;
    img.onerror = () => {
      attempt += 1;
      const nextSrc = getFavicon(node.url, attempt);
      if (nextSrc) {
        img.src = nextSrc;
        return;
      }
      img.replaceWith(createBlueGlobeFallback(false));
    };
    return img;
  }

  function applyFolderColor(wrapper, nodeId) {
    const raw = latestData?.settings?.folderColors?.[nodeId];
    const color = typeof raw === "string" ? raw.trim() : "";
    const effectiveColor = color || "#eab308";
    const btn = wrapper.querySelector(":scope > .item");
    wrapper.style.setProperty("--folder-color", effectiveColor);
    const svg = wrapper.querySelector(":scope > .item .folder-icon-svg svg");
    if (svg) {
      svg.style.setProperty("fill", effectiveColor, "important");
    }
    if (color) {
      wrapper.classList.add("folder-colored");
      if (btn) {
        btn.style.setProperty("color", color, "important");
        btn.style.setProperty("background", "transparent", "important");
        btn.style.setProperty("border", "none", "important");
        btn.style.setProperty("box-shadow", "none", "important");
      }
      const lbl = wrapper.querySelector(":scope > .item .label");
      if (lbl) {
        lbl.style.setProperty("color", color, "important");
      }
    } else {
      wrapper.classList.remove("folder-colored");
      if (btn) {
        btn.style.removeProperty("color");
        btn.style.removeProperty("background");
        btn.style.removeProperty("border");
        btn.style.removeProperty("box-shadow");
      }
    }
  }

  function openItemContextMenu(node, anchorEl, settings, palette) {
    hideHoverTip();
    closeOverlay();
    const shell = shadow?.getElementById("roomy-shell");
    shell?.classList.add("menu-active");

    const isFolder = Array.isArray(node.children);
    const card = document.createElement("div");
    card.className = "context-card";
    applyThemeVars(card, palette);

    const showMainActions = () => {
      card.replaceChildren();
      const header = document.createElement("div");
      header.className = "ctx-title";
      header.textContent = node.title || node.url || (isFolder ? "Klasör" : "Yer İmi");

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "ctx-action";
      renameBtn.textContent = "✏️ Yeniden adlandır";
      renameBtn.addEventListener("click", () => showRenameForm());

      const iconBtn = document.createElement("button");
      iconBtn.type = "button";
      iconBtn.className = "ctx-action";
      iconBtn.textContent = "🎨 Simge değiştir";
      iconBtn.addEventListener("click", () => showIconPicker());

      card.append(header, renameBtn, iconBtn);

      if (isFolder) {
        const colorBtn = document.createElement("button");
        colorBtn.type = "button";
        colorBtn.className = "ctx-action";
        colorBtn.textContent = "🌈 Klasör rengi";
        colorBtn.addEventListener("click", () => showFolderColorPicker());
        card.appendChild(colorBtn);
      }

      if (latestData?.settings?.customIcons?.[node.id]) {
        const resetIconBtn = document.createElement("button");
        resetIconBtn.type = "button";
        resetIconBtn.className = "ctx-action";
        resetIconBtn.textContent = "↩️ Varsayılan simgeye dön";
        resetIconBtn.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "ROOMY_SET_CUSTOM_ICON", id: node.id, icon: "" }, () => closeOverlay());
        });
        card.appendChild(resetIconBtn);
      }

      if (isFolder && latestData?.settings?.folderColors?.[node.id]) {
        const resetColorBtn = document.createElement("button");
        resetColorBtn.type = "button";
        resetColorBtn.className = "ctx-action";
        resetColorBtn.textContent = "🎨 Klasör rengini sıfırla";
        resetColorBtn.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "ROOMY_SET_FOLDER_COLOR", id: node.id, color: "" }, () => closeOverlay());
        });
        card.appendChild(resetColorBtn);
      }

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "ctx-action danger";
      deleteBtn.textContent = "🗑️ Sil";
      deleteBtn.addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "ROOMY_REMOVE_BOOKMARK", id: node.id, isFolder }, () => closeOverlay());
      });
      card.appendChild(deleteBtn);
    };

    const showFolderColorPicker = () => {
      card.replaceChildren();
      const form = document.createElement("div");
      form.className = "ctx-form";

      const title = document.createElement("div");
      title.className = "ctx-title";
      title.textContent = "Klasör rengi seçin veya HEX girin";

      const grid = document.createElement("div");
      grid.className = "color-grid";
      FOLDER_COLORS.forEach(item => {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.title = item.label;
        sw.className = item.value ? "color-swatch" : "color-swatch clear";
        if (item.value) {
          sw.style.backgroundColor = item.value;
          sw.textContent = "●";
        } else {
          sw.textContent = "✕";
        }
        sw.addEventListener("click", () => {
          chrome.runtime.sendMessage(
            { type: "ROOMY_SET_FOLDER_COLOR", id: node.id, color: item.value },
            () => closeOverlay()
          );
        });
        grid.appendChild(sw);
      });

      const input = document.createElement("input");
      input.className = "ctx-input";
      input.type = "text";
      input.placeholder = "Örn: #3b82f6 veya #22c55e";
      input.value = latestData?.settings?.folderColors?.[node.id] || "";

      const row = document.createElement("div");
      row.className = "ctx-btn-row";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "ctx-btn";
      cancelBtn.textContent = "Geri";
      cancelBtn.addEventListener("click", showMainActions);

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "ctx-btn primary";
      saveBtn.textContent = "Uygula";
      saveBtn.addEventListener("click", () => {
        const val = input.value.trim();
        chrome.runtime.sendMessage(
          { type: "ROOMY_SET_FOLDER_COLOR", id: node.id, color: val },
          () => closeOverlay()
        );
      });

      row.append(cancelBtn, saveBtn);
      form.append(title, grid, input, row);
      card.appendChild(form);
    };

    const showRenameForm = () => {
      card.replaceChildren();
      const form = document.createElement("div");
      form.className = "ctx-form";

      const title = document.createElement("div");
      title.className = "ctx-title";
      title.textContent = "Yeni ad (boş bırakılabilir)";

      const input = document.createElement("input");
      input.className = "ctx-input";
      input.type = "text";
      input.value = node.title || "";

      const row = document.createElement("div");
      row.className = "ctx-btn-row";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "ctx-btn";
      cancelBtn.textContent = "Vazgeç";
      cancelBtn.addEventListener("click", showMainActions);

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "ctx-btn primary";
      saveBtn.textContent = "Kaydet";

      const commit = () => {
        const nextTitle = input.value.trim();
        chrome.runtime.sendMessage(
          { type: "ROOMY_RENAME_BOOKMARK", id: node.id, title: nextTitle },
          () => closeOverlay()
        );
      };

      saveBtn.addEventListener("click", commit);
      input.addEventListener("keydown", e => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") closeOverlay();
      });

      row.append(cancelBtn, saveBtn);
      form.append(title, input, row);
      card.appendChild(form);
      setTimeout(() => { input.focus(); input.select(); }, 0);
    };

    const showIconPicker = () => {
      card.replaceChildren();
      const form = document.createElement("div");
      form.className = "ctx-form";

      const title = document.createElement("div");
      title.className = "ctx-title";
      title.textContent = "Simge seçin veya URL/Emoji girin";

      const grid = document.createElement("div");
      grid.className = "emoji-grid";
      PRESET_ICONS.forEach(emoji => {
        const pick = document.createElement("button");
        pick.type = "button";
        pick.className = "emoji-pick";
        pick.textContent = emoji;
        pick.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "ROOMY_SET_CUSTOM_ICON", id: node.id, icon: emoji }, () => closeOverlay());
        });
        grid.appendChild(pick);
      });

      const input = document.createElement("input");
      input.className = "ctx-input";
      input.type = "text";
      input.placeholder = "Emoji (🚀) veya https://...png";
      input.value = latestData?.settings?.customIcons?.[node.id] || "";

      const row = document.createElement("div");
      row.className = "ctx-btn-row";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "ctx-btn";
      cancelBtn.textContent = "Geri";
      cancelBtn.addEventListener("click", showMainActions);

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "ctx-btn primary";
      saveBtn.textContent = "Uygula";
      saveBtn.addEventListener("click", () => {
        const val = input.value.trim();
        chrome.runtime.sendMessage({ type: "ROOMY_SET_CUSTOM_ICON", id: node.id, icon: val }, () => closeOverlay());
      });

      row.append(cancelBtn, saveBtn);
      form.append(title, grid, input, row);
      card.appendChild(form);
    };

    showMainActions();
    positionFloatingBox(card, anchorEl.getBoundingClientRect(), settings);
    card.addEventListener("click", e => e.stopPropagation());
    shadow.appendChild(card);
    activeOverlay = card;
  }

  function buildMenuList(children, settings, palette, isSubMenu = false) {
    const container = document.createElement("div");
    container.className = isSubMenu ? "sub-menu" : "menu-list";

    (children || []).forEach(child => {
      if (Array.isArray(child.children)) {
        const folderWrap = document.createElement("div");
        folderWrap.className = "folder";
        applyFolderColor(folderWrap, child.id);

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "item";

        const folderName = child.title || "Klasör";
        const icon = renderIconElement(child, true);
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = folderName;

        btn.append(icon, label);
        const sub = buildMenuList(child.children, settings, palette, true);

        btn.addEventListener("mouseenter", () => {
          if (settings.showFolderNamesOnHover !== false) {
            showHoverTip(folderName, btn, settings, palette);
          }
        });
        btn.addEventListener("mouseleave", hideHoverTip);
        btn.addEventListener("click", e => {
          e.stopPropagation();
          folderWrap.classList.toggle("expanded");
        });
        btn.addEventListener("contextmenu", e => {
          e.preventDefault();
          e.stopPropagation();
          openItemContextMenu(child, btn, settings, palette);
        });

        folderWrap.append(btn, sub);
        container.appendChild(folderWrap);
      } else if (child.url) {
        const link = document.createElement("a");
        link.className = "item";
        link.href = child.url;

        const icon = renderIconElement(child, false);
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = child.title || child.url;

        link.addEventListener("mouseenter", () => showHoverTip(child.url, link, settings, palette));
        link.addEventListener("mouseleave", hideHoverTip);
        link.addEventListener("contextmenu", e => {
          e.preventDefault();
          e.stopPropagation();
          openItemContextMenu(child, link, settings, palette);
        });

        link.append(icon, label);
        container.appendChild(link);
      }
    });

    return container;
  }

  function openFolderMenu(folderEl, buttonEl, children, settings, palette) {
    const wasOpen = folderEl.classList.contains("open");
    hideHoverTip();
    closeOverlay();
    if (wasOpen) return;

    folderEl.classList.add("open");
    const shell = shadow?.getElementById("roomy-shell");
    shell?.classList.add("menu-active");

    const menu = document.createElement("div");
    menu.className = "floating-menu";
    applyThemeVars(menu, palette);
    menu.appendChild(buildMenuList(children, settings, palette, false));

    positionFloatingBox(menu, buttonEl.getBoundingClientRect(), settings);
    menu.addEventListener("click", e => e.stopPropagation());
    shadow.appendChild(menu);
    activeOverlay = menu;
  }

  function createBookmarkNode(node, settings, palette) {
    const isFolder = Array.isArray(node.children);
    if (!isFolder && !node.url) return document.createDocumentFragment();

    const wrapper = document.createElement("div");
    wrapper.className = isFolder ? "folder" : "entry";
    if (isFolder) {
      applyFolderColor(wrapper, node.id);
    }

    const mainEl = document.createElement(isFolder ? "button" : "a");
    mainEl.className = "item";
    if (isFolder) {
      mainEl.type = "button";
    } else {
      mainEl.href = node.url;
    }

    const folderName = node.title || "Klasör";
    const displayLabel = node.title || "";
    const ariaText = node.title || node.url || (isFolder ? "Klasör" : "Yer İmi");
    mainEl.setAttribute("aria-label", ariaText);

    const iconEl = renderIconElement(node, isFolder);
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = displayLabel;
    mainEl.append(iconEl, label);

    if (isFolder) {
      mainEl.addEventListener("mouseenter", () => {
        if (settings.showFolderNamesOnHover !== false) {
          showHoverTip(folderName, wrapper, settings, palette);
        }
      });
      mainEl.addEventListener("mouseleave", hideHoverTip);
      mainEl.addEventListener("click", event => {
        event.stopPropagation();
        openFolderMenu(wrapper, mainEl, node.children, settings, palette);
      });
    } else if (node.url) {
      mainEl.addEventListener("mouseenter", () => showHoverTip(node.url, wrapper, settings, palette));
      mainEl.addEventListener("mouseleave", hideHoverTip);
    }

    mainEl.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      openItemContextMenu(node, wrapper, settings, palette);
    });

    wrapper.append(mainEl);
    return wrapper;
  }

  function createQuickZoomControls(settings) {
    const group = document.createElement("div");
    group.className = "zoom-group";

    const decBtn = document.createElement("button");
    decBtn.type = "button";
    decBtn.className = "zoom-btn";
    decBtn.setAttribute("aria-label", "Boyutu küçült");
    decBtn.textContent = "A−";
    decBtn.addEventListener("click", e => {
      e.stopPropagation();
      const { iconSize, barHeight } = computeMetrics(settings);
      const nextIcon = Math.max(12, iconSize - 2);
      const nextBar = Math.max(24, barHeight - 2);
      chrome.runtime.sendMessage({
        type: "ROOMY_UPDATE_SETTING",
        patch: { iconSize: nextIcon, barHeight: nextBar }
      });
    });

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.className = "zoom-btn";
    incBtn.setAttribute("aria-label", "Boyutu büyüt");
    incBtn.textContent = "A+";
    incBtn.addEventListener("click", e => {
      e.stopPropagation();
      const { iconSize, barHeight } = computeMetrics(settings);
      const nextIcon = Math.min(40, iconSize + 2);
      const nextBar = Math.min(56, Math.max(barHeight + 2, nextIcon + 10));
      chrome.runtime.sendMessage({
        type: "ROOMY_UPDATE_SETTING",
        patch: { iconSize: nextIcon, barHeight: nextBar }
      });
    });

    group.append(decBtn, incBtn);
    return group;
  }

  function render() {
    if (!latestData?.settings) return;
    ensureHost();
    const settings = latestData.settings;
    hideHoverTip();
    closeOverlay();
    shadow.replaceChildren();

    const { barHeight } = computeMetrics(settings);

    if (!settings.enabled || !latestData.bar) {
      applyPageOffset(settings, 0);
      return;
    }

    const palette = getPalette(settings.theme);

    const shell = document.createElement("div");
    shell.id = "roomy-shell";

    const bar = document.createElement("nav");
    bar.id = "roomy-bar";
    bar.setAttribute("aria-label", "Bookmarks toolbar");

    const entries = latestData.bar.children || [];
    if (!entries.length) {
      const empty = document.createElement("span");
      empty.className = "empty";
      empty.textContent = "Yer İmleri Çubuğunda öğe yok";
      bar.appendChild(empty);
    } else {
      entries.forEach(node => bar.appendChild(createBookmarkNode(node, settings, palette)));
    }

    bar.appendChild(createQuickZoomControls(settings));

    const style = document.createElement("style");
    style.textContent = styles(settings, palette);
    shell.appendChild(bar);
    shadow.append(style, shell);

    applyPageOffset(settings, barHeight);

    if (!outsideClickBound) {
      outsideClickBound = true;
      document.addEventListener("click", event => {
        if (host && !host.contains(event.target)) {
          hideHoverTip();
          closeOverlay();
        }
      }, { capture: true });
    }
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "ROOMY_DATA_UPDATED") {
      latestData = message.data;
      render();
    } else if (message?.type === "ROOMY_FAVICONS_UPDATED" && latestData) {
      latestData.favicons = { ...(latestData.favicons || {}), ...(message.favicons || {}) };
      render();
    }
  });

  const observer = new MutationObserver(() => {
    if (host && !host.isConnected) {
      host = null;
      shadow = null;
      render();
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    if (latestData) render();
  });

  sendRequest();
})();


