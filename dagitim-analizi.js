// Hakediş > Dağıtım Analizi
// Puantajdan (yalnızca okuma) ay/fabrika/plaka bazında tek-vardiya dağıtımını çıkarır.
// Fiyat, ekleme-çıkarma, hesaptan çıkarma ve plaka grupları ayrı tablolarda
// (dagitim_analizi_ayarlari, dagitim_analizi_gruplari) tutulur; hakediş hesaplarını
// ve puantajı ASLA değiştirmez.
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.DagitimAnalizi = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    // ------------------------------------------------------------------
    // Saf hesap fonksiyonları (testlerde de kullanılır)
    // ------------------------------------------------------------------
    const int = v => { const n = parseInt(String(v == null ? '' : v).trim(), 10); return Number.isFinite(n) ? n : 0; };
    const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
    const keyOf = (donem, musteriId, aracId, bolge) => [donem, musteriId, aracId, bolge || 'Manisa'].join('|');
    const OWNERS = ['ozmal', 'taseron', 'diger'];
    const OWNER_LABEL = { ozmal: 'Özmal', taseron: 'Taşeron', diger: 'Diğer araç' };
    const ownerKey = m => (m === 'ÖZMAL' ? 'ozmal' : m === 'TAŞERON' ? 'taseron' : 'diger');
    const trCmp = (a, b) => String(a).localeCompare(String(b), 'tr');

    function monthsBetween(from, to) {
        const out = [];
        if (!/^\d{4}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}$/.test(to || '')) return out;
        let [y, m] = from.split('-').map(Number);
        const [ty, tm] = to.split('-').map(Number);
        while ((y < ty || (y === ty && m <= tm)) && out.length < 36) {
            out.push(`${y}-${String(m).padStart(2, '0')}`);
            m++; if (m > 12) { m = 1; y++; }
        }
        return out;
    }
    function prevMonth(m) { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; }
    function pctChange(cur, prev) { return prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null; }

    // puantaj: [{arac_id, musteri_id, tarih, tek, vardiya, bolge, cikis_8, giris_2030, mesai}]
    // settings: Map(key -> ayar satırı)  vehicles/customers: id -> kayıt  prices: Map(key -> {tek_fiyat, vardiya_fiyat})
    // overrides: Map(key -> {tek, vardiya}) hakediş ekranında elle girilen dönem düzeltmeleri (null = düzeltme yok)
    // source: 'hakedis' (varsayılan; hakedişteki düzeltilmiş sayılar) | 'puantaj' (ham fabrika puantajı)
    // priceList: [{musteri_id, gecerli_donem, kalem, fabrika_fiyat, taseron_fiyat}] — tek fiyat listesi (karlilik_fiyatlari)
    // fabPrices: [{musteri_id, gecerli_donem, yontem, tek_fiyat, vardiya_fiyat}] — eski fabrika fiyatları (yalnızca okunur, yedek)
    // Satış fiyatı sırası: araca özel fiyat > fabrika fiyatı (liste) > hakedişteki araç fiyatı
    const EXTRA_KEYS = ['cikis_8', 'giris_2030', 'mesai'];
    const EXTRA_LABEL = { cikis_8: '8 Çıkışı', giris_2030: '20:30 Giriş', mesai: 'Mesai' };
    const KALEMLER = ['tek', 'vardiya'].concat(EXTRA_KEYS);
    function aggregate({ puantaj, settings, vehicles, customers, prices, overrides, source, fabPrices, priceList }) {
        const salePrice = salePriceResolver(priceList, fabPrices);
        const useHakedis = source !== 'puantaj';
        settings = settings || new Map();
        const rows = new Map();
        const ensure = (donem, musteriId, aracId, bolge) => {
            const key = keyOf(donem, musteriId, aracId, bolge);
            if (!rows.has(key)) {
                const v = vehicles[aracId] || {};
                const mulkiyet = String(v.mulkiyet_durumu || 'Diğer').toLocaleUpperCase('tr');
                rows.set(key, {
                    key, donem, musteri_id: musteriId, arac_id: aracId, bolge: bolge || 'Manisa',
                    fabrika: (customers[musteriId] && customers[musteriId].ad) || '?',
                    plaka: v.plaka || 'Bilinmiyor', mulkiyet, owner: ownerKey(mulkiyet),
                    sahip: v.firma_adi || '', tek: 0, vardiya: 0, cikis_8: 0, giris_2030: 0, mesai: 0, gun: new Set()
                });
            }
            return rows.get(key);
        };
        (puantaj || []).forEach(p => {
            if (!vehicles[p.arac_id]) return;
            const t = int(p.tek), v = int(p.vardiya);
            // Hakediş, yalnızca ek sütunları dolu günleri de satır olarak alır (orada tek/vardiya elle düzeltilebilir)
            if (t <= 0 && v <= 0 && int(p.cikis_8) <= 0 && int(p.giris_2030) <= 0 && int(p.mesai) <= 0) return;
            const isDikkan = /D[İI]KKAN/i.test((customers[p.musteri_id] && customers[p.musteri_id].ad) || '');
            const r = ensure(String(p.tarih).slice(0, 7), p.musteri_id, p.arac_id, isDikkan ? 'İzmir' : (p.bolge || 'Manisa'));
            r.tek += t; r.vardiya += v; r.gun.add(String(p.tarih).slice(0, 10));
            r.cikis_8 += Math.max(0, int(p.cikis_8)); r.giris_2030 += Math.max(0, int(p.giris_2030)); r.mesai += Math.max(0, int(p.mesai));
        });
        // Elle eklenen satırlar (puantajı olmayanlar dahil)
        settings.forEach(s => {
            if (!vehicles[s.arac_id] || !s.donem || !s.musteri_id) return;
            ensure(s.donem, s.musteri_id, s.arac_id, s.bolge);
        });
        return Array.from(rows.values()).map(r => {
            const s = settings.get(r.key) || null;
            const set = s || {};
            r.puantaj_tek = r.tek; r.puantaj_vardiya = r.vardiya; r.gun_sayisi = r.gun.size; delete r.gun;
            const ov = (overrides && overrides.get && overrides.get(r.key)) || {};
            r.hakedis_tek = ov.tek != null ? ov.tek : r.puantaj_tek;
            r.hakedis_vardiya = ov.vardiya != null ? ov.vardiya : r.puantaj_vardiya;
            r.hakedis_duzeltme = r.hakedis_tek !== r.puantaj_tek || r.hakedis_vardiya !== r.puantaj_vardiya;
            // Ek kalemler (Dikkan vb.: 8 çıkışı, 20:30 giriş, mesai) — ek/düzeltme yok, hakediş düzeltmesi okunur
            EXTRA_KEYS.forEach(k => {
                r['puantaj_' + k] = r[k];
                r['hakedis_' + k] = ov[k] != null ? ov[k] : r[k];
                r[k + '_top'] = useHakedis ? r['hakedis_' + k] : r[k];
            });
            r.kaynak_tek = useHakedis ? r.hakedis_tek : r.puantaj_tek;
            r.kaynak_vardiya = useHakedis ? r.hakedis_vardiya : r.puantaj_vardiya;
            r.tek_ek = int(set.tek_ek); r.vardiya_ek = int(set.vardiya_ek);
            r.tek_top = Math.max(0, r.kaynak_tek + r.tek_ek); r.vardiya_top = Math.max(0, r.kaynak_vardiya + r.vardiya_ek);
            const ref = (prices && prices.get && prices.get(r.key)) || {};
            const ownTek = num(set.tek_fiyat), ownVar = num(set.vardiya_fiyat);
            const own = { tek: ownTek, vardiya: ownVar };
            r.fiyat_src = {}; r.tutar = 0;
            KALEMLER.forEach(k => {
                const hk = ref[k + '_fiyat'] > 0 ? ref[k + '_fiyat'] : null;
                const fab = salePrice(r.musteri_id, r.donem, k);
                let v = null, src = '';
                if (own[k] != null) { v = own[k]; src = 'ozel'; }
                else if (fab !== null) { v = fab; src = 'fabrika'; }
                else if (hk !== null) { v = hk; src = 'hakedis'; }
                r[k + '_fiyat'] = v; r.fiyat_src[k] = src;
                r[k + '_tutar'] = (r[k + '_top'] || 0) * (v || 0);
                r.tutar += r[k + '_tutar'];
            });
            const srcs = Object.values(r.fiyat_src);
            r.fiyat_kaynak = srcs.includes('ozel') ? 'ozel' : srcs.includes('fabrika') ? 'fabrika' : srcs.includes('hakedis') ? 'hakedis' : '';
            r.fiyat_yontem = srcs.includes('fabrika') ? 'fabrika' : 'arac';
            r.gizli = !!set.gizli; r.not = set.not_metni || '';
            r.kayitli = !!s;
            r.duzeltildi = r.tek_ek !== 0 || r.vardiya_ek !== 0 || ownTek !== null || ownVar !== null || !!set.not_metni;
            r.puantaj_yok = r.puantaj_tek === 0 && r.puantaj_vardiya === 0 && !r.hakedis_tek && !r.hakedis_vardiya;
            return r;
        }).filter(r => r.kayitli || r.kaynak_tek > 0 || r.kaynak_vardiya > 0 || r.puantaj_tek > 0 || r.puantaj_vardiya > 0 || EXTRA_KEYS.some(k => r[k + '_top'] > 0)).sort((a, b) => a.donem.localeCompare(b.donem) || trCmp(a.fabrika, b.fabrika) || trCmp(a.plaka, b.plaka));
    }

    // Bir satır kümesinin toplamları (hesaptan çıkarılanlar sayılmaz)
    // Bir fabrikanın verilen aydaki geçerli fiyat kaydı: gecerli_donem <= ay olan en son kayıt
    // Tek fiyat listesi + eski fabrika fiyatları: (fabrika, ay, kalem) için geçerli fabrika (satış) fiyatı ya da null.
    // En yeni geçerlilik ayı kazanır; aynı ayda yeni liste kazanır. Eski kayıtta yöntem 'arac' ise fabrika fiyatı yoktur.
    function salePriceResolver(list, legacy) {
        const by = new Map();
        (list || []).forEach(p => { if (!p || !p.musteri_id || !p.kalem || !p.gecerli_donem || num(p.fabrika_fiyat) === null) return; const k = p.musteri_id + '|' + p.kalem; if (!by.has(k)) by.set(k, []); by.get(k).push(p); });
        by.forEach(a => a.sort((x, y) => y.gecerli_donem.localeCompare(x.gecerli_donem)));
        const old = fabPriceResolver(legacy);
        return (musteriId, donem, kalem) => {
            const a = by.get(musteriId + '|' + kalem); const p = a && a.find(x => x.gecerli_donem <= donem);
            const l = (kalem === 'tek' || kalem === 'vardiya') ? old(musteriId, donem) : null;
            const lv = l && l.yontem === 'fabrika' ? num(l[kalem + '_fiyat']) : null;
            if (p && (lv === null || p.gecerli_donem >= l.gecerli_donem)) return num(p.fabrika_fiyat);
            if (l && (!p || l.gecerli_donem > p.gecerli_donem)) return lv;
            return p ? num(p.fabrika_fiyat) : null;
        };
    }
    function fabPriceResolver(list) {
        const by = new Map();
        (list || []).forEach(p => { if (!p || !p.musteri_id || !p.gecerli_donem) return; if (!by.has(p.musteri_id)) by.set(p.musteri_id, []); by.get(p.musteri_id).push(p); });
        by.forEach(arr => arr.sort((a, b) => b.gecerli_donem.localeCompare(a.gecerli_donem)));
        return (musteriId, donem) => { const arr = by.get(musteriId); return (arr && arr.find(p => p.gecerli_donem <= donem)) || null; };
    }

    function totals(rows, ratio) {
        const t = { tek: 0, vardiya: 0, tutar: 0, tek_tutar: 0, vardiya_tutar: 0, sefer: 0, plaka: new Set(), fabrika: new Set(), satir: 0,
            owner: { ozmal: { tek: 0, vardiya: 0, plaka: new Set() }, taseron: { tek: 0, vardiya: 0, plaka: new Set() }, diger: { tek: 0, vardiya: 0, plaka: new Set() } } };
        rows.forEach(r => {
            if (r.gizli) return;
            t.tek += r.tek_top; t.vardiya += r.vardiya_top; t.tutar += r.tutar;
            t.tek_tutar += r.tek_tutar; t.vardiya_tutar += r.vardiya_tutar;
            t.plaka.add(r.arac_id); t.fabrika.add(r.musteri_id); t.satir++;
            const o = t.owner[r.owner] || t.owner.diger;
            o.tek += r.tek_top; o.vardiya += r.vardiya_top; o.plaka.add(r.arac_id);
        });
        t.sefer = t.tek + t.vardiya * (ratio == null ? 2 : ratio);
        return t;
    }

    function summarize(rows, keyFn, labelFn) {
        const map = new Map();
        rows.forEach(r => {
            const k = keyFn(r);
            if (!map.has(k)) map.set(k, { key: k, label: labelFn(r), arac: new Set(), tek: 0, vardiya: 0, tutar: 0 });
            const g = map.get(k);
            g.arac.add(r.arac_id); g.tek += r.tek_top; g.vardiya += r.vardiya_top; g.tutar += r.tutar;
        });
        return Array.from(map.values()).map(g => ({ ...g, arac: g.arac.size }));
    }

    // Fabrika × mülkiyet kırılımı. mergeMonths=false ise her ay ayrı satır.
    function fabrikaBreakdown(rows, mergeMonths) {
        const map = new Map();
        const cell = () => ({ plaka: new Set(), tek: 0, vardiya: 0, tutar: 0 });
        rows.forEach(r => {
            if (r.gizli) return;
            const k = mergeMonths ? r.musteri_id : r.donem + '|' + r.musteri_id;
            if (!map.has(k)) map.set(k, { key: k, musteri_id: r.musteri_id, fabrika: r.fabrika, donem: mergeMonths ? null : r.donem, own: { ozmal: cell(), taseron: cell(), diger: cell() }, top: cell() });
            const g = map.get(k);
            [g.own[r.owner] || g.own.diger, g.top].forEach(c => { c.plaka.add(r.arac_id); c.tek += r.tek_top; c.vardiya += r.vardiya_top; c.tutar += r.tutar; });
        });
        return Array.from(map.values()).sort((a, b) => String(a.donem || '').localeCompare(String(b.donem || '')) || trCmp(a.fabrika, b.fabrika));
    }

    // Fabrika başına mülkiyete ayrılmış plaka listeleri (aylar birleşik).
    // Döner: Map(musteri_id -> { fabrika, owners: { taseron:[{arac_id, plaka, sahip, tek, vardiya, tutar, ay}], ozmal:[], diger:[] } })
    function fabrikaPlates(rows) {
        const out = new Map();
        rows.forEach(r => {
            if (r.gizli) return;
            if (!out.has(r.musteri_id)) out.set(r.musteri_id, { fabrika: r.fabrika, owners: { taseron: new Map(), ozmal: new Map(), diger: new Map() } });
            const list = out.get(r.musteri_id).owners[r.owner] || out.get(r.musteri_id).owners.diger;
            if (!list.has(r.arac_id)) list.set(r.arac_id, { arac_id: r.arac_id, plaka: r.plaka, sahip: r.sahip, tek: 0, vardiya: 0, tutar: 0, ay: new Set() });
            const p = list.get(r.arac_id);
            p.tek += r.tek_top; p.vardiya += r.vardiya_top; p.tutar += r.tutar; p.ay.add(r.donem);
        });
        out.forEach(f => OWNERS.forEach(ow => {
            f.owners[ow] = Array.from(f.owners[ow].values()).map(p => Object.assign(p, { ay: p.ay.size }))
                .sort((a, b) => (b.tek + b.vardiya) - (a.tek + a.vardiya) || trCmp(a.plaka, b.plaka));
        }));
        return out;
    }

    // Eski basit pivot (fabrika × ay); testlerle uyum için korunur.
    function pivot(rows, months) {
        const map = new Map();
        rows.forEach(r => {
            if (!map.has(r.fabrika)) map.set(r.fabrika, { fabrika: r.fabrika, cells: {}, toplam: { tek: 0, vardiya: 0, tutar: 0 } });
            const f = map.get(r.fabrika);
            const c = f.cells[r.donem] || (f.cells[r.donem] = { tek: 0, vardiya: 0, tutar: 0 });
            c.tek += r.tek_top; c.vardiya += r.vardiya_top; c.tutar += r.tutar;
            f.toplam.tek += r.tek_top; f.toplam.vardiya += r.vardiya_top; f.toplam.tutar += r.tutar;
        });
        return { months, rows: Array.from(map.values()).sort((a, b) => trCmp(a.fabrika, b.fabrika)) };
    }

    // Esnek pivot: dim = fabrika | plaka | mulkiyet | fabrika_plaka | plaka_fabrika
    // Döner: { months, lines:[{label, level, sub, cells:{ay:{tek,vardiya,tutar}}, total}], colTotals, grand }
    function pivotBy(rows, months, dim) {
        const emptyCell = () => ({ tek: 0, vardiya: 0, tutar: 0 });
        const add = (c, r) => { c.tek += r.tek_top; c.vardiya += r.vardiya_top; c.tutar += r.tutar; };
        const node = (label, sub) => ({ label, sub: sub || '', cells: {}, total: emptyCell(), children: new Map(), plaka: new Set() });
        const put = (n, r) => { add(n.cells[r.donem] || (n.cells[r.donem] = emptyCell()), r); add(n.total, r); n.plaka.add(r.arac_id); };
        const first = { fabrika: r => [r.fabrika, ''], plaka: r => [r.plaka, OWNER_LABEL[r.owner]], mulkiyet: r => [OWNER_LABEL[r.owner], ''],
            fabrika_plaka: r => [r.fabrika, ''], plaka_fabrika: r => [r.plaka, OWNER_LABEL[r.owner]] }[dim] || (r => [r.fabrika, '']);
        const second = dim === 'fabrika_plaka' ? r => [r.plaka, OWNER_LABEL[r.owner]] : dim === 'plaka_fabrika' ? r => [r.fabrika, ''] : null;
        const top = new Map();
        const colTotals = {}; const grand = emptyCell();
        rows.forEach(r => {
            if (r.gizli) return;
            const [l1, s1] = first(r);
            if (!top.has(l1)) top.set(l1, node(l1, s1));
            const n = top.get(l1); put(n, r);
            if (second) {
                const [l2, s2] = second(r);
                if (!n.children.has(l2)) n.children.set(l2, node(l2, s2));
                put(n.children.get(l2), r);
            }
            add(colTotals[r.donem] || (colTotals[r.donem] = emptyCell()), r); add(grand, r);
        });
        const lines = [];
        Array.from(top.values()).sort((a, b) => trCmp(a.label, b.label)).forEach(n => {
            lines.push({ label: n.label, sub: n.sub, level: 0, cells: n.cells, total: n.total, plaka: n.plaka.size, hasChildren: !!second });
            if (second) Array.from(n.children.values()).sort((a, b) => trCmp(a.label, b.label))
                .forEach(c => lines.push({ label: c.label, sub: c.sub, level: 1, parent: n.label, cells: c.cells, total: c.total, plaka: c.plaka.size }));
        });
        return { months, lines, colTotals, grand };
    }

    // Detay tablosu gruplaması: by = fabrika | plaka | donem | mulkiyet | none
    function groupRows(rows, by) {
        if (by === 'none') return [{ key: '*', label: 'Tüm satırlar', rows }];
        const keyFn = { fabrika: r => r.musteri_id + '|' + r.bolge, plaka: r => r.arac_id, donem: r => r.donem, mulkiyet: r => r.owner }[by] || (r => r.musteri_id);
        const labelFn = { fabrika: r => r.fabrika + (r.bolge === 'İzmir' ? ' (İzmir)' : ''), plaka: r => r.plaka, donem: r => r.donem, mulkiyet: r => OWNER_LABEL[r.owner] }[by] || (r => r.fabrika);
        const map = new Map();
        rows.forEach(r => {
            const k = keyFn(r);
            if (!map.has(k)) map.set(k, { key: by + ':' + k, label: labelFn(r), rows: [] });
            map.get(k).rows.push(r);
        });
        const out = Array.from(map.values());
        return by === 'donem' ? out.sort((a, b) => a.label.localeCompare(b.label)) : out.sort((a, b) => trCmp(a.label, b.label));
    }

    function sortRows(rows, col, dir, ratio) {
        if (!col) return rows;
        const m = dir === 'desc' ? -1 : 1;
        const val = {
            donem: r => r.donem, plaka: r => r.plaka, fabrika: r => r.fabrika, mulkiyet: r => r.owner,
            tek: r => r.tek_top, vardiya: r => r.vardiya_top, sefer: r => r.tek_top + r.vardiya_top * (ratio == null ? 2 : ratio),
            tutar: r => r.tutar, gun: r => r.gun_sayisi, puantaj_tek: r => r.kaynak_tek, puantaj_vardiya: r => r.kaynak_vardiya
        }[col];
        if (!val) return rows;
        return rows.slice().sort((a, b) => {
            const x = val(a), y = val(b);
            return (typeof x === 'number' ? x - y : trCmp(x, y)) * m || trCmp(a.plaka, b.plaka);
        });
    }

    const core = {
        EXTRA_KEYS, EXTRA_LABEL, KALEMLER, salePriceResolver, fabPriceResolver, aggregate, totals, summarize, fabrikaBreakdown, fabrikaPlates, OWNER_ORDER: ['taseron', 'ozmal', 'diger'], pivot, pivotBy, groupRows, sortRows, pctChange, prevMonth, monthsBetween, keyOf, int, num, ownerKey, OWNER_LABEL };
    return core;
}));
