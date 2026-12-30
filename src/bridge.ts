export type Phase = "idle" | "working" | "question" | "approval" | "done" | "failed";
export type PetId = "cat" | "fox" | "owl";
export type PaletteId = "mochi" | "ember" | "moss" | "slate";
export type ThemeMode = "dark" | "light" | "system";
export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type OpenTarget = "opencode" | "openchamber";
export type ClipboardAction = "summarize" | "explain" | "fix";

export interface Agent {
  id: string;
  title: string;
  project: string;
  run: string;
  phase: Phase;
  provider: string;
  deep_link: string;
  updated_ms: number;
}

export interface WatcherSnapshot {
  db_path: string | null;
  agents: Agent[];
  status: string;
}

export interface Settings {
  pet: PetId;
  palette: PaletteId;
  theme: ThemeMode;
  corner: Corner;
  focus_mode: boolean;
  hotkey: string;
  opencode_bin: string | null;
  wsl_distro: string | null;
  open_target: OpenTarget;
  reduced_motion: boolean;
}

export interface PromptRequest {
  prompt: string;
  cwd?: string | null;
  session_id?: string | null;
}

export interface PromptResponse {
  provider: string;
  text: string;
  session_id: string | null;
  ok: boolean;
}

export interface DesktopBridge {
  readonly isTauri: boolean;
  getSettings(): Promise<Settings>;
  updateSettings(next: Settings): Promise<Settings>;
  getSnapshot(): Promise<WatcherSnapshot>;
  restartWatcher(): Promise<void>;
  sendPrompt(req: PromptRequest): Promise<PromptResponse>;
  runClipboardAction(action: ClipboardAction): Promise<PromptResponse>;
  openDeepLink(url: string): Promise<void>;
  quitApp(): Promise<void>;
  setWindowExpanded(expanded: boolean, corner: Corner): Promise<void>;
  startDragging(): Promise<void>;
  snapToNearestCorner(): Promise<Corner | null>;
  onSessionsUpdated(cb: (snap: WatcherSnapshot) => void): () => void;
  onSessionNews(cb: (agents: Agent[]) => void): () => void;
  onToggleBubble(cb: () => void): () => void;
  onToggleFocus(cb: () => void): () => void;
}

export const DEFAULT_SETTINGS: Settings = {
  pet: "cat",
  palette: "mochi",
  theme: "dark",
  corner: "bottom-right",
  focus_mode: false,
  hotkey: "CommandOrControl+Shift+Space",
  opencode_bin: null,
  wsl_distro: null,
  open_target: "opencode",
  reduced_motion: false,
};

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const COLLAPSED_SIZE = 116;
const EXPANDED_W = 368;
const EXPANDED_H = 500;
const EDGE_MARGIN = 20;

export function createBridge(): DesktopBridge {
  return isTauriRuntime() ? createTauriBridge() : createPreviewBridge();
}

function createTauriBridge(): DesktopBridge {
  const invoke = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
    const core = await import("@tauri-apps/api/core");
    return core.invoke<T>(cmd, args);
  };

  const subscribe = <T>(eventName: string, cb: (payload: T) => void): (() => void) => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const fn = await listen<T>(eventName, (ev) => cb(ev.payload));
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  };

  const placeInCorner = async (corner: Corner, width: number, height: number): Promise<void> => {
    const winMod = await import("@tauri-apps/api/window");
    const win = winMod.getCurrentWindow();
    const monitor = await winMod.currentMonitor();
    await win.setSize(new winMod.LogicalSize(width, height));
    if (!monitor) return;
    const scale = monitor.scaleFactor || 1;
    const mw = monitor.size.width / scale;
    const mh = monitor.size.height / scale;
    const mx = monitor.position.x / scale;
    const my = monitor.position.y / scale;
    const x = corner.endsWith("right") ? mx + mw - width - EDGE_MARGIN : mx + EDGE_MARGIN;
    const y = corner.startsWith("bottom") ? my + mh - height - EDGE_MARGIN - 32 : my + EDGE_MARGIN;
    await win.setPosition(new winMod.LogicalPosition(Math.round(x), Math.round(y)));
  };

  return {
    isTauri: true,
    getSettings: () => invoke<Settings>("get_settings"),
    updateSettings: (next) => invoke<Settings>("update_settings", { next }),
    getSnapshot: () => invoke<WatcherSnapshot>("get_snapshot"),
    restartWatcher: () => invoke<void>("restart_watcher"),
    sendPrompt: (request) => invoke<PromptResponse>("send_prompt", { request }),
    runClipboardAction: (action) => invoke<PromptResponse>("run_clipboard_action", { action }),
    openDeepLink: (url) => invoke<void>("open_deep_link", { url }),
    quitApp: () => invoke<void>("quit_app"),
    setWindowExpanded: (expanded, corner) =>
      placeInCorner(corner, expanded ? EXPANDED_W : COLLAPSED_SIZE, expanded ? EXPANDED_H : COLLAPSED_SIZE),
    startDragging: async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().startDragging();
    },
    snapToNearestCorner: async () => {
      const winMod = await import("@tauri-apps/api/window");
      const win = winMod.getCurrentWindow();
      const monitor = await winMod.currentMonitor();
      if (!monitor) return null;
      const pos = await win.outerPosition();
      const size = await win.outerSize();
      const cx = pos.x + size.width / 2;
      const cy = pos.y + size.height / 2;
      const midX = monitor.position.x + monitor.size.width / 2;
      const midY = monitor.position.y + monitor.size.height / 2;
      const corner: Corner = `${cy < midY ? "top" : "bottom"}-${cx < midX ? "left" : "right"}`;
      return corner;
    },
    onSessionsUpdated: (cb) => subscribe("sessions-updated", cb),
    onSessionNews: (cb) => subscribe("session-news", cb),
    onToggleBubble: (cb) => subscribe("toggle-bubble", () => cb()),
    onToggleFocus: (cb) => subscribe("toggle-focus", () => cb()),
  };
}

