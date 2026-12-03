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

        proto.then = function (onFulfilled, onRejected) {
            if (!isEligible(this)) return originalThen.call(this, onFulfilled, onRejected);
            return fetchAll(this).then(onFulfilled, onRejected);
        };
        proto.__bfPagingInstalled = true;
    }

    function init() {
        var client = window.supabaseClient;
        if (!client || typeof client.from !== 'function') return false;
        install(findBuilderProto(client));
        return true;
    }

    window.bfSupabasePaging = { install: install, isEligible: isEligible, PAGE: PAGE };
    init();
})();
