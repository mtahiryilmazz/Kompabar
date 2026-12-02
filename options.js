const defaults = {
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
  gap: 6
};

const checkIds = ["enabled", "docked", "pushPage", "autoHide", "showLabelsOnHover", "showFolderNames", "showFolderNamesOnHover"];
const valueIds = ["theme", "position", "iconSize", "barHeight", "gap"];
const saved = document.getElementById("saved");
const alignBtns = Array.from(document.querySelectorAll(".align-btn[data-align]"));
let currentAlign = "left";

function syncUiTheme(rawTheme) {
  const resolved = rawTheme === "light" ? "white" : (rawTheme || "system");
  if (resolved === "system") {
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.body.dataset.uiTheme = dark ? "dark" : "white";
  } else {
    document.body.dataset.uiTheme = resolved;
  }
}

function renderAlignButtons() {
  alignBtns.forEach(btn => btn.classList.toggle("active", btn.dataset.align === currentAlign));
}

function readForm() {
  return {
    enabled: document.getElementById("enabled").checked,
    docked: document.getElementById("docked").checked,
    pushPage: document.getElementById("pushPage").checked,
    autoHide: document.getElementById("autoHide").checked,
    showLabelsOnHover: document.getElementById("showLabelsOnHover").checked,
    showFolderNames: document.getElementById("showFolderNames").checked,
    showFolderNamesOnHover: document.getElementById("showFolderNamesOnHover").checked,
    theme: document.getElementById("theme").value,
    position: document.getElementById("position").value,
    align: currentAlign,
    iconSize: Number(document.getElementById("iconSize").value),
    barHeight: Number(document.getElementById("barHeight").value),
    gap: Number(document.getElementById("gap").value)
  };
}

function updateOutputs() {
  document.getElementById("iconSizeValue").textContent = `${document.getElementById("iconSize").value} px`;
  document.getElementById("barHeightValue").textContent = `${document.getElementById("barHeight").value} px`;
  document.getElementById("gapValue").textContent = `${document.getElementById("gap").value} px`;
}

async function loadSavedSettings() {
  const localData = await chrome.storage.local.get({ roomySettings: null });
  if (localData.roomySettings) {
    return { ...defaults, ...localData.roomySettings };
  }
  const syncData = await chrome.storage.sync.get(defaults);
  return { ...defaults, ...syncData };
}

async function persistAll(nextSettings) {
  await chrome.storage.local.set({ roomySettings: nextSettings });
  try {
    await chrome.storage.sync.set(nextSettings);
  } catch {}
}

async function save() {
  const payload = readForm();
  syncUiTheme(payload.theme);
  await persistAll(payload);
  updateOutputs();
  saved.textContent = "Kaydedildi.";
  clearTimeout(save.timer);
  save.timer = setTimeout(() => {
    saved.textContent = "Ayarlar otomatik kaydedilir.";
  }, 1400);
}

function applyToForm(settings) {
  const normalized = { ...defaults, ...settings };
  if (normalized.theme === "light") normalized.theme = "white";
  syncUiTheme(normalized.theme);
  currentAlign = normalized.align || "left";
  renderAlignButtons();
  for (const id of checkIds) {
    const el = document.getElementById(id);
    if (el) el.checked = Boolean(normalized[id]);
  }
  for (const id of valueIds) {
    const el = document.getElementById(id);
    if (el) el.value = normalized[id] ?? defaults[id];
  }
  updateOutputs();
}

loadSavedSettings().then(settings => {
  applyToForm(settings);
  for (const id of [...checkIds, ...valueIds]) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.addEventListener("input", save);
    el.addEventListener("change", save);
  }
});

alignBtns.forEach(btn => {
  btn.addEventListener("click", () => {
    currentAlign = btn.dataset.align;
    renderAlignButtons();
    save();
  });
});

window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
  const cur = document.getElementById("theme")?.value;
  if (cur === "system") syncUiTheme("system");
});

const openBm = () => chrome.tabs.create({ url: "chrome://bookmarks/" });
document.getElementById("openBookmarks").addEventListener("click", openBm);
document.getElementById("openBookmarksTop").addEventListener("click", openBm);

document.getElementById("resetIcons").addEventListener("click", async () => {
  await chrome.storage.local.set({ customIcons: {}, folderColors: {} });
  saved.textContent = "Özel simgeler ve klasör renkleri sıfırlandı.";
});

document.getElementById("resetDefaults").addEventListener("click", async () => {
  await persistAll(defaults);
  applyToForm(defaults);
  saved.textContent = "Varsayılanlara dönüldü.";
});

async function refreshGitHubUi() {
  const titleEl = document.getElementById("ghStatusTitle");
  const descEl = document.getElementById("ghStatusDesc");
  const rowEl = document.getElementById("ghDownloadRow");
  const infoEl = document.getElementById("ghBundleInfo");
  if (!titleEl || !descEl) return;

  titleEl.textContent = "GitHub kontrol ediliyor...";
  const res = await chrome.runtime.sendMessage({ type: "ROOMY_CHECK_GITHUB_UPDATE" }).catch(() => null);
  if (!res) return;

  if (res.hasUpdate) {
    titleEl.textContent = `Yeni sürüm mevcut: v${res.latestVersion}`;
    descEl.textContent = `Yüklü sürüm: v${res.currentVersion} · ${res.notes || "Yeni güncelleme hazır."}`;
    if (rowEl) rowEl.style.display = "flex";
    if (infoEl) infoEl.textContent = `v${res.latestVersion} dosyalarını ZIP olarak indirip klasöre çıkartabilirsiniz.`;
  } else {
    titleEl.textContent = `Güncel (v${res.currentVersion})`;
    descEl.textContent = res.error
      ? `GitHub bağlantısı bekleniyor (depoyu oluşturduktan sonra kontrol edin).`
      : `Depodaki son sürüm: v${res.latestVersion || res.currentVersion}`;
    if (rowEl) rowEl.style.display = "none";
  }
}

document.getElementById("checkGhUpdate")?.addEventListener("click", () => refreshGitHubUi());

document.getElementById("downloadGhBundle")?.addEventListener("click", async () => {
  const infoEl = document.getElementById("ghBundleInfo");
  if (infoEl) infoEl.textContent = "Dosyalar indiriliyor...";
  const fetched = await chrome.runtime.sendMessage({ type: "ROOMY_FETCH_GITHUB_BUNDLE" }).catch(() => null);
  if (!fetched?.ok) {
    if (infoEl) infoEl.textContent = fetched?.error || "İndirme başarısız.";
    return;
  }
  const stored = await chrome.storage.local.get({ githubRemoteBundle: null });
  const bundle = stored.githubRemoteBundle || {};
  const entries = Object.entries(bundle);
  if (!entries.length) return;

  const enc = new TextEncoder();
  function crc32(bytes) {
    let c = -1;
    for (let i = 0; i < bytes.length; i++) {
      c = (c >>> 8) ^ crcTable[(c ^ bytes[i]) & 0xff];
    }
    return (c ^ -1) >>> 0;
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const pathName = `kompabar/${name}`;
    const nameBytes = enc.encode(pathName);
    const dataBytes = enc.encode(text);
    const crc = crc32(dataBytes);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blob = new Blob([...localParts, ...centralParts, eocd], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "kompabar-github.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  if (infoEl) infoEl.textContent = "ZIP indirildi! Klasöre çıkartıp chrome://extensions üzerinden Yenileyin.";
});

refreshGitHubUi();
