// Manisa Şehir Hastanesi puantaj aktarımı: saat eşleştirme ve vardiya/tek sayımı
const assert = require('assert');
global.window = global;
require('../plate-utils.js');
const M = require('../manisa-sehir-hastanesi-import.js');

// Excel'in sheet_to_json({header:1}) çıktısına benzeyen satırlar üretir
function sheet(date, times, data, opts = {}) {
    const rows = [[], [opts.noDate ? '' : `TARİH:${date}`], ['MANİSA ŞEHİR HASTANESİ'], [], []];
    rows.push(['NO', 'GÜZERGAH', ...times, ...(opts.extraHead || [])]);
    if (opts.dir) rows.push(['', '', ...opts.dir]);
    data.forEach(([no, route, cells]) => {
        const row = [no, route, ...times.map(() => '')];
        Object.entries(cells).forEach(([t, v]) => { row[2 + times.indexOf(t)] = v; });
        rows.push(row);
    });
    return { name: opts.name || date, rows };
}
const byPlate = res => Object.fromEntries(res.records.map(r => [r.plate, [r.vardiya, r.tek]]));

const ESKI = ['06:15', '07:10', '07:50', '08:15', '09:00', '13:45', '15:40', '16:00', '16:15', '17:15', '18:15', '19:15', '22:10', '23:20', '23:00', '00:00'];
const YENI = ['06:10', '07:50', '07:10', '08:15', '09:15', '13:40', '15:40', '16:10', '17:15', '16:15', '18:15', '19:15', '22:10', '23:20', '23:10', '00:15'];

// 1) Saat eşleştirme: eski şablon başlıkları kural saatlerine oturur, sütun sırası önemli değil
{
    const m = M.mapColumns(['NO', 'GÜZERGAH', ...ESKI]);
    assert.strictEqual(m.cols.size, 16); assert.strictEqual(m.unknown.length, 0);
    const at = t => m.cols.get(2 + ESKI.indexOf(t));
    assert.deepStrictEqual([at('06:15').id, at('09:00').id, at('16:00').id, at('16:15').id, at('23:00').id, at('00:00').id, at('23:20').id], ['v1g', 't1', 'v4g', 't2', 'v6g', 'v6c', 'v5c']);
    const ters = M.mapColumns(['NO', 'GÜZERGAH', ...YENI.slice().reverse()]);
    assert.strictEqual(ters.cols.size, 16); assert.strictEqual(ters.changed.length, 0);
    // ±5 dakika kayma
    const kay = M.mapColumns(['', '', '06:05', '07:55', '13:35', '15:45', '09:10']);
    assert.deepStrictEqual([...kay.cols.values()].map(s => s.id), ['v1g', 'v1c', 'v3g', 'v3c', 't1']);
    // Excel saat biçimleri
    assert.strictEqual(M.headerTime('1900-01-01 00:15:00'), 15);
    assert.strictEqual(M.headerTime('4:10 PM'), 16 * 60 + 10);
    assert.strictEqual(M.headerTime('VARDİYA 1\n06:10 → 07:50'), null, 'grup başlığı saat sütunu sayılmaz');
}

// 2) Kullanıcının örneği: 3 vardiya + 2 tek (eski ve yeni şablonla aynı sonuç)
for (const [times, v1g, t1, v3g, v6g, v6c] of [[ESKI, '06:15', '09:00', '13:45', '23:00', '00:00'], [YENI, '06:10', '09:15', '13:40', '23:10', '00:15']]) {
    const P = '45 J 0101';
    const res = M.parseWorkbook([sheet('31.10.2026', times, [
        [1, 'Karaköy', { [v1g]: P, '07:50': P, [v3g]: P, '15:40': P, '22:10': P, '23:20': P, [t1]: P, '18:15': P }],
        [2, 'Alaybey', { [v6g]: '45 J 0202', [v6c]: '45 J 0202' }],
    ])]);
    assert.deepStrictEqual(byPlate(res)['45 J 0101'], [3, 2]);
    assert.deepStrictEqual(byPlate(res)['45 J 0202'], [1, 0], '23:10→00:15 vardiya');
    assert.strictEqual(res.records[0].date, '2026-10-31');
}

