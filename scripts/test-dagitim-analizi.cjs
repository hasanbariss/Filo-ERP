'use strict';
const assert = require('node:assert/strict');
const d = require('../dagitim-analizi.js');

assert.deepEqual(d.monthsBetween('2026-11', '2027-01'), ['2026-11', '2026-12', '2027-01']);
const vehicles = { a1: { id: 'a1', plaka: '45 AB 123', mulkiyet_durumu: 'Özmal' }, a2: { id: 'a2', plaka: '45 CD 456', mulkiyet_durumu: 'TAŞERON', firma_adi: 'X' } };
const customers = { m1: { id: 'm1', ad: 'ECC' } };
const puantaj = [
  { arac_id: 'a1', musteri_id: 'm1', tarih: '2026-11-01', tek: 1, vardiya: 0 },
  { arac_id: 'a1', musteri_id: 'm1', tarih: '2026-11-02', tek: 0, vardiya: 1 },
  { arac_id: 'a1', musteri_id: 'm1', tarih: '2026-12-02', tek: 1, vardiya: 1 },
  { arac_id: 'zz', musteri_id: 'm1', tarih: '2026-11-02', tek: 5, vardiya: 5 }
];
const settings = new Map();
settings.set(d.keyOf('2026-11', 'm1', 'a1', 'Manisa'), { donem: '2026-11', musteri_id: 'm1', arac_id: 'a1', bolge: 'Manisa', tek_ek: 2, vardiya_ek: -1, tek_fiyat: 10, vardiya_fiyat: '20', gizli: false });
settings.set(d.keyOf('2026-11', 'm1', 'a2', 'Manisa'), { donem: '2026-11', musteri_id: 'm1', arac_id: 'a2', bolge: 'Manisa', tek_ek: 3, vardiya_ek: 0, gizli: true });
const rows = d.aggregate({ puantaj, settings, vehicles, customers });
assert.equal(rows.length, 3);
const nov = rows.find(r => r.donem === '2026-11' && r.arac_id === 'a1');
assert.equal(nov.tek_top, 3); assert.equal(nov.vardiya_top, 0); assert.equal(nov.tutar, 30);
const manual = rows.find(r => r.arac_id === 'a2');
assert.ok(manual.puantaj_yok && manual.gizli && manual.tek_top === 3);
const sum = d.summarize(rows.filter(r => !r.gizli), r => r.fabrika + r.donem, r => r.fabrika);
assert.equal(sum.length, 2);
console.log('dagitim-analizi OK');

const pv = d.pivot(rows.filter(r => !r.gizli), ['2026-11', '2026-12']);
assert.equal(pv.rows.length, 1);
assert.equal(pv.rows[0].cells['2026-11'].tek, 3);
assert.equal(pv.rows[0].toplam.tek, 4);
assert.equal(d.pctChange(150, 100), 50);
assert.equal(d.pctChange(5, 0), null);
assert.equal(d.prevMonth('2026-01'), '2025-12');
console.log('pivot OK');

// Yeni hesaplar
const t = d.totals(rows, 2);
assert.equal(t.tek, 4); assert.equal(t.vardiya, 1); assert.equal(t.sefer, 6);
assert.equal(t.owner.ozmal.tek, 4); assert.equal(t.plaka.size, 1, 'hariç satırın plakası sayılmaz');
const br = d.fabrikaBreakdown(rows, true);
assert.equal(br.length, 1); assert.equal(br[0].own.ozmal.tek, 4); assert.equal(br[0].own.taseron.tek, 0);
assert.equal(d.fabrikaBreakdown(rows, false).length, 2);
const pb = d.pivotBy(rows, ['2026-11', '2026-12'], 'fabrika_plaka');
assert.equal(pb.lines.length, 2); assert.equal(pb.lines[1].level, 1); assert.equal(pb.grand.tek, 4);
assert.equal(pb.colTotals['2026-12'].vardiya, 1);
const gr = d.groupRows(rows, 'plaka');
assert.equal(gr.length, 2);
assert.equal(d.sortRows(rows, 'tek', 'desc')[0].tek_top, 3);
assert.equal(d.ownerKey('TAŞERON'), 'taseron');
console.log('gelişmiş hesaplar OK');

