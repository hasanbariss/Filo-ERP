// ============================================================
// Araç Atama — tek yer
//  - "Atama bekleyen" = Özmal ya da Taşeron olarak işaretlenmemiş her araç
//    (Excel'den yeni gelenler, mülkiyeti boş kalanlar, Kiralık vb.)
//  - Liste: Özmal Filo ve Taşeronlar sayfalarındaki sarı banttan açılır
//  - Form: Özmal / Taşeron seçimi + araç ve sahip bilgileri tek pencerede
// Yalnızca mevcut araclar sütunları kullanılır; veritabanı yapısı değişmez.
// ============================================================
(function () {
    'use strict';

    const LIST_ID = 'arac-atama-liste-modal';
    const FORM_ID = 'arac-atama-form-modal';
    const ASSIGNED = ['ÖZMAL', 'TAŞERON'];
    const COMPANIES = ['IDEOL', 'DİKKAN', 'M.K.'];

    function esc(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }

    function notify(message, type) {
        if (window.Toast && typeof window.Toast.show === 'function') window.Toast.show(message, type || 'info');
        else alert(message);
    }

    function isPending(arac) {
        return !ASSIGNED.includes(String(arac?.mulkiyet_durumu || '').trim().toLocaleUpperCase('tr-TR'));
    }

    function statusLabel(arac) {
        const m = String(arac?.mulkiyet_durumu || '').trim();
        if (!m) return 'Sahiplik boş';
        if (m === 'ATAMA_BEKLIYOR') return "Excel'den yeni geldi";
        return m;
    }

    function companyName(code) {
        try {
            if (window.CompanyBranding?.companyDisplayName) return window.CompanyBranding.companyDisplayName(code);
        } catch (_) { /* yoksa kodu göster */ }
        return code;
    }

    async function fetchPending() {
        const { data, error } = await window.supabaseClient
            .from('araclar')
            .select('id, plaka, mulkiyet_durumu, marka_model, firma_adi')
            .order('plaka', { ascending: true });
        if (error) throw error;
        return (data || []).filter(isPending);
    }

    function modalShell(id, eyebrow, title, subtitle, body, footer) {
        document.getElementById(id)?.remove();
        const overlay = document.createElement('div');
        overlay.id = id;
        overlay.className = 'fixed inset-0 z-[10000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
        overlay.innerHTML = `
        <div class="ios-modal-sheet w-full max-w-2xl max-h-[92vh] overflow-hidden rounded-3xl border border-amber-500/30 bg-[#111827] shadow-2xl flex flex-col">
            <div class="ios-modal-header px-6 py-5 border-b border-white/10 flex items-start justify-between gap-4">
                <div>
                    <p class="text-[10px] uppercase tracking-[0.2em] font-black text-amber-300">${esc(eyebrow)}</p>
                    <h3 class="text-xl font-black text-white mt-1">${esc(title)}</h3>
                    ${subtitle ? `<p class="text-xs text-gray-400 mt-1">${esc(subtitle)}</p>` : ''}
                </div>
                <button type="button" data-close class="text-gray-400 hover:text-white text-2xl leading-none" aria-label="Kapat">×</button>
            </div>
            <div class="ios-modal-body overflow-auto p-6 flex-1">${body}</div>
            ${footer ? `<div class="ios-modal-footer px-6 py-5 border-t border-white/10 flex justify-end gap-3">${footer}</div>` : ''}
        </div>`;
        overlay.addEventListener('click', event => {
            if (event.target === overlay || event.target.closest('[data-close]')) overlay.remove();
        });
        document.body.appendChild(overlay);
        return overlay;
    }

    // ── Liste ────────────────────────────────────────────────────────────
    async function openList() {
        const overlay = modalShell(LIST_ID, 'Araç Atama', 'Atama Bekleyen Araçlar',
            'Özmal ya da Taşeron olarak işaretlenmemiş araçlar. "Bilgileri Gir" ile sahipliği ve araç bilgilerini tamamlayın, yanlış açılmış aracı "Sil" ile kaldırın.',
            '<div class="py-10 text-center text-gray-400 text-sm">Yükleniyor...</div>');
        try {
            const list = await fetchPending();
            // Silme, sistemdeki güvenli araç silme akışıyla yapılır (bağlı kayıtları gösterir, onay ister).
            const canDelete = typeof window.reviewVehicleDeletion === 'function';
            const body = overlay.querySelector('.ios-modal-body');
            body.innerHTML = list.length ? `<div class="space-y-2">${list.map(a => `
                <div class="flex items-center justify-between gap-3 p-4 rounded-2xl border border-amber-500/20 bg-amber-500/5">
                    <div>
                        <div class="text-base font-black text-white">${esc(a.plaka)}</div>
                        <div class="text-[11px] text-gray-400 mt-0.5">${esc(statusLabel(a))}${a.marka_model ? ' · ' + esc(a.marka_model) : ''}${a.firma_adi ? ' · ' + esc(a.firma_adi) : ''}</div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" data-arac-id="${esc(a.id)}" class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black">Bilgileri Gir</button>
                        ${canDelete ? `<button type="button" data-arac-sil="${esc(a.id)}" title="${esc(a.plaka)} aracını sil" aria-label="${esc(a.plaka)} aracını sil" class="px-4 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-black">Sil</button>` : ''}
                    </div>
                </div>`).join('')}</div>`
                : '<div class="py-10 text-center text-emerald-300 text-sm font-bold">✓ Atama bekleyen araç yok.</div>';
            body.querySelectorAll('[data-arac-id]').forEach(btn => {
                btn.addEventListener('click', () => openForm(btn.dataset.aracId));
            });
            body.querySelectorAll('[data-arac-sil]').forEach(btn => {
                btn.addEventListener('click', () => window.reviewVehicleDeletion(btn.dataset.aracSil, '__aracAtamaAfterDelete'));
            });
        } catch (error) {
            overlay.querySelector('.ios-modal-body').innerHTML = `<div class="py-10 text-center text-rose-300 text-sm">Liste alınamadı: ${esc(error.message || error)}</div>`;
        }
    }

    // ── Form ─────────────────────────────────────────────────────────────
    async function openForm(aracId) {
        const supabase = window.supabaseClient;
        let arac, soforler = [], cariler = [];
        try {
            const [aracRes, soforRes, cariRes] = await Promise.all([
                supabase.from('araclar').select('*').eq('id', aracId).single(),
                supabase.from('soforler').select('id, ad_soyad').order('ad_soyad', { ascending: true }),
                supabase.from('cariler').select('unvan').order('unvan', { ascending: true }),
            ]);
            if (aracRes.error) throw aracRes.error;
            arac = aracRes.data;
            soforler = soforRes.data || [];
            cariler = cariRes.data || [];
        } catch (error) {
            notify('Araç bilgileri alınamadı: ' + (error.message || error), 'error');
            return;
        }

        const current = String(arac.mulkiyet_durumu || '').toLocaleUpperCase('tr-TR');
        const initial = ASSIGNED.includes(current) ? current : '';
        const input = 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-amber-500';
        const label = 'block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5';
        const sirketOptions = ['Belirtilmemiş', ...COMPANIES].map(c =>
            `<option value="${esc(c)}" ${String(arac.sirket || 'Belirtilmemiş') === c ? 'selected' : ''}>${esc(c === 'Belirtilmemiş' ? c : companyName(c))}</option>`).join('');
        const sinifOptions = [['', 'Sınıflandırılmamış'], ['TAKSİ', 'Taksi'], ['16+1', '16+1 Minibüs'], ['27+1', '27+1 Midibüs'], ['46+1', '46+1 Otobüs'], ['DİĞER', 'Diğer']]
            .map(([v, t]) => `<option value="${v}" ${String(arac.arac_sinifi || '') === v ? 'selected' : ''}>${t}</option>`).join('');
        const belgeOptions = [['Yok', 'Yok'], ['D2', 'D2 Belgesi'], ['D4S', 'D4S Belgesi'], ['U-ETDS', 'U-ETDS Sistemi'], ['Diğer', 'Diğer']]
            .map(([v, t]) => `<option value="${v}" ${String(arac.belge_turu || 'Yok') === v ? 'selected' : ''}>${t}</option>`).join('');
        const soforOptions = `<option value="">Şoför yok</option>` + soforler.map(s =>
            `<option value="${esc(s.id)}" ${String(arac.sofor_id || '') === String(s.id) ? 'selected' : ''}>${esc(s.ad_soyad)}</option>`).join('');

        const body = `
            <div class="space-y-5">
                <div>
                    <span class="${label}">Sahiplik</span>
                    <div class="grid grid-cols-2 gap-3">
                        <button type="button" data-mulkiyet="ÖZMAL" class="atama-mulkiyet-btn rounded-2xl border px-4 py-4 text-left">
                            <div class="text-sm font-black text-white">Özmal</div>
                            <div class="text-[11px] text-gray-400 mt-1">Kendi aracımız · Özmal Filo'da görünür</div>
                        </button>
                        <button type="button" data-mulkiyet="TAŞERON" class="atama-mulkiyet-btn rounded-2xl border px-4 py-4 text-left">
                            <div class="text-sm font-black text-white">Taşeron</div>
                            <div class="text-[11px] text-gray-400 mt-1">Dışarıdan çalışan araç · Taşeronlar'da görünür</div>
                        </button>
                    </div>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div><label class="${label}" for="atama-marka">Marka / Model</label><input id="atama-marka" class="${input}" value="${esc(arac.marka_model || '')}" placeholder="Örn: Mercedes Sprinter"></div>
                    <div><label class="${label}" for="atama-sirket">Çalıştığı Şirket</label><select id="atama-sirket" class="${input}">${sirketOptions}</select></div>
                    <div><label class="${label}" for="atama-sinif">Araç Sınıfı</label><select id="atama-sinif" class="${input}">${sinifOptions}</select></div>
                    <div><label class="${label}" for="atama-belge">Belge Türü</label><select id="atama-belge" class="${input}">${belgeOptions}</select></div>
                </div>

                <div id="atama-taseron-alani" class="hidden rounded-2xl border border-blue-500/20 bg-blue-500/5 p-4 space-y-4">
                    <p class="text-[10px] font-black uppercase tracking-widest text-blue-300">Taşeron bilgileri</p>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div class="md:col-span-2"><label class="${label}" for="atama-firma">Araç Sahibi / Firma</label>
                            <input id="atama-firma" list="atama-cari-listesi" class="${input}" value="${esc(arac.firma_adi || '')}" placeholder="Sahibin adı ya da firma unvanı">
                            <datalist id="atama-cari-listesi">${cariler.map(c => `<option value="${esc(c.unvan)}">`).join('')}</datalist>
                        </div>
                        <div><label class="${label}" for="atama-kira">Anlaşılan Ücret (₺)</label><input id="atama-kira" type="number" step="0.01" min="0" class="${input}" value="${esc(arac.kira_bedeli ?? '')}"></div>
                        <div><label class="${label}" for="atama-sofor">Şoför</label><select id="atama-sofor" class="${input}">${soforOptions}</select></div>
                    </div>
                </div>
            </div>`;
        const footer = `
            <button type="button" data-close class="px-5 py-3 rounded-xl border border-white/10 text-sm font-bold text-gray-300 hover:text-white">Vazgeç</button>
            <button type="button" id="atama-kaydet" class="px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-sm font-black text-black">Kaydet</button>`;

        const overlay = modalShell(FORM_ID, 'Araç Bilgileri', arac.plaka,
            initial ? `Şu an: ${initial}` : 'Sahipliği seçin, araç ve sahip bilgilerini girin.', body, footer);

        let mulkiyet = initial;
        const paint = () => {
            overlay.querySelectorAll('.atama-mulkiyet-btn').forEach(btn => {
                const active = btn.dataset.mulkiyet === mulkiyet;
                btn.classList.toggle('border-amber-400', active);
                btn.classList.toggle('bg-amber-500/10', active);
                btn.classList.toggle('border-white/10', !active);
            });
            overlay.querySelector('#atama-taseron-alani').classList.toggle('hidden', mulkiyet !== 'TAŞERON');
        };
        overlay.querySelectorAll('.atama-mulkiyet-btn').forEach(btn => btn.addEventListener('click', () => { mulkiyet = btn.dataset.mulkiyet; paint(); }));
        paint();

        overlay.querySelector('#atama-kaydet').addEventListener('click', async event => {
            const btn = event.currentTarget;
            if (!mulkiyet) { notify('Önce Özmal ya da Taşeron seçin.', 'error'); return; }
            const val = id => overlay.querySelector('#' + id)?.value?.trim() ?? '';
            const payload = {
                mulkiyet_durumu: mulkiyet,
                marka_model: val('atama-marka') || null,
                sirket: val('atama-sirket') || 'Belirtilmemiş',
                arac_sinifi: val('atama-sinif') || null,
                belge_turu: val('atama-belge') || 'Yok',
            };
            if (mulkiyet === 'TAŞERON') {
                payload.firma_adi = val('atama-firma') || null;
                const kira = parseFloat(val('atama-kira'));
                payload.kira_bedeli = Number.isFinite(kira) ? kira : 0;
                payload.sofor_id = val('atama-sofor') || null;
            }
            btn.disabled = true;
            btn.textContent = 'Kaydediliyor...';
            try {
                let { error } = await supabase.from('araclar').update(payload).eq('id', arac.id);
                if (error && /arac_sinifi|column|schema cache/i.test(error.message || '')) {
                    const { arac_sinifi, ...fallback } = payload;
                    ({ error } = await supabase.from('araclar').update(fallback).eq('id', arac.id));
                }
                if (error) throw error;
                overlay.remove();
                notify(`${arac.plaka} ${mulkiyet === 'ÖZMAL' ? 'Özmal' : 'Taşeron'} olarak kaydedildi.`, 'success');
                afterSave();
            } catch (error) {
                notify('Kaydedilemedi: ' + (error.message || error), 'error');
                btn.disabled = false;
                btn.textContent = 'Kaydet';
            }
        });
    }

    function afterSave() {
        if (typeof window.fetchAraclar === 'function') window.fetchAraclar();
        if (typeof window.fetchTaseronlar === 'function') window.fetchTaseronlar();
        refreshBanners();
        if (document.getElementById(LIST_ID)) openList();
        if (document.getElementById('arac-audit-modal-overlay') && typeof window.openAracAuditModal === 'function') window.openAracAuditModal();
    }

    // ── Özmal Filo ve Taşeronlar sayfalarındaki sarı bant ───────────────
    async function refreshBanners() {
        const banners = document.querySelectorAll('[data-atama-banner]');
        if (!banners.length || !window.supabaseClient) return;
        try {
            const count = (await fetchPending()).length;
            banners.forEach(banner => {
                banner.classList.toggle('hidden', count === 0);
                const n = banner.querySelector('[data-atama-count]');
                if (n) n.textContent = count;
            });
        } catch (error) {
            console.warn('[AracAtama] bekleyen sayısı alınamadı', error);
        }
    }

    // Araç silindikten sonra listeleri, bantları ve atama listesini yenile
    window.__aracAtamaAfterDelete = afterSave;
    window.AracAtama = { isPending, openList, openForm, refreshBanners };
    window.openAtamaBekleyenler = openList;
    window.openAracAtamaForm = openForm;
    // Eski çağrılar (aktarımlar sonrası yenileme) bu isimle geliyor
    window.fetchAtamaBekleyenler = refreshBanners;

    document.addEventListener('DOMContentLoaded', () => setTimeout(refreshBanners, 1500));
    document.addEventListener('click', event => {
        const nav = event.target.closest('#main-nav-buttons [data-target="module-filo"], #main-nav-buttons [data-target="module-taseron"]');
        if (nav) setTimeout(refreshBanners, 300);
    });
}());