// 3) Giriş ve çıkış farklı güzergah satırında → yine vardiya; aynı saatte iki satır → tek sefer
{
    const res = M.parseWorkbook([sheet('31.10.2026', YENI, [
        [1, 'Karaköy', { '16:10': '45 J 0202', '07:10': '45 J 0303' }],
        [2, 'Alaybey', { '17:15': '45 J 0202', '07:10': '45 J 0303' }],
        [3, 'Bozköy', { '08:15': '45 J 0303' }],
    ])]);
    assert.deepStrictEqual(byPlate(res)['45 J 0202'], [1, 0]);
    assert.deepStrictEqual(byPlate(res)['45 J 0303'], [1, 0], 'aynı saat iki satırda = 1 sefer');
    assert.ok(res.notices.some(n => /45 J 0303 07:10 saatinde Karaköy \+ Alaybey/.test(n)));
}

// 4) Eşleşmeyen giriş/çıkış = tek; NO'suz satır da okunur; hücrede iki plaka; okunamayan hücre uyarısı
{
    const res = M.parseWorkbook([sheet('31.10.2026', YENI, [
        [1, 'Karaköy', { '06:10': '45J101', '15:40': '45 J 0505 / 45 J 0606' }],
        ['', 'Ek güzergah', { '16:15': '45 J 0404', '19:15': 'İPTAL' }],
    ])]);
    assert.deepStrictEqual(byPlate(res)['45 J 0101'], [0, 1], 'çıkışı olmayan giriş = 1 tek');
    assert.deepStrictEqual(byPlate(res)['45 J 0404'], [0, 1], 'NO boş satır atlanmaz');
    assert.deepStrictEqual(byPlate(res)['45 J 0505'], [0, 1]);
    assert.deepStrictEqual(byPlate(res)['45 J 0606'], [0, 1]);
    assert.ok(res.notices.some(n => /okunamayan hücreler.*İPTAL/.test(n)));
    assert.ok(res.corrections.some(c => c.original === '45J101' && c.normalized === '45 J 0101'));
    assert.ok(res.records.find(r => r.plate === '45 J 0101').detay.includes('06:10 (çıkışı yok)'));
}

// 5) Saat sütunu olmayan sütunlar (TOPLAM, not) okunmaz; kurallarda olmayan saat tek sayılır ve uyarılır
{
    const s = sheet('31.10.2026', [...YENI, '12:00'], [[1, 'Karaköy', { '12:00': '45 J 0707', '06:10': '45 J 0707', '07:50': '45 J 0707' }]], { extraHead: ['TOPLAM'] });
    s.rows[s.rows.length - 1].push('45 J 9999');
    const res = M.parseWorkbook([s]);
    assert.deepStrictEqual(byPlate(res)['45 J 0707'], [1, 1]);
    assert.strictEqual(byPlate(res)['45 J 9999'], undefined, 'TOPLAM sütunu okunmaz');
    assert.ok(res.notices.some(n => /12:00 saati kurallarda yok/.test(n)));
}

