import type { CSSProperties } from "react";
import { type Color, colorOf } from "../../shared/inventory.ts";

export const CHAMPAGNE = "#d8c59e";

const SWATCHES: Record<Color, string> = {
  White: "#ece9e2",
  Silver: "#c3c9d1",
  Gray: "#a6adb7",
  Black: CHAMPAGNE,
  Red: "#e25d62",
  Blue: "#6f9cec",
  Green: "#72b48c",
  Brown: "#c4936a",
  Beige: "#d8c49d",
  Orange: "#ef8c4b",
  Yellow: "#eecb55",
};

export const swatch = (paint?: string | null) => {
  const color = paint ? colorOf(paint) : undefined;

  return color ? SWATCHES[color] : CHAMPAGNE;
};

export const paintStyle = (paint?: string | null) =>
  ({ "--paint": swatch(paint) }) as CSSProperties;
