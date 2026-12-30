import type { PaletteId, PetId, Phase } from "../bridge";
import { PALETTES, PET_RENDERERS } from "./presets";

export interface PetController {
  setState(next: { pet: PetId; palette: PaletteId; phase: Phase; focusMode: boolean; reducedMotion: boolean }): void;
  setHovered(hovered: boolean): void;
  destroy(): void;
}

export function mountPetCanvas(canvas: HTMLCanvasElement, size = 84): PetController {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable.");
  }

  let state = {
    pet: "cat" as PetId,
    palette: "mochi" as PaletteId,
    phase: "idle" as Phase,
    focusMode: false,
    reducedMotion: false,
  };
  let hovered = false;
  let rafId = 0;
  let nextBlinkAt = 2.6;
  let blinkStart = -1;
  const startedAt = performance.now();

  const configureDpi = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const renderFrame = (nowMs: number): void => {
    const t = state.reducedMotion ? 0 : (nowMs - startedAt) / 1000;
    let blink = 0;
    if (!state.reducedMotion) {
      if (t >= nextBlinkAt) {
        blinkStart = t;
        nextBlinkAt = t + 2.8 + Math.random() * 2.8;
      }
      if (blinkStart >= 0) {
        const dt = t - blinkStart;
        if (dt < 0.16) {
          blink = Math.sin((dt / 0.16) * Math.PI);
        } else {
          blinkStart = -1;
        }
      }
    }

    ctx.clearRect(0, 0, size, size);
    const renderer = PET_RENDERERS[state.pet] ?? PET_RENDERERS.cat;
    const palette = PALETTES[state.palette] ?? PALETTES.mochi;
    renderer.draw({ ctx, size, timeSec: t, phase: state.phase, focusMode: state.focusMode, blink, palette, hovered });

    if (!state.reducedMotion) {
      rafId = requestAnimationFrame(renderFrame);
    }
  };

  const restartLoop = (): void => {
    cancelAnimationFrame(rafId);
    renderFrame(performance.now());
  };

  configureDpi();
  restartLoop();

  return {
    setState(next) {
      const changedMotion = next.reducedMotion !== state.reducedMotion;
      state = next;
      if (changedMotion || state.reducedMotion) {
        restartLoop();
      }
    },
    setHovered(nextHovered) {
      hovered = nextHovered;
      if (state.reducedMotion) {
        renderFrame(performance.now());
      }
    },
    destroy() {
      cancelAnimationFrame(rafId);
    },
  };
}
