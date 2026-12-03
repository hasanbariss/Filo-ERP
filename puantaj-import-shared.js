// ============================================================
// Puantaj aktarımları için ortak parçalar
//  - Tek tip önizleme ekranı (Genel, Dikkan, Manisa Fabrika, Manisa Şehir Hastanesi)
//  - Sistemde olmayan ama düzgün yazılmış plakalar için otomatik
//    "Atama Bekliyor" aracı açma
// ============================================================
(function () {
    'use strict';

    const MODAL_ID = 'puantaj-import-modal';
    const NEW_VEHICLE_WARNING = 'Sistemde yok — yeni araç açılacak, Atama Bekliyor listesine düşecek.';

    function esc(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }

    function plateUtils() {
        return window.PlateUtils || null;
    }

    // Doğrulama: araç yoksa plakanın düzgün olup olmadığına göre uyarı ya da hata döndürür.
    function vehicleCheck(plate, vehicle) {
        if (vehicle) return { ok: true };
        const utils = plateUtils();
        if (utils && utils.isStandard(plate)) {
            return { ok: true, willCreate: true, warning: NEW_VEHICLE_WARNING };
        }
        return { ok: false, error: `"${plate}" plaka olarak tanınmadı — aktarılmayacak. Excel'de plakayı düzeltip tekrar yükleyin.` };
    }

    // Aktarım sırasında: düzgün plaka için aracı bul ya da "ATAMA_BEKLIYOR" olarak aç.
    // cache: aynı aktarımda aynı plakanın iki kez açılmasını önler (Map anahtar -> araç).
    async function ensureVehicle(plate, cache) {
        const utils = plateUtils();
        if (!utils || !utils.isStandard(plate)) return null;
        const plateKey = utils.key(plate);
        if (cache && cache.has(plateKey)) return cache.get(plateKey);

        const supabase = window.supabaseClient;
        const canonical = utils.canonical(plate);
        // Bu arada başka bir aktarım açmış olabilir: önce yazılış farkını yok sayarak ara
        const { data: all, error: readError } = await supabase.from('araclar').select('id, plaka, mulkiyet_durumu, kira_bedeli');
        if (readError) throw new Error(`Araç listesi okunamadı: ${readError.message}`);
        let vehicle = utils.findVehicle(utils.buildVehicleIndex(all || []), canonical);
        let created = false;
        if (!vehicle) {
            const { data, error } = await supabase
                .from('araclar')
                .insert([{ plaka: canonical, mulkiyet_durumu: 'ATAMA_BEKLIYOR' }])
                .select('id, plaka, mulkiyet_durumu, kira_bedeli')
                .single();
            if (error) throw new Error(`"${canonical}" aracı açılamadı: ${error.message}`);
            vehicle = data;
            created = true;
        }
        const result = { ...vehicle, created };
        if (cache) cache.set(plateKey, result);
        return result;
    }

    function closePreview() {
        document.getElementById(MODAL_ID)?.remove();
    }

    // Tek tip önizleme ekranı.
    // options: {
    //   eyebrow, title, subtitle,
    //   rows: [{ status: 'ready'|'warning'|'error', messages: [] , ...}],
    //   columns: [{ label, align, value: row => html-safe string }],
    //   corrections: [{ original, normalized }], notices: [string],
    //   confirmId, confirmLabel: count => string, onConfirm: 'window fonksiyon adı', onClose: 'window fonksiyon adı'
    // }
    function renderPreview(options) {
        closePreview();
        const rows = options.rows || [];
        const ready = rows.filter(r => r.status === 'ready').length;
        const warnings = rows.filter(r => r.status === 'warning').length;
        const errors = rows.filter(r => r.status === 'error').length;
        const importable = ready + warnings;
        const newVehicles = new Set(rows.filter(r => r.willCreateVehicle).map(r => r.plate)).size;
        const corrections = options.corrections || [];
        const notices = options.notices || [];
        const onClose = options.onClose || 'PuantajImportShared.closePreview';

        const statusClass = s => s === 'error' ? 'text-rose-300' : s === 'warning' ? 'text-amber-300' : 'text-emerald-300';
        const statusIcon = s => s === 'error' ? '✗' : s === 'warning' ? '⚠' : '✓';

        const overlay = document.createElement('div');
        overlay.id = MODAL_ID;
        overlay.className = 'fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
        overlay.innerHTML = `
        <div class="ios-modal-sheet w-full max-w-6xl max-h-[92vh] overflow-hidden rounded-3xl border border-teal-500/30 bg-[#111827] shadow-2xl flex flex-col">
            <div class="ios-modal-header px-6 py-5 border-b border-white/10 flex items-start justify-between gap-4">
                <div>
                    <p class="text-[10px] uppercase tracking-[0.2em] font-black text-teal-300">${esc(options.eyebrow || 'Puantaj Aktarımı')}</p>
                    <h3 class="text-xl font-black text-white mt-1">${esc(options.title || '')}</h3>
                    ${options.subtitle ? `<p class="text-xs text-gray-400 mt-1">${esc(options.subtitle)}</p>` : ''}
                </div>
                <button type="button" onclick="window.${onClose}()" class="text-gray-400 hover:text-white text-2xl leading-none" aria-label="Kapat">×</button>
            </div>

            <div class="px-6 py-4 grid grid-cols-2 md:grid-cols-4 gap-3 border-b border-white/10">
                <div class="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3"><p class="text-[10px] text-emerald-300 font-bold uppercase">Hazır</p><p class="text-xl text-white font-black">${ready}</p></div>
                <div class="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3"><p class="text-[10px] text-amber-300 font-bold uppercase">Uyarı</p><p class="text-xl text-white font-black">${warnings}</p></div>
                <div class="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3"><p class="text-[10px] text-rose-300 font-bold uppercase">Hata (aktarılmaz)</p><p class="text-xl text-white font-black">${errors}</p></div>
                <div class="rounded-xl bg-blue-500/10 border border-blue-500/20 p-3"><p class="text-[10px] text-blue-300 font-bold uppercase">Aktarılacak</p><p class="text-xl text-white font-black">${importable}</p></div>
            </div>

            ${newVehicles ? `<div class="mx-6 mt-4 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-xs text-yellow-100">
                <strong>${newVehicles} yeni plaka</strong> sistemde yok. Aktarınca araç olarak açılacak ve <strong>Atama Bekliyor</strong> listesine düşecek.
            </div>` : ''}

            ${corrections.length ? `<div class="mx-6 mt-4 rounded-xl border border-teal-500/30 bg-teal-500/10 px-4 py-3">
                <p class="text-[10px] font-black uppercase tracking-widest text-teal-300 mb-2">Düzeltilen plakalar (${corrections.length})</p>
                <div class="flex flex-wrap gap-2">
                    ${corrections.map(c => `<span class="text-[10px] font-bold text-teal-100 bg-teal-900/40 border border-teal-500/20 rounded-lg px-2 py-1">
                        <span class="line-through text-red-300">${esc(c.original)}</span> → <span class="text-emerald-300">${esc(c.normalized)}</span>
                    </span>`).join('')}
                </div>
            </div>` : ''}

            ${notices.length ? `<div class="mx-6 mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">${notices.map(esc).join('<br>')}</div>` : ''}

            <div class="ios-modal-body overflow-auto p-6 flex-1">
                <table class="w-full text-left text-xs">
                    <thead class="sticky top-0 bg-[#111827] text-gray-400 uppercase tracking-wider">
                        <tr class="border-b border-white/10">
                            ${options.columns.map(c => `<th class="py-3 pr-2 ${c.align === 'center' ? 'text-center' : ''}">${esc(c.label)}</th>`).join('')}
                            <th class="py-3">Durum</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-white/5">
                        ${rows.map(r => `<tr>
                            ${options.columns.map(c => `<td class="py-2 pr-2 ${c.align === 'center' ? 'text-center' : ''} ${c.className || 'text-gray-300'}">${c.value(r)}</td>`).join('')}
                            <td class="py-2 ${statusClass(r.status)}">${(r.messages && r.messages.length)
                                ? r.messages.map(m => `${statusIcon(r.status)} ${esc(m)}`).join('<br>')
                                : '✓ Hazır'}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>

            <div class="ios-modal-footer px-6 py-5 border-t border-white/10 flex justify-end gap-3">
                <button type="button" onclick="window.${onClose}()" class="px-5 py-3 rounded-xl border border-white/10 text-sm font-bold text-gray-300 hover:text-white">Vazgeç</button>
                <button type="button" id="${esc(options.confirmId)}" ${importable ? '' : 'disabled'}
                    data-original-text="${esc(options.confirmLabel(importable))}"
                    onclick="window.${options.onConfirm}()"
                    class="px-5 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-sm font-black text-white">
                    ${importable ? esc(options.confirmLabel(importable)) : 'Aktarılacak kayıt yok'}
                </button>
            </div>
        </div>`;
        document.body.appendChild(overlay);
        return overlay;
    }

    // Önizlemede gösterilecek sayı hücresi
    function countCell(value) {
        const n = Number(value) || 0;
        return n ? `<span class="font-black text-white">${n}</span>` : '<span class="text-gray-600">–</span>';
    }

    window.PuantajImportShared = {
        MODAL_ID,
        esc,
        vehicleCheck,
        ensureVehicle,
        renderPreview,
        closePreview,
        countCell,
    };
}());