// 6) Tarih: sekme adı ile TARİH çelişirse sekme atlanır; "(2)" kopyada sayfadaki tarih; aynı tarih iki sekmede → atlanır; ÖRNEK sessizce atlanır
{
    const P = { '13:40': '45 J 0808', '15:40': '45 J 0808' };
    const res = M.parseWorkbook([
        sheet('31.10.2026', YENI, [[1, 'Karaköy', P]]),
        sheet('31.10.2026', YENI, [[1, 'Karaköy', P]], { name: '01.11.2026' }),
        sheet('02.11.2026', YENI, [[1, 'Karaköy', P]], { name: '01.11.2026 (2)' }),
        sheet('03.11.2026', YENI, [[1, 'Karaköy', P]], { name: 'ÖRNEK' }),
    ]);
    assert.deepStrictEqual(res.records.map(r => [r.date, r.vardiya, r.tek]), [['2026-10-31', 1, 0], ['2026-11-02', 1, 0]]);
    assert.ok(res.notices.some(n => /"01\.11\.2026" sekmesi ATLANDI: sekme adı 01\.11\.2026, sayfadaki TARİH 31\.10\.2026/.test(n)));
    assert.ok(!res.notices.some(n => /ÖRNEK/.test(n)));
    const dup = M.parseWorkbook([sheet('05.11.2026', YENI, [[1, 'A', P]], { name: 'Pzt' }), sheet('05.11.2026', YENI, [[1, 'A', P]], { name: 'Pzt kopya' })]);
    assert.strictEqual(dup.records.length, 0, 'aynı tarih iki sekmede: ikisi de aktarılmaz');
    assert.ok(dup.notices.some(n => /05\.11\.2026 tarihi birden fazla sekmede/.test(n)));
    const noDate = M.parseWorkbook([sheet('07.11.2026', YENI, [[1, 'A', P]], { noDate: true })]);
    assert.strictEqual(noDate.records[0].date, '2026-11-07', 'TARİH hücresi yoksa sekme adı');
}

