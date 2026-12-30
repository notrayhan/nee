import "./styles.css";
import { createBridge, type ClipboardAction, type Settings } from "./bridge";
import { mountPetCanvas } from "./pets/renderer";
import { dominantPhase, initialModel, resolveTheme, waitingCount } from "./state";
import { renderBubble, type BubbleHandlers } from "./ui/bubble";

const bridge = createBridge();
const model = initialModel();
let toastTimer = 0;

if (!bridge.isTauri) {
  document.body.classList.add("is-preview");
}

const appRoot = document.getElementById("app");
if (!appRoot) throw new Error("#app container is missing.");

const stage = document.createElement("div");
stage.className = "stage align-bottom align-right";
if (!bridge.isTauri) {
  stage.classList.add("preview-frame");
}

const bubbleEl = document.createElement("section");
bubbleEl.className = "bubble";
bubbleEl.setAttribute("aria-label", "desktop-pet bubble");

const petDock = document.createElement("div");
petDock.className = "pet-dock";

const petBtn = document.createElement("button");
petBtn.type = "button";
petBtn.className = "pet-button";
petBtn.setAttribute("aria-label", "Toggle desktop-pet bubble");

const canvas = document.createElement("canvas");
const badge = document.createElement("span");
badge.className = "pet-badge";
badge.hidden = true;
petBtn.append(canvas, badge);
petDock.appendChild(petBtn);

const contextMenu = document.createElement("div");
contextMenu.className = "context-menu";
contextMenu.hidden = true;

const toastEl = document.createElement("div");
toastEl.className = "toast";
toastEl.hidden = true;

stage.append(bubbleEl, petDock);
appRoot.append(stage, contextMenu, toastEl);

const petController = mountPetCanvas(canvas, 84);

function showToast(message: string): void {
  clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

function applyCornerAlignment(): void {
  const { corner } = model.settings;
  stage.classList.toggle("align-top", corner.startsWith("top"));
  stage.classList.toggle("align-bottom", corner.startsWith("bottom"));
  stage.classList.toggle("align-left", corner.endsWith("left"));
  stage.classList.toggle("align-right", corner.endsWith("right"));
}

function applyTheme(): void {
  document.documentElement.dataset.theme = resolveTheme(model.settings.theme);
}

function updateBadge(): void {
  const phase = dominantPhase(model.snapshot.agents);
  const waits = waitingCount(model.snapshot.agents);
  badge.className = "pet-badge";
  if (model.settings.focus_mode || phase === "idle" || phase === "done") {
    badge.hidden = true;
    return;
  }
  if (waits > 0) {
    badge.hidden = false;
    badge.textContent = String(waits);
    return;
  }
  if (phase === "failed") {
    badge.hidden = false;
    badge.classList.add("is-failed");
    badge.textContent = "!";
    return;
  }
  if (phase === "working") {
    badge.hidden = false;
    badge.classList.add("is-working");
    badge.textContent = "";
    return;
  }
  badge.hidden = true;
}

function syncVisuals(): void {
  applyTheme();
  applyCornerAlignment();
  petBtn.classList.toggle("is-focus", model.settings.focus_mode);
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  petController.setState({
    pet: model.settings.pet,
    palette: model.settings.palette,
    phase: dominantPhase(model.snapshot.agents),
    focusMode: model.settings.focus_mode,
    reducedMotion: model.settings.reduced_motion || prefersReduced,
  });
  updateBadge();
  renderBubble(bubbleEl, model, handlers);
}

async function setBubbleOpen(open: boolean): Promise<void> {
  if (model.bubbleOpen === open) return;
  if (bridge.isTauri && open) {
    // Re-evaluate nearest corner in case the user dragged the pet since last open.
    const nearest = await bridge.snapToNearestCorner();
    if (nearest && nearest !== model.settings.corner) {
      model.settings = await bridge.updateSettings({ ...model.settings, corner: nearest });
    }
  }
  model.bubbleOpen = open;
  syncVisuals();
  await bridge.setWindowExpanded(open, model.settings.corner);
}

async function patchSettings(patch: Partial<Settings>): Promise<void> {
  const prevCorner = model.settings.corner;
  const next = { ...model.settings, ...patch };
  try {
    model.settings = await bridge.updateSettings(next);
    syncVisuals();
    if (patch.corner && patch.corner !== prevCorner) {
      await bridge.setWindowExpanded(model.bubbleOpen, model.settings.corner);
    }
  } catch (err) {
    showToast(`Could not save settings: ${String(err)}`);
  }
}

async function runPrompt(): Promise<void> {
  const text = model.promptDraft.trim();
  if (!text || model.promptBusy) return;
  model.promptBusy = true;
  model.replyText = null;
  syncVisuals();
  try {
    const res = await bridge.sendPrompt({ prompt: text });
    model.replyText = res.text || "(No output)";
    model.replyOk = res.ok;
    if (res.ok) model.promptDraft = "";
  } catch (err) {
    model.replyText = String(err);
    model.replyOk = false;
  } finally {
    model.promptBusy = false;
    syncVisuals();
  }
}

async function runClipboard(action: ClipboardAction): Promise<void> {
  model.tab = "ask";
  await setBubbleOpen(true);
  model.promptBusy = true;
  model.replyText = null;
  syncVisuals();
  try {
    const res = await bridge.runClipboardAction(action);
    model.replyText = res.text || "(No output)";
    model.replyOk = res.ok;
  } catch (err) {
    model.replyText = String(err);
    model.replyOk = false;
  } finally {
    model.promptBusy = false;
    syncVisuals();
  }
}

const handlers: BubbleHandlers = {
  onTab(tab) {
    model.tab = tab;
    syncVisuals();
  },
  onClose() {
    void setBubbleOpen(false);
  },
  onOpenSession(url) {
    void bridge.openDeepLink(url).catch((err) => showToast(`Could not open session: ${String(err)}`));
  },
  onPromptDraft(text) {
    model.promptDraft = text;
    const sendBtn = bubbleEl.querySelector<HTMLButtonElement>(".primary-btn");
    if (sendBtn) sendBtn.disabled = model.promptBusy || text.trim().length === 0;
  },
  onSendPrompt() {
    void runPrompt();
  },
  onClipboardAction(action) {
    void runClipboard(action);
  },
  onUpdateSettings(patch) {
    void patchSettings(patch);
  },
  onRestartWatcher() {
    void bridge.restartWatcher().then(() => showToast("Watcher restarted"));
  },
  onQuit() {
    void bridge.quitApp();
  },
  onCopyReply() {
    if (!model.replyText) return;
    void navigator.clipboard.writeText(model.replyText).then(() => showToast("Reply copied"));
  },
};

// Context menu for quick right-click actions
function openContextMenu(x: number, y: number): void {
  contextMenu.replaceChildren();
  const items: Array<{ label: string; run: () => void }> = [
    { label: "Summarize clipboard", run: () => void runClipboard("summarize") },
    { label: "Explain clipboard", run: () => void runClipboard("explain") },
    { label: "Fix clipboard", run: () => void runClipboard("fix") },
    {
      label: model.settings.focus_mode ? "Wake pet" : "Focus mode",
      run: () => void patchSettings({ focus_mode: !model.settings.focus_mode }),
    },
    { label: "Restart watcher", run: () => void bridge.restartWatcher() },
    { label: "Quit", run: () => void bridge.quitApp() },
  ];
  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "context-item";
    btn.textContent = item.label;
    btn.addEventListener("click", () => {
      contextMenu.hidden = true;
      item.run();
    });
    contextMenu.appendChild(btn);
  }
  contextMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - 180))}px`;
  contextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - 210))}px`;
  contextMenu.hidden = false;
}

