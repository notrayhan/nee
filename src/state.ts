import type { Agent, Phase, Settings, WatcherSnapshot } from "./bridge";
import { DEFAULT_SETTINGS } from "./bridge";

export type BubbleTab = "sessions" | "ask" | "actions" | "settings";

export interface AppModel {
  settings: Settings;
  snapshot: WatcherSnapshot;
  bubbleOpen: boolean;
  tab: BubbleTab;
  promptDraft: string;
  promptBusy: boolean;
  replyText: string | null;
  replyOk: boolean;
  toast: string | null;
}

const PHASE_PRIORITY: Record<Phase, number> = {
  question: 0,
  approval: 0,
  working: 1,
  failed: 2,
  done: 3,
  idle: 4,
};

export function dominantPhase(agents: Agent[]): Phase {
  if (agents.length === 0) return "idle";
  let best: Phase = "idle";
  for (const agent of agents) {
    if (PHASE_PRIORITY[agent.phase] < PHASE_PRIORITY[best]) {
      best = agent.phase;
    }
  }
  return best;
}

export function waitingCount(agents: Agent[]): number {
  return agents.filter((a) => a.phase === "question" || a.phase === "approval").length;
}

export function initialModel(): AppModel {
  return {
    settings: { ...DEFAULT_SETTINGS },
    snapshot: { db_path: null, agents: [], status: "Starting watcher" },
    bubbleOpen: false,
    tab: "sessions",
    promptDraft: "",
    promptBusy: false,
    replyText: null,
    replyOk: true,
    toast: null,
  };
}

export function resolveTheme(theme: Settings["theme"]): "dark" | "light" {
  if (theme !== "system") return theme;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
