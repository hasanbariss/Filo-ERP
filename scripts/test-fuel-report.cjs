// fuel-report.js: plaka listesi, kontrol uyarıları ve çıktı gruplaması (ağ / tarayıcı gerektirmez).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const store = {};
const window = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }
};
const document = { readyState: 'complete', querySelector: () => null, getElementById: () => null, addEventListener() {} };
window.window = window;
window.document = document;
const ctx = vm.createContext(Object.assign(window, { console, Date, Math, JSON, Object, Array, String, Number, isFinite, Infinity, localStorage: window.localStorage }));
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'fuel-report.js'), 'utf8'), ctx);

const same = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);
const FR = window.FuelReport;
const st = FR._state;
const T = FR._test;

st.ay = '2026-12';
st.mode = 'ay';
st.period = { start: '2026-12-01', end: '2026-12-31', label: 'Aralık 2026', key: '2026-12' };
st.prevPeriod = T.previousPeriod(st.period);
assert.strictEqual(st.prevPeriod.start, '2026-11-01');
assert.strictEqual(st.prevPeriod.end, '2026-11-30');
st.vehicles = [
    { id: 't1', plaka: '35 KL 781', mulkiyet: 'TAŞERON', sirket: 'IDEOL', sinif: '', owner: 'Yılmaz Nakliyat', hasOwner: true },
    { id: 'o1', plaka: '45 J 1051', mulkiyet: 'ÖZMAL', sirket: 'IDEOL', sinif: '16+1', owner: 'Ali Kaya', hasOwner: true },
    { id: 'o2', plaka: '45 AB 220', mulkiyet: 'ÖZMAL', sirket: 'DİKKAN', sinif: '27+1', owner: 'Şoför atanmamış', hasOwner: false },
    { id: 'o3', plaka: '45 ZZ 001', mulkiyet: 'ÖZMAL', sirket: 'DİKKAN', sinif: '', owner: 'Veli Can', hasOwner: true }
];
st.fuel = [
    { id: 1, arac_id: 't1', tarih: '2026-12-02', litre: 100, birim_fiyat: 45, toplam_tutar: 4500 },
    { id: 2, arac_id: 'o1', tarih: '2026-12-03', litre: 50, birim_fiyat: 45, toplam_tutar: 2250 },
    { id: 3, arac_id: 'o1', tarih: '2026-12-03', litre: 40, birim_fiyat: 52, toplam_tutar: 2080 },   // aynı gün + fiyat yüksek
    { id: 4, arac_id: 'o2', tarih: '2026-12-05', litre: 60, birim_fiyat: 45, toplam_tutar: 3000 },   // tutar tutmuyor
    { id: 5, arac_id: 'o1', tarih: '2026-12-09', litre: 55, birim_fiyat: 45, toplam_tutar: 2475 }
];
st.prev = { o1: { count: 2, liters: 60, cost: 2700 }, t1: { count: 2, liters: 100, cost: 4500 } };
st.onlyFueled = true;
T.analyze();
T.build();

const byPk = {};
st.all.forEach(it => { byPk[it.pk] = it; });
assert.strictEqual(byPk['45J1051'].totals.count, 3);
assert.strictEqual(byPk['45J1051'].totals.liters, 145);
assert(byPk['45J1051'].warns.some(w => /artış/.test(w)), 'önceki döneme göre büyük artış uyarısı');
assert(Object.values(byPk['45J1051'].recWarns).flat().some(w => /Aynı gün 2 alım/.test(w)), 'aynı gün uyarısı');
assert(byPk['45J1051'].recWarns['3'].some(w => /yüksek/.test(w)), 'yüksek birim fiyat uyarısı');
assert(byPk['45AB220'].warns.includes('Şoför atanmamış'));
assert(byPk['45AB220'].recWarns['4'].some(w => /tutmuyor/.test(w)), 'litre × fiyat ≠ tutar uyarısı');
assert.strictEqual(byPk['35KL781'].warnCount, 0);
assert.strictEqual(byPk['35KL781'].delta, 0);
assert.strictEqual(st.items.length, 3, 'yakıt almayan araç listede yok');

// Plaka listesi: özmal önce, sonra seçili sıralama (tutar ↓)
const order = T.sortItems(st.items, true).map(it => it.v.plaka);
same(order, ['45 J 1051', '45 AB 220', '35 KL 781']);

// Çıktı: Özmal / Taşeron gruplaması
const s = FR._settings();
s.group = 'tur'; s.detail = 'ozet';
let groups = T.outputGroups();
same(groups.map(g => g.title), ['Özmal', 'Taşeron']);
let html = FR._buildPrintHtml();
assert(html.indexOf('45 J 1051') < html.indexOf('35 KL 781'), 'özmal plakalar çıktıda önce');
assert(html.includes('Ali Kaya'), 'şoför adı çıktıda');
assert(!html.includes('Kontrol notu'), 'kapalı sütun basılmaz');

// Sütun ve detay seçimi
s.cols.warn = 1; s.detail = 'fis';
html = FR._buildPrintHtml();
assert(html.includes('Kontrol notu') && html.includes('Aynı gün 2 alım'));
assert(html.includes('03.12.2026'));

// Şirket gruplaması + sadece toplamlar
s.group = 'sirket'; s.detail = 'grup';
groups = T.outputGroups();
same(groups.map(g => g.title), ['DİKKAN', 'IDEOL']);
html = FR._buildPrintHtml();
assert(html.includes('Genel toplam'));

// Uyarı özeti okunabilir
assert(T.warnSummary(byPk['45J1051']).some(x => /fişte/.test(x)));

console.log('fuel-report: tüm testler geçti');