const PREVIEW_KEY = "desktop-pet-preview-settings";

function createPreviewBridge(): DesktopBridge {
  const listeners = {
    updated: new Set<(snap: WatcherSnapshot) => void>(),
    news: new Set<(agents: Agent[]) => void>(),
  };

  const now = Date.now();
  const sampleSnapshot: WatcherSnapshot = {
    db_path: "preview://opencode.db",
    status: "Preview mode (sample sessions)",
    agents: [
      {
        id: "ses_demo_ask",
        title: "Clarify retry backoff",
        project: "api-worker",
        run: "1",
        phase: "question",
        provider: "opencode",
        deep_link: "opencode://session/ses_demo_ask",
        updated_ms: now - 45_000,
      },
      {
        id: "ses_demo_work",
        title: "Wire watcher events",
        project: "desktop-pet",
        run: "2",
        phase: "working",
        provider: "opencode",
        deep_link: "opencode://session/ses_demo_work",
        updated_ms: now - 120_000,
      },
      {
        id: "ses_demo_done",
        title: "Refactor SQL parser",
        project: "desktop-pet",
        run: "3",
        phase: "done",
        provider: "opencode",
        deep_link: "opencode://session/ses_demo_done",
        updated_ms: now - 600_000,
      },
    ],
  };

  return {
    isTauri: false,
    getSettings: async () => {
      try {
        const raw = localStorage.getItem(PREVIEW_KEY);
        return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
      } catch {
        return { ...DEFAULT_SETTINGS };
      }
    },
    updateSettings: async (next) => {
      localStorage.setItem(PREVIEW_KEY, JSON.stringify(next));
      return next;
    },
    getSnapshot: async () => sampleSnapshot,
    restartWatcher: async () => {
      listeners.updated.forEach((cb) => cb(sampleSnapshot));
    },
    sendPrompt: async (req) => ({
      provider: "opencode",
      session_id: "ses_preview",
      ok: true,
      text: `Preview mode cannot spawn OpenCode. Your prompt was:\n"${req.prompt.trim()}"`,
    }),
    runClipboardAction: async (action) => ({
      provider: "opencode",
      session_id: null,
      ok: true,
      text: `Preview mode: "${action}" runs against your clipboard through OpenCode inside the desktop app.`,
    }),
    openDeepLink: async (url) => {
      console.info("[preview] deep link:", url);
    },
    quitApp: async () => {
      console.info("[preview] quit requested");
    },
    setWindowExpanded: async () => {},
    startDragging: async () => {},
    snapToNearestCorner: async () => null,
    onSessionsUpdated: (cb) => {
      listeners.updated.add(cb);
      return () => listeners.updated.delete(cb);
    },
    onSessionNews: (cb) => {
      listeners.news.add(cb);
      return () => listeners.news.delete(cb);
    },
    onToggleBubble: () => () => {},
    onToggleFocus: () => () => {},
  };
}
