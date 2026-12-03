// Tek plaka standardı: "45j1051", "45 j1051", "45J 1051", "045 J 1051" -> "45 J 1051".
// Tek harfli plakalarda sayı 4 haneye tamamlanır: "45 J 642" -> "45 J 0642".
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.PlateUtils = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PLATE_PATTERN = /^0?(\d{2})([A-ZÇĞİÖŞÜ]{1,3})(\d{2,5})$/;
    // İl kodu bozuk/eksik yazılmış Manisa plakaları: "4 J 1480", "J 1480", "475 J 1242" -> "45 J ...."
    // (J'den sonra 4 hane varsa ve il kodu 2 haneli değilse 45 kabul edilir)
    const MANISA_J_PATTERN = /^(\d?|\d{3,})J(\d{4})$/;

    function compact(value) {
        return String(value || '')
            .toLocaleUpperCase('tr-TR')
            .replace(/[^0-9A-ZÇĞİÖŞÜ]/g, '');
    }

    function parse(value) {
        const compactValue = compact(value);
        const match = compactValue.match(PLATE_PATTERN);
        if (!match) {
            const manisa = compactValue.match(MANISA_J_PATTERN);
            return manisa ? { province: '45', letters: 'J', digits: manisa[2] } : null;
        }
        const province = match[1];
        const letters = match[2];
        const digits = letters.length === 1 && match[3].length < 4 ? match[3].padStart(4, '0') : match[3];
        return { province, letters, digits };
    }

    // Veritabanına yazılacak standart görünüm: "45 J 1051"
    function canonical(value) {
        const parts = parse(value);
        if (parts) return `${parts.province} ${parts.letters} ${parts.digits}`;
        return String(value || '').toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ').trim();
    }

    // Eşleştirme anahtarı: aynı aracın bütün yazılışları aynı anahtarı verir.
    function key(value) {
        const parts = parse(value);
        if (parts) return `${parts.province}${parts.letters}${parts.digits}`;
        return compact(value);
    }

    function isStandard(value) {
        return Boolean(parse(value));
    }

    // { anahtar: araç } haritası; aynı anahtarda birden çok araç varsa
    // standart yazılmış olanı tercih eder.
    function buildVehicleIndex(vehicles) {
        const index = new Map();
        (Array.isArray(vehicles) ? vehicles : []).forEach(vehicle => {
            if (!vehicle || !vehicle.plaka) return;
            const plateKey = key(vehicle.plaka);
            if (!plateKey) return;
            const current = index.get(plateKey);
            if (!current || (current.plaka !== canonical(current.plaka) && vehicle.plaka === canonical(vehicle.plaka))) {
                index.set(plateKey, vehicle);
            }
        });
        return index;
    }

    function findVehicle(index, plate) {
        return index && index.get(key(plate)) || null;
    }

    return { canonical, key, isStandard, buildVehicleIndex, findVehicle };
}));
