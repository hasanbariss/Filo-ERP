// ============================================================
// Cari Merkezi — Cariler modülünün bakım/parça ve sigorta tarafı.
//
//  Bakım / Parça kaydı
//   - Bir servis ziyareti kalem kalem girilir (işçilik, parça, yağ…).
//   - Her kalem AYRI bir cariye yazılabilir (ör. işçilik ustaya,
//     parça parçacıya). Kayıt sırasında kalemler cariye göre gruplanır
//     ve her cari için bir arac_bakimlari satırı oluşur.
//   - Her cari için ödeme durumu ayrı seçilir: vadeli (cariye borç),
//     nakit, havale/EFT veya kredi kartı.
//   - Kayıtlar düzenlenebilir ve silinebilir; bağlı otomatik ödeme
//     kayıtları da birlikte güncellenir/silinir.
//
//  Sigorta / Poliçe kaydı
//   - Araç, poliçe türü, acente (cari), tarihler, prim, taksit, ödeme.
//   - Düzenlemede acente, araç ve ödeme durumu da değiştirilebilir.
//
// Bakiye kuralı değişmez: bakım ve poliçe tutarları cariyi
// borçlandırır, "ödendi" seçilirse aynı tutarda ödeme kaydı düşülür.
// Kalem dökümü arac_bakimlari.kalemler (jsonb) sütununda tutulur;
// sütun yoksa kayıt yine yapılır, döküm açıklamaya yazılır.
// ============================================================
(function () {
    'use strict';

    const OVERLAY_ID = 'bf-cm-overlay';
    const LINE_TYPES = ['İşçilik', 'Parça', 'Yağ / Sıvı', 'Lastik', 'Diğer'];
    const ISLEM_TURLERI = ['Bakım/İşçilik', 'Yedek Parça', 'Hasar Onarım', 'Yağ Değişimi', 'Lastik'];
    const POLICE_TURLERI = [['Trafik', 'Trafik Sigortası'], ['Kasko', 'Kasko'], ['Koltuk', 'Koltuk Ferdi Kaza'], ['İMM', 'İMM'], ['Diğer', 'Diğer']];
    const KDV_RATES = [0, 1, 10, 20];
    const PAY_MODES = {
        vadeli: { label: 'Vadeli · cariye borç yazılsın', odeme_turu: null },
        nakit: { label: 'Nakit ödendi', odeme_turu: 'Nakit' },
        havale: { label: 'Havale / EFT ile ödendi', odeme_turu: 'Banka/Havale' },
        kart: { label: 'Kredi kartıyla ödendi', odeme_turu: 'Kredi Kartı' }
    };
    const KALEM_HINT = 'Kalem dökümü ayrı sütuna kaydedilmedi (açıklamaya yazıldı). Tam döküm için Supabase SQL ekranında "bakim_kalemleri" komutunu çalıştırın.';

    // ── Yardımcılar ─────────────────────────────────────────────────────
    const esc = value => String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    const num = value => {
        const n = parseFloat(String(value ?? '').replace(',', '.'));
        return Number.isFinite(n) ? n : 0;
    };
    const round2 = value => Math.round((Number(value) || 0) * 100) / 100;
    const money = value => {
        const n = Number(value) || 0;
        return (n < 0 ? '-' : '') + '₺' + Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };
    const pad = n => String(n).padStart(2, '0');
    const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const isoDate = value => String(value || '').slice(0, 10);
    const trDate = value => {
        const [y, m, d] = isoDate(value).split('-');
        return d && m && y ? `${d}.${m}.${y}` : (value ? String(value) : '—');
    };
    const sb = () => window.supabaseClient;
    const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;

    function notify(message, type = 'info') {
        if (window.Toast && typeof window.Toast[type] === 'function') window.Toast[type](message);
        else if (type === 'error') alert(message);
    }
    function paintIcons() { if (window.lucide) window.lucide.createIcons(); }

    function isMissingColumn(error, column) {
        const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
        return new RegExp(column, 'i').test(text) && (error?.code === 'PGRST204' || error?.code === '42703' || /column|schema cache|sütun/i.test(text));
    }
    async function must(query) {
        const { data, error } = await query;
        if (error) throw error;
        return data;
    }
    const safe = query => Promise.resolve(query).then(r => r?.data || []).catch(() => []);

    function refreshAll() {
        if (typeof window.clearViewDataCache === 'function') window.clearViewDataCache('cari:');
        ['fetchCariler', 'fetchBakimlar', 'fetchPoliceler', 'fetchTaksitler', 'fetchKrediKartlari', 'fetchAraclar'].forEach(name => {
            if (typeof window[name] === 'function') { try { window[name](); } catch (_) { /* diğer ekran */ } }
        });
        if (typeof window.fetchDashboardData === 'function') { try { window.fetchDashboardData(); } catch (_) { /* yok say */ } }
        // Açık cari kartı varsa tazele
        if (document.getElementById('cari-hesap-overlay') && window.CariKart?.reload) window.CariKart.reload();
    }

    // ── Ortak seçenek listeleri ─────────────────────────────────────────
    const lists = { araclar: [], cariler: [], kartlar: [] };
    async function loadLists() {
        const [araclar, cariler, kartlar] = await Promise.all([
            safe(sb().from('araclar').select('id, plaka, guncel_km, mulkiyet_durumu').order('plaka', { ascending: true })),
            safe(sb().from('cariler').select('id, unvan, tur, isletme_turu').order('unvan', { ascending: true })),
            safe(sb().from('kredi_kartlari').select('id, kart_adi'))
        ]);
        lists.araclar = araclar;
        lists.cariler = cariler;
        lists.kartlar = kartlar;
    }
    const cariName = id => lists.cariler.find(c => String(c.id) === String(id))?.unvan || '';
    const cariType = c => c.tur || c.isletme_turu || '';

    function cariOptions(selected, preferTypes) {
        const pref = (preferTypes || []).map(t => t.toLocaleLowerCase('tr-TR'));
        const isPref = c => pref.some(t => cariType(c).toLocaleLowerCase('tr-TR').includes(t));
        const sorted = [...lists.cariler].sort((a, b) => (isPref(b) - isPref(a)) || String(a.unvan).localeCompare(String(b.unvan), 'tr'));
        return `<option value="">Cari seçilmedi</option>` +
            sorted.map(c => `<option value="${esc(c.id)}" ${String(c.id) === String(selected) ? 'selected' : ''}>${esc(c.unvan)}${cariType(c) ? ' · ' + esc(cariType(c)) : ''}</option>`).join('') +
            `<option value="__new">+ Yeni cari ekle…</option>`;
    }
    const aracOptions = selected => `<option value="">Araç seçin</option>` + lists.araclar.map(a => `<option value="${esc(a.id)}" ${String(a.id) === String(selected) ? 'selected' : ''}>${esc(a.plaka)}</option>`).join('');
    const kartOptions = selected => `<option value="">Kart seçin</option>` + lists.kartlar.map(k => `<option value="${esc(k.id)}" ${String(k.id) === String(selected) ? 'selected' : ''}>${esc(k.kart_adi)}</option>`).join('');

    async function quickAddCari(defaultType) {
        const unvan = (prompt('Yeni carinin adı / unvanı:') || '').trim();
        if (!unvan) return null;
        const tur = defaultType || 'Tedarikçi';
        const data = await must(sb().from('cariler').insert([{ unvan, tur, telefon: '' }]).select());
        const created = data?.[0];
        if (!created) return null;
        lists.cariler.push({ id: created.id, unvan: created.unvan || unvan, tur });
        notify(`"${unvan}" carisi eklendi.`, 'success');
        return created.id;
    }

    // ── Pencere ─────────────────────────────────────────────────────────
    let onKey = null;
    // Cari kartının içinde açılan form (ayrı pencere yerine): { host, onClose }
    let inline = null;
    function useInline(options) {
        const target = options && options.host && options.host.isConnected ? { host: options.host, onClose: options.onClose } : null;
        if (!target || (inline && inline.host !== target.host)) closeSheet();
        if (target) inline = target;
    }
    function openSheet(html, wide) {
        if (inline && inline.host.isConnected) {
            inline.host.innerHTML = `<div class="bf-cm-overlay bf-cm-inline"><div class="bf-cm-sheet${wide ? ' is-wide' : ''}" role="region">${html}</div></div>`;
            const box = inline.host.firstElementChild;
            box.addEventListener('click', event => { if (event.target.closest('[data-cm-close]')) closeSheet(); });
            paintIcons();
            return box;
        }
        closeSheet();
        const overlay = document.createElement('div');
        overlay.id = OVERLAY_ID;
        overlay.className = 'bf-cm-overlay';
        overlay.innerHTML = `<div class="bf-cm-sheet${wide ? ' is-wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
        overlay.addEventListener('mousedown', event => { if (event.target === overlay) closeSheet(); });
        overlay.addEventListener('click', event => { if (event.target.closest('[data-cm-close]')) closeSheet(); });
        onKey = event => { if (event.key === 'Escape') closeSheet(); };
        document.addEventListener('keydown', onKey);
        document.body.appendChild(overlay);
        paintIcons();
        return overlay;
    }
    function closeSheet() {
        if (inline) {
            const done = inline;
            inline = null;
            done.host.innerHTML = '';
            if (typeof done.onClose === 'function') done.onClose();
        }
        document.getElementById(OVERLAY_ID)?.remove();
        if (onKey) document.removeEventListener('keydown', onKey);
        onKey = null;
    }
    function setStatus(message, tone) {
        const el = document.getElementById('bf-cm-status');
        if (!el) return;
        el.textContent = message || '';
        el.dataset.tone = tone || '';
    }
    const header = (eyebrow, title, sub) => `<header class="bf-cm-head"><div><span class="bf-cm-eyebrow">${esc(eyebrow)}</span><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div><button type="button" class="bf-cm-x" data-cm-close aria-label="Kapat">${icon('x')}</button></header>`;

    // ════════════════════════════════════════════════════════════════════
    // BAKIM / PARÇA
    // ════════════════════════════════════════════════════════════════════
    const bakim = { ed: null, busy: false };

    function lineTotals(line) {
        const net = round2(num(line.miktar) * num(line.birim_fiyat));
        const kdv = round2(net * num(line.kdv_orani) / 100);
        return { net, kdv, toplam: round2(net + kdv) };
    }
    function sumLines(lines) {
        return lines.reduce((acc, l) => {
            const t = lineTotals(l);
            acc.net = round2(acc.net + t.net); acc.kdv = round2(acc.kdv + t.kdv); acc.toplam = round2(acc.toplam + t.toplam);
            return acc;
        }, { net: 0, kdv: 0, toplam: 0 });
    }
    const emptyLine = (cari_id, tur) => ({ tur: tur || 'Parça', aciklama: '', miktar: 1, birim_fiyat: '', kdv_orani: 20, cari_id: cari_id || '' });
    const defaultLineType = islemTuru => ({ 'Bakım/İşçilik': 'İşçilik', 'Hasar Onarım': 'İşçilik', 'Yağ Değişimi': 'Yağ / Sıvı', 'Lastik': 'Lastik' }[islemTuru] || 'Parça');

    function parseKalemler(raw) {
        let value = raw;
        if (typeof value === 'string') { try { value = JSON.parse(value); } catch (_) { value = null; } }
        if (!Array.isArray(value) || !value.length) return null;
        return value.map(k => ({
            tur: k?.tur || 'Parça', aciklama: String(k?.aciklama ?? ''), miktar: num(k?.miktar ?? 1) || 1,
            birim_fiyat: Math.abs(num(k?.birim_fiyat)), kdv_orani: num(k?.kdv_orani)
        }));
    }
    // Yapıldığı / takıldığı yer (ör. parça bir cariden alındı, başka bir yerde takıldı)
    function kalemYer(raw) {
        let value = raw;
        if (typeof value === 'string') { try { value = JSON.parse(value); } catch (_) { value = null; } }
        if (!Array.isArray(value)) return '';
        const found = value.find(k => k && k.yer);
        return found ? String(found.yer).trim() : '';
    }
    const YER_PREFIX = 'Yapıldığı yer: ';
    function lineSummary(lines) {
        return lines.map(l => {
            const name = l.aciklama || l.tur;
            return num(l.miktar) !== 1 ? `${name} ×${num(l.miktar).toLocaleString('tr-TR')}` : name;
        }).join(', ');
    }

    // Kalemleri cariye göre grupla (sıra korunur)
    function groups(lines) {
        const map = new Map();
        lines.forEach(l => {
            const key = l.cari_id ? String(l.cari_id) : '';
            if (!map.has(key)) map.set(key, { cari_id: key, lines: [] });
            map.get(key).lines.push(l);
        });
        return [...map.values()].map(g => ({ ...g, toplam: sumLines(g.lines).toplam }));
    }

    const BAKIM_TAG = id => `[Bakım ID: ${id}]`;
    async function findBakimLinks(id) {
        const [o1, o2, k1, k2] = await Promise.all([
            safe(sb().from('cari_odemeler').select('id, cari_id, odeme_turu, tutar, aciklama').ilike('aciklama', `%${BAKIM_TAG(id)}%`)),
            safe(sb().from('cari_odemeler').select('id, cari_id, odeme_turu, tutar, aciklama').ilike('aciklama', `%Bakım ID: ${id}`)),
            safe(sb().from('kredi_karti_islemleri').select('id, kart_id, toplam_tutar, aciklama').ilike('aciklama', `%${BAKIM_TAG(id)}%`)),
            safe(sb().from('kredi_karti_islemleri').select('id, kart_id, toplam_tutar, aciklama').ilike('aciklama', `%Bakım ID: ${id}`))
        ]);
        const uniq = rows => [...new Map(rows.map(r => [r.id, r])).values()];
        return { odemeler: uniq([...o1, ...o2]), kartlar: uniq([...k1, ...k2]) };
    }

    async function openBakim(options = {}) {
        if (!sb()) return;
        useInline(options);
        openSheet(`${header('Bakım / Parça', 'Yükleniyor…')}<div class="bf-cm-body"><p class="bf-cm-muted">Bilgiler hazırlanıyor…</p></div>`, true);
        try {
            await loadLists();
            let ed;
            if (options.id) {
                const row = await must(sb().from('arac_bakimlari').select('*').eq('id', options.id).maybeSingle());
                if (!row) throw new Error('Bakım kaydı bulunamadı.');
                const links = await findBakimLinks(row.id);
                const kalemler = parseKalemler(row.kalemler) || [{ tur: defaultLineType(row.islem_turu), aciklama: row.aciklama || row.islem_turu || 'Bakım', miktar: 1, birim_fiyat: Math.abs(num(row.toplam_tutar)), kdv_orani: 0 }];
                const odeme = links.odemeler[0];
                const kart = links.kartlar[0];
                const mode = kart ? 'kart' : odeme ? (/nakit/i.test(odeme.odeme_turu || '') ? 'nakit' : /kart/i.test(odeme.odeme_turu || '') ? 'kart' : 'havale') : (row.cari_id ? 'vadeli' : 'nakit');
                ed = {
                    id: row.id, row, links,
                    tarih: isoDate(row.islem_tarihi) || today(), arac_id: row.arac_id || '', islem_turu: row.islem_turu || 'Bakım/İşçilik',
                    km: row.km ?? '', not: '', yer: kalemYer(row.kalemler),
                    lines: kalemler.map(k => ({ ...k, cari_id: row.cari_id || '' })),
                    pay: { [row.cari_id ? String(row.cari_id) : '']: { mode, kart_id: kart?.kart_id || '' } },
                    dosya_url: row.dosya_url || null
                };
                // Yeni kayıtlarda açıklama "not · kalem özeti" biçimindedir
                if (parseKalemler(row.kalemler)) {
                    const text = String(row.aciklama || ''), summary = lineSummary(kalemler);
                    if (text.endsWith(' · ' + summary)) ed.not = text.slice(0, -(summary.length + 3));
                    else if (text === summary) ed.not = '';
                    const yerText = ed.yer ? YER_PREFIX + ed.yer : '';
                    if (yerText && ed.not === yerText) ed.not = '';
                    else if (yerText && ed.not.endsWith(' · ' + yerText)) ed.not = ed.not.slice(0, -(yerText.length + 3));
                }
            } else {
                const cari = options.cariId || '';
                const tur = options.islemTuru || 'Bakım/İşçilik';
                ed = {
                    id: null, row: null, links: null,
                    tarih: today(), arac_id: options.aracId || '', islem_turu: tur, km: '', not: '', yer: '',
                    lines: [emptyLine(cari, defaultLineType(tur))], pay: {}, dosya_url: null
                };
            }
            bakim.ed = ed;
            renderBakim();
        } catch (error) {
            openSheet(`${header('Bakım / Parça', 'Açılamadı')}<div class="bf-cm-body"><p class="bf-cm-error">${esc(error.message || error)}</p></div><footer class="bf-cm-foot"><button type="button" class="btn-secondary" data-cm-close>Kapat</button></footer>`);
        }
    }

    function payRowHtml(g) {
        const ed = bakim.ed;
        const p = ed.pay[g.cari_id] || (ed.pay[g.cari_id] = { mode: g.cari_id ? 'vadeli' : 'nakit', kart_id: '' });
        const name = g.cari_id ? cariName(g.cari_id) || 'Seçili cari' : 'Cari seçilmedi';
        const modes = Object.entries(PAY_MODES).filter(([k]) => g.cari_id || k !== 'vadeli');
        if (!g.cari_id && p.mode === 'vadeli') p.mode = 'nakit';
        return `<div class="bf-cm-pay-row" data-pay="${esc(g.cari_id)}">
            <div class="bf-cm-pay-name"><strong>${esc(name)}</strong><span>${g.lines.length} kalem${g.cari_id ? '' : ' · yalnızca gider olarak işlenir'}</span></div>
            <strong class="bf-cm-pay-total">${money(g.toplam)}</strong>
            <select data-pay-field="mode" aria-label="${esc(name)} ödeme durumu">${modes.map(([k, v]) => `<option value="${k}" ${p.mode === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
            ${p.mode === 'kart' ? `<select data-pay-field="kart_id" aria-label="Kredi kartı">${kartOptions(p.kart_id)}</select>` : '<span></span>'}
        </div>`;
    }

    function renderPayments() {
        const box = document.getElementById('bf-cm-payments');
        if (!box) return;
        const gs = groups(bakim.ed.lines).filter(g => g.toplam > 0 || g.lines.some(l => l.aciklama));
        box.innerHTML = gs.length ? gs.map(payRowHtml).join('') : '<p class="bf-cm-muted">Kalem girdikçe cari bazında ödeme seçenekleri burada görünür.</p>';
        const total = sumLines(bakim.ed.lines);
        const t = document.getElementById('bf-cm-totals');
        if (t) t.innerHTML = `<span>Ara toplam <b>${money(total.net)}</b></span><span>KDV <b>${money(total.kdv)}</b></span><span class="is-grand">Genel toplam <b>${money(total.toplam)}</b></span>`;
    }

    function lineRowHtml(l, i, count) {
        return `<tr data-line="${i}">
            <td><select data-field="tur" aria-label="Kalem ${i + 1} türü">${[...new Set([...LINE_TYPES, l.tur])].map(t => `<option ${t === l.tur ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td>
            <td><input type="text" data-field="aciklama" value="${esc(l.aciklama)}" placeholder="Örn. Yağ filtresi" aria-label="Kalem ${i + 1} açıklama"></td>
            <td><input type="number" data-field="miktar" min="0" step="0.01" value="${esc(l.miktar)}" aria-label="Kalem ${i + 1} adet"></td>
            <td><input type="number" data-field="birim_fiyat" min="0" step="0.01" value="${esc(l.birim_fiyat)}" placeholder="0,00" aria-label="Kalem ${i + 1} birim fiyat"></td>
            <td><select data-field="kdv_orani" aria-label="Kalem ${i + 1} KDV">${[...new Set([...KDV_RATES, num(l.kdv_orani)])].map(r => `<option value="${r}" ${num(l.kdv_orani) === r ? 'selected' : ''}>%${r}</option>`).join('')}</select></td>
            <td><select data-field="cari_id" aria-label="Kalem ${i + 1} cari">${cariOptions(l.cari_id, l.tur === 'İşçilik' ? ['tamirci', 'servis'] : ['tedarik', 'parça'])}</select></td>
            <td class="bf-cm-num" data-line-total>${money(lineTotals(l).toplam)}</td>
            <td>${count > 1 ? `<button type="button" class="bf-cm-icon-btn is-danger" data-act="remove-line" data-index="${i}" aria-label="Kalem ${i + 1} sil">${icon('trash-2')}</button>` : ''}</td>
        </tr>`;
    }

    function renderBakim() {
        const ed = bakim.ed;
        const title = ed.id ? 'Bakım kaydını düzenle' : 'Yeni bakım / parça kaydı';
        const sub = ed.id ? 'Kalemleri, cariyi ve ödeme durumunu değiştirebilirsiniz.' : 'Her kalemi ilgili cariye yazın: işçilik ustaya, parça parçacıya.';
        const overlay = openSheet(`
            ${header('Bakım / Parça', title, sub)}
            <div class="bf-cm-body">
                <section class="bf-cm-section">
                    <h3><span>1</span>Araç ve işlem</h3>
                    <div class="bf-cm-grid">
                        <label>Tarih<input type="date" id="bakim-tarih" value="${esc(ed.tarih)}"></label>
                        <label>Araç<select id="bakim-arac">${aracOptions(ed.arac_id)}</select></label>
                        <label>İşlem türü<select id="bakim-tur">${[...new Set([...ISLEM_TURLERI, ed.islem_turu])].map(t => `<option value="${esc(t)}" ${t === ed.islem_turu ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
                        <label>Kilometre<input type="number" id="bakim-km" min="0" step="1" value="${esc(ed.km)}" placeholder="Örn. 125000"></label>
                        <label class="is-wide">Not (isteğe bağlı)<input type="text" id="bf-cm-not" value="${esc(ed.not)}" placeholder="Örn. 10.000 km periyodik bakım"></label>
                        <label class="is-wide">Yapıldığı / takıldığı yer (isteğe bağlı)<input type="text" id="bf-cm-yer" list="bf-cm-yer-list" value="${esc(ed.yer || '')}" placeholder="Örn. Karataş'ta takıldı — parça başka cariden alındıysa yazın"></label>
                        <datalist id="bf-cm-yer-list">${lists.cariler.map(c => `<option value="${esc(c.unvan)}"></option>`).join('')}</datalist>
                    </div>
                </section>
                <section class="bf-cm-section">
                    <h3><span>2</span>Kalemler <small>Her satırın carisini ayrı seçebilirsiniz</small></h3>
                    <div class="bf-cm-table-scroll">
                        <table class="bf-cm-lines">
                            <thead><tr><th>Tür</th><th>Açıklama</th><th>Adet</th><th>Birim fiyat</th><th>KDV</th><th>Cari (kime yazılacak)</th><th class="bf-cm-num">Tutar</th><th></th></tr></thead>
                            <tbody id="bf-cm-lines-body"></tbody>
                        </table>
                    </div>
                    <div class="bf-cm-lines-foot">
                        <div class="bf-cm-add">
                            <button type="button" class="btn-secondary" data-act="add-line" data-tur="İşçilik">${icon('wrench')}İşçilik ekle</button>
                            <button type="button" class="btn-secondary" data-act="add-line" data-tur="Parça">${icon('package')}Parça ekle</button>
                            <button type="button" class="btn-ghost" data-act="add-line">${icon('plus')}Diğer kalem</button>
                        </div>
                        <div class="bf-cm-totals" id="bf-cm-totals"></div>
                    </div>
                </section>
                <section class="bf-cm-section">
                    <h3><span>3</span>Ödeme <small>Cari bazında: vadeli ise cariye borç yazılır, ödendiyse kapanır</small></h3>
                    <div id="bf-cm-payments" class="bf-cm-payments"></div>
                    <div class="bf-cm-grid">
                        <label class="is-wide">Belge (fatura / fiş)${ed.dosya_url ? ` · <a href="${esc(ed.dosya_url)}" target="_blank" rel="noopener">mevcut belgeyi gör</a>` : ''}<input type="file" id="bf-cm-dosya" accept=".pdf,.jpg,.jpeg,.png"></label>
                    </div>
                </section>
                <p id="bf-cm-status" class="bf-cm-status" role="status"></p>
            </div>
            <footer class="bf-cm-foot">
                ${ed.id ? `<button type="button" class="btn-danger bf-cm-left" data-act="delete">${icon('trash-2')}Kaydı sil</button>` : ''}
                <button type="button" class="btn-secondary" data-cm-close>Vazgeç</button>
                <button type="button" class="btn-primary" data-act="save">${icon('check')}${ed.id ? 'Değişiklikleri kaydet' : 'Kaydet'}</button>
            </footer>`, true);

        renderLines();
        // Bakım planı / GPS kilometre alanları (yalnız yeni kayıtta)
        if (!ed.id && typeof window.prepareMaintenanceTrackingForm === 'function') {
            window.prepareMaintenanceTrackingForm().catch(e => setStatus(e.message, 'error'));
        }
        overlay.addEventListener('input', onBakimInput);
        overlay.addEventListener('change', onBakimChange);
        overlay.addEventListener('click', onBakimClick);
    }

    // Yalnız kalem tablosunu ve ödeme bölümünü yeniden çiz (üst alanlar, plan/GPS seçimi korunur)
    function renderLines() {
        const ed = bakim.ed;
        const body = document.getElementById('bf-cm-lines-body');
        if (!body) return;
        body.innerHTML = ed.lines.map((l, i) => lineRowHtml(l, i, ed.lines.length)).join('');
        renderPayments();
        paintIcons();
        const focus = ed.focusLine != null ? body.querySelector(`tr[data-line="${ed.focusLine}"] [data-field="aciklama"]`) : null;
        if (focus) focus.focus();
        ed.focusLine = null;
    }

    function captureHeader() {
        const ed = bakim.ed;
        const v = id => document.getElementById(id)?.value;
        ed.tarih = v('bakim-tarih') ?? ed.tarih;
        ed.arac_id = v('bakim-arac') ?? ed.arac_id;
        ed.islem_turu = v('bakim-tur') ?? ed.islem_turu;
        ed.km = v('bakim-km') ?? ed.km;
        ed.not = v('bf-cm-not') ?? ed.not;
        ed.yer = v('bf-cm-yer') ?? ed.yer;
    }

    function onBakimInput(event) {
        const field = event.target?.dataset?.field;
        const tr = event.target?.closest?.('tr[data-line]');
        if (!field || !tr || field === 'cari_id') return;
        const line = bakim.ed.lines[Number(tr.dataset.line)];
        if (!line) return;
        line[field] = event.target.value;
        const cell = tr.querySelector('[data-line-total]');
        if (cell) cell.textContent = money(lineTotals(line).toplam);
        // Ödeme satırlarındaki seçimler kaybolmasın diye yalnızca tutarları güncelle
        const gs = groups(bakim.ed.lines);
        document.querySelectorAll('#bf-cm-payments [data-pay]').forEach(row => {
            const g = gs.find(x => x.cari_id === row.dataset.pay);
            const el = row.querySelector('.bf-cm-pay-total');
            if (g && el) el.textContent = money(g.toplam);
        });
        if (!document.querySelector(`#bf-cm-payments [data-pay]`) || gs.length !== document.querySelectorAll('#bf-cm-payments [data-pay]').length) renderPayments();
        else {
            const total = sumLines(bakim.ed.lines);
            const t = document.getElementById('bf-cm-totals');
            if (t) t.innerHTML = `<span>Ara toplam <b>${money(total.net)}</b></span><span>KDV <b>${money(total.kdv)}</b></span><span class="is-grand">Genel toplam <b>${money(total.toplam)}</b></span>`;
        }
    }

    async function onBakimChange(event) {
        const target = event.target;
        const ed = bakim.ed;
        if (target.dataset.payField) {
            const key = target.closest('[data-pay]').dataset.pay;
            ed.pay[key] = ed.pay[key] || { mode: 'vadeli', kart_id: '' };
            ed.pay[key][target.dataset.payField] = target.value;
            if (target.dataset.payField === 'mode') renderPayments();
            return;
        }
        if (target.id === 'bakim-tur' && ed.lines.length === 1 && !ed.lines[0].aciklama && !num(ed.lines[0].birim_fiyat)) {
            ed.lines[0].tur = defaultLineType(target.value);
            const sel = document.querySelector('tr[data-line="0"] [data-field="tur"]');
            if (sel) sel.value = ed.lines[0].tur;
        }
        const field = target.dataset.field;
        const tr = target.closest('tr[data-line]');
        if (!field || !tr) return;
        const line = ed.lines[Number(tr.dataset.line)];
        if (field === 'cari_id' && target.value === '__new') {
            try {
                const id = await quickAddCari(line.tur === 'İşçilik' ? 'Tamirci' : 'Tedarikçi');
                line.cari_id = id || line.cari_id;
            } catch (error) { setStatus(error.message || String(error), 'error'); }
            renderLines();
            return;
        }
        line[field] = target.value;
        if (field === 'cari_id' || field === 'kdv_orani' || field === 'tur') onBakimInput(event);
        if (field === 'cari_id') renderPayments();
    }

    function onBakimClick(event) {
        const btn = event.target.closest('[data-act]');
        if (!btn || bakim.busy) return;
        const ed = bakim.ed;
        const act = btn.dataset.act;
        if (act === 'add-line') {
            const last = ed.lines[ed.lines.length - 1];
            ed.lines.push(emptyLine(last?.cari_id || '', btn.dataset.tur || 'Diğer'));
            ed.focusLine = ed.lines.length - 1;
            renderLines();
        } else if (act === 'remove-line') {
            ed.lines.splice(Number(btn.dataset.index), 1);
            renderLines();
        } else if (act === 'save') {
            runBusy(btn, saveBakim);
        } else if (act === 'delete') {
            runBusy(btn, () => deleteBakim(ed.id, true));
        }
    }

    async function runBusy(btn, fn) {
        bakim.busy = true;
        btn.disabled = true;
        setStatus('Kaydediliyor…');
        try { await fn(); } catch (error) {
            console.error(error);
            setStatus(error.message || String(error), 'error');
            notify(error.message || 'İşlem tamamlanamadı.', 'error');
        } finally {
            bakim.busy = false;
            if (document.body.contains(btn)) btn.disabled = false;
        }
    }

    async function writeBakim(id, payload) {
        const run = body => id
            ? sb().from('arac_bakimlari').update(body).eq('id', id).select()
            : sb().from('arac_bakimlari').insert([body]).select();
        let { data, error } = await run(payload);
        let hint = '';
        if (error && isMissingColumn(error, 'kalemler')) {
            const { kalemler, ...rest } = payload;
            ({ data, error } = await run(rest));
            hint = KALEM_HINT;
        }
        if (error) throw error;
        return { row: data?.[0] || { id }, hint };
    }

    async function applyPayment({ bakimId, cariId, amount, tarih, islemTuru, summary, pay, links }) {
        const mode = PAY_MODES[pay.mode] ? pay.mode : 'vadeli';
        const tag = BAKIM_TAG(bakimId);
        const odeme = links?.odemeler?.[0];
        const kart = links?.kartlar?.[0];
        // Cari ödemesi: ödendiyse cari kapanır
        if (cariId && mode !== 'vadeli' && amount > 0) {
            const body = { cari_id: cariId, tarih, odeme_turu: PAY_MODES[mode].odeme_turu, tutar: amount, aciklama: `[${islemTuru}] Otomatik ödeme · ${summary.slice(0, 80)} ${tag}` };
            if (odeme) await must(sb().from('cari_odemeler').update(body).eq('id', odeme.id));
            else await must(sb().from('cari_odemeler').insert([body]));
        } else if (odeme) {
            await must(sb().from('cari_odemeler').delete().eq('id', odeme.id));
        }
        // Kredi kartı harcaması: kartın carisi borçlanır
        if (mode === 'kart' && amount > 0) {
            if (!pay.kart_id) throw new Error('Kredi kartıyla ödenen kalemler için kart seçin.');
            const body = { kart_id: pay.kart_id, islem_tarihi: tarih, taksit_sayisi: 1, toplam_tutar: amount, aciklama: `[BAKIM/PARÇA] ${summary.slice(0, 60)} ${tag}` };
            if (kart) await must(sb().from('kredi_karti_islemleri').update(body).eq('id', kart.id));
            else await must(sb().from('kredi_karti_islemleri').insert([body]));
        } else if (kart) {
            await must(sb().from('kredi_karti_islemleri').delete().eq('id', kart.id));
        }
    }

    async function saveBakim() {
        captureHeader();
        const ed = bakim.ed;
        if (!ed.tarih) throw new Error('Tarih girin.');
        if (!ed.arac_id) throw new Error('Araç seçin.');
        const lines = ed.lines
            .map(l => ({ tur: l.tur, aciklama: String(l.aciklama || '').trim(), miktar: num(l.miktar), birim_fiyat: Math.abs(num(l.birim_fiyat)), kdv_orani: num(l.kdv_orani), cari_id: l.cari_id && l.cari_id !== '__new' ? String(l.cari_id) : '' }))
            .filter(l => l.aciklama || l.birim_fiyat);
        if (!lines.length) throw new Error('En az bir kalem girin.');
        if (lines.some(l => l.miktar <= 0)) throw new Error('Kalem adetleri sıfırdan büyük olmalı.');
        const gs = groups(lines);
        for (const g of gs) {
            const p = ed.pay[g.cari_id] || { mode: g.cari_id ? 'vadeli' : 'nakit' };
            if (p.mode === 'kart' && !p.kart_id) throw new Error(`${g.cari_id ? cariName(g.cari_id) : 'Carisiz kalemler'} için kredi kartını seçin.`);
        }

        // Bakım planı / GPS kilometre alanları
        const km = ed.km === '' || ed.km == null ? null : num(ed.km);
        let tracking = { km };
        if (!ed.id && typeof window.collectMaintenanceTrackingFields === 'function') {
            tracking = await window.collectMaintenanceTrackingFields();
        }

        const file = document.getElementById('bf-cm-dosya')?.files?.[0];
        let dosya_url = ed.dosya_url || null;
        if (file && typeof window.uploadDosya === 'function') dosya_url = await window.uploadDosya(file, 'bakimlar');

        const not = String(ed.not || '').trim();
        const yer = String(ed.yer || '').trim().slice(0, 120);
        const hints = new Set();
        // Düzenlemede asıl satır, kendi carisinin grubunu (yoksa ilk grubu) taşır
        let ownIndex = 0;
        if (ed.id) {
            const i = gs.findIndex(g => g.cari_id === String(ed.row.cari_id || ''));
            ownIndex = i >= 0 ? i : 0;
        }
        for (let i = 0; i < gs.length; i += 1) {
            const g = gs[i];
            const summary = lineSummary(g.lines);
            const payload = {
                islem_tarihi: ed.tarih, arac_id: ed.arac_id, islem_turu: ed.islem_turu,
                cari_id: g.cari_id || null,
                aciklama: [not, yer ? YER_PREFIX + yer : '', summary].filter(Boolean).join(' · '),
                toplam_tutar: g.toplam,
                dosya_url,
                kalemler: g.lines.map(({ cari_id, ...k }) => (yer ? { ...k, yer } : k))
            };
            const isOwn = ed.id && i === ownIndex;
            if (isOwn) {
                payload.km = km;
            } else if (ed.id) {
                Object.assign(payload, { km, islem_zamani: ed.row.islem_zamani || null });
            } else {
                Object.assign(payload, tracking);
            }
            const { row, hint } = await writeBakim(isOwn ? ed.id : null, payload);
            if (hint) hints.add(hint);
            await applyPayment({
                bakimId: row.id, cariId: g.cari_id || null, amount: g.toplam, tarih: ed.tarih,
                islemTuru: ed.islem_turu, summary, pay: ed.pay[g.cari_id] || { mode: g.cari_id ? 'vadeli' : 'nakit' },
                links: isOwn ? ed.links : null
            });
        }
        // Asıl satırın carisi tamamen kalktıysa bile satır yukarıda güncellendi.
        await updateVehicleKm(ed.arac_id, km, ed.islem_turu);

        closeSheet();
        notify(ed.id ? 'Bakım kaydı güncellendi.' : `${gs.length > 1 ? gs.length + ' cariye ayrı ayrı ' : ''}bakım kaydı eklendi.`, 'success');
        if (hints.size) notify([...hints][0], 'info');
        bakim.ed = null;
        refreshAll();
    }

    async function updateVehicleKm(aracId, km, islemTuru) {
        if (!aracId) return;
        try {
            if (km) {
                const a = await must(sb().from('araclar').select('guncel_km').eq('id', aracId).maybeSingle());
                if (!a || km > (Number(a.guncel_km) || 0)) await sb().from('araclar').update({ guncel_km: km }).eq('id', aracId);
            }
            if (islemTuru === 'Yağ Değişimi') {
                const latest = await sb().from('arac_bakimlari').select('km').eq('arac_id', aracId).eq('islem_turu', 'Yağ Değişimi').not('km', 'is', null).order('islem_tarihi', { ascending: false }).limit(1);
                if (!latest.error && latest.data?.[0]?.km != null) await sb().from('araclar').update({ son_yag_km: latest.data[0].km }).eq('id', aracId);
            }
        } catch (error) { console.error('KM güncellenemedi:', error); }
    }

    async function deleteBakim(id, fromEditor) {
        const links = await findBakimLinks(id);
        const extra = links.odemeler.length || links.kartlar.length ? '\nBu kayda bağlı otomatik ödeme / kart harcaması da silinecek.' : '';
        if (!confirm(`Bu bakım kaydı silinsin mi?${extra}\nBu işlem geri alınamaz.`)) { if (fromEditor) setStatus(''); return; }
        for (const o of links.odemeler) await must(sb().from('cari_odemeler').delete().eq('id', o.id));
        for (const k of links.kartlar) await must(sb().from('kredi_karti_islemleri').delete().eq('id', k.id));
        await must(sb().from('arac_bakimlari').delete().eq('id', id));
        if (fromEditor) closeSheet();
        notify('Bakım kaydı silindi.', 'success');
        refreshAll();
    }

    // ── Bakım listesi ───────────────────────────────────────────────────
    let bakimRequest = 0;
    async function fetchBakimlar() {
        if (window.loadMaintenancePlans) window.loadMaintenancePlans();
        const tbody = document.getElementById('bakim-tbody');
        if (!tbody || !sb()) return;
        const request = ++bakimRequest;
        try {
            let query = sb().from('arac_bakimlari').select('*, araclar:araclar(plaka, guncel_km, mulkiyet_durumu), cariler:cariler(unvan)').order('islem_tarihi', { ascending: false });
            const ay = document.getElementById('filter-bakim-ay')?.value;
            if (ay) {
                const [y, m] = ay.split('-');
                query = query.gte('islem_tarihi', `${y}-${m}-01`).lte('islem_tarihi', `${y}-${m}-${pad(new Date(Number(y), Number(m), 0).getDate())}`);
            }
            const [data, odemeler, kartlar] = await Promise.all([
                must(query),
                safe(sb().from('cari_odemeler').select('aciklama, odeme_turu').ilike('aciklama', '%Bakım ID:%')),
                safe(sb().from('kredi_karti_islemleri').select('aciklama').ilike('aciklama', '%Bakım ID:%'))
            ]);
            if (request !== bakimRequest) return;
            const idOf = text => (String(text || '').match(/Bakım ID:\s*([\w-]+)/) || [])[1];
            const paid = new Map();
            odemeler.forEach(o => { const id = idOf(o.aciklama); if (id) paid.set(id, o.odeme_turu || 'Ödendi'); });
            kartlar.forEach(k => { const id = idOf(k.aciklama); if (id) paid.set(id, 'Kredi Kartı'); });

            const rows = data || [];
            let total = 0, monthCount = 0;
            const now = new Date();
            const monthKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
            let vadeli = 0;
            tbody.innerHTML = rows.length ? rows.map(b => {
                const tutar = Number(b.toplam_tutar) || 0;
                total += tutar;
                if (String(b.islem_tarihi || '').startsWith(monthKey)) monthCount += 1;
                const kalemler = parseKalemler(b.kalemler);
                const payState = paid.get(String(b.id));
                const isVadeli = b.cari_id && !payState;
                if (isVadeli) vadeli += tutar;
                const status = !b.cari_id ? (payState ? `<span class="bf-cm-chip is-ok">${esc(payState)}</span>` : '<span class="bf-cm-chip">Cari yok</span>')
                    : payState ? `<span class="bf-cm-chip is-ok">${icon('check')}Ödendi · ${esc(payState)}</span>` : `<span class="bf-cm-chip is-warn">${icon('clock')}Vadeli · cariye borç</span>`;
                const yer = kalemYer(b.kalemler);
                const search = [b.araclar?.plaka, b.islem_turu, b.aciklama, b.cariler?.unvan, yer].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR');
                return `<tr class="maintenance-row bf-cm-row" data-maintenance-search="${esc(search)}" data-maintenance-ownership="${esc(b.araclar?.mulkiyet_durumu || '')}" data-maintenance-status="${b.km != null ? 'has-km' : 'no-km'}" data-maintenance-cost="${tutar}" data-maintenance-vehicle="${esc(b.arac_id || b.id)}" data-bakim-id="${esc(b.id)}">
                    <td data-label="Tarih"><span class="bf-cm-date">${esc(trDate(b.islem_tarihi))}</span></td>
                    <td data-label="Araç"><strong class="bf-cm-plate">${esc(b.araclar?.plaka || '—')}</strong><small>${b.km != null ? Number(b.km).toLocaleString('tr-TR') + ' km' : 'KM girilmemiş'}</small></td>
                    <td data-label="İşlem"><strong>${esc(b.islem_turu || 'Bakım')}</strong><small>${esc(kalemler ? lineSummary(kalemler) : (b.aciklama || 'Açıklama yok'))}</small>${kalemler && kalemler.length > 1 ? `<small class="bf-cm-faint">${kalemler.length} kalem</small>` : ''}${yer ? `<small class="bf-cm-faint">${icon('map-pin')}Yapıldığı yer: ${esc(yer)}</small>` : ''}</td>
                    <td data-label="Cari"><strong>${esc(b.cariler?.unvan || '—')}</strong>${status}</td>
                    <td data-label="Tutar" class="bf-cm-num"><strong>${money(tutar)}</strong></td>
                    <td data-label="İşlemler" class="bf-cm-actions">
                        ${b.dosya_url ? `<a href="${esc(b.dosya_url)}" target="_blank" rel="noopener" class="bf-cm-icon-btn" title="Belgeyi gör" aria-label="Belgeyi gör">${icon('paperclip')}</a>` : ''}
                        <button type="button" class="bf-cm-icon-btn" data-bakim-edit="${esc(b.id)}" title="Düzenle" aria-label="Bakım kaydını düzenle">${icon('pencil')}</button>
                        <button type="button" class="bf-cm-icon-btn is-danger" data-bakim-delete="${esc(b.id)}" title="Sil" aria-label="Bakım kaydını sil">${icon('trash-2')}</button>
                    </td>
                </tr>`;
            }).join('') : `<tr><td colspan="6"><div class="bf-cm-empty">${icon('wrench')}<strong>Bu dönemde bakım kaydı yok</strong><p>Servis, parça veya yağ değişimini kalem kalem ekleyin.</p><button type="button" class="btn-primary" onclick="window.openBakimKaydi()">${icon('plus')}Bakım / parça ekle</button></div></td></tr>`;

            const set = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
            set('bakim-summary-count', rows.length);
            set('bakim-summary-month', monthCount);
            set('bakim-summary-cost', money(total));
            set('bakim-summary-vadeli', money(vadeli));
            set('ozet-bakim', money(total));
            set('ozet-bakim-adet', rows.length);
            if (window.filterMaintenanceRecords) window.filterMaintenanceRecords();
            paintIcons();
        } catch (error) {
            console.error(error);
            tbody.innerHTML = `<tr><td colspan="6"><div class="bf-cm-empty is-error">${icon('triangle-alert')}<strong>Bakım kayıtları yüklenemedi</strong><p>${esc(error.message || 'Bağlantıyı kontrol edip tekrar deneyin.')}</p></div></td></tr>`;
            paintIcons();
        }
    }

    // ════════════════════════════════════════════════════════════════════
    // SİGORTA / POLİÇE
    // ════════════════════════════════════════════════════════════════════
    const police = { ed: null, busy: false };
    const POLICE_TAG = id => `[POLİÇE ID: ${id}]`;
    const policeLabel = tur => (POLICE_TURLERI.find(([v]) => v === tur) || [null, tur || 'Sigorta'])[1];

    async function findPoliceLinks(id) {
        const [odemeler, kartlar] = await Promise.all([
            safe(sb().from('cari_odemeler').select('id, cari_id, odeme_turu, tutar').ilike('aciklama', `%${POLICE_TAG(id)}%`)),
            safe(sb().from('kredi_karti_islemleri').select('id, kart_id, toplam_tutar, taksit_sayisi').ilike('aciklama', `%${POLICE_TAG(id)}%`))
        ]);
        return { odemeler, kartlar };
    }

    async function openPolice(options = {}) {
        if (!sb()) return;
        useInline(options);
        openSheet(`${header('Sigorta / Poliçe', 'Yükleniyor…')}<div class="bf-cm-body"><p class="bf-cm-muted">Bilgiler hazırlanıyor…</p></div>`);
        try {
            await loadLists();
            let ed;
            if (options.id) {
                const row = await must(sb().from('arac_policeler').select('*').eq('id', options.id).maybeSingle());
                if (!row) throw new Error('Poliçe bulunamadı.');
                const links = await findPoliceLinks(row.id);
                const odeme = links.odemeler[0], kart = links.kartlar[0];
                ed = {
                    id: row.id, row, links,
                    arac_id: row.arac_id || '', police_turu: row.police_turu || 'Trafik', cari_id: row.cari_id || '',
                    baslangic: isoDate(row.baslangic_tarihi), bitis: isoDate(row.bitis_tarihi),
                    tutar: row.toplam_tutar ?? '', taksit: row.taksit_sayisi || 1, aciklama: row.aciklama || '',
                    mode: kart ? 'kart' : odeme ? (/nakit/i.test(odeme.odeme_turu || '') ? 'nakit' : 'havale') : 'vadeli',
                    kart_id: kart?.kart_id || '', dosya_url: row.dosya_url || null
                };
            } else {
                const start = today();
                const end = new Date(); end.setFullYear(end.getFullYear() + 1);
                ed = {
                    id: null, row: null, links: null, arac_id: options.aracId || '', police_turu: options.tur || 'Trafik', cari_id: options.cariId || '',
                    baslangic: start, bitis: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`,
                    tutar: '', taksit: 1, aciklama: '', mode: 'vadeli', kart_id: '', dosya_url: null
                };
            }
            police.ed = ed;
            renderPolice();
        } catch (error) {
            openSheet(`${header('Sigorta / Poliçe', 'Açılamadı')}<div class="bf-cm-body"><p class="bf-cm-error">${esc(error.message || error)}</p></div><footer class="bf-cm-foot"><button type="button" class="btn-secondary" data-cm-close>Kapat</button></footer>`);
        }
    }

    function renderPolice() {
        const ed = police.ed;
        const taksitTutar = num(ed.tutar) && num(ed.taksit) > 1 ? ` · aylık ${money(num(ed.tutar) / num(ed.taksit))}` : '';
        const modes = Object.entries(PAY_MODES).filter(([k]) => ed.cari_id || k !== 'vadeli');
        if (!ed.cari_id && ed.mode === 'vadeli') ed.mode = 'nakit';
        const overlay = openSheet(`
            ${header('Sigorta / Poliçe', ed.id ? 'Poliçeyi düzenle' : 'Yeni poliçe', 'Poliçe primi acente carisine yazılır; ödendiyse cari kapanır.')}
            <div class="bf-cm-body">
                <section class="bf-cm-section">
                    <h3><span>1</span>Poliçe</h3>
                    <div class="bf-cm-grid">
                        <label>Araç<select data-p="arac_id">${aracOptions(ed.arac_id)}</select></label>
                        <label>Poliçe türü<select data-p="police_turu">${[...POLICE_TURLERI, ...(POLICE_TURLERI.some(([v]) => v === ed.police_turu) ? [] : [[ed.police_turu, ed.police_turu]])].map(([v, l]) => `<option value="${esc(v)}" ${v === ed.police_turu ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
                        <label class="is-wide">Acente / sigorta şirketi (cari)<select data-p="cari_id">${cariOptions(ed.cari_id, ['sigorta', 'acente'])}</select></label>
                        <label>Başlangıç<input type="date" data-p="baslangic" value="${esc(ed.baslangic)}"></label>
                        <label>Bitiş<input type="date" data-p="bitis" value="${esc(ed.bitis)}"></label>
                    </div>
                </section>
                <section class="bf-cm-section">
                    <h3><span>2</span>Prim ve ödeme</h3>
                    <div class="bf-cm-grid">
                        <label>Prim tutarı (₺)<input type="number" min="0" step="0.01" data-p="tutar" value="${esc(ed.tutar)}" placeholder="0,00"></label>
                        <label>Taksit sayısı<input type="number" min="1" step="1" data-p="taksit" value="${esc(ed.taksit)}"></label>
                        <label>Ödeme durumu<select data-p="mode">${modes.map(([k, v]) => `<option value="${k}" ${ed.mode === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
                        ${ed.mode === 'kart' ? `<label>Kredi kartı<select data-p="kart_id">${kartOptions(ed.kart_id)}</select></label>` : ''}
                        <label class="is-wide">Not<input type="text" data-p="aciklama" value="${esc(ed.aciklama)}" placeholder="İsteğe bağlı"></label>
                        <label class="is-wide">Poliçe belgesi${ed.dosya_url ? ` · <a href="${esc(ed.dosya_url)}" target="_blank" rel="noopener">mevcut belgeyi gör</a>` : ''}<input type="file" id="bf-cm-dosya" accept=".pdf,.jpg,.jpeg,.png"></label>
                    </div>
                    <p class="bf-cm-summary" id="bf-cm-police-summary">Toplam ${money(num(ed.tutar))}${taksitTutar}${ed.cari_id ? ` · ${esc(cariName(ed.cari_id))}` : ''}</p>
                </section>
                <p id="bf-cm-status" class="bf-cm-status" role="status"></p>
            </div>
            <footer class="bf-cm-foot">
                ${ed.id ? `<button type="button" class="btn-danger bf-cm-left" data-act="delete">${icon('trash-2')}Poliçeyi sil</button>` : ''}
                <button type="button" class="btn-secondary" data-cm-close>Vazgeç</button>
                <button type="button" class="btn-primary" data-act="save">${icon('check')}${ed.id ? 'Değişiklikleri kaydet' : 'Kaydet'}</button>
            </footer>`);
        overlay.addEventListener('input', event => {
            const key = event.target.dataset.p;
            if (!key) return;
            ed[key] = event.target.value;
            const s = document.getElementById('bf-cm-police-summary');
            if (s && (key === 'tutar' || key === 'taksit')) {
                const ay = num(ed.tutar) && num(ed.taksit) > 1 ? ` · aylık ${money(num(ed.tutar) / num(ed.taksit))}` : '';
                s.textContent = `Toplam ${money(num(ed.tutar))}${ay}${ed.cari_id ? ' · ' + cariName(ed.cari_id) : ''}`;
            }
        });
        overlay.addEventListener('change', async event => {
            const key = event.target.dataset.p;
            if (!key) return;
            if (key === 'cari_id' && event.target.value === '__new') {
                try { ed.cari_id = (await quickAddCari('Sigorta Acentesi')) || ed.cari_id; } catch (error) { setStatus(error.message, 'error'); }
                renderPolice();
                return;
            }
            ed[key] = event.target.value;
            if (key === 'mode' || key === 'cari_id') renderPolice();
        });
        overlay.addEventListener('click', event => {
            const btn = event.target.closest('[data-act]');
            if (!btn || police.busy) return;
            const run = async fn => {
                police.busy = true; btn.disabled = true; setStatus('Kaydediliyor…');
                try { await fn(); } catch (error) { console.error(error); setStatus(error.message || String(error), 'error'); notify(error.message || 'İşlem tamamlanamadı.', 'error'); }
                finally { police.busy = false; if (document.body.contains(btn)) btn.disabled = false; }
            };
            if (btn.dataset.act === 'save') run(savePolice);
            if (btn.dataset.act === 'delete') run(() => deletePolice(ed.id, true));
        });
    }

    async function savePolice() {
        const ed = police.ed;
        if (!ed.arac_id) throw new Error('Araç seçin.');
        if (!ed.bitis) throw new Error('Bitiş tarihi girin.');
        const tutar = round2(Math.abs(num(ed.tutar)));
        const taksit = Math.max(1, parseInt(ed.taksit, 10) || 1);
        if (ed.mode === 'kart' && !ed.kart_id) throw new Error('Kredi kartını seçin.');
        const file = document.getElementById('bf-cm-dosya')?.files?.[0];
        let dosya_url = ed.dosya_url || null;
        if (file && typeof window.uploadDosya === 'function') dosya_url = await window.uploadDosya(file, 'policeler');

        const payload = {
            arac_id: ed.arac_id, cari_id: ed.cari_id || null, police_turu: ed.police_turu,
            baslangic_tarihi: ed.baslangic || null, bitis_tarihi: ed.bitis || null,
            toplam_tutar: tutar, taksit_sayisi: taksit, dosya_url, aciklama: String(ed.aciklama || '').trim() || null
        };
        const write = body => ed.id
            ? sb().from('arac_policeler').update(body).eq('id', ed.id).select()
            : sb().from('arac_policeler').insert([body]).select();
        let { data, error } = await write(payload);
        if (error && isMissingColumn(error, 'aciklama')) {
            const { aciklama, ...rest } = payload;
            ({ data, error } = await write(rest));
        }
        if (error) throw error;
        const id = data?.[0]?.id || ed.id;

        // Araç kartındaki bitiş tarihleri
        const tur = String(ed.police_turu).toLocaleLowerCase('tr-TR');
        const field = tur.includes('kasko') ? 'kasko_bitis' : tur.includes('koltuk') ? 'koltuk_bitis' : (tur.includes('trafik') || tur.includes('sigort') || tur.includes('zorunlu')) ? 'sigorta_bitis' : null;
        if (field) {
            const { error: e } = await sb().from('araclar').update({ [field]: ed.bitis }).eq('id', ed.arac_id);
            if (e) console.error('Araç bitiş tarihi güncellenemedi:', e);
        }

        // Ödeme kayıtları
        const links = ed.id ? ed.links : { odemeler: [], kartlar: [] };
        const plaka = lists.araclar.find(a => String(a.id) === String(ed.arac_id))?.plaka || '';
        const text = `[${policeLabel(ed.police_turu)}] ${plaka} - ${cariName(ed.cari_id) || 'Acente yok'} - ${taksit} taksit ${POLICE_TAG(id)}`;
        const tarih = ed.baslangic || today();
        const odeme = links.odemeler[0], kart = links.kartlar[0];
        if (ed.cari_id && ed.mode !== 'vadeli' && tutar > 0) {
            const body = { cari_id: ed.cari_id, tarih, odeme_turu: PAY_MODES[ed.mode].odeme_turu, tutar, aciklama: text };
            if (odeme) await must(sb().from('cari_odemeler').update(body).eq('id', odeme.id));
            else await must(sb().from('cari_odemeler').insert([body]));
        } else if (odeme) {
            await must(sb().from('cari_odemeler').delete().eq('id', odeme.id));
        }
        if (ed.mode === 'kart' && tutar > 0) {
            const body = { kart_id: ed.kart_id, islem_tarihi: tarih, taksit_sayisi: taksit, toplam_tutar: tutar, aciklama: text };
            if (kart) await must(sb().from('kredi_karti_islemleri').update(body).eq('id', kart.id));
            else await must(sb().from('kredi_karti_islemleri').insert([body]));
        } else if (kart) {
            await must(sb().from('kredi_karti_islemleri').delete().eq('id', kart.id));
        }

        closeSheet();
        notify(ed.id ? 'Poliçe güncellendi.' : 'Poliçe eklendi.', 'success');
        police.ed = null;
        refreshAll();
    }

    async function deletePolice(id, fromEditor) {
        const links = await findPoliceLinks(id);
        const extra = links.odemeler.length || links.kartlar.length ? '\nBu poliçeye bağlı ödeme / kart harcaması da silinecek.' : '';
        if (!confirm(`Bu poliçe silinsin mi?${extra}\nBu işlem geri alınamaz.`)) { if (fromEditor) setStatus(''); return; }
        for (const o of links.odemeler) await must(sb().from('cari_odemeler').delete().eq('id', o.id));
        for (const k of links.kartlar) await must(sb().from('kredi_karti_islemleri').delete().eq('id', k.id));
        await must(sb().from('arac_policeler').delete().eq('id', id));
        if (fromEditor) closeSheet();
        notify('Poliçe silindi.', 'success');
        refreshAll();
    }

    // ── Poliçe listesi ──────────────────────────────────────────────────
    const policeFilter = { tur: 'HEPSİ', durum: '', q: '' };
    let policeRows = [];
    let policeRequest = 0;

    function policeState(p) {
        const end = Date.parse(isoDate(p.bitis_tarihi));
        if (!Number.isFinite(end)) return { key: 'unknown', label: 'Tarih yok', cls: '' };
        const days = Math.ceil((end - Date.parse(today())) / 86400000);
        if (days < 0) return { key: 'expired', label: 'Süresi doldu', cls: 'is-danger', days };
        if (days <= 30) return { key: 'soon', label: `${days} gün kaldı`, cls: 'is-warn', days };
        return { key: 'active', label: 'Geçerli', cls: 'is-ok', days };
    }

    function renderPoliceRows() {
        const tbody = document.getElementById('police-tbody');
        if (!tbody) return;
        const q = policeFilter.q.toLocaleLowerCase('tr-TR');
        const tur = policeFilter.tur === 'HEPSİ' ? '' : policeFilter.tur.replace(' Sigortası', '').toLocaleLowerCase('tr-TR');
        const rows = policeRows.filter(p => {
            const st = policeState(p);
            if (tur && !String(p.police_turu || '').toLocaleLowerCase('tr-TR').includes(tur)) return false;
            if (policeFilter.durum && st.key !== policeFilter.durum) return false;
            if (q && ![p.araclar?.plaka, p.police_turu, p.cariler?.unvan, p.aciklama].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(q)) return false;
            return true;
        });
        const thead = document.getElementById('police-thead');
        if (thead) thead.innerHTML = '<tr><th>Araç</th><th>Poliçe</th><th>Acente (cari)</th><th>Geçerlilik</th><th class="bf-cm-num">Prim</th><th class="bf-cm-actions">İşlemler</th></tr>';
        tbody.innerHTML = rows.length ? rows.map(p => {
            const st = policeState(p);
            const taksit = Number(p.taksit_sayisi) || 1;
            return `<tr class="bf-cm-row">
                <td data-label="Araç"><strong class="bf-cm-plate">${esc(p.araclar?.plaka || '—')}</strong></td>
                <td data-label="Poliçe"><strong>${esc(policeLabel(p.police_turu))}</strong>${p.aciklama ? `<small>${esc(p.aciklama)}</small>` : ''}</td>
                <td data-label="Acente"><strong>${esc(p.cariler?.unvan || '—')}</strong>${p.cari_id ? '' : '<small class="bf-cm-faint">Cari bağlı değil</small>'}</td>
                <td data-label="Geçerlilik"><span class="bf-cm-chip ${st.cls}">${esc(st.label)}</span><small>${esc(trDate(p.baslangic_tarihi))} – ${esc(trDate(p.bitis_tarihi))}</small></td>
                <td data-label="Prim" class="bf-cm-num"><strong>${money(p.toplam_tutar)}</strong><small>${taksit > 1 ? `${taksit} taksit · aylık ${money((Number(p.toplam_tutar) || 0) / taksit)}` : 'Peşin'}</small></td>
                <td data-label="İşlemler" class="bf-cm-actions">
                    ${p.dosya_url ? `<a href="${esc(p.dosya_url)}" target="_blank" rel="noopener" class="bf-cm-icon-btn" title="Poliçeyi gör" aria-label="Poliçe belgesini gör">${icon('paperclip')}</a>` : ''}
                    <button type="button" class="bf-cm-icon-btn" data-police-edit="${esc(p.id)}" title="Düzenle" aria-label="Poliçeyi düzenle">${icon('pencil')}</button>
                    <button type="button" class="bf-cm-icon-btn is-danger" data-police-delete="${esc(p.id)}" title="Sil" aria-label="Poliçeyi sil">${icon('trash-2')}</button>
                </td>
            </tr>`;
        }).join('') : `<tr><td colspan="6"><div class="bf-cm-empty">${icon('shield-check')}<strong>${policeRows.length ? 'Filtreye uyan poliçe yok' : 'Henüz poliçe yok'}</strong><p>Trafik, kasko ve koltuk poliçelerini acentesiyle birlikte ekleyin.</p><button type="button" class="btn-primary" onclick="window.openPoliceKaydi()">${icon('plus')}Poliçe ekle</button></div></td></tr>`;
        const set = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
        set('police-visible-count', rows.length);
        paintIcons();
    }

    async function fetchPoliceler() {
        const tbody = document.getElementById('police-tbody');
        if (!tbody || !sb()) return;
        const request = ++policeRequest;
        try {
            const data = await must(sb().from('arac_policeler').select('*, araclar:araclar(plaka), cariler:cariler(unvan)').order('bitis_tarihi', { ascending: true }));
            if (request !== policeRequest) return;
            policeRows = data || [];
            const states = policeRows.map(policeState);
            const active = policeRows.filter((_, i) => states[i].key === 'active' || states[i].key === 'soon');
            const soon = states.filter(s => s.key === 'soon').length;
            const expired = states.filter(s => s.key === 'expired').length;
            const activeTotal = active.reduce((s, p) => s + (Number(p.toplam_tutar) || 0), 0);
            const set = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
            set('police-stat-active', active.length);
            set('police-stat-soon', soon);
            set('police-stat-expired', expired);
            set('police-stat-total', money(activeTotal));
            // Eski özet alanları (başka ekranlar okuyabilir)
            set('ozet-police', money(activeTotal));
            set('ozet-police-count', active.length);
            const expEl = document.getElementById('ozet-police-expiring');
            set('ozet-police-expiring-count', soon);
            if (expEl) expEl.classList.toggle('hidden', soon === 0);
            renderPoliceRows();
        } catch (error) {
            console.error(error);
            tbody.innerHTML = `<tr><td colspan="6"><div class="bf-cm-empty is-error">${icon('triangle-alert')}<strong>Poliçeler yüklenemedi</strong><p>${esc(error.message || '')}</p></div></td></tr>`;
            paintIcons();
        }
    }

    function filterPoliceler(type) {
        policeFilter.tur = type || 'HEPSİ';
        window.currentPoliceFilter = policeFilter.tur;
        document.querySelectorAll('[data-police-filter]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.policeFilter === policeFilter.tur)));
        renderPoliceRows();
    }

    // ── Liste düğmeleri (olay devri) ────────────────────────────────────
    document.addEventListener('click', event => {
        const t = event.target.closest('[data-bakim-edit],[data-bakim-delete],[data-police-edit],[data-police-delete]');
        if (!t) return;
        event.preventDefault();
        event.stopPropagation();
        const fail = error => notify(error.message || 'İşlem tamamlanamadı.', 'error');
        // Cari kartındaki satırlar düzenlenirken form kartın içinde açılır.
        const host = (t.dataset.bakimEdit || t.dataset.policeEdit) && t.closest('#cari-hesap-overlay') && window.CariKart?.formHost ? window.CariKart.formHost() : null;
        if (t.dataset.bakimEdit) openBakim({ id: t.dataset.bakimEdit, ...(host || {}) });
        else if (t.dataset.bakimDelete) deleteBakim(t.dataset.bakimDelete, false).catch(fail);
        else if (t.dataset.policeEdit) openPolice({ id: t.dataset.policeEdit, ...(host || {}) });
        else if (t.dataset.policeDelete) deletePolice(t.dataset.policeDelete, false).catch(fail);
    });
    document.addEventListener('input', event => {
        if (event.target.id === 'police-search') { policeFilter.q = event.target.value.trim(); renderPoliceRows(); }
    });
    document.addEventListener('change', event => {
        if (event.target.id === 'police-durum') { policeFilter.durum = event.target.value; renderPoliceRows(); }
    });

    // ── Bağlantılar ─────────────────────────────────────────────────────
    window.openBakimKaydi = openBakim;
    window.openPoliceKaydi = openPolice;
    window.fetchBakimlar = fetchBakimlar;
    window.fetchPoliceler = fetchPoliceler;
    window.filterPoliceler = filterPoliceler;
    window.CariMerkezi = { openBakim, openPolice, deleteBakim, deletePolice, closeForm: closeSheet, groups, sumLines, lineSummary, parseKalemler };

    // Eski pencere başlıkları yeni ekranlara yönlenir; diğerleri aynen çalışır.
    const originalOpenModal = window.openModal;
    if (typeof originalOpenModal === 'function') {
        window.openModal = function (title, id = null, extra = null) {
            if (title === 'Yeni Bakım/Parça Kaydı') return openBakim({ cariId: id || '' });
            if (title === 'Yeni Poliçe Kaydı') return openPolice({ aracId: id || '' });
            if (title === 'Poliçe Düzenle' && id) return openPolice({ id });
            if (title === 'Yeni Fatura Kaydı' && id && window.CariKart?.open) return window.CariKart.open(id, null, { newKind: 'ALIS' });
            return originalOpenModal.apply(this, arguments);
        };
    }
}());
