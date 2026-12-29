#!/usr/bin/env node
/* Builds css/light-app.css: the light-theme version of every colour in
   css/app.css (the original Health stylesheet, which still has its colours
   written out by hand rather than as tokens).

   Why a generated file: app.css has about 380 literal colours and the Health
   code is meant to stay stable. Rewriting them by hand would risk the dark
   theme; this leaves app.css untouched and dark mode unchanged.

   How it works: every colour-related declaration in app.css is copied, in its
   original order, under :where(:root[data-theme="light"]). :where() adds no
   specificity, and the file loads straight after app.css and before
   theme.css, so the cascade between the copies is exactly the cascade of the
   originals, only with each literal colour translated for a light page:
     - dark surfaces snap to the theme's surface tokens (--bg, --s1 … --s4),
       which the light theme redefines;
     - light text snaps to the text tokens (--t1 … --t4);
     - accent colours used as text or lines are darkened (same hue) so they
       read on white; accent fills stay, as their dark text stays;
     - white overlays become ink overlays; shadows get much lighter.

   Run `node scripts/light-theme.mjs` after editing colours in app.css.
   `node scripts/light-theme.mjs --check` exits 1 when the file is stale
   (test/lighttheme.test.js runs it). */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "css/app.css");
const OUT = join(root, "css/light-app.css");
const SCOPE = ':where(:root[data-theme="light"])';

