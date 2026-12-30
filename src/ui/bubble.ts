import type { ClipboardAction, Corner, OpenTarget, PaletteId, PetId, Phase, Settings, ThemeMode } from "../bridge";
import { PALETTE_LIST, PET_LIST } from "../pets/presets";
import type { AppModel, BubbleTab } from "../state";
import { icon } from "./icons";

export interface BubbleHandlers {
  onTab(tab: BubbleTab): void;
  onClose(): void;
  onOpenSession(url: string): void;
  onPromptDraft(text: string): void;
  onSendPrompt(): void;
  onClipboardAction(action: ClipboardAction): void;
  onUpdateSettings(patch: Partial<Settings>): void;
  onRestartWatcher(): void;
  onQuit(): void;
  onCopyReply(): void;
}

const PHASE_LABEL: Record<Phase, string> = {
  idle: "Idle",
  working: "Working",
  question: "Needs answer",
  approval: "Needs approval",
  done: "Done",
  failed: "Failed",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function relativeTime(updatedMs: number): string {
  if (!updatedMs) return "";
  const sec = Math.max(0, Math.round((Date.now() - updatedMs) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m`;
  return `${Math.round(min / 60)}h`;
}

export function renderBubble(root: HTMLElement, model: AppModel, h: BubbleHandlers): void {
  root.replaceChildren();
  root.classList.toggle("is-open", model.bubbleOpen);
  if (!model.bubbleOpen) return;

  const header = el("div", "bubble-header");
  const titleWrap = el("div", "bubble-title-wrap");
  titleWrap.appendChild(el("span", "bubble-title", "desktop-pet"));
  titleWrap.appendChild(
    el("span", `status-pill status-${model.snapshot.db_path ? "live" : "wait"}`, model.snapshot.db_path ? "OpenCode" : "Waiting"),
  );
  const closeBtn = el("button", "icon-btn");
  closeBtn.type = "button";
  closeBtn.title = "Close bubble";
  closeBtn.setAttribute("aria-label", "Close bubble");
  closeBtn.appendChild(icon("close", 14));
  closeBtn.addEventListener("click", h.onClose);
  header.append(titleWrap, closeBtn);

  const tabs = el("nav", "bubble-tabs");
  tabs.setAttribute("aria-label", "Companion panels");
  const tabDefs: Array<{ id: BubbleTab; label: string; glyph: Parameters<typeof icon>[0] }> = [
    { id: "sessions", label: "Sessions", glyph: "sessions" },
    { id: "ask", label: "Ask", glyph: "ask" },
    { id: "actions", label: "Actions", glyph: "actions" },
    { id: "settings", label: "Settings", glyph: "settings" },
  ];
  for (const t of tabDefs) {
    const btn = el("button", `tab-btn${model.tab === t.id ? " is-active" : ""}`);
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(model.tab === t.id));
    btn.append(icon(t.glyph, 13), el("span", undefined, t.label));
    btn.addEventListener("click", () => h.onTab(t.id));
    tabs.appendChild(btn);
  }

  const body = el("div", "bubble-body");
  if (model.tab === "sessions") body.appendChild(renderSessions(model, h));
  if (model.tab === "ask") body.appendChild(renderAsk(model, h));
  if (model.tab === "actions") body.appendChild(renderActions(model, h));
  if (model.tab === "settings") body.appendChild(renderSettings(model, h));

  root.append(header, tabs, body);
}

function renderSessions(model: AppModel, h: BubbleHandlers): HTMLElement {
  const wrap = el("div", "panel");
  const meta = el("div", "panel-meta");
  meta.appendChild(el("span", "muted", model.snapshot.status));
  const refreshBtn = el("button", "icon-btn");
  refreshBtn.type = "button";
  refreshBtn.title = "Restart watcher";
  refreshBtn.setAttribute("aria-label", "Restart watcher");
  refreshBtn.appendChild(icon("refresh", 13));
  refreshBtn.addEventListener("click", h.onRestartWatcher);
  meta.appendChild(refreshBtn);
  wrap.appendChild(meta);

  if (model.snapshot.agents.length === 0) {
    const empty = el("div", "empty-state");
    empty.append(
      el("p", "empty-title", "No active OpenCode sessions"),
      el("p", "muted", "Start a session in OpenCode and the pet will track it here."),
    );
    wrap.appendChild(empty);
    return wrap;
  }

  const list = el("div", "session-list");
  for (const agent of model.snapshot.agents) {
    const row = el("button", `session-row phase-${agent.phase}`);
    row.type = "button";
    row.addEventListener("click", () => h.onOpenSession(agent.deep_link));

    const dot = el("span", `phase-dot dot-${agent.phase}`);
    const content = el("div", "session-copy");
    content.appendChild(el("div", "session-title", agent.title || "OpenCode"));
    const sub = el("div", "session-sub");
    sub.appendChild(el("span", undefined, PHASE_LABEL[agent.phase]));
    if (agent.project) sub.appendChild(el("span", "sep", "·"));
    if (agent.project) sub.appendChild(el("span", undefined, agent.project));
    content.appendChild(sub);

    const trail = el("div", "session-trail");
    const ago = relativeTime(agent.updated_ms);
    if (ago) trail.appendChild(el("span", "time-num", ago));
    trail.appendChild(icon("open", 13));

    row.append(dot, content, trail);
    list.appendChild(row);
  }
  wrap.appendChild(list);
  return wrap;
}

function renderAsk(model: AppModel, h: BubbleHandlers): HTMLElement {
  const wrap = el("div", "panel");

  const clipRow = el("div", "chip-row");
  const clipActions: Array<{ id: ClipboardAction; label: string }> = [
    { id: "summarize", label: "Summarize clip" },
    { id: "explain", label: "Explain clip" },
    { id: "fix", label: "Fix clip" },
  ];
  for (const item of clipActions) {
    const btn = el("button", "chip-btn");
    btn.type = "button";
    btn.disabled = model.promptBusy;
    btn.append(icon("clip", 12), el("span", undefined, item.label));
    btn.addEventListener("click", () => h.onClipboardAction(item.id));
    clipRow.appendChild(btn);
  }
  wrap.appendChild(clipRow);

  const form = el("div", "prompt-box");
  const textarea = document.createElement("textarea");
  textarea.className = "prompt-input";
  textarea.rows = 3;
  textarea.placeholder = "Ask OpenCode something quick...";
  textarea.value = model.promptDraft;
  textarea.disabled = model.promptBusy;
  textarea.addEventListener("input", () => h.onPromptDraft(textarea.value));
  textarea.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      h.onSendPrompt();
    }
  });

  const sendBtn = el("button", "primary-btn");
  sendBtn.type = "button";
  sendBtn.disabled = model.promptBusy || model.promptDraft.trim().length === 0;
  sendBtn.append(icon("send", 13), el("span", undefined, model.promptBusy ? "Running..." : "Send"));
  sendBtn.addEventListener("click", h.onSendPrompt);

  const formFoot = el("div", "prompt-foot");
  formFoot.append(el("span", "muted", "Enter sends, Shift+Enter adds a line"), sendBtn);
  form.append(textarea, formFoot);
  wrap.appendChild(form);

  if (model.replyText !== null) {
    const reply = el("div", `reply-card${model.replyOk ? "" : " is-error"}`);
    const replyHead = el("div", "reply-head");
    replyHead.appendChild(el("span", "muted", model.replyOk ? "OpenCode reply" : "Command error"));
    const copyBtn = el("button", "icon-btn");
    copyBtn.type = "button";
    copyBtn.title = "Copy reply";
    copyBtn.setAttribute("aria-label", "Copy reply");
    copyBtn.appendChild(icon("copy", 13));
    copyBtn.addEventListener("click", h.onCopyReply);
    replyHead.appendChild(copyBtn);
    reply.append(replyHead, el("pre", "reply-text", model.replyText));
    wrap.appendChild(reply);
  }

  return wrap;
}

function renderActions(model: AppModel, h: BubbleHandlers): HTMLElement {
  const wrap = el("div", "panel");

  const quick = el("div", "action-grid");
  const focusBtn = el("button", `tile-btn${model.settings.focus_mode ? " is-active" : ""}`);
  focusBtn.type = "button";
  focusBtn.append(icon("moon", 14), el("span", undefined, model.settings.focus_mode ? "Wake pet" : "Focus mode"));
  focusBtn.addEventListener("click", () => h.onUpdateSettings({ focus_mode: !model.settings.focus_mode }));

  const restartBtn = el("button", "tile-btn");
  restartBtn.type = "button";
  restartBtn.append(icon("refresh", 14), el("span", undefined, "Restart watcher"));
  restartBtn.addEventListener("click", h.onRestartWatcher);

  quick.append(focusBtn, restartBtn);
  wrap.appendChild(quick);

  const petGroup = el("div", "field-group");
  petGroup.appendChild(el("span", "field-label", "Companion"));
  const petRow = el("div", "seg-row");
  for (const pet of PET_LIST) {
    const btn = el("button", `seg-btn${model.settings.pet === pet.id ? " is-active" : ""}`, pet.label);
    btn.type = "button";
    btn.addEventListener("click", () => h.onUpdateSettings({ pet: pet.id as PetId }));
    petRow.appendChild(btn);
  }
  petGroup.appendChild(petRow);
  wrap.appendChild(petGroup);

  const palGroup = el("div", "field-group");
  palGroup.appendChild(el("span", "field-label", "Color"));
  const palRow = el("div", "swatch-row");
  for (const pal of PALETTE_LIST) {
    const btn = el("button", `swatch-btn${model.settings.palette === pal.id ? " is-active" : ""}`);
    btn.type = "button";
    btn.title = pal.label;
    btn.setAttribute("aria-label", `${pal.label} palette`);
    const dot = el("span", "swatch-dot");
    dot.style.background = pal.body;
    dot.style.borderColor = pal.shade;
    btn.append(dot, el("span", undefined, pal.label));
    btn.addEventListener("click", () => h.onUpdateSettings({ palette: pal.id as PaletteId }));
    palRow.appendChild(btn);
  }
  palGroup.appendChild(palRow);
  wrap.appendChild(palGroup);

  const cornerGroup = el("div", "field-group");
  cornerGroup.appendChild(el("span", "field-label", "Perch corner"));
  const cornerRow = el("div", "seg-row");
  const corners: Array<{ id: Corner; label: string }> = [
    { id: "top-left", label: "TL" },
    { id: "top-right", label: "TR" },
    { id: "bottom-left", label: "BL" },
    { id: "bottom-right", label: "BR" },
  ];
  for (const c of corners) {
    const btn = el("button", `seg-btn${model.settings.corner === c.id ? " is-active" : ""}`, c.label);
    btn.type = "button";
    btn.addEventListener("click", () => h.onUpdateSettings({ corner: c.id }));
    cornerRow.appendChild(btn);
  }
  cornerGroup.appendChild(cornerRow);
  wrap.appendChild(cornerGroup);

  const themeGroup = el("div", "field-group");
  themeGroup.appendChild(el("span", "field-label", "Theme"));
  const themeRow = el("div", "seg-row");
  const themes: Array<{ id: ThemeMode; label: string }> = [
    { id: "dark", label: "Dark" },
    { id: "light", label: "Light" },
    { id: "system", label: "System" },
  ];
  for (const t of themes) {
    const btn = el("button", `seg-btn${model.settings.theme === t.id ? " is-active" : ""}`, t.label);
    btn.type = "button";
    btn.addEventListener("click", () => h.onUpdateSettings({ theme: t.id }));
    themeRow.appendChild(btn);
  }
  themeGroup.appendChild(themeRow);
  wrap.appendChild(themeGroup);

  const quitBtn = el("button", "danger-btn");
  quitBtn.type = "button";
  quitBtn.append(icon("power", 13), el("span", undefined, "Quit desktop-pet"));
  quitBtn.addEventListener("click", h.onQuit);
  wrap.appendChild(quitBtn);

  return wrap;
}

function renderSettings(model: AppModel, h: BubbleHandlers): HTMLElement {
  const wrap = el("div", "panel");

  const targetGroup = el("div", "field-group");
  targetGroup.appendChild(el("span", "field-label", "Open sessions in"));
  const targetRow = el("div", "seg-row");
  const targets: Array<{ id: OpenTarget; label: string }> = [
    { id: "opencode", label: "OpenCode" },
    { id: "openchamber", label: "OpenChamber" },
  ];
  for (const t of targets) {
    const btn = el("button", `seg-btn${model.settings.open_target === t.id ? " is-active" : ""}`, t.label);
    btn.type = "button";
    btn.addEventListener("click", () => h.onUpdateSettings({ open_target: t.id }));
    targetRow.appendChild(btn);
  }
  targetGroup.appendChild(targetRow);
  wrap.appendChild(targetGroup);

  const binGroup = el("label", "field-group");
  binGroup.appendChild(el("span", "field-label", "OpenCode binary override"));
  const binInput = document.createElement("input");
  binInput.className = "text-input";
  binInput.placeholder = "opencode (auto-detect PATH)";
  binInput.value = model.settings.opencode_bin ?? "";
  binInput.addEventListener("change", () => h.onUpdateSettings({ opencode_bin: binInput.value || null }));
  binGroup.appendChild(binInput);
  wrap.appendChild(binGroup);

  const wslGroup = el("label", "field-group");
  wslGroup.appendChild(el("span", "field-label", "WSL distro (Windows only)"));
  const wslInput = document.createElement("input");
  wslInput.className = "text-input";
  wslInput.placeholder = "Ubuntu (auto-detect when empty)";
  wslInput.value = model.settings.wsl_distro ?? "";
  wslInput.addEventListener("change", () => h.onUpdateSettings({ wsl_distro: wslInput.value || null }));
  wslGroup.appendChild(wslInput);
  wrap.appendChild(wslGroup);

  const motionRow = el("label", "toggle-row");
  const check = document.createElement("input");
  check.type = "checkbox";
  check.checked = model.settings.reduced_motion;
  check.addEventListener("change", () => h.onUpdateSettings({ reduced_motion: check.checked }));
  motionRow.append(el("span", undefined, "Reduce pet motion"), check);
  wrap.appendChild(motionRow);

  const foot = el("div", "settings-foot muted");
  foot.textContent = `Toggle hotkey: ${model.settings.hotkey}`;
  wrap.appendChild(foot);

  return wrap;
}
