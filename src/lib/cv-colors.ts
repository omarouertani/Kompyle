import type { CVTheme } from "@/types/cv";

export const palettes = [
  { name: "preset_blue", primaryColor: "#214d87", textColor: "#192b44", pageBg: "#ffffff" },
  { name: "preset_green", primaryColor: "#12634f", textColor: "#1f332d", pageBg: "#f8fcfa" },
  { name: "preset_amber", primaryColor: "#92500d", textColor: "#392b1e", pageBg: "#fffdf7" },
  { name: "preset_red", primaryColor: "#982d42", textColor: "#38252b", pageBg: "#fffafa" },
  { name: "preset_indigo", primaryColor: "#51379a", textColor: "#2b2540", pageBg: "#fbfaff" },
  { name: "preset_dark", primaryColor: "#18181b", textColor: "#27272a", pageBg: "#ffffff" },
];

export function normalizeColor(raw: string) {
  const hex = raw.trim().replace(/^#/, "").toLowerCase();
  if (/^[a-f0-9]{3}$/.test(hex)) return "#" + [...hex].map(c => c + c).join("");
  return /^[a-f0-9]{6}$/.test(hex) ? "#" + hex : null;
}

export function swatches(...colors: (string | undefined)[]) {
  return [...new Set(colors.flatMap(color => normalizeColor(color ?? "") ?? []))];
}

export function recentWith(theme: CVTheme, color: string) {
  return swatches(color, ...(theme.recentColors ?? [])).slice(0, 8);
}

export function contrastRatio(a: string, b: string) {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map(i => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export interface Hsl { hue: number; saturation: number; lightness: number }

export function toHsl(color: string): Hsl {
  const hex = normalizeColor(color) ?? "#000000";
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const delta = max - min;
  const light = (max + min) / 2;
  if (!delta) return { hue: 0, saturation: 0, lightness: light * 100 };
  const sector = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return {
    hue: (sector * 60 + 360) % 360,
    saturation: 100 * delta / (1 - Math.abs(2 * light - 1)),
    lightness: light * 100,
  };
}

export function fromHsl({ hue, saturation, lightness }: Hsl) {
  const light = lightness / 100;
  const amplitude = saturation / 100 * Math.min(light, 1 - light);
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    const value = light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return "#" + channel(0) + channel(8) + channel(4);
}