/* ── colour maths (sRGB ⇄ OKLab) ─────────────────────────────────────────── */
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function toLab({ r, g, b }) {
  const [R, G, B] = [r, g, b].map((v) => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, Bb), h: Math.atan2(Bb, A) };
}
function fromLch(L, C, h) {
  const A = C * Math.cos(h), B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return rgb.map((v) => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, v))))) * 255));
}
const hex2 = (n) => n.toString(16).padStart(2, "0").toUpperCase();
const fmt = ([r, g, b], a = 1) => (a >= 1 ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`);

/* the dark theme's tokens, so a literal close to one becomes that token */
const SURFACES = [["--bg", "#0B0C10"], ["--s1", "#13151B"], ["--s2", "#191C23"], ["--s3", "#20242D"], ["--s4", "#282D38"]];
const TEXTS = [["--t1", "#EEF0F4"], ["--t2", "#BCC2CD"], ["--t3", "#8A91A1"], ["--t4", "#626979"]];
const parseHex = (h) => {
  let x = h.slice(1);
  if (x.length <= 4) x = [...x].map((c) => c + c).join("");
  return { r: parseInt(x.slice(0, 2), 16), g: parseInt(x.slice(2, 4), 16), b: parseInt(x.slice(4, 6), 16), a: x.length === 8 ? parseInt(x.slice(6, 8), 16) / 255 : 1 };
};
const tokenL = (list) => list.map(([n, h]) => [n, toLab(parseHex(h)).L]);
const SURF_L = tokenL(SURFACES), TEXT_L = tokenL(TEXTS);
const nearest = (list, L) => list.reduce((best, cur) => (Math.abs(cur[1] - L) < Math.abs(best[1] - L) ? cur : best))[0];
const withAlpha = (token, a) => (a >= 1 ? `var(${token})` : `color-mix(in srgb, var(${token}) ${Math.round(a * 100)}%, transparent)`);
const INK = [20, 26, 40]; // the light theme's ink, for overlays and hairlines

/* kind: surface | text | line | shadow | custom */
export function mapColor(c, kind) {
  const { L, C, h } = toLab(c);
  const a = c.a;
  const neutral = C < 0.035;
  const whiteish = neutral && L > 0.8;
  if (kind === "shadow") {
    if (whiteish) return fmt([255, 255, 255], a);
    return fmt(INK, Math.max(0.04, a * 0.22));
  }
  if (neutral) {
    if (whiteish && a < 1) return fmt(INK, Math.min(1, a * (kind === "text" ? 1 : 0.9)));
    if (kind === "surface" || kind === "custom") {
      if (a < 1 && L < 0.25) return fmt(INK, a * 0.5); // dark scrims and tints
      if (L < 0.3) return withAlpha(nearest(SURF_L, L), a);
      if (L < 0.62) return fmt(fromLch(Math.min(0.94, 1.08 - L * 0.55), C, h), a); // tracks, raised chips
      return fmt([c.r, c.g, c.b], a); // light fills keep: their dark text stays dark
    }
    if (kind === "text") {
      if (L < 0.35) return fmt([c.r, c.g, c.b], a); // dark text sits on a light fill
      if (L < 0.5) return withAlpha("--t4", a);
      return withAlpha(nearest(TEXT_L, L), a);
    }
    // line
    if (L < 0.2) return withAlpha(nearest(SURF_L, L), a); // knock-out rings match the page
    if (L < 0.36) return withAlpha("--line2", a);
    if (L < 0.6) return withAlpha("--line3", a);
    return withAlpha(nearest(TEXT_L, L), a);
  }
  // an accent colour
  if (kind === "surface" || kind === "custom") {
    if (L < 0.42) return fmt(fromLch(0.93, Math.min(C, 0.05), h), a); // dark tinted panels become pale tints
    if (kind === "surface") return fmt([c.r, c.g, c.b], a); // accent fills keep their brightness
  }
  if (kind === "text" && L < 0.35) return fmt([c.r, c.g, c.b], a);
  return fmt(fromLch(Math.min(L, 0.55), Math.min(C * 1.12, 0.2), h), a);
}

/* ── value rewriting ─────────────────────────────────────────────────────── */
const COLOR_RE = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)/g;
const NAMED = { white: "#FFFFFF", black: "#000000" };
function parseColor(s) {
  if (s[0] === "#") return parseHex(s);
  const n = s.match(/[\d.]+/g).map(Number);
  return { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1 };
}
// text in an accent token mixes in ink, as theme.css does (--dk)
const ACCENT_TEXT = /^var\(--(salmon|yellow|phosphor|acc)\)$/;
const mapLiterals = (v, kind) => (kind === "text" && ACCENT_TEXT.test(v.replace(/\s*!important$/, ""))
  ? v.replace(/var\(--\w+\)/, "color-mix(in oklab, var(--acc), #000 var(--dk, 0%))")
  : v
    .replace(/\b(white|black)\b/g, (m) => NAMED[m])
    .replace(COLOR_RE, (m) => mapColor(parseColor(m), kind)));

// split on top-level commas (not inside parentheses)
function splitTop(s) {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}
// a shadow with no blur is a ring or a hairline, so it maps as a line
function mapShadow(v) {
  return splitTop(v).map((part) => {
    const lengths = part.replace(COLOR_RE, " ").match(/-?[\d.]+(px|em|rem)?\b/g) || [];
    const blur = parseFloat(lengths[2] || "0");
    return mapLiterals(part, blur === 0 ? "line" : "shadow");
  }).join(",");
}

/* Which declarations are copied, and how their colours map. A shorthand such
   as `border` or `background` resets its longhands, so the longhands are
   copied too (unchanged) to keep the copies' cascade identical. */
function kindOf(prop) {
  if (prop.startsWith("--")) return "custom";
  if (prop === "color-scheme") return "scheme";
  if (/^(color|fill|caret-color|-webkit-text-fill-color|-webkit-tap-highlight-color)$/.test(prop) || prop.startsWith("text-decoration")) return "text";
  if (prop.startsWith("background")) return "surface";
  if (prop.startsWith("border") && !/radius|collapse|spacing/.test(prop)) return "line";
  if (prop.startsWith("outline") || /^(stroke|column-rule(-color)?|accent-color)$/.test(prop)) return "line";
  if (/^(box-shadow|text-shadow|filter)$/.test(prop)) return "shadow";
  return null;
}

/* ── a small CSS reader: enough for app.css (no nesting, no strings with braces) ── */
function parse(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = [];
  let i = 0;
  function readBlock(stack) {
    while (i < css.length) {
      const open = css.indexOf("{", i), close = css.indexOf("}", i);
      if (close !== -1 && (open === -1 || close < open)) { i = close + 1; return; }
      if (open === -1) { i = css.length; return; }
      const head = css.slice(i, open).trim();
      i = open + 1;
      if (head.startsWith("@media") || head.startsWith("@supports")) { readBlock([...stack, head]); continue; }
      const end = css.indexOf("}", i);
      const body = css.slice(i, end);
      i = end + 1;
      if (head.startsWith("@")) continue; // other at-rules with a body (@font-face, @page)
      blocks.push({ stack, sel: head, body });
    }
  }
  // @keyframes contain nested braces: drop them first
  css = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  readBlock([]);
  return blocks;
}

function scopeSelector(sel) {
  return splitTop(sel).map((s) => {
    s = s.trim();
    if (/^:root\b/.test(s)) return null;
    if (/^html\b/.test(s)) return s.replace(/^html/, 'html:where([data-theme="light"])');
    return `${SCOPE} ${s}`;
  }).filter(Boolean).join(",\n");
}

export function build(css) {
  const out = [];
  for (const { stack, sel, body } of parse(css)) {
    const decls = [];
    // dark text on an ink fill (a tooltip, a selected pill) turns light with it
    const inkFill = /(^|;)\s*background(-color)?\s*:[^;]*var\(--(ink|t1|mint|glow)\)/.test(body);
    for (const raw of body.split(/;(?![^(]*\))/)) {
      const at = raw.indexOf(":");
      if (at < 0) continue;
      const prop = raw.slice(0, at).trim().toLowerCase();
      const value = raw.slice(at + 1).trim();
      const kind = kindOf(prop);
      if (!kind || !value) continue;
      if (inkFill && kind === "text" && !value.includes("var(")) {
        const lit = value.match(COLOR_RE);
        if (lit && toLab(parseColor(lit[0])).L < 0.35) { decls.push(`${prop}: var(--s1)`); continue; }
      }
      const v = kind === "scheme" ? value.replace(/\bdark\b/, "light") : kind === "shadow" ? mapShadow(value) : mapLiterals(value, kind);
      decls.push(`${prop}: ${v}`);
    }
    if (!decls.length) continue;
    const scoped = scopeSelector(sel);
    if (!scoped) continue;
    let rule = `${scoped} { ${decls.join("; ")}; }`;
    for (const m of [...stack].reverse()) rule = `${m} {\n${rule}\n}`;
    out.push(rule);
  }
  return `/* GENERATED by scripts/light-theme.mjs from css/app.css: do not edit by hand.
   The light theme's version of app.css's colours (see the script for how). */\n${out.join("\n")}\n`;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const next = build(readFileSync(SRC, "utf8"));
  if (process.argv.includes("--check")) {
    let cur = "";
    try { cur = readFileSync(OUT, "utf8"); } catch {}
    if (cur !== next) { console.error("css/light-app.css is out of date: run node scripts/light-theme.mjs"); process.exit(1); }
    console.log("css/light-app.css is up to date");
  } else {
    writeFileSync(OUT, next);
    console.log(`wrote css/light-app.css (${next.length} bytes)`);
  }
}
