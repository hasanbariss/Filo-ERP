// ============================================================
// Cari Hesap Kartı — bir cariyle ilgili her şey tek pencerede:
//  - Güncel bakiye (biz mi borçluyuz, cari mi borçlu)
//  - Alış faturası / Satış faturası: kalem kalem (ürün, adet, birim fiyat, KDV)
//  - Ödeme yaptık / Tahsilat aldık
//  - Her hareket için Düzenle ve Sil
// Var olan tablolar kullanılır: cariler, cari_faturalar, cari_odemeler.
// Bakiye kuralı her yerde aynı kalır: bakiye = faturalar − ödemeler.
//  - Alış faturası  : toplam_tutar artı  (borcumuz artar)
//  - Satış faturası : toplam_tutar eksi  (cari bize borçlanır)
//  - Ödeme yaptık   : tutar artı         (borcumuz azalır)
//  - Tahsilat aldık : tutar eksi         (cari borcunu kapatır)
// Kalemler cari_faturalar.kalemler (jsonb) sütununda tutulur. Sütun
// henüz eklenmediyse fatura yine kaydedilir, yalnızca kalem dökümü saklanmaz.
// ============================================================
(function () {
    'use strict';

    const OVERLAY_ID = 'cari-hesap-overlay';
    const PAYMENT_TYPES = ['Banka/Havale', 'Nakit', 'Çek/Senet', 'Kredi Kartı'];
    const KDV_RATES = [0, 1, 10, 20];
    const MIGRATION_HINT = 'Kalem dökümü kaydedilmedi: Supabase SQL ekranında "cari_fatura_kalemleri" komutunu çalıştırın. Fatura toplamı kaydedildi.';
    const KIND = {
        ALIS: { label: 'Alış faturası', short: 'Alış', table: 'cari_faturalar', sign: 1 },
        SATIS: { label: 'Satış faturası', short: 'Satış', table: 'cari_faturalar', sign: -1 },
        ODEME: { label: 'Ödeme yaptık', short: 'Ödeme', table: 'cari_odemeler', sign: 1 },
        TAHSILAT: { label: 'Tahsilat aldık', short: 'Tahsilat', table: 'cari_odemeler', sign: -1 }
    };

    const state = { id: null, cari: null, faturalar: [], odemeler: [], diger: [], editor: null, busy: false };

    function esc(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }
    const num = value => {
        const n = parseFloat(String(value ?? '').replace(',', '.'));
        return Number.isFinite(n) ? n : 0;
    };
    const round2 = value => Math.round((Number(value) || 0) * 100) / 100;
    const money = value => '₺' + Number(value || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const today = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const isoDate = value => String(value || '').slice(0, 10);
    const trDate = value => {
        if (!value) return '—';
        const [y, m, d] = isoDate(value).split('-');
        return d && m && y ? `${d}.${m}.${y}` : String(value);
    };

    function notify(message, type = 'info') {
        if (window.Toast && typeof window.Toast[type] === 'function') window.Toast[type](message);
        else if (type === 'error') alert(message);
    }

    function isMissingKalemlerColumn(error) {
        const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
        return (error?.code === 'PGRST204' || error?.code === '42703') && /kalemler/i.test(text)
            || /kalemler/i.test(text) && /column|schema cache|sütun/i.test(text);
    }

    function refreshOthers() {
        if (typeof window.clearViewDataCache === 'function') window.clearViewDataCache('cari:');
        ['fetchCariler', 'fetchRaporCari'].forEach(name => {
            if (typeof window[name] === 'function') {
                try { window[name](); } catch (_) { /* diğer ekranın hatası kartı etkilemesin */ }
            }
        });
        // Eski ekstre penceresi açıksa onu da tazele
        const detail = document.getElementById('cari-detail-modal');
        if (detail && !detail.classList.contains('hidden') && typeof window.fetchCariDetails === 'function' && window._lastCariId === state.id) {
            try { window.fetchCariDetails(state.id); } catch (_) { /* yok say */ }
        }
    }

    // ── Kalemler ────────────────────────────────────────────────────────
    function lineTotals(line) {
        const net = round2(num(line.miktar) * num(line.birim_fiyat));
        const kdv = round2(net * num(line.kdv_orani) / 100);
        return { net, kdv, toplam: round2(net + kdv) };
    }

    function sumLines(lines) {
        return lines.reduce((acc, line) => {
            const t = lineTotals(line);
            acc.net = round2(acc.net + t.net);
            acc.kdv = round2(acc.kdv + t.kdv);
            acc.toplam = round2(acc.toplam + t.toplam);
            return acc;
        }, { net: 0, kdv: 0, toplam: 0 });
    }

    function parseKalemler(raw) {
        let value = raw;
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (_) { value = null; }
        }
        if (!Array.isArray(value)) return null;
        const lines = value.map(item => ({
            aciklama: String(item?.aciklama ?? ''),
            miktar: num(item?.miktar ?? 1) || 1,
            birim_fiyat: Math.abs(num(item?.birim_fiyat)),
            kdv_orani: num(item?.kdv_orani)
        }));
        return lines.length ? lines : null;
    }

    const emptyLine = () => ({ aciklama: '', miktar: 1, birim_fiyat: '', kdv_orani: 20 });

    // ── Veri ────────────────────────────────────────────────────────────
    async function loadData(id) {
        const sb = window.supabaseClient;
        const safe = promise => Promise.resolve(promise).catch(error => ({ data: [], error }));
        const [cariRes, fatRes, odeRes, polRes, bakRes, kartRes] = await Promise.all([
            sb.from('cariler').select('*').eq('id', id).maybeSingle(),
            sb.from('cari_faturalar').select('*').eq('cari_id', id),
            sb.from('cari_odemeler').select('*').eq('cari_id', id),
            safe(sb.from('arac_policeler').select('id, baslangic_tarihi, toplam_tutar, police_turu, araclar(plaka)').eq('cari_id', id)),
            safe(sb.from('arac_bakimlari').select('id, islem_tarihi, toplam_tutar, islem_turu, aciklama, araclar(plaka)').eq('cari_id', id)),
            safe(sb.from('kredi_kartlari').select('id').eq('cari_id', id).maybeSingle())
        ]);
        if (cariRes.error) throw cariRes.error;
        if (!cariRes.data) throw new Error('Cari kayıt bulunamadı.');
        if (fatRes.error) throw fatRes.error;
        if (odeRes.error) throw odeRes.error;

        let kartIslemleri = [];
        if (kartRes?.data?.id) {
            const { data } = await safe(sb.from('kredi_karti_islemleri').select('id, islem_tarihi, toplam_tutar, aciklama').eq('kart_id', kartRes.data.id));
            kartIslemleri = data || [];
        }

        state.cari = cariRes.data;
        state.faturalar = fatRes.data || [];
        state.odemeler = odeRes.data || [];
        // Poliçe, bakım ve kart harcamaları bakiyeye dahildir ama kendi ekranlarından yönetilir.
        state.diger = [
            ...(polRes.data || []).map(p => ({ id: p.id, tarih: p.baslangic_tarihi, tur: 'Poliçe', aciklama: `${p.police_turu || 'Sigorta'} poliçesi${p.araclar?.plaka ? ' · ' + p.araclar.plaka : ''}`, tutar: num(p.toplam_tutar), yer: 'Sigorta/Poliçe ekranı' })),
            ...(bakRes.data || []).map(b => ({ id: b.id, tarih: b.islem_tarihi, tur: 'Bakım', aciklama: `${b.islem_turu || 'Bakım'}${b.aciklama ? ' · ' + b.aciklama : ''}${b.araclar?.plaka ? ' · ' + b.araclar.plaka : ''}`, tutar: num(b.toplam_tutar), yer: 'Bakım ekranı' })),
            ...kartIslemleri.map(k => ({ id: k.id, tarih: k.islem_tarihi, tur: 'Kart harcaması', aciklama: k.aciklama || 'Kredi kartı harcaması', tutar: num(k.toplam_tutar), yer: 'Kredi kartları ekranı' }))
        ];
    }

    function movements() {
        const rows = [];
        state.faturalar.forEach(f => {
            const tutar = num(f.toplam_tutar ?? f.tutar);
            const kind = tutar < 0 ? 'SATIS' : 'ALIS';
            const kalemler = parseKalemler(f.kalemler);
            rows.push({
                key: `f:${f.id}`, id: f.id, kind, editable: true,
                tarih: f.fatura_tarihi || f.tarih,
                baslik: KIND[kind].label + (f.fatura_no ? ` · No ${f.fatura_no}` : ''),
                aciklama: f.aciklama || '',
                kalemOzeti: kalemler ? kalemler.map(k => `${k.aciklama || 'Kalem'} ${k.miktar}×${money(k.birim_fiyat)}${k.kdv_orani ? ` +%${k.kdv_orani} KDV` : ''}`).join(' · ') : '',
                etki: tutar
            });
        });
        state.odemeler.forEach(o => {
            const tutar = num(o.tutar ?? o.toplam_tutar);
            const kind = tutar < 0 ? 'TAHSILAT' : 'ODEME';
            rows.push({
                key: `o:${o.id}`, id: o.id, kind, editable: true,
                tarih: o.tarih,
                baslik: KIND[kind].label + (o.odeme_turu ? ` · ${o.odeme_turu}` : ''),
                aciklama: o.aciklama || '',
                kalemOzeti: '',
                etki: -tutar
            });
        });
        state.diger.forEach(d => rows.push({
            key: `d:${d.tur}:${d.id}`, id: d.id, kind: null, editable: false,
            tarih: d.tarih, baslik: d.tur, tur: d.tur, aciklama: d.aciklama, kalemOzeti: '', etki: d.tutar, yer: d.yer
        }));
        // Eskiden yeniye bakiye yürüt, sonra yeniden eskiye göster
        rows.sort((a, b) => isoDate(a.tarih).localeCompare(isoDate(b.tarih)));
        let running = 0;
        rows.forEach(r => { running = round2(running + r.etki); r.bakiye = running; });
        return { rows: rows.reverse(), bakiye: running };
    }

    // ── Görünüm ─────────────────────────────────────────────────────────
    const inputClass = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500';
    const labelClass = 'block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5';
    const sectionClass = 'rounded-2xl border border-white/10 bg-white/[0.03] p-4';

    function shell(inner) {
        // Kart yeniden çizilirken içerideki bakım / poliçe formu da kapanır.
        if (state.cmOpen) window.CariMerkezi?.closeForm?.();
        document.getElementById(OVERLAY_ID)?.remove();
        const overlay = document.createElement('div');
        overlay.id = OVERLAY_ID;
        overlay.className = 'fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
        overlay.innerHTML = `<div class="ios-modal-sheet cari-hesap-kart w-full max-w-3xl max-h-[92vh] overflow-hidden rounded-3xl border border-white/10 bg-[#111827] shadow-2xl flex flex-col">${inner}</div>`;
        overlay.addEventListener('click', event => {
            if (event.target === overlay || event.target.closest('[data-cari-close]')) close();
        });
        document.body.appendChild(overlay);
        return overlay;
    }

    // Bakım / poliçe formu kartın içinde (fatura formu gibi) açılsın diye yer hazırla.
    function formHost() {
        if (state.editor) { state.editor = null; render(); }
        const host = document.querySelector(`#${OVERLAY_ID} [data-cm-slot]`);
        if (!host) return null;
        state.cmOpen = true;
        setTimeout(() => host.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60);
        return { host, onClose: () => { state.cmOpen = false; } };
    }

    function close() {
        if (state.cmOpen) window.CariMerkezi?.closeForm?.();
        state.editor = null;
        document.getElementById(OVERLAY_ID)?.remove();
    }

    function balanceText(bakiye) {
        if (Math.abs(bakiye) < 0.005) return { text: 'Hesap kapalı', tone: 'ch-ok' };
        if (bakiye > 0) return { text: `Bizim borcumuz: ${money(bakiye)}`, tone: 'ch-plus' };
        return { text: `Cari bize borçlu: ${money(Math.abs(bakiye))}`, tone: 'ch-minus' };
    }

    function editorHtml() {
        const ed = state.editor;
        if (!ed) return '';
        const kind = KIND[ed.kind];
        const isFatura = kind.table === 'cari_faturalar';
        const title = `${ed.id ? 'Düzenle' : 'Yeni'} · ${kind.label}`;
        if (!isFatura) {
            return `<section class="${sectionClass} cari-hesap-editor" data-editor>
                <div class="flex items-center justify-between gap-3 mb-3"><h4 class="text-sm font-black text-white">${esc(title)}</h4><button type="button" data-cari-action="cancel" class="btn-secondary">Vazgeç</button></div>
                <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div><label class="${labelClass}" for="ch-tarih">Tarih</label><input type="date" id="ch-tarih" class="${inputClass}" value="${esc(ed.tarih)}"></div>
                    <div><label class="${labelClass}" for="ch-tutar">Tutar (₺)</label><input type="number" step="0.01" min="0" id="ch-tutar" class="${inputClass}" value="${esc(ed.tutar)}" placeholder="0,00"></div>
                    <div><label class="${labelClass}" for="ch-odeme-turu">Ödeme şekli</label><select id="ch-odeme-turu" class="${inputClass}">${[...new Set([...PAYMENT_TYPES, ed.odeme_turu].filter(Boolean))].map(t => `<option value="${esc(t)}" ${t === ed.odeme_turu ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
                    <div><label class="${labelClass}" for="ch-aciklama">Açıklama</label><input type="text" id="ch-aciklama" class="${inputClass}" value="${esc(ed.aciklama)}" placeholder="İsteğe bağlı"></div>
                </div>
                <div class="flex justify-end mt-3"><button type="button" data-cari-action="save" class="btn-primary">Kaydet</button></div>
            </section>`;
        }
        const totals = sumLines(ed.lines);
        return `<section class="${sectionClass} cari-hesap-editor" data-editor>
            <div class="flex items-center justify-between gap-3 mb-3"><h4 class="text-sm font-black text-white">${esc(title)}</h4><button type="button" data-cari-action="cancel" class="btn-secondary">Vazgeç</button></div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                <div><label class="${labelClass}" for="ch-tarih">Fatura tarihi</label><input type="date" id="ch-tarih" class="${inputClass}" value="${esc(ed.tarih)}"></div>
                <div><label class="${labelClass}" for="ch-fatura-no">Fatura no</label><input type="text" id="ch-fatura-no" class="${inputClass}" value="${esc(ed.fatura_no)}" placeholder="İsteğe bağlı"></div>
                <div><label class="${labelClass}" for="ch-aciklama">Açıklama</label><input type="text" id="ch-aciklama" class="${inputClass}" value="${esc(ed.aciklama)}" placeholder="İsteğe bağlı"></div>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-left text-xs cari-hesap-kalemler">
                    <thead class="text-gray-400 uppercase tracking-wider"><tr class="border-b border-white/10">
                        <th class="py-2 pr-2">Ürün / hizmet</th><th class="py-2 pr-2 w-20">Adet</th><th class="py-2 pr-2 w-28">Birim fiyat</th><th class="py-2 pr-2 w-20">KDV</th><th class="py-2 pr-2 w-28 text-right">Tutar</th><th class="py-2 w-8"></th>
                    </tr></thead>
                    <tbody>${ed.lines.map((line, i) => `<tr data-line="${i}">
                        <td class="py-1.5 pr-2" data-label="Ürün / hizmet"><input type="text" data-field="aciklama" class="${inputClass}" value="${esc(line.aciklama)}" placeholder="Örn. Lastik" aria-label="Kalem ${i + 1} açıklama"></td>
                        <td class="py-1.5 pr-2" data-label="Adet"><input type="number" step="0.01" min="0" data-field="miktar" class="${inputClass}" value="${esc(line.miktar)}" aria-label="Kalem ${i + 1} adet"></td>
                        <td class="py-1.5 pr-2" data-label="Birim fiyat"><input type="number" step="0.01" min="0" data-field="birim_fiyat" class="${inputClass}" value="${esc(line.birim_fiyat)}" placeholder="0,00" aria-label="Kalem ${i + 1} birim fiyat"></td>
                        <td class="py-1.5 pr-2" data-label="KDV"><select data-field="kdv_orani" class="${inputClass}" aria-label="Kalem ${i + 1} KDV">${[...new Set([...KDV_RATES, num(line.kdv_orani)])].map(r => `<option value="${r}" ${num(line.kdv_orani) === r ? 'selected' : ''}>%${r}</option>`).join('')}</select></td>
                        <td class="py-1.5 pr-2 text-right font-black text-white whitespace-nowrap" data-label="Tutar" data-line-total>${money(lineTotals(line).toplam)}</td>
                        <td class="py-1.5 text-right">${ed.lines.length > 1 ? `<button type="button" data-cari-action="remove-line" data-index="${i}" class="ch-danger px-2 py-1 rounded-lg text-sm font-bold hover:bg-rose-500/15" aria-label="Kalem ${i + 1} sil">×</button>` : ''}</td>
                    </tr>`).join('')}</tbody>
                </table>
            </div>
            <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mt-3">
                <button type="button" data-cari-action="add-line" class="btn-secondary self-start">+ Kalem ekle</button>
                <div class="text-xs text-gray-400 space-y-1 sm:text-right" data-editor-totals>
                    <div>Ara toplam: <strong class="text-white" data-total="net">${money(totals.net)}</strong></div>
                    <div>KDV: <strong class="text-white" data-total="kdv">${money(totals.kdv)}</strong></div>
                    <div class="text-sm">Genel toplam: <strong class="text-white text-base" data-total="toplam">${money(totals.toplam)}</strong></div>
                </div>
            </div>
            <div class="flex justify-end mt-3"><button type="button" data-cari-action="save" class="btn-primary">Kaydet</button></div>
        </section>`;
    }

    function render() {
        const c = state.cari;
        const { rows, bakiye } = movements();
        const bal = balanceText(bakiye);
        const phone = String(c.telefon || '').replace(/\D/g, '');
        const waPhone = phone ? (phone.startsWith('90') ? phone : `90${phone.replace(/^0/, '')}`) : '';

        const TONE = { ALIS: 'blue', SATIS: 'green', ODEME: 'violet', TAHSILAT: 'teal', 'Bakım': 'amber', 'Poliçe': 'rose', 'Kart harcaması': 'cyan' };
        const rowHtml = r => {
            const amountClass = r.etki > 0 ? 'ch-plus' : 'ch-minus';
            const tone = TONE[r.kind] || TONE[r.tur] || 'slate';
            const linkAttr = r.tur === 'Bakım' ? 'data-bakim-edit' : r.tur === 'Poliçe' ? 'data-police-edit' : '';
            const actions = r.editable
                ? `<button type="button" data-cari-action="edit" data-key="${esc(r.key)}" class="px-2 py-1 rounded-lg text-[11px] font-bold text-white hover:bg-white/10">Düzenle</button><button type="button" data-cari-action="delete" data-key="${esc(r.key)}" class="ch-danger px-2 py-1 rounded-lg text-[11px] font-bold hover:bg-rose-500/15">Sil</button>`
                : linkAttr && window.CariMerkezi
                    ? `<button type="button" ${linkAttr}="${esc(r.id)}" class="px-2 py-1 rounded-lg text-[11px] font-bold text-white hover:bg-white/10">Düzenle</button>`
                    : `<span class="text-[10px] text-gray-500" title="${esc(r.yer)} üzerinden düzenlenir">${esc(r.yer)}</span>`;
            return `<tr class="align-top">
                <td class="py-2 pr-2 text-gray-400 whitespace-nowrap">${esc(trDate(r.tarih))}</td>
                <td class="py-2 pr-2"><div class="text-white font-bold ch-row-title"><span class="ch-tone-dot" data-tone="${tone}" aria-hidden="true"></span>${esc(r.baslik)}</div>${r.aciklama ? `<div class="text-[11px] text-gray-400">${esc(r.aciklama)}</div>` : ''}${r.kalemOzeti ? `<div class="text-[11px] text-gray-500">${esc(r.kalemOzeti)}</div>` : ''}</td>
                <td class="py-2 pr-2 text-right font-black whitespace-nowrap ${amountClass}">${r.etki > 0 ? '+' : '−'}${money(Math.abs(r.etki))}</td>
                <td class="py-2 pr-2 text-right text-white whitespace-nowrap">${money(r.bakiye)}</td>
                <td class="py-2 text-right whitespace-nowrap">${actions}</td>
            </tr>`;
        };

        const overlay = shell(`
            <div class="ios-modal-header px-6 py-5 border-b border-white/10 flex items-start justify-between gap-4">
                <div class="ch-head-avatar" aria-hidden="true">${esc(String(c.unvan || '?').trim().slice(0, 1).toLocaleUpperCase('tr-TR'))}</div>
                <div class="min-w-0 flex-1">
                    <p class="text-[10px] uppercase tracking-[0.2em] font-black text-gray-400">Cari Hesap</p>
                    <h3 class="text-xl font-black text-white truncate">${esc(c.unvan || 'İsimsiz cari')}</h3>
                    <p class="text-xs text-gray-400 mt-0.5">${esc(c.tur || c.isletme_turu || 'Cari')}${c.telefon ? ' · ' + esc(c.telefon) : ''}</p>
                </div>
                <button type="button" data-cari-close class="text-gray-400 hover:text-white text-2xl leading-none" aria-label="Kapat">×</button>
            </div>

            <div class="ios-modal-body overflow-auto p-5 flex-1 space-y-4">
                <section class="ch-hero" data-state="${Math.abs(bakiye) < 0.005 ? 'closed' : bakiye > 0 ? 'debt' : 'credit'}">
                    <div class="ch-hero-main">
                        <span class="ch-hero-label">${Math.abs(bakiye) < 0.005 ? 'Hesap durumu' : bakiye > 0 ? 'Bizim borcumuz' : 'Cari bize borçlu'}</span>
                        <strong class="${bal.tone}" data-cari-balance title="${esc(bal.text)}">${Math.abs(bakiye) < 0.005 ? 'Hesap kapalı' : money(Math.abs(bakiye))}</strong>
                    </div>
                    <div class="ch-hero-stats">
                        <div><span>Bakiyeyi artıran</span><strong>${money(rows.filter(r => r.etki > 0).reduce((t, r) => t + r.etki, 0))}</strong></div>
                        <div><span>Bakiyeyi azaltan</span><strong>${money(Math.abs(rows.filter(r => r.etki < 0).reduce((t, r) => t + r.etki, 0)))}</strong></div>
                        <div><span>Hareket</span><strong>${rows.length}</strong></div>
                    </div>
                </section>
                <div class="ch-actions grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button type="button" data-cari-action="new" data-kind="ALIS" data-tone="blue" class="btn-secondary justify-center"><i data-lucide="file-down" aria-hidden="true"></i><span>Alış faturası</span></button>
                    <button type="button" data-cari-action="new" data-kind="SATIS" data-tone="green" class="btn-secondary justify-center"><i data-lucide="file-up" aria-hidden="true"></i><span>Satış faturası</span></button>
                    <button type="button" data-cari-action="new" data-kind="ODEME" data-tone="violet" class="btn-secondary justify-center"><i data-lucide="send" aria-hidden="true"></i><span>Ödeme yaptık</span></button>
                    <button type="button" data-cari-action="new" data-kind="TAHSILAT" data-tone="teal" class="btn-secondary justify-center"><i data-lucide="hand-coins" aria-hidden="true"></i><span>Tahsilat aldık</span></button>
                    ${window.CariMerkezi ? `<button type="button" data-cari-action="bakim" data-tone="amber" class="btn-secondary justify-center"><i data-lucide="wrench" aria-hidden="true"></i><span>Bakım / parça</span></button>
                    <button type="button" data-cari-action="police" data-tone="rose" class="btn-secondary justify-center"><i data-lucide="shield-check" aria-hidden="true"></i><span>Sigorta poliçesi</span></button>` : ''}
                </div>
                <p class="text-[11px] text-gray-400">Alış faturası ve tahsilat bakiyeyi artırır (+), satış faturası ve ödeme azaltır (−). Artı bakiye bizim borcumuzdur.</p>

                ${editorHtml()}
                <div data-cm-slot class="cari-hesap-cm-slot"></div>

                <section class="${sectionClass}">
                    <div class="flex items-center justify-between gap-3 mb-3"><h4 class="text-sm font-black text-white">Hareketler</h4><span class="text-[11px] text-gray-400">${rows.length} kayıt</span></div>
                    ${rows.length ? `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
                        <thead class="text-gray-400 uppercase tracking-wider"><tr class="border-b border-white/10"><th class="py-2 pr-2">Tarih</th><th class="py-2 pr-2">İşlem</th><th class="py-2 pr-2 text-right">Tutar</th><th class="py-2 pr-2 text-right">Bakiye</th><th class="py-2"></th></tr></thead>
                        <tbody class="divide-y divide-white/5">${rows.map(rowHtml).join('')}</tbody>
                    </table></div>` : '<p class="text-sm text-gray-400">Bu cari için henüz hareket yok. Yukarıdaki butonlarla ilk kaydı ekleyin.</p>'}
                </section>
                <p id="cari-hesap-status" role="status" class="text-xs ch-plus"></p>
            </div>

            <div class="ios-modal-footer px-6 py-4 border-t border-white/10 flex flex-wrap justify-end gap-2">
                ${waPhone ? `<a href="https://wa.me/${esc(waPhone)}" target="_blank" rel="noopener" class="btn-secondary">WhatsApp</a>` : ''}
                <button type="button" data-cari-action="ekstre" class="btn-secondary">Ekstre / Excel</button>
                <button type="button" data-cari-action="edit-cari" class="btn-secondary">Cari bilgilerini düzenle</button>
                <button type="button" data-cari-action="delete-cari" class="btn-danger">Cariyi sil</button>
                <button type="button" data-cari-close class="btn-primary">Kapat</button>
            </div>`);

        overlay.querySelectorAll('[data-cari-action]').forEach(button => {
            button.addEventListener('click', () => handleAction(button.dataset.cariAction, button));
        });
        const editor = overlay.querySelector('[data-editor]');
        if (editor) {
            editor.addEventListener('input', onEditorInput);
            editor.addEventListener('change', onEditorInput);
            const first = editor.querySelector('tbody tr:last-child [data-field="aciklama"]') || editor.querySelector('#ch-tutar');
            if (first && state.editor.focusLast) first.focus();
            state.editor.focusLast = false;
            editor.scrollIntoView?.({ block: 'nearest' });
        }
        if (window.lucide) window.lucide.createIcons();
    }

    // Kalem satırı değişince tüm pencereyi yeniden çizmeden yalnızca toplamları güncelle
    function onEditorInput(event) {
        const ed = state.editor;
        if (!ed) return;
        const field = event.target?.dataset?.field;
        const tr = event.target?.closest?.('tr[data-line]');
        if (!field || !tr) return;
        const line = ed.lines[Number(tr.dataset.line)];
        if (!line) return;
        line[field] = event.target.value;
        const cell = tr.querySelector('[data-line-total]');
        if (cell) cell.textContent = money(lineTotals(line).toplam);
        const totals = sumLines(ed.lines);
        const box = document.querySelector(`#${OVERLAY_ID} [data-editor-totals]`);
        if (box) {
            box.querySelector('[data-total="net"]').textContent = money(totals.net);
            box.querySelector('[data-total="kdv"]').textContent = money(totals.kdv);
            box.querySelector('[data-total="toplam"]').textContent = money(totals.toplam);
        }
    }

    // Editördeki üst alanları (tarih, no, açıklama…) yeniden çizimden önce sakla
    function captureEditorFields() {
        const ed = state.editor;
        if (!ed) return;
        const val = id => document.getElementById(id)?.value;
        if (val('ch-tarih') !== undefined) ed.tarih = val('ch-tarih');
        if (val('ch-aciklama') !== undefined) ed.aciklama = val('ch-aciklama');
        if (val('ch-fatura-no') !== undefined) ed.fatura_no = val('ch-fatura-no');
        if (val('ch-tutar') !== undefined) ed.tutar = val('ch-tutar');
        if (val('ch-odeme-turu') !== undefined) ed.odeme_turu = val('ch-odeme-turu');
    }

    function setStatus(message) {
        const el = document.getElementById('cari-hesap-status');
        if (el) el.textContent = message || '';
    }

    function editorFromKey(key) {
        const [prefix, id] = key.split(':');
        if (prefix === 'f') {
            const f = state.faturalar.find(r => String(r.id) === id);
            if (!f) return null;
            const tutar = num(f.toplam_tutar ?? f.tutar);
            const lines = parseKalemler(f.kalemler) || [{ aciklama: 'Fatura tutarı', miktar: 1, birim_fiyat: Math.abs(tutar), kdv_orani: 0 }];
            return { kind: tutar < 0 ? 'SATIS' : 'ALIS', id: f.id, tarih: isoDate(f.fatura_tarihi || f.tarih) || today(), fatura_no: f.fatura_no || '', aciklama: f.aciklama || '', lines };
        }
        if (prefix === 'o') {
            const o = state.odemeler.find(r => String(r.id) === id);
            if (!o) return null;
            const tutar = num(o.tutar ?? o.toplam_tutar);
            return { kind: tutar < 0 ? 'TAHSILAT' : 'ODEME', id: o.id, tarih: isoDate(o.tarih) || today(), tutar: Math.abs(tutar), odeme_turu: o.odeme_turu || 'Banka/Havale', aciklama: o.aciklama || '' };
        }
        return null;
    }

    function describeKey(key) {
        const row = movements().rows.find(r => r.key === key);
        return row ? `${trDate(row.tarih)} · ${row.baslik} · ${money(Math.abs(row.etki))}` : 'Bu kayıt';
    }

    async function saveEditor() {
        const sb = window.supabaseClient;
        captureEditorFields();
        const ed = state.editor;
        const kind = KIND[ed.kind];
        if (!ed.tarih) throw new Error('Tarih girin.');

        if (kind.table === 'cari_odemeler') {
            const amount = round2(Math.abs(num(ed.tutar)));
            if (!amount) throw new Error('Sıfırdan büyük bir tutar girin.');
            const payload = { tarih: ed.tarih, tutar: round2(amount * kind.sign), odeme_turu: ed.odeme_turu || 'Banka/Havale', aciklama: (ed.aciklama || '').trim() };
            const query = ed.id
                ? sb.from('cari_odemeler').update(payload).eq('id', ed.id).eq('cari_id', state.id)
                : sb.from('cari_odemeler').insert([{ cari_id: state.id, ...payload }]);
            const { error } = await query;
            if (error) throw error;
            return '';
        }

        const lines = ed.lines
            .map(l => ({ aciklama: String(l.aciklama || '').trim(), miktar: num(l.miktar), birim_fiyat: Math.abs(num(l.birim_fiyat)), kdv_orani: num(l.kdv_orani) }))
            .filter(l => l.aciklama || l.birim_fiyat);
        if (!lines.length) throw new Error('En az bir kalem girin.');
        if (lines.some(l => l.miktar <= 0)) throw new Error('Kalem adetleri sıfırdan büyük olmalı.');
        const total = sumLines(lines).toplam;
        if (!total) throw new Error('Fatura toplamı sıfır olamaz. Birim fiyatları girin.');

        const payload = {
            fatura_tarihi: ed.tarih,
            fatura_no: (ed.fatura_no || '').trim(),
            aciklama: (ed.aciklama || '').trim(),
            toplam_tutar: round2(total * kind.sign),
            kalemler: lines
        };
        const write = body => ed.id
            ? sb.from('cari_faturalar').update(body).eq('id', ed.id).eq('cari_id', state.id)
            : sb.from('cari_faturalar').insert([{ cari_id: state.id, ...body }]);
        let { error } = await write(payload);
        if (error && isMissingKalemlerColumn(error)) {
            const { kalemler, ...withoutLines } = payload;
            ({ error } = await write(withoutLines));
            if (error) throw error;
            return MIGRATION_HINT;
        }
        if (error) throw error;
        return '';
    }

    async function handleAction(action, button) {
        if (state.busy) return;
        const c = state.cari;
        let keepStatus = '';
        try {
            if (action === 'new') {
                const kind = button.dataset.kind;
                state.editor = KIND[kind].table === 'cari_faturalar'
                    ? { kind, id: null, tarih: today(), fatura_no: '', aciklama: '', lines: [emptyLine()], focusLast: true }
                    : { kind, id: null, tarih: today(), tutar: '', odeme_turu: 'Banka/Havale', aciklama: '', focusLast: true };
                render();
                return;
            }
            if (action === 'cancel') { state.editor = null; render(); return; }
            if (action === 'bakim') { window.CariMerkezi?.openBakim({ cariId: c.id, ...(formHost() || {}) }); return; }
            if (action === 'police') { window.CariMerkezi?.openPolice({ cariId: c.id, ...(formHost() || {}) }); return; }
            if (action === 'add-line') {
                captureEditorFields();
                state.editor.lines.push(emptyLine());
                state.editor.focusLast = true;
                render();
                return;
            }
            if (action === 'remove-line') {
                captureEditorFields();
                state.editor.lines.splice(Number(button.dataset.index), 1);
                render();
                return;
            }
            if (action === 'edit') {
                const ed = editorFromKey(button.dataset.key);
                if (!ed) throw new Error('Kayıt bulunamadı. Pencereyi kapatıp yeniden açın.');
                state.editor = ed;
                render();
                return;
            }
            if (action === 'ekstre') {
                close();
                if (typeof window.openCariDetail === 'function') window.openCariDetail(c.id);
                return;
            }
            if (action === 'edit-cari') {
                close();
                if (typeof window.openModal === 'function') window.openModal('Cari Güncelle', c.id);
                return;
            }
            if (action === 'delete-cari') {
                close();
                if (typeof window.deleteRecord === 'function') window.deleteRecord('cariler', c.id, 'fetchCariler');
                return;
            }

            state.busy = true;
            if (button) button.disabled = true;

            if (action === 'save') {
                keepStatus = await saveEditor();
                notify(state.editor.id ? 'Kayıt güncellendi.' : 'Kayıt eklendi.', 'success');
                state.editor = null;
            } else if (action === 'delete') {
                const key = button.dataset.key;
                const [prefix, id] = key.split(':');
                const table = prefix === 'f' ? 'cari_faturalar' : prefix === 'o' ? 'cari_odemeler' : null;
                if (!table) return;
                if (!confirm(`${describeKey(key)} silinsin mi? Bu işlem geri alınamaz.`)) return;
                const { error } = await window.supabaseClient.from(table).delete().eq('id', id).eq('cari_id', state.id);
                if (error) throw error;
                if (state.editor?.id && String(state.editor.id) === id) state.editor = null;
                notify('Kayıt silindi.', 'success');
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
    async function open(cariId, ev, options) {
        if (ev && ev.target && (ev.target.closest?.('button') || ev.target.closest?.('a'))) return;
        if (!cariId || !window.supabaseClient) return;
        state.id = cariId;
        state.editor = null;
        shell('<div class="p-10 text-center text-gray-400 text-sm">Cari hesap yükleniyor…</div>');
        try {
            await loadData(cariId);
            const kind = options?.newKind;
            if (kind && KIND[kind]) {
                state.editor = KIND[kind].table === 'cari_faturalar'
                    ? { kind, id: null, tarih: today(), fatura_no: '', aciklama: '', lines: [emptyLine()], focusLast: true }
                    : { kind, id: null, tarih: today(), tutar: '', odeme_turu: 'Banka/Havale', aciklama: '', focusLast: true };
            }
            render();
        } catch (error) {
            shell(`<div class="p-8 text-center"><p class="ch-danger text-sm mb-4">Cari hesap açılamadı: ${esc(error.message || error)}</p><button type="button" data-cari-close class="btn-secondary">Kapat</button></div>`);
        }
    }

    // Başka ekrandan kayıt değişince açık kartı tazele (editör açıksa dokunma)
    async function reload() {
        if (!state.id || !document.getElementById(OVERLAY_ID) || state.editor || state.cmOpen) return;
        try { await loadData(state.id); render(); } catch (_) { /* kart açık kalsın */ }
    }

    window.openCariKart = open;
    window.CariKart = { open, close, reload, formHost, sumLines, parseKalemler };
}());
