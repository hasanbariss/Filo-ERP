// Ortak puantaj aktarım parçaları: plaka kontrolü ve "Atama Bekliyor" araç açma
const assert = require('assert');
global.window = global;
require('../plate-utils.js');
require('../puantaj-import-shared.js');
const PIS = global.PuantajImportShared;

(async () => {
    // Doğrulama kuralları
    assert.deepStrictEqual(PIS.vehicleCheck('45 J 1051', { id: 1 }), { ok: true });
    const yeni = PIS.vehicleCheck('45j0567', null);
    assert.strictEqual(yeni.ok, true);
    assert.strictEqual(yeni.willCreate, true);
    const bozuk = PIS.vehicleCheck('SERVİS YOK', null);
    assert.strictEqual(bozuk.ok, false);
    assert.strictEqual(PIS.vehicleCheck('4 J 1480', null).willCreate, true); // 45 J 1480 olarak tanınır
    assert.strictEqual(PIS.vehicleCheck('4 X 1480', null).ok, false);

    // Sahte veritabanı
    const araclar = [{ id: 'a1', plaka: '45 J 1051', mulkiyet_durumu: 'ÖZMAL' }];
    const inserts = [];
    global.supabaseClient = {
        from() {
            return {
                select: async () => ({ data: araclar.slice(), error: null }),
                insert(rows) {
                    inserts.push(rows[0]);
                    const row = { id: 'yeni' + inserts.length, ...rows[0] };
                    araclar.push(row);
                    return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
                },
            };
        },
    };

    const cache = new Map();
    const var1 = await PIS.ensureVehicle('45j1051', cache);
    assert.strictEqual(var1.id, 'a1');
    assert.strictEqual(var1.created, false);

    const ilk = await PIS.ensureVehicle('45 j0567', cache);
    assert.strictEqual(ilk.created, true);
    assert.deepStrictEqual(inserts, [{ plaka: '45 J 0567', mulkiyet_durumu: 'ATAMA_BEKLIYOR' }]);
    const tekrar = await PIS.ensureVehicle('45J 0567', cache);
    assert.strictEqual(tekrar.id, ilk.id);
    assert.strictEqual(inserts.length, 1, 'aynı plaka iki kez açılmamalı');

    assert.strictEqual(await PIS.ensureVehicle('SERVİS YOK', cache), null);
    assert.strictEqual(inserts.length, 1);
    console.log('puantaj-import-shared: tüm testler geçti');
})().catch(err => { console.error(err); process.exit(1); });
