// The colour of the “!” badge. No Obsidian imports here, so this file can be tested on its own.

/** Named choices. Each follows the user's theme, so it suits both light and dark mode. */
export const BADGE_PRESETS = ["orange", "yellow", "red", "green", "blue", "purple", "pink", "accent", "subtle"] as const;

export type BadgePreset = (typeof BADGE_PRESETS)[number];

export const DEFAULT_BADGE_COLOR: BadgePreset = "orange";

export const BADGE_LABEL: Record<BadgePreset, string> = {
  orange: "Orange",
  yellow: "Yellow",
  red: "Red",
  green: "Green",
  blue: "Blue",
  purple: "Purple",
  pink: "Pink",
  accent: "Your theme’s accent colour",
  subtle: "Subtle grey",
};

export function isBadgePreset(value: string): value is BadgePreset {
  return (BADGE_PRESETS as readonly string[]).includes(value);
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

/** A preset name or a "#rrggbb" colour. Anything else becomes the default. */
export function parseBadgeColor(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_BADGE_COLOR;
  const cleaned = value.trim().toLowerCase();
  if (isBadgePreset(cleaned) || isHexColor(cleaned)) return cleaned;
  // "#abc" is a common short way to write "#aabbcc".
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(cleaned);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : DEFAULT_BADGE_COLOR;
}

/** The CSS value for the badge's background. */
export function badgeBackground(color: string): string {
  if (isHexColor(color)) return color;
  if (color === "accent") return "var(--interactive-accent)";
  if (color === "subtle") return "var(--background-modifier-hover)";
  return `var(--color-${isBadgePreset(color) ? color : DEFAULT_BADGE_COLOR})`;
}

export type Rgb = [number, number, number];

/** "var(--color-orange)" -> "--color-orange". Null when the value is not a single CSS variable. */
export function cssVariableName(css: string): string | null {
  return /^var\(\s*(--[\w-]+)\s*\)$/.exec(css.trim())?.[1] ?? null;
}

/** Reads "#rrggbb", "rgb(1, 2, 3)" or "rgba(1 2 3 / 0.5)". Null for anything else. */
export function parseRgb(css: string): Rgb | null {
  const value = css.trim().toLowerCase();
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(value);
  if (hex) return [parseInt(hex[1] ?? "0", 16), parseInt(hex[2] ?? "0", 16), parseInt(hex[3] ?? "0", 16)];
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(value);
  if (!rgb) return null;
  const channel = (text: string | undefined): number => Math.max(0, Math.min(255, Math.round(Number(text))));
  return [channel(rgb[1]), channel(rgb[2]), channel(rgb[3])];
}

export function toHex([red, green, blue]: Rgb): string {
  return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** How bright a colour looks, from 0 (black) to 1 (white), as defined by the WCAG accessibility guidelines. */
function luminance([red, green, blue]: Rgb): number {
  const linear = (channel: number): number => {
    const share = channel / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

export const DARK_TEXT = "#1a1a1a";
export const LIGHT_TEXT = "#ffffff";

/** Dark or white text, whichever is easier to read on the given background. */
export function readableOn(background: Rgb): string {
  const level = luminance(background);
  const withDark = (level + 0.05) / (luminance([26, 26, 26]) + 0.05);
  const withLight = 1.05 / (level + 0.05);
  return withDark >= withLight ? DARK_TEXT : LIGHT_TEXT;
}