// 7) Yön satırı kuralla çelişirse uyarı
{
    const res = M.parseWorkbook([sheet('31.10.2026', ['06:10', '07:50', '13:40', '15:40'], [[1, 'A', { '06:10': '45 J 0101' }]], { dir: ['ÇIKIŞ', 'ÇIKIŞ', 'GİRİŞ', 'ÇIKIŞ'] })]);
    assert.ok(res.notices.some(n => /06:10 sütunu Excel'de "ÇIKIŞ" yazıyor ama kurala göre vardiya GİRİŞ/.test(n)));
    assert.strictEqual(res.records.length, 1, 'yön satırı veri sayılmaz');
}

// 8) Aynı uyarı birçok sekmede çıkarsa tek satırda toplanır
{
    const T = ['06:10', '07:50', '12:00', '13:40', '15:40'];
    const P = { '06:10': '45 J 0101' };
    const res = M.parseWorkbook(['01.11.2026', '02.11.2026', '03.11.2026'].map(d => sheet(d, T, [[1, 'A', P]])));
    const unk = res.notices.filter(n => /12:00 saati kurallarda yok/.test(n));
    assert.strictEqual(unk.length, 1, 'tekrarlanan uyarı tek satır');
    assert.ok(/\(3 sekmede: 01\.11\.2026, 02\.11\.2026, 03\.11\.2026\)/.test(unk[0]), unk[0]);
    const one = M.parseWorkbook([sheet('01.11.2026', T, [[1, 'A', P]])]);
    assert.ok(one.notices.some(n => n.startsWith('01.11.2026: 12:00 saati')), 'tek sekmede sekme adı başta');
}

// 9) Excel tarih hücresi (seri numarası) gün/ay karıştırmadan okunur; sekme adıyla çelişmez
{
    let XLSX = null;
    try { XLSX = require('xlsx'); } catch (_) { /* paket kurulu değilse bu adım atlanır */ }
    if (XLSX) {
        const ws = XLSX.utils.aoa_to_sheet([['MSH'], [new Date(Date.UTC(2026, 10, 5))]], { cellDates: true });
        ws.A2.z = 'm/d/yyyy';
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '05.11.2026');
        const back = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
        const w = back.Sheets['05.11.2026'];
        assert.strictEqual(M.typedSheetDate(w, XLSX), '2026-11-05', 'm/d/yyyy biçimli tarih hücresi');
        assert.strictEqual(M.typedSheetDate(XLSX.utils.aoa_to_sheet([['TARİH:05.11.2026'], [123]]), XLSX), null, 'metin ve küçük sayı tarih değildir');
        const rows = [[], ['11/5/2026'], [], [], [], ['NO', 'GÜZERGAH', ...YENI], [1, 'A', '45 J 0101', '45 J 0101']];
        const res = M.parseWorkbook([{ name: '05.11.2026', rows, typedDate: '2026-11-05' }]);
        assert.deepStrictEqual(res.records.map(r => [r.date, r.vardiya]), [['2026-11-05', 1]]);
    } else {
        console.log('  (xlsx paketi yok: 9. adım atlandı)');
    }
}

// 10) Gerçek dosyalarda görülen durumlar
{
    const T = YENI;
    // "TOPLAMA NOKTASI" güzergahı TOPLAM satırı sanılıp atlanmaz; gerçek TOPLAM satırı atlanır
    let res = M.parseWorkbook([sheet('05.11.2026', T, [[1, 'TOPLAMA NOKTASI', { '06:10': '45 J 0101', '07:50': '45 J 0101' }], ['', 'TOPLAM', { '09:15': '45 J 0909' }]])]);
    assert.deepStrictEqual(byPlate(res), { '45 J 0101': [1, 0] });
    // İPTAL / gelmedi yazan hücre sayılmaz, uyarılır; not yazılan hücre sayılır, uyarılır
    res = M.parseWorkbook([sheet('05.11.2026', T, [[1, 'A', { '06:10': '45 J 0101 İPTAL', '07:50': '45 J 0101 (gelmedi)', '09:15': '45 J 0202 şoför Ali', '18:15': 'arızalı 45 J 0303' }]])]);
    assert.deepStrictEqual(byPlate(res), { '45 J 0202': [0, 1] });
    assert.ok(res.notices.some(n => /SAYILMADI.*İPTAL.*gelmedi.*arızalı/.test(n)), res.notices.join('\n'));
    assert.ok(res.notices.some(n => /not olan hücreler.*şoför Ali/.test(n)));
    // İptal kelimesi ayrı kelime olarak geçerse sayılmaz; yalnız plakalar varsa not sayılmaz
    assert.strictEqual(M.platesInCell('45 J 0101 YOK').cancelled, true);
    assert.strictEqual(M.platesInCell('45 J 0101 / 45 J 0202').note, false);
    // 2 haneli yıl
    const r2 = M.parseWorkbook([sheet('05.11.26', T, [[1, 'A', { '09:15': '45 J 0101' }]], { name: 'Perşembe' })]);
    assert.strictEqual(r2.records[0].date, '2026-11-05');
    // Gizli sekme aktarılmaz
    const hid = M.parseWorkbook([{ ...sheet('05.11.2026', T, [[1, 'A', { '09:15': '45 J 0101' }]]), hidden: true }]);
    assert.strictEqual(hid.records.length, 0); assert.ok(hid.notices.some(n => /gizli sekme/.test(n)));
    // Birleştirilmiş hücre: GİRİŞ+ÇIKIŞ'a birleşik plaka 1 vardiya; saat sütunu dışına taşan birleşim (not satırı) okunmaz
    const sh = sheet('05.11.2026', T, [[1, 'A', { '06:10': '45 J 0101' }], ['', '', {}]]);
    const hi = sh.rows.length - 2, note = sh.rows.length - 1, c0 = 2 + T.indexOf('06:10'), c1 = 2 + T.indexOf('07:50');
    sh.rows[note][0] = 'NOT: örnek 45 J 0999';
    const merged = M.parseSheet(sh.rows, '2026-11-05', 'x', [{ s: { r: hi, c: c0 }, e: { r: hi, c: c1 } }, { s: { r: note, c: 0 }, e: { r: note, c: 17 } }]);
    assert.deepStrictEqual(merged.records.map(r => [r.plate, r.vardiya, r.tek]), [['45 J 0101', 1, 0]]);
}

console.log('msh import OK');
