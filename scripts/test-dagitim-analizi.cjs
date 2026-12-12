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
assert.equal(d.aggregate({ puantaj: onlyMesai, vehicles, customers }).length, 0, 'sayısı olmayan satır listelenmez');
console.log('hakediş kaynağı OK');
