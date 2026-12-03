// Lucide ikon alt kümesi üretir: kaynak kodda geçen ikon adlarını bulur ve
// yalnızca onları içeren lucide-subset.js dosyasını yazar (window.lucide ile
// aynı createIcons API'si). Listede olmayan bir ikon çıkarsa lucide-subset.js
// tam paketi CDN'den kendisi yükler; hiçbir ikon kaybolmaz.
//
// Kullanım (lucide sürümü filoyonetim.html'deki eski CDN sürümüyle aynı):
//   npm pack lucide@1.75.0 && mkdir -p /tmp/luc && tar xzf lucide-1.75.0.tgz -C /tmp/luc
//   node scripts/build-lucide-subset.mjs /tmp/luc/package/dist/umd/lucide.js
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const VERSION = '1.75.0';
const FULL_URL = `https://unpkg.com/lucide@${VERSION}/dist/umd/lucide.min.js`;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2];
if (!source) { console.error('Kullanım: node scripts/build-lucide-subset.mjs <lucide.js yolu>'); process.exit(1); }

const umd = readFileSync(source, 'utf8');
if (!umd.includes(`lucide v${VERSION}`)) { console.error(`Beklenen lucide v${VERSION}`); process.exit(1); }

// Tam ikon haritasını çıkar
const sandbox = { globalThis: {}, document: {} };
sandbox.globalThis = sandbox;
vm.runInNewContext(umd, sandbox);
const all = sandbox.lucide.icons;

const toPascal = name => name.split('-').filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join('');

// Kaynaktaki ikon adları
const SKIP_DIRS = new Set(['node_modules', 'www', 'ios', '.git', 'docs', 'supabase', 'migrations', 'icons', 'fonts']);
const files = [];
(function walk(dir) {
    for (const entry of readdirSync(dir)) {
        if (SKIP_DIRS.has(entry)) continue;
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) { if (dir === root && entry === 'scripts') continue; walk(full); continue; }
        if (!['.js', '.html'].includes(extname(entry)) || entry === 'lucide-subset.js') continue;
        files.push(full);
    }
})(root);

const used = new Set();
for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const token of text.match(/[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g) || []) {
        const key = toPascal(token);
        if (Object.prototype.hasOwnProperty.call(all, key)) used.add(key);
    }
}
const names = [...used].sort();

// UMD'den yardımcı kodu (createElement, replaceElement) ve createIcons'ı aynen al
const helpersStart = umd.indexOf('  const defaultAttributes');
const helpersEnd = umd.indexOf('  const AArrowDown = [');
const createStart = umd.indexOf('  const createIcons = (');
const createEnd = umd.indexOf('  exports.AArrowDown');
if ([helpersStart, helpersEnd, createStart, createEnd].some(i => i < 0)) { console.error('UMD yapısı beklenenden farklı'); process.exit(1); }
const helpers = umd.slice(helpersStart, helpersEnd);
const createIcons = umd.slice(createStart, createEnd);

const iconMap = names.map(n => `    ${n}: ${JSON.stringify(all[n])}`).join(',\n');

const out = `/**
 * Baris.Flow — Lucide v${VERSION} ikon alt kümesi (${names.length} ikon).
 * scripts/build-lucide-subset.mjs ile üretilir; elle düzenlemeyin.
 * Lucide: ISC License, Copyright (c) Lucide Icons and Contributors.
 * Bazı ikonlar Feather projesinden türetilmiştir (MIT, Copyright (c) 2013-2023 Cole Bemis).
 */
(function () {
  'use strict';
  if (window.lucide && window.lucide.__bfSubset) return;

${helpers}
  const iconAndAliases = {
${iconMap}
  };

${createIcons}
  // Alt kümede olmayan bir ikon görülürse tam paketi bir kez yükle, eksikleri ekle
  // ve ikonları yeniden çiz. Tam paket window.lucide'yi ezdiği için geri alınır.
  const FULL_URL = ${JSON.stringify(FULL_URL)};
  let fullLoading = null;
  const missingIn = (root, nameAttr) => {
    try {
      return Array.from((root || document).querySelectorAll('[' + (nameAttr || 'data-lucide') + ']'))
        .some(el => !(el instanceof SVGElement) && !iconAndAliases[toPascalCase(el.getAttribute(nameAttr || 'data-lucide') || '')]);
    } catch (_) { return false; }
  };
  const loadFull = () => {
    if (fullLoading) return fullLoading;
    fullLoading = new Promise(resolve => {
      const own = window.lucide;
      const script = document.createElement('script');
      script.src = FULL_URL;
      script.async = true;
      script.onload = () => {
        const full = window.lucide && window.lucide.icons;
        window.lucide = own;
        if (full) Object.keys(full).forEach(k => { if (!iconAndAliases[k] && Array.isArray(full[k])) iconAndAliases[k] = full[k]; });
        resolve(true);
        try { window.lucide.createIcons(); } catch (_) { /* yoksay */ }
      };
      script.onerror = () => { window.lucide = own; resolve(false); };
      document.head.appendChild(script);
    });
    return fullLoading;
  };
  const createIconsSafe = (options = {}) => {
    if (!options.icons && missingIn(options.root, options.nameAttr)) loadFull();
    return createIcons({ icons: iconAndAliases, ...options });
  };

  window.lucide = { createIcons: createIconsSafe, createElement, icons: iconAndAliases, __bfSubset: true };
})();
`;
writeFileSync(join(root, 'lucide-subset.js'), out);
console.log(`lucide-subset.js: ${names.length} ikon, ${(Buffer.byteLength(out) / 1024).toFixed(1)} KB`);