document.addEventListener("click", (ev) => {
  if (!contextMenu.hidden && !contextMenu.contains(ev.target as Node)) {
    contextMenu.hidden = true;
  }
});

petBtn.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  openContextMenu(ev.clientX, ev.clientY);
});

petBtn.addEventListener("mouseenter", () => petController.setHovered(true));
petBtn.addEventListener("mouseleave", () => petController.setHovered(false));

// Distinguish click vs drag when pressing on the pet
let pointerDown = false;
let moved = false;
let startX = 0;
let startY = 0;

petBtn.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0) return;
  pointerDown = true;
  moved = false;
  startX = ev.clientX;
  startY = ev.clientY;
});

petBtn.addEventListener("pointermove", (ev) => {
  if (!pointerDown || moved) return;
  const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
  if (dist > 6 && bridge.isTauri) {
    moved = true;
    pointerDown = false;
    void bridge.startDragging();
  }
});

petBtn.addEventListener("pointerup", () => {
  const wasClick = pointerDown && !moved;
  pointerDown = false;
  if (wasClick) {
    void setBubbleOpen(!model.bubbleOpen);
  }
});

petBtn.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" || ev.key === " ") {
    ev.preventDefault();
    void setBubbleOpen(!model.bubbleOpen);
  }
});

window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
  if (model.settings.theme === "system") applyTheme();
});

async function boot(): Promise<void> {
  model.settings = await bridge.getSettings();
  model.snapshot = await bridge.getSnapshot();
  await bridge.setWindowExpanded(false, model.settings.corner);
  syncVisuals();

  bridge.onSessionsUpdated((snap) => {
    model.snapshot = snap;
    syncVisuals();
  });
  bridge.onSessionNews((changed) => {
    if (model.settings.focus_mode) return;
    const first = changed[0];
    if (first) {
      showToast(`${first.title}: ${first.phase}`);
    }
  });
  bridge.onToggleBubble(() => {
    void setBubbleOpen(!model.bubbleOpen);
  });
  bridge.onToggleFocus(() => {
    void patchSettings({ focus_mode: !model.settings.focus_mode });
  });
}

void boot();
