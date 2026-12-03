// ============================================================
// Manisa Fabrika Toplu Puantaj Importu
// Hazırlanmış, fabrika başına ayrılmış Excel dosyalarını işler.
// Genel import ve Dikkan importundan tamamen bağımsızdır.
// ============================================================
(function () {
    'use strict';

    const REGION = 'Manisa';
    const METADATA_SHEET = 'IMPORT BİLGİSİ';

    function notify(message, type = 'info') {
        try {
            if (window.Toast?.show) {
                window.Toast.show(message, type);
                return;
            }
        } catch (error) {
            console.warn('[Manisa Fabrika Import] Bildirim gösterilemedi:', error);
        }
        alert(message);
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function text(value) {
        return String(value ?? '').replace(/\s+/g, ' ').trim();
    }

    function normalized(value) {
        return text(value)
            .toLocaleUpperCase('tr-TR')
            .replace(/İ/g, 'I')
            .replace(/ı/g, 'I')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
    }

    function parseDailySheetDate(value) {
        const valueText = text(value);
        const isoMatch = valueText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const localMatch = valueText.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
        const match = isoMatch || localMatch;
        if (!match) return null;
        const [year, month, day] = isoMatch
            ? isoMatch.slice(1).map(Number)
            : [Number(localMatch[3]), Number(localMatch[2]), Number(localMatch[1])];
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
            ? `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
            : null;
    }

    function isTimeHeader(value) {
        const raw = text(value);
        return /^\d{1,2}[:.]\d{2}(?:\s|$)/.test(raw) || /^\d{1,2}\s+\d{2}$/.test(raw);
    }

    function isDirectionRow(row) {
        return (row || []).some(value => /GIRIS|CIKIS|MEMUR|MESAI|VARDIYA/.test(normalized(value)));
    }

    function normalizePlate(value) {
        const raw = text(value).toLocaleUpperCase('tr-TR');
        if (!raw || !/\d/.test(raw)) return '';
        if (window.PlateUtils && window.PlateUtils.isStandard(raw)) return window.PlateUtils.canonical(raw);
        const compactValue = raw.replace(/\s+/g, '');
        const strict = compactValue.match(/^(\d{2})([A-Z]{1,3})(\d{2,4})$/);
        if (strict) return `${strict[1]} ${strict[2]} ${strict[3]}`;
        return raw.replace(/\s+/g, ' ');
    }

    function findMetadata(workbook) {
        const sheet = workbook.Sheets[METADATA_SHEET];
        if (!sheet) return null;
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
        const fields = {};
        rows.forEach(row => {
            const label = normalized(row[0]);
            if (label) fields[label] = text(row[1]);
        });
        const factory = fields.FABRIKA;
        const region = fields.BOLGE;
        if (region && normalized(region) !== normalized(REGION)) {
            throw new Error(`Bu import sadece ${REGION} dosyalarını kabul eder.`);
        }
        return factory ? { factory, region: region || REGION } : null;
    }

    function findDailySheetFactory(rows) {
        const ignored = new Set(['', 'TARIH', 'NO', 'GUZERGAH', 'CINSI', 'BOLGE']);
        const candidates = [rows?.[0]?.[0], rows?.[2]?.[0]];
        for (const candidate of candidates) {
            const factory = text(candidate);
            if (factory && !ignored.has(normalized(factory))) return factory;
        }
        return '';
    }

    function findDailySheetDate(rows, sheetName) {
        return parseDailySheetDate(sheetName) || parseDailySheetDate(rows?.[1]?.[2]);
    }

    function assignmentKey(customerId, vehicleId) {
        return `${String(customerId)}|${String(vehicleId)}`;
    }

    async function fetchAllRows(supabase, table, columns) {
        const pageSize = 1000;
        const rows = [];
        for (let start = 0; ; start += pageSize) {
            const { data, error } = await supabase.from(table)
                .select(columns)
                .range(start, start + pageSize - 1);
            if (error) throw new Error(`${table} verisi alınamadı: ${error.message}`);
            rows.push(...(data || []));
            if (!data || data.length < pageSize) return rows;
        }
    }

    function parseDailySheet(rows, factory, date, sheetName) {
        const headerRowIndex = rows.findIndex(row =>
            normalized(row?.[0]) === 'NO' && row.slice(3).some(isTimeHeader)
        );
        if (headerRowIndex < 0) {
            return { records: [], warning: `${sheetName}: "NO" ve saat başlıkları bulunamadı.` };
        }

        const header = rows[headerRowIndex] || [];
        const timeColumns = [];
        header.forEach((value, column) => {
            if (column >= 3 && isTimeHeader(value)) timeColumns.push({ column, time: text(value) });
        });
        if (!timeColumns.length) {
            return { records: [], warning: `${sheetName}: saat sütunları bulunamadı.` };
        }

        let routeColumn = 1;
        for (let column = 0; column < Math.min(header.length, timeColumns[0].column); column += 1) {
            if (/GUZERGAH|IZMIR|MANISA/.test(normalized(header[column]))) routeColumn = column;
        }

        const dataStartRow = headerRowIndex + (isDirectionRow(rows[headerRowIndex + 1]) ? 2 : 1);
        const records = [];
        for (let rowIndex = dataStartRow; rowIndex < rows.length; rowIndex += 1) {
            const row = rows[rowIndex] || [];
            const route = text(row[routeColumn]);
            if (!route || /^TOPLAM/i.test(route)) continue;

            const plates = row
                .slice(3)
                .map((value, offset) => ({ column: offset + 3, plate: normalizePlate(value) }))
                .filter(entry => entry.plate);
            let index = 0;
            while (index < plates.length) {
                const current = plates[index];
                const next = plates[index + 1];
                if (next && current.column + 1 === next.column && current.plate === next.plate) {
                    records.push({ factory, date, sheetName, route, plate: current.plate, vardiya: 1, tek: 0 });
                    index += 2;
                } else {
                    records.push({ factory, date, sheetName, route, plate: current.plate, vardiya: 0, tek: 1 });
                    index += 1;
                }
            }
        }
        return { records, warning: null };
    }

    function consolidate(records) {
        const grouped = new Map();
        records.forEach(record => {
            const key = `${normalized(record.factory)}|${record.date}|${normalized(record.plate)}`;
            if (!grouped.has(key)) {
                grouped.set(key, {
                    ...record,
                    routes: [record.route],
                    vardiya: 0,
                    tek: 0,
                });
            }
            const target = grouped.get(key);
            target.vardiya += record.vardiya;
            target.tek += record.tek;
            if (!target.routes.includes(record.route)) target.routes.push(record.route);
        });
        return [...grouped.values()].map(record => ({ ...record, route: record.routes.join(', ') }));
    }

    async function readWorkbook(file) {
        await window.ensureXLSX?.();
        const buffer = await file.arrayBuffer();
        return XLSX.read(buffer, { type: 'array', cellDates: true });
    }

    async function validate(records) {
        const supabase = window.supabaseClient;
        if (!supabase) throw new Error('Veritabanı bağlantısı hazır değil.');

        const [customersRows, vehiclesRows, assignmentRows, currentRows] = await Promise.all([
            fetchAllRows(supabase, 'musteriler', 'id, ad'),
            fetchAllRows(supabase, 'araclar', 'id, plaka'),
            fetchAllRows(supabase, 'musteri_arac_tanimlari', 'musteri_id, arac_id'),
            fetchAllRows(supabase, 'musteri_servis_puantaj', 'id, tarih, arac_id, musteri_id, bolge'),
        ]);

        const customers = new Map(customersRows.map(customer => [normalized(customer.ad), customer]));
        const vehicles = new Map(vehiclesRows.map(vehicle => [normalized(normalizePlate(vehicle.plaka)), vehicle]));
        const vehicleIndex = window.PlateUtils ? window.PlateUtils.buildVehicleIndex(vehiclesRows) : null;
        const assignments = new Set(assignmentRows.map(row => assignmentKey(row.musteri_id, row.arac_id)));
        const currentRowMap = new Map(currentRows.map(row => [`${row.tarih}|${row.arac_id}|${row.musteri_id}|${row.bolge || REGION}`, row.id]));

        return records.map((record, index) => {
            const errors = [];
            const warnings = [];
            const customer = customers.get(normalized(record.factory));
            const vehicle = (vehicleIndex && window.PlateUtils.findVehicle(vehicleIndex, record.plate)) || vehicles.get(normalized(record.plate));
            if (!customer) errors.push(`"${record.factory}" adına ait bir fabrika kartı sistemde bulunamadı.`);
            const vehicleCheck = window.PuantajImportShared.vehicleCheck(record.plate, vehicle);
            if (!vehicleCheck.ok) errors.push(vehicleCheck.error);
            if (vehicleCheck.warning) warnings.push(vehicleCheck.warning);
            if (customer && vehicleCheck.willCreate) warnings.push(`Araç ${record.factory} fabrikasına bağlanacak.`);
            if (customer && vehicle && !assignments.has(assignmentKey(customer.id, vehicle.id))) {
                warnings.push(`Araç ${record.factory} fabrikasına bağlanacak.`);
            }
            const currentId = customer && vehicle
                ? currentRowMap.get(`${record.date}|${vehicle.id}|${customer.id}|${REGION}`) || null
                : null;
            if (currentId) warnings.push('Aynı Manisa puantaj kaydı var; üzerine yazılacak.');
            return {
                ...record,
                line: index + 1,
                customer,
                vehicle,
                willCreateVehicle: Boolean(vehicleCheck.willCreate),
                currentId,
                errors,
                warnings,
                messages: errors.concat(warnings),
                status: errors.length ? 'error' : warnings.length ? 'warning' : 'ready',
            };
        });
    }

    function closeModal() {
        window.PuantajImportShared.closePreview();
        window._manisaFabrikaImportRows = null;
    }

    function renderPreview(rows, metadata, notices) {
        const PIS = window.PuantajImportShared;
        const uniqueDays = new Set(rows.map(row => row.date)).size;
        PIS.renderPreview({
            eyebrow: 'Manisa Fabrika Puantaj Aktarımı',
            title: metadata.factory,
            subtitle: `${uniqueDays} gün · Bölge: Manisa · Yan yana aynı plaka: vardiya`,
            rows,
            notices,
            columns: [
                { label: 'Tarih', value: r => PIS.esc(r.date) },
                { label: 'Fabrika', className: 'text-teal-200 font-bold', value: r => PIS.esc(r.factory) },
                { label: 'Güzergah', className: 'text-white', value: r => PIS.esc(r.route) },
                { label: 'Plaka', className: 'font-black text-white', value: r => PIS.esc(r.plate) },
                { label: 'Vardiya', align: 'center', value: r => PIS.countCell(r.vardiya) },
                { label: 'Tek', align: 'center', value: r => PIS.countCell(r.tek) },
            ],
            confirmId: 'confirm-manisa-fabrika-import',
            confirmLabel: n => `${n} Kaydı Manisa'ya Aktar`,
            onConfirm: 'confirmManisaFabrikaImport',
            onClose: 'closeManisaFabrikaImportModal',
        });
    }

    window.openManisaFabrikaImport = function () {
        document.getElementById('manisa-fabrika-file-input')?.click();
    };

    window.closeManisaFabrikaImportModal = closeModal;

    window.handleManisaFabrikaImport = async function (file) {
        if (!file) return;
        if (!/\.xlsx$/i.test(file.name)) {
            notify('Bu import için yalnızca hazırlanan .xlsx fabrika dosyaları kullanılabilir.', 'error');
            return;
        }
        await window.ensureXLSX?.();
        if (typeof XLSX === 'undefined') {
            notify('Excel okuyucusu yüklenemedi.', 'error');
            return;
        }
        try {
            notify('Manisa fabrika dosyası okunuyor...', 'info');
            const workbook = await readWorkbook(file);
            const metadata = findMetadata(workbook);
            const notices = [];
            const rawRecords = [];
            workbook.SheetNames.filter(name => normalized(name) !== normalized(METADATA_SHEET)).forEach(sheetName => {
                const sheet = workbook.Sheets[sheetName];
                const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
                const date = findDailySheetDate(rows, sheetName);
                if (!date) {
                    notices.push(`${sheetName}: geçerli tarih sekmesi olmadığı için atlandı.`);
                    return;
                }
                const factory = findDailySheetFactory(rows) || metadata?.factory;
                if (!factory) {
                    notices.push(`${sheetName}: fabrika adı bulunamadı. Fabrika adını günlük sekmenin A1 hücresine yazın.`);
                    return;
                }
                const parsed = parseDailySheet(rows, factory, date, sheetName);
                if (parsed.warning) notices.push(parsed.warning);
                rawRecords.push(...parsed.records);
            });
            const records = consolidate(rawRecords);
            if (!records.length) throw new Error('İçe aktarılacak plaka kaydı bulunamadı.');
            const validatedRows = await validate(records);
            const factories = [...new Set(records.map(record => record.factory))];
            const previewMetadata = {
                factory: factories.length === 1 ? factories[0] : `${factories.length} fabrika`,
                region: REGION,
            };
            window._manisaFabrikaImportRows = validatedRows;
            renderPreview(validatedRows, previewMetadata, notices);
        } catch (error) {
            console.error('[Manisa Fabrika Import]', error);
            notify(error.message || 'Fabrika Exceli okunamadı.', 'error');
        } finally {
            const input = document.getElementById('manisa-fabrika-file-input');
            if (input) input.value = '';
        }
    };

    window.confirmManisaFabrikaImport = async function () {
        const importButton = document.getElementById('confirm-manisa-fabrika-import');
        if (importButton?.dataset.importing === 'true') return;
        const rows = (window._manisaFabrikaImportRows || []).filter(row => !row.errors.length);
        if (!rows.length) {
            notify('Aktarılacak geçerli kayıt yok.', 'error');
            return;
        }
        if (importButton) {
            importButton.dataset.importing = 'true';
            importButton.disabled = true;
            importButton.textContent = 'Aktarılıyor...';
        }
        const supabase = window.supabaseClient;
        const assignmentCache = new Set();
        const vehicleCache = new Map();
        let inserted = 0;
        let updated = 0;
        let assigned = 0;
        let created = 0;
        try {
            for (const row of rows) {
                if (!row.vehicle) {
                    row.vehicle = await window.PuantajImportShared.ensureVehicle(row.plate, vehicleCache);
                    if (!row.vehicle) throw new Error(`"${row.plate}" için araç açılamadı.`);
                    if (row.vehicle.created) { created += 1; row.vehicle.created = false; }
                }
                const rowAssignmentKey = assignmentKey(row.customer.id, row.vehicle.id);
                if (!assignmentCache.has(rowAssignmentKey) && row.warnings.some(warning => warning.includes('bağlanacak'))) {
                    const { error: assignmentError } = await supabase.from('musteri_arac_tanimlari').insert({
                        musteri_id: row.customer.id,
                        arac_id: row.vehicle.id,
                        tarife_turu: row.vardiya > 0 ? 'Vardiya' : 'Tek',
                        tek_fiyat: 0,
                        vardiya_fiyat: 0,
                    });
                    if (assignmentError && assignmentError.code !== '23505') throw new Error(`Araç-fabrika ataması yapılamadı: ${assignmentError.message}`);
                    assignmentCache.add(rowAssignmentKey);
                    assigned += 1;
                }

                const payload = {
                    musteri_id: row.customer.id,
                    arac_id: row.vehicle.id,
                    tarih: row.date,
                    vardiya: row.vardiya ? String(row.vardiya) : null,
                    tek: row.tek ? String(row.tek) : null,
                    gunluk_ucret: 0,
                    bolge: REGION,
                };
                const result = row.currentId
                    ? await supabase.from('musteri_servis_puantaj').update(payload).eq('id', row.currentId)
                    : await supabase.from('musteri_servis_puantaj').insert(payload);
                if (result.error) throw new Error(`${row.date} / ${row.plate}: ${result.error.message}`);
                if (row.currentId) updated += 1;
                else inserted += 1;
            }
            closeModal();
            notify(`Aktarım tamamlandı: ${inserted} yeni, ${updated} güncellenen Manisa puantaj kaydı.${assigned ? ` ${assigned} araç fabrika ile eşleştirildi.` : ''}${created ? ` ${created} yeni araç Atama Bekliyor listesine eklendi.` : ''}`, 'success');
            if (typeof window.refreshAllModules === 'function') window.refreshAllModules();
            if (typeof window.fetchImportCalendar === 'function') window.fetchImportCalendar();
            if (typeof window.fetchAtamaBekleyenler === 'function') window.fetchAtamaBekleyenler();
        } catch (error) {
            console.error('[Manisa Fabrika Import]', error);
            notify(error.message || 'Puantaj aktarımı tamamlanamadı.', 'error');
            if (importButton) {
                importButton.dataset.importing = 'false';
                importButton.disabled = false;
                importButton.textContent = `${rows.length} Kaydı Manisa'ya Aktar`;
            }
        }
    };
})();
