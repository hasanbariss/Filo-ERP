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
    assert.equal(dec2.fiyat_yontem, 'fabrika'); assert.equal(dec2.tek_fiyat, 80, 'fabrika fiyatı özel araç fiyatını geçer'); assert.equal(dec2.vardiya_fiyat, 200, 'boş fabrika alanı hakediş fiyatı');
    assert.equal(dec2.tutar, 2 * 80 + 1 * 200);
    console.log('fiyatlar OK');
}
