// bf-search.js: Türkçe karakter ve plaka araması (tarayıcı gerektirmez)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const doc = { readyState: 'complete', querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
const ctx = vm.createContext({ window: {}, document: doc, setTimeout, Promise });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'bf-search.js'), 'utf8'), ctx);
const S = ctx.window.BfSearch;

function item(type, title, extra) {
    const key = S._norm(title + ' ' + (extra || ''));
    return { type, id: title, title, key, keyC: S._norm(title).replace(/ /g, '') };
}
S._cache([
    item('arac', '45 J 1051', 'Mercedes Sprinter'),
    item('arac', '35 S 95572', 'Ford Transit'),
    item('sofor', 'Şükrü Çağlar'),
    item('cari', 'Ege Yedek Parça Ltd.'),
    item('fabrika', 'Manisa Şehir Hastanesi')
]);

const titles = q => JSON.parse(JSON.stringify(S._search(q).map(r => r.title)));
assert.deepStrictEqual(titles('45j'), ['45 J 1051'], 'boşluksuz plaka bulunmalı');
assert.deepStrictEqual(titles('45 J 1'), ['45 J 1051']);
assert.deepStrictEqual(titles('sukru'), ['Şükrü Çağlar'], 'Türkçe harfsiz yazım bulunmalı');
assert.deepStrictEqual(titles('ŞEHİR'), ['Manisa Şehir Hastanesi']);
assert.deepStrictEqual(titles('sprinter'), ['45 J 1051'], 'marka/model ile bulunmalı');
assert.deepStrictEqual(titles('parça'), ['Ege Yedek Parça Ltd.']);
assert.deepStrictEqual(titles('zzz'), []);
console.log('global-search: tüm testler geçti');
