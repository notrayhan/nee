const SVG_NS = "http://www.w3.org/2000/svg";

export type IconName =
  | "sessions"
  | "ask"
  | "actions"
  | "settings"
  | "open"
  | "send"
  | "copy"
  | "refresh"
  | "moon"
  | "sun"
  | "close"
  | "power"
  | "clip"
  | "check";

const PATHS: Record<IconName, string> = {
  sessions: "M3 5h10M3 8h7M3 11h5",
  ask: "M3 4.5h10a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H7l-3 2.5V11.5H3a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z",
  actions: "M8 2.5v11M2.5 8h11",
  settings: "M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-7v1.2M8 11.8V13M3 8h1.2M11.8 8H13M4.5 4.5l.85.85M10.65 10.65l.85.85M11.5 4.5l-.85.85M5.35 10.65l-.85.85",
  open: "M6.5 3.5h-2a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-2M9.5 3.5h3v3M7.5 8.5l5-5",
  send: "M2.5 8h10M9 4.5 12.5 8 9 11.5",
  copy: "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7",
  refresh: "M12.5 8a4.5 4.5 0 1 1-1.3-3.2M12.5 2.5v2.8H9.7",
  moon: "M11.8 9.6A4.5 4.5 0 1 1 6.4 4.2a3.6 3.6 0 0 0 5.4 5.4Z",
  sun: "M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm0-8V4M8 12v1.5M2.5 8H4M12 8h1.5M4.1 4.1l1.1 1.1M10.8 10.8l1.1 1.1M11.9 4.1l-1.1 1.1M5.2 10.8l-1.1 1.1",
  close: "M4 4l8 8M12 4l-8 8",
  power: "M8 2.5V8M5 4.2a4.5 4.5 0 1 0 6 0",
  clip: "M5.5 3.5H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1.5M6 2.5h4v2H6z",
  check: "M3.5 8.5 6.5 11.5 12.5 4.5",
};

export function icon(name: IconName, size = 15): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.65");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", PATHS[name]);
  svg.appendChild(path);
  return svg;
}
