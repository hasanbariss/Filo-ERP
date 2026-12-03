// ============================================================
// Şoför Kartı — bir şoförle ilgili her şey tek pencerede:
//  - İşe başlama / sigorta başlangıç tarihi, sigorta türü, maaş
//  - Araç atama ve atamayı kaldırma
//  - Kişiye özel avans, kesinti, prim kayıtları (ekle / sil)
//  - Maaş bordrosu geçmişi
//  - İşten çıkar (ayrılış tarihi; geçmiş kayıtlar korunur) / işe geri al
// Var olan tablolar kullanılır: soforler, araclar, sofor_finans, sofor_maas_bordro.
// ============================================================
(function () {
    'use strict';

    const OVERLAY_ID = 'sofor-detay-overlay';
    const FINANCE_TYPES = [
        { value: 'AVANS', label: 'Avans (−)' },
        { value: 'KESİNTİ (Ceza/Hasar)', label: 'Kesinti (Ceza/Hasar) (−)' },
        { value: 'PRİM/HARCIRAH', label: 'Prim / Harcırah (+)' },
        { value: 'MAAŞ', label: 'Maaş ödemesi (+)' }
    ];
    const OPTIONAL_COLUMNS = ['sigorta_baslangic_tarihi', 'ayrilis_tarihi'];
    const MIGRATION_HINT = 'Veritabanı güncellemesi bekleniyor: Supabase SQL ekranında "driver_card_dates" komutunu çalıştırın.';

    const state = { id: null, sofor: null, vehicles: [], finans: [], bordro: [], busy: false };

    function esc(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }
    const money = value => '₺' + Number(value || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const today = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const trDate = value => {
        if (!value) return '—';
        const [y, m, d] = String(value).slice(0, 10).split('-');
        return d && m && y ? `${d}.${m}.${y}` : String(value);
    };

    function notify(message, type = 'info') {
        if (window.Toast && typeof window.Toast[type] === 'function') window.Toast[type](message);
        else if (type === 'error') alert(message);
    }

    function isMissingColumnError(error) {
        const text = `${error?.code || ''} ${error?.message || ''} ${error?.details || ''}`;
        return error?.code === 'PGRST204' || error?.code === '42703' || OPTIONAL_COLUMNS.some(col => text.includes(col));
    }

    function refreshOthers() {
        if (typeof window.clearViewDataCache === 'function') {
            window.clearViewDataCache('filo:');
            window.clearViewDataCache('module:filo');
        }
        ['fetchSoforler', 'fetchAraclar', 'fetchSoforFinans', 'fetchSoforMaaslar'].forEach(name => {
            if (typeof window[name] === 'function') {
                try { window[name](); } catch (_) { /* diğer ekranın hatası kartı etkilemesin */ }
            }
        });
    }

    // ── Veri ────────────────────────────────────────────────────────────
    async function loadData(id) {
        const sb = window.supabaseClient;
        const [soforRes, aracRes, finansRes, bordroRes] = await Promise.all([
            sb.from('soforler').select('*').eq('id', id).single(),
            sb.from('araclar').select('id, plaka, marka_model, mulkiyet_durumu, sofor_id').order('plaka', { ascending: true }),
            sb.from('sofor_finans').select('*').eq('sofor_id', id).order('tarih', { ascending: false }),
            Promise.resolve(sb.from('sofor_maas_bordro').select('*').eq('sofor_id', id)).catch(() => ({ data: [] }))
        ]);
        if (soforRes.error || !soforRes.data) throw soforRes.error || new Error('Şoför bulunamadı.');
        state.sofor = soforRes.data;
        state.vehicles = aracRes.data || [];
        state.finans = finansRes.data || [];
        state.bordro = (bordroRes && !bordroRes.error && bordroRes.data) ? bordroRes.data.slice().sort((a, b) => String(b.donem || '').localeCompare(String(a.donem || ''))) : [];
    }

    // ── Görünüm ─────────────────────────────────────────────────────────
    const inputClass = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500';
    const labelClass = 'block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5';
    const sectionClass = 'rounded-2xl border border-white/10 bg-white/[0.03] p-4';
    const sectionTitle = (icon, text, extra = '') => `<div class="flex items-center justify-between gap-3 mb-3"><h4 class="text-sm font-black text-white flex items-center gap-2"><i data-lucide="${icon}" class="w-4 h-4"></i>${text}</h4>${extra}</div>`;

    function shell(inner) {
        document.getElementById(OVERLAY_ID)?.remove();
        const overlay = document.createElement('div');
        overlay.id = OVERLAY_ID;
        overlay.className = 'fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
        overlay.innerHTML = `<div class="ios-modal-sheet sofor-kart w-full max-w-3xl max-h-[92vh] overflow-hidden rounded-3xl border border-white/10 bg-[#111827] shadow-2xl flex flex-col">${inner}</div>`;
        overlay.addEventListener('click', event => {
            if (event.target === overlay || event.target.closest('[data-kart-close]')) close();
        });
        document.body.appendChild(overlay);
        return overlay;
    }

    function close() {
        document.getElementById(OVERLAY_ID)?.remove();
    }

    function render() {
        const s = state.sofor;
        const left = Boolean(s.ayrilis_tarihi);
        const company = s.sirket && window.CompanyBranding?.companyDisplayName ? window.CompanyBranding.companyDisplayName(s.sirket) : (s.sirket || 'Birim belirtilmemiş');
        const assigned = state.vehicles.filter(v => v.sofor_id === s.id);
        const others = state.vehicles.filter(v => v.sofor_id !== s.id);
        const driverName = id => {
            if (!id) return '';
            return id === s.id ? s.ad_soyad : 'başka şoförde';
        };

        // Bu ay ve toplam özet
        const month = today().slice(0, 7);
        const sumBy = (rows, predicate) => rows.filter(predicate).reduce((t, r) => t + (parseFloat(r.tutar) || 0), 0);
        const isDeduction = r => r.islem_turu === 'AVANS' || r.islem_turu === 'KESİNTİ (Ceza/Hasar)';
        const monthRows = state.finans.filter(r => String(r.tarih || '').startsWith(month));
        const monthAvans = Math.abs(sumBy(monthRows, r => r.islem_turu === 'AVANS'));
        const monthKesinti = Math.abs(sumBy(monthRows, r => r.islem_turu === 'KESİNTİ (Ceza/Hasar)'));
        const totalDeduction = Math.abs(sumBy(state.finans, isDeduction));

        const statusBadge = left
            ? `<span class="px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-gray-500/15 text-gray-300 border border-gray-500/30">Ayrıldı · ${esc(trDate(s.ayrilis_tarihi))}</span>`
            : '<span class="px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Aktif</span>';

        const phone = String(s.telefon || '').replace(/\D/g, '');
        const waPhone = phone ? (phone.startsWith('90') ? phone : `90${phone.replace(/^0/, '')}`) : '';

        const overlay = shell(`
            <div class="ios-modal-header px-6 py-5 border-b border-white/10 flex items-start justify-between gap-4">
                <div class="flex items-center gap-3 min-w-0">
                    <span class="w-11 h-11 shrink-0 rounded-2xl bg-indigo-500/20 text-indigo-200 flex items-center justify-center text-lg font-black">${esc((s.ad_soyad || '?').charAt(0).toUpperCase())}</span>
                    <div class="min-w-0">
                        <p class="text-[10px] uppercase tracking-[0.2em] font-black text-indigo-300">Şoför Kartı</p>
                        <h3 class="text-xl font-black text-white truncate">${esc(s.ad_soyad || 'İsimsiz personel')}</h3>
                        <p class="text-xs text-gray-400 mt-0.5">${esc(company)}${s.telefon ? ' · ' + esc(s.telefon) : ''}${s.tc_no ? ' · TC ' + esc(s.tc_no) : ''}</p>
                    </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">${statusBadge}<button type="button" data-kart-close class="text-gray-400 hover:text-white text-2xl leading-none ml-2" aria-label="Kapat">×</button></div>
            </div>

            <div class="ios-modal-body overflow-auto p-5 flex-1 space-y-4">
                <section class="${sectionClass}">
                    ${sectionTitle('briefcase', 'Görev, sigorta ve maaş')}
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div><label class="${labelClass}" for="kart-ise-baslama">İşe başlama tarihi</label><input type="date" id="kart-ise-baslama" class="${inputClass}" value="${esc(s.ise_baslama_tarihi || '')}"></div>
                        <div><label class="${labelClass}" for="kart-sigorta-baslangic">Sigorta başlangıç tarihi</label><input type="date" id="kart-sigorta-baslangic" class="${inputClass}" value="${esc(s.sigorta_baslangic_tarihi || '')}"></div>
                        <div><label class="${labelClass}" for="kart-sigorta">Sigorta türü</label><select id="kart-sigorta" class="${inputClass}">
                            ${['SGK', 'Bağkur', 'Yok'].map(v => `<option value="${v}" ${(s.sigorta_durumu || 'SGK') === v ? 'selected' : ''}>${v}</option>`).join('')}
                        </select></div>
                        <div><label class="${labelClass}" for="kart-aylik-maas">Aylık maaş (₺)</label><input type="number" step="0.01" min="0" id="kart-aylik-maas" class="${inputClass}" value="${esc(s.aylik_maas || '')}" placeholder="0"></div>
                        <div><label class="${labelClass}" for="kart-gunluk-ucret">Günlük ücret (₺)</label><input type="number" step="0.01" min="0" id="kart-gunluk-ucret" class="${inputClass}" value="${esc(s.gunluk_ucret || '')}" placeholder="0"></div>
                        <div class="flex items-end"><button type="button" data-kart-action="save-info" class="btn-primary w-full justify-center">Kaydet</button></div>
                    </div>
                </section>

                <section class="${sectionClass}">
                    ${sectionTitle('truck', 'Araç')}
                    <div class="flex flex-wrap gap-2 mb-3">
                        ${assigned.length ? assigned.map(v => `<span class="inline-flex items-center gap-2 pl-3 pr-1 py-1 rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-white">${esc(v.plaka)}${v.marka_model ? `<span class="text-[11px] font-medium text-gray-400">${esc(v.marka_model)}</span>` : ''}<button type="button" data-kart-action="unassign" data-arac="${esc(v.id)}" class="px-2 py-1 rounded-lg text-[11px] font-bold text-rose-300 hover:bg-rose-500/15" title="${esc(v.plaka)} atamasını kaldır">Kaldır</button></span>`).join('') : '<span class="text-sm text-gray-400">Atanmış araç yok.</span>'}
                    </div>
                    ${left ? '<p class="text-xs text-gray-400">İşten ayrılan şoföre araç atanamaz. Önce işe geri alın.</p>' : `
                    <div class="flex flex-col sm:flex-row gap-2">
                        <select id="kart-arac-sec" class="${inputClass}">
                            <option value="">Araç seçin…</option>
                            ${others.map(v => `<option value="${esc(v.id)}">${esc(v.plaka)}${v.mulkiyet_durumu ? ' · ' + esc(v.mulkiyet_durumu) : ''}${v.sofor_id ? ' · ' + esc(driverName(v.sofor_id)) : ''}</option>`).join('')}
                        </select>
                        <button type="button" data-kart-action="assign" class="btn-secondary shrink-0 justify-center">Araca ata</button>
                    </div>`}
                </section>

                <section class="${sectionClass}">
                    ${sectionTitle('wallet', 'Avans, kesinti ve primler', `<span class="text-[11px] text-gray-400">Bu ay avans <strong class="text-white">${money(monthAvans)}</strong> · kesinti <strong class="text-white">${money(monthKesinti)}</strong></span>`)}
                    <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 mb-3">
                        <select id="kart-finans-tur" class="${inputClass} sm:col-span-3" aria-label="İşlem türü">${FINANCE_TYPES.map(t => `<option value="${esc(t.value)}">${esc(t.label)}</option>`).join('')}</select>
                        <input type="date" id="kart-finans-tarih" class="${inputClass} sm:col-span-3" value="${today()}" aria-label="Tarih">
                        <input type="number" step="0.01" min="0" id="kart-finans-tutar" class="${inputClass} sm:col-span-2" placeholder="Tutar ₺" aria-label="Tutar">
                        <input type="text" id="kart-finans-aciklama" class="${inputClass} sm:col-span-3" placeholder="Açıklama (isteğe bağlı)" aria-label="Açıklama">
                        <button type="button" data-kart-action="add-finans" class="btn-primary sm:col-span-1 justify-center">Ekle</button>
                    </div>
                    ${state.finans.length ? `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
                        <thead class="text-gray-400 uppercase tracking-wider"><tr class="border-b border-white/10"><th class="py-2 pr-2">Tarih</th><th class="py-2 pr-2">Tür</th><th class="py-2 pr-2">Açıklama</th><th class="py-2 pr-2 text-right">Tutar</th><th class="py-2"></th></tr></thead>
                        <tbody class="divide-y divide-white/5">${state.finans.map(r => {
                            const amount = parseFloat(r.tutar) || 0;
                            return `<tr><td class="py-2 pr-2 text-gray-300 whitespace-nowrap">${esc(trDate(r.tarih))}</td><td class="py-2 pr-2 text-gray-200 font-bold whitespace-nowrap">${esc(r.islem_turu || '—')}</td><td class="py-2 pr-2 text-gray-400">${esc(r.aciklama || '')}</td><td class="py-2 pr-2 text-right font-black whitespace-nowrap ${amount < 0 ? 'text-rose-300' : 'text-emerald-300'}">${amount < 0 ? '−' : '+'}${money(Math.abs(amount))}</td><td class="py-2 text-right"><button type="button" data-kart-action="delete-finans" data-finans="${esc(r.id)}" class="px-2 py-1 rounded-lg text-[11px] font-bold text-rose-300 hover:bg-rose-500/15" aria-label="Kaydı sil">Sil</button></td></tr>`;
                        }).join('')}</tbody>
                    </table></div>
                    <p class="text-[11px] text-gray-400 mt-2">Toplam avans + kesinti: <strong class="text-white">${money(totalDeduction)}</strong></p>` : '<p class="text-sm text-gray-400">Bu şoför için avans/kesinti kaydı yok.</p>'}
                </section>

                <section class="${sectionClass}">
                    ${sectionTitle('receipt', 'Maaş bordrosu geçmişi')}
                    ${state.bordro.length ? `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
                        <thead class="text-gray-400 uppercase tracking-wider"><tr class="border-b border-white/10"><th class="py-2 pr-2">Dönem</th><th class="py-2 pr-2 text-right">Net maaş</th><th class="py-2 pr-2 text-right">Avans</th><th class="py-2 pr-2 text-right">Ceza</th></tr></thead>
                        <tbody class="divide-y divide-white/5">${state.bordro.map(b => `<tr><td class="py-2 pr-2 text-gray-200 font-bold">${esc(b.donem || '—')}</td><td class="py-2 pr-2 text-right text-white font-black">${money(b.net_maas)}</td><td class="py-2 pr-2 text-right text-gray-300">${money(Math.abs(parseFloat(b.avans) || 0))}</td><td class="py-2 pr-2 text-right text-gray-300">${money(b.ceza)}</td></tr>`).join('')}</tbody>
                    </table></div>` : '<p class="text-sm text-gray-400">Kayıtlı bordro yok. Aylık bordro Personel › Maaş Bordrosu ekranından hazırlanır.</p>'}
                </section>

                <section class="${sectionClass}">
                    ${sectionTitle(left ? 'user-check' : 'user-minus', left ? 'İşe geri al' : 'İşten çıkar')}
                    ${left
                        ? `<div class="flex flex-col sm:flex-row sm:items-center gap-3"><p class="text-xs text-gray-400 flex-1">${esc(trDate(s.ayrilis_tarihi))} tarihinde ayrıldı. Geçmiş avans ve maaş kayıtları korunuyor.</p><button type="button" data-kart-action="rehire" class="btn-primary justify-center">İşe geri al</button></div>`
                        : `<div class="flex flex-col sm:flex-row sm:items-end gap-3"><div class="sm:w-56"><label class="${labelClass}" for="kart-ayrilis">Ayrılış tarihi</label><input type="date" id="kart-ayrilis" class="${inputClass}" value="${today()}"></div><p class="text-xs text-gray-400 flex-1">Araç ataması kaldırılır; avans, kesinti ve maaş geçmişi silinmez.</p><button type="button" data-kart-action="leave" class="btn-danger justify-center">İşten çıkar</button></div>`}
                </section>
                <p id="kart-status" role="status" class="text-xs text-amber-200"></p>
            </div>

            <div class="ios-modal-footer px-6 py-4 border-t border-white/10 flex flex-wrap justify-end gap-2">
                ${waPhone ? `<a href="https://wa.me/${esc(waPhone)}" target="_blank" rel="noopener" class="btn-secondary">WhatsApp</a>` : ''}
                <button type="button" data-kart-action="edit" class="btn-secondary">Tüm bilgileri düzenle</button>
                <button type="button" data-kart-close class="btn-primary">Kapat</button>
            </div>`);

        overlay.querySelectorAll('[data-kart-action]').forEach(button => {
            button.addEventListener('click', () => handleAction(button.dataset.kartAction, button));
        });
        if (window.lucide) window.lucide.createIcons();
    }

    function setStatus(message) {
        const el = document.getElementById('kart-status');
        if (el) el.textContent = message || '';
    }

    // ── İşlemler ────────────────────────────────────────────────────────
    async function updateDriver(patch) {
        const sb = window.supabaseClient;
        let { error } = await sb.from('soforler').update(patch).eq('id', state.id);
        if (error && isMissingColumnError(error)) {
            const fallback = { ...patch };
            OPTIONAL_COLUMNS.forEach(col => delete fallback[col]);
            const skipped = Object.keys(patch).filter(key => !(key in fallback));
            if (!Object.keys(fallback).length) throw new Error(MIGRATION_HINT);
            ({ error } = await sb.from('soforler').update(fallback).eq('id', state.id));
            if (error) throw error;
            return { skipped };
        }
        if (error) throw error;
        return { skipped: [] };
    }

    async function handleAction(action, button) {
        if (state.busy) return;
        const sb = window.supabaseClient;
        const s = state.sofor;
        let keepStatus = '';
        try {
            if (action === 'edit') {
                close();
                if (typeof window.openModal === 'function') window.openModal('Şoför Güncelle', s.id);
                return;
            }
            state.busy = true;
            if (button) button.disabled = true;

            if (action === 'save-info') {
                const aylik = parseFloat(document.getElementById('kart-aylik-maas').value);
                const gunluk = parseFloat(document.getElementById('kart-gunluk-ucret').value);
                if ((Number.isFinite(aylik) && aylik < 0) || (Number.isFinite(gunluk) && gunluk < 0)) throw new Error('Maaş ve ücret negatif olamaz.');
                const result = await updateDriver({
                    ise_baslama_tarihi: document.getElementById('kart-ise-baslama').value || null,
                    sigorta_baslangic_tarihi: document.getElementById('kart-sigorta-baslangic').value || null,
                    sigorta_durumu: document.getElementById('kart-sigorta').value,
                    aylik_maas: Number.isFinite(aylik) ? aylik : 0,
                    gunluk_ucret: Number.isFinite(gunluk) ? gunluk : 0
                });
                if (result.skipped.length) keepStatus = `Diğer bilgiler kaydedildi. Sigorta başlangıç tarihi kaydedilemedi — ${MIGRATION_HINT}`;
                notify('Şoför bilgileri kaydedildi.', 'success');
            } else if (action === 'assign') {
                const aracId = document.getElementById('kart-arac-sec').value;
                if (!aracId) throw new Error('Önce bir araç seçin.');
                const vehicle = state.vehicles.find(v => String(v.id) === String(aracId));
                if (vehicle?.sofor_id && vehicle.sofor_id !== s.id && !confirm(`${vehicle.plaka} şu an başka bir şoföre atanmış. Bu şoföre geçirilsin mi?`)) return;
                const { error } = await sb.from('araclar').update({ sofor_id: s.id }).eq('id', aracId);
                if (error) throw error;
                notify(`${vehicle?.plaka || 'Araç'} atandı.`, 'success');
            } else if (action === 'unassign') {
                const aracId = button.dataset.arac;
                const { error } = await sb.from('araclar').update({ sofor_id: null }).eq('id', aracId).eq('sofor_id', s.id);
                if (error) throw error;
                notify('Araç ataması kaldırıldı.', 'success');
            } else if (action === 'add-finans') {
                const islem_turu = document.getElementById('kart-finans-tur').value;
                const tarih = document.getElementById('kart-finans-tarih').value;
                let tutar = parseFloat(document.getElementById('kart-finans-tutar').value);
                const aciklama = document.getElementById('kart-finans-aciklama').value.trim();
                if (!tarih || !Number.isFinite(tutar) || tutar === 0) throw new Error('Geçerli tarih ve sıfırdan farklı tutar girin.');
                // Mevcut kural: avans ve kesinti eksi, maaş ve prim artı tutulur.
                if (islem_turu === 'AVANS' || islem_turu === 'KESİNTİ (Ceza/Hasar)') tutar = -Math.abs(tutar);
                else tutar = Math.abs(tutar);
                const { error } = await sb.from('sofor_finans').insert([{ sofor_id: s.id, islem_turu, tutar, aciklama, tarih }]);
                if (error) throw error;
                notify('Kayıt eklendi.', 'success');
            } else if (action === 'delete-finans') {
                const row = state.finans.find(r => String(r.id) === String(button.dataset.finans));
                if (!confirm(`${row ? `${trDate(row.tarih)} · ${row.islem_turu} · ${money(Math.abs(parseFloat(row.tutar) || 0))}` : 'Bu kayıt'} silinsin mi?`)) return;
                const { error } = await sb.from('sofor_finans').delete().eq('id', button.dataset.finans).eq('sofor_id', s.id);
                if (error) throw error;
                notify('Kayıt silindi.', 'success');
            } else if (action === 'leave') {
                const tarih = document.getElementById('kart-ayrilis').value;
                if (!tarih) throw new Error('Ayrılış tarihini girin.');
                if (!confirm(`${s.ad_soyad} ${trDate(tarih)} tarihiyle işten çıkarılsın mı? Araç ataması kaldırılır, geçmiş kayıtlar korunur.`)) return;
                const result = await updateDriver({ ayrilis_tarihi: tarih });
                if (result.skipped.length) throw new Error(MIGRATION_HINT);
                const { error } = await sb.from('araclar').update({ sofor_id: null }).eq('sofor_id', s.id);
                if (error) throw error;
                notify(`${s.ad_soyad} işten çıkarıldı.`, 'success');
            } else if (action === 'rehire') {
                const result = await updateDriver({ ayrilis_tarihi: null });
                if (result.skipped.length) throw new Error(MIGRATION_HINT);
                notify(`${s.ad_soyad} işe geri alındı.`, 'success');
            } else {
                return;
            }

            await loadData(state.id);
            render();
            if (keepStatus) setStatus(keepStatus);
            refreshOthers();
        } catch (error) {
            setStatus(error.message || String(error));
            notify(error.message || 'İşlem tamamlanamadı.', 'error');
        } finally {
            state.busy = false;
            if (button && document.body.contains(button)) button.disabled = false;
        }
    }

    // ── Açma ────────────────────────────────────────────────────────────
    async function open(soforId, ev) {
        // Kart içindeki butonlara tıklamada (Düzenle, Sil...) kartı açma
        if (ev && ev.target && (ev.target.closest?.('button') || ev.target.closest?.('a'))) return;
        if (!soforId || !window.supabaseClient) return;
        state.id = soforId;
        shell('<div class="p-10 text-center text-gray-400 text-sm">Şoför kartı yükleniyor…</div>');
        try {
            await loadData(soforId);
            render();
        } catch (error) {
            shell(`<div class="p-8 text-center"><p class="text-rose-300 text-sm mb-4">Şoför kartı açılamadı: ${esc(error.message || error)}</p><button type="button" data-kart-close class="btn-secondary">Kapat</button></div>`);
        }
    }

    window.openSoforKart = open;
    // Personel ve filo ekranlarındaki "Detay" artık şoför kartını açar.
    window.openSoforDetay = open;
    window.SoforKart = { open, close, isMissingColumnError };
}());
