import type { PaletteId, PetId, Phase } from "../bridge";

export interface PetPalette {
  id: PaletteId;
  label: string;
  body: string;
  shade: string;
  innerEar: string;
  cheek: string;
  eye: string;
  accent: string;
}

export interface DrawParams {
  ctx: CanvasRenderingContext2D;
  size: number;
  timeSec: number;
  phase: Phase;
  focusMode: boolean;
  blink: number;
  palette: PetPalette;
  hovered: boolean;
}

export interface PetRenderer {
  readonly id: PetId;
  readonly label: string;
  draw(params: DrawParams): void;
}
