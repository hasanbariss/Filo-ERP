// supabase-paging.js: 1000 satır sınırı koruması testleri (ağ gerektirmez).
// postgrest-js 1.x builder'ının ilgili kısmını taklit eden küçük bir sahte sınıf kullanır.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const TOTALS = { big: 2500, small: 40, exact: 1000, noid: 1500 };
const calls = [];

class Builder {
    constructor(b) {
        this.method = b.method; this.url = b.url; this.headers = b.headers; this.schema = b.schema;
        this.body = b.body; this.shouldThrowOnError = b.shouldThrowOnError; this.signal = b.signal;
        this.isMaybeSingle = b.isMaybeSingle; this.fetch = b.fetch;
    }
    throwOnError() { this.shouldThrowOnError = true; return this; }
    then(onF, onR) {
        calls.push(this.method + ' ' + this.url.pathname + this.url.search);
        const table = this.url.pathname.split('/').pop();
        const order = this.url.searchParams.get('order') || '';
        let result;
        if (table === 'noid' && /id\.asc/.test(order)) {
            result = { data: null, error: { message: 'column id does not exist' }, status: 400 };
        } else {
            const off = Number(this.url.searchParams.get('offset') || 0);
            const lim = Math.min(Number(this.url.searchParams.get('limit') || 1000), 1000);
            const total = TOTALS[table] || 0;
            const data = [];
            for (let i = off; i < Math.min(total, off + lim); i++) data.push({ id: i + 1 });
            result = { data: this.headers.Accept ? data[0] : data, error: null, status: 200, count: total };
        }
        if (result.error && this.shouldThrowOnError) return Promise.reject(result.error).then(onF, onR);
        return Promise.resolve(result).then(onF, onR);
    }
}
class Filter extends Builder {
    order(col, { ascending = true } = {}) {
        const prev = this.url.searchParams.get('order');
        const term = col + '.' + (ascending ? 'asc' : 'desc');
        this.url.searchParams.set('order', prev ? prev + ',' + term : term); return this;
    }
    range(a, b) { this.url.searchParams.set('offset', a); this.url.searchParams.set('limit', b - a + 1); return this; }
    limit(n) { this.url.searchParams.set('limit', n); return this; }
    eq(c, v) { this.url.searchParams.set(c, 'eq.' + v); return this; }
    single() { this.headers.Accept = 'application/vnd.pgrst.object+json'; return this; }
}
const client = {
    from(table) {
        const base = { url: new URL('https://x.supabase.co/rest/v1/' + table), headers: {} };
        return {
            select(cols, opts = {}) {
                base.url.searchParams.set('select', cols || '*');
                return new Filter({ ...base, method: opts.head ? 'HEAD' : 'GET' });
            },
            insert() { return { select: () => new Filter({ ...base, method: 'POST' }) }; }
        };
    }
};

const ctx = vm.createContext({ window: { supabaseClient: client }, URL, Promise, Object, Array, String, Number, Map, JSON, structuredClone });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'supabase-paging.js'), 'utf8'), ctx);

(async () => {
    let r = await client.from('big').select('*').order('tarih');
    assert.strictEqual(r.data.length, 2500, '2500 satırın hepsi gelmeli');
    assert.strictEqual(new Set(r.data.map(x => x.id)).size, 2500, 'tekrar eden satır olmamalı');
    assert(calls.some(c => c.includes('order=tarih.asc%2Cid.asc')), 'sıralama id ile sabitlenmeli');

    calls.length = 0;
    r = await client.from('small').select('*');
    assert.strictEqual(r.data.length, 40);
    assert.strictEqual(calls.length, 1, 'küçük tabloda tek istek');

    r = await client.from('exact').select('*');
    assert.strictEqual(r.data.length, 1000);

    calls.length = 0;
    r = await client.from('big').select('*').range(0, 9);
    assert.strictEqual(r.data.length, 10, 'range verilen sorguya dokunulmaz');
    assert.strictEqual(calls.length, 1);
    r = await client.from('big').select('*').limit(5);
    assert.strictEqual(r.data.length, 5, 'limit verilen sorguya dokunulmaz');
    r = await client.from('big').select('*').eq('id', 3).single();
    assert.strictEqual(r.data.id, 1, 'single sorguya dokunulmaz');

    r = await client.from('noid').select('*');
    assert.strictEqual(r.data.length, 1000, 'id sütunu yoksa bugünkü davranışa döner');

    const both = await Promise.all([client.from('big').select('id'), client.from('small').select('id')]);
    assert.strictEqual(both[0].data.length + both[1].data.length, 2540);

    calls.length = 0;
    await client.from('big').insert({ a: 1 }).select();
    assert.strictEqual(calls.length, 1); assert(calls[0].startsWith('POST'));

    calls.length = 0;
    await client.from('big').select('*', { count: 'exact', head: true });
    assert.strictEqual(calls.length, 1); assert(calls[0].startsWith('HEAD'));

    // Aynı anda giden birebir aynı sorgular tek istekte birleşir, herkes kendi kopyasını alır
    calls.length = 0;
    const dup = await Promise.all([client.from('small').select('*'), client.from('small').select('*'), client.from('small').select('*')]);
    assert.strictEqual(calls.length, 1, 'aynı anda giden aynı sorgu tek istek olmalı');
    assert.strictEqual(dup[2].data.length, 40);
    assert.notStrictEqual(dup[0].data, dup[1].data, 'her çağırana ayrı kopya');
    dup[0].data.length = 0;
    assert.strictEqual(dup[1].data.length, 40, 'bir kopyayı değiştirmek diğerini etkilememeli');

    calls.length = 0;
    await Promise.all([client.from('small').select('*').eq('id', 1), client.from('small').select('*').eq('id', 2)]);
    assert.strictEqual(calls.length, 2, 'farklı filtreler birleşmez');

    calls.length = 0;
    await client.from('small').select('*');
    await client.from('small').select('*');
    assert.strictEqual(calls.length, 2, 'biten sorgu önbelleklenmez');

    calls.length = 0;
    const before = client.from('small').select('*').then(x => x);
    const write = client.from('small').insert({ a: 1 }).select().then(x => x);
    const after = client.from('small').select('*').then(x => x);
    await Promise.all([before, write, after]);
    assert.strictEqual(calls.filter(c => c.startsWith('GET')).length, 2, 'yazma başladıktan sonraki okuma eskisine katılmaz');

    calls.length = 0;
    const big = await Promise.all([client.from('big').select('*').order('tarih'), client.from('big').select('*').order('tarih')]);
    assert.strictEqual(big[1].data.length, 2500, 'sayfalı sorgu da birleşir');
    assert.strictEqual(calls.length, 4, 'ilk sayfa + 3 sayfa, bir kez');
    assert.strictEqual(ctx.window.bfSupabasePaging._inflight.size, 0, 'bekleyen kayıt kalmamalı');

    console.log('supabase-paging: tüm testler geçti');
})().catch(err => { console.error(err); process.exit(1); });
