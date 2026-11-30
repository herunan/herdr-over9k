// T3 Code-style project icons for Over9k sidebar project rows:
// 1. Project favicon (discovered asynchronously & cached as 64px PNG via macOS sips),
// 2. Fallback: T3 Code's exact 18-color tinted monogram badge (e.g. "AI", "MP").
import { image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, appHome, settings } from "herdr";
import * as fs from "fs/promises";

// Tailwind 400 (dark) and 600 (light) palettes for crisp contrast in both appearances.
const MONOGRAM_COLORS_DARK = [
  "#9ca3af", // gray
  "#f87171", // red
  "#fb923c", // orange
  "#fbbf24", // amber
  "#facc15", // yellow
  "#a3e635", // lime
  "#4ade80", // green
  "#34d399", // emerald
  "#2dd4bf", // teal
  "#22d3ee", // cyan
  "#38bdf8", // sky
  "#60a5fa", // blue
  "#818cf8", // indigo
  "#a78bfa", // violet
  "#c084fc", // purple
  "#e879f9", // fuchsia
  "#f472b6", // pink
  "#fb7185", // rose
];

const MONOGRAM_COLORS_LIGHT = [
  "#4b5563", // gray
  "#dc2626", // red
  "#ea580c", // orange
  "#d97706", // amber
  "#ca8a04", // yellow
  "#65a30d", // lime
  "#16a34a", // green
  "#059669", // emerald
  "#0d9488", // teal
  "#0891b2", // cyan
  "#0284c7", // sky
  "#2563eb", // blue
  "#4f46e5", // indigo
  "#7c3aed", // violet
  "#9333ea", // purple
  "#c026d3", // fuchsia
  "#db2777", // pink
  "#e11d48", // rose
];

export const FAVICONS = [
  "favicon.svg", "favicon.ico", "favicon.png",
  "public/favicon.svg", "public/favicon.ico", "public/favicon.png",
  "app/favicon.ico", "app/favicon.png", "app/icon.svg", "app/icon.png", "app/icon.ico",
  "src/favicon.ico", "src/favicon.svg", "src/app/favicon.ico", "src/app/icon.svg", "src/app/icon.png",
  "assets/icon.svg", "assets/icon.png", "assets/logo.svg", "assets/logo.png",
  ".idea/icon.svg", "Resources/AppIcon.icns", "AppIcon.icns",
];

export const PAGES = [
  "index.html", "public/index.html", "app/routes/__root.tsx",
  "src/routes/__root.tsx", "app/root.tsx", "src/root.tsx", "src/index.html",
];

function iconHref(source) {
  const html = source.match(/<link\b(?=[^>]*\brel=["'](?:icon|shortcut icon)["'])(?=[^>]*\bhref=["']([^"'?]+))[^>]*>/i);
  if (html?.[1]) return html[1];
  for (const run of source.split("}")) {
    if (!/\brel\s*:\s*["'](?:icon|shortcut icon)["']/i.test(run)) continue;
    const href = run.match(/\bhref\s*:\s*["']([^"'?]+)/i);
    if (href?.[1]) return href[1];
  }
  return null;
}

export async function findFavicon(root, read) {
  for (const c of FAVICONS) if (await fs.exists(`${root}/${c}`).catch(() => false)) return `${root}/${c}`;
  for (const page of PAGES) {
    const href = iconHref((await read(`${root}/${page}`).catch(() => null)) ?? "");
    if (!href || /^([a-z]+:|\/\/)/i.test(href) || href.split("/").includes("..")) continue;
    const clean = href.replace(/^\//, "");
    for (const c of [`public/${clean}`, clean]) if (await fs.exists(`${root}/${c}`).catch(() => false)) return `${root}/${c}`;
  }
  return null;
}

export async function cacheImage(src) {
  let h = 2166136261;
  for (const ch of src) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  const rel = `data/space-icons/${h.toString(16)}.png`, out = `${appHome()}/${rel}`;
  try {
    if (await fs.exists(out)) return rel;
    await fs.mkdir(`${appHome()}/data/space-icons`, { recursive: true });
    const r = await exec("sips", ["-s", "format", "png", "-Z", "64", src, "--out", out]).catch(() => null);
    if (r?.code === 0 && (await fs.exists(out))) return rel;
    // Non-macOS fallback: copy PNG directly so favicons still render without sips.
    if (/\.png$/i.test(src)) {
      await fs.copyFile(src, out);
      if (await fs.exists(out)) return rel;
    }
    return null;
  } catch {
    return null;
  }
}

// Exact T3 Code monogram letter extraction ("ai-information" -> "AI", "music-project" -> "MP").
export function monogramText(name) {
  const clean = String(name ?? "").normalize("NFKC").trim();
  const tokens = clean.match(/[\p{L}\p{N}]+/gu) ?? [];
  const first = tokens[0];
  if (!first) return "PR";
  const chars = Array.from(first);
  const a = chars[0] ?? "P";
  const b = chars.slice(1).find((ch) => /\p{N}/u.test(ch))
    ?? (tokens.length > 1 ? Array.from(tokens[tokens.length - 1] ?? "")[0] : chars[chars.length - 1])
    ?? a;
  return Array.from(`${a}${b}`.toUpperCase()).slice(0, 2).join("");
}

// Deterministic hash -> color mapping (switches between dark 400 and light 600 palettes).
export function monogramColor(name, isLight = settings()?.dark === false) {
  const palette = isLight ? MONOGRAM_COLORS_LIGHT : MONOGRAM_COLORS_DARK;
  const clean = String(name ?? "").normalize("NFKC").trim().toLowerCase() || "project";
  let h = 0;
  for (const ch of clean) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % palette.length;
  return palette[h] ?? (isLight ? "#2563eb" : "#60a5fa");
}

// Project icon element: favicon if available, else tinted monogram tile.
export function projectIcon(name, faviconPath, t, { home = false, dim = false, size = 16 } = {}) {
  const radius = Math.max(4, Math.round(size * 0.25));
  if (home || name === "~") {
    return h_flex().size(size).flex_none().items_center().justify_center().rounded(radius)
      .child(svg("mods/workspace-chrome/folder.svg").size(Math.round(size * 0.8)).text_color(t.dim));
  }
  if (faviconPath) {
    return image(faviconPath).size(size).flex_none().rounded(radius).when(dim, (el) => el.opacity(0.75));
  }
  const isLight = settings()?.dark === false;
  const color = monogramColor(name, isLight);
  const letters = monogramText(name);
  const fontSize = letters.length > 1 ? +(size * 0.52).toFixed(1) : +(size * 0.58).toFixed(1);
  return h_flex().size(size).flex_none().rounded(radius).items_center().justify_center()
    .bg(`${color}${isLight ? "1c" : "24"}`)
    .font_family("Geist Mono").text_size(fontSize).font_bold().text_color(color)
    .when(dim, (el) => el.opacity(0.75))
    .child(letters);
}
