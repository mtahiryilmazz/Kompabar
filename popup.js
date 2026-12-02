const defaults = {
  enabled: true,
  docked: true,
  pushPage: false,
  theme: "system",
  align: "left",
  iconSize: 18,
  barHeight: 32,
  gap: 6
};

const enabled = document.getElementById("enabled");
const docked = document.getElementById("docked");
const pushPage = document.getElementById("pushPage");
const iconSizeLabel = document.getElementById("iconSizeLabel");
const barHeightLabel = document.getElementById("barHeightLabel");
const gapSubLabel = document.getElementById("gapSubLabel");
const status = document.getElementById("status");
const themeBtns = Array.from(document.querySelectorAll(".seg-btn[data-theme]"));
const alignBtns = Array.from(document.querySelectorAll(".align-btn[data-align]"));

let state = { ...defaults };

function syncUiTheme(rawTheme) {
  const resolved = rawTheme === "light" ? "white" : (rawTheme || "system");
  if (resolved === "system") {
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.body.dataset.uiTheme = dark ? "dark" : "white";
  } else {
    document.body.dataset.uiTheme = resolved;
  }
}

function notify(text) {
  status.textContent = text;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { status.textContent = ""; }, 1300);
}

async function savePatch(patch) {
  const localStore = await chrome.storage.local.get({ roomySettings: null });
  const base = { ...defaults, ...(localStore.roomySettings || {}) };
  const next = { ...base, ...state, ...patch };
  state = next;
  await chrome.storage.local.set({ roomySettings: next });
  try {
    await chrome.storage.sync.set(next);
  } catch {}
}

function renderState() {
  enabled.checked = Boolean(state.enabled);
  docked.checked = Boolean(state.docked);
  pushPage.checked = Boolean(state.pushPage);
  iconSizeLabel.textContent = `${state.iconSize}px`;
  barHeightLabel.textContent = `${state.barHeight}px`;
  gapSubLabel.textContent = `${state.gap ?? 6} px`;
  const activeTheme = state.theme === "light" ? "white" : state.theme;
  syncUiTheme(activeTheme);
  themeBtns.forEach(btn => btn.classList.toggle("active", btn.dataset.theme === activeTheme));
  alignBtns.forEach(btn => btn.classList.toggle("active", btn.dataset.align === (state.align || "left")));
}

chrome.storage.local.get({ roomySettings: null }).then(async ({ roomySettings }) => {
  if (roomySettings) {
    state = { ...defaults, ...roomySettings };
  } else {
    const syncSettings = await chrome.storage.sync.get(defaults);
    state = { ...defaults, ...syncSettings };
  }
  renderState();
});

enabled.addEventListener("change", async () => {
  await savePatch({ enabled: enabled.checked });
  notify(state.enabled ? "Çubuk açık" : "Çubuk kapalı");
});

docked.addEventListener("change", async () => {
  await savePatch({ docked: docked.checked });
  notify(state.docked ? "Kenara yapışık" : "Yüzen mod");
});

pushPage.addEventListener("change", async () => {
  await savePatch({ pushPage: pushPage.checked });
  notify(state.pushPage ? "Sayfa kaydırma açık" : "Sayfa kaydırma kapalı");
});

themeBtns.forEach(btn => {
  btn.addEventListener("click", async () => {
    await savePatch({ theme: btn.dataset.theme });
    renderState();
    notify(`Tema: ${btn.querySelector("span").textContent}`);
  });
});

alignBtns.forEach(btn => {
  btn.addEventListener("click", async () => {
    await savePatch({ align: btn.dataset.align });
    renderState();
    notify(btn.title || "Hizalama güncellendi");
  });
});

async function stepIcon(delta) {
  const nextIcon = Math.max(12, Math.min(40, Number(state.iconSize) + delta));
  let nextBar = Number(state.barHeight) || 32;
  if (nextBar < nextIcon + 10) {
    nextBar = Math.min(56, nextIcon + 12);
  }
  await savePatch({ iconSize: nextIcon, barHeight: nextBar });
  renderState();
  notify(`İkon: ${state.iconSize}px`);
}

async function stepBar(delta) {
  const nextBar = Math.max(24, Math.min(56, Number(state.barHeight) + delta));
  await savePatch({ barHeight: nextBar });
  renderState();
  notify(`Çubuk: ${state.barHeight}px`);
}

async function stepGap(delta) {
  const nextGap = Math.max(0, Math.min(24, (Number(state.gap) || 0) + delta));
  await savePatch({ gap: nextGap });
  renderState();
  notify(`Aralık: ${state.gap}px`);
}

document.getElementById("iconDec").addEventListener("click", () => stepIcon(-2));
document.getElementById("iconInc").addEventListener("click", () => stepIcon(2));
document.getElementById("barDec").addEventListener("click", () => stepBar(-2));
document.getElementById("barInc").addEventListener("click", () => stepBar(2));
document.getElementById("gapDec").addEventListener("click", () => stepGap(-2));
document.getElementById("gapInc").addEventListener("click", () => stepGap(2));

const openOpts = () => chrome.runtime.openOptionsPage();
document.getElementById("options").addEventListener("click", openOpts);
document.getElementById("optionsTop").addEventListener("click", openOpts);
document.getElementById("chromeBookmarks").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://bookmarks/" });
});
