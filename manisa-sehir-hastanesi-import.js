// ============================================================
// Manisa Şehir Hastanesi Özel Puantaj Import Modülü
// Sadece "Manisa Şehir Hastanesi" fabrikasına giriş yapılır.
// Diğer fabrikaları/import sistemlerini etkilemez.
// ============================================================
(function () {
    'use strict';

    const FACTORY_NAME = 'Manisa Şehir Hastanesi';
    const REGION = 'Manisa';

    // ── Saat kuralları ────────────────────────────────────────────────────
    // Vardiya: aynı plaka bir çiftin hem GİRİŞ hem ÇIKIŞ saatinde varsa 1 vardiya.
    // Çiftin yalnızca bir saatinde varsa 1 tek. TEK saatleri her zaman 1 tek.
    // Sütunlar konumla değil başlıktaki saatle eşleşir (en yakın saat, en fazla
    // TOLERANCE_MIN dakika fark). Böylece eski şablon (06:15, 09:00, 16:00, 23:00, 00:00)
    // ve sütun sırası değişmiş dosyalar da doğru okunur.
    const PAIRS = [
        { id: 'v1', giris: '06:10', cikis: '07:50' },
        { id: 'v2', giris: '07:10', cikis: '08:15' },
        { id: 'v3', giris: '13:40', cikis: '15:40' },
        { id: 'v4', giris: '16:10', cikis: '17:15' },
        { id: 'v5', giris: '22:10', cikis: '23:20' },
        { id: 'v6', giris: '23:10', cikis: '00:15' },
    ];
    const TEK_TIMES = ['09:15', '16:15', '18:15', '19:15'];
    const TOLERANCE_MIN = 15;
    const SLOTS = [].concat(
        ...PAIRS.map(p => [
            { id: p.id + 'g', time: p.giris, pair: p.id, dir: 'giris' },
            { id: p.id + 'c', time: p.cikis, pair: p.id, dir: 'cikis' },
        ]),
        TEK_TIMES.map((t, i) => ({ id: 't' + (i + 1), time: t, pair: null, dir: 'tek' }))
    );
    const confirmLabel = n => `${n} Kaydı Manisa Şehir Hastanesine Aktar`;
    const RULES_TEXT = 'Vardiya: ' + PAIRS.map(p => `${p.giris}→${p.cikis}`).join(' · ') + ' | Tek: ' + TEK_TIMES.join(' · ');

    // ── Yardımcı fonksiyonlar ──────────────────────────────────────────────

    function notify(message, type = 'info') {
        try {
            if (window.Toast?.show) { window.Toast.show(message, type); return; }
        } catch (_) {}
        alert(message);
    }

    function txt(v) { return String(v ?? '').replace(/\s+/g,' ').trim(); }

    function norm(v) {
        return txt(v).toLocaleUpperCase('tr-TR')
            .replace(/İ/g,'I').replace(/ı/g,'I')
            .normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    }

    /**
     * Plaka normalizer — Manisa Şehir Hastanesi özel
     * Giriş: "45 J 994", "45J 994", "45  J 1089", "45 J 084", "45 J 1857"
     * Çıkış: "45 J 0994", "45 J 0994", "45 J 1089", "45 J 0084", "45 J 1857"
     * Sayısal kısım her zaman 4 haneye pad edilir.
     */
    function normalizePlate(raw) {
        if (!raw || typeof raw !== 'string') return '';
        let s = raw.toLocaleUpperCase('tr-TR').replace(/\s+/g,' ').trim();
        if (!s || !/\d/.test(s)) return '';
        if (window.PlateUtils && window.PlateUtils.isStandard(s)) return window.PlateUtils.canonical(s);
        // Compact et: tüm boşlukları kaldır
        const compact = s.replace(/\s+/g,'');
        // Standart Türk plaka: 2 rakam + 1-3 harf + 2-4 rakam
        const m = compact.match(/^(\d{2})([A-ZÇĞİÖŞÜ]{1,3})(\d{2,4})$/);
        if (m) {
            const sayisal = m[3].padStart(4,'0');
            return `${m[1]} ${m[2]} ${sayisal}`;
        }
        // Match olmadıysa olduğu gibi döndür (ama boşlukları normalize et)
        return s.replace(/\s+/g,' ');
    }

    // "05.11.2026", "5/11/2026", "05-11-26" → "2026-11-05" (gün.ay.yıl; 2 haneli yıl 20xx)
    function parseDmy(value) {
        const m = txt(value).match(/(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})(?!\d)/);
        if (!m) return null;
        const d = parseInt(m[1],10), mo = parseInt(m[2],10);
        let y = parseInt(m[3],10); if (y < 100) y += 2000;
        const date = new Date(Date.UTC(y, mo-1, d));
        if (date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d) return null;
        return `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    }
    const parseDateFromSheetName = name => parseDmy(name);   // "06.10.2026 (3)", "02.10.2026"
    const parseDateFromCell = value => (value ? parseDmy(value) : null); // "TARİH:02.10.2026"

    // Sayfa içindeki "TARİH:" hücresi (ilk 5 satır, ilk 4 sütun)
    function dateFromCells(rows) {
        let v = parseDateFromCell(rows?.[1]?.[0]) || parseDateFromCell(rows?.[0]?.[0]);
        for (let r = 0; !v && r <= 4; r++) {
            for (let c = 0; c <= 3; c++) { v = parseDateFromCell(rows?.[r]?.[c]); if (v) break; }
        }
        return v;
    }

    /**
     * Her sekmenin tarihini belirler. Sekme adı ile sayfadaki TARİH farklıysa tahmin yapılmaz:
     * sekme atlanır (yanlış güne yazıp o günün kaydını ezmemek için). Yalnızca "(2)" gibi kopya
     * ekli sekme adlarında sayfadaki tarih esas alınır. Aynı tarihe düşen birden fazla sekme de atlanır.
     * sheets: [{ name, rows }] → [{ name, rows, date, skip, notice }]
     */
    /**
     * Excel'in tarih olarak sakladığı TARİH hücresi (A1:D5). Seri numarasından okunur; böylece hücre
     * biçimi "m/d/yyyy" olsa bile gün/ay karışmaz. ws: SheetJS sayfası, X: XLSX.
     */
    function typedSheetDate(ws, X) {
        for (let r = 0; r <= 4; r++) {
            for (let c = 0; c <= 3; c++) {
                const cell = ws && ws[X.utils.encode_cell({ r, c })];
                if (!cell || cell.t !== 'n' || !(cell.v >= 20000 && cell.v < 80000)) continue;
                if (!/\d[\/.\-]\d+[\/.\-]\d/.test(String(cell.w || ''))) continue;
                const p = X.SSF.parse_date_code(cell.v);
                if (p && p.y) return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
            }
        }
        return null;
    }

    const trDate = iso => (iso ? iso.split('-').reverse().join('.') : '');
    function resolveSheetDates(sheets) {
        const out = sheets.map(sh => {
            if (/^ORNEK/.test(norm(sh.name))) return { ...sh, date: null, skip: true, silent: true };
            if (sh.hidden) return { ...sh, date: null, skip: true, notice: `"${sh.name}" gizli sekme olduğu için atlandı. Aktarılsın istiyorsanız sekmeyi Excel'de gösterin.` };
            const fromName = parseDateFromSheetName(sh.name);
            const fromCell = sh.typedDate || dateFromCells(sh.rows);
            if (fromName && fromCell && fromName !== fromCell) {
                if (/\(\d+\)\s*$/.test(sh.name)) {
                    return { ...sh, date: fromCell, notice: `"${sh.name}" kopya sekmesinde sayfadaki tarih (${trDate(fromCell)}) esas alındı.` };
                }
                return { ...sh, date: null, skip: true, notice: `⛔ "${sh.name}" sekmesi ATLANDI: sekme adı ${trDate(fromName)}, sayfadaki TARİH ${trDate(fromCell)}. Hangisi doğruysa diğerini düzeltip tekrar yükleyin.` };
            }
            const date = fromCell || fromName;
            if (!date) return { ...sh, date: null, skip: true, notice: `"${sh.name}" sekmesinde geçerli tarih bulunamadı, atlandı.` };
            return { ...sh, date };
        });
        const byDate = new Map();
        out.filter(x => !x.skip).forEach(x => { if (!byDate.has(x.date)) byDate.set(x.date, []); byDate.get(x.date).push(x); });
        byDate.forEach((list, date) => {
            if (list.length < 2) return;
            list.forEach(x => { x.skip = true; x.notice = null; });
            list[0].notice = `⛔ ${trDate(date)} tarihi birden fazla sekmede var (${list.map(x => `"${x.name}"`).join(', ')}); hiçbiri aktarılmadı. Kopyalanan sekmenin TARİH hücresini düzeltin.`;
        });
        return out;
    }

    // Saat okuma: "06:10", "6:10:00", "06.10", "6:10 PM", "1900-01-01 00:15:00", 0.2569 (gün kesri) → dakika
    function parseTime(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return v >= 0 && v < 1 ? Math.round(v * 1440) % 1440 : null;
        const s = txt(v);
        if (/^0?\.\d+$/.test(s)) return Math.round(parseFloat(s) * 1440) % 1440;
        const re = /(\d{1,2})[:.](\d{2})(?![.\/]\d)(?::\d{2})?\s*(AM|PM|ÖÖ|ÖS)?/gi;
        let m, last = null;
        while ((m = re.exec(s))) last = m;
        if (!last) return null;
        let h = parseInt(last[1], 10);
        const mi = parseInt(last[2], 10);
        const ap = (last[3] || '').toUpperCase();
        if (ap === 'PM' || ap === 'ÖS') { if (h < 12) h += 12; } else if ((ap === 'AM' || ap === 'ÖÖ') && h === 12) h = 0;
        if (h === 24 && mi === 0) h = 0;
        if (h > 23 || mi > 59) return null;
        return h * 60 + mi;
    }
    // Başlık hücresi yalnızca saat içermeli ("06:10", "6:10:00", "06.10", "6:10 PM", "1900-01-01 00:15:00", gün kesri)
    function headerTime(v) {
        if (typeof v === 'number') return parseTime(v);
        const s = txt(v);
        if (!/^(?:1899-12-3[01][ T]|1900-01-0\d[ T])?\d{1,2}[:.]\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:AM|PM|ÖÖ|ÖS)?$|^0?\.\d+$/i.test(s)) return null;
        return parseTime(s);
    }
    const toMin = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
    const fmtMin = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const minDist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 1440 - d); };
    const slotLabel = sl => (sl.dir === 'tek' ? `${sl.time} Tek` : `${sl.time} Vardiya ${sl.dir === 'giris' ? 'giriş' : 'çıkış'}`);

    /**
     * Başlık satırındaki saat sütunlarını kural saatlerine eşler (her saat tek bir sütuna).
     * En yakın eşleşmeler önce atanır. Döndürür: { cols: Map(colIndex → slot), unknown: [{col, time}], changed: [text] }
     */
    function mapColumns(headerRow) {
        const times = [];
        (headerRow || []).forEach((v, i) => { const t = headerTime(v); if (t !== null) times.push({ col: i, t }); });
        const cand = [];
        times.forEach(x => SLOTS.forEach(sl => { const d = minDist(x.t, toMin(sl.time)); if (d <= TOLERANCE_MIN) cand.push({ col: x.col, t: x.t, sl, d }); }));
        cand.sort((a, b) => a.d - b.d || a.col - b.col);
        const cols = new Map(), used = new Set(), changed = [];
        cand.forEach(c => {
            if (cols.has(c.col) || used.has(c.sl.id)) return;
            cols.set(c.col, c.sl); used.add(c.sl.id);
            if (c.d) changed.push(`${fmtMin(c.t)} → ${slotLabel(c.sl)}`);
        });
        const unknown = times.filter(x => !cols.has(x.col)).map(x => ({ col: x.col, time: fmtMin(x.t) }));
        return { cols, unknown, changed };
    }

    const isHeaderRow = row => (row || []).filter(v => headerTime(v) !== null).length >= 4;

    // Hücrede sefer yapılmadığını söyleyen kelimeler: plaka olsa da sayılmaz
    const CANCEL_RE = /(^|[^A-Z])(IPTAL|GELMEDI|GITMEDI|YAPILMADI|YOK|ARIZA|ARIZALI|BOS)([^A-Z]|$)/;

    /**
     * Bir hücredeki plakalar ("45 J 0505 / 45 J 0606" gibi birden fazla olabilir).
     * Döndürür: { plates, bad (plaka yok), cancelled (iptal/gelmedi yazıyor → sayılmaz), note (plaka dışında yazı var) }
     */
    function platesInCell(value) {
        const raw = txt(value);
        if (!raw) return { plates: [], bad: false, cancelled: false, note: false };
        const PU = (typeof window !== 'undefined' && window.PlateUtils) || null;
        const plates = [];
        let rest = '';
        raw.toLocaleUpperCase('tr-TR').split(/[\/,;+&|\n]+|\s+-\s+|\s+VE\s+/).map(x => x.trim()).filter(Boolean).forEach(part => {
            if (PU ? PU.isStandard(part) : /^\d{2}\s*[A-ZÇĞİÖŞÜ]{1,3}\s*\d{2,5}$/.test(part)) { plates.push({ raw: part, plate: normalizePlate(part) }); return; }
            const re = /0?\d{2}\s*[A-ZÇĞİÖŞÜ]{1,3}\s*\d{2,5}/g;
            let m; while ((m = re.exec(part))) plates.push({ raw: m[0], plate: normalizePlate(m[0]) });
            rest += ' ' + part.replace(re, ' ');
        });
        const found = plates.filter(p => p.plate);
        const restN = norm(rest);
        return {
            plates: found,
            bad: !found.length,
            cancelled: found.length > 0 && CANCEL_RE.test(restN),
            note: found.length > 0 && /[A-Z0-9]/.test(restN),
        };
    }

    /**
     * Bir günün (sekmenin) satırlarını okur. Eşleştirme plaka bazında GÜN içinde yapılır:
     * giriş bir güzergah satırında, çıkış başka satırda olsa da vardiya sayılır.
     * Aynı plaka aynı saat sütununda birden çok satırda yazılıysa tek sefer sayılır (araç aynı anda iki yerde olamaz).
     * Döndürür: { records: [{date, plate, vardiya, tek, detay}], warnings, plateCorrections, columnNotes }
     */
    function parseSheet(rows, date, sheetName, merges) {
        const warnings = [], plateCorrections = [], columnNotes = [];
        const headerIdx = rows.findIndex(isHeaderRow);
        if (headerIdx < 0) {
            warnings.push(`${sheetName}: saat başlık satırı bulunamadı, atlandı.`);
            return { records: [], warnings, plateCorrections, columnNotes };
        }
        const byPlate = new Map(); // plate -> { slots: Map(slotId -> [güzergah]), extra: Map(col -> [güzergah]) }
        const bad = [], cancelled = [], noted = [];
        const dup = [];
        let map = null, timeCols = new Set();
        // Birleştirilmiş hücre (ör. plaka GİRİŞ+ÇIKIŞ sütunlarına birleştirilmiş): Excel'de görünen değer
        // birleşimin kapsadığı her saat sütununa yazılır. Saat sütunu dışına taşan birleşimler (notlar) okunmaz.
        const mergeList = (merges || []).filter(m => m && m.s && m.e && (m.e.c > m.s.c || m.e.r > m.s.r));
        const cellAt = (ri, col) => {
            const own = (rows[ri] || [])[col];
            if (txt(own)) return own;
            for (const m of mergeList) {
                if (ri < m.s.r || ri > m.e.r || col < m.s.c || col > m.e.c || m.s.r <= headerIdx) continue;
                for (let c = m.s.c; c <= m.e.c; c++) if (!timeCols.has(c)) return own;
                return (rows[m.s.r] || [])[m.s.c];
            }
            return own;
        };
        for (let ri = headerIdx; ri < rows.length; ri++) {
            const row = rows[ri] || [];
            if (isHeaderRow(row)) {
                map = mapColumns(row);
                timeCols = new Set([...map.cols.keys()].concat(map.unknown.map(u => u.col)));
                map.changed.forEach(c => { if (!columnNotes.includes(c)) columnNotes.push(c); });
                map.unknown.forEach(u => warnings.push(`${sheetName}: ${u.time} saati kurallarda yok; bu sütundaki plakalar TEK sayıldı.`));
                // Yön satırı (GİRİŞ/ÇIKIŞ): çelişki varsa uyar
                const next = rows[ri + 1] || [];
                if (next.some(v => /GIRIS|CIKIS/.test(norm(v)))) {
                    map.cols.forEach((sl, col) => {
                        const d = norm(next[col]);
                        // TEK saatleri her zaman tek sayılır; eski şablon üstlerine GİRİŞ/ÇIKIŞ yazsa da uyarı gerekmez
                        if ((sl.dir === 'giris' && /CIKIS/.test(d)) || (sl.dir === 'cikis' && /GIRIS/.test(d))) {
                            warnings.push(`${sheetName}: ${txt(row[col])} sütunu Excel'de "${txt(next[col])}" yazıyor ama kurala göre vardiya ${sl.dir === 'giris' ? 'GİRİŞ' : 'ÇIKIŞ'}.`);
                        }
                    });
                    ri++;
                }
                continue;
            }
            // "TOPLAM" / "GENEL TOPLAM" satırı atlanır ("TOPLAMA NOKTASI" gibi güzergahlar atlanmaz)
            if (row.some(v => /^(GENEL\s+)?TOPLAM(\s|:|$)/.test(norm(v)))) continue;
            const route = txt(row[1]) || txt(row[0]) || `${ri + 1}. satır`;
            const cols = [...map.cols.keys()].concat(map.unknown.map(u => u.col));
            cols.forEach(col => {
                const cell = cellAt(ri, col);
                if (!txt(cell)) return;
                const { plates, bad: isBad, cancelled: isCancelled, note } = platesInCell(cell);
                const where = `${route} / ${txt(rows[headerIdx][col])}: "${txt(cell)}"`;
                if (isBad) { bad.push(where); return; }
                if (isCancelled) { cancelled.push(where); return; }
                if (note) noted.push(where);
                plates.forEach(({ raw, plate }) => {
                    if (raw.toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ') !== plate && !plateCorrections.some(c => c.original === raw && c.normalized === plate)) plateCorrections.push({ original: raw, normalized: plate });
                    if (!byPlate.has(plate)) byPlate.set(plate, { slots: new Map(), extra: new Map() });
                    const e = byPlate.get(plate);
                    const sl = map.cols.get(col);
                    const bucket = sl ? e.slots : e.extra;
                    const k = sl ? sl.id : col;
                    if (!bucket.has(k)) bucket.set(k, []);
                    const list = bucket.get(k);
                    if (list.length) dup.push(`${plate} ${sl ? sl.time : txt(rows[headerIdx][col])} saatinde ${[...list, route].join(' + ')} satırlarında; 1 sefer sayıldı.`);
                    list.push(route);
                });
            });
        }
        const short = list => list.slice(0, 12).join(' · ') + (list.length > 12 ? ` · +${list.length - 12} hücre` : '');
        if (cancelled.length) warnings.push(`${sheetName}: iptal/gelmedi yazan hücreler SAYILMADI: ${short(cancelled)}`);
        if (noted.length) warnings.push(`${sheetName}: plakanın yanında not olan hücreler (sefer sayıldı, kontrol edin): ${short(noted)}`);
        if (bad.length) warnings.push(`${sheetName}: plaka olarak okunamayan hücreler (sayılmadı): ${bad.slice(0, 12).join(' · ')}${bad.length > 12 ? ` · +${bad.length - 12} hücre` : ''}`);
        dup.forEach(d => warnings.push(`${sheetName}: ${d}`));

        const records = [];
        byPlate.forEach((e, plate) => {
            const vPairs = PAIRS.filter(p => e.slots.has(p.id + 'g') && e.slots.has(p.id + 'c'));
            const paired = new Set(vPairs.flatMap(p => [p.id + 'g', p.id + 'c']));
            const tekSlots = SLOTS.filter(sl => e.slots.has(sl.id) && !paired.has(sl.id));
            const tekExtra = [...e.extra.keys()].map(col => txt(rows[headerIdx][col]));
            const detay = [
                vPairs.length ? 'Vardiya: ' + vPairs.map(p => `${p.giris}→${p.cikis}`).join(', ') : '',
                (tekSlots.length || tekExtra.length) ? 'Tek: ' + tekSlots.map(sl => sl.dir === 'tek' ? sl.time : `${sl.time} (${sl.dir === 'giris' ? 'çıkışı yok' : 'girişi yok'})`).concat(tekExtra.map(t => `${t} (tanımsız saat)`)).join(', ') : ''
            ].filter(Boolean).join(' · ');
            records.push({ date, plate, vardiya: vPairs.length, tek: tekSlots.length + tekExtra.length, detay, sheetName });
        });
        records.sort((a, b) => a.plate.localeCompare(b.plate, 'tr'));
        return { records, warnings, plateCorrections, columnNotes };
    }

    /**
     * Tüm çalışma kitabı: [{ name, rows }] → { records, notices, corrections }
     * (Tarayıcıdan bağımsız; testlerde doğrudan çağrılır.)
     */
    function parseWorkbook(sheets) {
        const corrections = [], records = [], columnNotes = [];
        // Uyarılar sırayla tutulur; aynı uyarı birçok sekmede çıkıyorsa tek satırda toplanır.
        const items = [], groups = new Map();
        const addSheetWarning = (sheet, text) => {
            if (!groups.has(text)) { const g = { text, sheets: [] }; groups.set(text, g); items.push(g); }
            groups.get(text).sheets.push(sheet);
        };
        resolveSheetDates(sheets).forEach(sh => {
            if (sh.notice) items.push(sh.notice);
            if (sh.skip) return;
            const r = parseSheet(sh.rows, sh.date, sh.name, sh.merges);
            const pre = `${sh.name}: `;
            r.warnings.forEach(w => (w.startsWith(pre) ? addSheetWarning(sh.name, w.slice(pre.length)) : items.push(w)));
            records.push(...r.records);
            r.plateCorrections.forEach(c => { if (!corrections.some(x => x.original === c.original && x.normalized === c.normalized)) corrections.push(c); });
            r.columnNotes.forEach(c => { if (!columnNotes.includes(c)) columnNotes.push(c); });
        });
        const notices = items.map(it => {
            if (typeof it === 'string') return it;
            if (it.sheets.length === 1) return `${it.sheets[0]}: ${it.text}`;
            const names = it.sheets.length > 6 ? it.sheets.slice(0, 5).join(', ') + ` … +${it.sheets.length - 5}` : it.sheets.join(', ');
            return `${it.text} (${it.sheets.length} sekmede: ${names})`;
        });
        if (columnNotes.length) notices.unshift(`Saat başlıkları kurallara göre eşleştirildi: ${columnNotes.join(' · ')}`);
        return { records: consolidate(records), notices, corrections };
    }

    // Aynı tarih + plaka tek satırda (tarih çakışan sekmeler yukarıda zaten ayıklanır)
    function consolidate(records) {
        const map = new Map();
        records.forEach(r => {
            const key = `${r.date}|${norm(r.plate)}`;
            if (!map.has(key)) map.set(key, { date: r.date, plate: r.plate, vardiya: 0, tek: 0, detay: '' });
            const entry = map.get(key);
            entry.vardiya += r.vardiya;
            entry.tek += r.tek;
            entry.detay = [entry.detay, r.detay].filter(Boolean).join(' | ');
        });
        return [...map.values()];
    }

    async function fetchAllRows(supabase, table, columns, scope) {
        const SIZE = 1000;
        const rows = [];
        for (let start = 0; ; start += SIZE) {
            let q = supabase.from(table).select(columns);
            if (scope) q = scope(q);
            const { data, error } = await q.order('id', { ascending: true }).range(start, start + SIZE - 1);
            if (error) throw new Error(`${table} alınamadı: ${error.message}`);
            rows.push(...(data || []));
            if (!data || data.length < SIZE) return rows;
        }
    }

    function assignKey(cId, vId) { return `${cId}|${vId}`; }

    /** Kayıtları veritabanıyla eşleştirir → { rows, notices } */
    async function validate(records) {
        const supabase = window.supabaseClient;
        if (!supabase) throw new Error('Veritabanı bağlantısı hazır değil.');

        const custRows = await fetchAllRows(supabase, 'musteriler', 'id, ad');
        const customer = custRows.find(c => norm(c.ad) === norm(FACTORY_NAME));
        const dates = records.map(r => r.date).sort();
        // Puantajın tamamı değil, yalnızca bu fabrikanın dosyadaki tarih aralığı okunur.
        const [vehRows, asgRows, curRows] = await Promise.all([
            fetchAllRows(supabase, 'araclar', 'id, plaka'),
            customer ? fetchAllRows(supabase, 'musteri_arac_tanimlari', 'id, musteri_id, arac_id', q => q.eq('musteri_id', customer.id)) : [],
            customer && dates.length
                ? fetchAllRows(supabase, 'musteri_servis_puantaj', 'id, tarih, arac_id, musteri_id, bolge',
                    q => q.eq('musteri_id', customer.id).gte('tarih', dates[0]).lte('tarih', dates[dates.length - 1]))
                : [],
        ]);

        const vehicles  = new Map(vehRows.map(v => [norm(normalizePlate(v.plaka)), v]));
        const vehicleIndex = window.PlateUtils ? window.PlateUtils.buildVehicleIndex(vehRows) : null;
        const assignments = new Set(asgRows.map(r => assignKey(r.musteri_id, r.arac_id)));
        const curMap = new Map(curRows.map(r => [`${r.tarih}|${r.arac_id}|${r.musteri_id}|${r.bolge||REGION}`, r.id]));
        const otherRegion = new Map(); // tarih|arac_id → başka bölge adları (aynı gün iki kayıt = çift sayım riski)
        curRows.forEach(r => {
            if ((r.bolge || REGION) === REGION) return;
            const k = `${r.tarih}|${r.arac_id}`;
            otherRegion.set(k, (otherRegion.get(k) || []).concat(r.bolge));
        });
        const seen = new Map(); // tarih|arac_id → plaka (iki farklı yazım aynı araca düşerse)

        const rows = records.map((record, idx) => {
            const errors = [], warnings = [];

            if (!customer) {
                errors.push(`"${FACTORY_NAME}" adına fabrika kartı sistemde yok. Lütfen önce Fabrikalar menüsünden ekleyin.`);
            }

            const vehicle = (vehicleIndex && window.PlateUtils.findVehicle(vehicleIndex, record.plate)) || vehicles.get(norm(record.plate));
            const vehicleCheck = window.PuantajImportShared.vehicleCheck(record.plate, vehicle);
            if (!vehicleCheck.ok) errors.push(vehicleCheck.error);
            if (vehicleCheck.warning) warnings.push(vehicleCheck.warning);
            const needsAssign = Boolean(customer && (vehicleCheck.willCreate || (vehicle && !assignments.has(assignKey(customer.id, vehicle.id)))));
            if (needsAssign) warnings.push(`Araç, ${FACTORY_NAME} fabrikasına otomatik bağlanacak.`);

            if (vehicle) {
                const k = `${record.date}|${vehicle.id}`;
                if (seen.has(k)) errors.push(`${seen.get(k)} ile aynı araç (${vehicle.plaka}); aynı gün iki kez yazılamaz. Excel'deki plakayı düzeltin.`);
                else seen.set(k, record.plate);
            }

            const currentId = (customer && vehicle)
                ? (curMap.get(`${record.date}|${vehicle.id}|${customer.id}|${REGION}`) || null)
                : null;

            if (currentId) warnings.push('Bu tarih için mevcut kayıt var; üzerine yazılacak.');
            const other = vehicle && otherRegion.get(`${record.date}|${vehicle.id}`);
            if (other) warnings.push(`Bu gün için "${other.join('", "')}" bölgesinde ayrı bir kayıt daha var; ikisi birden hakedişe girer. Yanlışsa Puantaj sil ekranından kaldırın.`);

            return {
                ...record,
                line: idx + 1,
                customer,
                vehicle,
                needsAssign,
                willCreateVehicle: Boolean(vehicleCheck.willCreate),
                currentId,
                errors,
                warnings,
                messages: errors.concat(warnings),
                status: errors.length ? 'error' : warnings.length ? 'warning' : 'ready',
            };
        });

        // Dosyadaki günlerde olup dosyada bulunmayan eski kayıtlar (aktarım bunları silmez)
        const notices = [];
        if (customer) {
            const fileDays = new Set(dates);
            const fileKeys = new Set(rows.filter(r => r.vehicle).map(r => `${r.date}|${r.vehicle.id}`));
            const stale = curRows.filter(r => fileDays.has(r.tarih) && (r.bolge || REGION) === REGION && !fileKeys.has(`${r.tarih}|${r.arac_id}`));
            if (stale.length) {
                const days = new Set(stale.map(r => r.tarih)).size;
                notices.push(`Dosyadaki ${days} günde, bu dosyada olmayan ${stale.length} eski puantaj kaydı var. Aktarım bunlara dokunmaz; yanlışsa Fabrikalar › Puantaj sil ekranından kaldırın.`);
            }
        }
        return { rows, notices };
    }

    // ── Modal ──────────────────────────────────────────────────────────────

    function closeModal() {
        window.PuantajImportShared.closePreview();
        window._mshImportRows = null;
    }

    function renderPreview(validatedRows, allCorrections, notices) {
        const PIS = window.PuantajImportShared;
        const uniqueDays = new Set(validatedRows.map(r => r.date)).size;
        PIS.renderPreview({
            eyebrow: 'Manisa Şehir Hastanesi Puantaj Aktarımı',
            title: FACTORY_NAME,
            subtitle: `${uniqueDays} gün · Bölge: ${REGION} · ${RULES_TEXT}`,
            rows: validatedRows,
            corrections: allCorrections,
            notices,
            columns: [
                { label: 'Tarih', value: r => PIS.esc(r.date) },
                { label: 'Plaka', className: 'font-black text-white', value: r => PIS.esc(r.plate) },
                { label: 'Vardiya', align: 'center', value: r => PIS.countCell(r.vardiya) },
                { label: 'Tek', align: 'center', value: r => PIS.countCell(r.tek) },
                { label: 'Saatler', className: 'text-gray-400', value: r => PIS.esc(r.detay || '') },
            ],
            confirmId: 'confirm-msh-import',
            confirmLabel,
            onConfirm: 'confirmMshImport',
            onClose: 'closeMshImportModal',
        });
    }

    // ── Public API ─────────────────────────────────────────────────────────

    const core = { PAIRS, TEK_TIMES, TOLERANCE_MIN, SLOTS, parseTime, headerTime, mapColumns, platesInCell, parseSheet, resolveSheetDates, typedSheetDate, parseWorkbook, normalizePlate };
    window.MshImportCore = core;
    if (typeof module === 'object' && module.exports) module.exports = core;

    window.openMshImport = function () {
        document.getElementById('msh-file-input')?.click();
    };

    window.closeMshImportModal = closeModal;

    window.handleMshImport = async function (file) {
        if (!file) return;
        if (!/\.xlsx$/i.test(file.name)) {
            notify('Yalnızca .xlsx dosyaları desteklenir.', 'error');
            return;
        }
        await window.ensureXLSX?.();
        if (typeof XLSX === 'undefined') {
            notify('Excel okuyucusu yüklenemedi.', 'error');
            return;
        }

        try {
            notify('Manisa Şehir Hastanesi puantajı okunuyor...', 'info');

            const buffer = await file.arrayBuffer();
            // cellDates kapalı: tarih hücreleri seri numarası olarak kalır, typedSheetDate gün/ay karıştırmadan okur.
            const workbook = XLSX.read(buffer, { type: 'array' });

            const sheets = workbook.SheetNames.map((name, i) => {
                const ws = workbook.Sheets[name];
                // sheet_to_json satır/sütunları sayfa aralığının başından sayar; birleşimler de ona göre kaydırılır
                const start = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s : { r: 0, c: 0 };
                return {
                    name,
                    rows: XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false }),
                    typedDate: typedSheetDate(ws, XLSX),
                    hidden: Boolean(workbook.Workbook?.Sheets?.[i]?.Hidden),
                    merges: (ws['!merges'] || []).map(m => ({ s: { r: m.s.r - start.r, c: m.s.c - start.c }, e: { r: m.e.r - start.r, c: m.e.c - start.c } })),
                };
            });
            const { records: consolidated, notices, corrections: allCorrections } = parseWorkbook(sheets);

            if (!consolidated.length) {
                throw new Error('Aktarılacak plaka kaydı bulunamadı. ' + (notices.length ? notices.join(' ') : 'Dosyayı kontrol edin.'));
            }

            const { rows: validatedRows, notices: dbNotices } = await validate(consolidated);

            window._mshImportRows = validatedRows;
            renderPreview(validatedRows, allCorrections, dbNotices.concat(notices));

        } catch (err) {
            console.error('[MSH Import]', err);
            notify(err.message || 'Dosya okunamadı.', 'error');
        } finally {
            const inp = document.getElementById('msh-file-input');
            if (inp) inp.value = '';
        }
    };

    window.confirmMshImport = async function () {
        const btn = document.getElementById('confirm-msh-import');
        if (btn?.dataset.importing === 'true') return;

        // done: önceki denemede yazılmış satırlar (hata sonrası tekrar denemede yinelenmez)
        const rows = (window._mshImportRows || []).filter(r => !r.errors.length && !r.done);
        if (!rows.length) { notify('Aktarılacak geçerli kayıt yok.', 'error'); return; }

        const total = rows.length;
        const progress = done => { if (btn) btn.textContent = `Aktarılıyor... ${done}/${total}`; };
        if (btn) { btn.dataset.importing = 'true'; btn.disabled = true; }
        progress(0);

        const supabase = window.supabaseClient;
        const asgCache = new Set();
        const vehicleCache = new Map();
        let inserted = 0, updated = 0, assigned = 0, created = 0;
        const payloadOf = row => ({
            musteri_id: row.customer.id,
            arac_id: row.vehicle.id,
            tarih: row.date,
            vardiya: row.vardiya ? String(row.vardiya) : null,
            tek: row.tek ? String(row.tek) : null,
            gunluk_ucret: 0,
            bolge: REGION,
        });

        try {
            // 1) Yeni araçlar ve fabrika bağlantıları (az sayıda; sırayla)
            for (const row of rows) {
                if (!row.vehicle) {
                    row.vehicle = await window.PuantajImportShared.ensureVehicle(row.plate, vehicleCache);
                    if (!row.vehicle) throw new Error(`"${row.plate}" için araç açılamadı.`);
                    if (row.vehicle.created) { created++; row.vehicle.created = false; }
                }
                const ak = assignKey(row.customer.id, row.vehicle.id);
                if (row.needsAssign && !asgCache.has(ak)) {
                    const { error: ae } = await supabase.from('musteri_arac_tanimlari').insert({
                        musteri_id: row.customer.id,
                        arac_id: row.vehicle.id,
                        tarife_turu: row.vardiya > 0 ? 'Vardiya' : 'Tek',
                        tek_fiyat: 0,
                        vardiya_fiyat: 0,
                    });
                    if (ae && ae.code !== '23505') throw new Error(`Araç-fabrika ataması yapılamadı: ${ae.message}`);
                    asgCache.add(ak);
                    if (!ae) assigned++;
                }
            }

            // 2) Mevcut kayıtların güncellenmesi (aynı anda en fazla 6 istek)
            const updates = rows.filter(r => r.currentId);
            for (let i = 0; i < updates.length; i += 6) {
                await Promise.all(updates.slice(i, i + 6).map(async row => {
                    const { error } = await supabase.from('musteri_servis_puantaj').update(payloadOf(row)).eq('id', row.currentId);
                    if (error) throw new Error(`${row.date} / ${row.plate}: ${error.message}`);
                    row.done = true; updated++;
                }));
                progress(updated);
            }

            // 3) Yeni kayıtlar toplu yazılır (200'lük paketler)
            const inserts = rows.filter(r => !r.currentId);
            for (let i = 0; i < inserts.length; i += 200) {
                const chunk = inserts.slice(i, i + 200);
                // upsert: bu arada aynı gün kaydı oluşmuşsa yinelenmez, üzerine yazılır
                const { error } = await supabase.from('musteri_servis_puantaj').upsert(chunk.map(payloadOf), { onConflict: 'musteri_id,arac_id,tarih,bolge' });
                if (error) throw new Error(`${chunk[0].date} – ${chunk[chunk.length - 1].date} arası kayıtlar: ${error.message}`);
                chunk.forEach(row => { row.done = true; });
                inserted += chunk.length;
                progress(updated + inserted);
            }

            closeModal();
            notify(
                `Aktarım tamamlandı: ${inserted} yeni, ${updated} güncellenen kayıt.`
                + (assigned ? ` ${assigned} araç fabrikayla eşleştirildi.` : '')
                + (created ? ` ${created} yeni araç Atama Bekliyor listesine eklendi.` : ''),
                'success'
            );
            if (typeof window.refreshAllModules === 'function') window.refreshAllModules();
            if (typeof window.fetchImportCalendar === 'function') window.fetchImportCalendar();
            if (typeof window.fetchAtamaBekleyenler === 'function') window.fetchAtamaBekleyenler();

        } catch (err) {
            console.error('[MSH Import]', err);
            const doneNow = inserted + updated;
            notify((err.message || 'Aktarım tamamlanamadı.') + (doneNow ? ` (${doneNow} kayıt yazıldı; tekrar denerseniz kalanlar aktarılır.)` : ''), 'error');
            const left = (window._mshImportRows || []).filter(r => !r.errors.length && !r.done).length;
            if (btn) { btn.dataset.importing = 'false'; btn.disabled = false; btn.textContent = confirmLabel(left); }
            if (inserted + updated + created + assigned && typeof window.refreshAllModules === 'function') window.refreshAllModules();
        }
    };

})();