const fp = d.fabrikaPlates(rows);
assert.equal(fp.size, 1);
const ecc = fp.get('m1');
assert.equal(ecc.owners.ozmal.length, 1); assert.equal(ecc.owners.ozmal[0].tek, 4); assert.equal(ecc.owners.ozmal[0].ay, 2);
assert.equal(ecc.owners.taseron.length, 0, 'hariç tutulan taşeron satırı listede olmamalı');
assert.deepEqual(d.OWNER_ORDER, ['taseron', 'ozmal', 'diger']);
console.log('plaka listeleri OK');

// Hakediş elle düzeltmeleri kaynak olarak kullanılır
const ovr = new Map([[d.keyOf('2026-11', 'm1', 'a1', 'Manisa'), { tek: 10, vardiya: null }]]);
const hk = d.aggregate({ puantaj, settings, vehicles, customers, overrides: ovr });
const hkNov = hk.find(r => r.donem === '2026-11' && r.arac_id === 'a1');
assert.equal(hkNov.puantaj_tek, 1); assert.equal(hkNov.hakedis_tek, 10); assert.equal(hkNov.tek_top, 12, 'hakediş 10 + ek 2');
assert.equal(hkNov.hakedis_vardiya, 1, 'vardiya düzeltmesi yoksa puantaj'); assert.ok(hkNov.hakedis_duzeltme);
const raw2 = d.aggregate({ puantaj, settings, vehicles, customers, overrides: ovr, source: 'puantaj' });
assert.equal(raw2.find(r => r.key === hkNov.key).tek_top, 3, 'ham kaynakta düzeltme uygulanmaz');
// Sadece ek sütunu dolu gün + hakedişte tek düzeltmesi
const onlyMesai = [{ arac_id: 'a1', musteri_id: 'm1', tarih: '2026-10-05', tek: 0, vardiya: 0, mesai: 2 }];
const okt = d.aggregate({ puantaj: onlyMesai, vehicles, customers, overrides: new Map([[d.keyOf('2026-10', 'm1', 'a1', 'Manisa'), { tek: 4, vardiya: null }]]) });
assert.equal(okt.length, 1); assert.equal(okt[0].tek_top, 4);
{ const om = d.aggregate({ puantaj: onlyMesai, vehicles, customers }); assert.equal(om.length, 1, 'sadece mesaisi olan satır da listelenir'); assert.equal(om[0].mesai_top, 2); assert.equal(om[0].tek_top, 0); }
assert.equal(d.aggregate({ puantaj: [{ arac_id: 'a1', musteri_id: 'm1', tarih: '2026-10-05', tek: 0, vardiya: 0 }], vehicles, customers }).length, 0, 'hiç sayısı olmayan satır listelenmez');
// Ek kalemler ve hakediş düzeltmesi
{ const ek = d.aggregate({ puantaj: [{ arac_id: 'a1', musteri_id: 'm1', tarih: '2026-10-05', tek: 1, vardiya: 0, cikis_8: 2, giris_2030: 1, mesai: 3 }, { arac_id: 'a1', musteri_id: 'm1', tarih: '2026-10-06', tek: 0, vardiya: 1, cikis_8: 1 }], vehicles, customers,
    overrides: new Map([[d.keyOf('2026-10', 'm1', 'a1', 'Manisa'), { tek: null, vardiya: null, mesai: 5 }]]) });
  assert.equal(ek[0].cikis_8_top, 3); assert.equal(ek[0].giris_2030_top, 1); assert.equal(ek[0].mesai_top, 5, 'mesai hakediş düzeltmesi'); assert.equal(ek[0].puantaj_mesai, 3);
  const raw = d.aggregate({ puantaj: [{ arac_id: 'a1', musteri_id: 'm1', tarih: '2026-10-05', tek: 1, mesai: 3 }], vehicles, customers, overrides: new Map([[d.keyOf('2026-10', 'm1', 'a1', 'Manisa'), { mesai: 5 }]]), source: 'puantaj' });
  assert.equal(raw[0].mesai_top, 3, 'ham kaynakta mesai düzeltmesi yok'); }
console.log('hakediş kaynağı OK');

