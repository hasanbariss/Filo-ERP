(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.HakedisCalculations = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const numberOrZero = value => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    const normalizedRegion = value => value || 'Manisa';
    const PERIOD_PATTERN = /^\d{4}-\d{2}$/;

    function selectPriceDefinition(definitions, { musteriId, aracId, bolge, donem }) {
        const rows = Array.isArray(definitions) ? definitions : [];
        const region = normalizedRegion(bolge);
        const samePair = row => row.musteri_id === musteriId && row.arac_id === aracId;
        const sameRegion = row => normalizedRegion(row.bolge) === region;
        const isGlobal = row => !row.donem;

        return rows.find(row => samePair(row) && sameRegion(row) && row.donem === donem)
            || latestEarlierPeriod(rows.filter(row => samePair(row) && sameRegion(row)), donem)
            || rows.find(row => samePair(row) && sameRegion(row) && isGlobal(row))
            || rows.find(row => samePair(row) && row.donem === donem)
            || latestEarlierPeriod(rows.filter(samePair), donem)
            || rows.find(row => samePair(row) && isGlobal(row))
            || null;
    }

    // Bir ayda güncellenen fiyat, yeni bir güncelleme yapılana kadar sonraki
    // aylarda da geçerlidir. Geçmiş aylar etkilenmez (yalnızca donem < seçili ay).
    function latestEarlierPeriod(rows, donem) {
        if (!PERIOD_PATTERN.test(donem || '')) return null;
        return rows
            .filter(row => PERIOD_PATTERN.test(row.donem || '') && row.donem < donem)
            .sort((a, b) => (a.donem < b.donem ? 1 : a.donem > b.donem ? -1 : 0))[0] || null;
    }

    function periodOverride(definition, field, { bolge, donem, fallback }) {
        if (!definition) return fallback;
        const isExactPeriod = definition.donem === donem;
        const isExactRegion = normalizedRegion(definition.bolge) === normalizedRegion(bolge);
        const value = definition[field];
        return isExactPeriod && isExactRegion && value !== null && value !== undefined
            ? numberOrZero(value)
            : fallback;
    }

    function normalizeManualLine(line) {
        const tutar = Math.max(0, numberOrZero(line && line.tutar));
        const kdvOran = Math.max(0, numberOrZero(line && line.kdv_oran));
        const tevOran = Math.max(0, numberOrZero(line && line.tev_oran));
        const kdvDahil = Boolean(line && line.kdv_dahil);
        const divisor = 1 + (kdvOran / 100);
        const matrah = kdvDahil && divisor > 0 ? tutar / divisor : tutar;
        const kdv = kdvDahil ? tutar - matrah : matrah * (kdvOran / 100);
        // Existing hakediş behavior applies TEV directly to the taxable base.
        const tev = matrah * (tevOran / 100);
        return { matrah, kdv, tev, toplam: matrah + kdv - tev };
    }

    function calculateTotals({ serviceBrut = 0, serviceKdv = 0, serviceTev = 0, yakit = 0, autoGider = 0, manualLines = [] } = {}) {
        let manualMatrah = 0;
        let manualKdv = 0;
        let manualTev = 0;
        let manualIncomeTotal = 0;
        let manualExpenseTotal = 0;

        (Array.isArray(manualLines) ? manualLines : []).forEach(line => {
            const values = normalizeManualLine(line);
            const isExpense = line && line.tip === 'gider';
            const sign = isExpense ? -1 : 1;
            manualMatrah += sign * values.matrah;
            manualKdv += sign * values.kdv;
            manualTev += sign * values.tev;
            if (isExpense) manualExpenseTotal += values.toplam;
            else manualIncomeTotal += values.toplam;
        });

        const matrah = numberOrZero(serviceBrut) + manualMatrah;
        const kdv = numberOrZero(serviceKdv) + manualKdv;
        const tev = numberOrZero(serviceTev) + manualTev;
        const net = matrah + kdv - tev - numberOrZero(yakit) - numberOrZero(autoGider);

        return {
            matrah,
            kdv,
            tev,
            yakit: numberOrZero(yakit),
            autoGider: numberOrZero(autoGider),
            manualMatrah,
            manualKdv,
            manualTev,
            manualIncomeTotal,
            manualExpenseTotal,
            net
        };
    }

    // selectPriceDefinition her adımda yalnızca aynı müşteri+araç çiftine baktığı için
    // tanımları bu çifte göre önceden gruplamak sonucu değiştirmez, sadece hızlandırır.
    // Orijinal sıra korunur (find() ilk eşleşeni döndürür).
    function indexByPair(definitions) {
        const index = new Map();
        (Array.isArray(definitions) ? definitions : []).forEach(row => {
            if (!row) return;
            let byVehicle = index.get(row.musteri_id);
            if (!byVehicle) {
                byVehicle = new Map();
                index.set(row.musteri_id, byVehicle);
            }
            const list = byVehicle.get(row.arac_id);
            if (list) list.push(row);
            else byVehicle.set(row.arac_id, [row]);
        });
        return index;
    }

    const EMPTY_ROWS = Object.freeze([]);
    function pairRows(index, musteriId, aracId) {
        return index?.get(musteriId)?.get(aracId) || EMPTY_ROWS;
    }

    return { selectPriceDefinition, periodOverride, normalizeManualLine, calculateTotals, indexByPair, pairRows };
}));
