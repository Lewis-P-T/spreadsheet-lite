// Self-check for the sheet model. Run: node test.js
'use strict';
const assert = require('node:assert');
const { Sheet, colName, toRef, parseRef, parseValue, MAX_LENGTH } = require('./sheet.js');

assert.deepStrictEqual([0, 25, 26, 51, 52, 701, 702].map(colName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
for (const [r, c] of [[0, 0], [49, 25], [9, 26], [99, 702]]) {
  assert.deepStrictEqual(parseRef(toRef(r, c)), { row: r, col: c });
}
assert.deepStrictEqual(parseRef(' b3 '), { row: 2, col: 1 });
for (const bad of ['', 'A', '3', 'A0', 'A-1', 'A1B', '1A']) assert.strictEqual(parseRef(bad), null);

assert.strictEqual(parseValue(' 42 '), 42);
assert.strictEqual(parseValue('-.5'), -0.5);
assert.strictEqual(parseValue('1e3'), 1000);
for (const text of ['', '  ', '1e999', '0x10', '12 apples', 'Infinity', '=1+1']) {
  assert.strictEqual(parseValue(text), text);
}

const sheet = new Sheet();
assert.strictEqual(sheet.setRaw('a1', '10'), true);
assert.strictEqual(sheet.setRaw('A1', '10'), false);
assert.strictEqual(sheet.getValue('A1'), 10);
sheet.setRaw('Z50', 'end');
assert.throws(() => sheet.setRaw('AA1', 'x'), RangeError);
assert.throws(() => sheet.setRaw('A51', 'x'), RangeError);
sheet.setRaw('B2', 'x'.repeat(MAX_LENGTH + 5));
assert.strictEqual(sheet.getRaw('B2').length, MAX_LENGTH);
sheet.setRaw('B2', '');
assert.strictEqual(sheet.cells.size, 2);

const copy = Sheet.fromJSON(JSON.parse(JSON.stringify(sheet)));
assert.deepStrictEqual([...copy.cells], [...sheet.cells]);
for (const bad of [null, 5, {}, { cells: null }, { cells: { A99: 'x', B1: 7, '?': 'x' } }]) {
  assert.strictEqual(Sheet.fromJSON(bad).cells.size, 0);
}
console.log('All checks passed');