// Fiyatlar: araç araç (özel > hakediş) ve fabrika fiyatı (geçerlilik ayı)
{
    const pz = [{ arac_id: 'a1', musteri_id: 'm1', tarih: '2026-11-02', tek: 2, vardiya: 1 }, { arac_id: 'a1', musteri_id: 'm1', tarih: '2026-12-02', tek: 2, vardiya: 1 }];
    const hkPrices = new Map([[d.keyOf('2026-11', 'm1', 'a1', 'Manisa'), { tek_fiyat: 100, vardiya_fiyat: 0 }], [d.keyOf('2026-12', 'm1', 'a1', 'Manisa'), { tek_fiyat: 100, vardiya_fiyat: 200 }]]);
    const own = new Map([[d.keyOf('2026-12', 'm1', 'a1', 'Manisa'), { donem: '2026-12', musteri_id: 'm1', arac_id: 'a1', bolge: 'Manisa', tek_fiyat: 150 }]]);
    let r = d.aggregate({ puantaj: pz, settings: own, vehicles, customers, prices: hkPrices });
    const nov = r.find(x => x.donem === '2026-11'), dec = r.find(x => x.donem === '2026-12');
    assert.equal(nov.tek_fiyat, 100); assert.equal(nov.vardiya_fiyat, null, '0 hakediş fiyatı fiyat yok sayılır'); assert.equal(nov.fiyat_kaynak, 'hakedis');
    assert.equal(dec.tek_fiyat, 150); assert.equal(dec.vardiya_fiyat, 200); assert.equal(dec.fiyat_kaynak, 'ozel'); assert.equal(dec.fiyat_yontem, 'arac');
    const fab = [{ musteri_id: 'm1', gecerli_donem: '2026-12', yontem: 'fabrika', tek_fiyat: 80, vardiya_fiyat: null }];
    r = d.aggregate({ puantaj: pz, settings: own, vehicles, customers, prices: hkPrices, fabPrices: fab });
    const nov2 = r.find(x => x.donem === '2026-11'), dec2 = r.find(x => x.donem === '2026-12');
    assert.equal(nov2.fiyat_yontem, 'arac', 'geçerlilik ayından önce fabrika fiyatı uygulanmaz'); assert.equal(nov2.tek_fiyat, 100);
    assert.equal(dec2.tek_fiyat, 150, 'araca özel fiyat fabrika fiyatını geçer'); assert.equal(dec2.vardiya_fiyat, 200, 'boş fabrika alanı hakediş fiyatı');
    // Özel fiyatı olmayan araçta eski fabrika fiyatı uygulanır
    r = d.aggregate({ puantaj: pz, vehicles, customers, prices: hkPrices, fabPrices: fab });
    const dec3 = r.find(x => x.donem === '2026-12');
    assert.equal(dec3.fiyat_yontem, 'fabrika'); assert.equal(dec3.tek_fiyat, 80); assert.equal(dec3.fiyat_src.tek, 'fabrika'); assert.equal(dec3.fiyat_src.vardiya, 'hakedis');
    assert.equal(dec3.tutar, 2 * 80 + 1 * 200);
    // Tek fiyat listesi (karlilik_fiyatlari): ek kalemler de fiyatlanır, yeni dönem eskiyi geçer, eşitlikte liste kazanır
    const list = [
        { musteri_id: 'm1', gecerli_donem: '2026-11', kalem: 'tek', fabrika_fiyat: 90 },
        { musteri_id: 'm1', gecerli_donem: '2026-12', kalem: 'tek', fabrika_fiyat: 95, taseron_fiyat: 60 },
        { musteri_id: 'm1', gecerli_donem: '2026-11', kalem: 'mesai', fabrika_fiyat: 30 },
        { musteri_id: 'm1', gecerli_donem: '2026-11', kalem: 'vardiya', fabrika_fiyat: null, taseron_fiyat: 120 }
    ];
    const pz2 = pz.concat([{ arac_id: 'a1', musteri_id: 'm1', tarih: '2026-12-03', tek: 0, vardiya: 0, mesai: 2 }]);
    r = d.aggregate({ puantaj: pz2, vehicles, customers, prices: hkPrices, fabPrices: fab, priceList: list });
    const n4 = r.find(x => x.donem === '2026-11'), d4 = r.find(x => x.donem === '2026-12');
    assert.equal(n4.tek_fiyat, 90); assert.equal(n4.vardiya_fiyat, null, 'boş liste fiyatı yok sayılır');
    assert.equal(d4.tek_fiyat, 95, 'aynı dönemde liste eski fabrika fiyatını geçer'); assert.equal(d4.mesai_fiyat, 30); assert.equal(d4.mesai_tutar, 60);
    assert.equal(d4.tutar, 2 * 95 + 1 * 200 + 2 * 30, 'tutar ek kalemleri içerir');
    const sp = d.salePriceResolver(list, fab);
    assert.equal(sp('m1', '2026-10', 'tek'), null); assert.equal(sp('m1', '2027-01', 'tek'), 95); assert.equal(sp('m2', '2026-12', 'tek'), null);
    assert.equal(d.salePriceResolver([], fab)('m1', '2026-12', 'mesai'), null, 'eski fabrika fiyatı ek kalem fiyatlamaz');
    console.log('fiyatlar OK');
}

