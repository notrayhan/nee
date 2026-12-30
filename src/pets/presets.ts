import type { PaletteId, PetId } from "../bridge";
import type { DrawParams, PetPalette, PetRenderer } from "./types";

export const PALETTES: Record<PaletteId, PetPalette> = {
  mochi: {
    id: "mochi",
    label: "Mochi",
    body: "#f3eee4",
    shade: "#d6cdc0",
    innerEar: "#e9a6a1",
    cheek: "rgba(232, 134, 127, 0.45)",
    eye: "#222428",
    accent: "#d97b54",
  },
  ember: {
    id: "ember",
    label: "Ember",
    body: "#df8453",
    shade: "#b55d37",
    innerEar: "#f7c7a8",
    cheek: "rgba(255, 224, 194, 0.42)",
    eye: "#1f1b1a",
    accent: "#f2b86d",
  },
  moss: {
    id: "moss",
    label: "Moss",
    body: "#8da692",
    shade: "#637c68",
    innerEar: "#d7e2d5",
    cheek: "rgba(227, 179, 152, 0.45)",
    eye: "#1d2620",
    accent: "#c9df7a",
  },
  slate: {
    id: "slate",
    label: "Slate",
    body: "#606b7e",
    shade: "#414a5b",
    innerEar: "#a4b1c6",
    cheek: "rgba(182, 198, 224, 0.35)",
    eye: "#11151c",
    accent: "#7cb4d9",
  },
};

export const PALETTE_LIST: PetPalette[] = Object.values(PALETTES);

