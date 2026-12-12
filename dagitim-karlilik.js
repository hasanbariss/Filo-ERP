// Hakediş > Dağıtım Analizi — Kârlılık sekmesi
// Gelir: fabrikaya kesilen fatura (KDV hariç); fatura yoksa adet × fabrika fiyatı (tahmini).
// Taşeron ödemesi: hakediş adetleri × taşeron fiyatı (Kârlılık fiyatlarında girilmediyse hakedişteki araç fiyatı).
// Özmal gideri: aracın o ayki yakıtı (yakit_takip), çalıştığı fabrikalara adet payına göre bölünür.
// "Ödeme yok" işaretli taşeron aracı (ay + fabrika + araç): taşeron ödemesi 0 sayılır (karlilik_odeme_yok).
// Fiyatlar Dağıtım Analizi > Fiyatlar sekmesinde (karlilik_fiyatlari) tek yerden girilir; hakediş, cari, puantaj değişmez.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api.core;
    if (typeof window !== 'undefined') api.mount(window);
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const KALEMLER = ['tek', 'vardiya', 'cikis_8', 'giris_2030', 'mesai'];
    const KALEM_LABEL = { tek: 'Tek', vardiya: 'Vardiya', cikis_8: '8 Çıkışı', giris_2030: '20:30 Giriş', mesai: 'Mesai' };
    const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
    const ikey = (a, b) => a + '|' + b;
    const qtyOf = (r, k) => r[k + '_top'] || 0;                       // faturalanan adet (dağıtım)
    const paidOf = (r, k) => (r['hakedis_' + k] != null ? r['hakedis_' + k] : qtyOf(r, k)); // taşerona ödenen adet (hakediş)
    const unitsOf = r => KALEMLER.reduce((a, k) => a + qtyOf(r, k), 0);

    // Fiyat kaydı çözücü: (fabrika, ay, kalem) için gecerli_donem <= ay olan en son kayıt
    function priceResolver(list) {
        const by = new Map();
        (list || []).forEach(p => { if (!p || !p.musteri_id || !p.kalem || !p.gecerli_donem) return; const k = ikey(p.musteri_id, p.kalem); if (!by.has(k)) by.set(k, []); by.get(k).push(p); });
        by.forEach(a => a.sort((x, y) => y.gecerli_donem.localeCompare(x.gecerli_donem)));
        return (musteriId, donem, kalem) => { const a = by.get(ikey(musteriId, kalem)); return (a && a.find(p => p.gecerli_donem <= donem)) || null; };
    }
    // Satış (fabrika) fiyatı: faturayla aynı kural — satırın araca özel ya da fabrika fiyatı.
    // Hakediş araç fiyatı satış fiyatı sayılmaz. (fiyat_src olmayan eski satırlarda: liste > Dağıtım fiyatı)
    function salePrice(r, k, priceAt) {
        if (r.fiyat_src) { const src = r.fiyat_src[k]; return (src === 'ozel' || src === 'fabrika') && r[k + '_fiyat'] != null ? { v: r[k + '_fiyat'], src: src === 'ozel' ? 'dagitim' : 'liste' } : null; }
        const p = priceAt(r.musteri_id, r.donem, k);
        if (p && num(p.fabrika_fiyat) !== null) return { v: num(p.fabrika_fiyat), src: 'liste' };
        if ((k === 'tek' || k === 'vardiya') && (r.fiyat_kaynak === 'fabrika' || r.fiyat_kaynak === 'ozel') && r[k + '_fiyat'] != null) return { v: r[k + '_fiyat'], src: 'dagitim' };
        return null;
    }
    // Taşeron fiyatı: Kârlılık fiyatı > hakedişteki araç fiyatı
    function taseronPrice(r, k, priceAt, hakedisPrices) {
        const p = priceAt(r.musteri_id, r.donem, k);
        if (p && num(p.taseron_fiyat) !== null) return { v: num(p.taseron_fiyat), src: 'liste' };
        const h = hakedisPrices && hakedisPrices.get ? hakedisPrices.get(r.key) : null;
        const v = h ? num(h[k + '_fiyat']) : null;
        return v ? { v, src: 'hakedis' } : null;
    }

    // rows: Dağıtım Analizi satırları (önceki ay dahil). invoices: Map('musteri|donem' -> fatura). fuel: Map('arac|donem' -> TL)
    const noPayKey = (donem, musteriId, aracId) => donem + '|' + musteriId + '|' + aracId;
    function compute({ rows, prices, hakedisPrices, invoices, fuel, noPay }) {
        const priceAt = typeof prices === 'function' ? prices : priceResolver(prices);
        const live = (rows || []).filter(r => !r.gizli);
        const res = new Map();
        // Aracın aylık toplam adedi (yakıtı fabrikalara bölmek için)
        const carUnits = new Map();
        live.forEach(r => { const k = ikey(r.arac_id, r.donem); carUnits.set(k, (carUnits.get(k) || 0) + unitsOf(r)); });
        live.forEach(r => {
            const x = { gelirBek: 0, tasMaliyet: 0, yakit: 0, eksikSatis: [], eksikTas: [], tasKaynak: new Set(), odemeYok: false };
            const skipPay = r.owner === 'taseron' && !!(noPay && noPay.has && noPay.has(noPayKey(r.donem, r.musteri_id, r.arac_id)));
            x.odemeYok = skipPay;
            KALEMLER.forEach(k => {
                const q = qtyOf(r, k);
                if (q > 0) { const sp = salePrice(r, k, priceAt); if (sp) x.gelirBek += q * sp.v; else x.eksikSatis.push(k); }
                if (r.owner === 'taseron' && !skipPay) {
                    const pq = paidOf(r, k);
                    if (pq > 0) { const tp = taseronPrice(r, k, priceAt, hakedisPrices); if (tp) { x.tasMaliyet += pq * tp.v; x.tasKaynak.add(tp.src); } else x.eksikTas.push(k); }
                }
            });
            if (r.owner !== 'taseron' && fuel && fuel.get) {
                const f = fuel.get(ikey(r.arac_id, r.donem)) || 0, cu = carUnits.get(ikey(r.arac_id, r.donem)) || 0;
                if (f && cu) x.yakit = f * unitsOf(r) / cu;
            }
            res.set(r.key, x);
        });
        // Fatura varsa: faturanın KDV hariç tutarı, satırlara beklenen gelir payına (yoksa adet payına) göre dağıtılır
        const groups = new Map();
        live.forEach(r => { const k = ikey(r.musteri_id, r.donem); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
        groups.forEach((rs, k) => {
            const inv = invoices && invoices.get ? invoices.get(k) : null;
            const bek = rs.reduce((a, r) => a + res.get(r.key).gelirBek, 0);
            const units = rs.reduce((a, r) => a + unitsOf(r), 0);
            rs.forEach(r => {
                const x = res.get(r.key);
                if (inv) {
                    const w = bek > 0 ? x.gelirBek / bek : (units > 0 ? unitsOf(r) / units : 0);
                    x.gelir = (num(inv.ara_toplam) || 0) * w; x.kaynak = inv.durum === 'taslak' ? 'taslak' : 'fatura';
                } else { x.gelir = x.gelirBek; x.kaynak = 'tahmini'; }
            });
        });
        return res;
    }
    function zeroQty() { const q = {}; KALEMLER.forEach(k => { q[k] = 0; }); return q; }
    function sum(rows, res) {
        const side = () => ({ qty: zeroQty(), gelir: 0, maliyet: 0, arac: new Set(), odemeYok: new Set() });
        const t = { gelir: 0, gelirBek: 0, tasMaliyet: 0, yakit: 0, taseron: side(), ozmal: side(), diger: side(), kaynak: new Set(), eksikSatis: new Set(), eksikTas: new Set(), qty: zeroQty(), arac: new Set() };
        (rows || []).forEach(r => {
            const x = res.get(r.key); if (!x) return;
            const s = t[r.owner] || t.diger;
            t.gelir += x.gelir; t.gelirBek += x.gelirBek; t.tasMaliyet += x.tasMaliyet; t.yakit += x.yakit;
            s.gelir += x.gelir; s.maliyet += r.owner === 'taseron' ? x.tasMaliyet : x.yakit; s.arac.add(r.arac_id); t.arac.add(r.arac_id);
            if (x.odemeYok) s.odemeYok.add(r.arac_id);
            KALEMLER.forEach(k => { s.qty[k] += qtyOf(r, k); t.qty[k] += qtyOf(r, k); });
            t.kaynak.add(x.kaynak); x.eksikSatis.forEach(k => t.eksikSatis.add(k)); x.eksikTas.forEach(k => t.eksikTas.add(k));
        });
        t.kar = t.gelir - t.tasMaliyet - t.yakit;
        t.marj = t.gelir > 0 ? (t.kar / t.gelir) * 100 : 0;
        ['taseron', 'ozmal', 'diger'].forEach(o => { const s = t[o]; s.kar = s.gelir - s.maliyet; s.marj = s.gelir > 0 ? (s.kar / s.gelir) * 100 : 0; });
        return t;
    }
    // Rapor modeli (yazdır / PDF / Excel aynı yapıyı kullanır).
    // rows: rapora giren satırlar (seçili aylar, ekrandaki filtreler); prevRows: karşılaştırma için önceki ay satırları.
    const OWNER_ORDER = ['taseron', 'ozmal', 'diger'];
    function kaynakText(set) {
        if (!set || !set.size) return '';
        if (set.has('tahmini')) return set.size > 1 ? 'Kısmen tahmini' : 'Tahmini';
        if (set.has('taslak')) return set.size > 1 ? 'Fatura + taslak' : 'Taslak fatura';
        return 'Fatura';
    }
    function report({ rows, res, months, prevRows }) {
        const live = (rows || []).filter(r => !r.gizli && res.get(r.key));
        const T = sum(live, res);
        const byFab = new Map();
        live.forEach(r => { if (!byFab.has(r.musteri_id)) byFab.set(r.musteri_id, { id: r.musteri_id, ad: r.fabrika, rows: [] }); byFab.get(r.musteri_id).rows.push(r); });
        const fabs = Array.from(byFab.values()).map(f => {
            const t = sum(f.rows, res);
            const cars = new Map();
            f.rows.forEach(r => {
                const x = res.get(r.key);
                if (!cars.has(r.arac_id)) cars.set(r.arac_id, { id: r.arac_id, plaka: r.plaka || '', owner: r.owner, sahip: r.sahip || '', q: zeroQty(), gelir: 0, gider: 0, n: 0, nopay: 0, eksik: new Set() });
                const c = cars.get(r.arac_id);
                KALEMLER.forEach(k => { c.q[k] += qtyOf(r, k); });
                c.gelir += x.gelir; c.gider += r.owner === 'taseron' ? x.tasMaliyet : x.yakit; c.n += 1;
                if (x.odemeYok) c.nopay += 1;
                x.eksikSatis.concat(x.eksikTas).forEach(k => c.eksik.add(k));
            });
            const list = Array.from(cars.values()).map(c => Object.assign(c, {
                kar: c.gelir - c.gider, marj: c.gelir > 0 ? ((c.gelir - c.gider) / c.gelir) * 100 : 0,
                giderTuru: c.owner === 'taseron' ? (c.nopay && c.nopay === c.n ? 'Ödeme yok' : 'Taşeron ödemesi') : 'Yakıt',
                odemeYok: c.nopay ? (c.nopay === c.n ? 'Evet' : 'Kısmen') : ''
            })).sort((a, b) => OWNER_ORDER.indexOf(a.owner) - OWNER_ORDER.indexOf(b.owner) || b.kar - a.kar || String(a.plaka).localeCompare(String(b.plaka), 'tr'));
            return { id: f.id, ad: f.ad, t, kaynak: kaynakText(t.kaynak), cars: list };
        }).sort((a, b) => b.t.gelir - a.t.gelir || String(a.ad).localeCompare(String(b.ad), 'tr'));
        const monthly = (months || []).map(m => ({ donem: m, t: sum(live.filter(r => r.donem === m), res) })).filter(x => x.t.arac.size);
        let cmp = null;
        if (months && months.length && prevRows) {
            const last = months[months.length - 1];
            const prev = (function (ym) { const [y, mo] = ym.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; }(last));
            const all = live.concat((prevRows || []).filter(r => !r.gizli && res.get(r.key)));
            const cur = all.filter(r => r.donem === last), old = all.filter(r => r.donem === prev);
            const ids = new Map(); cur.concat(old).forEach(r => ids.set(r.musteri_id, r.fabrika));
            cmp = { last, prev, C: sum(cur, res), O: sum(old, res),
                fabs: Array.from(ids.entries()).map(([id, ad]) => ({ id, ad, c: sum(cur.filter(r => r.musteri_id === id), res), o: sum(old.filter(r => r.musteri_id === id), res) }))
                    .sort((a, b) => String(a.ad).localeCompare(String(b.ad), 'tr')) };
        }
        const warnings = fabs.filter(f => f.t.eksikSatis.size || f.t.eksikTas.size)
            .map(f => ({ fabrika: f.ad, satis: Array.from(f.t.eksikSatis), tas: Array.from(f.t.eksikTas) }));
        return { T, kaynak: kaynakText(T.kaynak), fabs, monthly, cmp, warnings };
    }
    const pctChange = (cur, old) => (old ? ((cur - old) / Math.abs(old)) * 100 : null);
    const core = { KALEMLER, KALEM_LABEL, priceResolver, salePrice, taseronPrice, compute, sum, unitsOf, noPayKey, report, kaynakText, pctChange };

    // =================== Ekran ===================
    function mount(win) {
        const UI = win.DagitimAnaliziUI;
        if (!UI || !UI.registerTab || typeof document === 'undefined') return;
        const doc = document;
        const S = { fuel: new Map(), noPay: new Set(), noPayOk: true, view: 'genel', open: new Set(), api: null, token: 0, busy: false, exportOpen: false, exporting: false, rp: loadRp() };
        const pctTxt = v => (v == null ? '' : (Math.round(Math.abs(v) * 10) / 10).toLocaleString('tr-TR'));
        // İşaretli yüzde: "%12,5" ya da "−%12,5"
        const pctS = v => (v == null ? '' : (v < 0 ? '−%' : '%') + pctTxt(v));
        // İşaretli tutar: "−₺1.250,00"
        const moneyS = (api, v) => (v < 0 ? '−' + api.money(-v) : api.money(v));

        function loadRp() {
            const d = { aylik: true, karsi: true, araclar: true, orient: 'portrait' };
            try { return Object.assign(d, JSON.parse(win.localStorage.getItem('dagitim.karlilik.rapor') || '{}')); } catch (e) { return d; }
        }
        function saveRp() { try { win.localStorage.setItem('dagitim.karlilik.rapor', JSON.stringify(S.rp)); } catch (e) { /* yoksay */ } }
        // ---------- Rapor (Yazdır / PDF / Excel) ----------
        function reportData(api) {
            const months = api.months();
            const res = calc(api);
            const all = scoped(api, true);
            const rows = all.filter(r => r.donem >= months[0]);
            const prevRows = all.filter(r => r.donem < months[0]);
            const model = report({ rows, res, months, prevRows });
            const fabSel = api.selectedFabrika(), cust = api.customers() || {};
            const owner = (api.opts() || {}).owner;
            const co = win.CompanyBranding && win.CompanyBranding.currentCompany;
            const meta = {
                title: 'Kârlılık Raporu', period: api.periodText(), from: months[0], to: months[months.length - 1],
                fabrikalar: fabSel ? ((cust[fabSel] || {}).ad || 'Seçili fabrika') : `Tümü (${model.fabs.length})`,
                araclar: `${owner ? api.L[owner] + ' · ' : ''}${model.T.arac.size} araç`,
                company: co ? (co.shortName || co.name || '') : '',
                monthLabel: api.monthLabel, monthShort: api.monthShort
            };
            return { model, meta };
        }
        async function runReport(api, kind) {
            const R = win.DagitimKarlilikRapor;
            if (!R) { api.notify('Rapor modülü yüklenemedi. Sayfayı yenileyin.', true); return; }
            if (S.exporting) return;
            const { model, meta } = reportData(api);
            if (!model.fabs.length) { api.notify('Rapora girecek kayıt yok.', true); return; }
            S.exporting = true; api.render();
            try {
                if (kind === 'print') api.printHtml(R.html(model, meta, S.rp));
                else if (kind === 'pdf') await R.pdf(model, meta, S.rp);
                else await R.excel(model, meta, S.rp);
            } catch (e) { console.error(e); api.notify((kind === 'excel' ? 'Excel' : 'PDF') + ' hazırlanamadı: ' + (e.message || e), true); }
            finally { S.exporting = false; api.render(); }
        }
        function exportPanel(api) {
            const multi = api.months().length > 1;
            const ck = (k, label, dis, hint) => `<label class="kr-ck${dis ? ' is-off' : ''}"><input type="checkbox" data-kr-rp="${k}" ${S.rp[k] && !dis ? 'checked' : ''} ${dis ? 'disabled' : ''}>${label}${hint ? `<small>${hint}</small>` : ''}</label>`;
            return `<div class="kr-export">
  <div class="kr-export-opts"><b>Rapora ekle</b>
    <label class="kr-ck is-off"><input type="checkbox" checked disabled>Özet ve fabrika tablosu</label>
    ${ck('aylik', 'Ay ay kârlılık', !multi, multi ? '' : '(birden fazla ay seçince)')}
    ${ck('karsi', 'Önceki ayla karşılaştırma')}
    ${ck('araclar', 'Araç listesi')}
  </div>
  <div class="kr-export-go">
    <div class="dg-seg kr-orient"><button type="button" data-kr-orient="portrait" class="${S.rp.orient !== 'landscape' ? 'is-active' : ''}">Dikey</button><button type="button" data-kr-orient="landscape" class="${S.rp.orient === 'landscape' ? 'is-active' : ''}">Yatay</button></div>
    <button type="button" class="dg-btn" data-kr-run="print" ${S.exporting ? 'disabled' : ''}>Yazdır</button>
    <button type="button" class="dg-btn" data-kr-run="pdf" ${S.exporting ? 'disabled' : ''}>PDF indir</button>
    <button type="button" class="dg-btn is-primary" data-kr-run="excel" ${S.exporting ? 'disabled' : ''}>Excel indir</button>
  </div>
  <p class="dg-muted">Rapor ekrandaki dönem, fabrika ve araç seçimine göre hazırlanır. Excel her zaman tüm sayfaları içerir (özet, aylık, karşılaştırma, araçlar).</p>
</div>`;
        }

        async function onData(api) {
            S.api = api;
            const months = api.months(); if (!months.length) return;
            const my = ++S.token;
            const first = api.core.prevMonth(months[0]), last = months[months.length - 1];
            const lp = last.split('-').map(Number);
            const end = `${last}-${String(new Date(lp[0], lp[1], 0).getDate()).padStart(2, '0')}`;
            const sb = api.sb();
            const [yk, ny] = await Promise.all([
                sb.from('yakit_takip').select('arac_id, tarih, toplam_tutar').gte('tarih', `${first}-01`).lte('tarih', end),
                sb.from('karlilik_odeme_yok').select('donem, musteri_id, arac_id').gte('donem', first).lte('donem', last)
            ]);
            if (win.DagitimFatura && win.DagitimFatura.whenLoaded) { try { await win.DagitimFatura.whenLoaded(); } catch (e) { /* faturasız devam */ } }
            if (my !== S.token) return; // daha yeni bir yükleme başladı
            S.fuel = new Map();
            if (!yk.error) (yk.data || []).forEach(y => { const k = ikey(y.arac_id, String(y.tarih).slice(0, 7)); S.fuel.set(k, (S.fuel.get(k) || 0) + (parseFloat(y.toplam_tutar) || 0)); });
            S.noPayOk = !ny.error;
            S.noPay = new Set(); if (!ny.error) (ny.data || []).forEach(n => S.noPay.add(noPayKey(n.donem, n.musteri_id, n.arac_id)));
        }
        const invoices = () => (win.DagitimFatura && win.DagitimFatura.invoices ? win.DagitimFatura.invoices() : new Map());
        function calc(api) { return compute({ rows: api.rows(), prices: api.priceList ? api.priceList() : [], hakedisPrices: api.hakedisPrices(), invoices: invoices(), fuel: S.fuel, noPay: S.noPay }); }
        // "Ödeme yok": seçili dönemdeki tüm aylarda bu fabrika + araç için aç/kapat
        async function toggleNoPay(api, musteriId, aracId) {
            if (S.busy) return;
            if (!S.noPayOk) { api.notify("Önce Supabase'de 20261212180000_karlilik_odeme_yok.sql dosyasını çalıştırın.", true); return; }
            const months = api.months();
            const donems = Array.from(new Set(api.rows().filter(r => r.musteri_id === musteriId && r.arac_id === aracId && months.includes(r.donem)).map(r => r.donem)));
            if (!donems.length) return;
            const allOn = donems.every(d => S.noPay.has(noPayKey(d, musteriId, aracId)));
            S.busy = true;
            try {
                const tb = api.sb().from('karlilik_odeme_yok');
                const res = allOn
                    ? await tb.delete().eq('musteri_id', musteriId).eq('arac_id', aracId).in('donem', donems)
                    : await tb.upsert(donems.filter(d => !S.noPay.has(noPayKey(d, musteriId, aracId))).map(d => ({ donem: d, musteri_id: musteriId, arac_id: aracId })), { onConflict: 'donem,musteri_id,arac_id' });
                if (res.error) { api.notify('Kaydedilemedi: ' + res.error.message, true); return; }
                donems.forEach(d => { const k = noPayKey(d, musteriId, aracId); allOn ? S.noPay.delete(k) : S.noPay.add(k); });
                api.notify(allOn ? 'Taşeron ödemesi tekrar hesaba katıldı' : 'Ödeme yok olarak işaretlendi');
            } finally { S.busy = false; api.render(); }
        }
        win.DagitimKarlilik = { core };

        function render(el, api) {
            if (!el) return;
            const { esc } = api;
            if (api.priceListOk && !api.priceListOk()) { el.innerHTML = `<div class="dg-empty is-error">Fiyat tablosu okunamadı. Supabase'de <b>20261212160000_karlilik_fiyatlari.sql</b> dosyasının çalıştırıldığından emin olun.<br><small>${esc(api.priceListErr ? api.priceListErr() : '')}</small></div>`; return; }
            const months = api.months(); if (!months.length) { el.innerHTML = ''; return; }
            const res = calc(api);
            const nav = `<div class="kr-nav"><div class="dg-seg">${[['genel', 'Kâr özeti'], ['karsi', 'Önceki ayla karşılaştır']].map(([v, l]) => `<button type="button" data-kr-view="${v}" class="${S.view === v ? 'is-active' : ''}">${l}</button>`).join('')}</div>
  <button type="button" class="dg-btn kr-export-btn${S.exportOpen ? ' is-active' : ''}" data-kr-export aria-expanded="${S.exportOpen}">${S.exporting ? 'Hazırlanıyor…' : 'Rapor al (PDF / Excel)'}</button></div>${S.exportOpen ? exportPanel(api) : ''}`;
            const body = S.view === 'karsi' ? viewKarsi(api, res) : viewGenel(api, res);
            el.innerHTML = nav + body;
        }

        // ---------- yardımcı görseller ----------
        const qtyText = (api, q, keys) => (keys || KALEMLER).filter(k => q[k] > 0).map(k => `<span>${KALEM_LABEL[k]} <b>${api.fmt(q[k])}</b></span>`).join('') || '<span class="dg-z">Dağıtım yok</span>';
        const delta = (api, cur, old, money) => {
            if (!old && !cur) return '<span class="dg-z">–</span>';
            if (!old) return '<span class="kr-d is-new">yeni</span>';
            const v = ((cur - old) / Math.abs(old)) * 100;
            if (Math.abs(v) < 0.05) return '<span class="kr-d">aynı</span>';
            return `<span class="kr-d ${v > 0 ? 'is-up' : 'is-down'}">${v > 0 ? '▲' : '▼'} ${pctS(Math.abs(v))}</span>`;
        };
        const kTag = t => (t.kaynak.has('tahmini') ? `<span class="kr-tag">${t.kaynak.size > 1 ? 'kısmen tahmini' : 'tahmini'}</span>` : t.kaynak.has('taslak') ? '<span class="kr-tag">taslak fatura</span>' : t.kaynak.size ? '<span class="kr-tag is-ok">faturadan</span>' : '');
        const sign = (api, v) => `<b class="${v < 0 ? 'kr-neg' : 'kr-pos'}">${moneyS(api, v)}</b>`;
        const scoped = (api, prev) => api.scopeRows(!!prev).filter(r => !r.gizli);

        // ---------- Genel bakış ----------
        function viewGenel(api, res) {
            const { esc, money, fmt } = api;
            const months = api.months();
            const rows = scoped(api).filter(r => r.donem >= months[0]);
            const T = sum(rows, res);
            const fabs = new Map();
            rows.forEach(r => { if (!fabs.has(r.musteri_id)) fabs.set(r.musteri_id, { id: r.musteri_id, ad: r.fabrika, rows: [] }); fabs.get(r.musteri_id).rows.push(r); });
            const list = Array.from(fabs.values()).map(f => Object.assign(f, { t: sum(f.rows, res) })).sort((a, b) => b.t.gelir - a.t.gelir || api.trCmp(a.ad, b.ad));
            const warn = list.filter(f => f.t.eksikSatis.size || f.t.eksikTas.size);
            const card = f => {
                const t = f.t, open = S.open.has(f.id);
                const side = (o, title) => {
                    const s = t[o]; if (!s.arac.size) return '';
                    const tas = o === 'taseron';
                    return `<div class="kr-side own-${o}">
  <div class="kr-side-h"><b>${title}</b><span>${s.arac.size} araç${tas && s.odemeYok.size ? ` · <em class="kr-nopay-n">${s.odemeYok.size} ödeme yok</em>` : ''}</span></div>
  <div class="kr-qty">${qtyText(api, s.qty)}</div>
  <dl><dt>Gelir payı</dt><dd>${money(s.gelir)}</dd>
      <dt>${tas ? 'Taşerona ödenen' : 'Yakıt gideri'}</dt><dd>${s.maliyet ? '−' + money(s.maliyet) : '<span class="dg-z">–</span>'}</dd>
      <dt>${tas ? 'Komisyon (kârımız)' : 'Kâr'}</dt><dd>${sign(api, s.kar)} <small>${pctS(s.marj)}</small></dd></dl>
</div>`;
                };
                const cars = open ? (() => {
                    const by = new Map();
                    f.rows.forEach(r => { const x = res.get(r.key); if (!x) return; if (!by.has(r.arac_id)) by.set(r.arac_id, { id: r.arac_id, plaka: r.plaka, owner: r.owner, q: {}, gelir: 0, maliyet: 0, nopay: 0, n: 0 }); const c = by.get(r.arac_id); KALEMLER.forEach(k => { c.q[k] = (c.q[k] || 0) + (r[k + '_top'] || 0); }); c.gelir += x.gelir; c.maliyet += r.owner === 'taseron' ? x.tasMaliyet : x.yakit; c.n += 1; if (x.odemeYok) c.nopay += 1; });
                    const ls = Array.from(by.values()).sort((a, b) => api.core.OWNER_ORDER.indexOf(a.owner) - api.core.OWNER_ORDER.indexOf(b.owner) || (b.gelir - b.maliyet) - (a.gelir - a.maliyet));
                    const costLabel = c => (c.owner === 'taseron' ? (c.nopay && c.nopay === c.n ? 'ödeme yok' : 'taşerona') : 'yakıt');
                    return `<div class="kr-cars"><div class="kr-car kr-car-head"><span>Araç</span><span>Gelir / gider</span><span>Kâr</span><span></span></div>${ls.map(c => `<div class="kr-car${c.nopay ? ' is-nopay' : ''}">
  <div><b>${esc(c.plaka)}</b> <span class="dg-own own-${c.owner}">${api.L[c.owner]}</span><div class="kr-qty is-small">${qtyText(api, c.q)}</div></div>
  <div class="kr-car-m"><span>${money(c.gelir)}</span><span class="dg-muted">${c.maliyet ? '−' + money(c.maliyet) : '₺0'} ${costLabel(c)}</span></div>
  <div class="kr-car-k">${sign(api, c.gelir - c.maliyet)}</div>
  <div class="kr-car-a">${c.owner === 'taseron' ? `<button type="button" class="kr-nopay${c.nopay ? ' is-on' : ''}" data-kr-nopay="${esc(f.id)}|${esc(c.id)}" title="${c.nopay ? 'Taşeron ödemesini tekrar hesaba kat' : 'Bu aracın hesabını kesmiyoruz: taşeron ödemesi 0 sayılsın'}">${c.nopay ? (c.nopay < c.n ? 'Kısmen ödeme yok' : '✓ Ödeme yok') : 'Ödeme yok'}</button>` : ''}</div>
</div>`).join('')}</div>`;
                })() : '';
                return `<article class="kr-card">
  <header><div><h4>${esc(f.ad)}</h4>${kTag(t)}</div><div class="kr-net"><small>Net kâr</small>${sign(api, t.kar)}<span>marj ${pctS(t.marj)}</span></div></header>
  <div class="kr-money"><div><small>Gelir</small><b>${money(t.gelir)}</b></div><div><small>Taşerona ödenen</small><b>${t.tasMaliyet ? '−' + money(t.tasMaliyet) : '–'}</b></div><div><small>Özmal yakıt</small><b>${t.yakit ? '−' + money(t.yakit) : '–'}</b></div></div>
  <div class="kr-sides">${side('taseron', 'Taşeron')}${side('ozmal', 'Özmal')}${side('diger', 'Diğer araç')}</div>
  ${t.eksikSatis.size ? `<p class="kr-warn">Fabrika fiyatı yok: ${Array.from(t.eksikSatis).map(k => KALEM_LABEL[k]).join(', ')} — bu adetler gelire eklenmedi. <button type="button" class="dg-link" data-kr-prices="1">Fiyat gir</button></p>` : ''}
  ${t.eksikTas.size ? `<p class="kr-warn">Taşeron fiyatı yok: ${Array.from(t.eksikTas).map(k => KALEM_LABEL[k]).join(', ')}</p>` : ''}
  <button type="button" class="kr-more" data-kr-open="${esc(f.id)}">${open ? '▾ Araçları gizle' : `▸ Araçları göster (${t.arac.size})`}</button>
  ${cars}
</article>`;
            };
            return `
<div class="dg-kpis kr-kpis">
  <div class="dg-kpi is-money"><small>Gelir</small><strong>${money(T.gelir)}</strong><span class="dg-split"><i>${T.kaynak.has('tahmini') ? (T.kaynak.size > 1 ? 'kısmen faturadan, kısmen tahmini' : 'tahmini (fatura yok)') : 'kesilen faturalardan (KDV hariç)'}</i></span></div>
  <div class="dg-kpi"><small>Taşerona ödenen</small><strong>${money(T.tasMaliyet)}</strong><span class="dg-split"><i>Komisyonumuz <b>${moneyS(api, T.taseron.kar)}</b> · ${pctS(T.taseron.marj)}</i></span></div>
  <div class="dg-kpi"><small>Özmal yakıt</small><strong>${money(T.yakit)}</strong><span class="dg-split"><i>Özmal kârı <b>${moneyS(api, T.ozmal.kar)}</b> · ${pctS(T.ozmal.marj)}</i></span></div>
  <div class="dg-kpi is-tek"><small>Net kâr</small><strong class="${T.kar < 0 ? 'kr-neg' : ''}">${moneyS(api, T.kar)}</strong><span class="dg-split"><i>marj <b>${pctS(T.marj)}</b></i><i>${fabs.size} fabrika · ${T.arac.size} araç</i></span></div>
</div>
${!S.noPayOk ? `<div class="kr-alert">"Ödeme yok" işareti için Supabase'de <b>20261212180000_karlilik_odeme_yok.sql</b> dosyasını çalıştırın.</div>` : ''}
${warn.length ? `<div class="kr-alert">${warn.length} fabrikada eksik fiyat var; o adetler hesaba girmiyor. <button type="button" class="dg-link" data-kr-prices="1">Fiyatları düzenle →</button></div>` : ''}
<div class="kr-grid">${list.map(card).join('') || '<div class="dg-empty">Bu filtrelerde kayıt yok</div>'}</div>
<details class="kr-how"><summary>Nasıl hesaplanıyor?</summary>
  <p><b>Gelir:</b> Fabrikaya fatura kesildiyse faturanın KDV hariç tutarı; kesilmediyse adet × fabrika fiyatı (tahmini).</p>
  <p><b>Taşerona ödenen:</b> Hakediş adetleri × taşeron fiyatı. Fiyatlar sekmesinde taşeron fiyatı girilmediyse hakedişteki araç fiyatı kullanılır. Araç listesinde "Ödeme yok" işaretlenen aracın ödemesi 0 sayılır.</p>
  <p><b>Özmal yakıt:</b> Aracın o ayki yakıtı, çalıştığı fabrikalara adet payına göre bölünür. Bakım, sigorta ve personel giderleri dahil değildir.</p>
  <p>Bu ekrandaki fiyatlar ve işaretler hakedişi, cariyi ve faturaları değiştirmez.</p>
</details>`;
        }

        // ---------- Geçen ayla karşılaştırma ----------
        function viewKarsi(api, res) {
            const { esc, money, fmt, monthLabel } = api;
            const months = api.months();
            const last = months[months.length - 1], prev = api.core.prevMonth(last);
            const rows = scoped(api, true);
            const cur = rows.filter(r => r.donem === last), old = rows.filter(r => r.donem === prev);
            const C = sum(cur, res), O = sum(old, res);
            const ids = new Map(); cur.concat(old).forEach(r => ids.set(r.musteri_id, r.fabrika));
            const keysIn = (a, b) => KALEMLER.filter(k => a.qty[k] || b.qty[k]);
            const line = (label, o, c, isMoney, neg) => `<tr><th>${label}</th><td>${isMoney ? money(o) : fmt(o)}</td><td><b>${isMoney ? money(c) : fmt(c)}</b></td><td>${neg ? delta(api, -c, -o) : delta(api, c, o)}</td></tr>`;
            const table = (c, o) => `<table class="kr-cmp"><thead><tr><th></th><th>${esc(api.monthShort(prev))}</th><th>${esc(api.monthShort(last))}</th><th>Değişim</th></tr></thead><tbody>
  ${keysIn(c, o).map(k => line(KALEM_LABEL[k], o.qty[k], c.qty[k])).join('')}
  <tr class="kr-sep"><td colspan="4"></td></tr>
  ${line('Gelir', o.gelir, c.gelir, true)}
  ${line('Taşerona ödenen', o.tasMaliyet, c.tasMaliyet, true)}
  ${c.yakit || o.yakit ? line('Özmal yakıt', o.yakit, c.yakit, true) : ''}
  ${line('Net kâr', o.kar, c.kar, true)}
</tbody></table>`;
            const cards = Array.from(ids.entries()).sort((a, b) => api.trCmp(a[1], b[1])).map(([id, ad]) => {
                const c = sum(cur.filter(r => r.musteri_id === id), res), o = sum(old.filter(r => r.musteri_id === id), res);
                return `<article class="kr-card"><header><div><h4>${esc(ad)}</h4></div><div class="kr-net"><small>Net kâr değişimi</small>${delta(api, c.kar, o.kar)}</div></header>${table(c, o)}</article>`;
            }).join('');
            return `
<div class="kr-cmp-head"><b>${esc(monthLabel(prev))}</b> → <b>${esc(monthLabel(last))}</b><span class="dg-muted">Önce geçen ayın değeri, sonra bu ayın değeri ve yüzde değişim gösterilir.</span></div>
<article class="kr-card kr-total"><header><div><h4>Tüm fabrikalar</h4></div><div class="kr-net"><small>Net kâr</small>${sign(api, C.kar)}${delta(api, C.kar, O.kar)}</div></header>${table(C, O)}</article>
<div class="kr-grid">${cards || '<div class="dg-empty">Karşılaştıracak veri yok</div>'}</div>`;
        }

        function mountTab(el, api) {
            el.addEventListener('click', e => {
                const b = e.target.closest('[data-kr-view], [data-kr-open], [data-kr-nopay], [data-kr-prices], [data-kr-export], [data-kr-run], [data-kr-orient]'); if (!b) return;
                if (b.dataset.krRun) { runReport(api, b.dataset.krRun); return; }
                if (b.dataset.krExport !== undefined) { S.exportOpen = !S.exportOpen; render(el, api); return; }
                if (b.dataset.krOrient) { S.rp.orient = b.dataset.krOrient; saveRp(); render(el, api); return; }
                if (b.dataset.krPrices) { api.setTab('fiyat'); return; }
                if (b.dataset.krNopay) { const [m, a] = b.dataset.krNopay.split('|'); toggleNoPay(api, m, a); return; }
                if (b.dataset.krView) { S.view = b.dataset.krView; }
                else if (b.dataset.krOpen) { const id = b.dataset.krOpen; S.open.has(id) ? S.open.delete(id) : S.open.add(id); }
                render(el, api);
            });
            el.addEventListener('change', e => {
                const k = e.target.dataset.krRp; if (!k) return;
                S.rp[k] = e.target.checked; saveRp();
            });
        }
        UI.registerTab({ id: 'karlilik', label: 'Kârlılık', mount: mountTab, render, onData });
    }
    return { core, mount };
}));