// ---- Kârlılık: gelir, taşeron ödemesi, özmal yakıtı, fatura dağıtımı, "ödeme yok" ----
{
    const k = require('../dagitim-karlilik.js');
    const rows = [
        { key: 'r1', donem: '2026-12', musteri_id: 'm1', arac_id: 't1', owner: 'taseron', tek_top: 10, vardiya_top: 5, hakedis_tek: 10, hakedis_vardiya: 4, mesai_top: 2, hakedis_mesai: 2 },
        { key: 'r2', donem: '2026-12', musteri_id: 'm1', arac_id: 'o1', owner: 'ozmal', tek_top: 20, vardiya_top: 0 },
        { key: 'r3', donem: '2026-12', musteri_id: 'm2', arac_id: 'o1', owner: 'ozmal', tek_top: 20, vardiya_top: 0, fiyat_kaynak: 'fabrika', tek_fiyat: 50 }
    ];
    const prices = [
        { musteri_id: 'm1', gecerli_donem: '2026-11', kalem: 'tek', fabrika_fiyat: 100, taseron_fiyat: 70 },
        { musteri_id: 'm1', gecerli_donem: '2026-11', kalem: 'vardiya', fabrika_fiyat: 200, taseron_fiyat: null },
        { musteri_id: 'm1', gecerli_donem: '2026-11', kalem: 'mesai', fabrika_fiyat: 30, taseron_fiyat: 20 }
    ];
    const hp = new Map([['r1', { tek_fiyat: 60, vardiya_fiyat: 150 }]]);
    const fuel = new Map([['o1|2026-12', 800]]);
    let res = k.compute({ rows, prices, hakedisPrices: hp, invoices: new Map(), fuel });
    const x1 = res.get('r1');
    assert.equal(x1.gelirBek, 10 * 100 + 5 * 200 + 2 * 30);
    assert.equal(x1.tasMaliyet, 10 * 70 + 4 * 150 + 2 * 20, 'taşeron: kârlılık fiyatı, yoksa hakediş fiyatı; hakediş adetleri');
    assert.equal(res.get('r3').gelir, 20 * 50, 'fabrika fiyatı yoksa dağıtım fabrika fiyatı');
    assert.equal(res.get('r2').yakit, 400, 'yakıt adet payına göre bölünür'); assert.equal(res.get('r3').yakit, 400);
    // Fatura: KDV hariç tutar beklenen gelir payına göre dağıtılır
    res = k.compute({ rows, prices, hakedisPrices: hp, invoices: new Map([['m1|2026-12', { ara_toplam: 4120, durum: 'kesildi' }]]), fuel });
    assert.equal(Math.round(res.get('r1').gelir + res.get('r2').gelir), 4120); assert.equal(res.get('r1').kaynak, 'fatura');
    // Ödeme yok: taşeron maliyeti 0, gelir aynı kalır
    res = k.compute({ rows, prices, hakedisPrices: hp, invoices: new Map(), fuel, noPay: new Set([k.noPayKey('2026-12', 'm1', 't1')]) });
    assert.equal(res.get('r1').tasMaliyet, 0); assert.equal(res.get('r1').odemeYok, true); assert.equal(res.get('r1').gelirBek, 2060);
    const t = k.sum(rows.filter(r => r.musteri_id === 'm1'), res);
    assert.equal(t.taseron.odemeYok.size, 1); assert.equal(t.tasMaliyet, 0); assert.equal(t.kar, t.gelir - t.yakit);
    // Dağıtım satırı fiyat kaynağıyla gelirse kârlılık faturayla aynı fiyatı kullanır; hakediş fiyatı satış sayılmaz
    {
        const rr = [{ key: 'x1', donem: '2026-12', musteri_id: 'm1', arac_id: 't1', owner: 'taseron', tek_top: 2, vardiya_top: 1, tek_fiyat: 120, vardiya_fiyat: 300, fiyat_src: { tek: 'ozel', vardiya: 'hakedis' } }];
        const rx = k.compute({ rows: rr, prices: [{ musteri_id: 'm1', gecerli_donem: '2026-01', kalem: 'tek', fabrika_fiyat: 100, taseron_fiyat: 50 }], hakedisPrices: new Map([['x1', { vardiya_fiyat: 300 }]]) }).get('x1');
        assert.equal(rx.gelirBek, 240, 'araca özel fiyat listeyi geçer'); assert.deepEqual(rx.eksikSatis, ['vardiya']);
        assert.equal(rx.tasMaliyet, 2 * 50 + 1 * 300);
    }
    // Fatura kalemleri: tüm kalemler satır fiyatından
    // Rapor modeli: fabrika/araç toplamları, aylık, karşılaştırma ve eksik fiyat
    {
        const rr = [
            { key: 'p1', donem: '2026-11', musteri_id: 'm1', fabrika: 'F1', arac_id: 't1', plaka: '34 A 1', owner: 'taseron', tek_top: 10, tek_fiyat: 100, fiyat_src: { tek: 'fabrika' } },
            { key: 'c1', donem: '2026-12', musteri_id: 'm1', fabrika: 'F1', arac_id: 't1', plaka: '34 A 1', owner: 'taseron', tek_top: 10, mesai_top: 2, tek_fiyat: 120, mesai_fiyat: 20, fiyat_src: { tek: 'fabrika', mesai: 'hakedis' } },
            { key: 'c2', donem: '2026-12', musteri_id: 'm1', fabrika: 'F1', arac_id: 'o1', plaka: '34 B 2', owner: 'ozmal', tek_top: 5, tek_fiyat: 120, fiyat_src: { tek: 'fabrika' } },
            { key: 'c3', donem: '2026-12', musteri_id: 'm2', fabrika: 'F2', arac_id: 't2', plaka: '34 C 3', owner: 'taseron', tek_top: 4, tek_fiyat: 50, fiyat_src: { tek: 'ozel' }, gizli: false }
        ];
        const lp = [{ musteri_id: 'm1', gecerli_donem: '2026-01', kalem: 'tek', taseron_fiyat: 80 }, { musteri_id: 'm2', gecerli_donem: '2026-01', kalem: 'tek', taseron_fiyat: 40 }];
        const res = k.compute({ rows: rr, prices: lp, hakedisPrices: new Map([['c1', { mesai_fiyat: 20 }]]), fuel: new Map([['o1|2026-12', 300]]), noPay: new Set([k.noPayKey('2026-12', 'm2', 't2')]) });
        const cur = rr.filter(r => r.donem === '2026-12'), prev = rr.filter(r => r.donem === '2026-11');
        const M = k.report({ rows: cur, res, months: ['2026-12'], prevRows: prev });
        assert.equal(M.T.gelir, 1200 + 600 + 200); assert.equal(M.T.tasMaliyet, 800 + 40); assert.equal(M.T.yakit, 300); assert.equal(M.T.kar, 2000 - 840 - 300);
        assert.deepEqual(M.fabs.map(f => f.ad), ['F1', 'F2'], 'fabrikalar gelire göre sıralı');
        const f1 = M.fabs[0];
        assert.deepEqual(f1.cars.map(c => c.plaka), ['34 A 1', '34 B 2'], 'önce taşeron, sonra özmal');
        assert.equal(f1.cars[0].gider, 840); assert.equal(f1.cars[0].kar, 1200 - 840); assert.equal(f1.cars[0].q.mesai, 2); assert.deepEqual(Array.from(f1.cars[0].eksik), ['mesai']);
        assert.equal(f1.cars[1].giderTuru, 'Yakıt'); assert.equal(f1.cars[1].gider, 300);
        assert.equal(M.fabs[1].cars[0].odemeYok, 'Evet'); assert.equal(M.fabs[1].cars[0].giderTuru, 'Ödeme yok'); assert.equal(M.fabs[1].cars[0].gider, 0);
        assert.equal(M.kaynak, 'Tahmini');
        assert.equal(M.monthly.length, 1);
        assert.equal(M.cmp.prev, '2026-11'); assert.equal(M.cmp.O.gelir, 1000); assert.equal(M.cmp.C.gelir, 2000, 'karşılaştırmada satırlar iki kez sayılmaz');
        assert.deepEqual(M.warnings, [{ fabrika: 'F1', satis: ['mesai'], tas: [] }]);
        const M2 = k.report({ rows: rr, res, months: ['2026-11', '2026-12'], prevRows: [] });
        assert.deepEqual(M2.monthly.map(m => m.t.gelir), [1000, 2000]); assert.equal(M2.cmp.O.gelir, 1000);
        assert.equal(k.report({ rows: [], res, months: ['2026-12'], prevRows: null }).cmp, null);
    }
    console.log('kârlılık OK');
}