function drawEyes(p: DrawParams, cx: number, cy: number, gap: number): void {
  const { ctx, palette, phase, focusMode, blink } = p;
  ctx.fillStyle = palette.eye;
  ctx.strokeStyle = palette.eye;
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";

  for (const dir of [-1, 1]) {
    const ex = cx + dir * gap;
    if (focusMode) {
      ctx.beginPath();
      ctx.moveTo(ex - 4.5, cy);
      ctx.quadraticCurveTo(ex, cy + 3, ex + 4.5, cy);
      ctx.stroke();
    } else if (phase === "done") {
      ctx.beginPath();
      ctx.moveTo(ex - 4.5, cy + 1);
      ctx.quadraticCurveTo(ex, cy - 4, ex + 4.5, cy + 1);
      ctx.stroke();
    } else if (phase === "failed") {
      ctx.beginPath();
      ctx.moveTo(ex - 3.5, cy - 3);
      ctx.lineTo(ex + 3.5, cy + 3);
      ctx.moveTo(ex + 3.5, cy - 3);
      ctx.lineTo(ex - 3.5, cy + 3);
      ctx.stroke();
    } else {
      const h = Math.max(1.2, (phase === "question" || phase === "approval" ? 5.2 : 4.4) * (1 - blink * 0.88));
      ctx.beginPath();
      ctx.ellipse(ex, cy, 3.8, h, 0, 0, Math.PI * 2);
      ctx.fill();
      if (blink < 0.35) {
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(ex - 1.2, cy - 1.4, 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = palette.eye;
      }
    }
  }
}

function drawCheeks(p: DrawParams, cx: number, cy: number, gap: number): void {
  const { ctx, palette } = p;
  ctx.fillStyle = palette.cheek;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + dir * gap, cy, 5.2, 3.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawStatusHalo(p: DrawParams, cx: number, cy: number): void {
  const { ctx, phase, timeSec, focusMode } = p;
  if (focusMode || phase === "idle") return;
  if (phase === "working") {
    const angle = timeSec * 3.8;
    const rx = cx + Math.cos(angle) * 28;
    const ry = cy - 6 + Math.sin(angle) * 8;
    ctx.fillStyle = "#62b5a8";
    ctx.beginPath();
    ctx.arc(rx, ry, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function computeMotion(p: DrawParams): { bob: number; tilt: number; scaleX: number; scaleY: number } {
  const { timeSec, phase, focusMode, hovered } = p;
  if (focusMode) {
    return { bob: 4 + Math.sin(timeSec * 1.4) * 0.8, tilt: 0, scaleX: 1.04, scaleY: 0.92 };
  }
  const rate = phase === "working" ? 5.2 : phase === "question" || phase === "approval" ? 3.8 : 2.1;
  const amp = phase === "working" ? 2.6 : phase === "question" ? 3.0 : hovered ? 2.4 : 1.5;
  const bob = Math.sin(timeSec * rate) * amp;
  const tilt =
    phase === "question"
      ? 0.08 + Math.sin(timeSec * 2.2) * 0.03
      : phase === "working"
        ? Math.sin(timeSec * 2.6) * 0.035
        : phase === "failed"
          ? -0.06
          : Math.sin(timeSec * 1.1) * 0.02;
  const breath = Math.sin(timeSec * rate) * 0.025;
  return { bob, tilt, scaleX: 1 - breath * 0.6, scaleY: 1 + breath };
}

function drawGroundShadow(ctx: CanvasRenderingContext2D, cx: number, y: number, bob: number): void {
  const factor = Math.max(0.75, 1 - bob * 0.03);
  ctx.fillStyle = "rgba(12, 16, 22, 0.24)";
  ctx.beginPath();
  ctx.ellipse(cx, y, 22 * factor, 5.2 * factor, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawRoundedBlob(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

const catRenderer: PetRenderer = {
  id: "cat",
  label: "Cat",
  draw(p) {
    const { ctx, size, palette, timeSec, phase, focusMode } = p;
    const cx = size / 2;
    const baseY = size * 0.81;
    const m = computeMotion(p);

    drawGroundShadow(ctx, cx, baseY + 1, m.bob);
    drawStatusHalo(p, cx, size * 0.44);

    ctx.save();
    ctx.translate(cx, size * 0.56 + m.bob);
    ctx.rotate(m.tilt);
    ctx.scale(m.scaleX, m.scaleY);

    // Tail sway
    const tailWag = Math.sin(timeSec * (phase === "working" ? 7 : 2.6)) * (focusMode ? 2 : 7);
    ctx.strokeStyle = palette.shade;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(15, 12);
    ctx.quadraticCurveTo(30, 8 + tailWag, 28, -6 + tailWag * 0.7);
    ctx.stroke();

    // Ears
    const earDrop = phase === "failed" ? 5 : 0;
    for (const dir of [-1, 1]) {
      ctx.fillStyle = palette.body;
      ctx.beginPath();
      ctx.moveTo(dir * 20, -4);
      ctx.lineTo(dir * 23, -29 + earDrop);
      ctx.lineTo(dir * 6, -18);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = palette.innerEar;
      ctx.beginPath();
      ctx.moveTo(dir * 17, -8);
      ctx.lineTo(dir * 19, -22 + earDrop);
      ctx.lineTo(dir * 9, -15);
      ctx.closePath();
      ctx.fill();
    }

    // Body
    ctx.fillStyle = palette.shade;
    drawRoundedBlob(ctx, 0, 5, 25, 20);
    ctx.fillStyle = palette.body;
    drawRoundedBlob(ctx, 0, 2, 24.5, 20);

    // Face details
    drawCheeks(p, 0, 5, 14);
    drawEyes(p, 0, 0, 9);

    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(0, 3);
    ctx.lineTo(-3.2, 6.4);
    ctx.lineTo(3.2, 6.4);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = palette.eye;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-4, 8.2);
    ctx.quadraticCurveTo(-2, 10.6, 0, 7.6);
    ctx.quadraticCurveTo(2, 10.6, 4, 8.2);
    ctx.stroke();

    ctx.restore();
  },
};

const foxRenderer: PetRenderer = {
  id: "fox",
  label: "Fox",
  draw(p) {
    const { ctx, size, palette, timeSec, phase, focusMode } = p;
    const cx = size / 2;
    const baseY = size * 0.81;
    const m = computeMotion(p);

    drawGroundShadow(ctx, cx, baseY + 1, m.bob);
    drawStatusHalo(p, cx, size * 0.44);

    ctx.save();
    ctx.translate(cx, size * 0.56 + m.bob);
    ctx.rotate(m.tilt);
    ctx.scale(m.scaleX, m.scaleY);

    // Fluffy tail
    const sway = Math.sin(timeSec * (phase === "working" ? 6.5 : 2.3)) * (focusMode ? 2 : 6);
    ctx.fillStyle = palette.shade;
    ctx.beginPath();
    ctx.ellipse(21, 9 + sway * 0.3, 14, 9, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f7f3ed";
    ctx.beginPath();
    ctx.ellipse(28, 3 + sway * 0.3, 7, 5, -0.45, 0, Math.PI * 2);
    ctx.fill();

    // Tall fox ears
    for (const dir of [-1, 1]) {
      ctx.fillStyle = palette.body;
      ctx.beginPath();
      ctx.moveTo(dir * 22, -2);
      ctx.lineTo(dir * 24, -34);
      ctx.lineTo(dir * 4, -17);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = palette.innerEar;
      ctx.beginPath();
      ctx.moveTo(dir * 18, -7);
      ctx.lineTo(dir * 20, -25);
      ctx.lineTo(dir * 9, -15);
      ctx.closePath();
      ctx.fill();
    }

    // Head/body
    ctx.fillStyle = palette.body;
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.quadraticCurveTo(26, -15, 27, 4);
    ctx.quadraticCurveTo(18, 22, 0, 22);
    ctx.quadraticCurveTo(-18, 22, -27, 4);
    ctx.quadraticCurveTo(-26, -15, 0, -19);
    ctx.fill();

    // Cream snout patch
    ctx.fillStyle = "#f6f0e6";
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.quadraticCurveTo(18, 1, 22, 9);
    ctx.quadraticCurveTo(14, 21, 0, 21);
    ctx.quadraticCurveTo(-14, 21, -22, 9);
    ctx.quadraticCurveTo(-18, 1, 0, 1);
    ctx.fill();

    drawCheeks(p, 0, 7, 15);
    drawEyes(p, 0, -2, 9.5);

    ctx.fillStyle = palette.eye;
    ctx.beginPath();
    ctx.ellipse(0, 6.5, 4, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  },
};

const owlRenderer: PetRenderer = {
  id: "owl",
  label: "Owl",
  draw(p) {
    const { ctx, size, palette, timeSec, phase, focusMode } = p;
    const cx = size / 2;
    const baseY = size * 0.81;
    const m = computeMotion(p);

    drawGroundShadow(ctx, cx, baseY + 1, m.bob);
    drawStatusHalo(p, cx, size * 0.44);

    ctx.save();
    ctx.translate(cx, size * 0.54 + m.bob);
    ctx.rotate(m.tilt);
    ctx.scale(m.scaleX, m.scaleY);

    // Wings
    const flap = Math.sin(timeSec * (phase === "working" ? 9 : 2)) * (focusMode ? 0.04 : 0.14);
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * 20, 4);
      ctx.rotate(dir * (0.2 + flap));
      ctx.fillStyle = palette.shade;
      drawRoundedBlob(ctx, 0, 4, 8, 15);
      ctx.restore();
    }

    // Ear tufts
    for (const dir of [-1, 1]) {
      ctx.fillStyle = palette.shade;
      ctx.beginPath();
      ctx.moveTo(dir * 18, -12);
      ctx.lineTo(dir * 20, -28);
      ctx.lineTo(dir * 7, -19);
      ctx.closePath();
      ctx.fill();
    }

    // Round body
    ctx.fillStyle = palette.body;
    drawRoundedBlob(ctx, 0, 3, 22, 23);

    // Belly
    ctx.fillStyle = palette.innerEar;
    drawRoundedBlob(ctx, 0, 12, 13, 11);

    // Eye discs
    ctx.fillStyle = "#f8f4ec";
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(dir * 8.5, -3, 7.6, 0, Math.PI * 2);
      ctx.fill();
    }
    drawEyes(p, 0, -3, 8.5);

    // Beak
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.lineTo(-4.2, 7.2);
    ctx.lineTo(4.2, 7.2);
    ctx.closePath();
    ctx.fill();

    // Feet
    ctx.fillStyle = palette.accent;
    for (const dir of [-1, 1]) {
      drawRoundedBlob(ctx, dir * 7, 25, 4.5, 2.5);
    }

    ctx.restore();
  },
};

export const PET_RENDERERS: Record<PetId, PetRenderer> = {
  cat: catRenderer,
  fox: foxRenderer,
  owl: owlRenderer,
};

export const PET_LIST: PetRenderer[] = Object.values(PET_RENDERERS);
