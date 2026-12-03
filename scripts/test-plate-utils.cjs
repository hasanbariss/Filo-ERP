const assert = require('assert');
const P = require('../plate-utils.js');

['45j1051', '45 j1051', '45J 1051', '045 J 1051', ' 45 J  1051 '].forEach(v => assert.strictEqual(P.canonical(v), '45 J 1051', v));
assert.strictEqual(P.canonical('45 J 642'), '45 J 0642');
assert.strictEqual(P.canonical('45 J0642'), '45 J 0642');
assert.strictEqual(P.canonical('06 cyu 078'), '06 CYU 078');
assert.strictEqual(P.canonical('OFİS MALZEMELERİ'), 'OFİS MALZEMELERİ');
['4 J 1480', '4j1480', 'J 1480', '475 J 1480'].forEach(v => assert.strictEqual(P.canonical(v), '45 J 1480', v));
assert.strictEqual(P.canonical('35 J 1480'), '35 J 1480'); // il kodu düzgünse dokunma
assert.strictEqual(P.isStandard('4 J 148'), false);
assert.strictEqual(P.canonical('35 s 95572'), '35 S 95572'); // 5 haneli plakalar geçerli
assert.notStrictEqual(P.key('35 S 95572'), P.key('35 S 95571'));
assert.strictEqual(P.key('45j1051'), P.key('45 J 1051'));

const index = P.buildVehicleIndex([{ id: 1, plaka: '45J0642' }, { id: 2, plaka: '45 J 0642' }, { id: 3, plaka: '45 J 1051' }]);
assert.strictEqual(P.findVehicle(index, '45 j 642').id, 2);
assert.strictEqual(P.findVehicle(index, '45j1051').id, 3);
assert.strictEqual(P.findVehicle(index, '45 J 9999'), null);
console.log('plate-utils: tüm testler geçti');
