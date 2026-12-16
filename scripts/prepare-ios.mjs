import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const webDir = join(projectRoot, 'www');

const webFiles = [
  'filoyonetim.html',
  'puantaj.html',
  'yakit_raporu.html',
  'yakit-raporu.css',
  'style.css',
  'ios-mobile.css',
  'design-system.css',
  'web-premium.css',
  'web-executive.css',
  'fleet-bulk-edit.css',
  'auth-v2.css',
  'ui-final-pass.css',
  'manifest.json',
  'service-worker.js',
  'ornek_puantaj_sablonu.xlsx',
  'msh_ornek_puantaj_sablonu.xlsx',
  'app-fixes.js',
  'sidebar-flyout.js',
  'bf-layout.js',
  'sidebar-flyout.css',
  'ios-mobile.js',
  'cache-manager.js',
  'config.js',
  'supabase-paging.js',
  'lucide-subset.js',
  'lucide-fast.js',
  'excel-loader.js',
  'lib-loader.js',
  'company-branding.js',
  'plate-utils.js',
  'puantaj-import-shared.js',
  'arac-atama.js',
  'personel-kart.js',
  'cari-kart.js',
  'cari-merkezi.js',
  'cari-merkezi.css',
  'taseron-kazanc.js',
  'taseron-kazanc.css',
  'dagitim-analizi.js',
  'dagitim-analizi-ui.js',
  'dagitim-analizi.css',
  'dagitim-fatura.js',
  'dagitim-karlilik.js',
  'dagitim-karlilik-rapor.js',
  'fiyat-analizi.js',
  'fiyat-analizi.css',
  'fuel-report.js',
  'fuel-report.css',
  'bf-focus.css',
  'bf-compact.css',
  'bf-search.css',
  'bf-search.js',
  'bf-skeleton.js',
  'bf-alerts.js',
  'bf-unified.css',
  'bf-fuel.css',
  'bf-factory.css',
  'bf-type-scale.css',
  'theme-modes.js',
  'bf-empty-states.js',
  'bf-accents.js',
  'bf-menus.js',
  'bf-dark-fix.css',
  'hakedis-calculations.js',
  'teklif-management.js',
  'fuel-analytics.js',
  'fuel-analytics-ui.js',
  'fleet-bulk-edit.js',
  'fleet-scope.js',
  'maintenance-workspace.js',
  'maintenance-tracking.js',
  'maintenance-planner.js',
  'report-analytics.js',
  'report-comparison-ui.js',
  'turkish-month-select.js',
  'personnel-operations.js',
  'dashboard-funcs.js',
  'data-services.js',
  'dikkan-import.js',
  'excel-logic.js',
  'export-manager.js',
  'import-manager.js',
  'is-emirleri.js',
  'keyboard-shortcuts.js',
  'manisa-fabrika-import.js',
  'pdf-fonts.js',
  'puantaj.js',
  'rota-logic.js',
  'swipe-gestures.js',
  'toast-manager.js',
  'vehicle-deletion.js',
  'feedback-ui.css',
  'interface-polish.css',
  'hakedis-panel.css',
  'genesis-theme.css',
  'tailwind.css',
  'interface-polish.js',
  'ui-manager.js',
  'whatsapp-reporter.js',
  'yakit_raporu.js'
];

await rm(webDir, { recursive: true, force: true });
await mkdir(webDir, { recursive: true });

for (const file of webFiles) {
  await cp(join(projectRoot, file), join(webDir, file));
}

await cp(join(projectRoot, 'icons'), join(webDir, 'icons'), { recursive: true });
await cp(join(projectRoot, 'fonts'), join(webDir, 'fonts'), { recursive: true });
await cp(join(projectRoot, 'filoyonetim.html'), join(webDir, 'index.html'));

const output = await readdir(webDir);
console.log(`iOS web paketi hazırlandı: ${output.length} öğe`);
