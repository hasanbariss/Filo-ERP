// Generates bf-dark-fix.css: dark/dim theme repair for the older stylesheets.
//
// Some older desktop rules hard-code light colours (e.g. background: #f7f8f9,
// color: #142632, border: 1px solid #e5e7eb). In dark mode those show up as
// white strips or unreadable text. For every such declaration this script
// emits the same selector prefixed with `:root.dark` and a theme token instead
// of the fixed colour, keeping the original media wrapper and !important flag.
// Light mode is untouched.
//
// Usage: node scripts/build-dark-fix.mjs
import fs from 'node:fs';
import path from 'node:path';
import { parse, stripComments } from './css-parse.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SOURCES = [
  'design-system.css',
  'web-premium.css',
  'web-executive.css',
  'fleet-bulk-edit.css',
  'ui-final-pass.css',
  'sidebar-flyout.css',
  'feedback-ui.css',
  'interface-polish.css',
  'hakedis-panel.css',
];

const COLOR_RE = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)|\bwhite\b/gi;

function rgbOf(token) {
  const t = token.toLowerCase();
  if (t === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (t.startsWith('#')) {
    let h = t.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }
  const n = t.match(/[\d.]+/g).map(Number);
  return { r: n[0], g: n[1], b: n[2], a: n.length > 3 ? n[3] : 1 };
}

const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
const sat = (c) => (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;

function darkBackground(token) {
  const c = rgbOf(token);
  if (c.a < 0.6 || lum(c) < 0.82) return null;
  if (sat(c) < 0.07) return lum(c) >= 0.975 ? 'var(--gn-surface)' : 'var(--gn-surface-alt)';
  return `color-mix(in srgb, ${token} 16%, var(--gn-surface))`;
}

function darkText(token) {
  const c = rgbOf(token);
  if (c.a < 0.5) return null;
  const L = lum(c);
  if (sat(c) < 0.12) {
    if (L < 0.25) return 'var(--gn-text)';
    if (L < 0.5) return 'var(--gn-text-2)';
    return null;
  }
  if (L < 0.32) return `color-mix(in srgb, ${token} 45%, #fff)`;
  return null;
}

function darkBorder(token) {
  const c = rgbOf(token);
  if (c.a < 0.5 || lum(c) < 0.78 || sat(c) > 0.12) return null;
  return 'var(--gn-border)';
}

function convertValue(prop, value) {
  if (/url\(/i.test(value)) return null;
  // Colours that only appear as var() fallbacks are already themed.
  let bare = value;
  while (/var\([^()]*(\([^()]*\))*[^()]*\)/.test(bare)) bare = bare.replace(/var\([^()]*(\([^()]*\))*[^()]*\)/g, '');
  if (!COLOR_RE.test(bare)) { COLOR_RE.lastIndex = 0; return null; }
  COLOR_RE.lastIndex = 0;
  let changed = false;
  let failed = false;
  const mapper = prop === 'color' ? darkText : /^border/.test(prop) || prop === 'outline-color' ? darkBorder : darkBackground;
  const next = value.replace(COLOR_RE, (token) => {
    const mapped = mapper(token);
    if (mapped) { changed = true; return mapped; }
    if (/gradient/i.test(value) && prop.startsWith('background')) failed = true;
    return token;
  });
  if (!changed || failed) return null;
  return next;
}

function splitSelectors(selector) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) { parts.push(selector.slice(start, i)); start = i + 1; }
  }
  parts.push(selector.slice(start));
  return parts.map((s) => s.trim()).filter(Boolean);
}

function darkSelector(selector) {
  const out = [];
  for (const part of splitSelectors(selector)) {
    if (/\.dark\b|:root|::?-webkit-scrollbar|@/.test(part)) continue;
    if (/^html\b/.test(part)) out.push(part.replace(/^html/, 'html.dark'));
    else out.push(':root.dark ' + part);
  }
  return out.join(', ');
}

const PROPS = /^(background|background-color|color|border|border-color|border-top|border-right|border-bottom|border-left|border-top-color|border-right-color|border-bottom-color|border-left-color|outline-color)$/;

const out = [];
let count = 0;
function walk(nodes, wrappers) {
  for (const node of nodes) {
    if (node.type === 'at') {
      if (/^@media/i.test(node.prelude) && /\bprint\b/i.test(node.prelude) && !/screen/i.test(node.prelude)) continue;
      walk(node.children, /^@layer/i.test(node.prelude) ? wrappers : [...wrappers, node.prelude]);
      continue;
    }
    if (!node.selector || /(^|,)\s*(from|to|\d+%)\s*(,|$)/.test(node.selector)) continue;
    const decls = [];
    for (const raw of node.body.split(';')) {
      const m = /^\s*([a-z-]+)\s*:\s*([\s\S]+?)\s*(!important)?\s*$/i.exec(raw);
      if (!m || !PROPS.test(m[1].toLowerCase())) continue;
      const prop = m[1].toLowerCase();
      const value = convertValue(prop, m[2]);
      if (value) decls.push(`${prop}: ${value}${m[3] ? ' !important' : ''}`);
    }
    if (!decls.length) continue;
    const selector = darkSelector(node.selector.replace(/\s+/g, ' ').trim());
    if (!selector) continue;
    const rule = `${selector} { ${decls.join('; ')}; }`;
    out.push(wrappers.length ? wrappers.map((w) => `${w} {`).join(' ') + ' ' + rule + ' ' + '}'.repeat(wrappers.length) : rule);
    count++;
  }
}

for (const file of SOURCES) {
  const css = stripComments(fs.readFileSync(path.join(root, file), 'utf8'));
  out.push(`/* ${file} */`);
  walk(parse(css), []);
}

const header = `/* GENERATED by scripts/build-dark-fix.mjs — do not edit by hand.
   Dark / dim theme repair: fixed light colours from older stylesheets are
   swapped for theme tokens when html has the .dark class. */\n`;
fs.writeFileSync(path.join(root, 'bf-dark-fix.css'), header + out.join('\n') + '\n');
console.log(`bf-dark-fix.css: ${count} rules`);
