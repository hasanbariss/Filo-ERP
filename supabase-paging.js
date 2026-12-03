/* Baris.Flow — Supabase 1000 satır sınırı koruması
 *
 * Supabase (PostgREST) tek istekte en fazla 1000 satır döndürür. Kodda limit/range
 * vermeyen liste sorguları tablo büyüyünce sessizce eksik veri alır.
 * Bu katman yalnızca şu sorgulara dokunur:
 *   - GET ile yapılan select (insert/update/delete/rpc/head hariç)
 *   - limit / offset / range verilmemiş
 *   - single / maybeSingle / csv gibi özel Accept başlığı olmayan
 * İlk sayfa her zamanki gibi istenir. 1000'den az satır gelirse sonuç aynen döner
 * (bugünkü davranış). Tam 1000 satır gelirse sorgu, sıralaması sabitlenerek
 * (mevcut order + id) sayfa sayfa yeniden çekilir ve tüm satırlar birleştirilir.
 * Herhangi bir sayfada hata olursa ilk sayfanın sonucu döner (bugünkü davranış).
 * Ayrıca aynı anda giden birebir aynı okuma sorguları tek istekte birleştirilir
 * (aşağıda proto.then açıklamasına bakın).
 */
(function () {
    'use strict';

    var PAGE = 1000;
    var MAX_PAGES = 200; // 200.000 satır üst sınırı (sonsuz döngü koruması)

    function findBuilderProto(client) {
        try {
            var probe = client.from('araclar').select('id');
            var proto = Object.getPrototypeOf(probe);
            while (proto && proto !== Object.prototype) {
                if (Object.prototype.hasOwnProperty.call(proto, 'then') &&
                    Object.prototype.hasOwnProperty.call(proto, 'throwOnError')) return proto;
                proto = Object.getPrototypeOf(proto);
            }
        } catch (e) { /* yoksay */ }
        return null;
    }

    function isEligible(b) {
        if (!b || b.method !== 'GET' || !b.url || b.isMaybeSingle) return false;
        if (b.__bfNoPaging) return false;
        var url = b.url;
        if (String(url.pathname || '').indexOf('/rpc/') !== -1) return false;
        if (url.searchParams.has('limit') || url.searchParams.has('offset')) return false;
        var h = b.headers || {};
        if (h.Accept || h.accept || h.Range || h.range) return false;
        return true;
    }

    function cloneWith(b, offset, stableOrder) {
        var c = new b.constructor({
            method: b.method,
            url: new URL(b.url.toString()),
            headers: Object.assign({}, b.headers),
            schema: b.schema,
            body: b.body,
            shouldThrowOnError: b.shouldThrowOnError,
            signal: b.signal,
            isMaybeSingle: b.isMaybeSingle,
            fetch: b.fetch
        });
        if (stableOrder) {
            var order = c.url.searchParams.get('order');
            var hasId = order && order.split(',').some(function (t) { return /^id(\.|$)/.test(t.trim()); });
            if (!order) c.url.searchParams.set('order', 'id.asc');
            else if (!hasId) c.url.searchParams.set('order', order + ',id.asc');
        }
        c.url.searchParams.set('offset', String(offset));
        c.url.searchParams.set('limit', String(PAGE));
        c.__bfNoPaging = true;
        return c;
    }

    var inflight = new Map();

    function dedupeKey(b) {
        if (!b || b.method !== 'GET' || !b.url || b.signal || b.__bfNoPaging) return null;
        try {
            return b.url.toString() + '|' + JSON.stringify(b.headers || {}) + '|' + (b.schema || '') +
                '|' + (b.isMaybeSingle ? 1 : 0) + '|' + (b.shouldThrowOnError ? 1 : 0);
        } catch (e) { return null; }
    }

    function cloneResult(r) {
        try {
            if (typeof structuredClone === 'function') return structuredClone(r);
            return JSON.parse(JSON.stringify(r));
        } catch (e) { return r; }
    }

    function install(proto) {
        if (!proto || proto.__bfPagingInstalled) return;
        var originalThen = proto.then;

        function runOriginal(builder) {
            return new Promise(function (resolve, reject) {
                originalThen.call(builder, resolve, reject);
            });
        }

        async function fetchAll(builder) {
            var first = await runOriginal(cloneWith(builder, 0, false));
            if (!first || first.error || !Array.isArray(first.data) || first.data.length < PAGE) return first;

            // Tam 1000 satır: sıralamayı sabitleyip baştan sayfala
            var rows = [];
            for (var page = 0; page < MAX_PAGES; page++) {
                var res;
                try {
                    res = await runOriginal(cloneWith(builder, page * PAGE, true));
                } catch (err) {
                    if (builder.shouldThrowOnError) throw err;
                    return first;
                }
                if (!res || res.error || !Array.isArray(res.data)) return first;
                rows.push.apply(rows, res.data);
                if (res.data.length < PAGE) break;
            }
            return Object.assign({}, first, { data: rows });
        }

        // Aynı anda giden birebir aynı okuma sorguları (aynı tablo, kolon, filtre,
        // başlık) tek istekte birleştirilir; her çağırana kendi kopyası verilir.
        // Önbellek değildir: istek bitince kayıt silinir, sonraki sorgu yine sunucuya
        // gider. Bir yazma (insert/update/delete/rpc) başlayınca ve bitince bekleyen
        // birleştirmeler bırakılır, böylece kaydetme sonrası yenileme eski veri almaz.
        function execute(builder) {
            return isEligible(builder) ? fetchAll(builder) : runOriginal(builder);
        }

        proto.then = function (onFulfilled, onRejected) {
            var key = dedupeKey(this);
            if (!key) {
                if (this && this.method && this.method !== 'GET' && this.method !== 'HEAD') {
                    inflight.clear();
                    return runOriginal(this).then(function (r) { inflight.clear(); return r; },
                        function (e) { inflight.clear(); throw e; }).then(onFulfilled, onRejected);
                }
                if (!isEligible(this)) return originalThen.call(this, onFulfilled, onRejected);
                return fetchAll(this).then(onFulfilled, onRejected);
            }
            var entry = inflight.get(key);
            if (entry) {
                entry.n++;
            } else {
                entry = { n: 1 };
                entry.p = execute(this).then(
                    function (r) { if (inflight.get(key) === entry) inflight.delete(key); return r; },
                    function (e) { if (inflight.get(key) === entry) inflight.delete(key); throw e; });
                inflight.set(key, entry);
            }
            return entry.p.then(function (r) { return entry.n > 1 ? cloneResult(r) : r; }).then(onFulfilled, onRejected);
        };
        proto.__bfPagingInstalled = true;
    }

    function init() {
        var client = window.supabaseClient;
        if (!client || typeof client.from !== 'function') return false;
        install(findBuilderProto(client));
        return true;
    }

    window.bfSupabasePaging = { install: install, isEligible: isEligible, PAGE: PAGE, _inflight: inflight };
    init();
})();
